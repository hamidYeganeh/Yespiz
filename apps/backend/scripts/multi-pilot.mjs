import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

// A private loopback proxy cuts the socket at a specific point in the request.
// Use the actual customer transport with a synthetic browser cookie.
async function interruptions(
  { clients, server, report, checked, one, restart },
  runShift,
) {
  const c = clients[0],
    faults = [],
    observed = [];
  const prefix = '/' + randomUUID() + '/';
  let forwarded = 0;
  const proxy = createServer(async (req, res) => {
    try {
      if (!req.url.startsWith(prefix)) return res.destroy();
      const path = req.url.slice(prefix.length);
      const fault = faults.shift();
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      observed.push({ path, key: req.headers['idempotency-key'], fault });
      if (fault === 'offline') return res.destroy();
      const headers = { 'content-type': 'application/json' };
      if (path.startsWith('courier/'))
        headers.authorization = req.headers.authorization;
      else if (req.headers['x-yespiz-session'] === 'cookie')
        Object.assign(headers, {
          'x-yespiz-session': 'cookie',
          cookie: 'yespiz_session=' + c.token,
        });
      else return res.destroy();
      if (req.headers['idempotency-key'])
        headers['idempotency-key'] = req.headers['idempotency-key'];
      report.requests++;
      forwarded++;
      const response = await fetch(server() + '/' + path, {
        method: req.method,
        headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
        signal: AbortSignal.timeout(10000),
      });
      const bytes = Buffer.from(await response.arrayBuffer());
      if (response.ok && fault === 'lost') return res.destroy();
      res.writeHead(response.status, {
        'Content-Type': 'application/json',
        'Content-Length': bytes.length,
      });
      if (response.ok && fault === 'partial') {
        res.write(bytes.subarray(0, Math.floor(bytes.length / 2)));
        await delay(80);
        return res.destroy();
      }
      res.end(bytes);
    } catch (e) {
      console.error(e.message);
      res.destroy();
    }
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  try {
    process.env.NEXT_PUBLIC_YESPIZ_API_URL =
      'http://127.0.0.1:' + proxy.address().port + prefix;
    const { api } = await import('../../application/src/features/auth/actions.ts');
    const basket = {
      addressId: c.addressId,
      items: { 2: 1 },
      configuredItems: [],
    };
    const key = randomUUID();
    faults.push('offline');
    const hold = await api('checkout/match-requests', basket, 'POST', key);
    assert.equal(hold.status, 'reserved');
    assert.equal(forwarded, 1);
    assert.deepEqual(
      observed.map((o) => o.key),
      [key, key],
    );
    faults.push('lost');
    const quote = await api(
      'checkout/quotes',
      { ...basket, matchRequestId: hold.matchRequestId, paymentMethod: 'card' },
      'POST',
      hold.matchRequestId,
    );
    assert.equal(
      (
        await one(
          'SELECT count(*)::int n FROM checkout_quotes WHERE match_id=$1',
          hold.matchRequestId,
        )
      ).n,
      1,
    );
    faults.push('lost');
    const job = await api(
      'orders',
      { quoteId: quote.quoteId },
      'POST',
      quote.quoteId,
    );
    assert.equal(job.stage, 'pending_payment');
    const path = 'orders/' + job.reference;
    faults.push('partial');
    const payment = await api(
      path + '/payments',
      { decline: false },
      'POST',
      quote.quoteId,
    );
    assert.equal(payment.status, 'paid');
    assert.equal(
      observed.filter((o) => o.path === path + '/payments').length,
      2,
    );
    assert.equal(
      (
        await one(
          'SELECT count(*)::int n FROM payment_attempts WHERE reference=$1',
          job.reference,
        )
      ).n,
      1,
    );
    checked(
      'customer retry before receipt, after order commit and during payment response',
      { orders: 1, captures: 1 },
    );
    const { openIntent } =
      await import('../../application/src/features/payment/stripe/intent.ts');
    assert.equal(await openIntent(path, api), null);
    assert.deepEqual(
      observed.slice(-2).map((o) => o.path),
      [path + '/stripe-intent', path + '/payments'],
    );
    checked(
      'already paid checkout reload uses receipt instead of another payment',
    );
    faults.push('lost', 'offline');
    const cancelKey = randomUUID(),
      cancel = { reason: 'wait' };
    await assert.rejects(
      api(path + '/cancel', cancel, 'POST', cancelKey),
      TypeError,
    );
    assert.equal(faults.length, 0);
    await restart();
    faults.push('partial');
    const recovered = await api(path);
    assert.equal(recovered.paymentStatus, 'refunded');
    assert.equal(
      (await api(path + '/cancel', cancel, 'POST', cancelKey)).refundedMinor,
      1700,
    );
    const attempts = observed.length;
    await assert.rejects(
      api(path + '/cancel', { reason: 'items' }, 'POST', cancelKey),
      (e) => e.status === 409,
    );
    assert.equal(observed.length - attempts, 1);
    const cash = await one(
      'SELECT count(*)::int n,sum(amount)::int net FROM cash_events WHERE reference=$1',
      job.reference,
    );
    assert.deepEqual(cash, { n: 2, net: 0 });
    assert.equal((await api('orders')).length, 1);
    checked('offline cancellation and API restart, read back and replay', {
      ...cash,
      clientAttempts: observed.length,
      forwarded,
    });
    const { sendTripCommand } =
      await import('../../yesride/src/shared/trip-command.ts');
    await runShift((rider) => async (path, body) => {
      faults.push(path.endsWith('/pickup') ? 'lost' : 'partial');
      const index = observed.length;
      await sendTripCommand(async (key) => {
        const response = await fetch(
          process.env.NEXT_PUBLIC_YESPIZ_API_URL + path,
          {
            method: 'POST',
            headers: {
              authorization: 'Bearer ' + rider.token,
              'content-type': 'application/json',
              'idempotency-key': key,
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(10000),
          },
        );
        if (!response.ok) throw Error(String(response.status));
        return response.json();
      });
      assert.equal(observed.length - index, 2);
      assert.equal(observed[index].key, observed[index + 1].key);
    });
  } finally {
    proxy.closeAllConnections();
    await new Promise((resolve) => proxy.close(resolve));
  }
}

export async function multiPilot(context) {
  return interruptions(context, (confirm) => shift(context, confirm));
}
async function shift(context, confirm) {
  const {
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
  } = context;
  const all = (list, fn) => Promise.all(list.map(fn));
  const getOffers = async () => {
    const visible = (
      await all(shops, async (shop) =>
        (await shop.owner.request('business/offers')).map((o) => ({
          ...o,
          shop,
        })),
      )
    ).flat();
    const actual = (
      await sql(
        `SELECT f.id,f.reference,m.branch_id FROM kitchen_offers f JOIN orders o USING(reference) JOIN checkout_quotes q ON q.id=o.quote_id JOIN checkout_matches m ON m.id=q.match_id WHERE f.status='OPEN' AND f.expires_at>now()`,
      )
    ).rows;
    assert.equal(visible.length, actual.length);
    return visible.map((o) => {
      const row = actual.find((x) => x.id === o.id);
      assert(row);
      assert.equal(o.branchId, o.shop.branch);
      return {
        ...o,
        reference: row.reference,
        original: row.branch_id === o.branchId,
      };
    });
  };
  const accept = (o, status = 200) =>
    o.shop.owner.request(
      'business/offers/' + o.id + '/accept',
      { expectedVersion: o.version },
      status,
      o.id,
    );
  const completed = [];
  async function finish(jobs, reboot = false) {
    const tickets = (
      await all(shops, async (shop) =>
        (await shop.owner.request('business/orders')).map((t) => ({
          ...t,
          shop,
        })),
      )
    ).flat();
    assert.equal(tickets.length, jobs.length);
    const started = await all(tickets, async (t) => {
      assert.equal(t.branchId, t.shop.branch);
      const path = 'business/orders/' + t.reference;
      const result = await t.shop.owner.request(path + '/start', {
        expectedVersion: t.version,
      });
      return { ...t, path, version: result.version };
    });
    const feeds = await all(riders, (r) => r.request('courier/trips'));
    const selected = jobs.map((job) => {
      const index = feeds.findIndex((f) =>
        f.some((t) => t.stops[0].reference === job.reference),
      );
      assert(index >= 0);
      const trip = feeds[index].find(
        (t) => t.stops[0].reference === job.reference,
      );
      assert.equal(trip.branchId, riders[index].branch);
      return { job, r: riders[index], trip };
    });
    assert.equal(new Set(selected.map((x) => x.r)).size, jobs.length);
    await all(selected, ({ trip, r }) =>
      r.request(
        'courier/trips/' + trip.id + '/accept',
        { offerId: trip.offerId },
        200,
        trip.offerId,
      ),
    );
    if (reboot) {
      await restart();
      await all(selected, async ({ trip, r }) => {
        const active = await r.request('courier/trips');
        assert.equal(active.length, 1);
        assert.equal(active[0].id, trip.id);
        assert.equal(active[0].status, 'ACCEPTED');
        await r.request(
          'courier/trips/' + trip.id + '/accept',
          { offerId: trip.offerId },
          200,
          trip.offerId,
        );
      });
    }
    await all(started, (t) =>
      t.shop.owner.request(t.path + '/ready', {
        expectedVersion: t.version,
        packageCount: 1,
        packedQuantities: [1],
      }),
    );
    if (jobs.length === 1) jobs[0].confirm = confirm(selected[0].r);
    completed.push(
      ...(await all(selected, ({ job, r, trip }) => deliver(job, r, trip))),
    );
  }
  const solo = await place(await reserve(clients[1]));
  const stale = await getOffers();
  assert.equal(stale.length, 3);
  // Model an outage lasting longer than the initial offer and retry windows.
  await sql(
    "UPDATE kitchen_offers SET created_at=now()-interval '5 minutes',expires_at=now()-interval '4 minutes' WHERE reference=$1",
    solo.reference,
  );
  await sql(
    "UPDATE orders SET next_dispatch=now()-interval '1 minute' WHERE reference=$1",
    solo.reference,
  );
  await restart();
  assert.equal((await getOffers()).length, 0);
  assert.equal(
    (await solo.c.request('orders/' + solo.reference)).stage,
    'waiting',
  );
  await sql(
    "UPDATE orders SET next_dispatch=now()-interval '1 second' WHERE reference=$1",
    solo.reference,
  );
  // The first inbox poll runs the worker. Other readers can observe its pre-commit snapshot.
  await shops[0].owner.request('business/offers');
  const fresh = await getOffers();
  assert.equal(fresh.length, 3);
  await all(stale, (o) => accept(o, 409));
  const raced = await all(fresh, (o) => accept(o, null));
  assert.deepEqual(raced.map((r) => r.status).sort(), [200, 409, 409]);
  await accept(fresh[raced.findIndex((r) => r.status === 200)]);
  await finish([solo]);
  checked('rider pickup and delivery response loss', {
    retried: 2,
    deliveries: 1,
  });
  checked(
    'expired offers after restart, redispatch and concurrent kitchen acceptance',
    { staleRejected: 3, newOffers: 3, winners: 1 },
  );
  const initial = await all(clients, (c) => reserve(c));
  const accepted = initial.filter((x) => x.result.status === 'reserved');
  const retry = initial.filter((x) => x.result.status !== 'reserved');
  assert.equal(accepted.length, 6);
  assert.equal(retry.length, 6);
  assert(retry.every((x) => x.result.reason === 'NO_COURIER'));
  checked('twelve simultaneous checkouts', { accepted: 6, noCourier: 6 });
  for (let wave = 1; wave <= 2; wave++) {
    const holds = wave === 1 ? accepted : await all(retry, (x) => reserve(x.c));
    const jobs = await all(holds, (x) => place(x));
    if (wave === 1) await restart();
    const offers = await getOffers();
    const preferred = jobs.map((job) =>
      offers.find((o) => o.reference === job.reference && o.original),
    );
    assert(preferred.every(Boolean), 'a paid order lost its checkout branch');
    for (const shop of shops)
      assert.equal(preferred.filter((o) => o.shop === shop).length, 2);
    if (wave === 1) {
      const extra = await reserve(retry[0].c);
      assert.equal(
        extra.result.reason,
        'NO_COURIER',
        'Six paid orders must take priority over a seventh checkout',
      );
    }
    await all(preferred, (o) => accept(o));
    assert.equal((await getOffers()).length, 0);
    await finish(jobs, wave === 1);
    checked('parallel kitchen and rider wave ' + wave, {
      orders: jobs.length,
      offers: offers.length,
      accepted: preferred.length,
      couriers: 6,
    });
  }
  const totals = await one(`SELECT
 (SELECT count(*)::int FROM orders WHERE state='delivered' AND payment='paid') delivered,
 (SELECT count(*)::int FROM orders WHERE state='cancelled' AND payment='refunded') refunded,
 (SELECT count(*)::int FROM orders) orders,
 (SELECT count(*)::int FROM payment_attempts WHERE status='paid') attempts,
 (SELECT sum(amount)::int FROM cash_events) net,
 (SELECT count(*)::int FROM kitchen_offers WHERE status='ACCEPTED') winners,
 (SELECT count(*)::int FROM kitchen_offers WHERE status='OPEN') open,
 (SELECT sum(8-remaining)::int FROM branch_inventory) pizzas,
 (SELECT sum(20-half_portions)::int FROM ingredient_stock) cheese,
 (SELECT count(*)::int FROM trips WHERE status='DELIVERED') deliveries,
 (SELECT count(*)::int FROM trips WHERE status<>'DELIVERED') active,
 (SELECT count(*)::int FROM account_notices WHERE event_key='order-successful') notices`);
  assert.deepEqual(totals, {
    delivered: 13,
    refunded: 1,
    orders: 14,
    attempts: 14,
    net: 22100,
    winners: 13,
    open: 0,
    pizzas: 13,
    cheese: 26,
    deliveries: 13,
    active: 0,
    notices: 13,
  });
  assert.equal(new Set(completed.map((x) => x.customer)).size, clients.length);
  assert.equal(new Set(completed.map((x) => x.rider)).size, riders.length);
  const counts = await all(shops, async (shop) => {
    assert.equal((await shop.owner.request('business/orders')).length, 0);
    const { orders } = await shop.owner.request('business/finance');
    assert(orders.every((o) => o.reconciled));
    return orders.length;
  });
  assert.deepEqual([...counts].sort(), [4, 4, 5]);
  assert.equal(
    (await admin.request('admin/delivery/dispatch-alerts')).length,
    0,
  );
  checked('reconciliation', { ...totals, byKitchen: counts, apiRestarts: 4 });
}
