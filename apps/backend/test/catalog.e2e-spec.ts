import { SmsSender } from '../src/features/delivery/courier.js';
import { OtpMail } from '../src/features/identity/otp-mail.js';
import express from 'express';
import { importCatalog } from '../scripts/import-catalog.js';
import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { resolve } from 'node:path';
import { randomBytes, randomInt } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { configureApi } from '../src/bootstrap.js';
import { Database } from '../src/database.js';
import { digestToken } from '../src/access.js';
import { migrate } from '../src/migrations.js';

it('imports UI menu once and publishes only separately reviewed items', async () => {
  const browserTest = process.env.YESPIZ_BROWSER_TEST === '1';
  let otp = '';
  const db = new PGlite();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SmsSender)
    .useValue({
      send: (_target: string, code: string) => {
        otp = code;
      },
    })
    .overrideProvider(OtpMail)
    .useValue({
      send: (_target: string, code: string) => {
        otp = code;
      },
    })
    .overrideProvider(Database)
    .useValue({
      transaction: (fn: Parameters<typeof db.transaction>[0]) =>
        db.transaction(fn),
    })
    .compile();
  const app = configureApi(module.createNestApplication());
  try {
    await migrate(
      { query: (q, args) => db.query(q, args), script: (q) => db.exec(q) },
      resolve(import.meta.dirname, '../migrations'),
    );
    if (browserTest) {
      vi.stubEnv('OTP_SECRET', randomBytes(32).toString('hex'));
      const panel = resolve('../frontend/build');
      app
        .getHttpAdapter()
        .get('/business', (_req: express.Request, res: express.Response) =>
          res.sendFile(resolve(panel, 'index.html')),
        );
      app.use('/admin', express.static(panel, { redirect: false }));
      app.use('/assets', express.static(resolve(panel, 'assets')));
      app.use('/img/others', express.static(resolve(panel, 'img/others')));
      app.use('/img/yespiz', express.static(resolve(panel, 'img/yespiz')));
      app
        .getHttpAdapter()
        .get('/admin', (_req: express.Request, res: express.Response) =>
          res.sendFile(resolve(panel, 'index.html')),
        );
      app
        .getHttpAdapter()
        .get('/yesride', (_req: express.Request, res: express.Response) =>
          res.sendFile('index.html', {
            root: resolve('../yesride/.next/server/app'),
          }),
        );
      app.use(
        '/_next/static',
        express.static(resolve('../yesride/.next/static')),
      );
      app.use(express.static(resolve('../yesride/public')));
      app.use(express.static(resolve('../application/out')));
    }
    await app.init();
    const http = request(app.getHttpServer());
    async function session(audience: string, role: string, scope: string) {
      const token = randomBytes(32).toString('hex');
      const {
        rows: [account],
      } = await db.query<{ id: string }>(
        "INSERT INTO accounts(name,email,email_verified_at) VALUES('Test',$1,now()) RETURNING id",
        [audience + '@example.org'],
      );
      await db.query(
        'INSERT INTO memberships(user_id,role,scope_type) VALUES($1,$2,$3)',
        [account.id, role, scope],
      );
      await db.query(
        "INSERT INTO sessions(token_hash,user_id,audience,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
        [digestToken(token), account.id, audience],
      );
      return { id: account.id, auth: 'Bearer ' + token };
    }
    const user = await session('account', 'CUSTOMER', 'account');
    const admin = await session('admin', 'ADMIN', 'platform');

    const region = async (name: string) => {
      const {
        rows: [country],
      } = await db.query<{ id: string }>(
        `INSERT INTO markets(kind,data,status) VALUES('countries',jsonb_build_object('name',$1::text,'iso2',$1::text,'currency','EUR'),'ACTIVE') RETURNING id`,
        [name],
      );
      const {
        rows: [city],
      } = await db.query<{ id: string }>(
        `INSERT INTO markets(kind,parent_id,data,status) VALUES('cities',$1,jsonb_build_object('name',$2::text,'timezone','Europe/Vienna'),'ACTIVE') RETURNING id`,
        [country.id, name],
      );
      const x = name === 'AT' ? 16 : 12;
      await db.query(
        `INSERT INTO markets(kind,parent_id,data,status,published) VALUES('zones',$1,$2,'ACTIVE',true)`,
        [
          city.id,
          JSON.stringify({
            name: 'Center',
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [x, 48],
                  [x + 1, 48],
                  [x + 1, 49],
                  [x, 49],
                  [x, 48],
                ],
              ],
            },
          }),
        ],
      );
      return city.id;
    };
    const first = await region('AT');
    const seed = () => app.get(Database).transaction(importCatalog);
    expect(await seed()).toEqual({ inserted: 42, skipped: 0 });
    expect(await seed()).toEqual({ inserted: 0, skipped: 42 });
    const root = '/api/v1/admin/resources/menu';
    const menu = '/api/v1/menu/items';
    const list = () =>
      http
        .get(root + '/items')
        .set('Authorization', admin.auth)
        .expect(200);
    await http
      .get(root + '/items')
      .set('Authorization', user.auth)
      .expect(403);
    const { body } = await list();
    expect(body.items.filter((p: { key?: string }) => p.key)).toHaveLength(27);
    expect(
      body.items.filter((p: { category: string }) =>
        ['soft', 'water', 'beer'].includes(p.category),
      ),
    ).toHaveLength(15);
    expect(body.items.find((p: { id: string }) => p.id === '2')).toMatchObject({
      name: 'Margherita',
      price: 1700,
      image: '/menu/products/margherita.webp',
      priceApproved: false,
      available: false,
      rating: 0,
      ratingCount: 0,
    });
    expect(
      body.items.find((p: { id: string }) => p.id === 'side-cola'),
    ).toMatchObject({ price: 250 });
    const publicMenu = () => http.get(menu).expect(200);
    expect((await publicMenu()).body.items).toEqual([]);
    await db.query(`INSERT INTO catalog_display(city_id, products)
      SELECT $1,jsonb_agg(jsonb_build_object('id',id,'source',source,'rules',rules) ORDER BY ordinal)
      FROM city_catalog_drafts WHERE city_id=$1`, [first]);
    vi.stubEnv('YESPIZ_CATALOG_ONLY', '1');
    try {
      const display = (await publicMenu()).body;
      expect(display.revision).toBe(0);
      expect(display.items).toHaveLength(42);
      expect(display.items.every((i: { available: boolean }) => !i.available)).toBe(true);
      expect((await http.get('/api/v1/resources/locations/cities?summary=true').expect(200)).body[0])
        .toMatchObject({ cityId: first, catalogOnly: true });
      await http.get(menu + '/side-cola').expect(200);
      await http.get(menu + '/2/reviews').expect(200);
      await http.get('/api/v1/menu/recipes?revision=0').expect(200);
      if (browserTest) {
        vi.stubEnv('FIRST_ADMIN_EMAIL', 'admin@example.org');
        vi.stubEnv('RESEND_API_KEY', 'test');
        vi.stubEnv('RESEND_FROM', 'test@example.org');
        const { verifyBrowsing } = await import(resolve('browser-test/markets.mjs'));
        // Some Windows ephemeral ranges include ports blocked by browsers (4045).
        for (let attempt = 0; ; attempt++) {
          try {
            await app.listen(randomInt(49152, 65536), '127.0.0.1');
            break;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || attempt >= 4)
              throw error;
          }
        }
        await verifyBrowsing(await app.getUrl(), db, () => otp, display.items);
      }
    } finally {
      vi.stubEnv('YESPIZ_CATALOG_ONLY', '0');
    }
    expect((await publicMenu()).body.items).toEqual([]);
    // Publish the frozen menu without enabling products for fulfilment.
    await db.query('UPDATE catalog_display SET published_revision=41,published_at=now() WHERE city_id=$1', [first]);
    const listed = (await publicMenu()).body;
    expect(listed.revision).toBe(41);
    expect(listed.items).toHaveLength(42);
    expect(listed.items[0]).toMatchObject({
      id: '2', price: 1700, promo: true, originalPrice: 1900,
      ratingCount: 0, available: false, listed: true,
    });
    expect((await http.get('/api/v1/offers').expect(200)).body).toHaveLength(4);
    expect((await http.get('/api/v1/menu/recipes?revision=41').expect(200)).body).toHaveProperty('2');
    await http.get('/api/v1/menu/recipes?revision=0').expect(409);
    await http.put('/api/v1/account/favorites/2').set('Authorization', user.auth).expect(200);
    await http.delete('/api/v1/account/favorites/2').set('Authorization', user.auth).expect(200);
    await db.query('UPDATE catalog_display SET published_revision=NULL,published_at=NULL WHERE city_id=$1', [first]);
    const publish = (expectedVersion: number) =>
      http
        .post(root + '/versions/publish')
        .set('Authorization', admin.auth)
        .set('Idempotency-Key', 'version-' + expectedVersion)
        .send({ expectedVersion, reason: 'approved' });
    await http
      .post(root + '/versions')
      .set('Authorization', admin.auth)
      .set('Idempotency-Key', 'draft')
      .send({ expectedVersion: 1, reason: 'Initial draft' })
      .expect(200);
    expect((await publicMenu()).body.items).toEqual([]);
    await publish(1).expect(409);
    const edit = (path: string, data: object) =>
      http
        .put(root + '/items/2/' + path)
        .set('Authorization', admin.auth)
        .send(data);
    const info = {
      expectedVersion: 1,
      allergens: ['example'],
      crossContact: 'Test kitchen',
      enabled: true,
    };
    await edit('review', info).expect(409);
    await edit('price', { price: 0 }).expect(422);
    await edit('price', { price: 1800 }).expect(200);
    await edit('review', info).expect(409);
    await edit('review', { ...info, expectedVersion: 2 }).expect(200);
    await publish(3).expect(200);
    await publish(3).expect(200);
    const live = (await publicMenu()).body;
    vi.stubEnv('YESPIZ_CATALOG_ONLY', '1');
    try {
      expect((await publicMenu()).body.items).toMatchObject([{ available: false, price: 1800 }]);
      expect((await http.get(menu + '/2').expect(200)).body.available).toBe(false);
      await http.get(menu + '/side-cola').expect(404);
      await http.post('/api/v1/checkout/match-requests').expect(503);
    } finally {
      vi.stubEnv('YESPIZ_CATALOG_ONLY', '0');
    }
    expect(live.items).toHaveLength(1);
    expect(live.items[0]).toMatchObject({
      price: 1800,
      rating: 0,
      ratingCount: 0,
      available: true,
    });
    expect((await http.get(menu + '?taste=spicy')).body.items).toEqual([]);
    await http.get(menu + '/side-cola').expect(404);
    const reviews = () => http.get(menu + '/2/reviews').expect(200);
    expect((await reviews()).body).toMatchObject({ ratings: 0, reviews: [] });
    await db.query(
      "INSERT INTO product_reviews(product_id,order_reference,author_id,display_name,stars,content,city_id) VALUES ('2','order1',$1,'Guest',4,'Good',$2)",
      [user.id, first],
    );
    expect((await reviews()).body.ratings).toBe(0);
    await db.exec('UPDATE product_reviews SET visible=true');
    expect((await reviews()).body).toMatchObject({
      rating: 4,
      ratings: 1,
      starCounts: [0, 1, 0, 0, 0],
    });
    expect((await publicMenu()).body.items[0].ratingCount).toBe(1);
    await http.get('/api/v1/menu/recipes?revision=1').expect(409);
    const recipe = (await http.get('/api/v1/menu/recipes').expect(200)).body[
      '2'
    ];
    expect(recipe.length).toBeGreaterThan(0);
    await edit('recipes', { id: '2', rules: recipe, previous: [] }).expect(409);
    await edit('recipes', {
      id: '2',
      rules: recipe.map((r: object) => ({ ...r, max: 4 })),
      previous: recipe,
    }).expect(422);
    await edit('price', { price: 1900 }).expect(200);
    expect(await seed()).toEqual({ inserted: 0, skipped: 42 });
    expect((await list()).body.items[0].price).toBe(1900);
    expect((await publicMenu()).body.items[0].price).toBe(1800);
    await publish(4).expect(200);
    expect((await publicMenu()).body.items).toEqual([]);
    await edit('review', { ...info, expectedVersion: 4 }).expect(200);
    await publish(5).expect(200);
    const second = await region('DE');
    const cities = await http
      .get('/api/v1/resources/locations/cities?summary=true')
      .expect(200);
    expect(cities.body).toHaveLength(2);
    expect(cities.body[0]).not.toHaveProperty('areas');
    await http.get(menu).expect(409);
    const target = '?cityId=' + second;
    const source = '?cityId=' + first;
    const read = async () =>
      (
        await http
          .get(root + '/items' + target)
          .set('Authorization', admin.auth)
          .expect(200)
      ).body;
    const before = await read();
    const copy = () =>
      http
        .post(root + '/copy' + target)
        .set('Authorization', admin.auth)
        .set('Idempotency-Key', 'copy')
        .send({ sourceCityId: first, expectedVersion: before.revision });
    await copy().expect(200);
    await copy().expect(200);
    const draft = await read();
    expect(draft.items[0]).toMatchObject({
      available: false,
      priceApproved: false,
    });
    expect((await http.get(menu + target).expect(200)).body.items).toHaveLength(
      0,
    );
    await http
      .put(root + '/items/2/price' + target)
      .set('Authorization', admin.auth)
      .send({ price: 2200 })
      .expect(200);
    await http
      .put(root + '/items/2/review' + target)
      .set('Authorization', admin.auth)
      .send({ ...info, expectedVersion: (await read()).revision })
      .expect(200);
    await http
      .post(root + '/versions/publish' + target)
      .set('Authorization', admin.auth)
      .set('Idempotency-Key', 'publish-target')
      .send({ expectedVersion: (await read()).revision, reason: 'approved' })
      .expect(200);
    expect(
      (await http.get(menu + target).expect(200)).body.items[0],
    ).toMatchObject({ price: 2200, rating: 0 });
    expect(
      (await http.get(menu + source).expect(200)).body.items[0],
    ).toMatchObject({ price: 1900, rating: 4 });
    expect(
      (
        await http
          .get(root + '/items' + source)
          .set('Authorization', admin.auth)
          .expect(200)
      ).body.items[0].price,
    ).toBe(1900);
    const other = await session('business', 'CUSTOMER', 'account');
    const address = (
      await db.query<{ id: string }>(
        "INSERT INTO addresses(user_id,name,line,lat,lng) VALUES($1,'Home','Test',48.5,16.5) RETURNING id",
        [user.id],
      )
    ).rows[0];
    const byAddress = (auth = user.auth, city = '') =>
      http
        .get(
          menu + '?addressId=' + address.id + (city ? '&cityId=' + city : ''),
        )
        .set('Authorization', auth);
    await byAddress(other.auth).expect(404);
    await byAddress(user.auth, second).expect(409);
    expect((await byAddress().expect(200)).body.items[0].price).toBe(1900);
    await db.query('UPDATE addresses SET lng=12.5 WHERE id=$1', [address.id]);
    await byAddress(user.auth, first).expect(409);
    expect((await byAddress().expect(200)).body.items[0].price).toBe(2200);
    if (browserTest) {
      const runner = resolve('browser-test/markets.mjs');
      const { verifyMarkets } = await import(runner);
      await verifyMarkets(await app.getUrl(), db, () => otp, first, second);
    } else
      await db.query("UPDATE markets SET status='PAUSED' WHERE id=$1", [
        second,
      ]);
    await byAddress().expect(409);
    await http.get(menu + target).expect(409);
    await http.get(menu + '/2' + target).expect(409);
    await http.get('/api/v1/menu/recipes' + target).expect(409);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
    await db.close();
  }
}, process.env.YESPIZ_LAYOUT_REVIEW === '1' ? 720000 : 240000);
