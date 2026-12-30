import { RideEvents } from '../courier/ride-events.js';
import {
  Controller,
  Get,
  Post,
  Req,
  Inject,
  HttpCode,
  ConflictException,
  NotFoundException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database, type Sql } from '../../database.js';
import { actor, bearer, command } from '../../access.js';
import { validate } from '../identity/customer-auth.js';
import { business } from '../markets/markets.js';
import { openBranches } from '../restaurants/schedule.js';
import { availableStock, ingredientTotals } from '../restaurants/stock.js';
import { basketInput, calculateBasket } from '../commerce/basket.js';
import { publishedRelease } from '../commerce/catalog.js';
import {
  ovenCapacity,
  reserveOvens,
  deliveryMinutes,
} from '../restaurants/oven-queue.js';
import { courierSlot } from '../delivery/supply.js';
import { lockCheckout } from '../markets/market-lock.js';
import { processRefund } from '../payments/refunds.js';
import { PositionCleanup } from '../delivery/position-cleanup.js';
import { inviteFirst } from '../identity/first-admin.js';
import { OtpMail } from '../identity/otp-mail.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { timingSafeEqual } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';

async function candidates(sql: Sql, ref: string, only?: string) {
  const {
    rows: [m],
  } = await sql.query(
    `SELECT m.*,z.parent_id AS city FROM orders o JOIN checkout_quotes q ON o.quote_id=q.id
 JOIN checkout_matches m ON m.id=q.match_id JOIN markets z ON z.id=m.zone_id WHERE o.reference=$1`,
    [ref],
  );
  const payload = m.payload as z.infer<typeof basketInput> & {
    scheduledAt?: string;
  };
  const instant = new Date(
    Math.max(
      Date.now(),
      payload.scheduledAt ? Date.parse(payload.scheduledAt) : 0,
    ),
  );
  const catalog = await publishedRelease(sql, String(m.city));
  if (catalog.revision !== m.revision) return [];
  const checked = calculateBasket(payload, catalog);
  if (checked.unavailable.length) return [];
  const branches = (await openBranches(sql, String(m.zone_id), instant)).filter(
    (b) => !only || b.id === only,
  );
  // As in quote validation, never compete with the checkout's own hold,
  // even when its release timestamp still appears active.
  const matchId = String(m.id);
  const stock = await availableStock(
    sql,
    branches.map((b) => String(b.id)),
    catalog.revision,
    checked.demand,
    instant,
    { excludeMatch: matchId },
  );
  const options = [];
  for (const b of branches) {
    const id = String(b.id);
    if (!stock.includes(id)) continue;
    const free = (await ovenCapacity(sql, id, instant)).free;
    if (free < checked.pizzas) continue;
    const minutes = deliveryMinutes(
      checked.pizzas,
      Number(b.prep_minutes),
      (m.route_minutes as Record<string, number>)[id] ??
        Number(b.travel_minutes),
    );
    const eta = new Date(instant.getTime() + minutes * 60000);
    const shift = await courierSlot(
      sql,
      id,
      checked.pizzas,
      instant,
      eta,
      !!payload.scheduledAt,
      {
        exclude: matchId,
        preview: !only,
        preferred: m.courier_shift_id as string | undefined,
      },
    );
    if (shift)
      options.push({
        id,
        instant,
        minutes,
        eta,
        shift,
        free,
        units: checked.pizzas,
        match: m.id,
        ingredients: ingredientTotals(checked.demand),
      });
  }
  return options.sort(
    (a, b) =>
      Number(a.free === a.units) - Number(b.free === b.units) ||
      a.minutes - b.minutes ||
      b.free - a.free,
  );
}

export function nextOffers(
  prior: Record<string, unknown>[],
  rank: string[],
  waiting: boolean,
) {
  const live = prior.filter((p) => p.status === 'OPEN').length;
  const used = waiting ? 0 : prior.length;
  const seen = new Set(prior.map((p) => p.branch_id));
  return [...new Set(rank)]
    .filter((id) => !seen.has(id))
    .slice(0, Math.max(0, Math.min(5 - live, 15 - used)))
    .map((id, index) => ({ id, round: 1 + Math.floor((used + index) / 5) }));
}
// The caller holds the order row lock. No oven, inventory or rider is consumed by a broadcast.
export async function distribute(sql: Sql, ref: string) {
  const {
    rows: [order],
  } = await sql.query(
    "SELECT state FROM orders WHERE reference=$1 AND payment IN ('paid','cash_due') AND state IN ('matching','waiting') FOR UPDATE",
    [ref],
  );
  if (!order) return;
  await sql.query(
    "UPDATE kitchen_offers SET status='EXPIRED',version=version+1 WHERE reference=$1 AND status='OPEN' AND expires_at<=clock_timestamp()",
    [ref],
  );
  const { rows: prior } = await sql.query(
    "SELECT branch_id,status,round FROM kitchen_offers WHERE reference=$1 AND ($2='matching' OR status='OPEN' OR created_at>now()-interval '3 minutes')",
    [ref, order.state],
  );
  const live = prior.filter((p) => p.status === 'OPEN').length;
  const waiting = order.state === 'waiting';
  const used = waiting ? 0 : prior.length;
  let count = live;
  if (live < 5 && used < 15) {
    const rank = (await candidates(sql, ref)).map((b) => b.id);
    for (const candidate of nextOffers(prior, rank, waiting)) {
      await sql.query(
        'INSERT INTO kitchen_offers(reference,branch_id,round) VALUES($1,$2,$3)',
        [ref, candidate.id, candidate.round],
      );
      count++;
    }
  }
  if (!count && !waiting)
    await sql.query(
      "UPDATE orders SET state='waiting',version=version+1 WHERE reference=$1",
      [ref],
    );
  await sql.query(
    `UPDATE orders SET
   next_dispatch=CASE WHEN $2::int=0 THEN now()+interval '10 seconds' ELSE
   (SELECT min(expires_at) FROM kitchen_offers WHERE reference=$1 AND status='OPEN') END WHERE reference=$1`,
    [ref, count],
  );
}
@Controller()
export class KitchenOffers {
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(
    @Inject(Database) private db: Database,
    @Inject(PositionCleanup) private cleanup: PositionCleanup,
    @Inject(OtpMail) private mail: OtpMail,
  ) {}
  onModuleInit() {
    if (
      !process.env.DATABASE_URL ||
      process.env.VERCEL ||
      process.env.YESPIZ_EXTERNAL_WORKER === '1'
    )
      return;
    this.timer = setInterval(
      () =>
        void Promise.all([this.tick(), processRefund(this.db)]).catch(() =>
          Logger.warn('Kitchen dispatch retry failed'),
        ),
      5000,
    );
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async tick() {
    if (this.running) return 0;
    this.running = true;
    let processedCount = 0;
    const deadline = Date.now() + 7000;
    try {
      for (let i = 0; i < 40 && Date.now() < deadline; i++) {
        const processed = await this.db.transaction(async (sql) => {
          await lockCheckout(sql);
          const {
            rows: [row],
          } = await sql.query(
            "SELECT reference FROM orders WHERE state IN ('matching','waiting') AND next_dispatch<=clock_timestamp() ORDER BY next_dispatch,created_at LIMIT 1 FOR UPDATE SKIP LOCKED",
          );
          if (!row) return false;
          await sql.query('SAVEPOINT dispatch_item');
          try {
            await distribute(sql, String(row.reference));
            return true;
          } catch {
            await sql.query('ROLLBACK TO SAVEPOINT dispatch_item');
            await sql.query(
              "UPDATE orders SET next_dispatch=clock_timestamp()+interval '30 seconds' WHERE reference=$1",
              [row.reference],
            );
            await sql.query(
              'UPDATE dispatch_worker SET failures=failures+1 WHERE singleton',
            );
            Logger.error('Dispatch failed for one order. Retry queued.');
            return true;
          }
        });
        if (!processed) break;
        processedCount++;
      }
      return processedCount;
    } finally {
      this.running = false;
    }
  }
  @Get('internal/dispatch')
  async cron(@Req() req: Request) {
    const secret = process.env.CRON_SECRET;
    const auth = Buffer.from(req.get('authorization') ?? '');
    const expected = Buffer.from('Bearer ' + secret);
    if (
      req.method !== 'GET' ||
      !secret ||
      secret.trim().length < 16 ||
      auth.length !== expected.length ||
      !timingSafeEqual(auth, expected)
    )
      throw new UnauthorizedException();
    const { rows } = await this.db.transaction((sql) =>
      sql.query(`INSERT INTO dispatch_worker(singleton,started_at) VALUES(true,clock_timestamp())
      ON CONFLICT(singleton) DO UPDATE SET started_at=clock_timestamp()
      WHERE date_trunc('minute',dispatch_worker.started_at)<date_trunc('minute',clock_timestamp())
      RETURNING started_at`),
    );
    if (!rows.length) return { ok: true, duplicate: true };
    await this.db.transaction((sql) =>
      sql.query(
        "DELETE FROM ride_journeys WHERE logged_at < now()-interval '30 days'",
      ),
    );
    let passes = 0,
      processed = 0,
      errors = 0;
    const start = performance.now();
    const pushes = new RideEvents(this.db);
    const refunds = Promise.allSettled([
      ...Array.from({ length: 3 }, () => processRefund(this.db)),
      this.bootstrapAdmin(),
    ]);
    // A scheduled invocation performs multiple passes. Never hold
    // a database connection while sleeping between checks.
    for (let i = 0; i < 6; i++) {
      const delay = start + i * 10000 - performance.now();
      if (delay > 0) await sleep(delay);
      if (performance.now() - start > 55000) break;
      try {
        await this.cleanup.purge();
        processed += await this.tick();
        await pushes.drain();
        await this.db.transaction((sql) =>
          sql.query(
            'UPDATE dispatch_worker SET heartbeat_at=clock_timestamp() WHERE singleton',
          ),
        );
        passes++;
      } catch {
        errors++;
        Logger.error('Scheduled dispatch pass failed');
      }
    }
    for (const result of await refunds)
      if (result.status === 'rejected') {
        errors++;
        Logger.error('Scheduled refund or initial invitation failed');
      }
    await this.db.transaction((sql) =>
      sql.query(
        `UPDATE dispatch_worker SET failures=failures+$1::int,
      last_success_at=CASE WHEN $1::int=0 THEN clock_timestamp() ELSE last_success_at END WHERE singleton`,
        [errors],
      ),
    );
    if (errors)
      throw new ServiceUnavailableException('Scheduled worker incomplete');
    return { ok: true, passes, processed };
  }
  private async bootstrapAdmin() {
    if (
      process.env.VERCEL_ENV !== 'production' ||
      process.env.AUTO_INVITE_FIRST_ADMIN !== 'true'
    )
      return;
    await inviteFirst(
      this.db,
      process.env.FIRST_ADMIN_EMAIL!,
      process.env.ADMIN_ORIGIN!,
      (to, url) => this.mail.invite(to, url),
      true,
    );
  }
  @Get('admin/operations/dispatch')
  status(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      return (
        await sql.query(`SELECT
        (SELECT last_success_at FROM dispatch_worker) AS "lastSuccessAt",
        (SELECT heartbeat_at FROM dispatch_worker) AS "heartbeatAt",
        (SELECT coalesce(sum(failures),0)::int FROM dispatch_worker) AS failures,
        count(*) FILTER(WHERE state='waiting')::int AS waiting,
        count(*) FILTER(WHERE state='matching')::int AS matching,
        count(*) FILTER(WHERE next_dispatch<=now())::int AS due,
        coalesce(greatest(0,extract(epoch FROM now()-min(next_dispatch))),0)::int AS "lagSeconds",
        (SELECT count(*)::int FROM stripe_intents WHERE result IN ('refund_required','refund_submitted')
          AND refund_status IS DISTINCT FROM 'succeeded') AS "openRefunds"
        FROM orders WHERE state IN ('matching','waiting')`)
      ).rows[0];
    });
  }
  @Post('internal/dispatch')
  @HttpCode(200)
  async dispatch(@Req() req: Request) {
    if (
      !process.env.DISPATCH_SECRET ||
      req.get('authorization') !== 'Bearer ' + process.env.DISPATCH_SECRET
    )
      throw new UnauthorizedException();
    await this.tick();
    await processRefund(this.db);
    await new RideEvents(this.db).drain();
    return { ok: true };
  }
  @Get('business/offers')
  async list(@Req() req: Request) {
    const uid = await this.db.transaction(async (sql) => {
      const id = await actor(sql, bearer(req), false);
      await business(sql, id);
      return id;
    });
    if (process.env.YESPIZ_EXTERNAL_WORKER !== '1') {
      await this.tick();
      if (process.env.VERCEL) await new RideEvents(this.db).drain();
    }
    return this.db.transaction(async (sql) => {
      await business(sql, uid);
      return (
        await sql.query(
          `SELECT f.id,f.version,f.expires_at AS "expiresAt",f.branch_id AS "branchId",b.data->>'name' AS "branchName",
    CASE WHEN o.payment='cash_due' THEN (q.snapshot->>'total')::int END AS "cashDue",q.snapshot->'allergens' AS allergens,q.snapshot->'items' AS items,q.snapshot->'configuredItems' AS "configuredItems",q.snapshot->>'scheduledAt' AS "scheduledAt"
    FROM kitchen_offers f JOIN branches b ON b.id=f.branch_id JOIN restaurants r ON r.id=b.restaurant_id
    JOIN orders o ON o.reference=f.reference JOIN checkout_quotes q ON q.id=o.quote_id
    WHERE r.owner_id=$1 AND r.status='APPROVED' AND o.state IN ('matching','waiting') AND o.payment IN ('paid','cash_due') AND f.status='OPEN' AND f.expires_at>clock_timestamp() ORDER BY f.expires_at`,
          [uid],
        )
      ).rows;
    });
  }
  @Post(['business/offers/:id/accept', 'business/offers/:id/decline'])
  @HttpCode(200)
  decide(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const accept = req.path.endsWith('/accept');
    const input = validate(
      z.strictObject({
        expectedVersion: z.number().int(),
        reason: accept
          ? z.never().optional()
          : z.string().trim().min(1).max(500),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      await business(sql, uid);
      return command(sql, req, uid, async () => {
        await lockCheckout(sql);
        const {
          rows: [offer],
        } = await sql.query(
          `SELECT f.reference,f.branch_id FROM kitchen_offers f JOIN branches b ON b.id=f.branch_id JOIN restaurants r ON r.id=b.restaurant_id WHERE f.id=$1 AND r.owner_id=$2`,
          [id, uid],
        );
        if (!offer) throw new NotFoundException();
        const ref = String(offer.reference),
          branch = String(offer.branch_id);
        const locked = await sql.query(
          "SELECT reference FROM orders WHERE reference=$1 AND state IN ('matching','waiting') AND payment IN ('paid','cash_due') FOR UPDATE",
          [ref],
        );
        if (!locked.rows.length) throw new ConflictException();
        const updated = await sql.query(
          "UPDATE kitchen_offers SET version=version+1,status=$3,reason=$4 WHERE id=$1 AND version=$2 AND status='OPEN' AND expires_at>clock_timestamp() RETURNING id",
          [
            id,
            input.expectedVersion,
            accept ? 'ACCEPTED' : 'DECLINED',
            input.reason ?? null,
          ],
        );
        if (!updated.rows.length) throw new ConflictException();
        if (!accept) {
          await distribute(sql, ref);
          return { ok: true };
        }
        await sql.query('SELECT id FROM branches WHERE id=$1 FOR UPDATE', [
          branch,
        ]);
        await sql.query(
          'SELECT product_id FROM branch_inventory WHERE branch_id=$1 ORDER BY product_id FOR UPDATE',
          [branch],
        );
        const [winner] = await candidates(sql, ref, branch);
        if (!winner) throw new ConflictException('CAPACITY_CHANGED');
        await reserveOvens(sql, branch, winner.instant, winner.units, ref);
        await sql.query(
          'UPDATE ingredient_stock SET half_portions=half_portions-($2::jsonb->>ingredient)::int,version=version+1,updated_at=now(),updated_by=$3 WHERE branch_id=$1 AND half_portions IS NOT NULL AND $2::jsonb ? ingredient',
          [branch, JSON.stringify(winner.ingredients), uid],
        );
        await sql.query(
          `UPDATE branch_inventory i SET remaining=i.remaining-s.quantity,version=version+1,updated_at=now()
     FROM match_stock s WHERE s.match_id=$1 AND i.branch_id=$2 AND i.product_id=s.product_id AND i.remaining IS NOT NULL`,
          [winner.match, branch],
        );
        await sql.query(
          'UPDATE checkout_matches SET branch_id=$2,courier_shift_id=$3,promised_at=$4 WHERE id=$1',
          [winner.match, branch, winner.shift, winner.eta],
        );
        await sql.query(
          "UPDATE checkout_quotes SET snapshot=jsonb_set(snapshot,'{promisedAt}',$2::jsonb) WHERE match_id=$1",
          [winner.match, JSON.stringify(winner.eta)],
        );
        await sql.query(
          "UPDATE kitchen_offers SET status='CLOSED',version=version+1 WHERE reference=$1 AND status='OPEN'",
          [ref],
        );
        await sql.query(
          "UPDATE orders SET state='confirmed',branch_id=$2,version=version+1,next_dispatch=NULL WHERE reference=$1",
          [ref, branch],
        );
        return { ok: true };
      });
    });
  }
}
