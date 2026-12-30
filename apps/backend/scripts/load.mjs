// Local Docker only. Create an isolated database, serve real Nest HTTP, then
// remove only the database created by this invocation.
import 'reflect-metadata';
import pg from 'pg';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { NestFactory } from '@nestjs/core';
import { configureApi } from '../dist/bootstrap.js';

const name = 'yp_race_' + randomBytes(10).toString('hex');
const count = Number(process.env.LOAD_ORDERS || 100);
const parallel = Number(process.env.LOAD_CONCURRENCY || 25);
assert(
  Number.isInteger(parallel) &&
    parallel >= 5 &&
    parallel <= 75 &&
    parallel % 5 === 0,
);
assert(Number.isInteger(count) && count >= 5 && count <= 500);
const local = parseEnv(readFileSync('.env', 'utf8'));
const uri = new URL(local.DATABASE_URL);
assert.equal(uri.host, '127.0.0.1:5432');
assert.equal(uri.username, 'yespiz_app');
assert.equal(uri.search, '');
assert(process.env.POSTGRES_PASSWORD);
const options = {
  host: '127.0.0.1',
  port: 5432,
  user: 'postgres',
  password: process.env.POSTGRES_PASSWORD,
};
const root = new pg.Client({ ...options, database: 'postgres' });
const db = new pg.Client({ ...options, database: name });
const query = (text, values) => db.query(text, values);
const one = async (...args) => (await query(...args)).rows[0];
const id = async (...args) => (await one(...args)).id;
const tokens = new Map();
const cron = randomBytes(32).toString('hex');
uri.pathname = '/' + name;
process.env.DATABASE_URL = uri.href;
Object.assign(process.env, {
  NODE_ENV: 'test',
  YESRIDE_NEON: '0',
  YESRIDE_FCM_KEY: '',
  YESRIDE_APNS_KEY: '',
  YESPIZ_EXTERNAL_WORKER: '0',
  VERCEL: '1',
  VERCEL_ENV: 'preview',
  AUTO_INVITE_FIRST_ADMIN: 'false',
  CRON_SECRET: cron,
  STRIPE_SECRET_KEY: '',
  RESEND_API_KEY: '',
  OTP_SECRET: randomBytes(32).toString('hex'),
});
let app,
  scheduled,
  created = false,
  url;
const post = async (path, key, token, data = { expectedVersion: 1 }) => {
  const start = performance.now();
  const res = await fetch(url + path, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      'Idempotency-Key': key,
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json();
  return { status: res.status, body, ms: performance.now() - start };
};
async function account(n, audience, role) {
  const who = await id(
    "INSERT INTO accounts(name,email,email_verified_at) VALUES('Local',$1,now()) RETURNING id",
    ['test' + n + '@example.invalid'],
  );
  const token = randomBytes(32).toString('hex');
  await query(
    "INSERT INTO memberships(user_id,role,scope_type) VALUES($1,$2,'account')",
    [who, role],
  );
  await query(
    "INSERT INTO sessions(token_hash,user_id,audience,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    [createHash('sha256').update(token).digest(), who, audience],
  );
  return { who, token };
}
let buyer,
  zone,
  branches = [];
async function seed() {
  buyer = await account(0, 'account', 'CUSTOMER');
  const market = (kind, parent, data) =>
    id(
      "INSERT INTO markets(kind,parent_id,data,status,published) VALUES($1,$2,$3,'ACTIVE',true) RETURNING id",
      [kind, parent, data],
    );
  const country = await market('countries', null, {
    iso2: 'AT',
    currency: 'EUR',
  });
  const city = await market('cities', country, {
    name: 'Wien',
    timezone: 'Europe/Vienna',
  });
  zone = await market('zones', city, { name: 'Load' });
  await query(
    "INSERT INTO catalog_drafts(id,ordinal,kind,source,rules) VALUES('pizza',1,'pizza','{}','[]')",
  );
  await query(
    "INSERT INTO catalog_releases(revision,items,recipes,published_by,reason,city_id) VALUES(1,$1,'{}',$2,'fixture',$3)",
    [
      JSON.stringify([
        {
          id: 'pizza',
          key: 'margherita',
          name: 'Pizza',
          available: true,
          price: 1200,
          ratingCount: 0,
          starCounts: [0, 0, 0, 0, 0],
        },
      ]),
      buyer.who,
      city,
    ],
  );
  for (let i = 1; i <= 5; i++) {
    const owner = await account(i, 'business', 'BUSINESS');
    const restaurant = await id(
      "INSERT INTO restaurants(owner_id,city_id,data,status) VALUES($1,$2,jsonb_build_object('name','Load kitchen'),'APPROVED') RETURNING id",
      [owner.who, city],
    );
    const branch = await id(
      'INSERT INTO branches(restaurant_id,data,zone_ids,schedule,prep_minutes,business_paused) VALUES($1,$2,$3,$4,20,false) RETURNING id',
      [
        restaurant,
        { name: 'Kitchen ' + i, ovens: [{ capacity: count + 10 }] },
        [zone],
        {
          weekly: Array(7).fill([{ start: '00:00', end: '24:00' }]),
          exceptions: {},
        },
      ],
    );
    tokens.set(branch, owner.token);
    branches.push(branch);
    await query(
      "INSERT INTO branch_inventory(branch_id,product_id,revision,available,remaining,updated_by) VALUES($1,'pizza',1,true,10000,$2)",
      [branch, owner.who],
    );
    await query(
      `WITH riders AS (
  INSERT INTO accounts(name,phone,phone_verified_at) SELECT 'Rider','+4367'||$1::text||lpad(n::text,6,'0'),now() FROM generate_series(1,$2::integer) n RETURNING id
  ), grants AS (INSERT INTO memberships(user_id,role,scope_type) SELECT id,'RIDER','account' FROM riders),
  fleet AS (INSERT INTO fleets(restaurant_id,user_id,branch_ids,status) SELECT $3,id,ARRAY[$4::uuid],'ACTIVE' FROM riders RETURNING id,user_id)
  INSERT INTO courier_shifts(fleet_id,user_id,branch_id,starts_at,ends_at,transfer_minutes,capacity,status,checked_in)
  SELECT id,user_id,$4,now()-interval '1 hour',now()+interval '8 hours',5,10,'ACTIVE',now() FROM fleet`,
      [i, count + 10, restaurant, branch],
    );
  }
}
async function order(ref, initial = true) {
  const match = randomUUID(),
    quote = randomUUID();
  await query(
    `INSERT INTO checkout_matches(id,user_id,payload,revision,subtotal,expires_at,zone_id) VALUES($1,$2,$3,1,1200,now()-interval '1 minute',$4)`,
    [match, buyer.who, { items: { pizza: 1 }, configuredItems: [] }, zone],
  );
  await query(
    "INSERT INTO match_stock(match_id,product_id,quantity) VALUES($1,'pizza',1)",
    [match],
  );
  await query(
    'INSERT INTO checkout_quotes(id,match_id,snapshot,consumed_at) VALUES($1,$2,$3,now())',
    [
      quote,
      match,
      {
        items: { pizza: 1 },
        configuredItems: [],
        promisedAt: new Date(),
        total: 1200,
        currency: 'EUR',
      },
    ],
  );
  await query(
    "INSERT INTO orders(reference,quote_id,user_id,state,payment,simulated,next_dispatch) VALUES($1,$2,$3,'matching','paid',true,now())",
    [ref, quote, buyer.who],
  );
  // Exercise the same ledger trigger as a successful simulated checkout.
  await query(
    "INSERT INTO payment_attempts(reference,request_key,provider,amount,currency,status) VALUES($1,$1,'simulation',1200,'EUR','pending')",
    [ref],
  );
  await query(
    "UPDATE payment_attempts SET status='paid',finished_at=clock_timestamp() WHERE reference=$1",
    [ref],
  );
  if (initial) {
    await query(
      "UPDATE orders SET next_dispatch=now()+interval '60 seconds' WHERE reference=$1",
      [ref],
    );
    await query(
      'INSERT INTO kitchen_offers(reference,branch_id,round) SELECT $1,id,1 FROM branches',
      [ref],
    );
  }
}
async function offers(ref) {
  const rows = (
    await query(
      "SELECT id,branch_id FROM kitchen_offers WHERE reference=$1 AND status='OPEN'",
      [ref],
    )
  ).rows;
  assert.equal(rows.length, 5);
  return rows.map(
    ({ id, branch_id }) =>
      () =>
        post('/business/offers/' + id + '/accept', id, tokens.get(branch_id)),
  );
}
try {
  await root.connect();
  await root.query('CREATE DATABASE ' + name + ' TEMPLATE template0');
  created = true;
  await db.connect();
  await query(
    'GRANT CREATE,USAGE ON SCHEMA public TO yespiz_migrate; GRANT USAGE ON SCHEMA public TO yespiz_app; ALTER DEFAULT PRIVILEGES FOR ROLE yespiz_migrate IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO yespiz_app; ALTER DEFAULT PRIVILEGES FOR ROLE yespiz_migrate IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO yespiz_app',
  );
  const direct = new URL(local.MIGRATION_DATABASE_URL);
  assert.equal(direct.host, uri.host);
  assert.equal(direct.username, 'yespiz_migrate');
  assert.equal(direct.search, '');
  direct.pathname = uri.pathname;
  const buildEnv = {
    ...process.env,
    MIGRATION_DATABASE_URL: direct.href,
    VERCEL_ENV: 'production',
    WEB_ORIGINS: 'https://test.invalid',
    RESEND_API_KEY: 'test',
    RESEND_FROM: 'test@example.invalid',
    STRIPE_SECRET_KEY: 'test',
    STRIPE_WEBHOOK_SECRET: 'test',
    TWILIO_ACCOUNT_SID: 'test',
    TWILIO_API_KEY_SID: 'test',
    TWILIO_API_KEY_SECRET: 'test',
    TWILIO_FROM: 'test',
    GOOGLE_CLIENT_ID: 'test',
    APPLE_SERVICE_ID: 'test',
    YESRIDE_FCM_KEY:'test', YESRIDE_FCM_EMAIL:'test@example.invalid', YESRIDE_FCM_PROJECT:'test', YESRIDE_DELIVERY_CENTS:'100',
  };
  for (let n = 0; n < 2; n++)
    execFileSync(process.execPath, ['scripts/deploy.mjs'], { env: buildEnv });
  const migrations = (
    await one('SELECT count(*)::int AS n FROM schema_migrations')
  ).n;
  assert(migrations >= 59);
  const drafts = await one(
    'SELECT count(*)::int AS products,count(*) FILTER(WHERE approved_price IS NOT NULL OR enabled)::int AS published FROM catalog_drafts',
  );
  assert.equal(
    drafts.products,
    JSON.parse(readFileSync('scripts/menu-drafts.json', 'utf8')).length,
  );
  assert.equal(drafts.published, 0);
  const { inviteFirst } = await import('../dist/features/identity/first-admin.js');
  const { Database: InviteDB } = await import('../dist/database.js');
  const mailDB = new InviteDB();
  let invites = 0;
  try {
    await Promise.all(
      Array.from({ length: 5 }, () =>
        inviteFirst(
          mailDB,
          'owner@example.invalid',
          'https://admin.example.invalid',
          async () => {
            invites++;
          },
          true,
        ),
      ),
    );
    assert.equal(invites, 1);
  } finally {
    await mailDB.onModuleDestroy();
  }
  await seed();
  const { AppModule, ObserveInstrument, observeEnabled } =
    await import('../dist/app.module.js');
  app = configureApi(
    await NestFactory.create(AppModule, {
      rawBody: true,
      ...(observeEnabled ? {instrument: ObserveInstrument} : {}),
      logger: ['error'],
    }),
  );
  await app.listen(0, '127.0.0.1');
  url = (await app.getUrl()) + '/api/v1';
  const worker = (key) =>
    fetch(url + '/internal/dispatch', {
      headers: { authorization: 'Bearer ' + key },
      signal: AbortSignal.timeout(90000),
    });
  assert.equal((await worker('invalid')).status, 401);
  if (new Date().getSeconds() >= 55) await sleep(5500);
  await order('barrier', false);
  scheduled = worker(cron)
    .then(async (r) => ({ status: r.status, ...(await r.json()) }))
    .catch(() => ({ status: 0 }));
  for (let i = 0; i < 100; i++) {
    if (
      (
        await one(
          "SELECT count(*)::int AS n FROM kitchen_offers WHERE reference='barrier'",
        )
      ).n === 5
    )
      break;
    await sleep(50);
  }
  const calls = await offers('barrier');
  assert.equal((await (await worker(cron)).json()).duplicate, true);
  await query('BEGIN');
  await query(
    "SELECT reference FROM orders WHERE reference='barrier' FOR UPDATE",
  );
  const race = Promise.all(calls.map((run) => run()));
  let blocked = 0;
  try {
    for (let i = 0; i < 100; i++) {
      blocked = (
        await root.query(
          "SELECT count(DISTINCT pid)::int n FROM pg_stat_activity WHERE datname=$1 AND usename='yespiz_app' AND wait_event_type='Lock' AND query LIKE 'SELECT reference FROM orders WHERE reference=%'",
          [name],
        )
      ).rows[0].n;
      if (blocked === 5) break;
      await sleep(40);
    }
  } finally {
    await query('COMMIT');
  }
  const first = await race;
  assert.equal(blocked, 5);
  assert.deepEqual(
    first.map((r) => r.status).sort(),
    [200, 409, 409, 409, 409],
  );
  assert.equal(
    (await calls[first.findIndex((r) => r.status === 200)]()).status,
    200,
  );
  console.log(
    'Verified five blocked PostgreSQL sessions, one winner, four conflicts and replay',
  );
  const latencies = [];
  let elapsed = 0;
  for (let offset = 0; offset < count; offset += parallel / 5) {
    const group = [];
    for (let i = offset; i < Math.min(offset + parallel / 5, count); i++) {
      const ref = 'batch-' + i;
      await order(ref);
      group.push(await offers(ref));
    }
    const start = performance.now();
    const batch = await Promise.all(
      group.map((row) => Promise.all(row.map((run) => run()))),
    );
    elapsed += performance.now() - start;
    for (const results of batch) {
      assert.deepEqual(
        results.map((r) => r.status).sort(),
        [200, 409, 409, 409, 409],
      );
      latencies.push(...results.map((r) => r.ms));
    }
  }
  const audit = await one(`SELECT
 (SELECT count(*)::int FROM orders WHERE state='confirmed') AS orders,
 (SELECT count(*)::int FROM kitchen_offers WHERE status='ACCEPTED') AS winners,
 (SELECT count(*)::int FROM kitchen_offers WHERE status='CLOSED') AS closed,
 (SELECT sum(units)::int FROM oven_queue) AS ovens,
 (SELECT sum(10000-remaining)::int FROM branch_inventory) AS inventory,
 (SELECT count(DISTINCT courier_shift_id)::int FROM checkout_matches) AS couriers,
 (SELECT count(*)::int FROM account_notices WHERE event_key='order-successful') AS notifications`);
  for (const [key, value] of Object.entries(audit))
    assert.equal(value, (count + 1) * (key === 'closed' ? 4 : 1), key);
  await order('cancel');
  const cancel = await offers('cancel');
  const cancelled = await Promise.all([
    post('/orders/cancel/cancel', 'stop', buyer.token, { reason: 'wait' }),
    ...cancel.map((run) => run()),
  ]);
  assert.equal(cancelled.filter((x) => x.status === 200).length, 1);
  assert.equal(cancelled.filter((x) => x.status === 409).length, 5);
  const state = await one(
    "SELECT state,payment,(SELECT count(*)::int FROM oven_queue WHERE reference='cancel') AS units FROM orders WHERE reference='cancel'",
  );
  assert.deepEqual(
    state,
    cancelled[0].status === 200
      ? { state: 'cancelled', payment: 'refunded', units: 0 }
      : { state: 'confirmed', payment: 'paid', units: 1 },
  );
  const cash = await one(`SELECT sum(amount)::int AS net,
      count(*) FILTER(WHERE kind='refund')::int AS refunds
    FROM cash_events WHERE reference='cancel' AND currency='EUR'`);
  assert.deepEqual(
    cash,
    state.state === 'cancelled'
      ? { net: 0, refunds: 1 }
      : { net: 1200, refunds: 0 },
  );
  await order('expired');
  await query(
    "UPDATE kitchen_offers SET expires_at=now()-interval '1 second' WHERE reference='expired'",
  );
  const late = await Promise.all((await offers('expired')).map((run) => run()));
  assert(late.every((r) => r.status === 409));
  await query(
    "UPDATE orders SET next_dispatch=now() WHERE reference='expired'",
  );
  // Multiple independent worker pools must not fan out duplicate offers.
  const { Database } = await import('../dist/database.js');
  const { KitchenOffers } = await import('../dist/features/fulfillment/kitchen-offers.js');
  const { PositionCleanup } = await import('../dist/features/delivery/position-cleanup.js');
  const pools = Array.from({ length: 3 }, () => new Database());
  try {
    for (let i = 0; i < 12; i++) await order('dispatch-' + i, false);
    await Promise.all(
      pools.map((pool) =>
        new KitchenOffers(pool, new PositionCleanup(pool)).tick(),
      ),
    );
    const jobs = await query(
      "SELECT reference,count(*)::int AS n,count(DISTINCT branch_id)::int AS distinct_branches FROM kitchen_offers WHERE reference LIKE 'dispatch-%' GROUP BY reference",
    );
    assert.equal(jobs.rows.length, 12);
    for (const row of jobs.rows) {
      assert.equal(row.n, 5);
      assert.equal(row.distinct_branches, 5);
    }
  } finally {
    await Promise.all(pools.map((pool) => pool.onModuleDestroy()));
  }
  const limits = {};
  for (const resource of ['oven', 'stock', 'courier']) {
    const branch = branches[['oven', 'stock', 'courier'].indexOf(resource)];
    const prior = await one(
      'SELECT coalesce(sum(units),0)::int AS used FROM oven_queue WHERE branch_id=$1',
      [branch],
    );
    if (resource === 'oven')
      await query(
        "UPDATE branches SET data=jsonb_set(data,'{ovens,0,capacity}',to_jsonb($2::int)) WHERE id=$1",
        [branch, prior.used + 1],
      );
    if (resource === 'stock')
      await query(
        'UPDATE branch_inventory SET remaining=1 WHERE branch_id=$1',
        [branch],
      );
    if (resource === 'courier')
      await query(
        `UPDATE courier_shifts SET status='ENDED' WHERE id IN (
    SELECT s.id FROM courier_shifts s WHERE branch_id=$1 AND NOT EXISTS(SELECT FROM checkout_matches m WHERE m.courier_shift_id=s.id)
    ORDER BY s.id OFFSET 1)`,
        [branch],
      );
    const group = (
      await query(
        'SELECT id FROM kitchen_offers WHERE branch_id=$1 AND reference=ANY($2) ORDER BY reference',
        [
          branch,
          Array.from(
            { length: 4 },
            (_, i) =>
              'dispatch-' +
              (i + 4 * ['oven', 'stock', 'courier'].indexOf(resource)),
          ),
        ],
      )
    ).rows;
    const results = await Promise.all(
      group.map(({ id }) =>
        post('/business/offers/' + id + '/accept', id, tokens.get(branch)),
      ),
    );
    assert.deepEqual(
      results.map((r) => r.status).sort(),
      [200, 409, 409, 409],
      resource,
    );
    limits[resource] = { attempts: 4, accepted: 1, conflicts: 3 };
  }
  console.log(
    'Batch and cancellation checks passed. Waiting for the minute worker.',
  );
  const result = await scheduled;
  assert.equal(result.status, 200);
  assert.equal(result.passes, 6);
  assert.equal(
    (await one("SELECT state FROM orders WHERE reference='expired'")).state,
    'waiting',
  );
  latencies.sort((a, b) => a - b);
  const percentile = (p) =>
    Math.round(latencies[Math.ceil(latencies.length * p) - 1]);
  const report = {
    utc: new Date(),
    postgres: (await one('SHOW server_version')).server_version,
    blocked,
    orders: count,
    concurrency: Math.min(count * 5, parallel),
    requests: latencies.length,
    success: count,
    conflicts: count * 4,
    unexpected: 0,
    requestWindowSeconds: +(elapsed / 1000).toFixed(2),
    rps: +((latencies.length * 1000) / elapsed).toFixed(1),
    latencyMs: {
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
      max: percentile(1),
    },
    auditIncludingBarrier: audit,
    cancelRace: state,
    cancelCash: cash,
    lateAcceptancesRejected: late.length,
    cron: result,
  };
  report.productionBuildSimulation = {
    migrations,
    runs: 2,
    drafts,
    simulatedInvitations: invites,
  };
  report.lastSlot = limits;
  report.parallelDispatch = { workers: 3, orders: 12, uniqueOffers: 60 };
  mkdirSync('.temp', { recursive: true });
  writeFileSync('.temp/load.json', JSON.stringify(report, null, 2) + '\n');
  mkdirSync('../../output/pilot', { recursive: true });
  writeFileSync(
    `../../output/pilot/load-${count}-${parallel}.json`,
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report));
} finally {
  // An early assertion failure must not tear down the pool mid-dispatch.
  await scheduled;
  await app?.close();
  await db.end();
  if (created && /^yp_race_[a-f0-9]{20}$/.test(name))
    await root.query('DROP DATABASE ' + name);
  await root.end();
}
