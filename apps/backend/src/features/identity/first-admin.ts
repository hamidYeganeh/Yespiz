import {
  Controller,
  Post,
  Inject,
  HttpCode,
  Body,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Database, type Sql } from '../../database.js';
import { digestToken } from '../../access.js';
import { validate, email, password, derive } from './customer-auth.js';

async function available(sql: Sql) {
  await sql.query('SELECT pg_advisory_xact_lock(546098)');
  if (
    (
      await sql.query(
        "SELECT id FROM memberships WHERE role='ADMIN' UNION ALL SELECT accepted_by FROM first_admin_invitation WHERE accepted_at IS NOT NULL",
      )
    ).rows.length
  )
    throw new ConflictException('First administrator already configured');
}
export async function inviteFirst(
  db: Pick<Database, 'transaction'>,
  target: string,
  origin: string,
  send: (to: string, url: string) => Promise<void>,
  initialOnly = false,
) {
  const to = validate(email, target);
  const url = new URL('/admin/invite', origin);
  if (
    url.protocol !== 'https:' &&
    !(
      process.env.NODE_ENV !== 'production' &&
      url.protocol === 'http:' &&
      url.hostname === 'localhost'
    )
  )
    throw new Error('Use HTTPS for the admin invitation');
  const token = randomBytes(32).toString('base64url');
  url.hash = 'invite=' + token;
  await db.transaction(async (sql) => {
    if (initialOnly) {
      await sql.query('SELECT pg_advisory_xact_lock(546098)');
      const already = await sql.query(
        "SELECT 1 FROM first_admin_invitation UNION ALL SELECT 1 FROM memberships WHERE role='ADMIN' LIMIT 1",
      );
      if (already.rows.length) return;
    }
    await available(sql);
    await sql.query(
      `INSERT INTO first_admin_invitation(token_hash,email,expires_at) VALUES($1,$2,now()+interval '30 minutes') ON CONFLICT(singleton) DO UPDATE SET token_hash=excluded.token_hash,email=excluded.email,expires_at=excluded.expires_at`,
      [digestToken(token), to],
    );
    await send(to, url.href);
  });
}
@Controller('admin/account/auth/invitations')
export class FirstAdmin {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Post('accept')
  @HttpCode(200)
  accept(@Body() body: unknown) {
    const data = validate(
      z.strictObject({
        token: z.string().length(43),
        name: z.string().trim().min(1).max(100),
        email,
        password,
      }),
      body,
    );
    return this.db.transaction(async (sql) => {
      await available(sql);
      const invitation = await sql.query(
        'SELECT email FROM first_admin_invitation WHERE token_hash=$1 AND email=$2 AND expires_at>now() AND accepted_at IS NULL FOR UPDATE',
        [digestToken(data.token), data.email],
      );
      if (!invitation.rows.length) throw new UnauthorizedException();
      const {
        rows: [existing],
      } = await sql.query(
        'SELECT id,password_hash,disabled_at FROM accounts WHERE email=$1 AND email_verified_at IS NOT NULL FOR UPDATE',
        [data.email],
      );
      if (existing?.disabled_at) throw new UnauthorizedException();
      const stored = existing?.password_hash;
      if (stored != null && typeof stored !== 'string') throw new UnauthorizedException();
      const [salt, hash] = (stored ?? randomBytes(16).toString('hex')).split(':');
      const actual = (await derive(data.password, salt, 64)) as Buffer;
      if (hash && !timingSafeEqual(actual, Buffer.from(hash, 'hex')))
        throw new UnauthorizedException();
      const encoded = salt + ':' + actual.toString('hex');
      const uid =
        existing?.id ??
        (
          await sql.query(
            'INSERT INTO accounts(email,email_verified_at,name,password_hash) VALUES($1,now(),$2,$3) RETURNING id',
            [data.email, data.name, encoded],
          )
        ).rows[0].id;
      if (existing && !hash)
        await sql.query('UPDATE accounts SET password_hash=$2 WHERE id=$1', [
          uid,
          encoded,
        ]);
      await sql.query(
        "INSERT INTO memberships(user_id,role,scope_type) VALUES($1,'ADMIN','platform')",
        [uid],
      );
      await sql.query(
        "INSERT INTO access_history(actor_id,subject_id,action,role,reason) VALUES($1,$1,'INVITE_ACCEPT','ADMIN','Initial administrator email invitation')",
        [uid],
      );
      await sql.query(
        'UPDATE first_admin_invitation SET accepted_at=now(),accepted_by=$1',
        [uid],
      );
      return { ok: true };
    });
  }
}
