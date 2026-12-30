// One or three local restaurants. All user actions use Nest HTTP.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { NestFactory } from '@nestjs/core';
import { configureApi } from '../dist/bootstrap.js';
import { digestToken } from '../dist/access.js';
import { migrate } from '../dist/migrations.js';

const name = 'yp_pilot_' + randomBytes(10).toString('hex');
const multi = process.argv.includes('--multi');
const url = new URL(parseEnv(readFileSync('.env', 'utf8')).DATABASE_URL);
assert.equal(url.host, '127.0.0.1:5432');
assert.equal(url.username, 'yespiz_app');
assert.equal(url.search, '');
assert(process.env.POSTGRES_PASSWORD);
const options = {
  host: '127.0.0.1',
  port: 5432,
  user: 'postgres',
  password: process.env.POSTGRES_PASSWORD,
  connectionTimeoutMillis: 5000,
};
const root = new pg.Client({ ...options, database: 'postgres' });
const db = new pg.Client({ ...options, database: name });
url.pathname = '/' + name;
Object.assign(process.env, {
  DATABASE_URL: url.href,
  NODE_ENV: 'test',
  VERCEL: '1',
  VERCEL_ENV: 'preview',
  AUTO_INVITE_FIRST_ADMIN: 'false',
  STRIPE_SECRET_KEY: '',
  MAPBOX_MATRIX_TOKEN: '',
  RESEND_API_KEY: '',
  OTP_SECRET: randomBytes(32).toString('hex'),
});
let app,
  base,
  created = false;
const report = {
  createdAt: new Date(),
  payments: 'simulation',
  requests: 0,
  steps: [],
};
function checked(step, details = {}) {
  report.steps.push({ step, ...details });
  console.log(step, details);
}
const sql = (text, ...args) => db.query(text, args);
const one = async (...args) => (await sql(...args)).rows[0];
const id = async (...args) => (await one(...args)).id;
async function account(label, audience, role, phone = null) {
  const user = await id(
    'INSERT INTO accounts(name,email,email_verified_at,phone,phone_verified_at) VALUES($1,$2,now(),$3,CASE WHEN $3::text IS NULL THEN NULL ELSE now() END) RETURNING id',
    label,
    label + '@example.invalid',
    phone,
  );
  await sql(
    'INSERT INTO memberships(user_id,role,scope_type) VALUES($1,$2,$3)',
    user,
    role,
    role === 'ADMIN' ? 'platform' : 'account',
  );
  const token = randomBytes(32).toString('base64url');
  await sql(
    "INSERT INTO sessions(token_hash,user_id,audience,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    digestToken(token),
    user,
    audience,
  );
  async function request(
    path,
    data,
    status = 200,
    key = randomUUID(),
    method = data === undefined ? 'GET' : 'POST',
  ) {
    report.requests++;
    const response = await fetch(base + '/' + path, {
      method,
      headers: {
        authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Idempotency-Key': key,
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
    });
    const body = await response.json();
    if (status !== null)
      assert.equal(
        response.status,
        status,
        label +
          ' ' +
          method +
          ' ' +
          path +
          ' ' +
          response.status +
          ' ' +
          (body.message ?? ''),
      );
    return status === null ? { status: response.status, body } : body;
  }
  return { label, user, request, token };
}
async function run() {
  const admin = await account('admin', 'admin', 'ADMIN');
  const market = (kind, parent, data) =>
    id(
      "INSERT INTO markets(kind,parent_id,data,status,published) VALUES($1,$2,$3,'ACTIVE',true) RETURNING id",
      kind,
      parent,
      data,
    );
  const country = await market('countries', null, {
    name: 'Austria',
    iso2: 'AT',
    currency: 'EUR',
  });
  const city = await market('cities', country, {
    name: 'Wien',
    timezone: 'Europe/Vienna',
  });
  const zone = await market('zones', city, {
    name: 'Central',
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
  async function shop(index) {
    const owner = await account('kitchen' + index, 'business', 'BUSINESS');
    const restaurant = await id(
      "INSERT INTO restaurants(owner_id,city_id,data,status) VALUES($1,$2,$3,'APPROVED') RETURNING id",
      owner.user,
      city,
      { name: 'Pilot Kitchen ' + index },
    );
    const branch = await id(
      'INSERT INTO branches(restaurant_id,data,zone_ids,schedule,prep_minutes,business_paused) VALUES($1,$2,$3,$4,15,false) RETURNING id',
      restaurant,
      {
        name: 'Wien ' + index,
        point: { lat: 48.2, lng: 16.36 + index / 1000 },
        line: 'Pilot ' + index,
        ovens: [{ capacity: 3 }],
      },
      [zone],
      {
        weekly: Array(7).fill([{ start: '00:00', end: '24:00' }]),
        exceptions: {},
      },
    );
    return { restaurant, owner, branch };
  }
  await sql(
    "INSERT INTO catalog_drafts(id,ordinal,kind,source,rules) VALUES('2',1,'pizza','{}','[]')",
  );
  const item = {
    id: '2',
    key: 'margherita',
    name: 'Margherita',
    price: 1700,
    ingredients: ['mozzarella'],
    allergens: ['milk'],
    crossContact: 'Test',
    available: true,
    ratingCount: 0,
    starCounts: [0, 0, 0, 0, 0],
  };
  await sql(
    "INSERT INTO catalog_releases(revision,items,recipes,published_by,reason,city_id) VALUES(1,$1,$2,$3,'pilot',$4)",
    JSON.stringify([item]),
    {
      2: [{ key: 'mozzarella', max: 2, remove: true, less: true, cents: 100 }],
    },
    admin.user,
    city,
  );
  const shops = [],
    riders = [];
  for (let i = 1; i <= (multi ? 3 : 1); i++) {
    const store = await shop(i);
    const { restaurant, owner, branch } = store;
    shops.push(store);
    await sql(
      "INSERT INTO branch_inventory(branch_id,product_id,revision,available,remaining,updated_by) VALUES($1,'2',1,true,8,$2)",
      branch,
      owner.user,
    );
    await sql(
      "INSERT INTO ingredient_stock(branch_id,ingredient,half_portions,updated_by) VALUES($1,'mozzarella',20,$2)",
      branch,
      owner.user,
    );
    for (let n = i * 2 - 1; n <= i * 2; n++) {
      const r = await account(
        'rider' + n,
        'courier',
        'RIDER',
        '+43664000000' + n,
      );
      await sql(
        'INSERT INTO rider_profiles(user_id, details) VALUES($1,$2)',
        r.user,
        { name: r.label, vehicleType: 'bike' },
      );
      const fleet = await id(
        "INSERT INTO fleets(restaurant_id,user_id,branch_ids,status) VALUES($1,$2,$3,'ACTIVE') RETURNING id",
        restaurant,
        r.user,
        [branch],
      );
      r.shift = await id(
        "INSERT INTO courier_shifts(fleet_id,user_id,branch_id,starts_at,ends_at,transfer_minutes,capacity,status,checked_in) VALUES($1,$2,$3,now()-interval '10 minutes',now()+interval '5 hours',5,5,'ACTIVE',now()) RETURNING id",
        fleet,
        r.user,
        branch,
      );
      r.branch = branch;
      riders.push(r);
    }
  }
  const { owner, branch } = shops[0];
  const clients = [];
  for (let n = 1; n <= (multi ? 12 : 6); n++) {
    const c = await account('buyer' + n, 'account', 'CUSTOMER');
    const address = await c.request('account/addresses', {
      name: 'Home',
      line: 'Street ' + n,
      point: { lat: 48.2 + n / 1000, lng: 16.37 },
    });
    c.addressId = address.id;
    clients.push(c);
  }
  checked('seed', {
    restaurants: shops.length,
    branches: shops.length,
    couriers: riders.length,
    customers: clients.length,
  });
  const match = 'checkout/match-requests',
    kitchen = 'business/orders',
    trips = 'courier/trips';
  const reserve = async (c, qty = 1, special = false) => {
    const body = {
      addressId: c.addressId,
      items: special ? {} : { 2: qty },
      configuredItems: special
        ? [
            {
              id: '2',
              quantity: qty,
              toppings: ['mozzarella'],
              removed: [],
              changes: { mozzarella: 1 },
            },
          ]
        : [],
    };
    const result = await c.request(match, body);
    return { c, body, result, total: (special ? 1800 : 1700) * qty };
  };
  async function place({ c, body, result, total }, decline = false) {
    assert.equal(result.status, 'reserved', JSON.stringify(result));
    const quote = await c.request('checkout/quotes', {
      ...body,
      matchRequestId: result.matchRequestId,
      paymentMethod: 'card',
    });
    assert.equal(quote.total, total);
    const { reference } = await c.request('orders', { quoteId: quote.quoteId });
    const key = randomUUID();
    const pay = () =>
      c.request('orders/' + reference + '/payments', { decline }, 200, key);
    const [first, retry] = await Promise.all([pay(), pay()]);
    assert.deepEqual(first, retry);
    assert.equal(first.status, decline ? 'failed' : 'paid');
    return { c, reference, total };
  }
  async function prepare(jobs) {
    const offers = await owner.request('business/offers');
    assert.equal(offers.length, jobs.length);
    await Promise.all(
      offers.map((o) =>
        owner.request('business/offers/' + o.id + '/accept', {
          expectedVersion: o.version,
        }),
      ),
    );
    const queue = await owner.request(kitchen);
    assert.equal(queue.length, jobs.length);
    await Promise.all(
      jobs.map(async (job) => {
        const ticket = queue.find((t) => t.reference === job.reference);
        assert(ticket);
        const route = kitchen + '/' + job.reference;
        await owner.request(
          route + '/ready',
          { expectedVersion: ticket.version },
          409,
        );
        const started = await owner.request(route + '/start', {
          expectedVersion: ticket.version,
        });
        const quantities = started.lines.map((l) => l.quantity);
        const ready = await owner.request(route + '/ready', {
          expectedVersion: started.version,
          packedQuantities: quantities,
          packageCount: Math.min(2, quantities[0]),
        });
        assert.equal(ready.status, 'ready');
      }),
    );
  }
  async function deliver(job, r, trip) {
    const owner = shops.find((s) => s.branch === r.branch).owner;
    const stop = trip.stops[0];
    assert.equal(stop.reference, job.reference);
    assert.equal(stop.address, undefined);
    const other = riders.find((x) => x !== r);
    for (const packageId of stop.packageIds) {
      const code = await owner.request(
        kitchen + '/' + job.reference + '/pickup-code',
        { packageId },
      );
      const path = 'courier/packages/' + packageId + '/pickup';
      await other.request(path, { pin: code.pin }, 409);
      await (job.confirm ?? r.request)(path, { pin: code.pin });
    }
    const [picked] = await r.request(trips);
    assert.equal(picked.status, 'PICKED_UP');
    assert.equal(picked.stops[0].address, 'Street ' + job.c.label.slice(5));
    const path = 'orders/' + job.reference;
    await clients.find((c) => c !== job.c).request(path, undefined, 404);
    let code = await job.c.request(path + '/delivery-code', {});
    const endpoint = 'courier/stops/' + stop.id + '/deliver';
    if (stop.packageIds.length === 2) {
      const location = trips + '/' + trip.id + '/position';
      const point = { lat: 48.2, lng: 16.365 };
      await r.request(
        location,
        { ...point, accuracy: 10, observedAt: new Date().toISOString() },
        200,
        randomUUID(),
        'PUT',
      );
      const tracking = () => job.c.request(path + '/tracking');
      assert.deepEqual((await tracking()).position, point);
      await r.request('courier/stops/' + stop.id + '/fail', {
        reason: 'no_answer',
      });
      const paused = await tracking();
      assert(paused.deliveryPaused);
      assert.equal(paused.position, undefined);
      const [incident] = await admin.request('admin/delivery/incidents');
      assert.equal(incident.reference, job.reference);
      await admin.request(
        'admin/delivery/incidents/' + incident.id + '/resume',
        { reason: 'Recipient available' },
      );
      const resumed = await tracking();
      assert(!resumed.deliveryPaused && resumed.deliveryResumedAt);
      assert.equal(resumed.position, undefined);
      await r.request(endpoint, { qr: code.qr }, 403);
      code = await job.c.request(path + '/delivery-code', {});
      checked(
        'no answer, location cleared, support resumed and old QR rejected',
      );
    }
    await r.request(
      endpoint,
      { pin: code.pin === '123456' ? '654321' : '123456' },
      403,
    );
    await (job.confirm ?? r.request)(endpoint, { pin: code.pin });
    await r.request(endpoint, { pin: code.pin }, 409);
    assert.equal((await job.c.request(path)).status, 'completed');
    assert(!(await r.request(trips)).some((t) => t.id === trip.id));
    return {
      customer: job.c.label,
      rider: r.label,
      packages: stop.packageIds.length,
      cents: job.total,
    };
  }
  const race = async (jobs) => {
    const feeds = await Promise.all(riders.map((r) => r.request(trips)));
    const selected = jobs.map((job) => {
      const idx = feeds.findIndex((feed) =>
        feed.some((t) => t.stops[0].reference === job.reference),
      );
      assert(idx >= 0, 'No rider offered ' + job.c.label);
      return {
        job,
        r: riders[idx],
        trip: feeds[idx].find((t) => t.stops[0].reference === job.reference),
      };
    });
    assert.equal(new Set(selected.map((x) => x.r)).size, jobs.length);
    await Promise.all(
      selected.map(({ trip, r }) =>
        r.request(trips + '/' + trip.id + '/accept', { offerId: trip.offerId }),
      ),
    );
    return selected;
  };
  if (multi) {
    const { multiPilot } = await import('./multi-pilot.mjs');
    return multiPilot({
      clients,
      riders,
      shops,
      admin,
      reserve,
      place,
      deliver,
      checked,
      sql,
      one,
      restart,
      report,
      server: () => base,
    });
  }
  const first = await Promise.all(clients.map((c) => reserve(c)));
  const accepted = first.filter((x) => x.result.status === 'reserved');
  const retry = first.filter((x) => x.result.status !== 'reserved');
  assert.equal(accepted.length, 2, JSON.stringify(first.map((x) => x.result)));
  assert(retry.every((x) => x.result.reason === 'NO_COURIER'));
  checked('simultaneous reservations', {
    reserved: accepted.length,
    noCourier: retry.length,
  });
  const jobs = await Promise.all(accepted.map((x) => place(x)));
  const third = await reserve(retry[0].c);
  assert.equal(third.result.reason, 'NO_COURIER', JSON.stringify(third.result));
  checked('two paid orders awaiting kitchen response protect both riders');
  await prepare(jobs);
  // Fast-forward a single promise without expiring either live dispatch offer.
  const late = await one(
    `UPDATE checkout_matches m SET promised_at=now()-interval '1 minute'
 FROM checkout_quotes q JOIN orders o ON o.quote_id=q.id
 WHERE q.match_id=m.id AND o.reference=$1 RETURNING m.courier_shift_id`,
    jobs[0].reference,
  );
  const desk = await admin.request('admin/delivery/dispatch-alerts');
  const alert = desk.find((x) => x.reference === jobs[0].reference);
  assert.equal(
    alert?.eligibleCouriers,
    1,
    'Late trip must not steal a courier from another confirmed order',
  );
  const reserved = riders.find((r) => r.shift === late.courier_shift_id);
  const busy = riders.find((r) => r !== reserved);
  const [overdue] = await reserved.request(trips);
  assert.equal(overdue.id, alert.id);
  assert(!(await busy.request(trips)).some((t) => t.id === overdue.id));
  await busy.request(
    trips + '/' + overdue.id + '/accept',
    { offerId: overdue.offerId },
    409,
  );
  checked('overdue dispatch with another live commitment', {
    eligible: alert.eligibleCouriers,
    conflict: 409,
  });
  const assigned = await race(jobs);
  assert.equal((await reserve(retry[0].c)).result.reason, 'NO_COURIER');
  const delivered = await Promise.all(
    assigned.map(({ job, r, trip }) => deliver(job, r, trip)),
  );
  checked('both riders busy, delivery and release', {
    delivered: [...delivered],
  });
  const second = await Promise.all([
    reserve(retry[0].c, 2, true),
    reserve(retry[1].c),
  ]);
  const next = await Promise.all(second.map((x) => place(x)));
  assert.equal((await reserve(retry[2].c)).result.reason, 'NO_CAPACITY');
  checked('three pizzas awaiting kitchen response protect oven capacity');
  await prepare(next);
  const wave = await race(next);
  delivered.push(
    ...(await Promise.all(
      wave.map(({ job, r, trip }) => deliver(job, r, trip)),
    )),
  );
  checked('second wave and multi-package order', {
    delivered: delivered.slice(2),
  });
  const a = retry[2].c,
    b = retry[3].c;
  const failed = await place(await reserve(a), true);
  assert.equal(
    (await a.request('orders/' + failed.reference)).status,
    'cancelled',
  );
  const cancelled = await place(await reserve(b));
  const preview = async (qty) =>
    (
      await a.request('resources/locations/serviceability', {
        point: { lat: 48.2, lng: 16.37 },
        basket: { items: { 2: qty }, configuredItems: [] },
      })
    ).status;
  assert.equal(await preview(2), 'AVAILABLE');
  assert.equal(await preview(3), 'BASKET_UNAVAILABLE');
  // One plain and one extra-cheese pizza need all six remaining half portions.
  const combo = {
    items: { 2: 1 },
    configuredItems: [
      {
        id: '2',
        quantity: 1,
        toppings: ['mozzarella'],
        removed: [],
        changes: { mozzarella: 1 },
      },
    ],
  };
  const comboStatus = async () =>
    (
      await a.request('resources/locations/serviceability', {
        point: { lat: 48.2, lng: 16.37 },
        basket: combo,
      })
    ).status;
  assert.equal(await comboStatus(), 'BASKET_UNAVAILABLE');
  const [rejected] = await owner.request('business/offers');
  await owner.request('business/offers/' + rejected.id + '/decline', {
    expectedVersion: rejected.version,
    reason: 'Oven maintenance',
  });
  assert.equal(await preview(3), 'AVAILABLE');
  assert.equal(await comboStatus(), 'AVAILABLE');
  assert.equal(
    (
      await b.request('orders/' + cancelled.reference + '/cancel', {
        reason: 'wait',
      })
    ).paymentStatus,
    'refunded',
  );
  checked('declined payment and refunded cancellation', {
    failed: 1,
    refunded: 1,
  });
  for (const c of [a, b]) {
    const job = await place(await reserve(c));
    await prepare([job]);
    const feeds = await Promise.all(riders.map((r) => r.request(trips)));
    assert(feeds.every((f) => f.length === 1));
    const trip = feeds[0][0];
    const replies = await Promise.all(
      riders.map((r) =>
        r.request(
          trips + '/' + trip.id + '/accept',
          { offerId: trip.offerId },
          null,
        ),
      ),
    );
    assert.deepEqual(replies.map((x) => x.status).sort(), [200, 409]);
    const rider = riders[replies.findIndex((x) => x.status === 200)];
    delivered.push(await deliver(job, rider, trip));
  }
  checked('two couriers competing for the same trip', {
    races: 2,
    singleWinners: 2,
    delivered: delivered.slice(4),
  });
  const last = await Promise.all(clients.map((c) => reserve(c)));
  const won = last.filter((x) => x.result.status === 'reserved');
  assert.equal(won.length, 1);
  assert(
    last.every((x) => x === won[0] || x.result.reason === 'BASKET_UNAVAILABLE'),
  );
  const timedOut = await place(won[0]);
  const lateBuyer = last.find((x) => x !== won[0]).c;
  const competing = await reserve(lateBuyer);
  assert.equal(
    competing.result.reason,
    'BASKET_UNAVAILABLE',
    'Last pizza already paid for and awaiting the only kitchen',
  );
  const [expired] = await owner.request('business/offers');
  await sql(
    "UPDATE kitchen_offers SET expires_at=now()-interval '1 second' WHERE id=$1",
    expired.id,
  );
  await owner.request(
    'business/offers/' + expired.id + '/accept',
    { expectedVersion: expired.version },
    409,
  );
  const released = await reserve(lateBuyer);
  assert.equal(released.result.status, 'reserved');
  assert.equal(
    (
      await timedOut.c.request('orders/' + timedOut.reference + '/cancel', {
        reason: 'wait',
      })
    ).paymentStatus,
    'refunded',
  );
  checked(
    'last pizza protected during kitchen response window and released on expiry',
    { refunded: 1 },
  );
  const final = await place(released);
  await prepare([final]);
  const [assignment] = await race([final]);
  delivered.push(await deliver(final, assignment.r, assignment.trip));
  assert.equal((await reserve(a)).result.reason, 'BASKET_UNAVAILABLE');
  checked('last pizza', {
    reserved: 1,
    blocked: 5,
    delivered: delivered.slice(6),
  });
  const balance = await owner.request('business/finance');
  const cents = delivered.reduce((s, j) => s + j.cents, 0);
  assert.equal(balance.orders.length, delivered.length);
  assert.equal(
    balance.orders.reduce(
      (s, o) => s + Number(o.captured) - Number(o.refunded),
      0,
    ),
    cents,
  );
  assert(balance.orders.every((o) => o.reconciled));
  const stock = await one(
    'SELECT remaining FROM branch_inventory WHERE branch_id=$1',
    branch,
  );
  assert.equal(stock.remaining, 0);
  const cheese = await one(
    'SELECT half_portions FROM ingredient_stock WHERE branch_id=$1',
    branch,
  );
  assert.equal(cheese.half_portions, 0);
  assert.equal((await owner.request(kitchen)).length, 0);
  for (const r of riders) assert.equal((await r.request(trips)).length, 0);
  assert.equal(
    (await admin.request('admin/delivery/dispatch-alerts')).length,
    0,
  );
  assert.equal((await admin.request('admin/delivery/incidents')).length, 0);
  const ledger = await one(
    "SELECT sum(amount)::int AS net FROM cash_events WHERE source='simulation'",
  );
  assert.equal(ledger.net, cents);
  const states = (
    await sql(
      'SELECT state,payment,count(*)::int AS count FROM orders GROUP BY state,payment ORDER BY state,payment',
    )
  ).rows;
  assert.equal(cents, 13800);
  assert.deepEqual(states, [
    { state: 'cancelled', payment: 'failed', count: 1 },
    { state: 'cancelled', payment: 'refunded', count: 2 },
    { state: 'delivered', payment: 'paid', count: 7 },
  ]);
  const pending = await one(`SELECT
    (SELECT count(*)::int FROM kitchen_offers WHERE status='OPEN') AS offers,
    (SELECT count(*)::int FROM oven_queue WHERE released_at IS NULL AND (expires_at IS NULL OR expires_at>now())) AS ovens,
    (SELECT count(*)::int FROM trips WHERE status<>'DELIVERED') AS trips,
    (SELECT count(*)::int FROM trip_position) AS positions`);
  assert.deepEqual(pending, { offers: 0, ovens: 0, trips: 0, positions: 0 });
  assert.equal(new Set(delivered.map((x) => x.customer)).size, clients.length);
  checked('ledger and queue', {
    states,
    netCents: cents,
    remaining: stock.remaining,
    remainingCheese: cheese.half_portions,
    pending,
  });
}
async function restart() {
  if (app) await app.close();
  const { AppModule } = await import('../dist/app.module.js');
  app = configureApi(
    await NestFactory.create(AppModule, {
      logger: ['error'],
      abortOnError: false,
    }),
  );
  await app.listen(0, '127.0.0.1');
  base = (await app.getUrl()) + '/api/v1';
}
try {
  await root.connect();
  await root.query('CREATE DATABASE ' + name + ' TEMPLATE template0');
  created = true;
  await db.connect();
  report.postgres = (await one('SHOW server_version')).server_version;
  await migrate(
    { query: (q, values) => db.query(q, values), script: (q) => db.query(q) },
    'migrations',
  );
  await db.query(
    'GRANT USAGE ON SCHEMA public TO yespiz_app; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO yespiz_app; REVOKE INSERT,UPDATE,DELETE ON schema_migrations FROM yespiz_app; GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO yespiz_app',
  );
  await restart();
  await run();
} finally {
  await app?.close();
  await db.end();
  if (created && /^yp_pilot_[a-f0-9]{20}$/.test(name))
    await root.query('DROP DATABASE ' + name);
  await root.end();
}
mkdirSync('../../output/pilot', { recursive: true });
writeFileSync(
  multi ? '../../output/pilot/multi.json' : '../../output/pilot/result.json',
  JSON.stringify(report, null, 2) + '\n',
);
console.log(
  'PASS',
  report.requests,
  'HTTP requests. Temporary database removed.',
);
