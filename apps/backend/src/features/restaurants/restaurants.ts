import {
  expireBranchHolds,
  lockMarketChange,
  lockCheckout,
} from '../markets/market-lock.js';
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
import { business, name, version, reason, coverage } from '../markets/markets.js';

const branch = z.strictObject({
  name,
  cityId: z.uuid(),
  line: z.string().trim().min(1).max(500),
  point: z.strictObject({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
});
const kitchen = branch.extend({
  ovens: z
    .array(z.strictObject({ capacity: z.number().int().positive().max(10000) }))
    .min(1)
    .max(100),
});
const restaurant = kitchen.extend({
  phone: z.string().regex(/^\+[1-9]\d{6,14}$/),
  postalCode: z.string().optional(),
  deliveryNotes: z.string().optional(),
});
const fields =
  "data || jsonb_strip_nulls(jsonb_build_object('id',id,'ownerId',owner_id,'status',status,'reason',reason,'version',version)) AS item";
const branchFields =
  "data || jsonb_build_object('id',id,'restaurantId',restaurant_id,'zoneIds',zone_ids,'version',version) AS item";
const adminPath = 'admin/resources/restaurants',
  businessPath = 'business/restaurants';
export async function owner(sql: Sql, uid: string, id: string, live = false) {
  await business(sql, uid);
  const {
    rows: [row],
  } = await sql.query(
    'SELECT * FROM restaurants WHERE id=$1 AND owner_id=$2 FOR SHARE',
    [id, uid],
  );
  if (!row) throw new NotFoundException();
  if (
    live &&
    (row.status !== 'APPROVED' ||
      !(
        await coverage(
          sql,
          String(row.city_id),
          (row.data as z.infer<typeof restaurant>).point,
        )
      ).length)
  )
    throw new ForbiddenException();
  return row;
}
@Controller()
export class Restaurants {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get([adminPath, businessPath, adminPath + '/:id', businessPath + '/:id'])
  read(@Req() req: Request) {
    const admin = req.path.toLowerCase().includes('/admin/');
    const id = req.params.id ? validate(z.uuid(), req.params.id) : null;
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), admin);
      if (!admin) await business(sql, uid);
      const { rows } = await sql.query(
        'SELECT ' +
          fields +
          " FROM restaurants WHERE ($1::uuid IS NULL OR owner_id=$1) AND ($2::uuid IS NULL OR id=$2) ORDER BY data->>'name'",
        [admin ? null : uid, id],
      );
      if (id && !rows.length) throw new NotFoundException();
      return id ? rows[0].item : rows.map((r) => r.item);
    });
  }
  @Post([
    adminPath,
    businessPath,
    adminPath + '/:id/submit',
    businessPath + '/:id/submit',
    adminPath + '/:id/approve',
    adminPath + '/:id/reject',
  ])
  @HttpCode(200)
  create(@Req() req: Request) {
    return this.write(req);
  }
  @Put([adminPath + '/:id/owner', businessPath + '/:id'])
  edit(@Req() req: Request) {
    return this.write(req);
  }
  private write(req: Request) {
    const admin = req.path.toLowerCase().includes('/admin/');
    const id = req.params.id ? validate(z.uuid(), req.params.id) : null;
    const action = !id
      ? 'create'
      : !admin && req.method === 'PUT'
        ? 'edit'
        : req.path.toLowerCase().split('/').filter(Boolean).pop()!;
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), admin);
      if (!admin) await business(sql, uid);
      const work = async () => {
        const {
          rows: [old],
        } = await sql.query(
          'SELECT * FROM restaurants WHERE id=$1 FOR UPDATE',
          [id],
        );
        if (id && (!old || (!admin && old.owner_id !== uid)))
          throw new NotFoundException();
        if (id && old.version !== req.body?.expectedVersion)
          throw new ConflictException();
        let data = old?.data as z.infer<typeof restaurant>,
          state = 'DRAFT',
          ownerId = id ? old.owner_id : admin ? null : uid;
        if (action === 'create' || action === 'edit') {
          if (id && !['DRAFT', 'REJECTED'].includes(String(old.status)))
            throw new ConflictException();
          const values = { ...req.body };
          if (id) delete values.expectedVersion;
          data = validate(restaurant, values);
          if (
            !(
              await sql.query(
                "SELECT id FROM markets WHERE id=$1 AND kind='cities' AND status<>'ARCHIVED'",
                [data.cityId],
              )
            ).rows.length
          )
            throw new UnprocessableEntityException();
        } else if (action === 'owner') {
          const input = validate(
            z.strictObject({
              userId: z.uuid(),
              expectedVersion: version,
              reason,
            }),
            req.body,
          );
          if (!['DRAFT', 'REJECTED'].includes(String(old.status)))
            throw new ConflictException();
          await business(sql, input.userId);
          ownerId = input.userId;
        } else if (action === 'submit') {
          validate(z.strictObject({ expectedVersion: version }), req.body);
          if (typeof ownerId !== 'string' || !ownerId || !['DRAFT', 'REJECTED'].includes(String(old.status)))
            throw new ConflictException();
          await business(sql, ownerId);
          state = 'PENDING';
        } else {
          validate(
            z.strictObject({
              expectedVersion: version,
              reason: action === 'approve' ? reason.optional() : reason,
            }),
            req.body,
          );
          if (!admin || old.status !== 'PENDING') throw new ConflictException();
          if (action === 'approve') {
            await business(sql, String(ownerId));
            if (!(await coverage(sql, data.cityId, data.point)).length)
              throw new ConflictException('Outside active delivery zones');
            state = 'APPROVED';
          } else state = 'REJECTED';
        }
        const args = [
          ownerId,
          data.cityId,
          JSON.stringify(data),
          state,
          req.body.reason ?? null,
        ];
        const result = (
          await sql.query(
            (id
              ? 'UPDATE restaurants SET owner_id=$1,city_id=$2,data=$3,status=$4,reason=$5,version=version+1 WHERE id=$6'
              : 'INSERT INTO restaurants(owner_id,city_id,data,status,reason) VALUES($1,$2,$3,$4,$5)') +
              ' RETURNING ' +
              fields,
            id ? [...args, id] : args,
          )
        ).rows[0].item as { id: string; version: number };
        await sql.query(
          'INSERT INTO restaurant_history(restaurant_id,version,actor_id,action,reason,snapshot) VALUES($1,$2,$3,$4,$5,$6)',
          [
            result.id,
            result.version,
            uid,
            action,
            req.body.reason ?? null,
            JSON.stringify(result),
          ],
        );
        return result;
      };
      return req.method === 'POST' ? command(sql, req, uid, work) : work();
    });
  }
  @Post(adminPath + '/:id/branches')
  @HttpCode(200)
  addBranch(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id),
      data = validate(kitchen, req.body);
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return command(sql, req, uid, async () => {
        if (
          !(
            await sql.query(
              "SELECT id FROM restaurants WHERE id=$1 AND city_id=$2 AND status='APPROVED' FOR SHARE",
              [id, data.cityId],
            )
          ).rows.length
        )
          throw new ConflictException();
        return (
          await sql.query(
            'INSERT INTO branches(restaurant_id,data) VALUES($1,$2) RETURNING ' +
              branchFields,
            [id, JSON.stringify(data)],
          )
        ).rows[0].item;
      });
    });
  }
  @Get('admin/resources/branches/:id/zones')
  zones(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      await lockCheckout(sql);
      const {
        rows: [row],
      } = await sql.query(
        'SELECT data,version,zone_ids FROM branches WHERE id=$1',
        [id],
      );
      if (!row) throw new NotFoundException();
      const input = row.data as z.infer<typeof branch>;
      const allowed = await coverage(sql, input.cityId, input.point);
      const { rows } = await sql.query(
        `SELECT id,data->>'name' AS name,id=ANY($1::uuid[]) AS eligible,id=ANY($2::uuid[]) AS linked
        FROM markets WHERE kind='zones' AND parent_id=$3 AND (id=ANY($1::uuid[]) OR id=ANY($2::uuid[])) ORDER BY name,id`,
        [allowed, row.zone_ids, input.cityId],
      );
      return {
        branchId: id,
        cityId: input.cityId,
        version: row.version,
        zones: rows,
      };
    });
  }
  @Put('admin/resources/branches/:id/zones')
  link(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id),
      data = validate(
        z.strictObject({
          expectedVersion: version,
          zoneIds: z.array(z.uuid()),
        }),
        req.body,
      );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      await lockMarketChange(sql);
      const {
        rows: [b],
      } = await sql.query(
        'SELECT data,version,zone_ids FROM branches WHERE id=$1 FOR UPDATE',
        [id],
      );
      if (!b || b.version !== data.expectedVersion)
        throw new ConflictException();
      const input = b.data as z.infer<typeof branch>;
      const previous = b.zone_ids as string[];
      const allowed = await coverage(sql, input.cityId, input.point);
      if (
        data.zoneIds.some(
          (x) => !allowed.includes(x) && !previous.includes(x),
        ) ||
        new Set(data.zoneIds).size !== data.zoneIds.length
      )
        throw new UnprocessableEntityException();
      await expireBranchHolds(
        sql,
        id,
        previous.filter((x) => !data.zoneIds.includes(x)),
      );
      await sql.query(
        'INSERT INTO branch_zone_history(branch_id,version,actor_id,previous_ids,zone_ids) VALUES($1,$2,$3,$4,$5)',
        [id, data.expectedVersion + 1, uid, previous, data.zoneIds],
      );
      return (
        await sql.query(
          'UPDATE branches SET version=version+1,zone_ids=$2 WHERE id=$1 RETURNING ' +
            branchFields,
          [id, data.zoneIds],
        )
      ).rows[0].item;
    });
  }
  @Get(businessPath + '/:id/branches')
  branches(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    return this.db.transaction(async (sql) => {
      await owner(sql, await actor(sql, bearer(req), false), id);
      return (
        await sql.query(
          'SELECT ' + branchFields + ' FROM branches WHERE restaurant_id=$1',
          [id],
        )
      ).rows.map((r) => r.item);
    });
  }
}
