import {
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { Database, type Sql } from '../../database.js';
import { actor, bearer, command } from '../../access.js';

const requestView = `SELECT jsonb_strip_nulls(jsonb_build_object(
 'id',r.id,'userId',r.user_id,'role',r.role,'status',r.status,'version',r.version,
 'createdAt',r.created_at,'reviewedAt',r.reviewed_at,'reason',r.reason,
 'name',a.name,'email',a.email,'phone',r.details->>'phone','note',r.details->>'note')) AS item
 FROM role_requests r JOIN accounts a ON a.id=r.user_id WHERE r.role='BUSINESS'`;

function fields(req: Request, allowed: string[]) {
  const body: Record<string, unknown> = req.body;
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !allowed.includes(k))
  )
    throw new UnprocessableEntityException();
  return body;
}

export async function lockSubject(sql: Sql, id: string) {
  const { rows } = await sql.query(
    'SELECT id FROM accounts WHERE id=$1 AND disabled_at IS NULL FOR UPDATE',
    [id],
  );
  if (!rows.length) throw new NotFoundException();
}

export async function grant(sql: Sql, subject: string, role: string) {
  const {
    rows: [membership],
  } = await sql.query(
    `INSERT INTO memberships(user_id,role,scope_type)
    VALUES($1,$2,'account') ON CONFLICT DO NOTHING
    RETURNING id,role,scope_type AS "scopeType",status,version`,
    [subject, role],
  );
  if (!membership) throw new ConflictException('Existing membership');
  return membership;
}

@Controller()
export class RolesController {
  constructor(@Inject(Database) private readonly db: Database) {}

  private authorized(
    req: Request,
    admin: boolean,
    run: (sql: Sql, uid: string) => Promise<unknown>,
  ) {
    const token = bearer(req);
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, token, admin);
      return req.method === 'POST'
        ? command(sql, req, uid, () => run(sql, uid))
        : run(sql, uid);
    });
  }

  @Get('account/roles')
  roles(@Req() req: Request) {
    return this.authorized(req, false, (sql, uid) => this.readRoles(sql, uid));
  }

  @Get('business/account/access')
  access(@Req() req: Request) {
    return this.authorized(req, false, async (sql, uid) => {
      const {
        rows: [entry],
      } = await sql.query(
        `SELECT
          (SELECT status FROM memberships WHERE user_id=$1 AND role='BUSINESS' AND scope_type='account' AND status<>'REVOKED') AS membership,
          EXISTS(SELECT FROM restaurants WHERE owner_id=$1 AND status<>'ARCHIVED') AS owns,
          latest.status,latest.reason
          FROM (SELECT 1) base LEFT JOIN LATERAL
          (SELECT status,reason FROM role_requests WHERE user_id=$1 AND role='BUSINESS' ORDER BY created_at DESC LIMIT 1) latest ON true`,
        [uid],
      );
      if (entry.membership === 'ACTIVE')
        return {
          state: entry.owns ? 'MANAGE_RESTAURANTS' : 'REGISTER_RESTAURANT',
        };
      if (entry.membership === 'SUSPENDED') return { state: 'SUSPENDED' };
      if (entry.status === 'REJECTED')
        return { state: 'REJECTED', reason: entry.reason ?? undefined };
      return { state: entry.status === 'PENDING' ? 'PENDING' : 'APPLY' };
    });
  }

  @Get('admin/account/users')
  lookup(@Req() req: Request) {
    return this.authorized(req, true, async (sql) => {
      const query = req.query.query;
      if (typeof query !== 'string' || !query.trim() || query.length > 254)
        throw new UnprocessableEntityException();
      const key = query.trim().toLowerCase();
      const { rows } = await sql.query(
        `SELECT jsonb_strip_nulls(jsonb_build_object('userId',id,'name',name,
          'email',CASE WHEN email_verified_at IS NOT NULL THEN email END,
          'phone',CASE WHEN phone_verified_at IS NOT NULL THEN phone END)) AS item
         FROM accounts WHERE disabled_at IS NULL AND (id::text=$1
           OR (email_verified_at IS NOT NULL AND email=$1)
           OR (phone_verified_at IS NOT NULL AND phone=$2)) LIMIT 2`,
        [key, key.replace(/[ ()-]/g, '')],
      );
      return rows.map((r) => r.item);
    });
  }

  @Get('admin/account/users/:id/roles')
  memberRoles(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.authorized(req, true, async (sql) => {
      const account = await sql.query(
        'SELECT id FROM accounts WHERE id=$1 AND disabled_at IS NULL',
        [id],
      );
      if (!account.rows.length) throw new NotFoundException();
      return this.readRoles(sql, id);
    });
  }

  private async readRoles(sql: Sql, uid: string) {
    const { rows } = await sql.query(
      `SELECT jsonb_strip_nulls(jsonb_build_object(
        'id',id,'role',role,'scopeType',scope_type,'scopeId',scope_id,'status',status,'version',version)) AS item
        FROM memberships WHERE user_id=$1 ORDER BY role,id`,
      [uid],
    );
    const {
      rows: [latest],
    } = await sql.query(
      `SELECT jsonb_strip_nulls(jsonb_build_object(
        'id',id,'status',status,'reason',reason)) AS item FROM role_requests
        WHERE user_id=$1 AND role='BUSINESS' ORDER BY created_at DESC LIMIT 1`,
      [uid],
    );
    return {
      memberships: rows.map((r) => r.item),
      businessRequest: latest?.item,
    };
  }

  @Post('account/roles')
  @HttpCode(200)
  apply(@Req() req: Request) {
    const body = fields(req, ['role', 'phone', 'note']);
    if (
      body.role !== 'BUSINESS' ||
      (body.note !== undefined && typeof body.note !== 'string') ||
      (body.phone !== undefined &&
        (typeof body.phone !== 'string' ||
          !/^\+[1-9]\d{6,14}$/.test(body.phone)))
    )
      throw new UnprocessableEntityException();
    return this.authorized(req, false, async (sql, uid) => {
      await lockSubject(sql, uid);
      const {
        rows: [created],
      } = await sql.query(
        `INSERT INTO role_requests(user_id,role,details)
        SELECT $1::uuid,'BUSINESS',$2::jsonb WHERE NOT EXISTS
        (SELECT FROM memberships WHERE user_id=$1 AND role='BUSINESS' AND status<>'REVOKED')
        ON CONFLICT DO NOTHING RETURNING id`,
        [uid, JSON.stringify(body)],
      );
      if (!created) throw new ConflictException();
      return (await sql.query(requestView + ' AND r.id=$1', [created.id]))
        .rows[0].item;
    });
  }

  @Get('account/roles/requests')
  mine(@Req() req: Request) {
    return this.authorized(req, false, async (sql, uid) =>
      (
        await sql.query(
          requestView + ' AND r.user_id=$1 ORDER BY r.created_at DESC',
          [uid],
        )
      ).rows.map((r) => r.item),
    );
  }

  @Get('admin/account/roles/requests')
  queue(@Req() req: Request) {
    const status = req.query.status;
    if (
      status !== undefined &&
      (typeof status !== 'string' || !['PENDING', 'APPROVED', 'REJECTED'].includes(status))
    )
      throw new UnprocessableEntityException();
    return this.authorized(req, true, async (sql) =>
      (
        await sql.query(
          requestView +
            ' AND ($1::text IS NULL OR r.status=$1) ORDER BY r.created_at DESC',
          [status ?? null],
        )
      ).rows.map((r) => r.item),
    );
  }

  @Get('admin/account/roles/requests/:id')
  requestDetail(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.authorized(req, true, async (sql) => {
      const { rows } = await sql.query(requestView + ' AND r.id=$1', [id]);
      if (!rows.length) throw new NotFoundException();
      return rows[0].item;
    });
  }

  @Get('admin/resources/audit')
  audit(@Req() req: Request) {
    return this.authorized(req, true, async (sql) => {
      const { rows } = await sql.query(
        `SELECT actor AS "actorId", action, stamp AS "at", resource AS "resourceId", coalesce(reason,'') AS reason
         FROM (
           SELECT actor_id AS actor, 'market.' || action AS action, created_at AS stamp,
             market_id AS resource, reason, version AS seq FROM market_history
           UNION ALL
           SELECT actor_id, 'role.' || role || '.' || action, created_at, subject_id, reason, id FROM access_history
         ) events ORDER BY stamp DESC, seq DESC, resource LIMIT 200`,
      );
      return rows;
    });
  }

  @Post('admin/account/roles/requests/:id/approve')
  @HttpCode(200)
  approve(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.review(req, id, 'APPROVED');
  }

  @Post('admin/account/roles/requests/:id/reject')
  @HttpCode(200)
  reject(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.review(req, id, 'REJECTED');
  }

  private review(req: Request, id: string, status: 'APPROVED' | 'REJECTED') {
    const { expectedVersion, reason } = fields(req, [
      'expectedVersion',
      'reason',
    ]);
    if (
      !Number.isSafeInteger(expectedVersion) ||
      (reason !== undefined && typeof reason !== 'string') ||
      (status === 'REJECTED' && !(typeof reason === 'string' && reason.trim()))
    )
      throw new UnprocessableEntityException();
    return this.authorized(req, true, async (sql, uid) => {
      const {
        rows: [target],
      } = await sql.query(
        "SELECT user_id FROM role_requests WHERE id=$1 AND role='BUSINESS'",
        [id],
      );
      if (!target) throw new NotFoundException();
      const subject = String(target.user_id);
      await lockSubject(sql, subject);
      const { rows } = await sql.query(
        `UPDATE role_requests SET status=$2,reviewed_by=$3,
        reviewed_at=now(),reason=$4,version=version+1 WHERE id=$1 AND version=$5 AND status='PENDING' RETURNING id`,
        [id, status, uid, reason ?? null, expectedVersion],
      );
      if (!rows.length) throw new ConflictException();
      if (status === 'APPROVED') await grant(sql, subject, 'BUSINESS');
      await sql.query(
        "INSERT INTO access_history(actor_id,subject_id,action,role,reason) VALUES($1,$2,$3,'BUSINESS',$4)",
        [uid, subject, status, reason ?? null],
      );
      return (await sql.query(requestView + ' AND r.id=$1', [id])).rows[0].item;
    });
  }

  @Post('admin/account/users/:id/roles/:membership/revoke')
  @HttpCode(200)
  revoke(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('membership', ParseUUIDPipe) membership: string,
  ) {
    const { reason, expectedVersion } = fields(req, [
      'reason',
      'expectedVersion',
    ]);
    if (
      typeof reason !== 'string' ||
      !reason.trim() ||
      !Number.isSafeInteger(expectedVersion)
    )
      throw new UnprocessableEntityException();
    return this.authorized(req, true, async (sql, uid) => {
      await lockSubject(sql, id);
      const {
        rows: [member],
      } = await sql.query(
        `SELECT role,version,status FROM memberships WHERE id=$1 AND user_id=$2
        AND scope_type='account' AND role IN ('RIDER','BUSINESS') FOR UPDATE`,
        [membership, id],
      );
      if (!member) throw new NotFoundException();
      if (member.version !== expectedVersion || member.status === 'REVOKED')
        throw new ConflictException('STALE_MEMBERSHIP');
      const linked = await sql.query(
        member.role === 'BUSINESS'
          ? "SELECT id FROM restaurants WHERE owner_id=$1 AND status IN ('APPROVED','PENDING') LIMIT 1"
          : "SELECT id FROM fleets WHERE user_id=$1 AND status NOT IN ('ENDED','DECLINED') LIMIT 1",
        [id],
      );
      if (linked.rows.length)
        throw new ConflictException('RESOLVE_LINKED_RESTAURANTS_OR_FLEETS');
      const {
        rows: [result],
      } = await sql.query(
        `UPDATE memberships SET status='REVOKED',version=version+1 WHERE id=$1
        RETURNING id,role,scope_type AS "scopeType",status,version`,
        [membership],
      );
      await sql.query(
        'UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND audience=$2 AND revoked_at IS NULL',
        [id, member.role === 'BUSINESS' ? 'business' : 'courier'],
      );
      await sql.query(
        "INSERT INTO access_history(actor_id,subject_id,action,role,reason) VALUES($1,$2,'REVOKE',$3,$4)",
        [uid, id, member.role, reason.trim()],
      );
      return result;
    });
  }

  @Post('admin/account/users/:id/roles')
  @HttpCode(200)
  assign(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { role, reason } = fields(req, ['role', 'reason']);
    if (
      typeof role !== 'string' ||
      !['RIDER', 'BUSINESS', 'CUSTOMER'].includes(role) ||
      typeof reason !== 'string' ||
      !reason.trim()
    )
      throw new UnprocessableEntityException();
    return this.authorized(req, true, async (sql, uid) => {
      await lockSubject(sql, id);
      const membership = await grant(sql, id, role);
      const pending = await sql.query(
        `UPDATE role_requests SET status='APPROVED',reviewed_by=$3,reviewed_at=now(),
        reason=$4,version=version+1 WHERE user_id=$1 AND role=$2 AND status='PENDING' RETURNING details`,
        [id, role, uid, reason],
      );
      if (role === 'RIDER' && pending.rows[0]) {
        await sql.query(
          'INSERT INTO rider_profiles(user_id, details) VALUES($1,$2) ON CONFLICT(user_id) DO NOTHING',
          [id, JSON.stringify(pending.rows[0].details)],
        );
      }
      await sql.query(
        "INSERT INTO access_history(actor_id,subject_id,action,role,reason) VALUES($1,$2,'GRANT',$3,$4)",
        [uid, id, role, reason],
      );
      return membership;
    });
  }
}
