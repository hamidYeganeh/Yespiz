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
import { Database, type Sql } from './database.js';
import { actor, bearer, command, digestToken } from './access.js';
import { rider } from './courier.js';
import { authorized } from './fleets.js';
import { business } from './markets.js';
import { validate } from './customer-auth.js';
async function active(sql: Sql, uid: string) {
  await authorized(sql, uid);
  const {
    rows: [s],
  } = await sql.query(
    `SELECT s.* FROM courier_shifts s JOIN fleets f ON f.id=s.fleet_id
WHERE s.user_id=$1 AND s.status='ACTIVE' AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids) FOR UPDATE OF s`,
    [uid],
  );
  return s;
}
// Use the same eligibility checks for the rider feed and the dispatch desk.
const eligibleOffer = `t.status='OFFERED' AND t.offer_until>clock_timestamp() AND o.state IN ('preparing','ready') AND s.ends_at>=GREATEST(now(),m.promised_at+o.delay_minutes*interval '1 minute')
 AND NOT EXISTS(SELECT FROM (${occupied}) h WHERE h.shift_id=s.id AND h.match_id<>m.id AND COALESCE((h.payload->>'scheduledAt')::timestamptz,now())<m.promised_at+o.delay_minutes*interval '1 minute')
 AND NOT EXISTS(SELECT FROM operation_events e JOIN courier_shifts old ON old.id=e.removed_shift WHERE e.reference=t.reference AND old.user_id=s.user_id)
 AND NOT EXISTS(SELECT FROM trip_declines d WHERE d.shift_id=s.id AND d.offer_id=t.offer_id)
 AND NOT EXISTS(SELECT FROM trips x WHERE x.shift_id=s.id AND x.status IN ('ACCEPTED','PICKED_UP','EXCEPTION'))
 AND NOT EXISTS(SELECT FROM oven_queue v WHERE v.reference=o.reference AND v.units>s.capacity)`;
async function candidates(sql: Sql, s: Record<string, unknown>, id?: string) {
  return (
    await sql.query(
      `SELECT t.*,(SELECT sender='support' FROM order_contacts WHERE reference=t.reference AND channel='courier' AND participant=(SELECT user_id FROM courier_shifts WHERE id=t.shift_id) ORDER BY id DESC LIMIT 1) AS waiting,o.branch_id,o.state,o.simulated,o.delay_minutes,m.promised_at+o.delay_minutes*interval '1 minute' AS deadline,b.data->>'name' AS branch_name,q.snapshot->>'destination' AS address,m.destination
 FROM trips t JOIN orders o ON t.reference=o.reference JOIN checkout_quotes q ON q.id=o.quote_id JOIN checkout_matches m ON m.id=q.match_id
 JOIN branches b ON b.id=o.branch_id JOIN courier_shifts s ON s.id=$1 AND s.branch_id=o.branch_id
 WHERE o.payment='paid' AND ($2::uuid IS NULL OR t.id=$2)
 AND ((t.shift_id=s.id AND t.status IN ('ACCEPTED','PICKED_UP','EXCEPTION')) OR
 (${eligibleOffer}))
 ORDER BY t.created_at` + (id ? ' FOR UPDATE OF t' : ''),
      [s.id, id ?? null],
    )
  ).rows;
}
@Controller()
export class Trips {
  constructor(@Inject(Database) private readonly db: Database) {}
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
 WHERE t.status='OFFERED' AND o.payment='paid' AND o.state IN ('preparing','ready')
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
          `SELECT i.id,i.report,i.reported_at AS "reportedAt",t.reference,b.data->>'name' AS "branchName",p.details->>'name' AS "courierName" FROM delivery_incidents i JOIN trips t ON i.trip_id=t.id JOIN courier_shifts s ON t.shift_id=s.id JOIN branches b ON s.branch_id=b.id JOIN rider_profiles p ON p.user_id=s.user_id WHERE i.resolved_at IS NULL ORDER BY i.reported_at`,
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
          "UPDATE trips SET status='PICKED_UP',failure=NULL WHERE id=$1 AND status='EXCEPTION' RETURNING id",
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
          'UPDATE trip_position SET lat=NULL,lng=NULL,observed_at=clock_timestamp() WHERE trip_id=$1',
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
      return (await candidates(sql, s)).map((t) => {
        const dest = t.destination as Record<string, unknown>;
        return {
          id: t.id,
          branchId: t.branch_id,
          branchName: t.branch_name,
          promisedAt: t.deadline,
          delayMinutes: t.delay_minutes,
          status: t.status,
          supportWaiting: t.waiting === true,
          offerId: t.status === 'OFFERED' ? t.offer_id : undefined,
          offerUntil: t.status === 'OFFERED' ? t.offer_until : undefined,
          ready: t.state === 'ready',
          simulated: t.simulated,
          stops: [
            {
              id: t.stop_id,
              reference: t.reference,
              packageIds: [t.package_id],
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
        const [trip] = await candidates(sql, s, id);
        if (trip?.status !== 'OFFERED' || trip.offer_id !== offerId)
          throw new ConflictException();
        if (accept) {
          const { rows } = await sql.query(
            "UPDATE trips SET status='ACCEPTED',shift_id=$2,accepted_at=now() WHERE id=$1 AND status='OFFERED' AND offer_until>clock_timestamp() RETURNING id",
            [id, s.id],
          );
          if (!rows.length) throw new ConflictException();
        } else
          await sql.query(
            'INSERT INTO trip_declines(trip_id,shift_id,offer_id) VALUES($1,$2,$3)',
            [id, s.id, offerId],
          );
        return { ok: true };
      });
    });
  }
  @Post([
    'business/orders/:reference/pickup-code',
    'orders/:reference/delivery-code',
  ])
  @HttpCode(200)
  issue(@Req() req: Request) {
    const pickup = req.path.includes('/business/');
    const action = pickup ? 'pickup' : 'deliver';
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      if (pickup) await business(sql, uid);
      const {
        rows: [trip],
      } = await sql.query(
        `SELECT t.id FROM trips t JOIN orders o ON t.reference=o.reference JOIN branches b ON b.id=o.branch_id JOIN restaurants r ON r.id=b.restaurant_id
WHERE t.reference=$1 AND ` +
          (pickup
            ? "r.owner_id=$2 AND r.status='APPROVED' AND t.status='ACCEPTED' AND o.state='ready'"
            : "o.user_id=$2 AND t.status='PICKED_UP' AND o.state='dispatched'") +
          ' FOR UPDATE OF t',
        [req.params.reference, uid],
      );
      if (!trip) throw new NotFoundException();
      const qr =
          'yesride:' + action + ':' + randomBytes(24).toString('base64url'),
        pin = String(randomInt(100000, 1000000));
      const {
        rows: [c],
      } = await sql.query(
        `INSERT INTO trip_codes(trip_id,action,pin_hash,qr_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '2 minutes')
ON CONFLICT(trip_id,action) DO UPDATE SET pin_hash=excluded.pin_hash,qr_hash=excluded.qr_hash,expires_at=excluded.expires_at,attempts=0,consumed_at=NULL RETURNING expires_at`,
        [
          trip.id,
          action,
          digestToken(String(trip.id) + action + pin),
          digestToken(qr),
        ],
      );
      return { action, qr, pin, expiresAt: c.expires_at };
    });
  }
  @Post([
    'courier/packages/:id/pickup',
    'courier/stops/:id/deliver',
    'courier/stops/:id/fail',
  ])
  @HttpCode(200)
  async handoff(@Req() req: Request) {
    const action = req.path.replace(/\/$/, '').split('/').pop()!;
    const id = validate(z.uuid(), req.params.id);
    const data =
      action === 'fail'
        ? validate(
            z.strictObject({
              reason: z.enum([
                'no_answer',
                'wrong_address',
                'damaged',
                'return',
              ]),
              note: z.string().trim().max(500).optional(),
            }),
            req.body,
          )
        : validate(
            z.union([
              z.strictObject({ pin: z.string().regex(/^\d{6}$/) }),
              z.strictObject({ qr: z.string().min(1).max(200) }),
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
          const pickup = action === 'pickup';
          const {
            rows: [trip],
          } = await sql.query(
            `SELECT t.* FROM trips t JOIN orders o ON t.reference=o.reference WHERE t.shift_id=$1 AND o.branch_id=$2 AND ` +
              (pickup
                ? "t.package_id=$3 AND t.status='ACCEPTED' AND o.state='ready'"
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
            `UPDATE trip_codes SET attempts=attempts+1 WHERE trip_id=$1 AND action=$2 AND consumed_at IS NULL AND expires_at>clock_timestamp() AND attempts<5 RETURNING pin_hash=$3 OR qr_hash=$4 AS valid`,
            [
              trip.id,
              action,
              'pin' in data
                ? digestToken(String(trip.id) + action + data.pin)
                : null,
              'qr' in data ? digestToken(data.qr) : null,
            ],
          );
          if (!proof?.valid) return false;
          await sql.query(
            'UPDATE trip_codes SET consumed_at=now() WHERE trip_id=$1 AND action=$2',
            [trip.id, action],
          );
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
