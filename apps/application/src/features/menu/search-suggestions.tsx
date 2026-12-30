import { Button as UiButton } from "@heroui/react";
import Image from "next/image";
import { ProductImage } from "./product-image";
import Link from "next/link";
import { ArrowUpRight, ChevronRight, History, Star } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useContext, useRef } from "react";
import { CatalogPreviewContext } from "../shared-ui/catalog-preview-context";
import type { MenuItem } from "./[id]/catalog";
import { ingredientPhoto } from "./pizza-ingredients";
import "../../app/menu/search-suggestions.css";

const suggestions = [
  { key: "spicy", photo: "/menu/products/diavolo-angled.webp", garnish: "/auth/chili.webp" },
  { key: "vegetarian", photo: "/menu/products/margherita-angled.webp", garnish: ingredientPhoto("freshBasil") },
] as const;
const ingredients = ["neapolitan", "mozzarella", "freshBasil", "tomatoSauce"] as const;

function PizzaSuggestion({ item }: { item: MenuItem }) {
  const dish = useTranslations("Application.menu");
  const format = useFormatter();
  const preview = useContext(CatalogPreviewContext);
  const link = useRef<HTMLAnchorElement>(null);

  return <Link ref={link} href={`/menu/${item.id}/`} transitionTypes={["slide"]}
    onNavigate={event => {
      if (link.current && preview?.openProduct(item.id, link.current)) event.preventDefault();
    }}>
    <ProductImage data-product-photo src={item.image} alt="" width={100} height={100} />
    <span>
      <strong>{dish(item.key)}</strong>
      <small><Star size={13} fill="currentColor" aria-hidden="true" />
        {format.number(item.rating, { minimumFractionDigits: 1 })} ({format.number(item.ratings)})
      </small>
    </span>
    <b>{format.number(item.price, { style: "currency", currency: "EUR", minimumFractionDigits: 0 })}</b>
    <ChevronRight size={17} aria-hidden="true" />
  </Link>;
}

function RatedPizzas({ entries, title }: { entries: MenuItem[]; title: string }) {
  const topRated = [...entries].sort((a, b) => b.rating - a.rating).slice(0, 4);
  if (!topRated.length) return null;
  return <section>
    <h2>{title}</h2>
    <ul className="search-rated">
      {topRated.map(item => <li key={item.id}><PizzaSuggestion item={item} /></li>)}
    </ul>
  </section>;
}

export function SearchAlternatives({ term, entries, onClear, onViewAll }: {
  term: string;
  entries: MenuItem[];
  onClear?: () => void;
  onViewAll: () => void;
}) {
  const t = useTranslations("Application.browse");
  // A popularity ranking cannot verify a dietary restriction.
  const dietary = /allerg|gluten|lacto[sz]|lakto[sz]|frei\b|\b(?:free|without|ohne|vegan\w*|vegetari\w*|halal|kosch?er|celiac|zöliak\w*)\b/i.test(term);
  return <div className="search-suggestions search-alternatives">
    <div className="search-miss">
      <h2 role="status">{term ? t("noMatches", { term }) : t("noResults")}</h2>
      <p>{t(dietary ? "dietarySearch" : onClear ? "adjustFilters" : "anotherSearch")}</p>
      <div>
        {onClear && <UiButton data-yp-control="" type="button" onClick={onClear}>{t("clearFilters")}</UiButton>}
        {term && <UiButton data-yp-control="" type="button" onClick={onViewAll}>{t("viewAllPizzas")} <ArrowUpRight size={16} aria-hidden /></UiButton>}
      </div>
    </div>
    {!dietary && <RatedPizzas entries={entries} title={t("tryInstead")} />}
  </div>;
}

export function SearchSuggestions({ recent, entries, onSearch, onViewAll }: {
  recent: string[];
  entries: MenuItem[];
  onSearch: (value: string) => void;
  onViewAll: () => void;
}) {
  const t = useTranslations("Application.browse");
  const dish = useTranslations("Application.menu");

  return <div className="search-suggestions">
    {recent.length > 0 && <section className="search-history">
      <h2 className="sr-only">{t("recent")}</h2>
      <div>
        {recent.map(value => <UiButton data-yp-control="" key={value} type="button" onPress={() => onSearch(value)}>
          <History size={15} aria-hidden="true" /><span>{value}</span>
        </UiButton>)}
      </div>
    </section>}
    <section>
      <div className="search-heading">
        <h2>{t("suggestedSearches")}</h2>
        <UiButton data-yp-control="" type="button" onClick={onViewAll}>{t("allPizzas")} <ArrowUpRight size={15} /></UiButton>
      </div>
      <div className="search-posters">
        {suggestions.map(({ key, photo, garnish }) => (
          <UiButton data-yp-control="" key={key} type="button" data-taste={key} onPress={() => onSearch(t(key))}>
            <strong>{t(key)}</strong>
            <ProductImage className="search-pie" src={photo} width={420} height={420} alt="" loading="eager" />
            <Image className="search-garnish" src={garnish} width={120} height={120} alt="" loading="eager" />
            <span><ArrowUpRight size={19} aria-hidden="true" /></span>
          </UiButton>
        ))}
      </div>
    </section>
    <section>
      <h2>{dish("ingredients")}</h2>
      <div className="search-ingredients">
        {ingredients.map(key => <UiButton data-yp-control="" key={key} type="button" onPress={() => onSearch(dish(key))}>
          <span><Image src={ingredientPhoto(key)} width={120} height={120} alt="" /></span>
          {dish(key)}
        </UiButton>)}
      </div>
    </section>
    <RatedPizzas entries={entries} title={t("topRated")} />
  </div>;
}
