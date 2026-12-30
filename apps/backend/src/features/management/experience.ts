import {
  Controller,
  Get,
  Post,
  Req,
  Inject,
  ConflictException,
  HttpCode,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database } from '../../database.js';
import { actor, bearer, command } from '../../access.js';
import { validate } from '../identity/customer-auth.js';
import { newCase } from './workflow.js';

const channel = z.strictObject({
  slot: z.enum(['home', 'courier']),
  locale: z.enum(['de', 'en']),
});
@Controller()
export class Experience {
  constructor(@Inject(Database) private db: Database) {}
  @Get('resources/announcement')
  live(@Req() req: Request) {
    const { slot, locale } = validate(channel, req.query);
    return this.db.transaction(async (sql) => {
      const {
        rows: [row],
      } = await sql.query(
        `SELECT headline,message,version FROM (SELECT * FROM content_versions WHERE slot=$1 AND locale=$2 AND action<>'draft' ORDER BY version DESC LIMIT 1) v WHERE action='publish' AND (expires_at IS NULL OR expires_at>now())`,
        [slot, locale],
      );
      return { item: row ?? null };
    });
  }
  @Get('admin/content')
  versions(@Req() req: Request) {
    const { slot, locale } = validate(channel, req.query);
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      return (
        await sql.query(
          'SELECT c.version,c.headline,c.message,c.action,c.created_at AS at,c.expires_at AS expires,a.name FROM content_versions c JOIN accounts a ON c.author=a.id WHERE c.slot=$1 AND c.locale=$2 ORDER BY version DESC LIMIT 100',
          [slot, locale],
        )
      ).rows;
    });
  }
  @Post('admin/content')
  @HttpCode(200)
  write(@Req() req: Request) {
    const data = validate(
      channel.extend({
        headline: z.string().trim().min(1).max(70),
        message: z.string().trim().min(1).max(300),
        action: z.enum(['draft', 'publish', 'withdraw']),
        version: z.int().nonnegative(),
        expires: z.iso.datetime().optional(),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return command(sql, req, uid, async () => {
        await sql.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          ['content:' + data.slot + data.locale],
        );
        const {
          rows: [current],
        } = await sql.query(
          'SELECT coalesce(max(version),0) AS v FROM content_versions WHERE slot=$1 AND locale=$2',
          [data.slot, data.locale],
        );
        if (
          current.v !== data.version ||
          (data.expires && Date.parse(data.expires) <= Date.now())
        )
          throw new ConflictException();
        await sql.query(
          'INSERT INTO content_versions(slot,locale,version,headline,message,action,author,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            data.slot,
            data.locale,
            data.version + 1,
            data.headline,
            data.message,
            data.action,
            uid,
            data.expires ?? null,
          ],
        );
        return { ok: true };
      });
    });
  }
  @Post('account/satisfaction')
  @HttpCode(200)
  satisfaction(@Req() req: Request) {
    const data = validate(
      z.strictObject({
        stars: z.int().min(1).max(5),
        category: z.enum(['ordering', 'payment', 'delivery', 'speed', 'other']),
        note: z.string().trim().max(500),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      return command(sql, req, uid, async () => {
        await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [
          uid,
        ]);
        const { rows } = await sql.query(
          "INSERT INTO app_satisfaction(customer,stars,category,note) SELECT $1,$2,$3,$4 WHERE NOT EXISTS(SELECT FROM app_satisfaction WHERE customer=$1 AND created_at>now()-interval '1 minute') RETURNING id",
          [uid, data.stars, data.category, data.note],
        );
        if (!rows.length) throw new ConflictException();
        if (data.stars <= 2)
          await newCase(sql, uid, {
            customer: uid,
            kind: 'feedback',
            title: 'App feedback · ' + data.category,
            note: data.note,
            priority: 'normal',
            hours: 24,
          });
        return { ok: true };
      });
    });
  }
}
