import {
  Controller,
  Get,
  Post,
  Req,
  Inject,
  ConflictException,
  HttpCode,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database } from '../../database.js';
import { actor, bearer, command } from '../../access.js';
import { business } from '../markets/markets.js';
import { rider } from '../delivery/courier.js';
import { validate } from '../identity/customer-auth.js';
import { authorized } from '../delivery/fleets.js';

const page = z.enum([
  'Home',
  'Performance',
  'Wallet',
  'Profile',
  'Help',
  'Alerts',
  'Schedule',
  'Vehicle',
  'Account',
  'Restaurants',
  'Settings',
  'Withdraw',
  'Income',
  'History',
  'Safety',
  'Feedback',
  'Transactions',
  'Offer',
  'Pickup',
  'Delivery',
  'Paused',
  'Return',
  'Menu',
  'Dish',
  'Basket',
  'Checkout',
  'Payment',
  'Order',
  'Orders',
  'Auth',
  'Notifications',
  'Address',
  'Favorites',
  'Other',
]);
const event = z.strictObject({
  session: z.uuid(),
  seq: z.int32().positive(),
  page,
  elapsedMs: z.int().min(0).max(3600000).optional(),
  action: z.enum([
    'add',
    'remove',
    'open-basket',
    'order',
    'pay',
    'search',
    'error',
    'request-error',
    'load',
    'feedback',
    'filter',
    'favorite',
    'cancel',
    'sign-in',
    'sign-out',
    'view',
    'accept',
    'batch',
    'decline',
    'pickup',
    'deliver',
    'return',
    'fail',
    'release',
    'safety',
    'profile',
    'ticket',
    'review',
    'payout',
    'deposit',
    'handover',
    'check-in',
    'check-out',
    'alert',
    'message',
  ]),
});
@Controller()
export class RideOperations {
  constructor(@Inject(Database) private db: Database) {}

  @Post(['courier/journey', 'account/journey'])
  @HttpCode(200)
  journey(@Req() req: Request) {
    const data = validate(event, req.body);
    return this.db.transaction(async (sql) => {
      const customer = req.path.includes('account/journey');
      const uid = customer
        ? await actor(sql, bearer(req), false)
        : await rider(sql, req);
      if (!customer) await authorized(sql, uid);
      await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        'journey:' + uid,
      ]);
      await sql.query(
        `INSERT INTO ride_journeys(user_id,session_id,seq,page,action,app,elapsed_ms)
       SELECT $1,$2,$3,$4,$5,$6,$7 WHERE (SELECT count(*) FROM ride_journeys WHERE user_id=$1 AND logged_at>now()-interval '1 minute')<120
       ON CONFLICT DO NOTHING`,
        [
          uid,
          data.session,
          data.seq,
          data.page,
          data.action,
          customer ? 'customer' : 'courier',
          data.elapsedMs ?? null,
        ],
      );
      return { ok: true };
    });
  }

  @Get('admin/yesride/journeys')
  async exportLog(@Req() req: Request) {
    const before = validate(
      z
        .string()
        .regex(/^[0-9]{1,18}$/)
        .optional(),
      req.query.before,
    );
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      return (
        await sql.query(
          `SELECT id::text AS cursor,user_id AS "userId",session_id AS session,seq,page,action,app,elapsed_ms AS "elapsedMs",logged_at AS "at"
       FROM ride_journeys WHERE logged_at>=now()-interval '30 days' AND ($1::bigint IS NULL OR id<$1) ORDER BY id DESC LIMIT 2000`,
          [before ?? null],
        )
      ).rows;
    });
  }

  @Post('courier/cash/:id/handover')
  @HttpCode(200)
  handover(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      return command(sql, req, uid, async () => {
        const { rows } = await sql.query(
          'UPDATE ride_cash SET handed_at=now() WHERE id=$1 AND user_id=$2 AND handed_at IS NULL RETURNING id',
          [id, uid],
        );
        if (!rows.length) throw new ConflictException();
        return { ok: true };
      });
    });
  }

  @Get(['business/ride-cash', 'admin/yesride/cash'])
  ledger(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const admin = req.path.includes('admin/yesride/');
      const uid = await actor(sql, bearer(req), admin);
      if (!admin) await business(sql, uid);
      return (
        await sql.query(
          `SELECT c.id,c.reference,c.cents,c.user_id AS "userId",a.name,b.data->>'name' AS branch,c.collected_at AS collected,c.handed_at AS handed,c.received_at AS received
       FROM ride_cash c JOIN branches b ON c.branch_id=b.id JOIN restaurants r ON b.restaurant_id=r.id JOIN accounts a ON c.user_id=a.id
       WHERE ($1::boolean OR (r.owner_id=$2 AND r.status='APPROVED')) AND (c.received_at IS NULL OR c.received_at>=now()-interval '30 days') ORDER BY c.collected_at DESC`,
          [admin, uid],
        )
      ).rows;
    });
  }

  @Post('business/ride-cash/:id/receive')
  @HttpCode(200)
  receive(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const { cents } = validate(
      z.strictObject({ cents: z.int32().positive() }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      await business(sql, uid);
      return command(sql, req, uid, async () => {
        const {
          rows: [row],
        } = await sql.query(
          `UPDATE ride_cash c SET received_at=now(),received_by=$1 FROM branches b JOIN restaurants r ON b.restaurant_id=r.id
         WHERE c.branch_id=b.id AND r.owner_id=$1 AND r.status='APPROVED' AND c.user_id<>$1 AND c.id=$2 AND c.cents=$3 AND c.handed_at IS NOT NULL AND c.received_at IS NULL RETURNING c.user_id,c.reference`,
          [uid, id, cents],
        );
        if (!row) throw new ConflictException();
        await sql.query(
          "INSERT INTO ride_inbox(user_id,title,body) VALUES($1,'Cash settled',$2)",
          [
            row.user_id,
            String(row.reference) + ' · Restaurant confirmed receipt.',
          ],
        );
        return { ok: true };
      });
    });
  }
}
