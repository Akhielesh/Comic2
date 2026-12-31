import { describe, it, expect } from 'vitest';
import { comparisonSentence, pairsOf, pointsForRange, sharedRanges, spanWords } from './ComparisonChart';
import { alignByDay } from './markets/model';
import type { StockComparisonSeries } from '../../../apiTypes';

// The comparison chart aligns several assets onto a shared axis and rebases to %; a bug
// in these pure helpers would silently misrepresent a financial comparison. Pin them.

const pts = (closes: number[]) => closes.map((close, i) => ({ date: `2026-01-${String(i + 1).padStart(2, '0')}`, close }));

describe('comparison chart helpers', () => {
  describe('lines on the same days', () => {
    it('matches by day, not by position: a day one of them did not trade keeps its last price', () => {
      const coin = { id: 'C', points: pts([1, 2, 3, 4]) };
      const share = { id: 'S', points: [pts([10])[0], { date: '2026-01-04', close: 40 }] };
      expect(alignByDay([coin, share])).toEqual({ dates: pts([1, 2, 3, 4]).map((p) => p.date), values: [[1, 2, 3, 4], [10, 10, 10, 40]] });
    });
    it('has nothing to say about an empty line', () => {
      expect(alignByDay([{ id: 'C', points: pts([1, 2]) }, { id: 'S', points: [] }])).toEqual({ dates: [], values: [] });
    });
  });

  describe('the sentence', () => {
    it('names the best and the worst, two against each other, and a tie as one', () => {
      expect(comparisonSentence([{ name: 'A', percent: 4 }, { name: 'B', percent: 24.3 }, { name: 'C', percent: -8.12 }], 'over the past year')).toBe('B did best over the past year, +24%. C did worst, -8.1%.');
      expect(comparisonSentence([{ name: 'A', percent: 4 }, { name: 'B', percent: -1 }], 'over the past month')).toBe('A did better than B over the past month: +4.0% against -1.0%.');
      expect(comparisonSentence([{ name: 'A', percent: 4 }, { name: 'B', percent: 4.02 }], 'over the past month')).toBe('B and A moved the same over the past month, +4.0%.');
    });
    it('does not call three months a year', () => {
      const year = new Date().getFullYear();
      expect(spanWords('1Y', [`${year - 1}-01-02`, `${year}-01-01`])).toBe('over the past year');
      expect(spanWords('1Y', [`${year}-09-23`, `${year}-12-29`])).toBe('since Sep 23');
    });
    it('says how alike a pair moved, and nothing about a handful of days', () => {
      const wave = Array.from({ length: 30 }, (_, i) => 100 + Math.sin(i) * 4);
      expect(pairsOf([{ name: 'A', prices: wave }, { name: 'B', prices: wave.map((v) => v * 3) }])[0].text).toBe('A and B moved closely together.');
      expect(pairsOf([{ name: 'A', prices: [1, 2] }, { name: 'B', prices: [1, 2] }])).toEqual([]);
    });
  });

  describe('pointsForRange', () => {
    const series: StockComparisonSeries = { symbol: 'X', ranges: { '1M': pts([1, 2, 3]) }, series: pts([5, 6, 7, 8, 9]) };
    it('prefers the pre-bucketed range', () => {
      expect(pointsForRange(series, '1M').map((p) => p.close)).toEqual([1, 2, 3]);
    });
    it('derives from the flat series when no bucket exists', () => {
      expect(pointsForRange(series, '5D').map((p) => p.close)).toEqual([5, 6, 7, 8, 9]);
    });
    it('returns [] when there is not enough data', () => {
      expect(pointsForRange({ symbol: 'Y', series: pts([1]) }, '1M')).toEqual([]);
    });
  });

  describe('sharedRanges', () => {
    it('only includes ranges at least two series can draw', () => {
      const a: StockComparisonSeries = { symbol: 'A', ranges: { '1M': pts([1, 2, 3]), '1Y': pts([1, 2]) } };
      const b: StockComparisonSeries = { symbol: 'B', ranges: { '1M': pts([4, 5, 6]) } };
      expect(sharedRanges([a, b])).toEqual(['1M']);
    });
  });
});
