import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import express from '../node_modules/express/index.js';

const out = resolve(process.env.QA_OUT || '../../tmp/privacy-qa');
mkdirSync(out, { recursive: true });
const site = express();
site.use(express.static(resolve(import.meta.dirname, '../../application/out-web')));
const http = site.listen(0, '127.0.0.1');
await once(http, 'listening');
const origin = 'http://127.0.0.1:' + http.address().port;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const width of [320, 1366]) {
    for (const locale of ['en', 'de-AT']) {
      const page = await browser.newPage({ viewport: { width, height: 820 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => new URL(route.request().url()).origin === origin
        ? route.continue() : route.abort());
      await page.addInitScript(lang => localStorage.setItem('yespiz-demo-language', lang), locale);
      const german = locale === 'de-AT';
      for (const route of ['privacy', 'delete-account']) {
        await page.goto(origin + '/' + route + '/');
        const name = route === 'privacy'
          ? (german ? 'Datenschutz' : 'Privacy')
          : (german ? 'Konto löschen' : 'Delete account');
        await page.getByRole('heading', { name, exact: true }).waitFor({ timeout: 7000 });
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        assert.equal(await page.locator('a[href*=".apk"]').count(), 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
        if (route === 'delete-account') {
          const link = page.getByRole('main').getByRole('link', { name: german ? 'Zur Löschung anmelden' : 'Sign in to request deletion' });
          const href = new URL(await link.getAttribute('href'), origin);
          assert.equal(href.searchParams.get('next'), '/delete-account');
          assert.equal(await page.locator('main input[type=checkbox]').count(), 0);
        }
        await page.screenshot({ path: resolve(out, [route, locale, width].join('-') + '.png'), fullPage: true });
      }
      assert.deepEqual(errors, []);
      console.log('PASS privacy and guest deletion', locale, width);
      await page.close();
    }
  }
} finally {
  await browser.close();
  http.close();
}
