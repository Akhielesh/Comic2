import { describe, expect, it } from 'vitest';
import type { ProviderBalanceReport } from '../shared/providerBalances';
import { PROVIDER_LAG_MS, answersLeft, countedUsd, leftNowUsd, lowBalance, providerDropUsd, reconcileSpends, type CountedSpend } from './spendLedger';

const NOW = 1_000_000_000;
const report = (left: number, usage?: number, checkedAt = NOW): ProviderBalanceReport => ({
  provider: 'openrouter', status: 'reported', checkedAt,
  accountBalances: [{ currency: 'USD', remaining: left }],
  keyQuotaUsd: usage === undefined ? null : { limit: null, remaining: null, usage }
} as ProviderBalanceReport);
const spend = (usd: number, ago = 1_000): CountedSpend => ({ at: NOW - ago, usd });

describe('the provider’s own drop', () => {
  it('follows the key’s running total, which a top-up does not move', () => {
    expect(providerDropUsd(report(5, 1), report(25, 1.2))).toBeCloseTo(0.2);
  });
  it('else the drop in what is left, never below nothing', () => {
    expect(providerDropUsd(report(5), report(4.7))).toBeCloseTo(0.3);
    expect(providerDropUsd(report(5), report(25))).toBe(0);
  });
  it('is unknown with nothing to compare', () => {
    expect(providerDropUsd(null, report(5))).toBeNull();
  });
});

describe('settling what was counted here', () => {
  it('the same reading again settles nothing', () => {
    const spends = [spend(0.1)];
    expect(reconcileSpends(report(5, 1), report(5, 1), spends, NOW)).toEqual(spends);
  });
  it('a reading that covers it all settles it all', () => {
    expect(reconcileSpends(report(5, 1, 1), report(4.7, 1.3), [spend(0.1), spend(0.2)], NOW)).toEqual([]);
  });
  it('a provider that is behind keeps the newest counted, so the figure never jumps back up', () => {
    const kept = reconcileSpends(report(5, 1, 1), report(4.9, 1.1), [spend(0.1, 60_000), spend(0.2, 2_000)], NOW);
    expect(countedUsd(kept)).toBeCloseTo(0.2);
    expect(kept.map((s) => s.at)).toEqual([NOW - 2_000]);
    expect(leftNowUsd(report(4.9, 1.1), kept)).toBeCloseTo(4.7);
  });
  it('keeps only the part of one answer that was not covered', () => {
    expect(countedUsd(reconcileSpends(report(5, 1, 1), report(4.95, 1.05), [spend(0.2)], NOW))).toBeCloseTo(0.15);
  });
  it('past the provider’s usual delay its own figure is the truth', () => {
    expect(reconcileSpends(report(5, 1, 1), report(5, 1), [spend(0.3, PROVIDER_LAG_MS)], NOW)).toEqual([]);
  });
  it('a first reading already includes what came before it', () => {
    expect(reconcileSpends(null, report(5), [spend(0.3)], NOW)).toEqual([]);
  });
  it('rounding does not leave crumbs behind', () => {
    expect(reconcileSpends(report(5, 1, 1), report(4.9, 1.0999), [spend(0.1)], NOW)).toEqual([]);
  });
});

describe('what is left, and for how long', () => {
  it('takes the counted spends off and stops at nothing', () => {
    expect(leftNowUsd(report(0.1), [spend(0.3)])).toBe(0);
    expect(leftNowUsd(null, [])).toBeNull();
  });
  it('counts answers only from three known costs or more, and rounds down', () => {
    expect(answersLeft(1, [0.1, 0.1])).toBeNull();
    expect(answersLeft(1, [0, 0, 0, 0.3])).toBeNull();
    expect(answersLeft(1, [0.1, 0.2, 0.3])).toBe(5);
    expect(answersLeft(null, [0.1, 0.1, 0.1])).toBeNull();
  });
  it('is quiet while there is enough, by answers when they are known, by a dollar when they are not', () => {
    expect(lowBalance(5, [])).toBeNull();
    expect(lowBalance(0.5, [0.001, 0.001, 0.001])).toBeNull();
    expect(lowBalance(0.5, [])).toEqual({ kind: 'low', leftUsd: 0.5, answers: null });
    expect(lowBalance(2, [0.4, 0.4, 0.4])).toEqual({ kind: 'low', leftUsd: 2, answers: 5 });
  });
  it('only the provider can say a key is empty', () => {
    expect(lowBalance(0, [0.1, 0.1, 0.1], 0.2)).toEqual({ kind: 'low', leftUsd: 0, answers: 0 });
    expect(lowBalance(0, [], 0)).toEqual({ kind: 'out' });
    expect(lowBalance(null, [])).toBeNull();
  });
});
