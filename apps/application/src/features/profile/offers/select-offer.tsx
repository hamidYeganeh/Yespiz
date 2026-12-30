"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { previousAppPath } from "../../shared-ui/back-link";
import { checkoutOfferDraft } from "../../payment/discount";
import { tabStorage } from "@/lib/app-entry";

export function SelectOffer({code, children}: {code:string; children:ReactNode}) {
  const router = useRouter();
  return <Link href="/payment?offerSheet=1" replace transitionTypes={["nav-back", "slide"]} onNavigate={event => {
    tabStorage().setItem(checkoutOfferDraft, code);
    if (previousAppPath() === "/payment") {
      event.preventDefault();
      router.back();
    }
  }}>{children}</Link>;
}
