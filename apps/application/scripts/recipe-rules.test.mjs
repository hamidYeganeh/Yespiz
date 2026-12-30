import test from "node:test";
import assert from "node:assert/strict";
import { menu, ingredientLabels } from "../src/shared/base-menu.ts";
import { adjustable, changeKey, defaults, quote, reusableRecipes, steps, validRules } from "../src/shared/recipe-rules.ts";

const funghi = menu.find(item => item.key === "funghi");
const rules = defaults(funghi);

test("reuse only a completed menu's recipes for the same city and revision", () => {
  const recipes = { [funghi.id]: rules };
  const current = { items: [funghi], failed: false, cityId: "vienna", revision: 3, recipes };
  assert.equal(reusableRecipes(current, "vienna", 3), recipes);
  assert.equal(reusableRecipes(current, "vienna", 4), undefined);
  assert.equal(reusableRecipes(current, "graz", 3), undefined);
  assert.equal(reusableRecipes({ ...current, items: null }, "vienna", 3), undefined);
  assert.equal(reusableRecipes({ ...current, failed: true }, "vienna", 3), undefined);
});

test("each pizza has unique rules and no fixed dough controls", () => {
  for (const item of menu) {
    const rows = defaults(item);
    assert.ok(validRules(item, rows, ingredientLabels), item.key);
    assert.equal(rows.some(rule => rule.key === "pizzaDough" && adjustable(rule)), false);
    assert.equal(quote(rows, {}), 0);
  }
});

test("permissions skip disabled levels and enforce maximums", () => {
  const mushroom = rules.find(r => r.key === "freshMushrooms");
  assert.deepEqual(steps({ ...mushroom, remove: false, max: 1 }), [-1, 0, 1]);
  assert.deepEqual(steps({ ...mushroom, less: false, max: 0 }), [-2, 0]);
  const locked = { ...mushroom, remove: false, less: false, max: 0 };
  assert.equal(adjustable(locked), false);
  assert.equal(quote([locked], { freshMushrooms: -2 }), null);
  assert.equal(quote(rules, { freshBasil: -1 }), null);
  assert.equal(quote(rules, { freshBasil: 4 }), null);
  assert.equal(quote(rules, { banana: 1 }), null);
});

test("only additional portions are charged and basket identity includes reductions", () => {
  assert.equal(quote(rules, { freshMushrooms: -2, freshBasil: 1 }), 50);
  assert.equal(quote(rules, { freshMushrooms: -1, mozzarella: 2 }), 300);
  assert.deepEqual(changeKey({ freshBasil: 1, freshMushrooms: -2 }), changeKey({ freshMushrooms: -2, freshBasil: 1 }));
  assert.notDeepEqual(changeKey({ freshMushrooms: -2 }), changeKey({ freshMushrooms: -1 }));
});

test("reject malformed prices, missing ingredients, duplicates and removal of optional extras", () => {
  for (const invalid of [rules.slice(1), [...rules, rules[0]],
    rules.map(r => ({ ...r, cents: -1 })), rules.map(r => ({ ...r, max: 7 })),
    rules.map(r => ({ ...r, remove: true }))]) {
    assert.equal(validRules(funghi, invalid, ingredientLabels), false);
  }
});
