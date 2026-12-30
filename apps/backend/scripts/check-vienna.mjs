import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { migrate } from '../src/migrations.ts';
import { initializeVienna } from './vienna.mjs';
import { storeDrafts } from './store-drafts.ts';
import drafts from './menu-drafts.json' with { type: 'json' };
import { deliveryZone } from '../src/features/markets/delivery-zone.ts';

const db = new PGlite();
try {
  await migrate({ query: (q, args) => db.query(q, args), script: q => db.exec(q) },
    resolve(import.meta.dirname, '../migrations'));
  await db.transaction(async sql => {
    await storeDrafts(sql, drafts);
    const digest = 'faff195c0508660a850b11b8924d6ff26b628dbc9ea6b399b65ead53f08880dc';
    await initializeVienna(sql, digest);
    await initializeVienna(sql, digest);
    assert.equal((await sql.query('SELECT count(*)::int AS n FROM markets')).rows[0].n, 3);
    assert.equal((await sql.query('SELECT count(*)::int AS n FROM city_catalog_drafts')).rows[0].n, drafts.length);
    const zone = await deliveryZone(sql, { lat: 48.208, lng: 16.373 });
    assert.equal(zone.city, 'Wien');
    assert.equal(zone.active, true);
    assert.equal(await deliveryZone(sql, { lat: 48.11, lng: 16.57 }), undefined);
  });
  console.log('Vienna market and repeat provisioning passed');
} finally {
  await db.close();
}
