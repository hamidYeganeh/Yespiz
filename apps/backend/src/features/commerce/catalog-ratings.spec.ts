import { published } from './catalog.js';

it('matches grouped votes to each item without changing catalog order', async () => {
  const items = ['a', 'b', 'c'].map((id) => ({
    id,
    key: id,
    ratingCount: 0,
    starCounts: [0, 0, 0, 0, 0],
  }));
  const totals = [
    { product_id: 'a', stars: 5, votes: 2 },
    { product_id: 'b', stars: 1, votes: 4 },
    { product_id: 'removed', stars: 5, votes: 9 },
    { product_id: 'a', stars: 4, votes: 1 },
  ];
  const sql = {
    query: async (text: string) => ({
      rows: text.includes('product_reviews') ? totals : [{ items }],
    }),
  };
  const menu = await published(sql, 'city');
  expect(
    menu.items.map(({ id, rating, ratingCount, starCounts }) => [
      id,
      rating,
      ratingCount,
      starCounts,
    ]),
  ).toEqual([
    ['a', 4.7, 3, [2, 1, 0, 0, 0]],
    ['b', 1, 4, [0, 0, 0, 0, 4]],
    ['c', 0, 0, [0, 0, 0, 0, 0]],
  ]);
});
