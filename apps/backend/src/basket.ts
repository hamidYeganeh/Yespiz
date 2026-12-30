import { z } from 'zod';
import type { publishedRelease } from './catalog.js';
import type { Demand } from './stock.js';

const quantity = z.number().int().min(1).max(20);
const ids = z
  .array(z.string().min(1))
  .max(100)
  .refine((a) => a.length === new Set(a).size);
export const basketInput = z
  .strictObject({
    items: z.record(z.string().min(1), quantity),
    configuredItems: z
      .array(
        z.strictObject({
          id: z.string().min(1),
          quantity,
          size: z.string().optional(),
          toppings: ids,
          removed: ids,
          changes: z
            .record(z.string(), z.number().int().min(-2).max(3))
            .optional(),
        }),
      )
      .max(50),
  })
  .refine((data) => {
    const n = Object.keys(data.items).length + data.configuredItems.length;
    return n > 0 && n <= 50;
  });
type Rule = {
  key: string;
  max: number;
  remove: boolean;
  less: boolean;
  cents: number;
};
export function calculateBasket(
  basket: z.infer<typeof basketInput>,
  catalog: Awaited<ReturnType<typeof publishedRelease>>,
) {
  const demand: Demand[] = [];
  const lines: {
    id: string;
    quantity: number;
    unitPrice: number;
    extraCents: number;
  }[] = [];
  const unavailable = new Set<string>();
  const options = catalog.recipes as Record<string, Rule[]>;
  const items = new Map(catalog.items.map((item) => [item.id, item]));
  const simple = Object.entries(basket.items).map(([id, quantity]) => ({
    id,
    quantity,
    toppings: [] as string[],
    removed: [] as string[],
    size: undefined,
    changes: undefined,
  }));
  let subtotal = 0,
    pizzas = 0;
  for (const line of [...simple, ...basket.configuredItems]) {
    const product = items.get(line.id);
    if (!product?.available || (line.size && line.size !== product.size)) {
      unavailable.add(line.id);
      continue;
    }
    const rules = options[line.id] ?? [];
    const changes = new Map<string, number>(Object.entries(line.changes ?? {}));
    for (const key of line.removed) {
      if (
        line.toppings.includes(key) ||
        (line.changes && changes.get(key) !== -2)
      )
        unavailable.add(line.id);
      changes.set(key, -2);
    }
    for (const key of line.toppings) {
      if (line.changes && (changes.get(key) ?? 0) <= 0)
        unavailable.add(line.id);
      if (!line.changes) changes.set(key, 1);
    }
    const extras: string[] = [];
    let extraCents = 0;
    for (const [key, value] of changes) {
      const rule = rules.find((r) => r.key === key);
      if (
        !rule ||
        value > rule.max ||
        (value === -1 && !rule.less) ||
        (value === -2 && !rule.remove)
      ) {
        unavailable.add(line.id);
        continue;
      }
      if (value > 0) {
        extraCents += value * rule.cents;
        extras.push(key);
      }
    }
    if (product.key) pizzas += line.quantity;
    const unitPrice = product.price + extraCents;
    subtotal += unitPrice * line.quantity;
    lines.push({ id: line.id, quantity: line.quantity, unitPrice, extraCents });
    demand.push({ id: line.id, quantity: line.quantity, extras });
  }
  return { lines, demand, pizzas, subtotal, unavailable: [...unavailable] };
}
