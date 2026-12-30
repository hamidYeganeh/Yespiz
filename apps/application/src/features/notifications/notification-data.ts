"use client";
import { useEffect, useState } from "react";
import { api, ApiFailure } from "../auth/actions";
import { isGuest } from "@/lib/app-entry";

export type NotificationItem = {
  id: string;
  date: string;
  fresh: boolean;
  category: "orders" | "account";
  reference?: string;
  supportReference?: string;
  minutes?: number;
  eventKey:
    | "order-cancelled"
    | "order-successful"
    | "order-preparing"
    | "order-delayed"
    | "order-ready"
    | "order-dispatched"
    | "delivery-paused"
    | "delivery-resumed"
    | "order-delivered"
    | "support-reply"
    | "account-setup";
};
export function useNotices() {
  const [items, set] = useState<NotificationItem[]>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let alive = true,
      seq = 0,
      timer: number;
    async function refresh() {
      const run = ++seq;
      window.clearTimeout(timer);
      if (isGuest()) {
        set([]);
        fail(false);
        return;
      }
      if (!navigator.onLine) {
        fail(true);
        return;
      }
      try {
        const rows = await api<NotificationItem[]>("account/notifications");
        if (alive && run === seq) {
          set(rows);
          fail(false);
        }
      } catch (error) {
        if (alive && run === seq) {
          if (error instanceof ApiFailure && [401, 403].includes(error.status))
            set(undefined);
          fail(true);
        }
      } finally {
        if (alive && run === seq) timer = window.setTimeout(refresh, 30000);
      }
    }
    function reset(event: Event) {
      if (
        event instanceof StorageEvent &&
        event.key !== null &&
        event.key !== "yespiz.session.present" &&
        event.key !== "yespiz.profile.account"
      )
        return;
      set(undefined);
      fail(false);
      void refresh();
    }
    const events = [
      "online",
      "offline",
      "focus",
      "orders-updated",
      "notice-read",
      "pageshow",
    ];
    void refresh();
    window.addEventListener("yespiz-entry", reset);
    window.addEventListener("storage", reset);
    events.forEach((key) => window.addEventListener(key, refresh));
    return () => {
      alive = false;
      window.removeEventListener("yespiz-entry", reset);
      window.removeEventListener("storage", reset);
      window.clearTimeout(timer);
      events.forEach((key) => window.removeEventListener(key, refresh));
    };
  }, []);
  return { items, failed };
}
