import { chromium } from 'playwright-core';
import { randomBytes, scryptSync } from 'node:crypto';
import assert from 'node:assert/strict';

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
    const customer = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const ride = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    for (const page of [panel, customer, ride, business]) {
      page.setDefaultTimeout(15000);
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
      await panel.locator('[type=email]').fill('admin@example.org');
      await panel.locator('[name=password]').fill(password);
      await panel.getByText('Continue', { exact: true }).click();
      const otp = panel.locator('[name=otp]');
      await otp.waitFor();
      await otp.fill(code());
      await panel.getByText('Verify', { exact: true }).click();
      await panel.getByLabel('Queue').waitFor();
      await panel.getByText('Payments', { exact: true }).click();
      await panel.getByLabel('Klarna').check();
      await panel.getByLabel('Google Pay').check();
      await panel.getByLabel('Apple Pay').check();
      await panel.getByText('Save payment methods').click();
      await panel.getByText('Payment settings saved.').waitFor();
      const methods = await customer.request.get(
        url + '/api/v1/resources/payment-methods',
      );
      assert.deepEqual((await methods.json()).methods, [
        'Stripe',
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
      await ride.locator('input[type=tel]').fill('+43 664 0123456');
      await ride.getByText('Send SMS code').click();
      await ride.locator('input[name=otp]').waitFor();
      await ride.locator('input[name=otp]').fill(code());
      await ride.getByText('Verify number').click();
      await ride.locator('input[name=name]').fill('Ride Test');
      await ride.locator('select[name=vehicleType]').selectOption('ebike');
      await ride.locator('input[name=model]').fill('Model A');
      await ride.getByText('Submit for review').click();
      await ride.getByText('Under review').waitFor();
      await panel.getByLabel('Queue').selectOption('riders');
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
      await business.goto(url + '/business');
      await business.locator('[type=email]').fill('account@example.org');
      await business.locator('[name=password]').fill(password);
      await business.getByText('Continue', { exact: true }).click();
      await business.locator('[name=otp]').waitFor();
      await business.locator('[name=otp]').fill(code());
      await business.getByText('Verify', { exact: true }).click();
      await business.locator('select[name=cityId]').selectOption(first);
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
        INSERT INTO checkout_matches(id,user_id,branch_id,payload,revision,subtotal,promised_at,expires_at)
        SELECT gen_random_uuid(),a.id,b.id,'{}',max(c.revision),1900,now()+interval '40 minutes',now()+interval '5 minutes'
        FROM branches b JOIN restaurants r ON b.restaurant_id=r.id JOIN catalog_releases c ON c.city_id=r.city_id
        JOIN accounts a ON a.id=r.owner_id WHERE b.data->>'name'='Kitchen West' GROUP BY a.id,b.id
        RETURNING *
      ), quote AS (
        INSERT INTO checkout_quotes(id,match_id,snapshot,consumed_at) SELECT gen_random_uuid(),id,jsonb_build_object('items','{}'::jsonb,
        'configuredItems','[{"id":"2","quantity":1,"removed":["freshBasil"],"toppings":["mozzarella"],"changes":{"freshBasil":-2,"mozzarella":2}}]'::jsonb,
        'total',1900,'currency','EUR','promisedAt',promised_at,'destination','Private test address'),now() FROM hold RETURNING *
      ) INSERT INTO orders(reference,quote_id,user_id,branch_id,state,payment,simulated)
      SELECT 'YP'||gen_random_uuid()::text,q.id,h.user_id,h.branch_id,'confirmed','paid',true FROM hold h JOIN quote q ON h.id=q.match_id`);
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
      await panel.getByText(/No eligible courier/).waitFor();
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
      await ride.getByText('Refresh schedule').click();
      await ride.getByText('Accept trip').waitFor();
      assert.doesNotMatch(
        await ride.locator('body').innerText(),
        /Private test address|Ring once/,
      );
      await ride.getByText('Accept trip').click();
      await ride.getByText('Assigned. Waiting for the kitchen.').waitFor();
      assert.equal(await ride.getByText('Confirm pickup').count(), 0);
      await business.getByText('Mark ready').click();
      await business.getByText('Ready for pickup').waitFor();
      await ride.getByText('Refresh trips').click();
      await ride.getByText('Confirm pickup').waitFor();
      const packageId = label.match(/Package · ([a-f0-9-]{36})/)[1];
      await ride.getByText(packageId, { exact: true }).waitFor();
      await business.getByText('Refresh queue').click();
      await business.getByText('Generate pickup code').click();
      const pickupPin = await business.getByText(/^PIN [0-9]{6}$/).innerText();
      await ride.getByLabel('Pickup PIN').fill(pickupPin.slice(4));
      await ride.getByText('Confirm pickup').click();
      await ride.getByText('Private test address').waitFor();
      await ride.getByText('Ring once').waitFor();
      await ride.context().grantPermissions([], { origin: url });
      await ride.getByText('Share position', { exact: true }).click();
      await ride.getByText(/navigate manually/).waitFor();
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
        await ride.getByText('Open destination in maps').getAttribute('href'),
        'geo:48.5,16.5?q=48.5,16.5',
      );
      await ride.clock.fastForward(301000);
      await ride
        .getByText('Last verified destination')
        .waitFor({ state: 'detached' });
      assert.equal(await ride.getByText('Ring once').count(), 0);
      assert.equal(await ride.locator('a[href^="geo:"]').count(), 0);
      await ride.clock.setSystemTime(new Date());
      await ride.context().setOffline(false);
      await ride.getByText('Confirm delivery').waitFor();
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
      panel.once('dialog', (dialog) => dialog.accept());
      await shop.getByText('Save coverage').click();
      await shop.getByText('Coverage saved.').waitFor();
      await area.waitFor();
      assert.equal(await area.isChecked(), false);
      await panel.getByText('Menu', { exact: true }).click();
      const cityMenu = panel.getByLabel('City menu');
      await cityMenu.selectOption(first);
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
      await cityMenu.selectOption(second);
      await settings.click();
      assert.equal(await percent.inputValue(), '');
      await cityMenu.selectOption(first);
      await settings.click();
      assert.equal(await percent.inputValue(), '15');
      assert.equal(await panel.locator('input[name=cap]').inputValue(), '5.5');
      await panel.getByText('Markets', { exact: true }).click();
      const select = customer.locator('.catalog-results select');
      for (const [city, price] of [
        [first, 19],
        [second, 22],
      ]) {
        await select.selectOption(city);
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
      const country = panel.locator('article').filter({
        has: panel.getByRole('heading', { name: 'DE', exact: true }),
      });
      await country
        .locator('input[name=reason]')
        .last()
        .fill('Browser test suspension');
      panel.once('dialog', (dialog) =>
        dialog.message().startsWith('pause · DE?')
          ? dialog.accept()
          : dialog.dismiss(),
      );
      await country.locator('button[value=pause]').click();
      await country
        .getByText(/PAUSED/)
        .first()
        .waitFor();
      await customer.evaluate(() => window.dispatchEvent(new Event('focus')));
      await select
        .locator('option[value="' + second + '"]')
        .waitFor({ state: 'detached' });
      await customer
        .locator('.catalog-results option[value="' + first + '"]')
        .waitFor({ state: 'attached' });
      assert.equal(
        await select.locator('option[value="' + second + '"]').count(),
        0,
      );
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
      await select.selectOption(first);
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
      await customer.getByText('Continue to payment', { exact: true }).click();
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
      await offers.click();
      await customer
        .locator('.sound-row[aria-checked=true]')
        .filter({ hasText: 'Special Offers' })
        .waitFor();
      await customer.goto(url + '/profile/sounds/');
      await offers.waitFor();
      assert.equal(await offers.isChecked(), true);
      await customer.context().setOffline(true);
      await offers.click();
      await customer.getByText(/Could not sync settings/).waitFor();
      assert.equal(await offers.isChecked(), true);
      await customer.context().setOffline(false);
      await customer.getByText('Reload settings').click();
      await offers.click();
      await customer
        .locator('.sound-row[aria-checked=false]')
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
      const sms = customer.locator('a').filter({ hasText: 'Open messages' });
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
      await customer.goto(url + '/orders/demo/?ref=' + ref);
      const showPin = customer.getByText('Show delivery PIN', { exact: true });
      const visibleCode = customer
        .locator('.receipt-items b')
        .filter({ hasText: /^\d{6}$/ });
      await showPin.click();
      await visibleCode.waitFor();
      await ride.getByText('Report delivery issue').click();
      await ride.locator('select[name=reason]').selectOption('no_answer');
      await ride.locator('textarea[name=note]').fill('Private dispatch note');
      await ride.getByText('Report issue', { exact: true }).click();
      await ride.getByText(/Issue reported/).waitFor();
      const refreshTracking = () =>
        customer.evaluate(() => window.dispatchEvent(new Event('focus')));
      await refreshTracking();
      const paused = customer.getByText(/Delivery is paused/);
      await paused.waitFor();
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
        .locator('a[href*="orders/demo"][href*="' + ref + '"]')
        .click();
      await visibleCode.waitFor({ state: 'detached' });
      await showPin.waitFor();
      await ride.getByText('Refresh trips').click();
      await ride.getByLabel('Customer PIN').fill(pin);
      await customer.goto(url + '/notifications/');
      await resumedNotice.waitFor();
      await customer.context().setOffline(true);
      const stale = customer.getByText(/Notifications may be out of date/);
      await stale.waitFor();
      await resumedNotice.waitFor();
      await ride.getByText('Confirm delivery', { exact: true }).click();
      await ride.getByText('No open trips.').waitFor();
      const delivered = customer
        .locator('.notice-row')
        .filter({ hasText: 'Your order was delivered' });
      assert.equal(await delivered.count(), 0);
      await customer.context().setOffline(false);
      await delivered.waitFor({ timeout: 8000 });
      await stale.waitFor({ state: 'detached' });
      assert.equal(await delivered.count(), 1);
      await delivered.click();
      const orderLink = customer.locator(
        'a[href*="orders/demo"][href*="' + ref + '"]',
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
