"use client";
import {catalogQuery} from "./live-catalog";
import { api } from "../auth/actions";
import { isGuest, shoppingStorage } from "@/lib/app-entry";
import { useSyncExternalStore } from "react";

import { menu } from "./[id]/catalog";

const listeners = new Set<() => void>();
let queue = Promise.resolve();
let version = 0;
function notify() {
  listeners.forEach((listener) => listener());
}
function member() {
  return isGuest()
    ? null
    : (JSON.parse(localStorage.getItem("yespiz.profile.account") ?? "null")
        ?.email as string | undefined);
}
function enqueue(id?: string, save?: boolean) {
  const email = member();
  if (!email) return;
  const store = shoppingStorage();
  if (!store.getItem("favorites-initialized")) {
    for (const item of menu) {
      if (store.getItem("yespiz-saved-" + item.id) === "1")
        store.setItem("favorite-pending-" + item.id, "1");
    }
    store.setItem("favorites-initialized", "1");
  }
  if (id) store.setItem("favorite-pending-" + id, save ? "1" : "0");
  const stamp = ++version;
  queue = queue.then(async () => {
    if (member() !== email || stamp !== version) return;
    try {
      let data: { ids: string[] } | undefined;
      let failed = false;
      for (const item of menu) {
        if (member() !== email || stamp !== version) return;
        const key = "favorite-pending-" + item.id;
        const pending = store.getItem(key);
        if (pending === null) continue;
        try {
          data = await api<{ ids: string[] }>(
            "account/favorites/" + encodeURIComponent(item.id)+catalogQuery(),
            undefined,
            pending === "1" ? "PUT" : "DELETE",
          );
          if (store.getItem(key) === pending) store.removeItem(key);
        } catch (err) {
          if (err instanceof Error && err.message === "404") {
            failed = true;
            continue;
          }
          throw err;
        }
      }
      if (!data) data = await api<{ ids: string[] }>("account/favorites");
      if (member() !== email || stamp !== version) return;
      const ids = new Set(data.ids);
      for (const item of menu) {
        const key = "yespiz-saved-" + item.id;
        if (store.getItem("favorite-pending-" + item.id) !== null) continue;
        if (ids.has(item.id)) store.setItem(key, "1");
        else store.removeItem(key);
      }
      if (failed) store.setItem("favorites-sync-error", "1");
      else store.removeItem("favorites-sync-error");
    } catch {
      if (member() === email) store.setItem("favorites-sync-error", "1");
    }
    notify();
  });
}
function refresh() {
  notify();
  enqueue();
}
function subscribeSaved(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener("storage", notify);
    window.addEventListener("yespiz-entry", refresh);
    window.addEventListener("focus", refresh);
    enqueue();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.removeEventListener("storage", notify);
      window.removeEventListener("yespiz-entry", refresh);
      window.removeEventListener("focus", refresh);
    }
  };
}
export function useFavoriteError() {
  return useSyncExternalStore(
    subscribeSaved,
    () => shoppingStorage().getItem("favorites-sync-error") === "1",
    () => false,
  );
}
export function useSavedDish(id: string) {
  const key = `yespiz-saved-${id}`;
  const saved = useSyncExternalStore(
    subscribeSaved,
    () => shoppingStorage().getItem(key) === "1",
    () => false,
  );
  return [saved, () => toggleSavedDish(id)] as const;
}

export function toggleSavedDish(id: string) {
  const key = `yespiz-saved-${id}`;
  if (shoppingStorage().getItem(key) === "1") shoppingStorage().removeItem(key);
  else shoppingStorage().setItem(key, "1");
  notify();
  enqueue(id, shoppingStorage().getItem(key) === "1");
}

function savedIds() {
  return menu
    .filter(({ id }) => shoppingStorage().getItem("yespiz-saved-" + id) === "1")
    .map(({ id }) => id)
    .join(",");
}

export function useSavedDishIds() {
  const ids = useSyncExternalStore(subscribeSaved, savedIds, () => null);
  if (ids === null) return null;
  return ids ? ids.split(",") : [];
}
