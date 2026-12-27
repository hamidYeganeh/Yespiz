import {
  rememberAppEntry,
  shoppingStorage,
} from '../../application/src/lib/app-entry';
import {
  basketStorageKey as basket,
  configuredBasketKey as lines,
  importGuestCheckout,
  readBasket,
  readConfiguredBasket,
  hasGuestCheckout,
  priceConfiguredLine,
} from '../../application/src/app/payment/cart';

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
function login() {
  localStorage.setItem(
    'yespiz.profile.account',
    '{"email":"client@example.org"}',
  );
  rememberAppEntry('member');
  return shoppingStorage();
}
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
