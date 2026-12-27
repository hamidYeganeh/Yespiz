import { checkArea, geometry } from './market-geometry.js';
const square = (a: number, b: number): [number, number][] => [
  [a, a],
  [b, a],
  [b, b],
  [a, b],
  [a, a],
];
it('rejects degenerate, self-crossing and misplaced rings', () => {
  for (const coordinates of [
    [
      [
        [0, 0],
        [1, 1],
        [2, 2],
        [0, 0],
      ],
    ],
    [
      [
        [0, 0],
        [2, 2],
        [2, 0],
        [0, 2],
        [0, 0],
      ],
    ],
    [square(0, 5), square(6, 7)],
    [square(0, 5), square(1, 4), square(2, 3)],
  ]) {
    expect(geometry.safeParse({ type: 'Polygon', coordinates }).success).toBe(
      false,
    );
  }
});
it('keeps holes outside delivery coverage and allows separate components', () => {
  const city = [square(0, 10), square(4, 6)];
  expect(() => checkArea([square(3, 7)], city, [])).toThrow('OUTSIDE_CITY');
  expect(() =>
    checkArea([square(4, 6)], [square(0, 10)], [city]),
  ).not.toThrow();
  const coordinates = [[square(1, 3)], [square(7, 9)]];
  expect(
    geometry.safeParse({ type: 'MultiPolygon', coordinates }).success,
  ).toBe(true);
  expect(() => checkArea(coordinates, city, [])).not.toThrow();
});
