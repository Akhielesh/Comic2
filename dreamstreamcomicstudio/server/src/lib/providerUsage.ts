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
// Several free plans count by the MONTH (MONTHLY_BUDGETS). The totals kept in memory here are read back
// once at start-up from the usage log (restoreProviderTotals), so a restart does not hand out the month a
// second time; knowing them also lets a quiet week leave a busy day more room. When they cannot be read,
// only the plain daily share is allowed.
//
// A guardrail, not billing-grade accounting. When a budget is hit the tool degrades to its next provider
// or an honest "budget reached" notice instead of calling upstream.

import { randomUUID } from 'node:crypto';
import { currentAccountId } from './accountContext.js';
import { __resetHostPace } from './hostPace.js';
import { __resetProviderRest } from './providerRest.js';

// Matched against the URL's HOST only (never its path or query string): user text ends up in
// query strings — a Foursquare search for "pizza bing.com", a YouTube search for "api.tavily.com" —
// and must never move a call into another provider's budget (or out of its own).
const HOST_TO_PROVIDER: [RegExp, string][] = [
  [/(^|\.)api\.tavily\.com$/, 'tavily'],
  [/(^|\.)api\.search\.brave\.com$/, 'brave'],
  [/(^|\.)google\.serper\.dev$/, 'serper'],
  [/^routes\.googleapis\.com$/, 'google-routes'],
  [/^api\.exa\.ai$/, 'exa'],
  [/^api\.openverse\.org$/, 'openverse'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)bing\.com$/, 'bing-scrape'],
  [/(^|\.)wikipedia\.org$/, 'wikipedia'],
  [/^commons\.wikimedia\.org$/, 'wikipedia'],
  [/(^|\.)wikivoyage\.org$/, 'wikivoyage'],
  [/^(www\.)?wikidata\.org$/, 'wikidata'],
  [/(^|\.)api\.met\.no$/, 'metno'],
  [/^api\.weather\.gov$/, 'nws'],
  [/(^|\.)open-meteo\.com$/, 'open-meteo'],
  [/^power\.larc\.nasa\.gov$/, 'nasa-power'],
  [/^data\.meteostat\.net$/, 'meteostat'],
  [/^www\.gov\.uk$/, 'govuk'],
  [/^cadataapi\.state\.gov$|^travel\.state\.gov$/, 'us-state'],
  [/^nagerholidays\.com$|^date\.nager\.at$/, 'nager'],
  [/(^|\.)nominatim\.openstreetmap\.org$/, 'nominatim'],
  [/(^|\.)coingecko\.com$/, 'coingecko'],
  [/(^|\.)frankfurter\.(dev|app)$/, 'frankfurter'],
  [/^cdn\.jsdelivr\.net$|^latest\.currency-api\.pages\.dev$/, 'exchange-api'],
  [/(^|\.)finance\.yahoo\.com$|(^|\.)fc\.yahoo\.com$/, 'yahoo'],
  [/(^|\.)data\.alpaca\.markets$/, 'alpaca'],
  [/^api\.stlouisfed\.org$/, 'fred'],
  [/^(home|api\.fiscaldata)\.treasury\.gov$/, 'us-treasury'],
  [/(^|\.)finnhub\.io$/, 'finnhub'],
  [/^(www|data)\.sec\.gov$/, 'sec-edgar'],
  [/^stats\.bis\.org$/, 'bis'],
  [/^www\.saferproducts\.gov$/, 'cpsc'],
  [/^api\.nhtsa\.gov$/, 'nhtsa'],
  [/^vpic\.nhtsa\.dot\.gov$/, 'nhtsa-vin'],
  [/^www\.fueleconomy\.gov$/, 'fueleconomy'],
  [/^api\.eia\.gov$/, 'eia'],
  [/^api\.fda\.gov$/, 'openfda'],
  [/^rxnav\.nlm\.nih\.gov$/, 'rxnorm'],
  [/^www\.fsis\.usda\.gov$/, 'fsis'],
  [/^ec\.europa\.eu$/, 'safety-gate'],
  [/^data\.food\.gov\.uk$/, 'uk-fsa'],
  [/^(catalog|api)\.shopify\.com$/, 'shopify-catalog'],
  [/^www\.cheapshark\.com$/, 'cheapshark'],
  [/^www\.fhfa\.gov$/, 'fhfa'],
  [/^www\.huduser\.gov$/, 'hud-user'],
  [/(^|\.)ipinfo\.io$/, 'ipinfo'],
  [/(^|\.)aviationstack\.com$/, 'aviationstack'],
  [/(^|\.)ignav\.com$/, 'ignav'],
  [/^api\.travelpayouts\.com$/, 'travelpayouts'],
  [/^r\.jina\.ai$/, 'jina-reader'],
  [/^news\.google\.com$/, 'google-news'],
  [/(^|\.)gdeltproject\.org$/, 'gdelt'],
  [/(^|\.)overpass-api\.de$|^overpass\.(kumi\.systems|private\.coffee)$|^maps\.mail\.ru$/, 'overpass'],
  [/^routing\.openstreetmap\.de$/, 'osrm'],
  [/^mcp\.ferryhopper\.com$/, 'ferryhopper'],
  [/(^|\.)foursquare\.com$/, 'foursquare'],
  [/(^|\.)liteapi\.travel$/, 'liteapi'],
  [/^serpapi\.com$/, 'serpapi'],
  [/^ll\.thespacedevs\.com$/, 'launch-library'],
  [/^services\.swpc\.noaa\.gov$/, 'noaa-swpc'],
  [/^celestrak\.org$/, 'celestrak'],
  [/^api\.tvmaze\.com$/, 'tvmaze'],
  [/^openlibrary\.org$/, 'openlibrary'],
  [/^librivox\.org$/, 'librivox'],
  [/^raw\.githubusercontent\.com$/, 'github-files'],
  [/^api\.tfl\.gov\.uk$/, 'tfl'],
  [/^transport\.opendata\.ch$/, 'opendata-ch'],
  [/^api\.entur\.io$/, 'entur'],
  [/^api\.crossref\.org$/, 'crossref'],
  [/^api\.openalex\.org$/, 'openalex'],
  [/^factchecktools\.googleapis\.com$/, 'google-factcheck'],
  [/^www\.themealdb\.com$/, 'themealdb'],
  [/^www\.thecocktaildb\.com$/, 'thecocktaildb']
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
  // The YouTube Data API shares its host with other Google services: its path decides.
  // Looking one video up by its id costs 1 unit where a search costs 100, so it has a budget of its own.
  if (/^(www|youtube)\.googleapis\.com$/.test(host) && u.pathname === '/youtube/v3/videos') return 'youtube-lookup';
  if (host === 'www.youtube.com' && u.pathname === '/oembed') return 'youtube-lookup';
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
  tavily: { perMin: 20, perDay: 30 }, // 1,000 credits a month (MONTHLY_BUDGETS)
  brave: { perMin: 20, perDay: 30 }, // $5 of credit a month ≈ 1,000 searches (MONTHLY_BUDGETS)
  exa: { perMin: 20, perDay: 18 }, // $10 of credit a month ≈ 580 searches with their text (MONTHLY_BUDGETS)
  serper: { perMin: 10, perDay: 50 }, // 2,500 one-time credits — spend slowly
  openverse: { perMin: 30, perDay: 1000 }, // openly licensed pictures; a registered app may ask 100 a minute, 10,000 a day
  duckduckgo: { perMin: 20, perDay: 1500 }, // scrape politeness
  'bing-scrape': { perMin: 10, perDay: 500 },
  wikipedia: { perMin: 60, perDay: 5000 },
  wikivoyage: { perMin: 60, perDay: 3000 }, // trip guides, cached a day; with wikipedia and wikidata under Wikimedia's 200 a minute
  wikidata: { perMin: 30, perDay: 1000 }, // country facts: up to 6 calls a look-up (cached a day); Wikimedia API etiquette
  metno: { perMin: 60, perDay: 8000 }, // TOS soft cap 20 req/s — stay far under
  nws: { perMin: 30, perDay: 3000 }, // official warnings in the United States; its limit is not published, so polite. Kept five minutes per place
  'open-meteo': { perMin: 20, perDay: 300 }, // non-commercial fallback — keep small
  'nasa-power': { perMin: 25, perDay: 1000 }, // no stated limit; users of it advise 30 a minute. Kept 30 days per place
  meteostat: { perMin: 90, perDay: 1500 }, // no stated limit; one place is 15 small files, kept 30 days
  govuk: { perMin: 60, perDay: 3000 }, // travel advice: 10 a second allowed; kept for hours
  'us-state': { perMin: 10, perDay: 200 }, // one list for every country, kept for hours
  nager: { perMin: 20, perDay: 500 }, // public holidays, kept a day; commercial use needs a sponsorship
  nominatim: { perMin: 50, perDay: 2000 }, // one a second at most, for the whole server: queued in lib/hostPace.ts
  coingecko: { perMin: 10, perDay: 300 }, // demo 10k/mo ≈ 330/day
  frankfurter: { perMin: 60, perDay: 4000 },
  'exchange-api': { perMin: 30, perDay: 1500 }, // CC0 rate files on public file hosts: only when the first source leaves a currency out
  yahoo: { perMin: 60, perDay: 5000 }, // unofficial — politeness cap
  alpaca: { perMin: 150, perDay: 20000 }, // plan allows ~200/min
  fred: { perMin: 100, perDay: 5000 }, // 120 a minute per key; a macro wall or a yield curve is 9 to 12 calls
  'us-treasury': { perMin: 30, perDay: 2000 }, // yield files (finished months are kept) and the debt figure
  finnhub: { perMin: 50, perDay: 4000 }, // 60 a minute on the free plan
  'sec-edgar': { perMin: 60, perDay: 4000 }, // 10 a second allowed for everyone at one address: stay far under
  bis: { perMin: 10, perDay: 200 }, // one answer covers every bank and is kept six hours
  // Recall notices (ai/tools/recallSources.ts). Asked only when a person asks, never on a timer.
  cpsc: { perMin: 30, perDay: 1500 }, // no stated limit; two calls a brand, kept twelve hours
  // It slows heavy users down without saying when. Recalls are one or two calls a car; four cars side by side with owner
  // reports by model year (ai/tools/carSources.ts) are up to about forty small ones, kept a day.
  nhtsa: { perMin: 80, perDay: 2000 },
  'nhtsa-vin': { perMin: 10, perDay: 300 }, // one call for a VIN a person typed, never kept
  fueleconomy: { perMin: 60, perDay: 2000 }, // no stated limit; three calls a car, kept a week, and the gas prices twice a day
  eia: { perMin: 10, perDay: 200 }, // free key; one answer covers a state for a day
  openfda: { perMin: 60, perDay: 900 }, // 240 a minute and 1,000 a day for one address without a key; recalls and medicine labels share it
  rxnorm: { perMin: 15, perDay: 300 }, // spellings only, for a medicine no label is found for (ai/medicines/sources.ts); kept a day
  fsis: { perMin: 4, perDay: 24 }, // one list for everything, kept a day
  'safety-gate': { perMin: 40, perDay: 600 }, // one file a week of alerts, each kept a month
  'uk-fsa': { perMin: 10, perDay: 120 }, // one list, kept six hours
  // The shops' list behind the product finder: five a second at most. A card is up to eight questions, kept ten minutes.
  'shopify-catalog': { perMin: 60, perDay: 3000 },
  // Game prices: no published limit, it answers "too many requests" when pushed. Queued in lib/hostPace.ts, kept 15 minutes.
  cheapshark: { perMin: 45, perDay: 2500 },
  fhfa: { perMin: 4, perDay: 40 }, // two files of house price figures, new every three months, each kept a week
  'hud-user': { perMin: 20, perDay: 300 }, // free token; one answer covers a state for a year, kept a week
  ipinfo: { perMin: 60, perDay: 5000 },
  // Paid HTTPS plans only, each with a monthly quota; a pinned flight tile reads again on each visit after 5 minutes.
  // Kept small on purpose: raise it with PROVIDER_BUDGETS to match the plan.
  aviationstack: { perMin: 5, perDay: 30 },
  // 1,000 answered searches free once, then paid (from $2 per 1,000). A trip plan asks up to 7 times. Raise it with
  // PROVIDER_BUDGETS once the account has a card and a spend limit.
  ignav: { perMin: 20, perDay: 32 },
  travelpayouts: { perMin: 60, perDay: 5000 }, // free token; its slowest method we use allows 600/min
  'jina-reader': { perMin: 15, perDay: 400 }, // anonymous tier ~20 rpm/IP — stay under
  'google-news': { perMin: 60, perDay: 5000 }, // public feed with no stated limit: lists kept 10 minutes; opening a story costs two calls
  gdelt: { perMin: 11, perDay: 1500 }, // one request every 5 seconds, queued in ai/tools/gdelt.ts; only when Google News does not answer
  overpass: { perMin: 20, perDay: 800 }, // the servers in lib/travel/overpass.ts state no limit; stay polite
  osrm: { perMin: 40, perDay: 1500 }, // FOSSGIS demo server: one request a second, queued in lib/travel/osrm.ts; a long trip asks about twelve times
  // 10,000 free calls a month for plain routes, 5,000 if public transport turns out to bill as Pro: 160 a day fits both.
  'google-routes': { perMin: 40, perDay: 160 },
  ferryhopper: { perMin: 20, perDay: 500 }, // no published limit: stay polite
  foursquare: { perMin: 8, perDay: 16 }, // 500 free calls a month since June 2026: 16 a day is 496 in 31 days
  liteapi: { perMin: 60, perDay: 600 }, // searches are free up to 5,000 per booking; the sandbox allows 5 a second
  serpapi: { perMin: 5, perDay: 8 }, // 250 free searches a month, 50 an hour
  'launch-library': { perMin: 4, perDay: 200 }, // 15 an hour without a key: two lists, each kept 15 minutes, ask 8
  'noaa-swpc': { perMin: 20, perDay: 500 }, // storm scale and the northern lights model: no stated limit, kept half an hour for everybody
  celestrak: { perMin: 2, perDay: 6 }, // one orbit for everybody; it asks for at most one download of a file per update (two hours) and blocks who asks more
  tvmaze: { perMin: 60, perDay: 4000 }, // at least 20 every 10 seconds
  openlibrary: { perMin: 60, perDay: 3000 }, // books: light use only, three a second at most (queued in lib/hostPace.ts); kept a day
  librivox: { perMin: 20, perDay: 800 }, // free audiobooks: no stated limit, asked only for old books; kept a day
  'github-files': { perMin: 30, perDay: 1500 }, // public-domain fixture lists, one file a league, kept 6 hours
  tfl: { perMin: 40, perDay: 5000 }, // about 50 a minute without a key
  'opendata-ch': { perMin: 30, perDay: 1000 }, // no stated limit; asked to cache
  entur: { perMin: 60, perDay: 5000 }, // no stated limit for a named client
  // The evidence board (ai/evidence). Asked only when a person asks, never on a timer.
  crossref: { perMin: 40, perDay: 3000 }, // one list a second without a contact address, queued in lib/hostPace.ts; kept a day
  openalex: { perMin: 30, perDay: 900 }, // a free key covers about 1,000 lists a day
  'google-factcheck': { perMin: 20, perDay: 500 }, // states no limit; nothing is kept, so each claim asks once
  themealdb: { perMin: 30, perDay: 1000 },
  thecocktaildb: { perMin: 30, perDay: 1000 },
  youtube: { perMin: 10, perDay: 80 }, // Data API: 10,000 units/day, search = 100 units → 100/day max
  'youtube-lookup': { perMin: 30, perDay: 1000 } // one video by its id: 1 unit each of the same 10,000, or the keyless oEmbed
};
/**
 * Free allowances that run by the calendar month (UTC), a little under what each plan states. A PROVIDER_BUDGETS entry
 * may set `perMonth` too: {"foursquare":{"perMonth":9000}}.
 */
const MONTHLY_BUDGETS: Record<string, number> = {
  tavily: 950,
  brave: 950,
  exa: 560,
  foursquare: 480, // unconfirmed by the provider's own page: set perMonth when the account shows another number
  coingecko: 9_500,
  serpapi: 240
};
/** On course, a day may take this many times its share of what is left of the month. */
const BUSY_DAY_SHARES = 3;

/** Display names for account analytics. Unknown hosts may contain private workspace names. */
export const isKnownConnectorProvider = (provider: string): boolean =>
  provider === PAGE_ACCOUNT_PROVIDER || Object.hasOwn(DEFAULT_BUDGETS, provider);

const FALLBACK_BUDGET: ProviderBudget = { perMin: 60, perDay: 3000 };

let envOverrides: Record<string, Partial<ProviderBudget & { perMonth: number }>> | null = null;
const overrideFor = (provider: string) => {
  if (envOverrides === null) {
    try {
      envOverrides = process.env.PROVIDER_BUDGETS ? JSON.parse(process.env.PROVIDER_BUDGETS) : {};
    } catch {
      envOverrides = {};
    }
  }
  return envOverrides?.[provider];
};
const budgetFor = (provider: string): ProviderBudget => {
  const base = DEFAULT_BUDGETS[provider] || FALLBACK_BUDGET;
  const o = overrideFor(provider);
  return { perMin: o?.perMin ?? base.perMin, perDay: o?.perDay ?? base.perDay };
};

/** The month's allowance of a provider that counts by the month, else null. */
export const getMonthlyProviderBudget = (provider: string): number | null =>
  overrideFor(provider)?.perMonth ?? (Object.hasOwn(MONTHLY_BUDGETS, provider) ? MONTHLY_BUDGETS[provider] : null);

/** The providers whose earlier days this month matter to a limit. */
export const monthlyBudgetedProviders = (): string[] => {
  overrideFor(''); // loads the overrides
  return [...new Set([...Object.keys(MONTHLY_BUDGETS), ...Object.entries(envOverrides ?? {}).filter(([, o]) => o?.perMonth).map(([name]) => name)])];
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
  /** Calls since the first of the month, today's included. */
  monthCalls: number;
  dayCalls: number;
  dayErrors: number;
  blockedToday: number;
  minuteStamps: number[]; // call timestamps within the rolling minute
  lastCallAt: number;
  lastErrorAt: number;
  lastOkAt: number;
  /** Why the last failed call failed: a few words, never a body or an address. */
  lastError: string;
  warned80: boolean;
}

const stats = new Map<string, ProviderStat>();
const dayKey = (now: number): string => new Date(now).toISOString().slice(0, 10);

// ---------------------------------------------------------- totals after a restart -----
export interface ProviderDayTotal {
  provider: string;
  /** UTC day, YYYY-MM-DD. */
  day: string;
  calls: number;
  errors?: number;
  blocked?: number;
}
/** True once the month so far is known; until then only the plain daily share is allowed. */
let monthKnown = false;
let restoring: Promise<void> | null = null;
const RESTORE_WAIT_MS = 10_000;

/**
 * Read back what was already spent today and this month. Called once at start-up, never on a timer, and nothing waits
 * for it: calls made meanwhile are counted as always and the totals are added on top. The usage log is not written
 * until it ends, so no call of this process can come back twice. Never throws.
 */
export const restoreProviderTotals = (load: (monthStart: string, today: string) => Promise<ProviderDayTotal[]>, now = Date.now()): Promise<void> => {
  const today = dayKey(now);
  const monthStart = `${today.slice(0, 8)}01`;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work: Promise<void> = Promise.race([
    Promise.resolve().then(() => load(monthStart, today)),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('the usage log did not answer in time')), RESTORE_WAIT_MS);
      timer.unref?.();
    })
  ])
    .then((rows) => {
      for (const r of rows) {
        const calls = Number(r.calls) || 0;
        const day = String(r.day).slice(0, 10);
        if (!r.provider || r.provider === PAGE_ACCOUNT_PROVIDER || day < monthStart || day > today) continue;
        const s = statFor(r.provider, now);
        s.monthCalls += calls;
        if (day !== s.dayKey) continue;
        s.dayCalls += calls;
        s.dayErrors += Number(r.errors) || 0;
        s.blockedToday += Number(r.blocked) || 0;
      }
      monthKnown = true;
    })
    .catch((err) => console.warn('[provider-usage] earlier totals not read; plain daily limits apply:', (err as Error)?.message))
    .finally(() => {
      clearTimeout(timer);
      if (restoring === work) restoring = null;
    });
  restoring = work;
  return work;
};

const daysLeftInMonth = (now: number): number => {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() - d.getUTCDate() + 1;
};

/** What a provider may be asked in all today: its daily cap, or, for a monthly plan, what the month allows. */
const dayLimit = (provider: string, s: ProviderStat, now: number): number => {
  const { perDay } = budgetFor(provider);
  const month = getMonthlyProviderBudget(provider);
  if (month === null || !monthKnown) return perDay;
  const left = Math.max(0, month - (s.monthCalls - s.dayCalls));
  // A daily cap the operator wrote down holds as written.
  if (overrideFor(provider)?.perDay !== undefined) return Math.min(perDay, left);
  return Math.min(left, Math.ceil((left / daysLeftInMonth(now)) * BUSY_DAY_SHARES));
};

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
  const sink = cloudSink;
  flushInFlight = (restoring ? restoring.then(() => persistUsageDeltas(sink)) : persistUsageDeltas(sink)).finally(() => { flushInFlight = null; });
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
    s = {
      dayKey: dk, monthCalls: 0, dayCalls: 0, dayErrors: 0, blockedToday: 0, minuteStamps: [],
      lastCallAt: 0, lastErrorAt: 0, lastOkAt: 0, lastError: '', warned80: false
    };
    stats.set(provider, s);
  }
  if (s.dayKey !== dk) {
    // New UTC day — reset the daily window (and, in a new month, the month's).
    if (s.dayKey.slice(0, 7) !== dk.slice(0, 7)) s.monthCalls = 0;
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
  const perDay = dayLimit(provider, s, now);
  if (s.dayCalls >= perDay) {
    s.blockedToday += 1;
    noteAccountDelta(provider, now, 'blocked');
    console.warn(`[provider-usage] BLOCKED ${provider}: daily budget (${perDay}) reached`);
    throw new ProviderBudgetError(provider, 'day');
  }
  s.minuteStamps.push(now);
  s.dayCalls += 1;
  s.monthCalls += 1;
  noteAccountDelta(provider, now, 'calls');
  // One log line when a provider crosses 80% of its daily budget — the early-warning
  // anomaly signal ("why is the agent calling CoinGecko 250×today?").
  if (!s.warned80 && s.dayCalls >= perDay * 0.8) {
    s.warned80 = true;
    console.warn(`[provider-usage] ${provider} at ${s.dayCalls}/${perDay} daily calls (80%+) — check for runaway usage`);
  }
};

/**
 * How long until this provider's minute has room again (0 when it has room now). Reserves nothing. For a caller that
 * would rather wait a moment than fail on a short burst.
 */
export const providerSlotWaitMs = (url: string, now = Date.now(), provider = providerForUrl(url)): number => {
  const s = statFor(provider, now);
  const over = s.minuteStamps.length - budgetFor(provider).perMin;
  return over < 0 ? 0 : Math.max(0, [...s.minuteStamps].sort((a, b) => a - b)[over] + 60_000 - now);
};

/**
 * Give back a reservation assertProviderBudget made for a request that was never sent (e.g. a
 * keyed search provider that skipped because it has no key).
 */
export const releaseProviderReservation = (url: string, now = Date.now(), provider = providerForUrl(url)): void => {
  const s = stats.get(provider);
  if (!s) return;
  if (s.dayKey === dayKey(now) && s.dayCalls > 0) {
    s.dayCalls -= 1;
    s.monthCalls -= 1;
  }
  s.minuteStamps.pop();
  noteAccountDelta(provider, now, 'calls', -1);
};

/**
 * How much of today is left for a provider, 0 to 1 (0 also while this minute is full): what a caller with a choice of
 * sources uses to keep a small plan for the questions that need it. Reserves nothing.
 */
export const providerRoomToday = (provider: string, now = Date.now()): number => {
  const s = statFor(provider, now);
  if (s.minuteStamps.length >= budgetFor(provider).perMin) return 0;
  const limit = dayLimit(provider, s, now);
  return limit > 0 ? Math.max(0, 1 - s.dayCalls / limit) : 0;
};

/**
 * Record how an admitted call ended (after the fetch resolves/throws). The call itself was
 * already counted when assertProviderBudget reserved it; this adds the outcome. `reason`: why it
 * failed, in a few words of our own ("returned 503"), never a body or an address.
 */
export const noteProviderCall = (url: string, ok: boolean, now = Date.now(), provider = providerForUrl(url), reason = ''): void => {
  const s = statFor(provider, now);
  s.lastCallAt = now;
  if (ok) s.lastOkAt = now;
  else {
    s.dayErrors += 1;
    s.lastErrorAt = now;
    s.lastError = reason.slice(0, 80);
    noteAccountDelta(provider, now, 'errors');
  }
};

/** An admitted call the person stopped. It was sent, so it stays counted; it says nothing about the provider. */
export const noteProviderCancelled = (url: string, now = Date.now(), provider = providerForUrl(url)): void => {
  statFor(provider, now).lastCallAt = now;
};

/** Convenience wrapper: budget-check, run, record. Pass the caller's `signal` so its own cancel is not an error. */
export const withProviderMeter = async <T>(url: string, run: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
  assertProviderBudget(url);
  try {
    const out = await run();
    noteProviderCall(url, true);
    return out;
  } catch (err) {
    if (signal?.aborted) noteProviderCancelled(url);
    else if (!(err instanceof ProviderBudgetError)) noteProviderCall(url, false);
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
  /** For a plan that counts by the month: calls so far (only since this process started while `monthKnown` is false). */
  monthCalls?: number;
  perMonth?: number;
  monthKnown?: boolean;
  lastCallAt?: string;
  lastOkAt?: string;
  /** Why the last failed call failed, in a few words, and when. */
  lastError?: string;
  lastErrorAt?: string;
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
    const perDay = dayLimit(provider, s, now);
    const perMonth = getMonthlyProviderBudget(provider);
    const dayUsedPct = perDay > 0 ? Math.min(100, Math.round((s.dayCalls / perDay) * 100)) : 100;
    const errRatio = s.dayCalls >= 5 ? s.dayErrors / s.dayCalls : 0;
    const health: ProviderHealth =
      s.dayCalls >= perDay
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
      perDay,
      dayUsedPct,
      ...(perMonth !== null ? { monthCalls: s.monthCalls, perMonth, monthKnown } : {}),
      lastCallAt: s.lastCallAt ? new Date(s.lastCallAt).toISOString() : undefined,
      ...(s.lastOkAt ? { lastOkAt: new Date(s.lastOkAt).toISOString() } : {}),
      ...(s.lastErrorAt ? { lastErrorAt: new Date(s.lastErrorAt).toISOString() } : {}),
      ...(s.lastError ? { lastError: s.lastError } : {}),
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
  monthKnown = false;
  restoring = null;
  __resetProviderRest();
  __resetHostPace();
};

/** Test/inspection hook for the un-flushed account deltas. */
export const __pendingUsageDeltas = (): UsageDelta[] => [...retryBatch, ...pendingDeltas.values()];
