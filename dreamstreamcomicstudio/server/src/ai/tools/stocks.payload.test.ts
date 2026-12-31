// @vitest-environment node
// What a stock quote weighs. It used to carry every daily close of five years (about 90 KB, kept in the chat for good),
// and its "5D" was five closes. The numbers that matter must survive the thinning: ends, highs and lows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StockPoint } from '../../../../apiTypes.js';
import { aggregateCandles, evenRange, roundPrice, thinRange } from '../../../../shared/priceHistory.js';
import { QUOTE_POINTS, getStockQuote, getStockRanges } from './stocks.js';

vi.mock('./news.js', () => ({ fetchNews: async () => ({ items: [] }) }));

const DAY = 86_400;
const walk = (n: number, seed: number, from = 40): number[] => {
  let v = from;
  let s = seed;
  return Array.from({ length: n }, () => {
    s = (s * 16807) % 2147483647;
    v *= 1 + (s / 2147483647 - 0.48) * 0.03;
    return v;
  });
};
const END = Date.UTC(2026, 11, 28, 14, 30) / 1000;
const windowOf = (n: number, step: number, seed: number) => {
  const close = walk(n, seed);
  return {
    chart: {
      result: [
        {
          meta: { regularMarketPrice: close[n - 1], chartPreviousClose: close[0], currency: 'USD', longName: 'Example Corp' },
          timestamp: close.map((_, i) => END - (n - 1 - i) * step),
          indicators: { quote: [{ open: close.map((c) => c * 0.99), high: close.map((c) => c * 1.02), low: close.map((c) => c * 0.98), close }] }
        }
      ]
    }
  };
};
const WINDOWS: Record<string, unknown> = {
  '1d:2m': windowOf(195, 120, 3),
  '5d:15m': windowOf(130, 900, 5),
  '5y:1d': windowOf(1257, DAY, 7),
  'max:1mo': windowOf(320, DAY * 30, 11)
};
let asked: string[] = [];

beforeEach(() => {
  asked = [];
  delete process.env.DATA_EGRESS_SECRET;
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input));
    const key = `${url.searchParams.get('range')}:${url.searchParams.get('interval')}`;
    if (url.pathname.includes('/chart/') && WINDOWS[key]) {
      // The index a share is set beside is read as well, and shared by every quote: it is not part of this quote's own cost.
      if (!url.pathname.endsWith('GSPC')) asked.push(key);
      return Response.json(WINDOWS[key]);
    }
    throw new TypeError('fetch failed');
  });
});
afterEach(() => vi.unstubAllGlobals());

const closes = (pts: StockPoint[] | undefined) => (pts ?? []).map((p) => p.close);

describe('the size of a quote', () => {
  it('keeps every range to what a screen can show, with real 15-minute bars for the five days', async () => {
    const quote = await getStockQuote('PAYLOADA');
    expect(asked.sort()).toEqual(['1d:2m', '5d:15m', '5y:1d', 'max:1mo']);
    for (const [range, pts] of Object.entries(quote.ranges ?? {})) expect(pts.length, range).toBeLessThanOrEqual(QUOTE_POINTS);
    expect(quote.ranges?.['5D']).toHaveLength(130);
    expect(quote.ranges?.['5D']?.[0].date).toMatch(/T\d\d:\d\dZ$/);
    const five = closes(quote.ranges?.['5Y']);
    const all = walk(1257, 7);
    expect(five[0]).toBe(roundPrice(all[0]));
    expect(five.at(-1)).toBe(roundPrice(all.at(-1)!));
    expect(Math.max(...five)).toBe(roundPrice(Math.max(...all)));
    expect(Math.min(...five)).toBe(roundPrice(Math.min(...all)));
    // Nine more kilobytes than a quote alone: the market's line behind it, in every range.
    expect(JSON.stringify(quote).length).toBeLessThan(61_000);
  });

  it('sends a year of weekly candles and five years of monthly ones', async () => {
    const quote = await getStockQuote('PAYLOADB');
    expect(quote.candles).toHaveLength(60);
    expect(quote.candleSets?.week).toHaveLength(52);
    expect(quote.candleSets?.month!.length).toBeGreaterThan(36);
  });

  it('cuts every range by the calendar: a coin’s year is a year, and starts where a share’s does', async () => {
    const quote = await getStockQuote('PAYLOADE');
    const from = (range: '1M' | '6M' | '1Y') => quote.ranges?.[range]?.[0].date;
    expect([from('1M'), from('6M'), from('1Y')]).toEqual(['2026-11-27', '2026-06-28', '2025-12-27']);
    const compared = await getStockRanges('PAYLOADE');
    expect([compared.ranges?.['5D']?.[0].date, compared.ranges?.['1Y']?.[0].date]).toEqual(['2026-12-21', '2025-12-27']);
  });

  it('asks for no extra window in a comparison and gives every line the same days', async () => {
    const [a, b] = await Promise.all([getStockRanges('PAYLOADC'), getStockRanges('PAYLOADD')]);
    expect(asked).not.toContain('5d:15m');
    expect(a.ranges?.['5Y']).toHaveLength(120);
    expect(a.ranges?.['5Y']?.map((p) => p.date)).toEqual(b.ranges?.['5Y']?.map((p) => p.date));
  });
});

describe('price history', () => {
  it('leaves a short range alone and rounds by size', () => {
    const pts = [1.23456789, 1.3].map((close, i) => ({ date: `2026-12-0${i + 1}`, close }));
    expect(thinRange(pts, 160)).toEqual([{ date: '2026-12-01', close: 1.2346 }, { date: '2026-12-02', close: 1.3 }]);
    expect(evenRange(pts, 160)).toHaveLength(2);
    expect(roundPrice(204.2149)).toBe(204.21);
    expect(roundPrice(0.00001234)).toBe(0.000012);
  });

  it('builds a week from its days, across New Year', () => {
    const day = (date: string, open: number, high: number, low: number, close: number) => ({ date, open, high, low, close });
    const weeks = aggregateCandles(
      [day('2026-12-28', 10, 12, 9, 11), day('2026-12-31', 11, 15, 10, 14), day('2027-01-01', 14, 14, 8, 13), day('2027-01-04', 13, 16, 13, 15)],
      'week'
    );
    expect(weeks).toEqual([day('2026-12-28', 10, 15, 8, 13), day('2027-01-04', 13, 16, 13, 15)]);
  });
});
