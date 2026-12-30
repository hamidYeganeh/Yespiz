import { Controller, Get, Inject, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { actor, bearer } from '../../access.js';
import { validate } from '../identity/customer-auth.js';
import { Database } from '../../database.js';

const language = z.strictObject({ locale: z.enum(['en', 'de-AT']) });

@Controller('account/preferences/language')
export class LanguagePreferences {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Get()
  get(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const {
        rows: [account],
      } = await sql.query('SELECT preferred_locale FROM accounts WHERE id=$1', [
        uid,
      ]);
      return {
        locale:
          account.preferred_locale ??
          (req.acceptsLanguages('en', 'de-AT') || 'en'),
      };
    });
  }

  @Put()
  save(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const { locale } = validate(language, req.body);
      await sql.query('UPDATE accounts SET preferred_locale=$2 WHERE id=$1', [
        uid,
        locale,
      ]);
      return { locale };
    });
  }
}
