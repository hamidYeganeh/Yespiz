import express from 'express';
import { OtpMail } from '../src/features/identity/otp-mail.js';
import { codeHash } from '../src/features/identity/customer-auth.js';
import { firstOrderDiscount } from '../src/features/commerce/referral-rules.js';
import { SmsSender } from '../src/features/delivery/courier.js';
import { PositionCleanup } from '../src/features/delivery/position-cleanup.js';
import { reserveOvens } from '../src/features/restaurants/oven-queue.js';
import { distribute } from '../src/features/fulfillment/kitchen-offers.js';
import { importCatalog } from '../scripts/import-catalog.js';
import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import Stripe from 'stripe';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { AppModule } from '../src/app.module.js';
import { configureApi } from '../src/bootstrap.js';
import { Database } from '../src/database.js';
import { digestToken } from '../src/access.js';
import { migrate } from '../src/migrations.js';
import { jwtVerify } from 'jose';
vi.mock('jose', async (importOriginal) => ({
  ...(await importOriginal<typeof import('jose')>()),
  jwtVerify: vi.fn(),
}));

it(
  'isolates role decisions and replays successful requests without a second grant',
  () => exerciseDelivery(false),
  150000,
);
it.skipIf(!!process.env.YESPIZ_SANDBOX_KEY)(
  'returns all packages to the kitchen without marking delivery',
  () => exerciseDelivery(true),
  150000,
);
it.skipIf(!!process.env.YESPIZ_SANDBOX_KEY)(
  'delivers a cash order through live order, kitchen, rider and settlement APIs',
  () => exerciseDelivery(false, true),
  150000,
);
async function exerciseDelivery(returnToBranch: boolean, cashDelivery = false) {
  if (cashDelivery) vi.stubEnv('YESRIDE_DELIVERY_CENTS', '420');
  const sandboxKey = process.env.YESPIZ_SANDBOX_KEY;
  if (sandboxKey && !/^sk_test_[A-Za-z0-9]+$/.test(sandboxKey))
    throw new Error('Stripe sandbox required');
  let sandboxIntent: Stripe.PaymentIntent | undefined;
  vi.stubEnv('OTP_SECRET', 'test-only-secret-for-challenge-signatures');
  let loginCode = '';
  let emailCode = '';
  const browserCash = cashDelivery && process.env.YESPIZ_CASH_BROWSER === '1';
  const db = new PGlite();
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OtpMail)
    .useValue({ send: (_target: string, code: string) => { emailCode = code; } })
    .overrideProvider(SmsSender)
    .useValue({
      send: (_target: string, value: string) => {
        loginCode = value;
      },
    })
    .overrideProvider(Database)
    .useValue({
      transaction: (fn: Parameters<typeof db.transaction>[0]) =>
        db.transaction(fn),
    })
    .compile();
  const app = configureApi(module.createNestApplication({ rawBody: true }));
  try {
    await migrate(
      { query: (q, args) => db.query(q, args), script: (q) => db.exec(q) },
      resolve(import.meta.dirname, '../migrations'),
    );
    if (browserCash) {
      app.use(express.static(resolve('../application/out')));
      await app.listen(0, '127.0.0.1');
    } else await app.init();
    const http = request(app.getHttpServer());
    async function session(audience: string, role: string, scope: string) {
      const token = randomBytes(32).toString('hex');
      const {
        rows: [account],
      } = await db.query<{ id: string }>(
        "INSERT INTO accounts(name,email,email_verified_at) VALUES('Test',$1,now()) RETURNING id",
        [audience + randomBytes(5).toString('hex') + '@example.org'],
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
    const roles = '/api/v1/account/roles';
    const post = (path: string, auth: string, key: string) =>
      http.post(path).set('Authorization', auth).set('Idempotency-Key', key);
    await http.get(roles).expect(401);
    const methodPath = '/api/v1/admin/resources/payment-methods';
    const methods = {
      card: false,
      klarna: true,
      googlePay: false,
      applePay: true,
    };
    const configureMethods = (
      auth: string,
      expectedVersion: number,
      card: boolean,
    ) =>
      http
        .put(methodPath)
        .set('Authorization', auth)
        .send({
          methods: { ...methods, card, cash: (returnToBranch || cashDelivery) && card },
          expectedVersion,
        });
    await configureMethods(user.auth, 0, false).expect(403);
    await configureMethods(admin.auth, 0, false).expect(200);
    await configureMethods(admin.auth, 0, true).expect(409);
    await http
      .get('/api/v1/resources/payment-methods')
      .expect(200, { methods: ['Klarna', 'Apple Pay'] });
    await configureMethods(admin.auth, 1, true).expect(200);
    await http
      .post('/api/v1/account/auth/refresh')
      .set('Authorization', admin.auth)
      .expect(403);
    const lookupPath = '/api/v1/admin/account/users';
    const lookupAccount = (query: string, auth = admin.auth) =>
      http.get(lookupPath).query({ query }).set('Authorization', auth);
    await lookupAccount(user.id, user.auth).expect(403);
    await lookupAccount('  ').expect(422);
    await lookupAccount('%').expect(200, []);
    const hit = (await lookupAccount(user.id).expect(200)).body[0];
    expect(hit).toEqual({
      userId: user.id,
      name: 'Test',
      email: expect.any(String),
    });
    await lookupAccount(hit.email.toUpperCase()).expect(200, [hit]);
    vi.stubEnv('GOOGLE_CLIENT_ID', 'client.test');
    vi.stubEnv('APPLE_SERVICE_ID', 'apple.test');
    const identity = '/api/v1/account/auth/';
    const social = async (provider: 'google' | 'apple', returning = false) => {
      const options = await http.get(identity + 'providers').expect(200);
      expect(options.body.providers[provider]).toBe(
        provider === 'apple' ? 'apple.test' : 'client.test',
      );
      vi.mocked(jwtVerify).mockResolvedValue({
        payload: {
          sub: 'external',
          nonce: options.body.nonce,
          ...(returning && provider === 'apple'
            ? {}
            : {
                email: hit.email,
                email_verified: provider === 'apple' ? 'true' : true,
              }),
        },
      } as never);
      const login = () =>
        http
          .post(identity + 'social')
          .set('Cookie', options.headers['set-cookie'])
          .send({ provider, idToken: 'test-token' });
      const response = await login().expect(200);
      await login().expect(401);
      return response.body;
    };
    for (const provider of ['google', 'apple'] as const) {
      const pendingIdentity = await social(provider);
      expect(pendingIdentity.next).toBe('verify');
      await post(identity + 'social/link', user.auth, 'social-' + provider)
        .send({ linkToken: pendingIdentity.linkToken })
        .expect(200);
      expect((await social(provider, true)).account.email).toBe(hit.email);
    }
    const roleInfo = lookupPath + '/' + user.id + '/roles';
    await http.get(roleInfo).set('Authorization', user.auth).expect(403);
    const info = (
      await http.get(roleInfo).set('Authorization', admin.auth).expect(200)
    ).body;
    expect(info.memberships[0].role).toBe('CUSTOMER');
    await post(roles, user.auth, 'invalid').send({ role: 'ADMIN' }).expect(422);
    const applyRole = () =>
      post(roles, user.auth, 'apply').send({ role: 'BUSINESS' }).expect(200);
    const first = await applyRole();
    expect((await applyRole()).body).toEqual(first.body);
    await post(roles, user.auth, 'another')
      .send({ role: 'BUSINESS' })
      .expect(409);
    await http
      .get('/api/v1/business/restaurants')
      .set('Authorization', user.auth)
      .expect(403);
    const review = '/api/v1/admin/account/roles/requests/' + first.body.id;
    await http.get(review).set('Authorization', user.auth).expect(403);
    expect(
      (await http.get(review).set('Authorization', admin.auth).expect(200)).body
        .status,
    ).toBe('PENDING');
    await post(review + '/approve', user.auth, 'forged')
      .send({ expectedVersion: 1 })
      .expect(403);
    await post(review + '/approve', admin.auth, 'approve')
      .send({ expectedVersion: 1 })
      .expect(200);
    const auditPath = '/api/v1/admin/resources/audit';
    await http.get(auditPath).set('Authorization', user.auth).expect(403);
    const auditLog = (
      await http.get(auditPath).set('Authorization', admin.auth).expect(200)
    ).body;
    expect(auditLog).toContainEqual(
      expect.objectContaining({
        actorId: admin.id,
        resourceId: user.id,
        action: 'role.BUSINESS.APPROVED',
      }),
    );
    await post(review + '/reject', admin.auth, 'late')
      .send({ expectedVersion: 1, reason: 'late' })
      .expect(409);
    await post(
      '/api/v1/admin/account/users/' + user.id + '/roles',
      admin.auth,
      'assign',
    )
      .send({ role: 'RIDER', reason: 'Verified' })
      .expect(200);
    const { body } = await http
      .get(roles)
      .set('Authorization', user.auth)
      .expect(200);
    expect(body.memberships.map((m: { role: string }) => m.role)).toEqual([
      'BUSINESS',
      'CUSTOMER',
      'RIDER',
    ]);
    expect(body.businessRequest.status).toBe('APPROVED');
    expect((await db.query('SELECT id FROM access_history')).rows).toHaveLength(
      2,
    );
    const chat = '/api/v1/support/chat/messages',
      desk = '/api/v1/admin/support/threads';
    const sendChat = () =>
      post(chat, user.auth, 'hello')
        .field('kind', 'text')
        .field('text', 'Help please');
    await http.get(chat).expect(401);
    const hello = (await sendChat().expect(200)).body;
    expect((await sendChat().expect(200)).body.id).toBe(hello.id);
    await post(chat, user.auth, 'bad')
      .field('kind', 'image')
      .field('text', 'pic')
      .attach('file', Buffer.from('bad'), 'photo.png')
      .expect(422);
    const pdf = Buffer.from('%PDF-1.4 test');
    const upload = (
      await post(chat, user.auth, 'pdf')
        .field('kind', 'file')
        .field('text', 'receipt.pdf')
        .attach('file', pdf, 'receipt.pdf')
        .expect(200)
    ).body;
    expect(
      (
        await http
          .get('/api/v1/' + upload.url)
          .set('Authorization', user.auth)
          .expect(200)
      ).body,
    ).toEqual(pdf);
    await http.get(desk).set('Authorization', user.auth).expect(403);
    const thread = (
      await http.get(desk).set('Authorization', admin.auth).expect(200)
    ).body[0];
    const support = desk + '/' + thread.id;
    const read = (
      await http
        .get(support + '/messages')
        .set('Authorization', admin.auth)
        .expect(200)
    ).body;
    expect(read).toHaveLength(2);
    await http
      .get('/api/v1/' + read[1].url)
      .set('Authorization', admin.auth)
      .expect(200);
    await post(support + '/claim', admin.auth, 'claim')
      .send({ expectedVersion: 2 })
      .expect(200);
    const colleague = await session('admin', 'ADMIN', 'platform');
    await post(support + '/reply', colleague.auth, 'unauthorized-reply')
      .send({ expectedVersion: 3, text: 'Test' })
      .expect(409);
    await post(support + '/reply', admin.auth, 'stale')
      .send({ expectedVersion: 2, text: 'Test' })
      .expect(409);
    await post(support + '/reply', admin.auth, 'reply')
      .send({ expectedVersion: 3, text: 'How can we help?' })
      .expect(200);
    expect(
      (await http.get(chat).set('Authorization', user.auth).expect(200)).body[2]
        .sender,
    ).toBe('support');
    await post(support + '/close', admin.auth, 'close')
      .send({ expectedVersion: 4 })
      .expect(200);
    await post(chat, user.auth, 'again')
      .field('kind', 'text')
      .field('text', 'More help')
      .expect(200);
    expect(
      (await http.get(desk).set('Authorization', admin.auth).expect(200))
        .body[0].state,
    ).toBe('OPEN');
    const control = '/api/v1/admin/resources/';
    const markets = control + 'locations/';
    let n = 0;
    async function create(path: string, data: object, auth = admin.auth) {
      return (
        await post(path, auth, 'market-' + ++n)
          .send(data)
          .expect(200)
      ).body;
    }
    const gate = { reason: 'test activation' };
    const country = await create(markets + 'countries', {
      name: 'Austria',
      iso2: 'AT',
      currency: 'EUR',
      locales: ['de'],
      defaultLocale: 'de',
    });
    const city = await create(markets + 'cities', {
      name: 'Vienna',
      boundary: {
        type: 'Polygon',
        coordinates: [
          [
            [15, 47],
            [18, 47],
            [18, 50],
            [15, 50],
            [15, 47],
          ],
        ],
      },
      countryId: country.id,
      timezone: 'Europe/Vienna',
    });
    const zone = await create(markets + 'zones', {
      name: 'Center',
      cityId: city.id,
      priority: 1,
      policyId: 'pilot',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [16, 48],
            [17, 48],
            [17, 49],
            [16, 49],
            [16, 48],
          ],
        ],
      },
    });
    const shop = '/api/v1/business/restaurants';
    const data = {
      name: 'Shop',
      ovens: [{ capacity: 4 }, { capacity: 6 }],
      cityId: city.id,
      line: 'Street 1',
      phone: '+436641234567',
      point: { lat: 48.2, lng: 16.4 },
    };
    const check = async (point = data.point) =>
      (
        await http
          .post('/api/v1/resources/locations/serviceability')
          .send({ point, line: data.line })
          .expect(200)
      ).body;
    expect((await check()).status).toBe('OUTSIDE_COVERAGE');
    await post(shop, user.auth, 'bad-ovens')
      .send({ ...data, ovens: [] })
      .expect(422);
    const firstShop = await create(shop, data, user.auth);
    await create(
      shop + '/' + firstShop.id + '/submit',
      { expectedVersion: 1 },
      user.auth,
    );
    await post(
      control + 'restaurants/' + firstShop.id + '/approve',
      admin.auth,
      'denied',
    )
      .send({ expectedVersion: 2 })
      .expect(409);
    for (const [kind, item] of [
      ['countries', country],
      ['cities', city],
      ['zones', zone],
    ] as const) {
      const path = markets + kind + '/' + item.id + '/';
      expect(item.status).toBe('DRAFT');
      await create(path + 'validate', { ...gate, expectedVersion: 1 });
      if (kind === 'zones')
        await create(path + 'publish-version', {
          ...gate,
          expectedVersion: 2,
          version: 2,
        });
      await create(path + 'activate', {
        ...gate,
        expectedVersion: kind === 'zones' ? 3 : 2,
      });
    }
    expect((await check()).status).toBe('CLOSED');
    const citiesPath = '/api/v1/resources/locations/cities';
    const publicCities = async () =>
      (
        await http
          .get(citiesPath)
          .expect('Cache-Control', 'no-store')
          .expect(200)
      ).body;
    expect(await publicCities()).toEqual([
      {
        cityId: city.id,
        name: 'Vienna',
        country: 'Austria',
        areas: [zone.geometry],
      },
    ]);
    const candidate = async (name: string, x: number) =>
      create(markets + 'zones', {
        name,
        cityId: city.id,
        priority: 2,
        policyId: 'pilot',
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
      });
    const validateZone = (id: string) =>
      post(
        markets + 'zones/' + id + '/validate',
        admin.auth,
        'validate-zone',
      ).send({ ...gate, expectedVersion: 1 });
    await validateZone((await candidate('Outside', 17.5)).id).expect(422);
    const conflict = await candidate('Overlap', 16.5);
    await validateZone(conflict.id).expect(409);
    const adjacent = await candidate('Adjacent', 17);
    const duplicate = await candidate('Same shape', 17);
    for (const entry of [adjacent, duplicate])
      await validateZone(entry.id).expect(200);
    const publishes = await Promise.all(
      [adjacent, duplicate].map((entry) =>
        post(
          markets + 'zones/' + entry.id + '/publish-version',
          admin.auth,
          'publish-zone',
        ).send({ ...gate, expectedVersion: 2, version: 2 }),
      ),
    );
    expect(publishes.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    const driver = await session('courier', 'RIDER', 'account');
    await db.query(
      "UPDATE accounts SET phone='+436641000000',phone_verified_at=now() WHERE id=$1",
      [driver.id],
    );
    await http
      .put('/api/v1/courier/profile')
      .set('Authorization', driver.auth)
      .send({ name: 'Sam', vehicleType: 'bike' })
      .expect(200);
    const other = await session('business', 'BUSINESS', 'account');
    const deletion = '/api/v1/courier/account/deletion';
    const devicePath = '/api/v1/courier/device';
    const device = { platform: 'android', token: 'test-device-token-local-12345' };
    const saved = async () => (await db.query('SELECT platform FROM ride_devices WHERE token=$1', [device.token])).rows;
    await http.put(devicePath).set('Authorization', driver.auth).send(device).expect(200);
    await http.put(devicePath).set('Authorization', driver.auth).send(device).expect(200);
    expect(await saved()).toEqual([{ platform: 'android' }]);
    await http.delete(devicePath).set('Authorization', driver.auth).expect(200);
    expect(await saved()).toEqual([]);
    const tester = await session('courier', 'RIDER', 'account');
    await db.query("UPDATE accounts SET phone='+436641999990',phone_verified_at=now() WHERE id=$1", [tester.id]);
    await http.put(devicePath).set('Authorization', tester.auth).send(device).expect(200);
    await http.post('/api/v1/courier/auth/sign-out').set('Authorization', tester.auth).send({}).expect(200);
    expect(await saved()).toEqual([]);
    await http.put(devicePath).set('Authorization', tester.auth).send(device).expect(401);
    const confirmed = { confirmDeletion: true };
    await http.post(deletion).set('Authorization', other.auth).send(confirmed).expect(401);
    const receipt = await http.post(deletion).set('Authorization', driver.auth).send(confirmed).expect(202);
    await http.get(deletion).set('Authorization', driver.auth).expect(200, receipt.body);
    const ticket = receipt.body.request.id;
    const staffCases = await http.get('/api/v1/admin/cases').set('Authorization', admin.auth).expect(200);
    expect(staffCases.body).toContainEqual(expect.objectContaining({ id: ticket, customer: driver.id, branch: null }));
    const businessCases = await http.get('/api/v1/business/cases').set('Authorization', other.auth).expect(200);
    expect(businessCases.body.some((c: { id: string }) => c.id === ticket)).toBe(false);
    await http
      .get('/api/v1/' + upload.url)
      .set('Authorization', other.auth)
      .expect(404);
    const second = await create(control + 'restaurants', {
      ...data,
      name: 'Other',
    });
    await http
      .put(control + 'restaurants/' + second.id + '/owner')
      .set('Authorization', admin.auth)
      .send({ expectedVersion: 1, userId: other.id, reason: 'Verified' })
      .expect(200);
    await http
      .get(shop + '/' + second.id + '/couriers')
      .set('Authorization', user.auth)
      .expect(404);
    await create(
      shop + '/' + second.id + '/submit',
      { expectedVersion: 2 },
      other.auth,
    );
    const invitations = '/api/v1/courier/invitations';
    await app.get(Database).transaction(importCatalog);
    const item = '/api/v1/admin/resources/menu/items/2';
    await http
      .put(item + '/price')
      .set('Authorization', admin.auth)
      .send({ price: 1700 })
      .expect(200);
    await http
      .put(item + '/review')
      .set('Authorization', admin.auth)
      .send({
        allergens: [],
        crossContact: 'Test',
        enabled: true,
        expectedVersion: 2,
      })
      .expect(200);
    const cola = '/api/v1/admin/resources/menu/items/side-cola';
    await http
      .put(cola + '/price')
      .set('Authorization', admin.auth)
      .send({ price: 250 })
      .expect(200);
    const drinkReview = {
      expectedVersion: 4,
      allergens: [],
      crossContact: 'Test',
      enabled: true,
    };
    const packaging = {
      container: 'can',
      volumeMl: 330,
      label: 'Test',
      alcoholFree: true,
      depositCents: 25,
    };
    await http
      .put(cola + '/review')
      .set('Authorization', admin.auth)
      .send(drinkReview)
      .expect(409);
    await http
      .put(cola + '/review')
      .set('Authorization', admin.auth)
      .send({
        ...drinkReview,
        packaging: { ...packaging, alcoholFree: false },
      })
      .expect(422);
    await http
      .put(cola + '/review')
      .set('Authorization', admin.auth)
      .send({ ...drinkReview, packaging })
      .expect(200);
    await create('/api/v1/admin/resources/menu/versions/publish', {
      expectedVersion: 5,
      reason: 'Test',
    });
    const preview = async (quantity: number, extra = 1) =>
      (
        await http
          .post('/api/v1/resources/locations/serviceability')
          .send({
            point: data.point,
            basket: {
              items: {},
              configuredItems: [
                {
                  id: '2',
                  quantity,
                  toppings: [],
                  removed: [],
                  changes: { mozzarella: extra },
                },
              ],
            },
          })
          .expect(200)
      ).body;
    let firstFleet = '',
      firstShift = '';
    const baseTime = Date.now();
    const at = (minutes: number) =>
      new Date(baseTime + minutes * 60000).toISOString();
    let busy = '';
    for (const shopId of [firstShop.id, second.id]) {
      const root = control + 'restaurants/' + shopId;
      const manager = shopId === firstShop.id ? user.auth : other.auth;
      await create(root + '/approve', {
        expectedVersion: shopId === firstShop.id ? 2 : 3,
      });
      const b = await create(root + '/branches', {
        cityId: city.id,
        name: 'Branch',
        ovens: data.ovens,
        line: data.line,
        point: data.point,
      });
      const areaPath = control + 'branches/' + b.id + '/zones';
      const linkAreas = (
        expectedVersion: number,
        zoneIds: string[],
        token = admin.auth,
      ) =>
        http
          .put(areaPath)
          .set('Authorization', token)
          .send({ expectedVersion, zoneIds });
      await http.get(areaPath).set('Authorization', manager).expect(403);
      await linkAreas(1, [zone.id], manager).expect(403);
      const options = (
        await http.get(areaPath).set('Authorization', admin.auth).expect(200)
      ).body;
      expect(options.zones).toContainEqual(
        expect.objectContaining({
          id: zone.id,
          linked: false,
          eligible: true,
        }),
      );
      await linkAreas(1, [city.id]).expect(422);
      await linkAreas(1, [zone.id, zone.id]).expect(422);
      await http
        .put(control + 'branches/' + b.id + '/zones')
        .set('Authorization', admin.auth)
        .send({ zoneIds: [zone.id], expectedVersion: 1 })
        .expect(200);
      const hours = shop + '/' + shopId + '/branches/' + b.id + '/hours';
      const override = root + '/branches/' + b.id + '/pause';
      const schedule = {
        weekly: Array.from({ length: 7 }, () => [
          { start: '00:00', end: '24:00' },
        ]),
        exceptions: {},
      };
      const plan = {
        schedule,
        prepMinutes: 15,
        paused: false,
        reason: 'Open',
        expectedVersion: 0,
      };
      if (shopId === firstShop.id) {
        expect((await check()).status).toBe('CLOSED');
        await http
          .put(hours)
          .set('Authorization', other.auth)
          .send(plan)
          .expect(404);
      }
      await http
        .put(hours)
        .set('Authorization', manager)
        .send(plan)
        .expect(200);
      await http
        .put(hours)
        .set('Authorization', manager)
        .send(plan)
        .expect(409);
      if (shopId === firstShop.id) {
        expect((await check()).status).toBe('AVAILABLE');
        await http
          .put(override)
          .set('Authorization', admin.auth)
          .send({ ...gate, expectedVersion: 1, paused: true })
          .expect(200);
        await http
          .put(hours)
          .set('Authorization', manager)
          .send({ ...plan, expectedVersion: 2 })
          .expect(200);
        expect((await check()).status).toBe('CLOSED');
        await http
          .put(override)
          .set('Authorization', admin.auth)
          .send({ ...gate, expectedVersion: 3, paused: false })
          .expect(200);
        expect((await check()).status).toBe('AVAILABLE');
      }
      if (shopId === firstShop.id) {
        const inventory = '/api/v1/business/availability';
        const stock = {
          branchId: b.id,
          itemId: '2',
          available: true,
          expectedVersion: 0,
          remaining: 3,
          revision: 5,
        };
        expect((await preview(2)).status).toBe('BASKET_UNAVAILABLE');
        await http
          .patch(inventory)
          .set('Authorization', other.auth)
          .send(stock)
          .expect(404);
        await http
          .patch(inventory)
          .set('Authorization', manager)
          .send(stock)
          .expect(200);
        await http
          .patch(inventory)
          .set('Authorization', manager)
          .send(stock)
          .expect(409);
        const inventoryList = await http
          .get(inventory + '?branchId=' + b.id)
          .set('Authorization', manager)
          .expect(200);
        expect(inventoryList.body.items[0].remaining).toBe(3);
        const recipe = (
          await db.query<{ items: { id: string; ingredients: string[] }[] }>(
            'SELECT items FROM catalog_releases WHERE revision=5',
          )
        ).rows[0].items.find((p) => p.id === '2')!;
        const adjust = (portions: number, expectedVersion: number) =>
          http
            .patch(inventory + '/ingredients')
            .set('Authorization', manager)
            .send({
              branchId: b.id,
              revision: 5,
              ingredient: recipe.ingredients[0],
              portions,
              expectedVersion,
            });
        await adjust(1.5, 0).expect(200);
        await adjust(5, 0).expect(409);
        expect((await preview(2, 2)).status).toBe('BASKET_UNAVAILABLE');
        await adjust(500, 1).expect(200);
        expect((await preview(2, 2)).subtotal).toBe(4000);
        const reserve = (n: number, key: string) =>
          app
            .get(Database)
            .transaction((sql) => reserveOvens(sql, b.id, new Date(), n, key));
        await reserve(9, 'first');
        expect((await preview(2)).status).toBe('NO_CAPACITY');
        await expect(reserve(2, 'overflow')).rejects.toThrow('NO_CAPACITY');
        await reserve(1, 'last');
        expect((await check()).status).toBe('NO_CAPACITY');
        await db.exec('UPDATE oven_queue SET released_at=now()');
        expect((await preview(2)).status).toBe('NO_COURIER');
        expect((await preview(4)).status).toBe('BASKET_UNAVAILABLE');
        await http
          .patch(inventory)
          .set('Authorization', manager)
          .send({
            ...stock,
            expectedVersion: 1,
            disabledExtras: ['mozzarella'],
          })
          .expect(200);
        expect((await preview(1)).status).toBe('BASKET_UNAVAILABLE');
        expect((await preview(1, 0)).status).toBe('NO_COURIER');
      }
      await http
        .patch('/api/v1/business/availability')
        .set('Authorization', manager)
        .send({
          branchId: b.id,
          itemId: '2',
          available: true,
          remaining: 12,
          revision: 5,
          expectedVersion: shopId === firstShop.id ? 2 : 0,
        })
        .expect(200);
      const path = shop + '/' + shopId + '/couriers';
      const invite = { courierId: driver.id, branchIds: [b.id] };
      const link = await create(path + '/invitations', invite, manager);
      await post(path + '/invitations', manager, 'duplicate-' + shopId)
        .send(invite)
        .expect(409);
      await create(
        invitations + '/' + link.id + '/accept',
        { expectedVersion: 1 },
        driver.auth,
      );
      const shifts = path + '/' + link.id + '/shifts';
      const planned = {
        branchId: b.id,
        capacity: 6,
        transferMinutes: 20,
        startsAt: at(60),
        endsAt: at(120),
        reason: 'Plan',
      };
      if (shopId === firstShop.id) {
        busy = b.id;
        firstFleet = path + '/' + link.id;
        firstShift = (await create(shifts, planned, manager)).id;
      } else {
        await post(shifts, manager, 'overlap').send(planned).expect(409);
        await post(shifts, manager, 'transfer')
          .send({ ...planned, startsAt: at(130), endsAt: at(200) })
          .expect(409);
        await post(shifts, manager, 'invalid-branch')
          .send({ ...planned, branchId: busy })
          .expect(403);
        const next = await create(
          shifts,
          { ...planned, startsAt: at(140), endsAt: at(200) },
          manager,
        );
        const changed = await create(
          shifts + '/' + next.id + '/reschedule',
          {
            ...planned,
            expectedVersion: 1,
            startsAt: at(150),
            endsAt: at(210),
          },
          manager,
        );
        expect(changed.version).toBe(2);
        await create(
          firstFleet + '/shifts/' + firstShift + '/cancel',
          { expectedVersion: 1, reason: 'Cancelled' },
          user.auth,
        );
        await create(
          firstFleet + '/suspend',
          { ...gate, expectedVersion: 2 },
          user.auth,
        );
        const shift = await create(
          shifts,
          { ...planned, startsAt: at(-1), endsAt: at(100) },
          manager,
        );
        const issue = shifts + '/' + shift.id + '/code';
        const mine = '/api/v1/courier/shifts';
        expect(
          (await http.get(mine).set('Authorization', driver.auth).expect(200))
            .body,
        ).toHaveLength(2);
        const enter = mine + '/' + shift.id + '/check-in',
          leave = mine + '/' + shift.id + '/check-out';
        const address = await create(
          '/api/v1/account/addresses',
          { name: 'Home', line: data.line, point: data.point },
          user.auth,
        );
        const addressPath = '/api/v1/account/addresses';
        const workAddress = await create(
          addressPath,
          { name: 'Work', line: data.line, point: data.point },
          user.auth,
        );
        const selectAddress = (selectedId: string, auth = user.auth) =>
          http
            .put('/api/v1/account/preferences/delivery-address')
            .set('Authorization', auth)
            .send({ selectedId });
        await selectAddress('draft-test').expect(422);
        await selectAddress(workAddress.id).expect(200);
        expect(
          (await selectAddress(workAddress.id).expect(200)).body.selectedId,
        ).toBe(workAddress.id);
        await selectAddress(workAddress.id, other.auth).expect(404);
        await selectAddress(crypto.randomUUID()).expect(404);
        const savedBook = (
          await http
            .get(addressPath)
            .set('Authorization', user.auth)
            .expect(200)
        ).body;
        expect(savedBook.selectedId).toBe(workAddress.id);
        expect(savedBook.items[0].id).toBe(workAddress.id);
        const afterDelete = (
          await http
            .delete(addressPath + '/' + workAddress.id)
            .set('Authorization', user.auth)
            .expect(200)
        ).body;
        expect(afterDelete.selectedId).toBe(address.id);
        const remote = '/api/v1/account/basket';
        const draft = { items: { '2': 1 }, configuredItems: [] };
        await http
          .put(remote)
          .set('Authorization', user.auth)
          .send(draft)
          .expect(200, draft);
        await http
          .get(remote)
          .set('Authorization', other.auth)
          .expect(200, { items: {}, configuredItems: [] });
        const firstRevision = (
          await http
            .get(remote + '?sync=1')
            .set('Authorization', user.auth)
            .expect(200)
        ).body.revision;
        const mergeGuest = () =>
          post(remote + '/merge', user.auth, 'guest-merge')
            .send({
              ...draft,
              address: { name: 'Home', line: data.line, point: data.point },
            })
            .expect(200);
        const merged = (await mergeGuest()).body;
        expect(merged.basket.items['2']).toBe(2);
        for (const method of ['put', 'delete'] as const) {
          await http[method](
            remote + '?sync=1&revision=' + encodeURIComponent(firstRevision),
          )
            .set('Authorization', user.auth)
            .send(draft)
            .expect(409);
        }
        expect((await mergeGuest()).body).toEqual(merged);
        await post(remote + '/merge', user.auth, 'over-limit')
          .send({
            ...draft,
            items: { '2': 20 },
            address: { name: 'Extra', line: data.line, point: data.point },
          })
          .expect(409);
        await http
          .get(remote)
          .set('Authorization', user.auth)
          .expect(200, merged.basket);
        await http
          .delete(remote)
          .set('Authorization', user.auth)
          .expect(200, { items: {}, configuredItems: [] });
        const matches = '/api/v1/checkout/match-requests';
        const input = {
          addressId: address.id,
          items: { '2': 6 },
          configuredItems: [],
        };
        expect((await create(matches, input, user.auth)).status).toBe(
          'unavailable',
        );
        expect((await create(matches, input, user.auth)).reason).toBe(
          'NO_COURIER',
        );
        const stale = await create(issue, { expectedVersion: 1 }, manager);
        await db.query(
          'UPDATE shift_challenges SET expires_at=now() WHERE shift_id=$1',
          [shift.id],
        );
        await post(enter, driver.auth, 'expired-shift')
          .send({ qr: stale.qr })
          .expect(403);
        const exhausted = await create(issue, { expectedVersion: 1 }, manager);
        for (let i = 0; i < 5; i++)
          await post(enter, driver.auth, 'bad' + i)
            .send({ qr: 'invalid' })
            .expect(403);
        await post(enter, driver.auth, 'locked')
          .send({ qr: exhausted.qr })
          .expect(403);
        const code = await create(issue, { expectedVersion: 1 }, manager);
        await post(enter, driver.auth, 'wrong')
          .send({ qr: 'pickup:invalid' })
          .expect(403);
        expect(
          (
            await db.query(
              'SELECT attempts FROM shift_challenges WHERE shift_id=$1',
              [shift.id],
            )
          ).rows[0],
        ).toEqual({ attempts: 1 });
        expect((await create(enter, { qr: code.qr }, driver.auth)).status).toBe(
          'ACTIVE',
        );
        await post(enter, driver.auth, 'reuse')
          .send({ pin: code.pin })
          .expect(409);
        await post(leave, driver.auth, 'wrong-action')
          .send({ qr: code.qr })
          .expect(403);
        expect((await preview(2, 0)).status).toBe('AVAILABLE');
        async function registerCustomer() {
          const email = 'cash-customer@example.org';
          const auth = (path: string) => http.post('/api/v1/account/auth/' + path);
          const { body: challenge } = await auth('otp').send({ email, purpose: 'continue' }).expect(200);
          const { body: proof } = await auth('otp/confirm').send({
            email, challengeId: challenge.challengeId, otp: emailCode,
          }).expect(200);
          const { body: member } = await auth('sign-up').send({
            email, name: 'Customer', street: data.line, point: data.point, verificationToken: proof.verificationToken,
          }).expect(200);
          return { auth: 'Bearer ' + member.accessToken, account: member.account };
        }
        const waiter = cashDelivery ? await registerCustomer() : await session('account', 'CUSTOMER', 'account');
        const home = await create(
          '/api/v1/account/addresses',
          { name: 'Home', line: data.line, point: data.point },
          waiter.auth,
        );
        const request = {
          addressId: home.id,
          items: { '2': 1 },
          configuredItems: [],
        };
        const submitCheckout = async () => {
          if (browserCash && 'account' in waiter) {
            const { checkout } = await import(resolve('browser-test/cash-checkout.mjs'));
            return checkout(await app.getUrl(), waiter.auth.slice(7), waiter.account, home);
          }
          const temporary = await create(matches, request, waiter.auth);
          const waitingQuote = await create(
            '/api/v1/checkout/quotes',
            {
              ...request,
              matchRequestId: temporary.matchRequestId,
              paymentMethod: returnToBranch || cashDelivery ? 'Cash' : 'card',
            },
            waiter.auth,
          );
          const waitingOrder = await create(
            '/api/v1/orders',
            { quoteId: waitingQuote.quoteId },
            waiter.auth,
          );
          return { temporary, waitingQuote, waitingOrder };
        };
        const { temporary, waitingQuote, waitingOrder } = await submitCheckout();
        const waitPath = '/api/v1/orders/' + waitingOrder.reference;
        if (returnToBranch || cashDelivery) {
          expect(waitingOrder.paymentStatus).toBe('cash_due');
          await post(
            waitPath + '/payments',
            waiter.auth,
            'avoid-double-collection',
          )
            .send({ decline: false })
            .expect(409);
        } else
          await create(waitPath + '/payments', { decline: false }, waiter.auth);
        const offersPath = '/api/v1/business/offers';
        const [refused] = (
          await http.get(offersPath).set('Authorization', manager).expect(200)
        ).body;
        expect(refused.cashDue).toBe(
          returnToBranch || cashDelivery ? waitingQuote.total : null,
        );
        if (cashDelivery) {
          const read = async (path: string, auth: string) =>
            (await http.get(path).set('Authorization', auth).expect(200)).body;
          expect(waitingOrder).toMatchObject({ simulated: false, paymentStatus: 'cash_due', total: 1700 });
          await http.get(waitPath).set('Authorization', manager).expect(404);
          await http.get(waitPath).set('Authorization', driver.auth).expect(403);
          await post('/api/v1/orders', waiter.auth, 'duplicate-cash-order')
            .send({ quoteId: waitingQuote.quoteId }).expect(409);
          await create(offersPath + '/' + refused.id + '/accept', { expectedVersion: refused.version }, manager);
          const kitchen = '/api/v1/business/orders';
          const ticket = kitchen + '/' + waitingOrder.reference;
          const [job] = await read(kitchen, manager);
          const start = await create(ticket + '/start', { expectedVersion: job.version }, manager);
          await create(ticket + '/ready', {
            expectedVersion: start.version, packedQuantities: [1], packageCount: 1,
          }, manager);
          const trips = '/api/v1/courier/trips';
          const [offer] = await read(trips, driver.auth);
          expect(offer).toMatchObject({ cashDue: waitingQuote.total, feeCents: 420, simulated: false });
          await create(trips + '/' + offer.id + '/accept', { offerId: offer.offerId }, driver.auth);
          const [trip] = await read(trips, driver.auth);
          const [stop] = trip.stops;
          const pickup = await create(ticket + '/pickup-code', {}, manager);
          await create('/api/v1/courier/packages/' + stop.packageIds[0] + '/pickup', { qr: pickup.qr }, driver.auth);
          expect(await read(waitPath, waiter.auth)).toMatchObject({ stage: 'out_for_delivery', paymentStatus: 'cash_due' });
          const proof = await create(waitPath + '/delivery-code', {}, waiter.auth);
          const drop = '/api/v1/courier/stops/' + stop.id + '/deliver';
          const body = { pin: proof.pin, cashCents: waitingQuote.total, tipCents: 100 };
          await post(drop, driver.auth, 'underpaid').send({ ...body, cashCents: 1 }).expect(409);
          for (let i = 0; i < 2; i++)
            await post(drop, driver.auth, 'delivered-once').send(body).expect(200);
          expect(await read(waitPath, waiter.auth)).toMatchObject({
            status: 'completed', stage: 'delivered', simulated: false, paymentStatus: 'paid',
          });
          const cash = await db.query<{ id: string; cents: number; tip: number }>(
            'SELECT id,cents,tip FROM ride_cash WHERE reference=$1', [waitingOrder.reference],
          );
          expect(cash.rows).toMatchObject([{ cents: waitingQuote.total, tip: 100 }]);
          const id = cash.rows[0].id;
          await create('/api/v1/courier/cash/' + id + '/handover', {}, driver.auth);
          await create('/api/v1/business/ride-cash/' + id + '/receive', { cents: waitingQuote.total }, manager);
          expect((await read('/api/v1/business/finance', manager)).cash[0].outstanding).toBe('0');
          return;
        }
        // Simulate a release timestamp still ahead of the database clock.
        // The only rider and final pizza are held by this very checkout.
        await db.transaction(async (tx) => {
          const ref = waitingOrder.reference;
          await tx.query('DELETE FROM kitchen_offers WHERE reference=$1', [
            ref,
          ]);
          await tx.query(
            "UPDATE checkout_matches SET expires_at=now()+interval '1 minute' WHERE id=$1",
            [temporary.matchRequestId],
          );
          await tx.query(
            "UPDATE branch_inventory SET remaining=1 WHERE branch_id=$1 AND product_id='2'",
            [refused.branchId],
          );
          await distribute(tx, ref);
          const offers = () =>
            tx.query(
              'SELECT branch_id FROM kitchen_offers WHERE reference=$1',
              [ref],
            );
          expect((await offers()).rows).toEqual([
            { branch_id: refused.branchId },
          ]);
          await tx.query('DELETE FROM kitchen_offers WHERE reference=$1', [
            ref,
          ]);
          await tx.query(
            "UPDATE branch_inventory SET remaining=0 WHERE branch_id=$1 AND product_id='2'",
            [refused.branchId],
          );
          await distribute(tx, ref);
          expect((await offers()).rows).toEqual([]);
          await tx.rollback();
        });
        await create(
          offersPath + '/' + refused.id + '/decline',
          { expectedVersion: refused.version, reason: 'Busy' },
          manager,
        );
        expect(
          (
            await http
              .get(waitPath)
              .set('Authorization', waiter.auth)
              .expect(200)
          ).body.stage,
        ).toBe('waiting');
        expect(
          (await create(waitPath + '/cancel', { reason: 'wait' }, waiter.auth))
            .paymentStatus,
        ).toBe(returnToBranch ? 'failed' : 'refunded');
        expect(
          (
            await db.query(
              'SELECT kind,amount FROM cash_events WHERE reference=$1 ORDER BY id',
              [waitingOrder.reference],
            )
          ).rows,
        ).toEqual(
          returnToBranch
            ? []
            : [
                { kind: 'capture', amount: waitingQuote.total },
                { kind: 'refund', amount: -waitingQuote.total },
              ],
        );
        await post(
          offersPath + '/' + refused.id + '/accept',
          manager,
          'late-accept',
        )
          .send({ expectedVersion: refused.version })
          .expect(409);
        const out = await create(issue, { expectedVersion: 2 }, manager);
        expect(
          (await create(matches, { ...input, items: { '2': 7 } }, user.auth))
            .status,
        ).toBe('unavailable');
        await app
          .get(Database)
          .transaction((sql) =>
            reserveOvens(sql, busy, new Date(), 4, 'occupied'),
          );
        await http
          .patch('/api/v1/business/availability')
          .set('Authorization', manager)
          .send({
            branchId: b.id,
            itemId: 'side-cola',
            available: true,
            remaining: 2,
            revision: 5,
            expectedVersion: 0,
          })
          .expect(200);
        const drinks = { ...input, items: { 'side-cola': 2 } };
        const held = await create(matches, drinks, user.auth);
        expect(held.status).toBe('reserved');
        await post(leave, driver.auth, 'reserved')
          .send({ pin: out.pin })
          .expect(409);
        const receipt = await create(
          '/api/v1/checkout/quotes',
          {
            ...drinks,
            matchRequestId: held.matchRequestId,
            paymentMethod: 'card',
            code: '1452672',
          },
          user.auth,
        );
        expect(receipt).toMatchObject({
          subtotal: 500,
          discount: 500,
          deposit: 50,
          total: 50,
        });
        const pending = await create(
          '/api/v1/orders',
          { quoteId: receipt.quoteId },
          user.auth,
        );
        const pendingPath = '/api/v1/orders/' + pending.reference;
        const cancelled = await create(
          pendingPath + '/cancel',
          { reason: 'changed' },
          user.auth,
        );
        expect(cancelled.status).toBe('cancelled');
        await post(pendingPath + '/payments', user.auth, 'too-late')
          .send({ decline: false })
          .expect(409);
        const cancelledOrders = await http
          .get('/api/v1/orders?status=cancelled')
          .set('Authorization', user.auth)
          .expect(200);
        expect(
          cancelledOrders.body.map((o: { reference: string }) => o.reference),
        ).toEqual([pending.reference]);
        const zonePath = markets + 'zones/' + zone.id;
        const stopZone = async () => {
          const info = (
            await http
              .get(zonePath)
              .set('Authorization', admin.auth)
              .expect(200)
          ).body;
          return create(zonePath + '/pause', {
            ...gate,
            expectedVersion: info.version,
          });
        };
        const restartZone = async (expectedVersion: number) =>
          create(zonePath + '/activate', { ...gate, expectedVersion });
        const oldCoverage = await create(matches, input, user.auth);
        expect(oldCoverage.status).toBe('reserved');
        await linkAreas(2, []).expect(200);
        await linkAreas(2, [zone.id]).expect(409);
        await http
          .get(matches + '/' + oldCoverage.matchRequestId)
          .set('Authorization', user.auth)
          .expect(200)
          .expect((r) => expect(r.body.status).toBe('expired'));
        expect(
          (
            await db.query<{ released_at: Date | null }>(
              'SELECT released_at FROM oven_queue WHERE reference=$1',
              [oldCoverage.matchRequestId],
            )
          ).rows[0].released_at,
        ).toBeTruthy();
        await linkAreas(3, [zone.id]).expect(200);
        expect(
          (
            await db.query(
              'SELECT previous_ids,zone_ids FROM branch_zone_history WHERE branch_id=$1 AND version=3',
              [b.id],
            )
          ).rows,
        ).toEqual([{ previous_ids: [zone.id], zone_ids: [] }]);
        await post('/api/v1/checkout/quotes', user.auth, 'stale-coverage')
          .send({
            ...input,
            matchRequestId: oldCoverage.matchRequestId,
            paymentMethod: 'card',
          })
          .expect(409);
        const oldAddressHold = await create(matches, input, user.auth);
        const oldAddressQuote = await create(
          '/api/v1/checkout/quotes',
          {
            ...input,
            matchRequestId: oldAddressHold.matchRequestId,
            paymentMethod: 'card',
          },
          user.auth,
        );
        for (const line of ['New address', data.line]) {
          await http
            .put('/api/v1/account/addresses/' + address.id)
            .set('Authorization', user.auth)
            .send({ name: 'Home', line, point: data.point })
            .expect(200);
        }
        await http
          .get(matches + '/' + oldAddressHold.matchRequestId)
          .set('Authorization', user.auth)
          .expect(200)
          .expect((r) => expect(r.body.status).toBe('expired'));
        await post('/api/v1/orders', user.auth, 'stale-address')
          .send({ quoteId: oldAddressQuote.quoteId })
          .expect(409);
        const heldPizza = await create(matches, input, user.auth);
        const quoteInput = {
          ...input,
          matchRequestId: heldPizza.matchRequestId,
          paymentMethod: 'card',
        };
        const beforePause = await create(
          '/api/v1/checkout/quotes',
          quoteInput,
          user.auth,
        );
        const paused = await stopZone();
        expect(await publicCities()).toEqual([]);
        await http
          .get(matches + '/' + heldPizza.matchRequestId)
          .set('Authorization', user.auth)
          .expect(200)
          .expect((r) => expect(r.body.status).toBe('expired'));
        expect(
          (
            await db.query<{ released_at: Date | null }>(
              'SELECT released_at FROM oven_queue WHERE reference=$1',
              [heldPizza.matchRequestId],
            )
          ).rows[0].released_at,
        ).toBeTruthy();
        await post(matches, user.auth, 'during-pause').send(input).expect(409);
        await post('/api/v1/checkout/quotes', user.auth, 'pause')
          .send(quoteInput)
          .expect(409);
        await restartZone(paused.version);
        await post('/api/v1/orders', user.auth, 'after-resume')
          .send({ quoteId: beforePause.quoteId })
          .expect(409);
        const secondHold = await create(matches, input, user.auth);
        const secondQuote = await create(
          '/api/v1/checkout/quotes',
          { ...quoteInput, matchRequestId: secondHold.matchRequestId },
          user.auth,
        );
        const unpaid = await create(
          '/api/v1/orders',
          { quoteId: secondQuote.quoteId },
          user.auth,
        );
        const unpaidPath = '/api/v1/orders/' + unpaid.reference;
        const cityPath = markets + 'cities/' + city.id;
        const pausedCity = await create(cityPath + '/pause', {
          ...gate,
          expectedVersion: 3,
        });
        await create(cityPath + '/activate', {
          ...gate,
          expectedVersion: pausedCity.version,
        });
        expect((await check()).status).toBe('AREA_PAUSED');
        await restartZone(
          (await http.get(zonePath).set('Authorization', admin.auth)).body
            .version,
        );
        await post(unpaidPath + '/payments', user.auth, 'stale-payment')
          .send({ decline: false })
          .expect(409);
        expect(
          (
            await http
              .get(unpaidPath)
              .set('Authorization', user.auth)
              .expect(200)
          ).body.status,
        ).toBe('cancelled');
        const rulePath = '/api/v1/admin/resources/referrals?cityId=' + city.id;
        const rule = {
          enabled: true,
          percent: 20,
          capCents: 1200,
          minimumCents: 1000,
        };
        const changeRule = (auth: string, percent: number) =>
          http
            .put(rulePath)
            .set('Authorization', auth)
            .send({ expectedVersion: 0, rule: { ...rule, percent } });
        await changeRule(user.auth, 20).expect(403);
        await changeRule(admin.auth, 101).expect(422);
        await changeRule(admin.auth, 20).expect(200);
        await changeRule(admin.auth, 10).expect(409);
        expect(
          (
            await http
              .get(rulePath)
              .set('Authorization', admin.auth)
              .expect(200)
          ).body.rule,
        ).toEqual(rule);
        await db.query(
          'INSERT INTO referrals(customer,inviter) VALUES($1,$2)',
          [user.id, other.id],
        );
        const benefit = (subtotal: number) =>
          app
            .get(Database)
            .transaction((sql) =>
              firstOrderDiscount(sql, user.id, city.id, subtotal),
            );
        expect(await benefit(999)).toBe(0);
        expect(await benefit(1000)).toBe(200);
        expect(await benefit(100000)).toBe(1200);
        for (const units of [4, 5]) {
          await db.query(
            "UPDATE oven_queue SET units=$1 WHERE reference='occupied'",
            [units],
          );
          const start = Date.now();
          const result = await create(matches, input, user.auth);
          expect(result.status).toBe('reserved');
          const quotes = '/api/v1/checkout/quotes';
          const requestQuote = {
            ...input,
            matchRequestId: result.matchRequestId,
            paymentMethod: 'card',
            code: '1452672',
          };
          const quote = await create(quotes, requestQuote, user.auth);
          expect(quote).toMatchObject({
            currency: 'EUR',
            subtotal: result.subtotal,
            total: result.subtotal - 1200,
            discount: 1200,
            referralDiscount: 1200,
            deliveryFee: 0,
            sellerName: 'Yespiz',
            promisedAt: result.promisedAt,
            expiresAt: result.expiresAt,
          });
          expect(quote).not.toHaveProperty('branchId');
          expect(await create(quotes, requestQuote, user.auth)).toEqual(quote);
          await post(quotes, other.auth, 'foreign')
            .send(requestQuote)
            .expect(404);
          await post(quotes, user.auth, 'changed')
            .send({ ...requestQuote, items: { '2': 1 } })
            .expect(409);
          await post(quotes, user.auth, 'fake')
            .send({ ...requestQuote, total: 1 })
            .expect(422);
          expect(
            (
              await db.query(
                'SELECT quantity FROM match_stock WHERE match_id=$1',
                [result.matchRequestId],
              )
            ).rows,
          ).toEqual([{ quantity: 6 }]);
          expect(Date.parse(result.promisedAt) - start).toBeGreaterThanOrEqual(
            3600000,
          );
          expect(Object.keys(result).sort()).toEqual([
            'expiresAt',
            'matchRequestId',
            'promisedAt',
            'status',
            'subtotal',
          ]);
          expect(
            (
              await db.query(
                'SELECT branch_id FROM checkout_matches WHERE id=$1',
                [result.matchRequestId],
              )
            ).rows,
          ).toEqual([{ branch_id: b.id }]);
          const orders = '/api/v1/orders';
          const orderInput = { quoteId: quote.quoteId };
          const place = () =>
            post(orders, user.auth, 'order-' + units)
              .send(orderInput)
              .expect(200);
          await post(orders, other.auth, 'foreign')
            .send(orderInput)
            .expect(404);
          const order = (await place()).body;
          expect(order.paymentStatus).toBe('pending');
          expect(order).not.toHaveProperty('kitchenId');
          expect((await place()).body.reference).toBe(order.reference);
          await post(orders, user.auth, 'duplicate-' + units)
            .send(orderInput)
            .expect(409);
          const path = orders + '/' + order.reference;
          await http.get(path).set('Authorization', other.auth).expect(404);
          if (units === 5) {
            const toggleRule = (expectedVersion: number, enabled: boolean) =>
              http
                .put(rulePath)
                .set('Authorization', admin.auth)
                .send({ expectedVersion, rule: { ...rule, enabled } })
                .expect(200);
            await toggleRule(1, false);
            await post(path + '/payments', user.auth, 'stale-invitation')
              .send({ decline: false })
              .expect(409);
            expect(
              (
                await db.query(
                  'SELECT id FROM payment_attempts WHERE reference=$1',
                  [order.reference],
                )
              ).rows,
            ).toHaveLength(0);
            await toggleRule(2, true);
            await configureMethods(admin.auth, 2, false).expect(200);
            await post(path + '/payments', user.auth, 'disabled-card')
              .send({ decline: false })
              .expect(409);
            await configureMethods(admin.auth, 3, true).expect(200);
          }
          const pay = async () => {
            if (units === 5) {
              const secret = 'whsec_local_test';
              const stripe = new Stripe(sandboxKey || 'sk_test_local');
              vi.stubEnv('STRIPE_SECRET_KEY', sandboxKey || 'sk_test_local');
              vi.stubEnv('STRIPE_WEBHOOK_SECRET', secret);
              let id = 'pi_local';
              const customers = vi.spyOn(
                Object.getPrototypeOf(stripe.customers),
                'create',
              );
              if (!sandboxKey) customers.mockResolvedValue({ id: 'cus_test' });
              const customerSessions = vi.spyOn(
                Object.getPrototypeOf(stripe.customerSessions),
                'create',
              );
              if (!sandboxKey)
                customerSessions.mockResolvedValue({
                  client_secret: 'test_cs',
                });
              const stub = vi.spyOn(
                Object.getPrototypeOf(stripe.paymentIntents),
                'create',
              );
              if (!sandboxKey)
                stub.mockResolvedValue({
                  id,
                  client_secret: 'test_client_secret',
                });
              try {
                if (
                  !(
                    await db.query(
                      'SELECT 1 FROM stripe_intents WHERE reference=$1',
                      [order.reference],
                    )
                  ).rows.length
                ) {
                  await post(path + '/stripe-intent', user.auth, 'checkout')
                    .send({})
                    .expect(200);
                  expect(stub).toHaveBeenCalledWith(
                    expect.objectContaining({
                      amount: quote.total,
                      currency: 'eur',
                    }),
                    { idempotencyKey: 'yespiz-order-' + order.reference },
                  );
                }
                if (sandboxKey) {
                  if (!sandboxIntent) {
                    const {
                      rows: [saved],
                    } = await db.query<{ intent_id: string }>(
                      'SELECT intent_id FROM stripe_intents WHERE reference=$1',
                      [order.reference],
                    );
                    sandboxIntent = await stripe.paymentIntents.confirm(
                      saved.intent_id,
                      { payment_method: 'pm_card_visa' },
                    );
                    expect(sandboxIntent.status).toBe('succeeded');
                    expect(sandboxIntent.livemode).toBe(false);
                  }
                  id = sandboxIntent.id;
                }
                const payload = JSON.stringify({
                  type: 'payment_intent.succeeded',
                  data: {
                    object: sandboxIntent ?? {
                      id,
                      metadata: { reference: order.reference },
                      amount_received: quote.total,
                      currency: 'eur',
                      latest_charge: {
                        payment_intent: id,
                        payment_method_details: {
                          type: 'card',
                          card: { wallet: null },
                        },
                      },
                    },
                  },
                });
                const hook = (sig: string) =>
                  http
                    .post('/api/v1/webhooks/stripe')
                    .set('Content-Type', 'application/json')
                    .set('Stripe-Signature', sig)
                    .send(payload);
                await hook('invalid').expect(400);
                if (
                  !(
                    await db.query<{ result: string | null }>(
                      'SELECT result FROM stripe_intents WHERE intent_id=$1',
                      [id],
                    )
                  ).rows[0].result
                ) {
                  const failure = JSON.stringify({
                    id: 'evt_failed',
                    type: 'payment_intent.payment_failed',
                    data: {
                      object: {
                        id,
                        metadata: { reference: order.reference },
                        amount: quote.total,
                        currency: 'eur',
                        last_payment_error: { code: 'card_declined' },
                      },
                    },
                  });
                  for (let i = 0; i < 2; i++)
                    await http
                      .post('/api/v1/webhooks/stripe')
                      .set('Content-Type', 'application/json')
                      .set(
                        'Stripe-Signature',
                        stripe.webhooks.generateTestHeaderString({
                          payload: failure,
                          secret,
                        }),
                      )
                      .send(failure)
                      .expect(200);
                  expect(
                    (
                      await db.query(
                        "SELECT * FROM payment_attempts WHERE request_key='evt_failed'",
                      )
                    ).rows,
                  ).toHaveLength(1);
                }
                await hook(
                  stripe.webhooks.generateTestHeaderString({
                    payload,
                    secret,
                  }),
                ).expect(200);
                return await http
                  .get(path + '/payments')
                  .set('Authorization', user.auth)
                  .expect(200);
              } finally {
                stub.mockRestore();
                customers.mockRestore();
                customerSessions.mockRestore();
                vi.stubEnv('STRIPE_SECRET_KEY', '');
                vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
              }
            }
            return post(path + '/payments', user.auth, 'pay')
              .send({ decline: units === 4 })
              .expect(200);
          };
          const paid = (await pay()).body;
          expect(paid.status).toBe(units === 4 ? 'failed' : 'paid');
          let acceptedTime = quote.promisedAt;
          if (units === 5) {
            const offers = '/api/v1/business/offers';
            const waiting = (
              await http.get(path).set('Authorization', user.auth).expect(200)
            ).body;
            expect(waiting.stage).toBe('matching');
            expect(waiting).not.toHaveProperty('promisedAt');
            const [offer] = (
              await http.get(offers).set('Authorization', manager).expect(200)
            ).body;
            expect(offer).toBeDefined();
            expect(offer).not.toHaveProperty('destination');
            const accept = offers + '/' + offer.id + '/accept';
            await post(accept, user.auth, 'wrong-owner')
              .send({ expectedVersion: offer.version })
              .expect(404);
            await create(accept, { expectedVersion: offer.version }, manager);
            await post(accept, manager, 'too-late')
              .send({ expectedVersion: offer.version })
              .expect(409);
            acceptedTime = (
              await http.get(path).set('Authorization', user.auth).expect(200)
            ).body.promisedAt;
          }
          expect(await benefit(1000)).toBe(units === 4 ? 200 : 0);
          if (units === 5) {
            const pausedPaid = await stopZone();
            expect(
              (await http.get(path).set('Authorization', user.auth).expect(200))
                .body.paymentStatus,
            ).toBe('paid');
            await http
              .get(path + '/tracking')
              .set('Authorization', user.auth)
              .expect(200);
            await restartZone(pausedPaid.version);
          }
          expect((await pay()).body).toEqual(paid);
          expect(
            (
              await db.query(
                'SELECT status,amount FROM payment_attempts WHERE reference=$1 ORDER BY created_at',
                [order.reference],
              )
            ).rows,
          ).toEqual([
            ...(units === 5 ? [{ status: 'failed', amount: quote.total }] : []),
            { status: paid.status, amount: quote.total },
          ]);
          expect(
            (
              await db.query(
                'SELECT state FROM order_history WHERE reference=$1 ORDER BY version',
                [order.reference],
              )
            ).rows,
          ).toEqual([
            { state: 'pending' },
            ...(units === 5 ? [{ state: 'matching' }] : []),
            { state: units === 4 ? 'cancelled' : 'confirmed' },
          ]);
          const kitchen = '/api/v1/business/orders';
          const work = (
            await http.get(kitchen).set('Authorization', manager).expect(200)
          ).body;
          expect(work.length).toBe(units === 4 ? 0 : 1);
          if (units === 5) {
            const route = kitchen + '/' + order.reference;
            expect(work[0].lines[0].quantity).toBe(6);
            expect(work[0].lines[0]).toMatchObject({
              name: 'Margherita',
              crossContact: 'Test',
              instructions: expect.arrayContaining([
                { key: 'freshBasil', change: 0 },
                { key: 'mozzarella', change: 0 },
              ]),
            });
            expect(work[0]).not.toHaveProperty('packageId');
            expect(work[0].menuRevision).toBeGreaterThan(0);
            expect(work[0]).not.toHaveProperty('destination');
            const payload = { expectedVersion: work[0].version };
            await post(route + '/start', user.auth, 'not-owner')
              .send(payload)
              .expect(404);
            await post(route + '/ready', manager, 'early')
              .send(payload)
              .expect(409);
            const started = await create(route + '/start', payload, manager);
            expect(started.status).toBe('preparing');
            expect(started.packageId).toMatch(/^[a-f0-9-]{36}$/);
            expect(started.lines).toEqual(work[0].lines);
            await post(route + '/start', manager, 'again')
              .send(payload)
              .expect(409);
            const late = await create(
              route + '/delay',
              { expectedVersion: started.version, minutes: 10 },
              manager,
            );
            expect(Date.parse(late.promisedAt) - Date.parse(acceptedTime)).toBe(
              600000,
            );
            const packedQuantities = late.lines.map(
              (l: { quantity: number }) => l.quantity,
            );
            await post(route + '/ready', manager, 'missing-pack')
              .send({ expectedVersion: late.version })
              .expect(409);
            await post(route + '/ready', manager, 'bad-pack')
              .send({
                expectedVersion: late.version,
                packedQuantities: [999],
              })
              .expect(409);
            const ready = await create(
              route + '/ready',
              {
                expectedVersion: late.version,
                packedQuantities,
                packageCount: 2,
              },
              manager,
            );
            expect(ready.status).toBe('ready');
            expect(ready.packageId).toBe(started.packageId);
            expect(
              (await http.get(path).set('Authorization', user.auth).expect(200))
                .body,
            ).toMatchObject({ stage: 'ready', promisedAt: late.promisedAt });
            expect(
              (
                await db.query(
                  'SELECT reference FROM oven_queue WHERE reference=$1 AND released_at IS NULL',
                  [order.reference],
                )
              ).rows,
            ).toHaveLength(0);
          }
          expect(
            (
              await http
                .get(path + '/payments')
                .set('Authorization', user.auth)
                .expect(200)
            ).body,
          ).toEqual(paid);
          expect(
            (
              await db.query(
                "SELECT remaining FROM branch_inventory WHERE branch_id=$1 AND product_id='2'",
                [b.id],
              )
            ).rows[0],
          ).toEqual({ remaining: units === 4 ? 12 : 6 });
          const url = matches + '/' + result.matchRequestId;
          await http.get(url).set('Authorization', other.auth).expect(404);
          await db.exec(
            'UPDATE checkout_matches SET expires_at=now(); UPDATE oven_queue SET expires_at=now() WHERE expires_at IS NOT NULL',
          );
          expect(
            (await http.get(url).set('Authorization', user.auth).expect(200))
              .body.status,
          ).toBe('expired');
          await post(quotes, user.auth, 'expired')
            .send(requestQuote)
            .expect(409);
        }
        const peer = await session('courier', 'RIDER', 'account');
        await db.query(
          "UPDATE accounts SET phone='+436641000001',phone_verified_at=now() WHERE id=$1",
          [peer.id],
        );
        await http
          .put('/api/v1/courier/profile')
          .set('Authorization', peer.auth)
          .send({ name: 'Jo', vehicleType: 'bike' })
          .expect(200);
        const peerLink = await create(
          path + '/invitations',
          { ...invite, courierId: peer.id },
          manager,
        );
        await create(
          invitations + '/' + peerLink.id + '/accept',
          { expectedVersion: 1 },
          peer.auth,
        );
        const peerSchedule = path + '/' + peerLink.id + '/shifts';
        const peerShift = await create(
          peerSchedule,
          { ...planned, startsAt: at(-1), endsAt: at(110) },
          manager,
        );
        const peerCode = await create(
          peerSchedule + '/' + peerShift.id + '/code',
          { expectedVersion: 1 },
          manager,
        );
        await create(
          mine + '/' + peerShift.id + '/check-in',
          { pin: peerCode.pin },
          peer.auth,
        );
        const trips = '/api/v1/courier/trips';
        const currentTrip = async () =>
          (await http.get(trips).set('Authorization', driver.auth).expect(200))
            .body[0];
        const trip = await currentTrip();
        expect(trip.status).toBe('OFFERED');
        const alerts = '/api/v1/admin/delivery/dispatch-alerts';
        const readDispatchAlerts = async () =>
          (await http.get(alerts).set('Authorization', admin.auth).expect(200))
            .body;
        expect(trip.branchName).toBe('Branch');
        expect(trip.delayMinutes).toBe(10);
        expect(await readDispatchAlerts()).toMatchObject([
          {
            eligibleCouriers: 2,
            expired: false,
            declines: 0,
            delayMinutes: 10,
            promisedAt: trip.promisedAt,
          },
        ]);
        await db.query(
          'UPDATE accounts SET disabled_at=now() WHERE id=ANY($1::uuid[])',
          [[peer.id, driver.id]],
        );
        expect(await readDispatchAlerts()).toMatchObject([
          { eligibleCouriers: 0, expired: false, declines: 0 },
        ]);
        await db.query(
          'UPDATE accounts SET disabled_at=NULL WHERE id=ANY($1::uuid[])',
          [[peer.id, driver.id]],
        );
        expect(trip.stops[0]).not.toHaveProperty('address');
        const decide = trips + '/' + trip.id;
        await create(
          decide + '/decline',
          { offerId: trip.offerId },
          driver.auth,
        );
        expect(await currentTrip()).toBeUndefined();
        const work = '/api/v1/business/orders';
        const ticket = async () =>
          (await http.get(work).set('Authorization', manager).expect(200))
            .body[0];
        expect((await ticket()).declines).toBe(1);
        expect(await readDispatchAlerts()).toMatchObject([
          { eligibleCouriers: 1, declines: 1, expired: false },
        ]);
        await db.query('UPDATE trips SET offer_until=now() WHERE id=$1', [
          trip.id,
        ]);
        const expired = await ticket();
        expect(expired.offerExpired).toBe(true);

        await http.get(alerts).set('Authorization', manager).expect(403);
        expect(
          (await http.get(alerts).set('Authorization', admin.auth).expect(200))
            .body[0],
        ).toMatchObject({
          expired: true,
          declines: 1,
          reference: expired.reference,
        });
        await create(
          work + '/' + expired.reference + '/reoffer',
          { expectedVersion: expired.version },
          manager,
        );
        const renewed = await currentTrip();
        expect(renewed.offerId).not.toBe(trip.offerId);
        await post(decide + '/accept', driver.auth, 'stale-offer')
          .send({ offerId: trip.offerId })
          .expect(409);
        const responses = await Promise.all(
          [driver, peer].map((r) =>
            post(decide + '/accept', r.auth, 'race').send({
              offerId: renewed.offerId,
            }),
          ),
        );
        expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
        expect(await readDispatchAlerts()).toEqual([]);
        const loser = responses[0].status === 200 ? driver : peer;
        const winner = loser === driver ? peer : driver;
        const board = '/api/v1/admin/operations/orders';
        await http.get(board).set('Authorization', manager).expect(403);
        const caseRow = async () =>
          (
            await http.get(board).set('Authorization', admin.auth).expect(200)
          ).body.find(
            (r: { reference: string }) => r.reference === expired.reference,
          );
        expect(await caseRow()).toMatchObject({
          available: true,
          delayed: true,
          trip: 'ACCEPTED',
        });
        const operate = (
          action: string,
          expectedVersion: number,
          auth = admin.auth,
          key = action + expectedVersion,
        ) =>
          post(board + '/' + expired.reference + '/actions', auth, key).send({
            action,
            expectedVersion,
            reason: 'Dispatch test',
          });
        await operate('claim', 0).expect(200);
        const contactRoot = board + '/' + expired.reference + '/contacts/';
        const kitchenChat = work + '/' + expired.reference + '/support';
        const riderChat =
          '/api/v1/courier/orders/' + expired.reference + '/support';
        const contactList = async (url: string, auth: string) =>
          (await http.get(url).set('Authorization', auth).expect(200)).body;
        const kitchenContext = (await contactList(kitchenChat, manager))
          .context;
        await http
          .get(kitchenChat)
          .set('Authorization', manager === other.auth ? user.auth : other.auth)
          .expect(404);
        await post(kitchenChat, manager, 'contact')
          .send({ text: 'Kitchen question', context: kitchenContext })
          .expect(200);
        expect(
          (await contactList(contactRoot + 'kitchen', admin.auth)).messages[0]
            .sender,
        ).toBe('kitchen');
        expect((await caseRow()).kitchenWaiting).toBe(true);
        const priorContext = (await contactList(riderChat, loser.auth)).context;
        const sendContact = (auth: string, key: string) =>
          post(contactRoot + 'courier', auth, key).send({
            context: priorContext,
            text: 'Confirm readiness',
          });
        await sendContact(colleague.auth, 'other-agent').expect(403);
        await sendContact(admin.auth, 'send-contact').expect(200);
        await sendContact(admin.auth, 'send-contact').expect(200);
        expect(
          (await contactList(riderChat, loser.auth)).messages,
        ).toHaveLength(1);
        expect(
          (await http.get(trips).set('Authorization', loser.auth).expect(200))
            .body[0].supportWaiting,
        ).toBe(true);
        await post(riderChat, loser.auth, 'answer')
          .send({ context: priorContext, text: 'Ready' })
          .expect(200);
        expect(
          (await contactList(contactRoot + 'courier', admin.auth)).messages[1]
            .sender,
        ).toBe('courier');
        await operate('replace', 1, colleague.auth).expect(409);
        await operate('request-return', 1).expect(409);
        await create(
          work + '/' + expired.reference + '/pickup-code',
          {},
          manager,
        );
        await operate('replace', 1).expect(200);
        await operate('replace', 1).expect(200);
        expect(
          (await db.query('SELECT FROM trip_codes WHERE trip_id=$1', [trip.id]))
            .rows,
        ).toHaveLength(0);
        const fresh = (
          await http.get(trips).set('Authorization', winner.auth).expect(200)
        ).body[0];
        expect(fresh.offerId).not.toBe(renewed.offerId);
        expect(
          (await http.get(trips).set('Authorization', loser.auth).expect(200))
            .body,
        ).toHaveLength(0);
        await post(decide + '/accept', winner.auth, 'replacement')
          .send({ offerId: fresh.offerId })
          .expect(200);
        expect(
          (await http.get(trips).set('Authorization', loser.auth).expect(200))
            .body,
        ).toHaveLength(0);
        await http.get(riderChat).set('Authorization', loser.auth).expect(404);
        await sendContact(admin.auth, 'old-context').expect(409);
        expect((await contactList(riderChat, winner.auth)).messages).toEqual(
          [],
        );
        expect(
          (await contactList(contactRoot + 'courier', admin.auth)).messages,
        ).toEqual([]);
        const winnerLeave =
          winner === driver ? leave : mine + '/' + peerShift.id + '/check-out';
        const winnerOut =
          winner === driver
            ? out
            : await create(
                peerSchedule + '/' + peerShift.id + '/code',
                { expectedVersion: 2 },
                manager,
              );
        const assigned = async () =>
          (await http.get(trips).set('Authorization', winner.auth).expect(200))
            .body[0];
        await post(winnerLeave, winner.auth, 'open-trip')
          .send({ pin: winnerOut.pin })
          .expect(409);
        const stop = trip.stops[0];
        const pickup =
          '/api/v1/courier/packages/' + stop.packageIds[0] + '/pickup';
        const delivery = '/api/v1/courier/stops/' + stop.id + '/deliver';
        const show =
          '/api/v1/business/orders/' + stop.reference + '/pickup-code';
        await post(show, user.auth, 'wrong-owner').send({}).expect(404);
        const positionPath = trips + '/' + trip.id + '/position';
        const sendPoint = (
          auth = winner.auth,
          observedAt = new Date().toISOString(),
        ) =>
          http.put(positionPath).set('Authorization', auth).send({
            lat: 48.209123,
            lng: 16.372845,
            accuracy: 30,
            observedAt,
          });
        await sendPoint().expect(404);
        const packageCode = await create(show, {}, manager);
        await post(
          '/api/v1/courier/packages/' + stop.id + '/pickup',
          winner.auth,
          'wrong-package',
        )
          .send({ pin: packageCode.pin })
          .expect(409);
        await post(pickup, loser.auth, 'wrong-assignee')
          .send({ pin: packageCode.pin })
          .expect(409);
        await post(pickup, winner.auth, 'shift-proof')
          .send({ qr: winnerOut.qr })
          .expect(403);
        expect(stop.packageIds).toHaveLength(2);
        const secondPickup =
          '/api/v1/courier/packages/' + stop.packageIds[1] + '/pickup';
        await post(secondPickup, winner.auth, 'out-of-order')
          .send({ pin: packageCode.pin })
          .expect(403);
        await create(pickup, { pin: packageCode.pin }, winner.auth);
        expect((await assigned()).stops[0]).toMatchObject({
          packageIds: [stop.packageIds[1]],
        });
        expect((await assigned()).stops[0].address).toBeUndefined();
        await operate('replace', 2).expect(409);
        await post(pickup, winner.auth, 'duplicate-package')
          .send({ pin: packageCode.pin })
          .expect(409);
        await post(show, manager, 'stale-package')
          .send({ packageId: stop.packageIds[0] })
          .expect(409);
        const secondCode = await create(
          show,
          { packageId: stop.packageIds[1] },
          manager,
        );
        await create(secondPickup, { qr: secondCode.qr }, winner.auth);
        await http.get(kitchenChat).set('Authorization', manager).expect(404);
        await operate('replace', 2).expect(409);
        if (returnToBranch) {
          await sendPoint().expect(200);
          await operate('request-return', 2).expect(200);
          await operate('request-return', 3).expect(409);
          expect((await assigned()).status).toBe('RETURNING');
          const kitchenReturns = (
            await http.get(work).set('Authorization', manager).expect(200)
          ).body;
          expect(kitchenReturns).toContainEqual(
            expect.objectContaining({
              reference: stop.reference,
              status: 'returning',
            }),
          );
          await post(show, manager, 'cannot-pickup-return')
            .send({})
            .expect(404);
          await post(winnerLeave, winner.auth, 'open-return')
            .send({ pin: winnerOut.pin })
            .expect(409);
          const openIssue = (
            await db.query<{ id: string }>(
              'SELECT id FROM delivery_incidents WHERE trip_id=$1 AND resolved_at IS NULL',
              [trip.id],
            )
          ).rows[0];
          await post(
            '/api/v1/admin/delivery/incidents/' + openIssue.id + '/resume',
            admin.auth,
            'cannot-resume-return',
          )
            .send({ reason: 'No longer delivering' })
            .expect(409);
          expect((await assigned()).stops[0].notes).toBeUndefined();
          expect(
            (await db.query('SELECT * FROM trip_position')).rows,
          ).toHaveLength(0);
          await sendPoint().expect(404);
          await post(delivery, winner.auth, 'no-delivery')
            .send({ pin: '123456' })
            .expect(409);
          const back = '/api/v1/courier/stops/' + stop.id + '/return';
          await post(back, winner.auth, 'wrong-return')
            .send({ qr: secondCode.qr })
            .expect(403);
          const code = await create(
            show.replace('pickup-code', 'return-code'),
            {},
            manager,
          );
          await post(back, loser.auth, 'other-rider')
            .send({ pin: code.pin })
            .expect(409);
          await create(back, { pin: code.pin }, winner.auth);
          await post(back, winner.auth, 'second-return')
            .send({ pin: code.pin })
            .expect(409);
          expect(await caseRow()).toMatchObject({
            state: 'cancelled',
            payment: 'paid',
            trip: 'RETURNED',
          });
          const report = (
            await http.get(mine).set('Authorization', winner.auth).expect(200)
          ).body;
          expect(report).toContainEqual(
            expect.objectContaining({
              returnedCount: 1,
              deliveredCount: 0,
              incidentCount: 1,
            }),
          );
          await post(winnerLeave, winner.auth, 'after-return')
            .send({ pin: winnerOut.pin })
            .expect(200);
          return;
        }
        await operate('note', 2).expect(200);
        expect((await caseRow()).history).toHaveLength(3);
        await operate('release', 3).expect(200);
        expect((await assigned()).stops[0].address).toBeTruthy();
        await post(pickup, winner.auth, 'replay')
          .send({ pin: packageCode.pin })
          .expect(409);
        const receiptPath = '/api/v1/orders/' + stop.reference;
        const preferences = '/api/v1/account/preferences/sounds';
        const invitePath = '/api/v1/account/invitations/code';
        const getInvitation = async (auth: string) =>
          (
            await http
              .get(invitePath)
              .set('Authorization', auth)
              .expect('Cache-Control', /no-store/)
              .expect(200)
          ).body;
        await http.get(invitePath).expect(401);
        const invitationCode = await getInvitation(user.auth);
        expect(invitationCode).toEqual({
          code: expect.stringMatching(/^[A-F0-9]{12}$/),
        });
        expect(await getInvitation(user.auth)).toEqual(invitationCode);
        expect(await getInvitation(other.auth)).not.toEqual(invitationCode);
        const language = '/api/v1/account/preferences/language';
        const readLanguage = (auth: string, fallback = 'en') =>
          http
            .get(language)
            .set('Authorization', auth)
            .set('Accept-Language', fallback);
        await readLanguage(user.auth, 'de-AT').expect(200, {
          locale: 'de-AT',
        });
        await readLanguage(user.auth).expect(200, { locale: 'en' });
        await http
          .put(language)
          .set('Authorization', user.auth)
          .send({ locale: 'de-AT' })
          .expect(200, { locale: 'de-AT' });
        await http
          .put(language)
          .set('Authorization', user.auth)
          .send({ locale: 'de-DE' })
          .expect(422);
        await http
          .put(language)
          .set('Authorization', user.auth)
          .send({ locale: 'en', userId: other.id })
          .expect(422);
        await readLanguage(user.auth).expect(200, { locale: 'de-AT' });
        await readLanguage(other.auth).expect(200, { locale: 'en' });
        const readSettings = async (auth: string) =>
          (await http.get(preferences).set('Authorization', auth).expect(200))
            .body;
        const initial = await readSettings(user.auth);
        expect(initial).toEqual({
          general: true,
          sound: true,
          vibrate: false,
          special: false,
          discount: false,
          payments: true,
          cashback: false,
          updates: false,
          service: false,
          tips: false,
        });
        const muted = Object.fromEntries(
          Object.keys(initial).map((key) => [key, false]),
        );
        const updateSettings = (body: object) =>
          http.put(preferences).set('Authorization', user.auth).send(body);
        await updateSettings(muted).expect(200, muted);
        await updateSettings(muted).expect(200, muted);
        await updateSettings({ ...muted, sound: 'false' }).expect(422);
        await updateSettings({ ...muted, userId: other.id }).expect(422);
        await updateSettings({ general: false }).expect(422);
        expect(await readSettings(user.auth)).toEqual(muted);
        expect(await readSettings(other.auth)).toEqual(initial);
        const locate = async () =>
          (
            await http
              .get(receiptPath + '/tracking')
              .set('Authorization', user.auth)
              .expect(200)
          ).body;
        await sendPoint(loser.auth).expect(404);
        await sendPoint(winner.auth, at(-10)).expect(409);
        await sendPoint().expect(200);
        expect((await locate()).position).toEqual({
          lat: 48.209,
          lng: 16.373,
        });
        await db.exec(
          "UPDATE trip_position SET observed_at=now()-interval '60 seconds'",
        );
        expect(await locate()).not.toHaveProperty('position');
        await app.get(PositionCleanup).purge();
        expect(
          (await db.query('SELECT trip_id FROM trip_position')).rows,
        ).toHaveLength(0);
        await sendPoint().expect(200);
        await http
          .delete(positionPath)
          .set('Authorization', winner.auth)
          .expect(200);
        expect(await locate()).not.toHaveProperty('position');
        await sendPoint().expect(200);
        const reviewPath = receiptPath + '/review';
        const submit = (rating: number, text: string, auth = user.auth) =>
          http
            .put(reviewPath)
            .set('Authorization', auth)
            .send({ rating, text });
        await submit(4, 'Too early').expect(409);
        const oldCode = await create(
          receiptPath + '/delivery-code',
          {},
          user.auth,
        );
        await create(
          '/api/v1/courier/stops/' + stop.id + '/fail',
          { reason: 'no_answer' },
          winner.auth,
        );
        expect((await assigned()).status).toBe('EXCEPTION');
        const pausedTracking = await locate();
        expect(pausedTracking.deliveryPaused).toBe(true);
        await post(receiptPath + '/delivery-code', user.auth, 'during-incident')
          .send({})
          .expect(404);
        await post(delivery, winner.auth, 'paused-delivery')
          .send({ pin: oldCode.pin })
          .expect(409);
        for (const key of [
          'position',
          'destination',
          'eta',
          'deliveryResumedAt',
        ])
          expect(pausedTracking).not.toHaveProperty(key);
        expect(JSON.stringify(pausedTracking)).not.toContain('no_answer');
        expect(
          (await db.query('SELECT trip_id FROM trip_position')).rows,
        ).toHaveLength(0);
        await sendPoint().expect(404);
        const incidents = '/api/v1/admin/delivery/incidents';
        await http.get(incidents).set('Authorization', manager).expect(403);
        const incident = (
          await http.get(incidents).set('Authorization', admin.auth).expect(200)
        ).body[0];
        expect(incident.report.reason).toBe('no_answer');
        await create(
          incidents + '/' + incident.id + '/resume',
          { reason: 'Customer answered' },
          admin.auth,
        );
        const resumed = await locate();
        expect(resumed.deliveryPaused).toBe(false);
        await post(delivery, winner.auth, 'revoked-code')
          .send({ pin: oldCode.pin })
          .expect(403);
        expect(resumed.deliveryResumedAt).toEqual(expect.any(String));
        expect(JSON.stringify(resumed)).not.toContain('Customer answered');
        await sendPoint().expect(200);
        const customerCode = await create(
          receiptPath + '/delivery-code',
          {},
          user.auth,
        );
        const phone =
          winner.id === driver.id ? '+436641000000' : '+436641000001';
        const sms = await http
          .post('/api/v1/courier/auth/otp')
          .send({ phone })
          .expect(200);
        // Keep the two independent six-digit fixtures distinct even on a random collision.
        if (loginCode === customerCode.pin) {
          loginCode = '001234';
          await db.query(
            'UPDATE auth_challenges SET code_digest=$2 WHERE id=$1',
            [sms.body.challengeId, codeHash(sms.body.challengeId, loginCode)],
          );
        }
        {
          await post(delivery, winner.auth, 'sms-is-not-delivery')
            .send({ pin: loginCode })
            .expect(403);
          await http
            .post('/api/v1/courier/auth/otp/confirm')
            .send({
              phone,
              challengeId: sms.body.challengeId,
              otp: customerCode.pin,
            })
            .expect(401);
        }
        await http
          .post('/api/v1/courier/auth/otp/confirm')
          .send({ phone, challengeId: sms.body.challengeId, otp: loginCode })
          .expect(200);
        await post(delivery, winner.auth, 'wrong-proof')
          .send({ qr: packageCode.qr })
          .expect(403);
        await create(delivery, { qr: customerCode.qr }, winner.auth);
        expect(
          (
            await http
              .get(receiptPath)
              .set('Authorization', user.auth)
              .expect(200)
          ).body.status,
        ).toBe('completed');
        const tracking = receiptPath + '/tracking';
        await http.get(tracking).set('Authorization', other.auth).expect(404);
        const timeline = (
          await http.get(tracking).set('Authorization', user.auth).expect(200)
        ).body;
        expect(timeline.history.map((h: { label: string }) => h.label)).toEqual(
          [
            'received',
            'accepted',
            'preparing',
            'delayed',
            'ready',
            'onWay',
            'delivered',
          ],
        );
        expect(timeline.history[3].minutes).toBe(10);
        expect(timeline).not.toHaveProperty('position');
        await sendPoint().expect(404);
        expect(
          (await db.query('SELECT trip_id FROM trip_position')).rows,
        ).toHaveLength(0);
        const inbox = '/api/v1/account/notifications';
        await http.get(inbox).expect(401);
        const notices = (
          await http
            .get(inbox + '?tab=orders')
            .set('Authorization', user.auth)
            .expect(200)
        ).body.filter(
          (n: { reference: string }) => n.reference === stop.reference,
        );
        expect(notices.map((n: { eventKey: string }) => n.eventKey)).toEqual([
          'order-delivered',
          'delivery-resumed',
          'delivery-paused',
          'order-dispatched',
          'order-ready',
          'order-delayed',
          'order-preparing',
          'order-successful',
        ]);
        expect(notices[5].minutes).toBe(10);
        for (const notice of notices.slice(1, 3)) {
          expect(notice.fresh).toBe(true);
          expect(JSON.stringify(notice)).not.toMatch(
            /no_answer|Customer answered|incident_id/,
          );
          await http
            .get(inbox + '/' + notice.id)
            .set('Authorization', other.auth)
            .expect(404);
        }
        const detail = inbox + '/' + notices[0].id;
        await http.get(detail).set('Authorization', other.auth).expect(404);
        await http
          .put(detail + '/read')
          .set('Authorization', other.auth)
          .expect(404);
        expect(
          (await http.get(detail).set('Authorization', user.auth).expect(200))
            .body.fresh,
        ).toBe(true);
        for (let i = 0; i < 2; i++)
          expect(
            (
              await http
                .put(detail + '/read')
                .set('Authorization', user.auth)
                .expect(200)
            ).body.fresh,
          ).toBe(false);
        expect(
          (
            await http
              .get(inbox + '?tab=account')
              .set('Authorization', user.auth)
              .expect(200)
          ).body
            .map((notice: { eventKey: string }) => notice.eventKey)
            .sort(),
        ).toEqual(['account-setup', 'support-reply']);
        const scopedChat = chat + '?reference=' + stop.reference;
        await http.get(scopedChat).set('Authorization', other.auth).expect(404);
        await post(scopedChat, other.auth, 'foreign-chat')
          .field('kind', 'text')
          .field('text', 'test')
          .expect(404);
        await http
          .get(scopedChat)
          .set('Authorization', user.auth)
          .expect(200, []);
        await post(scopedChat, user.auth, 'order-chat')
          .field('kind', 'text')
          .field('text', 'Missing item')
          .expect(200);
        const linked = (
          await http.get(desk).set('Authorization', admin.auth).expect(200)
        ).body.find(
          (r: { reference: string }) => r.reference === stop.reference,
        );
        expect(linked.zoneId).toBeTruthy();
        expect(linked.id).not.toBe(thread.id);
        expect(await caseRow()).toMatchObject({
          supportId: linked.id,
          supportState: 'OPEN',
          zoneId: linked.zoneId,
          delayed: false,
        });
        await operate('claim', 4).expect(200);
        await post(desk + '/' + linked.id + '/reply', admin.auth, 'order-reply')
          .send({ expectedVersion: 1, text: 'Checking your order' })
          .expect(200);
        expect(
          (
            await http
              .get(scopedChat)
              .set('Authorization', user.auth)
              .expect(200)
          ).body.map((m: { text: string }) => m.text),
        ).toEqual(['Missing item', 'Checking your order']);
        expect(
          (await http.get(chat).set('Authorization', user.auth).expect(200))
            .body,
        ).toHaveLength(4);
        expect(
          (
            await http
              .get(inbox + '?tab=account')
              .set('Authorization', user.auth)
              .expect(200)
          ).body[0].supportReference,
        ).toBe(stop.reference);
        await submit(4, 'Foreign', other.auth).expect(404);
        await submit(6, 'Invalid').expect(422);
        await submit(4, '').expect(200);
        await submit(5, ' Edited ').expect(200);
        expect(
          (
            await http
              .get(reviewPath)
              .set('Authorization', user.auth)
              .expect(200)
          ).body,
        ).toEqual({ rating: 5, text: 'Edited' });
        expect(
          (await db.query('SELECT reference FROM order_reviews')).rows,
        ).toHaveLength(1);
        const refundPath =
          '/api/v1/admin/orders/' + stop.reference + '/refunds';
        const total = (await caseRow()).amountMinor;
        const finance = '/api/v1/admin/finance';
        const statement = '/api/v1/business/finance';
        const cash = (
          await db.query<{ day: string; document: string }>(
            "SELECT local_day::text AS day,document FROM cash_events WHERE reference=$1 AND kind='capture'",
            [stop.reference],
          )
        ).rows[0];
        const read = async () =>
          (
            await http
              .get(finance + '?day=' + cash.day)
              .set('Authorization', admin.auth)
              .expect(200)
          ).body;
        const write = (key: string, body: object) =>
          post(finance, admin.auth, key).send(body);
        const findOrder = async () =>
          (await read()).orders.find(
            (x: { reference: string }) => x.reference === stop.reference,
          );
        await http
          .get(finance + '?day=' + cash.day)
          .set('Authorization', manager)
          .expect(403);
        const branch = (await findOrder()).branch_id;
        expect((await findOrder()).due).toBeNull();
        const rate = {
          action: 'rate',
          branch,
          bps: 1250,
          version: 0,
          reason: 'Test contract',
        };
        await write('rate', rate).expect(200);
        await write('duplicate-rate', rate).expect(409);
        await write('next-rate', { ...rate, version: 1, bps: 2000 }).expect(
          200,
        );
        expect(await findOrder()).toMatchObject({
          bps: 1250,
          commission: Math.round(total / 8),
          reconciled: false,
        });
        for (const who of [user, other]) {
          const own = (
            await http.get(statement).set('Authorization', who.auth).expect(200)
          ).body;
          expect(own).not.toHaveProperty('events');
          expect(
            own.orders.some(
              (x: { reference: string }) => x.reference === stop.reference,
            ),
          ).toBe(own.branches.some((x: { id: string }) => x.id === branch));
        }
        const entry = {
          document: cash.document,
          day: cash.day,
          currency: 'EUR',
          amount: total,
          fee: 64,
          revision: 0,
        };
        const upload = (key: string, lines: object[]) =>
          write(key, { action: 'statement', lines, note: 'Test statement' });
        await upload('import', [
          { ...entry, amount: total - 1 },
          { ...entry, document: 'unknown_1' },
        ]).expect(200);
        expect((await read()).exceptions).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              status: 'unknown',
              document: 'unknown_1',
            }),
            expect.objectContaining({
              status: 'mismatch',
              document: cash.document,
            }),
          ]),
        );
        await upload('bad-revision', [entry]).expect(409);
        await upload('correction', [{ ...entry, revision: 1 }]).expect(200);
        expect(await findOrder()).toMatchObject({ reconciled: true });
        const refundBody = {
          amountMinor: 100,
          reason: 'Missing item',
          expectedRefundedMinor: 0,
        };
        const refunds = vi.spyOn(
          Object.getPrototypeOf(new Stripe('sk_test_local').refunds),
          'create',
        );
        if (!sandboxKey)
          refunds
            .mockResolvedValueOnce({
              id: 're_first',
              amount: 100,
              status: 'succeeded',
            })
            .mockResolvedValueOnce({
              id: 're_balance',
              amount: total - 100,
              status: 'succeeded',
            });
        vi.stubEnv('STRIPE_SECRET_KEY', sandboxKey || 'sk_test_local');
        try {
          await post(refundPath, admin.auth, 'excess')
            .send({ ...refundBody, amountMinor: total + 1 })
            .expect(409);
          for (let i = 0; i < 2; i++)
            await post(refundPath, admin.auth, 'partial')
              .send(refundBody)
              .expect(200);
          expect(await caseRow()).toMatchObject({
            payment: 'paid',
            refundedMinor: 100,
          });
          await post(refundPath, admin.auth, 'stale')
            .send(refundBody)
            .expect(409);
          const due = total - 100 - Math.round((total - 100) / 8);
          const settlement = {
            action: 'settle',
            branch,
            currency: 'EUR',
            source: 'stripe_test',
            receipt: 'bank_01',
            amount: due,
            expected: [{ reference: stop.reference, due }],
          };
          await write('unmatched', settlement).expect(409);
          const refundLine = (
            await db.query<{ day: string; document: string }>(
              "SELECT local_day::text AS day,document FROM cash_events WHERE reference=$1 AND kind='refund'",
              [stop.reference],
            )
          ).rows[0];
          await upload('partial-line', [
            { ...entry, ...refundLine, amount: -100, fee: 0 },
          ]).expect(200);
          await write('stale-sum', { ...settlement, amount: due - 1 }).expect(
            409,
          );
          for (let i = 0; i < 2; i++)
            await write('payout', settlement).expect(200);
          await write('payout-again', {
            ...settlement,
            receipt: 'bank_02',
          }).expect(409);
          expect(Number((await findOrder()).due)).toBe(0);
          await post(refundPath, admin.auth, 'remaining')
            .send({
              ...refundBody,
              amountMinor: total - 100,
              expectedRefundedMinor: 100,
            })
            .expect(200);
          expect(await caseRow()).toMatchObject({
            payment: 'refunded',
            refundedMinor: total,
          });
          expect(refunds).toHaveBeenCalledTimes(2);
          expect(Number((await findOrder()).due)).toBe(-due);
          expect((await read()).payouts).toHaveLength(1);
          expect(
            refunds.mock.calls.map(
              ([params]) => (params as Stripe.RefundCreateParams).amount,
            ),
          ).toEqual([100, total - 100]);
        } finally {
          refunds.mockRestore();
          vi.stubEnv('STRIPE_SECRET_KEY', '');
        }
        const fav = '/api/v1/account/favorites';
        await http.get(fav).expect(401);
        await http
          .put(fav + '/unknown')
          .set('Authorization', user.auth)
          .expect(404);
        for (let i = 0; i < 2; i++)
          expect(
            (
              await http
                .put(fav + '/2')
                .set('Authorization', user.auth)
                .expect(200)
            ).body.ids,
          ).toEqual(['2']);
        expect(
          (await http.get(fav).set('Authorization', other.auth).expect(200))
            .body.ids,
        ).toEqual([]);
        expect(
          (
            await http
              .delete(fav + '/2')
              .set('Authorization', user.auth)
              .expect(200)
          ).body.ids,
        ).toEqual([]);
        await http.get(riderChat).set('Authorization', winner.auth).expect(404);
        expect(await assigned()).toBeUndefined();
        expect(
          (await create(winnerLeave, { pin: winnerOut.pin }, winner.auth))
            .status,
        ).toBe('ENDED');
      }
    }
    expect((await check()).canCheckout).toBe(true);
    expect((await check({ lat: 47, lng: 16 })).canCheckout).toBe(false);
    const all = await http
      .get(invitations)
      .set('Authorization', driver.auth)
      .expect(200);
    expect(
      all.body.map((item: { status: string }) => item.status).sort(),
    ).toEqual(['ACTIVE', 'SUSPENDED']);
    await create(markets + 'countries/' + country.id + '/pause', {
      ...gate,
      expectedVersion: 3,
    });
    await create(markets + 'countries/' + country.id + '/activate', {
      ...gate,
      expectedVersion: 4,
    });
    await post(
      shop + '/' + firstShop.id + '/couriers/invitations',
      user.auth,
      'paused',
    )
      .send({ courierId: driver.id, branchIds: [driver.id] })
      .expect(403);
    expect(
      (
        await db.query(
          "SELECT status FROM markets WHERE kind='zones' AND data->>'name'='Center'",
        )
      ).rows[0],
    ).toEqual({ status: 'PAUSED' });
    expect((await check()).status).toBe('AREA_PAUSED');
    const base = markets + 'zones/' + zone.id;
    await http
      .get(base + '/history')
      .set('Authorization', user.auth)
      .expect(403);
    const impact = (
      await http
        .get(base + '/history')
        .set('Authorization', admin.auth)
        .expect(200)
    ).body;
    expect(impact.branches).toBeGreaterThan(0);
    expect(impact.history[0].action).toBe('parent-pause');
    await validateZone(conflict.id).expect(409);
    const draft = {
      cityId: city.id,
      name: 'Updated zone',
      geometry: zone.geometry,
      priority: 3,
      policyId: 'pilot',
      expectedVersion: impact.version,
    };
    await http
      .put(base)
      .set('Authorization', admin.auth)
      .set('Idempotency-Key', 'missing-reason')
      .send(draft)
      .expect(422);
    const changed = await http
      .put(base)
      .set('Authorization', admin.auth)
      .set('Idempotency-Key', 'edit-zone')
      .send({ ...draft, reason: 'Revise priority' })
      .expect(200);
    expect(changed.body.status).toBe('DRAFT');
    expect(await publicCities()).toEqual([]);
    const rollback = {
      ...gate,
      version: 1,
      expectedVersion: changed.body.version,
    };
    const restored = await create(base + '/restore', rollback);
    expect(restored).toMatchObject({
      name: 'Center',
      priority: 1,
      status: 'DRAFT',
      published: false,
      geometry: zone.geometry,
    });
    await post(base + '/restore', admin.auth, 'stale-version')
      .send(rollback)
      .expect(409);
    expect((await check()).canCheckout).toBe(false);
    const activateDraft = async (kind: string, item: { id: string }) => {
      const path = markets + kind + '/' + item.id + '/';
      await create(path + 'validate', { ...gate, expectedVersion: 1 });
      if (kind === 'zones')
        await create(path + 'publish-version', {
          ...gate,
          expectedVersion: 2,
          version: 2,
        });
      await create(path + 'activate', {
        ...gate,
        expectedVersion: kind === 'zones' ? 3 : 2,
      });
    };
    const secondCountry = await create(markets + 'countries', {
      name: 'Germany',
      iso2: 'DE',
      currency: 'EUR',
      locales: ['de'],
      defaultLocale: 'de',
    });
    await activateDraft('countries', secondCountry);
    const box = (x: number, w: number) => ({
      type: 'Polygon',
      coordinates: [
        [
          [x, 50],
          [x + w, 50],
          [x + w, 51],
          [x, 51],
          [x, 50],
        ],
      ],
    });
    for (const [index, parent] of [
      country,
      secondCountry,
      secondCountry,
    ].entries()) {
      const x = 6 + index * 2;
      const place = await create(markets + 'cities', {
        name: 'Test market ' + index,
        countryId: parent.id,
        timezone: 'Europe/Berlin',
        boundary: box(x, 1),
      });
      await activateDraft('cities', place);
      for (const offset of [0, 0.5]) {
        const district = await create(markets + 'zones', {
          name: 'Area ' + offset,
          cityId: place.id,
          geometry: box(x + offset, 0.5),
          priority: offset ? 1 : 0,
          policyId: 'test',
        });
        await activateDraft('zones', district);
        const point = await check({ lat: 50.5, lng: x + offset + 0.25 });
        expect(point).toMatchObject({
          zoneId: district.id,
          city: place.name,
          status: 'CLOSED',
          canCheckout: false,
        });
      }
    }
    expect(await publicCities()).toHaveLength(3);
    await create(markets + 'countries/' + secondCountry.id + '/pause', {
      ...gate,
      expectedVersion: 3,
    });
    expect(await publicCities()).toHaveLength(1);
    expect((await check({ lat: 50.5, lng: 8.25 })).status).toBe('AREA_PAUSED');
    expect((await check({ lat: 50.5, lng: 6.25 })).status).toBe('CLOSED');
    const before = (await db.query('SELECT count(*) FROM markets')).rows;
    expect((await check({ lat: 0, lng: 0 })).status).toBe('OUTSIDE_COVERAGE');
    expect((await db.query('SELECT count(*) FROM markets')).rows).toEqual(
      before,
    );
    const owner = await session('business', 'BUSINESS', 'account');
    await http
      .get('/api/v1/business/account/access')
      .set('Authorization', owner.auth)
      .expect(200, { state: 'REGISTER_RESTAURANT' });
    const memberPath = '/api/v1/courier/restaurants/memberships';
    const fleet = (
      await http.get(memberPath).set('Authorization', driver.auth).expect(200)
    ).body.find((item: { status: string }) => item.status === 'SUSPENDED');
    const leaveFleet = () =>
      post(memberPath + '/' + fleet.id + '/leave', driver.auth, 'leave')
        .send({ expectedVersion: fleet.version })
        .expect(200);
    expect((await leaveFleet()).body.status).toBe('ENDED');
    expect((await leaveFleet()).body.version).toBe(fleet.version + 1);
    const membership = (
      await http.get(roles).set('Authorization', owner.auth).expect(200)
    ).body.memberships[0];
    const revokePath =
      lookupPath + '/' + owner.id + '/roles/' + membership.id + '/revoke';
    const revoke = (auth: string, version: number) =>
      post(revokePath, auth, 'revoke-' + version).send({
        reason: 'Resolved',
        expectedVersion: version,
      });
    await revoke(user.auth, 1).expect(403);
    await revoke(admin.auth, 2).expect(409);
    for (let i = 0; i < 2; i++)
      expect((await revoke(admin.auth, 1).expect(200)).body.status).toBe(
        'REVOKED',
      );
    await http.get(roles).set('Authorization', owner.auth).expect(401);
    expect(
      (
        await db.query(
          "SELECT id FROM access_history WHERE subject_id=$1 AND action='REVOKE'",
          [owner.id],
        )
      ).rows,
    ).toHaveLength(1);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
    await db.close();
  }
}
