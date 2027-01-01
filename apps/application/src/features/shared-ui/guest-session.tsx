"use client";

import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { isGuest } from "@/lib/app-entry";
import { PageSkeleton } from "@/components/ui/loading-skeleton";

const Guest = createContext(false);
export const useGuest = () => useContext(Guest);

function subscribe(notify: () => void) {
  const sessionChanged = (event: StorageEvent) => {
    if (!event.key || event.key === "yespiz.session.present" || event.key === "yespiz.profile.account") notify();
  };
  window.addEventListener("storage", sessionChanged);
  window.addEventListener("yespiz-entry", notify);
  window.addEventListener("pageshow", notify);
  return () => {
    window.removeEventListener("storage", sessionChanged);
    window.removeEventListener("yespiz-entry", notify);
    window.removeEventListener("pageshow", notify);
  };
}

function identity() {
  if (isGuest()) return "";
  try { return JSON.parse(localStorage.getItem("yespiz.profile.account") || "null")?.email || ""; }
  catch { return ""; }
}

export function GuestSession({ children }: { children: ReactNode }) {
  const account = useSyncExternalStore<string | null>(subscribe, identity, () => null);
  const guest = account === null ? null : !account;
  const path = usePathname().replace(/\/$/, "");
  const router = useRouter();
  const privatePage = /^\/(notifications|orders\/(details|demo|review)|payment\/stripe)(?:\/|$)/.test(path) ||
    (path.startsWith("/profile/") && !/^\/profile\/(favorites|offers|help)(?:\/|$)/.test(path));

  useEffect(() => {
    if (guest && privatePage) router.replace("/auth/");
  }, [guest, privatePage, router]);

  // Avoid showing account data during hydration or when returning via browser history.
  if (privatePage && guest !== false) return <PageSkeleton path={path} />;
  // Reset account-specific state on shared devices. The login flow owns its navigation history.
  return <Guest.Provider key={path.startsWith("/auth") ? "auth" : account || "guest"} value={guest ?? true}>{children}</Guest.Provider>;
}
