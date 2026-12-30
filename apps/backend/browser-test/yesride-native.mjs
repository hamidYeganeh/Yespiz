// Run after cap sync. Exercise the exact bundled clients without sending SMS.
import { chromium } from 'playwright-core';
import express from 'express';
import { once } from 'node:events';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const [platform, root] of Object.entries({
    android: 'android/app/src/main/assets/public',
    ios: 'ios/App/App/public',
  })) {
    const site = express();
    site.use(
      express.static(resolve(import.meta.dirname, '../../yesride', root)),
    );
    const server = site.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const page = await browser.newPage({
        viewport: { width: 360, height: 800 },
      });
      page.setDefaultTimeout(7500);
      await page.addInitScript((os) => {
        if (os === 'android') window.androidBridge = {};
        else window.webkit = { messageHandlers: { bridge: {} } };
        window.Capacitor = {
          PluginHeaders: [
            {
              name: 'CapacitorHttp',
              methods: [{ name: 'request', rtype: 'promise' }],
            },
          ],
          nativePromise: async (name, method, request) => {
            window.sent = { name, method, request };
            return {
              status: 200,
              data: { challengeId: 'test', resendAt: new Date().toISOString() },
            };
          },
        };
      }, platform);
      await page.goto('http://127.0.0.1:' + server.address().port + '/');
      await page.locator('input[type=tel]').fill('+43 664 0123456');
      await page.getByText('Send SMS code').click();
      await page.locator('input[name=otp]').waitFor();
      const { name, method, request } = await page.evaluate(() => window.sent);
      assert.equal(name, 'CapacitorHttp');
      assert.equal(method, 'request');
      assert.equal(request.method, 'POST');
      assert.equal(request.data.phone, '+436640123456');
      assert.match(
        request.url,
        /^(https:\/\/[^/]+|http:\/\/localhost:7030)\/api\/v1\/courier\/auth\/otp$/,
      );
      assert.equal(request.disableRedirects, true);
      console.log(platform, 'bundled OTP form and mock native HTTP passed');
      await page.close();
    } finally {
      server.close();
    }
  }
} finally {
  await browser.close();
}
