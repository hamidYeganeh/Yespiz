import {
  Controller,
  Get,
  Post,
  Put,
  Req,
  Inject,
  ConflictException,
  NotFoundException,
  HttpCode,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { actor, bearer, command } from '../../access.js';
import { Database, type Sql } from '../../database.js';
import { validate } from '../identity/customer-auth.js';
import { rider } from '../delivery/courier.js';
import { authorized } from '../delivery/fleets.js';
import { available } from './ride-tools.js';

async function owner(sql: Sql, req: Request) {
  const uid = await rider(sql, req);
  await authorized(sql, uid);
  return uid;
}
async function balance(sql: Sql, uid: string) {
  const {
    rows: [row],
  } = await sql.query(
    `SELECT
 COALESCE((SELECT sum(cents) FROM ride_entries WHERE user_id=$1),0) AS total,
 COALESCE((SELECT sum(cents) FROM ride_payouts WHERE user_id=$1 AND status='pending'),0) AS held`,
    [uid],
  );
  const total = Number(row.total),
    held = Number(row.held);
  return { total, held, available: available(total, held), currency: 'EUR' };
}
async function lock(sql: Sql, uid: string) {
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 52))', [
    uid,
  ]);
}
const amount = z.int32().positive();
const note = z.string().trim().min(3).max(240);
const method = z.enum(['branch', 'bank']).default('bank');
const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('forward'), id: z.uuid() }),
  z.strictObject({
    action: z.literal('remind'),
    userId: z.uuid(),
    dueAt: z.iso.datetime({ offset: true }),
    description: note,
  }),
  z.strictObject({ action: z.literal('clear-reminder'), userId: z.uuid() }),
  z.strictObject({
    action: z.literal('reconcile'),
    id: z.uuid(),
    status: z.enum(['paid', 'rejected']),
    receipt: note,
  }),
  z.strictObject({ action: z.literal('reply'), id: z.uuid(), reply: note }),
  z.strictObject({
    action: z.literal('settle'),
    id: z.uuid(),
    status: z.enum(['paid', 'rejected']),
    receipt: note,
  }),
  z.strictObject({
    action: z.literal('bonus'),
    userId: z.uuid(),
    cents: amount,
    description: note,
  }),
  z.strictObject({
    action: z.literal('adjustment'),
    category: z
      .enum(['damage', 'service', 'correction', 'cash', 'late', 'cancellation'])
      .optional(),
    userId: z.uuid(),
    cents: z.int32().refine((n) => n !== 0),
    description: note,
  }),
]);

@Controller()
export class RideDesk {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Get('courier/release')
  release() {
    const url = process.env.YESRIDE_UPDATE_URL;
    const minimum = Number(process.env.YESRIDE_MIN_BUILD);
    return {
      minimum: Number.isSafeInteger(minimum) && minimum > 0 ? minimum : 0,
      url: url && url.startsWith('https://') ? url : null,
    };
  }

  @Get('courier/dashboard')
  dashboard(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await owner(sql, req);
      const get = async (q: string) => (await sql.query(q, [uid])).rows;
      const history =
        await get(`SELECT t.id,t.reference,t.status,t.accepted_at AS "acceptedAt",t.picked_up_at AS "pickedAt",
   coalesce(t.delivered_at,t.returned_at) AS time,b.data->>'name' AS branch,o.simulated,r.stars,e.cents,
   (SELECT count(*)::int FROM trip_packages WHERE trip_id=t.id) AS packages
   FROM trips t JOIN courier_shifts s ON s.id=t.shift_id JOIN branches b ON b.id=s.branch_id
   JOIN orders o ON o.reference=t.reference LEFT JOIN ride_reviews r ON r.trip_id=t.id LEFT JOIN ride_entries e ON e.trip_id=t.id
   WHERE s.user_id=$1 AND t.status IN ('DELIVERED','RETURNED') ORDER BY time DESC`);
      const entries = await get(
        `SELECT id,kind,category,deposit_id AS "depositId",cents,description,created_at AS time,payout_id AS "payoutId",trip_id AS "tripId" FROM ride_entries WHERE user_id=$1 ORDER BY created_at DESC`,
      );
      const deposits = await get(
        `SELECT id,cents,method,status,receipt,created_at AS time,resolved_at AS "resolvedAt" FROM ride_deposits WHERE user_id=$1 ORDER BY created_at DESC`,
      );
      const payouts = await get(
        `SELECT id,cents,method,status,receipt,forwarded_at AS "forwardedAt",created_at AS time,resolved_at AS "resolvedAt" FROM ride_payouts WHERE user_id=$1 ORDER BY created_at DESC`,
      );
      const notices = await get(
        `SELECT id,title,body,created_at AS time,read_at IS NULL AS fresh FROM ride_inbox WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,
      );
      const tickets = await get(
        `SELECT id,subject,body,reply,created_at AS time FROM ride_tickets WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,
      );
      return {
        history,
        announcement:(await sql.query(`SELECT headline,message FROM (SELECT * FROM content_versions WHERE slot='courier' AND locale='en' AND action<>'draft' ORDER BY version DESC LIMIT 1) v WHERE action='publish' AND (expires_at IS NULL OR expires_at>now())`)).rows[0]??null,
        cash: await get(
          `SELECT c.id,c.reference,c.cents,c.tip,c.handed_at AS "handedAt",c.received_at AS "receivedAt",b.data->>'name' AS branch FROM ride_cash c JOIN branches b ON b.id=c.branch_id WHERE c.user_id=$1 AND (c.received_at IS NULL OR c.received_at>now()-interval '30 days') ORDER BY c.collected_at DESC`,
        ),
        rating: (
          await get(
            `SELECT round(avg(r.courier_rating),1)::float AS score,count(*)::int AS count FROM order_reviews r JOIN trips t ON t.reference=r.reference JOIN courier_shifts s ON s.id=t.shift_id WHERE s.user_id=$1 AND r.courier_rating IS NOT NULL AND t.status='DELIVERED'`,
          )
        )[0],
        entries,
        payouts,
        deposits,
        notices,
        tickets,
        reminder:
          (
            await get(
              'SELECT due_at AS "dueAt", due_at<now() AS overdue,description FROM ride_reminders WHERE user_id=$1',
            )
          )[0] ?? null,
        wallet: await balance(sql, uid),
      };
    });
  }

  @Put('courier/notices/read')
  read(@Req() req: Request) {
    const { ids } = validate(
      z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await owner(sql, req);
      await sql.query(
        'UPDATE ride_inbox SET read_at=now() WHERE user_id=$1 AND id=ANY($2::uuid[]) AND read_at IS NULL',
        [uid, ids],
      );
      return { ok: true };
    });
  }

  @Post('courier/deposits')
  @HttpCode(200)
  deposit(@Req() req: Request) {
    const data = validate(z.strictObject({ cents: amount, method }), req.body);
    return this.db.transaction(async (sql) => {
      const uid = await owner(sql, req);
      return command(sql, req, uid, async () => {
        const {
          rows: [result],
        } = await sql.query(
          'INSERT INTO ride_deposits(user_id,cents,method) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id,status,cents',
          [uid, data.cents, data.method],
        );
        if (!result) throw new ConflictException('Deposit pending');
        return result;
      });
    });
  }

  @Post('courier/payouts')
  @HttpCode(200)
  withdraw(@Req() req: Request) {
    const { cents, method: via } = validate(
      z.strictObject({ cents: amount, method }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await owner(sql, req);
      return command(sql, req, uid, async () => {
        await lock(sql, uid);
        if (cents > (await balance(sql, uid)).available)
          throw new ConflictException('Insufficient funds');
        return (
          await sql.query(
            'INSERT INTO ride_payouts(user_id,cents,method) VALUES($1,$2,$3) RETURNING id,status,cents',
            [uid, cents, via],
          )
        ).rows[0];
      });
    });
  }

  @Post('courier/tickets')
  ticket(@Req() req: Request) {
    const data = validate(
      z.strictObject({
        subject: z.enum(['Account', 'Payment', 'Delivery', 'Safety', 'Other']),
        body: z.string().trim().min(3).max(1000),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      return command(
        sql,
        req,
        uid,
        async () =>
          (
            await sql.query(
              'INSERT INTO ride_tickets(user_id,subject,body) VALUES($1,$2,$3) RETURNING id',
              [uid, data.subject, data.body],
            )
          ).rows[0],
      );
    });
  }

  @Post('courier/reviews')
  review(@Req() req: Request) {
    const data = validate(
      z.strictObject({
        tripId: z.uuid(),
        stars: z.int().min(1).max(5),
        note: z.string().trim().max(500),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await owner(sql, req);
      return command(sql, req, uid, async () => {
        const result = await sql.query(
          `INSERT INTO ride_reviews(trip_id,stars,note)
     SELECT t.id,$3,$4 FROM trips t JOIN courier_shifts s ON s.id=t.shift_id WHERE t.id=$1 AND s.user_id=$2 AND t.status='DELIVERED'
     ON CONFLICT DO NOTHING RETURNING trip_id`,
          [data.tripId, uid, data.stars, data.note],
        );
        if (!result.rows.length) throw new ConflictException();
        return { ok: true };
      });
    });
  }

  @Get(['courier/orders/:reference/chat', 'account/orders/:reference/chat'])
  messages(@Req() req: Request) {
    return this.chat(req, false);
  }
  @Post(['courier/orders/:reference/chat', 'account/orders/:reference/chat'])
  message(@Req() req: Request) {
    return this.chat(req, true);
  }
  private chat(req: Request, write: boolean) {
    return this.db.transaction(async (sql) => {
      const courier = req.path.includes('/courier/');
      const uid = courier
        ? await owner(sql, req)
        : await actor(sql, bearer(req), false);
      const {
        rows: [t],
      } = await sql.query(
        `SELECT t.id,t.shift_id,t.offer_id FROM trips t JOIN orders o ON o.reference=t.reference
    JOIN courier_shifts s ON s.id=t.shift_id JOIN fleets f ON f.id=s.fleet_id
    WHERE t.reference=$1 AND t.status='PICKED_UP' AND NOT EXISTS(SELECT FROM accounts a WHERE a.id=s.user_id AND a.disabled_at IS NOT NULL) AND o.state='dispatched' AND s.status='ACTIVE' AND f.status='ACTIVE'
    AND s.branch_id=ANY(f.branch_ids) AND s.branch_id=o.branch_id AND ` +
          (courier ? 's.user_id' : 'o.user_id') +
          '=$2 FOR SHARE OF t,s,f',
        [req.params.reference, uid],
      );
      if (!t) throw new NotFoundException();
      if (!write)
        return {
          context: t.offer_id,
          messages: (
            await sql.query(
              'SELECT id::text,sender,body AS text,created_at AS time FROM ride_messages WHERE trip_id=$1 AND shift_id=$2 ORDER BY id',
              [t.id, t.shift_id],
            )
          ).rows,
        };
      const data = validate(
        z.strictObject({
          text: z.string().trim().min(1).max(1000),
          context: z.uuid(),
        }),
        req.body,
      );
      if (data.context !== t.offer_id) throw new ConflictException();
      return command(
        sql,
        req,
        uid,
        async () =>
          (
            await sql.query(
              'INSERT INTO ride_messages(trip_id,shift_id,sender,body) VALUES($1,$2,$3,$4) RETURNING id::text',
              [t.id, t.shift_id, courier ? 'courier' : 'customer', data.text],
            )
          ).rows[0],
      );
    });
  }

  @Get('admin/yesride')
  desk(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      return {
        tickets: (
          await sql.query(
            'SELECT * FROM ride_tickets WHERE answered_at IS NULL ORDER BY created_at',
          )
        ).rows,
        deposits: (
          await sql.query(
            "SELECT * FROM ride_deposits WHERE status='pending' ORDER BY created_at",
          )
        ).rows,
        payouts: (
          await sql.query(
            "SELECT * FROM ride_payouts WHERE status='pending' ORDER BY created_at",
          )
        ).rows,
      };
    });
  }
  @Post('admin/yesride')
  @HttpCode(200)
  resolve(@Req() req: Request) {
    const d = validate(action, req.body);
    return this.db.transaction(async (sql) => {
      const admin = await actor(sql, bearer(req), true);
      return command(sql, req, admin, async () => {
        if (d.action === 'forward') {
          const {
            rows: [payment],
          } = await sql.query(
            "UPDATE ride_payouts SET forwarded_at=now(),forwarded_by=$2 WHERE id=$1 AND status='pending' AND forwarded_at IS NULL RETURNING user_id",
            [d.id, admin],
          );
          if (!payment) throw new ConflictException();
          await sql.query(
            "INSERT INTO ride_inbox(user_id,title,body) VALUES($1,'Withdrawal update','Your withdrawal has been forwarded for settlement.')",
            [payment.user_id],
          );
        } else if (d.action === 'remind') {
          await authorized(sql, d.userId);
          await sql.query(
            'INSERT INTO ride_reminders(user_id,due_at,description,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET due_at=EXCLUDED.due_at,description=EXCLUDED.description,updated_by=EXCLUDED.updated_by',
            [d.userId, d.dueAt, d.description, admin],
          );
          await sql.query(
            "INSERT INTO ride_inbox(user_id,title,body) VALUES($1,'Wallet reminder',$2)",
            [d.userId, d.description],
          );
        } else if (d.action === 'clear-reminder') {
          await sql.query('DELETE FROM ride_reminders WHERE user_id=$1', [
            d.userId,
          ]);
        } else if (d.action === 'reply') {
          const {
            rows: [ticket],
          } = await sql.query(
            'UPDATE ride_tickets SET reply=$2,answered_at=now(),answered_by=$3 WHERE id=$1 AND answered_at IS NULL RETURNING user_id',
            [d.id, d.reply, admin],
          );
          if (!ticket) throw new ConflictException();
          await sql.query(
            "INSERT INTO ride_inbox(user_id,title,body) VALUES($1,'Support replied',$2)",
            [ticket.user_id, d.reply],
          );
        } else if (d.action === 'reconcile') {
          const {
            rows: [p],
          } = await sql.query(
            "UPDATE ride_deposits SET status=$2, receipt=$3,resolved_by=$4,resolved_at=now() WHERE id=$1 AND status='pending' RETURNING user_id,cents",
            [d.id, d.status, d.receipt, admin],
          );
          if (!p) throw new ConflictException();
          if (d.status === 'paid') {
            await lock(sql, String(p.user_id));
            await sql.query(
              "INSERT INTO ride_entries(user_id,deposit_id,kind,cents,description,actor_id) VALUES($1,$2,'adjustment',$3,$4,$5)",
              [p.user_id, d.id, p.cents, d.receipt, admin],
            );
          } else
            await sql.query(
              "INSERT INTO ride_inbox(user_id,title,body) VALUES($1,'Wallet deposit rejected',$2)",
              [p.user_id, d.receipt],
            );
        } else if (d.action === 'settle') {
          const {
            rows: [p],
          } = await sql.query(
            "SELECT * FROM ride_payouts WHERE id=$1 AND status='pending' FOR UPDATE",
            [d.id],
          );
          if (!p) throw new ConflictException();
          await lock(sql, String(p.user_id));
          await sql.query(
            'UPDATE ride_payouts SET status=$2,receipt=$3,resolved_by=$4,resolved_at=now() WHERE id=$1',
            [d.id, d.status, d.receipt, admin],
          );
          if (d.status === 'paid')
            await sql.query(
              "INSERT INTO ride_entries(user_id,payout_id,kind,cents,description,actor_id) VALUES($1,$2,'withdrawal',$3,$4,$5)",
              [p.user_id, d.id, -Number(p.cents), d.receipt, admin],
            );
          else
            await sql.query(
              "INSERT INTO ride_inbox(user_id,title,body) VALUES($1,'Withdrawal rejected',$2)",
              [p.user_id, d.receipt],
            );
        } else {
          await authorized(sql, d.userId);
          await lock(sql, d.userId);
          if (
            d.cents < 0 &&
            -d.cents > (await balance(sql, d.userId)).available
          )
            throw new ConflictException();
          await sql.query(
            'INSERT INTO ride_entries(user_id,kind,cents,description,actor_id,category) VALUES($1,$2,$3,$4,$5,$6)',
            [
              d.userId,
              d.action,
              d.cents,
              d.description,
              admin,
              d.action === 'adjustment' && d.cents < 0
                ? (d.category ?? null)
                : null,
            ],
          );
        }
        return { ok: true };
      });
    });
  }
}
