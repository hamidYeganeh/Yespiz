"use client";

import { Link as UiLink } from "@heroui/react";
import { website } from "@/lib/app-entry";
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
function canOpenApp() {
  const mobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return mobile && website;
}

export function OpenPaymentApp({ reference, outcome, german }: {
  reference: string;
  outcome: "return" | "cancelled";
  german: boolean;
}) {
  const show = useSyncExternalStore(subscribe, canOpenApp, () => false);
  if (!show || !/^FIT[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(reference)) return null;
  const query = new URLSearchParams({ reference, outcome });
  const scheme = /android/i.test(navigator.userAgent)
    ? process.env.NEXT_PUBLIC_YESPIZ_ANDROID_ID
    : process.env.NEXT_PUBLIC_YESPIZ_IOS_ID;
  if (!scheme || !/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)+$/.test(scheme)) return null;
  return <p><UiLink data-yp-control="" href={`${scheme}://payment/return?${query}`}>
    {german ? "In der Yespiz-App öffnen" : "Open in the Yespiz app"}
  </UiLink></p>;
}
