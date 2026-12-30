"use client";
import { useEffect, useState, useRef } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { api } from "../../auth/actions";
import "leaflet/dist/leaflet.css";
import { addStreetMap } from "@/lib/street-map";
import { viennaBounds } from "./vienna-route";
type Point = { lat: number; lng: number };
type Location = {
  position?: Point;
  destination?: Point;
  positionAt?: string;
  positionTtlMs?: number;
};
type Event = {
  label:
    | "received"
    | "accepted"
    | "preparing"
    | "delayed"
    | "ready"
    | "onWay"
    | "delivered"
    | "cancelled";
  at: string;
  version: number;
  minutes?: number;
};

type TimelineProps = {
  reference: string;
  active: boolean;
  children: React.ReactNode;
  onPauseChange: (reference: string | null) => void;
};

export function OrderTimeline(props: TimelineProps) {
  return <Timeline key={props.reference} {...props} />;
}

function Timeline({ reference, active, children, onPauseChange }: TimelineProps) {
  const t = useTranslations("Application.notifications");
  const de = useLocale().startsWith("de");
  const fmt = useFormatter();
  const [rows, set] = useState<Event[]>();
  const [location, locate] = useState<Location>();
  const [failed, fail] = useState(false);
  const [delivery, setDelivery] = useState<{
    paused: boolean;
    resumedAt?: string;
  }>();
  const labels = {
    received: de ? "Bestellung eingegangen" : "Order received",
    accepted: t("order-successful.title"),
    preparing: t("order-preparing.title"),
    ready: t("order-ready.title"),
    delayed: t("order-delayed.title"),
    onWay: t("order-dispatched.title"),
    delivered: t("order-delivered.title"),
    cancelled: t("order-cancelled.title"),
  };
  useEffect(() => {
    let alive = true,
      seq = 0,
      timer: number,
      expiry: number;
    async function refresh() {
      const request = ++seq;
      window.clearTimeout(timer);
      try {
        const started = performance.now();
        const {
          history,
          position,
          positionAt,
          positionTtlMs,
          destination,
          deliveryPaused,
          deliveryResumedAt,
        } = await api<
          {
            history: Event[];
            deliveryPaused: boolean;
            deliveryResumedAt?: string;
          } & Location
        >("orders/" + encodeURIComponent(reference) + "/tracking");
        if (alive && request === seq) {
          set(history);
          onPauseChange(deliveryPaused ? reference : null);
          setDelivery({ paused: deliveryPaused, resumedAt: deliveryResumedAt });
          fail(false);
          clearTimeout(expiry);
          const ttl = (positionTtlMs ?? 0) - (performance.now() - started);
          if (
            !deliveryPaused &&
            ttl > 0 &&
            position &&
            destination &&
            active &&
            !document.hidden
          ) {
            locate({ position, positionAt, destination });
            expiry = window.setTimeout(() => locate({ positionAt }), ttl);
          } else {
            locate((old) =>
              !deliveryPaused && active && history.at(-1)?.label === "onWay"
                ? { positionAt: positionAt ?? old?.positionAt }
                : undefined,
            );
          }
        }
      } catch {
        if (alive && request === seq) {
          fail(true);
          locate((old) => ({ positionAt: old?.positionAt }));
        }
      } finally {
        if (alive && active && request === seq)
          timer = window.setTimeout(refresh, 20000);
      }
    }
    function visibility() {
      if (document.hidden) locate((old) => ({ positionAt: old?.positionAt }));
      else void refresh();
    }
    document.addEventListener("visibilitychange", visibility);
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      clearTimeout(expiry);
      document.removeEventListener("visibilitychange", visibility);
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [reference, active, onPauseChange]);
  return (
    <section className="receipt-items">
      <h2>{de ? "Bestellverlauf" : "Order history"}</h2>
      {failed && (
        <p role="alert">
          {de
            ? "Verlauf konnte nicht aktualisiert werden."
            : "Could not refresh order history."}
        </p>
      )}
      {active &&
        rows?.at(-1)?.label === "onWay" &&
        (delivery?.paused ? (
          <p role="status">
            {de
              ? "Die Lieferung ist pausiert. Die bisherige PIN ist ungültig. Über „Hilfe zu dieser Bestellung“ kannst du den Support kontaktieren."
              : "Delivery is paused. Your previous PIN is invalid. Select “Get help with this order” to contact support."}
          </p>
        ) : (
          <div key={delivery?.resumedAt}>
            {!failed && children}
            <p>
              {location?.position
                ? de
                  ? "Ungefähre Kurierposition"
                  : "Approximate courier position"
                : de
                  ? "Keine aktuelle Position"
                  : "No current position"}
              {location?.positionAt && (
                <>
                  {de ? " · Zuletzt aktualisiert um " : " · Last updated at "}
                  {fmt.dateTime(new Date(location.positionAt), {
                    timeStyle: "medium",
                  })}
                </>
              )}
            </p>
            {location?.position && location.destination && (
              <PositionMap
                from={location.position}
                to={location.destination}
                de={de}
              />
            )}
          </div>
        ))}
      <ol className="receipt-events">
        {rows?.map((event) => (
          <li key={event.version}>
            <span>
              {labels[event.label]}
              {event.minutes ? " · +" + event.minutes + " min" : ""}
            </span>
            <time dateTime={event.at}>
              {fmt.dateTime(new Date(event.at), {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}
function PositionMap({
  from,
  to,
  de,
}: {
  from: Point;
  to: Point;
  de: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const inside = (p: Point) =>
    p.lat >= viennaBounds[0][0] &&
    p.lat <= viennaBounds[1][0] &&
    p.lng >= viennaBounds[0][1] &&
    p.lng <= viennaBounds[1][1];
  const [offline, setOffline] = useState(true);
  const covered = inside(from) && inside(to);
  const { lat, lng } = from;
  const { lat: endLat, lng: endLng } = to;
  useEffect(() => {
    let disposed = false,
      map: import("leaflet").Map | undefined;
    void import("leaflet").then((L) => {
      if (disposed || !host.current) return;
      const bounds = L.latLngBounds(viennaBounds);
      map = L.map(host.current, {
        attributionControl: false,
        minZoom: 1,
        maxZoom: 17,

        scrollWheelZoom: false,
        zoomControl: false,
      });
      setOffline(false);
      addStreetMap(L, map, () => {
        setOffline(true);
        if (covered && map)
          L.imageOverlay("/orders/vienna-light.webp", bounds, {
            attribution: "© OpenStreetMap contributors",
          }).addTo(map);
      });
      map.fitBounds(
        [
          [lat, lng],
          [endLat, endLng],
        ],
        { padding: [72, 34] },
      );
      L.circleMarker([endLat, endLng], {
        color: "#fff",
        fillColor: "#122d27",
        fillOpacity: 1,
        radius: 8,
      })
        .addTo(map)
        .bindTooltip(de ? "Ziel" : "Destination", {
          permanent: true,
          direction: "left",
        });
      L.circle([lat, lng], {
        radius: 100,
        color: "#19734c",
        weight: 1,
        fillOpacity: 0.16,
      }).addTo(map);
      L.circleMarker([lat, lng], {
        color: "#fff",
        fillColor: "#19734c",
        fillOpacity: 1,
        radius: 7,
      })
        .addTo(map)
        .bindTooltip(de ? "Kurier" : "Courier", { permanent: true });
    });
    return () => {
      disposed = true;
      map?.remove();
    };
  }, [covered, de, lat, lng, endLat, endLng]);
  const radians = Math.PI / 180;
  const distance =
    12742 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(((lat - endLat) * radians) / 2) ** 2 +
            Math.cos(lat * radians) *
              Math.cos(endLat * radians) *
              Math.sin(((lng - endLng) * radians) / 2) ** 2,
        ),
      ),
    );
  return (
    <>
      <div
        ref={host}
        role="region"
        aria-label={de ? "Kurier und Ziel" : "Courier and destination"}
        style={{
          backgroundColor: "#ecf2ee",
          backgroundImage:
            "linear-gradient(#b1c8b944 1px,transparent 1px),linear-gradient(90deg,#b1c8b944 1px,transparent 1px)",
          backgroundSize: "28px 28px",
          height: 210,
          borderRadius: 18,
          position: "relative",
          zIndex: 0,
        }}
      />
      {offline && covered && <small>© OpenStreetMap contributors</small>}
      {offline && !covered && (
        <small>
          {de
            ? "Positionsübersicht ohne Straßenkarte"
            : "Position overview without street map"}
        </small>
      )}
      <small>
        {de ? "Luftlinie zum Ziel" : "Straight-line distance to destination"} ·
        ≈ {distance.toFixed(1)} km
      </small>
    </>
  );
}
