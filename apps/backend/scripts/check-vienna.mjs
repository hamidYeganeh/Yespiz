import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { migrate } from '../src/migrations.ts';
import { initializeVienna } from './vienna.mjs';
import { publishAppMenu, storeDrafts } from './store-drafts.ts';
import { catalogEntries } from './import-catalog.ts';
import drafts from './menu-drafts.json' with { type: 'json' };
import { deliveryZone } from '../src/features/markets/delivery-zone.ts';

const db = new PGlite();
try {
  assert.deepEqual(drafts, JSON.parse(JSON.stringify(catalogEntries())),
    'Refresh menu-drafts.json from the application before releasing');
  console.log('Vienna app menu matches all draft sources and recipe rules:', drafts.length);
  await migrate({ query: (q, args) => db.query(q, args), script: q => db.exec(q) },
    resolve(import.meta.dirname, '../migrations'));
  await db.transaction(async sql => {
    await storeDrafts(sql, drafts);
    await initializeVienna(sql);
    const display = async () => (await sql.query(`
      SELECT products FROM catalog_display d JOIN markets m ON d.city_id=m.id
      WHERE m.kind='cities' AND m.data->>'name'='Wien'`)).rows;
    const frozen = [{ products: drafts.map(({ id, source, rules }) => ({ id, source, rules })) }];
    assert.deepEqual(await display(), frozen);
    await sql.query("UPDATE city_catalog_drafts SET source=jsonb_set(source,'{price}','9876') WHERE id='2'");
    await sql.query("UPDATE markets SET status='PAUSED' WHERE kind='zones'");
    await initializeVienna(sql);
    assert.deepEqual(await display(), frozen);
    assert.equal((await sql.query("SELECT source->>'price' AS price FROM city_catalog_drafts WHERE id='2'")).rows[0].price, '9876');
    assert.equal((await sql.query('SELECT count(*)::int AS n FROM market_provisioning')).rows[0].n, 1);
    assert.equal((await deliveryZone(sql, { lat: 48.208, lng: 16.373 })).active, false);
    await sql.query("UPDATE markets SET status='ACTIVE' WHERE kind='zones'");
    assert.equal((await sql.query('SELECT count(*)::int AS n FROM markets')).rows[0].n, 3);
    assert.equal((await sql.query('SELECT count(*)::int AS n FROM city_catalog_drafts')).rows[0].n, drafts.length);
    const zone = await deliveryZone(sql, { lat: 48.208, lng: 16.373 });
    assert.equal(zone.city, 'Wien');
    await assert.rejects(publishAppMenu(sql, zone.city_id, drafts.slice(1)), /does not match/);
    const revision = await publishAppMenu(sql, zone.city_id, drafts);
    assert.ok(revision > 0);
    assert.equal(await publishAppMenu(sql, zone.city_id, drafts), revision);
    assert.deepEqual(await display(), frozen);
    assert.equal(zone.active, true);
    assert.equal(await deliveryZone(sql, { lat: 48.11, lng: 16.57 }), undefined);
  });
  console.log('Vienna market and repeat provisioning passed');
} finally {
  await db.close();
}
