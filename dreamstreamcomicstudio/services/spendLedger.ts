// What a person's own key has spent since its provider was last asked (docs/features/credit-safety.md § 5).
//
// A provider's figure is only as fresh as its last reading. Between two readings the app knows what each answer cost, so
// it takes that off at once and says the figure was counted here. When the provider answers again, its own drop is
// compared with what was counted: what it has covered is settled, and what it has not caught up with yet (a service can
// be a minute or two behind) stays counted for a moment longer, so the figure never jumps back up.
//
// Pure and provider-shaped: no clock of its own, no storage, no keys.

import { spendableUsd, type ProviderBalanceReport } from '../shared/providerBalances';

export interface CountedSpend {
  /** When the answer arrived, by this device's clock. */
  at: number;
  usd: number;
  /** Worked out from list prices, because the provider did not say what the answer cost. */
  estimated?: true;
}

/** How long a provider may take to show a spend. After this its own figure is the truth, whatever was counted here. */
export const PROVIDER_LAG_MS = 150_000;
/** Below this a figure low on money is worth a line even when nothing can be counted in answers. */
export const LOW_USD = 1;
/** This many answers like the last ones, or fewer, is worth a line. */
export const LOW_ANSWERS = 10;
/** Fewer answers than this say nothing about the next one. */
export const MIN_COSTS = 3;
/** The answers a count is made from. */
export const RECENT_COSTS = 8;

const tidy = (usd: number): number => Math.round(usd * 1e8) / 1e8;

export const countedUsd = (spends: readonly CountedSpend[]): number => tidy(spends.reduce((sum, s) => sum + s.usd, 0));

/**
 * What the provider's own figures say was spent between two readings. The key's running total is used when there is one
 * (a top-up does not move it); otherwise the drop in what is left. null when neither can be compared.
 */
export function providerDropUsd(before: ProviderBalanceReport | null, after: ProviderBalanceReport): number | null {
  const from = before?.keyQuotaUsd?.usage;
  const to = after.keyQuotaUsd?.usage;
  if (typeof from === 'number' && typeof to === 'number') return Math.max(0, tidy(to - from));
  const had = spendableUsd(before);
  const has = spendableUsd(after);
  return had === null || has === null ? null : Math.max(0, tidy(had - has));
}

/** The spends still to be counted here once `after` has replaced `before`. `now` is this device's clock. */
export function reconcileSpends(
  before: ProviderBalanceReport | null,
  after: ProviderBalanceReport,
  spends: readonly CountedSpend[],
  now: number
): CountedSpend[] {
  if (!spends.length) return [];
  // The same reading again (the server keeps one for a minute): it has nothing new to say about any of them.
  if (before && before.checkedAt === after.checkedAt) return [...spends];
  const drop = providerDropUsd(before, after);
  if (drop === null) return [];
  let open = tidy(countedUsd(spends) - drop);
  // Prices worked out here are not exact to the cent, and neither is the provider's rounding.
  if (open <= Math.max(0.00005, countedUsd(spends) * 0.02)) return [];
  const kept: CountedSpend[] = [];
  // The newest are the ones it may not have seen yet.
  for (const spend of [...spends].sort((a, b) => b.at - a.at)) {
    if (open <= 0) break;
    if (now - spend.at >= PROVIDER_LAG_MS) continue;
    const usd = tidy(Math.min(spend.usd, open));
    open = tidy(open - usd);
    kept.unshift({ ...spend, usd });
  }
  return kept;
}

/** What is left once the spends counted here are taken off; null when the provider shares no amount in dollars. */
export function leftNowUsd(report: ProviderBalanceReport | null, spends: readonly CountedSpend[]): number | null {
  const left = spendableUsd(report);
  return left === null ? null : Math.max(0, tidy(left - countedUsd(spends)));
}

/**
 * About how many answers like the last ones the amount covers. null when too few of them had a known cost to say so.
 * The mean, not the smallest: a promise that is too generous is the one that leaves somebody without an answer.
 */
export function answersLeft(leftUsd: number | null, costs: readonly number[]): number | null {
  if (leftUsd === null) return null;
  const known = costs.filter((c) => Number.isFinite(c) && c > 0).slice(-RECENT_COSTS);
  if (known.length < MIN_COSTS) return null;
  // A hair above, so a whole number of answers is not lost to binary fractions.
  return Math.floor(leftUsd / (known.reduce((a, b) => a + b, 0) / known.length) + 1e-6);
}

export type LowBalance = { kind: 'out' } | { kind: 'low'; leftUsd: number; answers: number | null };

/**
 * Whether what is left is worth a line above the message box, and what that line may honestly say. Only the provider can
 * say a key is empty (`saidUsd`, its own figure): counting down to nothing here is "about to run out".
 */
export function lowBalance(leftUsd: number | null, costs: readonly number[], saidUsd: number | null = leftUsd): LowBalance | null {
  if (leftUsd === null) return null;
  if (saidUsd !== null && saidUsd <= 0) return { kind: 'out' };
  const answers = answersLeft(leftUsd, costs);
  if (answers !== null) return answers <= LOW_ANSWERS ? { kind: 'low', leftUsd, answers } : null;
  return leftUsd < LOW_USD ? { kind: 'low', leftUsd, answers: null } : null;
}
