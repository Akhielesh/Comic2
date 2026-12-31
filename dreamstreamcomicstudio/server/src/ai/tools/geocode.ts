// Where a written place is: one look-up for every tool, with one cache and one polite queue (lib/hostPace.ts).
//
// The answer says which of three things happened: the place was found, there is no such place, or nobody could be asked.
// The last one is never reported as "not found". A city written with its country, or any well-known city while the map
// service is away, comes from the list on this server (lib/geo/cities.ts).
// Place data: OpenStreetMap contributors (ODbL) through Nominatim; GeoNames (CC BY 4.0) for the list.

import tzLookup from '@photostructure/tz-lookup';
import { countryFilterOf, countryName } from '../trip/place.js';
import { TtlCache, orStopped } from '../../lib/cache.js';
import { CITIES_CREDIT, findCity, type City } from '../../lib/geo/cities.js';
import { __resetOsmSearch, searchOsm } from '../../lib/geo/osmSearch.js';
import { failureReason } from './http.js';

const LOOKUP_MS = 7_000;

export interface Spot {
  lat: number;
  lng: number;
  /** Short, for a card: "Lyon, France". */
  label: string;
  /** The whole address line, when the map service gave one. */
  full?: string;
  /** ISO 3166-1 alpha-2, in capitals. */
  countryCode?: string;
  /** IANA time zone. */
  tz?: string;
  /** The words were a whole country, so the point is only its middle. */
  isCountry?: true;
}
export type Located =
  | { status: 'found'; spot: Spot; source: { url: string; title: string } }
  | { status: 'none' }
  /** `reason`: a few words that are safe to show. */
  | { status: 'down'; reason: string };

const OSM_CREDIT = { url: 'https://www.openstreetmap.org/copyright', title: 'Place search: OpenStreetMap contributors' };

export const zoneAt = (lat: number, lng: number): string | undefined => {
  try {
    return tzLookup(lat, lng);
  } catch {
    return undefined;
  }
};

const withZone = (spot: Spot): Spot => {
  const tz = zoneAt(spot.lat, spot.lng);
  return tz ? { ...spot, tz } : spot;
};

/** Countries where people name the state with the town. */
const NAMES_ITS_STATES = new Set(['US', 'CA', 'AU']);

interface Row {
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  addresstype?: string;
  address?: Record<string, string>;
}

/** "Lyon, France"; "Austin, Texas, United States"; for a street address its first two parts and the country. */
const shortLabel = (row: Row, asked: string): string => {
  const parts = String(row.display_name || asked).split(',').map((s) => s.trim()).filter(Boolean);
  const cc = row.address?.country_code?.toUpperCase();
  const country = countryName(cc) ?? row.address?.country;
  if (!country) return parts.length > 2 ? [parts[0], parts[1], parts[parts.length - 1]].join(', ') : parts.join(', ');
  const state = cc && NAMES_ITS_STATES.has(cc) ? row.address?.state : undefined;
  const name = row.name || (/^\d+[a-z]?$/i.test(parts[0]) ? `${parts[0]} ${parts[1] ?? ''}`.trim() : parts[0]);
  return [...new Set([name, state, country].filter((s): s is string => !!s))].join(', ');
};

/** Nominatim's first row as a spot. Null for a row without a position. Pure. */
export const spotOf = (row: unknown, asked: string): Spot | null => {
  const r = row as Row | null;
  const lat = r?.lat === undefined ? NaN : Number(r.lat);
  const lng = r?.lon === undefined ? NaN : Number(r.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const cc = r!.address?.country_code?.toUpperCase();
  return withZone({
    lat,
    lng,
    label: shortLabel(r!, asked),
    ...(r!.display_name ? { full: r!.display_name } : {}),
    ...(cc && /^[A-Z]{2}$/.test(cc) ? { countryCode: cc } : {}),
    ...(r!.addresstype === 'country' ? { isCountry: true as const } : {})
  });
};

const cityLabel = (c: City): string => [c.name.replace(/, D\.C\.$/, ' DC'), c.state, countryName(c.countryCode) ?? c.countryCode].filter(Boolean).join(', ');
const fromCity = (c: City): Located => ({
  status: 'found',
  spot: withZone({ lat: c.lat, lng: c.lng, label: cityLabel(c), countryCode: c.countryCode }),
  source: CITIES_CREDIT
});

/** "48.8584, 2.2945": the point itself. */
const coordinates = (text: string): Spot | null => {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const [lat, lng] = [Number(m[1]), Number(m[2])];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? withZone({ lat, lng, label: `${lat}, ${lng}` }) : null;
};

/** Where a place is does not change from hour to hour. `null`: the service has no such place (asked again sooner). */
const found = new TtlCache<{ spot: Spot | null }>(24 * 3_600_000, 1_000);
const NONE_MS = 3_600_000;
/** Test hook. */
export const __resetGeocode = (): void => {
  found.clear();
  __resetOsmSearch();
};

const ask = async (text: string, timeoutMs: number): Promise<Spot | null> => {
  // The same question a trip asks for the same words, so whoever comes second has the answer already.
  const rows = await searchOsm(text, { country: countryFilterOf(text), timeoutMs });
  return spotOf(rows[0], text);
};

/** Look one place up. Never throws, except for the caller's own stop. */
export const locate = async (written: string, signal?: AbortSignal, timeoutMs = LOOKUP_MS): Promise<Located> => {
  const text = written.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!text) return { status: 'none' };
  const point = coordinates(text);
  if (point) return { status: 'found', spot: point, source: OSM_CREDIT };
  const key = text.toLowerCase();
  const known = found.get(key);
  if (known) return known.spot ? { status: 'found', spot: known.spot, source: OSM_CREDIT } : { status: 'none' };
  // "Lyon, France" is one city and one only: nobody needs to be asked.
  const listed = findCity(text);
  if (listed?.exact) return fromCity(listed.city);
  try {
    // Shared and finished for whoever else asks, so one person's stop does not end it for them.
    const { spot } = await orStopped(
      found.getOrSet(key, async () => ({ spot: await ask(text, timeoutMs) })),
      signal
    );
    if (!spot) found.set(key, { spot }, NONE_MS);
    return spot ? { status: 'found', spot, source: OSM_CREDIT } : { status: 'none' };
  } catch (err) {
    if (signal?.aborted) throw err;
    return listed ? fromCity(listed.city) : { status: 'down', reason: failureReason(err) };
  }
};
