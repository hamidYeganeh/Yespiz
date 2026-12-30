import { isGuest, shoppingStorage } from "@/lib/app-entry";
import { api, ApiFailure } from "../auth/actions";
import {
  basketStorageKey,
  configuredBasketKey,
  readBasket,
  readConfiguredBasket,
  type Basket,
  type ConfiguredLine,
} from "./cart";

type Contents = { items: Basket; configuredItems: ConfiguredLine[] };
type Remote = { email: string; revision: string; contents: Contents };
const endpoint = "account/basket?sync=1";
const checkpoint = "basket-sync-v1";

function local() {
  return { items: readBasket(), configuredItems: readConfiguredBasket() };
}
function payload({ items, configuredItems }: Contents) {
  return {
    items: Object.fromEntries(
      Object.entries(items)
        .filter(([, n]) => n > 0)
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
    configuredItems: configuredItems.map(
      ({ id, quantity, size, toppings, removed, changes }) => ({
        id,
        quantity,
        size,
        toppings,
        removed,
        changes: changes && Object.fromEntries(Object.entries(changes).sort()),
      }),
    ),
  };
}
const fingerprint = (value: Contents) => JSON.stringify(payload(value));
export function basketMatches(reviewed: Contents) {
  return fingerprint(reviewed) === fingerprint(local());
}
const empty = fingerprint({ items: {}, configuredItems: [] });
function member() {
  if (isGuest()) return;
  return JSON.parse(localStorage.getItem("yespiz.profile.account") || "null")
    ?.email as string | undefined;
}

// Serialize local changes. Other tabs and devices are checked by the API revision.
let pending = Promise.resolve();
export function syncBasket(addressId?: string, reviewed?: Contents) {
  const owner = member();
  const initial = fingerprint(local());
  const run = async () => {
    if (
      (reviewed && fingerprint(reviewed) !== initial) ||
      !owner ||
      owner !== member() ||
      initial !== fingerprint(local())
    )
      throw new ApiFailure(409, "BASKET_CHANGED");
    const storage = shoppingStorage();
    const base = JSON.parse(storage.getItem(checkpoint) || "null");
    const remote = await api<Remote>(endpoint);
    if (
      remote.email !== owner ||
      owner !== member() ||
      initial !== fingerprint(local())
    )
      throw new ApiFailure(409, "BASKET_CHANGED");
    const current = fingerprint(remote.contents);
    const remember = (revision: string, value: string) =>
      storage.setItem(checkpoint, JSON.stringify({ revision, value }));
    if (initial === current && !addressId)
      return remember(remote.revision, current);
    if (
      initial !== current &&
      (base ? base.value === initial : initial === empty)
    ) {
      // Do not publish a mixture of two baskets if storage fills mid-restore.
      const backup = new Map<string, string | null>();
      try {
        for (const [key, value] of [
          [basketStorageKey, remote.contents.items],
          [configuredBasketKey, remote.contents.configuredItems],
        ] as const) {
          const previous = storage.getItem(key);
          storage.setItem(key, JSON.stringify(value));
          backup.set(key, previous);
        }
        remember(remote.revision, current);
      } catch (error) {
        for (const [key, value] of [...backup].reverse()) {
          if (value === null) storage.removeItem(key);
          else storage.setItem(key, value);
        }
        throw error;
      }
      window.dispatchEvent(new Event("storage"));
      if (addressId) throw new ApiFailure(409, "BASKET_CHANGED");
      return;
    }
    // Keep both drafts intact on a conflict until the customer explicitly reviews checkout.
    if (
      initial !== current &&
      (base ? base.revision !== remote.revision : current !== empty)
    ) {
      if (
        !addressId ||
        !window.confirm(
          document.documentElement.lang.startsWith("de")
            ? "Der Warenkorb wurde auf einem anderen Gerät geändert. Diesen Warenkorb verwenden?"
            : "Your basket changed on another device. Replace it with this basket?",
        )
      )
        throw new ApiFailure(409, "BASKET_CHANGED");
    }
    const path =
      endpoint +
      "&revision=" +
      encodeURIComponent(remote.revision) +
      (addressId ? "&addressId=" + encodeURIComponent(addressId) : "");
    const saved =
      initial === empty
        ? await api<Remote>(path, undefined, "DELETE")
        : await api<Remote>(path, payload(local()), "PUT");
    if (member() !== owner) throw new ApiFailure(409, "BASKET_CHANGED");
    remember(saved.revision, initial);
    if (initial !== fingerprint(local()))
      throw new ApiFailure(409, "BASKET_CHANGED");
  };
  const result = pending.then(run);
  pending = result.catch(() => {});
  return result;
}

let subscribers = 0;
let timer: number;
let refresh: number;
function schedule() {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (member() && !document.hidden)
      void syncBasket().catch(() => {
        /* Keep the local draft for reconnect. */
      });
  }, 600);
}
export function watchBasket() {
  if (++subscribers === 1) {
    for (const event of ["storage", "focus", "online", "pageshow"])
      window.addEventListener(event, schedule);
    refresh = window.setInterval(schedule, 45000);
    schedule();
  }
  return () => {
    if (--subscribers === 0) {
      window.clearInterval(refresh);
      for (const event of ["storage", "focus", "online", "pageshow"])
        window.removeEventListener(event, schedule);
    }
  };
}
