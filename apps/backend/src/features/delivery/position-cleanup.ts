import { Inject, Injectable, Logger } from '@nestjs/common';
import { Database } from '../../database.js';

@Injectable()
export class PositionCleanup {
  private timer?: NodeJS.Timeout;
  private running = false;
  private cleanedAt = 0;
  constructor(@Inject(Database) private readonly db: Database) {}
  async purge() {
    await this.db.transaction((sql) =>
      sql.query(
        "DELETE FROM trip_position WHERE observed_at<=clock_timestamp()-interval '45 seconds'",
      ),
    );
  }
  onModuleInit() {
    if (
      !process.env.DATABASE_URL ||
      process.env.VERCEL ||
      process.env.YESPIZ_EXTERNAL_WORKER === '1'
    )
      return;
    const run = async () => {
      if (this.running) return;
      this.running = true;
      try {
        await this.purge();
        if (Date.now() - this.cleanedAt > 3600000) {
          await this.db.transaction((sql) =>
            sql.query(
              "DELETE FROM ride_journeys WHERE logged_at < now()-interval '30 days'",
            ),
          );
          this.cleanedAt = Date.now();
        }
      } catch {
        Logger.warn(
          'Unable to purge expired courier positions',
          'PositionCleanup',
        );
      } finally {
        this.running = false;
      }
    };
    void run();
    this.timer = setInterval(() => void run(), 15000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
}
