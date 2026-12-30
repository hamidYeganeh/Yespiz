import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Database } from './database.js';
import { AppService } from './app.service.js';

@Controller()
export class AppController {
  constructor(
    @Inject(AppService) private readonly appService: AppService,
    @Inject(Database) private readonly db: Database,
  ) {}

  @Get('health/live')
  live() {
    return this.appService.liveness();
  }

  @Get('health/ready')
  async ready() {
    try {
      await this.db.transaction(async (sql) => {
        await sql.query("SET LOCAL statement_timeout = '2s'");
        await sql.query(
          `SELECT a.invitation_code, r.customer, p.methods, i.result, i.approval_id, i.last_failure
           FROM accounts a LEFT JOIN referrals r ON r.customer=a.id
           CROSS JOIN payment_settings p CROSS JOIN stripe_intents i
           CROSS JOIN kitchen_offers CROSS JOIN account_baskets CROSS JOIN social_logins
           CROSS JOIN catalog_display CROSS JOIN catalog_releases CROSS JOIN city_catalog_drafts
           CROSS JOIN cash_events CROSS JOIN settlements CROSS JOIN trip_packages CROSS JOIN ingredient_stock CROSS JOIN stripe_customers CROSS JOIN refund_approvals CROSS JOIN dispatch_worker CROSS JOIN ride_safety CROSS JOIN ride_dispatch CROSS JOIN ride_cash CROSS JOIN work_cases CROSS JOIN content_versions LIMIT 0`,
        );
      });
      return { status: 'ready' };
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
  }
}
