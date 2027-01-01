import { newCase } from '../management/workflow.js';
import { lockCheckout } from '../markets/market-lock.js';
import { checkReferral } from './referral-rules.js';
import { assertMethod } from '../payments/payment-settings.js';
import {
  ConflictException,
  Controller,
  Header,
  Post,
  Put,
  Get,
  HttpCode,
  Inject,
  Req,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { actor, bearer, command } from '../../access.js';
import { Database, type Sql } from '../../database.js';
import { validate } from '../identity/customer-auth.js';
import { validateReservation } from './quotes.js';
import { distribute } from '../fulfillment/kitchen-offers.js';
import { processRefund } from '../payments/refunds.js';

const query = () => `SELECT o.*,q.snapshot,m.id AS match_id,m.payload,
 CASE WHEN o.state='pending' AND m.expires_at<=clock_timestamp() THEN 'cancelled' ELSE o.state END AS effective
 FROM orders o JOIN checkout_quotes q ON q.id=o.quote_id JOIN checkout_matches m ON m.id=q.match_id WHERE o.user_id=$1${process.env.NODE_ENV === 'test' && process.env.VERCEL_ENV !== 'production' ? '' : ' AND NOT o.simulated'}`;
type Row = Record<string, unknown>;
function view(row: Row) {
  const {
    total,
    currency,
    destination,
    items,
    configuredItems,
    paymentMethod,
    scheduledAt,
    promisedAt,
  } = row.snapshot as Row;
  const state = row.effective;
  const status =
    state === 'cancelled'
      ? 'cancelled'
      : state === 'delivered'
        ? 'completed'
        : 'active';
  return {
    reference: row.reference,
    refundedMinor: row.refunded_minor,
    date: row.created_at,
    total,
    currency,
    address: destination,
    items,
    configuredItems,
    paymentMethod,
    scheduledAt,
    promisedAt:
      state === 'matching' || state === 'waiting'
        ? undefined
        : new Date(
            Date.parse(String(promisedAt)) + Number(row.delay_minutes) * 60000,
          ).toISOString(),
    stage:
      state === 'pending'
        ? 'pending_payment'
        : state === 'confirmed'
          ? 'accepted'
          : state === 'dispatched'
            ? 'out_for_delivery'
            : state,
    status,
    journey:
      state === 'delivered'
        ? 'delivered'
        : state === 'dispatched'
          ? 'onWay'
          : typeof scheduledAt === 'string' && Date.parse(scheduledAt) > Date.now()
            ? 'scheduled'
            : 'received',
    running:
      status === 'active' &&
      (row.payment === 'paid' || row.payment === 'cash_due'),
    paymentStatus:
      status === 'cancelled' && row.payment === 'pending'
        ? 'failed'
        : row.payment,
    simulated: row.simulated,
  };
}
function payment(row: Row) {
  const {
    subtotal,
    discount,
    total,
    currency,
    deposit,
    deliveryFee,
    paymentMethod,
    destination,
    scheduledAt,
  } = row.snapshot as Row;
  const status = view(row).paymentStatus;
  return {
    status,
    receipt:
      status === 'paid' || status === 'failed'
        ? {
            approved: status === 'paid',
            reference: row.reference,
            date: row.created_at,
            subtotal,
            discount,
            total,
            currency,
            deposit,
            deliveryFee,
            paymentMethod,
            destination,
            scheduledAt,
          }
        : undefined,
  };
}
export async function one(
  sql: Sql,
  uid: string,
  reference: string,
  lock = false,
) {
  const {
    rows: [row],
  } = await sql.query(
    query() + ' AND o.reference=$2' + (lock ? ' FOR UPDATE OF o,m' : ''),
    [uid, reference],
  );
  if (!row) throw new NotFoundException();
  return row;
}
export async function release(sql: Sql, id: unknown) {
  await sql.query('UPDATE checkout_matches SET expires_at=now() WHERE id=$1', [
    id,
  ]);
  await sql.query(
    'UPDATE oven_queue SET released_at=now() WHERE reference=$1',
    [id],
  );
}
export async function fulfillPaid(
  sql: Sql,
  uid: string,
  ref: string,
  row: Row,
) {
  const snapshot = row.snapshot as Row;
  // Serialize changes to this branch without blocking foreign-key checks
  // when concurrent payments broadcast offers to each other's kitchens.
  await sql.query('SELECT id FROM branches WHERE id=$1 FOR NO KEY UPDATE', [
    row.branch_id,
  ]);
  await sql.query(
    'SELECT product_id FROM branch_inventory WHERE branch_id=$1 ORDER BY product_id FOR UPDATE',
    [row.branch_id],
  );
  const { match } = await validateReservation(
    sql,
    uid,
    String(row.match_id),
    row.payload as Parameters<typeof validateReservation>[3],
    true,
  );
  if (
    match.currency !== (row.snapshot as Row).currency ||
    match.country !== 'AT'
  )
    throw new ConflictException('REQUOTE_REQUIRED');
  await checkReferral(sql, uid, match.city_id, snapshot);
  await assertMethod(sql, snapshot.paymentMethod);
  await sql.query(
    `DELETE FROM account_baskets WHERE user_id=$1 AND city_id=$2
    AND contents->'items'=$3::jsonb AND
    (SELECT coalesce(jsonb_agg(line-'key' ORDER BY ord),'[]'::jsonb)
     FROM jsonb_array_elements(contents->'configuredItems') WITH ORDINALITY AS x(line,ord))=
    (SELECT coalesce(jsonb_agg(line-'key' ORDER BY ord),'[]'::jsonb)
     FROM jsonb_array_elements($4::jsonb) WITH ORDINALITY AS x(line,ord))`,
    [
      uid,
      match.city_id,
      JSON.stringify(snapshot.items),
      JSON.stringify(snapshot.configuredItems),
    ],
  );
  await release(sql, row.match_id);
  await sql.query(
    "UPDATE orders SET state='matching',branch_id=NULL,payment=$2,version=version+1,next_dispatch=now() WHERE reference=$1",
    [ref, snapshot.paymentMethod === 'Cash' ? 'cash_due' : 'paid'],
  );
  await distribute(sql, ref);
}
@Controller('orders')
export class Orders {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  list(@Req() req: Request) {
    const status = validate(
      z.enum(['active', 'cancelled', 'completed']).optional(),
      req.query.status,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const { rows } = await sql.query(query() + ' ORDER BY o.created_at DESC', [
        uid,
      ]);
      return rows.map(view).filter((o) => !status || o.status === status);
    });
  }
  @Get(':reference')
  detail(@Req() req: Request) {
    return this.db.transaction(async (sql) =>
      view(
        await one(
          sql,
          await actor(sql, bearer(req), false),
          String(req.params.reference),
        ),
      ),
    );
  }
  @Get(':reference/tracking')
  @Header('Cache-Control', 'private, no-store')
  tracking(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const ref = String(req.params.reference);
      const order = view(await one(sql, uid, ref));
      const { rows } = await sql.query(
        `SELECT h.version,h.created_at AS at,k.minutes,
       CASE WHEN k.action='delay' THEN 'delayed'
       WHEN h.state='pending' THEN 'received' WHEN h.state='confirmed' THEN 'accepted'
       WHEN h.state='dispatched' THEN 'onWay' ELSE h.state END AS label
       FROM order_history h LEFT JOIN kitchen_events k ON k.reference=h.reference AND k.version=h.version
       WHERE h.reference=$1 AND h.state NOT IN ('matching','waiting') AND k.action IS DISTINCT FROM 'reoffer' ORDER BY h.version`,
        [ref],
      );
      const history = rows.map(({ at, label, version, minutes }) => ({
        at,
        label,
        version,
        ...(label === 'delayed' ? { minutes } : {}),
      }));
      if (
        order.status === 'cancelled' &&
        history.at(-1)?.label === 'received'
      ) {
        const {
          rows: [hold],
        } = await sql.query(
          'SELECT m.expires_at FROM checkout_matches m JOIN checkout_quotes q ON m.id=q.match_id JOIN orders o ON o.quote_id=q.id WHERE o.reference=$1',
          [ref],
        );
        history.push({
          at: hold.expires_at,
          label: 'cancelled',
          version: Number(history.at(-1)?.version) + 1,
        });
      }
      const {
        rows: [location],
      } = await sql.query(
        `SELECT p.observed_at,p.lat,p.lng,m.destination,
      extract(epoch FROM p.observed_at+interval '45 seconds'-clock_timestamp()) AS ttl
      FROM trip_position p JOIN trips t ON t.id=p.trip_id JOIN courier_shifts s ON t.shift_id=s.id
      JOIN fleets f ON f.id=s.fleet_id JOIN orders o ON o.reference=t.reference
      JOIN checkout_quotes q ON q.id=o.quote_id JOIN checkout_matches m ON m.id=q.match_id
      JOIN accounts a ON s.user_id=a.id JOIN memberships r ON r.user_id=a.id AND r.role='RIDER' AND r.status='ACTIVE' AND r.scope_type='account'
      WHERE t.reference=$1 AND o.user_id=$2 AND t.status='PICKED_UP' AND o.state='dispatched' AND s.status='ACTIVE'
      AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids) AND a.disabled_at IS NULL AND p.lat IS NOT NULL`,
        [ref, uid],
      );
      const incident =
        order.stage === 'out_for_delivery'
          ? (
              await sql.query(
                `SELECT i.resolved_at FROM delivery_incidents i
             JOIN trips t ON t.id=i.trip_id
             WHERE t.reference=$1 ORDER BY i.reported_at DESC LIMIT 1`,
                [ref],
              )
            ).rows[0]
          : undefined;
      const deliveryPaused = incident?.resolved_at === null;
      const dest = location?.destination as
        { lat: number; lng: number } | undefined;
      const live =
        !deliveryPaused && location && Number(location.ttl) > 0 && dest;
      return {
        order,
        deliveryPaused,
        deliveryResumedAt: incident?.resolved_at ?? undefined,
        positionAt: deliveryPaused ? undefined : location?.observed_at,
        ...(live
          ? {
              position: {
                lat: Number(location.lat),
                lng: Number(location.lng),
              },
              positionTtlMs: Math.floor(Number(location.ttl) * 1000),
              destination: { lat: Number(dest.lat), lng: Number(dest.lng) },
            }
          : {}),
        history,
        updatedAt: history.at(-1)?.at,
        eta:
          !deliveryPaused && order.status === 'active' && order.running
            ? order.promisedAt
            : undefined,
      };
    });
  }
  @Get(':reference/review')
  readReview(@Req() req: Request) {
    return this.review(req);
  }
  @Put(':reference/review')
  writeReview(@Req() req: Request) {
    return this.review(
      req,
      validate(
        z.strictObject({
          courierRating: z.number().int().min(1).max(5).optional(),
          rating: z.number().int().min(1).max(5),
          text: z.string().trim().max(2000),
        }),
        req.body,
      ),
    );
  }
  private review(
    req: Request,
    input?: { rating: number; text: string; courierRating?: number },
  ) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const ref = String(req.params.reference);
      const row = await one(sql, uid, ref, !!input);
      if (row.effective !== 'delivered' || row.payment !== 'paid')
        throw new ConflictException('NOT_DELIVERED');
      if (input) {
        const changed = await sql.query(
          `INSERT INTO order_reviews(reference,rating,content,courier_rating) VALUES($1,$2,$3,$4)
        ON CONFLICT(reference) DO UPDATE SET rating=excluded.rating,content=excluded.content,courier_rating=coalesce(excluded.courier_rating,order_reviews.courier_rating),updated_at=now()
        WHERE (order_reviews.rating,order_reviews.content) IS DISTINCT FROM (excluded.rating,excluded.content) OR (excluded.courier_rating IS NOT NULL AND excluded.courier_rating IS DISTINCT FROM order_reviews.courier_rating) RETURNING reference`,
          [ref, input.rating, input.text, input.courierRating ?? null],
        );
        // one() serializes edits to a review. Route delivery issues to platform staff only.
        if (changed.rows.length && !row.simulated) {
          for (const kind of ['quality', 'delivery'] as const) {
            const stars =
              kind === 'quality' ? input.rating : input.courierRating;
            if (!stars || stars > 2) continue;
            const title =
              kind === 'quality' ? 'Low food rating' : 'Low courier rating';
            const exists = await sql.query(
              "SELECT id FROM work_cases WHERE reference=$1 AND kind=$2 AND title=$3 AND state<>'resolved'",
              [ref, kind, title],
            );
            if (!exists.rows.length)
              await newCase(sql, uid, {
                customer: uid,
                reference: ref,
                kind,
                title,
                branchId:
                  kind === 'quality' && typeof row.branch_id === 'string'
                    ? row.branch_id
                    : undefined,
                hours: 24,
                priority: 'normal',
                note: 'Customer rating: ' + stars + ' / 5',
              });
          }
        }
      }
      const {
        rows: [review],
      } = await sql.query(
        'SELECT rating,courier_rating AS "courierRating",content AS text FROM order_reviews WHERE reference=$1',
        [ref],
      );
      if (!review) throw new NotFoundException();
      if (review.courierRating == null) delete review.courierRating;
      return review;
    });
  }
  @Get(':reference/payments')
  payments(@Req() req: Request) {
    return this.db.transaction(async (sql) =>
      payment(
        await one(
          sql,
          await actor(sql, bearer(req), false),
          String(req.params.reference),
        ),
      ),
    );
  }
  @Post()
  @HttpCode(200)
  place(@Req() req: Request) {
    const { quoteId } = validate(
      z.strictObject({ quoteId: z.uuid() }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const ref = (await command(sql, req, uid, async () => {
        await lockCheckout(sql);
        await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [
          uid,
        ]);
        const {
          rows: [q],
        } = await sql.query(
          `SELECT q.*,m.payload FROM checkout_quotes q JOIN checkout_matches m ON m.id=q.match_id WHERE q.id=$1 AND m.user_id=$2 FOR UPDATE OF q`,
          [quoteId, uid],
        );
        if (!q) throw new NotFoundException();
        if (q.consumed_at) throw new ConflictException('QUOTE_USED');
        const { branch, match } = await validateReservation(
          sql,
          uid,
          String(q.match_id),
          q.payload as Parameters<typeof validateReservation>[3],
        );
        if (
          match.currency !== (q.snapshot as Row).currency ||
          match.country !== 'AT'
        )
          throw new ConflictException('REQUOTE_REQUIRED');
        await checkReferral(sql, uid, match.city_id, q.snapshot as Row);
        await assertMethod(sql, (q.snapshot as Row).paymentMethod);
        const reference = 'YP' + randomUUID();
        await sql.query(
          'UPDATE checkout_quotes SET consumed_at=now() WHERE id=$1',
          [quoteId],
        );
        await sql.query(
          "INSERT INTO orders(reference,quote_id,user_id,branch_id,state,payment) VALUES($1,$2,$3,$4,'pending','pending')",
          [reference, quoteId, uid, branch],
        );
        if ((q.snapshot as Row).paymentMethod === 'Cash') {
          if (Number((q.snapshot as Row).total) <= 0)
            throw new ConflictException();
          await fulfillPaid(
            sql,
            uid,
            reference,
            await one(sql, uid, reference, true),
          );
        }
        return { reference };
      })) as { reference: string };
      return view(await one(sql, uid, ref.reference));
    });
  }
  @Post(':reference/cancel')
  @HttpCode(200)
  async cancel(@Req() req: Request) {
    const data = validate(
      z
        .strictObject({
          reason: z.enum([
            'wait',
            'address',
            'items',
            'duplicate',
            'contact',
            'changed',
            'other',
          ]),
          note: z.string().trim().min(1).max(1000).optional(),
        })
        .refine((x) => x.reason !== 'other' || !!x.note),
      req.body,
    );
    const result = await this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false),
        ref = String(req.params.reference);
      return command(sql, req, uid, async () => {
        await lockCheckout(sql);
        const row = await one(sql, uid, ref, true);
        if (
          (row.payment === 'paid' || row.payment === 'cash_due') &&
          ['matching', 'waiting'].includes(String(row.state))
        ) {
          await sql.query(
            "UPDATE kitchen_offers SET status='CLOSED',version=version+1 WHERE reference=$1 AND status='OPEN'",
            [ref],
          );
          await sql.query(
            "UPDATE orders SET state='cancelled',payment=CASE WHEN payment='cash_due' THEN 'failed' WHEN simulated THEN 'refunded' ELSE payment END,refunded_minor=CASE WHEN simulated THEN $3 ELSE refunded_minor END,cancellation=$2,version=version+1,next_dispatch=NULL WHERE reference=$1",
            [ref, JSON.stringify(data), (row.snapshot as Row).total],
          );
          if (!row.simulated && row.payment !== 'cash_due') {
            const queued = await sql.query(
              "UPDATE stripe_intents SET result='refund_required' WHERE reference=$1 AND result='confirmed' RETURNING reference",
              [ref],
            );
            if (!queued.rows.length) throw new ConflictException();
          }
          return view(await one(sql, uid, ref));
        }
        if (row.effective !== 'pending') throw new ConflictException();
        await release(sql, row.match_id);
        await sql.query(
          "UPDATE orders SET state='cancelled',payment='failed',cancellation=$2,version=version+1 WHERE reference=$1",
          [ref, JSON.stringify(data)],
        );
        return view(await one(sql, uid, ref));
      });
    });
    await processRefund(this.db, String(req.params.reference)).catch(
      () => undefined,
    );
    return result;
  }
  @Post(':reference/payments')
  @HttpCode(200)
  simulate(@Req() req: Request) {
    if (
      process.env.STRIPE_SECRET_KEY ||
      process.env.NODE_ENV !== 'test' || process.env.VERCEL_ENV === 'production'
    )
      throw new NotFoundException();
    const { decline } = validate(
      z.strictObject({ decline: z.boolean() }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false),
        ref = String(req.params.reference);
      return command(sql, req, uid, async () => {
        await lockCheckout(sql);
        await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [
          uid,
        ]);
        const row = await one(sql, uid, ref, true);
        if (row.effective !== 'pending') throw new ConflictException();
        const snapshot = row.snapshot as Row;
        const {
          rows: [attempt],
        } = await sql.query(
          "INSERT INTO payment_attempts(reference,request_key,provider,amount,currency,status) VALUES($1,$2,'simulation',$3,$4,'pending') RETURNING id",
          [ref, req.get('Idempotency-Key'), snapshot.total, snapshot.currency],
        );
        if (decline) await release(sql, row.match_id);
        else {
          await fulfillPaid(sql, uid, ref, row);
        }
        await sql.query(
          decline
            ? "UPDATE orders SET state='cancelled',payment='failed',simulated=true,version=version+1 WHERE reference=$1"
            : 'UPDATE orders SET simulated=true WHERE reference=$1',
          [ref],
        );
        await sql.query(
          'UPDATE payment_attempts SET status=$2,finished_at=clock_timestamp() WHERE id=$1',
          [attempt.id, decline ? 'failed' : 'paid'],
        );
        return payment(await one(sql, uid, ref));
      });
    });
  }
}
