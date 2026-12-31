import type * as Leaflet from 'leaflet';

// Where map pictures come from. The only file that names a tile host, so changing the provider is one edit, or one
// setting: VITE_MAP_TILES_URL (a Leaflet template with {z}/{x}/{y}) and VITE_MAP_TILES_ATTRIBUTION.
//
// The CARTO tiles used before now answer requests without a key with a picture of the words "API KEY REQUIRED", and
// with status 200, so nothing noticed. OpenStreetMap's own tiles need no key. They are meant for modest use.

export interface Basemap {
  url: string;
  attribution: string;
  maxZoom: number;
  /** Put on the tile layer only, so pins and routes keep their colours. */
  className?: string;
}

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const basemapFor = (dark: boolean, settings: Record<string, string | undefined> = env): Basemap => {
  const className = dark ? 'ds-map-dark' : undefined;
  const url = settings.VITE_MAP_TILES_URL?.trim();
  if (url) return { url, attribution: settings.VITE_MAP_TILES_ATTRIBUTION?.trim() || '© OpenStreetMap contributors', maxZoom: 20, className };
  return {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    maxZoom: 19,
    className
  };
};

/** This many failed tiles with none loaded, and the map says its background is missing. */
export const TILE_FAILURES = 4;

const isDark = (): boolean => typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

/**
 * Puts the background on a map and keeps it on the page's theme. `onMissing(true)` when tiles do not load (the pins and
 * the route still do), `onMissing(false)` when they come back. Returns the cleanup.
 */
export const addBasemap = (L: typeof Leaflet, map: Leaflet.Map, { credit, onMissing }: { credit?: string; onMissing?: (missing: boolean) => void } = {}): (() => void) => {
  let layer: Leaflet.TileLayer | null = null;
  let failures = 0;
  let missing = false;
  const say = (next: boolean) => {
    if (missing === next) return;
    missing = next;
    onMissing?.(next);
  };
  const lay = () => {
    const base = basemapFor(isDark());
    const next = L.tileLayer(base.url, {
      attribution: credit ? `${base.attribution} · ${credit}` : base.attribution,
      maxZoom: base.maxZoom,
      className: base.className ?? '',
      // Modest use of a shared server: load what the map comes to rest on, not every zoom it flies through.
      updateWhenIdle: true,
      updateWhenZooming: false,
      keepBuffer: 1,
      // OpenStreetMap turns away requests that do not say which site they come from.
      referrerPolicy: 'strict-origin-when-cross-origin'
    });
    next.on('tileerror', () => {
      failures += 1;
      if (failures >= TILE_FAILURES) say(true);
    });
    next.on('tileload', () => {
      failures = 0;
      say(false);
    });
    layer?.remove();
    layer = next.addTo(map);
  };
  lay();
  let dark = isDark();
  const theme = new MutationObserver(() => {
    if (isDark() === dark) return;
    dark = isDark();
    lay();
  });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => {
    theme.disconnect();
    layer?.remove();
  };
};

type Spot = { lat: number; lng: number };
const pair = ({ lat, lng }: Spot): string => encodeURIComponent(`${lat},${lng}`);

/** The place in Google Maps: by its position, so it is never another place with the same name. */
export const openInMapsUrl = (spot: Spot): string => `https://www.google.com/maps/search/?api=1&query=${pair(spot)}`;

/** The same place in Apple Maps, which writes the name on the pin. */
export const openInAppleMapsUrl = (spot: Spot, name?: string): string => `https://maps.apple.com/?ll=${pair(spot)}&q=${name ? encodeURIComponent(name) : pair(spot)}`;

export type RouteMode = 'driving' | 'walking' | 'bicycling' | 'transit';
/** Google takes a start, an end and at most nine stops between them. */
export const ROUTE_STOPS = 11;

/** The way through several places in Google Maps, in order. Null when there is no way to show or too many stops for one link. */
export const openRouteUrl = (spots: readonly Spot[], mode?: RouteMode): string | null => {
  if (spots.length < 2 || spots.length > ROUTE_STOPS) return null;
  const between = spots.slice(1, -1).map(pair).join('%7C');
  return `https://www.google.com/maps/dir/?api=1&origin=${pair(spots[0])}&destination=${pair(spots[spots.length - 1])}${between ? `&waypoints=${between}` : ''}${mode ? `&travelmode=${mode}` : ''}`;
};
