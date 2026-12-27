import { matchStock } from './stock.js';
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
