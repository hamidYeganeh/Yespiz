import {Button as RideButton} from "@heroui/react";
import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import type { Point } from "../shifts/shifts";
import { Panel } from "../../shared/elements";
import { LocateFixed, MapPin, Check, X } from "lucide-react";

const key = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN;
const center: Point = { lat: 48.2082, lng: 16.3738 };
export function Street({
  branch,
  destination,
  active,
  job,
  vehicle,
}: {
  vehicle?: string;
  branch?: Point;
  destination?: Point;
  active: boolean;
  job: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const tiles = useRef<Leaflet.TileLayer | null>(null);
  const [map, bind] = useState<Leaflet.Map>();
  const [current, locate] = useState<Point>();
  const [hint, say] = useState("");
  const [choosing, choose] = useState(false);
  const [problem, report] = useState(false);
  const [fallback, failed] = useState(false);
  const [ready, loaded] = useState(false);
  const [route, estimate] = useState("");
  useEffect(() => {
    let alive = true,
      instance: Leaflet.Map | undefined;
    void import("leaflet")
      .then((L) => {
        if (!alive || !ref.current) return;
        const m = (instance = L.map(ref.current, {
          zoomControl: false,
          attributionControl: false,
        }).setView(center, 16));
        L.control.attribution({ prefix: false, position: "topleft" }).addTo(m);
        tiles.current = L.tileLayer(
          "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
          {
            maxZoom: 19,
            attribution:
              '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>',
          },
        )
          .on("tileerror", () => failed(true))
          .on("tileload", () => {
            failed(false);
            loaded(true);
          })
          .addTo(m);
        bind(m);
      })
      .catch(() => failed(true));
    const restore = () => tiles.current?.redraw();
    window.addEventListener("online", restore);
    return () => {
      window.removeEventListener("online", restore);
      tiles.current = null;
      alive = false;
      instance?.remove();
    };
  }, []);
  const mode =
    vehicle === "car" || vehicle === "scooter" ? "driving" : "cycling";
  const hasDestination = !!destination;
  const from = current ?? branch,
    to = destination ?? branch;
  const lat = from?.lat,
    lng = from?.lng,
    endLat = to?.lat,
    endLng = to?.lng;
  useEffect(() => {
    if (!map) return;
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 7000);
    let layer: Leaflet.LayerGroup | undefined;
    void import("leaflet").then(async (L) => {
      if (ctrl.signal.aborted) return;
      const group = (layer = L.layerGroup().addTo(map));
      const start =
        lat === undefined || lng === undefined ? undefined : L.latLng(lat, lng);
      const end =
        endLat === undefined || endLng === undefined
          ? undefined
          : L.latLng(endLat, endLng);
      estimate("");
      if (!active) return;
      map.invalidateSize({ pan: false });
      const marker = (point: Leaflet.LatLng, cls: string, title?: string) =>
        L.marker(point, {
          icon: L.divIcon({
            className: cls,
            iconSize: [16, 16],
            html: title ? "<span>" + title + "</span>" : "",
          }),
          interactive: false,
        }).addTo(group);
      if (start)
        marker(
          start,
          current ? "dot" : "store-dot",
          job ? (current ? "You" : "Pickup") : undefined,
        );
      if (end && (!start || !end.equals(start)))
        marker(end, "pin", hasDestination ? "Drop-off" : "Pickup");
      if (start && end && !start.equals(end)) {
        const a = map.project(start),
          z = map.project(end);
        const curve = Array.from({ length: 33 }, (_, i) => {
          const t = i / 32,
            bend = 0.56 * t * (1 - t);
          return map.unproject(
            L.point(
              a.x + (z.x - a.x) * t + (z.y - a.y) * bend,
              a.y + (z.y - a.y) * t - (z.x - a.x) * bend,
            ),
          );
        });
        const line = L.polyline(curve, {
          color: "#293521",
          weight: 3.5,
          className: "ride-path",
          lineCap: "round",
        }).addTo(group);
        map.fitBounds(line.getBounds(), {
          paddingTopLeft: [
            57,
            job ? Math.min(140, Math.round(map.getSize().y * 0.2)) : 105,
          ],
          paddingBottomRight: [
            57,
            Math.round(
              map.getSize().y *
                (job ? (map.getSize().y <= 740 ? 0.7 : 0.585) : 0.23),
            ),
          ],
          maxZoom: 16,
          animate: false,
        });
        estimate((start.distanceTo(end) / 1000).toFixed(1) + " km direct");
        if (!key?.startsWith("pk.")) return;
        try {
          const res = await fetch(
            "https://api.mapbox.com/directions/v5/mapbox/" +
              mode +
              "/" +
              [start, end].map((p) => p.lng + "," + p.lat).join(";") +
              "?geometries=geojson&overview=full&access_token=" +
              encodeURIComponent(key),
            { signal: ctrl.signal, cache: "no-store" },
          );
          if (!res.ok) return;
          const data = (await res.json()).routes?.[0];
          if (!data || ctrl.signal.aborted) return;
          line
            .setLatLngs(
              data.geometry.coordinates.map(([x, y]: number[]) => [y, x]),
            )
            .setStyle({ dashArray: "" });
          estimate(
            (data.distance / 1000).toFixed(1) +
              " km · " +
              Math.ceil(data.duration / 60) +
              " min · " +
              mode,
          );
        } catch {
          /* Keep the schematic arc; distance is straight-line. */
        }
      } else {
        map.setView(start ?? end ?? center, 16, { animate: false });
        if (job)
          map.panBy(
            [
              0,
              Math.round(
                map.getSize().y * (map.getSize().y <= 740 ? 0.25 : 0.23),
              ),
            ],
            {
              animate: false,
            },
          );
      }
    });
    return () => {
      clearTimeout(timeout);
      ctrl.abort();
      layer?.remove();
    };
  }, [
    map,
    lat,
    lng,
    endLat,
    endLng,
    current,
    active,
    mode,
    job,
    hasDestination,
  ]);
  const [permission, ask] = useState(false),
    [moved, mark] = useState(false);
  useEffect(() => {
    if (!map || !choosing) return;
    const move = () => mark(true);
    map.on("movestart", move);
    return () => {
      map.off("movestart", move);
    };
  }, [map, choosing]);
  function find() {
    say("Locating…");
    const denied = () => {
      say("");
      report(true);
    };
    if (!navigator.geolocation) return denied();
    navigator.geolocation.getCurrentPosition(
      (p) => {
        locate({ lat: p.coords.latitude, lng: p.coords.longitude });
        say("");
        choose(false);
      },
      denied,
      { timeout: 10000, maximumAge: 0 },
    );
  }
  return (
    <div className="street">
      <svg width="0" height="0" aria-hidden>
        <defs>
          <linearGradient id="route-ink" x1="0%" y1="0%" x2="95%" y2="35%">
            <stop stopColor="var(--foreground)" />
            <stop offset="1" stopColor="var(--focus)" />
          </linearGradient>
        </defs>
      </svg>
      <div ref={ref} className="tiles" data-pending={!ready} />
      {permission && active && (
        <Panel
          art="location"
          title="Use your location"
          close={() => ask(false)}
        >
          <p>
            Allow location access to center the map and see the route from your
            current position.
          </p>
          <div className="actions">
            <RideButton variant="ghost"
              className="ink"
              onPress={() => {
                ask(false);
                find();
              }}
            >
              Continue
            </RideButton>
            <RideButton variant="ghost"
              aria-label="Close"
              className="cancel-circle"
              onPress={() => ask(false)}
            >
              ×
            </RideButton>
          </div>
        </Panel>
      )}
      {problem && active && (
        <Panel
          title="Location unavailable"
          art="lost"
          close={() => report(false)}
        >
          <p>
            Allow location access in your device settings, or position the pin
            on the map.
          </p>
          <div className="actions">
            <RideButton variant="ghost"
              className="ink"
              onPress={() => {
                report(false);
                mark(false);
                choose(true);
                say("Move the map to set your location");
              }}
            >
              Choose manually
            </RideButton>
            <RideButton variant="ghost"
              className="cancel-circle"
              aria-label="Close"
              onPress={() => report(false)}
            >
              ×
            </RideButton>
          </div>
        </Panel>
      )}
      {choosing ? (
        <>
          <MapPin size={42} className="crosshair" />
          <div className="loc-picker">
            <RideButton variant="ghost"
              aria-label="Cancel"
              className="cancel-circle"
              onPress={() => {
                choose(false);
                say("");
              }}
            >
              <X />
            </RideButton>
            <RideButton variant="ghost"
              isDisabled={!moved}
              onPress={() => {
                if (map) locate(map.getCenter());
                choose(false);
                say("");
              }}
            >
              <Check /> Use this point
            </RideButton>
          </div>
        </>
      ) : (
        <RideButton variant="ghost"
          aria-description="Hold or right-click to place a pin"
          onContextMenu={(e) => {
            e.preventDefault();
            mark(false);
            choose(true);
            say("Move the map to set your location");
          }}
          aria-label="Find my location"
          className="round locate"
          onPress={() => (current ? find() : ask(true))}
        >
          <LocateFixed />
        </RideButton>
      )}
      {(hint || route || fallback || !ready) && (
        <span className="map-hint">
          {hint ||
            (fallback ? (
              <RideButton variant="ghost"
                className="retry-map"
                onPress={() => tiles.current?.redraw()}
              >
                Map unavailable · Retry
              </RideButton>
            ) : (
              route || "Loading map…"
            ))}
        </span>
      )}
    </div>
  );
}
