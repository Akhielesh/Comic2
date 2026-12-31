// Per-provider usage metering + budget guardrails for upstream data connectors.
//
// WHY: the AI agent decides when to call tools, so without a server-side governor a
// runaway loop (or a hot user) can silently burn a free-tier quota (Tavily 1k/mo,
// CoinGecko 10k/mo, …) or hammer fair-use endpoints. Every upstream fetch is
// metered by hostname → provider, checked against per-minute and per-day budgets (the check
// reserves the call, so concurrent requests cannot overshoot), and counted (ok/error) so
// anomalies are visible in the dashboard and the logs.
//
// Budgets are deliberately set UNDER each provider's documented free-tier limits
// (June 2026 audit). Override any of them without a deploy via the PROVIDER_BUDGETS
// env var: JSON like {"tavily":{"perMin":10,"perDay":20}}.
//
// In-process and best-effort (resets on restart) — a guardrail, not billing-grade
// accounting. When a budget is hit the tool degrades to its next provider or an
// honest "budget reached" notice instead of calling upstream.

import { randomUUID } from 'node:crypto';
import { currentAccountId } from './accountContext.js';

// Matched against the URL's HOST only (never its path or query string): user text ends up in
// query strings — a Foursquare search for "pizza bing.com", a YouTube search for "api.tavily.com" —
// and must never move a call into another provider's budget (or out of its own).
const HOST_TO_PROVIDER: [RegExp, string][] = [
  [/(^|\.)api\.tavily\.com$/, 'tavily'],
  [/(^|\.)api\.search\.brave\.com$/, 'brave'],
  [/(^|\.)google\.serper\.dev$/, 'serper'],
  [/(^|\.)googleapis\.com$/, 'google-cse'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)bing\.com$/, 'bing-scrape'],
  [/(^|\.)wikipedia\.org$/, 'wikipedia'],
  [/^commons\.wikimedia\.org$/, 'wikipedia'],
  [/^(www\.)?wikidata\.org$/, 'wikidata'],
  [/(^|\.)api\.met\.no$/, 'metno'],
  [/(^|\.)open-meteo\.com$/, 'open-meteo'],
  [/(^|\.)nominatim\.openstreetmap\.org$/, 'nominatim'],
  [/(^|\.)coingecko\.com$/, 'coingecko'],
  [/(^|\.)frankfurter\.(app|dev)$/, 'frankfurter'], // .dev since the move; one budget for both addresses
  [/(^|\.)finance\.yahoo\.com$|(^|\.)fc\.yahoo\.com$/, 'yahoo'],
  [/(^|\.)stooq\.com$/, 'stooq'],
  [/(^|\.)data\.alpaca\.markets$/, 'alpaca'],
  [/(^|\.)ipinfo\.io$/, 'ipinfo'],
  [/(^|\.)aviationstack\.com$/, 'aviationstack'],
  [/^r\.jina\.ai$/, 'jina-reader'],
  [/(^|\.)overpass-api\.de$|^overpass\.kumi\.systems$/, 'overpass'],
  [/^routing\.openstreetmap\.de$/, 'osrm'],
  [/(^|\.)foursquare\.com$/, 'foursquare']
];

/**
 * Meter key for a user/model-supplied page (reader mode, link unfurl, research reads): its own
 * per-host politeness bucket, never a named provider's — a page URL that merely CONTAINS
 * "api.tavily.com" or "foursquare.com" must not spend (or exhaust) that provider's budget.
 */
export const PAGE_PROVIDER_PREFIX = 'page:';
export const pageProviderFor = (url: string): string => {
  try {
    return `${PAGE_PROVIDER_PREFIX}${new URL(url).hostname.toLowerCase()}`;
  } catch {
    return `${PAGE_PROVIDER_PREFIX}unknown`;
  }
};
/** Page hosts tracked at once (oldest dropped first): anonymous reads of many hosts stay bounded. */
const MAX_PAGE_HOSTS = 500;
/** Account deltas for page hosts are summed under one name so the usage log never grows per host. */
const PAGE_ACCOUNT_PROVIDER = 'web-page';

export const providerForUrl = (url: string): string => {
  // SEARXNG_URL is user-configured, so match it explicitly before the host table.
  const sx = process.env.SEARXNG_URL;
  if (sx && url.startsWith(sx.replace(/\/$/, ''))) return 'searxng';
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'unknown';
  }
  const host = u.hostname.toLowerCase();
  // The YouTube Data API shares the googleapis.com host with Custom Search: its path decides, so
  // a video search never spends (or is blocked by) the search budget.
  if (/^(www|youtube)\.googleapis\.com$/.test(host) && u.pathname.startsWith('/youtube/')) return 'youtube';
  for (const [re, name] of HOST_TO_PROVIDER) if (re.test(host)) return name;
  return host;
};

export interface ProviderBudget {
  perMin: number;
  perDay: number;
}

// Defaults sit under the documented free-tier limits with headroom for bursts.
const DEFAULT_BUDGETS: Record<string, ProviderBudget> = {
  searxng: { perMin: 60, perDay: 5000 }, // self-hosted — generous but bounded
  tavily: { perMin: 10, perDay: 35 }, // 1,000 credits/mo ≈ 33/day
  brave: { perMin: 10, perDay: 33 }, // $5 credit ≈ 1,000/mo
  serper: { perMin: 10, perDay: 50 }, // 2,500 one-time credits — spend slowly
  'google-cse': { perMin: 10, perDay: 90 }, // 100/day free
  duckduckgo: { perMin: 20, perDay: 1500 }, // scrape politeness
  'bing-scrape': { perMin: 10, perDay: 500 },
  wikipedia: { perMin: 60, perDay: 5000 },
  wikidata: { perMin: 30, perDay: 1000 }, // country facts: up to 6 calls a look-up (cached a day); Wikimedia API etiquette
  metno: { perMin: 60, perDay: 8000 }, // TOS soft cap 20 req/s — stay far under
  'open-meteo': { perMin: 20, perDay: 300 }, // non-commercial fallback — keep small
  nominatim: { perMin: 30, perDay: 2000 }, // TOS asks ~1 req/s
  coingecko: { perMin: 10, perDay: 300 }, // demo 10k/mo ≈ 330/day
  frankfurter: { perMin: 60, perDay: 4000 },
  yahoo: { perMin: 60, perDay: 5000 }, // unofficial — politeness cap
  stooq: { perMin: 30, perDay: 2000 },
  alpaca: { perMin: 150, perDay: 20000 }, // plan allows ~200/min
  ipinfo: { perMin: 60, perDay: 5000 },
  // Paid HTTPS plans only, each with a monthly quota; a pinned flight tile reads again on each visit after 5 minutes.
  // Kept small on purpose: raise it with PROVIDER_BUDGETS to match the plan.
  aviationstack: { perMin: 5, perDay: 30 },
  'jina-reader': { perMin: 15, perDay: 400 }, // anonymous tier ~20 rpm/IP — stay under
  overpass: { perMin: 6, perDay: 500 }, // public instances rate-limit busy IPs hard
  osrm: { perMin: 20, perDay: 1500 }, // FOSSGIS demo server — fair use
  foursquare: { perMin: 20, perDay: 300 }, // keyed Places API: protect the account's free calls
  youtube: { perMin: 10, perDay: 80 } // Data API: 10,000 units/day, search = 100 units → 100/day max
};
/** Display names for account analytics. Unknown hosts may contain private workspace names. */
export const isKnownConnectorProvider = (provider: string): boolean =>
  provider === PAGE_ACCOUNT_PROVIDER || Object.hasOwn(DEFAULT_BUDGETS, provider);

const FALLBACK_BUDGET: ProviderBudget = { perMin: 60, perDay: 3000 };

let envOverrides: Record<string, Partial<ProviderBudget>> | null = null;
const budgetFor = (provider: string): ProviderBudget => {
  if (envOverrides === null) {
    try {
      envOverrides = process.env.PROVIDER_BUDGETS ? JSON.parse(process.env.PROVIDER_BUDGETS) : {};
    } catch {
      envOverrides = {};
    }
  }
  const base = DEFAULT_BUDGETS[provider] || FALLBACK_BUDGET;
  const o = envOverrides?.[provider];
  return { perMin: o?.perMin ?? base.perMin, perDay: o?.perDay ?? base.perDay };
};

/**
 * The guardrail budget for a provider that has one configured (a DEFAULT_BUDGETS entry
 * or a PROVIDER_BUDGETS override) — null for unknown hosts that only get the generic
 * fallback. Read-only; used by the admin cost centre to show calls vs budget.
 */
export const getConfiguredProviderBudget = (provider: string): ProviderBudget | null => {
  const budget = budgetFor(provider); // also loads envOverrides on first use
  return DEFAULT_BUDGETS[provider] || envOverrides?.[provider] ? budget : null;
};

interface ProviderStat {
  dayKey: string;
  dayCalls: number;
  dayErrors: number;
  blockedToday: number;
  minuteStamps: number[]; // call timestamps within the rolling minute
  lastCallAt: number;
  lastErrorAt: number;
  warned80: boolean;
}

const stats = new Map<string, ProviderStat>();
const dayKey = (now: number): string => new Date(now).toISOString().slice(0, 10);

// ---------------------------------------------------------------- cloud sink -----
// Account-wise usage, persisted to Supabase. We accumulate DELTAS per
// (account, provider, day) in memory and append them to provider_usage_log every
// flush — append-only inserts are race-free across instances/restarts; daily
// totals come from the provider_usage_daily view (SUM over deltas). Fully
// best-effort: no admin client / table → counted in memory only, never throws.
interface UsageDelta {
  id: string;
  account_id: string;
  provider: string;
  day: string;
  calls: number;
  errors: number;
  blocked: number;
}
const pendingDeltas = new Map<string, UsageDelta>();
// Freeze the batch once a write starts. A timeout can mean the database already
// inserted it, so every retry must keep the same row IDs and unchanged totals.
let retryBatch: UsageDelta[] = [];
let flushInFlight: Promise<void> | null = null;
const FLUSH_MS = 60_000;
let flusher: ReturnType<typeof setInterval> | null = null;
let cloudSink: ((rows: UsageDelta[]) => Promise<void>) | null = null;

/** Wire the cloud persistence sink (called once at server start; absent in tests). */
export const setUsageCloudSink = (sink: (rows: UsageDelta[]) => Promise<void>): void => {
  cloudSink = sink;
  if (!flusher) {
    flusher = setInterval(() => void flushUsageDeltas(), FLUSH_MS);
    flusher.unref?.();
  }
};

const persistUsageDeltas = async (sink: (rows: UsageDelta[]) => Promise<void>): Promise<void> => {
  try {
    if (retryBatch.length) {
      await sink(retryBatch);
      retryBatch = [];
    }
    if (pendingDeltas.size) {
      retryBatch = [...pendingDeltas.values()];
      pendingDeltas.clear();
      await sink(retryBatch);
      retryBatch = [];
    }
  } catch {
    console.warn('[provider-usage] cloud flush failed; will retry');
  }
};

export const flushUsageDeltas = (): Promise<void> => {
  if (flushInFlight) return flushInFlight;
  if (!cloudSink || (!retryBatch.length && !pendingDeltas.size)) return Promise.resolve();
  flushInFlight = persistUsageDeltas(cloudSink).finally(() => { flushInFlight = null; });
  return flushInFlight;
};

const noteAccountDelta = (meterKey: string, now: number, field: 'calls' | 'errors' | 'blocked', by: 1 | -1 = 1): void => {
  const provider = meterKey.startsWith(PAGE_PROVIDER_PREFIX) ? PAGE_ACCOUNT_PROVIDER : meterKey;
  const account = currentAccountId() || 'anon';
  const day = dayKey(now);
  const key = `${account}|${provider}|${day}`;
  let d = pendingDeltas.get(key);
  if (by < 0) {
    if (d && d[field] > 0) d[field] -= 1; // a release never takes a flushed row below zero
    return;
  }
  if (!d) {
    d = { id: randomUUID(), account_id: account, provider, day, calls: 0, errors: 0, blocked: 0 };
    pendingDeltas.set(key, d);
  }
  d[field] += 1;
};

let pageHosts = 0;

const statFor = (provider: string, now: number): ProviderStat => {
  let s = stats.get(provider);
  const dk = dayKey(now);
  if (!s) {
    if (provider.startsWith(PAGE_PROVIDER_PREFIX)) {
      if (pageHosts >= MAX_PAGE_HOSTS) {
        for (const key of stats.keys()) {
          if (key.startsWith(PAGE_PROVIDER_PREFIX)) {
            stats.delete(key); // Map order = first seen: the oldest page host goes
            pageHosts -= 1;
            break;
          }
        }
      }
      pageHosts += 1;
    }
    s = { dayKey: dk, dayCalls: 0, dayErrors: 0, blockedToday: 0, minuteStamps: [], lastCallAt: 0, lastErrorAt: 0, warned80: false };
    stats.set(provider, s);
  }
  if (s.dayKey !== dk) {
    // New UTC day — reset the daily window.
    s.dayKey = dk;
    s.dayCalls = 0;
    s.dayErrors = 0;
    s.blockedToday = 0;
    s.warned80 = false;
  }
  s.minuteStamps = s.minuteStamps.filter((t) => now - t < 60_000);
  return s;
};

export class ProviderBudgetError extends Error {
  constructor(public provider: string, public window: 'minute' | 'day') {
    super(`Provider budget reached for ${provider} (${window} cap) — skipping upstream call to protect the quota.`);
    this.name = 'ProviderBudgetError';
  }
}

/**
 * Throws ProviderBudgetError when the call would exceed the provider's budget; otherwise
 * RESERVES the call (counted in the minute window and the day) before anything is sent, so
 * concurrent callers each see the calls already in flight — N parallel requests can never all
 * pass at the same count. Every check is followed by the request it admitted (or by
 * releaseProviderReservation when the caller ends up not sending one). `provider` overrides
 * the URL lookup (pageProviderFor for user-supplied pages).
 */
export const assertProviderBudget = (url: string, now = Date.now(), provider = providerForUrl(url)): void => {
  const s = statFor(provider, now);
  const b = budgetFor(provider);
  if (s.minuteStamps.length >= b.perMin) {
    s.blockedToday += 1;
    noteAccountDelta(provider, now, 'blocked');
    console.warn(`[provider-usage] BLOCKED ${provider}: per-minute budget (${b.perMin}) reached`);
    throw new ProviderBudgetError(provider, 'minute');
  }
  if (s.dayCalls >= b.perDay) {
    s.blockedToday += 1;
    noteAccountDelta(provider, now, 'blocked');
    console.warn(`[provider-usage] BLOCKED ${provider}: daily budget (${b.perDay}) reached`);
    throw new ProviderBudgetError(provider, 'day');
  }
  s.minuteStamps.push(now);
  s.dayCalls += 1;
  noteAccountDelta(provider, now, 'calls');
  // One log line when a provider crosses 80% of its daily budget — the early-warning
  // anomaly signal ("why is the agent calling CoinGecko 250×today?").
  if (!s.warned80 && s.dayCalls >= b.perDay * 0.8) {
    s.warned80 = true;
    console.warn(`[provider-usage] ${provider} at ${s.dayCalls}/${b.perDay} daily calls (80%+) — check for runaway usage`);
  }
};

/**
 * Give back a reservation assertProviderBudget made for a request that was never sent (e.g. a
 * keyed search provider that skipped because it has no key).
 */
export const releaseProviderReservation = (url: string, now = Date.now(), provider = providerForUrl(url)): void => {
  const s = stats.get(provider);
  if (!s) return;
  if (s.dayKey === dayKey(now) && s.dayCalls > 0) s.dayCalls -= 1;
  s.minuteStamps.pop();
  noteAccountDelta(provider, now, 'calls', -1);
};

/**
 * Record how an admitted call ended (after the fetch resolves/throws). The call itself was
 * already counted when assertProviderBudget reserved it; this adds the outcome.
 */
export const noteProviderCall = (url: string, ok: boolean, now = Date.now(), provider = providerForUrl(url)): void => {
  const s = statFor(provider, now);
  s.lastCallAt = now;
  if (!ok) {
    s.dayErrors += 1;
    s.lastErrorAt = now;
    noteAccountDelta(provider, now, 'errors');
  }
};

/** Convenience wrapper: budget-check, run, record. */
export const withProviderMeter = async <T>(url: string, run: () => Promise<T>): Promise<T> => {
  assertProviderBudget(url);
  try {
    const out = await run();
    noteProviderCall(url, true);
    return out;
  } catch (err) {
    if (!(err instanceof ProviderBudgetError)) noteProviderCall(url, false);
    throw err;
  }
};

export type ProviderHealth = 'ok' | 'hot' | 'failing' | 'near-cap' | 'capped';

export interface ProviderUsageRow {
  provider: string;
  todayCalls: number;
  todayErrors: number;
  blockedToday: number;
  lastMinute: number;
  perMin: number;
  perDay: number;
  /** 0–100, share of the daily budget used. */
  dayUsedPct: number;
  lastCallAt?: string;
  health: ProviderHealth;
}

/** Snapshot for the dashboard/ops endpoint — counts only, never keys or queries. */
export const getProviderUsageSnapshot = (now = Date.now()): ProviderUsageRow[] => {
  const rows: ProviderUsageRow[] = [];
  for (const [provider] of stats) {
    if (provider.startsWith(PAGE_PROVIDER_PREFIX)) continue; // per-host politeness buckets, not provider quotas
    const s = statFor(provider, now);
    const b = budgetFor(provider);
    const lastMinute = s.minuteStamps.length;
    const dayUsedPct = Math.min(100, Math.round((s.dayCalls / b.perDay) * 100));
    const errRatio = s.dayCalls >= 5 ? s.dayErrors / s.dayCalls : 0;
    const health: ProviderHealth =
      s.dayCalls >= b.perDay
        ? 'capped'
        : dayUsedPct >= 80
          ? 'near-cap'
          : errRatio >= 0.5
            ? 'failing'
            : lastMinute >= b.perMin * 0.8
              ? 'hot'
              : 'ok';
    rows.push({
      provider,
      todayCalls: s.dayCalls,
      todayErrors: s.dayErrors,
      blockedToday: s.blockedToday,
      lastMinute,
      perMin: b.perMin,
      perDay: b.perDay,
      dayUsedPct,
      lastCallAt: s.lastCallAt ? new Date(s.lastCallAt).toISOString() : undefined,
      health
    });
  }
  return rows.sort((a, b2) => b2.todayCalls - a.todayCalls);
};

/** Test hook. */
export const __resetProviderUsage = (): void => {
  stats.clear();
  pageHosts = 0;
  pendingDeltas.clear();
  retryBatch = [];
  envOverrides = null;
};

/** Test/inspection hook for the un-flushed account deltas. */
export const __pendingUsageDeltas = (): UsageDelta[] => [...retryBatch, ...pendingDeltas.values()];
