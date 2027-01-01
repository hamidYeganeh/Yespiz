"use client";

import { RollingCounter } from "../../shared-ui/rolling-counter";
import { Button as UiButton } from "@heroui/react";
import Image from "next/image";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { Ingredient, MenuItem } from "@/shared/base-menu";
import { adjustable, steps, type Changes, type Rule } from "@/shared/recipe-rules";
import { ingredientIcons } from "./dish-details";

const images: Partial<Record<Ingredient, string>> = {
  mozzarella: "mozzarella-cinematic", tomatoSauce: "tomatoSauce", freshBasil: "freshBasil",
  neapolitan: "pepperoni-cinematic", calabrian: "pepperoni-cinematic",
};

export function ToppingControls({ item, rules, changes, onChange }: {
  item: MenuItem;
  rules: Rule[];
  changes: Changes;
  onChange: (changes: Changes) => void;
}) {
  const format = useFormatter();
  const t = useTranslations("Application.menu");
  const money = (cents: number) => format.number(cents / 100, { style: "currency", currency: "EUR" });
  const base = rules.filter(rule => item.ingredients.includes(rule.key) && adjustable(rule));
  const optional = rules.filter(rule => !item.ingredients.includes(rule.key) && rule.max);
  const reset = <UiButton data-yp-control="" type="button" isDisabled={!Object.keys(changes).length} onPress={() => onChange({})}>
    <RotateCcw size={14} /> {t("resetExtras")}
  </UiButton>;

  function row(rule: Rule, extras = false) {
    const { key, cents } = rule;
    const included = item.ingredients.includes(key);
    const choices = extras ? steps(rule) : steps(rule).filter(step => step <= 0);
    const value = choices.includes(changes[key] ?? 0) ? changes[key] ?? 0 : 0;
    const index = choices.indexOf(value);
    const title = key === "neapolitan" ? t("salami") : t(key);
    const Icon = ingredientIcons[key];
    const label = value === -2 ? t("none") : value === -1 ? t("half") :
      value > 0 ? "+" + value : included ? t("regular") : "0";
    function select(next: number) {
      const updated = { ...changes };
      if (next === 0) delete updated[key];
      else updated[key] = next;
      onChange(updated);
    }
    return <div key={(extras ? "extra-" : "base-") + key} className="pantry-row recipe-row" data-added={extras && value > 0 || undefined} data-amount={value < 0 ? "less" : value ? "more" : "base"}>
      {images[key] ? <Image src={`/menu/ingredients/${images[key]}.webp`} alt="" width={50} height={50} />
        : <span className="recipe-icon"><Icon size={22} strokeWidth={1.8} /></span>}
      <div>
        <h3>{title}</h3>
        <p>{value === -2 ? t("removed") : value === -1 ? t("halfPortion") :
          value > 0 ? "+" + money(cents * value) :
          extras ? t("portionPrice", { price: money(cents) }) : t("included")}</p>
      </div>
      {extras ? <RollingCounter min={0} max={rule.max} start={Math.max(0, value)}
        value={Math.max(0, value)} label={title} lessLabel={t("decrease") + " · " + title}
        moreLabel={t("increase") + " · " + title} onChange={select} /> :
      <div className="recipe-stepper" role="group" aria-label={title}>
        <UiButton data-yp-control="" type="button" aria-label={t("onPizza") + " · " + t("decrease") + " · " + title} isDisabled={index === 0}
          onPress={() => select(choices[index - 1])}><Minus size={16}/></UiButton>
        <output aria-label={title} aria-live="polite"><span key={value}>{label}</span></output>
        <UiButton data-yp-control="" type="button" aria-label={t("onPizza") + " · " + t("increase") + " · " + title} isDisabled={index === choices.length - 1}
          onPress={() => select(choices[index + 1])}><Plus size={17}/></UiButton>
      </div>}
    </div>;
  }
  // Keep the quick extras above adjustments to the standard recipe.
  const priority: string[] = ["mozzarella", "neapolitan", "calabrian", "tomatoSauce"];
  const rank = (rule: Rule) => priority.includes(rule.key) ? priority.indexOf(rule.key) : priority.length;
  const extras = [...base, ...optional].filter(rule => rule.max > 0)
    .sort((a, b) => rank(a) - rank(b));
  const adjustments = base.filter(rule => (rule.remove || rule.less) && (changes[rule.key] ?? 0) <= 0);
  return <>
    {!!extras.length && <>
      <div className="pantry-label"><h2>{t("extraToppings")}</h2>{reset}</div>
      {extras.map(rule => row(rule, true))}
    </>}
    {!!adjustments.length && <>
      <div className="pantry-label"><h2>{t("onPizza")}</h2>{!extras.length && reset}</div>
      {adjustments.map(rule => row(rule))}
    </>}
  </>;
}
