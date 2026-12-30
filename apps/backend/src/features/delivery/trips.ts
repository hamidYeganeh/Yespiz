import { feeCents, approximateKm } from '../courier/ride-tools.js';
import { occupied } from './supply.js';
import {
  Controller,
  Put,
  Delete,
  Header,
  Get,
  Post,
  HttpCode,
  Inject,
  Req,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import type { Request } from 'express';
import { randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import { Database, type Sql } from '../../database.js';
import { actor, bearer, command, digestToken } from '../../access.js';
import { rider } from './courier.js';
import { authorized } from './fleets.js';
import { business } from '../markets/markets.js';
import { validate } from '../identity/customer-auth.js';
async function active(sql: Sql, uid: string) {
  await authorized(sql, uid);
  const {
    rows: [s],
  } = await sql.query(
    `SELECT s.*,EXISTS(SELECT FROM ride_safety h WHERE h.shift_id=s.id AND h.resolved_at IS NULL) AS paused FROM courier_shifts s JOIN fleets f ON f.id=s.fleet_id
WHERE s.user_id=$1 AND s.status='ACTIVE' AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids) FOR UPDATE OF s`,
    [uid],
  );
  return s;
}
// An overdue trip still needs a rider now. Immediate holds always overlap it.
// Keep the rider feed, acceptance and dispatch desk on the same eligibility rule.
const eligibleOffer = `t.status='OFFERED' AND t.offer_until>clock_timestamp() AND o.state IN ('preparing','ready') AND s.ends_at>=GREATEST(now(),m.promised_at+o.delay_minutes*interval '1 minute')
 AND NOT EXISTS(SELECT FROM (${occupied}) h WHERE h.shift_id=s.id AND h.match_id<>m.id
 AND (h.payload->>'scheduledAt' IS NULL OR (h.payload->>'scheduledAt')::timestamptz<GREATEST(clock_timestamp(),m.promised_at+o.delay_minutes*interval '1 minute')))
 AND NOT EXISTS(SELECT FROM ride_safety h WHERE h.shift_id=s.id AND h.resolved_at IS NULL)
 AND NOT EXISTS(SELECT FROM ride_dispatch d WHERE d.offer_id=t.offer_id AND d.shift_id<>s.id AND d.until_at>clock_timestamp())
 AND NOT EXISTS(SELECT FROM operation_events e JOIN courier_shifts old ON old.id=e.removed_shift WHERE e.reference=t.reference AND old.user_id=s.user_id)
 AND (s.decline_limit IS NULL OR (SELECT count(*) FROM trip_declines d WHERE d.shift_id=s.id)<s.decline_limit)
 AND NOT EXISTS(SELECT FROM trip_declines d WHERE d.shift_id=s.id AND d.offer_id=t.offer_id)
 AND NOT EXISTS(SELECT FROM trips x WHERE x.shift_id=s.id AND x.status IN ('ACCEPTED','PICKED_UP','EXCEPTION'))
 AND NOT EXISTS(SELECT FROM oven_queue v WHERE v.reference=o.reference AND v.units>s.capacity)`;
async function candidates(sql: Sql, s: Record<string, unknown>, id?: string) {
  return (
    await sql.query(
      `SELECT t.*,CASE WHEN o.payment='cash_due' THEN (q.snapshot->>'total')::int END AS cash_due,(SELECT until_at FROM ride_dispatch d WHERE d.offer_id=t.offer_id AND d.shift_id=s.id AND d.until_at>clock_timestamp()) AS priority_until,(SELECT expires_at FROM trip_codes c WHERE c.trip_id=t.id AND c.action='pickup' AND consumed_at IS NULL) AS pickup_expiry,(SELECT units FROM oven_queue WHERE reference=t.reference) AS units,coalesce((m.route_minutes->>o.branch_id::text)::int,b.travel_minutes) AS minutes,b.data->>'line' AS branch_line,b.data->'point' AS branch_point,
 ARRAY(SELECT p.id FROM trip_packages p WHERE p.trip_id=t.id AND p.collected_at IS NULL ORDER BY p.sequence) AS pending_packages,
 (SELECT count(*)::int FROM trip_packages p WHERE p.trip_id=t.id) AS package_count,
 (SELECT sender='support' FROM order_contacts WHERE reference=t.reference AND channel='courier' AND participant=(SELECT user_id FROM courier_shifts WHERE id=t.shift_id) ORDER BY id DESC LIMIT 1) AS waiting,o.branch_id,o.state,o.simulated,o.delay_minutes,m.promised_at+o.delay_minutes*interval '1 minute' AS deadline,b.data->>'name' AS branch_name,q.snapshot->>'destination' AS address,m.destination
 FROM trips t JOIN orders o ON t.reference=o.reference JOIN checkout_quotes q ON q.id=o.quote_id JOIN checkout_matches m ON m.id=q.match_id
 JOIN branches b ON b.id=o.branch_id JOIN courier_shifts s ON s.id=$1 AND s.branch_id=o.branch_id
 WHERE o.payment IN ('paid','cash_due') AND ($2::uuid IS NULL OR t.id=$2)
 AND ((t.shift_id=s.id AND t.status IN ('ACCEPTED','PICKED_UP','EXCEPTION')) OR
 (${eligibleOffer}))
 ORDER BY t.created_at` + (id ? ' FOR UPDATE OF t' : ''),
      [s.id, id ?? null],
    )
  ).rows;
}
export function pairFits(
  first: Record<string, unknown>,
  second: Record<string, unknown>,
  shift: Record<string, unknown>,
  now = Date.now(),
) {
  if (
    first.id === second.id ||
    first.branch_id !== second.branch_id ||
    first.simulated !== second.simulated ||
    [first, second].some(
      (t) =>
        t.status !== 'OFFERED' || t.state !== 'ready' || !(Number(t.units) > 0),
    )
  )
    return false;
  if (Number(first.units) + Number(second.units) > Number(shift.capacity))
    return false;
  // Budget the return to the branch as a conservative bound on the leg between stops.
  const start = now + 120000;
  return (
    start + Number(first.minutes) * 60000 <=
      Date.parse(String(first.deadline)) &&
    start + (2 * Number(first.minutes) + Number(second.minutes)) * 60000 <=
      Date.parse(String(second.deadline))
  );
}
@Controller()
export class Trips {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Post('courier/shifts/:id/safety')
  @HttpCode(200)
  safety(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const { reason, note } = validate(
      z.strictObject({
        reason: z.enum(['accident', 'breakdown', 'unsafe', 'medical']),
        note: z.string().trim().max(500).default(''),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      return command(sql, req, uid, async () => {
        const s = await active(sql, uid);
        if (!s || s.id !== id || s.paused) throw new ConflictException();
        await sql.query(
          `INSERT INTO ride_safety(shift_id,reason,note,references_at_report)
          SELECT $1,$2,$3,ARRAY(SELECT reference FROM trips WHERE shift_id=$1 AND status IN ('ACCEPTED','PICKED_UP','EXCEPTION') ORDER BY ride_slot)`,
          [id, reason, note],
        );
        await sql.query(
          'UPDATE ride_dispatch SET until_at=now() WHERE shift_id=$1 AND until_at>now()',
          [id],
        );
        await sql.query(
          "INSERT INTO ride_inbox(user_id,title,body) VALUES($1,'Safety report received','Dispatch paused. Wait for operations to review your report.')",
          [uid],
        );
        return { ok: true };
      });
    });
  }

  @Get('admin/delivery/board')
  board(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      const pauses = (
        await sql.query(`SELECT h.id,h.reason,h.note,h.references_at_report AS "orders",h.created_at AS "createdAt",
        coalesce(p.details->>'name',a.name) AS courier,b.data->>'name' AS branch
        FROM ride_safety h JOIN courier_shifts s ON s.id=h.shift_id JOIN accounts a ON a.id=s.user_id
        LEFT JOIN rider_profiles p ON p.user_id=s.user_id JOIN branches b ON b.id=s.branch_id
        WHERE h.resolved_at IS NULL ORDER BY h.created_at`)
      ).rows;
      const offers = (
        await sql.query(`SELECT t.id,t.reference,t.offer_id AS "offerId",b.data->>'name' AS branch,
        t.offer_until AS "offerUntil",d.until_at AS "priorityUntil",d.shift_id AS "priorityShift",
        ARRAY(SELECT json_build_object('id',s.id,'name',coalesce(p.details->>'name',a.name),'capacity',s.capacity)
          FROM courier_shifts s JOIN fleets f ON f.id=s.fleet_id AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids)
          JOIN accounts a ON a.id=s.user_id AND a.disabled_at IS NULL AND a.phone_verified_at IS NOT NULL
          JOIN memberships r ON r.user_id=s.user_id AND r.role='RIDER' AND r.status='ACTIVE' AND r.scope_type='account'
          LEFT JOIN rider_profiles p ON p.user_id=s.user_id
          WHERE s.status='ACTIVE' AND s.branch_id=o.branch_id AND ${eligibleOffer} ORDER BY s.ends_at,s.id) AS couriers
        FROM trips t JOIN orders o ON o.reference=t.reference JOIN branches b ON o.branch_id=b.id
        JOIN checkout_quotes q ON q.id=o.quote_id JOIN checkout_matches m ON m.id=q.match_id
        LEFT JOIN ride_dispatch d ON d.offer_id=t.offer_id
        WHERE t.status='OFFERED' AND t.offer_until>clock_timestamp() AND o.payment IN ('paid','cash_due') AND o.state IN ('preparing','ready')
        ORDER BY t.offer_until`)
      ).rows;
      return { pauses, offers };
    });
  }

  @Post('admin/delivery/safety/:id/resolve')
  @HttpCode(200)
  resolveSafety(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const { resolution } = validate(
      z.strictObject({ resolution: z.string().trim().min(1).max(500) }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return command(sql, req, uid, async () => {
        const {
          rows: [row],
        } = await sql.query(
          `UPDATE ride_safety SET resolved_at=now(),resolved_by=$1,resolution=$2
          WHERE id=$3 AND resolved_at IS NULL RETURNING shift_id`,
          [uid, resolution, id],
        );
        if (!row) throw new ConflictException();
        await sql.query(
          "INSERT INTO ride_inbox(user_id,title,body) SELECT user_id,'Safety review completed',$1 FROM courier_shifts WHERE id=$2",
          [resolution, row.shift_id],
        );
        return { ok: true };
      });
    });
  }

  @Post('admin/delivery/dispatch/:id')
  @HttpCode(200)
  dispatch(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const { shiftId, offerId } = validate(
      z.strictObject({ shiftId: z.uuid(), offerId: z.uuid() }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return command(sql, req, uid, async () => {
        const {
          rows: [shift],
        } = await sql.query(
          `SELECT s.* FROM courier_shifts s JOIN fleets f ON f.id=s.fleet_id
          JOIN accounts a ON a.id=s.user_id AND a.disabled_at IS NULL AND a.phone_verified_at IS NOT NULL
          JOIN memberships r ON r.user_id=s.user_id AND r.role='RIDER' AND r.status='ACTIVE' AND r.scope_type='account'
          WHERE s.id=$1 AND s.status='ACTIVE' AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids) FOR UPDATE OF s`,
          [shiftId],
        );
        if (!shift) throw new ConflictException();
        await sql.query('SELECT id FROM trips WHERE id=$1 FOR UPDATE', [id]);
        const [t] = await candidates(sql, shift, id);
        if (t?.status !== 'OFFERED' || t.offer_id !== offerId)
          throw new ConflictException();
        const result = await sql.query(
          `INSERT INTO ride_dispatch(offer_id,trip_id,shift_id,dispatcher,until_at)
          SELECT offer_id,id,$1,$2,least(offer_until,clock_timestamp()+interval '30 seconds') FROM trips
          WHERE id=$3 AND offer_until>clock_timestamp() ON CONFLICT DO NOTHING RETURNING until_at`,
          [shiftId, uid, id],
        );
        if (!result.rows.length) throw new ConflictException();
        await sql.query(
          "INSERT INTO ride_inbox(user_id,title,body) VALUES($1,'Priority delivery offer',$2)",
          [
            shift.user_id,
            String(t.reference) + ' · Open the map to review availability.',
          ],
        );
        return { ok: true };
      });
    });
  }
  @Get('admin/delivery/dispatch-alerts')
  alerts(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      return (
        await sql.query(`SELECT * FROM (
 SELECT t.id,t.reference,b.data->>'name' AS "branchName",t.offer_until AS "offerUntil",
 t.offer_until<=clock_timestamp() AS expired,o.delay_minutes AS "delayMinutes",
 m.promised_at+o.delay_minutes*interval '1 minute' AS "promisedAt",
 (SELECT count(*)::int FROM trip_declines d WHERE d.offer_id=t.offer_id) AS declines,
 (SELECT count(*)::int FROM courier_shifts s
 JOIN fleets f ON f.id=s.fleet_id AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids)
 JOIN accounts a ON a.id=s.user_id AND a.disabled_at IS NULL AND a.phone_verified_at IS NOT NULL
 JOIN memberships r ON r.user_id=s.user_id AND r.role='RIDER' AND r.status='ACTIVE' AND r.scope_type='account'
 WHERE s.status='ACTIVE' AND s.branch_id=o.branch_id AND ${eligibleOffer}) AS "eligibleCouriers"
 FROM trips t JOIN orders o ON o.reference=t.reference JOIN branches b ON o.branch_id=b.id
 JOIN checkout_quotes q ON q.id=o.quote_id JOIN checkout_matches m ON m.id=q.match_id
 WHERE t.status='OFFERED' AND o.payment IN ('paid','cash_due') AND o.state IN ('preparing','ready')
 ) alerts WHERE declines>0 OR expired OR "eligibleCouriers"=0 OR "delayMinutes">0 OR "promisedAt"<=now()
 ORDER BY "eligibleCouriers","offerUntil"`)
      ).rows;
    });
  }
  @Get('admin/delivery/incidents')
  incidents(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      return (
        await sql.query(
          `SELECT i.id,i.report,i.reported_at AS "reportedAt",t.reference,b.data->>'name' AS "branchName",coalesce(p.details->>'name',a.name) AS "courierName" FROM delivery_incidents i JOIN trips t ON i.trip_id=t.id JOIN courier_shifts s ON t.shift_id=s.id JOIN branches b ON s.branch_id=b.id JOIN accounts a ON a.id=s.user_id LEFT JOIN rider_profiles p ON p.user_id=s.user_id WHERE i.resolved_at IS NULL AND t.returning_at IS NULL ORDER BY i.reported_at`,
        )
      ).rows;
    });
  }
  @Post('admin/delivery/incidents/:id/resume')
  @HttpCode(200)
  resume(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const { reason } = validate(
      z.strictObject({ reason: z.string().trim().min(1).max(500) }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return command(sql, req, uid, async () => {
        const {
          rows: [incident],
        } = await sql.query(
          'UPDATE delivery_incidents SET resolved_by=$1,resolution=$2,resolved_at=now() WHERE id=$3 AND resolved_at IS NULL RETURNING trip_id',
          [uid, reason, id],
        );
        if (!incident) throw new ConflictException();
        const { rows } = await sql.query(
          "UPDATE trips SET status='PICKED_UP',failure=NULL WHERE id=$1 AND status='EXCEPTION' AND returning_at IS NULL RETURNING id",
          [incident.trip_id],
        );
        if (!rows.length) throw new ConflictException();
        await sql.query(
          `INSERT INTO account_notices(user_id,reference,event_key,incident_id)
           SELECT o.user_id,o.reference,'delivery-resumed',$1
           FROM trips t JOIN orders o ON o.reference=t.reference WHERE t.id=$2`,
          [id, incident.trip_id],
        );
        return { ok: true };
      });
    });
  }
  @Put('courier/trips/:id/position')
  position(@Req() req: Request) {
    return this.share(
      req,
      validate(
        z.strictObject({
          lat: z.number().min(-90).max(90),
          lng: z.number().min(-180).max(180),
          accuracy: z.number().min(0).max(200),
          observedAt: z.iso.datetime({ offset: true }),
        }),
        req.body,
      ),
    );
  }
  @Delete('courier/trips/:id/position')
  @HttpCode(200)
  stop(@Req() req: Request) {
    return this.share(req);
  }
  private share(
    req: Request,
    point?: { lat: number; lng: number; observedAt: string },
  ) {
    const id = validate(z.uuid(), req.params.id);
    return this.db.transaction(async (sql) => {
      const shift = await active(sql, await rider(sql, req));
      if (!shift) throw new ForbiddenException();
      const {
        rows: [trip],
      } = await sql.query(
        `SELECT t.id FROM trips t JOIN orders o ON o.reference=t.reference WHERE t.id=$1 AND t.shift_id=$2 AND t.status='PICKED_UP' AND o.state='dispatched' AND o.branch_id=$3 FOR UPDATE OF t`,
        [id, shift.id, shift.branch_id],
      );
      if (!trip) throw new NotFoundException();
      if (!point) {
        await sql.query(
          'INSERT INTO trip_position(trip_id,lat,lng,observed_at) VALUES($1,NULL,NULL,clock_timestamp()) ON CONFLICT(trip_id) DO UPDATE SET lat=NULL,lng=NULL,observed_at=clock_timestamp(),received_at=clock_timestamp()',
          [id],
        );
      } else {
        const { rows } = await sql.query(
          `INSERT INTO trip_position(trip_id,lat,lng,observed_at)
   SELECT $1,$2,$3,$4::timestamptz WHERE $4::timestamptz BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp()+interval '3 seconds'
   ON CONFLICT(trip_id) DO UPDATE SET lat=excluded.lat,lng=excluded.lng,observed_at=excluded.observed_at,received_at=clock_timestamp()
   WHERE trip_position.observed_at<excluded.observed_at RETURNING trip_id`,
          [id, point.lat, point.lng, point.observedAt],
        );
        if (!rows.length) throw new ConflictException('STALE_POSITION');
      }
      return { ok: true };
    });
  }
  @Get('courier/trips')
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const s = await active(sql, await rider(sql, req));
      if (!s) return [];
      const rows = await candidates(sql, s);
      return rows
        .sort(
          (a, b) =>
            Number(b.status === 'ACCEPTED') - Number(a.status === 'ACCEPTED') ||
            Number(a.ride_slot) - Number(b.ride_slot),
        )
        .map((t) => {
          const dest = t.destination as Record<string, unknown>;
          return {
            id: t.id,
            branchId: t.branch_id,
            slot: t.ride_slot,
            cashDue: t.cash_due,
            safetyPaused: s.paused,
            priorityUntil:
              t.status === 'OFFERED' ? t.priority_until : undefined,
            pairWith:
              t.status === 'OFFERED'
                ? rows
                    .filter((other) => pairFits(t, other, s))
                    .map((other) => other.offer_id)
                : undefined,
            branchName: t.branch_name,
            branchPoint: t.branch_point,
            branchAddress: t.branch_line,
            routeMinutes: t.minutes,
            distanceKm: approximateKm(t.branch_point, dest),
            feeCents: t.simulated
              ? null
              : t.status === 'OFFERED'
                ? feeCents()
                : t.rider_fee,
            promisedAt: t.deadline,
            delayMinutes: t.delay_minutes,
            status: t.returning_at ? 'RETURNING' : t.status,
            supportWaiting: t.waiting === true,
            offerId: t.status === 'OFFERED' ? t.offer_id : undefined,
            offerUntil: t.status === 'OFFERED' ? t.offer_until : undefined,
            pickupCodeUntil:
              t.status === 'ACCEPTED' ? t.pickup_expiry : undefined,
            ready: t.state === 'ready',
            simulated: t.simulated,
            stops: [
              {
                id: t.stop_id,
                reference: t.reference,
                packageIds:
                  t.status === 'ACCEPTED' || t.status === 'OFFERED'
                    ? t.pending_packages
                    : [t.package_id],
                packageCount: t.package_count,
                ...(t.returning_at
                  ? { address: t.branch_line, point: t.branch_point }
                  : {}),
                ...(t.status === 'PICKED_UP'
                  ? {
                      address: t.address,
                      point: { lat: Number(dest.lat), lng: Number(dest.lng) },
                      notes: dest.delivery_notes ?? undefined,
                    }
                  : {}),
              },
            ],
          };
        });
    });
  }
  @Post('courier/routes')
  @HttpCode(200)
  pair(@Req() req: Request) {
    const { offers } = validate(
      z.strictObject({ offers: z.array(z.uuid()).length(2) }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      return command(sql, req, uid, async () => {
        const shift = await active(sql, uid);
        if (!shift) throw new ForbiddenException();
        await sql.query(
          'SELECT id FROM trips WHERE offer_id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
          [offers],
        );
        const rows = await candidates(sql, shift);
        const [a, b] = offers.map((id) => rows.find((t) => t.offer_id === id));
        if (!a || !b || !pairFits(a, b, shift)) throw new ConflictException();
        const result = await sql.query(
          `UPDATE trips SET status='ACCEPTED',shift_id=$1,accepted_at=now(),
     ride_slot=array_position($2::uuid[],offer_id),rider_fee=$3
     WHERE offer_id=ANY($2::uuid[]) AND status='OFFERED' AND offer_until>clock_timestamp() RETURNING id`,
          [shift.id, offers, a.simulated ? null : feeCents()],
        );
        if (result.rows.length !== 2) throw new ConflictException();
        return { ok: true };
      });
    });
  }
  // Return the assignment to dispatch without cancelling the customer's order.
  @Post('courier/trips/:id/release')
  @HttpCode(200)
  release(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const { reason } = validate(
      z.strictObject({ reason: z.enum(['delay', 'vehicle', 'emergency']) }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      return command(sql, req, uid, async () => {
        const shift = await active(sql, uid);
        if (!shift) throw new ForbiddenException();
        const {
          rows: [t],
        } = await sql.query(
          `SELECT t.reference FROM trips t JOIN orders o ON o.reference=t.reference
        WHERE t.id=$1 AND t.shift_id=$2 AND t.status='ACCEPTED' AND t.picked_up_at IS NULL
          AND o.payment IN ('paid','cash_due') AND o.state IN ('preparing','ready') FOR UPDATE OF o,t`,
          [id, shift.id],
        );
        if (
          !t ||
          (
            await sql.query(
              'SELECT 1 FROM trip_packages WHERE trip_id=$1 AND collected_at IS NOT NULL',
              [id],
            )
          ).rows.length
        )
          throw new ConflictException();
        await sql.query('DELETE FROM trip_codes WHERE trip_id=$1', [id]);
        const {
          rows: [offer],
        } = await sql.query(
          `UPDATE trips SET status='OFFERED',shift_id=NULL,accepted_at=NULL,rider_fee=NULL,ride_slot=1,
          offer_id=gen_random_uuid(),offer_until=clock_timestamp()+interval '2 minutes' WHERE id=$1 RETURNING offer_id`,
          [id],
        );
        await sql.query(
          'INSERT INTO trip_declines(trip_id,shift_id,offer_id,release_reason) VALUES($1,$2,$3,$4)',
          [id, shift.id, offer.offer_id, reason],
        );
        await sql.query(
          'UPDATE checkout_matches m SET courier_shift_id=NULL FROM checkout_quotes q JOIN orders o ON o.quote_id=q.id WHERE q.match_id=m.id AND o.reference=$1',
          [t.reference],
        );
        await sql.query(
          "INSERT INTO ride_inbox(user_id,title,body) VALUES($1,'Released delivery',$2)",
          [uid, String(t.reference) + ' · ' + reason],
        );
        return { ok: true };
      });
    });
  }
  @Post(['courier/trips/:id/accept', 'courier/trips/:id/decline'])
  @HttpCode(200)
  decide(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const { offerId } = validate(
      z.strictObject({ offerId: z.uuid() }),
      req.body,
    );
    const accept = /\/accept\/?$/i.test(req.path);
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      return command(sql, req, uid, async () => {
        const s = await active(sql, uid);
        if (!s) throw new ForbiddenException();
        await sql.query('SELECT id FROM trips WHERE id=$1 FOR UPDATE', [id]);
        const [trip] = await candidates(sql, s, id);
        if (trip?.status !== 'OFFERED' || trip.offer_id !== offerId)
          throw new ConflictException();
        if (accept) {
          const { rows } = await sql.query(
            "UPDATE trips SET status='ACCEPTED',ride_slot=1,rider_fee=$3,shift_id=$2,accepted_at=now() WHERE id=$1 AND status='OFFERED' AND offer_until>clock_timestamp() RETURNING id",
            [id, s.id, trip.simulated ? null : feeCents()],
          );
          if (!rows.length) throw new ConflictException();
        } else {
          await sql.query(
            'UPDATE ride_dispatch SET until_at=now() WHERE offer_id=$1 AND shift_id=$2 AND until_at>now()',
            [offerId, s.id],
          );
          await sql.query(
            'INSERT INTO trip_declines(trip_id,shift_id,offer_id) VALUES($1,$2,$3)',
            [id, s.id, offerId],
          );
        }
        return { ok: true };
      });
    });
  }
  @Post([
    'business/orders/:reference/pickup-code',
    'business/orders/:reference/return-code',
    'orders/:reference/delivery-code',
  ])
  @HttpCode(200)
  issue(@Req() req: Request) {
    const kitchen = req.path.includes('/business/');
    const returning = req.path.replace(/\/$/, '').endsWith('/return-code');
    const pickup = kitchen && !returning;
    const action = returning ? 'return' : pickup ? 'pickup' : 'deliver';
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      if (kitchen) await business(sql, uid);
      const {
        rows: [trip],
      } = await sql.query(
        `SELECT t.id FROM trips t JOIN orders o ON t.reference=o.reference JOIN branches b ON b.id=o.branch_id JOIN restaurants r ON r.id=b.restaurant_id
WHERE t.reference=$1 AND ` +
          (returning
            ? "r.owner_id=$2 AND r.status='APPROVED' AND t.status='EXCEPTION' AND t.returning_at IS NOT NULL AND o.state='dispatched'"
            : pickup
              ? "r.owner_id=$2 AND r.status='APPROVED' AND t.status='ACCEPTED' AND o.state='ready'"
              : "o.user_id=$2 AND t.status='PICKED_UP' AND o.state='dispatched'") +
          ' FOR UPDATE OF t',
        [req.params.reference, uid],
      );
      if (!trip) throw new NotFoundException();
      let packageId: unknown = null;
      if (pickup) {
        const {
          rows: [next],
        } = await sql.query(
          'SELECT id FROM trip_packages WHERE trip_id=$1 AND collected_at IS NULL ORDER BY sequence LIMIT 1',
          [trip.id],
        );
        if (!next || (req.body?.packageId && req.body.packageId !== next.id))
          throw new ConflictException();
        packageId = next.id;
      }
      const qr =
          'yesride:' + action + ':' + randomBytes(24).toString('base64url'),
        pin = String(randomInt(100000, 1000000));
      const {
        rows: [c],
      } = await sql.query(
        `INSERT INTO trip_codes(trip_id,action,pin_hash,qr_hash,expires_at,package_id) VALUES($1,$2,$3,$4,now()+interval '2 minutes',$5)
ON CONFLICT(trip_id,action) DO UPDATE SET package_id=excluded.package_id,pin_hash=excluded.pin_hash,qr_hash=excluded.qr_hash,expires_at=excluded.expires_at,attempts=0,consumed_at=NULL RETURNING expires_at`,
        [
          trip.id,
          action,
          digestToken(String(trip.id) + action + pin),
          digestToken(qr),
          packageId,
        ],
      );
      return {
        action,
        packageId: packageId ?? undefined,
        qr,
        pin,
        expiresAt: c.expires_at,
      };
    });
  }
  @Post([
    'courier/packages/:id/pickup',
    'courier/stops/:id/deliver',
    'courier/stops/:id/return',
    'courier/stops/:id/fail',
  ])
  @HttpCode(200)
  async handoff(@Req() req: Request) {
    const action = req.path.replace(/\/$/, '').split('/').pop()!;
    const id = validate(z.uuid(), req.params.id);
    const cash = {
      cashCents: z.int32().positive().optional(),
      tipCents: z.int32().min(0).max(10000).optional(),
    };
    const data =
      action === 'fail'
        ? validate(
            z.strictObject({
              reason: z.enum([
                'no_answer',
                'wrong_address',
                'customer_did_not_pay',
                'refused',
                'inaccessible',
                'missing_items',
                'damaged',
                'return',
              ]),
              note: z.string().trim().max(500).optional(),
            }),
            req.body,
          )
        : validate(
            z.union([
              z.strictObject({ ...cash, pin: z.string().regex(/^\d{6}$/) }),
              z.strictObject({ ...cash, qr: z.string().min(1).max(200) }),
            ]),
            req.body,
          );
    const result = await this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      return command(
        sql,
        req,
        uid,
        async () => {
          const shift = await active(sql, uid);
          if (!shift) throw new ForbiddenException();
          if (shift.paused)
            throw new ConflictException('Dispatch safety pause');
          const pickup = action === 'pickup';
          const returning = action === 'return';
          const {
            rows: [trip],
          } = await sql.query(
            `SELECT t.*,o.payment,(SELECT (snapshot->>'total')::int FROM checkout_quotes WHERE id=o.quote_id) AS amount FROM trips t JOIN orders o ON t.reference=o.reference WHERE t.shift_id=$1 AND o.branch_id=$2 AND ` +
              (returning
                ? "t.stop_id=$3 AND t.status='EXCEPTION' AND t.returning_at IS NOT NULL AND o.state='dispatched'"
                : pickup
                  ? "EXISTS(SELECT FROM trip_packages p WHERE p.trip_id=t.id AND p.id=$3 AND p.collected_at IS NULL) AND t.status='ACCEPTED' AND o.state='ready'"
                  : "t.stop_id=$3 AND t.status='PICKED_UP' AND o.state='dispatched'") +
              ' FOR UPDATE OF t,o',
            [shift.id, shift.branch_id, id],
          );
          if (!trip) throw new ConflictException();
          if ('reason' in data) {
            await sql.query(
              `WITH issue AS (
                 INSERT INTO delivery_incidents(trip_id,report) VALUES($1,$2) RETURNING id
               )
               INSERT INTO account_notices(user_id,reference,event_key,incident_id)
               SELECT o.user_id,o.reference,'delivery-paused',issue.id
               FROM orders o CROSS JOIN issue WHERE o.reference=$3`,
              [trip.id, JSON.stringify(data), trip.reference],
            );
            await sql.query(
              "DELETE FROM trip_codes WHERE trip_id=$1 AND action='deliver'",
              [trip.id],
            );
            await sql.query(
              "UPDATE trips SET status='EXCEPTION',failure=$2 WHERE id=$1",
              [trip.id, JSON.stringify(data)],
            );
            return true;
          }
          const {
            rows: [proof],
          } = await sql.query(
            `UPDATE trip_codes SET attempts=attempts+1 WHERE trip_id=$1 AND action=$2 AND consumed_at IS NULL AND expires_at>clock_timestamp() AND attempts<5 AND (package_id IS NULL OR package_id=$5::uuid) RETURNING pin_hash=$3 OR qr_hash=$4 AS valid`,
            [
              trip.id,
              action,
              'pin' in data
                ? digestToken(String(trip.id) + action + data.pin)
                : null,
              'qr' in data ? digestToken(data.qr) : null,
              id,
            ],
          );
          if (!proof?.valid) return false;
          if (action === 'deliver' && trip.payment === 'cash_due') {
            if (!data.cashCents || data.cashCents !== trip.amount)
              throw new ConflictException('Exact cash confirmation required');
            await sql.query(
              'INSERT INTO ride_cash(reference,branch_id,user_id,cents,tip) VALUES($1,$2,$3,$4,$5)',
              [
                trip.reference,
                shift.branch_id,
                uid,
                trip.amount,
                data.tipCents ?? 0,
              ],
            );
            await sql.query(
              "UPDATE orders SET payment='paid' WHERE reference=$1",
              [trip.reference],
            );
          } else if (
            data.cashCents !== undefined ||
            data.tipCents !== undefined
          )
            throw new ConflictException('No cash due');
          await sql.query(
            'UPDATE trip_codes SET consumed_at=now() WHERE trip_id=$1 AND action=$2',
            [trip.id, action],
          );
          if (pickup) {
            const picked = await sql.query(
              'UPDATE trip_packages SET collected_at=now(),collected_by=$3 WHERE id=$1 AND trip_id=$2 AND collected_at IS NULL RETURNING id',
              [id, trip.id, shift.id],
            );
            if (!picked.rows.length) throw new ConflictException();
            if (
              (
                await sql.query(
                  'SELECT id FROM trip_packages WHERE trip_id=$1 AND collected_at IS NULL',
                  [trip.id],
                )
              ).rows.length
            )
              return true;
          }
          if (returning) {
            await sql.query(
              "UPDATE trips SET status='RETURNED',returned_at=now() WHERE id=$1",
              [trip.id],
            );
            await sql.query(
              "UPDATE delivery_incidents SET resolved_at=now(),resolution='Returned to branch',resolved_by=$2 WHERE trip_id=$1 AND resolved_at IS NULL",
              [trip.id, uid],
            );
            await sql.query(
              "UPDATE orders SET state='cancelled',payment=CASE WHEN payment='cash_due' THEN 'failed' ELSE payment END,version=version+1,cancellation=jsonb_build_object('reason','returned') WHERE reference=$1",
              [trip.reference],
            );
            return true;
          }
          await sql.query(
            pickup
              ? "UPDATE trips SET status='PICKED_UP',picked_up_at=now() WHERE id=$1"
              : "UPDATE trips SET status='DELIVERED',delivered_at=now() WHERE id=$1",
            [trip.id],
          );
          await sql.query(
            'UPDATE orders SET state=$2,version=version+1 WHERE reference=$1',
            [trip.reference, pickup ? 'dispatched' : 'delivered'],
          );
          return true;
        },
        { proof: digestToken(id + JSON.stringify(data)).toString('hex') },
      );
    });
    if (!result) throw new ForbiddenException('INVALID_CODE');
    return { ok: true };
  }
}
