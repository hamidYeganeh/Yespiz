import {
  Body,
  ConflictException,
  Controller,
  HttpCode,
  HttpException,
  Inject,
  Post,
  Put,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import type { Request } from 'express';
import { z } from 'zod';
import { actor, bearer, digestToken } from '../../access.js';
import { Database, type Sql } from '../../database.js';
import { OtpMail } from './otp-mail.js';

export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const password = z
  .string()
  .min(8)
  .max(1024)
  .regex(/[a-z]/)
  .regex(/[A-Z]/)
  .regex(/[0-9]/);
const proof = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const derive = promisify(scrypt);
export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw new UnprocessableEntityException({
      code: 'INVALID_INPUT',
      fields: Object.fromEntries(
        parsed.error.issues.map((i) => [i.path.join('.'), i.code]),
      ),
    });
  return parsed.data;
}
export function codeHash(id: string, code: string) {
  const key = process.env.OTP_SECRET;
  if (!key || key.length < 32)
    throw new ServiceUnavailableException('OTP secret not configured');
  return createHmac('sha256', key)
    .update(id + ':' + code)
    .digest();
}
export async function session(sql: Sql, uid: string) {
  const token = randomBytes(32).toString('base64url');
  const {
    rows: [row],
  } = await sql.query(
    `SELECT jsonb_strip_nulls(jsonb_build_object(
    'name',name,'email',email,'phone',phone,'gender',gender,'birth',coalesce(birth::text,''),'photo',coalesce(photo,''))) AS account,
    password_hash IS NULL AS "passwordPending" FROM accounts WHERE id=$1 AND disabled_at IS NULL AND email_verified_at IS NOT NULL FOR SHARE`,
    [uid],
  );
  if (!row) throw new UnauthorizedException();
  const {
    rows: [expiry],
  } = await sql.query(
    `INSERT INTO sessions(token_hash,user_id,audience,expires_at)
    VALUES($1,$2,'account',now()+interval '12 hours') RETURNING expires_at AS "expiresAt"`,
    [digestToken(token), uid],
  );
  return { ...row, ...expiry, accessToken: token };
}

@Controller('account/auth')
export class CustomerAuth {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(OtpMail) private readonly mail: OtpMail,
  ) {}

  @Post('continue')
  @HttpCode(200)
  next(@Body() body: unknown) {
    const data = validate(z.strictObject({ email }), body);
    return this.db.transaction(async (sql) => {
      const { rows } = await sql.query(
        'SELECT id FROM accounts WHERE email=$1 AND email_verified_at IS NOT NULL AND password_hash IS NOT NULL',
        [data.email],
      );
      return { next: rows.length ? 'signin' : 'verify' };
    });
  }

  @Post('otp')
  @HttpCode(200)
  async issue(@Body() body: unknown, @Req() req: Request) {
    const data = validate(
      z.strictObject({
        email,
        purpose: z.enum([
          'continue',
          'sign-in',
          'password-reset',
          'password-change',
        ]),
      }),
      body,
    );
    const challengeId = randomUUID();
    const code = randomInt(100000).toString().padStart(5, '0');
    const digest = codeHash(challengeId, code);
    const result = await this.db.transaction(async (sql) => {
      if (data.purpose === 'password-change') {
        const uid = await actor(sql, bearer(req), false);
        if (
          !(
            await sql.query(
              'SELECT id FROM accounts WHERE id=$1 AND email=$2',
              [uid, data.email],
            )
          ).rows.length
        )
          throw new UnauthorizedException();
      }
      await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1))', [
        data.email,
      ]);
      const {
        rows: [rate],
      } = await sql.query(
        `SELECT count(*)>=6 OR max(issued_at)>now()-interval '60 seconds' AS limited
        FROM auth_challenges WHERE target=$1 AND issued_at>now()-interval '1 hour'`,
        [data.email],
      );
      if (rate.limited) throw new HttpException('Try again later', 429);
      await sql.query(
        "UPDATE auth_challenges SET consumed_at=now() WHERE audience='account' AND target=$1 AND consumed_at IS NULL",
        [data.email],
      );
      const {
        rows: [times],
      } = await sql.query(
        `INSERT INTO auth_challenges(id,audience,purpose,target,code_digest,expires_at)
        VALUES($1,'account',$2,$3,$4,now()+interval '5 minutes')
        RETURNING expires_at AS "expiresAt",issued_at+interval '60 seconds' AS "resendAt"`,
        [challengeId, data.purpose, data.email, digest],
      );
      return { challengeId, ...times };
    });
    await this.mail.send(data.email, code);
    return result;
  }

  @Post('otp/confirm')
  @HttpCode(200)
  async confirm(@Body() body: unknown) {
    const data = validate(
      z.strictObject({
        email,
        challengeId: z.uuid(),
        otp: z.string().regex(/^\d{5}$/),
      }),
      body,
    );
    const result = await this.db.transaction(async (sql) => {
      const {
        rows: [c],
      } = await sql.query(
        `SELECT purpose,code_digest FROM auth_challenges WHERE id=$1 AND target=$2
        AND audience='account' AND consumed_at IS NULL AND expires_at>now() AND attempts<5 FOR UPDATE`,
        [data.challengeId, data.email],
      );
      if (!c) return null;
      if (
        !timingSafeEqual(
          codeHash(data.challengeId, data.otp),
          c.code_digest as Uint8Array,
        )
      ) {
        await sql.query(
          'UPDATE auth_challenges SET attempts=attempts+1 WHERE id=$1',
          [data.challengeId],
        );
        return null;
      }
      await sql.query(
        'UPDATE auth_challenges SET consumed_at=now() WHERE id=$1',
        [data.challengeId],
      );
      const {
        rows: [existing],
      } = await sql.query(
        'SELECT id,disabled_at FROM accounts WHERE email=$1 AND email_verified_at IS NOT NULL',
        [data.email],
      );
      if (existing?.disabled_at || (!existing && c.purpose !== 'continue'))
        return null;
      if (existing && (c.purpose === 'sign-in' || c.purpose === 'continue'))
        return session(sql, String(existing.id));
      const next = !existing
        ? 'sign-up'
        : c.purpose === 'password-reset'
          ? 'reset'
          : 'set-password';
      const verificationToken = randomBytes(32).toString('base64url');
      const {
        rows: [expires],
      } = await sql.query(
        `INSERT INTO verification_grants(token_hash,email,purpose,expires_at)
        VALUES($1,$2,$3,now()+interval '10 minutes') RETURNING expires_at AS "expiresAt"`,
        [digestToken(verificationToken), data.email, next],
      );
      return { verificationToken, next, ...expires };
    });
    // Commit the failed attempt before returning the error.
    if (!result) throw new UnauthorizedException();
    return result;
  }

  @Post('sign-up')
  @HttpCode(200)
  signup(@Body() body: unknown) {
    const data = validate(
      z.strictObject({
        email,
        verificationToken: proof,
        name: z.string().trim().min(1).max(100),
        invitationCode: z
          .string()
          .trim()
          .toUpperCase()
          .min(1)
          .max(32)
          .optional(),
        street: z.string().trim().min(1),
        point: z.strictObject({
          lat: z.number().min(-90).max(90),
          lng: z.number().min(-180).max(180),
        }),
        phone: z
          .string()
          .regex(/^\+[1-9]\d{6,14}$/)
          .optional(),
      }),
      body,
    );
    return this.db.transaction(async (sql) => {
      const { rows } = await sql.query(
        "DELETE FROM verification_grants WHERE token_hash=$1 AND email=$2 AND purpose='sign-up' AND expires_at>now() RETURNING email",
        [digestToken(data.verificationToken), data.email],
      );
      if (!rows.length) throw new UnauthorizedException();
      const {
        rows: [created],
      } = await sql.query(
        'INSERT INTO accounts(email,email_verified_at,name,phone) VALUES($1,now(),$2,$3) ON CONFLICT DO NOTHING RETURNING id',
        [data.email, data.name, data.phone ?? null],
      );
      if (!created) throw new ConflictException();
      if (data.invitationCode) {
        const link = await sql.query(
          `INSERT INTO referrals(customer, inviter)
           SELECT $1,id FROM accounts WHERE invitation_code=$2 AND disabled_at IS NULL AND id<>$1
           RETURNING customer`,
          [created.id, data.invitationCode],
        );
        if (!link.rows.length)
          throw new UnprocessableEntityException('INVALID_INVITATION');
      }
      await sql.query(
        "INSERT INTO memberships(user_id,role,scope_type) VALUES($1,'CUSTOMER','account')",
        [created.id],
      );
      await sql.query(
        "INSERT INTO addresses(user_id,name,line,lat,lng,selected) VALUES($1,'Home',$2,$3,$4,true)",
        [created.id, data.street, data.point.lat, data.point.lng],
      );
      return session(sql, String(created.id));
    });
  }

  @Post('sign-in')
  @HttpCode(200)
  async login(@Body() body: unknown) {
    const data = validate(
      z.strictObject({ email, password: z.string().min(1).max(1024) }),
      body,
    );
    const [account] = await this.db.transaction(
      async (sql) =>
        (
          await sql.query(
            'SELECT id,password_hash FROM accounts WHERE email=$1 AND email_verified_at IS NOT NULL AND disabled_at IS NULL',
            [data.email],
          )
        ).rows,
    );
    const encoded = account?.password_hash;
    const [salt, hash] = (typeof encoded === 'string' ? encoded : 'missing:').split(':');
    const actual = (await derive(data.password, salt, 64)) as Buffer;
    if (!account || !hash || !timingSafeEqual(actual, Buffer.from(hash, 'hex')))
      throw new UnauthorizedException();
    return this.db.transaction(async (sql) => {
      if (
        !(
          await sql.query(
            'SELECT id FROM accounts WHERE id=$1 AND password_hash=$2 FOR SHARE',
            [account.id, account.password_hash],
          )
        ).rows.length
      )
        throw new UnauthorizedException();
      return session(sql, String(account.id));
    });
  }

  @Post('password/reset')
  @HttpCode(200)
  reset(@Body() body: unknown) {
    return savePassword(this.db, body);
  }

  @Put('password')
  change(@Body() body: unknown, @Req() req: Request) {
    return savePassword(this.db, body, bearer(req));
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Req() req: Request) {
    const token = bearer(req);
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, token, false);
      await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [uid]);
      const { rows } = await sql.query(
        `UPDATE sessions SET revoked_at=clock_timestamp()
         WHERE user_id=$1 AND token_hash=$2 AND audience='account'
           AND revoked_at IS NULL AND expires_at>clock_timestamp() RETURNING user_id`,
        [uid, digestToken(token)],
      );
      if (!rows.length) throw new UnauthorizedException();
      return session(sql, uid);
    });
  }

  @Post('sign-out')
  @HttpCode(200)
  logout(@Req() req: Request) {
    return this.revoke(req, false);
  }

  @Post('sign-out-all')
  @HttpCode(200)
  logoutAll(@Req() req: Request) {
    return this.revoke(req, true);
  }

  private revoke(req: Request, all: boolean) {
    const token = bearer(req);
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, token, false);
      await sql.query(
        'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND ($2 OR token_hash=$3)',
        [uid, all, digestToken(token)],
      );
      return { ok: true };
    });
  }
}
export async function savePassword(
  db: Database,
  body: unknown,
  token?: string,
  audience = 'account',
) {
  const data = validate(
    z.strictObject({ verificationToken: proof, password }),
    body,
  );
  const salt = randomBytes(16).toString('hex');
  const hash = (await derive(data.password, salt, 64)) as Buffer;
  return db.transaction(async (sql) => {
    const uid = token ? await actor(sql, token, false) : null;
    const {
      rows: [grant],
    } = await sql.query(
      'DELETE FROM verification_grants WHERE token_hash=$1 AND purpose=$2 AND audience=$3 AND expires_at>now() RETURNING email',
      [
        digestToken(data.verificationToken),
        token ? 'set-password' : 'reset',
        audience,
      ],
    );
    if (!grant) throw new UnauthorizedException();
    const {
      rows: [account],
    } = await sql.query(
      `UPDATE accounts SET password_hash=$1 WHERE email=$2 AND email_verified_at IS NOT NULL
        AND disabled_at IS NULL AND ($3::uuid IS NULL OR id=$3) RETURNING id`,
      [salt + ':' + hash.toString('hex'), grant.email, uid],
    );
    if (!account) throw new UnauthorizedException();
    await sql.query(
      'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND ($2::bytea IS NULL OR token_hash<>$2)',
      [account.id, token ? digestToken(token) : null],
    );
    await sql.query(
      'UPDATE auth_challenges SET consumed_at=now() WHERE target=$1 AND consumed_at IS NULL',
      [grant.email],
    );
    await sql.query('DELETE FROM verification_grants WHERE email=$1', [
      grant.email,
    ]);
    return { ok: true };
  });
}
