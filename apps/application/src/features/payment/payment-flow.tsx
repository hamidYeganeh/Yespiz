"use client";
import { Button as UiButton, Form as UiForm } from "@heroui/react";
import { basketMatches, syncBasket } from "./basket-sync";
import { AnimatedTitle } from "@/components/ui/animated-title";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";

import { useEffect, useRef, useState } from "react";
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import { Button, Input } from "@heroui/react";
import { BackIcon } from "@/shared/icons/back-icon";
import { ArrowRight, BadgePercent, Check, ChevronRight, MapPin, Pencil, Plus, ShieldCheck, X } from "lucide-react";
import Image from "next/image";
import { ProductImage } from "../menu/product-image";
import Link from "next/link";
import { BottomSheet } from "@/components/ui/xevrion-stacked-drawer";
import { BasketLine } from "./basket-line";
import { lineOptions } from "./line-options";
import { useBasketContents } from "./basket-bar";
import { offerCode, offerAmount, checkoutOfferDraft } from "./discount";
import { orderHref, orderNumber } from "../orders/order-href";
import { ButtonLink } from "../shared-ui/button-link";
import { EmptyArt } from "../shared-ui/empty-art";
import { useRouter } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { playUiSound } from "../shell/ui-sounds";
import { PageTransition } from "../shared-ui/page-transition";
import { useCatalog } from "@/shared/use-catalog";
import { useRecipes } from "@/shared/use-recipes";
import { quote } from "@/shared/recipe-rules";
import { pizzaTone } from "../menu/pizza-ingredients";
import { ScheduleOrder } from "../../components/ui/calendar-widget";
import { useProfileValue } from "../profile/profile-data";
import { signInHref } from "@/lib/sign-in-return";
import { api, ApiFailure } from "../auth/actions";
import { isGuest, tabStorage } from "@/lib/app-entry";
import { useGuest } from "../shared-ui/guest-session";
import { previousAppPath } from "../shared-ui/back-link";
import { chooseMenuCity,catalogImage, useLiveCatalogState } from "../menu/live-catalog";
import { DishOptions } from "../menu/[id]/customize";
import { maxBasketLines, maxLineQuantity } from "@/lib/basket-limits";
import { checkoutMarker, clearPurchasedBasket, countBasketLines, hasGuestCheckout, importGuestCheckout } from "./cart";
import { canUsePaymentMethod, usePaymentMethods, addressLine, AddressForm, SavedAddressRow, PaymentMark, type Address } from "../profile/address-payment";
import { useAddresses } from "../profile/use-addresses";
import { PaymentReview, SideSuggestions } from "./checkout-sheets";
import { sideImage } from "./sides";
import "../../app/profile/settings.css";
import "../../app/payment/checkout.css";

type CheckoutQuote = {quoteId:string; promisedAt:string; expiresAt:string; total:number; discount:number; referralDiscount?:number; currency:string; sellerName:string; allergens:string[]; destination:string};
type Panel = "basket" | "addresses" | "method" | "offer" | "sides" | "review";
type Receipt = {
  approved: boolean;
  reference: string;
  date: Date;
  deposit:number;
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: string;
  destination: string;
  scheduledAt: string;
};

function PaymentAmount({
  value,
  reserve,
  currency,
}: {
  value: number;
  reserve: number;
  currency: Intl.NumberFormat;
}) {
  const parts = currency.formatToParts(value);
  const group = currency
    .formatToParts(10000)
    .find((part) => part.type === "group")?.value;
  return (
    <span className="payment-number">
      <span className="payment-number-space" aria-hidden="true">
        {currency.format(reserve)}
      </span>
      <span className="payment-number-value" aria-hidden="true">
        {parts.map((part, i) => {
          if (
            part.type === "integer" &&
            !parts.slice(0, i).some((previous) => previous.type === "integer")
          ) {
            return (
              <SlidingNumber
                key="digits"
                number={value}
                decimalPlaces={
                  parts.find((p) => p.type === "fraction")?.value.length ?? 0
                }
                decimalSeparator={
                  parts.find((p) => p.type === "decimal")?.value
                }
                thousandSeparator={group}
              />
            );
          }
          return part.type === "currency" || part.type === "literal"
            ? part.value
            : null;
        })}
      </span>
      <span className="sr-only">{currency.format(value)}</span>
    </span>
  );
}

export function PaymentFlow() {
  const t = useTranslations("Application.checkout");
  const dish = useTranslations("Application.menu");
  const home = useTranslations("Application.home");
  const locale = useLocale();
  const german = locale.startsWith("de");
  const currency = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const money = (value: number, reserve = value) => (
    <PaymentAmount value={value} reserve={reserve} currency={currency} />
  );
  const router = useRouter();
  const { ready, basket, configured, count, lines } = useBasketContents();
  const { menu, drinks } = useCatalog();
  const { recipes, status: recipeStatus } = useRecipes();
  const entries = menu.filter(item => basket[item.id]);
  const { items: liveMenu, failed: menuFailed, retry: retryMenu,cityId,addressCity,cities,deliveryIssue } = useLiveCatalogState();
  const [editingLine, setEditingLine] = useState("");
  const catalogById = new Map(liveMenu?.map(item => [item.id, item]));
  const blockedItems = liveMenu ? entries.filter(item => !catalogById.get(item.id)?.available) : [];
  const blockedLines = liveMenu ? configured.filter(line => {
    const item = catalogById.get(line.id);
    return !line.unitPrice || !item?.available || (line.size && !drinks.some(d=>d.id===line.id&&d.size===line.size) && !item.sizes.some(option => option.id === line.size)) ||
      line.toppings.some(id => !item.addOns.some(option => option.id === id)) ||
      line.removed.some(ingredient => !item.removable.includes(ingredient));
  }) : [];
  const invalidRecipe = configured.some(line => line.changes && quote(recipes[line.id] ?? [], line.changes) === null);
  const hasUnavailableItems = menuFailed || !liveMenu || Object.keys(basket).some(id=>basket[id]>0&&!catalogById.get(id)?.available) || invalidRecipe || blockedItems.length > 0 || blockedLines.length > 0 ||
    (!liveMenu && configured.some(line => !menu.some(item => item.id === line.id) && !drinks.some(item => item.id === line.id)));
  const [panel, setPanel] = useState<Panel | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const settings = useTranslations("Application.settings");
  const { items: addresses, save: saveAddress, ready: addressesReady,selectedId,select,selectionError } = useAddresses();
  const [draftAddress, setDraftAddress] = useState<Address | null>(null);
  const [addressError, setAddressError] = useState(false);
  const address = addresses.find(entry => entry.id === selectedId) ?? addresses[0];
  const [coverageError,setCoverageError]=useState("");
  const [checking,setChecking]=useState(false);
  const [reservation,setReservation]=useState<CheckoutQuote & {context:string;matchId:string}>();
  function deliveryError(error:unknown){
    const code=error instanceof ApiFailure?error.code:undefined;
    const reasons:Record<string,[string,string]>={
      CATALOG_ONLY:["Bestellungen sind noch nicht möglich.","The menu is open for browsing only."],
      OUTSIDE_COVERAGE:["Außerhalb des Liefergebiets.","Outside the delivery area."],
      AREA_PAUSED:["Lieferungen sind in diesem Gebiet vorübergehend pausiert.","Delivery is temporarily paused in this area."],
      ADDRESS_UNCERTAIN:["Bitte Adresse und Markierung überprüfen.","Please check the address and pin."],
      BASKET_UNAVAILABLE:["Bitte Warenkorb prüfen.","Please review the items in your basket."],
      BASKET_CHANGED:["Der Warenkorb wurde geändert. Prüfe die Artikel erneut.","Your basket changed. Review the items before continuing."],
      ADDRESS_REQUIRED:["Bitte wähle eine gültige Lieferadresse.","Choose a valid delivery address."],
      DEPOSIT_REVIEW_REQUIRED:["Bestellungen sind in dieser Region noch nicht verfügbar.","Ordering is not available in this region yet."],
      REQUOTE_REQUIRED:["Bitte Lieferung und Preise erneut prüfen.","Check delivery and prices again."]
    };
    return code?reasons[code]?.[german?0:1]:undefined;
  }
  async function reviewDelivery(){
    if(!address?.point)return editAddress(address);
    if(deliveryIssue) return;
    if(cityId!==addressCity||!cityId){
      setCoverageError(german?"Bitte Lieferadresse und Stadt prüfen.":"Check the delivery address and menu city.");return;
    }
    if(isGuest())return router.push(signInHref("/payment"));
    setChecking(true);setCoverageError("");
    try{
      const saved=address.id.startsWith("draft-")?await saveAddress(address,true):address;
      const items=Object.fromEntries(Object.entries(basket).filter(([,n])=>n>0));
      const configuredItems=configured.map(({id,quantity,size,toppings,removed,changes})=>({id,quantity,size,toppings,removed,changes}));
      await syncBasket(saved.id,{items,configuredItems:configured});
      const result=await api<{matchRequestId:string;status:string;reason?:string;subtotal:number;promisedAt:string;expiresAt:string}>("checkout/match-requests",{addressId:saved.id,items,configuredItems,scheduledAt:scheduledAt||undefined},"POST",crypto.randomUUID());
      if(result.status!=="reserved"){
        const messages:Record<string,string>=german?{
          NO_COURIER:"Für diesen Zeitraum ist kein passender Kurier verfügbar. Bitte eine andere Zeit wählen.",
          CLOSED:"Zur gewählten Zeit ist keine Lieferung möglich.",
          NO_CAPACITY:"Wir sind gerade ausgelastet. Bitte eine andere Zeit wählen.",
          BASKET_UNAVAILABLE:"Einige Artikel sind derzeit nicht verfügbar. Bitte Warenkorb prüfen."
        }:{
          NO_COURIER:"No courier can deliver this basket at that time. Try another time.",
          CLOSED:"Delivery is closed at the selected time.",
          NO_CAPACITY:"We’re at capacity. Try another time.",
          BASKET_UNAVAILABLE:"Some items are unavailable. Please review your basket."
        };
        setCoverageError(messages[result.reason??""]??(german?"Lieferung derzeit nicht möglich.":"Delivery is unavailable right now."));
      }
      else if(result.subtotal!==Math.round(subtotal*100)){
        retryMenu();
        setCoverageError(german?"Preise geändert. Bitte Warenkorb prüfen.":"Prices changed. Please review your basket.");
      }else {
        const quote=await api<CheckoutQuote>("checkout/quotes",{
          matchRequestId:result.matchRequestId,addressId:saved.id,items,configuredItems,scheduledAt:scheduledAt||undefined,
          paymentMethod:paymentMethod.startsWith("••••")?"card":paymentMethod,code:code||undefined
        },"POST",result.matchRequestId);
        const applied=quote.referralDiscount??Math.round(discount*100);
        if(quote.discount!==applied || applied<Math.round(discount*100) || applied>Math.round(subtotal*100) || quote.total!==Math.round((subtotal+deposit)*100)-applied){
          setCoverageError(german?"Gesamtbetrag geändert. Bitte erneut prüfen.":"Total changed. Please review your basket.");
          return;
        }
        setReservation({...quote,context:reviewKey(saved),matchId:result.matchRequestId});setPanel("review");
      }
    }catch(error){setCoverageError(deliveryError(error)??(german?"Bitte erneut versuchen.":"Unable to check delivery. Please try again."))}
    finally{setChecking(false)}
  }
  const guest = useGuest();
  const [pendingGuest,setPendingGuest] = useState(false);
  const [transferError,setTransferError] = useState("");
  useEffect(()=>{
    const sync=()=>setPendingGuest(!guest&&hasGuestCheckout());
    sync();
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[guest]);
  const availableMethods=usePaymentMethods();
  const cardsReady=availableMethods!==undefined;
  const [method, selectMethod] = useProfileValue("checkout-method", "");
  const methods=availableMethods??[];
  const paymentMethod = methods.includes(method) ? method : methods[0]??"";
  const [appliedCode, setCode] = useProfileValue("checkout-code", "");
  const code = process.env.NODE_ENV!=="production" && appliedCode === offerCode ? offerCode : "";
  const [draftCode, setDraftCode] = useState("");
  const [invalid, setInvalid] = useState(false);
  const subtotal = entries.reduce(
    (sum, item) => sum + basket[item.id]! * ((catalogById.get(item.id)?.price ?? item.price * 100) / 100),
    0,
  ) + configured.reduce((sum, line) => sum + displayUnitPrice(line) * line.quantity / 100, 0);

  function displayUnitPrice(line: (typeof configured)[number]) {
    const item = catalogById.get(line.id);
    if (!item?.available || blockedLines.includes(line)) return 0;
    return line.unitPrice;
  }

  const [scheduledAt, setScheduledAt] = useProfileValue("checkout-scheduled-at", "");
  const discount = code ? Math.min(offerAmount, subtotal) : 0;
  const deposit = (Object.entries(basket).reduce((sum,[id,n])=>sum+n*(catalogById.get(id)?.packaging?.depositCents??0),0)+configured.reduce((sum,line)=>sum+line.quantity*(catalogById.get(line.id)?.packaging?.depositCents??0),0))/100;
  const total = subtotal - discount + deposit;

  const [expiredSchedule, setExpiredSchedule] = useState(false);
  const confirming = useRef(false);
  function reviewKey(destination?:Address){
    return JSON.stringify([cityId,addressCity,deliveryIssue,destination?.id,destination?.line,destination?.unit,destination?.city,
      destination?.region,destination?.postalCode,destination?.country,destination?.deliveryNotes,
      destination?.point?.lat,destination?.point?.lng,basket,configured,scheduledAt,paymentMethod,code,Math.round(total*100)]);
  }
  const currentReview=reviewKey(address);
  const reviewChanged=reservation&&reservation.context!==currentReview;
  useEffect(()=>{
    if(panel!=="review"||!reservation)return;
    let active=true,timer:number;
    function invalidate(){
      if(!active||confirming.current)return;
      setPanel(null);setReservation(undefined);
      setCoverageError(german?"Reservierung nicht mehr gültig. Bitte Lieferung und Preise erneut prüfen.":"Reservation no longer valid. Check delivery and prices again.");
    }
    async function verify(){
      if(reviewChanged||Date.parse(reservation!.expiresAt)<=Date.now())return invalidate();
      try{
        const result=await api<{status:string}>("checkout/match-requests/"+reservation!.matchId);
        if(result.status!=="reserved")return invalidate();
      }catch(error){
        if(error instanceof ApiFailure&&[401,403,404].includes(error.status))return invalidate();
      }
      if(active)timer=window.setTimeout(verify,10000);
    }
    const start=window.setTimeout(verify,0);
    const expiry=window.setTimeout(invalidate,Math.max(0,Date.parse(reservation.expiresAt)-Date.now()));
    return ()=>{active=false;clearTimeout(start);clearTimeout(timer);clearTimeout(expiry)};
  },[reservation,panel,reviewChanged,german]);
  const basketOverLimit = countBasketLines(basket, configured) > maxBasketLines ||
    entries.some(item => basket[item.id] > maxLineQuantity) ||
    configured.some(line => line.quantity > maxLineQuantity);
  const needsBasketReview = hasUnavailableItems || basketOverLimit;

  const featured = lines[0]?.item;
  const featuredDrink = drinks.find(drink => drink.id === lines[0]?.custom?.id);
  const ingredients = featured?.ingredients.filter(key => !lines[0].custom?.removed.includes(key)) ?? [];
  const tone = pizzaTone(ingredients);
  const basketWarnings = <>
    {basketOverLimit && <p role="alert">{t("basketLimit", {lines:maxBasketLines, quantity:maxLineQuantity})}</p>}
    {hasUnavailableItems && <p role="alert">{t("unavailableItems")}</p>}
  </>;
  const editingOptions = Boolean(editingLine && configured.some(entry => entry.key === editingLine));
  const closePanel = () => {
    setEditingLine("");
    setPanel(null);
  };

  useEffect(() => {
    if (!ready || !count) return;
    const url = new URL(location.href);
    if (url.searchParams.get("extras") !== "1") return;
    const frame = requestAnimationFrame(() => {
      url.searchParams.delete("extras");
      window.history.replaceState(history.state, "", url);
      if (!configured.some(line => sideImage(line.id)) && countBasketLines(basket, configured) < maxBasketLines) {
        setPanel("sides");
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, count, basket, configured]);

  useEffect(() => {
    if (!ready || !count || (!history.state?.yespizOfferPicker && !new URLSearchParams(location.search).has("offerSheet"))) return;
    const draft = tabStorage().getItem(checkoutOfferDraft);
    if (draft === null) return;
    const frame = requestAnimationFrame(() => {
      setDraftCode(draft);
      setPanel("offer");
      tabStorage().removeItem(checkoutOfferDraft);
      const url = new URL(location.href);
      url.searchParams.delete("offerSheet");
      history.replaceState({...history.state, yespizOfferPicker:false}, "", url);
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, count]);

  useEffect(() => {
    if (receipt) {
      window.scrollTo({top: 0, behavior: "instant"});
      heading.current?.focus({preventScroll: true});
    }
  }, [receipt]);

  function back() {
    if (receipt?.approved) router.replace("/orders/");
    else if (receipt) {
      confirming.current = false;
      const url = new URL(location.href);
      url.searchParams.delete("payment");
      history.replaceState(history.state, "", url);
      setReceipt(null);
    } else {
      const previous = previousAppPath();
      if (previous && (["/", "/orders", "/menu"].includes(previous) || menu.some(item => previous === "/menu/" + item.id))) router.back();
      else router.replace("/menu/");
    }
  }

  function editAddress(entry?: Address) {
    setAddressError(false);
    setDraftAddress(entry ?? {id: "", name: "", line: ""});
  }

  async function confirmOrder(declined: boolean) {
    if (isGuest()) return router.push(signInHref("/payment"));
    if (!basketMatches({items:basket, configuredItems:configured})) {
      closePanel();
      setCoverageError(deliveryError(new ApiFailure(409, "BASKET_CHANGED")) ?? "");
      return;
    }
    if(!reservation||reviewChanged||Date.parse(reservation.expiresAt)<=Date.now()){
      closePanel();setCoverageError(german?"Reservierung abgelaufen. Bitte erneut prüfen.":"Reservation expired. Please check again.");return;
    }
    if(!canUsePaymentMethod(paymentMethod)){
      closePanel();
      setCoverageError(german?"Bestellungen sind noch nicht verfügbar.":"Ordering is not available yet.");
      return;
    }
    const now = Date.now();
    if (confirming.current || !count || needsBasketReview || !paymentMethod || editingOptions) return;
    if (!address?.point) return editAddress(address);
    closePanel();
    if (scheduledAt && !(Date.parse(scheduledAt) > now)) {
      setExpiredSchedule(true);
      return;
    }
    confirming.current = true;
    setChecking(true);
    try {
      const key=reservation.quoteId;
      const marker=checkoutMarker();
      const order=await api<{reference:string}>("orders",{quoteId:key},"POST",key);
      if(paymentMethod==="Cash"){
        clearPurchasedBasket(marker);
        setScheduledAt("");selectMethod("");setCode("");
        window.dispatchEvent(new Event("orders-updated"));
        router.replace(orderHref(order.reference));return;
      }
      if(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY){
        sessionStorage.setItem("stripe-order:"+order.reference,marker);
        router.push("/payment/stripe/?ref="+encodeURIComponent(order.reference));
        return;
      }
      const decline=declined||new URLSearchParams(location.search).get("payment")==="declined";
      const result=await api<{status:string;receipt:{approved:boolean;reference:string;date:string;subtotal:number;discount:number;total:number;deposit:number;destination:string}}>(
        "orders/"+encodeURIComponent(order.reference)+"/payments",{decline},"POST",key);
      const r=result.receipt;
      if(result.status==="paid"&&r.approved&&clearPurchasedBasket(marker)){
        setScheduledAt("");selectMethod("");setCode("");
      }
      playUiSound(r.approved?"confirmed":"select");
      setReceipt({...r,date:new Date(r.date),subtotal:r.subtotal/100,discount:r.discount/100,total:r.total/100,deposit:r.deposit/100,paymentMethod,scheduledAt});
      window.dispatchEvent(new Event("orders-updated"));
    } catch (error) {
      confirming.current=false;
      setCoverageError(deliveryError(error)??(german?"Bestellstatus unklar. Bitte Bestellungen prüfen.":"Unable to confirm payment. Check your orders before retrying."));
    } finally {setChecking(false)}
  }

  const addressEditor = draftAddress && <BottomSheet fitContent className="address-drawer"
    title={draftAddress.id ? t("editAddress") : settings("addAddress")} closeLabel={t("close")}
    onClose={() => setDraftAddress(null)}>
    {close => <AddressForm initial={draftAddress} error={addressError ? t("addressSaveError") : undefined}
      onSave={async entry => {
        try {
          await saveAddress(entry,true);
          close();
        } catch { setAddressError(true); }
      }} />}
  </BottomSheet>;

  const addressButton = <UiButton data-yp-control="" type="button" className="checkout-row" aria-haspopup="dialog"
    onPress={() => address ? setPanel("addresses") : editAddress()}>
    <span className="checkout-symbol"><MapPin size={20} /></span>
    <span><small>{t("deliveryAddress")}</small>
      <strong>{address ? addressLine(address) : settings("addAddress")}</strong>

      {address?.deliveryNotes && <small>{address.deliveryNotes}</small>}
    </span>
    {address ? <ChevronRight size={18}/> : <Plus size={18}/>}
  </UiButton>;

  return <PageTransition pageKey={receipt ? "result" : "checkout"} effect="slide">
    <main className="checkout checkout-flow">
      <header>
        <Button isIconOnly variant="secondary" aria-label={t("back")} onPress={back}><BackIcon /></Button>
        <AnimatedTitle ref={heading} tabIndex={-1}>{receipt ? t("details") : t("checkoutTitle")}</AnimatedTitle>
      </header>
      {pendingGuest&&!receipt&&<section className="checkout-group">
        <p role="status">{transferError || (german?"Dein Gastwarenkorb ist noch separat gespeichert.":"Your guest basket is still saved separately.")}</p>
        <Button fullWidth variant="secondary" onPress={()=>{
          const issue=importGuestCheckout();
          setPendingGuest(!!issue);
          setTransferError(issue==="limit"?(german?"Bitte reduziere die Mengen im Warenkorb.":"Reduce the quantities in your basket and try again."):issue?(german?"Übertragung fehlgeschlagen.":"Transfer failed. Try again."):"");
        }}>{german?"Gastwarenkorb übernehmen":"Merge guest basket"}</Button>
      </section>}
      {receipt ? <section className="order-result" data-success={receipt.approved}>
        <div className="result-symbol">{receipt.approved ? <Check /> : <X />}</div>
        <h2 role="status">{t(receipt.approved ? "successTitle" : "failureTitle")}</h2>
        <p>{receipt.approved ? receipt.destination : t("retryHint")}</p>
        <dl className="checkout-group result-facts">
          {receipt.approved && <>
            <div><dt>{t("orderNumber")}</dt><dd>#{orderNumber(receipt.reference)}</dd></div>
            <div><dt>{t("paymentDate")}</dt><dd>{receipt.date.toLocaleString(locale, {dateStyle:"medium", timeStyle:"short"})}</dd></div>
            <div><dt>{t("deliveryTime")}</dt><dd>{receipt.scheduledAt ? new Date(receipt.scheduledAt).toLocaleString(locale, {dateStyle:"medium", timeStyle:"short"}) : t("asSoonAsPossible")}</dd></div>
          </>}
          <div><dt>{t("payment")}</dt><dd>{receipt.paymentMethod}</dd></div>
          {receipt.discount > 0 && <>
            <div><dt>{t("subtotal")}</dt><dd>{money(receipt.subtotal)}</dd></div>
            <div><dt>{t("discount")}</dt><dd>−{money(receipt.discount)}</dd></div>
          </>}
          {receipt.deposit>0&&<div><dt>{german?"Pfand":"Container deposit"}</dt><dd>{money(receipt.deposit)}</dd></div>}
          <div><dt>{dish("total")}</dt><dd>{money(receipt.total)}</dd></div>
        </dl>
        <p>{t("demoPayment")}</p>
        <Button fullWidth onPress={receipt.approved ? () => router.replace(orderHref(receipt.reference)) : back}>
          {receipt.approved ? home("trackOrder") : t("retryPayment")} <ArrowRight size={18}/>
        </Button>
        {receipt.approved && <Button variant="ghost" fullWidth onPress={back}>{t("viewOrders")}</Button>}
      </section> : !ready || (count > 0 && (!addressesReady || !cardsReady)) ? (
        <LoadingSkeleton layout="checkout" />
      ) : !count ? (
        <div className="list-empty" aria-live="polite">
          <EmptyArt name="basket" />{dish("empty")}<ButtonLink href="/menu/">{t("menu")}</ButtonLink>
        </div>
      ) : <>
        <section className="checkout-section">
          <UiButton data-yp-control="" type="button" className="checkout-summary" data-pizza-tone={tone} data-pizza-id={featured?.id}
            aria-haspopup="dialog" onPress={() => setPanel("basket")}>
            <span className="checkout-art" aria-hidden="true">
              <ProductImage src={featured?.image ?? featuredDrink?.angledPhoto ?? sideImage(lines[0]?.custom?.id) ?? "/orders/pizza.webp"} alt="" width={400} height={400} loading="eager" />
              {featured && (tone === "pepperoni" || ingredients.includes("freshBasil")) && <Image src={tone === "pepperoni" ? "/menu/ingredients/pepperoni-cinematic.webp" : "/menu/ingredients/freshBasil.webp"}
                alt="" width={96} height={96} />}
            </span>
            <strong>{t("yourOrder")}</strong>
            <span className="checkout-summary-count">{dish("basketItems", {count})} · {currency.format(subtotal)}</span>
            <span className="checkout-edit"><Pencil size={14} />{t("editBasket")}</span>
          </UiButton>
          <UiButton data-yp-control="" type="button" className="checkout-add-side" aria-haspopup="dialog" onPress={() => setPanel("sides")}>
            <Plus size={16}/>{german ? "Getränk hinzufügen" : "Add a drink"}
          </UiButton>
          {basketWarnings}
        </section>
        <section className="checkout-section">
          <h2>{t("deliveryHeading")}</h2>
          <div className="checkout-group">
            {addressButton}
            <ScheduleOrder value={scheduledAt} onChange={value => { setScheduledAt(value); setExpiredSchedule(false); }} />
          </div>
          {expiredSchedule && <p role="alert">{t("scheduleExpired")}</p>}
        </section>
        <section className="checkout-section">
          <h2>{t("paymentHeading")}</h2>
          <div className="checkout-group">
            <UiButton data-yp-control="" type="button" className="checkout-row" isDisabled={!methods.length} aria-haspopup="dialog" onPress={() => setPanel("method")}>
              <span className="checkout-symbol"><PaymentMark value={paymentMethod}/></span>
              <span><small>{t("payment")}</small><strong>{paymentMethod==="Cash"?(german?"Bar bei Lieferung":"Cash on delivery"):paymentMethod||(german?"Zahlungen derzeit nicht verfügbar":"Payments currently unavailable")}</strong></span>
              <ChevronRight size={18} />
            </UiButton>
            <UiButton data-yp-control="" type="button" className="checkout-row checkout-offer" aria-haspopup="dialog"
              onPress={() => {setDraftCode(code); setInvalid(false); setPanel("offer");}}>
              <span className="checkout-symbol"><BadgePercent size={20}/></span>
              <span><strong>{process.env.NODE_ENV === "production" ? t("offers") : code ? t("discount") : t("code")}</strong>
                {code && <small>{code}</small>}
              </span>
              {code ? <Check className="checkout-applied" size={18}/> : <Plus size={18}/>}
            </UiButton>
          </div>
        </section>
        <footer className="checkout-actions">
          {discount > 0 && <>
            <div className="checkout-cost checkout-subtotal"><span>{t("subtotal")}</span>{money(subtotal)}</div>
            <div className="checkout-cost checkout-saving"><span>{t("discount")}</span><span>−{money(discount)}</span></div>
          </>}
          {deposit>0 && <div className="checkout-cost checkout-subtotal"><span>{german?"Pfand":"Container deposit"}</span>{money(deposit)}</div>}
          <div className="checkout-total" aria-live="polite" aria-atomic="true">
            <strong>{dish("total")}</strong><b>{money(total, subtotal)}</b>
          </div>
          {address?.point&&deliveryIssue&&<div role="alert">
            <p>{deliveryIssue==="AREA_PAUSED"
              ? (german?"Lieferungen sind in diesem Gebiet vorübergehend pausiert.":"Delivery is temporarily paused in this area.")
              : (german?"Diese Adresse liegt außerhalb des Liefergebiets.":"This address is outside the delivery area.")}</p>
            <Button fullWidth variant="secondary" onPress={()=>editAddress(address)}>{german?"Lieferadresse ändern":"Change delivery address"}</Button>
          </div>}
          {address?.point&&!deliveryIssue&&cityId!==addressCity&&addressCity&&cities.some(c=>c.cityId===addressCity)&&<Button fullWidth onPress={()=>chooseMenuCity("")}>{german?"Preise für Lieferadresse laden":"Load prices for delivery address"}</Button>}
          {address?.point&&!deliveryIssue&&!cityId&&liveMenu&&<p role="alert">{german?"Für diese Adresse ist keine Speisekarte verfügbar. Bitte Lieferadresse prüfen.":"No menu available for this address. Check the delivery address."}</p>}
          {coverageError&&<p role="alert">{coverageError}</p>}
          <Button fullWidth isDisabled={(!needsBasketReview && !!address?.point && !!deliveryIssue)||checking||!addressesReady || !cardsReady || !paymentMethod || recipeStatus === "loading"}
            aria-haspopup="dialog" onPress={() => needsBasketReview ? setPanel("basket") :
              !address?.point ? editAddress(address) : void reviewDelivery()}>
            {needsBasketReview ? t("reviewBasket") : !address ? settings("addAddress") :
              !address.point ? (german ? "Lieferort markieren" : "Pin delivery address") :
              paymentMethod === "Cash" ? (german ? "Bestellung prüfen" : "Review order") :
              (german ? "Weiter zur Zahlung" : "Continue to payment")} <ArrowRight size={18} />
          </Button>
          {paymentMethod ? <p><ShieldCheck size={14} />{paymentMethod==="Cash"?(german?"Bar bei Lieferung":"Pay the courier on delivery"):process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?"Stripe":t("demoPayment")}</p> :
            cardsReady && <p role="status">{german?"Zahlungen sind derzeit nicht verfügbar.":"Payments are currently unavailable."}</p>}
        </footer>
        {panel === "sides" && <SideSuggestions configured={configured} onClose={closePanel} />}
        {panel === "review" && address && reservation && !reviewChanged && <PaymentReview eta={(german?"Voraussichtliche Lieferung · ":"Estimated arrival · ")+new Date(reservation.promisedAt).toLocaleString(german?"de-AT":"en-GB",{dateStyle:"medium",timeStyle:"short"})} method={paymentMethod} amount={new Intl.NumberFormat(german?"de-AT":"en-GB",{style:"currency",currency:reservation.currency}).format(reservation.total/100)}
          referral={reservation.referralDiscount?currency.format(reservation.referralDiscount/100):undefined}
          seller={reservation.sellerName} allergens={reservation.allergens} destination={reservation.destination} onClose={closePanel} onConfirm={confirmOrder} />}
        {panel === "basket" && <BottomSheet title={t("yourOrder")} fitContent closeLabel={t("close")} onClose={closePanel}>
          {close => <>
            {basketWarnings}
            <ul className="checkout-group checkout-products">
              {lines.map(line => {
                const custom = line.custom;
                const item = catalogById.get(custom?.id ?? line.key);
                const price = custom ? displayUnitPrice(custom) / 100 : item ? item.price / 100 : line.price;
                const options = custom && item ? lineOptions(custom, dish, item.addOns) : undefined;
                return <BasketLine key={line.key} line={line} price={price} editable
                  name={item?.name} image={item && catalogImage(item)} options={options}>
                  {custom?.changes && quote(recipes[custom.id] ?? [], custom.changes) === null &&
                    <small role="alert">{dish("recipeChanged")}</small>}
                  {custom && item?.available && <>
                    <Button size="sm" variant="secondary" aria-expanded={editingLine === custom.key}
                      onPress={() => setEditingLine(editingLine === custom.key ? "" : custom.key)}>
                      {editingLine === custom.key ? t("close") : (german ? "Optionen bearbeiten" : "Edit options")}
                    </Button>
                    {editingLine === custom.key && <DishOptions item={item} editing={custom} standalone={false}
                      connectionFailed={menuFailed} retry={retryMenu} onDone={() => setEditingLine("")}/>}
                  </>}
                </BasketLine>;
              })}
              <li><Link href="/menu/" className="checkout-more"><Plus size={16}/>{t("addMore")}</Link></li>
            </ul>
            <div className="checkout-edit-actions">
              <div aria-live="polite">{t("subtotal")}<strong>{money(subtotal)}</strong></div>
              <Button fullWidth isDisabled={editingOptions} onPress={close}>{t("doneEditing")} <Check size={18} /></Button>
            </div>
          </>}
        </BottomSheet>}
        {panel === "addresses" ? <BottomSheet title={t("deliveryAddress")} fitContent closeLabel={t("close")} onClose={closePanel}>
          {close => <>
            <div className="settings-list saved-address-list">
              {selectionError && <p role="alert">{t("addressSaveError")}</p>}
              {addresses.map(entry => <SavedAddressRow key={entry.id} item={entry} selected={entry.id === address?.id}
                onPress={() => {void select(entry.id).then(ok=>{if(ok)close();});}} />)}
            </div>
            {address && <Button fullWidth variant="secondary" className="mt-4" onPress={() => editAddress(address)}>{t("editAddress")}</Button>}
            <Button fullWidth className="mt-3" onPress={() => editAddress()}><Plus size={18}/>{settings("addAddress")}</Button>
            {addressEditor}
          </>}
        </BottomSheet> : addressEditor}
        {panel === "method" && <BottomSheet fitContent title={t("payment")} closeLabel={t("close")} onClose={closePanel}>
          {close => <div className="checkout-group method-options">
            {methods.map(value => <UiButton data-yp-control="" type="button" className="checkout-row" key={value} aria-pressed={paymentMethod === value}
              onPress={() => {selectMethod(value); close();}}>
              <span className="checkout-symbol"><PaymentMark value={value}/></span>
              <strong>{value==="Cash"?(german?"Bar bei Lieferung":"Cash on delivery"):value}</strong>{paymentMethod === value && <Check size={18}/>}
            </UiButton>)}
          </div>}
        </BottomSheet>}
        {panel === "offer" && <BottomSheet fitContent title={t("offers")} closeLabel={t("close")} onClose={closePanel}>
          {close => process.env.NODE_ENV === "production" ? <div className="checkout-picker">
            <p>{t("automaticOffers")}</p>
            <ButtonLink href="/profile/offers?from=checkout" transitionTypes={["slide"]}>
              {t("browseOffers")} <ChevronRight size={16}/>
            </ButtonLink>
          </div> : <UiForm data-yp-control="" className="checkout-picker" onSubmit={event => {
            event.preventDefault();
            if (draftCode.trim() !== offerCode) { setInvalid(true); return; }
            setCode(offerCode);
            close();
          }}>
            <label>{t("code")}
              <Input value={draftCode} autoComplete="off" maxLength={80} aria-invalid={invalid}
                onChange={event => {setDraftCode(event.target.value); setInvalid(false);}} />
            </label>
            {invalid && <p role="alert">{t("invalid")}</p>}
            <ButtonLink href="/profile/offers?from=checkout" transitionTypes={["slide"]} onNavigate={() => {
              history.replaceState({...history.state, yespizOfferPicker:true}, "");
              tabStorage().setItem(checkoutOfferDraft, draftCode);
            }}>{t("browseOffers")} <ChevronRight size={16}/></ButtonLink>
            <Button type="submit" fullWidth isDisabled={!draftCode.trim()}>{t("applyCode")}</Button>
            {code && <Button type="button" variant="ghost" fullWidth onPress={() => { setCode(""); close(); }}>{t("removeCode")}</Button>}
          </UiForm>}
        </BottomSheet>}
      </>}
    </main>
  </PageTransition>;
}

