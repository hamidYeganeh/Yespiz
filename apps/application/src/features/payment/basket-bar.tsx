"use client";

import { Button as UiButton } from "@heroui/react";
import { ArrowRight, Package, PackageOpen } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { watchBasket } from "./basket-sync";
import { useEffect, useContext, useMemo, useSyncExternalStore } from "react";
import { menu as allPizzas } from "@/shared/base-menu";
import {useLiveCatalogState} from "../menu/live-catalog";
import { useCatalog } from "@/shared/use-catalog";
import { useRecipes } from "@/shared/use-recipes";

import { BasketDockContext } from "../shared-ui/catalog-preview-context";
import { playDockIcon, useDockPlayer } from "../shared-ui/dock-icon";
import type { BasketSwipe } from "../shell/use-basket-slide";
import { priceConfiguredLine, readBasket, readConfiguredBasket, subscribeBasket, type Basket, type ConfiguredLine } from "./cart";
import "../../app/payment/basket-bar.css";

function basketSnapshot() {
  return JSON.stringify([readBasket(), readConfiguredBasket()]);
}

export function useBasketContents() {
  useEffect(watchBasket, []);
  const { menu } = useCatalog();
  const { items: live, browsingOnly } = useLiveCatalogState();
  const { recipes } = useRecipes();
  const snapshot = useSyncExternalStore(subscribeBasket, basketSnapshot, () => "");
  return useMemo(() => {
    const [basket, stored] = JSON.parse(snapshot || "[{},[]]") as [Basket, ConfiguredLine[]];
    const configured = stored.map(line => {
      const product = live?.find(item=>item.id === line.id && (item.available || item.listed || browsingOnly));
      const price = product && priceConfiguredLine(line,product.price,recipes[line.id]??[]);
      return {...line,...(price||{unitPrice:0,extraCents:0})};
    });
    const lines = [
      ...allPizzas.filter(item => basket[item.id] > 0).map(item => ({
        key: item.id, item, custom: null, quantity: basket[item.id], price: menu.find(i=>i.id===item.id)?.price??0,unavailable:!menu.some(i=>i.id===item.id),
      })),
      ...configured.map(line => ({
        key: line.key, item: menu.find(item => item.id === line.id), custom: line, quantity: line.quantity, price: line.unitPrice / 100,unavailable:line.unitPrice===0,
      })),
    ];
    const count = lines.reduce((sum, line) => sum + line.quantity, 0);
    const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.price, 0);
    return { lines, count, subtotal, basket, configured, ready: Boolean(snapshot) };
  }, [snapshot, menu, recipes,live,browsingOnly]);
}

export function BasketDock({ companion = false }: { companion?: boolean }) {
  const cartIcon = useDockPlayer("cart");
  const t = useTranslations("Application.menu");
  const { count } = useBasketContents();
  const preview = useContext(BasketDockContext);
  const items = t("basketItems", { count });
  if (!preview) return null;

  return <>
    {!companion && <span className="sr-only" role="status">{items}</span>}
    <UiButton data-yp-control="" type="button" className="dock-button dock-basket" aria-label={`${t("viewBasket")} · ${items}`} aria-haspopup="dialog" inert={companion}
      {...preview.basketSwipe} onClick={event => {
        preview.basketSwipe.onClick(event);
        if (!event.defaultPrevented) {
          // The Android dock already crossfades into the close icon.
          if (event.currentTarget instanceof HTMLElement && !document.documentElement.hasAttribute("data-android")) playDockIcon(event.currentTarget);
          preview.openBasket();
        }
      }}>
      <span className="dock-basket-icon" data-pizza-box={companion ? undefined : ""} aria-hidden="true">
        <span className="dock-player" ref={cartIcon} />
        <span className="dock-animated-icon dock-cart-icon" />
      </span>
      <span className="desktop-nav-label">{t("basket")}</span>
      {count > 0 && <span className="dock-basket-count" aria-hidden="true">{count}</span>}
    </UiButton>
  </>;
}

export function BasketBar({ open, onOpen, swipe }: { open: boolean; onOpen: () => void; swipe: BasketSwipe }) {
  const t = useTranslations("Application.menu");
  const format = useFormatter();
  const { count, subtotal } = useBasketContents();
  const items = t("basketItems", { count });
  return (
    <>
      <span className="sr-only" role="status">{count > 0 ? items : ""}</span>
      {count > 0 && (
        <UiButton data-yp-control="" type="button" className="basket-bar" aria-haspopup="dialog" aria-expanded={open} {...swipe} onClick={event => {
          swipe.onClick(event);
          if (!event.defaultPrevented) onOpen();
        }}>
          <span className="basket-box" data-pizza-box aria-hidden="true">
            <Package className="basket-box-closed" size={21} />
            <PackageOpen className="basket-box-open" size={23} />
          </span>
          <span className="basket-bar-copy"><strong>{t("viewBasket")}</strong><small>{items}</small></span>
          <b>{format.number(subtotal, { style: "currency", currency: "EUR" })}</b>
          <ArrowRight className="basket-bar-arrow" size={17} aria-hidden="true" />
        </UiButton>
      )}
    </>
  );
}
