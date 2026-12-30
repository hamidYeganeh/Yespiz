import {
  lockCheckout,
  lockMarketChange,
  expireMarketHolds,
} from './market-lock.js';
import { courierSlot } from '../delivery/supply.js';
import { randomUUID } from 'node:crypto';
import {
  reserveOvens,
  ovenCapacity,
  deliveryMinutes,
  selectKitchen,
} from '../restaurants/oven-queue.js';
import { basketInput, calculateBasket } from '../commerce/basket.js';
import { availableStock, ingredientTotals } from '../restaurants/stock.js';
import { publishedRelease } from '../commerce/catalog.js';
import { estimateRoutes } from './route-times.js';
import { openBranches } from '../restaurants/schedule.js';
import {
  Controller,
  HttpCode,
  Header,
  Get,
  Post,
  Put,
  Inject,
  Req,
  Param,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { deliveryZone } from './delivery-zone.js';
import { geometry, checkMarketGeometry } from './market-geometry.js';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { Database, type Sql } from '../../database.js';
import { actor, bearer, command } from '../../access.js';
import { validate } from '../identity/customer-auth.js';

export const name = z.string().trim().min(1).max(100);
const country = z
  .strictObject({
    name,
    iso2: z.string().regex(/^[A-Z]{2}$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    locales: z.array(name).min(1),
    defaultLocale: name,
  })
  .refine(
    (a) =>
      a.locales.includes(a.defaultLocale) &&
      new Set(a.locales).size === a.locales.length,
  );
const city = z.strictObject({
  name,
  countryId: z.uuid(),
  timezone: name.refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      return true;
    } catch {
      return false;
    }
  }),
  boundary: geometry.optional(),
});
const zone = z.strictObject({
  name,
  cityId: z.uuid(),
  geometry,
  priority: z.number().int(),
  policyId: name,
});
export const version = z.number().int().nonnegative();
export const reason = z.string().trim().min(1).max(1000);
const gate = z.strictObject({ expectedVersion: version, reason });
const fields = `data || CASE kind
     WHEN 'cities' THEN jsonb_build_object('countryId',parent_id)
     WHEN 'zones' THEN jsonb_build_object('cityId',parent_id)
     ELSE '{}'::jsonb END
   || jsonb_build_object('id',id,'version',version,'status',status,'published',published) AS item`;
export async function business(sql: Sql, uid: string) {
  if (
    !(
      await sql.query(
        "SELECT id FROM memberships WHERE user_id=$1 AND role='BUSINESS' AND scope_type='account' AND status='ACTIVE' FOR SHARE",
        [uid],
      )
    ).rows.length
  )
    throw new ForbiddenException();
}
export async function coverage(
  sql: Sql,
  cityId: string,
  point: { lat: number; lng: number },
) {
  const { rows } = await sql.query(
    `SELECT z.id,z.data->'geometry' AS geometry FROM markets z JOIN markets c ON c.id=z.parent_id JOIN markets p ON p.id=c.parent_id WHERE c.id=$1 AND z.kind='zones' AND z.published AND z.status='ACTIVE' AND c.status='ACTIVE' AND p.status='ACTIVE' FOR SHARE`,
    [cityId],
  );
  return rows
    .filter((r) =>
      booleanPointInPolygon(
        [point.lng, point.lat],
        r.geometry as z.infer<typeof geometry>,
      ),
    )
    .map((r) => String(r.id));
}
@Controller()
export class Markets {
  constructor(@Inject(Database) private readonly db: Database) {}
  private async matchResult(sql: Sql, uid: string, id: string) {
    const {
      rows: [row],
    } = await sql.query(
      `SELECT unavailable_reason AS reason,id AS "matchRequestId", CASE WHEN branch_id IS NULL THEN 'unavailable' WHEN expires_at<=clock_timestamp() THEN 'expired' ELSE 'reserved' END AS status,expires_at AS "expiresAt", promised_at AS "promisedAt", subtotal FROM checkout_matches WHERE user_id=$1 AND id=$2`,
      [uid, id],
    );
    if (!row) throw new NotFoundException();
    if (!row.reason) delete row.reason;
    return row;
  }
  @Get('checkout/match-requests/:id')
  getMatch(@Req() req: Request, @Param('id') id: string) {
    return this.db.transaction(async (sql) =>
      this.matchResult(
        sql,
        await actor(sql, bearer(req), false),
        validate(z.uuid(), id),
      ),
    );
  }
  @Post('checkout/match-requests')
  @HttpCode(200)
  async match(@Req() req: Request) {
    const data = validate(
      basketInput.safeExtend({
        addressId: z.uuid(),
        scheduledAt: z.iso.datetime({ offset: true }).optional(),
      }),
      req.body,
    );
    // Never hold reservation locks while waiting for the routing provider.
    const token = process.env.MAPBOX_MATRIX_TOKEN?.trim();
    const lookup =
      token &&
      (await this.db.transaction(async (sql) => {
        const uid = await actor(sql, bearer(req), false);
        const {
          rows: [address],
        } = await sql.query(
          'SELECT lat,lng FROM addresses WHERE id=$1 AND user_id=$2',
          [data.addressId, uid],
        );
        if (!address) return;
        const point = { lat: Number(address.lat), lng: Number(address.lng) };
        const zone = await deliveryZone(sql, point);
        if (!zone?.active) return;
        const branches = await openBranches(
          sql,
          String(zone.id),
          data.scheduledAt ? new Date(data.scheduledAt) : new Date(),
        );
        return { point, branches };
      }));
    const estimates =
      lookup && token
        ? await estimateRoutes(lookup.branches, lookup.point, token)
        : {};
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const result = (await command(sql, req, uid, async () => {
        await lockCheckout(sql);
        await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [
          uid,
        ]);
        const {
          rows: [address],
        } = await sql.query(
          'SELECT lat,lng,city,country,line,unit,postal_code,region,delivery_notes FROM addresses WHERE id=$1 AND user_id=$2',
          [data.addressId, uid],
        );
        if (!address) throw new NotFoundException();
        const hit = await deliveryZone(sql, {
          lat: Number(address.lat),
          lng: Number(address.lng),
        });
        if (!hit) throw new ConflictException('OUTSIDE_COVERAGE');
        if (!hit.active) throw new ConflictException('AREA_PAUSED');
        if (
          (address.city &&
            (typeof address.city !== 'string' ||
              address.city.toLowerCase() !== String(hit.city).toLowerCase())) ||
          (address.country &&
            ![hit.iso, hit.country].some(
              (c) =>
                String(c).toLowerCase() ===
                String(address.country).toLowerCase(),
            ))
        )
          throw new ConflictException('ADDRESS_UNCERTAIN');
        const instant = data.scheduledAt
          ? new Date(data.scheduledAt)
          : new Date();
        if (data.scheduledAt && instant.getTime() <= Date.now())
          throw new ConflictException('REQUOTE_REQUIRED');
        const catalog = await publishedRelease(sql, String(hit.city_id));
        const checked = calculateBasket(data, catalog);
        if (checked.unavailable.length)
          throw new ConflictException('BASKET_UNAVAILABLE');
        const zone = String(hit.id);
        const initial = await openBranches(sql, zone, instant);
        const routes: Record<string, number> = {};
        if (
          lookup &&
          lookup.point.lat === Number(address.lat) &&
          lookup.point.lng === Number(address.lng)
        ) {
          for (const branch of initial) {
            const id = String(branch.id);
            if (
              estimates[id] &&
              lookup.branches.some(
                (b) =>
                  b.id === branch.id &&
                  JSON.stringify(b.point) === JSON.stringify(branch.point),
              )
            )
              routes[id] = estimates[id];
          }
        }
        const ids = initial.map((r) => String(r.id));
        await sql.query(
          'SELECT id FROM branches WHERE id=ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE',
          [ids],
        );
        await sql.query(
          `WITH prior AS (UPDATE checkout_matches SET expires_at=now() WHERE user_id=$1 AND expires_at>now() RETURNING id)
UPDATE oven_queue SET released_at=now() WHERE reference IN (SELECT id::text FROM prior)`,
          [uid],
        );
        const stock = await availableStock(
          sql,
          ids,
          catalog.revision,
          checked.demand,
          instant,
          { checkout: true },
        );
        let reason = !ids.length
          ? 'CLOSED'
          : !stock.length
            ? 'BASKET_UNAVAILABLE'
            : 'NO_CAPACITY';
        const candidates = [];
        for (const branch of await openBranches(sql, zone, instant)) {
          const id = String(branch.id);
          if (!stock.includes(id)) continue;
          const { free } = await ovenCapacity(sql, id, instant, {
            checkout: true,
          });
          if (free < checked.pizzas) continue;
          const minutes = deliveryMinutes(
            checked.pizzas,
            Number(branch.prep_minutes),
            routes[id] ?? Number(branch.travel_minutes),
          );
          const shift = await courierSlot(
            sql,
            id,
            checked.pizzas,
            instant,
            new Date(instant.getTime() + minutes * 60000),
            !!data.scheduledAt,
            { checkout: true },
          );
          if (!shift) {
            reason = 'NO_COURIER';
            continue;
          }
          candidates.push({
            shift,
            id,
            free,
            minutes,
          });
        }
        const chosen = selectKitchen(candidates, checked.pizzas),
          id = randomUUID(),
          expires = new Date(Date.now() + 300000);
        if (chosen)
          await reserveOvens(
            sql,
            chosen.id,
            instant,
            checked.pizzas,
            id,
            expires,
          );
        await sql.query(
          'INSERT INTO checkout_matches(id,user_id,branch_id,payload,revision,subtotal,promised_at,expires_at,destination,zone_id,courier_shift_id,unavailable_reason,route_minutes,ingredients) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
          [
            id,
            uid,
            chosen?.id ?? null,
            JSON.stringify(data),
            catalog.revision,
            checked.subtotal,
            chosen
              ? new Date(instant.getTime() + chosen.minutes * 60000)
              : null,
            expires,
            JSON.stringify(address),
            zone,
            chosen?.shift ?? null,
            chosen ? null : reason,
            JSON.stringify(routes),
            JSON.stringify(ingredientTotals(checked.demand)),
          ],
        );
        if (chosen)
          await sql.query(
            `INSERT INTO match_stock(match_id,product_id,quantity)
 SELECT $1,d.id,sum(d.quantity)::integer FROM jsonb_to_recordset($2::jsonb) d(id text,quantity integer) GROUP BY d.id`,
            [id, JSON.stringify(checked.demand)],
          );
        return { id };
      })) as { id: string };
      return this.matchResult(sql, uid, result.id);
    });
  }
  @Post('resources/locations/serviceability')
  @HttpCode(200)
  serviceability(@Req() req: Request) {
    const text = z.string().trim().max(500).optional();
    const data = validate(
      z.strictObject({
        point: z.strictObject({
          lat: z.number().min(-90).max(90),
          lng: z.number().min(-180).max(180),
        }),
        line: text,
        city: text,
        country: text,
        postalCode: text,
        basket: basketInput.optional(),
        scheduledAt: z.iso.datetime({ offset: true }).optional(),
      }),
      req.body,
    );
    return this.db.transaction((sql) => checkService(sql, data));
  }
  @Get('resources/locations/cities')
  @Header('Cache-Control', 'no-store')
  publicCities(@Req() req: Request) {
    const summary =
      validate(z.enum(['true', 'false']).optional(), req.query.summary) ===
      'true';
    return this.db.transaction(
      async (sql) =>
        (
          await sql.query(`
      SELECT c.id AS "cityId", c.data->>'name' AS name,p.data->>'name' AS country
      ${summary && process.env.YESPIZ_CATALOG_ONLY === '1' ? ',true AS "catalogOnly"' : ''}
      ${summary ? '' : ",jsonb_agg(z.data->'geometry' ORDER BY z.id) AS areas"}
      FROM markets c JOIN markets p ON p.id=c.parent_id JOIN markets z ON z.parent_id=c.id
      WHERE c.kind='cities' AND p.kind='countries' AND z.kind='zones' AND z.published
      AND c.status='ACTIVE' AND p.status='ACTIVE' AND z.status='ACTIVE'
      GROUP BY c.id,p.id ORDER BY p.data->>'name',c.data->>'name',c.id
    `)
        ).rows,
    );
  }
  @Get('business/resources/locations/cities')
  cities(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await business(sql, await actor(sql, bearer(req), false));
      return (
        await sql.query(
          `SELECT c.id AS "cityId",c.data->>'name' AS name,p.id AS "countryId",p.data->>'name' AS country FROM markets c JOIN markets p ON c.parent_id=p.id WHERE c.kind='cities' AND c.status='ACTIVE' AND p.status='ACTIVE'`,
        )
      ).rows;
    });
  }
  @Get('admin/resources/locations/:kind/:id/history')
  history(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.id);
    const kind = validate(
      z.enum(['countries', 'cities', 'zones']),
      req.params.kind,
    );
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      const {
        rows: [result],
      } = await sql.query(
        `WITH RECURSIVE tree AS (
        SELECT id FROM markets WHERE id=$1 AND kind=$2 UNION ALL SELECT m.id FROM markets m JOIN tree t ON t.id=m.parent_id
      ), linked AS (
        SELECT DISTINCT b.id FROM branches b JOIN restaurants r ON b.restaurant_id=r.id
        WHERE r.city_id IN (SELECT id FROM tree) OR EXISTS(SELECT FROM tree WHERE id=ANY(b.zone_ids))
      ) SELECT m.version,
        (SELECT count(*)::int FROM linked) AS branches,
        (SELECT count(*)::int FROM orders WHERE branch_id IN (SELECT id FROM linked) AND state NOT IN ('cancelled','delivered')) AS "openOrders",
        (SELECT jsonb_agg(jsonb_build_object('version',version,'at',created_at,'reason',reason,'action',action,'snapshot',snapshot) ORDER BY version DESC) FROM market_history WHERE market_id=m.id) AS history
        FROM markets m WHERE m.id=$1 AND m.kind=$2`,
        [id, kind],
      );
      if (!result) throw new NotFoundException();
      return result;
    });
  }
  @Get([
    'admin/resources/locations/:kind',
    'admin/resources/locations/:kind/:id',
  ])
  read(
    @Req() req: Request,
    @Param('kind') kind: string,
    @Param('id') id?: string,
  ) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      const { rows } = await sql.query(
        'SELECT ' +
          fields +
          " FROM markets WHERE kind=$1 AND ($2::uuid IS NULL OR id=$2) AND ($3::uuid IS NULL OR parent_id=$3) ORDER BY data->>'name'",
        [
          kind,
          id ? validate(z.uuid(), id) : null,
          req.query.countryId ?? req.query.cityId ?? null,
        ],
      );
      if (id && !rows.length) throw new NotFoundException();
      return id ? rows[0].item : rows.map((r) => r.item);
    });
  }
  @Post([
    'admin/resources/locations/:kind',
    'admin/resources/locations/:kind/:id/:step',
  ])
  @HttpCode(200)
  create(@Req() req: Request) {
    return this.write(req);
  }
  @Put('admin/resources/locations/:kind/:id')
  edit(@Req() req: Request) {
    return this.write(req);
  }
  private write(req: Request) {
    const kind = validate(
      z.enum(['countries', 'cities', 'zones']),
      req.params.kind,
    );
    const id = req.params.id ? validate(z.uuid(), req.params.id) : null;
    const action = String(req.params.step ?? (id ? 'edit' : 'create'));
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return command(sql, req, uid, async () => {
        await lockMarketChange(sql);
        const {
          rows: [current],
        } = await sql.query(
          'SELECT * FROM markets WHERE id=$1 AND kind=$2 FOR UPDATE',
          [id, kind],
        );
        if (id && !current) throw new NotFoundException();
        if (
          id &&
          (current.version !== req.body?.expectedVersion ||
            current.status === 'ARCHIVED')
        )
          throw new ConflictException();
        let result;
        if (!id || req.method === 'PUT' || action === 'restore') {
          let data = { ...req.body };
          if (action === 'restore') {
            const input = validate(gate.extend({ version }), req.body);
            if (input.version >= Number(current.version))
              throw new ConflictException();
            const {
              rows: [prior],
            } = await sql.query(
              "SELECT snapshot - 'id' - 'version' - 'status' - 'published' AS data FROM market_history WHERE market_id=$1 AND version=$2",
              [id, input.version],
            );
            if (!prior) throw new NotFoundException();
            data = prior.data as Record<string, unknown>;
          }
          if (req.method === 'PUT') {
            validate(reason, data.reason);
            delete data.reason;
          }
          if (id) delete data.expectedVersion;
          const input =
            kind === 'countries'
              ? validate(country, data)
              : kind === 'cities'
                ? validate(city, data)
                : validate(zone, data);
          const parent =
            'cityId' in input
              ? input.cityId
              : 'countryId' in input
                ? input.countryId
                : null;
          if (
            parent &&
            !(
              await sql.query(
                "SELECT id FROM markets WHERE id=$1 AND kind=$2 AND status<>'ARCHIVED'",
                [parent, kind === 'cities' ? 'countries' : 'cities'],
              )
            ).rows.length
          )
            throw new UnprocessableEntityException();
          if (
            id &&
            (current.status === 'ACTIVE' || current.parent_id !== parent)
          )
            throw new ConflictException();
          const { rows } = await sql.query(
            (id
              ? "UPDATE markets SET data=$3,version=version+1,status='DRAFT',published=false WHERE id=$1 AND kind=$2"
              : 'INSERT INTO markets(parent_id,kind,data) VALUES($1,$2,$3) ON CONFLICT DO NOTHING') +
              ' RETURNING ' +
              fields,
            [id ?? parent, kind, JSON.stringify(input)],
          );
          if (!rows.length) throw new ConflictException();
          result = rows[0].item;
        } else {
          const publish = action === 'publish-version';
          const body = validate(
            gate.extend({ version: version.optional() }),
            req.body,
          );
          const allowed: Record<string, string[]> = {
            validate: ['DRAFT'],
            activate: ['READY', 'PAUSED'],
            pause: ['ACTIVE'],
            archive: ['DRAFT', 'READY', 'PAUSED'],
            'publish-version': ['READY'],
          };
          if (
            !Object.hasOwn(allowed, action) ||
            !allowed[action].includes(String(current.status))
          )
            throw new ConflictException();
          if (publish && (kind !== 'zones' || body.version !== current.version))
            throw new ConflictException();
          if (publish || action === 'validate' || action === 'activate') {
            await checkMarketGeometry(
              sql,
              kind,
              id,
              current.parent_id,
              current.data as Record<string, unknown>,
            );
          }
          if (action === 'activate') {
            if (kind === 'zones' && !current.published)
              throw new ConflictException();
            if (
              current.parent_id &&
              !(
                await sql.query(
                  "SELECT id FROM markets WHERE id=$1 AND status='ACTIVE'",
                  [current.parent_id],
                )
              ).rows.length
            )
              throw new ConflictException();
          }
          if (action === 'pause' || action === 'archive') {
            await expireMarketHolds(sql, id);
            await sql.query(
              `WITH RECURSIVE children AS (SELECT id FROM markets WHERE parent_id=$1 UNION ALL SELECT m.id FROM markets m JOIN children c ON m.parent_id=c.id), paused AS (UPDATE markets SET status='PAUSED',version=version+1 WHERE id IN (SELECT id FROM children) AND status='ACTIVE' RETURNING *) INSERT INTO market_history(market_id,version,actor_id,action,reason,snapshot) SELECT id,version,$2,'parent-pause',$3,data||jsonb_build_object('id',id,'status',status,'version',version) FROM paused`,
              [id, uid, body.reason],
            );
          }
          const state =
            action === 'activate'
              ? 'ACTIVE'
              : action === 'pause'
                ? 'PAUSED'
                : action === 'archive'
                  ? 'ARCHIVED'
                  : 'READY';
          result = (
            await sql.query(
              'UPDATE markets SET status=$2,version=version+1,published=published OR $3 WHERE id=$1 RETURNING ' +
                fields,
              [id, state, publish],
            )
          ).rows[0].item;
        }
        await sql.query(
          'INSERT INTO market_history(market_id,version,actor_id,action,reason,snapshot) VALUES($1,$2,$3,$4,$5,$6)',
          [
            (result as { id: string }).id,
            (result as { version: number }).version,
            uid,
            action,
            action === 'restore'
              ? 'v' + req.body.version + ' · ' + req.body.reason
              : (req.body.reason ?? null),
            JSON.stringify(result),
          ],
        );
        return result;
      });
    });
  }
}

export async function checkService(
  sql: Sql,
  data: {
    point: { lat: number; lng: number };
    city?: string;
    country?: string;
    scheduledAt?: string;
    basket?: z.infer<typeof basketInput>;
  },
) {
  await lockCheckout(sql);
  const hit = await deliveryZone(sql, data.point);
  if (!hit) return { status: 'OUTSIDE_COVERAGE', canCheckout: false };
  const { city, country, timezone, currency } = hit;
  if (
    (data.city && data.city.toLowerCase() !== String(city).toLowerCase()) ||
    (data.country &&
      ![country, hit.iso].some(
        (x) => String(x).toLowerCase() === data.country?.toLowerCase(),
      ))
  )
    return { status: 'ADDRESS_UNCERTAIN', canCheckout: false };
  const instant = data.scheduledAt ? new Date(data.scheduledAt) : new Date();
  if (data.scheduledAt && instant.getTime() <= Date.now())
    return { status: 'REQUOTE_REQUIRED', canCheckout: false };
  const open = hit.active
    ? await openBranches(sql, String(hit.id), instant)
    : [];
  let status = !hit.active
    ? 'AREA_PAUSED'
    : !open.length
      ? 'CLOSED'
      : 'AVAILABLE';
  const free = new Map<string, number>();
  for (const row of open) {
    const id = String(row.id);
    const capacity = await ovenCapacity(sql, id, instant, { checkout: true });
    free.set(id, capacity.free);
    if (!data.basket && capacity.free > 0) break;
  }
  if (open.length && !data.basket && ![...free.values()].some((n) => n > 0))
    status = 'NO_CAPACITY';
  let subtotal: number | undefined;
  let unavailable: string[] | undefined;
  if (data.basket && status === 'AVAILABLE') {
    const catalog = await publishedRelease(sql, String(hit.city_id));
    const checked = calculateBasket(data.basket, catalog);
    const matches = checked.unavailable.length
      ? []
      : await availableStock(
          sql,
          open.map((b) => String(b.id)),
          catalog.revision,
          checked.demand,
          instant,
          { checkout: true },
        );
    if (!matches.length) {
      status = 'BASKET_UNAVAILABLE';
      unavailable = checked.unavailable.length
        ? checked.unavailable
        : [...new Set(checked.demand.map((d) => d.id))];
    } else if (!matches.some((id) => (free.get(id) ?? 0) >= checked.pizzas))
      status = 'NO_CAPACITY';
    else {
      subtotal = checked.subtotal;
      status = 'NO_COURIER';
      for (const row of open) {
        const id = String(row.id);
        if (!matches.includes(id) || (free.get(id) ?? 0) < checked.pizzas)
          continue;
        const minutes = deliveryMinutes(
          checked.pizzas,
          Number(row.prep_minutes),
          Number(row.travel_minutes),
        );
        if (
          await courierSlot(
            sql,
            id,
            checked.pizzas,
            instant,
            new Date(instant.getTime() + minutes * 60000),
            !!data.scheduledAt,
            { checkout: true, preview: true },
          )
        ) {
          status = 'AVAILABLE';
          break;
        }
      }
    }
  }
  return {
    subtotal,
    unavailable,
    city,
    country,
    timezone,
    currency,
    zoneId: hit.id,
    cityId: hit.city_id,
    status,
    canCheckout: status === 'AVAILABLE',
  };
}
