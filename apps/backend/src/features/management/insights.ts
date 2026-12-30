import { Controller, Get, Req, Inject } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database } from '../../database.js';
import { validate } from '../identity/customer-auth.js';
import { scope } from './scope.js';

const branches = `SELECT b.id,b.data->>'name' AS branch,r.data->>'name' AS restaurant FROM branches b JOIN restaurants r ON b.restaurant_id=r.id
 WHERE ($1::boolean OR (r.owner_id=$2 AND r.status='APPROVED')) AND ($3::uuid IS NULL OR b.id=$3)`;
const orders = `SELECT o.*,q.snapshot,t.id AS trip,t.status AS trip_state,t.picked_up_at,t.delivered_at,t.shift_id,
 a.branch,a.restaurant,v.rating,v.courier_rating,
 (SELECT h.created_at FROM order_history h WHERE h.reference=o.reference AND state='ready' ORDER BY version LIMIT 1) AS ready_at,
 (SELECT h.created_at FROM order_history h WHERE h.reference=o.reference AND state='preparing' ORDER BY version LIMIT 1) AS start_at,
 (SELECT f.passed FROM food_checks f WHERE f.reference=o.reference ORDER BY f.id DESC LIMIT 1) AS passed
 FROM orders o JOIN allowed a ON a.id=o.branch_id JOIN checkout_quotes q ON o.quote_id=q.id LEFT JOIN trips t ON t.reference=o.reference LEFT JOIN order_reviews v ON v.reference=o.reference
 WHERE o.created_at>=now()-$4::int*interval '1 day' AND NOT o.simulated AND o.state<>'pending'`;
@Controller()
export class Insights {
  constructor(@Inject(Database) private db: Database) {}
  @Get(['admin/insights', 'business/insights'])
  overview(@Req() req: Request) {
    const { branch, days } = validate(
      z.strictObject({
        branch: z.uuid().optional(),
        days: z.coerce.number().int().min(1).max(365).default(30),
      }),
      req.query,
    );
    return this.db.transaction(async (sql) => {
      // All widgets and exported rows must refer to the same point in time.
      await sql.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const { uid, admin } = await scope(sql, req);
      const query = async (q: string) =>
        (
          await sql.query(
            'WITH allowed AS (' +
              branches +
              '), cohort AS (' +
              orders +
              ') ' +
              q,
            [admin, uid, branch ?? null, days],
          )
        ).rows;
      const venues = await query(`SELECT a.*,
       count(o.reference)::int AS orders,count(*) FILTER(WHERE o.state='delivered')::int AS delivered,count(*) FILTER(WHERE o.state='cancelled')::int AS cancelled,
       count(*) FILTER(WHERE o.delay_minutes>0)::int AS delayed,
       coalesce(sum((o.snapshot->>'total')::int-o.refunded_minor) FILTER(WHERE o.state='delivered'),0)::bigint::text AS net,
       round(avg(o.rating),2)::float AS score,count(o.rating)::int AS reviews,
       round(avg(extract(epoch from (o.ready_at-o.start_at))/60),1)::float AS prep,
       count(o.passed)::int AS checks,count(*) FILTER(WHERE o.passed=false)::int AS holds,
       (SELECT count(*)::int FROM branch_inventory i WHERE i.branch_id=a.id AND (NOT i.available OR i.remaining=0 OR i.paused_until>now())) AS unavailable,
       (SELECT count(*)::int FROM kitchen_offers f JOIN orders x ON x.reference=f.reference WHERE NOT x.simulated AND f.branch_id=a.id AND f.status IN ('DECLINED','EXPIRED') AND f.created_at>=now()-$4::int*interval '1 day') AS missed
       FROM allowed a LEFT JOIN cohort o ON a.id=o.branch_id GROUP BY a.id,a.branch,a.restaurant ORDER BY delivered DESC,a.branch`);
      const couriers =
        await query(`SELECT s.user_id AS id,coalesce(p.details->>'name',u.name) AS name,
       count(*)::int AS assigned,count(*) FILTER(WHERE o.trip_state='DELIVERED')::int AS delivered,count(*) FILTER(WHERE o.trip_state='RETURNED')::int AS returned,
       count(*) FILTER(WHERE EXISTS(SELECT FROM delivery_incidents i WHERE i.trip_id=o.trip))::int AS incidents,
       round(avg(extract(epoch from (o.delivered_at-o.picked_up_at))/60),1)::float AS minutes,
       round(avg(o.courier_rating),2)::float AS score,count(o.courier_rating)::int AS reviews,
       count(*) FILTER(WHERE o.delivered_at<=(o.snapshot->>'promisedAt')::timestamptz)::int AS ontime,
       count(*) FILTER(WHERE o.delivered_at IS NOT NULL AND o.snapshot->>'promisedAt' IS NOT NULL)::int AS timed
       FROM cohort o JOIN courier_shifts s ON s.id=o.shift_id JOIN accounts u ON u.id=s.user_id LEFT JOIN rider_profiles p ON p.user_id=u.id GROUP BY s.user_id,u.name,p.details ORDER BY delivered DESC`);
      const recent =
        await query(`SELECT reference,restaurant,branch,state,rating,courier_rating AS "courierRating",passed,created_at AS at,
       (snapshot->>'total')::int AS cents,payment,delay_minutes AS delay FROM cohort ORDER BY created_at DESC LIMIT 500`);
      const customers = admin
        ? await query(`SELECT a.id,a.name,count(*)::int AS orders,max(o.created_at) AS latest,coalesce(sum((o.snapshot->>'total')::int-o.refunded_minor) FILTER(WHERE o.state='delivered'),0)::text AS spend,
       (SELECT count(*)::int FROM work_cases w WHERE w.customer=a.id AND state<>'resolved') AS issues,
       (SELECT state FROM support_threads t WHERE t.customer=a.id) AS support
       FROM cohort o JOIN accounts a ON o.user_id=a.id GROUP BY a.id,a.name ORDER BY latest DESC LIMIT 500`)
        : [];
      // Collapse custom and standard lines per order before averaging order-level ratings.
      const products = await query(`, lines AS (
        SELECT o.reference,o.branch_id,o.branch,o.rating,m.revision,p.sku,
          max(p.name) AS name,sum(p.qty) AS qty
        FROM cohort o JOIN checkout_quotes q ON q.id=o.quote_id JOIN checkout_matches m ON m.id=q.match_id
        CROSS JOIN LATERAL (
          SELECT key AS sku,value::int AS qty,NULL::text AS name FROM jsonb_each_text(o.snapshot->'items')
          UNION ALL SELECT line->>'id',(line->>'quantity')::int,line->>'name'
          FROM jsonb_array_elements(o.snapshot->'configuredItems') AS line
        ) p WHERE o.state='delivered' AND p.qty>0
        GROUP BY o.reference,o.branch_id,o.branch,o.rating,m.revision,p.sku
      ), totals AS (
        SELECT branch_id,branch,revision,sku,max(name) AS name,sum(qty)::int AS units,
          count(*)::int AS orders,count(rating)::int AS reviews,round(avg(rating),2)::float AS score
        FROM lines GROUP BY branch_id,branch,revision,sku ORDER BY units DESC,branch_id,sku,revision LIMIT 500
      )
      SELECT t.branch,t.revision,t.sku,t.units,t.orders,t.reviews,t.score,
        coalesce(t.name,(SELECT item->>'name' FROM jsonb_array_elements(c.items) AS item WHERE item->>'id'=t.sku LIMIT 1),t.sku) AS name
      FROM totals t LEFT JOIN catalog_releases c ON c.revision=t.revision ORDER BY units DESC,branch_id,sku,revision`);
      const food = await query(
        `SELECT o.reference,o.branch,f.seal,f.recipe,f.condition,f.passed,f.note,f.checked_at AS at FROM cohort o JOIN food_checks f ON f.reference=o.reference ORDER BY f.id DESC LIMIT 500`,
      );
      const satisfaction =
        admin && !branch
          ? (
              await sql.query(
                `SELECT customer,stars,category,note,created_at AS at FROM app_satisfaction WHERE created_at>=now()-$1::int*interval '1 day' ORDER BY created_at DESC LIMIT 500`,
                [days],
              )
            ).rows
          : [];
      const audience = admin
        ? (
            await query(`SELECT count(*)::int AS buyers,count(*) FILTER(WHERE purchases>1)::int AS repeat FROM
      (SELECT user_id,count(*) AS purchases FROM cohort WHERE state='delivered' GROUP BY user_id) x`)
          )[0]
        : null;
      const csat =
        admin && !branch
          ? (
              await sql.query(
                `SELECT count(*)::int AS samples,round(avg(stars),2)::float AS average,
      round(100.0*count(*) FILTER(WHERE stars>=4)/nullif(count(*),0),1)::float AS positive,
      count(*) FILTER(WHERE stars<=2)::int AS low FROM app_satisfaction WHERE created_at>=now()-$1::int*interval '1 day'`,
                [days],
              )
            ).rows[0]
          : null;
      return {
        venues,
        couriers,
        customers,
        recent,
        food,
        products,
        satisfaction,
        csat,
        audience,
      };
    });
  }
}
