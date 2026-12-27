"use client";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";

import { MenuCard } from "../menu/menu-card";
import { EmptyArt } from "../components/empty-art";
import { useLocale, useTranslations } from "next-intl";
import { ButtonLink } from "../components/button-link";
import { useCatalog } from "@/shared/use-catalog";
import { useFavoriteError, useSavedDishIds } from "../menu/use-saved-dish";

export function Favorites() {
  const { menu } = useCatalog();
  const saved = useSavedDishIds();
  const failed = useFavoriteError();
  const de = useLocale().startsWith("de");
  const t = useTranslations("Application.profile");
  const checkout = useTranslations("Application.checkout");
  if (saved === null) return <LoadingSkeleton />;
  const warning = failed && (
    <p role="alert">
      {de
        ? "Favoriten konnten nicht synchronisiert werden."
        : "Could not sync favorites."}
    </p>
  );
  if (!saved.length)
    return (
      <div className="list-empty">
        {warning}
        <EmptyArt name="favorites" />
        <p>{t("detail.favorites")}</p>
        <ButtonLink href="/menu">{checkout("menu")}</ButtonLink>
      </div>
    );
  return (
    <>
      {warning}
      <ul>
        {menu
          .filter((item) => saved.includes(item.id))
          .map((item) => (
            <li key={item.id}>
              <MenuCard item={item} />
            </li>
          ))}
      </ul>
    </>
  );
}
