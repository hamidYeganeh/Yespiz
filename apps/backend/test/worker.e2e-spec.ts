import { PGlite } from '@electric-sql/pglite';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Database } from '../src/database.js';
import { createWorker } from '../src/features/fulfillment/worker.js';
import { migrate } from '../src/migrations.js';

it('restarts dispatch without a panel and keeps one fresh heartbeat', async () => {
  const db = new PGlite();
  const local = {
    transaction: (fn: Parameters<typeof db.transaction>[0]) => db.transaction(fn),
  } as unknown as Database;
  for (const key of ['STRIPE_SECRET_KEY', 'YESRIDE_FCM_KEY', 'YESRIDE_APNS_KEY'])
    vi.stubEnv(key, '');
  try {
    await migrate(
      { query: (q, args) => db.query(q, args), script: (q) => db.exec(q) },
      resolve(import.meta.dirname, '../migrations'),
    );
    for (let attempt = 0; attempt < 2; attempt++) {
      const stop = new AbortController();
      const worker = createWorker(local);
      const running = worker.run(stop.signal);
      try {
        await expect.poll(async () => {
          const { rows } = await db.query(
            "SELECT singleton FROM dispatch_worker WHERE heartbeat_at > clock_timestamp() - interval '10 seconds' AND last_success_at IS NOT NULL",
          );
          return rows;
        }, { timeout: 10000 }).toEqual([{ singleton: true }]);
      } finally {
        stop.abort();
        await running;
      }
      await db.query("UPDATE dispatch_worker SET heartbeat_at=clock_timestamp()-interval '1 hour'");
      await sleep(50);
      expect((await db.query('SELECT count(*)::int AS n FROM dispatch_worker')).rows).toEqual([{ n: 1 }]);
    }
  } finally {
    vi.unstubAllEnvs();
    await db.close();
  }
}, 60000);
