import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  HttpCode,
  Header,
  Req,
  Inject,
  NotFoundException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database, type Sql } from '../../database.js';
import { catalogCity, ensureDraft, seedDraft, bump } from './catalog-city.js';
import { actor, bearer, command } from '../../access.js';
import { validate } from '../identity/customer-auth.js';

import { missingOrderingConfig } from '../../ordering-config.js';

const admin = 'admin/resources/menu';
const rule = z.strictObject({
  key: z.string().min(1),
  less: z.boolean(),
  remove: z.boolean(),
  max: z.number().int().min(0).max(3),
  cents: z.number().int().min(0).max(9999),
});
const rules = z.array(rule);
const version = z.number().int().nonnegative();
const packaging = z.strictObject({
  container: z.enum(['pet', 'can', 'glass', 'carton', 'other']),
  volumeMl: z.number().int().min(1).max(20000),
  label: z.string().trim().min(1).max(500),
  alcoholFree: z.literal(true),
  depositCents: z.union([z.literal(0), z.literal(25)]),
});
type Draft = {
  id: string;
  source: {
    id: string;
    name: string;
    category: string;
    price: number;
    promo?: boolean;
    originalPrice?: number;
    ingredients?: string[];
    image: string;
    key?: string;
    de?: string;
    en?: string;
    size?: string;
    alcoholFree?: boolean;
    angledPhoto?: string;
    offerPhoto?: string;
    vegetarian?: boolean;
    spicy?: boolean;
  };
  rules: z.infer<typeof rules>;
  packaging: z.infer<typeof packaging> | null;
  approved_price: number | null;
  allergens: string[] | null;
  cross_contact: string | null;
  enabled: boolean;
  promo: boolean;
};
function allowedDrink(d: Draft, pack: Draft['packaging'] | undefined) {
  return (
    !!pack &&
    (d.source.category !== 'beer' || d.source.alcoholFree === true) &&
    (!d.source.size || d.source.size === pack.volumeMl + ' ml')
  );
}
function view(d: Draft) {
  const {
    id,
    key,
    name,
    category,
    ingredients = [],
    image,
    de,
    en,
    size,
    alcoholFree,
    angledPhoto,
    offerPhoto,
    vegetarian,
    spicy,
  } = d.source;
  return {
    id,
    key,
    name,
    category,
    ingredients,
    image,
    de,
    en,
    size: d.packaging ? d.packaging.volumeMl + ' ml' : size,
    alcoholFree: key ? alcoholFree : d.packaging?.alcoholFree,
    packaging: d.packaging ?? undefined,
    angledPhoto,
    offerPhoto,
    vegetarian,
    spicy,
    price: d.approved_price ?? d.source.price,
    available: d.enabled,
    rating: 0,
    ratingCount: 0,
    starCounts: [0, 0, 0, 0, 0],
    promo: !!d.promo,
    allergens: d.allergens ?? [],
    crossContact: d.cross_contact ?? '',
    sizes: [],
    addOns: d.rules
      .filter((r) => r.max > 0)
      .map((r) => ({ id: r.key, price: r.cents })),
    removable: d.rules.filter((r) => r.remove).map((r) => r.key),
  };
}
type Item = ReturnType<typeof view> & { listed?: boolean; originalPrice?: number };
async function drafts(sql: Sql, city: string) {
  return (
    await sql.query(
      'SELECT * FROM city_catalog_drafts WHERE city_id=$1 ORDER BY ordinal',
      [city],
    )
  ).rows as Draft[];
}
async function revision(sql: Sql, city: string) {
  const rev = await ensureDraft(sql, city);
  await seedDraft(sql, city);
  return rev;
}
function recipes(list: Draft[]) {
  return Object.fromEntries(
    list.filter((d) => d.source.ingredients).map((d) => [d.id, d.rules]),
  );
}
export async function publishedRelease(sql: Sql, city: string) {
  const {
    rows: [row],
  } = await sql.query(
    'SELECT items,recipes,revision FROM catalog_releases WHERE city_id=$1 ORDER BY revision DESC LIMIT 1',
    [city],
  );
  const items = (row?.items ?? []) as Item[];
  return {
    items: items.filter(
      (i) => i.key || packaging.safeParse(i.packaging).success,
    ),
    recipes: row?.recipes ?? {},
    revision: Number(row?.revision ?? 0),
  };
}
// Only publishedRelease feeds stock and order calculations. A listing can
// be saved and customized before the kitchen approves it for sale.
export async function listedMenu(sql: Sql, city: string) {
  const release = await publishedRelease(sql, city);
  const preview = process.env.YESPIZ_CATALOG_ONLY === '1';
  if (release.revision || release.items.length)
    return preview ? { ...release, items: release.items.map(item => ({ ...item, available: false })) } : release;
  return appListing(sql, city);
}
async function appListing(sql: Sql, city: string) {
  const preview = process.env.YESPIZ_CATALOG_ONLY === '1';
  const { rows: [listing] } = await sql.query(
    'SELECT products,published_revision FROM catalog_display WHERE city_id=$1 AND (published_revision IS NOT NULL OR $2)',
    [city, preview],
  );
  if (!listing) return { revision: 0, recipes: {}, items: [] as Item[] };
  const list = listing.products as Pick<Draft, 'id' | 'source' | 'rules'>[];
  const products = list.map(d => ({
    ...d, enabled: false, promo: !preview && !!d.source.promo, packaging: null, approved_price: null,
    allergens: null, cross_contact: 'Allergen information pending / Allergenangaben ausstehend',
  }));
  const items: Item[] = products.map(d => ({
    ...view(d), alcoholFree: d.source.alcoholFree,
    listed: !preview, originalPrice: d.promo ? d.source.originalPrice : undefined,
  }));
  return { revision: Number(listing.published_revision ?? 0), recipes: recipes(products), items };
}
async function displayMenu(sql: Sql, city: string) {
  return withRatings(sql, city, await listedMenu(sql, city));
}
export async function published(sql: Sql, city: string) {
  return withRatings(sql, city, await publishedRelease(sql, city));
}
async function withRatings(sql: Sql, city: string, release: Awaited<ReturnType<typeof publishedRelease>>) {
  const { items } = release;
  if (!items.length) return release;
  const totals = await sql.query(
    'SELECT product_id,stars,count(*)::int AS votes FROM product_reviews WHERE visible AND city_id=$1 GROUP BY product_id,stars',
    [city],
  );
  const byProduct = new Map<unknown, typeof totals.rows>();
  for (const entry of totals.rows) {
    const group = byProduct.get(entry.product_id);
    if (group) group.push(entry);
    else byProduct.set(entry.product_id, [entry]);
  }
  for (const item of items) {
    let points = 0;
    for (const entry of byProduct.get(item.id) ?? []) {
      const count = Number(entry.votes),
        stars = Number(entry.stars);
      item.starCounts[5 - stars] = count;
      item.ratingCount += count;
      points += count * stars;
    }
    item.rating = item.ratingCount
      ? Math.round((points * 10) / item.ratingCount) / 10
      : 0;
  }
  return release;
}
@Controller()
export class Catalog {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get(['offers', 'offers/:id'])
  offers(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const city = await catalogCity(sql, req);
      const catalog = await displayMenu(sql, city.id);
      const tickets = catalog.items
        .filter((i) => i.promo && (i.available || i.listed) && i.key)
        .map((product) => ({
          id: product.id,
          title: product.name,
          kind: 'product',
          image: product.image ?? null,
          product,
          facts: [['price', String(product.price)]],
          code: '',
          href: '/menu/' + product.id,
        }));
      if (!req.params.id) return tickets;
      const ticket = tickets.find((t) => t.id === req.params.id);
      if (!ticket) throw new NotFoundException();
      return ticket;
    });
  }
  @Get('account/favorites')
  favorites(@Req() req: Request) {
    return this.saved(req);
  }
  @Put('account/favorites/:itemId')
  save(@Req() req: Request) {
    return this.saved(req, true);
  }
  @Delete('account/favorites/:itemId')
  @HttpCode(200)
  unsave(@Req() req: Request) {
    return this.saved(req, false);
  }
  private saved(req: Request, save?: boolean) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      if (save !== undefined) {
        const id = validate(
          z.string().trim().min(1).max(100),
          req.params.itemId,
        );
        await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [
          uid,
        ]);
        if (save) {
          if (
            !(
              await listedMenu(sql, (await catalogCity(sql, req)).id)
            ).items.some((item) => item.id === id && (item.available || item.listed) && item.key)
          )
            throw new NotFoundException();
          await sql.query(
            'INSERT INTO favorite_items(user_id,product_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
            [uid, id],
          );
        } else
          await sql.query(
            'DELETE FROM favorite_items WHERE user_id=$1 AND product_id=$2',
            [uid, id],
          );
      }
      const { rows } = await sql.query(
        'SELECT product_id FROM favorite_items WHERE user_id=$1 ORDER BY saved_at DESC,product_id',
        [uid],
      );
      return { ids: rows.map((r) => r.product_id) };
    });
  }
  @Get('menu/items')
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: Request) {
    const query = validate(
      z.strictObject({
        query: z.string().optional(),
        sort: z.enum(['recommended', 'popularity', 'rating']).optional(),
        taste: z.enum(['', 'spicy', 'vegetarian']).optional(),
        promo: z.enum(['true', 'false']).optional(),
        cuisines: z.union([z.string(), z.array(z.string())]).optional(),
        addressId: z.uuid().optional(),
        cityId: z.uuid().optional(),
      }),
      req.query,
    );
    return this.db.transaction(async (sql) => {
      const city = await catalogCity(sql, req);
      const data = await displayMenu(sql, city.id);
      const categories = query.cuisines?.toString().split(',') ?? [];
      const words = query.query?.toLowerCase().trim().split(/\s+/) ?? [];
      const items = data.items.filter((i) => {
        if (
          (query.promo === 'true' && !i.promo) ||
          (query.taste && !i[query.taste])
        )
          return false;
        if (
          categories.length &&
          !categories.includes(i.category) &&
          !(
            ['water', 'soft', 'beer'].includes(i.category) &&
            categories.includes('beverages')
          )
        )
          return false;
        const text = [i.name, i.en, i.de, i.category, ...i.ingredients]
          .join(' ')
          .toLowerCase();
        return words.every((w) => text.includes(w));
      });
      if (query.sort === 'rating') items.sort((a, b) => b.rating - a.rating);
      if (query.sort === 'popularity')
        items.sort((a, b) => b.ratingCount - a.ratingCount);
      return {
        items,
        cityId: city.id,
        currency: city.currency,
        revision: data.revision,
      };
    });
  }
  @Get('menu/items/:id')
  @Header('Cache-Control', 'private, no-store')
  item(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const item = (
        await displayMenu(sql, (await catalogCity(sql, req)).id)
      ).items.find((i) => i.id === req.params.id);
      if (!item) throw new NotFoundException();
      return item;
    });
  }
  @Get('menu/items/:id/reviews')
  @Header('Cache-Control', 'private, no-store')
  reviews(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const city = await catalogCity(sql, req);
      const item = (await displayMenu(sql, city.id)).items.find(
        (i) => i.id === req.params.id,
      );
      if (!item) throw new NotFoundException();
      const reviews = await sql.query(
        `SELECT id AS key,display_name AS name,'' AS avatar,stars,greatest(0,floor(extract(epoch FROM (now()-created_at))/86400))::int AS days,content AS text FROM product_reviews WHERE product_id=$1 AND city_id=$2 AND visible ORDER BY created_at DESC LIMIT 100`,
        [item.id, city.id],
      );
      return {
        rating: item.rating,
        ratings: item.ratingCount,
        starCounts: item.starCounts,
        reviews: reviews.rows,
      };
    });
  }
  @Get('menu/recipes')
  @Header('Cache-Control', 'private, no-store')
  getRecipes(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const city = await catalogCity(sql, req);
      const { rows: [publishedRecipes] } = await sql.query(
        'SELECT revision,recipes FROM catalog_releases WHERE city_id=$1 ORDER BY revision DESC LIMIT 1',
        [city.id],
      );
      const release = publishedRecipes ?? await appListing(sql, city.id);
      if (
        req.query.revision !== undefined &&
        String(release.revision) !== req.query.revision
      )
        throw new ConflictException();
      return release.recipes;
    });
  }
  @Get(admin + '/items')
  adminItems(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      await actor(sql, bearer(req), true);
      const city = await catalogCity(sql, req, true);
      const rev = await revision(sql, city.id);
      return {
        revision: rev,
        currency: city.currency,
        cityId: city.id,
        items: (await drafts(sql, city.id)).map((d) => ({
          ...view(d),
          rules: d.rules,
          priceApproved: d.approved_price !== null,
          sourcePrice: d.source.price,
        })),
      };
    });
  }
  @Put([
    admin + '/items/:id/price',
    admin + '/items/:id/recipes',
    admin + '/items/:id/review',
  ])
  update(@Req() req: Request) {
    return this.edit(req);
  }
  @Delete(admin + '/items/:id/price')
  reset(@Req() req: Request) {
    return this.edit(req);
  }
  private edit(req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      const city = await catalogCity(sql, req, true);
      const rev = await revision(sql, city.id);
      const id = String(req.params.id);
      const d = (await drafts(sql, city.id)).find((i) => i.id === id);
      if (!d) throw new NotFoundException();
      const action = req.path.split('/').filter(Boolean).pop();
      if (action === 'price') {
        const price =
          req.method === 'DELETE'
            ? ((await published(sql, city.id)).items.find(
                (item) => item.id === id,
              )?.price ?? null)
            : validate(
                z.strictObject({ price: z.number().int().min(1).max(99999) }),
                req.body,
              ).price;
        await sql.query(
          'UPDATE city_catalog_drafts SET approved_price=$2,reviewed_by=$3,enabled=false WHERE id=$1 AND city_id=$4',
          [id, price, price === null ? null : uid, city.id],
        );
      } else if (action === 'review') {
        const body = validate(
          z.strictObject({
            expectedVersion: version,
            allergens: z.array(z.string().trim().min(1).max(100)).max(100),
            crossContact: z.string().trim().min(1).max(1000),
            enabled: z.boolean(),
            promo: z.boolean().optional(),
            packaging: packaging.optional(),
          }),
          req.body,
        );
        if (body.expectedVersion !== rev || !d.approved_price)
          throw new ConflictException();
        if (body.enabled && !d.source.key && !allowedDrink(d, body.packaging))
          throw new ConflictException('DRINK_REVIEW_REQUIRED');
        if (d.source.key && body.packaging) throw new ConflictException();
        await sql.query(
          'UPDATE city_catalog_drafts SET allergens=$2,cross_contact=$3,enabled=$4,packaging=$5,promo=$7 WHERE id=$1 AND city_id=$6',
          [
            id,
            body.allergens,
            body.crossContact,
            body.enabled,
            body.packaging ? JSON.stringify(body.packaging) : null,
            city.id,
            Boolean(d.source.key && body.enabled && body.promo),
          ],
        );
      } else {
        const data = validate(
          z.strictObject({ id: z.literal(id), rules, previous: rules }),
          req.body,
        );
        const included = d.source.ingredients;
        if (
          !included ||
          new Set(data.rules.map((r) => r.key)).size !== data.rules.length ||
          included.some((k) => !data.rules.some((r) => r.key === k)) ||
          data.rules.some(
            (r) =>
              !d.rules.some((old) => old.key === r.key) ||
              (!included.includes(r.key) && (r.remove || r.less || !r.max)) ||
              (r.key === 'pizzaDough' && (r.remove || r.less || r.max)),
          )
        )
          throw new UnprocessableEntityException();
        const result = await sql.query(
          'UPDATE city_catalog_drafts SET rules=$2,enabled=false,allergens=NULL,cross_contact=NULL WHERE id=$1 AND rules=$3::jsonb AND city_id=$4 RETURNING id',
          [
            id,
            JSON.stringify(data.rules),
            JSON.stringify(data.previous),
            city.id,
          ],
        );
        if (!result.rows.length) throw new ConflictException();
      }
      await bump(sql, city.id);
      const all = await drafts(sql, city.id);
      return action === 'recipes'
        ? recipes(all)
        : view(all.find((i) => i.id === id)!);
    });
  }
  @Post([admin + '/versions', admin + '/versions/publish'])
  @HttpCode(200)
  release(@Req() req: Request) {
    const data = validate(
      z.strictObject({
        expectedVersion: version,
        reason: z.string().trim().min(1).max(1000),
      }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      const city = await catalogCity(sql, req, true);
      return command(
        sql,
        req,
        uid,
        async () => {
          const rev = await revision(sql, city.id);
          if (data.expectedVersion !== rev) throw new ConflictException();
          const products = await drafts(sql, city.id);
          if (!req.path.replace(/\/$/, '').endsWith('/publish')) {
            const { rows } = await sql.query(
              'INSERT INTO catalog_snapshots(revision,products,created_by,reason,city_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING revision',
              [rev, JSON.stringify(products), uid, data.reason, city.id],
            );
            if (!rows.length) throw new ConflictException();
            return { ok: true };
          }
          const enabled = products.filter(
            (d) =>
              d.enabled &&
              (d.source.key ||
                (allowedDrink(d, d.packaging) &&
                  packaging.safeParse(d.packaging).success)),
          );
          if (enabled.length && process.env.VERCEL_ENV === 'production' &&
              process.env.YESPIZ_CATALOG_ONLY !== '1' && missingOrderingConfig().length)
            throw new ConflictException('ORDERING_CONFIGURATION_REQUIRED');
          if (!enabled.length && !(await published(sql, city.id)).revision)
            throw new ConflictException();
          const { rows } = await sql.query(
            'INSERT INTO catalog_releases(revision,items,recipes,published_by,reason,city_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING revision',
            [
              rev,
              JSON.stringify(enabled.map(view)),
              JSON.stringify(recipes(enabled)),
              uid,
              data.reason,
              city.id,
            ],
          );
          if (!rows.length) throw new ConflictException();
          return { ok: true };
        },
        { ...data, cityId: city.id },
      );
    });
  }
  @Post(admin + '/copy')
  @HttpCode(200)
  copy(@Req() req: Request) {
    const data = validate(
      z.strictObject({ sourceCityId: z.uuid(), expectedVersion: version }),
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      const city = await catalogCity(sql, req, true);
      if (city.id === data.sourceCityId) throw new ConflictException();
      return command(
        sql,
        req,
        uid,
        async () => {
          const rev = await revision(sql, city.id);
          if (rev !== data.expectedVersion) throw new ConflictException();
          const before = await drafts(sql, city.id);
          const source = await drafts(sql, data.sourceCityId);
          if (!source.length) throw new NotFoundException();
          await sql.query('DELETE FROM city_catalog_drafts WHERE city_id=$1', [
            city.id,
          ]);
          await sql.query(
            `INSERT INTO city_catalog_drafts(city_id,id,ordinal,kind,source,rules,allergens,cross_contact,packaging)
     SELECT $1,id,ordinal,kind,source,rules,allergens,cross_contact,packaging FROM city_catalog_drafts WHERE city_id=$2`,
            [city.id, data.sourceCityId],
          );
          const next = await bump(sql, city.id);
          await sql.query(
            'INSERT INTO catalog_copy_events(city_id,source_id,actor_id,revision,previous) VALUES($1,$2,$3,$4,$5)',
            [city.id, data.sourceCityId, uid, next, JSON.stringify(before)],
          );
          return { revision: next };
        },
        { ...data, cityId: city.id },
      );
    });
  }
}
