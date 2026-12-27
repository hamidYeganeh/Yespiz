import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

type Connection = {
  query(sql: string, values?: string[]): Promise<{ rows: Record<string, unknown>[] }>;
  script(sql: string): Promise<unknown>;
};

// Use a single dedicated connection throughout, including the advisory lock.
export async function migrate(db: Connection, directory: string) {
  const applied: string[] = [];
  await db.query('BEGIN');
  try {
    await db.query('SELECT pg_advisory_xact_lock(17490352)');
    await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const files = (await readdir(directory)).filter(f => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();
    if (!files.length) throw new Error('No migrations found');
    for (const file of files) {
      const sql = (await readFile(join(directory, file), 'utf8')).replaceAll('\r\n', '\n');
      const digest = createHash('sha256').update(sql).digest('hex');
      const { rows } = await db.query('SELECT checksum FROM schema_migrations WHERE filename=$1', [file]);
      if (rows.length) {
        if (rows[0].checksum !== digest) throw new Error('Applied migration changed: ' + file);
        continue;
      }
      await db.script(sql);
      await db.query('INSERT INTO schema_migrations(filename,checksum) VALUES ($1,$2)', [file,digest]);
      applied.push(file);
    }
    await db.query('COMMIT');
    return applied;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}
