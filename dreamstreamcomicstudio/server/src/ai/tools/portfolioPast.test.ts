// @vitest-environment node
// The past of a list of holdings: only days every one of them has a price for, at that day's exchange rate.
import { describe, expect, it } from 'vitest';
import { paidInYear, pastValue, rateMove } from './portfolioPast.js';

describe('pastValue', () => {
  it('adds up the same shares on every day, and carries a price over a day one of them did not trade', () => {
    const a = { shares: 2, points: [{ date: '2026-01-02', close: 10 }, { date: '2026-01-05', close: 11 }, { date: '2026-01-06', close: 12 }] };
    const b = { shares: 1, points: [{ date: '2026-01-02', close: 100 }, { date: '2026-01-03', close: 90 }, { date: '2026-01-06', close: 95 }] };
    expect(pastValue([a, b])).toEqual([{ date: '2026-01-02', close: 120 }, { date: '2026-01-03', close: 110 }, { date: '2026-01-05', close: 112 }, { date: '2026-01-06', close: 119 }]);
  });
  it('starts where the youngest one starts', () => {
    const old = { shares: 1, points: [{ date: '2026-01-02', close: 10 }, { date: '2026-01-05', close: 11 }] };
    const young = { shares: 1, points: [{ date: '2026-01-04', close: 5 }, { date: '2026-01-05', close: 6 }] };
    expect(pastValue([old, young])).toEqual([{ date: '2026-01-04', close: 15 }, { date: '2026-01-05', close: 17 }]);
  });
  it('uses the exchange rate of the day, and says nothing when one holding has no past', () => {
    const p = [{ date: '2026-01-02', close: 100 }, { date: '2026-01-05', close: 100 }];
    expect(pastValue([{ shares: 1, points: p, worth: [{ date: '2026-01-01', rate: 1.1 }, { date: '2026-01-05', rate: 1.2 }] }]).map((d) => d.close)).toEqual([110.00000000000001, 120]);
    expect(pastValue([{ shares: 1, points: p }, { shares: 1, points: [] }])).toEqual([]);
    expect(pastValue([{ shares: 1, points: p, worth: [] }])).toEqual([]);
  });
});

it('counts the dividends of the last 365 days only', () => {
  const paid = [{ date: '2025-01-10', kind: 'dividend' as const, amount: 9 }, { date: '2026-03-01', kind: 'dividend' as const, amount: 0.25 }, { date: '2026-06-01', kind: 'split' as const, ratio: '2:1' }, { date: '2026-09-01', kind: 'dividend' as const, amount: 0.3 }];
  expect(paidInYear(paid, '2026-12-30')).toBeCloseTo(0.55);
  expect(paidInYear(undefined, '2026-12-30')).toBe(0);
});

it('separates what the exchange rate did from what the price did', () => {
  expect(rateMove({ shares: 10, previousClose: 50 }, [{ rate: 1.1 }, { rate: 1.12 }])).toBeCloseTo(10);
  expect(rateMove({ shares: 10, previousClose: 50 }, [{ rate: 1.1 }])).toBeUndefined();
});
