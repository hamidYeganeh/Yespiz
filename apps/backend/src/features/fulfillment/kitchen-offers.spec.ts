import { nextOffers } from './kitchen-offers.js';
const ids = Array.from({ length: 20 }, (_, i) => 'k' + i);
describe('Paid kitchen dispatch', () => {
  it('fills only the vacant slot after a decline and skips duplicate kitchens', () => {
    const first = nextOffers([], ['k0', ...ids], false);
    expect(first.map((x) => x.id)).toEqual(ids.slice(0, 5));
    const history = first.map((x, i) => ({
      branch_id: x.id,
      status: i === 2 ? 'DECLINED' : 'OPEN',
    }));
    expect(nextOffers(history, ids, false)).toEqual([{ id: 'k5', round: 2 }]);
  });
  it('caps at three groups of five, then allows a waitlist retry without repeating recent candidates', () => {
    const prior = ids
      .slice(0, 15)
      .map((branch_id) => ({ branch_id, status: 'EXPIRED' }));
    expect(nextOffers(prior.slice(0, 14), ids, false)).toEqual([
      { id: 'k14', round: 3 },
    ]);
    expect(nextOffers(prior, ids, false)).toEqual([]);
    expect(nextOffers(prior, ids, true).map((x) => x.id)).toEqual(
      ids.slice(15),
    );
  });
});
