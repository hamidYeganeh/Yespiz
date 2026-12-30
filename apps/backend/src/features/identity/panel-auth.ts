import {
  Controller,
  Post,
  Inject,
  Req,
  HttpCode,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  randomBytes,
  randomUUID,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';
import { Database, type Sql } from '../../database.js';
import {
  email,
  validate,
  derive,
  codeHash,
  savePassword,
} from './customer-auth.js';
import { bearer, digestToken } from '../../access.js';
import { OtpMail } from './otp-mail.js';

function audience(r: Request) {
  return r.path.toLowerCase().includes('/admin/') ? 'admin' : 'business';
}
async function lookup(sql: Sql, target: string, scope: string) {
  const {
    rows: [user],
  } = await sql.query(
    `SELECT a.id,name,email,photo,password_hash,
EXISTS(SELECT 1 FROM memberships WHERE user_id=a.id AND role='ADMIN' AND scope_type='platform' AND status='ACTIVE') AS admin,
EXISTS(SELECT 1 FROM memberships WHERE user_id=a.id AND role='BUSINESS' AND scope_type='account' AND status='ACTIVE') AS business
FROM accounts a WHERE email=$1 AND email_verified_at IS NOT NULL AND disabled_at IS NULL FOR SHARE`,
    [target],
  );
  if (!user || (scope === 'admin' && !user.admin))
    throw new UnauthorizedException();
  return user;
}

@Controller(['admin/account/auth', 'business/account/auth'])
export class PanelAuth {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(OtpMail) private readonly mail: OtpMail,
  ) {}
  @Post('sign-in')
  @HttpCode(200)
  async signIn(@Req() r: Request) {
    const data = validate(
      z.strictObject({ email, password: z.string().min(1).max(1024) }),
      r.body,
    );
    const scope = audience(r);
    const user = await this.db.transaction((sql) =>
      lookup(sql, data.email, scope),
    );
    const encoded = typeof user.password_hash === 'string' ? user.password_hash : 'missing:';
    const [salt, hash] = encoded.split(':');
    const actual = (await derive(data.password, salt, 64)) as Buffer;
    if (!hash || !timingSafeEqual(actual, Buffer.from(hash, 'hex')))
      throw new UnauthorizedException();
    return this.issue(
      scope,
      data.email,
      'sign-in',
      undefined,
      encoded,
    );
  }
  @Post('otp')
  @HttpCode(200)
  otp(@Req() r: Request) {
    const data = validate(
      z.strictObject({
        email,
        purpose: z.enum(['password-reset', 'sign-in']),
        loginChallengeId: z.uuid().optional(),
      }),
      r.body,
    );
    return this.issue(
      audience(r),
      data.email,
      data.purpose,
      data.loginChallengeId,
    );
  }
  private async issue(
    scope: string,
    target: string,
    purpose: string,
    previous?: string,
    verifiedHash?: string,
  ) {
    const challengeId = randomUUID();
    const code = randomInt(1000000).toString().padStart(6, '0');
    const times = await this.db.transaction(async (sql) => {
      await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1))', [
        target,
      ]);
      const user = await lookup(sql, target, scope);
      if (verifiedHash && user.password_hash !== verifiedHash)
        throw new UnauthorizedException();
      if (
        purpose === 'sign-in' &&
        !verifiedHash &&
        (scope === 'admin' || user.password_hash)
      ) {
        if (
          !previous ||
          !(
            await sql.query(
              `SELECT id FROM auth_challenges WHERE id=$1 AND audience=$2 AND account_id=$3 AND purpose='sign-in' AND consumed_at IS NULL AND expires_at>now() AND attempts<5 FOR UPDATE`,
              [previous, scope, user.id],
            )
          ).rows.length
        )
          throw new UnauthorizedException();
      }
      const {
        rows: [limit],
      } = await sql.query(
        `SELECT count(*)>=6 OR max(issued_at)>now()-interval '60 seconds' AS limited FROM auth_challenges WHERE target=$1 AND issued_at>now()-interval '1 hour'`,
        [target],
      );
      if (limit.limited) throw new HttpException('Try again later', 429);
      await sql.query(
        'UPDATE auth_challenges SET consumed_at=now() WHERE audience=$1 AND target=$2 AND consumed_at IS NULL',
        [scope, target],
      );
      return (
        await sql.query(
          `INSERT INTO auth_challenges(id,audience,purpose,target,account_id,code_digest,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '5 minutes') RETURNING expires_at AS "expiresAt",issued_at+interval '60 seconds' AS "resendAt"`,
          [
            challengeId,
            scope,
            purpose,
            target,
            user.id,
            codeHash(challengeId, code),
          ],
        )
      ).rows[0];
    });
    await this.mail.send(target, code);
    return { challengeId, ...times };
  }
  @Post('otp/confirm')
  @HttpCode(200)
  async confirm(@Req() r: Request) {
    const { challengeId, otp } = validate(
      z.strictObject({
        challengeId: z.uuid(),
        otp: z.string().regex(/^\d{6}$/),
      }),
      r.body,
    );
    const scope = audience(r);
    const result = await this.db.transaction(async (sql) => {
      const {
        rows: [c],
      } = await sql.query(
        'SELECT * FROM auth_challenges WHERE id=$1 AND audience=$2 AND attempts<5 AND consumed_at IS NULL AND expires_at>now() FOR UPDATE',
        [challengeId, scope],
      );
      if (!c) return null;
      if (
        !timingSafeEqual(
          codeHash(challengeId, otp),
          c.code_digest as Uint8Array,
        )
      ) {
        await sql.query(
          'UPDATE auth_challenges SET attempts=attempts+1 WHERE id=$1',
          [challengeId],
        );
        return null;
      }
      await sql.query(
        'UPDATE auth_challenges SET consumed_at=now() WHERE id=$1',
        [challengeId],
      );
      const user = await lookup(sql, String(c.target), scope);
      if (user.id !== c.account_id) return null;
      const token = randomBytes(32).toString('base64url');
      if (c.purpose === 'password-reset') {
        const {
          rows: [expiry],
        } = await sql.query(
          `INSERT INTO verification_grants(token_hash,email,purpose,audience,expires_at) VALUES($1,$2,'reset',$3,now()+interval '5 minutes') RETURNING expires_at AS "expiresAt"`,
          [digestToken(token), user.email, scope],
        );
        return { verificationToken: token, ...expiry };
      }
      await sql.query(
        `INSERT INTO sessions(token_hash,user_id,audience,expires_at) VALUES($1,$2,$3,now()+interval '8 hours')`,
        [digestToken(token), user.id, scope],
      );
      return {
        token,
        ...(scope === 'admin' && process.env.YESPIZ_CATALOG_ONLY === '1'
          ? { catalogOnly: true }
          : {}),
        user: {
          userId: user.id,
          userName: user.name,
          email: user.email,
          avatar: user.photo ?? '',
          authority: [
            scope === 'admin'
              ? 'ADMIN'
              : user.business
                ? 'BUSINESS'
                : 'CUSTOMER',
          ],
        },
      };
    });
    if (!result) throw new UnauthorizedException();
    return result;
  }
  @Post('password/reset')
  @HttpCode(200)
  reset(@Req() r: Request) {
    return savePassword(this.db, r.body, undefined, audience(r));
  }
  @Post('sign-out')
  @HttpCode(200)
  logout(@Req() r: Request) {
    const hash = digestToken(bearer(r));
    return this.db.transaction(async (sql) => {
      await sql.query(
        'UPDATE sessions SET revoked_at=now() WHERE token_hash=$1 AND audience=$2',
        [hash, audience(r)],
      );
      return { ok: true };
    });
  }
}
