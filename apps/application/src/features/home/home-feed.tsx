"use client";

import { Button as UiButton } from "@heroui/react";
import { CatalogCategories, CatalogControls, CatalogSearch } from "./catalog-controls";
import { ForwardIcon } from "@/shared/icons/back-icon";
import { FeedMenuLink } from "../shell/feed-navigation";
import { useLocale, useTranslations } from "next-intl";
import { ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useProfileValue } from "../profile/profile-data";
import { useGuest } from "../shared-ui/guest-session";
import { useCatalog } from "@/shared/use-catalog";
import { MenuCard } from "../menu/menu-card";
import { HomeFeatured } from "./home-featured";

const picks = ["salamiPizza", "margherita", "piccante", "caprese", "diavolo", "bufalina"];

function PasswordReminder() {
  const german = useLocale().startsWith("de");
  const guest = useGuest();
  const [visible, dismiss] = useProfileValue("password-reminder", false);
  if (guest || !visible) return null;
  return <aside className="password-notice" role="status">
    <ShieldCheck size={22} />
    <Link href="/profile/security/">
      {german ? "Mehr Sicherheit für dein Konto" : "Add extra security to your account"}
      <strong>{german ? "Passwort festlegen" : "Set a password"}</strong>
    </Link>
    <UiButton data-yp-control="" type="button" aria-label={german ? "Später" : "Not now"} onPress={() => dismiss(false)}><X size={17} /></UiButton>
  </aside>;
}

export function HomeFeed() {
  const { menu } = useCatalog();
  const featured = menu.filter(item => item.key === "margherita" || item.key === "salamiPizza");
  const popular = picks.flatMap(key => menu.filter(item => item.key === key));
  const t = useTranslations("Application.home");
  return <>
    <CatalogControls>
      <CatalogSearch />
      <CatalogCategories />
    </CatalogControls>
    <div className="catalog-results">
      <PasswordReminder />
      {featured.length>0&&<HomeFeatured key={featured.map(i=>i.id).join(",")} featured={featured} />}
      <section className="home-popular" aria-labelledby="popular-picks">
        <header><h2 id="popular-picks">{t("popularPicks")}</h2><FeedMenuLink href="/menu/">{t("seeMenu")} <ForwardIcon size={20} /></FeedMenuLink></header>
        <div className="home-deals">{popular.map(item => <MenuCard graphic hideSave quickAdd revealPhoto
          eager={item === featured[0]} key={item.id} item={item} />)}</div>
      </section>
    </div>
  </>;
}

