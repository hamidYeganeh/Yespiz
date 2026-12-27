import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import type { Sql } from './database.js';

export function digestToken(token: string) {
  return createHash('sha256').update(token).digest();
}

export function bearer(req: Request) {
  // Cookie requests must carry a custom header, forcing a CORS preflight cross-origin.
  if (req.get('X-Yespiz-Session') === 'cookie') {
    const cookie = req
      .get('cookie')
      ?.match(/(?:^|;\s*)yespiz_session=([\w-]{43})(?:;|$)/)?.[1];
    if (!cookie) throw new UnauthorizedException();
    return cookie;
  }
  const token = req
    .get('authorization')
    ?.match(/^Bearer ([A-Za-z0-9_-]{32,256})$/i)?.[1];
  if (!token) throw new UnauthorizedException();
  return token;
}

export async function actor(sql: Sql, token: string, admin: boolean) {
  const {
    rows: [account],
  } = await sql.query(
    `
    SELECT a.id, s.audience, a.email_verified_at,
      EXISTS (SELECT 1 FROM memberships m WHERE m.user_id=a.id AND m.role='ADMIN'
        AND m.scope_type='platform' AND m.status='ACTIVE') AS privileged
    FROM sessions s JOIN accounts a ON s.user_id=a.id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND a.disabled_at IS NULL
  `,
    [digestToken(token)],
  );
  if (!account) throw new UnauthorizedException();
  if (
    admin
      ? account.audience !== 'admin' || !account.privileged
      : !['business', 'account'].includes(String(account.audience)) ||
        !account.email_verified_at
  )
    throw new ForbiddenException();
  return String(account.id);
}

export async function command(
  sql: Sql,
  req: Request,
  uid: string,
  run: () => Promise<unknown>,
  payload: unknown = req.body ?? {},
) {
  const key = req.get('Idempotency-Key');
  if (!key || key.length > 160)
    throw new BadRequestException('Idempotency-Key');
  const operation = req.method + ' ' + req.path;
  const params = [uid, operation, key, JSON.stringify(payload)];
  await sql.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    JSON.stringify(params.slice(0, 3)),
  ]);
  const {
    rows: [prior],
  } = await sql.query(
    `SELECT result, payload=$4::jsonb AS matches FROM command_results
    WHERE actor_id=$1 AND operation=$2 AND request_key=$3`,
    params,
  );
  if (prior) {
    if (!prior.matches) throw new ConflictException('Idempotency key reused');
    return prior.result;
  }
  const result = await run();
  await sql.query(
    'INSERT INTO command_results(actor_id,operation,request_key,payload,result) VALUES($1,$2,$3,$4,$5)',
    [...params, JSON.stringify(result)],
  );
  return result;
}
