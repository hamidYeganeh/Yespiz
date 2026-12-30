"use client";

import { createContext } from "react";
import type { BasketSwipe, BasketView } from "../shell/use-basket-slide";

export const CatalogPreviewContext = createContext<{
  openProduct: (id: string, anchor: HTMLElement) => boolean;
  confirmAddition: (id: string, origin: DOMRect) => void;
} | null>(null);

export const BasketDockContext = createContext<{
  openBasket: (view?: BasketView) => void;
  basketSwipe: BasketSwipe;
} | null>(null);
