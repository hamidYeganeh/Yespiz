import type { Sql } from '../src/database.js';

// Run in the same transaction as storeDrafts, under the catalog_state lock.
// Only the exact frozen app menu can be listed. Never publish working edits.
export async function publishAppMenu(
  sql: Sql,
  city: string,
  entries: { id: string; source: unknown; rules: unknown }[],
) {
  const { rows: [row] } = await sql.query(
    `SELECT published_revision, products=$2::jsonb AS matches
     FROM catalog_display WHERE city_id=$1 AND NOT EXISTS
       (SELECT FROM catalog_releases WHERE city_id=$1) FOR UPDATE`,
    [city, JSON.stringify(entries.map(({ id, source, rules }) => ({ id, source, rules })))],
  );
  if (!row || row.published_revision) return row?.published_revision;
  if (!row.matches || entries.length !== 42 || new Set(entries.map(i => i.id)).size !== 42)
    throw Error('Vienna menu does not match the shipped products');
  const { rows: [next] } = await sql.query(
    'UPDATE catalog_state SET revision=revision+1 RETURNING revision',
  );
  await sql.query(
    'UPDATE catalog_display SET published_revision=$2,published_at=now() WHERE city_id=$1',
    [city, next.revision],
  );
  return next.revision;
}
export async function storeDrafts(sql: Sql, entries: unknown[]) {
  await sql.query('SELECT revision FROM catalog_state FOR UPDATE');
  const { rows } = await sql.query(
    `INSERT INTO catalog_drafts(id,ordinal,kind,source,rules)
    SELECT id,ordinal,kind,source,rules FROM jsonb_to_recordset($1::jsonb)
    AS entries(id text,ordinal integer,kind text,source jsonb,rules jsonb)
    ON CONFLICT(id) DO NOTHING RETURNING id`,
    [JSON.stringify(entries)],
  );
  if (rows.length)
    await sql.query('UPDATE catalog_state SET revision=revision+1');
  return { inserted: rows.length, skipped: entries.length - rows.length };
}
