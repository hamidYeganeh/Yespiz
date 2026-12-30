import fs from 'node:fs';
import { chromium } from 'playwright-core';
import express from '../node_modules/express/index.js';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
const out = resolve(
  process.env.QA_OUT ||
    resolve(import.meta.dirname, '../../../tmp/yesride-qa/results'),
);
fs.mkdirSync(out, { recursive: true });
const narrow = process.env.QA_NARROW === '1';
const liveMap = process.env.QA_MAP === '1';
const group = process.argv[2] || 'auth';
const site = express();
const ride = resolve(import.meta.dirname, '../../yesride');
if (process.env.QA_WEB === '1') {
  site.use('/_next/static', express.static(resolve(ride, '.next/static')));
  site.use(express.static(resolve(ride, 'public')));
  site.get('/', (_req, res) => res.sendFile('index.html', { root: resolve(ride, '.next/server/app') }));
} else {
  site.use(express.static(resolve(ride, '.next-native')));
}
const http = site.listen(0, '127.0.0.1');
await once(http, 'listening');
const root = 'http://127.0.0.1:' + http.address().port;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({
  colorScheme: narrow ? 'dark' : 'light',
  viewport: narrow ? { width: 320, height: 620 } : { width: 375, height: 812 },
  hasTouch: true,
  isMobile: true,
});
if (!liveMap)
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort());
const errors = [];
page.on('pageerror', (e) => {
  errors.push(e.message);
  console.log(e.message);
});
page.setDefaultTimeout(15000);

const pause = (n = 240) => page.waitForTimeout(n);
const measurements = [];
async function tiles() {
  if (!liveMap) return pause(330);
  await pause(450);
  await page
    .waitForFunction(
      () =>
        document.querySelectorAll('.leaflet-tile-loaded').length >= 6 &&
        Array.from(document.querySelectorAll('.leaflet-tile')).every(
          (t) => t.complete && t.naturalWidth > 0,
        ),
      null,
      { timeout: 60000 },
    )
    .catch(() => {});
  await pause(450);
}

const snap = async (n, ms = 260) => {
  await pause(ms);
  const m = await page.evaluate(() => {
    const el =
      document.querySelector('dialog[open]') ||
      document.querySelector('.login-card,.sheet,.body') ||
      document.querySelector('main');
    const b = el.getBoundingClientRect();
    return {
      widthOverflow: Math.max(
        ...Array.from(
          document.querySelectorAll(
            'main,.screen,.sheet,.tray,.login-card,.body',
          ),
        ).map((e) => e.scrollWidth - e.clientWidth),
      ),
      text: el.innerText.slice(0, 120),
      top: Math.round(b.top),
      width: Math.round(b.width),
      bottom: Math.round(b.bottom),
      scroll: el.scrollHeight - el.clientHeight,
      overflow: el.scrollWidth - el.clientWidth,
      tiles: document.querySelectorAll('.leaflet-tile-loaded').length,
    };
  });
  const overlap = await page.evaluate(() => {
    const details = document.querySelector('.mission[data-open="true"] .trip-extra');
    const action = document.querySelector('.mission[data-open="true"] .start-handoff');
    if (!details?.clientHeight || !action?.clientHeight) return 0;
    return Math.max(0, details.getBoundingClientRect().bottom - action.getBoundingClientRect().top);
  });
  measurements.push({ n, ...m, overlap });
  const labels = await page.locator('.ride-nav button:visible').evaluateAll(nodes =>
    nodes.map(el => (el.querySelector('span') || el).getBoundingClientRect().toJSON()));
  for (let i = 1; i < labels.length; i++)
    assert.ok(labels[i].left >= labels[i - 1].right + 3, 'Navigation labels touch on screen ' + n);
  await page.screenshot({ path: out + '/screen-' + n + '.png' });
  if (overlap > 1) throw Error('Trip action covers details on screen ' + n);
  if (narrow && n === 103) await checkLargerFilters(n);
  process.stdout.write(n + ' ');
};
async function checkLargerFilters(n) {
    const larger = await page.addStyleTag({content: 'html { font-size: 125% !important }'});
    try {
      await page.screenshot({ path: out + '/larger-' + n + '.png' });
      const filters = page.locator('.chips .segment button:visible,.date-filter input:visible');
      assert.equal(await filters.count(), 4);
      const clipped = await filters.evaluateAll(nodes =>
        nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.outerHTML.slice(0,90)));
      assert.deepEqual(clipped, []);
    } finally {
      await larger.evaluate(el => el.remove());
    }
}
const click = (t) => page.getByText(t, { exact: true }).first().click();
const nav = (t) =>
  page.getByRole('button', { name: t, exact: true }).first().click();
const wait = (t) => page.getByText(t, { exact: true }).first().waitFor();
let status = 'OFFERED';
const time = new Date().toISOString();
const job = {
  id: 'one',
  branchName: 'Wien Mitte',
  branchPoint: { lat: 48.2, lng: 16.37 },
  ready: true,
  offerUntil: new Date(Date.now() + 800000).toISOString(),
  offerId: 'a',
  feeCents: 520,
  promisedAt: new Date(Date.now() + 780000).toISOString(),
  routeMinutes: 16,
  distanceKm: 3,
};
const past = {
  id: 'one',
  time,
  status: 'DELIVERED',
  reference: 'YP123AB55',
  branch: 'Wien Mitte',
  packages: 1,
  cents: 520,
  acceptedAt: new Date(Date.now() - 1200000).toISOString(),
  pickedAt: new Date(Date.now() - 800000).toISOString(),
};
const data = {
  history: [past],
  wallet: { available: 5800, total: 5800, held: 0, currency: 'EUR' },
  entries: [
    { id: '1', description: 'Delivery', kind: 'delivery', time, cents: 520 },
  ],
  payouts: [],
  notices: [],
  tickets: [],
};
for (let i = 1; i < 9; i++) {
  const t = new Date(Date.now() - 86400000 * i).toISOString();
  data.entries.push({
    id: 'a' + i,
    description: i % 2 ? 'Supper shift' : 'Delivery',
    kind: i % 2 ? 'bonus' : 'delivery',
    time: t,
    cents: 100 * i,
  });
  for (let j = 0; j < (i % 5) + 1; j++)
    data.history.push({
      ...past,
      id: i + '-' + j,
      reference: 'YP092ABC' + i + j,
      time: t,
      status: i % 3 === 0 ? 'RETURNED' : 'DELIVERED',
      branch: i % 2 ? 'Leopoldstadt' : 'Wien Mitte',
    });
}
data.notices.push({
  id: 'n',
  time,
  title: 'Shift reminder',
  body: 'Your next shift starts at Wien Mitte.',
  fresh: true,
});

const shift = {
  id: '1',
  status: 'ACTIVE',
  branchName: 'Wien Mitte',
  restaurantName: 'Yespiz',
  startsAt: time,
  endsAt: new Date(Date.now() + 10800000).toISOString(),
  timezone: 'Europe/Vienna',
  transferMinutes: 12,
  capacity: 4,
  declinedCount: 0,
};
let link = 'ACTIVE',
  many = false,
  failed = '',
  empty = true,
  two = false,
  vehicle = 'ebike',
  calls = [],
  waitTrip = false;
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
};
const ledger = [
  'Delivery',
  'Daily goal',
  'Courier award',
  'Vehicle damage',
  'Vehicle service',
  'Correction',
  'Cash balance',
  'Late check-in',
  'Cancelled delivery',
];
data.entries = ledger
  .map((description, i) => ({
    id: 'R-120' + i,
    kind: i === 0 ? 'delivery' : i < 3 ? 'bonus' : 'adjustment',
    time,
    cents: [520, 500, 200, -50, -100, -150, -60, -100, -30][i],
    description,
    category: [
      ,
      ,
      ,
      'damage',
      'service',
      'correction',
      'cash',
      'late',
      'cancellation',
    ][i],
    tripId: i === 0 ? 'one' : undefined,
  }))
  .concat(data.entries.slice(1));
for (let i = 1; i <= 5; i++)
  data.entries.push({
    id: 'M' + i,
    description: 'Delivery',
    kind: 'delivery',
    time: new Date(Date.now() - 86400000 * 31 * i).toISOString(),
    cents: 1000 + 120 * (i % 3),
  });
await page.route('**/api/v1/courier/**', async (r) => {
  const path = r.request().url().split('courier/')[1];
  calls.push(path);
  if (r.request().method() === 'OPTIONS')
    return r.fulfill({ status: 204, headers });
  const b = r.request().postDataJSON() || {};
  if (
    path === failed ||
    b.otp === '000000' ||
    b.password === 'Wrong123' ||
    b.pin === '000000' ||
    b.phone === '+430000000'
  ) {
    if (failed === 'network') return r.abort();
    return r.fulfill({
      status:
        path === failed
          ? 503
          : b.phone === '+430000000'
            ? 422
            : b.pin
              ? 403
              : 401,
      headers,
      json: {},
    });
  }
  if (failed === 'network') return r.abort();
  if (path.endsWith('/accept')) status = 'ACCEPTED';
  if (path.endsWith('/pickup')) status = 'PICKED_UP';
  if (path.endsWith('/deliver')) status = 'DELIVERED';
  if (path === 'payouts' || path === 'deposits') {
    data[path] = [{ id: 'W-1847', status: 'pending', time, ...b }];
    if (path === 'payouts') data.wallet.held = b.cents;
  }
  if (path === 'trips' && waitTrip) await pause(1700);
  const thread = {
    context: 'a',
    messages: empty
      ? []
      : [
          { id: 1, sender: 'courier', text: 'I’m at the entrance.', time },
          {
            id: 2,
            sender: 'customer',
            text: 'Thank you! I’ll be right down.',
            time,
          },
        ],
  };
  const one = {
    ...job,
    offerId: status === 'OFFERED' ? 'a' : undefined,
    status,
    slot: 1,
    pairWith: many ? ['b'] : [],
    stops: [
      {
        id: 'stop',
        reference: past.reference,
        packageIds: ['A56F'],
        packageCount: 1,
        ...(status === 'PICKED_UP'
          ? {
              address: 'Praterstraße 12',
              notes: 'Ring once',
              point: { lat: 48.22, lng: 16.42 },
            }
          : {}),
      },
    ],
  };
  const obj = {
    'orders/YP123AB55/chat': thread,
    'orders/YP123AB55/support': thread,
    'auth/otp': {
      challengeId: 'abc',
      resendAt: new Date(Date.now() + 60000).toISOString(),
    },
    'auth/otp/confirm': { verificationToken: 'test' },
    'auth/sign-in': { token: 'test', state: 'APPROVED', accountId: 'account' },
    profile: {
      name: 'Alex Weber',
      vehicleType: vehicle,
      plate: vehicle === 'car' ? 'W · 842 YR' : '',
      model: vehicle === 'car' ? 'City car' : 'City bike',
      complete: true,
    },
    shifts: [shift],
    'restaurants/memberships': [
      { id: '1', restaurantName: 'Yespiz', status: link },
    ],
    dashboard: data,
    trips:
      status === 'DELIVERED'
        ? []
        : many || two
          ? [
              one,
              {
                ...one,
                id: 'two',
                slot: 2,
                offerId: 'b',
                feeCents: 675,
                pairWith: ['a'],
                stops: [{ ...one.stops[0], reference: 'YP091JP44' }],
              },
            ]
          : [one],
  };
  await r.fulfill({ json: obj[path] ?? { ok: true }, headers });
});
const phone = page.locator('input[type=tel]:not([name=emergencyContact])'),
  otp = page.locator('input[name=otp]'),
  number = '+436641234567';
const back = () => nav('Back'),
  refresh = async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pause(340);
  };
async function login() {
  await page.goto(root);
  await pause(950);
  await phone.fill(number);
  await click('Send SMS code');
  await otp.fill('123456');
  await click('Verify number');
  await page.locator('main.ride').waitFor();
  await pause(600);
}
const dialog = page.getByRole('dialog'),
  dc = (t) => dialog.getByText(t, { exact: true }).first().click();
status = 'DELIVERED';
try {
  if (group === 'sensors') {
    // Use the same encoder as the kitchen panel. Feed actual pixels to jsQR.
    const req = createRequire(resolve(import.meta.dirname, '../../frontend/package.json'));
    const code = 'yesride:pickup:' + 'p'.repeat(32);
    const image = (value) => {
      const svg = req('react-dom/server').renderToStaticMarkup(
        req('react').createElement(req('qrcode.react').QRCodeSVG, { value, level: 'M', marginSize: 5, size: 480 }),
      );
      const standalone = svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
      return 'data:image/svg+xml;base64,' + Buffer.from(standalone).toString('base64');
    };
    const observed = [], pickups = [];
    page.on('request', r => {
      if (r.method() === 'OPTIONS') return;
      if (r.url().endsWith('/position')) observed.push([r.method(), r.postDataJSON()?.lat]);
      if (r.url().endsWith('/pickup')) pickups.push(r.postDataJSON()?.qr);
    });
    status = 'ACCEPTED';
    job.pickupCodeUntil = new Date(Date.now() - 10000).toISOString();
    await login();
    await click('Ready to collect');
    await wait('Pickup code expired. Ask the kitchen for a new one.');
    assert.ok(await page.getByRole('button', { name: 'Scan kitchen QR' }).isDisabled());
    job.pickupCodeUntil = undefined;
    await refresh();
    await page.evaluate(() => {
      window.BarcodeDetector = undefined;
      navigator.mediaDevices.getUserMedia = async () => { throw Error('Denied'); };
    });
    await nav('Scan kitchen QR');
    await wait('Camera unavailable. Enter the PIN instead.');
    await snap('denied');
    await page.evaluate(async (wrong) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 480;
      window.frame = async src => {
        const img = new Image();
        img.src = src;
        await img.decode();
        canvas.getContext('2d').drawImage(img, 0, 0);
      };
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(10);
        window.track = stream.getVideoTracks()[0];
        await window.frame(wrong);
        return stream;
      };
    }, image(code.replace('pickup', 'return')));
    await nav('Scan kitchen QR');
    await wait('Wrong QR. Ask the kitchen for the code for this step.');
    await snap('wrong-qr');
    assert.deepEqual(pickups, []);
    await page.evaluate(src => window.frame(src), image(code));
    await wait('Praterstraße 12');
    assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
    assert.deepEqual(pickups, [code]);
    await click('Share position');
    await page.getByText(/Sharing stopped/).first().waitFor();
    assert.equal(observed.length, 0);
    await page.context().grantPermissions(['geolocation']);
    const locate = (latitude, accuracy) => page.context().setGeolocation({ latitude, longitude: 16.36, accuracy });
    await locate(48.202, 400);
    await click('Share position');
    await page.getByText(/Waiting for a more precise location/).first().waitFor();
    assert.equal(observed.length, 0);
    await locate(48.203, 15);
    await page.getByText(/Last shared/).first().waitFor();
    await snap('sharing');
    await locate(48.205, 10);
    await pause(16200);
    assert.deepEqual(observed, [['PUT', 48.203], ['PUT', 48.205]]);
    await click('Stop sharing');
    await pause(650);
    assert.equal(observed.at(-1)[0], 'DELETE');
    await snap('stopped');
    await page.evaluate(() => {
      const watch = navigator.geolocation.watchPosition.bind(navigator.geolocation);
      navigator.geolocation.watchPosition = (success, error, options) => {
        window.revokePosition = () => error({ code: 1 });
        return watch(success, error, options);
      };
    });
    await click('Share position');
    await page.getByText(/Last shared/).first().waitFor();
    const removed = page.waitForRequest(r => r.method() === 'DELETE' && r.url().endsWith('/position'));
    await page.evaluate(() => window.revokePosition());
    await page.getByText(/Allow precise location in Settings/).first().waitFor();
    await removed;
    assert.deepEqual(observed.splice(3).map(([method]) => method), ['PUT', 'DELETE']);
    await click('Share position');
    await page.getByText(/Last shared/).first().waitFor();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await pause(650);
    assert.deepEqual(observed.map(([m]) => m), ['PUT', 'PUT', 'DELETE', 'PUT', 'DELETE']);
  }
  if (group === 'auth') {
    await page.goto(root);
    await snap(1, 50);
    await snap(2, 255);
    await snap(3, 2450);
    await phone.fill('+43664');
    const privacy = page.getByRole('button', { name: 'Privacy & account deletion' });
    await privacy.click();
    const notice = page.getByRole('dialog', { name: 'Privacy & account deletion' });
    await notice.waitFor();
    await snap('privacy');
    await page.keyboard.press('Escape');
    await notice.waitFor({state:'hidden'});
    assert.ok(await privacy.evaluate(el => el === document.activeElement));
    assert.equal(await phone.inputValue(), '+43664');
    await privacy.click();
    await notice.getByRole('button', { name: 'Close' }).click();
    await notice.waitFor({state:'hidden'});
    await snap(4);
    await phone.blur();
    await snap(5);
    await phone.fill('+430000000');
    await click('Send SMS code');
    await snap(6);
    await phone.fill(number);
    await phone.blur();
    await snap(7);
    await click('Use a password');
    await snap(8, 520);
    const pass = page.getByLabel('Password', { exact: true });
    await pass.fill('Wrong123');
    await snap(9);
    await click('Sign in');
    await snap(10);
    await pass.fill('RideDemo1');
    await nav('Show password');
    await snap(11);
    await click('Set or reset password');
    await otp.waitFor();
    await snap(15, 480);
    await otp.fill('000000');
    await click('Verify code');
    await snap(16);
    await otp.fill('123456');
    await snap(17);
    await click('Verify code');
    await wait('Create a password');
    await snap(18, 490);
    await page.getByLabel('New password', { exact: true }).fill('DemoRide1');
    const repeat = page.getByLabel('Repeat password', { exact: true });
    await repeat.fill('DemoRide2');
    await snap(20);
    await repeat.fill('DemoRide1');
    await snap(19);
    await back();
    await click('Send SMS code');
    await otp.waitFor();
    await snap(12, 420);
    await otp.fill('000000');
    await click('Verify number');
    await snap(13);
    await otp.fill('123456');
    await snap(14);
    await page.context().setOffline(true);
    await wait('You’re offline');
    await snap(76);
    await page.context().setOffline(false);
    await back();
    failed = 'network';
    await click('Send SMS code');
    await wait('Connection interrupted');
    await snap(77);
    await page.addInitScript(() => {
      window.androidBridge = {};
      window.Capacitor = {
        PluginHeaders: [
          {
            name: 'CapacitorHttp',
            methods: [{ name: 'request', rtype: 'promise' }],
          },
        ],
        nativePromise: async () => ({
          status: 200,
          data: { minimum: 999, url: 'https://example.org/update' },
        }),
      };
    });
    await page.reload();
    await wait('Update YesRide');
    await snap(78);
  }
  if (group === 'cash' || group === 'income') {
    await login();
    await nav('Wallet');
    await wait('Add funds');
    if (group === 'cash') {
      await snap(117, 460);
      const amount = page.getByLabel('Amount in EUR');
      await click('Add funds');
      await snap(120);
      await amount.fill('25.50');
      await snap(121);
      await click('Review request');
      await snap(124);
      await click('Request credit');
      await wait('Deposit requested');
      await pause();
      await dc('Transactions');
      await wait('Withdrawals');
      await back();
      await wait('Pending');

      const dep = data.deposits[0];
      dep.time = new Date(Date.now() + 10).toISOString();
      dep.receipt = 'Verified transfer';
      dep.resolvedAt = time;
      dep.status = 'paid';
      await refresh();
      await page.locator('.ledger').first().click();
      await snap(122);
      dep.status = 'rejected';
      dep.receipt = 'Transfer could not be verified';
      await refresh();
      await snap(123);
      await dc('Done');
      data.deposits = [];
      await refresh();
      await click('Withdraw');
      await snap(125);
      await amount.fill('1234');
      await snap(126);
      await amount.fill('25');
      await page.locator('[value=branch]').check();
      await snap(127);
      await click('Review request');
      await snap(128);
      await click('Confirm withdrawal');
      await wait('Withdrawal requested');
      await snap(129);
      await dc('Transactions');
      await wait('Withdrawals');
      const pay = data.payouts[0];
      pay.time = new Date(Date.now() + 100).toISOString();
      await refresh();
      await click('Withdrawals');
      if (narrow) await checkLargerFilters(130);
      await page.locator('.ledger').first().click();
      await snap(130);
      pay.forwardedAt = new Date().toISOString();
      await refresh();
      await snap(131);
      await dc('Done');
      await back();
      await wait('Withdraw');
      await snap(134, 490);
      data.wallet.held = 0;
      pay.resolvedAt = time;
      pay.status = 'paid';
      pay.receipt = 'Transfer · W-1847';
      await refresh();
      await snap(135);
      await page.locator('.paid-note').click();
      await snap(132);
      await dc('Done');
      pay.status = 'rejected';
      pay.receipt = 'Contact your branch to update your details';
      await refresh();
      await snap(136);
      await page.locator('.failed-note').click();
      await snap(133);
      await dc('Done');
      data.payouts = [];
      data.reminder = {
        dueAt: new Date(Date.now() + 86400000).toISOString(),
        description:
          'Confirm the branch payment with finance before the due date.',
        overdue: false,
      };
      await refresh();
      await snap(118);
      data.reminder = {
        ...data.reminder,
        dueAt: new Date(Date.now() - 86400000).toISOString(),
        overdue: true,
      };
      await refresh();
      await snap(119);
    }
    if (group === 'income') {
      await click('Earnings report');
      await wait('Bonuses');
      for (let i = 0; i < 2; i++) {
        if (i) await click('Monthly');
        await snap(137 + i * 5, 450);
        for (const [k, name] of [
          'Delivery pay',
          'Bonuses',
          'Deductions',
          'Penalties',
        ].entries()) {
          await click(name);
          await snap(138 + i * 5 + k);
        }
        await click('Penalties');
      }
      await page.locator('button.black').click();
      await snap(158);
      await click('Daily');
      await snap(159);
      await click('Back to report');
      for (const [g, id, count] of [
        ['Bonuses', 147, 2],
        ['Deductions', 150, 4],
        ['Penalties', 155, 2],
      ]) {
        await click(g);
        await page.locator('details[open]').getByText('View all').click();
        await snap(id);
        for (let j = 0; j < count; j++) {
          await page.locator('.ledger').nth(j).click();
          await snap(id + 1 + j);
          await dc('Done');
        }
        await click('Back to report');
      }
    }
  }
  if (group === 'help' || group === 'profile') {
    await login();
    await nav('Profile');
    await wait('Courier profile');
    if (group === 'help') {
      await click('Alerts');
      await snap(83, 490);
      data.notices = [];
      await refresh();
      await snap(82);
      await back();
      await click('Accessibility & settings');
      await snap(110, 510);
      await back();
      await click('Help & support');
      await snap(111, 510);
      await click('Payment');
      await snap(112);
      await page.locator('.faq button').first().click();
      await snap(113);
      await click('Contact support');
      await snap(114);
      await page
        .locator('textarea[name=body]')
        .fill(
          'Could you check the status of the withdrawal I requested on Monday?',
        );
      await snap(115);
      await click('Send request');
      await wait('Request received');
      await snap(116);
      await click('Back to map');
      await nav('Profile');
      await click('Delivery history');
      await wait('Delivered');
      await snap(100, 480);
      await click('Delivered');
      await snap(101);
      await click('Returned');
      await snap(102);
      await page.locator('.ledger').first().click();
      await snap(109);
      await click('‹ All deliveries');
      await click('All');
      const day = page.getByLabel('Delivery date');
      const local = (i) => {
        const d = new Date(Date.now() - 86400000 * i);
        return new Date(+d - d.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 10);
      };
      await day.fill(local(2));
      await snap(103);
      await click('Delivered');
      await snap(104);
      await day.fill(local(3));
      await click('Returned');
      await snap(105);
      await day.fill('2020-01-01');
      await snap(106);
      await click('Clear filters');
      await page.locator('.ledger').first().click();
      await snap(107);
      await click('Delivery feedback');
      await nav('4 stars');
      await snap(108);
    }
    if (group === 'profile') {
      await snap(84, 440);
      vehicle = 'car';
      link = 'INVITED';
      await refresh();
      await snap(85);
      await click('Sign out');
      await snap(86);
      await click('Stay');
      await page.locator('button.vehicle').click();
      await snap(87, 470);
      await back();
      await click('Courier profile');
      await snap(88, 470);
      await click('Verified mobile');
      await snap(90);
      await click('Got it');
      shift.status = 'PLANNED';
      await refresh();
      await click('Verified mobile');
      await snap(89);
      await click('Continue');
      await snap(91);
      await phone.fill('+436');
      await snap(92);
      await phone.fill('+436641234568');
      await snap(93);
      await click('Send code to ' + number);
      await otp.waitFor();
      await snap(94);
      await otp.fill('1234');
      await snap(95);
      await otp.fill('000000');
      await click('Verify current number');
      await snap(96);
      await otp.fill('123456');
      await snap(97);
      await click('Verify current number');
      await click('Send code to +436641234568');
      await otp.fill('654321');
      await snap(98);
      await click('Change number and sign out');
      await wait('Mobile number changed');
      await snap(99);
    }
  }
  if (group === 'map') {
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (_, fail) =>
        setTimeout(() => fail({ code: 1 }), 950);
      window.BarcodeDetector = class {
        async detect() {
          return [];
        }
      };
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement('canvas');
        c.width = c.height = 300;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#181818';
        ctx.fillRect(0, 0, 300, 300);
        return c.captureStream(10);
      };
    });
    shift.status = 'PLANNED';
    shift.canCheckIn = true;
    await login();
    await tiles();
    console.log('tiles', await page.locator('.leaflet-tile-loaded').count());
    await snap(25);
    await page.locator('.shift-strip button').first().click();
    await snap(21);
    await click('Scan kitchen QR');
    await snap(22);
    await click('Close camera');
    shift.canCheckIn = false;
    await refresh();
    await snap(23);
    link = 'SUSPENDED';
    await refresh();
    await snap(24);
    link = 'INVITED';
    await refresh();
    await snap(31);
    link = 'ACTIVE';
    await refresh();
    shift.canCheckIn = false;
    await refresh();
    await snap(30);
    shift.status = 'ACTIVE';
    waitTrip = true;
    await refresh();
    await snap(26);
    waitTrip = false;
    await wait('No open trips.');
    await snap(27);
    await nav('Schedule');
    await snap(29);
    await nav('Close');
    await snap(28);

    await nav('Find my location');
    await snap(34);
    await dc('Continue');
    await snap(33);
    await wait('Location unavailable');
    await snap(35);
    await click('Choose manually');
    await snap(36);
    await page.mouse.move(160, 280);
    await page.mouse.down();
    await page.mouse.move(200, 340, { steps: 10 });
    await page.mouse.up();
    await tiles();
    await snap(37);
    await pause(1150);
    await snap(38);
    await click('Use this point');
    await pause();
    await page.locator('.locate').click({ button: 'right' });
    await tiles();
    await snap(39);
    await nav('Cancel');
    await tiles();
    await snap(32);
    await nav('Offer rules');
    await snap(42);
    await click('Got it');
    shift.declineLimit = 4;
    shift.declinedCount = 1;
    await refresh();
    await nav('Offer rules');
    await snap(43);
    await click('Got it');
    shift.declinedCount = 3;
    await refresh();
    await snap(46);
    await dc('View rules');
    await snap(44);
    await click('Got it');
    shift.declinedCount = 4;
    await refresh();
    await snap(47);
    await dc('View rules');
    await snap(45);
    await click('Got it');
    shift.declinedCount = 0;
    await refresh();
    failed = 'shifts';
    await refresh();
    await snap(80);
    failed = '';
    await refresh();
    await page.context().setOffline(true);
    await snap(79);
    await page.context().setOffline(false);
    await refresh();
  }
  if (group === 'trip') {
    await page.addInitScript(() => {
      navigator.geolocation.getCurrentPosition = (success) =>
        success({ coords: { latitude: 48.203, longitude: 16.361 } });
    });
    status = 'OFFERED';
    await login();
    await nav('Find my location');
    await dc('Continue');
    await tiles();
    await snap(40);
    job.ready = false;
    job.offerUntil = new Date(Date.now() + 65000).toISOString();
    await refresh();
    await snap(41);
    job.ready = true;
    job.promisedAt = new Date(Date.now() + 3600000).toISOString();
    many = true;
    await refresh();
    await snap(65);
    await click('Review route');
    await snap(66);
    many = false;
    job.ready = false;
    job.promisedAt = new Date(Date.now() + 780000).toISOString();
    await refresh();
    await click('Accept trip');
    await wait('Assigned. Waiting for the kitchen.');
    await tiles();
    job.ready = true;
    job.pickupCodeUntil = new Date(Date.now() - 10000).toISOString();
    await refresh();
    await click('Ready to collect');
    await snap(56);
    await nav('Release delivery');
    await dc('Kitchen delay');
    await snap(57);
    await dc('Back');
    job.pickupCodeUntil = undefined;
    job.ready = true;
    await refresh();
    await click('Show route');
    await tiles();
    await snap(48);
    await nav('Release delivery');
    await snap(51);
    await dc('Vehicle issue');
    await snap(52);
    await dc('Back');
    await nav('Yespiz support');
    await snap(49);
    await nav('Close conversation');
    empty = false;
    await nav('Yespiz support');
    await snap(50);
    await nav('Close conversation');
    await click('Ready to collect');
    await snap(53);
    const pin = page.getByLabel('Pickup PIN');
    await pin.fill('000000');
    await click('Confirm pickup');
    await wait('Confirm pickup');
    await snap(55, 470);
    await pin.fill('123456');
    await snap(54);
    await click('Confirm pickup');
    await wait('Praterstraße 12');
    await tiles();
    await snap(58);
    await nav('Collapse trip');
    await snap(59, 430);
    await nav('Expand trip');
    await pause(340);

    await nav('Safety');
    await snap(63);
    await click('Emergency help');
    await snap(64, 520);
    await back();
    await wait('Praterstraße 12');
    await pause(460);
    const detail = () => page.locator('.more-trip').click();
    await detail();
    await snap(61, 520);
    await click('Payment details');
    await snap(62);
    await click('Hide payment');
    await detail();
    job.promisedAt = new Date(Date.now() - 120000).toISOString();
    await refresh();
    await snap(60);
    job.promisedAt = new Date(Date.now() + 480000).toISOString();
    job.delayMinutes = 10;
    await refresh();
    await snap(69);
    await click('Got it');
    await snap(67);
    await nav('Collapse trip');
    await snap(68, 450);
    await nav('Expand trip');
    await pause();
    await detail();
    await snap(70, 490);
    await click('Payment details');
    await snap(71);
    await detail();
    await click('Arrived at destination');
    await page.getByLabel('Customer PIN').fill('123456');
    await click('Confirm delivery');
    await wait('Back to map');
    await snap(72, 490);
    await nav('1 stars');
    await snap(73);
    await page
      .locator('textarea')
      .fill('The package was ready but finding the entrance took a while.');
    await snap(74);
    await nav('3 stars');
    await click('View details');
    await snap(75);
    await click('Back to map');
    job.id = 'second';
    job.delayMinutes = 0;
    status = 'ACCEPTED';
    await refresh();
    await wait('Ready to collect');
    status = 'DELIVERED';
    await refresh();
    await wait('Delivery no longer assigned');
    await tiles();
    await snap(81);
  }

  assert.deepEqual(errors, []);
  assert.equal(
    measurements.length,
    {
      auth: 24,
      sensors: 4,
      profile: 16,
      help: 19,
      map: 27,
      trip: 31,
      cash: 20,
      income: 23,
    }[group],
  );
  assert.deepEqual(
    measurements
      .filter((m) => m.widthOverflow > 2)
      .map((m) => [m.n, m.widthOverflow]),
    [],
  );
  console.log('PASS', group, measurements.length);
} catch (e) {
  console.error(
    String(e),
    calls.slice(-6),
    await page
      .locator('body')
      .innerText()
      .then((s) => s.slice(0, 380))
      .catch(() => ''),
  );
  await page
    .screenshot({ path: out + '/error-' + group + '.png' })
    .catch(() => {});
  process.exitCode = 1;
} finally {
  fs.writeFileSync(
    out + '/checks-' + group + '.json',
    JSON.stringify(measurements),
  );
  await browser.close();
  http.close();
}
