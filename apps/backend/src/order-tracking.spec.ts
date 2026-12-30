import type { Request } from 'express';
import type { Database, Sql } from './database.js';
import { Orders } from './orders.js';

async function track(effective: string, ttl = 15) {
  const query = vi
    .fn<Sql['query']>()
    .mockResolvedValueOnce({
      rows: [
        { id: 'user', audience: 'account', email_verified_at: new Date() },
      ],
    })
    .mockResolvedValueOnce({
      rows: [
        {
          effective,
          snapshot: { promisedAt: '2026-01-01T10:00:00Z' },
          delay_minutes: 0,
        },
      ],
    })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({
      rows:
        effective === 'dispatched'
          ? [{ lat: 1, lng: 2, destination: { lat: 3, lng: 4 }, ttl }]
          : [],
    })
    .mockResolvedValue({ rows: [] });
  const orders = new Orders({
    transaction: (work) => work({ query }),
  } as Database);
  const request = {
    params: { reference: 'order' },
    get: () => 'Bearer ' + 'x'.repeat(32),
  };
  const result = await orders.tracking(request as unknown as Request);
  return { query, result };
}

it('skips both courier queries before dispatch', async () => {
  const { query, result } = await track('confirmed');
  expect(result.order.stage).toBe('accepted');
  expect(result).not.toHaveProperty('position');
  expect(query).toHaveBeenCalledTimes(3);
});

it('reads the customer-scoped position and incidents during dispatch', async () => {
  const { query, result } = await track('dispatched');
  expect(query).toHaveBeenCalledTimes(5);
  expect(query).toHaveBeenNthCalledWith(
    4,
    expect.stringContaining('FROM trip_position'),
    ['order', 'user'],
  );
  expect(result).toMatchObject({
    position: { lat: 1, lng: 2 },
    positionTtlMs: 15000,
  });
  expect((await track('dispatched', 0)).result).not.toHaveProperty('position');
});
