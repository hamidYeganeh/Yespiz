import {
  Controller,
  Get,
  Inject,
  Put,
  Req,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database } from '../../database.js';
import { actor, bearer } from '../../access.js';
import { validate } from '../identity/customer-auth.js';

const defaults = {
  general: true,
  sound: true,
  vibrate: false,
  special: false,
  discount: false,
  payments: true,
  cashback: false,
  updates: false,
  service: false,
  tips: false,
};
const sounds = z.strictObject(
  Object.fromEntries(Object.keys(defaults).map((key) => [key, z.boolean()])),
);

@Controller('account/preferences/sounds')
export class SoundPreferences {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Get()
  get(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const { rows } = await sql.query(
        'SELECT settings FROM sound_preferences WHERE user_id=$1',
        [uid],
      );
      return rows[0]?.settings ?? defaults;
    });
  }

  @Put()
  put(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const settings = validate(sounds, req.body);
      await sql.query(
        `INSERT INTO sound_preferences(user_id,settings) VALUES($1,$2)
         ON CONFLICT(user_id) DO UPDATE SET settings=excluded.settings,changed_at=clock_timestamp()
         WHERE sound_preferences.settings IS DISTINCT FROM excluded.settings`,
        [uid, JSON.stringify(settings)],
      );
      return settings;
    });
  }
}

const fields = `id,event_key AS "eventKey",created_at AS date,read_at IS NULL AS fresh,
CASE WHEN reference IS NULL THEN 'account' ELSE 'orders' END AS category,reference,minutes,support_reference AS "supportReference"`;
@Controller('account/notifications')
export class Notices {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  list(@Req() req: Request) {
    const { tab } = validate(
      z.strictObject({
        tab: z.enum(['all', 'orders', 'account']).default('all'),
      }),
      req.query,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      return (
        await sql.query(
          `SELECT jsonb_strip_nulls(to_jsonb(n)) AS item FROM (SELECT ${fields} FROM account_notices WHERE user_id=$1 AND ($2='all' OR (reference IS NULL)=($2='account')) ORDER BY created_at DESC,id) n`,
          [uid, tab],
        )
      ).rows.map((r) => r.item);
    });
  }
  @Get(':id')
  detail(@Req() req: Request) {
    return this.one(req, false);
  }
  @Put(':id/read')
  read(@Req() req: Request) {
    return this.one(req, true);
  }
  private one(req: Request, mark: boolean) {
    const id = validate(z.uuid(), req.params.id);
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const {
        rows: [notice],
      } = await sql.query(
        mark
          ? `UPDATE account_notices SET read_at=COALESCE(read_at,now()) WHERE user_id=$1 AND id=$2 RETURNING ${fields}`
          : `SELECT ${fields} FROM account_notices WHERE user_id=$1 AND id=$2`,
        [uid, id],
      );
      if (!notice) throw new NotFoundException();
      return Object.fromEntries(
        Object.entries(notice).filter(([, v]) => v !== null),
      );
    });
  }
}
