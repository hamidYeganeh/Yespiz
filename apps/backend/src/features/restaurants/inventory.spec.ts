import { matchStock, ingredientTotals } from './stock.js';
import { calculateBasket } from '../commerce/basket.js';
it('reserves shared half portions across standard, reduced, removed and extra ingredients', () => {
  const catalog = {
    items: ['a', 'b'].map((id) => ({
      id,
      available: true,
      key: id,
      ingredients: ['cheese'],
      price: 1000,
    })),
    recipes: {
      b: [{ key: 'cheese', max: 2, remove: true, less: true, cents: 100 }],
    },
  } as unknown as Parameters<typeof calculateBasket>[1];
  const checked = calculateBasket(
    {
      items: { a: 2 },
      configuredItems: [-1, -2, 2].map((change) => ({
        id: 'b',
        quantity: 1,
        toppings: [],
        removed: [],
        changes: { cheese: change },
      })),
    },
    catalog,
  );
  expect(checked.unavailable).toEqual([]);
  expect(ingredientTotals(checked.demand)).toEqual({ cheese: 11 });
  expect(checked.subtotal).toBe(5200);
});
it('rejects split baskets, sums repeated products and checks extras per branch', () => {
  const demand = [
    { id: '2', quantity: 1, extras: ['basil'] },
    { id: '2', quantity: 2, extras: [] },
    { id: 'water', quantity: 1, extras: [] },
  ];
  const pizza = {
    product_id: '2',
    branch_id: 'A',
    remaining: 3,
    disabled_extras: [],
  };
  const water = {
    product_id: 'water',
    branch_id: 'B',
    remaining: null,
    disabled_extras: [],
  };
  expect(matchStock([pizza, water], demand)).toEqual([]);
  const both = [pizza, { ...water, branch_id: 'A' }];
  expect(matchStock(both, demand)).toEqual(['A']);
  expect(matchStock([{ ...pizza, remaining: 2 }, both[1]], demand)).toEqual([]);
  expect(
    matchStock([{ ...pizza, disabled_extras: ['basil'] }, both[1]], demand),
  ).toEqual([]);
});
