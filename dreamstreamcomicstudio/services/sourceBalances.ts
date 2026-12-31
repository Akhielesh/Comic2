// What is left on every key a person has (docs/features/credit-safety.md § 5): the keys on this device, the ones saved
// to the account, and, for an admin, DreamStream's own. One reading per credential, shared by every view that shows it:
// Chat's chip and list, the studio header and Settings (services/keyBalance.ts is the OpenRouter-only view of it).
//
// A credential is known by its provider and a fingerprint or its last characters. The key itself is read from the key
// store at the moment of a check and goes nowhere but its own request header.
//
// Live without a clock (the backend sleeps): a reading is taken when a view opens and there is none or it is older than
// 15 minutes, on coming back to the tab, when somebody asks, and once after an answer that spent something. Between
// readings the cost of each answer is taken off here (services/spendLedger.ts) and settled by the next reading.

import { useSyncExternalStore } from 'react';
import type { ChatAttempt } from '../shared/chatStream';
import { hashString } from '../shared/comic/hash';
import { balanceIsFresh, PROVIDER_BALANCE_CAPABILITIES, type BalanceProvider, type ProviderBalanceReport } from '../shared/providerBalances';
import { checkPersonalProviderBalance } from './accountProviderUsage';
import { refreshPlatformBalance } from './adminProviderBalances';
import {
  ALL_PROVIDERS, API_KEYS_CHANGED, PROVIDER_META, getAccountKeyMeta, getProviderKeyValue, listKeys, type ApiKeyProvider
} from './apiKeys';
import { CHAT_PAY_WITH_CHANGED } from './chatPayWith';
import { getLocalOwner } from './localOwner';
import { onReturn } from './resume';
import { SOURCE_GOVERNANCE_CHANGED, isProviderEnabled } from './sourceGovernance';
import { PROVIDER_LAG_MS, RECENT_COSTS, reconcileSpends, type CountedSpend } from './spendLedger';

// ── Which keys there are ─────────────────────────────────────────────────────

export interface SourceCredential {
  /** `openrouter/local:1a2b3c4d`, `deepseek/account:x9y8`, `openrouter/platform`. */
  id: string;
  provider: BalanceProvider;
  where: 'device' | 'account' | 'platform';
  /** The last characters, as Settings shows them ('' for DreamStream's own keys). */
  tail: string;
  /** The name the person gave the key ('' when they gave none). */
  name: string;
  /** This device's record of the key, to switch to it. */
  keyId?: string;
  /** The key this provider's requests go out with from here. */
  inUse: boolean;
  /** Its provider is turned off in Settings. */
  off: boolean;
  /** The last check of the key itself said it is not accepted. */
  invalid: boolean;
}

export const localScope = (key: string): string => `local:${hashString(key)}`;
const accountScope = (suffix: string): string => `account:${suffix}`;
export const credentialId = (provider: BalanceProvider, scope: string): string => `${provider}/${scope}`;
export const platformCredential = (provider: BalanceProvider): SourceCredential => ({
  id: credentialId(provider, 'platform'), provider, where: 'platform', tail: '', name: '', inUse: true, off: false, invalid: false
});

/** A name worth showing: not the one the app gives a key nobody named. */
const ownName = (label: string, provider: ApiKeyProvider): string => {
  const plain = label.trim();
  return !plain || plain === `${PROVIDER_META[provider].label} key` || plain === `Imported ${PROVIDER_META[provider].label} key` ? '' : plain;
};

/** Every key of the person, in the app's provider order; the one in use first within a provider. Never the key itself. */
export function listSourceCredentials(): SourceCredential[] {
  const out: SourceCredential[] = [];
  const keys = listKeys();
  const account = getAccountKeyMeta();
  for (const provider of ALL_PROVIDERS) {
    const off = !isProviderEnabled(provider);
    const inUse = getProviderKeyValue(provider)?.trim() || null;
    const rows = new Map<string, SourceCredential>();
    const add = (value: string, more: Partial<SourceCredential>) => {
      const id = credentialId(provider, localScope(value));
      if (!rows.has(id)) {
        rows.set(id, { id, provider, where: 'device', tail: value.slice(-4), name: '', inUse: value === inUse, off, invalid: false, ...more });
      }
    };
    for (const key of keys) {
      if (key.provider !== provider || !key.key.trim()) continue;
      add(key.key.trim(), { keyId: key.id, name: ownName(key.label, provider), invalid: key.validation === 'invalid' });
    }
    // A key an older version of the app stored on its own is still the one that is sent.
    if (inUse) add(inUse, {});
    const list = [...rows.values()].sort((a, b) => Number(b.inUse) - Number(a.inUse));
    const saved = account.find((entry) => entry.provider === provider && typeof entry.suffix === 'string' && entry.suffix);
    // The account keeps a copy of the key in use: the same last characters are the same key, listed once.
    if (saved && !list.some((row) => row.tail === saved.suffix.slice(-4))) {
      list.push({
        id: credentialId(provider, accountScope(saved.suffix)), provider, where: 'account',
        tail: saved.suffix.slice(-4), name: '', inUse: !inUse, off, invalid: false
      });
    }
    out.push(...list);
  }
  return out;
}

let listed: readonly SourceCredential[] | null = null;
const CREDENTIAL_EVENTS = [API_KEYS_CHANGED, SOURCE_GOVERNANCE_CHANGED, CHAT_PAY_WITH_CHANGED, 'storage'] as const;
const credentialListeners = new Set<() => void>();
const credentialsMoved = () => {
  listed = null;
  forgetGone();
  credentialListeners.forEach((l) => l());
};
const subscribeCredentials = (listener: () => void): (() => void) => {
  if (!credentialListeners.size) {
    listed = null;
    for (const name of CREDENTIAL_EVENTS) window.addEventListener(name, credentialsMoved);
  }
  credentialListeners.add(listener);
  return () => {
    credentialListeners.delete(listener);
    if (!credentialListeners.size) for (const name of CREDENTIAL_EVENTS) window.removeEventListener(name, credentialsMoved);
  };
};
const listedCredentials = () => (listed ??= listSourceCredentials());

/** The person's keys, followed live (added, switched, removed, a provider turned on or off, here or in another tab). */
export const useSourceCredentials = (): readonly SourceCredential[] =>
  useSyncExternalStore(subscribeCredentials, listedCredentials, listedCredentials);

// ── What is left on them ─────────────────────────────────────────────────────

export type SourceReadingState = 'idle' | 'checking' | 'ready' | 'unavailable' | 'unsupported' | 'missing';

export interface SourceReading {
  /** The part of the id after the provider ('' when there is nothing). */
  scope: string;
  state: SourceReadingState;
  /** The newest provider reading for this credential (kept through a failed refresh). */
  report: ProviderBalanceReport | null;
  /** The provider said the key is not accepted, last time it was asked. */
  refused: boolean;
  /** Spent since that reading, counted here; settled by the next one. */
  counted: readonly CountedSpend[];
  /** The known costs of the last answers this key paid for, newest last. */
  costs: readonly number[];
  /** Something may have been spent whose amount nobody told us (a stopped answer): the figure may be a little high. */
  unsure: boolean;
}

export const NO_READING: SourceReading = Object.freeze({
  scope: '', state: 'idle', report: null, refused: false, counted: [], costs: [], unsure: false
}) as SourceReading;

/** What a reading keeps for itself: when it was last asked for, and whether another look is owed (taken when somebody comes back or opens it). */
interface Track {
  askedAt: number;
  unsureAt: number;
  timer?: ReturnType<typeof setTimeout>;
  due: number;
  owed: boolean;
}

const readings = new Map<string, SourceReading>();
const tracks = new Map<string, Track>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
let owner: string | null = null;
let stopReturns: (() => void) | null = null;

const emit = () => listeners.forEach((l) => l());
const put = (id: string, next: SourceReading) => {
  readings.set(id, next);
  emit();
};
const trackOf = (id: string): Track => {
  let track = tracks.get(id);
  if (!track) tracks.set(id, (track = { askedAt: 0, unsureAt: 0, due: 0, owed: false }));
  return track;
};
/** Another look is owed, and enough time has passed for it to bring anything new. */
const owes = (track: Track | undefined): boolean => track?.owed === true && Date.now() - track.askedAt >= READ_GAP_MS;
const drop = (id: string) => {
  const track = tracks.get(id);
  if (track?.timer) clearTimeout(track.timer);
  tracks.delete(id);
  readings.delete(id);
};
const forgetAll = () => {
  for (const id of new Set([...readings.keys(), ...tracks.keys()])) drop(id);
  inflight.clear();
};

/** A key that is no longer here takes its reading with it. DreamStream's own keys stay until the account changes. */
function forgetGone(): void {
  if (!readings.size && !tracks.size) return;
  const here = new Set(listSourceCredentials().map((c) => c.id));
  let gone = false;
  for (const id of new Set([...readings.keys(), ...tracks.keys()])) {
    if (id.endsWith('/platform') || here.has(id)) continue;
    drop(id);
    gone = true;
  }
  if (gone) emit();
}

const forOwner = (next: string) => {
  if (owner !== null && owner !== next) forgetAll();
  owner = next;
};

export const readingOf = (id: string | null | undefined): SourceReading => (id ? readings.get(id) ?? NO_READING : NO_READING);
export const subscribeReadings = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useSourceReading = (id: string | null | undefined): SourceReading =>
  useSyncExternalStore(subscribeReadings, () => readingOf(id), () => NO_READING);

/** Whether this provider can be asked at all (the others only show a balance on their own page). */
export const reportsBalance = (provider: BalanceProvider): boolean => PROVIDER_BALANCE_CAPABILITIES[provider] !== 'dashboard';

export interface ReadSource {
  ownerId: string;
  id: string;
  provider: BalanceProvider;
  read: (signal: AbortSignal) => Promise<ProviderBalanceReport>;
  /** Asked when the answer is here: false drops it (the key was removed or switched meanwhile). */
  stillHere: () => boolean;
  force?: boolean;
}

const scopeOf = (id: string): string => id.slice(id.indexOf('/') + 1);

/** A provider's answer replaces what was known, and settles the spends it has caught up with. */
const settle = (id: string, report: ProviderBalanceReport): SourceReading => {
  const before = readingOf(id);
  const track = trackOf(id);
  const now = Date.now();
  if (report.status !== 'reported') {
    const state = report.status === 'unsupported' || report.status === 'missing' ? report.status : 'unavailable';
    return { ...before, scope: scopeOf(id), state, refused: report.refused === true };
  }
  if (before.report && before.report.checkedAt > report.checkedAt) return { ...before, state: 'ready', refused: false };
  return {
    ...before,
    scope: scopeOf(id),
    state: 'ready',
    report,
    refused: false,
    counted: reconcileSpends(before.report, report, before.counted, now),
    // An amount nobody told us is in the provider's figure once it has had time to arrive there.
    unsure: before.unsure && now - track.unsureAt < PROVIDER_LAG_MS / 2
  };
};

/**
 * Ask the provider what is left. Without `force`, only when there is no reading, it is older than 15 minutes, or it had
 * not caught up with an answer yet. Several views asking at once share one request. A failure keeps the last reading with its own time. Never throws.
 */
export function readSource({ ownerId, id, provider, read, stillHere, force }: ReadSource): Promise<void> {
  forOwner(ownerId);
  const current = readingOf(id);
  if (!force && current.report && balanceIsFresh(current.report) && !owes(tracks.get(id))) return Promise.resolve();
  const running = inflight.get(id);
  if (running) return running;
  if (!reportsBalance(provider)) return Promise.resolve();
  const track = trackOf(id);
  if (track.timer) clearTimeout(track.timer);
  Object.assign(track, { timer: undefined, owed: false, askedAt: Date.now() });
  put(id, { ...current, scope: scopeOf(id), state: 'checking' });
  const controller = new AbortController();
  const wanted = () => owner === ownerId && inflight.get(id) === promise && stillHere();
  // Started inside a promise so a read that throws at once still lands in the catch: this never throws.
  const promise: Promise<void> = Promise.resolve()
    .then(() => read(controller.signal))
    .then((report) => {
      if (!wanted()) return;
      put(id, settle(id, report));
      const next = readingOf(id);
      // The provider had not caught up. The figure stays right, counted here; the next return, view or answer asks again.
      track.owed = next.state === 'ready' && (next.counted.length > 0 || next.unsure);
    })
    .catch(() => {
      if (!wanted()) return;
      put(id, { ...readingOf(id), scope: scopeOf(id), state: 'unavailable' });
      // Something was spent and the provider could not be asked: ask when the person, or the connection, is back.
      const { counted, unsure } = readingOf(id);
      if (counted.length || unsure) trackOf(id).owed = true;
    })
    .finally(() => {
      if (inflight.get(id) === promise) inflight.delete(id);
    });
  inflight.set(id, promise);
  return promise;
}

/** Ask about one of the listed credentials. */
export function refreshCredential(ownerId: string | null | undefined, credential: SourceCredential, opts: { force?: boolean } = {}): Promise<void> {
  if (!ownerId || credential.off) return Promise.resolve();
  const { id, provider, where } = credential;
  return readSource({
    ownerId, id, provider, force: opts.force,
    read: async (signal) => {
      if (where === 'platform') return (await refreshPlatformBalance(ownerId, provider, signal)).report;
      if (where === 'account') return (await checkPersonalProviderBalance(ownerId, provider as ApiKeyProvider, signal, null)).report;
      const key = deviceKey(id, provider as ApiKeyProvider);
      if (!key) throw new Error('Key gone');
      return (await checkPersonalProviderBalance(ownerId, provider as ApiKeyProvider, signal, key)).report;
    },
    stillHere: () => where === 'platform' || listSourceCredentials().some((c) => c.id === id)
  });
}

/** The key behind a device credential, looked up at the moment of the request. */
const deviceKey = (id: string, provider: ApiKeyProvider): string | null => {
  const values = [...listKeys().filter((k) => k.provider === provider).map((k) => k.key.trim()), getProviderKeyValue(provider)?.trim() ?? ''];
  return values.find((value) => value && credentialId(provider, localScope(value)) === id) ?? null;
};

/** A reading another view just took: it is this one's too, when it is newer. */
export function seedReading(id: string, report: ProviderBalanceReport, ownerId?: string): void {
  if (report.status !== 'reported') return;
  if (ownerId) forOwner(ownerId);
  const current = readingOf(id);
  if (current.report && current.report.checkedAt >= report.checkedAt) return;
  const next = settle(id, report);
  put(id, { ...next, state: inflight.has(id) ? 'checking' : 'ready' });
}

// ── After an answer ──────────────────────────────────────────────────────────

/** The provider is given this long to write an answer down before it is asked. */
export const SETTLE_MS = 20_000;
/** The server keeps a reading for a minute, so asking sooner would only bring the same one back. */
export const READ_GAP_MS = 61_000;

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** The owed looks, taken when the person is back (nobody is watching the figure while the tab is hidden). */
const readOwed = () => {
  for (const [id, track] of tracks) if (owes(track)) void readNow(id);
};

const readNow = (id: string): Promise<void> => {
  const ownerId = getLocalOwner() ?? owner;
  const credential = id.endsWith('/platform')
    ? platformCredential(id.slice(0, id.indexOf('/')) as BalanceProvider)
    : listSourceCredentials().find((c) => c.id === id);
  if (!ownerId || !credential) return Promise.resolve();
  return refreshCredential(ownerId, credential, { force: true });
};

/** One look at `at` (never sooner than a minute after the last). One-shot: a new answer moves it, nothing repeats it. */
function askLater(id: string, at: number): void {
  const track = trackOf(id);
  const now = Date.now();
  const due = Math.max(at, track.askedAt + READ_GAP_MS);
  // Answers in quick succession share the look that is already coming.
  if (track.timer && track.due >= due) return;
  if (track.timer) clearTimeout(track.timer);
  stopReturns ??= onReturn(readOwed, { lane: 'later' });
  track.due = due;
  track.timer = setTimeout(() => {
    track.timer = undefined;
    if (hidden()) track.owed = true;
    else void readNow(id);
  }, due - now);
  (track.timer as { unref?: () => void }).unref?.();
}

/** Count what an answer spent on a credential; null when nobody said how much. */
export function noteSpend(id: string, provider: BalanceProvider, usd: number | null, estimated = false): void {
  if (usd !== null && !(Number.isFinite(usd) && usd > 0)) return; // a free answer changes nothing
  const current = readingOf(id);
  const track = trackOf(id);
  const at = Date.now();
  if (usd === null) track.unsureAt = at;
  put(id, {
    ...current,
    scope: scopeOf(id),
    ...(usd === null
      ? { unsure: true }
      : {
          // With no reading yet there is nothing to take it off: the first one will already include it.
          counted: current.report ? [...current.counted, { at, usd, ...(estimated ? { estimated: true as const } : {}) }] : current.counted,
          costs: [...current.costs, usd].slice(-RECENT_COSTS)
        })
  });
  // A spend nobody put a figure on is only known once it has reached the provider's.
  if (reportsBalance(provider)) askLater(id, at + (usd === null ? PROVIDER_LAG_MS / 2 : SETTLE_MS));
}

/** The parts of an answer that say who paid and how much. */
export interface AnswerReceipt {
  source?: string;
  usage?: { providerCostUsd?: number };
  billing?: { byokBypass?: boolean; governed?: boolean; settled?: { providerCostUsd?: number } };
  attempts?: readonly ChatAttempt[];
}

const amount = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

export interface TurnSpend {
  /** The answer arrived, with its receipt (AnswerReceipt). One that does not say what it cost is looked up instead. */
  answered: (answer: object) => void;
  /**
   * The turn is over without anything to count (stopped, cut): one a model had begun may have cost something, which is
   * looked up. So is an answer picked up later, which another page may have counted: its receipt says on which key.
   */
  ended: (begun: boolean, answer?: object) => void;
}

/**
 * Follow one chat turn's spending. Taken when the message is sent, so an answer is counted on the key it was sent with
 * even when the person switches keys while it is being written. `admin`: answers on DreamStream's own keys count too,
 * for the admin who can see those; a governed person's usage has no amounts and is never counted here.
 */
export function followTurnSpend(opts: { source?: string | null; own: boolean; admin?: boolean }): TurnSpend {
  const sentWith = new Map<string, string>(listSourceCredentials().filter((c) => c.inUse && !c.off).map((c) => [c.provider, c.id]));
  let done = false;
  const idFor = (provider: string, own: boolean): string | undefined =>
    own ? sentWith.get(provider) : opts.admin && provider in PROVIDER_BALANCE_CAPABILITIES ? credentialId(provider as BalanceProvider, 'platform') : undefined;
  const note = (provider: string, own: boolean, usd: number | null, estimated = false) => {
    const id = idFor(provider, own);
    if (id) noteSpend(id, provider as BalanceProvider, usd, estimated);
  };
  const read = (answer: object) => {
    const { source, usage, billing, attempts } = answer as AnswerReceipt;
    const by = [...(attempts ?? [])].reverse().find((a) => a.ok);
    const own = billing ? billing.byokBypass === true : by ? by.byok === true : opts.own;
    return {
      provider: source || by?.provider || opts.source || 'openrouter',
      own,
      counts: own || !billing?.governed,
      said: amount(usage?.providerCostUsd),
      settled: amount(billing?.settled?.providerCostUsd)
    };
  };
  return {
    answered: (answer) => {
      if (done) return;
      done = true;
      const { provider, own, counts, said, settled } = read(answer);
      if (counts) note(provider, own, said ?? settled, said === null && settled !== null);
    },
    ended: (begun, answer) => {
      if (done || !begun) return;
      done = true;
      const { provider, own, counts, said, settled } = read(answer ?? {});
      if (counts && (said ?? settled) !== 0) note(provider, own, null);
    }
  };
}

/** Test hook: forget every reading and pending look. */
export const __resetSourceBalances = (): void => {
  forgetAll();
  owner = null;
  listed = null;
  stopReturns?.();
  stopReturns = null;
  emit();
};
