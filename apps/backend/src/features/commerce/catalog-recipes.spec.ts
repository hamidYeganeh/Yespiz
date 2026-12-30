import { ConflictException } from '@nestjs/common';
import type { Request } from 'express';
import { Catalog } from './catalog.js';
import type { Database, Sql } from '../../database.js';

const cityId = '93ad3c94-039d-431c-b83e-4cf711172b28';
const release = { revision: 7, recipes: { pizza: [{ key: 'basil' }] } };

function readRecipes(revision?: string, rows = [release]) {
  const query = vi
    .fn<Sql['query']>()
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ id: cityId, currency: 'EUR' }] })
    .mockResolvedValueOnce({ rows })
    .mockResolvedValue({ rows: [] });
  const catalog = new Catalog({
    transaction: (work) => work({ query }),
  } as Database);
  const request: Pick<Request, 'query'> = { query: { cityId, revision } };
  const result = catalog.getRecipes(request as Request);
  return { result, query };
}

it('reads just the latest city recipes and revision after checking the city', async () => {
  const { result, query } = readRecipes('7');
  await expect(result).resolves.toEqual(release.recipes);
  expect(query).toHaveBeenCalledTimes(3);
  expect(query).toHaveBeenLastCalledWith(
    'SELECT revision,recipes FROM catalog_releases WHERE city_id=$1 ORDER BY revision DESC LIMIT 1',
    [cityId],
  );
});

it('rejects stale recipe revisions', async () => {
  await expect(readRecipes('6').result).rejects.toThrow(ConflictException);
});

it('uses revision zero and empty recipes before the first release', async () => {
  await expect(readRecipes(undefined, []).result).resolves.toEqual({});
  await expect(readRecipes('0', []).result).resolves.toEqual({});
  await expect(readRecipes('1', []).result).rejects.toThrow(ConflictException);
});
