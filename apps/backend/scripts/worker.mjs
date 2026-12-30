import { Database } from '../dist/database.js';
import { createWorker } from '../dist/features/fulfillment/worker.js';
if (!process.env.DATABASE_URL)
  throw Error('DATABASE_URL is required for the background worker');
const db = new Database();
const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  await db.transaction((sql) =>
    sql.query(
      'SELECT heartbeat_at FROM dispatch_worker CROSS JOIN ride_journeys LIMIT 0',
    ),
  );
  await createWorker(db).run(controller.signal);
} finally {
  await db.onModuleDestroy();
}
