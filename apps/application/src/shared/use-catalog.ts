"use client";

import { useMemo, useSyncExternalStore } from "react";
import { catalogImage, useLiveCatalogState } from "@/features/menu/live-catalog";
import { drinks, menu } from "./base-menu";

const key = "yespiz.demo.menu-prices.v1";
function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
}

function snapshot() {
  if (process.env.NODE_ENV !== "development") return "";
  try { return localStorage.getItem(key) ?? ""; }
  catch { return ""; }
}

function valid(cents: number) {
  return Number.isSafeInteger(cents) && cents >= 1 && cents <= 99999;
}

function readPrices(raw: string): Record<string, number> {
  try {
    const data = JSON.parse(raw);
    return Object.fromEntries(Object.entries(data).filter((pair): pair is [string, number] => typeof pair[1] === "number" && valid(pair[1])));
  } catch { return {}; }
}

export function savePrice(id: string, cents: number | null) {
  if (process.env.NODE_ENV !== "development") throw new Error("Local prices disabled");
  const prices = readPrices(snapshot());
  if (cents === null) delete prices[id];
  else if (valid(cents)) prices[id] = cents;
  else throw new Error("Invalid price");
  localStorage.setItem(key, JSON.stringify(prices));
  window.dispatchEvent(new Event("storage"));
}

export function useCatalog(demo=false) {
  const { items: live, browsingOnly } = useLiveCatalogState();
  const raw = useSyncExternalStore(subscribe, snapshot, () => "");
  return useMemo(() => {
    const prices = readPrices(raw);
    if(demo&&process.env.NODE_ENV==="development")return {prices,menu:menu.map(item=>({...item,price:prices[item.id]?prices[item.id]/100:item.price})),drinks:drinks.map(item=>({...item,price:prices[item.id]??item.price}))};
    const byId=new Map(live?.filter(i => i.available || i.listed || browsingOnly).map(i=>[i.id,i]));
    for(const [id,item] of byId)prices[id]=item.price;
    return {
      prices,
      menu: menu.filter(item=>byId.has(item.id)).map(item=>{
        const product=byId.get(item.id)!;
        return {
          ...item,
          image: catalogImage(product) ?? item.image,
          vegetarian: product.vegetarian ?? item.vegetarian,
          spicy: product.spicy ?? item.spicy,
          price: product.price / 100, originalPrice: product.promo && product.originalPrice && product.originalPrice > product.price ? product.originalPrice / 100 : undefined, promo: !!product.promo,
          rating: product.rating, ratings: product.ratingCount,
          starCounts: product.starCounts ?? [0, 0, 0, 0, 0],
        };
      }),
      drinks: drinks.filter(item => byId.has(item.id)).map(item => {
        const product = byId.get(item.id)!;
        return {
          ...item,
          name: product.name ?? item.name,
          en: product.en ?? product.name ?? item.en,
          de: product.de ?? item.de,
          price: product.price,
          image: catalogImage(product) ?? item.image,
          size: product.size ?? item.size,
        };
      }),
    };
  }, [raw, live, demo, browsingOnly]);
}
