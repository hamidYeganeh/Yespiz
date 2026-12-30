// Datenquelle: Stadt Wien – data.wien.gv.at, Landesgrenze Wien (CC BY 4.0).
// https://www.data.gv.at/katalog/dataset/86c29af5-c52c-423d-8764-82c1bb037936
// https://creativecommons.org/licenses/by/4.0/
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { createHash } from 'node:crypto';

export async function boundary() {
  const url = 'https://data.wien.gv.at/daten/geo?service=WFS&request=GetFeature&version=1.0.0&typeName=ogdwien:LANDESGRENZEOGD&outputFormat=json&srsName=EPSG:4326';
  const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) {
    if (process.env.VERCEL_ENV === 'preview') {
      console.log('Vienna WFS response:', (await res.text()).replace(/<[^>]+>/g, ' ').trim().slice(0,350));
      const caps = await fetch('https://data.wien.gv.at/daten/geo?service=WFS&request=GetCapabilities&version=1.1.0');
      const xml = await caps.text();
      console.log('Vienna WFS layers:', caps.status, xml.match(/ogdwien:[A-Z0-9_]*GRENZE[A-Z0-9_]*/gi)?.slice(0,20));
    }
    throw Error('Vienna WFS status ' + res.status);
  }
  const data = await res.json();
  const shape = data.features?.[0]?.geometry;
  if (data.features?.length !== 1 || !['MultiPolygon', 'Polygon'].includes(shape?.type))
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
  const digest = createHash('sha256').update(JSON.stringify(geometry)).digest('hex');
  console.log('Vienna boundary:', points.length, 'vertices', digest);
  return { geometry, digest };
}

export async function initializeVienna(client, expected) {
  // Called in the same transaction as the initial catalog import.
  await client.query('SELECT pg_advisory_xact_lock(777403)');
  const existing = await client.query('SELECT 1 FROM markets LIMIT 1');
  if (existing.rows.length) return;
  const { geometry, digest } = await boundary();
  if (digest !== expected) throw Error('Vienna boundary changed since review');
  async function add(kind, parent, data) {
    const result = await client.query(
      "INSERT INTO markets(kind,parent_id,data,status,published) VALUES($1,$2,$3,'ACTIVE',$4) RETURNING id",
      [kind, parent, data, kind === 'zones'],
    );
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
  console.log('Vienna city drafts:', drafts.rowCount);
}
