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

/** The place in the person's own maps app, for when the picture is missing. */
export const openInMapsUrl = ({ lat, lng }: { lat: number; lng: number }): string =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
