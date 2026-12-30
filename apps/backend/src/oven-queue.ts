import type { Sql } from './database.js';
import { ConflictException } from '@nestjs/common';

type Oven = { capacity: number };
type Usage = { units: number; starts_at: Date; ends_at: Date };
export function peakUsage(usage: Usage[]) {
  const events = usage.flatMap((row) => [
    [new Date(row.starts_at).getTime(), row.units],
    [new Date(row.ends_at).getTime(), -row.units],
  ]);
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let peak = 0,
    current = 0;
  for (const [, delta] of events) {
    current += delta;
    peak = Math.max(peak, current);
  }
  return peak;
}
function capacity(ovens: unknown, end: Date, usage: Usage[]) {
  const total = ((ovens ?? []) as Oven[]).reduce(
    (sum, oven) => sum + oven.capacity,
    0,
  );
  const used = peakUsage(usage);
  return { total, used, free: Math.max(0, total - used), end };
}

// For hours snapshots only. Reservations must still lock and reread the branch.
export async function attachOvenCapacities(
  sql: Sql,
  branches: Record<string, unknown>[],
  instant: Date,
) {
  const windows = branches
    .filter((branch) => branch.prepMinutes)
    .map((branch) => ({
      branch,
      end: new Date(instant.getTime() + Number(branch.prepMinutes) * 60000),
    }));
  if (!windows.length) return;
  const { rows } = await sql.query(
    `SELECT q.branch_id,q.starts_at,q.ends_at,q.units
     FROM unnest($1::uuid[], $2::timestamptz[]) AS w(branch_id,until_at)
     JOIN oven_queue q ON q.branch_id=w.branch_id
     WHERE q.released_at IS NULL AND (q.expires_at IS NULL OR q.expires_at>now())
       AND q.starts_at<w.until_at AND q.ends_at>$3`,
    [
      windows.map(({ branch }) => branch.id),
      windows.map(({ end }) => end),
      instant,
    ],
  );
  const usage = new Map<string, Usage[]>();
  for (const row of rows as (Usage & { branch_id: string })[]) {
    const bucket = usage.get(row.branch_id);
    if (bucket) bucket.push(row);
    else usage.set(row.branch_id, [row]);
  }
  for (const { branch, end } of windows)
    branch.capacity = capacity(
      branch.ovens,
      end,
      usage.get(String(branch.id)) ?? [],
    );
}

export async function ovenCapacity(
  sql: Sql,
  branchId: string,
  instant: Date,
  lock = false,
) {
  const {
    rows: [branch],
  } = await sql.query(
    `SELECT b.id,b.data->'ovens' AS ovens,b.prep_minutes FROM branches b WHERE b.id=$1` +
      (lock ? ' FOR UPDATE OF b' : ''),
    [branchId],
  );
  if (!branch || !branch.prep_minutes)
    throw new ConflictException('Branch not configured');
  const end = new Date(instant.getTime() + Number(branch.prep_minutes) * 60000);
  const { rows } = await sql.query(
    `SELECT q.starts_at,q.ends_at,q.units FROM oven_queue q WHERE q.branch_id=$1 AND q.released_at IS NULL AND (q.expires_at IS NULL OR q.expires_at>now()) AND q.starts_at<$3 AND q.ends_at>$2`,
    [branch.id, instant, end],
  );
  return capacity(branch.ovens, end, rows as Usage[]);
}
export async function reserveOvens(
  sql: Sql,
  branchId: string,
  instant: Date,
  pizzas: number,
  reference: string,
  expires: Date | null = null,
) {
  if (!Number.isSafeInteger(pizzas) || pizzas < 0)
    throw new ConflictException();
  if (!pizzas) return;
  const capacity = await ovenCapacity(sql, branchId, instant, true);
  if (capacity.free < pizzas) throw new ConflictException('NO_CAPACITY');
  const result = await sql.query(
    'INSERT INTO oven_queue(branch_id,reference,units,starts_at,ends_at,expires_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id',
    [branchId, reference, pizzas, instant, capacity.end, expires],
  );
  if (!result.rows.length) throw new ConflictException('Duplicate reservation');
}

export function deliveryMinutes(pizzas: number, prep: number, travel: number) {
  return Math.max(pizzas > 5 ? 60 : 0, prep + travel);
}

type Kitchen = { free: number; minutes: number };
export function selectKitchen<T extends Kitchen>(options: T[], pizzas: number) {
  return options
    .filter((k) => k.free >= pizzas)
    .sort(
      (a, b) =>
        Number(a.free === pizzas) - Number(b.free === pizzas) ||
        a.minutes - b.minutes ||
        b.free - a.free,
    )[0];
}
