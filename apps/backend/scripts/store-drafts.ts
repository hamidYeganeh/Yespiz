import type { Sql } from '../src/database.js';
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
