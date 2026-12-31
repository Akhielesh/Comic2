// @vitest-environment node
// Coins: which one is meant, who answered, and what is said when nobody does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetCoins, pickCoin, type Coin } from './coins.js';
import { cryptoPriceTool, exchangeRateTool } from './finance2.js';
import { __resetFxCache } from './fx.js';
import { __resetYahoo } from './yahoo.js';

const NOW = Date.UTC(2026, 11, 29, 20, 0);
let asked: URL[] = [];
let answer: (url: URL) => Response | undefined = () => undefined;

beforeEach(() => {
  asked = [];
  answer = () => undefined;
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  for (const k of ['DATA_EGRESS_SECRET', 'ALPACA_API_KEY_ID', 'ALPACA_API_SECRET_KEY', 'COINGECKO_API_KEY']) vi.stubEnv(k, '');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input));
    asked.push(url);
    const out = answer(url);
    if (out) return out;
    throw new TypeError('fetch failed');
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  __resetProviderUsage();
  __resetCoins();
  __resetYahoo();
  __resetFxCache();
});

const coin = (id: string, symbol: string, rank?: number): Coin => ({ id, name: id, symbol, rank });

describe('which coin', () => {
  it('takes the well-known one among tokens that share its symbol', () => {
    expect(pickCoin('uni', [coin('fake-uni', 'uni'), coin('uniswap', 'uni', 25), coin('unity', 'uni', 900)])).toEqual({ coin: coin('uniswap', 'uni', 25) });
  });
  it('asks when two are about as well known, or when only the name is close', () => {
    expect(pickCoin('sun', [coin('sun-a', 'sun', 300), coin('sun-b', 'sun', 400)])).toHaveProperty('choices');
    expect(pickCoin('some coin', [coin('some-coin-x', 'scx', 50)])).toHaveProperty('choices');
  });
  it('offers the choices as questions and shows no price', async () => {
    answer = (url) => (url.pathname.endsWith('/search') ? Response.json({ coins: [{ id: 'sun-a', name: 'Sun A', symbol: 'SUN', market_cap_rank: 300 }, { id: 'sun-b', name: 'Sun B', symbol: 'SUN', market_cap_rank: 400 }] }) : undefined);
    const out = await cryptoPriceTool.execute({ coin: 'sun' });
    expect(out.artifacts).toBeUndefined();
    expect(out.routes?.map((r) => r.label)).toEqual(['Sun A (SUN)', 'Sun B (SUN)']);
  });
});

const gecko = (url: URL): Response | undefined =>
  url.pathname.endsWith('/simple/price')
    ? Response.json({ bitcoin: { usd: 110, usd_24h_change: 10, usd_market_cap: 5_000, last_updated_at: NOW / 1000 - 20 } })
    : url.pathname.endsWith('/market_chart')
      ? Response.json({ prices: [[NOW - 2 * 86_400_000, 90], [NOW - 86_400_000, 100], [NOW, 109]] })
      : undefined;

describe('a coin price', () => {
  it('carries its source, time and real history, and cites the source in the words its licence asks for', async () => {
    answer = (url) => (url.hostname === 'api.coingecko.com' ? gecko(url) : undefined);
    const out = await cryptoPriceTool.execute({ coin: 'btc' });
    const data = out.artifacts?.[0].data as { price: number; change: number; stamp: unknown; series: { close: number }[] };
    expect(data).toMatchObject({ price: 110, stamp: { source: 'CoinGecko', timing: 'live' } });
    expect(data.change).toBeCloseTo(10);
    expect(data.series.at(-1)?.close).toBe(110);
    expect(out.citations?.[0].title).toBe('Data provided by CoinGecko');
    expect(out.content).toContain('+10.00% in 24 hours');
  });

  it('never keeps a passing price of today as the price of that day', async () => {
    const midnight = Date.UTC(2026, 11, 29);
    answer = (url) => (url.pathname.endsWith('/market_chart') ? Response.json({ prices: [[midnight - 86_400_000, 90], [midnight, 100], [NOW, 109]] }) : gecko(url));
    await cryptoPriceTool.execute({ coin: 'btc' });
    // Five hours on it is another day, and the year is still the one read before.
    vi.setSystemTime(NOW + 5 * 3_600_000);
    const out = await cryptoPriceTool.execute({ coin: 'btc' });
    expect(asked.filter((u) => u.pathname.endsWith('/market_chart'))).toHaveLength(1);
    expect((out.artifacts?.[0].data as { series: unknown[] }).series).toEqual([{ date: '2026-12-28', close: 90 }, { date: '2026-12-29', close: 100 }, { date: '2026-12-30', close: 110 }]);
  });

  it('answers a big coin from another source when CoinGecko is busy, and cites that one', async () => {
    answer = (url) =>
      url.hostname === 'api.coingecko.com'
        ? new Response('{}', { status: 429 })
        : url.pathname.includes('/chart/BTC-USD')
          ? Response.json({ chart: { result: [{ meta: { regularMarketPrice: 105, chartPreviousClose: 100, regularMarketTime: NOW / 1000 - 30, currency: 'USD' }, timestamp: [NOW / 1000 - 60], indicators: { quote: [{ close: [105] }] } }] } })
          : undefined;
    const out = await cryptoPriceTool.execute({ coin: 'bitcoin' });
    expect(out.artifacts?.[0].data).toMatchObject({ price: 105, change: 5, exchange: 'Yahoo Finance', stamp: { source: 'Yahoo Finance' } });
    // Yahoo counts from the last daily price, not from the same hour yesterday.
    expect(out.content).toContain('+5.00% since the last daily price, not over 24 hours');
    expect(out.citations?.[0].title).toBe('Yahoo Finance');
  });

  it('keeps the last price with its time when every source is down', async () => {
    answer = (url) => (url.hostname === 'api.coingecko.com' ? gecko(url) : undefined);
    await cryptoPriceTool.execute({ coin: 'btc' });
    answer = () => undefined;
    vi.setSystemTime(NOW + 10 * 60_000);
    const out = await cryptoPriceTool.execute({ coin: 'btc' });
    expect(out.artifacts?.[0].data).toMatchObject({ price: 110, stamp: { timing: 'kept' } });
    expect(out.content).toContain('may have moved');
  });

  it('gives no figure and a way to try again when there is no price at all', async () => {
    const out = await cryptoPriceTool.execute({ coin: 'eth' });
    expect(out).toMatchObject({ failure: 'provider', routes: [{ kind: 'retry_tool', tool: 'crypto_price' }, { kind: 'monitor' }] });
    expect(out.artifacts).toBeUndefined();
    expect(`${out.content}${out.notice?.message}`).not.toMatch(/\d|fetch failed/);
  });

  it('shows the figures of a very small price', async () => {
    answer = (url) => (url.pathname.endsWith('/simple/price') ? Response.json({ dogecoin: { usd: 0.00001234, last_updated_at: NOW / 1000 } }) : undefined);
    const out = await cryptoPriceTool.execute({ coin: 'doge' });
    expect(out.content).toContain('0.00001234 USD');
    expect(out.content).toContain('24-hour change not known');
  });
});

describe('exchange_rate', () => {
  it('names each rate\'s day and the currency nobody publishes', async () => {
    answer = (url) => (url.hostname === 'api.frankfurter.dev' && url.pathname.includes('/v2/') ? Response.json([{ date: '2026-12-29', base: 'USD', quote: 'EUR', rate: 0.9 }]) : undefined);
    const out = await exchangeRateTool.execute({ from: 'USD', to: 'EUR, XXX', amount: 10 });
    expect(out.content).toContain('10 USD = 9 EUR (central bank reference rate of 2026-12-29)');
    expect(out.content).toContain('No published rate for XXX');
    expect(out.notice?.message).toContain('XXX');
  });
  it('says it plainly when no source answers', async () => {
    const out = await exchangeRateTool.execute({ from: 'USD', to: 'EUR' });
    expect(out.failure).toBe('provider');
    expect(out.content).not.toMatch(/fetch failed|\d/);
  });
});
