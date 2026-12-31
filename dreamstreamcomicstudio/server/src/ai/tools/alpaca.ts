// Prices from Alpaca Market Data (free Basic plan, about 200 calls a minute): the first backup for US stocks and
// coins when the consolidated source does not answer (stocks.ts). It has a key, so it needs ALPACA_API_KEY_ID and
// ALPACA_API_SECRET_KEY; check the display rights in the data agreement before relying on it for compliance.
// The free feed sees one exchange (IEX): the price is real, its volume and day range are a small part of the market,
// and every answer says so. Indices, futures, currencies and listings outside the US are not covered.

import { candleSetsOf, roundCandle, thinRange } from '../../../../shared/priceHistory.js';
import type { DataStamp, MarketState, StockQuoteArtifact, StockPoint, StockCandle } from '../../../../apiTypes.js';
import { envKey, fetchJson as fetchJsonFrom } from './http.js';
import { dailyRanges } from './priceRanges.js';
import { stampAt } from './stamp.js';
import { exchangeDay } from './yahoo.js';

const HOST = 'https://data.alpaca.markets';
const DATA_BASE = `${HOST}/v2/stocks`;
const TIMEOUT_MS = 5_000;

export const alpacaEnabled = (): boolean => Boolean(envKey('ALPACA_API_KEY_ID') && envKey('ALPACA_API_SECRET_KEY'));

/** Plain US-equity-looking ticker (AAPL, BRK.B is excluded: IEX wants plain). */
export const isAlpacaSymbol = (symbol: string): boolean => /^[A-Za-z]{1,5}$/.test(symbol.trim());

/** Coins Alpaca trades against the dollar, as the market symbols people use write them ("BTC-USD"). */
const COINS = new Set(['AAVE', 'AVAX', 'BCH', 'BTC', 'DOGE', 'DOT', 'ETH', 'LINK', 'LTC', 'SHIB', 'SOL', 'SUSHI', 'UNI', 'XRP', 'YFI']);
export const alpacaCoin = (symbol: string): string | null => {
  const m = /^([A-Z]{2,5})-USD$/.exec(symbol.trim().toUpperCase());
  return m && COINS.has(m[1]) ? `${m[1]}/USD` : null;
};

const fetchJson = <T>(url: string, signal?: AbortSignal): Promise<T> =>
  fetchJsonFrom<T>(url, {
    signal,
    timeoutMs: TIMEOUT_MS,
    headers: { 'APCA-API-KEY-ID': envKey('ALPACA_API_KEY_ID') ?? '', 'APCA-API-SECRET-KEY': envKey('ALPACA_API_SECRET_KEY') ?? '' }
  });

const stampOf = (at: string | undefined, note?: string, market?: MarketState): DataStamp => stampAt({ source: 'Alpaca', url: 'https://alpaca.markets/data', at, note, market });
const ONE_EXCHANGE = 'One exchange only (IEX)';

interface AlpacaBar { t: string; o: number; h: number; l: number; c: number; v: number }
interface AlpacaSnapshot {
  latestTrade?: { p?: number; t?: string };
  dailyBar?: AlpacaBar;
  prevDailyBar?: AlpacaBar;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const toPoints = (bars: AlpacaBar[], intraday: boolean): { points: StockPoint[]; candles: StockCandle[] } => {
  const points: StockPoint[] = [];
  const candles: StockCandle[] = [];
  for (const b of bars) {
    const close = num(b.c);
    if (close === undefined) continue;
    const date = intraday ? b.t : b.t.slice(0, 10);
    points.push({ date, close });
    if (num(b.o) !== undefined && num(b.h) !== undefined && num(b.l) !== undefined)
      candles.push({ date, open: b.o, high: b.h, low: b.l, close });
  }
  return { points, candles };
};

const NEW_YORK = 'America/New_York';
const newYorkDay = (at: string | undefined): string | undefined => {
  const ms = Date.parse(at ?? '');
  return Number.isFinite(ms) ? exchangeDay(ms / 1000, NEW_YORK) : undefined;
};
/** A stock's last trade on a day whose own bar has not begun: `dailyBar` is still the session before, over and done. */
const beforeFirstBar = (snap: AlpacaSnapshot | undefined): boolean => {
  const trade = newYorkDay(snap?.latestTrade?.t);
  const bar = newYorkDay(snap?.dailyBar?.t);
  return trade !== undefined && bar !== undefined && trade > bar;
};
/** The close a stock's change is measured from. */
const closeBefore = (snap: AlpacaSnapshot | undefined): number | undefined => num(beforeFirstBar(snap) ? snap?.dailyBar?.c : snap?.prevDailyBar?.c);

const newYorkClock = new Intl.DateTimeFormat('en-GB', { timeZone: NEW_YORK, hour: '2-digit', minute: '2-digit' });
/** Trading now: it is between the bells in New York and there was a trade today (so not a holiday). */
const openNow = (at: string | undefined, now = Date.now()): MarketState | undefined => {
  const time = newYorkClock.format(now);
  return newYorkDay(at) === exchangeDay(now / 1000, NEW_YORK) && time >= '09:30' && time < '16:00' ? 'open' : undefined;
};

/** The change since the previous close, or nothing when that close is not known. */
const moveFrom = (price: number, previous: number | undefined): { change?: number; changePercent?: number } =>
  previous === undefined || previous === 0 ? {} : { change: price - previous, changePercent: ((price - previous) / previous) * 100 };

export interface AlpacaPrice {
  price: number;
  previousClose?: number;
  change?: number;
  changePercent?: number;
  stamp: DataStamp;
}
const priceOf = (snap: AlpacaSnapshot | undefined, kind: 'stock' | 'coin'): AlpacaPrice | null => {
  const price = num(snap?.latestTrade?.p) ?? num(snap?.dailyBar?.c);
  if (price === undefined) return null;
  const at = snap?.latestTrade?.t ?? snap?.dailyBar?.t;
  // A coin trades every minute, so its bar for the day is always there.
  const previousClose = kind === 'stock' ? closeBefore(snap) : num(snap?.prevDailyBar?.c);
  return { price, previousClose, ...moveFrom(price, previousClose), stamp: kind === 'stock' ? stampOf(at, ONE_EXCHANGE, openNow(at)) : stampOf(at) };
};

/** Several US stocks in one call: their last trade and the change since the previous close. */
export const getAlpacaPrices = async (symbols: string[], signal?: AbortSignal): Promise<Map<string, AlpacaPrice>> => {
  const want = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(isAlpacaSymbol))].slice(0, 50);
  const out = new Map<string, AlpacaPrice>();
  if (!want.length) return out;
  const body = await fetchJson<Record<string, AlpacaSnapshot | null>>(`${DATA_BASE}/snapshots?symbols=${want.join(',')}&feed=iex`, signal);
  for (const symbol of want) {
    const price = priceOf(body?.[symbol] ?? undefined, 'stock');
    if (price) out.set(symbol, price);
  }
  return out;
};

/** One coin against the dollar. */
export const getAlpacaCoin = async (pair: string, signal?: AbortSignal): Promise<AlpacaPrice> => {
  const body = await fetchJson<{ snapshots?: Record<string, AlpacaSnapshot> }>(`${HOST}/v1beta3/crypto/us/snapshots?symbols=${encodeURIComponent(pair)}`, signal);
  const price = priceOf(body?.snapshots?.[pair], 'coin');
  if (!price) throw new Error('data.alpaca.markets has no price for this coin');
  return price;
};

/** One US stock with its history. Throws when there is no price (the caller has other sources). */
export const getAlpacaQuote = async (rawSymbol: string, signal?: AbortSignal): Promise<StockQuoteArtifact> => {
  const symbol = rawSymbol.trim().toUpperCase();
  const yearAgo = new Date(Date.now() - 366 * 24 * 60 * 60 * 1000).toISOString();
  // Midnight in New York is 04:00 or 05:00 UTC; the evening there is already tomorrow in UTC.
  const todayStart = `${exchangeDay(Date.now() / 1000, NEW_YORK)}T04:00:00Z`;

  const [snapR, dailyR, intradayR] = await Promise.allSettled([
    fetchJson<AlpacaSnapshot>(`${DATA_BASE}/${encodeURIComponent(symbol)}/snapshot?feed=iex`, signal),
    fetchJson<{ bars?: AlpacaBar[] }>(
      `${DATA_BASE}/${encodeURIComponent(symbol)}/bars?timeframe=1Day&start=${encodeURIComponent(yearAgo)}&limit=400&adjustment=split&feed=iex`,
      signal
    ),
    fetchJson<{ bars?: AlpacaBar[] }>(
      `${DATA_BASE}/${encodeURIComponent(symbol)}/bars?timeframe=5Min&start=${encodeURIComponent(todayStart)}&limit=200&feed=iex`,
      signal
    )
  ]);

  const snap = snapR.status === 'fulfilled' ? snapR.value : undefined;
  const dailyBars = dailyR.status === 'fulfilled' ? dailyR.value.bars || [] : [];
  const intradayBars = intradayR.status === 'fulfilled' ? intradayR.value.bars || [] : [];

  const daily = toPoints(dailyBars, false);
  const intra = toPoints(intradayBars, true);

  const price = num(snap?.latestTrade?.p) ?? num(snap?.dailyBar?.c) ?? daily.points.at(-1)?.close;
  if (price === undefined) throw new Error('No Alpaca price');
  // The daily bars are only trusted for the close before when they include the day of this price.
  const at = snap?.latestTrade?.t ?? snap?.dailyBar?.t;
  const day = newYorkDay(at) ?? daily.points.at(-1)?.date;
  const prevClose = closeBefore(snap) ?? (day ? daily.points.filter((p) => p.date < day).at(-1)?.close : undefined);

  const { series, ranges: past } = dailyRanges(daily.points);
  const ranges: StockQuoteArtifact['ranges'] = { ...(intra.points.length > 1 ? { '1D': thinRange(intra.points, 160) } : {}), ...past };
  // Before today's first bar the snapshot still holds the last session: its open, high, low and volume are not today's.
  const today = beforeFirstBar(snap) ? undefined : snap?.dailyBar;

  const closes = daily.points.map((p) => p.close);
  const stats =
    closes.length > 10 ? { week52High: Math.max(...closes), week52Low: Math.min(...closes) } : undefined;

  return {
    symbol,
    price,
    ...moveFrom(price, prevClose),
    stamp: stampOf(at ?? daily.points.at(-1)?.date, ONE_EXCHANGE, openNow(at)),
    open: num(today?.o),
    high: num(today?.h),
    low: num(today?.l),
    volume: num(today?.v),
    previousClose: prevClose,
    asOf: newYorkDay(snap?.latestTrade?.t),
    currency: 'USD',
    exchange: 'IEX',
    series: series ?? daily.points,
    ranges: Object.keys(ranges).length ? ranges : undefined,
    candles: daily.candles.length > 1 ? daily.candles.slice(-60).map(roundCandle) : undefined,
    candleSets: candleSetsOf(daily.candles),
    stats
  };
};
