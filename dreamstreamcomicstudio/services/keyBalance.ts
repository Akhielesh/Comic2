// The real balance of the person's own OpenRouter key (docs/features/credit-safety.md), one reading shared by the studio
// header and Settings → API keys.
//
// What it reads: POST /api/keys/balance for the active OpenRouter key on this device, or the account's saved one (the
// server only ever reads the caller's own key: an owner bearer, the key in its own header or the owner's saved key).
// It is the OpenRouter view of the store every key shares (services/sourceBalances.ts): one reading per credential
// FINGERPRINT (never the key itself); switching or removing the key, or turning OpenRouter off, starts over.
//
// When it reads (never on a timer: the backend sleeps): when a view that shows it opens and the reading is missing or
// older than 15 minutes, after a drawing run settles, and when the person taps it. Concurrent asks share one request.

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { formatUsd } from '../shared/comic/models';
import { balanceIsFresh, spendableUsd, type ProviderBalanceReport } from '../shared/providerBalances';
import { checkPersonalProviderBalance } from './accountProviderUsage';
import { API_KEYS_CHANGED, getAccountKeyMeta, getProviderKeyValue } from './apiKeys';
import { SOURCE_GOVERNANCE_CHANGED, isProviderEnabled } from './sourceGovernance';
import { __resetSourceBalances, credentialId, localScope, NO_READING, readingOf, readSource, seedReading, subscribeReadings, type SourceReadingState } from './sourceBalances';

export type KeyBalanceState = SourceReadingState;

export interface KeyBalanceSnapshot {
  /** The credential this reading belongs to (a fingerprint; '' when there is no own OpenRouter key). */
  scope: string;
  state: KeyBalanceState;
  /** The newest provider reading for this credential (kept through a failed refresh). */
  report: ProviderBalanceReport | null;
}

/**
 * Which own OpenRouter credential the balance follows: the active key on this device, else the account's saved key.
 * '' when there is none or OpenRouter is turned off. Never the key: a short fingerprint or the account key's suffix.
 */
export const ownKeyScope = (): string => {
  try {
    if (!isProviderEnabled('openrouter')) return '';
    const local = getProviderKeyValue('openrouter');
    if (local) return localScope(local.trim());
    const account = getAccountKeyMeta().find((m) => m.provider === 'openrouter');
    return account?.suffix ? `account:${account.suffix}` : '';
  } catch {
    return '';
  }
};

const openRouterId = (scope: string): string => credentialId('openrouter', scope);

/** The reading for a credential (an empty one for any other). Stable between changes (useSyncExternalStore). */
export const keyBalanceFor = (scope: string): KeyBalanceSnapshot => (scope ? readingOf(openRouterId(scope)) : NO_READING);

export const subscribeKeyBalance = subscribeReadings;

/**
 * Read the provider again for the current own key. Without `force`, only when there is no reading yet or it is older
 * than 15 minutes. A failure keeps the previous reading (with its own time). Never throws.
 */
export function refreshKeyBalance(ownerId: string | null | undefined, opts: { force?: boolean } = {}): Promise<void> {
  const scope = ownKeyScope();
  if (!ownerId || !scope) return Promise.resolve();
  return readSource({
    ownerId,
    id: openRouterId(scope),
    provider: 'openrouter',
    read: async (signal) => (await checkPersonalProviderBalance(ownerId, 'openrouter', signal)).report,
    // The key changed while we read: this reading is not for it.
    stillHere: () => ownKeyScope() === scope,
    force: opts.force
  });
}

/** A reading another view just took for the own OpenRouter key (Settings' "Check provider"): the header shows it too. */
export function seedKeyBalance(report: ProviderBalanceReport | null | undefined): void {
  if (!report || report.provider !== 'openrouter') return;
  const scope = ownKeyScope();
  if (scope) seedReading(openRouterId(scope), report);
}

/** Test hook: forget every reading. */
export const __resetKeyBalanceForTests = __resetSourceBalances;

// ── Words ───────────────────────────────────────────────────────────────────

/** "just now" · "5 min ago" · "3 h ago" · "on 12 Nov" — when the provider reported it. */
export const readingAge = (checkedAt: number, now: number = Date.now()): string => {
  const ms = Math.max(0, now - checkedAt);
  if (ms < 60_000) return 'just now';
  if (ms < 60 * 60_000) return `${Math.floor(ms / 60_000)} min ago`;
  if (ms < 24 * 60 * 60_000) return `${Math.floor(ms / (60 * 60_000))} h ago`;
  return `on ${new Date(checkedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
};

/** "now" · "5m" · "3h" · "12 Nov" — the same age, short enough for a phone or tablet header. */
export const shortReadingAge = (checkedAt: number, now: number = Date.now()): string => {
  const ms = Math.max(0, now - checkedAt);
  if (ms < 60_000) return 'now';
  if (ms < 60 * 60_000) return `${Math.floor(ms / 60_000)}m`;
  if (ms < 24 * 60 * 60_000) return `${Math.floor(ms / (60 * 60_000))}h`;
  return new Date(checkedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/** "about 5 minutes ago" for a screen reader. */
const spokenAge = (checkedAt: number, now: number): string => {
  const age = readingAge(checkedAt, now);
  return age.replace(/(\d+) min ago/, (_m, n) => `${n} minute${n === '1' ? '' : 's'} ago`).replace(/(\d+) h ago/, (_m, n) => `${n} hour${n === '1' ? '' : 's'} ago`);
};

export interface KeyBalanceView {
  /** USD this key can still spend (the smaller of its limit left and the account's credits). */
  leftUsd: number;
  /** "$12.40" */
  amount: string;
  /** "5 min ago" */
  age: string;
  /** "5m" (headers narrower than the desktop one) */
  shortAge: string;
  stale: boolean;
  /** "OpenRouter balance: $12.40 left, read 5 minutes ago." */
  spoken: string;
}

/** What a reading shows, or null when the provider did not share a balance for this key (shown as unknown). */
export function keyBalanceView(report: ProviderBalanceReport | null | undefined, now: number = Date.now()): KeyBalanceView | null {
  const left = spendableUsd(report);
  if (left === null || !report) return null;
  const amount = formatUsd(left);
  return {
    leftUsd: left,
    amount,
    age: readingAge(report.checkedAt, now),
    shortAge: shortReadingAge(report.checkedAt, now),
    stale: !balanceIsFresh(report, now),
    spoken: `OpenRouter balance: ${amount} left, read ${spokenAge(report.checkedAt, now)}.`
  };
}

// ── Hook ────────────────────────────────────────────────────────────────────

/** The own-key credential, followed live (keys added, switched or removed; OpenRouter turned on or off). */
export function useOwnKeyScope(): string {
  const [scope, setScope] = useState(ownKeyScope);
  useEffect(() => {
    const update = () => setScope(ownKeyScope());
    for (const name of [API_KEYS_CHANGED, SOURCE_GOVERNANCE_CHANGED, 'storage']) window.addEventListener(name, update);
    update();
    return () => {
      for (const name of [API_KEYS_CHANGED, SOURCE_GOVERNANCE_CHANGED, 'storage']) window.removeEventListener(name, update);
    };
  }, []);
  return scope;
}

/**
 * The own OpenRouter key's balance for a view: reads when the view opens and the reading is missing or stale (while
 * `enabled`), and `refresh()` reads now (a tap, a run that settled).
 */
export function useKeyBalance(ownerId: string | null | undefined, opts: { enabled?: boolean } = {}) {
  const enabled = opts.enabled !== false;
  const scope = useOwnKeyScope();
  const snap = useSyncExternalStore(subscribeKeyBalance, () => keyBalanceFor(scope), () => NO_READING);
  useEffect(() => {
    if (enabled && ownerId && scope) void refreshKeyBalance(ownerId);
  }, [enabled, ownerId, scope]);
  const refresh = useCallback(() => refreshKeyBalance(ownerId, { force: true }), [ownerId]);
  return { ...snap, scope, refresh };
}
