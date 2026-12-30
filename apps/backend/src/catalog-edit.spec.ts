import { NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import { Catalog } from './catalog.js';
import { bump } from './catalog-city.js';
import type { Database, Sql } from './database.js';

vi.mock('./access.js', () => ({ actor: () => 'admin', bearer: vi.fn() }));
vi.mock('./catalog-city.js', () => ({
  catalogCity: () => ({ id: 'city' }),
  ensureDraft: () => 1,
  seedDraft: vi.fn(),
  bump: vi.fn(),
}));

function edit(action: string, body: unknown, id = 'a') {
  vi.mocked(bump).mockClear();
  const drafts = ['a', 'b'].map((key) => ({
    id: key,
    source: { id: key, key, ingredients: [] },
    rules: [],
    approved_price: 100,
    enabled: false,
  }));
  const query = vi.fn(async (sql: string, values?: unknown[]) => {
    if (sql.startsWith('SELECT')) {
      return {
        rows:
          values?.length === 2
            ? drafts.filter((d) => d.id === values[1])
            : drafts,
      };
    }
    const row = drafts[0];
    if (action === 'price') row.approved_price = Number(values?.[1]);
    if (action === 'review') row.enabled = Boolean(values?.[3]);
    return { rows: sql.includes('RETURNING') ? [row] : [] };
  });
  const controller = new Catalog({
    transaction: (work: (sql: Sql) => unknown) => work({ query }),
  } as unknown as Database);
  const result = controller.update({
    method: 'PUT',
    path: '/items/' + id + '/' + action,
    params: { id },
    body,
  } as unknown as Request);
  return { query, result };
}

it.each([
  ['price', { price: 250 }, { price: 250 }],
  [
    'review',
    { expectedVersion: 1, allergens: [], crossContact: 'none', enabled: true },
    { available: true },
  ],
] as const)(
  'returns the updated %s without rereading all drafts',
  async (action, body, expected) => {
    const { query, result } = edit(action, body);
    expect(await result).toMatchObject({ id: 'a', ...expected });
    expect(query).toHaveBeenCalledTimes(2);
    expect(query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('WHERE city_id=$1 AND id=$2'),
      ['city', 'a'],
    );
    expect(bump).toHaveBeenCalledWith(expect.anything(), 'city');
  },
);

it('keeps the complete recipe response', async () => {
  const { result } = edit('recipes', { id: 'a', rules: [], previous: [] });
  expect(await result).toEqual({ a: [], b: [] });
});

it('rejects unknown drafts before editing', async () => {
  const { query, result } = edit('price', { price: 100 }, 'missing');
  await expect(result).rejects.toThrow(NotFoundException);
  expect(query).toHaveBeenCalledTimes(1);
});
