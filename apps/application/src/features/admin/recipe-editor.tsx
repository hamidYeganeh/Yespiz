import { Choice } from "@/features/shared/Choice";
import { Button as UiButton, Input as UiInput } from "@heroui/react";
import { useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { ingredientLabels, type Ingredient, type MenuItem } from "@/shared/base-menu";
import { adjustable, defaultRule, defaults, type Rule } from "@/shared/recipe-rules";
import { saveRules, useRecipes } from "@/shared/demo-recipes";

export function RecipeEditor({ item }: { item: MenuItem }) {
  const { recipes, status } = useRecipes();
  const saved = recipes[item.id];
  const [draft, setDraft] = useState<{ rules: Rule[]; previous: Rule[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [prices, setPrices] = useState<Partial<Record<Ingredient, string>>>({});
  const rules = draft?.rules ?? saved;
  const available = (Object.keys(ingredientLabels) as Ingredient[]).filter(
    (key) => key !== "pizzaDough" && !rules.some((rule) => rule.key === key),
  );
  const [addition, choose] = useState<Ingredient | "">("");
  function edit(next: Rule[]) {
    setDraft({ rules: next, previous: draft?.previous ?? saved });
    setMessage("");
  }
  function update(key: Ingredient, patch: Partial<Rule>) {
    edit(rules.map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)));
  }
  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      await saveRules(item.id, rules, draft.previous);
      setMessage(status === "local" ? "Saved on this device." : "Saved to the demo service.");
      setDraft(null);
      setPrices({});
    } catch (error) {
      setMessage(
        error instanceof Error && error.message === "conflict"
          ? "Another edit was saved. Discard your draft to load the latest settings."
          : "Could not save. Check the service and portion prices.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="recipe-editor" disabled={busy || status === "loading"}>
      <h3>Pizza customization</h3>
      <p>
        Enable only the changes customers can make. Set extra portions to 0 to disable the plus button. Leave
        all options off for a fixed ingredient.
      </p>
      {rules.map((rule) => {
        const { key } = rule;
        const name = ingredientLabels[key][0];
        const included = item.ingredients.includes(key);
        return (
          <fieldset className="recipe-rule" key={key} aria-label={name}>
            <div>
              <strong>{name}</strong>
              <small>{included ? (adjustable(rule) ? "Included" : "Fixed") : "Optional"}</small>
              {!included && (
                <UiButton
                  data-yp-control=""
                  type="button"
                  aria-label={"Delete option " + name}
                  onPress={() => edit(rules.filter((row) => row.key !== key))}
                >
                  <Trash2 size={16} />
                </UiButton>
              )}
            </div>
            {key !== "pizzaDough" && (
              <>
                {included && (
                  <div>
                    {(["remove", "less"] as const).map((field) => (
                      <label key={field}>
                        <UiInput
                          data-yp-control=""
                          type="checkbox"
                          checked={rule[field]}
                          onChange={(event) => update(key, { [field]: event.target.checked })}
                        />
                        {field === "remove" ? "Remove" : "Half portion"}
                      </label>
                    ))}
                  </div>
                )}
                <div>
                  <Choice
                    value={rule.max}
                    onChange={(selectedValue) => {
                      const max = Number(selectedValue);
                      if (!max && !Number.isInteger(rule.cents)) {
                        setPrices({ ...prices, [key]: undefined });
                        update(key, { max, cents: 0 });
                      } else update(key, { max });
                    }}
                    label="Max extra portions"
                    options={[...(included ? [0, 1, 2, 3] : [1, 2, 3]).map((n) => ({ id: n, label: n }))]}
                  />
                  {!!rule.max && (
                    <label>
                      EUR per portion
                      <UiInput
                        data-yp-control=""
                        inputMode="decimal"
                        aria-invalid={!Number.isInteger(rule.cents)}
                        value={prices[key] ?? (rule.cents / 100).toFixed(2)}
                        onChange={(e) => {
                          const value = e.target.value.replace(",", ".");
                          setPrices({ ...prices, [key]: value });
                          update(key, {
                            cents: /^\d{1,2}(\.\d{0,2})?$/.test(value)
                              ? Math.round(Number(value) * 100)
                              : NaN,
                          });
                        }}
                      />
                    </label>
                  )}
                </div>
              </>
            )}
          </fieldset>
        );
      })}
      {!!available.length && (
        <div className="recipe-add">
          <Choice
            aria-label="Optional ingredient"
            value={addition}
            onChange={(selectedValue) => choose(selectedValue as Ingredient)}
            options={[
              { id: "", label: "Choose an extra…" },
              ...available.map((key) => ({ id: key, label: ingredientLabels[key][0] })),
            ]}
          />
          <UiButton
            data-yp-control=""
            type="button"
            isDisabled={!addition}
            onPress={() => {
              if (addition) {
                edit([...rules, defaultRule(addition, false)]);
                setPrices({ ...prices, [addition]: undefined });
              }
              choose("");
            }}
          >
            <Plus size={16} />
            Add
          </UiButton>
        </div>
      )}
      <div className="recipe-save">
        <UiButton
          data-yp-control=""
          type="button"
          onPress={() => {
            setMessage("");
            setDraft(null);
            setPrices({});
            choose("");
          }}
          isDisabled={!draft}
        >
          Discard
        </UiButton>
        <UiButton
          data-yp-control=""
          type="button"
          onPress={() => {
            edit(defaults(item));
            setPrices({});
            choose("");
          }}
        >
          Defaults
        </UiButton>
        <UiButton data-yp-control="" type="button" onClick={save} isDisabled={!draft || status === "offline"}>
          <Check size={16} /> Save rules
        </UiButton>
      </div>
      <small role="status">
        {status === "offline" ? "Recipe service offline. Check the connection to save." : message}
      </small>
    </fieldset>
  );
}
