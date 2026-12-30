"use client";

import { Button, Checkbox, Link as UiLink } from "@heroui/react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../auth/actions";
import { useGuest } from "../shared-ui/guest-session";
import { signInHref } from "@/lib/sign-in-return";

const operator = process.env.NEXT_PUBLIC_LEGAL_NAME;
const address = process.env.NEXT_PUBLIC_LEGAL_ADDRESS;
const email = process.env.NEXT_PUBLIC_PRIVACY_EMAIL;
const retention = process.env.NEXT_PUBLIC_RETENTION_NOTICE;
type Receipt = { request: { id: string; state: "open" | "working" } | null };

function RequestForm({ de }: { de: boolean }) {
  const [receipt, setReceipt] = useState<Receipt>();
  const [confirmed, confirm] = useState(false);
  const [pending, wait] = useState(false);
  const [error, fail] = useState(false);
  useEffect(() => {
    let active = true;
    api<Receipt>("account/deletion").then(
      result => { if (active) setReceipt(result); },
      () => { if (active) fail(true); },
    );
    return () => { active = false; };
  }, []);
  async function submit() {
    if (pending || !confirmed || !receipt || receipt.request) return;
    wait(true);
    fail(false);
    try {
      setReceipt(await api<Receipt>("account/deletion", { confirmDeletion: true }));
    } catch { fail(true); }
    finally { wait(false); }
  }
  if (receipt?.request) return <div role="status" className="rounded-2xl bg-default p-4">
    <strong>{receipt.request.state === "working" ? (de ? "In Bearbeitung" : "Under review") : (de ? "Antrag eingegangen" : "Request received")}</strong>
    <p className="mt-2 break-all">{de ? "Vorgangsnummer" : "Reference"} · {receipt.request.id}</p>
    <p>{de ? "Dein Konto wurde noch nicht gelöscht. Bei Rückfragen oder für einen Widerruf wende dich mit dieser Nummer an den Support." : "Your account has not been deleted yet. To ask a question or withdraw your request, contact support with this reference."}</p>
  </div>;
  return <>
    {error && <p role="alert">{de ? "Anfrage fehlgeschlagen. Bitte erneut anmelden oder später noch einmal versuchen." : "Request failed. Sign in again or retry later."} <Link className="underline" href={signInHref("/delete-account")}>{de ? "Anmelden" : "Sign in"}</Link></p>}
    {!receipt && !error && <p role="status">{de ? "Status wird geprüft…" : "Checking status…"}</p>}
    {receipt && <>
      <Checkbox isSelected={confirmed} onChange={confirm} isDisabled={pending}>
        <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
        <Checkbox.Content>{de ? "Ich möchte mein gesamtes Konto und meine personenbezogenen Daten löschen lassen." : "I want my entire account and personal data deleted."}</Checkbox.Content>
      </Checkbox>
      <Button isPending={pending} isDisabled={!confirmed || pending} variant="danger" onPress={() => void submit()}>
        {de ? "Löschung beantragen" : "Request deletion"}
      </Button>
    </>}
  </>;
}

export function Privacy({ deletion = false }: { deletion?: boolean }) {
  const de = useLocale().startsWith("de");
  const t = useTranslations("Application.settings");
  const guest = useGuest();
  const text = (en: string, german: string) => de ? german : en;
  return <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-5 bg-surface px-6 py-12 text-base leading-relaxed text-surface-foreground">
    <Link className="underline" href="/profile/help/">← {text("Help", "Hilfe")}</Link>
    <h1 className="text-2xl font-bold">{t(deletion ? "deletionLink" : "privacy")}</h1>
    <strong>Yespiz · YesRide</strong>
    {(!operator || !address || !email || !retention) && <p role="note">{text("Local draft. Operator, contact or retention details are pending.", "Lokaler Entwurf. Angaben zum Betreiber, Kontakt oder zur Aufbewahrung fehlen noch.")}</p>}
    {operator && <p>{operator}<br />{address}</p>}
    {deletion ? <>
      <p>{text("This covers all roles linked to your account. Support verifies your identity, checks open orders and balances, then reviews erasure of your profile, addresses, sign-in data and linked content. Records required for accounting or disputes may be retained.", "Dies betrifft alle mit deinem Konto verbundenen Rollen. Der Support prüft deine Identität, laufende Bestellungen und offene Beträge sowie die Löschung von Profil, Adressen, Zugangsdaten und verknüpften Inhalten. Belege für Buchhaltung oder Streitfälle können aufbewahrt werden.")}</p>
      {guest ? <Link className="underline" href={signInHref("/delete-account")}>{text("Sign in to request deletion", "Zur Löschung anmelden")}</Link> : <RequestForm de={de} />}
      <p>{text("For a courier account, open YesRide → Profile → Accessibility & settings → Privacy. If you cannot sign in, contact support to request deletion. Never include a password or login code.", "Für ein Fahrerkonto öffne YesRide → Profile → Accessibility & settings → Privacy. Ohne Zugang kannst du die Löschung beim Support beantragen. Sende niemals Passwörter oder Anmeldecodes.")}</p>
    </> : <>
      <h2 className="font-bold">{text("Information we use", "Verarbeitete Daten")}</h2>
      <p>{text("We use account and contact details for sign-in, addresses and order details for delivery, and payment references for billing. Support receives messages, photos or recordings you choose to send. Optional usage reporting links activity to your account.", "Konto- und Kontaktdaten dienen der Anmeldung, Adressen und Bestelldaten der Lieferung und Zahlungsreferenzen der Abrechnung. Der Support erhält die von dir gesendeten Nachrichten, Fotos oder Aufnahmen. Optionale Nutzungsberichte verknüpfen Aktivitäten mit deinem Konto.")}</p>
      <p>{text("Location helps select addresses. YesRide processes QR images on the device and sends the scanned code for verification. Couriers may share a location during delivery. Sharing stops when the app is hidden. Customers see an approximate point that expires after 45 seconds.", "Der Standort hilft bei der Adresswahl. YesRide verarbeitet QR-Bilder auf dem Gerät und sendet den Code zur Prüfung. Fahrer können ihren Standort während der Lieferung teilen. Beim Wechsel in den Hintergrund stoppt die Freigabe. Der ungefähre Standort ist für Kunden höchstens 45 Sekunden nach der Aktualisierung sichtbar.")}</p>
      <h2 className="font-bold">{text("Recipients and choices", "Empfänger und Optionen")}</h2>
      <p>{text("Restaurants, assigned couriers and providers for hosting, maps, payments, SMS, email and notifications receive data needed for their tasks. Device permissions can be changed in system settings. Contact support for access, correction, deletion or to object to processing.", "Restaurants, zugewiesene Fahrer und Dienstleister für Hosting, Karten, Zahlungen, SMS, E-Mail und Benachrichtigungen erhalten die für ihre Aufgaben nötigen Daten. Geräteberechtigungen lassen sich in den Systemeinstellungen ändern. Für Auskunft, Berichtigung, Löschung oder Widerspruch kontaktiere den Support.")}</p>
    </>}
    {retention && <p>{retention}</p>}
    {email && <UiLink data-yp-control="" className="break-all underline" href={"mailto:" + email}>{email}</UiLink>}
    <Link className="underline" href={deletion ? "/privacy/" : "/delete-account/"}>{t(deletion ? "privacy" : "deletionLink")}</Link>
  </main>;
}
