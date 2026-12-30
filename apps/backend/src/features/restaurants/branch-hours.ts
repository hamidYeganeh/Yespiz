import { ovenCapacity } from './oven-queue.js';
import {
  Controller,
  Get,
  Put,
  Inject,
  Req,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database, type Sql } from '../../database.js';
import { actor, bearer } from '../../access.js';
import { validate } from '../identity/customer-auth.js';
import { calendar } from './schedule.js';
import { owner } from './restaurants.js';

const adminPrefix = 'admin/resources/restaurants/:restaurantId/branches';
const businessPrefix = 'business/restaurants/:restaurantId/branches';
const gate = z.strictObject({
  expectedVersion: z.number().int().nonnegative(),
  reason: z.string().trim().min(1).max(500),
  paused: z.boolean(),
});
const form = gate.extend({
  schedule: calendar,
  travelMinutes: z.number().int().min(1).max(240).default(20),
  prepMinutes: z.number().int().min(1).max(1440),
});
async function hours(sql: Sql, restaurant: string, id?: string) {
  const { rows } = await sql.query(
    `SELECT b.id,b.data->'ovens' AS ovens,b.data->>'name' AS name,c.data->>'timezone' AS timezone,
 b.schedule,b.travel_minutes AS "travelMinutes",b.prep_minutes AS "prepMinutes",b.business_paused AS paused,b.admin_paused AS "adminPaused",b.hours_version AS version
 FROM branches b JOIN restaurants r ON b.restaurant_id=r.id JOIN markets c ON c.id=r.city_id
 WHERE r.id=$1 AND ($2::uuid IS NULL OR b.id=$2) ORDER BY name,b.id`,
    [restaurant, id ?? null],
  );
  for (const row of rows)
    if (row.prepMinutes)
      row.capacity = await ovenCapacity(sql, String(row.id), new Date());
  return rows;
}
@Controller()
export class BranchHours {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get([adminPrefix + '/hours', businessPrefix + '/hours'])
  read(@Req() req: Request) {
    const restaurant = validate(z.uuid(), req.params.restaurantId);
    const admin = req.path.toLowerCase().includes('/admin/');
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), admin);
      if (!admin) await owner(sql, uid, restaurant);
      return hours(sql, restaurant);
    });
  }
  @Put([adminPrefix + '/:branchId/pause', businessPrefix + '/:branchId/hours'])
  update(@Req() req: Request) {
    const restaurant = validate(z.uuid(), req.params.restaurantId);
    const branch = validate(z.uuid(), req.params.branchId);
    const admin = req.path.toLowerCase().includes('/admin/');
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), admin);
      if (!admin) await owner(sql, uid, restaurant);
      const {
        rows: [current],
      } = await sql.query(
        'SELECT hours_version FROM branches WHERE restaurant_id=$1 AND id=$2 FOR UPDATE',
        [restaurant, branch],
      );
      if (!current) throw new NotFoundException();
      const data = admin ? validate(gate, req.body) : validate(form, req.body);
      if (current.hours_version !== data.expectedVersion)
        throw new ConflictException();
      if (admin)
        await sql.query(
          'UPDATE branches SET admin_paused=$2,hours_version=hours_version+1 WHERE id=$1',
          [branch, data.paused],
        );
      else {
        const business = validate(form, req.body);
        await sql.query(
          'UPDATE branches SET schedule=$2,prep_minutes=$3,business_paused=$4,travel_minutes=$5,hours_version=hours_version+1 WHERE id=$1',
          [
            branch,
            JSON.stringify(business.schedule),
            business.prepMinutes,
            business.paused,
            business.travelMinutes,
          ],
        );
      }
      const [result] = await hours(sql, restaurant, branch);
      await sql.query(
        'INSERT INTO branch_hours_history(branch_id,version,actor_id,action,reason,snapshot) VALUES($1,$2,$3,$4,$5,$6)',
        [
          branch,
          result.version,
          uid,
          admin ? 'ADMIN_PAUSE' : 'BUSINESS_HOURS',
          data.reason,
          JSON.stringify(result),
        ],
      );
      return result;
    });
  }
}
