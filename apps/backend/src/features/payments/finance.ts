import {
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { actor, bearer, command } from '../../access.js';
import { Database, type Sql } from '../../database.js';
import { validate } from '../identity/customer-auth.js';
import { business } from '../markets/markets.js';

const note = z.string().trim().min(3).max(240);
const version = z.int().nonnegative();
const currency = z.string().regex(/^[A-Z]{3}$/);
const doc = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{2,119}$/);
const line = z.strictObject({
  document: doc,
  day: z.iso.date(),
  currency,
  amount: z.int32(),
  fee: z.int32(),
  revision: version,
});
const action = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('rate'),
    branch: z.uuid(),
    bps: z.int().min(0).max(10000),
    version,
    reason: note,
  }),
  z.strictObject({
    action: z.literal('statement'),
    lines: z.array(line).min(1).max(300),
    note,
  }),
  z.strictObject({
    action: z.literal('settle'),
    branch: z.uuid(),
    currency,
    source: z.enum(['simulation', 'stripe', 'stripe_test', 'legacy']),
    receipt: doc,
    expected: z
      .array(z.strictObject({ reference: z.string().max(120), due: z.int() }))
      .min(1),
    amount: z.int().positive(),
  }),
]);

const balances = `SELECT x.*,b.data->>'name' AS branch,r.data->>'name' AS restaurant
 FROM branch_balances x JOIN branches b ON x.branch_id=b.id JOIN restaurants r ON b.restaurant_id=r.id`;
async function report(sql: Sql, owner: string | null, day?: string) {
  const scope = ' WHERE ($1::uuid IS NULL OR r.owner_id=$1)';
  const orders = (
    await sql.query(
      balances + scope + ' ORDER BY delivered_at DESC,reference',
      [owner],
    )
  ).rows;
  const payouts = (
    await sql.query(
      `SELECT s.id,s.branch_id,s.source,s.currency,s.amount,s.receipt,s.created_at,b.data->>'name' branch,
 (SELECT jsonb_agg(jsonb_build_object('reference',i.reference,'amount',i.amount) ORDER BY i.reference) FROM settlement_items i WHERE i.settlement_id=s.id) items
 FROM settlements s JOIN branches b ON b.id=s.branch_id JOIN restaurants r ON r.id=b.restaurant_id` +
        scope +
        ' ORDER BY s.created_at DESC',
      [owner],
    )
  ).rows;
  const branches = (
    await sql.query(
      `SELECT b.id,b.data->>'name' AS name,r.data->>'name' AS restaurant,coalesce(t.version,0) version,t.bps
 FROM branches b JOIN restaurants r ON r.id=b.restaurant_id
 LEFT JOIN LATERAL (SELECT version,bps FROM commission_terms WHERE branch_id=b.id ORDER BY version DESC LIMIT 1) t ON true` +
        scope +
        ' ORDER BY restaurant,name,b.id',
      [owner],
    )
  ).rows;
  // A COD collection belongs to the branch already. Never put it in a second
  // payout batch or reconcile it against a payment processor statement.
  const cash = (
    await sql.query(
      `SELECT c.branch_id,(c.collected_at AT TIME ZONE 'Europe/Vienna')::date::text AS day,
      count(*)::int AS stops,sum(c.cents)::text AS collected,
      coalesce(sum(c.cents) FILTER(WHERE c.received_at IS NOT NULL),0)::text AS received,
      coalesce(sum(c.cents) FILTER(WHERE c.received_at IS NULL),0)::text AS outstanding
      FROM ride_cash c JOIN branches b ON c.branch_id=b.id JOIN restaurants r ON b.restaurant_id=r.id
      WHERE ($1::uuid IS NULL OR (r.owner_id=$1 AND r.status='APPROVED'))
      GROUP BY c.branch_id,day ORDER BY day DESC`,
      [owner],
    )
  ).rows;
  if (owner) return { branches, orders, payouts, cash };
  const events = (
    await sql.query(
      `SELECT x.*,x.local_day::text AS local_day,x.reported_day::text AS reported_day,e.occurred_at,a.name AS owner,
 CASE WHEN x.kind IS NULL THEN NULL
 WHEN x.kind='capture' THEN (q.snapshot->>'deposit')::int
 ELSE -greatest(0,least(-x.amount,coalesce((q.snapshot->>'deposit')::int,0)-
 (SELECT sum(p.amount) FROM cash_events p WHERE p.reference=x.reference AND p.id<=e.id))) END AS deposit
 FROM cash_check x LEFT JOIN cash_events e USING(document) LEFT JOIN orders o ON o.reference=e.reference
 LEFT JOIN checkout_quotes q ON o.quote_id=q.id LEFT JOIN accounts a ON x.actor_id=a.id
 WHERE x.local_day=$1::date ORDER BY e.id,x.document`,
      [day],
    )
  ).rows;
  const exceptions = (
    await sql.query(`SELECT x.*,x.local_day::text AS local_day,x.reported_day::text AS reported_day,coalesce(a.name,'Finance admin') AS owner
 FROM cash_check x LEFT JOIN accounts a ON x.actor_id=a.id
 WHERE x.status IN ('unknown','mismatch','missing') ORDER BY x.local_day,x.document`)
  ).rows;
  const history = (
    await sql.query(
      `SELECT t.branch_id,t.version,t.bps,t.reason,t.created_at,a.name AS actor FROM commission_terms t JOIN accounts a ON t.actor_id=a.id ORDER BY t.created_at DESC`,
    )
  ).rows;
  return { branches, orders, payouts, events, exceptions, history, cash };
}

@Controller()
export class Finance {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get('business/finance')
  own(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      await business(sql, uid);
      return report(sql, uid);
    });
  }
  @Get('admin/finance')
  list(@Req() req: Request) {
    const day = validate(z.iso.date(), req.query.day);
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      return report(sql, null, day);
    });
  }
  @Post('admin/finance')
  @HttpCode(200)
  update(@Req() req: Request) {
    const data = validate(action, req.body);
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return command(sql, req, uid, async () => {
        // Serialize finance writes, including duplicate receipt checks and concurrent statement corrections.
        await sql.query('SELECT pg_advisory_xact_lock(520051)');
        if (data.action === 'statement') {
          if (
            new Set(data.lines.map((l) => l.document)).size !==
            data.lines.length
          )
            throw new ConflictException();
          for (const l of data.lines) {
            const saved = await sql.query(
              `INSERT INTO processor_lines(document,revision,local_day,currency,amount,fee,actor_id,note)
       SELECT $1,$2::integer+1,$3,$4,$5,$6,$7,$8
       WHERE $2=coalesce((SELECT max(revision) FROM processor_lines WHERE document=$1),0)
       AND NOT EXISTS(SELECT FROM cash_events WHERE document=$1 AND source='simulation') RETURNING document`,
              [
                l.document,
                l.revision,
                l.day,
                l.currency,
                l.amount,
                l.fee,
                uid,
                data.note,
              ],
            );
            if (!saved.rows.length) throw new ConflictException();
          }
          return { count: data.lines.length };
        }
        const branch = await sql.query(
          'SELECT id FROM branches WHERE id=$1 FOR UPDATE',
          [data.branch],
        );
        if (!branch.rows.length) throw new NotFoundException();
        if (data.action === 'rate') {
          const saved = await sql.query(
            `INSERT INTO commission_terms(branch_id,version,bps,actor_id,reason)
       SELECT $1,$2::int+1,$3,$4,$5 WHERE $2=coalesce((SELECT max(version) FROM commission_terms WHERE branch_id=$1),0) RETURNING version`,
            [data.branch, data.version, data.bps, uid, data.reason],
          );
          if (!saved.rows.length) throw new ConflictException();
          // The first approved rate also resolves previously unrated orders. Frozen agreements never change.
          await sql.query(
            `INSERT INTO order_terms SELECT reference,branch_id,$2 FROM orders
      WHERE branch_id=$1 AND state IN ('confirmed','preparing','ready','dispatched','delivered') ON CONFLICT DO NOTHING`,
            [data.branch, data.version + 1],
          );
          return saved.rows[0];
        }
        await sql.query(
          "SELECT reference FROM orders WHERE branch_id=$1 AND state='delivered' ORDER BY reference FOR UPDATE",
          [data.branch],
        );
        const rows = (
          await sql.query(
            `SELECT reference,due,reconciled FROM branch_balances WHERE branch_id=$1 AND source=$2 AND currency=$3 AND (due IS NULL OR due<>0 OR NOT reconciled)`,
            [data.branch, data.source, data.currency],
          )
        ).rows;
        const expected = new Map(
          data.expected.map((x) => [x.reference, x.due]),
        );
        if (
          rows.length !== expected.size ||
          rows.length !== data.expected.length ||
          rows.some(
            (x) =>
              !x.reconciled ||
              x.due == null ||
              expected.get(String(x.reference)) !== Number(x.due),
          ) ||
          rows.reduce((a, x) => a + Number(x.due), 0) !== data.amount
        )
          throw new ConflictException();
        const result = await sql.query(
          `INSERT INTO settlements(branch_id,source,currency,receipt,amount,actor_id)
     VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
          [
            data.branch,
            data.source,
            data.currency,
            data.receipt,
            data.amount,
            uid,
          ],
        );
        if (!result.rows.length) throw new ConflictException();
        await sql.query(
          `INSERT INTO settlement_items SELECT $1,reference,due FROM unnest($2::text[],$3::bigint[]) AS items(reference,due)`,
          [
            result.rows[0].id,
            rows.map((x) => x.reference),
            rows.map((x) => x.due),
          ],
        );
        return result.rows[0];
      });
    });
  }
}
