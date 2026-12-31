// Reference exchange rates, shared by every tool that converts money (the currency card, the text
// answer, trip budgets).
//
// Sources, asked in this order, and only for the currencies the one before left out:
//   1. Frankfurter v2 (api.frankfurter.dev): open source over daily rates published by central banks.
//      The service moved from api.frankfurter.app, which answers 404.
//   2. Frankfurter v1: the older European Central Bank list on the same host.
//   3. exchange-api (CC0 1.0, free for any use): one small file per base, on two public file hosts. Its rates
//      are collected from many places, so they are called indicative.
// A rate is published once a working day: answers are kept for half an hour, and a kept rate still
// stands in when the services are down. Every rate carries its own day and its own source, and a currency
// nobody publishes is named in `missing`, so nothing shown from here pretends to be a live market price.

import { fetchJson } from './http.js';

const BASE = 'https://api.frankfurter.dev';
const OPEN_FILES = [
  (code: string) => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${code}.min.json`,
  (code: string) => `https://latest.currency-api.pages.dev/v1/currencies/${code}.min.json`
];
const FRESH_MS = 30 * 60_000;
/** How old a kept rate may be when no source answers. */
const STAND_IN_MS = 4 * 86_400_000;
const MAX_KEPT = 300;

export interface FxSource {
  url: string;
  title: string;
}
export const FX_SOURCE: FxSource = { url: 'https://frankfurter.dev', title: 'Frankfurter (central bank reference rates)' };
export const FX_OPEN_SOURCE: FxSource = { url: 'https://github.com/fawazahmed0/exchange-api', title: 'Exchange-api (indicative daily rates)' };

export interface FxPoint {
  date: string;
  rate: number;
}
export interface FxLatest {
  base: string;
  /** Newest publication day among the rates. One rate can be older: read `dates` before showing a day beside it. */
  date?: string;
  rates: Record<string, number>;
  /** The day each rate was published. */
  dates: Record<string, string>;
  /** Who published each rate. */
  sources: Record<string, FxSource>;
  /** Asked for, and no source publishes them (or none answered). Say so by name. */
  missing: string[];
  /** Rates kept from earlier because no source answered just now: "rate from <day>". */
  kept: string[];
}

export const isCurrencyCode = (code: string): boolean => /^[A-Z]{3}$/.test(code);

// Money in use today (ISO 4217). The open file also lists coins and tokens under three letters ("SOL", "DOT"), and
// one unknown code can make a source refuse the whole question, so only these are asked for and read.
const ISO_MONEY = new Set(
  (
    'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP ' +
    'CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY ' +
    'KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK ' +
    'NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT ' +
    'TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG'
  ).split(' ')
);

interface Row {
  date: string;
  quote: string;
  rate: number;
}

const isRate = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Both answer shapes as rows. v2: `[{date, base, quote, rate}]`. v1: `{date, rates: {EUR: 0.9}}` for one
 * day and `{rates: {"2026-01-02": {EUR: 0.9}}}` for a period. Anything else gives no rows.
 */
export const fxRows = (body: unknown): Row[] => {
  const rows: Row[] = [];
  if (Array.isArray(body)) {
    for (const r of body as Partial<Row>[]) {
      if (r && typeof r.date === 'string' && DAY.test(r.date) && typeof r.quote === 'string' && isRate(r.rate)) {
        rows.push({ date: r.date, quote: r.quote.toUpperCase(), rate: r.rate });
      }
    }
    return rows;
  }
  const v1 = body as { date?: unknown; rates?: Record<string, unknown> } | null;
  if (!v1?.rates || typeof v1.rates !== 'object') return rows;
  for (const [key, value] of Object.entries(v1.rates)) {
    if (isRate(value)) {
      if (typeof v1.date === 'string') rows.push({ date: v1.date, quote: key.toUpperCase(), rate: value });
    } else if (DAY.test(key) && value && typeof value === 'object') {
      for (const [quote, rate] of Object.entries(value)) if (isRate(rate)) rows.push({ date: key, quote: quote.toUpperCase(), rate });
    }
  }
  return rows;
};

/** The open file for one base: `{date, usd: {eur: 0.87}}`, lower case, money only. */
export const openFileRows = (body: unknown, base: string): Row[] => {
  const file = body as Record<string, unknown> | null;
  const date = file?.date;
  const rates = file?.[base.toLowerCase()];
  if (typeof date !== 'string' || !DAY.test(date) || !rates || typeof rates !== 'object') return [];
  const rows: Row[] = [];
  for (const [code, rate] of Object.entries(rates)) {
    const quote = code.toUpperCase();
    if (ISO_MONEY.has(quote) && isRate(rate)) rows.push({ date, quote, rate });
  }
  return rows;
};

interface Kept {
  at: number;
  row: Row;
  source: FxSource;
}
/** The last rate read for one pair ("USD:EUR"). */
const pairs = new Map<string, Kept>();
/** Pairs every source was asked about and none publishes. */
const unpublished = new Map<string, number>();
/** The rows of one question about a period. */
const periods = new Map<string, { at: number; rows: Row[] }>();
/** Test helper. */
export const __resetFxCache = (): void => {
  pairs.clear();
  unpublished.clear();
  periods.clear();
};

const keep = <V>(map: Map<string, V>, key: string, value: V): void => {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_KEPT) map.delete(map.keys().next().value as string);
};

const newestByQuote = (rows: Row[], wanted: Set<string>): Map<string, Row> => {
  const newest = new Map<string, Row>();
  for (const r of rows) {
    if (!wanted.has(r.quote)) continue;
    const seen = newest.get(r.quote);
    if (!seen || seen.date < r.date) newest.set(r.quote, r);
  }
  return newest;
};

/** The newest published rate of `base` against each of `quotes`. A currency nobody publishes is named in `missing`. */
export const latestRates = async (base: string, quotes: string[], signal?: AbortSignal): Promise<FxLatest> => {
  const empty: FxLatest = { base, rates: {}, dates: {}, sources: {}, missing: [], kept: [] };
  const asked = [...new Set(quotes)].filter((q) => q !== base).sort();
  const wanted = ISO_MONEY.has(base) ? asked.filter((q) => ISO_MONEY.has(q)) : [];
  if (!wanted.length) return { ...empty, missing: asked };

  const now = Date.now();
  const found = new Map<string, Kept>();
  const todo = new Set<string>();
  for (const quote of wanted) {
    const hit = pairs.get(`${base}:${quote}`);
    if (hit && now - hit.at < FRESH_MS) found.set(quote, hit);
    else if (now - (unpublished.get(`${base}:${quote}`) ?? 0) >= FRESH_MS) todo.add(quote);
  }

  let failure: unknown;
  /** One source for the currencies still open. Asked once: the next source is the second try. */
  const ask = async (url: string, source: FxSource, read: (body: unknown) => Row[], timeoutMs: number): Promise<boolean> => {
    try {
      for (const [quote, row] of newestByQuote(read(await fetchJson(url, { signal, timeoutMs, retry: false })), todo)) {
        const entry = { at: Date.now(), row, source };
        keep(pairs, `${base}:${quote}`, entry);
        found.set(quote, entry);
        todo.delete(quote);
      }
      return true;
    } catch (err) {
      if (signal?.aborted) throw err;
      failure = err;
      return false;
    }
  };
  const open = () => [...todo].join(',');
  if (todo.size) await ask(`${BASE}/v2/rates?base=${base}&quotes=${open()}`, FX_SOURCE, fxRows, 4_000);
  if (todo.size) await ask(`${BASE}/v1/latest?base=${base}&symbols=${open()}`, FX_SOURCE, fxRows, 3_000);
  // The open file covers every currency in use: once it has answered, a gap is a fact about the currency.
  let settled = !todo.size;
  for (const file of OPEN_FILES) {
    if (!todo.size || settled) break;
    settled = await ask(file(base.toLowerCase()), FX_OPEN_SOURCE, (body) => openFileRows(body, base), 2_000);
  }

  const stoodIn: string[] = [];
  for (const quote of [...todo]) {
    const hit = pairs.get(`${base}:${quote}`);
    if (hit && Date.now() - hit.at < STAND_IN_MS) {
      found.set(quote, hit);
      stoodIn.push(quote);
    } else if (settled) keep(unpublished, `${base}:${quote}`, Date.now());
  }
  if (!found.size && !settled && failure) throw failure;

  const have = wanted.filter((q) => found.has(q));
  const days = have.map((q) => found.get(q)!.row.date).sort();
  return {
    base,
    ...(days.length ? { date: days[days.length - 1] } : {}),
    rates: Object.fromEntries(have.map((q) => [q, found.get(q)!.row.rate])),
    dates: Object.fromEntries(have.map((q) => [q, found.get(q)!.row.date])),
    sources: Object.fromEntries(have.map((q) => [q, found.get(q)!.source])),
    missing: asked.filter((q) => !found.has(q)),
    kept: stoodIn.sort()
  };
};

/** An amount or a rate in words. Under 1 it keeps four figures that count: 100 dong are 0.0038 dollars, never 0. */
export const fxNumber = (n: number, decimals = 4): string =>
  n.toLocaleString('en-US', Math.abs(n) >= 1 ? { maximumFractionDigits: decimals } : { maximumSignificantDigits: 4 });

/** The sources behind an answer, each once: its citations. */
export const fxCitations = (fx: Pick<FxLatest, 'sources'>): FxSource[] => [...new Set(Object.values(fx.sources))];

/** The rows for one question about a period: a fresh kept answer, then v2, then v1, then an older kept answer. */
const askPeriod = async (key: string, paths: string[], signal?: AbortSignal): Promise<Row[]> => {
  const hit = periods.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.rows;
  let failure: unknown;
  for (const path of paths) {
    try {
      const rows = fxRows(await fetchJson(`${BASE}${path}`, { signal, timeoutMs: 4_500, retry: false }));
      if (rows.length) {
        keep(periods, key, { at: Date.now(), rows });
        return rows;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      failure = err;
    }
  }
  if (hit && Date.now() - hit.at < STAND_IN_MS) return hit.rows;
  if (failure) throw failure;
  return [];
};

/** The published rates of one pair from `start` (YYYY-MM-DD) to today, oldest first. */
export const rateHistory = async (base: string, quote: string, start: string, signal?: AbortSignal): Promise<FxPoint[]> => {
  if (!isCurrencyCode(base) || !isCurrencyCode(quote) || base === quote || !DAY.test(start)) return [];
  const rows = await askPeriod(
    `${base}:${quote}:${start}`,
    [`/v2/rates?base=${base}&quotes=${quote}&from=${start}`, `/v1/${start}..?base=${base}&symbols=${quote}`],
    signal
  );
  return rows
    .filter((r) => r.quote === quote)
    .map((r) => ({ date: r.date, rate: r.rate }))
    .sort((a, b) => a.date.localeCompare(b.date));
};
