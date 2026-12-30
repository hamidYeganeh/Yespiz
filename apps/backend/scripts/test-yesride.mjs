import { createWorker } from '../dist/features/fulfillment/worker.js';
import { Finance } from '../dist/features/payments/finance.js';
import { Orders } from '../dist/features/commerce/orders.js';
import { Cases } from '../dist/features/management/cases.js';
import { Experience } from '../dist/features/management/experience.js';
import { Insights } from '../dist/features/management/insights.js';
import { RideOperations } from '../dist/features/courier/ride-operations.js';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { migrate } from '../src/migrations.ts';
import { RideDesk } from '../dist/features/courier/ride-desk.js';
import { CourierController } from '../dist/features/delivery/courier.js';
import { Trips } from '../dist/features/delivery/trips.js';
import { RideEvents } from '../dist/features/courier/ride-events.js';
import { digestToken } from '../dist/access.js';
import assert from 'node:assert/strict';
const db = new PGlite(),
  tx = { transaction: (cb) => db.transaction(cb) },
  ride = new RideDesk(tx),
  events = new RideEvents(tx);
const req = (token, path, body = {}, key = crypto.randomUUID()) => ({
  get: (n) =>
    n === 'authorization'
      ? 'Bearer ' + token
      : n === 'Idempotency-Key'
        ? key
        : null,
  path,
  method: 'POST',
  body,
});
const make = async (n, admin = false) => {
  const t = crypto.randomUUID();
  const {
    rows: [a],
  } = await db.query(
    "INSERT INTO accounts(phone,phone_verified_at,name) VALUES($1,now(),'QA') RETURNING id",
    ['+4312345678' + n],
  );
  await db.query(
    'INSERT INTO memberships(user_id,role,scope_type) VALUES($1,$2,$3)',
    [a.id, admin ? 'ADMIN' : 'RIDER', admin ? 'platform' : 'account'],
  );
  await db.query(
    "INSERT INTO sessions(token_hash,user_id,audience,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
    [digestToken(t), a.id, admin ? 'admin' : 'courier'],
  );
  return { id: a.id, request: (p, b, k) => req(t, p, b, k) };
};
try {
  console.log(
    'Migrations applied',
    (
      await migrate(
        { query: (q, a) => db.query(q, a), script: (q) => db.exec(q) },
        resolve(import.meta.dirname, '../migrations'),
      )
    ).length,
  );
  const a = await make(1),
    b = await make(2),
    admin = await make(3, true);
  const dashboard = () => ride.dashboard(a.request('dashboard'));
  const pay = (cents) => a.request('payouts', { cents });
  const act = (data) => ride.resolve(admin.request('admin/yesride', data));
  assert.equal((await dashboard()).wallet.total, 0);
  await events.register(
    a.request('device', { platform: 'ios', token: '1'.repeat(64) }),
  );
  await act({
    action: 'bonus',
    userId: a.id,
    cents: 1000,
    description: 'Test bonus',
  });
  assert.equal((await dashboard()).wallet.total, 1000);
  assert.equal((await ride.dashboard(b.request('dashboard'))).wallet.total, 0);
  const first = pay(700);
  const payout = await ride.withdraw(first);
  assert.deepEqual(await ride.withdraw(first), payout);
  await act({ action: 'forward', id: payout.id });
  await assert.rejects(act({ action: 'forward', id: payout.id }));
  assert.ok((await dashboard()).payouts[0].forwardedAt);
  await act({
    action: 'remind',
    userId: a.id,
    description: 'Branch settlement',
    dueAt: new Date(Date.now() - 60000).toISOString(),
  });
  assert.equal((await dashboard()).reminder.overdue, true);
  await act({ action: 'clear-reminder', userId: a.id });
  assert.equal((await dashboard()).reminder, null);
  await assert.rejects(ride.withdraw(pay(400)));
  assert.equal((await dashboard()).wallet.available, 300);
  await assert.rejects(
    ride.resolve(
      b.request('admin/yesride', {
        action: 'settle',
        status: 'paid',
        id: payout.id,
        receipt: 'ABC1',
      }),
    ),
  );
  await act({
    action: 'settle',
    status: 'paid',
    id: payout.id,
    receipt: 'ABC1',
  });
  await assert.rejects(
    act({ action: 'settle', status: 'paid', id: payout.id, receipt: 'ABC2' }),
  );
  assert.equal((await dashboard()).wallet.total, 300);
  const other = await ride.withdraw(pay(300));
  await act({
    action: 'settle',
    status: 'rejected',
    id: other.id,
    receipt: 'Rejected test',
  });
  assert.equal((await dashboard()).wallet.available, 300);
  const ticket = await ride.ticket(
    a.request('tickets', { subject: 'Payment', body: 'Test ticket' }),
  );
  await act({ action: 'reply', id: ticket.id, reply: 'Reply test' });
  const info = await dashboard();
  assert.equal(info.tickets[0].reply, 'Reply test');
  await ride.read(a.request('read', { ids: info.notices.map((i) => i.id) }));
  assert.equal((await dashboard()).notices.filter((m) => m.fresh).length, 0);
  await events.remove(a.request('device'));
  const account = new CourierController(tx, {});
  const proof = {
    previous: '+43123456782',
    next: '+431234567800',
    oldProof: 'A'.repeat(43),
    newProof: 'B'.repeat(43),
  };
  await db.query(
    "INSERT INTO courier_proofs VALUES($1,$2,now()+interval '1 minute'),($3,$4,now()+interval '1 minute')",
    [
      digestToken(proof.oldProof),
      proof.previous,
      digestToken(proof.newProof),
      proof.next,
    ],
  );
  await assert.rejects(
    account.changePhone(
      b.request('change-phone', { ...proof, newProof: 'X'.repeat(43) }),
    ),
  );
  await account.changePhone(b.request('change-phone', proof));
  await assert.rejects(ride.dashboard(b.request('dashboard')));

  const trips = new Trips(tx);
  assert.deepEqual(await trips.list(a.request('trips')), []);
  process.env.YESRIDE_DELIVERY_CENTS = '490';
  async function one(q, args = []) {
    return (await db.query(q + ' RETURNING id', args)).rows[0].id;
  }
  const market = await one(
    "INSERT INTO markets(kind,data)VALUES('countries','{}')",
  );
  const restaurant = await one(
    'INSERT INTO restaurants(city_id,data)VALUES($1,\'{"name":"Test kitchen"}\')',
    [market],
  );
  const branch = await one(
    'INSERT INTO branches(restaurant_id,data,travel_minutes)VALUES($1,\'{"name":"Branch","point":{"lng":16.3,"lat":48.2}}\',5)',
    [restaurant],
  );
  const fleet = await one(
    "INSERT INTO fleets(user_id,restaurant_id,branch_ids,status)VALUES($1,$2,ARRAY[$3::uuid],'ACTIVE')",
    [a.id, restaurant, branch],
  );
  const shiftId = await one(
    "INSERT INTO courier_shifts(user_id,fleet_id,branch_id,starts_at,ends_at,transfer_minutes,capacity,status)VALUES($1,$2,$3,now(),now()+interval '2 hours',5,5,'ACTIVE')",
    [a.id, fleet, branch],
  );
  for (const i of [1, 2]) {
    const match = await one(
      "INSERT INTO checkout_matches(id,user_id,branch_id,payload,revision,subtotal,promised_at,expires_at,destination)VALUES(gen_random_uuid(),$1,$2,'{}',1,500,now()+interval '45 minutes',now(),'{\"lng\":16.32,\"lat\":48.22}')",
      [b.id, branch],
    );
    const quote = await one(
      'INSERT INTO checkout_quotes(id,match_id,snapshot)VALUES(gen_random_uuid(),$1,\'{"destination":"Private test stop"}\')',
      [match],
    );
    const ref = 'QA' + i;
    await db.query(
      "INSERT INTO orders(reference,quote_id,user_id,branch_id,payment,state)VALUES($1,$2,$3,$4,'paid','ready')",
      [ref, quote, b.id, branch],
    );
    await db.query(
      "INSERT INTO oven_queue(branch_id,reference,units,starts_at,ends_at)VALUES($1,$2,1,now(),now()+interval '1 minute')",
      [branch, ref],
    );
    await db.query(
      "INSERT INTO trips(reference,offer_until)VALUES($1,now()+interval '90 seconds')",
      [ref],
    );
  }
  await db.query(
    'UPDATE checkout_quotes SET snapshot=snapshot||\'{"total":1234,"paymentMethod":"Cash","items":{"2":2},"configuredItems":[{"id":"2","name":"Margherita","quantity":1}]}\'::jsonb WHERE id=(SELECT quote_id FROM orders WHERE reference=\'QA2\')',
  );
  await db.query("UPDATE orders SET payment='cash_due' WHERE reference='QA2'");
  const list = () => trips.list(a.request('trips'));
  const offers = await list();
  assert.equal(offers.length, 2);
  const board = () => trips.board(admin.request('admin/delivery/board'));
  await assert.rejects(trips.board(a.request('admin/delivery/board')));
  assert.equal((await board()).offers[0].couriers[0].id, shiftId);
  const invite = {
    ...admin.request('admin/delivery/dispatch/' + offers[0].id, {
      offerId: offers[0].offerId,
      shiftId,
    }),
    params: { id: offers[0].id },
  };
  await trips.dispatch(invite);
  await trips.dispatch(invite);
  assert.ok((await list()).find((t) => t.id === offers[0].id).priorityUntil);
  assert.equal(
    (await board()).offers.find((t) => t.id === offers[0].id).priorityShift,
    shiftId,
  );
  console.log('PASS privileged dispatch, timed priority and idempotency');
  await assert.rejects(
    trips.pair(
      a.request('courier/routes', {
        offers: [offers[0].offerId, offers[0].offerId],
      }),
    ),
  );
  assert.equal(offers[0].stops[0].address, undefined);
  assert.equal(offers[1].pairWith.length, 1);
  await trips.pair(
    a.request('courier/routes', { offers: offers.map((t) => t.offerId) }),
  );
  assert.equal((await list())[0].status, 'ACCEPTED');
  const release = (id) =>
    trips.release({
      ...a.request('courier/trips/' + id + '/release', { reason: 'delay' }),
      params: { id },
    });
  // Exercise the alternate dispatch branch inside a savepoint-like test rollback.
  const snapshot = await db.dumpDataDir();
  const isolated = new PGlite({ loadDataDir: snapshot });
  try {
    const testTrips = new Trips({
      transaction: (cb) => isolated.transaction(cb),
    });
    const id = offers[0].id;
    const free = {
      ...a.request('courier/trips/' + id + '/release', { reason: 'delay' }),
      params: { id },
    };
    await testTrips.release(free);
    await testTrips.release(free);
    assert.equal((await testTrips.list(a.request('trips'))).length, 1);
    assert.equal(
      (await isolated.query('SELECT status FROM trips WHERE id=$1', [id]))
        .rows[0].status,
      'OFFERED',
    );
    assert.equal(
      (
        await isolated.query(
          'SELECT count(*)::int AS n FROM trip_declines WHERE trip_id=$1',
          [id],
        )
      ).rows[0].n,
      1,
    );
    console.log('PASS release before pickup, pair preserved, idempotent retry');
  } finally {
    await isolated.close();
  }
  for (const action of ['pickup', 'deliver']) {
    for (const t of await list()) {
      const pin = '937241',
        pkg = t.stops[0].packageIds[0],
        id = action === 'pickup' ? pkg : t.stops[0].id;
      if (action === 'deliver') {
        assert.equal(t.stops[0].address, 'Private test stop');
        if (t.slot === 1) {
          const before = (await dashboard()).wallet.total;
          const report = {
            ...a.request('/courier/stops/' + id + '/fail', {
              reason: 'customer_did_not_pay',
            }),
            params: { id },
          };
          await trips.handoff(report);
          await trips.handoff(report);
          const [issue] = await trips.incidents(
            admin.request('admin/delivery/incidents'),
          );
          assert.equal(issue.report.reason, 'customer_did_not_pay');
          assert.equal((await dashboard()).wallet.total, before);
          assert.equal(
            (await list()).filter((t) => t.status === 'PICKED_UP').length,
            1,
          );
          await trips.resume({
            ...admin.request(
              '/admin/delivery/incidents/' + issue.id + '/resume',
              { reason: 'Verified payment' },
            ),
            params: { id: issue.id },
          });
          console.log(
            'PASS payment dispute pauses only one stop, no duplicate debit',
          );
        }
        const msg = Object.assign(
          a.request('/courier/orders/' + t.stops[0].reference + '/chat'),
          { params: { reference: t.stops[0].reference } },
        );
        const thread = await ride.messages(msg);
        await ride.message({
          ...msg,
          body: { text: 'Hello', context: thread.context },
        });
        assert.equal((await ride.messages(msg)).messages.length, 1);
      }
      await db.query(
        "INSERT INTO trip_codes(trip_id,action,pin_hash,qr_hash,expires_at,package_id)VALUES($1,$2,$3,$4,now()+interval '1 minute',$5)",
        [
          t.id,
          action,
          digestToken(t.id + action + pin),
          digestToken('test'),
          action === 'pickup' ? pkg : null,
        ],
      );
      const hand = Object.assign(a.request('/' + id + '/' + action, { pin }), {
        params: { id },
      });
      if (action === 'pickup' && t.slot === 1) {
        const report = {
          ...a.request('courier/shifts/' + shiftId + '/safety', {
            reason: 'accident',
            note: 'Bicycle',
          }),
          params: { id: shiftId },
        };
        await trips.safety(report);
        await trips.safety(report);
        const [pause] = (await board()).pauses;
        assert.equal(pause.orders.length, 2);
        assert.equal((await list()).filter((t) => t.safetyPaused).length, 2);
        await assert.rejects(trips.handoff(hand));
        await trips.resolveSafety({
          ...admin.request('admin/delivery/safety/' + pause.id + '/resolve', {
            resolution: 'Confirmed safe with courier',
          }),
          params: { id: pause.id },
        });
        assert.equal((await board()).pauses.length, 0);
        console.log(
          'PASS accident blocks the complete batch until dispatcher resolution',
        );
      }
      if (action === 'deliver') {
        if (t.cashDue) {
          await assert.rejects(trips.handoff(hand));
          await assert.rejects(
            trips.handoff({ ...hand, body: { pin, cashCents: 1 } }),
          );
          hand.body.cashCents = t.cashDue;
          hand.body.tipCents = 125;
        } else
          await assert.rejects(
            trips.handoff({ ...hand, body: { pin, cashCents: 1234 } }),
          );
      }
      await trips.handoff(hand);
      if (action === 'pickup') await assert.rejects(release(t.id));
      await trips.handoff(hand);
    }
  }
  assert.equal((await list()).length, 0);
  assert.equal((await dashboard()).history.length, 2);
  assert.equal((await dashboard()).wallet.total, 1280);
  const ops = new RideOperations(tx);
  const event = a.request('courier/journey', {
    session: crypto.randomUUID(),
    seq: 1,
    page: 'Home',
    action: 'view',
  });
  await ops.journey(event);
  await ops.journey(event);
  assert.throws(() =>
    ops.journey({ ...event, body: { ...event.body, pin: '123456' } }),
  );
  await assert.rejects(
    ops.exportLog({ ...a.request('admin/yesride/journeys'), query: {} }),
  );
  assert.equal(
    (
      await ops.exportLog({
        ...admin.request('admin/yesride/journeys'),
        query: {},
      })
    ).length,
    1,
  );
  const worker = createWorker(tx);
  await db.query("UPDATE ride_journeys SET logged_at=now()-interval '31 days'");
  await worker.tasks.retention();
  assert.equal((await db.query('SELECT id FROM ride_journeys')).rows.length, 0);
  await worker.tasks.positions();
  await worker.tasks.dispatch();
  assert.ok(
    (await db.query('SELECT heartbeat_at FROM dispatch_worker')).rows[0]
      .heartbeat_at,
  );
  console.log('PASS worker retention, position cleanup and dispatch heartbeat');
  const [cash] = (await dashboard()).cash;
  assert.equal(cash.cents, 1234);
  assert.equal(cash.tip, 125);
  const merchant = await make(9);
  await db.query(
    "INSERT INTO memberships(user_id,role,scope_type) VALUES($1,'BUSINESS','account')",
    [merchant.id],
  );
  await db.query(
    "UPDATE accounts SET email='owner@example.invalid',email_verified_at=now() WHERE id=$1",
    [merchant.id],
  );
  await db.query("UPDATE sessions SET audience='business' WHERE user_id=$1", [
    merchant.id,
  ]);
  await db.query(
    "UPDATE restaurants SET owner_id=$1,status='APPROVED' WHERE id=$2",
    [merchant.id, restaurant],
  );
  const receive = {
    ...merchant.request('business/ride-cash/' + cash.id + '/receive', {
      cents: 1234,
    }),
    params: { id: cash.id },
  };
  await assert.rejects(ops.receive(receive));
  const give = {
    ...a.request('courier/cash/' + cash.id + '/handover'),
    params: { id: cash.id },
  };
  const cashReport = async () =>
    (await new Finance(tx).own(merchant.request('business/finance'))).cash[0];
  assert.equal((await cashReport()).outstanding, '1234');
  await ops.handover(give);
  await ops.handover(give);
  await assert.rejects(ops.receive({ ...receive, body: { cents: 1235 } }));
  await ops.receive(receive);
  await ops.receive(receive);
  assert.ok((await dashboard()).cash[0].receivedAt);
  assert.equal((await cashReport()).outstanding, '0');
  assert.equal((await cashReport()).received, '1234');
  assert.equal((await dashboard()).wallet.total, 1280);
  console.log(
    'PASS cash due, tip separation, two-party settlement, analytics privacy and duplicate events',
  );
  const cases = new Cases(tx),
    insights = new Insights(tx),
    cms = new Experience(tx);
  const scopeRequest = (person, path, query = {}) => ({
    ...person.request(path),
    query,
  });
  const data = await insights.overview(
    scopeRequest(merchant, 'business/insights'),
  );
  assert.equal(data.venues[0].delivered, 2);
  assert.equal(data.venues[0].net, '1234');
  assert.equal(data.csat, null);
  assert.equal(data.products[0].units, 3);
  assert.equal(data.products[0].orders, 1);
  assert.equal(data.audience, null);
  assert.equal(data.customers.length, 0);
  assert.equal(data.couriers[0].delivered, 2);
  const all = await insights.overview(scopeRequest(admin, 'admin/insights'));
  assert.equal(all.customers.length, 1);
  await assert.rejects(
    insights.overview(scopeRequest(merchant, 'admin/insights')),
  );
  const article = {
    slot: 'home',
    locale: 'en',
    version: 0,
    headline: 'Welcome',
    message: 'Try the new crust',
    action: 'draft',
  };
  const live = () => cms.live({ query: { slot: 'home', locale: 'en' } });
  await assert.rejects(cms.write(merchant.request('admin/content', article)));
  await cms.write(admin.request('admin/content', article));
  assert.equal((await live()).item, null);
  await cms.write(
    admin.request('admin/content', {
      ...article,
      version: 1,
      action: 'publish',
    }),
  );
  await assert.rejects(
    cms.write(admin.request('admin/content', { ...article, version: 1 })),
  );
  assert.equal((await live()).item.headline, article.headline);
  await cms.write(
    admin.request('admin/content', {
      ...article,
      version: 2,
      action: 'withdraw',
    }),
  );
  assert.equal((await live()).item, null);
  const issue = await cases.open(
    merchant.request('business/cases', {
      kind: 'quality',
      branchId: branch,
      title: 'Check seal',
      note: 'Sample',
      priority: 'urgent',
      hours: 1,
    }),
  );
  const move = (action, version) =>
    cases.update({
      ...merchant.request('business/cases/' + issue.id, {
        action,
        version,
        note: 'Action taken',
      }),
      params: { id: issue.id },
    });
  await assert.rejects(move('resolve', 1));
  await move('claim', 1);
  await assert.rejects(move('claim', 1));
  await move('resolve', 2);
  assert.equal(
    (await cases.list(merchant.request('business/cases')))[0].history.length,
    3,
  );
  const survey = merchant.request('account/satisfaction', {
    category: 'speed',
    stars: 2,
    note: 'Slow',
  });
  await cms.satisfaction(survey);
  await cms.satisfaction(survey);
  assert.equal((await cases.list(admin.request('admin/cases'))).length, 2);
  assert.equal(
    (await cases.list(merchant.request('business/cases'))).length,
    1,
  );
  console.log(
    'PASS branch KPIs, private CRM, task transitions, stale version, survey follow-up and publishing',
  );
  const stats = await insights.overview(scopeRequest(admin, 'admin/insights'));
  assert.equal(stats.csat.samples, 1);
  assert.equal(stats.csat.positive, 0);
  assert.equal(stats.audience.repeat, 1);
  const customerToken = crypto.randomUUID();
  await db.query(
    "UPDATE accounts SET email='buyer@example.invalid',email_verified_at=now() WHERE id=$1",
    [b.id],
  );
  await db.query(
    "INSERT INTO sessions(token_hash,user_id,audience,expires_at) VALUES($1,$2,'account',now()+interval '1 hour')",
    [digestToken(customerToken), b.id],
  );
  const review = {
    ...req(customerToken, 'orders/QA2/review', {
      rating: 2,
      courierRating: 1,
      text: 'Check this order',
    }),
    params: { reference: 'QA2' },
  };
  const ordersApi = new Orders(tx);
  await ordersApi.writeReview(review);
  await ordersApi.writeReview(review);
  assert.equal((await cases.list(admin.request('admin/cases'))).length, 4);
  const kitchenCases = await cases.list(merchant.request('business/cases'));
  assert.equal(kitchenCases.length, 2);
  assert.equal(
    kitchenCases.find((c) => c.title === 'Low food rating').history[0].by,
    'Customer',
  );
  assert.ok(kitchenCases.every((c) => c.title !== 'Low courier rating'));
  console.log(
    'PASS low ratings, duplicate suppression, case routing, repeat purchase and satisfaction',
  );
  const deposit = a.request('deposits', { cents: 100, method: 'branch' });
  const request = await ride.deposit(deposit);
  assert.deepEqual(await ride.deposit(deposit), request);
  await assert.rejects(ride.deposit(a.request('deposits', { cents: 100 })));
  assert.equal((await dashboard()).wallet.total, 1280);
  const settle = {
    action: 'reconcile',
    id: request.id,
    status: 'paid',
    receipt: 'Verified-001',
  };
  await assert.rejects(ride.resolve(a.request('admin/yesride', settle)));
  await act(settle);
  await assert.rejects(act(settle));
  assert.equal((await dashboard()).wallet.total, 1380);
  const phone = proof.next,
    verificationToken = 'Z'.repeat(43),
    password = 'TestCode1234';
  await db.query(
    "INSERT INTO courier_proofs VALUES($1,$2,now()+interval '1 minute')",
    [digestToken(verificationToken), phone],
  );
  const login = (body) =>
    account.login(req(null, 'sign-in', { phone, ...body }));
  await login({ verificationToken, newPassword: password });
  await assert.rejects(login({ verificationToken, newPassword: password }));
  await assert.rejects(login({ password: 'Incorrect1' }));
  assert.equal((await login({ password })).accountId, b.id);
  for (let i = 0; i < 6; i++)
    await assert.rejects(
      login({ password: 'BadPass12' }),
      (e) => e.getStatus() === 401,
    );
  await assert.rejects(login({ password }), (e) => e.getStatus() === 429);
  const retry = await ride.deposit(
    a.request('deposits', { cents: 500, method: 'bank' }),
  );
  await act({
    action: 'reconcile',
    id: retry.id,
    status: 'rejected',
    receipt: 'No matching transfer',
  });
  assert.equal((await dashboard()).wallet.total, 1380);
  console.log(
    'PASS deposit approval/rejection, OTP-restricted password setup and login limits',
  );
  const finished = (await dashboard()).history[0];
  await ride.review(
    a.request('reviews', { tripId: finished.id, stars: 5, note: 'Smooth' }),
  );
  assert.equal(
    (await dashboard()).history.find((h) => h.id === finished.id).stars,
    5,
  );
  await assert.rejects(
    ride.messages(
      Object.assign(
        a.request('/courier/orders/' + finished.reference + '/chat'),
        { params: { reference: finished.reference } },
      ),
    ),
  );
  console.log(
    'PASS route pairing, destination visibility, messages, separate PIN, pay exactly once per stop',
  );

  console.log(
    'PASS transactions, authorization, duplicate withdrawal, rejection, tickets, notices, push registry',
  );
} catch (e) {
  console.error(
    e.message,
    e.position,
    e.query?.slice(0, 200),
    e.stack?.split('\n').slice(-4),
  );
  process.exitCode = 1;
}
await db.close();
