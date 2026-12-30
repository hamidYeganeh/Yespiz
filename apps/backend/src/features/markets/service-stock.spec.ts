import { checkService } from './markets.js';

vi.mock('./delivery-zone.js', () => ({
  deliveryZone: async () => ({ id: 'zone', city_id: 'city', active: true }),
}));
vi.mock('../restaurants/schedule.js', () => ({
  openBranches: async () => [{ id: 'branch' }],
}));

async function check(items: Record<string, number>) {
  let stockQueries = 0;
  const query = async (text: string) => {
    if (text.includes('FROM branches'))
      return { rows: [{ id: 'branch', prep_minutes: 10 }] };
    if (text.includes('FROM catalog_releases')) {
      const pizza = { id: 'pizza', key: 'pizza', available: true, price: 500 };
      return { rows: [{ items: [pizza], revision: 1 }] };
    }
    if (text.includes('FROM branch_inventory')) stockQueries++;
    return { rows: [] };
  };
  const result = await checkService(
    { query },
    { point: { lat: 0, lng: 0 }, basket: { items, configuredItems: [] } },
  );
  expect(result).toMatchObject({
    status: 'BASKET_UNAVAILABLE',
    canCheckout: false,
  });
  return { unavailable: result.unavailable, stockQueries };
}

it('skips stock for a mixed basket rejected by the catalog', async () => {
  expect(await check({ pizza: 1, missing: 1 })).toEqual({
    unavailable: ['missing'],
    stockQueries: 0,
  });
});

it('checks stock when all basket items pass catalog validation', async () => {
  expect(await check({ pizza: 1 })).toEqual({
    unavailable: ['pizza'],
    stockQueries: 1,
  });
});
