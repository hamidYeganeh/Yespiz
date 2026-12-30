"use client";

import { Button as UiButton } from "@heroui/react";
import Image from "next/image";
import { ArrowUpRight, ChevronRight, Ticket } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { useTranslations } from "next-intl";
import { PageTransition } from "../../shared-ui/page-transition";
import { BrandLogo } from "../../shared-ui/brand-logo";
import { ProfileHeader } from "../back-button";
import { useLiveCatalogState } from "../../menu/live-catalog";
import { OfferMode } from "./offer-mode";
import { SelectOffer } from "./select-offer";
import { TicketCode } from "./ticket-code";
import { TicketFacts, TicketHeader, TicketIdentity } from "./ticket-parts";
import { useTickets, type Ticket as Offer } from "./tickets";

function OfferBanner({ ticket }: { ticket: Offer }) {
  const dish = useTranslations("Application.menu");
  const [label, amount] = ticket.facts[0];
  if (!ticket.product) return <div className="offer-voucher">
    <span><Ticket size={32} aria-hidden /></span>
    <div><strong>{`${label} ${amount}`}</strong><small>{ticket.kind}</small></div>
    <ChevronRight size={22} strokeWidth={2.6} aria-hidden />
  </div>;

  const { key, ingredients } = ticket.product;
  const art = key === "piccante" ? "double" : key === "salamiPizza" ? "american" : key === "caprese" ? "classic" : "margherita";
  const flavor = dish(ingredients[0]);
  return <div className="offer-banner" data-flavor={art}>
    <Image src={ticket.product.offerPhoto} fill alt="" loading={art === "double" ? "lazy" : "eager"}
      sizes="(max-width: 544px) 100vw, 544px" />
    <div className="offer-copy">
      <strong>{ticket.title}</strong>
      <small>{flavor} · {dish("mozzarella")}</small>
      <div className="offer-price">{amount}<ArrowUpRight aria-hidden strokeWidth={2.6} /></div>
    </div>
  </div>;
}

function OfferStatus({ detail = false }: { detail?: boolean }) {
  const { items, failed, retry } = useLiveCatalogState();
  const app = useTranslations("Application");
  if (failed) return <UiButton data-yp-control="" type="button" onPress={() => void retry()}>{app("profile.offersFailed")}</UiButton>;
  return <p role="status" className="text-sm text-muted">
    {!items ? app("loading") : detail ? app("profile.offerEnded") : app("profile.noOffers")}
  </p>;
}

export function OffersScreen() {
  const tickets = useTickets();
  const t = useTranslations("Application.profile");
  function list(picking: boolean) {
    const codesOnly = picking && process.env.NODE_ENV !== "production";
    const visible = tickets.filter(ticket => !codesOnly || ticket.code);
    return <main className="offer-page offer-index">
      {picking
        ? <TicketHeader href={codesOnly ? "/payment?offerSheet=1" : "/payment"} parents={["/payment"]} back={t("back")} title={t("offers")} />
        : <ProfileHeader className="ticket-header" title={t("offers")} />}
      {!visible.length && <OfferStatus />}
      <ul className="offer-list">{visible.map(ticket => {
        const card = <OfferBanner ticket={ticket} />;
        return <li key={ticket.id}>{codesOnly
          ? <SelectOffer code={ticket.code}>{card}</SelectOffer>
          : <Link href={picking ? ticket.href : "/profile/offers/"+ticket.id} transitionTypes={["slide"]}>{card}</Link>}
        </li>;
      })}</ul>
    </main>;
  }
  return <PageTransition effect="slide"><Suspense fallback={list(false)}>
    <OfferMode browse={list(false)} checkout={list(true)} />
  </Suspense></PageTransition>;
}

export function OfferDetailsScreen({ offerId }: { offerId: string }) {
  const t = useTranslations("Application.offerTicket");
  const ticket = useTickets().find(item => item.id === offerId);
  if (!ticket) return <PageTransition effect="slide"><main className="offer-page offer-index">
    <ProfileHeader className="ticket-header" parent="offers" title={t("title")} />
    <OfferStatus detail />
  </main></PageTransition>;
  return <PageTransition effect="slide"><main className="offer-page offer-detail">
    <ProfileHeader className="ticket-header" parent="offers" title={t("title")} />
    <div className="ticket-watermark"><BrandLogo alt="" /></div>
    <TicketCode key={ticket.id} ticket={ticket}>
      <TicketIdentity ticket={ticket}/><TicketFacts ticket={ticket}/>
    </TicketCode>
  </main></PageTransition>;
}
