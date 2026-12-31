// Foursquare Places: names, addresses, websites and phones for local search, when FOURSQUARE_API_KEY is set.
// Otherwise, and whenever it fails, the caller uses keyless OpenStreetMap.
//
// What the free plan really gives (since 1 June 2026): 500 calls a month, and only the fields in PRO_FIELDS. Ratings,
// prices, photos and hours are paid fields: naming one of them on an account without credits fails the WHOLE call.
// So they are asked for only when FOURSQUARE_PREMIUM is on, and a refusal is retried once without them.
// Shape: docs.foursquare.com, GET /places/search, version 2025-06-17. Show "Powered by Foursquare" with the results.

import type { PlaceResult, PlacesResultsArtifact } from '../../../../apiTypes.js';
import type { TripDiet } from '../../../../shared/trip/types.js';
import { FOURSQUARE_API_KEY, FOURSQUARE_API_VERSION } from '../../config.js';
import { TtlCache } from '../../lib/cache.js';
import { dietSearchWords } from '../../lib/travel/diet.js';
import { isNameQuery, nameSearchTerm, rankByNameMatch } from './places.js';
import { envKey, fetchJson, HttpStatusError } from './http.js';

const SEARCH_URL = 'https://places-api.foursquare.com/places/search';
const DEFAULT_RADIUS_M = 2500;
const NAME_RADIUS_M = 12_000;
const LIMIT = 12;

const PRO_FIELDS = 'fsq_place_id,name,latitude,longitude,location,categories,distance,tel,website';
const PREMIUM_FIELDS = 'hours,rating,price,photos';

export const foursquareEnabled = (): boolean => Boolean(FOURSQUARE_API_KEY);
const premiumWanted = (): boolean => /^(1|on|true|yes)$/i.test(envKey('FOURSQUARE_PREMIUM') ?? '');

/** Why it failed, so a dead key is not reported as a busy service. */
export type FoursquareFault =
  /** The key is wrong, old or switched off: somebody has to replace it. */
  | 'key'
  /** The month's free calls or the account's credits are gone. */
  | 'credits'
  /** Too many calls at once: it works again shortly. */
  | 'busy'
  /** Anything else. */
  | 'down';

export class FoursquareError extends Error {
  constructor(public fault: FoursquareFault, public status: number, message: string) {
    super(message);
    this.name = 'FoursquareError';
  }
}

/** The service's own words, without anything that could be a key, at most 200 characters. */
export const faultWords = (body: string, secret = FOURSQUARE_API_KEY): string => {
  let said = body;
  try {
    const json = JSON.parse(body) as { message?: unknown; error?: unknown };
    said = typeof json?.message === 'string' ? json.message : typeof json?.error === 'string' ? json.error : '';
  } catch {
    if (/<\w+/.test(body)) said = ''; // an HTML error page says nothing useful
  }
  if (secret) said = said.split(secret).join('[key]');
  return said
    .replace(/\b(?:Bearer\s+)?[A-Za-z0-9_-]{24,}\b/g, '[key]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
};

const faultOf = (err: HttpStatusError): FoursquareError => {
  const words = faultWords(err.detail);
  const fault: FoursquareFault =
    /credit|billing|payment/i.test(words) || err.status === 402 ? 'credits' : err.status === 401 || err.status === 403 ? 'key' : err.status === 429 ? 'busy' : 'down';
  return new FoursquareError(fault, err.status, `Foursquare answered ${err.status}${words ? `: ${words}` : ''}`);
};

/** What was learned about the account today, so a refusal is not asked for again until tomorrow. */
const today = (): string => new Date().toISOString().slice(0, 10);
let refused: { day: string; premium?: true; all?: FoursquareError } = { day: '' };
const refusedToday = () => (refused.day === today() ? refused : (refused = { day: today() }));

const found = new TtlCache<unknown>(24 * 60 * 60_000, 200);
/** Test helper. */
export const __resetFoursquare = (): void => {
  refused = { day: '' };
  found.clear();
};

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Foursquare rates from 0 to 10, always: shown out of 5, one decimal. A true 4.8 of 10 is 2.4 of 5. */
export const normalizeRating = (raw: unknown): number | undefined => {
  const r = num(raw);
  return r === undefined || r <= 0 || r > 10 ? undefined : Math.round((r / 2) * 10) / 10;
};

// Build a usable photo URL from a Foursquare photo object (prefix + size + suffix).
export const fsqPhotoUrl = (photo: any): string | undefined => {
  if (!photo) return undefined;
  if (typeof photo === 'string') return photo;
  if (typeof photo.prefix === 'string' && typeof photo.suffix === 'string') {
    return `${photo.prefix}400x400${photo.suffix}`;
  }
  return undefined;
};

const hoursOf = (p: any): string | undefined => {
  const h = p?.hours;
  if (!h) return undefined;
  if (typeof h === 'string') return h;
  if (typeof h.display === 'string') return h.display;
  if (typeof h.open_now === 'boolean') return h.open_now ? 'Open now' : 'Closed';
  return undefined;
};

/** Parse a Foursquare search response into PlaceResults (pure + testable). */
export const parseFoursquare = (json: any): PlaceResult[] => {
  const results: any[] = Array.isArray(json?.results) ? json.results : [];
  const out: PlaceResult[] = [];
  for (const p of results) {
    const name = p?.name;
    const lat = num(p?.latitude);
    const lng = num(p?.longitude);
    if (!name || lat === undefined || lng === undefined) continue;
    const category =
      (Array.isArray(p?.categories) && p.categories[0]?.name) ||
      (Array.isArray(p?.categories) && p.categories[0]?.short_name) ||
      undefined;
    const distM = num(p?.distance);
    const photo = Array.isArray(p?.photos) ? fsqPhotoUrl(p.photos[0]) : undefined;
    const rating = normalizeRating(p?.rating);
    out.push({
      name,
      category: typeof category === 'string' ? category : undefined,
      lat,
      lng,
      distanceKm: distM !== undefined ? Math.round((distM / 1000) * 100) / 100 : undefined,
      address: p?.location?.formatted_address || p?.location?.address || undefined,
      openingHours: hoursOf(p),
      website: typeof p?.website === 'string' ? p.website : undefined,
      phone: typeof p?.tel === 'string' ? p.tel : undefined,
      image: photo,
      rating,
      ...(rating !== undefined ? { ratingScale: 5 } : {}),
      price: num(p?.price),
      mapUrl: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
      source: 'Foursquare',
      ...(typeof p?.fsq_place_id === 'string' && /^[\w-]+$/.test(p.fsq_place_id) ? { sourceUrl: `https://foursquare.com/v/${p.fsq_place_id}` } : {})
    });
  }
  // Foursquare already ranks by relevance/distance; keep its order but cap.
  return out.slice(0, LIMIT);
};

export interface FsqArgs {
  query: string;
  near?: string;
  userLocation?: { lat: number; lng: number };
  label: string; // human label for the category (from osmFilters)
  diet?: TripDiet[];
}

/** One search. Through fetchJson, so the budget (lib/providerUsage.ts: 'foursquare') counts and caps every call. */
const search = async (params: URLSearchParams, signal?: AbortSignal): Promise<unknown> => {
  const known = refusedToday();
  if (known.all) throw known.all;
  const ask = async (premium: boolean): Promise<unknown> => {
    const q = new URLSearchParams(params);
    q.set('fields', premium ? `${PRO_FIELDS},${PREMIUM_FIELDS}` : PRO_FIELDS);
    const url = `${SEARCH_URL}?${q.toString()}`;
    const kept = found.get(url);
    if (kept !== undefined) return kept;
    const json = await fetchJson<unknown>(url, {
      timeoutMs: 7_000, // leaves OpenStreetMap time to answer instead
      accept: 'application/json',
      headers: { Authorization: `Bearer ${FOURSQUARE_API_KEY}`, 'X-Places-Api-Version': FOURSQUARE_API_VERSION },
      signal
    });
    found.set(url, json);
    return json;
  };
  const premium = premiumWanted() && !known.premium;
  try {
    return await ask(premium);
  } catch (err) {
    if (!(err instanceof HttpStatusError)) throw err;
    let fault = faultOf(err);
    if (premium && [400, 402, 403, 429].includes(err.status)) {
      try {
        const plain = await ask(false);
        if (fault.fault === 'credits' || fault.fault === 'key') known.premium = true;
        return plain;
      } catch (again) {
        if (!(again instanceof HttpStatusError)) throw again;
        fault = faultOf(again);
      }
    }
    console.warn(`[foursquare] ${fault.message}`);
    // A spent or dead account answers the same all day; a busy one does not.
    if (fault.fault === 'credits' || fault.fault === 'key') known.all = fault;
    throw fault;
  }
};

/** Its category can name the diet ("Vegan and Vegetarian Restaurant"); nothing else in the free fields does. */
const withDiet = (p: PlaceResult, diets: TripDiet[]): PlaceResult => {
  if (!diets.length) return p;
  const kind = (p.category ?? '').toLowerCase();
  const says = (d: TripDiet): PlaceResult['diet'] =>
    (d === 'vegetarian' && /vegetarian|vegan/.test(kind)) || (d === 'halal' && /halal/.test(kind)) || (d === 'kosher' && /kosher/.test(kind)) || (d === 'gluten-free' && /gluten/.test(kind))
      ? 'marked'
      : d === 'vegan' && /vegan/.test(kind)
        ? 'said' // one category covers vegan and vegetarian kitchens, so it does not settle it
        : 'ask';
  const each = diets.map(says);
  const diet = each.includes('ask') ? 'ask' : each.includes('said') ? 'said' : 'marked';
  return { ...p, diet, matchWhy: diet === 'ask' ? 'Foursquare does not say what this kitchen can cook: ask.' : `Foursquare lists it as ${p.category}.` };
};

export const findPlacesFoursquare = async (args: FsqArgs, signal?: AbortSignal): Promise<PlacesResultsArtifact> => {
  const diets = args.diet ?? [];
  const params = new URLSearchParams({ query: diets.length ? `${dietSearchWords(diets)} ${args.query}` : args.query, limit: String(LIMIT) });
  let near = 'your area';
  if (args.near && args.near.trim()) {
    // `radius` belongs to coordinates only; sent with a place name it is not a documented request.
    params.set('near', args.near.trim());
    near = args.near.trim();
  } else if (args.userLocation) {
    // About 100 metres: near enough for a walk.
    params.set('ll', `${args.userLocation.lat.toFixed(3)},${args.userLocation.lng.toFixed(3)}`);
    // Name searches get a wider net: a specific place is worth a drive.
    params.set('radius', String(isNameQuery(args.query) ? NAME_RADIUS_M : DEFAULT_RADIUS_M));
    near = 'your location';
  } else {
    throw new Error('I need a location. Name a place or enable location.');
  }

  let results = parseFoursquare(await search(params, signal)).map((p) => withDiet(p, diets));
  // A proper-name query ("mezeh") shows ONLY name matches (ranked) and titles
  // the card with the name itself — never padded with unrelated nearby spots.
  // When nothing matches the name we keep Foursquare's own relevance order.
  if (isNameQuery(args.query)) {
    const t = nameSearchTerm(args.query).toLowerCase();
    const named = results.filter((p) => p.name.toLowerCase().includes(t));
    if (named.length) results = rankByNameMatch(named, t);
  }
  // Derive a friendlier anchor for the map from the first result if we used "near me".
  const anchor = args.userLocation
    ? { lat: args.userLocation.lat, lng: args.userLocation.lng }
    : results[0]
      ? { lat: results[0].lat, lng: results[0].lng }
      : undefined;
  // A kind we have no word for ("nail salon") keeps its own words: the label would say restaurants.
  const label = isNameQuery(args.query) ? args.query : diets.length ? `${diets.join(', ')} ${args.label}` : args.label;
  return { query: label, near, anchor, results };
};
