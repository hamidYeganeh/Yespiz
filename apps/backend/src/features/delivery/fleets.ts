import {
  Controller,
  HttpCode,
  Get,
  Post,
  Put,
  Inject,
  Req,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database, type Sql } from '../../database.js';
import { actor, bearer, command } from '../../access.js';
import { validate } from '../identity/customer-auth.js';
import { name, version, reason } from '../markets/markets.js';
import { owner } from '../restaurants/restaurants.js';
import { rider } from './courier.js';
import { links } from './fleet-view.js';

const route = 'business/restaurants/:rid/couriers';
const profile = z.strictObject({
  name,
  vehicleType: name,
  city: z.string().trim().max(80).optional(),
  emergencyContact: z
    .string()
    .trim()
    .regex(/^(?:[+]?[0-9 ()-]{6,24})?$/)
    .optional(),
  language: z.string().trim().max(40).optional(),
  model: z.string().max(100).optional(),
  plate: z.string().optional(),
  photo: z.string().optional(),
});
const branches = z
  .array(z.uuid())
  .min(1)
  .refine((a) => new Set(a).size === a.length);
export async function authorized(sql: Sql, uid: string) {
  if (
    !(
      await sql.query(
        `SELECT id FROM memberships WHERE user_id=$1 AND role='RIDER' AND status='ACTIVE' AND scope_type='account' FOR SHARE`,
        [uid],
      )
    ).rows.length
  )
    throw new ForbiddenException();
}
export async function checkBranches(sql: Sql, rid: string, ids: string[]) {
  const { rows } = await sql.query(
    `SELECT b.id FROM branches b WHERE b.restaurant_id=$1 AND b.id=ANY($2::uuid[]) AND EXISTS(SELECT FROM markets z WHERE z.id=ANY(b.zone_ids) AND z.status='ACTIVE' AND z.published) FOR SHARE`,
    [rid, ids],
  );
  if (rows.length !== ids.length) throw new UnprocessableEntityException();
}
async function card(sql: Sql, id: string) {
  return (
    await sql.query(
      `SELECT a.id AS "courierId",p.details->>'name' AS name,p.details->>'vehicleType' AS "vehicleType" FROM accounts a JOIN rider_profiles p ON a.id=p.user_id JOIN memberships m ON m.user_id=a.id WHERE a.id=$1 AND a.phone_verified_at IS NOT NULL AND a.disabled_at IS NULL AND m.role='RIDER' AND m.scope_type='account' AND m.status='ACTIVE'`,
      [id],
    )
  ).rows;
}
@Controller()
export class Fleets {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get('courier/profile')
  get(@Req() req: Request) {
    return this.profile(req);
  }
  @Put('courier/profile')
  put(@Req() req: Request) {
    return this.profile(req);
  }
  private profile(req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      await authorized(sql, uid);
      if (req.method === 'PUT') {
        const data = validate(profile, req.body);
        await sql.query(
          'INSERT INTO rider_profiles VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET details=rider_profiles.details||excluded.details',
          [uid, JSON.stringify(data)],
        );
      }
      return (
        await sql.query(
          `SELECT a.id AS "courierId",a.phone,coalesce(p.details->>'name',a.name) AS name,p.details->>'vehicleType' AS "vehicleType",p.details->>'city' AS city,p.details->>'language' AS language,p.details->>'emergencyContact' AS "emergencyContact",p.details->>'plate' AS plate,p.details->>'model' AS model,p.details->>'photo' AS photo,p.user_id IS NOT NULL AS complete FROM accounts a LEFT JOIN rider_profiles p ON p.user_id=a.id WHERE a.id=$1`,
          [uid],
        )
      ).rows.map((r) =>
        Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null)),
      )[0];
    });
  }
  @Get(['courier/invitations', 'courier/restaurants/memberships'])
  invitations(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      await authorized(sql, uid);
      return links(sql, uid, null);
    });
  }
  @Get([route, route + '/search'])
  list(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const rid = validate(z.uuid(), req.params.rid);
      await owner(sql, await actor(sql, bearer(req), false), rid);
      return req.path.endsWith('/search')
        ? card(sql, validate(z.uuid(), req.query.query))
        : links(sql, null, rid);
    });
  }
  @Post(route + '/invitations')
  @HttpCode(200)
  invite(@Req() req: Request) {
    const rid = validate(z.uuid(), req.params.rid);
    const input = validate(
      z.strictObject({
        courierId: z.uuid(),
        branchIds: branches,
        note: z.string().optional(),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      await owner(sql, uid, rid, true);
      return command(sql, req, uid, async () => {
        if (!(await card(sql, input.courierId)).length)
          throw new NotFoundException();
        await checkBranches(sql, rid, input.branchIds);
        const {
          rows: [row],
        } = await sql.query(
          'INSERT INTO fleets(restaurant_id,user_id,branch_ids,note) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',
          [rid, input.courierId, input.branchIds, input.note ?? null],
        );
        if (!row) throw new ConflictException();
        return (await links(sql, null, rid, String(row.id)))[0];
      });
    });
  }
  @Post([
    'courier/invitations/:id/accept',
    'courier/invitations/:id/decline',
    'courier/restaurants/memberships/:id/leave',
    route + '/:id/suspend',
  ])
  @HttpCode(200)
  decide(@Req() req: Request) {
    return this.update(req);
  }
  @Put(route + '/:id')
  assign(@Req() req: Request) {
    return this.update(req);
  }
  private update(req: Request) {
    const rid = req.params.rid ? validate(z.uuid(), req.params.rid) : null,
      id = validate(z.uuid(), req.params.id);
    const leave = req.path.endsWith('/leave'),
      edit = req.method === 'PUT',
      accept = req.path.endsWith('/accept');
    const schema = z.strictObject({ expectedVersion: version });
    const expected = validate(schema.passthrough(), req.body).expectedVersion;
    const ids = edit
      ? validate(schema.extend({ branchIds: branches }), req.body).branchIds
      : null;
    if (!edit) validate(rid ? schema.extend({ reason }) : schema, req.body);
    return this.db.transaction(async (sql) => {
      const uid = rid
        ? await actor(sql, bearer(req), false)
        : await rider(sql, req);
      if (rid) await owner(sql, uid, rid, edit);
      else await authorized(sql, uid);
      const work = async () => {
        const {
          rows: [f],
        } = await sql.query('SELECT * FROM fleets WHERE id=$1 FOR UPDATE', [
          id,
        ]);
        if (!f || (rid ? f.restaurant_id !== rid : f.user_id !== uid))
          throw new NotFoundException();
        if (
          f.version !== expected ||
          !(
            leave
              ? ['ACTIVE', 'INCOMPLETE', 'SUSPENDED']
              : rid
                ? ['ACTIVE', 'INCOMPLETE', 'INVITED']
                : ['INVITED']
          ).includes(String(f.status))
        )
          throw new ConflictException();
        const branchIds = ids ?? (f.branch_ids as string[]);
        if (accept || edit)
          await checkBranches(sql, String(f.restaurant_id), branchIds);
        if (
          (leave || (rid && f.status === 'ACTIVE')) &&
          (
            await sql.query(
              "SELECT id FROM courier_shifts WHERE fleet_id=$1 AND (status='ACTIVE' OR status='PLANNED' AND ends_at>now()) AND NOT (branch_id=ANY($2::uuid[]))",
              [id, edit ? branchIds : []],
            )
          ).rows.length
        )
          throw new ConflictException('OPEN_SHIFTS');
        const status = leave
          ? 'ENDED'
          : edit
            ? f.status
            : rid
              ? 'SUSPENDED'
              : accept
                ? 'ACTIVE'
                : 'DECLINED';
        await sql.query(
          'UPDATE fleets SET status=$2,version=version+1,branch_ids=$3 WHERE id=$1',
          [id, status, branchIds],
        );
        if (rid && !edit)
          await sql.query(
            "INSERT INTO access_history(actor_id,subject_id,action,role,reason) VALUES($1,$2,'SUSPEND_FLEET','RIDER',$3)",
            [uid, f.user_id, req.body.reason],
          );
        return (await links(sql, rid ? null : uid, rid, id))[0];
      };
      return edit ? work() : command(sql, req, uid, work);
    });
  }
}
