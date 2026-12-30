import { lockCheckout } from '../markets/market-lock.js';
import { firstOrderDiscount } from './referral-rules.js';
import { assertMethod } from '../payments/payment-settings.js';
import { courierSlot } from '../delivery/supply.js';
import {
  ConflictException,
  Controller,
  Post,
  HttpCode,
  Inject,
  Req,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { actor, bearer } from '../../access.js';
import { Database, type Sql } from '../../database.js';
import { basketInput, calculateBasket } from './basket.js';
import { published } from './catalog.js';
import { openBranches } from '../restaurants/schedule.js';
import { availableStock } from '../restaurants/stock.js';
import { validate } from '../identity/customer-auth.js';

const input = basketInput.safeExtend({
  addressId: z.uuid(),
  scheduledAt: z.iso.datetime({ offset: true }).optional(),
  matchRequestId: z.uuid(),
  paymentMethod: z.enum([
    'card',
    'Stripe',
    'Apple Pay',
    'Google Pay',
    'Klarna',
    'Cash',
  ]),
  code: z.string().trim().min(1).max(80).optional(),
});
export async function validateReservation(
  sql: Sql,
  uid: string,
  matchRequestId: string,
  basket: Omit<
    z.infer<typeof input>,
    'matchRequestId' | 'paymentMethod' | 'code'
  >,
  afterPayment = false,
) {
  const {
    rows: [match],
  } = await sql.query(
    `SELECT m.*,c.id AS city_id,m.payload=$3::jsonb AS same_basket,
 m.expires_at>clock_timestamp() AS current_hold,
 m.destination=(SELECT to_jsonb(d) FROM (SELECT lat,lng,city,country,line,unit,postal_code,region,delivery_notes FROM addresses WHERE id=$4 AND user_id=$2) d) AS same_address,
 p.data->>'currency' AS currency,p.data->>'iso2' AS country,
 z.status='ACTIVE' AND z.published AND c.status='ACTIVE' AND p.status='ACTIVE' AS active_market
 FROM checkout_matches m JOIN markets z ON z.id=m.zone_id JOIN markets c ON c.id=z.parent_id JOIN markets p ON p.id=c.parent_id
 WHERE m.id=$1 AND m.user_id=$2 FOR UPDATE OF m`,
    [matchRequestId, uid, JSON.stringify(basket), basket.addressId],
  );
  if (!match) throw new NotFoundException();
  const instant = basket.scheduledAt
    ? new Date(basket.scheduledAt)
    : new Date();
  if (
    !match.active_market ||
    !match.current_hold ||
    !match.same_address ||
    !match.same_basket ||
    typeof match.branch_id !== 'string' || !match.branch_id ||
    (basket.scheduledAt && instant.getTime() <= Date.now())
  )
    throw new ConflictException('REQUOTE_REQUIRED');
  const catalog = await published(sql, String(match.city_id));
  const checked = calculateBasket(basket, catalog);
  const branch = match.branch_id;
  if (
    catalog.revision !== match.revision ||
    checked.unavailable.length ||
    checked.subtotal !== match.subtotal
  )
    throw new ConflictException('REQUOTE_REQUIRED');
  // The paid order can use any eligible kitchen. Availability is checked
  // again when distributing offers and under a row lock at acceptance.
  if (afterPayment) return { match, checked, catalog, instant, branch };
  if (
    !(await openBranches(sql, String(match.zone_id), instant)).some(
      (b) => b.id === branch,
    ) ||
    !(
      await availableStock(
        sql,
        [branch],
        catalog.revision,
        checked.demand,
        instant,
        { excludeMatch: matchRequestId },
      )
    ).length
  )
    throw new ConflictException('REQUOTE_REQUIRED');

  if (
    typeof match.courier_shift_id !== 'string' || !match.courier_shift_id ||
    !(await courierSlot(
      sql,
      branch,
      checked.pizzas,
      instant,
      new Date(String(match.promised_at)),
      !!basket.scheduledAt,
      { exclude: matchRequestId, required: match.courier_shift_id },
    ))
  )
    throw new ConflictException('COURIER_UNAVAILABLE');
  return { match, checked, catalog, instant, branch };
}
@Controller('checkout')
export class Quotes {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Post('quotes')
  @HttpCode(200)
  quote(@Req() req: Request) {
    const { paymentMethod, code, matchRequestId, ...basket } = validate(
      input,
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      await lockCheckout(sql);
      const { match, checked, catalog } = await validateReservation(
        sql,
        uid,
        matchRequestId,
        basket,
      );
      const products = catalog.items.filter((i) =>
        checked.demand.some((d) => d.id === i.id),
      );
      await assertMethod(sql, paymentMethod);
      // No unapproved promotions or container classifications on live checkouts.
      if (
        code &&
        (code !== '1452672' ||
          match.currency !== 'EUR' ||
          process.env.NODE_ENV === 'production')
      )
        throw new ConflictException('INVALID_CODE');
      if (match.country !== 'AT' || match.currency !== 'EUR')
        throw new ConflictException('DEPOSIT_REVIEW_REQUIRED');
      const deposit = checked.demand.reduce(
        (sum, d) =>
          sum +
          d.quantity *
            (products.find((p) => p.id === d.id)?.packaging?.depositCents ?? 0),
        0,
      );
      const promo = code ? Math.min(1000, checked.subtotal) : 0;
      const referral = await firstOrderDiscount(
        sql,
        uid,
        match.city_id,
        checked.subtotal,
      );
      const discount = Math.max(promo, referral);
      const address = match.destination as Record<string, string>;
      const snapshot = {
        quoteId: randomUUID(),
        expiresAt: match.expires_at,
        sellerId: 'yespiz',
        sellerName: 'Yespiz',
        promisedAt: match.promised_at,
        destination: [
          address.line,
          address.unit,
          address.postal_code,
          address.city,
        ]
          .filter(Boolean)
          .join(', '),
        subtotal: checked.subtotal,
        discount,
        ...(referral > promo ? { referralDiscount: referral } : {}),
        total: checked.subtotal - discount + deposit,
        currency: match.currency,
        deposit,
        deliveryFee: 0,
        items: basket.items,
        configuredItems: basket.configuredItems.map((line, i) => ({
          ...line,
          ...checked.lines[Object.keys(basket.items).length + i],
          key: randomUUID(),
          name: products.find((p) => p.id === line.id)?.name,
        })),
        scheduledAt: basket.scheduledAt,
        paymentMethod,
        allergens: [...new Set(products.flatMap((p) => p.allergens))].sort(),
      };
      const {
        rows: [existing],
      } = await sql.query(
        'SELECT snapshot,consumed_at FROM checkout_quotes WHERE match_id=$1',
        [matchRequestId],
      );
      if (existing) {
        if (existing.consumed_at) throw new ConflictException('QUOTE_USED');
        const previous = existing.snapshot as typeof snapshot;
        if (
          previous.paymentMethod !== paymentMethod ||
          previous.discount !== discount ||
          previous.referralDiscount !== snapshot.referralDiscount ||
          previous.currency !== match.currency
        )
          throw new ConflictException('REQUOTE_REQUIRED');
        return previous;
      }
      await sql.query(
        'INSERT INTO checkout_quotes(id,match_id,snapshot) VALUES($1,$2,$3)',
        [snapshot.quoteId, matchRequestId, JSON.stringify(snapshot)],
      );
      return snapshot;
    });
  }
}
