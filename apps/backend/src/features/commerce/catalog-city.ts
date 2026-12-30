import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { deliveryZone } from '../markets/delivery-zone.js';
import type { Sql } from '../../database.js';
import { validate } from '../identity/customer-auth.js';
import { actor, bearer } from '../../access.js';
import { lockCheckout } from '../markets/market-lock.js';

export async function catalogCity(sql: Sql, req: Request, admin = false) {
  await lockCheckout(sql);
  const cityId = validate(z.uuid().optional(), req.query.cityId);
  const addressId = validate(z.uuid().optional(), req.query.addressId);
  let selected = cityId;
  if (addressId && !admin) {
    const uid = await actor(sql, bearer(req), false);
    const {
      rows: [point],
    } = await sql.query(
      'SELECT lat,lng FROM addresses WHERE id=$1 AND user_id=$2',
      [addressId, uid],
    );
    if (!point) throw new NotFoundException();
    const hit = await deliveryZone(sql, {
      lat: Number(point.lat),
      lng: Number(point.lng),
    });
    if (!hit?.active || (cityId && hit.city_id !== cityId))
      throw new ConflictException('ADDRESS_UNCERTAIN');
    selected = String(hit.city_id);
  }
  const { rows } = await sql.query(
    `SELECT c.id,p.data->>'currency' AS currency FROM markets c JOIN markets p ON c.parent_id=p.id
 WHERE c.kind='cities' AND ($1::uuid IS NULL OR c.id=$1) AND c.status<>'ARCHIVED' AND p.status<>'ARCHIVED'
 AND ($2 OR (c.status='ACTIVE' AND p.status='ACTIVE' AND EXISTS(SELECT FROM markets z WHERE z.parent_id=c.id AND z.status='ACTIVE' AND z.published))) LIMIT 2`,
    [selected ?? null, admin],
  );
  if (rows.length !== 1)
    throw new ConflictException(
      selected ? 'CITY_UNAVAILABLE' : 'CITY_REQUIRED',
    );
  return { id: String(rows[0].id), currency: String(rows[0].currency) };
}

export async function ensureDraft(sql: Sql, city: string) {
  await sql.query('SELECT revision FROM catalog_state FOR UPDATE');
  const {
    rows: [existing],
  } = await sql.query(
    'SELECT revision FROM city_catalog_state WHERE city_id=$1',
    [city],
  );
  if (existing) return Number(existing.revision);
  const {
    rows: [state],
  } = await sql.query(
    'UPDATE catalog_state SET revision=revision+CASE WHEN EXISTS(SELECT FROM city_catalog_state) OR EXISTS(SELECT FROM catalog_releases) OR EXISTS(SELECT FROM catalog_snapshots) THEN 1 ELSE 0 END RETURNING revision',
  );
  await sql.query(
    'INSERT INTO city_catalog_state(city_id,revision) VALUES($1,$2)',
    [city, state.revision],
  );
  return Number(state.revision);
}
export async function seedDraft(sql: Sql, city: string) {
  await sql.query(
    `INSERT INTO city_catalog_drafts(city_id,id,ordinal,kind,source,rules)
 SELECT $1,id,ordinal,kind,source,rules FROM catalog_drafts ON CONFLICT DO NOTHING`,
    [city],
  );
}
export async function bump(sql: Sql, city: string) {
  const {
    rows: [row],
  } = await sql.query(
    `WITH advanced AS (
       UPDATE catalog_state SET revision=revision+1 RETURNING revision
     ), applied AS (
       UPDATE city_catalog_state SET revision=advanced.revision
       FROM advanced WHERE city_id=$1
     )
     SELECT revision FROM advanced`,
    [city],
  );
  return Number(row.revision);
}
export async function branchCity(sql: Sql, branch: string) {
  const {
    rows: [r],
  } = await sql.query(
    'SELECT r.city_id FROM branches b JOIN restaurants r ON b.restaurant_id=r.id WHERE b.id=$1',
    [branch],
  );
  if (!r) throw new NotFoundException();
  return String(r.city_id);
}
