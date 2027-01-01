"use client";

import { useSyncExternalStore } from "react";
import { shoppingStorage } from "@/lib/app-entry";
import { api } from "../auth/actions";
import { menu, ingredientLabels } from "@/shared/base-menu";
import { validRules, type Recipes } from "@/shared/recipe-rules";

export type LiveItem = {
  packaging?: { depositCents: number };
  id: string;
  crossContact?: string;
  promo?: boolean;
  name?: string;
  price: number;
  available: boolean;
  listed?: boolean;
  originalPrice?: number;
  image?: string;
  ingredients: string[];
  allergens: string[];
  category?: string;
  spicy?: boolean;
  vegetarian?: boolean;
  de?: string;
  en?: string;
  size?: string;
  rating: number;
  ratingCount: number;
  starCounts?: number[];
  sizes: { id: string; price: number }[];
  addOns: { id: string; name?: string; price: number }[];
  removable: string[];
};

export function catalogUnitPrice(
  item: LiveItem,
  size: string | undefined,
  toppings: string[],
) {
  const base =
    item.sizes.find((option) => option.id === size)?.price ?? item.price;
  return item.addOns.reduce(
    (total, option) =>
      total + (toppings.includes(option.id) ? option.price : 0),
    base,
  );
}

export function catalogImage(item: LiveItem) {
  return item.image &&
    /^\/menu\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:avif|jpe?g|png|webp)$/i.test(
      item.image,
    )
    ? item.image
    : undefined;
}

type City = { cityId: string; name: string; country: string; catalogOnly?: boolean };
type Snapshot = {
  items: LiveItem[] | null;
  failed: boolean;
  recipes: Recipes;
  revision: number;
  cityId: string;
  cities: City[];
  addressCity?: string;
  deliveryIssue?: "AREA_PAUSED" | "OUTSIDE_COVERAGE";
};
const initial: Snapshot = {
  items: null,
  failed: false,
  recipes: {},
  revision: -1,
  cityId: "",
  cities: [],
};
let current = initial;
const listeners = new Set<() => void>();
let sequence = 0;
let interval: number;
let lastKey = "";
function notify(next: Snapshot) {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  listeners.forEach((fn) => fn());
}
function destination() {
  const store = shoppingStorage();
  const selected = JSON.parse(
    store.getItem("yespiz.profile.delivery-address-id") || '""',
  );
  const addresses = JSON.parse(
    store.getItem("yespiz.profile.addresses") || "[]",
  ) as { id: string; point?: { lat: number; lng: number } }[];
  return addresses.find((a) => a.id === selected) ?? addresses[0];
}
function key() {
  return JSON.stringify([
    destination(),
    shoppingStorage().getItem("browse-city"),
  ]);
}
export function chooseMenuCity(city: string) {
  const store = shoppingStorage();
  if (city) store.setItem("browse-city", city);
  else store.removeItem("browse-city");
  window.dispatchEvent(new Event("yespiz-city"));
}
export function catalogQuery() {
  return current.cityId ? "?cityId=" + encodeURIComponent(current.cityId) : "";
}
async function refresh() {
  if (document.hidden) return;
  const seq = ++sequence;
  let cities: City[] = [];
  try {
    lastKey = key();
    const address = destination();
    const preferred = shoppingStorage().getItem("browse-city");
    const regions = await api<City[]>("resources/locations/cities?summary=true");
    if (seq !== sequence) return;
    cities = regions;
    // A saved address must not break browsing when the server refuses checkout.
    const browsing = cities.some(city => city.catalogOnly);
    const coverage = address?.point && !browsing && cities.length
      ? await api<{ cityId?: string; status: string }>("resources/locations/serviceability", {
          point: address.point,
        })
      : undefined;
    if (seq !== sequence) return;
    const deliveryIssue = coverage?.status === "AREA_PAUSED" || coverage?.status === "OUTSIDE_COVERAGE" ? coverage.status : undefined;
    const addressCity = coverage?.cityId;
    const location = { cities, addressCity, deliveryIssue } as const;
    const cityId =
      // With checkout enabled, a suspended city requires a new explicit choice.
      (browsing && !cities.some(city => city.cityId === preferred) ? "" : preferred) ||
      addressCity ||
      ((browsing || !address?.point) && cities.length === 1 ? cities[0].cityId : "");
    if (!cityId || !cities.some((c) => c.cityId === cityId)) {
      notify({ ...initial, ...location, items: [] });
      return;
    }
    if (cityId !== current.cityId)
      notify({ ...initial, ...location, cityId });
    const result = await api<{
      items: LiveItem[];
      revision: number;
      currency: string;
      cityId: string;
    }>("menu/items?cityId=" + cityId);
    if (seq !== sequence) return;
    const { items, revision, currency } = result;
    if (
      result.cityId !== cityId ||
      currency !== "EUR" ||
      !Number.isSafeInteger(revision) ||
      !Array.isArray(items) ||
      items.some((i) => !Number.isSafeInteger(i.price) || i.price < 1)
    )
      throw Error("Invalid menu");
    const recipes = await api<Recipes>(
      "menu/recipes?revision=" + revision + "&cityId=" + cityId,
    );
    for (const item of menu) {
      if (
        items.some((p) => p.id === item.id) &&
        !validRules(item, recipes[item.id], ingredientLabels)
      )
        throw Error("Invalid recipe");
    }
    if (seq === sequence)
      notify({
        items,
        recipes,
        revision,
        failed: false,
        cityId,
        ...location,
      });
  } catch {
    if (seq === sequence) notify({ ...initial, cities, failed: true });
  }
}
function invalidate(event: Event) {
  if (event.type === "storage" && key() === lastKey) return;
  sequence++;
  notify({ ...initial, cities: current.cities });
  void refresh();
}
const events = ["storage", "yespiz-entry", "yespiz-city"];
function subscribe(fn: () => void) {
  listeners.add(fn);
  if (listeners.size === 1) {
    if (lastKey !== key()) invalidate(new Event("subscribe"));
    else void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    events.forEach((name) => window.addEventListener(name, invalidate));
    document.addEventListener("visibilitychange", refresh);
    interval = window.setInterval(refresh, 30000);
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      events.forEach((name) => window.removeEventListener(name, invalidate));
      document.removeEventListener("visibilitychange", refresh);
    }
  };
}
export function useLiveCatalogState() {
  const data = useSyncExternalStore(
    subscribe,
    () => current,
    () => initial,
  );
  // A preview catalog still has prices and recipes. Never change the server's
  // availability flags: checkout must independently enforce them.
  const browsingOnly = data.cities.some(city => city.cityId === data.cityId && city.catalogOnly);
  const awaitingApproval = !!data.items?.length && data.items.every(i => i.listed && !i.available);
  return { ...data, browsingOnly, awaitingApproval, retry: refresh };
}
export function useLiveCatalog() {
  return useLiveCatalogState().items;
}
