import type { Sql } from '../../database.js';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';

export async function deliveryZone(
  sql: Sql,
  point: { lat: number; lng: number },
) {
  const { rows } =
    await sql.query(`SELECT z.id,c.id AS city_id,z.data->'geometry' AS geometry,z.status='ACTIVE' AND c.status='ACTIVE' AND p.status='ACTIVE' AS active,
      c.data->>'name' AS city,p.data->>'name' AS country,p.data->>'iso2' AS iso,p.data->>'currency' AS currency,c.data->>'timezone' AS timezone
      FROM markets z JOIN markets c ON c.id=z.parent_id JOIN markets p ON p.id=c.parent_id WHERE z.kind='zones' AND z.published AND z.status IN ('ACTIVE','PAUSED') ORDER BY active DESC,(z.data->>'priority')::integer DESC,z.id`);
  return rows.find((r) =>
    booleanPointInPolygon(
      [point.lng, point.lat],
      r.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon,
    ),
  );
}
