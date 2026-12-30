import {
  Controller,
  Get,
  Post,
  Req,
  Inject,
  ConflictException,
  HttpCode,
  ForbiddenException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database } from '../../database.js';
import { command } from '../../access.js';
import { validate } from '../identity/customer-auth.js';
import { caseInput, newCase } from './workflow.js';
import { scope } from './scope.js';

const path = ['admin/cases', 'business/cases'];
@Controller()
export class Cases {
  constructor(@Inject(Database) private db: Database) {}
  @Get(path)
  list(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const { uid, admin } = await scope(sql, req);
      return (
        await sql.query(
          `SELECT c.id,c.title,c.kind,c.priority,c.state,c.version,c.reference,c.due_at AS due,c.due_at<now() AND c.state<>'resolved' AS overdue,
       b.data->>'name' AS branch, a.name AS assignee,c.assignee=$2 AS mine,
       CASE WHEN $1 THEN c.customer END AS customer,
       (SELECT json_agg(json_build_object('action',h.action,'note',h.note,'by',CASE WHEN NOT $1 AND h.actor_id=c.customer THEN 'Customer' ELSE u.name END,'at',h.created_at) ORDER BY h.version) FROM case_history h JOIN accounts u ON u.id=h.actor_id WHERE h.case_id=c.id) AS history
       FROM work_cases c LEFT JOIN accounts a ON c.assignee=a.id LEFT JOIN branches b ON c.branch_id=b.id LEFT JOIN restaurants r ON b.restaurant_id=r.id
       WHERE $1::boolean OR (r.owner_id=$2 AND r.status='APPROVED')
       ORDER BY c.state='resolved',c.priority='urgent' DESC,c.due_at LIMIT 500`,
          [admin, uid],
        )
      ).rows;
    });
  }
  @Post(path)
  @HttpCode(200)
  open(@Req() req: Request) {
    const data = validate(caseInput, req.body);
    return this.db.transaction(async (sql) => {
      const { uid, admin } = await scope(sql, req);
      return command(sql, req, uid, async () => {
        if (data.reference) {
          const {
            rows: [row],
          } = await sql.query(
            'SELECT branch_id,user_id FROM orders WHERE reference=$1',
            [data.reference],
          );
          if (!row) throw new ForbiddenException();
          data.branchId = typeof row.branch_id === 'string' ? row.branch_id : undefined;
          data.customer = String(row.user_id);
        } else if (!admin && data.customer) throw new ForbiddenException();
        if (
          !admin &&
          !(
            await sql.query(
              "SELECT b.id FROM branches b JOIN restaurants r ON r.id=b.restaurant_id WHERE b.id=$1 AND r.owner_id=$2 AND r.status='APPROVED'",
              [data.branchId ?? null, uid],
            )
          ).rows.length
        )
          throw new ForbiddenException();
        return newCase(sql, uid, data);
      });
    });
  }
  @Post(['admin/cases/:id', 'business/cases/:id'])
  @HttpCode(200)
  update(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const { version, action, note } = validate(
      z.strictObject({
        version: z.int().positive(),
        action: z.enum(['claim', 'resolve', 'reopen', 'note', 'escalate']),
        note: z.string().trim().min(2).max(800),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const { uid, admin } = await scope(sql, req);
      return command(sql, req, uid, async () => {
        const {
          rows: [c],
        } = await sql.query(
          `SELECT c.state,c.assignee FROM work_cases c LEFT JOIN branches b ON b.id=c.branch_id LEFT JOIN restaurants r ON r.id=b.restaurant_id
        WHERE c.id=$1 AND c.version=$2 AND ($3::boolean OR (r.owner_id=$4 AND r.status='APPROVED')) FOR UPDATE OF c`,
          [id, version, admin, uid],
        );
        if (
          !c ||
          (c.state === 'resolved') !== (action === 'reopen') ||
          (action === 'resolve' &&
            (c.state !== 'working' || (!admin && c.assignee !== uid))) ||
          (action === 'claim' && c.assignee && !admin)
        )
          throw new ConflictException();
        await sql.query(
          `UPDATE work_cases SET state=CASE $2 WHEN 'claim' THEN 'working' WHEN 'reopen' THEN 'open' WHEN 'resolve' THEN 'resolved' ELSE state END,
         assignee=CASE WHEN $2='claim' THEN $3 WHEN $2='reopen' THEN NULL ELSE assignee END,
         priority=CASE WHEN $2='escalate' THEN 'urgent' ELSE priority END,
         due_at=CASE WHEN $2='escalate' THEN least(due_at,now()+interval '1 hour') WHEN $2='reopen' THEN now()+interval '24 hours' ELSE due_at END,
         version=version+1,updated_at=now() WHERE id=$1`,
          [id, action, uid],
        );
        await sql.query(
          'INSERT INTO case_history(case_id,version,actor_id,action,note) VALUES($1,$2,$3,$4,$5)',
          [id, version + 1, uid, action, note],
        );
        return { ok: true };
      });
    });
  }
  @Post('business/quality/:reference')
  @HttpCode(200)
  inspect(@Req() req: Request) {
    const { seal, recipe, condition, note } = validate(
      z.strictObject({
        seal: z.boolean(),
        recipe: z.boolean(),
        condition: z.boolean(),
        note: z.string().trim().max(500),
      }),
      req.body,
    );
    const reference = String(req.params.reference);
    return this.db.transaction(async (sql) => {
      const { uid } = await scope(sql, req);
      return command(sql, req, uid, async () => {
        const {
          rows: [order],
        } = await sql.query(
          `SELECT o.branch_id FROM orders o JOIN branches b ON b.id=o.branch_id JOIN restaurants r ON r.id=b.restaurant_id WHERE r.owner_id=$1 AND r.status='APPROVED' AND o.reference=$2 AND o.state='preparing' FOR UPDATE OF o`,
          [uid, reference],
        );
        if (!order) throw new ConflictException();
        const {
          rows: [result],
        } = await sql.query(
          'INSERT INTO food_checks(reference,operator_id,seal,recipe,condition,note) VALUES($1,$2,$3,$4,$5,$6) RETURNING passed',
          [reference, uid, seal, recipe, condition, note],
        );
        if (!result.passed)
          await newCase(sql, uid, {
            kind: 'quality',
            priority: 'urgent',
            hours: 1,
            branchId: String(order.branch_id),
            reference,
            title: 'Food quality hold',
            note: [
              !seal && 'Packaging',
              !recipe && 'Recipe',
              !condition && 'Condition',
              note,
            ]
              .filter(Boolean)
              .join(' · '),
          });
        return result;
      });
    });
  }
}
