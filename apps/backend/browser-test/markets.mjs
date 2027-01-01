import { chromium } from 'playwright-core';
import { randomBytes, scryptSync } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

async function choose(scope, label, id) {
  const trigger = scope.locator('[data-choice="' + label + '"]');
  await trigger.click({timeout:20000});
  await trigger.page().locator('[role=option][data-option="' + id + '"]').click({timeout:20000});
}

const panelOnly = process.env.YESPIZ_PANEL_REVIEW === '1';
const reviewDir = resolve(process.env.YESPIZ_REVIEW_DIR || (panelOnly ? '../../output/ecme-review' : '../../output/journey-review'));
async function review(page, name) {
  if (process.env.YESPIZ_LAYOUT_REVIEW !== '1') return;
  if (panelOnly && !/\/(admin|business)$/.test(page.url())) return;
  await mkdir(reviewDir, { recursive: true });
  const size = page.viewportSize();
  for (const width of [size.width, 360]) {
    if (width !== size.width) await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.waitForTimeout(width===size.width ? 500 : 300);
    if (width >= 1280 && ['dashboard', 'kitchen'].includes(name)) {
      const rows = await page.locator('.yp-sections:visible .menu-item:visible').evaluateAll(
        items => items.map(item => item.getBoundingClientRect().toJSON()),
      );
      assert.ok(rows.length >= 3, name + ' sidebar missing');
      assert.ok(rows.every((box, i) => box.width > 150 && box.height >= 40 &&
        (!i || box.top >= rows[i - 1].bottom - 1)), name + ' sidebar rows overlap');
    }
    const report = await page.evaluate(() => ({
      overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      unnamed: [...document.querySelectorAll('button,a[href],input,select,textarea,[role=switch]')].filter(el => {
        const r = el.getBoundingClientRect();
        return el.checkVisibility() && r.width && r.height && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth &&
          !el.closest('[inert],[aria-hidden=true]') && getComputedStyle(el).visibility !== 'hidden' &&
          !(el.innerText?.trim() || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') ||
            el.title || el.labels?.[0]?.innerText?.trim() || el.querySelector('img[alt]:not([alt=""])'));
      }).map(el => el.tagName + '.' + el.className + ':' + (el.name || el.type)).slice(0,12),
      clipped: [...document.querySelectorAll('input,button,select,textarea,a')].filter(el => {
        const r = el.getBoundingClientRect();
        if (!el.checkVisibility() || !r.width || r.top < 0 || r.top >= innerHeight || (r.left >= -1 && r.right <= innerWidth + 1)) return false;
        for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
          if (['auto','scroll'].includes(getComputedStyle(box).overflowX) && box.scrollWidth > box.clientWidth) return false;
        }
        return !el.closest('[inert],[aria-hidden=true]');
      }).map(el => el.tagName + '.' + el.className).slice(0,12),
    }));
    const file = resolve(reviewDir, name + '-' + width);
    await writeFile(file + '.json', JSON.stringify(report));
    await page.screenshot({path:file + '.png', timeout:20000});
  }
  await page.setViewportSize(size);
}

export async function verifyBrowsing(url, db, code, items) {
  const password = randomBytes(16).toString('hex');
  const salt = randomBytes(16).toString('hex');
  await db.query("UPDATE accounts SET password_hash=$1 WHERE email='admin@example.org'",
    [salt + ':' + scryptSync(password, salt, 64).toString('hex')]);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const panel = await browser.newPage();
    const customer = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const blocked = [];
    for (const page of [customer, panel]) {
      page.on('response', response => {
        if (response.status() === 503) blocked.push(new URL(response.url()).pathname);
      });
    }
    await customer.addInitScript(() => {
      sessionStorage.setItem('browse-city', 'stale-city');
      sessionStorage.setItem('yespiz.profile.addresses', JSON.stringify([
        { id: 'home', point: { lat: 48.2, lng: 16.3 } },
      ]));
    });
    for (const [query, expected] of [
      ['?category=beverages', items.filter(item => !item.key)],
      ['?taste=spicy', items.filter(item => item.spicy)],
      ['?taste=vegetarian', items.filter(item => item.vegetarian)],
      ['', items.filter(item => item.key)],
    ]) {
      await customer.goto(url + '/menu/' + query);
      const cards = customer.locator('.browse-list [data-pizza-id], .browse-list [data-drink-id]');
      await cards.first().waitFor();
      assert.deepEqual((await cards.evaluateAll(list => list.map(card => card.dataset.pizzaId ?? card.dataset.drinkId))).sort(),
        expected.map(item => item.id).sort());
    }
    await customer.getByText(/Menu preview|Nur Speisekarte/).waitFor();
    const photo = customer.locator('.browse-list [data-pizza-id="2"] img[data-product-photo]').first();
    await photo.evaluate(img => img.decode());
    assert.equal(await customer.locator('.browse-list .menu-card-bag').count(), 0);
    await review(customer, 'public-menu');
    await customer.locator('.browse-list [data-pizza-id="2"] a').first().click();
    const detail = customer.getByRole('dialog', { name: 'Margherita' });
    await detail.getByText(/Ordering currently unavailable|Derzeit nicht bestellbar/).waitFor();
    await detail.getByRole('tab', { name: 'Extras' }).waitFor();
    await detail.locator('.pantry-row .rct-btn:last-child').first().click();
    await detail.locator('.pantry-layer').first().waitFor();
    await detail.getByRole('tab', { name: /Reviews|Bewertungen/ }).click();
    await detail.locator('.reviews-content, .pantry-label[role=status]').first().waitFor();
    await detail.getByRole('tab', { name: 'Extras' }).click();
    await detail.locator('.pantry-actions .primary-action').click();
    await detail.locator('.pantry-summary button').click();
    const basket = customer.locator('.catalog-basket-preview[aria-modal=true]');
    await basket.locator('.catalog-basket-lines').waitFor();
    assert.equal(await basket.locator('a[href*="/payment"]').count(), 0);
    await basket.locator('.catalog-basket-close').click();
    await basket.waitFor({state:'hidden'});
    await review(customer, 'public-detail');
    await detail.getByRole('button', { name: /back|zurück/i }).click();
    await detail.waitFor({ state: 'hidden' });
    await customer.goto(url + '/menu/side-cola/');
    await customer.getByText(/Ordering currently unavailable|Derzeit nicht bestellbar/).waitFor();
    await review(customer, 'public-drink');
    await panel.goto(url + '/admin');
    await panel.locator('[type=email]').fill('admin@example.org');
    await panel.locator('[name=password]').fill(password);
    await panel.getByText('Continue', { exact: true }).click();
    await panel.locator('[name=otp]').waitFor();
    await panel.locator('[name=otp]').fill(code());
    await panel.getByText('Verify', { exact: true }).click();
    await panel.getByRole('heading', { name: 'Menu management' }).waitFor();
    await panel.getByText(/Browsing only/).waitFor();
    await panel.getByText(/Margherita/).first().waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Show dispatch alerts' }).count(), 0);
    assert.deepEqual(blocked, []);
  } finally {
    await browser.close();
    // The next scenario logs in to the same isolated fixture in full-service mode.
    await db.query("DELETE FROM auth_challenges WHERE target='admin@example.org'");
  }
}

export async function verifyMarkets(url, db, code, first, second) {
  const password = randomBytes(16).toString('hex');
  const salt = randomBytes(16).toString('hex');
  await db.query(
    "UPDATE accounts SET password_hash=$1 WHERE email IN ('admin@example.org','account@example.org')",
    [salt + ':' + scryptSync(password, salt, 64).toString('hex')],
  );
  await db.query(`INSERT INTO market_history(market_id,version,actor_id,action,reason,snapshot)
    SELECT m.id,m.version,a.id,'activate','Fixture',m.data||jsonb_build_object('id',m.id,'status',m.status,'version',m.version)
    FROM markets m CROSS JOIN accounts a WHERE a.email='admin@example.org'`);
  await db.query(
    "INSERT INTO memberships(user_id,role,scope_type) SELECT id,'BUSINESS','account' FROM accounts WHERE email='account@example.org'",
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const business = await browser.newPage();
    const panel = await browser.newPage();
    const customerContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const customer = await customerContext.newPage();
    const ride = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    for (const page of [panel, customer, ride, business]) {
      page.setDefaultTimeout(process.env.YESPIZ_LAYOUT_REVIEW === '1' ? 30000 : 15000);
      page.on('pageerror', (e) => console.error(e.message.slice(0, 200)));
      page.on('response', (r) => {
        if (r.status() >= 400 && r.url().includes('/api/'))
          console.warn(r.status(), r.url());
      });
    }
    try {
      await Promise.all([
        panel.goto(url + '/admin'),
        customer.goto(url + '/menu/'),
      ]);
      await panel.locator('[type=email]').waitFor();
      await review(panel,'admin-login');
      await panel.locator('[type=email]').fill('admin@example.org');
      await panel.locator('[name=password]').fill(password);
      await panel.getByText('Continue', { exact: true }).click();
      const otp = panel.locator('[name=otp]');
      await otp.waitFor();
      await otp.fill(code());
      await panel.getByText('Verify', { exact: true }).click();
      await panel.getByRole('heading', { name: 'Overview' }).waitFor();
      await panel.getByText('No deliveries in this period.').waitFor();
      await panel.route('**/api/v1/admin/finance?*', route =>
        route.fulfill({ status: 503, json: {} }), { times: 1 });
      await panel.getByRole('button', { name: 'Refresh dashboard' }).click();
      await panel.getByText('Could not load the dashboard.').waitFor();
      await panel.getByRole('button', { name: 'Try again' }).click();
      await panel.getByText('No deliveries in this period.').waitFor();
      await choose(panel, 'Reporting period', '14');
      await panel.getByRole('button',{name:'Toggle sidebar'}).click();
      await panel.getByRole('button',{name:'Toggle sidebar'}).click();
      await panel.getByRole('button',{name:'Search pages'}).click();
      await panel.getByLabel('Find page').fill('Access');
      await panel.getByLabel('Find page').press('Enter');
      await panel.getByRole('dialog',{ name: 'Search pages' }).waitFor({state:'detached'});
      await panel.locator('button[data-choice=Queue]').waitFor();
      await panel.getByText('Payments', { exact: true }).click();
      await panel.getByLabel('Klarna').check();
      await panel.getByLabel('Cash on delivery').check();
      await review(panel,'payments');
      await panel.getByLabel('Google Pay').check();
      await panel.getByLabel('Apple Pay').check();
      await panel.getByText('Save payment methods').click();
      await panel.getByText('Payment settings saved.').waitFor();
      const methods = await customer.request.get(
        url + '/api/v1/resources/payment-methods',
      );
      assert.deepEqual((await methods.json()).methods, [
        'Stripe',
        'Cash',
        'Klarna',
        'Google Pay',
        'Apple Pay',
      ]);
      await panel.getByText('Access', { exact: true }).click();
      await panel.getByText('Role and market history').click();
      await panel.getByText('Load latest 200 events').click();
      await panel
        .getByText('market.activate', { exact: true })
        .first()
        .waitFor();
      await panel.getByText('Role and market history').click();
      await panel.locator('input[name=query]').fill('account@example.org');
      await panel.getByText('Find account', { exact: true }).click();
      await panel.getByText(/BUSINESS · ACTIVE/).waitFor();
      assert.match(
        await panel.locator('input[name=id]').inputValue(),
        /^[a-f0-9-]{36}$/,
      );
      await ride.clock.install({ time: new Date() });
      await ride.goto(url + '/yesride');
      await review(ride,'courier-login');
      await ride.locator('input[type=tel]').fill('+43 664 0123456');
      await ride.getByText('Send SMS code').click();
      await ride.locator('input[name=otp]').waitFor();
      await ride.locator('input[name=otp]').fill(code());
      await ride.getByText('Verify number').click();
      await ride.locator('input[name=name]').fill('Ride Test');
      await ride.getByRole('button', { name: /Vehicle/ }).click();
      await ride.getByRole('option', { name: 'E-bike' }).click();
      await ride.locator('input[name=model]').fill('Model A');
      await ride.getByText('Submit for review').click();
      await ride.getByText('Under review').waitFor();
      await review(ride,'courier-review');
      await choose(panel, 'Queue', 'riders');
      const ticket = panel.locator('article').filter({ hasText: 'Ride Test' });
      await ticket.locator('input[name=reason]').fill('Please correct model');
      await ticket.locator('button[value=reject]').click();
      await ticket.waitFor({ state: 'detached' });
      await ride.getByText('Check status').click();
      await ride.getByText(/Please correct model/).waitFor();
      assert.equal(
        await ride.locator('input[name=model]').inputValue(),
        'Model A',
      );
      await ride.locator('input[name=model]').fill('Model B');
      await ride.getByText('Submit for review').click();
      await ride.getByText('Under review').waitFor();
      await panel.getByRole('button', { name: 'Refresh', exact: true }).click();
      await ticket.getByText(/Model B/).waitFor();
      await ticket.locator('input[name=reason]').fill('Reviewed');
      await ticket.locator('button[value=approve]').click();
      await ticket.waitFor({ state: 'detached' });
      await ride.evaluate(() => window.dispatchEvent(new Event('focus')));
      await ride.getByText('No invitations yet.').waitFor();
      await ride.getByText('Courier profile').click();
      assert.equal(
        await ride.locator('input[name=model]').inputValue(),
        'Model B',
      );
      await ride.getByRole('button', { name: 'Back', exact: true }).click();
      await business.goto(url + '/business');
      await business.locator('[type=email]').fill('account@example.org');
      await business.locator('[name=password]').fill(password);
      await business.getByText('Continue', { exact: true }).click();
      await business.locator('[name=otp]').waitFor();
      await business.locator('[name=otp]').fill(code());
      await business.getByText('Verify', { exact: true }).click();
      await choose(business, 'City', first);
      for (const [name, value] of Object.entries({
        name: 'Test Kitchen',
        line: 'Street 10',
        lat: '48.5',
        lng: '16.5',
        ovenCount: '2',
        oven0: '4',
        oven1: '6',
        phone: '+436640012345',
      }))
        await business.locator('input[name=' + name + ']').fill(value);
      await business.getByText('Create draft', { exact: true }).click();
      const kitchen = (p) =>
        p.locator('article').filter({
          has: p.getByRole('heading', { name: 'Test Kitchen', exact: true }),
        });
      await kitchen(business).locator('button[value=submit]').click();
      await kitchen(business)
        .getByText(/PENDING/)
        .waitFor();
      await panel.getByText('Restaurants', { exact: true }).click();
      const shop = kitchen(panel);
      await shop.locator('input[name=reason]').fill('Verified');
      await shop.locator('button[value=approve]').click();
      await shop.getByText('Register a branch').click();
      await shop.locator('input[name=name]').fill('Kitchen West');
      await shop.getByText('Create branch', { exact: true }).click();
      const area = shop.getByRole('checkbox', { name: 'Center' });
      await area.check();
      await shop.getByText('Save coverage').click();
      await shop.getByText('Coverage saved.').waitFor();
      await db.query(`WITH hold AS (
        INSERT INTO checkout_matches(id,user_id,branch_id,zone_id,payload,revision,subtotal,promised_at,expires_at)
        SELECT gen_random_uuid(),a.id,b.id,b.zone_ids[1],'{}',max(c.revision),1900,now()+interval '40 minutes',now()+interval '5 minutes'
        FROM branches b JOIN restaurants r ON b.restaurant_id=r.id JOIN catalog_releases c ON c.city_id=r.city_id
        JOIN accounts a ON a.id=r.owner_id WHERE b.data->>'name'='Kitchen West' GROUP BY a.id,b.id
        RETURNING *
      ), quote AS (
        INSERT INTO checkout_quotes(id,match_id,snapshot,consumed_at) SELECT gen_random_uuid(),id,jsonb_build_object('items','{}'::jsonb,
        'configuredItems','[{"id":"2","quantity":2,"removed":["freshBasil"],"toppings":["mozzarella"],"changes":{"freshBasil":-2,"mozzarella":2}}]'::jsonb,
        'total',1900,'deposit',0,'discount',0,'currency','EUR','promisedAt',promised_at,'destination','Private test address'),now() FROM hold RETURNING *
      ) INSERT INTO orders(reference,quote_id,user_id,branch_id,state,payment,simulated)
      SELECT 'YP'||gen_random_uuid()::text,q.id,h.user_id,h.branch_id,'confirmed','paid',true FROM hold h JOIN quote q ON h.id=q.match_id`);
      await db.query("SELECT post_cash(reference,'simulation','sim_browser','capture',1900,'EUR',now()) FROM orders WHERE simulated");
      // Simulate a later publication. Existing tickets must keep the original recipe.
      await db.query(
        `INSERT INTO catalog_releases(revision,items,recipes,published_by,reason,city_id)
        SELECT (SELECT max(revision)+1 FROM catalog_releases),
        jsonb_set(jsonb_set(items,'{0,name}','"Later recipe"'),'{0,crossContact}','"Later notice"'),
        recipes,published_by,'Browser revision',city_id FROM catalog_releases WHERE city_id=$1 ORDER BY revision DESC LIMIT 1`,
        [first],
      );
      await business.getByText('Refresh queue').click();
      await business.getByText('Start preparation').waitFor();
      await review(business,'kitchen');
      assert.equal(
        await business
          .locator('.yp-recipe p')
          .filter({ hasText: /Remove · Fresh Basil/i })
          .count(),
        1,
      );
      assert.equal(
        await business
          .locator('.yp-recipe p')
          .filter({ hasText: /Add × 2 · Mozzarella/i })
          .count(),
        1,
      );
      await business.getByText('Start preparation').click();
      await business.getByText('Mark ready').waitFor();
      await business.context().setOffline(true);
      await business.getByText(/Queue unavailable/).waitFor();
      await business.context().setOffline(false);
      await business.getByText('Print package label').waitFor();
      await business.emulateMedia({ media: 'print' });
      await business.evaluate(() => {
        window.print = () => {
          window.label = document.body.innerText;
        };
      });
      await business.getByText('Print package label').click();
      const label = await business.evaluate(() => window.label);
      assert.match(label, /Margherita/);
      assert.match(label, /Package · [a-f0-9-]{36}/);
      assert.doesNotMatch(
        label,
        /Private test address|Kitchen West|Mark ready|Sign out|PIN|Later recipe|Later notice/,
      );
      assert.match(label, /Cross-contact · Test kitchen/);
      assert.match(label, /Allergens · example/);
      await business.emulateMedia({ media: 'screen' });
      await panel.getByText('Delivery', { exact: true }).click();
      await panel.getByText(/No eligible courier. Check shift coverage/).waitFor();
      await panel.getByText(/Eligible couriers · 0/).waitFor();
      await db.query(
        `UPDATE markets SET data=data||'{"timezone":"Europe/Vienna"}'::jsonb WHERE id=$1`,
        [first],
      );
      await db.exec(`UPDATE checkout_matches SET destination='{"lat":48.5,"lng":16.5,"delivery_notes":"Ring once"}';
      WITH fleet AS (
        INSERT INTO fleets(restaurant_id,user_id,branch_ids,status)
        SELECT b.restaurant_id,a.id,ARRAY[b.id],'ACTIVE' FROM branches b CROSS JOIN accounts a WHERE a.phone='+436640123456' AND b.data->>'name'='Kitchen West' RETURNING *
      ) INSERT INTO courier_shifts(fleet_id,user_id,branch_id,starts_at,ends_at,transfer_minutes,capacity,status,checked_in)
      SELECT id,user_id,branch_ids[1],now()-interval '10 minutes',now()+interval '3 hours',5,10,'ACTIVE',now() FROM fleet`);
      await ride.getByRole('button', {name:'Refresh schedule'}).click();
      await ride.getByText('Accept trip').waitFor();
      assert.doesNotMatch(
        await ride.locator('body').innerText(),
        /Private test address|Ring once/,
      );
      await ride.getByText('Accept trip').click();
      await ride.getByText('Assigned. Waiting for the kitchen.').waitFor();
      assert.equal(await ride.getByText('Confirm pickup').count(), 0);
      assert.equal(await business.getByText('Mark ready').isDisabled(), true);
      await business.getByText('Food quality check').click();
      await business.getByText('Save inspection').click();
      await business.getByText(/Order on hold/).waitFor();
      for (const box of await business.locator('details.ops-panel input[type=checkbox]').all())await box.check();
      await business.getByText('Save inspection').click();
      await business.getByText(/Packing can continue/).waitFor();
      for (const box of await business.getByRole('checkbox', {name: /^Packed /}).all()) await box.check();
      await choose(business, 'Number of packages', '2');
      await business.getByText('Mark ready').click();
      await business.getByText('Ready for pickup').waitFor();
      await ride.getByRole('button', {name:'Refresh trips'}).click();
      await ride.getByText('Ready to collect').click();
      await ride.getByText('Confirm pickup').waitFor();
      const packageId = label.match(/Package · ([a-f0-9-]{36})/)[1];
      await ride.getByText(packageId, { exact: true }).waitFor();
      await business.getByText('Refresh queue').click();
      await business.getByText('Generate pickup code').click();
      const pickupPin = await business.getByText(/^PIN [0-9]{6}$/).innerText();
      await ride.getByLabel('Pickup PIN').fill(pickupPin.slice(4));
      await ride.getByText('Confirm pickup').click();
      await ride.getByText('Ready to collect').click();
      await ride.getByText(/2 \/ 2/).first().waitFor();
      assert.equal(await ride.getByText('Private test address').count(),0);
      await business.getByText('Refresh queue').click();
      await business.getByText(/^PIN [0-9]{6}$/).waitFor({state:'hidden'});
      await business.getByText('Generate pickup code').click();
      const lastPin=await business.getByText(/^PIN [0-9]{6}$/).innerText();
      await ride.getByLabel('Pickup PIN').fill(lastPin.slice(4));
      await ride.getByText('Confirm pickup').click();
      await ride.getByText('Private test address').waitFor();
      await ride.getByText('Ring once').waitFor();
      await review(ride,'courier-active');
      await ride.context().grantPermissions([], { origin: url });
      await ride.getByText('Share position', { exact: true }).click();
      await ride.getByText('Sharing stopped. Allow precise location in Settings.', { exact: true }).waitFor();
      await ride.getByText('Private test address').waitFor();
      assert.equal(
        (await db.query('SELECT count(*)::int AS n FROM trip_position')).rows[0]
          .n,
        0,
      );
      await ride.context().setOffline(true);
      await ride.getByText('Last verified destination').waitFor();
      await ride.getByText('Ring once').waitFor();
      assert.equal(await ride.getByText('Confirm delivery').count(), 0);
      assert.equal(await ride.getByText('Share position').count(), 0);
      assert.equal(
        await ride.getByText('Directions', {exact:true}).getAttribute('href'),
        'geo:48.5,16.5?q=48.5,16.5',
      );
      await ride.clock.fastForward(301000);
      await ride.getByText('You’re offline', {exact:true}).waitFor();
      await ride
        .getByText('Last verified destination')
        .waitFor({ state: 'detached' });
      assert.equal(await ride.getByText('Ring once').count(), 0);
      assert.equal(await ride.locator('a[href^="geo:"]').count(), 0);
      await ride.clock.setSystemTime(new Date());
      await ride.context().setOffline(false);
      await ride.getByText('Arrived at destination').waitFor();
      await ride.getByText('You’re offline', {exact:true}).waitFor({ state: 'detached', timeout: 8000 });
      assert.equal(
        await ride.getByText('Last verified destination').count(),
        0,
      );
      await ride.context().grantPermissions(['geolocation'], { origin: url });
      await ride.context().setGeolocation({
        latitude: 48.209123,
        longitude: 16.372845,
        accuracy: 25,
      });
      await ride.getByText('Share position', { exact: true }).click();
      await ride.getByText(/Last shared at/).waitFor();
      assert.equal(
        (
          await db.query(
            'SELECT count(*)::int AS n FROM trip_position WHERE lat IS NOT NULL',
          )
        ).rows[0].n,
        1,
      );
      const revoke = ride.waitForResponse(
        (r) =>
          r.request().method() === 'DELETE' && r.url().endsWith('/position'),
      );
      await ride.getByText('Stop sharing').click();
      assert.equal((await revoke).status(), 200);
      await ride.context().setGeolocation({latitude:48.2092,longitude:16.3729,accuracy:20});
      await ride.getByText('Share position', { exact: true }).click();
      await ride.getByText(/Last shared at/).waitFor();
      const gpsPauseResponse = ride.waitForResponse(
        (r) => r.request().method() === 'DELETE' && r.url().endsWith('/position'),
      );
      await ride.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value:true, configurable:true });
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      assert.equal((await gpsPauseResponse).status(), 200);
      await ride.getByText(/Sharing paused/).waitFor();
      assert.equal(
        (
          await db.query(
            'SELECT count(*)::int AS n FROM trip_position WHERE lat IS NOT NULL',
          )
        ).rows[0].n,
        0,
      );
      await panel.getByText('Access', { exact: true }).click();
      await panel.getByText('Restaurants', { exact: true }).click();
      await shop.getByText('Branch settings').click();
      await shop.locator('summary').filter({ hasText: 'Kitchen West' }).click();
      await area.waitFor();
      assert.equal(await area.isChecked(), true);
      await area.uncheck();
      await shop.getByText('Save coverage').click();
      const coverageDialog = panel.getByRole('dialog', {name:'Remove coverage'});
      await coverageDialog.getByText(/Unpaid reservations/).waitFor();
      await review(panel, 'coverage-confirm');
      await coverageDialog.getByRole('button', {name:'Cancel'}).click();
      await coverageDialog.waitFor({state:'hidden'});
      assert.equal(await area.isChecked(), false);
      await shop.getByText('Save coverage').click();
      await coverageDialog.getByRole('button', {name:'Remove coverage'}).click();
      await shop.getByText('Coverage saved.').waitFor();
      await area.waitFor();
      assert.equal(await area.isChecked(), false);
      await panel.getByText('Menu', { exact: true }).click();
      const cityMenu = (id) => choose(panel, 'City menu', id);
      await cityMenu(first);
      const settings = panel
        .locator('summary')
        .filter({ hasText: 'First order invitation discount' });
      await settings.click();
      await panel.getByLabel('Enable invitation discount').check();
      const percent = panel.locator('input[name=percent]');
      await percent.fill('15');
      await panel.locator('input[name=cap]').fill('5.50');
      await panel.locator('input[name=minimum]').fill('12');
      await panel.getByText('Save invitation discount').click();
      await panel.getByText('Invitation discount saved.').waitFor();
      await review(panel,'catalog');
      await cityMenu(second);
      await settings.click();
      assert.equal(await percent.inputValue(), '');
      await cityMenu(first);
      await settings.click();
      assert.equal(await percent.inputValue(), '15');
      assert.equal(await panel.locator('input[name=cap]').inputValue(), '5.5');
      await panel.getByText('Markets', { exact: true }).click();
      const select = customer.locator('.catalog-results [data-choice]');
      for (const [city, price] of [
        [first, 19],
        [second, 22],
      ]) {
        await choose(customer, 'Menu for', city);
        await customer
          .locator('.browse-list')
          .getByText(new RegExp('€' + price + '(?![0-9])'))
          .first()
          .waitFor();
      }
      const detail = await browser.newPage();
      await detail.goto(url + '/menu/2/');
      await detail.evaluate((city) => {
        sessionStorage.setItem('browse-city', city);
        window.dispatchEvent(new Event('yespiz-city'));
      }, second);
      await detail.getByText(/€22/).first().waitFor({ timeout: 7500 });
      await review(detail,'product');
      await review(panel,'markets');
      await review(customer,'menu');
      const country = panel.locator('article').filter({
        has: panel.getByRole('heading', { name: 'DE', exact: true }),
      });
      await country
        .locator('input[name=reason]')
        .last()
        .fill('Browser test suspension');
      await country.locator('button[value=pause]').click();
      const impact = panel.getByRole('dialog', {name:'Apply change'});
      await impact.getByText(/pause · DE\?/).waitFor();
      await impact.getByRole('button', {name:'Apply change'}).click();
      await country
        .getByText(/PAUSED/)
        .first()
        .waitFor();
      await customer.evaluate(() => window.dispatchEvent(new Event('focus')));
      await select.click();
      await customer.locator('[role=option][data-option="' + first + '"]').waitFor();
      await customer.locator('[role=option][data-option="' + second + '"]').waitFor({state:'detached'});
      await customer.keyboard.press('Escape');
      assert.doesNotMatch(
        await customer.locator('.browse-list').innerText(),
        /€22/,
      );
      assert.doesNotMatch(await customer.locator('body').innerText(), /€22/);
      await detail.reload();
      await detail
        .getByText('Unavailable', { exact: true })
        .waitFor({ timeout: 7500 });
      assert.doesNotMatch(await detail.locator('body').innerText(), /€22/);
      await choose(customer, 'Menu for', first);
      await customer.locator('.browse-list').getByText(/€19/).first().waitFor();
      await customer.evaluate(() => {
        sessionStorage.setItem('yespiz-basket', '{"2":2}');
        sessionStorage.setItem(
          'yespizz-basket-lines',
          JSON.stringify([
            {
              id: '2',
              key: 'custom',
              name: 'Margherita',
              unitPrice: 9999,
              quantity: 1,
              changes: { freshBasil: -1 },
              toppings: [],
              removed: [],
            },
          ]),
        );
        sessionStorage.setItem(
          'yespiz.profile.addresses',
          JSON.stringify([
            {
              id: 'draft-pin',
              name: 'Test home',
              line: 'Street 22',
              point: { lat: 48.5, lng: 16.5 },
            },
          ]),
        );
        sessionStorage.setItem(
          'yespiz.profile.delivery-address-id',
          '"draft-pin"',
        );
      });
      await customer.goto(url + '/payment/');
      await customer.getByRole('button', { name: /^(Continue to payment|Review order)$/ }).click();
      await customer.waitForURL(/auth\/methods/);
      await customer
        .getByRole('button', { name: 'Continue with email' })
        .click();
      await customer.locator('input[type=email]').fill('account@example.org');
      await customer.locator('.auth-form button[type=submit]').click();
      await customer.locator('input[type=password]').fill(password);
      await customer.locator('.auth-form button[type=submit]').click();
      await customer.waitForURL(/\/payment\/?$/);
      await customer
        .getByText(/Street 22/)
        .first()
        .waitFor();
      await customer.getByText(/€57/).first().waitFor();
      await review(customer,'payment');
      const methodRow=customer.locator('.checkout-row').filter({hasText:/Stripe|Cash on delivery/}).first();
      const stripeAvailable=(await methodRow.innerText()).includes('Stripe');
      await methodRow.click();
      await customer.locator('.method-options').getByText('Cash on delivery').click();
      await customer.getByText('Pay the courier on delivery').waitFor();
      await review(customer,'payment-cash');
      await customer.getByRole('button',{name:'Review order',exact:true}).waitFor();
      if (stripeAvailable) {
        await methodRow.click();
        await customer.locator('.method-options').getByRole('button',{name:'Stripe',exact:true}).click();
        await customer.getByRole('button',{name:'Continue to payment',exact:true}).waitFor();
      }
      await customer.locator('.checkout-offer').click();
      await customer.getByText(/Eligible first-order discounts/).waitFor();
      await customer.getByText('Browse offers', { exact: true }).click();
      await customer.waitForURL(/profile\/offers/);
      await customer.getByText(/There are no offers/).waitFor();
      await customer.goBack();
      await customer.getByText(/€57/).first().waitFor();
      const addressUrl = url + '/api/v1/account/addresses';
      for (const line of ['Street 33', 'Street 44']) {
        const added = await customer.request.post(addressUrl, {
          headers: { 'X-Yespiz-Session': 'cookie' },
          data: { name: line, line, point: { lat: 48.5, lng: 16.5 } },
        });
        assert.equal(added.status(), 200);
      }
      await customer.reload();
      await customer
        .getByText(/Street 22/)
        .first()
        .waitFor();
      const saved = await customer.evaluate(() => {
        const prefix = 'yespiz.user.account%40example.org:';
        return [
          sessionStorage.getItem('yespiz-basket'),
          sessionStorage.getItem('yespizz-basket-lines'),
          JSON.parse(localStorage.getItem(prefix + 'yespizz-basket-lines')).map(
            (line) => [line.quantity, line.changes],
          ),
          JSON.parse(localStorage.getItem(prefix + 'yespiz-basket'))['2'],
          JSON.parse(
            localStorage.getItem(prefix + 'yespiz.profile.addresses'),
          ).filter((a) => a.id === 'draft-pin').length,
        ];
      });
      const addressRow = customer
        .locator('.checkout-row')
        .filter({ hasText: 'Street 22' });
      await addressRow.click();
      const alternate = customer
        .locator('.saved-address-list button')
        .filter({ hasText: 'Street 44' });
      await alternate.waitFor();
      await customer.context().setOffline(true);
      await alternate.click();
      await customer.getByText(/Could not save your address/).waitFor();
      await addressRow.waitFor();
      await customer.context().setOffline(false);
      await alternate.click();
      const selectedRow = customer
        .locator('.checkout-row')
        .filter({ hasText: 'Street 44' });
      await selectedRow.waitFor();
      await customer.evaluate(() => {
        localStorage.removeItem(
          'yespiz.user.account%40example.org:yespiz.profile.delivery-address-id',
        );
      });
      await customer.reload();
      await selectedRow.waitFor();
      await customer.goto(url + '/profile/language/');
      const german = customer
        .locator('.locale-radio')
        .filter({ hasText: 'Deutsch' });
      await german.waitFor();
      await customer.context().setOffline(true);
      await german.click();
      await customer.getByText(/Could not save language/).waitFor();
      assert.equal(await customer.locator('html').getAttribute('lang'), 'en');
      await customer.context().setOffline(false);
      await german.click();
      await customer.locator('html[lang="de-AT"]').waitFor();
      await customer.evaluate(() => {
        for (const key of Object.keys(localStorage))
          if (key.endsWith('yespiz-demo-language'))
            localStorage.removeItem(key);
      });
      await customer.goto(url + '/profile/language/');
      await customer.locator('html[lang="de-AT"]').waitFor();
      await customer
        .locator('.locale-radio')
        .filter({ hasText: 'English' })
        .click();
      await customer.locator('html[lang="en"]').waitFor();
      await customer.goto(url + '/profile/sounds/');
      const offers = customer.getByRole('switch', { name: 'Special Offers' });
      await offers.waitFor();
      assert.equal(await offers.isChecked(), false);
      assert.equal(await customer.locator('.sound-row').count(), 10);
      await customer.locator('.sound-row').filter({ hasText: 'Special Offers' }).click();
      await customer
        .locator('.sound-row[data-selected]')
        .filter({ hasText: 'Special Offers' })
        .waitFor();
      await customer.goto(url + '/profile/sounds/');
      await offers.waitFor();
      assert.equal(await offers.isChecked(), true);
      await customer.context().setOffline(true);
      await customer.locator('.sound-row').filter({ hasText: 'Special Offers' }).click();
      await customer.getByText(/Could not sync settings/).waitFor();
      assert.equal(await offers.isChecked(), true);
      await customer.context().setOffline(false);
      await customer.getByText('Reload settings').click();
      await customer.locator('.sound-row').filter({ hasText: 'Special Offers' }).click();
      await customer
        .locator('.sound-row:not([data-selected])')
        .filter({ hasText: 'Special Offers' })
        .waitFor();
      await customer.route(
        '**/api/v1/account/invitations/code',
        (route) => route.fulfill({ status: 503, json: {} }),
        { times: 1 },
      );
      await customer.goto(url + '/profile/invite/');
      await customer
        .getByText('Could not load your invitation code.')
        .waitFor();
      assert.equal(await customer.locator('.invite-code').count(), 0);
      await customer.getByRole('button', { name: 'Try again' }).click();
      const codeText = customer.locator('.invite-code strong');
      const referral = await codeText.innerText();
      assert.match(referral, /^[A-F0-9]{12}$/);
      await customer
        .getByRole('img', { name: 'QR code for invitation ' + referral })
        .waitFor();
      await customer.reload();
      assert.equal(await codeText.innerText(), referral);
      await customer.getByText('Invite by phone', { exact: true }).click();
      const sms = customer.locator('[data-slot=link]').filter({ hasText: 'Open messages' });
      assert.equal(await sms.getAttribute('href'), null);
      await customer.locator('input[type=tel]').fill('+43 664 0123456');
      assert.equal(
        decodeURIComponent(await sms.getAttribute('href')),
        'sms:+436640123456?body=Join me on Yespiz. My invitation code is ' +
          referral +
          '.',
      );
      const ref = (
        await db.query('SELECT reference FROM trips WHERE package_id=$1', [
          packageId,
        ])
      ).rows[0].reference;
      await customer.goto(url + '/orders/details/?ref=' + ref);
      const showPin = customer.getByText('Show delivery PIN', { exact: true });
      await customer.getByRole('button',{name:'Message courier'}).click();
      const chat = customer.getByRole('dialog',{name:'Message courier'});
      await chat.getByRole('textbox').fill('Where should we meet?');
      await review(customer,'courier-chat');
      const heading = await chat.getByRole('heading').boundingBox();
      assert.ok(heading && heading.width > 100 && heading.height < 68, 'Courier chat heading must fit in two lines');
      await chat.getByRole('button',{name:'Close',exact:true}).click();
      await chat.waitFor({state:'hidden'});
      await customer.getByRole('button',{name:'Message courier'}).click();
      assert.equal(await chat.getByRole('textbox').inputValue(),'Where should we meet?');
      await customer.keyboard.press('Escape');
      await chat.waitFor({state:'hidden'});
      const visibleCode = customer
        .locator('.receipt-items b')
        .filter({ hasText: /^\d{6}$/ });
      await showPin.click();
      await visibleCode.waitFor();
      await ride.getByText('Report delivery issue').click();
      await ride.getByRole('radio', { name: 'No answer' }).check();
      await ride.locator('textarea[name=note]').fill('Private dispatch note');
      await ride.getByText('Report issue', { exact: true }).click();
      await ride.getByText(/Issue reported/).waitFor();
      const refreshTracking = () =>
        customer.evaluate(() => window.dispatchEvent(new Event('focus')));
      await refreshTracking();
      const paused = customer.getByText(/Delivery is paused/);
      await paused.waitFor();
      await review(customer,'incident');
      await customer.getByText('Delivery paused', { exact: true }).waitFor();
      const estimate = customer.getByText('Estimated arrival', { exact: true });
      assert.equal(await estimate.count(), 0);
      assert.equal(await visibleCode.count(), 0);
      assert.equal(await showPin.count(), 0);
      assert.equal(
        await customer.getByText(/Private dispatch note/).count(),
        0,
      );
      assert.match(
        await customer
          .getByText('Get help with this order', { exact: true })
          .getAttribute('href'),
        new RegExp('reference=' + ref),
      );
      await panel.getByText('Delivery', { exact: true }).click();
      await panel.getByText(/Private dispatch note/).waitFor();
      await review(panel,'delivery');
      await panel
        .getByLabel('How was the issue resolved?')
        .fill('Contact restored');
      await panel.getByText('Resume with the same courier').click();
      await panel.getByText('No open incidents.').waitFor();
      await refreshTracking();
      await showPin.waitFor();
      assert.equal(await paused.count(), 0);
      await estimate.waitFor();
      await showPin.click();
      const pin = await visibleCode.innerText();
      await customer.goto(url + '/notifications/');
      await customer
        .locator('.notice-row')
        .filter({ hasText: 'Delivery paused' })
        .waitFor();
      const resumedNotice = customer
        .locator('.notice-row')
        .filter({ hasText: 'Delivery resumed' });
      await resumedNotice.click();
      assert.doesNotMatch(
        await customer.locator('body').innerText(),
        /Private dispatch note|Contact restored/,
      );
      await customer
        .locator('a[href*="orders/details"][href*="' + ref + '"]')
        .click();
      await visibleCode.waitFor({ state: 'detached' });
      await showPin.waitFor();
      await ride.getByRole('button', {name:'Refresh trips'}).click();
      await ride.getByText('Arrived at destination').click();
      await ride.getByLabel('Customer PIN').fill(pin === '123456' ? '654321' : '123456');
      await ride.getByText('Confirm delivery', { exact: true }).click();
      await ride.getByText(/Code or permission denied|Step not confirmed/).waitFor();
      await ride.getByLabel('Customer PIN').waitFor();
      await ride.getByLabel('Customer PIN').fill(pin);
      await customer.goto(url + '/notifications/');
      await resumedNotice.waitFor();
      await customer.context().setOffline(true);
      const stale = customer.getByText(/Notifications may be out of date/);
      await stale.waitFor();
      await resumedNotice.waitFor();
      await ride.getByText('Confirm delivery', { exact: true }).click();
      await ride.getByText('Delivery complete').waitFor();
      await ride.getByText('Back to map').click();
      await ride.getByText('No open trips.').waitFor();
      const delivered = customer
        .locator('.notice-row')
        .filter({ hasText: 'Your order was delivered' });
      assert.equal(await delivered.count(), 0);
      await customer.context().setOffline(false);
      await delivered.waitFor({ timeout: 8000 });
      await review(customer,'notifications');
      await stale.waitFor({ state: 'detached' });
      assert.equal(await delivered.count(), 1);
      await delivered.click();
      const orderLink = customer.locator(
        'a[href*="orders/details"][href*="' + ref + '"]',
      );
      await orderLink.waitFor();
      await customer.route('**/api/v1/account/notifications', (route) =>
        route.fulfill({ status: 401, json: { message: 'Session expired' } }),
      );
      await refreshTracking();
      await customer.getByText('Unable to load notifications.').waitFor();
      await orderLink.waitFor({ state: 'detached' });
      assert.equal(await customer.locator('.notice-row').count(), 0);
      assert.doesNotMatch(
        await ride.locator('body').innerText(),
        /Private test address|Ring once/,
      );
      assert.equal(
        (await db.query('SELECT count(*)::int AS n FROM trip_position')).rows[0]
          .n,
        0,
      );
      assert.deepEqual(saved, [null, null, [[1, { freshBasil: -1 }]], 2, 1]);
      const friend = await browser.newPage({
        viewport: { width: 390, height: 844 },
      });
      friend.setDefaultTimeout(9000);
      await friend.goto(url + '/auth/sign-up/');
      await review(friend,'signup');
      await friend.locator('input[type=email]').fill('invited@example.org');
      await friend.locator('.auth-form button[type=submit]').click();
      const signupOtp = friend.locator('input[name=otp]');
      await signupOtp.waitFor();
      await signupOtp.fill(code());
      await friend.locator('input[autocomplete=name]').fill('Test Invite');
      await friend
        .locator('input[autocomplete=address-line1]')
        .fill('Street 10');
      await friend.locator('.pin-coordinates summary').click();
      await friend.getByLabel('Latitude').fill('48.5');
      await friend.getByLabel('Longitude').fill('16.5');
      await friend.getByText('Set pin', { exact: true }).click();
      const invitation = friend.getByLabel('Invitation code (optional)');
      await invitation.fill('BAD');
      const register = friend.getByRole('button', {
        name: 'Create account',
        exact: true,
      });
      await register.click();
      await friend.getByText(/Invalid invitation code/).waitFor();
      await invitation.fill(referral);
      const created = friend.waitForResponse(
        (r) =>
          r.url().endsWith('/account/auth/sign-up') &&
          r.request().method() === 'POST',
      );
      await register.click();
      assert.equal((await created).status(), 200);
      assert.equal(
        (
          await db.query(`SELECT i.invitation_code FROM referrals r JOIN accounts i ON i.id=r.inviter
        JOIN accounts c ON c.id=r.customer WHERE c.email='invited@example.org'`)
        ).rows[0].invitation_code,
        referral,
      );
      await friend.close();
      await customer.goto(url + '/profile/offers/basket-discount/');
      await customer.getByText(/This offer is no longer available/).waitFor();
      await review(customer, 'expired-offer');
      await customer.route('**/api/v1/resources/locations/cities?summary=true',
        route => route.fulfill({ status: 503, json: {} }), { times: 1 });
      await customer.goto(url + '/profile/offers/');
      await customer.getByText(/Could not load offers/).click();
      await customer.getByText(/There are no offers/).waitFor();
      await customer.goto(url + '/profile/payment/');
      await customer.getByText(/Choose a method at checkout/).waitFor();
      const ordersPath = '**/api/v1/orders';
      await customer.route(ordersPath, route => route.fulfill({ status: 503, json: {} }));
      await customer.goto(url + '/orders/');
      const retryOrders = customer.getByText(/Could not refresh orders/).first();
      await retryOrders.waitFor();
      assert.equal(await customer.getByText('No active orders', {exact:true}).count(), 0);
      await customer.unroute(ordersPath);
      await retryOrders.click();
      await customer.getByText('No active orders', {exact:true}).first().waitFor();
      await customer.getByText('Completed', {exact:true}).first().click();
      const history = customer.locator('a.order-history-summary').first();
      await history.waitFor();
      await review(customer, 'completed-orders');
      await customer.route(ordersPath, route => route.fulfill({ status: 401, json: {} }));
      await refreshTracking();
      await customer.getByText(/Sign in again to see your orders/).first().waitFor();
      await history.waitFor({state:'detached'});
      await customer.unroute(ordersPath);
      await panel.getByRole('button',{name:'Finance',exact:true}).click();
      await panel.getByText('Commission agreement').click();
      await panel.getByLabel('Commission (%)').fill('12.50');
      await panel.getByLabel('Contract reference or reason').fill('Browser test contract');
      await panel.getByText('Save commission').click();
      await panel.getByRole('dialog').getByRole('button',{name:'Save commission'}).click();
      await panel.getByText('Commission saved.').waitFor();
      await panel.getByText('Commission · 12.5%').waitFor();
      await review(panel,'finance');
      await panel.getByLabel('External transfer reference').fill('browser-123');
      await panel.getByText(/Record simulated settlement/).click();
      await panel.getByRole('dialog').getByRole('button',{name:'Record settlement'}).click();
      await panel.getByText('Settlement recorded.').waitFor();
      await business.getByRole('button',{name:'Finance',exact:true}).click();
      await business.getByText('Commission · 12.5%').waitFor();
      await business.getByText(/browser-123/).waitFor();
      assert.equal(await business.getByText('Daily ledger').count(),0);
      await review(business,'branch');
      await panel.getByRole('button',{name:'Overview',exact:true}).click();
      await panel.getByText('Recent deliveries').waitFor();
      await panel.getByText('Kitchen West',{exact:true}).first().waitFor();
      const ordersMetric = panel.getByRole('button', { name: /^Orders\s+1\b/ });
      await ordersMetric.click();
      assert.equal(await ordersMetric.getAttribute('aria-pressed'), 'true');
      await panel.getByRole('button', { name: /^Net sales/ }).click();
      await panel.getByRole('button', { name: 'Refresh dashboard' }).click();
      await panel.getByText('Recent deliveries').waitFor();
      await review(panel,'dashboard');
      await panel.setViewportSize({width:360,height:800});
      await panel.getByRole('button',{name:'Open navigation'}).click();
      await panel.getByRole('button',{name:'Operations',exact:true}).click();
      await panel.getByRole('heading',{name:'Order management'}).waitFor();
      await panel.getByRole('dialog').waitFor({state:'detached'});
      await panel.setViewportSize({width:1280,height:720});
      if(process.env.YESPIZ_LAYOUT_REVIEW==='1'){
        for(const tab of ['Support','Operations','Access','Restaurants']){
          await panel.getByRole('button',{name:tab,exact:true}).first().click();
          await review(panel,'admin-'+tab.toLowerCase());
        }
        if(!panelOnly) for(const path of ['','profile','profile/account','profile/settings','profile/address','profile/language','profile/help','profile/payment','profile/sounds','profile/offers','profile/invite','profile/favorites','profile/security','orders','basket','auth/methods','auth/sign-in','auth/forgot-password']){
          await customer.goto(url+(path ? '/'+path+'/' : '/'));
          await customer.waitForTimeout(500);
          assert.doesNotMatch(await customer.locator('body').innerText(),/This page couldn.t load|Application error/i,path);
          await review(customer,path.replace('/','-')||'home');
        }
      }
      const openPanel = async (page,name) => page.getByRole('button',{name,exact:true}).first().click();
      const proofDir=process.env.YESPIZ_REVIEW_DIR ? resolve(reviewDir,'operations') : resolve('../../tmp/yesride-qa/operations');
      await mkdir(proofDir,{recursive:true});
      const proof=async(page,name)=>{
        await page.waitForTimeout(300);
        await review(page,'ops-'+name);
        await page.screenshot({path:proofDir+'/'+name+'.png',fullPage:true});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow in '+name);
      };
      await openPanel(panel,'Announcements');
      await panel.getByLabel('Headline').fill('Kitchen update');
      await panel.getByLabel('Message',{exact:true}).fill('Fresh menu this evening');
      await choose(panel, 'Visibility', 'publish');
      await panel.getByText('Save revision').click();
      await panel.getByText('Live · revision 1').waitFor();
      await review(panel,'ops-announcements');
      await customer.goto(url+'/');
      await customer.getByText('Fresh menu this evening').first().waitFor();
      await customer.goto(url+'/profile/');
      await customer.getByText('Share app usage this session').click();
      await customer.getByRole('button',{name:'2 / 5'}).click();
      await customer.getByLabel('Feedback',{exact:true}).fill('Make delivery progress easier to see');
      await customer.getByText('Send feedback',{exact:true}).click();
      await customer.getByText('Thanks for your feedback.').waitFor();
      await customer.goto(url+'/');
      await customer.getByText('Fresh menu this evening').first().waitFor();
      await customer.waitForTimeout(400);
      await customer.goto(url+'/orders/');
      await customer.waitForTimeout(500);
      await openPanel(panel,'Cases & tasks');
      await panel.getByText('App feedback · ordering').waitFor();
      await review(panel,'ops-cases');
      const task=panel.locator('article').filter({hasText:'App feedback · ordering'});
      await task.getByLabel('Action note').fill('Review notification timeline');
      await task.getByText('Update case').click();
      await task.getByText('Review notification timeline').waitFor();
      await choose(task, 'Next step', 'resolve');
      await task.getByLabel('Action note').fill('Confirmed visibility with customer');
      await task.getByText('Update case').click();
      await task.waitFor({state:'detached'});
      await openPanel(panel,'User journeys');
      await panel.getByRole('img',{name:/Sankey/}).waitFor();
      const flows = panel.getByRole('img',{name:/Sankey/});
      assert.ok(await flows.locator('path').count());
      assert.equal(await flows.locator('linearGradient').getAttribute('gradientUnits'),'userSpaceOnUse');
      await proof(panel,'journeys');
      const download=panel.waitForEvent('download');
      await panel.getByText('Export events').click();
      assert.match((await download).suggestedFilename(),/events.*json/);
      await openPanel(panel,'Performance');
      await panel.getByText('Kitchen performance').waitFor();
      await panel.getByText('Make delivery progress easier to see').waitFor();
      await panel.getByText('1 response of 1 or 2 stars').waitFor();
      await proof(panel,'admin-performance');
      await openPanel(business,'Kitchen queue');
      await business.getByRole('heading',{name:'Kitchen operations'}).waitFor();
      await review(business,'ops-kitchen');
      await openPanel(business,'Performance');
      await business.getByText('Kitchen performance').waitFor();
      assert.equal(await business.getByText('Make delivery progress easier to see').count(),0);
      await proof(business,'business');
      // In-memory fixture for a collection. The real cash delivery command is
      // tested in test-yesride.mjs. Here only the handover and ledger are exercised.
      const collection=await db.query(`INSERT INTO ride_cash(reference,branch_id,user_id,cents,tip)
        SELECT o.reference,o.branch_id,s.user_id,1900,125 FROM orders o
        JOIN trips t ON t.reference=o.reference JOIN courier_shifts s ON t.shift_id=s.id
        WHERE o.reference=$1 AND o.simulated RETURNING id`, [ref]);
      assert.equal(collection.rows.length,1);
      await ride.bringToFront();
      await ride.getByRole('button',{name:'Wallet',exact:true}).click();
      await ride.getByRole('button', { name: 'Hand over', exact: true }).click();
      await ride.getByText('I handed over the cash').click();
      await ride.getByText('Awaiting receipt',{exact:true}).waitFor();
      await review(ride,'ops-handover');
      await openPanel(business,'Courier accounts');
      await business.getByText('Cash custody').waitFor();
      const received=business.getByLabel('Amount received (€)');
      await received.fill('18.00');
      await business.getByText('Confirm cash receipt').click();
      assert.equal((await db.query('SELECT received_at FROM ride_cash WHERE id=$1',[collection.rows[0].id])).rows[0].received_at,null);
      await received.fill('19.00');
      await business.getByText('Confirm cash receipt').click();
      await business.getByText(/Settled ·/).first().waitFor();
      await openPanel(business,'Finance');
      await business.getByText(/Cash on delivery ·/).click();
      const receiptDownload=business.waitForEvent('download');
      await business.getByText('Export cash · CSV in cents').click();
      assert.match((await receiptDownload).suggestedFilename(),/cash.*csv/);
      assert.deepEqual(await business.locator('details[open] .ops-scroll tbody tr').first().locator('td').evaluateAll(cells=>cells.map(c=>c.dataset.label)),['Day','Stops','Collected','Confirmed','Outstanding']);
      await review(business,'ops-cash-report');
      await openPanel(panel,'Courier accounts');
      await panel.getByText('Credit an optional bonus').waitFor();
      await proof(panel,'wallet');
      // Only disposable accounts are used. A request remains open for review.
      await ride.getByRole('button', { name: 'Profile', exact: true }).click();
      await ride.getByText('Accessibility & settings', { exact: true }).click();
      await ride.getByText('Privacy & account deletion', { exact: true }).click();
      await ride.getByRole('button', { name: 'Delete account', exact: true }).click();
      await ride.getByRole('button', { name: 'Confirm deletion request' }).click();
      await ride.getByText(/Your account has not been deleted yet/).waitFor();
      await customer.goto(url + '/profile/settings/');
      await customer.getByRole('link', { name: 'Delete account', exact: true }).click();
      const submitDeletion = customer.getByRole('button', { name: 'Request deletion', exact: true });
      await submitDeletion.waitFor();
      assert.ok(await submitDeletion.isDisabled());
      await customer.getByText('I want my entire account and personal data deleted.').click();
      await submitDeletion.click();
      await customer.getByText('Request received', { exact: true }).waitFor();
      await customer.reload();
      await customer.getByText('Request received', { exact: true }).waitFor();
      assert.equal((await db.query("SELECT id FROM work_cases WHERE title='Account and personal data deletion' AND branch_id IS NULL")).rows.length, 2);
      await panel.getByLabel('Account options').click();
      await panel.getByRole('button',{name:'Sign out'}).click();
      await panel.getByText('Welcome back!').waitFor();
      const sibling = await customerContext.newPage();
      await sibling.goto(url + '/profile/account/');
      await sibling.locator('input[type=email]').waitFor();
      await sibling.waitForFunction(() => [...document.querySelectorAll('input')].some(el => el.value === 'account@example.org'));
      await customer.goto(url + '/profile/settings/');
      await customer.getByText('Logout', { exact: true }).click();
      await customer.getByRole('button', { name: 'Yes, Logout' }).click();
      await sibling.waitForURL(/\/auth\//);
      assert.equal(await sibling.locator('input[type=email]').count(), 0);
      assert.equal(await sibling.evaluate(() => localStorage.getItem('yespiz.profile.account')), null);
      await sibling.close();
    } catch (error) {
      for (const page of [panel, customer, ride, business])
        console.warn(
          page.url(),
          (await page.locator('body').innerText()).slice(0, 450),
        );
      throw error;
    }
  } finally {
    await browser.close();
  }
}
