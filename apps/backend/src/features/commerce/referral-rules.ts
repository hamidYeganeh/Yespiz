import {
  ConflictException,
  Controller,
  Get,
  Inject,
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { actor, bearer } from '../../access.js';
import { catalogCity } from './catalog-city.js';
import { lockMarketChange } from '../markets/market-lock.js';
import { validate } from '../identity/customer-auth.js';
import { Database, type Sql } from '../../database.js';

const rule = z.strictObject({
  enabled: z.boolean(),
  percent: z.number().int().min(1).max(100),
  capCents: z.number().int().min(1).max(100000000),
  minimumCents: z.number().int().min(0).max(100000000),
});

@Controller('admin/resources/referrals')
export class ReferralRules {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  read(@Req() req: Request) {
    return this.run(req);
  }
  @Put()
  handle(@Req() req: Request) {
    return this.run(req);
  }
  private run(req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      validate(z.uuid(), req.query.cityId);
      if (req.method === 'PUT') await lockMarketChange(sql);
      const city = await catalogCity(sql, req, true);
      const {
        rows: [current],
      } = await sql.query(
        'SELECT version,settings FROM referral_rules WHERE city_id=$1',
        [city.id],
      );
      const version = current?.version ?? 0;
      if (req.method === 'GET')
        return {
          version,
          currency: city.currency,
          rule: current?.settings ?? null,
        };
      const data = validate(
        z.strictObject({
          expectedVersion: z.number().int().nonnegative(),
          rule,
        }),
        req.body,
      );
      if (data.expectedVersion !== version)
        throw new ConflictException('STALE_RULE');
      await sql.query(
        `INSERT INTO referral_rules(city_id,version,settings,changed_by) VALUES($1,$2,$3,$4)
      ON CONFLICT(city_id) DO UPDATE SET version=excluded.version,settings=excluded.settings,changed_by=excluded.changed_by,changed_at=clock_timestamp()`,
        [city.id, version + 1, JSON.stringify(data.rule), uid],
      );
      return { version: version + 1, currency: city.currency, rule: data.rule };
    });
  }
}

export async function firstOrderDiscount(
  sql: Sql,
  uid: string,
  city: unknown,
  subtotal: number,
) {
  const {
    rows: [row],
  } = await sql.query(
    `SELECT r.settings FROM referral_rules r WHERE r.city_id=$1
   AND EXISTS(SELECT FROM referrals WHERE customer=$2)
   AND NOT EXISTS(SELECT FROM orders o WHERE o.user_id=$2 AND
    (o.payment IN ('paid','cash_due') OR EXISTS(SELECT FROM payment_attempts a WHERE a.reference=o.reference AND a.status='paid')))`,
    [city, uid],
  );
  if (!row) return 0;
  const settings = rule.parse(row.settings);
  if (!settings.enabled || subtotal < settings.minimumCents) return 0;
  return Math.min(
    settings.capCents,
    Math.round((subtotal * settings.percent) / 100),
  );
}

export async function checkReferral(
  sql: Sql,
  uid: string,
  city: unknown,
  snapshot: Record<string, unknown>,
) {
  if (
    snapshot.referralDiscount &&
    snapshot.referralDiscount !==
      (await firstOrderDiscount(sql, uid, city, Number(snapshot.subtotal)))
  )
    throw new ConflictException('REQUOTE_REQUIRED');
}
