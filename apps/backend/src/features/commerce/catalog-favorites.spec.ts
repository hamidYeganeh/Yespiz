import { NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import { Catalog } from './catalog.js';
import type { Database } from '../../database.js';

it.each([true, false])(
  'checks favorite eligibility without fetching reviews (available=%s)',
  async (available) => {
    const item = { id: 'pizza', key: 'pizza', available };
    const queries: string[] = [];
    const query = async (text: string) => {
      queries.push(text);
      if (text.includes('FROM sessions'))
        return {
          rows: [
            { id: 'user', audience: 'account', email_verified_at: new Date() },
          ],
        };
      if (text.includes('FROM markets c'))
        return { rows: [{ id: 'city', currency: 'EUR' }] };
      if (text.includes('FROM catalog_releases'))
        return { rows: [{ items: [item] }] };
      if (text.includes('FROM favorite_items'))
        return { rows: [{ product_id: item.id }] };
      return { rows: [] };
    };
    const catalog = new Catalog({
      transaction: (work) => work({ query }),
    } as Database);
    const result = catalog.save({
      params: { itemId: item.id },
      query: {},
      get: () => 'Bearer ' + 'x'.repeat(32),
    } as unknown as Request);
    if (available) await expect(result).resolves.toEqual({ ids: [item.id] });
    else await expect(result).rejects.toThrow(NotFoundException);
    expect(queries.some((q) => q.includes('INSERT INTO favorite_items'))).toBe(
      available,
    );
    expect(
      queries.filter((q) => /FROM (catalog_releases|product_reviews)/.test(q)),
    ).toHaveLength(1);
  },
);
