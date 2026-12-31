// SerpApi: Google Hotels as data. Used only when SERPAPI_API_KEY is set, which is the owner's decision: the figures are
// read off Google's pages and carry no licence of their own, so every one is shown with its source and a link there.
// Shape: serpapi.com/google-hotels-api. 250 free searches a month, so one search per place and no detail calls.

import { envKey, fetchJson } from '../../ai/tools/http.js';
import { TtlCache } from '../cache.js';
import { TRAVEL_MAX_BYTES, waitFor } from './post.js';

const SEARCH = 'https://serpapi.com/search.json';
const kept = new TtlCache<unknown>(6 * 60 * 60_000, 150);
/** Test helper. */
export const __resetSerpapi = (): void => kept.clear();

export const serpapiReady = (): boolean => Boolean(envKey('SERPAPI_API_KEY'));

type Json = Record<string, any>;

/** One search with any engine. Null without a key. The key is added here and never leaves this function. */
export const serpapi = async (params: Record<string, string | number>, opts: { signal?: AbortSignal; waitMs?: number } = {}): Promise<Json | null> => {
  const key = envKey('SERPAPI_API_KEY');
  if (!key) return null;
  const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)] as [string, string]));
  q.sort();
  const asked = q.toString();
  const work = kept.getOrSet(asked, async () => {
    const body = await fetchJson<Json>(`${SEARCH}?${asked}&api_key=${encodeURIComponent(key)}`, { timeoutMs: 14_000, maxBytes: TRAVEL_MAX_BYTES });
    // A search with no results also comes as `error`; it is an answer, not a fault.
    if (typeof body?.error === 'string' && !/hasn't returned any results|no results/i.test(body.error)) throw new Error('SerpApi could not search');
    return body ?? {};
  });
  return (await waitFor(work, opts.waitMs ?? 14_000, opts.signal)) as Json;
};

export interface SerpTheme {
  name: string;
  mentions: number;
  positive: number;
  negative: number;
}
export interface SerpHotel {
  name: string;
  lat?: number;
  lng?: number;
  kind?: string;
  /** Out of 5. */
  rating?: number;
  reviews?: number;
  website?: string;
  nightly?: { amount: number; currency: string; withTaxes: boolean; seller?: string };
  /** What guests talk about, with how many liked it. */
  themes: SerpTheme[];
  amenities: string[];
}
export interface SerpHotels {
  hotels: SerpHotel[];
  /** The same search on Google, for the source link. */
  page: string;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown, max = 160): string | undefined => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : undefined);

export const parseGoogleHotels = (body: unknown, currency: string): SerpHotels => {
  const b = (body ?? {}) as Json;
  // A search that names one hotel puts that hotel at the top level instead of in a list.
  const rows = (Array.isArray(b.properties) ? b.properties : b.name && b.gps_coordinates ? [b] : []) as Json[];
  const url = str(b.search_metadata?.google_hotels_url, 2_000);
  const hotels = rows.flatMap((p): SerpHotel[] => {
    const name = str(p?.name, 120);
    if (!name) return [];
    const amount = num(p.rate_per_night?.extracted_lowest);
    const before = num(p.rate_per_night?.extracted_before_taxes_fees);
    const rating = num(p.overall_rating);
    return [
      {
        name,
        lat: num(p.gps_coordinates?.latitude),
        lng: num(p.gps_coordinates?.longitude),
        kind: str(p.hotel_class, 40) ?? (p.type === 'vacation rental' ? 'Holiday rental' : undefined),
        rating: rating && rating > 0 && rating <= 5 ? rating : undefined,
        reviews: num(p.reviews),
        website: str(p.link, 500)?.startsWith('https://') ? str(p.link, 500) : undefined,
        nightly: amount && amount > 0 ? { amount, currency, withTaxes: before !== undefined && before < amount, seller: str(p.prices?.[0]?.source, 40) } : undefined,
        themes: ((Array.isArray(p.reviews_breakdown) ? p.reviews_breakdown : []) as Json[]).flatMap((t): SerpTheme[] => {
          const title = str(t?.description, 60) ?? str(t?.name, 60);
          const mentions = num(t?.total_mentioned);
          return title && mentions ? [{ name: title, mentions, positive: num(t.positive) ?? 0, negative: num(t.negative) ?? 0 }] : [];
        }),
        amenities: (Array.isArray(p.amenities) ? p.amenities : []).map((a: unknown) => str(a, 60)).filter((a: unknown): a is string => !!a)
      }
    ];
  });
  return { hotels, page: url?.startsWith('https://www.google.') ? url : 'https://www.google.com/travel/hotels' };
};

export interface GoogleHotelsAsk {
  query: string;
  checkin: string;
  checkout: string;
  adults: number;
  /** The ages of the children in the same room. */
  childAges?: number[];
  currency: string;
}
/** Hotels for a place and dates, rated 4 and up. Null when no key is set. */
export const googleHotels = async (ask: GoogleHotelsAsk, opts: { signal?: AbortSignal; waitMs?: number } = {}): Promise<SerpHotels | null> => {
  // The service takes ages from 1 on, and counts a baby under one as 1.
  const kids = ask.childAges?.length ? { children: ask.childAges.length, children_ages: ask.childAges.map((a) => Math.max(1, a)).join(',') } : {};
  const body = await serpapi(
    { engine: 'google_hotels', q: ask.query, check_in_date: ask.checkin, check_out_date: ask.checkout, adults: ask.adults, ...kids, currency: ask.currency, hl: 'en', gl: 'us', rating: 8 },
    opts
  );
  return body ? parseGoogleHotels(body, ask.currency) : null;
};
