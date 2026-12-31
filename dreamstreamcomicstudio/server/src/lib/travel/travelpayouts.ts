// Fares that Aviasales users have seen in the last days (Travelpayouts Data API, free token TRAVELPAYOUTS_TOKEN).
//
// These are not live: each is the price of a real ticket somebody searched for recently, for one adult in economy.
// An empty answer means nobody searched, not that there are no flights. Callers must label them as reported.
// Shapes: https://travelpayouts.github.io/slate/ and support.travelpayouts.com (Aviasales Data API).

import { envKey, fetchJson } from '../../ai/tools/http.js';
import { TtlCache } from '../cache.js';
import { ProviderBudgetError } from '../providerUsage.js';
import { leaveOn, type FareReply } from './fares.js';
import { TRAVEL_MAX_BYTES } from './post.js';

const BASE = 'https://api.travelpayouts.com/aviasales/v3';
const SITE = 'https://www.aviasales.com';
const TIMEOUT_MS = 6_000;

export const travelpayoutsOn = (): boolean => !!envKey('TRAVELPAYOUTS_TOKEN');

export interface SeenFare {
  /** One adult, economy. */
  price: number;
  currency: string;
  airlineCode?: string;
  /** Days, as the ticket has them (YYYY-MM-DD). */
  depart: string;
  back?: string;
  /** Local clock at the airport, without its zone. */
  departs?: string;
  returns?: string;
  stops?: number;
  returnStops?: number;
  minutes?: number;
  returnMinutes?: number;
  flight?: string;
  from?: string;
  to?: string;
  /** Opens the same search on Aviasales. */
  url?: string;
}

const MONEY = new Set(['USD', 'EUR', 'GBP']);
/** Its list of currencies is not published in full, and one it does not know could come back in another: ask for these only. */
export const seenCurrency = (home?: string): string => (home && MONEY.has(home.toUpperCase()) ? home.toUpperCase() : 'USD');

const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined);
const words = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

const row = (v: unknown, currency: string): SeenFare | null => {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const depart = words(r.departure_at);
  const back = words(r.return_at);
  if (typeof r.price !== 'number' || !(r.price > 0) || !depart || !/^\d{4}-\d{2}-\d{2}/.test(depart)) return null;
  const airline = words(r.airline)?.toUpperCase();
  const number = words(r.flight_number) ?? (typeof r.flight_number === 'number' ? String(r.flight_number) : undefined);
  const link = words(r.link);
  const at = (iso?: string) => (iso && iso.length >= 19 ? iso.slice(0, 19) : undefined);
  const minutes = count(r.duration_to);
  const returnMinutes = count(r.duration_back);
  const stops = count(r.transfers);
  const returnStops = count(r.return_transfers);
  const isBack = back && /^\d{4}-\d{2}-\d{2}/.test(back);
  return {
    price: r.price,
    currency,
    depart: depart.slice(0, 10),
    ...(airline ? { airlineCode: airline } : {}),
    ...(isBack ? { back: back.slice(0, 10) } : {}),
    ...(at(depart) ? { departs: at(depart) } : {}),
    ...(isBack && at(back) ? { returns: at(back) } : {}),
    ...(stops !== undefined ? { stops } : {}),
    ...(returnStops !== undefined ? { returnStops } : {}),
    ...(minutes ? { minutes } : {}),
    ...(returnMinutes ? { returnMinutes } : {}),
    ...(airline && number ? { flight: `${airline}${number}` } : {}),
    ...(words(r.origin_airport) ?? words(r.origin) ? { from: words(r.origin_airport) ?? words(r.origin) } : {}),
    ...(words(r.destination_airport) ?? words(r.destination) ? { to: words(r.destination_airport) ?? words(r.destination) } : {}),
    // Only a path on their own site: "//other.example" would leave it.
    ...(link && /^\/[^/\\]/.test(link) ? { url: `${SITE}${link}` } : {})
  };
};

/** `prices_for_dates` answers with a list, `grouped_prices` with an object keyed by day or month. */
export const readSeen = (body: unknown, asked: string): SeenFare[] => {
  const b = (body ?? {}) as { success?: unknown; currency?: unknown; data?: unknown };
  if (b.success !== true || !b.data || typeof b.data !== 'object') return [];
  const said = words(b.currency)?.toUpperCase();
  const currency = said && /^[A-Z]{3}$/.test(said) ? said : asked;
  return (Array.isArray(b.data) ? b.data : Object.values(b.data)).map((v) => row(v, currency)).filter((f): f is SeenFare => !!f);
};

const kept = new TtlCache<{ fares: SeenFare[]; checkedAt: string }>(60 * 60_000, 300);
/** Test helper. */
export const __resetTravelpayouts = (): void => kept.clear();

const ask = async (path: string, params: Record<string, string>, currency: string, signal?: AbortSignal): Promise<FareReply<{ fares: SeenFare[] }>> => {
  const token = envKey('TRAVELPAYOUTS_TOKEN');
  if (!token) return { ok: false, why: 'no_key' };
  const url = `${BASE}/${path}?${new URLSearchParams({ ...params, currency: currency.toLowerCase() })}`;
  try {
    const got = await leaveOn(
      signal,
      kept.getOrSet(url, async () => {
        const body = await fetchJson<{ success?: unknown }>(url, { headers: { 'X-Access-Token': token }, timeoutMs: TIMEOUT_MS, maxBytes: TRAVEL_MAX_BYTES });
        // A refusal can arrive as a normal page; keeping it would hide fares for an hour.
        if (body?.success !== true) throw new Error('travelpayouts.com refused the question');
        return { fares: readSeen(body, currency), checkedAt: new Date().toISOString() };
      })
    );
    return { ok: true, ...got };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { ok: false, why: err instanceof ProviderBudgetError ? 'budget' : /refused|returned 4(?!29)/.test((err as Error)?.message ?? '') ? 'refused' : 'busy' };
  }
};

export interface SeenAsk {
  from: string;
  to: string;
  /** Where the ticket is bought (ISO country). The service assumes Russia when it is left out. */
  market?: string;
  /** The person's own currency; dollars, euros and pounds are asked for, anything else in dollars. */
  currency?: string;
}
const common = (a: SeenAsk) => ({ origin: a.from, destination: a.to, market: (a.market && /^[A-Za-z]{2}$/.test(a.market) ? a.market : 'US').toLowerCase() });

/** Tickets for a day or a whole month (YYYY-MM-DD or YYYY-MM), cheapest first. `back` in the same form makes it a round trip. */
export const seenFares = (a: SeenAsk & { depart: string; back?: string; nonstop?: boolean; limit?: number }, signal?: AbortSignal): Promise<FareReply<{ fares: SeenFare[] }>> =>
  ask(
    'prices_for_dates',
    {
      ...common(a),
      departure_at: a.depart,
      ...(a.back ? { return_at: a.back } : {}),
      one_way: a.back ? 'false' : 'true',
      direct: a.nonstop ? 'true' : 'false',
      sorting: 'price',
      limit: String(a.limit ?? 30),
      page: '1'
    },
    seenCurrency(a.currency),
    signal
  );

/** The cheapest ticket seen for each month to leave. With `nights`, only trips of about that length. */
export const seenByMonth = (a: SeenAsk & { nights?: { min: number; max: number } }, signal?: AbortSignal): Promise<FareReply<{ fares: SeenFare[] }>> =>
  ask(
    'grouped_prices',
    { ...common(a), group_by: 'month', ...(a.nights ? { min_trip_duration: String(a.nights.min), max_trip_duration: String(a.nights.max) } : {}) },
    seenCurrency(a.currency),
    signal
  );
