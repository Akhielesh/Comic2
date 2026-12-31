// Coin prices. First source: CoinGecko. Backups for the big coins: Alpaca (with a key), then Yahoo, then the last price
// read, with its own time. A card always names the source that answered.
//
// CoinGecko licensing: the keyless public tier and the free Demo key are for non-commercial use; commercial display
// rights start at the Basic plan, which also requires a visible "Data provided by CoinGecko" (the citation and the
// card's source line). Set COINGECKO_API_KEY (and COINGECKO_API_PLAN=pro for paid plans); keyless is the dev fallback.

import type { StockPoint, StockQuoteArtifact } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { alpacaCoin, alpacaEnabled, getAlpacaCoin } from './alpaca.js';
import { fetchJson, HttpStatusError } from './http.js';
import { dailyRanges } from './priceRanges.js';
import { keptStamp, stampAt } from './stamp.js';
import { num, yahooChart } from './yahoo.js';

const HOUR = 3_600_000;
const READ_MS = 5_000;

/** Normalize COINGECKO_API_PLAN: anything pro-ish selects the pro host; everything
 *  else (unset, '', 'demo', 'free', stray whitespace/case) means the public host
 *  with the demo-key header. Exported for tests. */
export const cgPlanIsPro = (raw: string | undefined): boolean => /^(pro|paid|analyst|lite|enterprise)$/i.test((raw || '').trim());

const PUBLIC_BASE = 'https://api.coingecko.com/api/v3';
const cgConfig = (): { base: string; headers?: Record<string, string> } => {
  const key = (process.env.COINGECKO_API_KEY || '').trim();
  if (key && cgPlanIsPro(process.env.COINGECKO_API_PLAN)) {
    return { base: 'https://pro-api.coingecko.com/api/v3', headers: { 'x-cg-pro-api-key': key } };
  }
  return { base: PUBLIC_BASE, headers: key ? { 'x-cg-demo-api-key': key } : undefined };
};

// A key that does not fit its plan must never take coins down: refused once, the public address is asked without it.
const cgFetch = async <T>(path: string): Promise<T> => {
  const { base, headers } = cgConfig();
  try {
    return await fetchJson<T>(`${base}${path}`, { timeoutMs: READ_MS, headers });
  } catch (err) {
    if (headers && err instanceof HttpStatusError && [400, 401, 403].includes(err.status)) {
      return fetchJson<T>(`${PUBLIC_BASE}${path}`, { timeoutMs: READ_MS });
    }
    throw err;
  }
};

export interface Coin {
  id: string;
  name: string;
  symbol: string;
  rank?: number;
}

// The big coins need no search: three calls per refresh against a small daily budget is how a coin board locks itself out.
const MAJORS: Record<string, Coin> = Object.fromEntries(
  (
    [
      [{ id: 'bitcoin', name: 'Bitcoin', symbol: 'btc', rank: 1 }],
      [{ id: 'ethereum', name: 'Ethereum', symbol: 'eth', rank: 2 }],
      [{ id: 'tether', name: 'Tether', symbol: 'usdt' }],
      [{ id: 'solana', name: 'Solana', symbol: 'sol' }],
      [{ id: 'ripple', name: 'XRP', symbol: 'xrp' }],
      [{ id: 'binancecoin', name: 'BNB', symbol: 'bnb' }],
      [{ id: 'dogecoin', name: 'Dogecoin', symbol: 'doge' }],
      [{ id: 'cardano', name: 'Cardano', symbol: 'ada' }],
      [{ id: 'litecoin', name: 'Litecoin', symbol: 'ltc' }]
    ] as [Coin][]
  ).flatMap(([c]) => [
    [c.id, c],
    [c.symbol, c],
    [c.name.toLowerCase(), c]
  ])
);
/** A big coin by name, symbol or id, without a search. Exported for tests. */
export const resolveKnownCoin = (raw: string): Coin | null => MAJORS[raw.trim().toLowerCase()] ?? null;

const coinIds = new TtlCache<Coin>(24 * HOUR, 300);

/**
 * The coin a person means among a search's answers. Thousands of tokens share a symbol, and the first answer can be any of
 * them: only an exact name, symbol or id counts, the best-known one wins when it is far better known than the next, and
 * otherwise the person is asked.
 */
export const pickCoin = (query: string, found: Coin[]): { coin: Coin } | { choices: Coin[] } => {
  const q = query.trim().toLowerCase();
  const byRank = [...found].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
  const exact = byRank.filter((c) => c.symbol.toLowerCase() === q || c.name.toLowerCase() === q || c.id.toLowerCase() === q);
  const [first, second] = exact;
  if (first && !second) return { coin: first };
  if (first?.rank !== undefined && first.rank * 4 < (second?.rank ?? Infinity)) return { coin: first };
  return { choices: (exact.length ? exact : byRank).slice(0, 4) };
};

/** Null: no coin has this name. */
export const findCoin = async (raw: string): Promise<{ coin: Coin } | { choices: Coin[] } | null> => {
  const key = raw.trim().toLowerCase();
  const known = resolveKnownCoin(key) ?? coinIds.get(key);
  if (known) return { coin: known };
  const body = await cgFetch<{ coins?: { id: string; name: string; symbol: string; market_cap_rank?: number | null }[] }>(`/search?query=${encodeURIComponent(raw.trim())}`);
  const found = (body.coins ?? [])
    .filter((c) => c?.id && c.name && c.symbol)
    .map((c): Coin => ({ id: c.id, name: c.name, symbol: c.symbol, ...(typeof c.market_cap_rank === 'number' ? { rank: c.market_cap_rank } : {}) }));
  if (!found.length) return null;
  const pick = pickCoin(raw, found);
  if ('coin' in pick) coinIds.set(key, pick.coin);
  return pick;
};

const charts = new TtlCache<StockPoint[]>(6 * HOUR, 120);
/**
 * A year of daily prices, oldest first: one point a day, the first one the source sent (its reading at midnight UTC). The
 * last reading of today is a passing price, and in a list kept for hours it would stand as yesterday's after midnight.
 */
const yearOf = (coin: Coin, vs: string): Promise<StockPoint[]> =>
  charts.getOrSet(`${coin.id}:${vs}`, async () => {
    const body = await cgFetch<{ prices?: [number, number][] }>(`/coins/${encodeURIComponent(coin.id)}/market_chart?vs_currency=${encodeURIComponent(vs)}&days=365`);
    const byDay = new Map<string, number>();
    for (const [ms, price] of body.prices ?? []) {
      if (!Number.isFinite(ms) || !Number.isFinite(price)) continue;
      const day = new Date(ms).toISOString().slice(0, 10);
      if (!byDay.has(day)) byDay.set(day, price);
    }
    if (!byDay.size) throw new Error('coingecko.com has no history for this coin');
    return [...byDay].map(([date, close]) => ({ date, close }));
  });

/** The newest price on the end of a kept history. */
const endingAt = (points: StockPoint[], price: number): StockPoint[] => {
  const today = new Date().toISOString().slice(0, 10);
  return [...points.filter((p) => p.date < today), { date: today, close: price }];
};

const fromCoinGecko = async (coin: Coin, vs: string): Promise<StockQuoteArtifact> => {
  const [priceR, chartR] = await Promise.allSettled([
    cgFetch<Record<string, Record<string, unknown>>>(
      `/simple/price?ids=${encodeURIComponent(coin.id)}&vs_currencies=${encodeURIComponent(vs)}&include_market_cap=true&include_24hr_change=true&include_last_updated_at=true`
    ),
    yearOf(coin, vs)
  ]);
  if (priceR.status === 'rejected') throw priceR.reason;
  const row = priceR.value[coin.id] ?? {};
  const price = num(row[vs]);
  if (price === undefined) throw new Error(`coingecko.com has no ${vs.toUpperCase()} price for this coin`);
  const move = num(row[`${vs}_24h_change`]);
  const before = move !== undefined && move > -100 ? price / (1 + move / 100) : undefined;
  const marketCap = num(row[`${vs}_market_cap`]);
  const at = num(row.last_updated_at);
  return {
    symbol: coin.symbol.toUpperCase(),
    name: coin.name,
    price,
    ...(before !== undefined ? { change: price - before, changePercent: move, previousClose: before } : {}),
    currency: vs.toUpperCase(),
    exchange: 'CoinGecko',
    marketState: 'open',
    stamp: stampAt({
      source: 'CoinGecko',
      url: `https://www.coingecko.com/en/coins/${encodeURIComponent(coin.id)}`,
      at: at !== undefined ? new Date(at * 1000).toISOString() : new Date().toISOString(),
      market: 'open'
    }),
    // Without its history the price still stands: the card shows no chart.
    ...(chartR.status === 'fulfilled' ? dailyRanges(endingAt(chartR.value, price)) : {}),
    ...(marketCap ? { stats: { marketCap } } : {})
  };
};

const fromAlpaca = async (coin: Coin, vs: string): Promise<StockQuoteArtifact> => {
  const pair = vs === 'usd' && alpacaEnabled() ? alpacaCoin(`${coin.symbol}-USD`) : null;
  if (!pair) throw new Error('Alpaca is not set up for this coin');
  const { stamp, ...price } = await getAlpacaCoin(pair);
  const history = charts.get(`${coin.id}:usd`);
  return {
    symbol: coin.symbol.toUpperCase(),
    name: coin.name,
    ...price,
    currency: 'USD',
    exchange: 'Alpaca',
    marketState: 'open',
    stamp: stampAt({ source: stamp.source, url: stamp.url, at: stamp.at, market: 'open' }),
    ...(history ? dailyRanges(endingAt(history, price.price)) : {})
  };
};

/** Yahoo's coin symbols clash for small coins, so only the big ones are read there. */
const fromYahoo = async (coin: Coin, vs: string): Promise<StockQuoteArtifact> => {
  if (vs !== 'usd' || !resolveKnownCoin(coin.id)) throw new Error('Yahoo is not asked for this coin');
  const symbol = `${coin.symbol.toUpperCase()}-USD`;
  const until = Date.now() + 5_000;
  const [dayR, yearR] = await Promise.allSettled([yahooChart(symbol, '1d', '2m', until), yahooChart(symbol, '5y', '1d', until)]);
  if (dayR.status === 'rejected') throw dayR.reason;
  const { meta } = dayR.value;
  const price = num(meta.regularMarketPrice);
  if (price === undefined) throw new Error('Yahoo has no price for this coin');
  const before = num(meta.chartPreviousClose);
  const at = num(meta.regularMarketTime);
  return {
    symbol: coin.symbol.toUpperCase(),
    name: coin.name,
    price,
    ...(before ? { change: price - before, changePercent: ((price - before) / before) * 100, previousClose: before } : {}),
    currency: 'USD',
    exchange: 'Yahoo Finance',
    marketState: 'open',
    stamp: stampAt({
      source: 'Yahoo Finance',
      url: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
      at: at !== undefined ? new Date(at * 1000).toISOString() : undefined,
      market: 'open'
    }),
    ...(yearR.status === 'fulfilled' ? dailyRanges(endingAt(yearR.value.points.slice(-366), price)) : {})
  };
};

/** The last price read for a coin: shown with its own time when nothing answers. */
const lastRead = new TtlCache<StockQuoteArtifact>(24 * HOUR, 200);
const fresh = new TtlCache<StockQuoteArtifact>(60_000, 200);

/**
 * The price of one coin, from the first source that has it. Throws when none has and none was read today. `yahoo: false`
 * is for a caller that was just refused there.
 */
export const coinQuote = (coin: Coin, vs = 'usd', from: { yahoo?: boolean } = {}): Promise<StockQuoteArtifact> => {
  const key = `${coin.id}:${vs}`;
  return fresh.getOrSet(key, async () => {
    let failure: unknown;
    for (const read of from.yahoo === false ? [fromCoinGecko, fromAlpaca] : [fromCoinGecko, fromAlpaca, fromYahoo]) {
      try {
        const quote = await read(coin, vs);
        lastRead.set(key, quote);
        return quote;
      } catch (err) {
        failure ??= err;
      }
    }
    const kept = lastRead.get(key);
    if (kept) return { ...kept, marketState: undefined, stamp: kept.stamp && keptStamp(kept.stamp) };
    throw failure;
  });
};

/** Test helper. */
export const __resetCoins = (): void => {
  coinIds.clear();
  charts.clear();
  lastRead.clear();
  fresh.clear();
};
