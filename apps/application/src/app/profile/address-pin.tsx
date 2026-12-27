"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { MapPin } from "lucide-react";
import "leaflet/dist/leaflet.css";
import { addStreetMap } from "@/lib/street-map";
import { viennaBounds } from "../orders/[orderId]/vienna-route";
import { api } from "../auth/actions";
import { validPoint, type Point } from "./delivery-area";
import "./address-pin.css";

type City = {
  cityId: string;
  name: string;
  country: string;
  areas: (GeoJSON.Polygon | GeoJSON.MultiPolygon)[];
};
export function AddressPin({
  point,
  onChange,
  line,
  city,
  country,
}: {
  city?: string;
  country?: string;
  line?: string;
  point?: Point;
  onChange: (point: Point) => void;
}) {
  const german = useLocale().startsWith("de");
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [cities, setCities] = useState<City[]>([]);
  const [selected, select] = useState("");
  const [offline, setOffline] = useState(true);
  const [missingMap, showMissing] = useState(false);
  const position = useRef<(p: Point) => void>(onChange);
  useEffect(() => {
    let live = true;
    async function refresh() {
      try {
        const list = await api<City[]>("resources/locations/cities");
        if (live) setCities(list);
      } catch {
        if (live) setCities([]);
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!point) return;
    let active = true;
    const timer = setTimeout(() => {
      void api<{ status: string; city?: string }>(
        "resources/locations/serviceability",
        { point, line, city: city || undefined, country: country || undefined },
      )
        .then((result) => {
          if (!active) return;
          const labels: Record<string, string> = german
            ? {
                ADDRESS_UNCERTAIN: "Adresse und Markierung prüfen",
                NO_CAPACITY: "Derzeit ausgelastet",
                OUTSIDE_COVERAGE: "Außerhalb des Liefergebiets",
                AREA_PAUSED: "Liefergebiet pausiert",
                CLOSED: "Zurzeit geschlossen",
                AVAILABLE: "Lieferung möglich",
              }
            : {
                ADDRESS_UNCERTAIN: "Check the address and pin",
                NO_CAPACITY: "Currently at capacity",
                OUTSIDE_COVERAGE: "Outside delivery area",
                AREA_PAUSED: "Delivery paused",
                CLOSED: "Currently closed",
                AVAILABLE: "Delivery available",
              };
          setMessage(
            [result.city, labels[result.status] || result.status]
              .filter(Boolean)
              .join(" · "),
          );
        })
        .catch(() => {
          if (active)
            setMessage(
              german ? "Prüfung nicht verfügbar" : "Coverage check unavailable",
            );
        });
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [point, line, german, city, country]);
  const initial = useEffectEvent(() => point);
  const choose = useEffectEvent(({ lat, lng }: Point) =>
    onChange({ lat, lng }),
  );
  useEffect(() => {
    let disposed = false;
    let clean: (() => void) | undefined;
    import("leaflet")
      .then((L) => {
        if (disposed || !host.current) return;
        const bounds = L.latLngBounds(viennaBounds);
        const start = initial();
        const map = L.map(host.current, {
          minZoom: 2,
          maxZoom: 19,
          worldCopyJump: true,
          attributionControl: false,
          scrollWheelZoom: false,
        }).setView(start ?? bounds.getCenter(), start ? 16 : 15);
        setOffline(false);
        addStreetMap(L, map, () => {
          setOffline(true);
          const dark = document.documentElement.classList.contains("dark");
          L.imageOverlay(
            dark ? "/orders/vienna-dark.webp" : "/orders/vienna-light.webp",
            bounds,
          ).addTo(map);
          for (const [name, lat, lng] of [
            ["Innere Stadt", 48.2115, 16.371],
            ["Leopoldstadt", 48.217, 16.381],
            ["Schwedenplatz", 48.2111, 16.3792],
            ["Stephansdom", 48.20836, 16.37395],
          ] as const) {
            L.marker([lat, lng], {
              interactive: false,
              keyboard: false,
              icon: L.divIcon({
                className: "pin-district",
                html: name,
                iconSize: [100, 18],
              }),
            }).addTo(map);
          }
        });
        const groups = cities.map((c) => ({
          id: c.cityId,
          layer: L.geoJSON(c.areas, {
            interactive: false,
            style: { color: "#178a68", weight: 2, fillOpacity: 0.08 },
          }).addTo(map),
        }));
        const target =
          groups.find((g) => g.id === selected) ??
          (!start && groups.length === 1 ? groups[0] : undefined);
        if (target && target.layer.getBounds().isValid())
          map.fitBounds(target.layer.getBounds(), {
            maxZoom: 16,
            padding: [8, 8],
          });
        else if (!start && groups.length > 1) {
          const overview = L.latLngBounds([]);
          for (const group of groups) overview.extend(group.layer.getBounds());
          if (overview.isValid())
            map.fitBounds(overview, { padding: [10, 10] });
        }
        const report = () => showMissing(!bounds.contains(map.getCenter()));
        map.on("moveend", report);
        report();
        const marker = L.marker(start ?? bounds.getCenter(), {
          draggable: true,
          icon: L.divIcon({
            className: "pin-marker",
            iconSize: [26, 26],
            iconAnchor: [13, 27],
          }),
        });
        if (start) marker.addTo(map);
        function place(position: Point) {
          if (!validPoint(position)) return;
          const latlng = L.latLng(position.lat, position.lng);
          marker.setLatLng(latlng).addTo(map);
          choose({ lat: latlng.lat, lng: latlng.lng });
        }
        position.current = (p) => {
          map.setView(p, 16);
          place(p);
        };
        marker.on("dragend", () => place(marker.getLatLng()));
        map.on("click", (event) => place(event.latlng.wrap()));
        map.on("keypress", (event) => {
          if (event.originalEvent.key === "Enter") place(map.getCenter());
        });
        const resize = new ResizeObserver(() =>
          map.invalidateSize({ pan: false }),
        );
        resize.observe(host.current);
        clean = () => {
          position.current = (p) => choose(p);
          resize.disconnect();
          map.remove();
        };
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      clean?.();
    };
  }, [attempt, cities, selected]);
  return (
    <div className="delivery-pin">
      <div className="pin-status" aria-live="polite">
        <MapPin size={16} aria-hidden />
        {point
          ? message || (german ? "Prüfung…" : "Checking…")
          : german
            ? "Eingang auf der Karte markieren"
            : "Tap your entrance on the map"}
      </div>
      {cities.length > 0 && (
        <label>
          {german ? "Kartenansicht" : "Map view"}
          <select
            value={selected}
            onChange={(event) => select(event.target.value)}
          >
            <option value="">
              {german ? "Ort auswählen" : "Choose a city"}
            </option>
            {cities.map((c) => (
              <option key={c.cityId} value={c.cityId}>
                {c.name} · {c.country}
              </option>
            ))}
          </select>
        </label>
      )}
      <div
        className="pin-frame"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div
          ref={host}
          className="pin-map"
          role="region"
          aria-label={german ? "Lieferort" : "Delivery point"}
        />
        {offline && <small>© OpenStreetMap contributors</small>}
      </div>
      {offline && missingMap && (
        <small>
          {german
            ? "Keine Straßenkarte für diesen Ausschnitt. Koordinaten prüfen."
            : "No street map for this area. Check the coordinates."}
        </small>
      )}
      <Coordinates
        key={point?.lat + ":" + point?.lng}
        point={point}
        german={german}
        apply={(p) => (failed ? onChange(p) : position.current(p))}
      />
      {failed && (
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            retry((i) => i + 1);
          }}
        >
          {german ? "Karte erneut laden" : "Retry loading map"}
        </button>
      )}
    </div>
  );
}

function Coordinates({
  point,
  german,
  apply,
}: {
  point?: Point;
  german: boolean;
  apply: (p: Point) => void;
}) {
  const [lat, setLat] = useState(point?.lat.toString() ?? "");
  const [lng, setLng] = useState(point?.lng.toString() ?? "");
  const coords = {
    lat: Number(lat.replace(",", ".")),
    lng: Number(lng.replace(",", ".")),
  };
  return (
    <details className="pin-coordinates">
      <summary>
        {german ? "Koordinaten" : "Coordinates"}{" "}
        {point && " · " + point.lat.toFixed(5) + ", " + point.lng.toFixed(5)}
      </summary>
      <div className="address-pair">
        <label>
          {german ? "Breitengrad" : "Latitude"}
          <input
            inputMode="decimal"
            value={lat}
            onChange={(e) => setLat(e.target.value)}
          />
        </label>
        <label>
          {german ? "Längengrad" : "Longitude"}
          <input
            inputMode="decimal"
            value={lng}
            onChange={(e) => setLng(e.target.value)}
          />
        </label>
      </div>
      <button
        type="button"
        disabled={!lat.trim() || !lng.trim() || !validPoint(coords)}
        onClick={() => apply(coords)}
      >
        {german ? "Markierung setzen" : "Set pin"}
      </button>
    </details>
  );
}
