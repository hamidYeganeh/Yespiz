"use client";

import { Button as UiButton } from "@heroui/react";
import { ProfileHeader } from "../profile/back-button";
import { Tabs } from "@heroui/react";
import {
  MessageCircle,
  Bell,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock,
  Pizza,
  Bike,
  UserRound,
} from "lucide-react";
import Image from "next/image";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import Link from "next/link";
import { BottomSheet } from "@/components/ui/xevrion-stacked-drawer";
import { SlidingTabList } from "@/components/ui/sliding-tabs";
import { api } from "../auth/actions";
import { orderHref, orderNumber, supportHref } from "../orders/order-href";
import { useNotices, type NotificationItem } from "./notification-data";
import "../../app/notifications/notifications.css";

const icons = {
  "order-cancelled": CircleX,
  "order-successful": CircleCheck,
  "order-ready": Pizza,
  "order-preparing": Pizza,
  "order-delayed": Clock,
  "order-dispatched": Bike,
  "delivery-paused": Clock,
  "delivery-resumed": Bike,
  "order-delivered": CircleCheck,
  "support-reply": MessageCircle,
  "account-setup": UserRound,
};

function NoticeIcon({ item }: { item: NotificationItem }) {
  const Glyph = icons[item.eventKey] ?? Bell;
  return (
    <span aria-hidden="true" className="notice-icon" data-event={item.eventKey}>
      <Glyph size={23} strokeWidth={2} />
    </span>
  );
}

function NoticeTime({
  item,
  mode,
}: {
  item: NotificationItem;
  mode: "date" | "time" | "both";
}) {
  const format = useFormatter();
  const date = new Date(item.date);
  return (
    <time dateTime={date.toISOString()}>
      {format.dateTime(date, {
        dateStyle: mode === "time" ? undefined : "medium",
        timeStyle: mode === "date" ? undefined : "short",
      })}
    </time>
  );
}

export function NotificationList() {
  const t = useTranslations("Application.notifications");
  const checkout = useTranslations("Application.checkout");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState("all");
  const { items, failed } = useNotices();
  const selected = items?.find((item) => item.id === selectedId);
  const [readError, setError] = useState(false);
  const groups = new Map<string, NotificationItem[]>();
  const visibleUpdates: NotificationItem[] = [];
  for (const item of items ?? []) {
    if (tab !== "all" && item.category !== tab) continue;
    if (item.reference)
      groups.set(item.reference, [...(groups.get(item.reference) ?? []), item]);
    else visibleUpdates.push(item);
  }
  async function open(item: NotificationItem) {
    setSelectedId(item.id);
    setError(false);
    if (!item.fresh) return;
    try {
      await api("account/notifications/" + item.id + "/read", undefined, "PUT");
      window.dispatchEvent(new Event("notice-read"));
    } catch {
      setError(true);
    }
  }
  function row(item: NotificationItem) {
    const isOrder = !!item.reference;
    return (
      <li key={item.id}>
        <UiButton data-yp-control=""
          type="button"
          className="notice-row w-full text-start"
          aria-haspopup="dialog"
          onPress={() => void open(item)}
        >
          <NoticeIcon item={item} />
          <span className="notice-copy">
            <strong>{t(`${item.eventKey}.title`)}</strong>
            <NoticeTime item={item} mode={isOrder ? "time" : "both"} />
            {item.fresh && (
              <span className="notice-unread" aria-label={t("new")} />
            )}
            {isOrder && (
              <span className="notice-summary">
                {t(`${item.eventKey}.body`, { minutes: item.minutes ?? 0 })}
              </span>
            )}
          </span>
          {!isOrder && (
            <ChevronRight
              className="notice-arrow"
              size={18}
              aria-hidden="true"
            />
          )}
        </UiButton>
      </li>
    );
  }

  return (
    <>
      <Tabs
        className="notice-tabs"
        selectedKey={tab}
        onSelectionChange={(key) => setTab(String(key))}
      >
        <SlidingTabList
          value={tab}
          label={t("title")}
          className="notice-filters"
          panelClassName="notice-panel"
          items={[
            ["all", t("all"), <Bell key="all" aria-hidden="true" />],
            ["orders", t("orders"), <Pizza key="orders" aria-hidden="true" />],
            [
              "account",
              t("account"),
              <UserRound key="account" aria-hidden="true" />,
            ],
          ]}
        >
          {failed && <p role="alert">{items?.length ? t("stale") : t("loadError")}</p>}
          {!failed && !items && <p role="status">{t("loading")}</p>}
          {!failed && items && !groups.size && !visibleUpdates.length && (
            <p>{t("empty")}</p>
          )}
          {[...groups].map(([reference, events]) => (
            <section key={reference} className="notice-card notice-order mb-4">
              <header>
                <Image src="/orders/pizza.webp" alt="" width={56} height={56} />
                <h2>Yespiz · #{orderNumber(reference)}</h2>
                <NoticeTime item={events[0]!} mode="date" />
              </header>
              <ol className="notice-timeline">{events.map(row)}</ol>
            </section>
          ))}
          {visibleUpdates.length > 0 && (
            <section className="notice-updates">
              <h2>{t("updates")}</h2>
              <ul className="notice-card">{visibleUpdates.map(row)}</ul>
            </section>
          )}
        </SlidingTabList>
      </Tabs>
      {selected && (
        <BottomSheet
          fitContent
          title={t(`${selected.eventKey}.title`)}
          closeLabel={checkout("close")}
          onClose={() => setSelectedId(null)}
        >
          <article className="py-4">
            <NoticeTime item={selected} mode="both" />
            <p className="my-3">
              {t(`${selected.eventKey}.body`, {
                minutes: selected.minutes ?? 0,
              })}
            </p>
            {selected.eventKey === "support-reply" && (
              <Link className="underline" href={supportHref(selected.supportReference)}>
                {t("details")}
              </Link>
            )}
            {selected.reference && (
              <Link className="underline" href={orderHref(selected.reference)}>
                {t("details")} · #{orderNumber(selected.reference)}
              </Link>
            )}
            {readError && <p role="alert">{t("readError")}</p>}
          </article>
        </BottomSheet>
      )}
    </>
  );
}

export function Header() {
  const t = useTranslations("Application.notifications");
  return <ProfileHeader title={t("title")} />;
}
