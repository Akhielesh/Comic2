// The Yahoo Finance reader: price windows, company figures and related companies.
//
// Yahoo's public chart and quote addresses need no key, and nobody promises they stay up: they refuse many server
// addresses and slow down busy ones. So every answer is kept for as long as it stays true, the route that worked is
// remembered, and one deadline covers the direct try and the relay together.
//
// Pure reading: which source wins, and what a card says, is stocks.ts.

import type { QuoteEvent, QuoteQuarter, StockCandle, StockPoint, StockStats } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { EGRESS_COOKIE_HEADER, egressRequestHeaders, egressUrlFor } from '../../lib/egressProxy.js';
import { ProviderBudgetError, assertProviderBudget, noteProviderCall, providerSlotWaitMs } from '../../lib/providerUsage.js';
import { HttpStatusError, hostOf } from './http.js';

const CHART = 'https://query1.finance.yahoo.com/v8/finance/chart';
const QUOTES = 'https://query1.finance.yahoo.com/v7/finance/quote';
const SUMMARY = 'https://query1.finance.yahoo.com/v10/finance/quoteSummary';
const RELATED = 'https://query1.finance.yahoo.com/v6/finance/recommendationsbysymbol';
const CRUMB = 'https://query2.finance.yahoo.com/v1/test/getcrumb';
const COOKIE = 'https://fc.yahoo.com/';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** One read when the caller says nothing, direct try and relay together. */
const READ_MS = 9_000;
/** The direct try alone: the relay needs the rest. */
const DIRECT_MS = 4_500;
const SLOT_WAIT_MS = 3_000;
const ROUTE_MS = 10 * MINUTE;

export const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

type Route = 'direct' | 'relay';
/** Hosts the relay answered for while the direct try did not: ask it first for a while. */
const relayFirst = new Map<string, number>();

/** Worth another way in: blocked, busy or broken. A 404 is Yahoo's answer, and the relay would only repeat it. */
const blocked = (err: unknown): boolean =>
  !(err instanceof HttpStatusError) || err.status === 401 || err.status === 403 || err.status === 429 || err.status >= 500;

interface ReadOptions {
  accept?: string;
  cookie?: string;
  /** Clock time by which this read must be over. */
  until?: number;
  /** Stay on one route: a crumb belongs to the cookie it was fetched with. */
  route?: Route;
  /** An error status is fine (the cookie page answers 404 by design). */
  anyStatus?: boolean;
}

const once = async <T>(url: string, route: Route, opts: ReadOptions, ms: number, read: (res: Response) => Promise<T>): Promise<T> => {
  const headers: Record<string, string> = { Accept: opts.accept ?? 'application/json', 'User-Agent': UA, ...(opts.cookie ? { Cookie: opts.cookie } : {}) };
  const relay = route === 'relay' ? egressUrlFor(url) : null;
  if (route === 'relay' && !relay) throw new Error(`${hostOf(url)} has no relay`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    // The body is read inside the same limit: a server that sends its headers and stalls cannot hold the quote.
    const res = await fetch(relay ?? url, { headers: relay ? egressRequestHeaders(headers) : headers, signal: controller.signal });
    if (!res.ok && !opts.anyStatus) {
      await res.body?.cancel().catch(() => undefined);
      throw new HttpStatusError(`${hostOf(url)} returned ${res.status}`, res.status);
    }
    return await read(res);
  } catch (err) {
    if (controller.signal.aborted) throw new Error(`${hostOf(url)} timed out after ${Math.max(1, Math.round(ms / 1000))}s`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
};

/** Take one of the minute's calls, waiting a moment for one to free up. */
const takeSlot = async (url: string, until: number): Promise<void> => {
  const wait = providerSlotWaitMs(url);
  if (wait > 0 && wait <= Math.min(SLOT_WAIT_MS, until - Date.now() - 1_000)) await new Promise((r) => setTimeout(r, wait + 5));
  assertProviderBudget(url);
};

/** One metered read, by the route that works. `read` gets the route too, for a caller that must stay on it. */
const readYahoo = async <T>(url: string, opts: ReadOptions, read: (res: Response, route: Route) => Promise<T>): Promise<T> => {
  const until = opts.until ?? Date.now() + READ_MS;
  await takeSlot(url, until);
  const host = hostOf(url);
  const left = () => until - Date.now();
  const hasRelay = egressUrlFor(url) !== null;
  const order: Route[] = opts.route
    ? [opts.route]
    : !hasRelay
      ? ['direct']
      : (relayFirst.get(host) ?? 0) > Date.now()
        ? ['relay', 'direct']
        : ['direct', 'relay'];
  let failure: unknown;
  for (const [i, route] of order.entries()) {
    const last = i === order.length - 1;
    const ms = last ? left() : Math.min(DIRECT_MS, left());
    if (ms < 300) break;
    try {
      const out = await once(url, route, opts, ms, (res) => read(res, route));
      noteProviderCall(url, true);
      if (route === 'relay' && i > 0) relayFirst.set(host, Date.now() + ROUTE_MS);
      if (route === 'direct') relayFirst.delete(host);
      return out;
    } catch (err) {
      failure = err;
      if (!blocked(err)) break;
    }
  }
  noteProviderCall(url, false);
  throw failure ?? new Error(`${host} timed out`);
};

const json = (res: Response): Promise<any> =>
  res.json().catch(() => {
    throw new Error(`${hostOf(CHART)} returned an invalid (non-JSON) response`);
  });

// ------------------------------------------------------------------ price windows ---

export interface YahooChart {
  /** The symbol's price and trading hours as they stood at `readAt`: a kept window's are old. */
  meta: Record<string, unknown>;
  /** When Yahoo was asked. */
  readAt: number;
  points: StockPoint[];
  candles: StockCandle[];
  /** Dividends and splits inside the window, oldest first. Asked for with the daily window only. */
  events?: QuoteEvent[];
}

const dayFormats = new Map<string, Intl.DateTimeFormat | null>();
/** The calendar day of a moment (seconds) where the exchange is: a Sydney session starts on the previous day in UTC. */
export const exchangeDay = (seconds: number, timeZone: unknown): string => {
  const at = new Date(seconds * 1000);
  const zone = typeof timeZone === 'string' ? timeZone : '';
  let format = dayFormats.get(zone);
  if (format === undefined) {
    try {
      format = zone ? new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }) : null;
    } catch {
      format = null;
    }
    dayFormats.set(zone, format);
  }
  return format ? format.format(at) : at.toISOString().slice(0, 10);
};

/** London, Johannesburg and Tel Aviv quote in hundredths. Shown as pounds, rand and shekels, like every other price. */
const HUNDREDTHS: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };
const PRICE_FIELDS = [
  'regularMarketPrice', 'chartPreviousClose', 'previousClose', 'regularMarketOpen', 'regularMarketDayHigh', 'regularMarketDayLow', 'fiftyTwoWeekHigh', 'fiftyTwoWeekLow'
];
const inWholeUnits = (meta: Record<string, unknown>): { meta: Record<string, unknown>; scale: number } => {
  const whole = HUNDREDTHS[String(meta.currency)];
  if (!whole) return { meta, scale: 1 };
  const out: Record<string, unknown> = { ...meta, currency: whole };
  for (const field of PRICE_FIELDS) {
    const v = num(meta[field]);
    if (v !== undefined) out[field] = v / 100;
  }
  return { meta: out, scale: 100 };
};

const parseChart = (body: any, interval: string): YahooChart => {
  const r = body?.chart?.result?.[0];
  if (!r) throw new Error('Yahoo has no chart for this symbol');
  const { meta, scale } = inWholeUnits((r.meta || {}) as Record<string, unknown>);
  const price = (v: unknown): number | undefined => {
    const n = num(v);
    return n === undefined ? undefined : n / scale;
  };
  const ts: number[] = r.timestamp || [];
  const q = r.indicators?.quote?.[0] || {};
  const points: StockPoint[] = [];
  const candles: StockCandle[] = [];
  const intraday = /m$/.test(interval); // minute bars carry the time, daily and longer ones the exchange's day
  for (let i = 0; i < ts.length; i++) {
    const close = price(q.close?.[i]);
    if (close === undefined) continue;
    const date = intraday ? new Date(ts[i] * 1000).toISOString() : exchangeDay(ts[i], meta.exchangeTimezoneName);
    points.push({ date, close });
    const open = price(q.open?.[i]);
    const high = price(q.high?.[i]);
    const low = price(q.low?.[i]);
    if (open !== undefined && high !== undefined && low !== undefined) candles.push({ date, open, high, low, close });
  }
  const dividends: QuoteEvent[] = Object.values((r.events?.dividends ?? {}) as Record<string, { amount?: unknown; date?: unknown }>).flatMap((d) => {
    const at = num(d?.date);
    const amount = price(d?.amount);
    return at !== undefined && amount ? [{ date: exchangeDay(at, meta.exchangeTimezoneName), kind: 'dividend' as const, amount: Number(amount.toPrecision(6)) }] : [];
  });
  const splits: QuoteEvent[] = Object.values((r.events?.splits ?? {}) as Record<string, { date?: unknown; numerator?: unknown; denominator?: unknown }>).flatMap((d) => {
    const [at, into, from] = [num(d?.date), num(d?.numerator), num(d?.denominator)];
    return at !== undefined && into && from ? [{ date: exchangeDay(at, meta.exchangeTimezoneName), kind: 'split' as const, ratio: `${into}:${from}` }] : [];
  });
  const events = [...dividends, ...splits].sort((a, b) => a.date.localeCompare(b.date));
  return { meta, readAt: Date.now(), points, candles, ...(events.length ? { events } : {}) };
};

/** How long a window's history stays true. The long ones only gain a bar a day, and the newest price is laid over them. */
const KEEP: Record<string, number> = { '1d': MINUTE, '5d': 15 * MINUTE, '1mo': HOUR, '5y': 6 * HOUR, max: 24 * HOUR };
/**
 * A window read while the exchange trades holds a day that is not over. It is kept until the bell at most, so that day's
 * passing price never stands in the history as its close.
 */
const keepFor = (range: string) => (chart: YahooChart): number => {
  const most = KEEP[range] ?? MINUTE;
  const end = num((chart.meta.currentTradingPeriod as { regular?: { end?: unknown } } | undefined)?.regular?.end);
  const left = end === undefined ? 0 : end * 1000 - chart.readAt;
  return left > 0 ? Math.min(most, left) : most;
};
const shortWindows = new TtlCache<YahooChart>(MINUTE, 400);
/** Five years of days is a few hundred kilobytes: few are kept. */
const longWindows = new TtlCache<YahooChart>(6 * HOUR, 80);
const cacheFor = (range: string) => (range === '5y' || range === 'max' ? longWindows : shortWindows);

/** One price window. Every caller of the same window shares one read. */
export const yahooChart = (symbol: string, range: string, interval: string, until?: number): Promise<YahooChart> =>
  cacheFor(range).getOrSet(
    `${symbol}|${range}|${interval}`,
    () =>
      readYahoo(
        `${CHART}/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false${range === '5y' ? '&events=div,splits' : ''}`,
        { until },
        async (res) => parseChart(await json(res), interval)
      ),
    keepFor(range)
  );

/** A window already kept, without asking for it. */
export const keptYahooChart = (symbol: string, range: string, interval: string): YahooChart | undefined =>
  cacheFor(range).get(`${symbol}|${range}|${interval}`);

// ------------------------------------------------------------------- company facts ---

interface Session {
  route: Route;
  cookie: string;
  crumb: string;
}
/** A session lasts for hours; it is asked for again after half of one, or as soon as Yahoo refuses it. */
const sessions = new TtlCache<Session>(30 * MINUTE, 1);

const cookieFrom = (res: Response): string => {
  // Through the relay the pairs arrive ready to send; direct, they come as Set-Cookie.
  const relayed = res.headers.get(EGRESS_COOKIE_HEADER);
  if (relayed) return relayed;
  const set = (res.headers as { getSetCookie?: () => string[] }).getSetCookie?.();
  return (set && set.length ? set : [res.headers.get('set-cookie') || ''])
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');
};

const openSession = async (until: number): Promise<Session> => {
  const { cookie, route } = await readYahoo(COOKIE, { until, anyStatus: true }, async (res, via) => {
    await res.body?.cancel().catch(() => undefined);
    const pairs = cookieFrom(res);
    if (!pairs) throw new Error('Yahoo gave no session');
    return { cookie: pairs, route: via };
  });
  const crumb = await readYahoo(CRUMB, { accept: 'text/plain,*/*', cookie, route, until }, async (res) => (await res.text()).trim());
  if (!crumb || crumb.includes('<') || crumb.length > 60) throw new Error('Yahoo gave no session');
  return { route, cookie, crumb };
};

/** What Yahoo knows about a company besides its price. Every part can be missing. */
export interface YahooCompany {
  stats?: StockStats;
  sector?: string;
  industry?: string;
  /** Profit per share of the last quarters beside what analysts expected, oldest first. */
  quarters?: QuoteQuarter[];
  /** When the next results are due: a day, or a window while the company has not said. */
  next?: { date: string; to?: string; estimated?: boolean };
}
const factsCache = new TtlCache<YahooCompany>(HOUR, 300);
const utcDay = (seconds: number): string => new Date(seconds * 1000).toISOString().slice(0, 10);

/** Company figures, its sector and its results. Undefined when Yahoo does not give them. */
export const yahooCompany = async (symbol: string, until: number): Promise<YahooCompany | undefined> => {
  const kept = factsCache.get(symbol);
  if (kept) return kept;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const s = await sessions.getOrSet('yahoo', () => openSession(until));
      const url = `${SUMMARY}/${encodeURIComponent(symbol)}?modules=summaryDetail,defaultKeyStatistics,price,assetProfile,earningsHistory,calendarEvents&crumb=${encodeURIComponent(s.crumb)}`;
      const body = await readYahoo(url, { cookie: s.cookie, route: s.route, until }, json);
      const r = body?.quoteSummary?.result?.[0];
      if (!r) return undefined;
      const sd = r.summaryDetail || {};
      const ks = r.defaultKeyStatistics || {};
      const raw = (o: any): number | undefined => num(o?.raw);
      const yieldRatio = raw(sd.dividendYield);
      const stats: StockStats = {
        marketCap: raw(r.price?.marketCap) ?? raw(sd.marketCap),
        peRatio: raw(sd.trailingPE),
        week52High: raw(sd.fiftyTwoWeekHigh),
        week52Low: raw(sd.fiftyTwoWeekLow),
        dividendYield: yieldRatio !== undefined ? yieldRatio * 100 : undefined,
        avgVolume: raw(sd.averageVolume) ?? raw(sd.averageDailyVolume3Month),
        eps: raw(ks.trailingEps),
        beta: raw(sd.beta) ?? raw(ks.beta)
      };
      const word = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : undefined);
      const quarters = ((r.earningsHistory?.history ?? []) as Record<string, any>[])
        .flatMap((q): QuoteQuarter[] => {
          const end = raw(q.quarter);
          const actual = raw(q.epsActual);
          const expected = raw(q.epsEstimate);
          return end !== undefined && (actual !== undefined || expected !== undefined)
            ? [{ end: utcDay(end), ...(actual !== undefined ? { actual } : {}), ...(expected !== undefined ? { expected } : {}) }]
            : [];
        })
        .sort((a, b) => a.end.localeCompare(b.end));
      const due = ((r.calendarEvents?.earnings?.earningsDate ?? []) as unknown[]).flatMap((d) => raw(d) ?? []).map(utcDay).sort();
      const today = new Date().toISOString().slice(0, 10);
      const next = due.length && due[due.length - 1] >= today
        ? { date: due[0], ...(due[due.length - 1] !== due[0] ? { to: due[due.length - 1] } : {}), ...(due.length > 1 || r.calendarEvents?.earnings?.isEarningsDateEstimate === true ? { estimated: true } : {}) }
        : undefined;
      const company: YahooCompany = {
        ...(Object.values(stats).some((v) => v !== undefined) ? { stats } : {}),
        ...(word(r.assetProfile?.sector) ? { sector: word(r.assetProfile.sector) } : {}),
        ...(word(r.assetProfile?.industry) ? { industry: word(r.assetProfile.industry) } : {}),
        ...(quarters.length ? { quarters } : {}),
        ...(next ? { next } : {})
      };
      if (!Object.keys(company).length) return undefined;
      factsCache.set(symbol, company);
      return company;
    } catch (err) {
      // A refused session is asked for once more; anything else leaves the card without these figures.
      if (!(err instanceof HttpStatusError) || err.status !== 401 || attempt) return undefined;
      sessions.delete('yahoo');
    }
  }
  return undefined;
};

export interface YahooQuoteRow {
  symbol: string;
  name?: string;
  price: number;
  changePercent?: number;
  marketCap?: number;
  currency?: string;
  /** The price's time and the exchange's hours, as a chart's meta has them. */
  meta: Record<string, unknown>;
}
const quotesCache = new TtlCache<YahooQuoteRow[]>(MINUTE, 60);
/** Many prices with their market values in one call. Throws when Yahoo refuses it. */
export const yahooQuotes = (symbols: string[], until: number): Promise<YahooQuoteRow[]> => {
  const list = [...new Set(symbols)].slice(0, 60);
  if (!list.length) return Promise.resolve([]);
  return quotesCache.getOrSet([...list].sort().join(','), async () => {
    const s = await sessions.getOrSet('yahoo', () => openSession(until));
    const url = `${QUOTES}?symbols=${encodeURIComponent(list.join(','))}&crumb=${encodeURIComponent(s.crumb)}`;
    const body = await readYahoo(url, { cookie: s.cookie, route: s.route, until }, json).catch((err: unknown) => {
      if (err instanceof HttpStatusError && err.status === 401) sessions.delete('yahoo');
      throw err;
    });
    return ((body?.quoteResponse?.result ?? []) as Record<string, unknown>[]).flatMap((r): YahooQuoteRow[] => {
      const { meta } = inWholeUnits(r);
      const price = num(meta.regularMarketPrice);
      if (typeof r.symbol !== 'string' || price === undefined) return [];
      const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
      // Market value comes in whole pounds already, whatever the price is quoted in, so it is read as it is.
      return [{ symbol: r.symbol, name: text(r.longName) ?? text(r.shortName), price, changePercent: num(r.regularMarketChangePercent), marketCap: num(r.marketCap), currency: text(meta.currency), meta }];
    });
  });
};

const relatedCache = new TtlCache<string[]>(24 * HOUR, 500);

/** Up to four symbols Yahoo's readers look at together with this one. */
export const yahooRelated = (symbol: string, until: number): Promise<string[]> =>
  relatedCache.getOrSet(symbol, () =>
    readYahoo(`${RELATED}/${encodeURIComponent(symbol)}`, { until }, async (res) => {
      const body = await json(res);
      const found: unknown[] = body?.finance?.result?.[0]?.recommendedSymbols || [];
      return found.map((x) => String((x as { symbol?: unknown })?.symbol || '')).filter(Boolean).slice(0, 4);
    })
  );

/** Too many calls this minute or today, as opposed to a source that did not answer. */
export const isBudgetError = (err: unknown): err is ProviderBudgetError => err instanceof ProviderBudgetError;

/** Test helper. */
export const __resetYahoo = (): void => {
  relayFirst.clear();
  shortWindows.clear();
  longWindows.clear();
  sessions.clear();
  factsCache.clear();
  quotesCache.clear();
  relatedCache.clear();
};
