import { hasCommitment } from './supply.js';
import {
  Controller,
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
import { owner } from '../restaurants/restaurants.js';
import { rider } from './courier.js';
import { authorized, checkBranches } from './fleets.js';
import { validate } from '../identity/customer-auth.js';
const root = 'business/restaurants/:rid/couriers/:fleetId/shifts';
const attendance = 'courier/shifts';
const reason = z.string().trim().min(1).max(500);
const version = z.number().int().positive();
const plan = z.strictObject({
  branchId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  declineLimit: z.number().int().positive().max(1000).nullable().optional(),
  capacity: z.number().int().min(1).max(100),
  transferMinutes: z.number().int().min(1).max(480),
  reason,
});
const fields = `SELECT s.id,EXISTS(SELECT FROM ride_safety h WHERE h.shift_id=s.id AND h.resolved_at IS NULL) AS "safetyPaused",s.decline_limit AS "declineLimit",
 (SELECT count(*)::int FROM trips t WHERE t.shift_id=s.id AND t.status='DELIVERED') AS "deliveredCount",
 (SELECT count(*)::int FROM trips t WHERE t.shift_id=s.id AND t.status='RETURNED') AS "returnedCount",
 (SELECT count(*)::int FROM delivery_incidents i JOIN trips t ON t.id=i.trip_id WHERE t.shift_id=s.id) AS "incidentCount",
 (SELECT count(*)::int FROM trip_declines d WHERE d.shift_id=s.id) AS "declinedCount",
 (s.status='PLANNED' AND now()>=s.starts_at AND now()<s.ends_at) AS "canCheckIn",s.branch_id AS "branchId",b.data->>'name' AS "branchName",b.data->'point' AS "branchPoint",r.data->>'name' AS "restaurantName",c.data->>'timezone' AS timezone,s.status,s.version,s.capacity,s.transfer_minutes AS "transferMinutes",s.starts_at AS "startsAt",s.ends_at AS "endsAt",s.checked_in AS "checkedIn",s.checked_out AS "checkedOut"
 FROM courier_shifts s JOIN branches b ON b.id=s.branch_id JOIN restaurants r ON r.id=b.restaurant_id JOIN markets c ON c.id=r.city_id JOIN fleets f ON f.id=s.fleet_id`;
async function audit(sql: Sql, id: string, uid: string, note: string) {
  const {
    rows: [row],
  } = await sql.query(fields + ' WHERE s.id=$1', [id]);
  await sql.query(
    'INSERT INTO shift_events(shift_id,version,actor_id,reason,snapshot) VALUES($1,$2,$3,$4,$5)',
    [id, row.version, uid, note, JSON.stringify(row)],
  );
  return row;
}
async function fleet(sql: Sql, req: Request, uid: string) {
  const rid = validate(z.uuid(), req.params.rid),
    id = validate(z.uuid(), req.params.fleetId);
  await owner(sql, uid, rid);
  const {
    rows: [f],
  } = await sql.query(
    "SELECT user_id,branch_ids FROM fleets WHERE id=$1 AND restaurant_id=$2 AND status='ACTIVE' FOR UPDATE",
    [id, rid],
  );
  if (!f) throw new NotFoundException();
  return {
    rid,
    id,
    user: String(f.user_id),
    branches: f.branch_ids as string[],
  };
}
async function lock(sql: Sql, user: string) {
  await sql.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('courier-shift:'||$1,0))",
    [user],
  );
}
@Controller()
export class Shifts {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get([root, attendance])
  list(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      let filter: string, id: string;
      if (req.params.rid) {
        id = (await fleet(sql, req, await actor(sql, bearer(req), false))).id;
        filter = 's.fleet_id=$1';
      } else {
        id = await rider(sql, req);
        await authorized(sql, id);
        filter =
          "s.user_id=$1 AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids)";
      }
      return (
        await sql.query(
          fields +
            ' WHERE ' +
            filter +
            " AND (s.ends_at>now()-interval '1 day' OR s.status='ACTIVE') ORDER BY s.starts_at",
          [id],
        )
      ).rows;
    });
  }
  @Post([root, root + '/:id/reschedule', root + '/:id/cancel'])
  @HttpCode(200)
  schedule(@Req() req: Request) {
    const id = req.params.id ? validate(z.uuid(), req.params.id) : null;
    const cancel = /\/cancel\/?$/i.test(req.path);
    const data = cancel
      ? validate(z.strictObject({ expectedVersion: version, reason }), req.body)
      : validate(
          id ? plan.extend({ expectedVersion: version }) : plan,
          req.body,
        );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const f = await fleet(sql, req, uid);
      return command(sql, req, uid, async () => {
        await lock(sql, f.user);
        if (id) {
          const { rows } = await sql.query(
            "SELECT id FROM courier_shifts WHERE id=$1 AND fleet_id=$2 AND version=$3 AND status='PLANNED' FOR UPDATE",
            [id, f.id, req.body.expectedVersion],
          );
          if (!rows.length || (await hasCommitment(sql, id)))
            throw new ConflictException();
          await sql.query('DELETE FROM shift_challenges WHERE shift_id=$1', [
            id,
          ]);
        }
        if (!('branchId' in data)) {
          await sql.query(
            "UPDATE courier_shifts SET status='CANCELLED',version=version+1 WHERE id=$1",
            [id],
          );
          return audit(sql, id!, uid, data.reason);
        }
        await authorized(sql, f.user);
        if (!f.branches.includes(data.branchId)) throw new ForbiddenException();
        await owner(sql, uid, f.rid, true);
        await checkBranches(sql, f.rid, [data.branchId]);
        const start = new Date(data.startsAt),
          end = new Date(data.endsAt);
        if (
          end <= start ||
          end.getTime() <= Date.now() ||
          start.getTime() < Date.now() - 900000
        )
          throw new ConflictException('INVALID_INTERVAL');
        const { rows } = await sql.query(
          `SELECT id FROM courier_shifts WHERE user_id=$1 AND id IS DISTINCT FROM $2::uuid AND status<>'CANCELLED'
AND starts_at<$4::timestamptz+CASE WHEN branch_id=$5 THEN interval '0' ELSE transfer_minutes*interval '1 minute' END
AND COALESCE(checked_out,ends_at)>$3::timestamptz-CASE WHEN branch_id=$5 THEN interval '0' ELSE $6::int*interval '1 minute' END`,
          [f.user, id, start, end, data.branchId, data.transferMinutes],
        );
        if (rows.length) throw new ConflictException('SHIFT_OVERLAP');
        const args = [
          data.branchId,
          start,
          end,
          data.capacity,
          data.transferMinutes,
        ];
        const {
          rows: [shift],
        } = id
          ? await sql.query(
              'UPDATE courier_shifts SET branch_id=$1,starts_at=$2,ends_at=$3,capacity=$4,transfer_minutes=$5,decline_limit=CASE WHEN $8 THEN $7 ELSE decline_limit END,version=version+1 WHERE id=$6 RETURNING id',
              [
                ...args,
                id,
                data.declineLimit ?? null,
                data.declineLimit !== undefined,
              ],
            )
          : await sql.query(
              'INSERT INTO courier_shifts(branch_id,starts_at,ends_at,capacity,transfer_minutes,user_id,fleet_id,decline_limit) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
              [...args, f.user, f.id, data.declineLimit ?? null],
            );
        return audit(sql, String(shift.id), uid, data.reason);
      });
    });
  }
  @Post(root + '/:id/code')
  @HttpCode(200)
  code(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const data = validate(
      z.strictObject({ expectedVersion: version }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const f = await fleet(sql, req, await actor(sql, bearer(req), false));
      const {
        rows: [s],
      } = await sql.query(
        "SELECT status FROM courier_shifts WHERE id=$1 AND fleet_id=$2 AND version=$3 AND (status='ACTIVE' OR status='PLANNED' AND now()>=starts_at AND now()<ends_at) FOR UPDATE",
        [id, f.id, data.expectedVersion],
      );
      if (!s) throw new ConflictException();
      const action = s.status === 'ACTIVE' ? 'check-out' : 'check-in';
      const qr =
          'yesride:' + action + ':' + randomBytes(24).toString('base64url'),
        pin = String(randomInt(100000, 1000000));
      const {
        rows: [c],
      } = await sql.query(
        `INSERT INTO shift_challenges(shift_id,action,qr_hash,pin_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '90 seconds') ON CONFLICT(shift_id) DO UPDATE SET action=excluded.action,qr_hash=excluded.qr_hash,pin_hash=excluded.pin_hash,expires_at=excluded.expires_at,attempts=0,consumed_at=NULL RETURNING expires_at`,
        [id, action, digestToken(qr), digestToken(id + pin)],
      );
      return { action, qr, pin, expiresAt: c.expires_at };
    });
  }
  @Post([attendance + '/:id/check-in', attendance + '/:id/check-out'])
  @HttpCode(200)
  async attend(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const proof = validate(
      z.union([
        z.strictObject({ pin: z.string().regex(/^\d{6}$/) }),
        z.strictObject({ qr: z.string().min(1).max(200) }),
      ]),
      req.body,
    );
    const enter = /\/check-in\/?$/i.test(req.path);
    const action = enter ? 'check-in' : 'check-out';
    const result = await this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      await authorized(sql, uid);
      return command(
        sql,
        req,
        uid,
        async () => {
          await lock(sql, uid);
          const {
            rows: [s],
          } = await sql.query(
            `SELECT s.*,f.restaurant_id FROM courier_shifts s JOIN fleets f ON f.id=s.fleet_id WHERE s.id=$1 AND s.user_id=$2 AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids) AND s.status=$3 AND (s.status='ACTIVE' OR now()>=s.starts_at AND now()<s.ends_at) FOR UPDATE OF s`,
            [id, uid, enter ? 'PLANNED' : 'ACTIVE'],
          );
          if (!s) throw new ConflictException();
          if (!enter && (await hasCommitment(sql, id)))
            throw new ConflictException('RESERVED_SHIFT');
          if (
            !enter &&
            (
              await sql.query(
                "SELECT id FROM trips WHERE shift_id=$1 AND status IN ('ACCEPTED','PICKED_UP','EXCEPTION')",
                [id],
              )
            ).rows.length
          )
            throw new ConflictException('OPEN_TRIP');
          if (enter) {
            await checkBranches(sql, String(s.restaurant_id), [
              String(s.branch_id),
            ]);
            if (
              (
                await sql.query(
                  "SELECT id FROM courier_shifts WHERE user_id=$1 AND (status='ACTIVE' OR branch_id<>$2 AND checked_out>now()-$3::int*interval '1 minute')",
                  [uid, s.branch_id, s.transfer_minutes],
                )
              ).rows.length
            )
              throw new ConflictException();
          }
          const {
            rows: [challenge],
          } = await sql.query(
            `UPDATE shift_challenges SET attempts=attempts+1 WHERE shift_id=$1 AND action=$2 AND expires_at>clock_timestamp() AND attempts<5 AND consumed_at IS NULL RETURNING qr_hash=$3 OR pin_hash=$4 AS valid`,
            [
              id,
              action,
              'qr' in proof ? digestToken(proof.qr) : null,
              'pin' in proof ? digestToken(id + proof.pin) : null,
            ],
          );
          if (!challenge?.valid) return null;
          await sql.query(
            'UPDATE shift_challenges SET consumed_at=now() WHERE shift_id=$1',
            [id],
          );
          await sql.query(
            enter
              ? "UPDATE courier_shifts SET checked_in=now(),status='ACTIVE',version=version+1 WHERE id=$1"
              : "UPDATE courier_shifts SET checked_out=now(),status='ENDED',version=version+1 WHERE id=$1",
            [id],
          );
          return audit(sql, id, uid, action);
        },
        { proof: digestToken(id + JSON.stringify(proof)).toString('hex') },
      );
    });
    if (!result) throw new ForbiddenException('INVALID_CODE');
    return result;
  }
}
