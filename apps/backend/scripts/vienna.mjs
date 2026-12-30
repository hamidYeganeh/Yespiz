// © BEV 2026, Verwaltungsgrenzen (VGD), Stichtag 01.04.2026, CC BY 4.0.
// https://data.bev.gv.at/geonetwork/srv/api/records/2d7b8f24-deb9-42eb-82f2-c7c1c7ff7075
// https://creativecommons.org/licenses/by/4.0/
// Union of all 89 cadastral areas of municipality 90001. Transformed from
// EPSG:31287 to WGS84 (MGI to WGS 84 (8)), rounded to eight decimals.
import { readFileSync } from 'node:fs';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { createHash } from 'node:crypto';

export async function boundary() {
  const raw = readFileSync(new URL('./vienna-boundary.json', import.meta.url));
  const shape = JSON.parse(raw);
  if (!['MultiPolygon', 'Polygon'].includes(shape?.type))
    throw Error('Expected one Vienna boundary');
  const rings = shape.type === 'Polygon' ? shape.coordinates : shape.coordinates.flat();
  const points = rings.flat();
  if (points.length < 100 || !points.every(p => p.length === 2 &&
    Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
    p[0] > 16.15 && p[0] < 16.59 && p[1] > 48.11 && p[1] < 48.34) ||
    !rings.every(r => r.length >= 4 && r[0].join() === r.at(-1).join()) ||
    !booleanPointInPolygon([16.373, 48.208], shape) ||
    booleanPointInPolygon([16.57, 48.11], shape))
    throw Error('Unexpected Vienna coordinates or extent');
  const geometry = { type: shape.type, coordinates: shape.coordinates };
  const digest = createHash('sha256').update(raw).digest('hex');
  console.log('Vienna boundary:', points.length, 'vertices', digest);
  return { geometry, digest };
}

export async function initializeVienna(client) {
  // Called in the same transaction as the initial catalog import.
  await client.query('SELECT pg_advisory_xact_lock(777403)');
  const expected = 'faff195c0508660a850b11b8924d6ff26b628dbc9ea6b399b65ead53f08880dc';
  const op = 'AT-90001-bev-20260401';
  const done = await client.query('SELECT 1 FROM market_provisioning WHERE operation=$1', [op]);
  if (done.rows.length) return;
  const existing = await client.query('SELECT 1 FROM markets LIMIT 1');
  if (existing.rows.length) throw Error('Refusing to overwrite an existing market');
  const { geometry, digest } = await boundary();
  if (digest !== expected) throw Error('Vienna boundary changed since review');
  async function add(kind, parent, data) {
    const result = await client.query(
      "INSERT INTO markets(kind,parent_id,data,status,published) VALUES($1,$2,$3,'ACTIVE',$4) ON CONFLICT DO NOTHING RETURNING id",
      [kind, parent, data, kind === 'zones'],
    );
    if (!result.rows.length) throw Error('Conflicting market during Vienna setup');
    return result.rows[0].id;
  }
  const country = await add('countries', null, {
    name: 'Austria', iso2: 'AT', currency: 'EUR', locales: ['de-AT', 'en'], defaultLocale: 'de-AT',
  });
  const city = await add('cities', country, {
    name: 'Wien', timezone: 'Europe/Vienna', boundary: geometry,
  });
  await add('zones', city, { name: 'Wien', geometry, priority: 1, policyId: 'wien' });
  await client.query('INSERT INTO city_catalog_state(city_id,revision) SELECT $1,revision FROM catalog_state', [city]);
  const drafts = await client.query(
    'INSERT INTO city_catalog_drafts(city_id,id,ordinal,kind,source,rules) SELECT $1,id,ordinal,kind,source,rules FROM catalog_drafts',
    [city],
  );
  if (!drafts.rowCount) throw Error('Empty Vienna draft import');
  // Migrations run before first provisioning. Freeze only the shipped menu,
  // never subsequent edits in the city's working copy.
  const products = JSON.parse(readFileSync(new URL('./menu-drafts.json', import.meta.url), 'utf8'))
    .map(({ id, source, rules }) => ({ id, source, rules }));
  await client.query(
    'INSERT INTO catalog_display(city_id,products) VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING',
    [city, JSON.stringify(products)],
  );
  await client.query('INSERT INTO market_provisioning(operation,boundary_sha256) VALUES($1,$2)', [op, digest]);
  console.log('Vienna city drafts:', drafts.rowCount);
}
