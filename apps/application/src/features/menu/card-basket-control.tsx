"use client";

import { Button as UiButton } from "@heroui/react";
import { useContext, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Minus, Plus } from "lucide-react";
import { animate } from "motion/react";
import { maxLineQuantity } from "@/lib/basket-limits";
import { RollingCounter } from "../shared-ui/rolling-counter";
import { CatalogPreviewContext } from "../shared-ui/catalog-preview-context";
import { addBasketItems, basketErrorKey, readBasket, setBasketItemQuantity, subscribeBasket, type BasketAddError } from "../payment/cart";
import { pizzaDropOrigin, playPizzaDrop } from "../payment/pizza-drop";
import "../../app/menu/card-basket-control.css";

export function CardBasketControl({ id, name, image }: {
  id: string;
  name: string;
  image: string;
}) {
  const t = useTranslations("Application.menu");
  const quantity = useSyncExternalStore(subscribeBasket, () => readBasket()[id] ?? 0, () => 0);
  const catalog = useContext(CatalogPreviewContext);
  const [error, setError] = useState<BasketAddError | null>(null);
  const control = useRef<HTMLDivElement>(null);
  const focusOnChange = useRef(false);
  const plus = useRef<SVGSVGElement>(null);
  function confirm(origin: DOMRect) {
    // Near the bottom, use the existing dock as confirmation. Lifting it
    // above a second tray would cover the newly created quantity controls.
    const bounds = control.current?.getBoundingClientRect();
    const dock = document.querySelector<HTMLElement>(".feed-dock .dock-basket:not([inert])");
    if (bounds && dock?.getClientRects().length && bounds.bottom > dock.getBoundingClientRect().top - 120) {
      playPizzaDrop(image, origin);
    } else if (catalog) catalog.confirmAddition(id, origin);
    else playPizzaDrop(image, origin);
  }
  const animateAddition = useRef(false);

  useLayoutEffect(() => {
    // The first tap replaces the button. Animate the incoming plus after that swap.
    if (animateAddition.current && plus.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void animate(plus.current, { transform: [
        "rotate(-90deg) scale(.6)", "rotate(9deg) scale(1.2)", "rotate(0deg) scale(1)",
      ] }, { duration: .32, ease: "easeOut" });
    }
    animateAddition.current = false;
    if (!focusOnChange.current) return;
    focusOnChange.current = false;
    control.current?.querySelector<HTMLElement>(quantity ? "[role=spinbutton]" : "button")?.focus({ preventScroll: true });
  }, [quantity]);

  return <div ref={control} className="card-basket-control">
    {quantity > 0
      ? <RollingCounter min={0} max={maxLineQuantity} start={quantity} value={quantity} corner={24}
        icons={{
          less: <Minus size={17} strokeWidth={2.5} aria-hidden="true" />,
          more: <Plus ref={plus} size={18} strokeWidth={2.75} aria-hidden="true" />,
        }}
        label={`${t("quantity")} · ${name}`} lessLabel={t("decrease")} moreLabel={t("increase")}
        onChange={next => {
          focusOnChange.current = next === 0 && Boolean(control.current?.contains(document.activeElement));
          const result = setBasketItemQuantity(id, next);
          animateAddition.current = !result && next > quantity;
          setError(result);
          if (result) focusOnChange.current = false;
          else if (next > quantity && control.current) confirm(pizzaDropOrigin(control.current));
          return !result;
        }} />
      : <UiButton data-yp-control="" type="button" className="card-basket-add" aria-label={t("addDish", { name })}
        onPress={event => {
          if (!(event.target instanceof HTMLElement)) return;
          const origin = pizzaDropOrigin(event.target);
          focusOnChange.current = event.pointerType === "keyboard";
          const result = addBasketItems({ [id]: 1 });
          animateAddition.current = !result;
          setError(result);
          if (result) focusOnChange.current = false;
          else confirm(origin);
        }}><Plus aria-hidden="true" size={21} strokeWidth={2.75} /><span className="card-add-label">{t("addToBasket")}</span></UiButton>}
    {error && <p className="card-basket-error" role="alert">{t(basketErrorKey[error], { max: maxLineQuantity })}</p>}
  </div>;
}
