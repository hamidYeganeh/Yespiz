import { z } from 'zod';
import type { Sql } from '../../database.js';

export const caseInput = z.strictObject({
  kind: z.enum(['quality', 'service', 'operations', 'delivery', 'feedback']),
  reference: z.string().min(1).max(64).optional(),
  branchId: z.uuid().optional(),
  customer: z.uuid().optional(),
  title: z.string().trim().min(3).max(150),
  note: z.string().trim().max(800),
  priority: z.enum(['urgent', 'normal']),
  hours: z.int().min(1).max(720),
});
export async function newCase(
  sql: Sql,
  uid: string,
  data: z.infer<typeof caseInput>,
) {
  const {
    rows: [row],
  } = await sql.query(
    `INSERT INTO work_cases(kind,branch_id,customer,reference,title,priority,due_at,created_by)
 VALUES($1,$2,$3,$4,$5,$6,now()+$7::int*interval '1 hour',$8) RETURNING id`,
    [
      data.kind,
      data.branchId ?? null,
      data.customer ?? null,
      data.reference ?? null,
      data.title,
      data.priority,
      data.hours,
      uid,
    ],
  );
  await sql.query(
    "INSERT INTO case_history(case_id,version,actor_id,action,note) VALUES($1,1,$2,'open',$3)",
    [row.id, uid, data.note],
  );
  return row;
}
