import {
  attachOvenCapacities,
  peakUsage,
  deliveryMinutes,
  selectKitchen,
} from './oven-queue.js';

it('reads queue windows together and keeps occupancy separate by branch', async () => {
  const query = vi.fn(async () => ({
    rows: [
      {
        branch_id: 'a',
        units: 3,
        starts_at: new Date(0),
        ends_at: new Date(20),
      },
      {
        branch_id: 'a',
        units: 2,
        starts_at: new Date(10),
        ends_at: new Date(30),
      },
      {
        branch_id: 'b',
        units: 1,
        starts_at: new Date(0),
        ends_at: new Date(10),
      },
    ],
  }));
  const unconfigured = { id: 'd', prepMinutes: null };
  await attachOvenCapacities({ query }, [unconfigured], new Date(0));
  expect(query).not.toHaveBeenCalled();
  const branches = [
    { id: 'a', prepMinutes: 1, ovens: [{ capacity: 4 }] },
    unconfigured,
    { id: 'b', prepMinutes: 2, ovens: [{ capacity: 2 }, { capacity: 3 }] },
    { id: 'c', prepMinutes: 3, ovens: [{ capacity: 6 }] },
  ];
  await attachOvenCapacities({ query }, branches, new Date(0));
  expect(query).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith(expect.any(String), [
    ['a', 'b', 'c'],
    [new Date(60000), new Date(120000), new Date(180000)],
    new Date(0),
  ]);
  expect(unconfigured).not.toHaveProperty('capacity');
  expect(branches).toMatchObject([
    { capacity: { used: 5, free: 0, end: new Date(60000) } },
    { id: 'd' },
    { capacity: { used: 1, free: 4, end: new Date(120000) } },
    { capacity: { used: 0, free: 6, end: new Date(180000) } },
  ]);
});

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
