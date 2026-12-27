import {
  menu,
  drinks,
  ingredientLabels,
} from '../../application/src/shared/base-menu.ts';
import {
  defaults,
  validRules,
} from '../../application/src/shared/recipe-rules.ts';
import type { Sql } from '../src/database.js';
import { storeDrafts } from './store-drafts.ts';

export function catalogEntries() {
  const products = [...menu, ...drinks];
  const ids = new Set<string>();
  const entries = products.map((p, ordinal) => {
    if (ids.has(p.id)) throw Error('Duplicate menu ID ' + p.id);
    ids.add(p.id);
    const pizza = 'ingredients' in p;
    const rules = pizza ? defaults(p) : [];
    if (pizza && !validRules(p, rules, ingredientLabels))
      throw Error('Invalid recipe ' + p.id);
    const price = pizza ? Math.round(p.price * 100) : p.price;
    if (!Number.isSafeInteger(price) || price < 1 || price > 99999)
      throw Error('Invalid price ' + p.id);
    const source = {
      ...p,
      price,
      ...(pizza && p.originalPrice !== undefined
        ? { originalPrice: Math.round(p.originalPrice * 100) }
        : {}),
    };
    return {
      id: p.id,
      ordinal,
      kind: pizza ? 'pizza' : 'drink',
      source,
      rules,
    };
  });
  return entries;
}

export async function importCatalog(sql: Sql) {
  return storeDrafts(sql, catalogEntries());
}
