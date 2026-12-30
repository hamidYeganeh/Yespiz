import { checkService } from './markets.js';
import { openBranches } from '../restaurants/schedule.js';
import type { Sql } from '../../database.js';

vi.mock('./delivery-zone.js', () => ({
  deliveryZone: async () => ({ id: 'zone', city_id: 'city', active: true }),
}));
vi.mock('../restaurants/schedule.js', () => ({ openBranches: vi.fn() }));

it.each([
  { free: [1, 1, 1, 1, 1], reads: 2, status: 'AVAILABLE' },
  { free: [0, 1, 1], reads: 4, status: 'AVAILABLE' },
  { free: [0, 0], reads: 4, status: 'NO_CAPACITY' },
  { free: [], reads: 0, status: 'CLOSED' },
  { free: [1, 1], reads: 4, status: 'BASKET_UNAVAILABLE', basket: true },
])('checks $reads oven queries for $free ($status)', async (example) => {
  const { free, reads, status } = example;
  vi.mocked(openBranches).mockResolvedValue(free.map((_, id) => ({ id })));
  let ovenQueries = 0;
  const sql: Sql = {
    async query(text, values) {
      if (text.includes('FROM branches b')) {
        ovenQueries++;
        const id = Number(values?.[0]);
        return {
          rows: [{ id, prep_minutes: 10, ovens: [{ capacity: free[id] }] }],
        };
      }
      if (text.includes('FROM oven_queue')) ovenQueries++;
      return { rows: [] };
    },
  };
  const result = await checkService(sql, {
    point: { lat: 0, lng: 0 },
    basket: example.basket
      ? { items: { pizza: 1 }, configuredItems: [] }
      : undefined,
  });
  expect(result).toMatchObject({ status, canCheckout: status === 'AVAILABLE' });
  expect(ovenQueries).toBe(reads);
});
