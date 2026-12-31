import type { FC, ReactNode } from "react";

// Both exports use the same in-screen navigation, dock and drawers.
export function Shell({ children }: { children: ReactNode }) {
  return children;
}

export const SiteHeader: FC<{ openBasket: () => void; inactive?: boolean }> = () => null;
export const SiteFooter: FC<{ inactive?: boolean }> = () => null;
