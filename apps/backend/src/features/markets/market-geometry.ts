import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { difference, intersection, union, type Geom } from 'polyclip-ts';
import { booleanValid } from '@turf/boolean-valid';
import { kinks } from '@turf/kinks';
import type { Sql } from '../../database.js';
import { z } from 'zod';

const polygon = z
  .array(
    z
      .array(
        z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
      )
      .min(4),
  )
  .min(1);
export const geometry = z
  .discriminatedUnion('type', [
    z.strictObject({ type: z.literal('Polygon'), coordinates: polygon }),
    z.strictObject({
      type: z.literal('MultiPolygon'),
      coordinates: z.array(polygon).min(1),
    }),
  ])
  .refine((g) => {
    try {
      const parts = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
      if (!booleanValid(g) || kinks(g).features.length) return false;
      return parts.every((part, i) => {
        const [outer, ...holes] = part;
        if (!union([outer]).length) return false;
        for (const [j, hole] of holes.entries()) {
          if (!union([hole]).length || difference([hole], [outer]).length)
            return false;
          if (
            holes
              .slice(0, j)
              .some((other) => intersection([hole], [other]).length)
          )
            return false;
        }
        return (
          union(part).length > 0 &&
          !parts.slice(0, i).some((other) => intersection(part, other).length)
        );
      });
    } catch {
      return false;
    }
  });

function coordinates(value: unknown): Geom {
  const parsed = geometry.safeParse(value);
  if (!parsed.success)
    throw new UnprocessableEntityException('INVALID_BOUNDARY');
  return parsed.data.coordinates;
}
export function checkArea(area: Geom, boundary: Geom, occupied: Geom[]) {
  try {
    if (difference(area, boundary).length)
      throw new UnprocessableEntityException('OUTSIDE_CITY');
    if (occupied.some((other) => intersection(area, other).length))
      throw new ConflictException('ZONE_OVERLAP');
  } catch (error) {
    if (
      error instanceof ConflictException ||
      error instanceof UnprocessableEntityException
    )
      throw error;
    throw new UnprocessableEntityException('INVALID_BOUNDARY');
  }
}

// Run under the market write lock on validation, publication and activation.
export async function checkMarketGeometry(
  sql: Sql,
  kind: string,
  id: string,
  parent: unknown,
  data: Record<string, unknown>,
) {
  if (kind === 'countries') return;
  if (kind === 'cities') {
    const boundary = coordinates(data.boundary);
    const { rows } = await sql.query(
      "SELECT data->'geometry' AS shape FROM markets WHERE parent_id=$1 AND published AND status<>'ARCHIVED'",
      [id],
    );
    for (const row of rows) checkArea(coordinates(row.shape), boundary, []);
    return;
  }
  const {
    rows: [city],
  } = await sql.query(
    "SELECT data->'boundary' AS shape FROM markets WHERE id=$1 AND kind='cities' AND status<>'ARCHIVED'",
    [parent],
  );
  const { rows } = await sql.query(
    "SELECT data->'geometry' AS shape FROM markets WHERE kind='zones' AND id<>$1 AND published AND status<>'ARCHIVED'",
    [id],
  );
  checkArea(
    coordinates(data.geometry),
    coordinates(city?.shape),
    rows.map((r) => (r.shape as { coordinates: Geom }).coordinates),
  );
}
