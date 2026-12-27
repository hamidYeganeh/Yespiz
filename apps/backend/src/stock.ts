import type { Sql } from './database.js';
export type Demand = { id: string; quantity: number; extras: string[] };
type Stock = {
  branch_id: string;
  product_id: string;
  remaining: number | null;
  disabled_extras: string[];
};
export function matchStock(rows: Stock[], demand: Demand[]) {
  const products = new Map<string, { quantity: number; extras: Set<string> }>();
  for (const line of demand) {
    const entry = products.get(line.id) ?? {
      quantity: 0,
      extras: new Set<string>(),
    };
    entry.quantity += line.quantity;
    for (const extra of line.extras) entry.extras.add(extra);
    products.set(line.id, entry);
  }
  const coverage = new Map<string, Set<string>>();
  for (const row of rows) {
    const product = products.get(row.product_id);
    if (
      !product ||
      (row.remaining !== null && row.remaining < product.quantity) ||
      row.disabled_extras.some((x) => product.extras.has(x))
    )
      continue;
    const offered = coverage.get(row.branch_id) ?? new Set<string>();
    offered.add(row.product_id);
    coverage.set(row.branch_id, offered);
  }
  return [...coverage]
    .filter(([, items]) => items.size === products.size)
    .map(([id]) => id);
}
export async function availableStock(
  sql: Sql,
  branches: string[],
  revision: number,
  demand: Demand[],
  instant: Date,
  excludeMatch: string | null = null,
) {
  if (!branches.length || !demand.length) return [];
  const { rows } = await sql.query(
    `SELECT i.branch_id,i.product_id,i.remaining-COALESCE((
 SELECT SUM(s.quantity) FROM checkout_matches m JOIN match_stock s ON s.match_id=m.id
 WHERE m.branch_id=i.branch_id AND m.revision=i.revision AND m.expires_at>now() AND m.id IS DISTINCT FROM $5::uuid AND s.product_id=i.product_id
 ),0)::integer AS remaining,i.disabled_extras FROM branch_inventory i
 WHERE branch_id=ANY($1::uuid[]) AND revision=$2 AND available AND (paused_until IS NULL OR paused_until<=$3)
 AND product_id=ANY($4::text[])`,
    [branches, revision, instant, demand.map((d) => d.id), excludeMatch],
  );
  return matchStock(rows as Stock[], demand);
}
