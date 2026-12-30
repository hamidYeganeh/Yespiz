"use client";
import { Choice } from "@/features/shared/Choice";
import { Button, Card, Form, TextArea, Switch } from "@heroui/react";
import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import { useState, useEffect } from "react";
import { api } from "@/features/auth/actions";
import { Star } from "lucide-react";
import { tabStorage } from "@/lib/app-entry";

const permission = "yespiz.experience.enabled";
function route(path: string) {
  const [section, id] = path.split("/").filter(Boolean);
  if (!section) return "Home";
  if (section === "menu" && id) return "Dish";
  if (section === "orders" && id) return "Order";
  if (section === "payment" && id) return "Payment";
  if (section === "profile" && id)
    return (
      (
        { address: "Address", favorites: "Favorites", help: "Help", settings: "Settings" } as Record<
          string,
          string
        >
      )[id] || "Profile"
    );
  return (
    (
      {
        menu: "Menu",
        basket: "Basket",
        orders: "Orders",
        payment: "Checkout",
        profile: "Profile",
        auth: "Auth",
        notifications: "Notifications",
      } as Record<string, string>
    )[section] || "Other"
  );
}
export function Observer() {
  const pathname = usePathname();
  useEffect(() => {
    let page = route(pathname);
    function log(action: string, elapsedMs?: number) {
      try {
        if (
          sessionStorage.getItem(permission) !== "yes" ||
          localStorage.getItem("yespiz.session.present") !== "1"
        )
          return;
        const session = sessionStorage.getItem("experience.session") || crypto.randomUUID();
        const seq = Number(sessionStorage.getItem("experience.seq")) + 1;
        sessionStorage.setItem("experience.session", session);
        sessionStorage.setItem("experience.seq", String(seq));
        void api("account/journey", { session, seq, page, action, elapsedMs }).catch(() => undefined);
      } catch {
        /* Metrics must never interrupt checkout. */
      }
    }
    function record(e: Event) {
      const key = (e as CustomEvent<string>).detail;
      if (["Dish", "Basket", "Home", "Menu"].includes(key)) {
        if (page !== key) {
          page = key;
          log("view");
        }
      } else if (
        [
          "order",
          "pay",
          "review",
          "add",
          "remove",
          "cancel",
          "request-error",
          "feedback",
          "favorite",
          "search",
        ].includes(key)
      )
        log(key);
    }
    function problem() {
      log("error");
    }
    const timer = setTimeout(() => log("view"), 100);
    function load() {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (nav?.loadEventStart && !tabStorage().getItem("experience.loaded")) {
        tabStorage().setItem("experience.loaded", "1");
        log("load", Math.round(nav.loadEventStart));
      }
    }
    if (tabStorage().getItem(permission) === "yes") load();
    window.addEventListener("yespiz:experience", record);
    window.addEventListener("error", problem);
    window.addEventListener("unhandledrejection", problem);
    window.addEventListener("load", load);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("yespiz:experience", record);
      window.removeEventListener("error", problem);
      window.removeEventListener("unhandledrejection", problem);
      window.removeEventListener("load", load);
    };
  }, [pathname]);
  return null;
}
export function Announcement() {
  const lang = useLocale().startsWith("de") ? "de" : "en";
  const [entry, set] = useState<{ headline: string; message: string; version: number }>();
  useEffect(() => {
    let alive = true;
    void api<{ item: typeof entry }>("resources/announcement?slot=home&locale=" + lang)
      .then((data) => {
        if (alive) set(data.item);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [lang]);
  return entry ? (
    <Card className="mx-4 my-2 bg-accent text-accent-foreground">
      <Card.Header>
        <Card.Title>{entry.headline}</Card.Title>
      </Card.Header>
      <Card.Content>{entry.message}</Card.Content>
    </Card>
  ) : null;
}
export function CustomerVoice() {
  const de = useLocale().startsWith("de");
  const [consent, toggle] = useState(false),
    [stars, rate] = useState(0),
    [busy, wait] = useState(false),
    [result, notify] = useState("");
  useEffect(() => {
    const id = setTimeout(() => toggle(tabStorage().getItem(permission) === "yes"), 0);
    return () => clearTimeout(id);
  }, []);
  return (
    <Card className="mx-4 my-5">
      <Card.Header>
        <Card.Title>{de ? "App verbessern" : "Improve Yespiz"}</Card.Title>
      </Card.Header>
      <Card.Content>
        <Switch
          isSelected={consent}
          onChange={(v) => {
            toggle(v);
            tabStorage().setItem(permission, v ? "yes" : "no");
            if (!v) {
              tabStorage().removeItem("experience.session");
              tabStorage().removeItem("experience.seq");
            }
          }}
        >
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            {de ? "Nutzungsdaten teilen" : "Share app usage this session"}
          </Switch.Content>
        </Switch>
        <p className="text-xs text-muted my-2">
          {de
            ? "Optional. Seiten, Aktionen und Fehler mit Konto-ID für 30 Tage."
            : "Optional. Admins see page names, actions and errors with your account ID for 30 days."}
        </p>
        <Form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!stars || busy) return;
            const form = e.currentTarget;
            wait(true);
            try {
              await api(
                "account/satisfaction",
                { stars, ...Object.fromEntries(new FormData(form)) },
                "POST",
                crypto.randomUUID(),
              );
              form.reset();
              rate(0);
              notify(de ? "Danke für dein Feedback!" : "Thanks for your feedback.");
            } catch {
              notify(de ? "Bitte später erneut versuchen." : "Please wait a minute and try again.");
            } finally {
              wait(false);
            }
          }}
        >
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <Button
                key={n}
                type="button"
                isIconOnly
                variant="ghost"
                aria-label={n + " / 5"}
                aria-pressed={stars === n}
                onPress={() => rate(n)}
              >
                <Star size={19} fill={stars >= n ? "currentColor" : "none"} />
              </Button>
            ))}
          </div>
          <Choice
            name="category"
            aria-label={de ? "Thema" : "Topic"}
            className="p-3 rounded-xl bg-surface-secondary"
            options={[
              { id: "ordering", label: de ? "Bestellung" : "Ordering" },
              { id: "payment", label: de ? "Bezahlung" : "Payment" },
              { id: "delivery", label: de ? "Lieferung" : "Delivery" },
              { id: "speed", label: de ? "Geschwindigkeit" : "Speed" },
              { id: "other", label: de ? "Andere" : "Other" },
            ]}
          />
          <TextArea
            maxLength={500}
            name="note"
            aria-label="Feedback"
            placeholder={de ? "Was können wir verbessern?" : "What could we improve?"}
          />
          <Button type="submit" isDisabled={busy || !stars}>
            {de ? "Feedback senden" : "Send feedback"}
          </Button>
          <p role="status">{result}</p>
        </Form>
      </Card.Content>
    </Card>
  );
}
