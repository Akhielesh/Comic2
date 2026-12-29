// Stock & index quotes. PRIMARY source is Yahoo Finance's public, keyless chart +
// quote endpoints, which give a real range timeline (intraday 1D through multi-year),
// 52-week range, volume, exchange/currency, fundamentals (market cap, P/E, dividend —
// best-effort via the crumb flow), related peers and recent headlines — everything the
// MarketCard renders. With Alpaca keys set, the IEX feed is the FIRST fallback for
// plain US equities (licensed, real-time, but thin — see getStockQuoteUncached);
// Stooq (CSV) remains the dependency-free last resort.
//
// All upstreams are public and not runtime-verifiable in the build sandbox; every
// enrichment is wrapped so failures degrade to a still-useful quote, never throw.

import type {
  StockQuoteArtifact,
  StockPoint,
  StockCandle,
  StockRange,
  StockStats,
  StockPeer,
  MarketState,
  NewsItem
} from '../../../../apiTypes.js';
import { fetchNews } from './news.js';
import { alpacaEnabled, isAlpacaSymbol, getAlpacaQuote } from './alpaca.js';
import { candleSetsOf, evenRange, roundCandle, thinRange } from '../../../../shared/priceHistory.js';
import { TtlCache } from '../../lib/cache.js';
import { assertProviderBudget, noteProviderCall } from '../../lib/providerUsage.js';
import { EGRESS_COOKIE_HEADER, egressRequestHeaders, egressUrlFor } from '../../lib/egressProxy.js';

const QUOTE_URL = 'https://stooq.com/q/l/';
const HISTORY_URL = 'https://stooq.com/q/d/l/';
const YF_CHART = 'https://query1.finance.yahoo.com/v8/finance/chart';
const YF_SUMMARY = 'https://query1.finance.yahoo.com/v10/finance/quoteSummary';
const YF_RECO = 'https://query1.finance.yahoo.com/v6/finance/recommendationsbysymbol';
const YF_CRUMB = 'https://query2.finance.yahoo.com/v1/test/getcrumb';
const DEFAULT_TIMEOUT_MS = 9_000;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

// ---------------------------------------------------------------- Stooq (fallback) ---

// Stooq expects a market suffix; plain alphabetic tickers are assumed US equities.
export const normalizeSymbol = (raw: string): string => {
  const s = raw.trim().toLowerCase();
  if (!s) return s;
  if (s.startsWith('^') || s.includes('.')) return s;
  if (/^[a-z]{1,5}$/.test(s)) return `${s}.us`;
  return s;
};

const num = (v: unknown): number | undefined => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export interface StooqQuote {
  symbol: string;
  name?: string;
  date?: string;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volume?: number;
}

export const parseStooqQuoteCsv = (csv: string): StooqQuote | null => {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const row = lines[1].split(',');
  const get = (key: string): string => {
    const i = header.indexOf(key);
    return i >= 0 ? (row[i] || '').trim() : '';
  };
  const close = num(get('close'));
  if (close === undefined || get('close').toUpperCase() === 'N/D') return null;
  return {
    symbol: get('symbol').toUpperCase(),
    name: get('name') || undefined,
    date: get('date') || undefined,
    open: num(get('open')),
    high: num(get('high')),
    low: num(get('low')),
    close,
    volume: num(get('volume'))
  };
};

export const parseStooqHistoryCsv = (csv: string, limit = 30): StockPoint[] => {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const di = header.indexOf('date');
  const ci = header.indexOf('close');
  if (di < 0 || ci < 0) return [];
  const points: StockPoint[] = [];
  for (const line of lines.slice(1)) {
    const cols = line.split(',');
    const close = num((cols[ci] || '').trim());
    const date = (cols[di] || '').trim();
    if (close !== undefined && date) points.push({ date, close });
  }
  return points.slice(-limit);
};

// ----------------------------------------------------------------------- helpers -----

const yyyymmdd = (d: Date): string =>
  `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;

// Common-name → Yahoo symbol so the model (and users) can ask for "gold", "oil",
// "the S&P", "EURUSD" etc. and get the SAME rich market card as a stock. The card is
// asset-class agnostic, so this turns it into a universal price/trend visual.
const MARKET_ALIASES: Record<string, string> = {
  // metals & commodities (COMEX/NYMEX futures)
  gold: 'GC=F', xau: 'XAUUSD=X', silver: 'SI=F', xag: 'XAGUSD=X', platinum: 'PL=F', palladium: 'PA=F', copper: 'HG=F',
  oil: 'CL=F', crude: 'CL=F', wti: 'CL=F', 'crude oil': 'CL=F', brent: 'BZ=F', 'natural gas': 'NG=F', natgas: 'NG=F',
  gasoline: 'RB=F', corn: 'ZC=F', wheat: 'ZW=F', soybeans: 'ZS=F', coffee: 'KC=F', sugar: 'SB=F', cocoa: 'CC=F', cotton: 'CT=F',
  // indices
  's&p': '^GSPC', 's&p 500': '^GSPC', 'sp500': '^GSPC', spx: '^GSPC', dow: '^DJI', 'dow jones': '^DJI', djia: '^DJI',
  nasdaq: '^IXIC', 'nasdaq composite': '^IXIC', ndx: '^NDX', 'russell 2000': '^RUT', vix: '^VIX',
  ftse: '^FTSE', 'ftse 100': '^FTSE', dax: '^GDAXI', nikkei: '^N225', 'hang seng': '^HSI',
  // crypto (Yahoo supports these too)
  bitcoin: 'BTC-USD', btc: 'BTC-USD', ethereum: 'ETH-USD', eth: 'ETH-USD', solana: 'SOL-USD', dogecoin: 'DOGE-USD',
  // FX
  eurusd: 'EURUSD=X', euro: 'EURUSD=X', gbpusd: 'GBPUSD=X', usdjpy: 'JPY=X', 'dollar index': 'DX-Y.NYB', dxy: 'DX-Y.NYB'
};

// Clean display names for futures/indices (Yahoo names carry contract months, e.g.
// "Gold Aug 26" — not what a user wants to see).
const FRIENDLY_NAMES: Record<string, string> = {
  'GC=F': 'Gold', 'SI=F': 'Silver', 'PL=F': 'Platinum', 'PA=F': 'Palladium', 'HG=F': 'Copper',
  'CL=F': 'Crude Oil (WTI)', 'BZ=F': 'Brent Crude', 'NG=F': 'Natural Gas', 'RB=F': 'Gasoline',
  'ZC=F': 'Corn', 'ZW=F': 'Wheat', 'ZS=F': 'Soybeans', 'KC=F': 'Coffee', 'SB=F': 'Sugar', 'CC=F': 'Cocoa', 'CT=F': 'Cotton',
  '^GSPC': 'S&P 500', '^DJI': 'Dow Jones', '^IXIC': 'Nasdaq Composite', '^NDX': 'Nasdaq 100', '^RUT': 'Russell 2000',
  '^VIX': 'VIX', '^FTSE': 'FTSE 100', '^GDAXI': 'DAX', '^N225': 'Nikkei 225', '^HSI': 'Hang Seng',
  'DX-Y.NYB': 'US Dollar Index'
};

// Resolve a free-text asset name or ticker to a quotable symbol.
export const resolveMarketSymbol = (raw: string): string => {
  const k = raw.trim().toLowerCase();
  if (MARKET_ALIASES[k]) return MARKET_ALIASES[k];
  const cleaned = k.replace(/\b(price|prices|quote|spot|futures?|stock|index|today|current|the|of|for|show|me)\b/g, '').replace(/\s+/g, ' ').trim();
  if (MARKET_ALIASES[cleaned]) return MARKET_ALIASES[cleaned];
  return raw.trim();
};

// Yahoo uses raw tickers (AAPL, ^GSPC). Strip any Stooq ".us" suffix; keep ^/dots.
const yahooSymbol = (raw: string): string => raw.trim().replace(/\.us$/i, '').toUpperCase();

const withTimeout = (signal?: AbortSignal, ms = DEFAULT_TIMEOUT_MS) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return { signal: controller.signal, done: () => clearTimeout(timer) };
};

// Direct fetch first; on ANY failure retry once through the edge egress relay
// (Yahoo/Stooq block this backend's datacenter IPs — see lib/egressProxy.ts).
// Both attempts are metered against the ORIGINAL provider.
const fetchWithEgressRetry = async (
  url: string,
  accept: string,
  signal?: AbortSignal,
  cookie?: string
): Promise<Response> => {
  const headers = { Accept: accept, 'User-Agent': UA, ...(cookie ? { Cookie: cookie } : {}) };
  const direct = withTimeout(signal);
  try {
    const res = await fetch(url, { headers, signal: direct.signal });
    if (res.ok) return res;
    throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    const relay = egressUrlFor(url);
    if (!relay) throw err;
    const t = withTimeout(signal, 14_000);
    try {
      const res = await fetch(relay, { headers: egressRequestHeaders(headers), signal: t.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status} (via egress)`);
      return res;
    } finally {
      t.done();
    }
  } finally {
    direct.done();
  }
};

const fetchJson = async <T>(url: string, signal?: AbortSignal, cookie?: string): Promise<T> => {
  assertProviderBudget(url);
  try {
    const res = await fetchWithEgressRetry(url, 'application/json', signal, cookie);
    noteProviderCall(url, true);
    return (await res.json()) as T;
  } catch (err) {
    noteProviderCall(url, false);
    throw err;
  }
};

const fetchText = async (url: string, signal?: AbortSignal): Promise<string> => {
  assertProviderBudget(url);
  try {
    const res = await fetchWithEgressRetry(url, 'text/csv,text/plain', signal);
    noteProviderCall(url, true);
    return res.text();
  } catch (err) {
    noteProviderCall(url, false);
    throw err;
  }
};

const MARKET_STATE: Record<string, MarketState> = { PRE: 'pre', REGULAR: 'open', POST: 'after', POSTPOST: 'closed', PREPRE: 'pre', CLOSED: 'closed' };

interface YfChart {
  meta: Record<string, unknown>;
  points: StockPoint[];
  candles: StockCandle[];
}

// Fetch one Yahoo chart window → closing series + OHLC candles + raw meta.
const yfChart = async (symbol: string, range: string, interval: string, signal?: AbortSignal): Promise<YfChart> => {
  const url = `${YF_CHART}/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false`;
  const data = await fetchJson<any>(url, signal);
  const r = data?.chart?.result?.[0];
  if (!r) throw new Error('No chart data');
  const meta = (r.meta || {}) as Record<string, unknown>;
  const ts: number[] = r.timestamp || [];
  const q = r.indicators?.quote?.[0] || {};
  const points: StockPoint[] = [];
  const candles: StockCandle[] = [];
  const intraday = /m$/.test(interval); // minute intervals → label with time, else date
  for (let i = 0; i < ts.length; i++) {
    const close = num(q.close?.[i]);
    if (close === undefined) continue;
    const d = new Date(ts[i] * 1000);
    const label = intraday ? d.toISOString() : d.toISOString().slice(0, 10);
    points.push({ date: label, close });
    const o = num(q.open?.[i]);
    const h = num(q.high?.[i]);
    const l = num(q.low?.[i]);
    if (o !== undefined && h !== undefined && l !== undefined) candles.push({ date: label, open: o, high: h, low: l, close });
  }
  return { meta, points, candles };
};

const sliceTail = (pts: StockPoint[], n: number): StockPoint[] => (pts.length > n ? pts.slice(-n) : pts);

/** Points per range on a quote, and on each line of a comparison (which draws 120). */
export const QUOTE_POINTS = 160;
const COMPARE_POINTS = 120;

type RangePoints = Partial<Record<StockRange, StockPoint[]>>;

/** The ranges of one symbol, from whichever windows came back. */
const rangesFrom = (windows: { intraday?: YfChart; week?: YfChart; daily?: YfChart; max?: YfChart }, thin: (pts: StockPoint[]) => StockPoint[]): RangePoints | undefined => {
  const { intraday, week, daily, max } = windows;
  const ranges: RangePoints = {};
  const dailyPts = daily?.points ?? [];
  const put = (range: StockRange, pts: StockPoint[] | undefined) => {
    if (pts && pts.length > 1) ranges[range] = thin(pts);
  };
  put('1D', intraday?.points);
  put('5D', week && week.points.length > 5 ? week.points : sliceTail(dailyPts, 5));
  put('1M', sliceTail(dailyPts, 22));
  put('6M', sliceTail(dailyPts, 126));
  put('1Y', sliceTail(dailyPts, 252));
  put('5Y', dailyPts);
  put('MAX', max?.points);
  return Object.keys(ranges).length ? ranges : undefined;
};

// Best-effort fundamentals via Yahoo quoteSummary (needs a crumb + cookie). Any
// failure (consent walls, missing crumb) silently yields no stats. Both the
// cookie and crumb steps retry through the egress relay — without that, stats
// silently vanish in production where Yahoo blocks the backend's IPs.
const yfFundamentals = async (symbol: string, signal?: AbortSignal): Promise<StockStats | undefined> => {
  try {
    const cookieFrom = (res: Response): string => {
      // Through the relay the cookie pairs arrive ready to send; direct, they come as Set-Cookie.
      const relayed = res.headers.get(EGRESS_COOKIE_HEADER);
      if (relayed) return relayed;
      const sc = (res.headers as { getSetCookie?: () => string[] }).getSetCookie?.();
      return (sc && sc.length ? sc : [res.headers.get('set-cookie') || ''])
        .map((c) => c.split(';')[0])
        .filter(Boolean)
        .join('; ');
    };
    // 1) get a session cookie (any status — fc.yahoo.com 404s by design),
    //    falling back to the relay when the direct host is blocked.
    let cookie = '';
    const cookieAttempt = async (url: string, extra: Record<string, string>): Promise<string> => {
      const t = withTimeout(signal, 6_000);
      try {
        const res = await fetch(url, { headers: { 'User-Agent': UA, ...extra }, signal: t.signal });
        return cookieFrom(res);
      } finally {
        t.done();
      }
    };
    try {
      cookie = await cookieAttempt('https://fc.yahoo.com/', {});
    } catch {
      /* blocked/unreachable — try the relay below */
    }
    if (!cookie) {
      const relay = egressUrlFor('https://fc.yahoo.com/');
      if (relay) {
        try {
          cookie = await cookieAttempt(relay, egressRequestHeaders());
        } catch {
          /* fundamentals stay best-effort */
        }
      }
    }
    if (!cookie) return undefined;
    // 2) exchange it for a crumb, 3) call quoteSummary — both egress-retried.
    const crumbRes = await fetchWithEgressRetry(YF_CRUMB, 'text/plain,*/*', signal, cookie);
    const crumb = (await crumbRes.text()).trim();
    if (!crumb || crumb.includes('<')) return undefined;
    const url = `${YF_SUMMARY}/${encodeURIComponent(symbol)}?modules=summaryDetail,defaultKeyStatistics,price&crumb=${encodeURIComponent(crumb)}`;
    const data = await fetchJson<any>(url, signal, cookie);
    const r = data?.quoteSummary?.result?.[0];
    if (!r) return undefined;
    const sd = r.summaryDetail || {};
    const ks = r.defaultKeyStatistics || {};
    const pr = r.price || {};
    const raw = (o: any): number | undefined => num(o?.raw);
    const stats: StockStats = {
      marketCap: raw(pr.marketCap) ?? raw(sd.marketCap),
      peRatio: raw(sd.trailingPE),
      week52High: raw(sd.fiftyTwoWeekHigh),
      week52Low: raw(sd.fiftyTwoWeekLow),
      dividendYield: raw(sd.dividendYield) !== undefined ? raw(sd.dividendYield)! * 100 : undefined,
      avgVolume: raw(sd.averageVolume) ?? raw(sd.averageDailyVolume3Month),
      eps: raw(ks.trailingEps),
      beta: raw(sd.beta) ?? raw(ks.beta)
    };
    return Object.values(stats).some((v) => v !== undefined) ? stats : undefined;
  } catch {
    return undefined;
  }
};

// Best-effort related/peer companies (keyless), each with a light quote.
const yfRelated = async (symbol: string, signal?: AbortSignal): Promise<StockPeer[] | undefined> => {
  try {
    const data = await fetchJson<any>(`${YF_RECO}/${encodeURIComponent(symbol)}`, signal);
    const recs: any[] = data?.finance?.result?.[0]?.recommendedSymbols || [];
    const symbols = recs.map((x) => String(x?.symbol || '')).filter(Boolean).slice(0, 4);
    if (!symbols.length) return undefined;
    const peers = await Promise.allSettled(
      symbols.map(async (sym): Promise<StockPeer> => {
        const { meta } = await yfChart(sym, '1d', '1d', signal);
        const price = num(meta.regularMarketPrice);
        const prev = num(meta.chartPreviousClose) ?? num(meta.previousClose);
        const changePercent = price !== undefined && prev ? ((price - prev) / prev) * 100 : undefined;
        return {
          symbol: sym,
          name: (typeof meta.shortName === 'string' && meta.shortName) || (typeof meta.longName === 'string' ? (meta.longName as string) : undefined),
          price,
          changePercent,
          currency: typeof meta.currency === 'string' ? meta.currency : undefined
        };
      })
    );
    const out = peers.filter((p): p is PromiseFulfilledResult<StockPeer> => p.status === 'fulfilled' && p.value.price !== undefined).map((p) => p.value);
    return out.length ? out : undefined;
  } catch {
    return undefined;
  }
};

const yfHeadlines = async (name: string, signal?: AbortSignal): Promise<NewsItem[] | undefined> => {
  try {
    const news = await fetchNews({ query: `${name} stock` }, signal, 3);
    return news.items.length ? news.items : undefined;
  } catch {
    return undefined;
  }
};

// Assemble a rich quote from Yahoo. Throws if the core chart calls all fail (caller
// then falls back to Stooq).
const getYahooQuote = async (rawSymbol: string, signal?: AbortSignal): Promise<StockQuoteArtifact> => {
  const symbol = yahooSymbol(rawSymbol);

  // Core windows: intraday (1D) for the live tick + meta, 15-minute bars for the five days,
  // ~5y daily for the mid ranges + candles, monthly max for the long view. Parallel, best-effort each.
  const [intradayR, weekR, dailyR, maxR] = await Promise.allSettled([
    yfChart(symbol, '1d', '2m', signal),
    yfChart(symbol, '5d', '15m', signal),
    yfChart(symbol, '5y', '1d', signal),
    yfChart(symbol, 'max', '1mo', signal)
  ]);

  const intraday = intradayR.status === 'fulfilled' ? intradayR.value : undefined;
  const week = weekR.status === 'fulfilled' ? weekR.value : undefined;
  const daily = dailyR.status === 'fulfilled' ? dailyR.value : undefined;
  const max = maxR.status === 'fulfilled' ? maxR.value : undefined;
  const primary = intraday || daily || max;
  if (!primary) throw new Error('Yahoo chart unavailable');
  const meta = primary.meta;

  const price = num(meta.regularMarketPrice) ?? daily?.points.at(-1)?.close;
  if (price === undefined) throw new Error('No price');
  const prevClose = num(meta.chartPreviousClose) ?? num(meta.previousClose) ?? daily?.points.at(-2)?.close;
  const change = prevClose !== undefined ? price - prevClose : 0;
  const changePercent = prevClose ? (change / prevClose) * 100 : 0;

  const dailyPts = daily?.points ?? [];
  const ranges = rangesFrom({ intraday, week, daily, max }, (pts) => thinRange(pts, QUOTE_POINTS));

  const stats: StockStats = {
    week52High: num(meta.fiftyTwoWeekHigh),
    week52Low: num(meta.fiftyTwoWeekLow)
  };

  const name =
    FRIENDLY_NAMES[symbol] ||
    (typeof meta.longName === 'string' && meta.longName) ||
    (typeof meta.shortName === 'string' ? (meta.shortName as string) : undefined) ||
    symbol;
  const exchange =
    (typeof meta.fullExchangeName === 'string' && meta.fullExchangeName) ||
    (typeof meta.exchangeName === 'string' ? (meta.exchangeName as string) : undefined);
  const marketState = typeof meta.marketState === 'string' ? MARKET_STATE[meta.marketState as string] : undefined;
  const asOf = num(meta.regularMarketTime) ? new Date((meta.regularMarketTime as number) * 1000).toISOString().slice(0, 10) : undefined;

  // Enrichments — parallel, each degrades to undefined.
  const [fund, related, headlines] = await Promise.allSettled([
    yfFundamentals(symbol, signal),
    yfRelated(symbol, signal),
    yfHeadlines(name, signal)
  ]);
  const fundStats = fund.status === 'fulfilled' ? fund.value : undefined;
  const mergedStats: StockStats = { ...stats, ...(fundStats || {}) };

  // Candlesticks from the daily series (~60 most recent sessions).
  const candles: StockCandle[] | undefined = daily && daily.candles.length > 1 ? daily.candles.slice(-60).map(roundCandle) : undefined;

  return {
    symbol,
    name,
    price,
    change,
    changePercent,
    open: num(meta.regularMarketOpen) ?? num(intraday?.candles?.[0]?.open) ?? num(daily?.candles.at(-1)?.open),
    high: num(meta.regularMarketDayHigh),
    low: num(meta.regularMarketDayLow),
    volume: num(meta.regularMarketVolume),
    previousClose: prevClose,
    asOf,
    currency: typeof meta.currency === 'string' ? meta.currency : undefined,
    exchange,
    marketState,
    series: dailyPts.length ? evenRange(sliceTail(dailyPts, 30), 30) : intraday && thinRange(intraday.points, QUOTE_POINTS),
    ranges,
    candles,
    candleSets: daily && candleSetsOf(daily.candles),
    stats: Object.values(mergedStats).some((v) => v !== undefined) ? mergedStats : undefined,
    headlines: headlines.status === 'fulfilled' ? headlines.value : undefined,
    related: related.status === 'fulfilled' ? related.value : undefined
  };
};

// Stooq fallback: basic quote + ~30-session sparkline (no fundamentals/peers).
const getStooqQuote = async (rawSymbol: string, signal?: AbortSignal): Promise<StockQuoteArtifact> => {
  const symbol = normalizeSymbol(rawSymbol);
  if (!symbol) throw new Error('No ticker symbol was provided.');
  const quoteCsv = await fetchText(`${QUOTE_URL}?s=${encodeURIComponent(symbol)}&f=sd2t2ohlcvn&h&e=csv`, signal);
  const quote = parseStooqQuoteCsv(quoteCsv);
  if (!quote || quote.close === undefined) throw new Error(`No quote found for "${rawSymbol}".`);

  let series: StockPoint[] = [];
  try {
    const since = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    const histCsv = await fetchText(
      `${HISTORY_URL}?s=${encodeURIComponent(symbol)}&d1=${yyyymmdd(since)}&d2=${yyyymmdd(new Date())}&i=d`,
      signal
    );
    series = parseStooqHistoryCsv(histCsv, 30);
  } catch {
    /* sparkline is optional */
  }

  const price = quote.close;
  const previousClose = series.length >= 2 ? series[series.length - 2].close : quote.open;
  const change = typeof previousClose === 'number' ? price - previousClose : 0;
  const changePercent = typeof previousClose === 'number' && previousClose !== 0 ? (change / previousClose) * 100 : 0;
  return {
    symbol: quote.symbol,
    name: quote.name,
    price,
    change,
    changePercent,
    open: quote.open,
    high: quote.high,
    low: quote.low,
    volume: quote.volume,
    previousClose: typeof previousClose === 'number' ? previousClose : undefined,
    asOf: quote.date,
    series: series.length ? series : undefined
  };
};

// Quotes within a minute are "live enough" for chat display; the cache collapses
// repeated agent calls (comparisons, monitors, dashboards) into one upstream fetch.
const quoteCache = new TtlCache<StockQuoteArtifact>(60_000, 300);

export const getStockQuote = async (rawSymbol: string, signal?: AbortSignal): Promise<StockQuoteArtifact> => {
  const trimmed = rawSymbol?.trim();
  if (!trimmed) throw new Error('No ticker symbol was provided.');
  // The compute is shared across coalesced callers, so it must NOT be tied to the
  // first caller's abort signal (their cancel would reject everyone else's await);
  // the internal per-request timeouts bound it instead.
  const cacheKey = trimmed.toLowerCase();
  void signal;
  return quoteCache.getOrSet(cacheKey, () => getStockQuoteUncached(trimmed, undefined));
};

const getStockQuoteUncached = async (trimmed: string, signal?: AbortSignal): Promise<StockQuoteArtifact> => {
  // Map "gold"/"oil"/"the S&P"/"EURUSD" → a real Yahoo symbol before quoting.
  const symbol = resolveMarketSymbol(trimmed);
  // ACCURACY-FIRST chain: Yahoo's consolidated tape is the primary for everything —
  // real market-wide price/volume, true 52-week range, fundamentals, 5Y/MAX history,
  // peers. Alpaca (IEX feed) is the FALLBACK for plain US equities when Yahoo is
  // blocked: it keeps a live price + 1Y chart alive, but IEX is a thin slice of the
  // market (its volume and ranges understate the consolidated tape), so it must
  // never preempt Yahoo — running it first is what made cards inaccurate and bare
  // (no name/fundamentals/5Y) the moment Alpaca keys were configured. Stooq stays
  // the last-resort basic quote. When EVERY source fails, the error names each
  // source's reason — datacenter IP blocks are invisible without this.
  const failures: string[] = [];
  try {
    return await getYahooQuote(symbol, signal);
  } catch (err) {
    failures.push(`Yahoo: ${(err as Error)?.message || 'failed'}`);
  }
  if (alpacaEnabled() && isAlpacaSymbol(symbol)) {
    try {
      const quote = await getAlpacaQuote(symbol, signal);
      const headlines = await yfHeadlines(quote.name || quote.symbol, signal);
      return headlines ? { ...quote, headlines } : quote;
    } catch (err) {
      failures.push(`Alpaca: ${(err as Error)?.message || 'failed'}`);
    }
  }
  try {
    return await getStooqQuote(symbol, signal);
  } catch (err) {
    failures.push(`Stooq: ${(err as Error)?.message || 'failed'}`);
    throw new Error(failures.join(' · '));
  }
};

/** Price history per range for ONE symbol, WITHOUT the heavy enrichment (peers,
 * headlines, fundamentals) — for multi-symbol comparisons that only need the lines. */
export interface StockRangeQuote {
  symbol: string;
  name?: string;
  currency?: string;
  last?: number;
  ranges?: Partial<Record<StockRange, StockPoint[]>>;
  /** ~30 closes fallback when ranges are unavailable (Stooq path). */
  series?: StockPoint[];
}

const rangesCache = new TtlCache<StockRangeQuote>(60_000, 300);

/** Bucketed price history for one asset, cheap enough to fan out across a comparison.
 * Same range windows as get_stock, but skips peers/news/fundamentals. */
export const getStockRanges = async (rawSymbol: string, signal?: AbortSignal): Promise<StockRangeQuote> => {
  const trimmed = rawSymbol?.trim();
  if (!trimmed) throw new Error('No ticker symbol was provided.');
  void signal;
  return rangesCache.getOrSet(trimmed.toLowerCase(), () => getStockRangesUncached(trimmed, undefined));
};

const getStockRangesUncached = async (trimmed: string, signal?: AbortSignal): Promise<StockRangeQuote> => {
  const resolved = resolveMarketSymbol(trimmed);
  const symbol = yahooSymbol(resolved);
  const friendly = FRIENDLY_NAMES[resolved];
  try {
    const [intradayR, dailyR, maxR] = await Promise.allSettled([
      yfChart(symbol, '1d', '2m', signal),
      yfChart(symbol, '5y', '1d', signal),
      yfChart(symbol, 'max', '1mo', signal)
    ]);
    const intraday = intradayR.status === 'fulfilled' ? intradayR.value : undefined;
    const daily = dailyR.status === 'fulfilled' ? dailyR.value : undefined;
    const max = maxR.status === 'fulfilled' ? maxR.value : undefined;
    const primary = intraday || daily || max;
    if (!primary) throw new Error('Yahoo chart unavailable');
    const meta = primary.meta;
    const last = num(meta.regularMarketPrice) ?? daily?.points.at(-1)?.close ?? intraday?.points.at(-1)?.close;
    // Daily closes only (no 15-minute window), and every line keeps the same days.
    const ranges = rangesFrom({ intraday, daily, max }, (pts) => evenRange(pts, COMPARE_POINTS));
    const name =
      friendly ||
      (typeof meta.shortName === 'string' && meta.shortName) ||
      (typeof meta.longName === 'string' ? (meta.longName as string) : undefined) ||
      symbol;
    return {
      symbol,
      name,
      currency: typeof meta.currency === 'string' ? meta.currency : undefined,
      last,
      ranges
    };
  } catch {
    // Stooq fallback: a basic quote with ~30 daily closes as `series`.
    const q = await getStooqQuote(resolved, signal);
    return { symbol: q.symbol, name: friendly || q.name, currency: q.currency, last: q.price, series: q.series };
  }
};

/** A trimmed quote for building watchlists/heatmaps where the full enrichment
 * (fundamentals, peers, headlines) would be too slow across many symbols. */
export interface LightQuote {
  symbol: string;
  name?: string;
  price: number;
  change: number;
  changePercent: number;
  currency?: string;
  /** ~20–30 recent closes for a sparkline. */
  spark?: number[];
}

// Fast quote: one intraday window (live tick + meta) + one month of daily closes
// for a spark. Degrades to the Stooq quote if Yahoo is blocked. Never throws on a
// recoverable gap — callers Promise.allSettled across a watchlist.
export const getLightQuote = async (rawSymbol: string, signal?: AbortSignal): Promise<LightQuote> => {
  const trimmed = rawSymbol?.trim();
  if (!trimmed) throw new Error('No ticker symbol was provided.');
  // Map "gold"/"oil"/"the S&P"/"EURUSD" → a real Yahoo symbol, same as get_stock.
  const resolved = resolveMarketSymbol(trimmed);
  const symbol = yahooSymbol(resolved);
  const friendly = FRIENDLY_NAMES[resolved];
  try {
    const [intradayR, monthR] = await Promise.allSettled([
      yfChart(symbol, '1d', '5m', signal),
      yfChart(symbol, '1mo', '1d', signal)
    ]);
    const intraday = intradayR.status === 'fulfilled' ? intradayR.value : undefined;
    const month = monthR.status === 'fulfilled' ? monthR.value : undefined;
    const primary = intraday || month;
    if (!primary) throw new Error('No chart data');
    const meta = primary.meta;
    const price = num(meta.regularMarketPrice) ?? month?.points.at(-1)?.close ?? intraday?.points.at(-1)?.close;
    if (price === undefined) throw new Error('No price');
    const prev = num(meta.chartPreviousClose) ?? num(meta.previousClose) ?? month?.points.at(-2)?.close;
    const change = prev !== undefined ? price - prev : 0;
    const changePercent = prev ? (change / prev) * 100 : 0;
    const name =
      friendly ||
      (typeof meta.shortName === 'string' && meta.shortName) ||
      (typeof meta.longName === 'string' ? (meta.longName as string) : undefined) ||
      symbol;
    const spark = (month?.points ?? intraday?.points ?? []).map((p) => p.close).slice(-30);
    return { symbol, name, price, change, changePercent, currency: typeof meta.currency === 'string' ? meta.currency : undefined, spark: spark.length > 1 ? spark : undefined };
  } catch {
    const q = await getStooqQuote(resolved, signal);
    return {
      symbol: q.symbol,
      name: friendly || q.name,
      price: q.price,
      change: q.change,
      changePercent: q.changePercent,
      currency: q.currency,
      spark: q.series && q.series.length > 1 ? q.series.map((p) => p.close) : undefined
    };
  }
};
