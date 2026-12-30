import {
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { z } from 'zod';
import { actor, bearer, command } from '../../access.js';
import { book, input, saveAddress } from '../identity/addresses.controller.js';
import { basketInput, calculateBasket } from './basket.js';
import { publishedRelease } from './catalog.js';
import { validate } from '../identity/customer-auth.js';
import { Database, type Sql } from '../../database.js';
import { deliveryZone } from '../markets/delivery-zone.js';
import { lockCheckout } from '../markets/market-lock.js';
import { checkService } from '../markets/markets.js';

type Basket = z.infer<typeof basketInput>;
const empty = () => ({ items: {}, configuredItems: [] });
function combine(old: Basket, next: Basket) {
  const items = { ...old.items };
  for (const [id, count] of Object.entries(next.items)) {
    if (['__proto__', 'constructor', 'prototype'].includes(id))
      throw new ConflictException();
    items[id] = (Object.hasOwn(items, id) ? items[id] : 0) + count;
  }
  const parsed = basketInput.safeParse({
    items,
    configuredItems: [...old.configuredItems, ...next.configuredItems],
  });
  if (!parsed.success) throw new ConflictException('BASKET_LIMIT');
  return parsed.data;
}
async function store(sql: Sql, uid: string, city: string, basket: Basket) {
  const catalog = await publishedRelease(sql, city);
  const checked = calculateBasket(basket, catalog);
  if (checked.unavailable.length)
    throw new ConflictException('BASKET_UNAVAILABLE');
  const contents = {
    items: basket.items,
    configuredItems: basket.configuredItems.map((line, i) => ({
      ...line,
      ...checked.lines[Object.keys(basket.items).length + i],
      key: randomUUID(),
      name: catalog.items.find((p) => p.id === line.id)?.name,
    })),
  };
  await sql.query(
    `INSERT INTO account_baskets(user_id,city_id,contents) VALUES($1,$2,$3)
 ON CONFLICT(user_id) DO UPDATE SET city_id=excluded.city_id,contents=excluded.contents,updated_at=now(),revision=gen_random_uuid()`,
    [uid, city, JSON.stringify(contents)],
  );
  return contents;
}
@Controller('account/basket')
export class AccountBasket {
  constructor(@Inject(Database) private db: Database) {}
  @Get()
  read(@Req() req: Request) {
    return this.handle(req);
  }
  @Put('')
  replace(@Req() req: Request) {
    return this.handle(req);
  }
  @Delete()
  clear(@Req() req: Request) {
    return this.handle(req);
  }
  @Post('merge')
  @HttpCode(200)
  merge(@Req() req: Request) {
    return this.handle(req);
  }
  private handle(req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      await lockCheckout(sql);
      const {
        rows: [account],
      } = await sql.query('SELECT email FROM accounts WHERE id=$1 FOR UPDATE', [
        uid,
      ]);
      const {
        rows: [current],
      } = await sql.query(
        'SELECT contents,city_id,revision FROM account_baskets WHERE user_id=$1',
        [uid],
      );
      // A revision is scoped to the signed-in user, including an empty basket.
      const version = (revision: unknown) =>
        uid + ':' + (typeof revision === 'string' ? revision : 'empty');
      const sync = req.query.sync === '1';
      const snapshot = (contents: unknown, revision?: unknown) =>
        sync
          ? { contents, revision: version(revision), email: account.email }
          : contents;
      if (req.method === 'GET')
        return snapshot(current?.contents ?? empty(), current?.revision);
      if (sync && req.query.revision !== version(current?.revision))
        throw new ConflictException('BASKET_CHANGED');
      if (req.method === 'DELETE') {
        await sql.query('DELETE FROM account_baskets WHERE user_id=$1', [uid]);
        return snapshot(empty());
      }
      if (req.method === 'PUT') {
        const basket = validate(basketInput, req.body);
        const id = validate(z.uuid().optional(), req.query.addressId);
        const {
          rows: [address],
        } = await sql.query(
          'SELECT lat,lng FROM addresses WHERE user_id=$1 AND ($2::uuid IS NULL OR id=$2) ORDER BY selected DESC,created_at,id LIMIT 1',
          [uid, id ?? null],
        );
        const zone =
          address &&
          (await deliveryZone(sql, {
            lat: Number(address.lat),
            lng: Number(address.lng),
          }));
        if (!zone?.active) throw new ConflictException('ADDRESS_REQUIRED');
        const contents = await store(sql, uid, String(zone.city_id), basket);
        if (!sync) return contents;
        const {
          rows: [saved],
        } = await sql.query(
          'SELECT revision FROM account_baskets WHERE user_id=$1',
          [uid],
        );
        return snapshot(contents, saved.revision);
      }
      const { address, ...next } = validate(
        z.strictObject({ ...basketInput.shape, address: input }),
        req.body,
      );
      return command(sql, req, uid, async () => {
        const prior = (current?.contents ?? empty()) as Basket;
        const combined = combine(
          {
            items: prior.items,
            configuredItems: prior.configuredItems.map(
              ({ id, quantity, toppings, removed, size, changes }) => ({
                id,
                quantity,
                toppings,
                removed,
                size,
                changes,
              }),
            ),
          },
          validate(basketInput, next),
        );
        const serviceability = await checkService(sql, {
          ...address,
          basket: combined,
        });
        if (
          typeof serviceability.cityId !== 'string' || !serviceability.cityId ||
          ['AREA_PAUSED', 'BASKET_UNAVAILABLE'].includes(
            serviceability.status,
          ) ||
          (current && current.city_id !== serviceability.cityId)
        )
          throw new ConflictException('BASKET_CONFLICT');
        const basket = await store(
          sql,
          uid,
          serviceability.cityId,
          combined,
        );
        const saved = (await saveAddress(sql, uid, address)) as { id: string };
        await sql.query(
          'UPDATE addresses SET selected=false WHERE user_id=$1 AND selected',
          [uid],
        );
        await sql.query(
          'UPDATE addresses SET selected=true WHERE user_id=$1 AND id=$2',
          [uid, saved.id],
        );
        return { basket, addresses: await book(sql, uid), serviceability };
      });
    });
  }
}
