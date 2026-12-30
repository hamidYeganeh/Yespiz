import { Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { actor, bearer } from '../../access.js';
import { Database } from '../../database.js';
import { rider } from '../delivery/courier.js';
import { validate } from '../identity/customer-auth.js';
import { newCase } from './workflow.js';

const title = 'Account and personal data deletion';
const confirmation = z.strictObject({ confirmDeletion: z.literal(true) });

@Controller()
export class DeletionRequests {
  constructor(@Inject(Database) private db: Database) {}

  @Get('account/deletion')
  accountStatus(@Req() req: Request) {
    return this.review(req, false, false);
  }

  @Get('courier/account/deletion')
  courierStatus(@Req() req: Request) {
    return this.review(req, true, false);
  }

  @Post('account/deletion')
  @HttpCode(202)
  account(@Req() req: Request) {
    return this.review(req, false, true);
  }

  @Post('courier/account/deletion')
  @HttpCode(202)
  courier(@Req() req: Request) {
    return this.review(req, true, true);
  }

  // One shared account can have several roles. Only platform staff may review
  // these branchless cases. Never expose staff notes or erase order records here.
  private review(req: Request, courier: boolean, submit: boolean) {
    return this.db.transaction(async (sql) => {
      const uid = courier ? await rider(sql, req) : await actor(sql, bearer(req), false);
      if (submit) {
        validate(confirmation, req.body);
        await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [uid]);
      }
      const { rows: [current] } = await sql.query(
        `SELECT id, state FROM work_cases
          WHERE customer=$1 AND created_by=$1 AND branch_id IS NULL
            AND kind='service' AND title=$2 AND state<>'resolved'
          ORDER BY due_at LIMIT 1`,
        [uid, title],
      );
      if (current || !submit) return { request: current ?? null };
      const { id } = await newCase(sql, uid, {
        kind: 'service', customer: uid, title, priority: 'urgent', hours: 24,
        note: 'Requested through ' + (courier ? 'YesRide' : 'Yespiz') +
          '. Verify identity, all linked roles, unsettled orders and retention obligations. Confirm erasure or explain exceptions to the requester before closing.',
      });
      return { request: { id, state: 'open' } };
    });
  }
}
