import { links } from './fleet-view.js';
import {
  Controller,
  Get,
  Post,
  HttpCode,
  Inject,
  Injectable,
  ServiceUnavailableException,
  ConflictException,
  UnauthorizedException,
  HttpException,
  Req,
  NotFoundException,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  randomInt,
  randomUUID,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';
import { Database, type Sql } from '../../database.js';
import { actor, bearer, command, digestToken } from '../../access.js';
import { codeHash, validate, derive, password } from '../identity/customer-auth.js';
import { grant, lockSubject } from '../identity/roles.controller.js';

@Injectable()
export class SmsSender {
  async send(target: string, code: string) {
    const {
      TWILIO_ACCOUNT_SID: sid,
      TWILIO_API_KEY_SID: key,
      TWILIO_API_KEY_SECRET: secret,
      TWILIO_MESSAGING_SERVICE_SID: service,
      TWILIO_FROM: from,
    } = process.env;
    if (
      !sid ||
      !/^AC[0-9a-f]{32}$/i.test(sid) ||
      !key ||
      !secret ||
      (!service && !from)
    )
      throw new ServiceUnavailableException('SMS delivery not configured');
    const body = new URLSearchParams({
      To: target,
      Body: 'Yespiz · Dein Code: ' + code + ' · 5 Minuten gültig.',
      ...(service ? { MessagingServiceSid: service } : { From: from! }),
    });
    try {
      const response = await fetch(
        'https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json',
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          body,
          headers: {
            Authorization:
              'Basic ' + Buffer.from(key + ':' + secret).toString('base64'),
          },
        },
      );
      if (!response.ok) throw new Error();
      const receipt = (await response.json()) as {
        sid?: string;
        status?: string;
      };
      if (
        !receipt.sid ||
        ['failed', 'undelivered'].includes(receipt.status ?? '')
      )
        throw new Error();
    } catch {
      throw new ServiceUnavailableException('SMS delivery failed');
    }
  }
}
const phone = z.string().regex(/^\+[1-9]\d{6,14}$/);
const optional = z.string().max(500).optional();
const application = z.strictObject({
  name: z.string().trim().min(1).max(100),
  vehicleType: z.enum(['bicycle', 'ebike', 'scooter', 'car']),
  model: optional,
  plate: optional,
  note: optional,
});
const view = `SELECT r.details || jsonb_strip_nulls(jsonb_build_object('id',r.id,'userId',r.user_id,'phone',a.phone,'status',r.status,'version',r.version,'createdAt',r.created_at,'reviewedAt',r.reviewed_at,'reason',r.reason,'courierId',CASE WHEN r.status='APPROVED' THEN r.user_id END)) AS item
 FROM role_requests r JOIN accounts a ON a.id=r.user_id WHERE r.role='RIDER'`;
export async function rider(sql: Sql, req: Request) {
  const {
    rows: [row],
  } = await sql.query(
    `SELECT a.id FROM sessions s JOIN accounts a ON s.user_id=a.id WHERE s.token_hash=$1 AND s.audience='courier' AND s.revoked_at IS NULL AND s.expires_at>now() AND a.disabled_at IS NULL AND a.phone_verified_at IS NOT NULL`,
    [digestToken(bearer(req))],
  );
  if (!row) throw new UnauthorizedException();
  return String(row.id);
}
@Controller()
export class CourierController {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(SmsSender) private readonly sms: SmsSender,
  ) {}
  @Post(['courier/auth/otp', 'account/phone/otp'])
  @HttpCode(200)
  async issue(@Req() req: Request) {
    const { phone: target } = validate(z.strictObject({ phone }), req.body);
    const challengeId = randomUUID(),
      code = randomInt(1000000).toString().padStart(6, '0');
    const times = await this.db.transaction(async (sql) => {
      const uid = req.path.toLowerCase().includes('/account/phone/')
        ? await actor(sql, bearer(req), false)
        : null;
      const audience = uid ? 'phone' : 'courier';
      await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1))', [
        target,
      ]);
      const {
        rows: [rate],
      } = await sql.query(
        `SELECT count(*)>=6 OR max(issued_at)>now()-interval '60 seconds' AS limited FROM auth_challenges WHERE target=$1 AND issued_at>now()-interval '1 hour'`,
        [target],
      );
      if (rate.limited) throw new HttpException('Try again later', 429);
      await sql.query(
        'UPDATE auth_challenges SET consumed_at=now() WHERE audience=$2 AND target=$1 AND consumed_at IS NULL',
        [target, audience],
      );
      return (
        await sql.query(
          `INSERT INTO auth_challenges(id,audience,purpose,target,code_digest,expires_at,account_id) VALUES($1,$4,$5,$2,$3,now()+interval '5 minutes',$6) RETURNING expires_at AS "expiresAt",issued_at+interval '60 seconds' AS "resendAt"`,
          [
            challengeId,
            target,
            codeHash(challengeId, code),
            audience,
            uid ? 'link' : 'sign-in',
            uid,
          ],
        )
      ).rows[0];
    });
    await this.sms.send(target, code);
    return { challengeId, ...times };
  }
  @Post(['courier/auth/otp/confirm', 'account/phone/otp/confirm'])
  @HttpCode(200)
  async confirm(@Req() req: Request) {
    const data = validate(
      z.strictObject({
        phone,
        challengeId: z.uuid(),
        otp: z.string().regex(/^\d{6}$/),
      }),
      req.body,
    );
    const proof = await this.db.transaction(async (sql) => {
      const uid = req.path.toLowerCase().includes('/account/phone/')
        ? await actor(sql, bearer(req), false)
        : null;
      const {
        rows: [challenge],
      } = await sql.query(
        `SELECT code_digest FROM auth_challenges WHERE audience=$3 AND account_id IS NOT DISTINCT FROM $4::uuid AND id=$1 AND target=$2 AND expires_at>now() AND consumed_at IS NULL AND attempts<5 FOR UPDATE`,
        [data.challengeId, data.phone, uid ? 'phone' : 'courier', uid],
      );
      if (!challenge) return null;
      if (
        !timingSafeEqual(
          challenge.code_digest as Uint8Array,
          codeHash(data.challengeId, data.otp),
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
      if (uid) {
        await sql.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1,1))',
          [data.phone],
        );
        const { rows } = await sql.query(
          `UPDATE accounts SET phone=$1,phone_verified_at=now() WHERE id=$2 AND (phone_verified_at IS NULL OR phone=$1) AND NOT EXISTS(SELECT FROM accounts WHERE phone=$1 AND id<>$2 AND phone_verified_at IS NOT NULL) RETURNING id`,
          [data.phone, uid],
        );
        if (!rows.length) throw new ConflictException();
        return { ok: true };
      }
      const verificationToken = randomBytes(32).toString('base64url');
      const {
        rows: [expires],
      } = await sql.query(
        `INSERT INTO courier_proofs VALUES($1,$2,now()+interval '5 minutes') RETURNING expires_at AS "expiresAt"`,
        [digestToken(verificationToken), data.phone],
      );
      return { verificationToken, ...expires };
    });
    if (!proof) throw new UnauthorizedException();
    return proof;
  }
  @Post('courier/auth/sign-in')
  @HttpCode(200)
  async login(@Req() req: Request) {
    const data = validate(
      z.union([
        z.strictObject({
          phone,
          verificationToken: z.string().length(43),
          newPassword: password.optional(),
        }),
        z.strictObject({ phone, password: z.string().min(1).max(1024) }),
      ]),
      req.body,
    );
    const signingIn = 'password' in data;
    if (signingIn) {
      // Persist failed attempts even when the login transaction rolls back.
      const limited = await this.db.transaction(async (sql) => {
        await sql.query(
          "DELETE FROM ride_login_limits WHERE started_at < now()-interval '15 minutes'",
        );
        for (const [key, limit] of [
          [data.phone, 6],
          ['ip:' + req.ip, 60],
        ] as const) {
          const {
            rows: [r],
          } = await sql.query(
            'INSERT INTO ride_login_limits(bucket,attempts) VALUES($1,1) ON CONFLICT(bucket) DO UPDATE SET attempts=ride_login_limits.attempts+1 RETURNING attempts',
            [digestToken(key)],
          );
          if (Number(r.attempts) > limit) return true;
        }
        return false;
      });
      if (limited) throw new HttpException('Try again later', 429);
    }
    return this.db.transaction(async (sql) => {
      await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1))', [
        data.phone,
      ]);
      if (!signingIn) {
        if (
          !(
            await sql.query(
              'DELETE FROM courier_proofs WHERE token_hash=$1 AND phone=$2 AND expires_at>now() RETURNING phone',
              [digestToken(data.verificationToken), data.phone],
            )
          ).rows.length
        )
          throw new UnauthorizedException();
        await sql.query(
          `INSERT INTO accounts(phone,phone_verified_at,name) VALUES($1,now(),'Rider') ON CONFLICT DO NOTHING`,
          [data.phone],
        );
      }
      const {
        rows: [user],
      } = await sql.query(
        `SELECT a.id,c.secret FROM accounts a LEFT JOIN ride_credentials c ON c.user_id=a.id WHERE a.phone=$1 AND a.phone_verified_at IS NOT NULL AND a.disabled_at IS NULL FOR UPDATE OF a`,
        [data.phone],
      );
      if (signingIn) {
        const secret = user?.secret;
        const [salt, expected] = (typeof secret === 'string' ? secret : 'missing:').split(':');
        const result = (await derive(data.password, salt, 64)) as Buffer;
        if (!expected || !timingSafeEqual(result, Buffer.from(expected, 'hex')))
          throw new UnauthorizedException();
        await sql.query('DELETE FROM ride_login_limits WHERE bucket=$1', [
          digestToken(data.phone),
        ]);
      }
      if (!user) throw new UnauthorizedException();
      if (!signingIn && data.newPassword) {
        await sql.query('DELETE FROM ride_login_limits WHERE bucket=$1', [
          digestToken(data.phone),
        ]);
        const salt = randomBytes(16).toString('hex');
        const hash = (await derive(data.newPassword, salt, 64)) as Buffer;
        await sql.query(
          'INSERT INTO ride_credentials(user_id,secret) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET secret=EXCLUDED.secret',
          [user.id, salt + ':' + hash.toString('hex')],
        );
        await sql.query(
          "UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND audience='courier' AND revoked_at IS NULL",
          [user.id],
        );
        await sql.query('DELETE FROM courier_proofs WHERE phone=$1', [
          data.phone,
        ]);
      }
      const token = randomBytes(32).toString('base64url');
      const {
        rows: [expiry],
      } = await sql.query(
        `INSERT INTO sessions(token_hash,user_id,audience,expires_at) VALUES($1,$2,'courier',now()+interval '12 hours') RETURNING expires_at AS "expiresAt"`,
        [digestToken(token), user.id],
      );
      const {
        rows: [status],
      } = await sql.query(
        `SELECT (SELECT status FROM memberships WHERE user_id=$1 AND role='RIDER' AND scope_type='account' AND status<>'REVOKED') AS membership,(SELECT status FROM role_requests WHERE user_id=$1 AND role='RIDER' ORDER BY created_at DESC LIMIT 1) AS request`,
        [user.id],
      );
      const state =
        status.membership === 'ACTIVE'
          ? 'APPROVED'
          : status.membership === 'SUSPENDED'
            ? 'SUSPENDED'
            : status.request === 'APPROVED'
              ? 'APPLY'
              : (status.request ?? 'APPLY');
      return {
        token,
        accountId: user.id,
        ...expiry,
        memberships:
          state === 'APPROVED' ? await links(sql, String(user.id), null) : [],
        state,
      };
    });
  }
  @Post('courier/account/change-phone')
  @HttpCode(200)
  changePhone(@Req() req: Request) {
    const data = validate(
      z.strictObject({
        previous: phone,
        next: phone,
        oldProof: z.string().length(43),
        newProof: z.string().length(43),
      }),
      req.body,
    );
    if (data.previous === data.next) throw new ConflictException();
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      for (const target of [data.previous, data.next].sort())
        await sql.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1,1))',
          [target],
        );
      const { rows } = await sql.query(
        `DELETE FROM courier_proofs WHERE expires_at>clock_timestamp() AND
      ((phone=$1 AND token_hash=$2) OR (phone=$3 AND token_hash=$4)) RETURNING phone`,
        [
          data.previous,
          digestToken(data.oldProof),
          data.next,
          digestToken(data.newProof),
        ],
      );
      if (rows.length !== 2) throw new UnauthorizedException();
      const account = await sql.query(
        `UPDATE accounts SET phone=$3,phone_verified_at=now() WHERE id=$1 AND phone=$2
     AND NOT EXISTS(SELECT FROM accounts WHERE phone=$3 AND phone_verified_at IS NOT NULL)
     AND NOT EXISTS(SELECT FROM courier_shifts WHERE user_id=$1 AND status='ACTIVE') RETURNING id`,
        [uid, data.previous, data.next],
      );
      if (!account.rows.length) throw new ConflictException();
      await sql.query('DELETE FROM ride_credentials WHERE user_id=$1', [uid]);
      await sql.query(
        'DELETE FROM courier_proofs WHERE phone=ANY($1::text[])',
        [[data.previous, data.next]],
      );
      await sql.query(
        "UPDATE auth_challenges SET consumed_at=now() WHERE audience IN ('courier','phone') AND target=ANY($1::text[]) AND consumed_at IS NULL",
        [[data.previous, data.next]],
      );
      await sql.query(
        'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
        [uid],
      );
      return { ok: true };
    });
  }
  @Post('courier/auth/sign-out')
  @HttpCode(200)
  logout(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await sql.query('DELETE FROM ride_devices WHERE session_hash=$1', [
        digestToken(bearer(req)),
      ]);
      await sql.query(
        "UPDATE sessions SET revoked_at=now() WHERE token_hash=$1 AND audience='courier'",
        [digestToken(bearer(req))],
      );
      return { ok: true };
    });
  }
  @Post('courier/auth/sign-up')
  @HttpCode(200)
  signup(@Req() req: Request) {
    const data = validate(application, req.body);
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      return command(sql, req, uid, async () => {
        await lockSubject(sql, uid);
        const {
          rows: [created],
        } = await sql.query(
          `INSERT INTO role_requests(user_id,role,details) SELECT $1::uuid,'RIDER',$2::jsonb WHERE NOT EXISTS(SELECT FROM memberships WHERE user_id=$1 AND role='RIDER' AND status<>'REVOKED') ON CONFLICT DO NOTHING RETURNING id`,
          [uid, JSON.stringify(data)],
        );
        if (!created) throw new ConflictException();
        await sql.query(
          'UPDATE accounts SET name=$2 WHERE id=$1 AND email IS NULL',
          [uid, data.name],
        );
        return (await sql.query(view + ' AND r.id=$1', [created.id])).rows[0]
          .item;
      });
    });
  }
  @Get('courier/account/application')
  current(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await rider(sql, req);
      const item = (
        await sql.query(
          view + ' AND r.user_id=$1 ORDER BY r.created_at DESC LIMIT 1',
          [uid],
        )
      ).rows[0]?.item;
      if (!item) throw new NotFoundException();
      return item;
    });
  }
  @Get('admin/resources/couriers/applications')
  list(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      return (
        await sql.query(
          view +
            ' AND ($1::text IS NULL OR r.status=$1) ORDER BY r.created_at DESC',
          [req.query.status ?? null],
        )
      ).rows.map((r) => r.item);
    });
  }
  @Get('admin/resources/couriers/applications/:id')
  detail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      const item = (await sql.query(view + ' AND r.id=$1', [id])).rows[0]?.item;
      if (!item) throw new NotFoundException();
      return item;
    });
  }
  @Post([
    'admin/resources/couriers/applications/:id/approve',
    'admin/resources/couriers/applications/:id/reject',
  ])
  @HttpCode(200)
  review(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const approved = req.path.endsWith('/approve');
    const data = validate(
      z.strictObject({
        expectedVersion: z.number().int(),
        reason: approved ? optional : z.string().trim().min(1),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const admin = await actor(sql, bearer(req), true);
      return command(sql, req, admin, async () => {
        const {
          rows: [target],
        } = await sql.query(
          "SELECT user_id FROM role_requests WHERE id=$1 AND role='RIDER'",
          [id],
        );
        if (!target) throw new NotFoundException();
        const uid = String(target.user_id);
        await lockSubject(sql, uid);
        const status = approved ? 'APPROVED' : 'REJECTED';
        const {
          rows: [updated],
        } = await sql.query(
          `UPDATE role_requests SET reviewed_at=now(),reviewed_by=$2,status=$3,version=version+1,reason=$4 WHERE id=$1 AND status='PENDING' AND version=$5 RETURNING details`,
          [id, admin, status, data.reason ?? null, data.expectedVersion],
        );
        if (!updated) throw new ConflictException();
        if (approved) {
          await grant(sql, uid, 'RIDER');
          await sql.query(
            'INSERT INTO rider_profiles VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET details=excluded.details',
            [uid, JSON.stringify(updated.details)],
          );
        }
        await sql.query(
          "INSERT INTO access_history(actor_id,subject_id,action,role,reason) VALUES($1,$2,$3,'RIDER',$4)",
          [admin, uid, status, data.reason ?? null],
        );
        return (await sql.query(view + ' AND r.id=$1', [id])).rows[0].item;
      });
    });
  }
}
