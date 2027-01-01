import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

// The account and session are created through OTP and registration in roles.e2e.
// Keep the cookie on the ephemeral test server. No intercepted API responses.
export async function checkout(url, token, account, home) {
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
    await page.context().addCookies([{ url, name: 'yespiz_session', value: token, httpOnly: true }]);
    await page.addInitScript(({ account, home, url }) => {
      if (location.origin !== url || sessionStorage.getItem('yespiz-app-entered')) return;
      const prefix = 'yespiz.user.' + encodeURIComponent(account.email) + ':';
      sessionStorage.setItem('yespiz-app-entered', '1');
      localStorage.setItem('yespiz.session.present', '1');
      localStorage.setItem('yespiz.profile.account', JSON.stringify(account));
      localStorage.setItem(prefix + 'yespiz.profile.addresses', JSON.stringify([home]));
      localStorage.setItem(prefix + 'yespiz.profile.delivery-address-id', JSON.stringify(home.id));
    }, { account, home, url });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => {
      if (r.status() >= 400) errors.push([new URL(r.url()).pathname, r.status()]);
    });
    const response = path => page.waitForResponse(r =>
      r.url() === url + '/api/v1/' + path && r.request().method() === 'POST');
    try {
      await page.goto(url + '/menu/');
      await page.locator('.browse-list [data-pizza-id="2"] a').first().click();
      await page.locator('.pantry-actions .primary-action').first().click();
      await page.locator('.pantry-summary button').first().waitFor();
      await page.goto(url + '/payment/');
      const submit = page.getByRole('button', { name: 'Review order', exact: true });
      await submit.waitFor();
      const [match, quote] = await Promise.all([
        response('checkout/match-requests'), response('checkout/quotes'), submit.click(),
      ]);
      assert.equal(match.status(), 200);
      assert.equal(quote.status(), 200);
      const [order] = await Promise.all([
        response('orders'),
        page.getByRole('button', { name: /Place order and pay on delivery/ }).click(),
      ]);
      assert.equal(order.status(), 200);
      const waitingOrder = await order.json();
      await page.waitForURL('**/orders/details/?ref=' + waitingOrder.reference);
      await page.getByText('Cash on delivery', { exact: true }).first().waitFor();
      assert.deepEqual(errors, []);
      return { temporary: await match.json(), waitingQuote: await quote.json(), waitingOrder };
    } catch (error) {
      console.error(new URL(page.url()).pathname, errors, (await page.locator('body').innerText()).slice(-400));
      throw error;
    }
  } finally {
    await browser.close();
  }
}
