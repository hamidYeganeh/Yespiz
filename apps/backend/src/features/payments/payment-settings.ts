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
import { validate } from '../identity/customer-auth.js';
import { Database, type Sql } from '../../database.js';
import { livePayments } from '../../ordering-config.js';

const methods = z.strictObject({
  card: z.boolean(),
  cash: z.boolean().optional(),
  klarna: z.boolean(),
  googlePay: z.boolean(),
  applePay: z.boolean(),
});
const names = {
  card: 'Stripe',
  cash:'Cash',
  klarna: 'Klarna',
  googlePay: 'Google Pay',
  applePay: 'Apple Pay',
} as const;
async function read(sql: Sql) {
  const {
    rows: [row],
  } = await sql.query(
    'SELECT version, methods FROM payment_settings WHERE singleton FOR SHARE',
  );
  return {
    version: row.version as number,
    methods: methods.parse(row.methods),
  };
}
function enabled(settings: z.infer<typeof methods>) {
  const { delivery, stripe } = livePayments();
  return (Object.keys(names) as (keyof typeof names)[])
    .filter((k) => delivery && settings[k] && (k === 'cash' || stripe))
    .map((k) => names[k]);
}
export async function assertMethod(sql: Sql, value: unknown) {
  const list = enabled((await read(sql)).methods);
  if (!list.some((m) => m === (value === 'card' ? 'Stripe' : value)))
    throw new ConflictException('PAYMENT_METHOD_DISABLED');
}
@Controller()
export class PaymentSettings {
  constructor(@Inject(Database) private db: Database) {}
  @Get('resources/payment-methods')
  list() {
    return this.db.transaction(async (sql) => ({
      methods: enabled((await read(sql)).methods),
    }));
  }
  @Get('admin/resources/payment-methods')
  admin(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      return { ...(await read(sql)), readiness: livePayments() };
    });
  }
  @Put('admin/resources/payment-methods')
  change(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      const data = validate(
        z.strictObject({
          expectedVersion: z.number().int().nonnegative(),
          methods,
        }),
        req.body,
      );
      const {
        rows: [next],
      } = await sql.query(
        'UPDATE payment_settings SET version=version+1,methods=$1,changed_by=$2,changed_at=now() WHERE singleton AND version=$3 RETURNING version,methods',
        [JSON.stringify(data.methods), uid, data.expectedVersion],
      );
      if (!next) throw new ConflictException('STALE_PAYMENT_SETTINGS');
      await sql.query(
        'INSERT INTO payment_method_history(version,methods,actor_id) VALUES($1,$2,$3)',
        [next.version, JSON.stringify(next.methods), uid],
      );
      return { ...next, readiness: livePayments() };
    });
  }
}
