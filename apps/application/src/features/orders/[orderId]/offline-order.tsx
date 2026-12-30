"use client";
import { Button as UiButton } from "@heroui/react";
import { AnimatedTitle } from "@/components/ui/animated-title";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { BottomSheet } from "@/components/ui/xevrion-stacked-drawer";

import { useSearchParams } from "next/navigation";
import { useLocale,useFormatter, useTranslations } from "next-intl";
import { menu } from "@/shared/base-menu";
import { retiredNames } from "../order-data";
import { sideImage } from "../../payment/sides";
import { lineOptions } from "../../payment/line-options";
import Image from "next/image";
import { useEffect, useState } from "react";
import { CalendarDays, Check, CircleCheck, CircleX, Copy, CreditCard, MapPin, Star } from "lucide-react";
import { Button } from "@heroui/react";
import { BackIcon } from "@/shared/icons/back-icon";
import { orderNumber, supportHref } from "../order-href";
import { OrderReviewSheet } from "../review/review-form";
import "../../../app/orders/[orderId]/receipt.css";
import { BackLink } from "../../shared-ui/back-link";
import { ButtonLink } from "../../shared-ui/button-link";
import { useOrder } from "../use-order";
import { CourierChat } from "./courier-chat";
import { api } from "../../auth/actions";
import { OrderTimeline } from "./order-timeline";
import { OrderTracking } from "./tracking";

export function OfflineOrder() {
  const t = useTranslations("Application");
  const de=useLocale().startsWith("de");
  const dish = useTranslations("Application.menu");
  const format = useFormatter();
  const reference = useSearchParams().get("ref") || "1";
  const { order, ready, status } = useOrder(reference);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [cancelling,setCancelling]=useState(false);
  const [cancelFor, setCancelFor] = useState<string>();
  const [cancelIssue,setCancelIssue]=useState(false);
  const [pausedReference, setPausedReference] = useState<string | null>(null);
  const paused = status === "active" && pausedReference === reference;
  if (!ready) return <LoadingSkeleton page layout="checkout" />;
  if (!order) return <main className="order-details list-empty">
    <AnimatedTitle>{t("orderList.unavailable")}</AnimatedTitle>
    <p role="status">{t("orderList.unavailableHelp")}</p>
    <ButtonLink href="/orders/">{t("checkout.viewOrders")}</ButtonLink>
  </main>;
  if (status === "active"&&!order.paymentStatus) return <OrderTracking orderId={reference} order={order} />;

  const date = new Date(order.date);
  const items = [
    ...Object.entries(order.items ?? {}).filter(([, quantity]) => quantity > 0).map(([id, quantity]) => {
      const item = menu.find(entry => entry.id === id);
      return { key: "base-" + id, quantity, name: item ? t(`menu.${item.key}`) : retiredNames[id] ?? id, image: item?.image, options: "" };
    }),
    ...(order.configuredItems ?? []).map(line => ({
      key: line.key,
      name: line.name,
      quantity: line.quantity,
      image: menu.find(entry => entry.id === line.id)?.image ?? sideImage(line.id),
      options: lineOptions(line, dish),
    })),
  ];
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const completed = status === "completed";
  const StatusIcon = status==="active"?CalendarDays:completed ? CircleCheck : CircleX;
  return <main className="order-details">
    <header>
      <BackLink href={`/orders/?tab=${status}`} parents={["/orders"]} aria-label={t("profile.back")}><BackIcon /></BackLink>
      <AnimatedTitle>{t("orderList.details")}</AnimatedTitle>
      <TrackingCode key={reference} reference={reference} />
    </header>
    <section className="receipt-hero" data-status={status} aria-label={t("orderList.summary")}>
      <span role="status"><StatusIcon size={16} aria-hidden />{paused ? (de ? "Lieferung pausiert" : "Delivery paused") : status==="active"?(order.stage==="ready"?(de?"Abholbereit":"Ready for pickup"):order.stage==="preparing"?(de?"In Zubereitung":"Preparing"):t(`order.${order.journey}`)):t(`orderList.${status}`)}</span>
      <small>{t("orderList.orderTotal")}</small>
      <strong>{format.number(order.total, { style: "currency", currency: "EUR" })}</strong>
      <Image src={items[0]?.image ?? "/orders/pizza.webp"} alt="" width={300} height={300} loading="eager" />
    </section>
    <dl className="receipt-facts">
      {!paused&&status==="active"&&order.promisedAt&&<div><dt>{de?"Voraussichtliche Lieferung":"Estimated arrival"}</dt><dd>{format.dateTime(new Date(order.promisedAt),{dateStyle:"medium",timeStyle:"short"})}</dd></div>}
      {Number.isFinite(date.getTime()) && <div>
        <dt><CalendarDays size={19} aria-hidden />{de ? "Bestelldatum" : "Order date"}</dt>
        <dd><time dateTime={order.date}>{format.dateTime(date, { dateStyle: "medium", timeStyle: "short" })}</time></dd>
      </div>}
      {order.address && <div>
        <dt><MapPin size={19} aria-hidden />{t("orderList.delivery")}</dt>
        <dd>{order.address}</dd>
      </div>}
      {order.paymentMethod && <div>
        <dt><CreditCard size={19} aria-hidden />{t("checkout.payment")}</dt>
        <dd>{order.paymentStatus==="cash_due"?(de?"Bar bei Lieferung":"Cash on delivery"):order.paymentMethod}{order.simulated?" · Demo":""}{order.paymentStatus==="pending"?(de?" · Ausstehend":" · Pending"):""}</dd>
      </div>}
    </dl>
    {(order.stage==="matching"||order.stage==="waiting")&&<section aria-live="polite">
      <h2>{order.stage==="waiting"?(de?"Du bist auf der Warteliste":"You’re on the waitlist"):
        order.paymentStatus==="cash_due"?(de?"Bestellung erhalten":"Order received"):(de?"Zahlung erhalten":"Payment received")}</h2>
      <p>{order.stage==="waiting"?(de?"Alle Küchen sind derzeit ausgelastet. Wir benachrichtigen dich, sobald eine Küche deine Bestellung annimmt.":"All kitchens are busy. We’ll notify you as soon as a kitchen accepts your order."):(de?"Wir suchen eine freie Küche. Danach siehst du die Lieferzeit.":"We’re finding an available kitchen. Your delivery estimate will appear once your order is accepted.")}</p>
      <Button className="mt-3 min-h-11" variant="secondary" aria-haspopup="dialog" isDisabled={cancelling} onPress={()=>setCancelFor(reference)}>
        {order.paymentStatus==="cash_due" ? (de?"Bestellung stornieren":"Cancel order") :
          (de?"Stornieren und volle Rückerstattung erhalten":"Cancel for a full refund")}
      </Button>
      {cancelFor===reference && <BottomSheet fitContent title={de?"Bestellung stornieren?":"Cancel order?"}
        closeLabel={de?"Schließen":"Close"} onClose={()=>setCancelFor(undefined)}>
        {close=><div className="grid gap-4">
          <p>#{orderNumber(reference)} · {order.paymentStatus==="cash_due"
            ? (de?"Es ist keine Barzahlung fällig.":"No cash payment will be due.")
            : (de?"Du erhältst den vollen Betrag zurück.":"You’ll receive a full refund.")}</p>
          <Button fullWidth className="min-h-12" variant="secondary" onPress={close}>{de?"Bestellung behalten":"Keep order"}</Button>
          <Button fullWidth className="min-h-12" variant="danger" isDisabled={cancelling} onPress={async()=>{
            close();
            setCancelling(true);setCancelIssue(false);
            try{await api("orders/"+encodeURIComponent(reference)+"/cancel",{reason:"wait"},"POST","wait-"+reference)}
            catch{setCancelIssue(true)}
            finally{window.dispatchEvent(new Event("orders-updated"));setCancelling(false)}
          }}>{de?"Bestellung stornieren":"Cancel order"}</Button>
        </div>}
      </BottomSheet>}
      {cancelIssue&&<p role="alert">{de?"Status erneut prüfen.":"Could not cancel. Check the latest order status."}</p>}
    </section>}
    {status==="cancelled"&&order.paymentStatus==="paid"&&<p role="status">{de?"Rückerstattung wird bearbeitet.":"Refund in progress."}</p>}
    {status==="cancelled"&&order.paymentStatus==="refunded"&&<p role="status">{de?"Betrag erstattet.":"Payment refunded."}</p>}
    {order.paymentStatus&&<OrderTimeline key={reference} reference={reference} active={status==="active"} onPauseChange={setPausedReference}><DeliveryPin de={de} reference={reference}/></OrderTimeline>}
    {order.paymentStatus && <ButtonLink href={supportHref(reference)}>{de?"Hilfe zu dieser Bestellung":"Get help with this order"}</ButtonLink>}
    {count > 0 && <section className="receipt-items">
      <h2>{t("orderList.summary")} <span>{t("orderList.items", { count })}</span></h2>
      <ul>{items.map(line => <li key={line.key}>
        <Image src={line.image ?? "/orders/pizza.webp"} width={48} height={48} alt="" />
        <div>{line.name}{line.options && <small>{line.options}</small>}</div>
        <b>× {line.quantity}</b>
      </li>)}</ul>
    </section>}
    {completed && <footer>
      <Button fullWidth aria-haspopup="dialog" onPress={() => setReviewOpen(true)}>
        <Star size={19} aria-hidden />{t("orderList.review")}
      </Button>
    </footer>}
    {reviewOpen && completed && <OrderReviewSheet key={reference} reference={reference} onClose={() => setReviewOpen(false)} />}
  </main>;
}

function TrackingCode({ reference }: { reference: string }) {
  const t = useTranslations("Application");
  const [result, setResult] = useState<"copied" | "manual" | null>(null);
  useEffect(() => {
    if (result !== "copied") return;
    const timer = window.setTimeout(() => setResult(null), 2000);
    return () => window.clearTimeout(timer);
  }, [result]);
  return <>
    <UiButton data-yp-control="" className="receipt-code" type="button" aria-description={reference}
      aria-label={t("orderList.copyReference") + " " + reference} onPress={async () => {
        try {
          await navigator.clipboard.writeText(reference);
          setResult("copied");
        } catch { setResult("manual"); }
      }}>
      <span aria-live="polite">{result === "copied" ? t("offerTicket.copied") : "#" + orderNumber(reference)}</span>
      {result === "copied" ? <Check size={16} /> : <Copy size={16} />}
    </UiButton>
    {result === "manual" && <p className="receipt-reference" role="status">{t("settings.copyManually")} {reference}</p>}
  </>;
}
function DeliveryPin({de,reference}:{de:boolean;reference:string}){
 const [code,set]=useState<{pin:string;expiresAt:string}>();
 const [error,fail]=useState(false);
 const [busy,wait]=useState(false);
 useEffect(()=>{if(!code)return;const timer=setTimeout(()=>set(undefined),Math.max(0,Date.parse(code.expiresAt)-Date.now()));return()=>clearTimeout(timer)},[code]);
 return <section className="receipt-items">
 <CourierChat key={reference} reference={reference} de={de}/>
 <h2>{de?"Lieferbestätigung":"Confirm delivery"}</h2>
 <p>{de?"PIN erst bei Erhalt der Bestellung weitergeben.":"Only share your PIN when you receive the order."}</p>
 {code?<p><b>{code.pin}</b> · {de?"Gültig bis":"Valid until"} {new Date(code.expiresAt).toLocaleTimeString()}</p>:<Button fullWidth isDisabled={busy} onPress={async()=>{wait(true);try{set(await api("orders/"+encodeURIComponent(reference)+"/delivery-code",{}));fail(false)}catch{fail(true)}finally{wait(false)}}}>{de?"PIN anzeigen":"Show delivery PIN"}</Button>}
 {error&&<p role="alert">{de?"Bitte erneut versuchen.":"Please try again."}</p>}
 </section>;
}
