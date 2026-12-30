import { branchCity } from './catalog-city.js';
import {
  Controller,
  Get,
  Patch,
  Inject,
  Req,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database, type Sql } from './database.js';
import { actor, bearer } from './access.js';
import { validate } from './customer-auth.js';
import { owner } from './restaurants.js';
import { publishedRelease } from './catalog.js';

export async function managedBranch(sql: Sql, req: Request, id: string) {
  const uid = await actor(sql, bearer(req), false);
  const {
    rows: [branch],
  } = await sql.query(
    'SELECT restaurant_id FROM branches WHERE id=$1 FOR SHARE',
    [id],
  );
  if (!branch) throw new NotFoundException();
  const restaurant = await owner(sql, uid, String(branch.restaurant_id));
  if (restaurant.status !== 'APPROVED') throw new ForbiddenException();
  return uid;
}

@Controller('business/availability')
export class Inventory {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  list(@Req() req: Request) {
    const branch = validate(z.uuid(), req.query.branchId);
    return this.db.transaction(async (sql) => {
      await managedBranch(sql, req, branch);
      const menu = await publishedRelease(sql, await branchCity(sql, branch));
      const { rows } = await sql.query(
        'SELECT * FROM branch_inventory WHERE branch_id=$1',
        [branch],
      );
      return {
        revision: menu.revision,
        items: menu.items.map((item) => {
          const row = rows.find((r) => r.product_id === item.id);
          const active = row?.revision === menu.revision;
          return {
            itemId: item.id,
            name: item.name,
            extras: item.addOns.map((a) => a.id),
            available: active && row?.available === true,
            version: row?.version ?? 0,
            remaining: row?.remaining ?? null,
            pausedUntil: row?.paused_until ?? null,
            disabledExtras: active ? row?.disabled_extras : [],
            needsReview: !active,
          };
        }),
      };
    });
  }
  @Patch()
  update(@Req() req: Request) {
    const data = validate(
      z.strictObject({
        branchId: z.uuid(),
        itemId: z.string().min(1),
        available: z.boolean(),
        expectedVersion: z.number().int().nonnegative(),
        revision: z.number().int().nonnegative().optional(),
        remaining: z.number().int().min(0).max(1000000).nullable().optional(),
        pausedUntil: z.iso.datetime({ offset: true }).nullable().optional(),
        disabledExtras: z.array(z.string()).optional(),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await managedBranch(sql, req, data.branchId);
      await sql.query('SELECT revision FROM catalog_state FOR SHARE');
      const menu = await publishedRelease(
        sql,
        await branchCity(sql, data.branchId),
      );
      const item = menu.items.find((i) => i.id === data.itemId);
      if (!item) throw new NotFoundException();
      if (data.revision !== undefined && menu.revision !== data.revision)
        throw new ConflictException();
      if (
        data.disabledExtras?.some((id) => !item.addOns.some((a) => a.id === id))
      )
        throw new UnprocessableEntityException();
      const {
        rows: [old],
      } = await sql.query(
        'SELECT * FROM branch_inventory WHERE branch_id=$1 AND product_id=$2 FOR UPDATE',
        [data.branchId, data.itemId],
      );
      if (
        (old?.version ?? 0) !== data.expectedVersion ||
        (old &&
          old.revision !== menu.revision &&
          data.available &&
          data.revision === undefined)
      )
        throw new ConflictException();
      const args = [
        data.branchId,
        data.itemId,
        menu.revision,
        data.available,
        data.disabledExtras ?? old?.disabled_extras ?? [],
        data.remaining === undefined
          ? (old?.remaining ?? null)
          : data.remaining,
        data.pausedUntil === undefined
          ? (old?.paused_until ?? null)
          : data.pausedUntil,
        uid,
      ];
      const { rows } = await sql.query(
        old
          ? `UPDATE branch_inventory SET revision=$3,available=$4,disabled_extras=$5,remaining=$6,paused_until=$7,updated_by=$8,updated_at=now(),version=version+1 WHERE branch_id=$1 AND product_id=$2 RETURNING version`
          : `INSERT INTO branch_inventory(branch_id,product_id,revision,available,disabled_extras,remaining,paused_until,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING version`,
        args,
      );
      if (!rows.length) throw new ConflictException();
      return { ok: true };
    });
  }
}
