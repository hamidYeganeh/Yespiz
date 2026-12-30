import { shoppingEvent, shoppingStorage } from "@/lib/app-entry";
import { maxBasketLines, maxLineQuantity } from "../../lib/basket-limits";
import { menu, drinks } from "@/shared/base-menu";
import { changeKey, quote, type Rule, type Changes } from "@/shared/recipe-rules";

export type Basket = Record<string, number>;
export type BasketAddError = "quantity" | "lines" | "unavailable";
export const basketErrorKey = { quantity: "basketQuantityLimit", lines: "basketLineLimit", unavailable: "basketUnavailable" } as const;
export type ConfiguredLine = { key: string; id: string; name: string; quantity: number; unitPrice: number; extraCents?: number; size?: string; toppings: string[]; removed: string[]; changes?: Changes };
export const basketStorageKey = "yespiz-basket";
export const configuredBasketKey = "yespizz-basket-lines";
export function checkoutMarker() {
  const marker = crypto.randomUUID();
  const storage = shoppingStorage();
  storage.setItem("stripe-checkout", JSON.stringify([marker, readBasket(), readConfiguredBasket()]));
  return marker;
}

export function finishCheckout(reference: string) {
  const marker = sessionStorage.getItem("stripe-order:" + reference);
  sessionStorage.removeItem("stripe-order:" + reference);
  if (marker) clearPurchasedBasket(marker);
}

export function clearPurchasedBasket(marker: string) {
  const storage = shoppingStorage();
  if (marker && storage.getItem("stripe-checkout") === JSON.stringify([marker, readBasket(), readConfiguredBasket()])) {
    storage.removeItem("stripe-checkout");
    clearBasket();
    return true;
  }
  return false;
}

// Ignore cached monetary values. Older drafts encode extras only as topping IDs.
export function priceConfiguredLine(line:ConfiguredLine, price:number, rules:Rule[]) {
  const values:Record<string,number> = Object.create(null);
  if (new Set(line.toppings).size!==line.toppings.length || new Set(line.removed).size!==line.removed.length) return null;
  for (const id of line.removed) {
    if (line.toppings.includes(id)) return null;
    values[id]=-2;
  }
  for (const id of line.toppings) values[id]=1;
  if (line.changes) {
    const changes:Record<string,number|undefined> = line.changes;
    if (line.removed.some(id=>changes[id]!==-2)||line.toppings.some(id=>(changes[id]??0)<=0)) return null;
  }
  const extraCents = quote(rules,line.changes??values);
  return extraCents===null ? null : {extraCents,unitPrice:price+extraCents};
}

export function subscribeBasket(notify: () => void) {
  const refresh = (event: StorageEvent) => {
    if (shoppingEvent(event, basketStorageKey, configuredBasketKey)) notify();
  };
  window.addEventListener("storage", refresh);
  window.addEventListener("pageshow", notify);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("pageshow", notify);
  };
}

export function readConfiguredBasket(): ConfiguredLine[] {
  try {
    const lines: unknown = JSON.parse(shoppingStorage().getItem(configuredBasketKey) ?? "[]");
    return Array.isArray(lines) ? lines.filter(line => line && typeof line.id === "string" && typeof line.key === "string"
      && typeof line.name === "string" && Number.isSafeInteger(line.unitPrice) && line.unitPrice >= 0
      && Number.isSafeInteger(line.quantity) && line.quantity > 0 && Array.isArray(line.toppings) && Array.isArray(line.removed)) : [];
  }
  catch { return []; }
}

export function saveConfiguredBasket(lines: ConfiguredLine[]) {
  shoppingStorage().setItem(configuredBasketKey, JSON.stringify(lines));
  window.dispatchEvent(new Event("storage"));
}

export function addConfiguredLine(line: Omit<ConfiguredLine, "key">, replaceKey?: string) {
  return addConfiguredLines([line], replaceKey);
}

export function addConfiguredLines(lines: Omit<ConfiguredLine, "key">[], replaceKey?: string) {
  const items = readConfiguredBasket();
  const originalLength = items.length;
  if (replaceKey) {
    const previous = items.findIndex(item => item.key === replaceKey);
    if (previous === -1) return "missing";
    items.splice(previous, 1);
  }
  if (!mergeConfiguredLines(items, lines)) return "limit";
  if (items.length > originalLength && countBasketLines(readBasket(), items) > maxBasketLines) return "line-limit";
  saveConfiguredBasket(items);
  window.dispatchEvent(new CustomEvent("yespiz:experience",{detail:"add"}));
  return "saved";
}

export function configuredLineKey(line: Omit<ConfiguredLine, "key">) {
  if (line.changes) return JSON.stringify([line.id, line.size, "recipe", changeKey(line.changes)]);
  return JSON.stringify([line.id, line.size, [...line.toppings].sort(), [...line.removed].sort()]);
}

function mergeConfiguredLines(items: ConfiguredLine[], lines: Omit<ConfiguredLine, "key">[]) {
  for (const line of lines) {
    const key = configuredLineKey(line);
    // The server assigns a UUID to each restored line. Compare the recipe itself.
    const index = items.findIndex(item => configuredLineKey(item) === key);
    const quantity = (items[index]?.quantity ?? 0) + line.quantity;
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || quantity > maxLineQuantity) return false;
    if (index === -1) items.push({ ...line, key });
    else items[index] = { ...line, key: items[index].key, quantity };
  }
  return true;
}

export function countBasketLines(simple: Basket, configured: ConfiguredLine[]) {
  return Object.values(simple).filter(quantity => quantity > 0).length + configured.length;
}

// All card counters read the same snapshot. Reparse only when the stored
// contents change, including cross-tab edits and guest/member switches.
let cachedRaw: string | undefined;
let cachedBasket: Readonly<Basket> = {};

export function readBasket(): Readonly<Basket> {
  try {
    const raw = shoppingStorage().getItem(basketStorageKey) || "{}";
    if (raw === cachedRaw) return cachedBasket;
    const stored = JSON.parse(raw);
    cachedBasket = Object.freeze(Object.fromEntries(
      menu.map(({ id }) => [
        id,
        Number.isSafeInteger(stored?.[id]) && stored[id] > 0 ? stored[id] : 0,
      ]),
    ));
    cachedRaw = raw;
    return cachedBasket;
  } catch {
    return {};
  }
}

export function saveBasket(basket: Basket) {
  shoppingStorage().setItem(basketStorageKey, JSON.stringify(basket));
  window.dispatchEvent(new Event("storage"));
}

export function clearBasket() {
  shoppingStorage().removeItem(basketStorageKey);
  shoppingStorage().removeItem(configuredBasketKey);
  window.dispatchEvent(new Event("storage"));
}

export function setBasketItemQuantity(id: string, quantity: number): BasketAddError | null {
  if (!menu.some(item => item.id === id)) return "unavailable";
  if (!Number.isSafeInteger(quantity) || quantity < 0 || quantity > maxLineQuantity) return "quantity";
  const basket = { ...readBasket() };
  const previous = basket[id] ?? 0;
  if (quantity > previous) return addBasketItems({ [id]: quantity - previous });
  if (quantity === previous) return null;

  if (quantity > 0) basket[id] = quantity;
  else delete basket[id];
  try {
    saveBasket(basket);
    window.dispatchEvent(new CustomEvent("yespiz:experience",{detail:"remove"}));
    return null;
  } catch {
    return "unavailable";
  }
}

export function addBasketItems(items: Basket, additionalLines: ConfiguredLine[] = []): BasketAddError | null {
  const basket = { ...readBasket() };
  if (additionalLines.some(line => !menu.some(item => item.id === line.id) && !drinks.some(item => item.id === line.id))) return "unavailable";
  for (const [id, quantity] of Object.entries(items)) {
    if (!menu.some(item => item.id === id)) return "unavailable";
    const next = (basket[id] ?? 0) + quantity;
    if (!Number.isSafeInteger(quantity) || quantity < 1 || next > maxLineQuantity) return "quantity";
    basket[id] = next;
  }
  const configured = readConfiguredBasket();
  if (!mergeConfiguredLines(configured, additionalLines)) return "quantity";
  if (countBasketLines(basket, configured) > maxBasketLines) return "lines";
  try {
    if (!additionalLines.length) {
      saveBasket(basket);
      window.dispatchEvent(new CustomEvent("yespiz:experience",{detail:"add"}));
      return null;
    }

    const previous = shoppingStorage().getItem(basketStorageKey);
    shoppingStorage().setItem(basketStorageKey, JSON.stringify(basket));
    try {
      shoppingStorage().setItem(configuredBasketKey, JSON.stringify(configured));
    } catch (error) {
      if (previous === null) shoppingStorage().removeItem(basketStorageKey);
      else shoppingStorage().setItem(basketStorageKey, previous);
      throw error;
    }
  } catch {
    return "unavailable";
  }
  window.dispatchEvent(new Event("storage"));
  return null;
}

const addresses = "yespiz.profile.addresses";
const selected = "yespiz.profile.delivery-address-id";
const guestKeys = [basketStorageKey, configuredBasketKey, addresses, selected, "browse-city"];

export function hasGuestCheckout() {
  try {
    return shoppingStorage() !== sessionStorage &&
      guestKeys.some(key => sessionStorage.getItem(key) !== null);
  } catch { return false; }
}

// Validate the whole merge before publishing any member data or consuming the draft.
export function importGuestCheckout(): "limit" | "unavailable" | undefined {
  try {
    const target = shoppingStorage();
    if (target === sessionStorage || !hasGuestCheckout()) return;
    const incoming: {id:string}[] = JSON.parse(sessionStorage.getItem(addresses) || "[]");
    const guest: Basket = JSON.parse(sessionStorage.getItem(basketStorageKey) || "{}");
    const extra: ConfiguredLine[] = JSON.parse(sessionStorage.getItem(configuredBasketKey) || "[]");
    if (!Array.isArray(incoming) || !Array.isArray(extra) ||
      incoming.some(a=>!a.id?.startsWith("draft-")) ||
      extra.some(l=>!Array.isArray(l.toppings)||!Array.isArray(l.removed)||
        !Number.isSafeInteger(l.unitPrice)||l.unitPrice<0||typeof l.name!=="string"||
        ![...menu,...drinks].some(item=>item.id===l.id))) return "unavailable";
    const simple = {...readBasket()};
    const lines = readConfiguredBasket();
    for (const [id,n] of Object.entries(guest)) {
      if (n===0) continue;
      if (!menu.some(item=>item.id===id) || !Number.isSafeInteger(n) || n<1) return "unavailable";
      simple[id] = (simple[id] || 0) + n;
      if (simple[id] > maxLineQuantity) return "limit";
    }
    if (!mergeConfiguredLines(lines, extra) || countBasketLines(simple, lines) > maxBasketLines) return "limit";
    const writes = new Map<string,string|null>();
    if (Object.values(guest).some(Boolean)) writes.set(basketStorageKey,JSON.stringify(simple));
    if (extra.length) writes.set(configuredBasketKey,JSON.stringify(lines));
    if (incoming.length) {
      const existing: {id:string}[] = JSON.parse(target.getItem(addresses) || "[]");
      const choice = JSON.parse(sessionStorage.getItem(selected) || '""');
      writes.set(addresses,JSON.stringify([...incoming,...existing.filter(a=>!incoming.some(b=>a.id===b.id))]));
      writes.set(selected,JSON.stringify(incoming.find(a=>a.id===choice)?.id ?? incoming[0].id));
    }
    const city = sessionStorage.getItem("browse-city");
    if (city || incoming.length) writes.set("browse-city",city);
    const undo: Array<()=>void> = [];
    function apply(store:Pick<Storage,"getItem"|"setItem"|"removeItem">, key:string, value:string|null){
      const previous = store.getItem(key);
      if(previous===value)return;
      const write=(v:string|null)=>v===null?store.removeItem(key):store.setItem(key,v);
      write(value);
      undo.push(()=>write(previous));
    }
    try {
      for(const [key,value] of writes)apply(target,key,value);
      for(const key of guestKeys)apply(sessionStorage,key,null);
    } catch {
      for(const restore of undo.reverse())restore();
      return "unavailable";
    }
    window.dispatchEvent(new Event("storage"));
  } catch { return "unavailable"; }
}
