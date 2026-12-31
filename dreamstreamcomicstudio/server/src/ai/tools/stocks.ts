// Market prices: stocks, funds, indices, commodities, coins and currencies, from one place.
//
// Who answers, in order:
//   1. Yahoo Finance (yahoo.ts): the whole market's price and volume, long history, company figures. No key, and nobody
//      promises it: it can refuse this server at any time.
//   2. A source for that kind of asset: Alpaca for US stocks and coins (with a key; one exchange only, so it never goes
//      first), CoinGecko for coins, central bank rates for currencies (fx.ts), FRED for oil, gas and Treasury yields
//      (with a key; the day's published price).
//   3. The last price read today, with its own time on it.
// Every quote carries its source, its time and how late it is (`stamp`). When nothing answers there is no number at
// all: the caller gets a `QuoteUnavailableError` and `quoteUnavailable` turns it into the next real steps.
// A change is only ever measured against yesterday's close; when that is not known there is no change, never a 0.

import type {
  DataStamp,
  MarketState,
  NewsItem,
  NextRoute,
  QuoteAgainst,
  QuoteEvent,
  QuoteResults,
  StockCandle,
  StockPeer,
  StockPoint,
  StockQuoteArtifact,
  StockRange,
  StockStats
} from '../../../../apiTypes.js';
import { exchangePageLink, quotePageLink } from '../../../../shared/officialLinks.js';
import { candleSetsOf, evenRange, roundCandle, thinRange } from '../../../../shared/priceHistory.js';
import { TtlCache, orStopped } from '../../lib/cache.js';
import { alpacaEnabled, getAlpacaPrices, getAlpacaQuote, isAlpacaSymbol } from './alpaca.js';
import { coinQuote, resolveKnownCoin } from './coins.js';
import { resultsDays } from './filings.js';
import { fredEnabled, fredSeries, fredSeriesUrl } from './fred.js';
import { latestRates, rateHistory } from './fx.js';
import { HttpStatusError } from './http.js';
import { fetchNews } from './news.js';
import { dailyRanges, lastDays } from './priceRanges.js';
import { keptStamp, stampAt, stampWhen } from './stamp.js';
import type { ToolExecResult } from './types.js';
import { exchangeDay, isBudgetError, keptYahooChart, num, yahooChart, yahooCompany, yahooQuotes, yahooRelated, type YahooChart, type YahooCompany } from './yahoo.js';

const HOUR = 3_600_000;

// ----------------------------------------------------------------------- symbols -----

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

/** The symbol as Yahoo writes it: upper case, no ".us". */
const yahooSymbol = (raw: string): string => raw.trim().replace(/\.us$/i, '').toUpperCase();

/** What people call a symbol, when its own name is a contract month or a code. */
const nameOf = (symbol: string, meta: Record<string, unknown>): string =>
  FRIENDLY_NAMES[symbol] ||
  (typeof meta.longName === 'string' && meta.longName) ||
  (typeof meta.shortName === 'string' && meta.shortName) ||
  symbol;

// ------------------------------------------------------------------ time and change ---

const SESSION: Record<string, MarketState> = { PRE: 'pre', PREPRE: 'pre', REGULAR: 'open', POST: 'after', POSTPOST: 'closed', CLOSED: 'closed' };

/** Whether the exchange is trading, from its own hours for today. */
const marketStateOf = (meta: Record<string, unknown>, now = Date.now()): MarketState | undefined => {
  if (typeof meta.marketState === 'string' && SESSION[meta.marketState]) return SESSION[meta.marketState];
  const hours = meta.currentTradingPeriod as Record<string, { start?: unknown; end?: unknown } | undefined> | undefined;
  const at = now / 1000;
  const within = (part: string): boolean => {
    const start = num(hours?.[part]?.start);
    const end = num(hours?.[part]?.end);
    return start !== undefined && end !== undefined && at >= start && at < end;
  };
  if (!hours || num(hours.regular?.start) === undefined) return undefined;
  return within('regular') ? 'open' : within('pre') ? 'pre' : within('post') ? 'after' : 'closed';
};

/**
 * Yesterday's close. A chart window reports the close before ITS first bar, so only the one-day window's figure is
 * yesterday's: from five years of days it is the close of five years ago. Without that window it is the last daily close
 * from before the day of the newest price, by the exchange's calendar. Monthly bars cannot say. `newest` is the meta the
 * price came from: kept days were read earlier, and "today" is the price's day, not theirs.
 */
export const previousCloseOf = (w: { intraday?: YahooChart; daily?: YahooChart; month?: YahooChart }, newest?: Record<string, unknown>): number | undefined => {
  const day = w.intraday && (num(w.intraday.meta.chartPreviousClose) ?? num(w.intraday.meta.previousClose));
  if (day) return day;
  const bars = w.daily ?? w.month;
  if (!bars) return undefined;
  const at = num((newest ?? bars.meta).regularMarketTime);
  const today = at !== undefined ? exchangeDay(at, bars.meta.exchangeTimezoneName) : bars.points.at(-1)?.date;
  return today ? bars.points.filter((p) => p.date < today).at(-1)?.close || undefined : undefined;
};

const moveFrom = (price: number, previous: number | undefined): { change?: number; changePercent?: number } =>
  previous ? { change: price - previous, changePercent: ((price - previous) / previous) * 100 } : {};

/** A window read longer ago than this only gives history: its price is an old one, whatever the market did since. */
const PRICE_FRESH_MS = 2 * 60_000;
/**
 * The newest price among the windows read just now, with its time. Long windows are kept for hours, and the price in them
 * with them: when only those are at hand Yahoo has not answered, and the next source is asked.
 */
const justRead = (c: YahooChart | undefined): c is YahooChart => c !== undefined && Date.now() - c.readAt <= PRICE_FRESH_MS;
const newestMeta = (charts: (YahooChart | undefined)[]): Record<string, unknown> | undefined =>
  charts
    .filter(justRead)
    .sort((a, b) => (num(b.meta.regularMarketTime) ?? 0) - (num(a.meta.regularMarketTime) ?? 0))[0]?.meta;
/** For an answer that has bars and no price of its own. */
const lastCloseOf = (charts: (YahooChart | undefined)[]): number | undefined => charts.filter(justRead).flatMap((c) => c.points.at(-1)?.close ?? [])[0];

const yahooStamp = (symbol: string, meta: Record<string, unknown>, lastDay?: string): { stamp: DataStamp; asOf?: string; marketState?: MarketState } => {
  const at = num(meta.regularMarketTime);
  const market = marketStateOf(meta);
  return {
    stamp: stampAt({
      source: 'Yahoo Finance',
      url: quotePageLink(symbol)?.url,
      at: at !== undefined ? new Date(at * 1000).toISOString() : lastDay?.slice(0, 10),
      market
    }),
    asOf: at !== undefined ? exchangeDay(at, meta.exchangeTimezoneName) : lastDay?.slice(0, 10),
    marketState: market
  };
};

/** Today's price on the end of kept days. */
const pointsWith = (points: StockPoint[], price: number, day: string | undefined): StockPoint[] => {
  const last = points.at(-1);
  if (!last || !day || last.date > day) return points;
  return [...(last.date === day ? points.slice(0, -1) : points), { date: day, close: price }];
};
const candlesWith = (candles: StockCandle[], meta: Record<string, unknown>, price: number, day: string | undefined): StockCandle[] => {
  const last = candles.at(-1);
  if (!last || !day || last.date > day) return candles;
  if (last.date === day) return [...candles.slice(0, -1), { ...last, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price }];
  const high = num(meta.regularMarketDayHigh);
  const low = num(meta.regularMarketDayLow);
  const open = num(meta.regularMarketOpen);
  return high === undefined || low === undefined || open === undefined ? candles : [...candles, { date: day, open, high, low, close: price }];
};

// ------------------------------------------------------------------------- history -----

const sliceTail = (pts: StockPoint[], n: number): StockPoint[] => (pts.length > n ? pts.slice(-n) : pts);

/** Points per range on a quote, and on each line of a comparison (which draws 120). */
export const QUOTE_POINTS = 160;
const COMPARE_POINTS = 120;

type RangePoints = Partial<Record<StockRange, StockPoint[]>>;

/** The ranges of one symbol, from whichever windows came back. */
const rangesFrom = (
  windows: { intraday?: StockPoint[]; week?: StockPoint[]; daily?: StockPoint[]; max?: StockPoint[] },
  thin: (pts: StockPoint[]) => StockPoint[]
): RangePoints | undefined => {
  const { intraday, week, daily = [], max } = windows;
  const ranges: RangePoints = {};
  const put = (range: StockRange, pts: StockPoint[] | undefined) => {
    if (pts && pts.length > 1) ranges[range] = thin(pts);
  };
  put('1D', intraday);
  // By the calendar, never by a number of points: a coin trades every day and a share does not, and a comparison of the
  // two must cover the same stretch of time. Five sessions of a share are a week.
  put('5D', week && week.length > 5 ? week : lastDays(daily, 7));
  put('1M', lastDays(daily, '1M'));
  put('6M', lastDays(daily, '6M'));
  put('1Y', lastDays(daily, '1Y'));
  put('5Y', daily);
  put('MAX', max);
  return Object.keys(ranges).length ? ranges : undefined;
};

const valueOf = <T>(r: PromiseSettledResult<T>): T | undefined => (r.status === 'fulfilled' ? r.value : undefined);

/** Yahoo answered and has no such symbol, as opposed to not answering. */
class UnknownSymbolError extends Error {}
const yahooFailure = (results: PromiseSettledResult<unknown>[]): Error => {
  const reasons = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as Error] : []));
  const notFound = reasons.length > 0 && reasons.every((e) => e instanceof HttpStatusError && e.status === 404);
  return notFound ? new UnknownSymbolError('Yahoo has no such symbol') : (reasons[0] ?? new Error('Yahoo sent no price'));
};

/** The answer, or undefined when it takes longer than there is time for. */
const within = async <T>(work: Promise<T>, until: number): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work.catch(() => undefined),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), Math.max(0, until - Date.now()));
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
};

/** Related companies, each with its price today. */
const relatedPeers = async (symbol: string, until: number): Promise<StockPeer[] | undefined> => {
  const symbols = await yahooRelated(symbol, until);
  const peers = await Promise.allSettled(
    symbols.map(async (sym): Promise<StockPeer> => {
      const intraday = await yahooChart(sym, '1d', '2m', until);
      const { meta } = intraday;
      const price = num(meta.regularMarketPrice);
      return {
        symbol: sym,
        name: nameOf(sym, meta),
        price,
        changePercent: price === undefined ? undefined : moveFrom(price, previousCloseOf({ intraday })).changePercent,
        currency: typeof meta.currency === 'string' ? meta.currency : undefined
      };
    })
  );
  const out = peers.flatMap((p) => (p.status === 'fulfilled' && p.value.price !== undefined ? [p.value] : []));
  return out.length ? out : undefined;
};

const headlinesFor = async (name: string, until: number): Promise<NewsItem[] | undefined> => {
  const news = await fetchNews({ query: `${name} stock` }, AbortSignal.timeout(Math.max(1, until - Date.now())), 3);
  return news.items.length ? news.items : undefined;
};

// ------------------------------------------------------------ what a move is measured against ---

/** The broad index of the exchange, by the ending of the symbol. */
const INDEX_OF: Record<string, [symbol: string, name: string]> = {
  L: ['^FTSE', 'FTSE 100'], DE: ['^GDAXI', 'DAX'], F: ['^GDAXI', 'DAX'], PA: ['^FCHI', 'CAC 40'], AS: ['^AEX', 'AEX'], BR: ['^BFX', 'BEL 20'], MI: ['FTSEMIB.MI', 'FTSE MIB'],
  MC: ['^IBEX', 'IBEX 35'], SW: ['^SSMI', 'SMI'], ST: ['^OMX', 'OMX Stockholm 30'], T: ['^N225', 'Nikkei 225'], HK: ['^HSI', 'Hang Seng'], TO: ['^GSPTSE', 'S&P/TSX'], V: ['^GSPTSE', 'S&P/TSX'],
  AX: ['^AXJO', 'S&P/ASX 200'], NS: ['^NSEI', 'Nifty 50'], BO: ['^BSESN', 'Sensex'], KS: ['^KS11', 'KOSPI'], SS: ['000001.SS', 'Shanghai Composite'], SA: ['^BVSP', 'Bovespa']
};
const US_INDEX: [string, string] = ['^GSPC', 'S&P 500'];
/** US indices people set beside the S&P 500. A volatility index or a bond yield has no market to beat. */
const US_BESIDE = new Set(['^IXIC', '^NDX', '^DJI', '^RUT']);

/** What a symbol is measured against. Nothing for a commodity, a currency, a yield, or the index itself. Pure. */
export const marketFor = (symbol: string): { symbol: string; name: string } | null => {
  const pair = (p: [string, string] | undefined) => (p && p[0] !== symbol ? { symbol: p[0], name: p[1] } : null);
  if (/^[A-Z0-9]{2,10}-USD$/.test(symbol)) return symbol === 'BTC-USD' ? null : { symbol: 'BTC-USD', name: 'Bitcoin' };
  if (symbol.startsWith('^')) return US_BESIDE.has(symbol) ? pair(US_INDEX) : null;
  if (/[=]/.test(symbol) || symbol === 'DX-Y.NYB') return null;
  const ending = /\.([A-Z]{1,2})$/.exec(symbol)?.[1];
  // "BRK.B" and "BRK-B" are share classes, not exchanges.
  if (ending && ending !== 'A' && ending !== 'B') return pair(INDEX_OF[ending]);
  return pair(US_INDEX);
};

/** The fund that holds a US sector, by the name Yahoo gives the sector. */
const SECTOR_FUND: Record<string, [symbol: string, name: string]> = {
  Technology: ['XLK', 'US technology shares'], 'Financial Services': ['XLF', 'US financial shares'], Healthcare: ['XLV', 'US health care shares'], Energy: ['XLE', 'US energy shares'],
  'Consumer Cyclical': ['XLY', 'US consumer shares'], 'Consumer Defensive': ['XLP', 'US household goods shares'], Industrials: ['XLI', 'US industrial shares'], 'Basic Materials': ['XLB', 'US materials shares'],
  Utilities: ['XLU', 'US utility shares'], 'Real Estate': ['XLRE', 'US property shares'], 'Communication Services': ['XLC', 'US communication shares']
};

/** Points of the market's line on a quote: a quiet line behind the price, on every quote kept in a chat. */
const AGAINST_POINTS = 32;
const MOVE_RANGES: StockRange[] = ['5D', '1M', '6M', '1Y', '5Y', 'MAX'];
/** How far something moved over each range, cut by the same calendar as a quote's own ranges, and its line when asked. */
const readAgainst = async (of: { symbol: string; name: string; kind: QuoteAgainst['kind'] }, until: number, withLine: boolean): Promise<QuoteAgainst | undefined> => {
  const windows = await Promise.allSettled([
    yahooChart(of.symbol, '1d', '2m', until),
    yahooChart(of.symbol, '5y', '1d', until),
    ...(withLine ? [yahooChart(of.symbol, '5d', '15m', until), yahooChart(of.symbol, 'max', '1mo', until)] : [])
  ]);
  const [intraday, daily, week, max] = windows.map(valueOf);
  const meta = newestMeta([intraday, daily, week, max]);
  const price = num(meta?.regularMarketPrice);
  if (!meta || price === undefined) return undefined;
  const at = num(meta.regularMarketTime);
  const day = at !== undefined ? exchangeDay(at, meta.exchangeTimezoneName) : undefined;
  const ranges = rangesFrom(
    { intraday: intraday?.points, week: week?.points, daily: daily && pointsWith(daily.points, price, day), max: max && pointsWith(max.points, price, day) },
    (pts) => pts
  );
  const { changePercent } = moveFrom(price, previousCloseOf({ intraday, daily }, meta));
  const moves: QuoteAgainst['moves'] = changePercent !== undefined ? { '1D': Number(changePercent.toFixed(2)) } : {};
  for (const range of MOVE_RANGES) {
    // Without the five-day window the first of these days is not the one the quote starts on.
    if (range === '5D' && !week) continue;
    const first = ranges?.[range]?.[0]?.close;
    if (first) moves[range] = Number(((price / first - 1) * 100).toFixed(2));
  }
  if (!Object.keys(moves).length) return undefined;
  return {
    ...of,
    ...(changePercent !== undefined ? { changePercent } : {}),
    moves,
    ...(withLine && ranges ? { ranges: Object.fromEntries(Object.entries(ranges).map(([r, pts]) => [r, evenRange(pts, AGAINST_POINTS)])) } : {})
  };
};
/** The sector a US company belongs to, by the fund that holds it. */
const sectorFor = (symbol: string, company: YahooCompany | undefined): { symbol: string; name: string } | null => {
  const fund = !/[.^=]/.test(symbol) && company?.sector ? SECTOR_FUND[company.sector] : undefined;
  return fund && fund[0] !== symbol ? { symbol: fund[0], name: fund[1] } : null;
};

/** Dividends, splits and results inside the last five years, oldest first. */
const eventsOf = (daily: YahooChart | undefined, results: { date: string; url: string }[] | undefined): QuoteEvent[] | undefined => {
  const from = daily?.points[0]?.date;
  const told = (results ?? []).filter((r) => from !== undefined && r.date >= from).map((r): QuoteEvent => ({ date: r.date, kind: 'results', url: r.url }));
  const paid = (daily?.events ?? []).slice(-60);
  const all = [...paid, ...told].sort((a, b) => a.date.localeCompare(b.date));
  return all.length ? all : undefined;
};

/** The price windows get this long; what surrounds the price gets what is left before the tool's own limit. */
const PRICE_MS = 9_000;
const EXTRAS_MS = 4_500;

/** The full quote from Yahoo. Throws when no window gave a price. */
const fromYahoo = async (symbol: string): Promise<StockQuoteArtifact> => {
  const until = Date.now() + PRICE_MS;
  // The day with its newest price, 15-minute bars for five days, five years of days, and months for the long view.
  const windows = await Promise.allSettled([
    yahooChart(symbol, '1d', '2m', until),
    yahooChart(symbol, '5d', '15m', until),
    yahooChart(symbol, '5y', '1d', until),
    yahooChart(symbol, 'max', '1mo', until)
  ]);
  const [intraday, week, daily, max] = windows.map(valueOf);
  const meta = newestMeta([intraday, daily, week, max]);
  if (!meta) throw yahooFailure(windows);
  const price = num(meta.regularMarketPrice) ?? lastCloseOf([daily]);
  if (price === undefined) throw new Error('Yahoo sent no price');

  const previousClose = previousCloseOf({ intraday, daily }, meta);
  const { stamp, asOf, marketState } = yahooStamp(symbol, meta, daily?.points.at(-1)?.date);
  const day = num(meta.regularMarketTime) !== undefined ? asOf : undefined;
  const days = daily && pointsWith(daily.points, price, day);
  const sessions = daily && candlesWith(daily.candles, meta, price, day);
  const name = nameOf(symbol, meta);

  // The price is in hand: figures, related companies and headlines never hold it up for long.
  const extras = Date.now() + EXTRAS_MS;
  const share = /^[A-Z]{1,5}(?:[.-][A-Z])?$/.test(symbol);
  const market = marketFor(symbol);
  const known = yahooCompany(symbol, extras).catch(() => undefined);
  const [company, related, headlines, theMarket, theSector, told] = await Promise.all([
    within(known, extras),
    within(relatedPeers(symbol, extras), extras),
    within(headlinesFor(name, extras), extras),
    market ? within(readAgainst({ ...market, kind: 'market' }, extras, true), extras) : undefined,
    within(known.then((c) => { const fund = sectorFor(symbol, c); return fund ? readAgainst({ ...fund, kind: 'sector' }, extras, false) : undefined; }), extras),
    share ? within(resultsDays(symbol), extras) : undefined
  ]);
  const facts = company?.stats;
  const against = [theMarket, theSector].filter((a): a is QuoteAgainst => a !== undefined);
  const events = eventsOf(daily, told);
  const results: QuoteResults | undefined =
    company?.quarters || company?.next
      ? {
          quarters: company.quarters ?? [],
          ...(company.next ? { next: company.next } : {}),
          source: { source: 'Yahoo Finance', url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/analysis/` }
        }
      : undefined;
  const stats: StockStats = {
    ...facts,
    week52High: num(meta.fiftyTwoWeekHigh) ?? facts?.week52High,
    week52Low: num(meta.fiftyTwoWeekLow) ?? facts?.week52Low
  };

  return {
    symbol,
    name,
    price,
    ...moveFrom(price, previousClose),
    stamp,
    open: num(meta.regularMarketOpen) ?? intraday?.candles[0]?.open ?? daily?.candles.at(-1)?.open,
    high: num(meta.regularMarketDayHigh),
    low: num(meta.regularMarketDayLow),
    volume: num(meta.regularMarketVolume),
    previousClose,
    asOf,
    currency: typeof meta.currency === 'string' ? meta.currency : undefined,
    exchange:
      (typeof meta.fullExchangeName === 'string' && meta.fullExchangeName) ||
      (typeof meta.exchangeName === 'string' ? meta.exchangeName : undefined),
    marketState,
    series: days?.length ? evenRange(sliceTail(days, 30), 30) : intraday && thinRange(intraday.points, QUOTE_POINTS),
    ranges: rangesFrom({ intraday: intraday?.points, week: week?.points, daily: days, max: max && pointsWith(max.points, price, day) }, (pts) => thinRange(pts, QUOTE_POINTS)),
    candles: sessions && sessions.length > 1 ? sessions.slice(-60).map(roundCandle) : undefined,
    candleSets: sessions && candleSetsOf(sessions),
    stats: Object.values(stats).some((v) => v !== undefined) ? stats : undefined,
    headlines,
    related,
    ...(against.length ? { against } : {}),
    ...(events ? { events } : {}),
    ...(results ? { results } : {}),
    ...(company?.sector ? { sector: company.sector } : {}),
    ...(company?.industry ? { industry: company.industry } : {})
  };
};

// ------------------------------------------------------------------------- backups -----

/** "EURUSD=X" and "JPY=X" (dollars into yen) as a pair of currencies. */
export const currencyPair = (symbol: string): { base: string; quote: string } | null => {
  const m = /^([A-Z]{3})?([A-Z]{3})=X$/.exec(symbol);
  return m && m[1] !== m[2] ? { base: m[1] ?? 'USD', quote: m[2] } : null;
};

/** A currency pair from the published reference rates: one rate a day, and its day is on it. */
const fromReferenceRates = async (symbol: string, pair: { base: string; quote: string }): Promise<StockQuoteArtifact> => {
  const start = new Date(Date.now() - 366 * 86_400_000).toISOString().slice(0, 10);
  const [latest, history] = await Promise.all([
    latestRates(pair.base, [pair.quote]),
    rateHistory(pair.base, pair.quote, start).catch(() => [])
  ]);
  const price = latest.rates[pair.quote];
  const date = latest.dates[pair.quote];
  if (price === undefined) throw new Error(`no published rate for ${pair.base}/${pair.quote}`);
  const source = latest.sources[pair.quote];
  const daily = [...history.filter((p) => p.date < date).map((p) => ({ date: p.date, close: p.rate })), { date, close: price }];
  const previousClose = daily.at(-2)?.close;
  const stamp = stampAt({ source: source.title.replace(/ \(.*\)$/, ''), url: source.url, at: date, note: 'Reference rate, not a market price' });
  return {
    symbol,
    name: `${pair.base} to ${pair.quote}`,
    price,
    ...moveFrom(price, previousClose),
    previousClose,
    asOf: date,
    currency: pair.quote,
    stamp: latest.kept.includes(pair.quote) ? keptStamp(stamp) : stamp,
    ...dailyRanges(daily)
  };
};

/** Published by US agencies once a working day: the spot price of a fuel, the yield of a Treasury. */
const DAILY_SERIES: Record<string, { id: string; name: string; note: string; currency?: string }> = {
  'CL=F': { id: 'DCOILWTICO', name: 'WTI crude oil', note: 'Spot price, not the futures price', currency: 'USD' },
  'BZ=F': { id: 'DCOILBRENTEU', name: 'Brent crude oil', note: 'Spot price, not the futures price', currency: 'USD' },
  'NG=F': { id: 'DHHNGSP', name: 'Natural gas (Henry Hub)', note: 'Spot price, not the futures price', currency: 'USD' },
  '^TNX': { id: 'DGS10', name: 'US 10-year Treasury yield', note: 'Yield in percent' },
  '^TYX': { id: 'DGS30', name: 'US 30-year Treasury yield', note: 'Yield in percent' },
  '^FVX': { id: 'DGS5', name: 'US 5-year Treasury yield', note: 'Yield in percent' }
};
const fromDailySeries = async (symbol: string): Promise<StockQuoteArtifact> => {
  const spec = DAILY_SERIES[symbol];
  const daily = (await fredSeries(spec.id, { limit: 262, timeoutMs: 4_000 })).map((o) => ({ date: o.date, close: o.value })).reverse();
  const last = daily.at(-1);
  if (!last) throw new Error('FRED has no recent price');
  const previousClose = daily.at(-2)?.close;
  return {
    symbol,
    name: spec.name,
    price: last.close,
    ...moveFrom(last.close, previousClose),
    previousClose,
    asOf: last.date,
    currency: spec.currency,
    stamp: stampAt({ source: 'FRED', url: fredSeriesUrl(spec.id), at: last.date, note: spec.note }),
    ...dailyRanges(daily)
  };
};

/** The coin behind a dollar pair ("BTC-USD"), when it is one of the big ones. */
const coinOf = (symbol: string) => (/^[A-Z]{2,5}-USD$/.test(symbol) ? resolveKnownCoin(symbol.slice(0, -4)) : null);

/** The source to ask when Yahoo does not answer, by what kind of thing the symbol is. */
const backupFor = (symbol: string): { name: string; read: () => Promise<StockQuoteArtifact> } | null => {
  const coin = coinOf(symbol);
  if (coin) return { name: 'Coin prices', read: async () => ({ ...(await coinQuote(coin, 'usd', { yahoo: false })), symbol }) };
  const pair = currencyPair(symbol);
  if (pair) return { name: 'Reference rates', read: () => fromReferenceRates(symbol, pair) };
  if (DAILY_SERIES[symbol] && fredEnabled()) return { name: 'FRED', read: () => fromDailySeries(symbol) };
  if (alpacaEnabled() && isAlpacaSymbol(symbol)) return { name: 'Alpaca', read: () => getAlpacaQuote(symbol) };
  return null;
};

// ---------------------------------------------------------------- the last price read ---

/** What a quote keeps when it stands in later: the price and a small chart, not five years of candles. */
const slim = (q: StockQuoteArtifact): StockQuoteArtifact => {
  const { candles: _c, candleSets: _s, headlines: _h, related: _r, ranges: _g, against: _a, ...rest } = q;
  return rest;
};
const lastRead = new TtlCache<StockQuoteArtifact>(24 * HOUR, 300);
const standIn = (symbol: string): StockQuoteArtifact | undefined => {
  const kept = lastRead.get(symbol);
  return kept?.stamp && { ...kept, marketState: undefined, stamp: keptStamp(kept.stamp) };
};

export class QuoteUnavailableError extends Error {
  /** `unknown`: a source answered that this symbol does not exist. */
  constructor(readonly symbol: string, readonly unknown: boolean, readonly reasons: string[]) {
    super(unknown ? `No market lists "${symbol}"` : `No source has a price for ${symbol} right now`);
    this.name = 'QuoteUnavailableError';
  }
}

/** Yahoo, then the backup, then the last price read. */
const chain = async (symbol: string, yahoo: () => Promise<StockQuoteArtifact>): Promise<StockQuoteArtifact> => {
  const reasons: string[] = [];
  let unknown = false;
  try {
    const quote = await yahoo();
    lastRead.set(symbol, slim(quote));
    return quote;
  } catch (err) {
    unknown = err instanceof UnknownSymbolError;
    reasons.push(`Yahoo: ${(err as Error)?.message || 'failed'}`);
  }
  const backup = unknown ? null : backupFor(symbol);
  if (backup) {
    try {
      const quote = await backup.read();
      // A figure read an hour ago from the whole market beats nothing, but a backup that answers now beats both.
      if (quote.stamp?.timing !== 'kept') lastRead.set(symbol, slim(quote));
      return quote;
    } catch (err) {
      reasons.push(`${backup.name}: ${(err as Error)?.message || 'failed'}`);
    }
  }
  // Which source refused, and how, is for the server log: people read what to do next.
  console.warn(`[quotes] no price for ${symbol}: ${reasons.join(' | ')}`);
  const kept = standIn(symbol);
  if (kept) return kept;
  throw new QuoteUnavailableError(symbol, unknown, reasons);
};

// -------------------------------------------------------------------------- readers -----

const NO_SYMBOL = 'No ticker symbol was provided.';
/** The symbol a person's words stand for: "gold", "the S&P", "aapl". */
export const marketSymbol = (raw: string): string => {
  const trimmed = raw?.trim();
  if (!trimmed) throw new Error(NO_SYMBOL);
  return yahooSymbol(resolveMarketSymbol(trimmed));
};

// A price read within the minute is as good as a new one, and every caller of the same symbol shares one read.
const quoteCache = new TtlCache<StockQuoteArtifact>(60_000, 300);

/** One market quote with its history, figures, related companies and headlines. */
export const getStockQuote = async (rawSymbol: string, signal?: AbortSignal): Promise<StockQuoteArtifact> => {
  const symbol = marketSymbol(rawSymbol);
  return orStopped(quoteCache.getOrSet(symbol, () => chain(symbol, () => fromYahoo(symbol))), signal);
};

/** Price history per range for ONE symbol, WITHOUT the heavy enrichment (peers,
 * headlines, fundamentals) — for multi-symbol comparisons that only need the lines. */
export interface StockRangeQuote {
  symbol: string;
  name?: string;
  currency?: string;
  last?: number;
  stamp?: DataStamp;
  ranges?: Partial<Record<StockRange, StockPoint[]>>;
  /** ~30 closes when there are no ranges. */
  series?: StockPoint[];
}

const rangesCache = new TtlCache<StockRangeQuote>(60_000, 300);

/** Bucketed price history for one asset, cheap enough to fan out across a comparison.
 * Same range windows as get_stock, but skips peers/news/fundamentals. */
export const getStockRanges = async (rawSymbol: string, signal?: AbortSignal): Promise<StockRangeQuote> => {
  const symbol = marketSymbol(rawSymbol);
  return orStopped(rangesCache.getOrSet(symbol, () => readRanges(symbol)), signal);
};

const readRanges = async (symbol: string): Promise<StockRangeQuote> => {
  const quote = await chain(symbol, async () => {
    const until = Date.now() + PRICE_MS;
    const windows = await Promise.allSettled([
      yahooChart(symbol, '1d', '2m', until),
      yahooChart(symbol, '5y', '1d', until),
      yahooChart(symbol, 'max', '1mo', until)
    ]);
    const [intraday, daily, max] = windows.map(valueOf);
    const meta = newestMeta([intraday, daily, max]);
    if (!meta) throw yahooFailure(windows);
    const price = num(meta.regularMarketPrice) ?? lastCloseOf([daily, intraday]);
    if (price === undefined) throw new Error('Yahoo sent no price');
    const { stamp, asOf } = yahooStamp(symbol, meta, daily?.points.at(-1)?.date);
    const day = num(meta.regularMarketTime) !== undefined ? asOf : undefined;
    const days = daily && pointsWith(daily.points, price, day);
    return {
      symbol,
      name: nameOf(symbol, meta),
      currency: typeof meta.currency === 'string' ? meta.currency : undefined,
      price,
      ...moveFrom(price, previousCloseOf({ intraday, daily }, meta)),
      asOf,
      stamp,
      series: days?.length ? evenRange(sliceTail(days, 30), 30) : undefined,
      // Daily closes only (no 15-minute window), and every line keeps the same days.
      ranges: rangesFrom({ intraday: intraday?.points, daily: days, max: max && pointsWith(max.points, price, day) }, (pts) => evenRange(pts, COMPARE_POINTS))
    };
  });
  return {
    symbol: quote.symbol,
    name: quote.name,
    currency: quote.currency,
    last: quote.price,
    stamp: quote.stamp,
    ranges: quote.ranges,
    series: quote.ranges ? undefined : quote.series
  };
};

/** A trimmed quote for building watchlists/heatmaps where the full enrichment
 * (fundamentals, peers, headlines) would be too slow across many symbols. */
export interface LightQuote {
  symbol: string;
  name?: string;
  price: number;
  /** Since the previous close. Absent when that is not known. */
  change?: number;
  changePercent?: number;
  currency?: string;
  /** Recent closes for a sparkline. */
  spark?: number[];
  /** The day of each point in `spark`. */
  sparkDates?: string[];
  /** The period `spark` covers, for people. */
  sparkRange?: string;
  stamp?: DataStamp;
}

const LIGHT_MS = 6_000;

const lightFromYahoo = async (symbol: string): Promise<StockQuoteArtifact> => {
  const until = Date.now() + LIGHT_MS;
  // A quote card may already have read five years of days: a month of them needs no second read.
  const kept = keptYahooChart(symbol, '5y', '1d');
  const windows = await Promise.allSettled([
    yahooChart(symbol, '1d', '2m', until),
    kept ? Promise.resolve(kept) : yahooChart(symbol, '1mo', '1d', until)
  ]);
  const [intraday, month] = windows.map(valueOf);
  const meta = newestMeta([intraday, month]);
  if (!meta) throw yahooFailure(windows);
  const price = num(meta.regularMarketPrice) ?? lastCloseOf([month, intraday]);
  if (price === undefined) throw new Error('Yahoo sent no price');
  const { stamp, asOf } = yahooStamp(symbol, meta, month?.points.at(-1)?.date);
  const days = month && pointsWith(month.points, price, num(meta.regularMarketTime) !== undefined ? asOf : undefined);
  return {
    symbol,
    name: nameOf(symbol, meta),
    price,
    ...moveFrom(price, previousCloseOf({ intraday, month }, meta)),
    asOf,
    currency: typeof meta.currency === 'string' ? meta.currency : undefined,
    stamp,
    series: days && lastDays(days, '1M'),
    ranges: intraday && !days ? { '1D': intraday.points } : undefined
  };
};

const lightOf = (q: StockQuoteArtifact): LightQuote => {
  const month = (q.ranges?.['1M'] ?? q.series ?? []).slice(-31);
  const line = month.length > 1 ? month : (q.ranges?.['1D'] ?? []).slice(-160);
  return {
    symbol: q.symbol,
    name: q.name,
    price: q.price,
    ...(q.change !== undefined ? { change: q.change, changePercent: q.changePercent } : {}),
    currency: q.currency,
    stamp: q.stamp,
    ...(line.length > 1 ? { spark: line.map((p) => p.close), ...(month.length > 1 ? { sparkDates: line.map((p) => p.date) } : {}), sparkRange: month.length > 1 ? 'past month' : 'today' } : {})
  };
};

/** One quick quote: the price, the change and a small chart. */
export const getLightQuote = async (rawSymbol: string, signal?: AbortSignal): Promise<LightQuote> => {
  const symbol = marketSymbol(rawSymbol);
  return orStopped(chain(symbol, () => lightFromYahoo(symbol)).then(lightOf), signal);
};

/**
 * Quick quotes for a list, in the order asked, and the names no source had a price for. US stocks Yahoo refuses are asked
 * for together, in one call.
 */
export const getLightQuotes = async (rawSymbols: string[], signal?: AbortSignal): Promise<{ quotes: LightQuote[]; missing: string[] }> => {
  const asked = [...new Map(rawSymbols.filter((s) => s?.trim()).map((s) => [marketSymbol(s), s.trim()])).entries()];
  const found = new Map<string, LightQuote>();
  const refused: string[] = [];
  const work = async () => {
    await Promise.all(
      asked.map(async ([symbol]) => {
        const together = alpacaEnabled() && isAlpacaSymbol(symbol);
        try {
          if (!together) {
            found.set(symbol, lightOf(await chain(symbol, () => lightFromYahoo(symbol))));
            return;
          }
          const quote = await lightFromYahoo(symbol);
          lastRead.set(symbol, quote);
          found.set(symbol, lightOf(quote));
        } catch (err) {
          if (together && !(err instanceof UnknownSymbolError)) refused.push(symbol);
        }
      })
    );
    if (!refused.length) return;
    const prices = await getAlpacaPrices(refused).catch((err: unknown) => {
      console.warn(`[quotes] no price for ${refused.join(', ')}: ${(err as Error)?.message || 'failed'}`);
      return new Map() as Awaited<ReturnType<typeof getAlpacaPrices>>;
    });
    for (const symbol of refused) {
      const price = prices.get(symbol);
      const kept = standIn(symbol);
      if (price) {
        const { previousClose: _p, ...rest } = price;
        found.set(symbol, { symbol, name: kept?.name, currency: 'USD', ...rest, ...(kept ? { spark: lightOf(kept).spark, sparkRange: lightOf(kept).sparkRange } : {}) });
      } else if (kept) found.set(symbol, lightOf(kept));
    }
  };
  await orStopped(work(), signal);
  return {
    quotes: asked.flatMap(([symbol]) => found.get(symbol) ?? []),
    missing: asked.flatMap(([symbol, typed]) => (found.has(symbol) ? [] : [typed]))
  };
};

/** A year of daily closes and what the share paid, for adding holdings up. Undefined when nobody has the days. */
export const getYear = async (rawSymbol: string, signal?: AbortSignal): Promise<{ points: StockPoint[]; events?: QuoteEvent[] } | undefined> => {
  const symbol = marketSymbol(rawSymbol);
  const daily = await orStopped(yahooChart(symbol, '5y', '1d', Date.now() + LIGHT_MS).catch(() => undefined), signal);
  const points = daily && lastDays(daily.points, '1Y');
  return points && points.length > 1 ? { points, ...(daily.events ? { events: daily.events } : {}) } : undefined;
};

/** A name on a market map: how far it moved today and what the whole company is worth. */
export interface MapQuote {
  symbol: string;
  name?: string;
  price: number;
  changePercent?: number;
  marketCap?: number;
  currency?: string;
  stamp?: DataStamp;
}
/** Up to this many names come from the backup: it is asked name by name. */
const MAP_BACKUP = 16;
/** Many names in one call, with their market values. When that call is refused, the first few come one by one, without. */
export const getMapQuotes = async (rawSymbols: string[], signal?: AbortSignal): Promise<{ quotes: MapQuote[]; missing: string[] }> => {
  const asked = [...new Map(rawSymbols.filter((s) => s?.trim()).map((s) => [marketSymbol(s), s.trim()])).entries()];
  const rows = await orStopped(yahooQuotes(asked.map(([s]) => s), Date.now() + LIGHT_MS).catch(() => []), signal);
  const quotes = rows.map((r): MapQuote => {
    const stamp = yahooStamp(r.symbol, r.meta).stamp;
    return { symbol: r.symbol, name: FRIENDLY_NAMES[r.symbol] ?? r.name, price: r.price, ...(r.changePercent !== undefined ? { changePercent: r.changePercent } : {}), ...(r.marketCap ? { marketCap: r.marketCap } : {}), currency: r.currency, stamp };
  });
  if (!quotes.length) {
    const light = await getLightQuotes(asked.slice(0, MAP_BACKUP).map(([s]) => s), signal);
    return { quotes: light.quotes.map(({ symbol, name, price, changePercent, currency, stamp }) => ({ symbol, name, price, changePercent, currency, stamp })), missing: [...light.missing, ...asked.slice(MAP_BACKUP).map(([, typed]) => typed)] };
  }
  const found = new Map(quotes.map((q) => [q.symbol, q]));
  return { quotes: asked.flatMap(([s]) => found.get(s) ?? []), missing: asked.flatMap(([s, typed]) => (found.has(s) ? [] : [typed])) };
};

// ---------------------------------------------------------- when there is no number ---

/** The next real steps for a symbol nobody has a price for: read again, or its own page. */
const routesFor = (tool: string, args: Record<string, unknown>, symbol: string): NextRoute[] => {
  const pages = [quotePageLink(symbol), exchangePageLink(symbol)].flatMap((l) => (l ? [{ kind: 'open_link' as const, ...l }] : []));
  return [
    { kind: 'retry_tool', tool, args, label: 'Try again now', hint: 'Reads the price again, here.' },
    ...pages,
    { kind: 'monitor', tool, args, label: 'Keep a live card here', hint: 'It fills in when a source answers, and reads again when you come back.' }
  ];
};

/**
 * What a tool answers when no source had a price: no figure anywhere, the reason in plain words, and where to go. `asked`
 * is what the person or the model wrote.
 */
export const quoteUnavailable = (asked: string, err: unknown, call: { tool: string; args: Record<string, unknown> } = { tool: 'get_stock', args: { symbol: asked } }): ToolExecResult => {
  const symbol = err instanceof QuoteUnavailableError ? err.symbol : yahooSymbol(resolveMarketSymbol(asked));
  if (err instanceof QuoteUnavailableError && err.unknown) {
    return {
      content: `No market lists "${asked}" under that symbol. No card was shown. Say so in one line and ask for the company's name or the right symbol; if you know which company is meant, call the tool again with its symbol. Do NOT invent a price.`,
      failure: 'empty',
      routes: [{ kind: 'compose', label: 'Try another symbol', hint: 'Type the company or its symbol.', text: 'What is the price of ' }],
      notice: { level: 'warn', message: `No market lists "${asked}".`, fix: 'Check the symbol, or ask for the company by name.' }
    };
  }
  const busy = isBudgetError(err);
  return {
    content: `No source has a price for "${asked}" right now${busy ? ' (too many price checks this minute)' : ''}. No card was shown. Say that in one line, then help with what does not need today's price. Buttons to try again and to open its quote page are shown. Do NOT invent a price and do NOT give one from memory, not even as a rough idea.`,
    failure: 'provider',
    routes: routesFor(call.tool, call.args, symbol),
    notice: { level: 'warn', message: `No live price for ${symbol} right now.`, fix: 'Try again in a minute.' }
  };
};

/** "AAPL from 2026-12-30 14:05 UTC": the line a tool adds for prices that are not from just now. */
export const staleLine = (quotes: Pick<LightQuote, 'symbol' | 'stamp'>[]): string => {
  const old = quotes.filter((q) => q.stamp?.timing === 'kept');
  return old.length ? `No source answered for ${old.map((q) => `${q.symbol} (last read ${stampWhen(q.stamp?.at) || 'earlier'})`).join(', ')}: say those prices may have moved.` : '';
};

/** Test helper. */
export const __resetQuotes = (): void => {
  quoteCache.clear();
  rangesCache.clear();
  lastRead.clear();
};
