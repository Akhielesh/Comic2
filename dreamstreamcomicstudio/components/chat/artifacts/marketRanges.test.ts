import { describe, expect, it } from 'vitest';
import type { StockQuoteArtifact, StockCandle } from '../../../apiTypes';
import { candlesFor, quoteRanges, rangeChange } from './marketRanges';

const point = (close: number, i: number) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, close });
const candle = (i: number): StockCandle => ({ date: `2026-01-${i}`, open: 1, high: 2, low: 0.5, close: 1.5 });
const list = (n: number) => Array.from({ length: n }, (_, i) => candle(i));

const quote = {
  symbol: 'X',
  price: 110,
  change: -1,
  changePercent: -0.9,
  previousClose: 111,
  ranges: { '1D': [point(111, 0), point(110, 1)], '1M': [point(100, 0), point(110, 1)], '6M': [point(90, 0)] },
  candles: list(60),
  candleSets: { week: list(52), month: list(60) }
} as unknown as StockQuoteArtifact;

describe('what a quote shows for a range', () => {
  it('says how the price moved over the range that is chosen, not over the day', () => {
    expect(rangeChange(quote, '1M', quote.ranges?.['1M'])).toEqual({ from: 100, change: 10, changePercent: 10 });
    expect(rangeChange(quote, '1D', quote.ranges?.['1D'])).toEqual({ from: 111, change: -1, changePercent: -0.9 });
  });

  it('offers only ranges with a line to draw', () => {
    expect(quoteRanges(quote).available).toEqual(['1D', '1M']);
    // From one flat series, ranges that would show the same points are offered once.
    expect(quoteRanges({ series: Array.from({ length: 30 }, (_, i) => point(i, i)) }).available).toEqual(['1D', '5D', '1M', '6M']);
  });

  it('has different candles for different ranges, and none where there are none', () => {
    const count = (r: Parameters<typeof candlesFor>[1]) => candlesFor(quote, r)?.length;
    expect([count('1D'), count('5D'), count('1M'), count('6M'), count('1Y'), count('5Y'), count('MAX')]).toEqual([undefined, undefined, 22, 26, 52, 60, undefined]);
  });
});
