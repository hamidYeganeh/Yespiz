import { kitchenInstructions } from '../src/features/fulfillment/kitchen.js';

it('prints each ingredient once and preserves half, removal and extra portions', () => {
  expect(
    kitchenInstructions(['freshBasil', 'tomatoSauce', 'mozzarella', 'oil'], {
      toppings: ['mozzarella', 'mushrooms'],
      removed: ['tomatoSauce'],
      changes: {
        tomatoSauce: -2,
        freshBasil: -1,
        mozzarella: 2,
        mushrooms: 1,
        unused: 0,
      },
    }),
  ).toEqual([
    { key: 'freshBasil', change: -1 },
    { key: 'tomatoSauce', change: -2 },
    { key: 'mozzarella', change: 2 },
    { key: 'oil', change: 0 },
    { key: 'mushrooms', change: 1 },
  ]);
  expect(
    kitchenInstructions(['a'], { removed: ['a'], toppings: ['b'] }),
  ).toEqual([
    { key: 'a', change: -2 },
    { key: 'b', change: 1 },
  ]);
});
