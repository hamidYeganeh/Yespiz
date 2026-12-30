import { syncBasket } from '../../application/src/features/payment/basket-sync.js';
import {
  rememberAppEntry,
  resumeMember,
  shoppingStorage,
  storageBlocked,
} from '../../application/src/lib/app-entry.js';
import {
  basketStorageKey as basket,
  configuredBasketKey as lines,
  importGuestCheckout,
  readBasket,
  readConfiguredBasket,
  hasGuestCheckout,
  priceConfiguredLine,
  subscribeBasket,
  addConfiguredLine,
  checkoutMarker,
  finishCheckout,
} from '../../application/src/features/payment/cart.js';

class Store {
  data = new Map<string, string>();
  fail = '';
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.fail && key.endsWith(this.fail)) throw Error('QuotaExceededError');
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}
const addresses = 'yespiz.profile.addresses',
  selected = 'yespiz.profile.delivery-address-id';
const draft = {
  id: 'draft-1',
  line: 'Street',
  name: 'Home',
  point: { lat: 48.2, lng: 16.3 },
};
const extra = {
  id: '2',
  quantity: 1,
  name: 'Pizza',
  unitPrice: 1700,
  toppings: [],
  removed: [],
  changes: { freshBasil: -1 },
};
let local: Store;
beforeEach(() => {
  local = new Store();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', new Store());
  vi.stubGlobal('window', new EventTarget());
  rememberAppEntry('guest');
  sessionStorage.setItem(addresses, JSON.stringify([draft]));
  sessionStorage.setItem(selected, JSON.stringify(draft.id));
  sessionStorage.setItem(basket, '{"2":2}');
  sessionStorage.setItem(lines, JSON.stringify([extra]));
  sessionStorage.setItem('browse-city', 'city-A');
});
afterEach(() => vi.unstubAllGlobals());
it('keeps a temporary guest basket when browser storage is denied', () => {
  vi.stubGlobal('sessionStorage', undefined);
  vi.stubGlobal('localStorage', undefined);
  expect(storageBlocked()).toBe(true);
  const store = shoppingStorage();
  try {
    store.setItem(basket, '{"2":3}');
    expect(readBasket()['2']).toBe(3);
    expect(local.data.size).toBe(0);
  } finally {
    store.removeItem(basket);
  }
});
function login() {
  localStorage.setItem(
    'yespiz.profile.account',
    '{"email":"client@example.org"}',
  );
  rememberAppEntry('member');
  return shoppingStorage();
}
it('keeps another tab signed in during a temporary refresh outage and retries', async () => {
  login();
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(
      Response.json({ account: { email: 'client@example.org' } }),
    );
  vi.stubGlobal('fetch', request);
  expect(await resumeMember()).toBe(false);
  expect(local.getItem('yespiz.session.present')).toBe('1');
  expect(await resumeMember()).toBe(true);
});
it('ends an expired session instead of retrying it indefinitely', async () => {
  login();
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({}, { status: 401 }));
  vi.stubGlobal('fetch', request);
  expect(await resumeMember()).toBe(false);
  expect(await resumeMember()).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
});
it('updates basket counters for another tab belonging to the same customer only', () => {
  login();
  const notify = vi.fn();
  const stop = subscribeBasket(notify);
  try {
    for (const owner of ['other', 'client']) {
      window.dispatchEvent(
        Object.assign(new Event('storage'), {
          key: 'yespiz.user.' + owner + '%40example.org:' + basket,
        }),
      );
    }
    expect(notify).toHaveBeenCalledTimes(1);
  } finally {
    stop();
  }
});
it.each([lines, 'basket-sync-v1'])(
  'reverts the entire remote restore if %s cannot be saved',
  async (key) => {
    const target = login();
    const response = async () =>
      Response.json({
        email: 'client@example.org',
        revision: 'v1',
        contents: {
          items: { '2': 3 },
          configuredItems: [{ ...extra, key: 'remote' }],
        },
      });
    vi.stubGlobal('fetch', vi.fn().mockImplementation(response));
    local.fail = key;
    await expect(syncBasket()).rejects.toThrow('QuotaExceededError');
    expect(target.getItem(basket)).toBeNull();
    expect(target.getItem(lines)).toBeNull();
    local.fail = '';
    await syncBasket();
    expect(readBasket()['2']).toBe(3);
    expect(readConfiguredBasket()).toMatchObject([extra]);
  },
);
it('counts identical customized pizzas restored from a different device against the same limit', () => {
  const target = login();
  target.setItem(
    lines,
    JSON.stringify([{ ...extra, key: 'server-id', quantity: 19 }]),
  );
  expect(addConfiguredLine(extra)).toBe('saved');
  expect(addConfiguredLine(extra)).toBe('limit');
  expect(readConfiguredBasket()).toMatchObject([{ quantity: 20 }]);
});
it('ignores a late response from a different account on a shared device', async () => {
  const target = login();
  vi.stubGlobal('fetch', async () => {
    local.setItem('yespiz.profile.account', '{"email":"second@example.org"}');
    return Response.json({
      email: 'client@example.org',
      revision: 'v1',
      contents: { items: { '2': 4 }, configuredItems: [] },
    });
  });
  await expect(syncBasket()).rejects.toMatchObject({ code: 'BASKET_CHANGED' });
  expect(target.getItem(basket)).toBeNull();
  expect(shoppingStorage().getItem(basket)).toBeNull();
});
it('keeps edits made between payment and the return from the provider', () => {
  const target = login();
  target.setItem(basket, '{"2":1}');
  sessionStorage.setItem('stripe-order:first', checkoutMarker());
  target.setItem(basket, '{"2":2}');
  finishCheckout('first');
  expect(readBasket()['2']).toBe(2);
  sessionStorage.setItem('stripe-order:second', checkoutMarker());
  finishCheckout('second');
  expect(target.getItem(basket)).toBeNull();
});
it('restores a remote cart and preserves concurrent edits on both devices', async () => {
  const target = login();
  const remote = (count: number) =>
    Response.json({
      email: 'client@example.org',
      revision: 'v' + count,
      contents: { items: { '2': count }, configuredItems: [] },
    });
  const request = vi
    .fn()
    .mockResolvedValueOnce(remote(3))
    .mockResolvedValueOnce(remote(4));
  vi.stubGlobal('fetch', request);
  await syncBasket();
  expect(readBasket()['2']).toBe(3);
  target.setItem(basket, '{"2":5}');
  await expect(syncBasket()).rejects.toMatchObject({ code: 'BASKET_CHANGED' });
  expect(readBasket()['2']).toBe(5);
  expect(request).toHaveBeenCalledTimes(2);
});
it('keeps cancelled guest checkout and merges only once after login', () => {
  importGuestCheckout();
  expect(readBasket()['2']).toBe(2);
  const target = login();
  target.setItem(basket, '{"2":3}');
  target.setItem(addresses, JSON.stringify([draft]));
  expect(importGuestCheckout()).toBeUndefined();
  expect(hasGuestCheckout()).toBe(false);
  importGuestCheckout();
  expect(readBasket()['2']).toBe(5);
  expect(readConfiguredBasket()).toMatchObject([extra]);
  expect(JSON.parse(target.getItem(addresses)!)).toEqual([draft]);
  expect(target.getItem(selected)).toBe(JSON.stringify(draft.id));
  expect(target.getItem('browse-city')).toBe('city-A');
});
it('does not partially move the pin when a quantity exceeds 20', () => {
  const target = login();
  target.setItem(basket, '{"2":19}');
  expect(importGuestCheckout()).toBe('limit');
  expect(target.getItem(addresses)).toBeNull();
  expect(readBasket()['2']).toBe(19);
  expect(hasGuestCheckout()).toBe(true);
  target.setItem(basket, '{"2":18}');
  expect(importGuestCheckout()).toBeUndefined();
  expect(readBasket()['2']).toBe(20);
});
it('rolls back earlier writes when storage fails and permits one clean retry', () => {
  const target = login();
  local.fail = selected;
  expect(importGuestCheckout()).toBe('unavailable');
  for (const key of [basket, lines, addresses, selected]) {
    expect(target.getItem(key)).toBeNull();
    expect(sessionStorage.getItem(key)).not.toBeNull();
  }
  local.fail = '';
  expect(importGuestCheckout()).toBeUndefined();
  expect(readBasket()['2']).toBe(2);
});
it('recalculates current extras for legacy and customized drafts without trusting saved money', () => {
  const rules = [
    { key: 'freshBasil' as const, remove: true, less: true, max: 2, cents: 75 },
  ];
  const line = {
    ...extra,
    key: 'draft',
    extraCents: 999,
    changes: undefined,
    toppings: ['freshBasil'],
  };
  expect(priceConfiguredLine(line, 1900, rules)?.unitPrice).toBe(1975);
  expect(
    priceConfiguredLine({ ...line, changes: { freshBasil: 2 } }, 2200, rules)
      ?.unitPrice,
  ).toBe(2350);
  expect(priceConfiguredLine(line, 1900, [])).toBeNull();
  expect(
    priceConfiguredLine({ ...line, removed: ['freshBasil'] }, 1900, rules),
  ).toBeNull();
});
