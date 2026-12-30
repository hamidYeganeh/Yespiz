import { peakUsage, deliveryMinutes, selectKitchen } from './oven-queue.js';
it('counts simultaneous occupancy without summing back-to-back orders', () => {
  const slot = (start: number, end: number, units: number) => ({
    starts_at: new Date(start),
    ends_at: new Date(end),
    units,
  });
  expect(peakUsage([])).toBe(0);
  expect(peakUsage([slot(0, 30, 4), slot(30, 60, 6), slot(10, 40, 2)])).toBe(8);
});

it('routes six pizzas as one order to the kitchen with spare space', () => {
  const alternate = { free: 8, minutes: 75 };
  for (const busy of [4, 5]) {
    const near = { free: 4 + 6 - busy, minutes: 60 };
    expect(selectKitchen([near, alternate], 6)).toBe(alternate);
  }
  expect(selectKitchen([{ free: 5, minutes: 60 }], 6)).toBeUndefined();
  expect(deliveryMinutes(5, 15, 20)).toBe(35);
  expect(deliveryMinutes(6, 15, 20)).toBe(60);
  expect(deliveryMinutes(6, 50, 25)).toBe(75);
});
