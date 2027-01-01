import { calculateBasket } from './basket.js';
import { published, publishedRelease } from './catalog.js';

it('skips reviews for internal catalog reads and preserves basket results', async () => {
  const query = vi.fn(async (statement: string) => {
    if (statement.includes('FROM product_reviews'))
      return { rows: [{ product_id: 'p', stars: 4, votes: 3 }] };
    return {
      rows: [
        {
          revision: '7',
          recipes: { p: [{ key: 'basil', max: 1, cents: 50 }] },
          items: [
            {
              id: 'p',
              key: 'pizza',
              available: true,
              price: 800,
              ratingCount: 0,
              starCounts: [0, 0, 0, 0, 0],
            },
            { id: 'invalid-drink', packaging: null },
          ],
        },
      ],
    };
  });
  const internal = await publishedRelease({ query }, 'city');
  expect(query).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining('FROM catalog_releases'),
    ['city'],
  );
  expect(internal.revision).toBe(7);
  expect(internal.items.map((item) => item.id)).toEqual(['p']);

  query.mockClear();
  const menu = await published({ query }, 'city');
  expect(query).toHaveBeenCalledTimes(2);
  expect(menu.items[0]).toMatchObject({ rating: 4, ratingCount: 3 });
  const basket = {
    items: {},
    configuredItems: [
      { id: 'p', quantity: 2, toppings: ['basil'], removed: [] },
    ],
  };
  expect(calculateBasket(basket, internal)).toEqual(
    calculateBasket(basket, menu),
  );
  expect(calculateBasket(basket, internal).subtotal).toBe(1700);
  const listing = { ...internal, items: internal.items.map(item => ({ ...item, listed: true, available: false })) };
  expect(calculateBasket(basket, listing, 'save').subtotal).toBe(1700);
  expect(calculateBasket(basket, listing).unavailable).toEqual(['p']);
});

it('does not aggregate reviews without a release', async () => {
  const query = vi.fn(async () => ({ rows: [] }));
  expect(await published({ query }, 'city')).toEqual({
    items: [],
    recipes: {},
    revision: 0,
  });
  expect(query).toHaveBeenCalledTimes(1);
});
