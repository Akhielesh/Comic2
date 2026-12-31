// LiteAPI (Nuitee Connect): hotels with live prices, guest ratings and what guests liked and disliked.
// Shapes: docs.liteapi.travel, hotels/rates, data/hotels, data/hotel, data/reviews, prices/city (v3.0).
//
// Rules this file keeps, so no caller has to know them:
//  - A sandbox key returns sample data. It is never used for people: the service counts as "not connected".
//  - The public may only be shown the suggested selling price. The lower retail rate is for closed groups, so a hotel
//    without a suggested price has no price here.
//  - Rates are for the whole stay; the nightly figure is that total divided by the nights. A tax or fee marked
//    `included: true` is in the rate and is never added. One marked `included: false` is paid at the hotel: it is added to
//    the nightly figure and told apart. One that does not say is added too, so the figure is never too low, and is kept
//    in `unclear`, so whoever shows the price says "about" and names it. What is in another money is told, never added.
//  - The monthly price index costs money per call, so it runs only when LITEAPI_PRICE_INDEX is on.

import { envKey, fetchJson } from '../../ai/tools/http.js';
import { TtlCache } from '../cache.js';
import { postText, TRAVEL_MAX_BYTES, waitFor } from './post.js';

const API = 'https://api.liteapi.travel/v3.0';
/** Where a reader can see who the service is: it has no public page per hotel. */
export const LITEAPI_PAGE = 'https://www.liteapi.travel/';
const RATES_MS = 15 * 60_000;
const HOTEL_MS = 24 * 60 * 60_000;

const key = (): string | undefined => {
  const k = envKey('LITEAPI_API_KEY');
  return k && !/^sand/i.test(k) ? k : undefined;
};
export const liteapiReady = (): boolean => Boolean(key());
export const liteapiIndexReady = (): boolean => liteapiReady() && /^(1|on|true|yes)$/i.test(envKey('LITEAPI_PRICE_INDEX') ?? '');

export interface LiteQuote {
  side: 'liked' | 'complaint';
  text: string;
  /** Where the guest wrote it: "Tripadvisor". */
  source?: string;
  date?: string;
}

/** What the hotel itself asks for on the spot, for the whole stay. In another currency it is not in the nightly figure. */
export interface LiteFees {
  amount: number;
  currency: string;
  /** "resort fee and city tax". */
  names?: string;
}

export interface LiteHotel {
  id: string;
  name: string;
  lat?: number;
  lng?: number;
  address?: string;
  photo?: string;
  stars?: number;
  /** Out of 10. */
  rating?: number;
  reviews?: number;
  kind?: string;
  website?: string;
  price?: {
    nightly: number; total: number; nights: number; currency: string; seller?: string; room?: string; board?: string;
    /** The service listed the taxes and fees of this rate. Without a list nothing is known about them. */
    taxesListed?: true;
    /** Paid at the hotel, in the money of the price where there is one in it: then it is in the nightly figure. */
    fees?: LiteFees;
    /** Paid at the hotel too, in other money. */
    otherFees?: LiteFees[];
    /** Listed without a word on whether it is in the price. In the nightly figure when it is in the same money. */
    unclear?: LiteFees[];
    checkedAt: string;
  };
}

export interface LiteDetail extends Omit<LiteHotel, 'price'> {
  /** Made by the service out of guest reviews. */
  pros: string[];
  cons: string[];
  facilities: string[];
  closed: boolean;
  quotes: LiteQuote[];
}

type Json = Record<string, any>;
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const text = (v: unknown, max = 300): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/<[^>]{0,200}>/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : undefined;
};
const https = (v: unknown): string | undefined => (typeof v === 'string' && /^https:\/\//i.test(v) ? v : undefined);
const texts = (v: unknown, max = 8): string[] => (Array.isArray(v) ? v.map((x) => text(x, 160)).filter((x): x is string => !!x).slice(0, max) : []);
const score = (v: unknown): number | undefined => {
  const n = num(v);
  return n !== undefined && n > 0 && n <= 10 ? Math.round(n * 10) / 10 : undefined;
};
const point = (lat: unknown, lng: unknown): { lat?: number; lng?: number } => {
  const [a, b] = [num(lat), num(lng)];
  return a !== undefined && b !== undefined && (a !== 0 || b !== 0) && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lng: b } : {};
};

const headers = (): Record<string, string> => ({ 'X-API-Key': key() ?? '' });

export interface RateAsk {
  lat: number;
  lng: number;
  radiusM: number;
  checkin: string;
  checkout: string;
  nights: number;
  adults: number;
  /** The ages of the children in the same room. */
  childAges?: number[];
  currency: string;
  /** ISO 3166-1 alpha-2: some rates depend on it. */
  nationality: string;
  limit?: number;
}

/** The taxes and fees of a rate that are not, or not surely, in its price. One sum for each money, the room's own first. */
const feesOf = (rate: Json | undefined, currency: string): Pick<NonNullable<LiteHotel['price']>, 'taxesListed' | 'fees' | 'otherFees' | 'unclear'> => {
  const list = (Array.isArray(rate?.retailRate?.taxesAndFees) ? rate.retailRate.taxesAndFees : []) as Json[];
  const rows = list.flatMap((f) => {
    const amount = num(f?.amount) ?? 0;
    const own = text(f?.currency, 3)?.toUpperCase();
    const named = !!own && /^[A-Z]{3}$/.test(own);
    const said = String(f?.included).toLowerCase();
    if (amount <= 0 || said === 'true') return [];
    return [{ amount, currency: named ? own : currency, name: text(f.description, 40)?.toLowerCase(), sure: said === 'false' && named }];
  });
  const sums = (sure: boolean): LiteFees[] => {
    const some = rows.filter((f) => f.sure === sure);
    return [...new Set(some.map((f) => f.currency))].sort((x, y) => Number(y === currency) - Number(x === currency)).map((money) => {
      const mine = some.filter((f) => f.currency === money);
      const names = [...new Set(mine.flatMap((f) => f.name ?? []))].slice(0, 3).join(' and ');
      return { amount: Math.round(mine.reduce((n, f) => n + f.amount, 0) * 100) / 100, currency: money, ...(names ? { names } : {}) };
    });
  };
  const [first, ...others] = sums(true);
  const unclear = sums(false);
  return { ...(list.length ? { taxesListed: true as const } : {}), ...(first ? { fees: first } : {}), ...(others.length ? { otherFees: others } : {}), ...(unclear.length ? { unclear } : {}) };
};

/** The cheapest public price of each hotel in a rates answer. Null for sandbox data. */
export const parseRates = (body: unknown, ask: Pick<RateAsk, 'nights'>, checkedAt: string): LiteHotel[] | null => {
  const b = (body ?? {}) as Json;
  if (b.sandbox === true) return null;
  const about = new Map<string, Json>((Array.isArray(b.hotels) ? b.hotels : []).filter((h: Json) => h?.id).map((h: Json) => [String(h.id), h]));
  const out: LiteHotel[] = [];
  for (const row of (Array.isArray(b.data) ? b.data : []) as Json[]) {
    const id = String(row?.hotelId ?? '');
    const h = about.get(id);
    const name = text(h?.name, 120);
    if (!id || !name) continue;
    let price: LiteHotel['price'];
    let least = Infinity;
    for (const room of (Array.isArray(row.roomTypes) ? row.roomTypes : []) as Json[]) {
      const rate = (Array.isArray(room?.rates) ? room.rates[0] : undefined) as Json | undefined;
      const ssp = (room?.suggestedSellingPrice?.[0] ?? rate?.retailRate?.suggestedSellingPrice?.[0]) as Json | undefined;
      const total = num(ssp?.amount);
      const currency = text(ssp?.currency, 3)?.toUpperCase();
      if (!total || total <= 0 || !currency || !/^[A-Z]{3}$/.test(currency)) continue;
      const extra = feesOf(rate, currency);
      const paid = [extra.fees, ...(extra.unclear ?? [])].reduce((n, f) => n + (f?.currency === currency ? f.amount : 0), total);
      if (paid >= least) continue;
      least = paid;
      price = {
        total: Math.round(total * 100) / 100,
        nightly: Math.round(paid / Math.max(1, ask.nights)),
        nights: ask.nights,
        currency,
        seller: text(ssp?.source, 40),
        room: text(rate?.name, 80),
        board: text(rate?.boardName, 40),
        ...extra,
        checkedAt
      };
    }
    out.push({ id, name, ...point(h?.latitude ?? h?.location?.latitude, h?.longitude ?? h?.location?.longitude), address: text(h?.address, 160), photo: https(h?.main_photo) ?? https(h?.thumbnail), rating: score(h?.rating), reviews: num(h?.reviewCount), stars: num(h?.stars ?? h?.starRating), price });
  }
  return out;
};

const rateCache = new TtlCache<LiteHotel[] | null>(RATES_MS, 200);

/** Hotels with a room for these dates. Null: not connected, or a sandbox answer. An empty list: nothing free. */
export const hotelRates = async (ask: RateAsk, opts: { signal?: AbortSignal; waitMs?: number } = {}): Promise<LiteHotel[] | null> => {
  if (!liteapiReady()) return null;
  const { lat, lng } = { lat: Math.round(ask.lat * 1000) / 1000, lng: Math.round(ask.lng * 1000) / 1000 };
  const body = JSON.stringify({
    occupancies: [{ adults: ask.adults, children: ask.childAges ?? [] }],
    currency: ask.currency,
    guestNationality: ask.nationality,
    checkin: ask.checkin,
    checkout: ask.checkout,
    latitude: lat,
    longitude: lng,
    radius: ask.radiusM,
    limit: ask.limit ?? 30,
    maxRatesPerHotel: 1,
    includeHotelData: true,
    // The service answers with what it has after this many seconds.
    timeout: 8
  });
  const work = rateCache.getOrSet(`${body}|${ask.nights}`, async () => {
    const raw = await postText(`${API}/hotels/rates`, { body, contentType: 'application/json', headers: headers(), timeoutMs: 15_000 });
    if (!raw) return [];
    const json = JSON.parse(raw) as Json;
    if (json?.error && !Array.isArray(json.data)) {
      if (json.error.code === 2001) return [];
      throw new Error('The hotel service could not search');
    }
    return parseRates(json, ask, new Date().toISOString());
  });
  return waitFor(work, opts.waitMs ?? 15_000, opts.signal);
};

const parseReviews = (body: unknown): LiteQuote[] => {
  const rows = ((body as Json)?.data ?? []) as Json[];
  if (!Array.isArray(rows)) return [];
  const out: LiteQuote[] = [];
  for (const r of rows) {
    const from = { source: text(r?.source, 40), date: text(r?.date, 10) };
    for (const [side, words] of [['liked', text(r?.pros, 240)], ['complaint', text(r?.cons, 240)]] as const) {
      // "None", "Nothing", "n/a": a guest with no complaint is not a complaint.
      if (words && words.length >= 12 && !/^(?:none|nothing|no complaints?|n\/?a|nil)\b/i.test(words)) out.push({ side, text: words, ...from });
    }
  }
  return out;
};

export const parseHotel = (body: unknown): LiteDetail | null => {
  const b = (body ?? {}) as Json;
  if (b.sandbox === true) return null;
  const h = b.data as Json | undefined;
  const name = text(h?.name, 120);
  if (!h?.id || !name) return null;
  const mood = (h.sentiment_analysis ?? {}) as Json;
  return {
    id: String(h.id),
    name,
    ...point(h.location?.latitude ?? h.latitude, h.location?.longitude ?? h.longitude),
    address: text(h.address, 160),
    photo: https(h.main_photo),
    stars: num(h.starRating ?? h.stars),
    rating: score(h.rating),
    reviews: num(h.reviewCount),
    // The service names its groups ("Hotels"), and this is one of them.
    kind: text(h.hotelType, 40)?.replace(/(?<=[a-z]{2}[^s])s$/, ''),
    website: https(h.website),
    pros: texts(mood.pros),
    cons: texts(mood.cons),
    facilities: texts(h.hotelFacilities, 60),
    closed: /closed/.test(String(h.operatingStatus?.status ?? '')) || Boolean(h.deletedAt),
    quotes: []
  };
};

const hotelCache = new TtlCache<LiteDetail | null>(HOTEL_MS, 400);

/** One hotel with what its guests say: the service's summary and a few of their own sentences. */
export const hotelDetail = async (id: string, opts: { signal?: AbortSignal; waitMs?: number } = {}): Promise<LiteDetail | null> => {
  if (!liteapiReady()) return null;
  const work = hotelCache.getOrSet(id, async () => {
    const q = `hotelId=${encodeURIComponent(id)}`;
    const get = (path: string) => fetchJson(`${API}${path}`, { headers: headers(), timeoutMs: 6_000, maxBytes: TRAVEL_MAX_BYTES });
    const [detail, reviews] = await Promise.all([get(`/data/hotel?${q}&timeout=4&language=en`), get(`/data/reviews?${q}&limit=20&timeout=4&language=en`).catch(() => null)]);
    const hotel = parseHotel(detail);
    return hotel ? { ...hotel, quotes: parseReviews(reviews) } : null;
  });
  return waitFor(work, opts.waitMs ?? 6_000, opts.signal);
};

const listCache = new TtlCache<LiteHotel[] | null>(HOTEL_MS, 200);

/** Hotels around a point with their guest ratings and no prices. */
export const hotelsNear = async (p: { lat: number; lng: number }, radiusM: number, limit: number, opts: { signal?: AbortSignal; waitMs?: number } = {}): Promise<LiteHotel[] | null> => {
  if (!liteapiReady()) return null;
  const q = `latitude=${p.lat.toFixed(3)}&longitude=${p.lng.toFixed(3)}&radius=${Math.max(1_000, Math.round(radiusM))}&limit=${limit}&timeout=4&language=en`;
  const work = listCache.getOrSet(q, async () => {
    const b = await fetchJson<Json>(`${API}/data/hotels?${q}`, { headers: headers(), timeoutMs: 6_000, maxBytes: TRAVEL_MAX_BYTES });
    if (b?.sandbox === true) return null;
    return ((Array.isArray(b?.data) ? b.data : []) as Json[]).flatMap((h): LiteHotel[] => {
      const name = text(h?.name, 120);
      if (!h?.id || !name || h.deletedAt) return [];
      return [{ id: String(h.id), name, ...point(h.latitude, h.longitude), address: text(h.address, 160), photo: https(h.main_photo) ?? https(h.thumbnail), stars: num(h.stars), rating: score(h.rating), reviews: num(h.reviewCount) }];
    });
  });
  return waitFor(work, opts.waitMs ?? 6_000, opts.signal);
};

export interface MonthLevel {
  /** YYYY-MM. */
  month: string;
  /** The lowest and highest daily average of the month, US dollars. */
  low: number;
  high: number;
  days: number;
}

export const parsePriceIndex = (body: unknown): MonthLevel[] => {
  const b = (body ?? {}) as Json;
  if (b.sandbox === true) return [];
  const rows = (Array.isArray(b.prices) ? b.prices : Array.isArray(b.data?.prices) ? b.data.prices : []) as Json[];
  const by = new Map<string, number[]>();
  for (const r of rows) {
    const price = num(r?.avgPriceUsd);
    const day = typeof r?.day === 'string' ? r.day : '';
    if (price && price > 0 && /^\d{4}-\d{2}-\d{2}/.test(day)) by.set(day.slice(0, 7), [...(by.get(day.slice(0, 7)) ?? []), price]);
  }
  // A month with only a few days in it would pass for the whole month.
  return [...by].filter(([, v]) => v.length >= 10).map(([month, v]) => ({ month, low: Math.round(Math.min(...v)), high: Math.round(Math.max(...v)), days: v.length })).sort((a, b2) => a.month.localeCompare(b2.month));
};

const indexCache = new TtlCache<MonthLevel[]>(HOTEL_MS, 100);

/** What rooms in a city cost on average, month by month. Paid per call: off unless the owner turned it on. */
export const cityPriceIndex = async (countryCode: string, city: string, from: string, to: string, opts: { signal?: AbortSignal; waitMs?: number } = {}): Promise<MonthLevel[]> => {
  if (!liteapiIndexReady()) return [];
  const q = new URLSearchParams({ countryCode, cityName: city, fromDate: from, toDate: to }).toString();
  const work = indexCache.getOrSet(q, async () => parsePriceIndex(await fetchJson(`${API}/prices/city?${q}`, { headers: headers(), timeoutMs: 8_000, maxBytes: TRAVEL_MAX_BYTES })));
  return waitFor(work, opts.waitMs ?? 8_000, opts.signal);
};

/** Test helper. */
export const __resetLiteapi = (): void => [rateCache, hotelCache, listCache, indexCache].forEach((c) => c.clear());
