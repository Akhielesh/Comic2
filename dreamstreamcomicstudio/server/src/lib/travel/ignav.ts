// Live air fares from Ignav: exact dates, and the lowest price for each day of a month.
//
// Self-serve key (IGNAV_API_KEY). Only answered searches are billed: the first 1,000 are free once, then about two
// tenths of a US cent each, so the budget in lib/providerUsage.ts is small and answers are shared for a few minutes.
// Prices come back for the WHOLE PARTY. Calendar prices are the service's own estimates ("unverified") until the
// chosen day is searched. Without a key every call answers `no_key` and nothing is sent.
// Shapes: https://ignav.com/docs/response-format and /docs/cheapest-dates.

import { seatsFor } from '../../../../shared/trip/ages.js';
import { envKey } from '../../ai/tools/http.js';
import { TtlCache } from '../cache.js';
import { ProviderBudgetError, withProviderMeter } from '../providerUsage.js';
import { leaveOn, partyOf, type Fare, type FareLeg, type FareMiss, type FareReply, type FareSegment } from './fares.js';
import { jsonCapped, TRAVEL_USER_AGENT } from './post.js';

const BASE = 'https://ignav.com/api';
/** The vendor measures 7 s for a usual search and 10 s for a slow one. */
const TIMEOUT_MS = 14_000;

export const ignavOn = (): boolean => !!envKey('IGNAV_API_KEY');

/** How far ahead it looks. */
export const IGNAV_DAYS_AHEAD = 365;
export const IGNAV_CALENDAR_DAYS_AHEAD = 329;

export type Cabin = 'economy' | 'premium_economy' | 'business' | 'first';

export interface FareAsk {
  /** One leg, there and back, or up to four in a row. */
  legs: { from: string; to: string; date: string }[];
  adults: number;
  children?: number;
  /** One age for each child. Without them every child has a seat of its own at the fare of a child. */
  childAges?: number[];
  cabin?: Cabin;
  /** Where the ticket is bought (ISO country). It decides the currency. */
  market?: string;
  nonstop?: boolean;
}

export interface CalendarAsk {
  from: string;
  to: string;
  /** First and last day to leave, at most 31 days. */
  start: string;
  end: string;
  /** Nights away. Absent: one way. */
  nights?: number;
  adults: number;
  market?: string;
}

export interface CalendarDay {
  depart: string;
  back?: string;
  /** For all the adults asked for. */
  total: number;
  currency: string;
}

// -------------------------------------------------------------- reading ------

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
const airport = (v: unknown): string | undefined => {
  const c = text(v)?.toUpperCase();
  return c && /^[A-Z]{3}$/.test(c) ? c : undefined;
};

const price = (v: unknown): { total: number; currency: string; confirmed: boolean } | null => {
  const p = rec(v);
  const total = num(p.amount);
  const currency = text(p.currency)?.toUpperCase();
  return total && currency && /^[A-Z]{3}$/.test(currency) ? { total, currency, confirmed: p.status === 'verified' } : null;
};

const segment = (v: unknown): FareSegment | null => {
  const s = rec(v);
  const from = airport(s.departure_airport);
  const to = airport(s.arrival_airport);
  if (!from || !to) return null;
  const code = text(s.marketing_carrier_code)?.toUpperCase();
  const number = text(s.flight_number);
  return {
    from,
    to,
    ...(code && number ? { flight: `${code}${number}` } : {}),
    ...(text(s.operating_carrier_name) ? { operator: text(s.operating_carrier_name) } : {}),
    ...(text(s.departure_time_local) ? { departs: text(s.departure_time_local) } : {}),
    ...(text(s.arrival_time_local) ? { arrives: text(s.arrival_time_local) } : {}),
    ...(text(s.departure_timezone) ? { departTz: text(s.departure_timezone) } : {}),
    ...(text(s.arrival_timezone) ? { arriveTz: text(s.arrival_timezone) } : {}),
    ...(text(s.departure_time_utc) ? { departsUtc: text(s.departure_time_utc) } : {}),
    ...(text(s.arrival_time_utc) ? { arrivesUtc: text(s.arrival_time_utc) } : {})
  };
};

const leg = (v: unknown): FareLeg | null => {
  const l = rec(v);
  const raw = list(l.segments);
  const segments = raw.map(segment).filter((s): s is FareSegment => !!s);
  // A flight that cannot be read would turn one stop into nonstop.
  if (!segments.length || segments.length !== raw.length) return null;
  const airline = text(l.carrier) ?? segments[0].operator;
  if (!airline) return null;
  const minutes = num(l.duration_minutes);
  const code = text(rec(raw[0]).marketing_carrier_code)?.toUpperCase();
  return { airline, ...(code ? { airlineCode: code } : {}), ...(minutes ? { minutes } : {}), stops: segments.length - 1, segments };
};

/** The fares in an answer. One that lacks a price, a currency or a readable leg is left out. */
export const readFares = (body: unknown, wantLegs: number): Fare[] =>
  list(rec(body).itineraries).flatMap((v): Fare[] => {
    const it = rec(v);
    const p = price(it.price);
    const legs = (it.legs ? list(it.legs) : wantLegs === 1 ? [it.outbound] : [it.outbound, it.inbound]).map(leg);
    if (!p || legs.length !== wantLegs || legs.some((l) => !l)) return [];
    const b = rec(it.bags);
    const cabin = num(b.carry_on);
    const checked = num(b.checked);
    const bags = { ...(cabin !== undefined ? { cabin } : {}), ...(checked !== undefined ? { checked } : {}) };
    return [{ ...p, legs: legs as FareLeg[], ...(Object.keys(bags).length ? { bags } : {}) }];
  });

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const readCalendar = (body: unknown): CalendarDay[] =>
  list(rec(body).dates).flatMap((v): CalendarDay[] => {
    const d = rec(v);
    const p = price(d.price);
    const depart = text(d.departure_date);
    const back = text(d.return_date);
    // "no_price" says the service has no figure for that day, not that there are no flights.
    if (d.status !== 'priced' || !p || !depart || !DAY.test(depart)) return [];
    return [{ depart, ...(back && DAY.test(back) ? { back } : {}), total: p.total, currency: p.currency }];
  });

const checkedAt = (body: unknown): string => {
  const at = text(rec(body).observed_at);
  return at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : new Date().toISOString();
};

// --------------------------------------------------------------- asking ------

class IgnavError extends Error {
  constructor(readonly status: number, readonly code: string, readonly field: string, readonly retryAfterS: number) {
    super(`ignav.com returned ${status}${code ? ` (${code})` : ''}`);
    this.name = 'IgnavError';
  }
}

const post = (path: string, body: Record<string, unknown>, key: string): Promise<unknown> => {
  const url = `${BASE}${path}`;
  return withProviderMeter(url, async () => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'User-Agent': TRAVEL_USER_AGENT, 'Content-Type': 'application/json', Accept: 'application/json', 'X-Api-Key': key },
      body: JSON.stringify(body),
      // The key goes to this address and nowhere else.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (res.ok) return jsonCapped(res, 'ignav.com');
    const e = rec(rec(await jsonCapped(res, 'ignav.com', 20_000).catch(() => null)).error);
    throw new IgnavError(res.status, text(e.code) ?? '', text(e.field) ?? '', Number(res.headers.get('retry-after')) || 0);
  });
};

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** One question, with the two retries that make sense: a country it does not sell in, and a passing fault. */
const askIgnav = async (path: string, body: Record<string, unknown>, key: string): Promise<unknown> => {
  const began = Date.now();
  try {
    return await post(path, body, key);
  } catch (err) {
    if (!(err instanceof IgnavError)) throw err;
    if (err.status === 400 && err.field === 'market') {
      const { market: _market, ...rest } = body;
      return post(path, rest, key);
    }
    const passing = err.status === 503 || (err.status === 424 && err.code === 'unable_to_complete_request');
    if (!passing || Date.now() - began > 5_000 || err.retryAfterS > 2) throw err;
    await pause(Math.max(400, err.retryAfterS * 1_000));
    return post(path, body, key);
  }
};

const missOf = (err: unknown): FareMiss => {
  if (err instanceof ProviderBudgetError) return 'budget';
  if (err instanceof IgnavError) return err.status === 429 || err.status >= 500 || err.code === 'unable_to_complete_request' ? 'busy' : 'refused';
  return 'busy';
};
/** The service knows both airports and sells nothing between them: an answer, not a failure. */
const noRoute = (err: unknown): boolean => err instanceof IgnavError && err.status === 404 && err.code === 'route_not_found';

// The vendor asks that prices are not kept for long.
const fares = new TtlCache<{ fares: Fare[]; checkedAt: string }>(10 * 60_000, 200);
const calendars = new TtlCache<{ days: CalendarDay[]; checkedAt: string }>(30 * 60_000, 300);
/** Test helper. */
export const __resetIgnav = (): void => {
  fares.clear();
  calendars.clear();
};

const marketOf = (market?: string): string => (market && /^[A-Za-z]{2}$/.test(market) ? market.toUpperCase() : 'US');

const reply = async <T extends { checkedAt: string }>(signal: AbortSignal | undefined, empty: Omit<T, 'checkedAt'>, work: Promise<T>): Promise<FareReply<Omit<T, 'checkedAt'>>> => {
  try {
    return { ok: true, ...(await leaveOn(signal, work)) };
  } catch (err) {
    if (signal?.aborted) throw err;
    if (noRoute(err)) return { ok: true, ...empty, checkedAt: new Date().toISOString() };
    return { ok: false, why: missOf(err) };
  }
};

/** Fares for exact dates, cheapest first. Throws only when `signal` stops it. */
export const ignavFares = async (ask: FareAsk, signal?: AbortSignal): Promise<FareReply<{ fares: Fare[] }>> => {
  const key = envKey('IGNAV_API_KEY');
  if (!key) return { ok: false, why: 'no_key' };
  const [a, b] = ask.legs;
  const party = partyOf(ask.adults, ask.children, ask.childAges);
  // The service takes whoever is 12 or older as an adult, 2 to 11 as a child, and babies on a lap or in a seat.
  const seats = party.childAges ? seatsFor(party.adults, party.childAges) : { adults: party.adults, children: party.children, onLap: 0, inSeat: 0 };
  const there = { origin: a.from, destination: a.to, departure_date: a.date };
  const returns = ask.legs.length === 2 && b.from === a.to && b.to === a.from;
  const path = ask.legs.length === 1 ? '/fares/one-way' : returns ? '/fares/round-trip' : '/fares/search';
  const body = {
    ...(ask.legs.length === 1 ? there : returns ? { ...there, return_date: b.date } : { legs: ask.legs.map((l) => ({ origin: l.from, destination: l.to, departure_date: l.date })) }),
    market: marketOf(ask.market),
    adults: seats.adults,
    ...(seats.children ? { children: seats.children } : {}),
    ...(seats.onLap ? { infants_on_lap: seats.onLap } : {}),
    ...(seats.inSeat ? { infants_in_seat: seats.inSeat } : {}),
    cabin_class: ask.cabin ?? 'economy',
    ...(ask.nonstop ? { max_stops: 0 } : {})
  };
  return reply(
    signal,
    { fares: [] },
    fares.getOrSet(`${path}${JSON.stringify(body)}`, async () => {
      const answer = await askIgnav(path, body, key);
      return { fares: readFares(answer, ask.legs.length).sort((x, y) => x.total - y.total), checkedAt: checkedAt(answer) };
    })
  );
};

/** The lowest price for each day to leave, for a stay of `nights`. The service calls these unverified. */
export const ignavCalendar = async (ask: CalendarAsk, signal?: AbortSignal): Promise<FareReply<{ days: CalendarDay[] }>> => {
  const key = envKey('IGNAV_API_KEY');
  if (!key) return { ok: false, why: 'no_key' };
  const body = {
    origin: ask.from,
    destination: ask.to,
    departure_date_range: { start: ask.start, end: ask.end },
    ...(ask.nights ? { stay_days: ask.nights } : {}),
    market: marketOf(ask.market),
    adults: partyOf(ask.adults).adults
  };
  return reply(
    signal,
    { days: [] },
    calendars.getOrSet(JSON.stringify(body), async () => {
      const answer = await askIgnav('/fares/cheapest-dates', body, key);
      return { days: readCalendar(answer), checkedAt: checkedAt(answer) };
    })
  );
};
