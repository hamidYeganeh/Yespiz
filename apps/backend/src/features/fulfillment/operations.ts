import {
  ConflictException,
  Controller,
  Get,
  Post,
  HttpCode,
  Inject,
  Req,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database } from '../../database.js';
import { actor, bearer, command } from '../../access.js';
import { validate } from '../identity/customer-auth.js';

const action = z.strictObject({
  action: z.enum(['claim', 'release', 'note', 'replace', 'request-return']),
  expectedVersion: z.number().int().nonnegative(),
  reason: z.string().trim().min(3).max(500),
});
@Controller('admin/operations/orders')
export class Operations {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  list(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      const { rows } = await sql.query(
        `SELECT
 ((o.state IN ('confirmed','preparing','ready') OR (t.status='EXCEPTION' AND t.returning_at IS NOT NULL)) AND (SELECT sender='kitchen' FROM order_contacts WHERE reference=o.reference AND channel='kitchen' AND participant=(SELECT owner_id FROM restaurants WHERE id=b.restaurant_id) ORDER BY id DESC LIMIT 1)) IS TRUE AS "kitchenWaiting",
 (t.status IN ('ACCEPTED','PICKED_UP','EXCEPTION') AND (SELECT sender='courier' FROM order_contacts WHERE reference=o.reference AND channel='courier' AND participant=(SELECT user_id FROM courier_shifts WHERE id=t.shift_id) ORDER BY id DESC LIMIT 1)) IS TRUE AS "courierWaiting",
 st.id AS "supportId",st.state AS "supportState",o.reference,o.state,o.payment,o.refunded_minor AS "refundedMinor",si.last_failure AS "paymentFailure",o.delay_minutes AS "delayMinutes",
 m.zone_id AS "zoneId",z.data->>'name' AS zone,c.data->>'name' AS city,coalesce(b.data->>'name','Unassigned') AS kitchen,
 (q.snapshot->>'total')::int AS "amountMinor",q.snapshot->>'currency' AS currency,
 coalesce(si.refund_status,CASE WHEN si.result='refund_required' THEN 'queued' END) AS "refundStatus",
 m.promised_at AS "promisedAt",CASE WHEN t.status='EXCEPTION' AND t.returning_at IS NOT NULL THEN 'RETURNING' ELSE t.status END AS trip,
 (SELECT count(*)::int FROM trip_packages p WHERE p.trip_id=t.id AND p.collected_at IS NOT NULL) AS "collectedPackages",
 (SELECT count(*)::int FROM trip_packages p WHERE p.trip_id=t.id) AS "packageCount",
 (o.state NOT IN ('cancelled','delivered') AND (o.delay_minutes>0 OR (o.payment IN ('paid','cash_due') AND m.promised_at<now()))) IS TRUE AS delayed,
 (o.payment='pending' AND EXISTS(SELECT FROM payment_attempts p WHERE p.reference=o.reference AND p.status='pending')) AS "paymentPending",
 (t.status='OFFERED' AND t.offer_until<=now()) IS TRUE AS "noCourier",
 coalesce(e.version,0) AS version, coalesce(e.actor_id=$1 AND e.action<>'release',false) AS mine,
 (e.action IS NULL OR e.action='release') AS available,
 CASE WHEN e.action<>'release' THEN a.name END AS owner,
 coalesce((SELECT jsonb_agg(jsonb_build_object('action',h.action,'reason',h.reason,'at',h.created_at,'agent',staff.name) ORDER BY h.version)
 FROM operation_events h JOIN accounts staff ON staff.id=h.actor_id WHERE h.reference=o.reference),'[]') AS history
 FROM orders o JOIN checkout_quotes q ON o.quote_id=q.id JOIN checkout_matches m ON q.match_id=m.id
 LEFT JOIN branches b ON o.branch_id=b.id LEFT JOIN markets z ON z.id=m.zone_id LEFT JOIN markets c ON c.id=z.parent_id
 LEFT JOIN stripe_intents si ON si.reference=o.reference
 LEFT JOIN support_threads st ON st.reference=o.reference AND st.customer=o.user_id
 LEFT JOIN trips t ON t.reference=o.reference
 LEFT JOIN LATERAL (SELECT * FROM operation_events WHERE reference=o.reference ORDER BY version DESC LIMIT 1) e ON true
 LEFT JOIN accounts a ON e.actor_id=a.id
 WHERE (t.status='RETURNED' AND o.payment='paid') OR st.state='OPEN' OR o.state NOT IN ('cancelled','delivered') OR (e.action IS NOT NULL AND e.action<>'release')
 OR (si.result IN ('refund_required','refund_submitted') AND si.refund_status IS DISTINCT FROM 'succeeded')
 ORDER BY m.promised_at,o.reference`,
        [uid],
      );
      if (rows.length)
        await sql.query(
          'INSERT INTO operation_reads(actor_id,refs) VALUES($1,$2)',
          [uid, rows.map((r) => r.reference)],
        );
      return rows;
    });
  }
  @Post(':reference/actions')
  @HttpCode(200)
  act(@Req() req: Request) {
    const reference = validate(z.string().max(80), req.params.reference);
    const data = validate(action, req.body);
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return command(sql, req, uid, async () => {
        const {
          rows: [order],
        } = await sql.query(
          "SELECT state,payment,EXISTS(SELECT FROM trips WHERE reference=$1 AND status='RETURNED') AS returned,EXISTS(SELECT FROM support_threads WHERE reference=$1 AND state='OPEN') AS request FROM orders WHERE reference=$1 FOR UPDATE",
          [reference],
        );
        if (!order) throw new NotFoundException();
        const {
          rows: [last],
        } = await sql.query(
          'SELECT * FROM operation_events WHERE reference=$1 ORDER BY version DESC LIMIT 1',
          [reference],
        );
        const owner = last?.action === 'release' ? null : last?.actor_id;
        if (
          (last?.version ?? 0) !== data.expectedVersion ||
          (data.action === 'claim'
            ? owner ||
              (!order.request &&
                !order.returned &&
                ['cancelled', 'delivered'].includes(String(order.state)))
            : owner !== uid)
        )
          throw new ConflictException();
        let removed = null;
        if (data.action === 'replace') {
          const {
            rows: [trip],
          } = await sql.query(
            "SELECT id,shift_id FROM trips WHERE reference=$1 AND status='ACCEPTED' AND picked_up_at IS NULL AND NOT EXISTS(SELECT FROM trip_packages p WHERE p.trip_id=trips.id AND p.collected_at IS NOT NULL) FOR UPDATE",
            [reference],
          );
          if (
            !trip?.shift_id ||
            !['paid', 'cash_due'].includes(String(order.payment)) ||
            !['preparing', 'ready'].includes(String(order.state))
          )
            throw new ConflictException();
          removed = trip.shift_id;
          await sql.query('DELETE FROM trip_codes WHERE trip_id=$1', [trip.id]);
          await sql.query(
            "UPDATE trips SET status='OFFERED',shift_id=NULL,accepted_at=NULL,offer_id=gen_random_uuid(),offer_until=clock_timestamp()+interval '2 minutes' WHERE id=$1",
            [trip.id],
          );
          await sql.query(
            'UPDATE checkout_matches m SET courier_shift_id=NULL FROM checkout_quotes q JOIN orders o ON o.quote_id=q.id WHERE q.match_id=m.id AND o.reference=$1',
            [reference],
          );
        }
        if (data.action === 'request-return') {
          const { rows } = await sql.query(
            "SELECT id FROM trips WHERE reference=$1 AND status IN ('PICKED_UP','EXCEPTION') AND NOT EXISTS(SELECT FROM operation_events WHERE reference=$1 AND action='request-return') FOR UPDATE",
            [reference],
          );
          if (!rows.length || order.state !== 'dispatched')
            throw new ConflictException();
          const trip = rows[0].id;
          await sql.query(
            "UPDATE trips SET status='EXCEPTION',returning_at=now() WHERE id=$1",
            [trip],
          );
          await sql.query(
            "DELETE FROM trip_codes WHERE trip_id=$1 AND action='deliver'",
            [trip],
          );
          await sql.query(
            `WITH issue AS (
             INSERT INTO delivery_incidents(trip_id,report) VALUES($1,'{"reason":"return"}')
             ON CONFLICT(trip_id) WHERE resolved_at IS NULL DO NOTHING RETURNING id
           ) INSERT INTO account_notices(user_id,reference,event_key,incident_id)
           SELECT o.user_id,o.reference,'delivery-paused',issue.id FROM orders o CROSS JOIN issue WHERE o.reference=$2`,
            [trip, reference],
          );
        }
        const version = data.expectedVersion + 1;
        await sql.query(
          'INSERT INTO operation_events(reference,version,actor_id,action,reason,removed_shift) VALUES($1,$2,$3,$4,$5,$6)',
          [reference, version, uid, data.action, data.reason, removed],
        );
        return { version };
      });
    });
  }
}
