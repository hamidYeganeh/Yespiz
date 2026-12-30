import { setTimeout as sleep } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import type { Database } from '../../database.js';
import { RideEvents } from '../courier/ride-events.js';
import { PositionCleanup } from '../delivery/position-cleanup.js';
import { OtpMail } from '../identity/otp-mail.js';
import { processRefund } from '../payments/refunds.js';
import { KitchenOffers } from './kitchen-offers.js';

// Keep independent loops so an unresponsive provider cannot pause kitchen dispatch.
// Database leases and row locks coordinate multiple replicas.
export function createWorker(db: Database) {
  const cleanup = new PositionCleanup(db);
  const dispatch = new KitchenOffers(db, cleanup, new OtpMail());
  const alerts = new RideEvents(db);
  const tasks = {
    dispatch: async () => {
      const completed = await dispatch.tick();
      await db.transaction((sql) =>
        sql.query(
          `INSERT INTO dispatch_worker(singleton,started_at,heartbeat_at,last_success_at)
        VALUES(true,clock_timestamp(),clock_timestamp(),clock_timestamp())
        ON CONFLICT(singleton) DO UPDATE SET heartbeat_at=excluded.heartbeat_at,
        last_success_at=excluded.last_success_at`,
        ),
      );
      return completed;
    },
    positions: () => cleanup.purge(),
    retention: () =>
      db.transaction((sql) =>
        sql.query(
          "DELETE FROM ride_journeys WHERE logged_at<now()-interval '30 days'",
        ),
      ),
    refunds: () => processRefund(db),
    alerts: () => alerts.drain(),
  };
  async function run(signal: AbortSignal) {
    async function repeat(name: keyof typeof tasks, interval: number) {
      while (!signal.aborted) {
        try {
          await tasks[name]();
        } catch {
          Logger.error('Job failed: ' + name, 'YespizWorker');
        }
        try {
          await sleep(interval, undefined, { signal });
        } catch (error) {
          if (!signal.aborted) throw error;
        }
      }
    }
    await Promise.all([
      repeat('dispatch', 5000),
      repeat('refunds', 5000),
      repeat('alerts', 3000),
      repeat('positions', 15000),
      repeat('retention', 3600000),
    ]);
  }
  return { tasks, run };
}
