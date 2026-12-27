import type * as Leaflet from "leaflet";

const token = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN?.trim();
export const mapboxEnabled = !!token?.startsWith("pk.");

export function addStreetMap(
  L: typeof Leaflet,
  map: Leaflet.Map,
  offline: () => void,
) {
  if (!mapboxEnabled || !token) {
    offline();
    return;
  }
  // Use Mapbox's official logo artwork with the Leaflet attribution control.
  if (!document.getElementById("mapbox-attribution-style")) {
    const style = document.createElement("link");
    style.id = "mapbox-attribution-style";
    style.rel = "stylesheet";
    style.href = "https://api.mapbox.com/mapbox-gl-js/v3.12.0/mapbox-gl.css";
    document.head.append(style);
  }
  const credits = L.control
    .attribution({ prefix: false, position: "bottomright" })
    .addTo(map);
  const Logo = L.Control.extend({
    onAdd() {
      const logo = L.DomUtil.create("a", "mapboxgl-ctrl-logo");
      logo.href = "https://www.mapbox.com/";
      logo.setAttribute("aria-label", "Mapbox");
      logo.style.cssText =
        "display:block;width:88px;height:23px;margin:6px;pointer-events:auto";
      return logo;
    },
  });
  const logo = new Logo({ position: "bottomleft" }).addTo(map);
  const tiles = L.tileLayer(
    "https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/256/{z}/{x}/{y}?access_token=" +
      encodeURIComponent(token),
    {
      maxZoom: 19,
      attribution:
        '<a href="https://www.mapbox.com/about/maps/">© Mapbox</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · <a href="https://apps.mapbox.com/feedback/">Improve this map</a>',
    },
  );
  tiles.once("tileerror", () => {
    if (!map.hasLayer(tiles)) return;
    tiles.remove();
    logo.remove();
    credits.remove();
    offline();
  });
  tiles.addTo(map);
}
