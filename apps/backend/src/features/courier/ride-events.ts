import {
  Controller,
  Get,
  Put,
  Delete,
  Req,
  Inject,
  Logger,
} from '@nestjs/common';
import type { Request } from 'express';
import { Client } from 'pg';
import { z } from 'zod';
import { EventEmitter } from 'node:events';
import { bearer, digestToken } from '../../access.js';
import { rider } from '../delivery/courier.js';
import { Database } from '../../database.js';
import { validate } from '../identity/customer-auth.js';
import { sendPush } from './ride-push.js';

@Controller('courier')
export class RideEvents {
  private bus = new EventEmitter();
  private client?: Client;
  private timer?: NodeJS.Timeout;
  private retry?: NodeJS.Timeout;
  private stopped = false;
  private draining = false;
  constructor(@Inject(Database) private readonly db: Database) {}
  onModuleInit() {
    if (!process.env.DATABASE_URL || process.env.VERCEL) return;
    void this.listen();
    if (process.env.YESPIZ_EXTERNAL_WORKER === '1') return;
    if (process.env.YESRIDE_APNS_KEY || process.env.YESRIDE_FCM_KEY) {
      this.timer = setInterval(() => void this.drain(), 3000);
      this.timer.unref();
    }
  }
  private async listen() {
    if (this.stopped) return;
    const c = new Client({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
    });
    let finished = false;
    const reconnect = () => {
      if (finished || this.stopped) return;
      finished = true;
      this.client = undefined;
      void c.end().catch(() => undefined);
      this.retry = setTimeout(() => void this.listen(), 10000);
      this.retry.unref();
    };
    c.on('error', reconnect);
    c.on('end', reconnect);
    c.on('notification', (n) => {
      if (n.payload) this.bus.emit(n.payload);
    });
    try {
      await c.connect();
      await c.query('LISTEN ride_updates');
      if (this.stopped) await c.end();
      else this.client = c;
    } catch {
      reconnect();
    }
  }
  async onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.retry);
    clearInterval(this.timer);
    await this.client?.end();
  }
  @Get('updates')
  async wait(@Req() req: Request) {
    const uid = await this.db.transaction((sql) => rider(sql, req));
    if (!this.client) return { enabled: false };
    if (this.bus.listenerCount(uid) >= 5) return { enabled: false };
    return new Promise<{ enabled: boolean; changed: boolean }>((resolve) => {
      const finish = (changed = false) => {
        clearTimeout(timer);
        this.bus.off(uid, wake);
        req.res?.off('close', abort);
        resolve({ enabled: true, changed });
      };
      const abort = () => finish(),
        wake = () => finish(true);
      const timer = setTimeout(abort, 9000);
      this.bus.once(uid, wake);
      req.res?.once('close', abort);
    });
  }
  @Put('device')
  register(@Req() req: Request) {
    const d = validate(
      z.strictObject({
        platform: z.enum(['ios', 'android']),
        token: z.string().regex(/^[A-Za-z0-9_:.-]{20,4096}$/),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      await rider(sql, req);
      const hash = digestToken(bearer(req));
      await sql.query('DELETE FROM ride_devices WHERE session_hash=$1', [hash]);
      await sql.query(
        'INSERT INTO ride_devices(token,platform,session_hash) VALUES($1,$2,$3) ON CONFLICT(token) DO UPDATE SET platform=excluded.platform,session_hash=excluded.session_hash',
        [d.token, d.platform, hash],
      );
      return { ok: true };
    });
  }
  @Delete('device')
  remove(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await rider(sql, req);
      await sql.query('DELETE FROM ride_devices WHERE session_hash=$1', [
        digestToken(bearer(req)),
      ]);
      return { ok: true };
    });
  }
  async drain() {
    if (!process.env.YESRIDE_APNS_KEY && !process.env.YESRIDE_FCM_KEY) return;
    if (this.draining) return;
    this.draining = true;
    try {
      const jobs = await this.db.transaction(async (sql) => {
        await sql.query(
          'DELETE FROM ride_devices d USING sessions s WHERE s.token_hash=d.session_hash AND (s.revoked_at IS NOT NULL OR s.expires_at<=now())',
        );
        await sql.query(
          "DELETE FROM ride_push_queue WHERE created_at<now()-interval '2 minutes' OR attempts>=3",
        );
        return (
          await sql.query(`WITH batch AS (SELECT id FROM ride_push_queue WHERE next_attempt<=now() ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED)
    UPDATE ride_push_queue q SET attempts=attempts+1,next_attempt=now()+interval '20 seconds' FROM batch WHERE q.id=batch.id RETURNING q.id,q.user_id,q.event_type`)
        ).rows;
      });
      await Promise.allSettled(
        jobs.map(async (job) => {
          const devices = await this.db.transaction(
            async (sql) =>
              (
                await sql.query(
                  `SELECT d.platform,d.token FROM ride_devices d JOIN sessions s ON s.token_hash=d.session_hash JOIN accounts a ON a.id=s.user_id
    WHERE s.user_id=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND a.disabled_at IS NULL`,
                  [job.user_id],
                )
              ).rows,
          );
          await Promise.all(
            devices.map((d) =>
              sendPush(
                String(d.platform),
                String(d.token),
                job.event_type === 'offer',
              ),
            ),
          );
          await this.db.transaction((sql) =>
            sql.query('DELETE FROM ride_push_queue WHERE id=$1', [job.id]),
          );
        }),
      );
    } catch {
      Logger.warn('Courier alerts unavailable', 'RideEvents');
    } finally {
      this.draining = false;
    }
  }
}
