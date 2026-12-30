import {
  Controller,
  Get,
  Post,
  Inject,
  Req,
  HttpCode,
  UnauthorizedException,
  ConflictException,
  Res,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import type { Request, Response } from 'express';
import { Database } from '../../database.js';
import { session, validate, email } from './customer-auth.js';
import { actor, bearer, digestToken } from '../../access.js';

const keys = {
  google: createRemoteJWKSet(
    new URL('https://www.googleapis.com/oauth2/v3/certs'),
  ),
  apple: createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys')),
};
const issuer = {
  google: ['https://accounts.google.com', 'accounts.google.com'],
  apple: ['https://appleid.apple.com'],
};
const clients = () => ({
  google: process.env.GOOGLE_CLIENT_ID?.trim(),
  apple: process.env.APPLE_SERVICE_ID?.trim(),
});
@Controller('account/auth')
export class Social {
  constructor(@Inject(Database) private db: Database) {}
  @Get('providers')
  async providers(@Res({ passthrough: true }) res: Response) {
    const providers = clients();
    if (!providers.google && !providers.apple) return { providers: {} };
    const nonce = randomBytes(32).toString('base64url');
    const browser = randomBytes(32).toString('base64url');
    await this.db.transaction(async (sql) => {
      await sql.query('DELETE FROM social_nonces WHERE expires_at<=now()');
      await sql.query(
        "INSERT INTO social_nonces(nonce,proof,expires_at) VALUES($1,$2,now()+interval '10 minutes')",
        [nonce, digestToken(browser)],
      );
    });
    res.cookie('yespiz_oidc', browser, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/v1/account/auth',
      maxAge: 600000,
    });
    return { providers, nonce };
  }
  @Post('social')
  @HttpCode(200)
  async login(@Req() req: Request) {
    const { provider, idToken } = validate(
      z.strictObject({
        provider: z.enum(['apple', 'google']),
        idToken: z.string().min(1).max(12000),
      }),
      req.body,
    );
    const audience = clients()[provider];
    const cookie = req
      .get('cookie')
      ?.match(/(?:^|;\s*)yespiz_oidc=([\w-]{43})(?:;|$)/)?.[1];
    if (!audience || !cookie) throw new UnauthorizedException();
    const { payload } = await jwtVerify(idToken, keys[provider], {
      issuer: issuer[provider],
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
      maxTokenAge: '10 minutes',
    }).catch(() => {
      throw new UnauthorizedException();
    });
    if (
      !payload.sub ||
      typeof payload.nonce !== 'string' ||
      (payload.azp && payload.azp !== audience)
    )
      throw new UnauthorizedException();
    return this.db.transaction(async (sql) => {
      const used = await sql.query(
        'DELETE FROM social_nonces WHERE nonce=$1 AND proof=$2 AND provider IS NULL AND expires_at>now() RETURNING nonce',
        [payload.nonce, digestToken(cookie)],
      );
      if (!used.rows.length) throw new UnauthorizedException();
      const {
        rows: [linked],
      } = await sql.query(
        'SELECT user_id FROM social_logins WHERE provider=$1 AND subject=$2',
        [provider, payload.sub],
      );
      if (linked) return session(sql, String(linked.user_id));
      if (payload.email_verified !== true && payload.email_verified !== 'true')
        throw new UnauthorizedException();
      const address = validate(email, payload.email);
      const linkToken = randomBytes(32).toString('base64url');
      await sql.query(
        "INSERT INTO social_nonces(nonce,provider,subject,email,proof,expires_at) VALUES($1,$2,$3,$4,$5,now()+interval '10 minutes')",
        [payload.nonce, provider, payload.sub, address, digestToken(linkToken)],
      );
      return { next: 'verify', email: address, linkToken };
    });
  }
  @Post('social/link')
  @HttpCode(200)
  link(@Req() req: Request) {
    const { linkToken } = validate(
      z.strictObject({ linkToken: z.string().length(43) }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const {
        rows: [pending],
      } = await sql.query(
        `DELETE FROM social_nonces n USING accounts a WHERE n.proof=$1 AND n.expires_at>now()
      AND n.provider IS NOT NULL AND a.id=$2 AND a.email=n.email AND a.email_verified_at IS NOT NULL RETURNING n.provider,n.subject`,
        [digestToken(linkToken), uid],
      );
      if (!pending) throw new UnauthorizedException();
      const inserted = await sql.query(
        'INSERT INTO social_logins(provider,subject,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING user_id',
        [pending.provider, pending.subject, uid],
      );
      if (!inserted.rows.length) throw new ConflictException();
      return { ok: true };
    });
  }
}
