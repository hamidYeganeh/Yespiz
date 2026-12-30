import { PGlite } from '@electric-sql/pglite';
import { bump } from '../src/features/commerce/catalog-city.js';

it('advances the shared and selected city revisions in a single trip', async () => {
  const db = new PGlite();
  const city = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  const missing = '00000000-0000-4000-8000-000000000003';
  try {
    await db.exec(`
      CREATE TABLE catalog_state (revision integer NOT NULL);
      CREATE TABLE city_catalog_state (city_id uuid PRIMARY KEY, revision integer NOT NULL);
      INSERT INTO catalog_state VALUES (7);
    `);
    await db.query('INSERT INTO city_catalog_state VALUES ($1,5),($2,7)', [
      city,
      other,
    ]);
    const revisions = async () =>
      (
        await db.query(
          'SELECT revision FROM city_catalog_state ORDER BY city_id',
        )
      ).rows;
    const query = vi.fn((sql: string, args?: unknown[]) =>
      db.query<Record<string, unknown>>(sql, args),
    );
    expect(await bump({ query }, city)).toBe(8);
    expect(query).toHaveBeenCalledTimes(1);
    expect(await revisions()).toEqual([{ revision: 8 }, { revision: 7 }]);

    await db.exec('BEGIN');
    expect(await bump({ query }, other)).toBe(9);
    await db.exec('ROLLBACK');
    expect(await bump({ query }, missing)).toBe(9);
    expect(await revisions()).toEqual([{ revision: 8 }, { revision: 7 }]);
  } finally {
    await db.close();
  }
}, 30000);
