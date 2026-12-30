"use client";

import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { NextIntlClientProvider } from "next-intl";
import { isLocale, type Locale } from "@/shared/i18n/locales";
import english from "@/shared/i18n/messages/en";
import german from "@/shared/i18n/messages/de-AT";
import { api } from "../auth/actions";
import { isGuest, shoppingStorage, storageBlocked, tabStorage } from "@/lib/app-entry";

const storageKey = "yespiz-demo-language";
const path = "account/preferences/language";
let revision = 0;
const context = createContext<{
  locale: Locale;
  setLocale: (value: Locale) => Promise<void>;
}>({ locale: "en", setLocale: async () => {} });
function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("yespiz-entry", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("yespiz-entry", notify);
  };
}
function getLocale(): Locale {
  try {
    const saved = !isGuest() && shoppingStorage().getItem(storageKey);
    const guest = (storageBlocked() ? tabStorage() : localStorage).getItem(storageKey);
    return isLocale(saved) ? saved : isLocale(guest) ? guest : "en";
  } catch {
    return "en";
  }
}
function applyLocale(value: Locale) {
  (isGuest() ? (storageBlocked() ? tabStorage() : localStorage) : shoppingStorage()).setItem(storageKey, value);
  document.documentElement.lang = value;
  window.dispatchEvent(new StorageEvent("storage", { key: storageKey }));
}
async function setLocale(value: Locale) {
  const request = ++revision;
  if (!isGuest()) {
    const result = await api<{ locale: Locale }>(
      path,
      { locale: value },
      "PUT",
    );
    if (request !== revision || result.locale !== value || isGuest())
      throw new Error("Language changed");
  }
  applyLocale(value);
}
export function DemoLocale({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore(subscribe, getLocale, (): Locale => "en");
  useEffect(() => {
    async function sync() {
      const request = ++revision;
      if (isGuest()) return;
      try {
        const result = await api<{ locale: Locale }>(
          path,
          undefined,
          "GET",
          undefined,
          getLocale(),
        );
        if (request === revision && !isGuest() && isLocale(result.locale))
          applyLocale(result.locale);
      } catch {
        // Keep the cached language until connectivity returns.
      }
    }
    function changed(event: StorageEvent) {
      if (
        event.key === "yespiz.profile.account" ||
        event.key === "yespiz.session.present" ||
        event.key === null
      )
        void sync();
    }
    void sync();
    window.addEventListener("yespiz-entry", sync);
    window.addEventListener("online", sync);
    window.addEventListener("storage", changed);
    return () => {
      revision++;
      window.removeEventListener("yespiz-entry", sync);
      window.removeEventListener("online", sync);
      window.removeEventListener("storage", changed);
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <context.Provider value={{ locale, setLocale }}>
      <NextIntlClientProvider
        locale={locale}
        timeZone="UTC"
        messages={locale === "en" ? english : german}
      >
        {children}
      </NextIntlClientProvider>
    </context.Provider>
  );
}
export function useDemoLocale() {
  return useContext(context);
}
