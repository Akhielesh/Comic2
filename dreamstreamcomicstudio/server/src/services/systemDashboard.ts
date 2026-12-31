// System dashboard data — live, honest, no vendor tokens required for this slice.
//
// - Tool health: how each source answered the tools' own calls (lib/providerUsage.ts, lib/providerRest.ts).
// - Dependencies: documented free-tier limits for every platform dependency, plus a
//   `connected` flag + envVar so the UI shows exactly what to add for LIVE vendor
//   usage (Railway/Cloudflare/Supabase). Live numbers light up once those tokens
//   exist; until then we're upfront that they're not connected.
// - Rate limits: the actual configured request limits.

import type { ToolHealth, DependencyInfo } from '../../../apiTypes.js';
import { envKey, failureReason, fetchText } from '../ai/tools/http.js';
import { getProviderUsageSnapshot, providerForUrl } from '../lib/providerUsage.js';
import { restingEndpoints } from '../lib/providerRest.js';
import {
  RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_TEXT_MAX_REQUESTS,
  RATE_LIMIT_IMAGE_MAX_REQUESTS, FOURSQUARE_API_KEY
} from '../config.js';

const PING_TIMEOUT_MS = 5_000;

/**
 * The sources the tools stand on. `provider` is their name in the usage meter. `status`: a free address that says
 * whether an open service is up, asked only while nothing else was.
 */
const WATCHED: { provider: string; label: string; status?: string }[] = [
  { provider: 'searxng', label: 'Search (own SearXNG)' },
  { provider: 'tavily', label: 'Search (Tavily)' },
  { provider: 'brave', label: 'Search (Brave)' },
  { provider: 'exa', label: 'Search (Exa)' },
  { provider: 'serper', label: 'Search (Serper)' },
  { provider: 'duckduckgo', label: 'Search and pictures (DuckDuckGo)' },
  { provider: 'bing-scrape', label: 'Search (Bing)' },
  { provider: 'wikipedia', label: 'Wikipedia and Wikimedia Commons' },
  { provider: 'openverse', label: 'Pictures (Openverse)' },
  { provider: 'youtube', label: 'Videos (YouTube)' },
  { provider: 'jina-reader', label: 'Page reader (Jina)' },
  { provider: 'google-news', label: 'News (Google News)' },
  { provider: 'gdelt', label: 'News (GDELT)' },
  { provider: 'metno', label: 'Weather (MET Norway)' },
  { provider: 'nws', label: 'Weather warnings (US National Weather Service)' },
  { provider: 'open-meteo', label: 'Weather (Open-Meteo)' },
  { provider: 'nominatim', label: 'Geocoding (Nominatim)', status: 'https://nominatim.openstreetmap.org/status.php' },
  { provider: 'foursquare', label: 'Places (Foursquare)' },
  { provider: 'overpass', label: 'Places (OpenStreetMap)', status: 'https://overpass.private.coffee/api/status' },
  { provider: 'osrm', label: 'Directions (OSRM)' },
  { provider: 'alpaca', label: 'Stocks (Alpaca)' },
  { provider: 'yahoo', label: 'Stocks (Yahoo Finance)' },
  { provider: 'coingecko', label: 'Crypto (CoinGecko)' },
  { provider: 'frankfurter', label: 'Currency (Frankfurter)' },
  { provider: 'launch-library', label: 'Rocket launches (Launch Library 2)' },
  { provider: 'github-files', label: 'Football fixtures (openfootball)' },
  { provider: 'tvmaze', label: 'Series (TVmaze)' },
  { provider: 'tfl', label: 'Departures (Transport for London)' },
  { provider: 'opendata-ch', label: 'Departures (Switzerland)' },
  { provider: 'entur', label: 'Departures (Entur, Norway)' }
];
/** The variable that turns a source on. Without it the source is not listed: the dependencies below say what to add. */
const NEEDS: Record<string, string> = {
  searxng: 'SEARXNG_URL',
  tavily: 'TAVILY_API_KEY',
  brave: 'BRAVE_API_KEY',
  exa: 'EXA_API_KEY',
  serper: 'SERPER_API_KEY',
  openverse: 'OPENVERSE_CLIENT_ID',
  youtube: 'YOUTUBE_API_KEY',
  foursquare: 'FOURSQUARE_API_KEY',
  alpaca: 'ALPACA_API_KEY_ID'
};

const ping = async (id: string, label: string, url: string): Promise<ToolHealth> => {
  const started = Date.now();
  try {
    await fetchText(url, { timeoutMs: PING_TIMEOUT_MS, retry: false });
    return { id, label, ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    return { id, label, ok: false, error: failureReason(err) };
  }
};

/**
 * How each source is doing, from the calls the tools really made: what it answered last, whether it is left alone for
 * now, whether its share of the day is used up. A separate test call would spend a quota, and would say how the test is
 * doing (one without the right header always failed) instead of the tool.
 */
export const readToolHealth = async (now = Date.now()): Promise<ToolHealth[]> => {
  const usage = new Map(getProviderUsageSnapshot(now).map((u) => [u.provider, u]));
  const resting = new Map(restingEndpoints(now).map((r) => [providerForUrl(`https://${r.endpoint}`), r]));
  return Promise.all(
    WATCHED.filter(({ provider }) => !NEEDS[provider] || env(NEEDS[provider])).map(async ({ provider: id, label, status }): Promise<ToolHealth> => {
      const rest = resting.get(id);
      const u = usage.get(id);
      const lastOkAt = u?.lastOkAt ? { lastOkAt: u.lastOkAt } : {};
      if (rest) return { id, label, ok: false, error: `Left alone until ${new Date(rest.until).toISOString().slice(11, 16)} UTC: ${rest.reason}`, ...lastOkAt };
      if (u?.health === 'capped') return { id, label, ok: false, error: 'Its share for today is used up', ...lastOkAt };
      if (u?.lastErrorAt && u.lastErrorAt > (u.lastOkAt ?? '')) return { id, label, ok: false, error: `Last answer: ${u.lastError || 'an error'}`, ...lastOkAt };
      if (u?.lastOkAt) return { id, label, ok: true, lastOkAt: u.lastOkAt };
      return status ? ping(id, label, status) : { id, label, ok: true, idle: true };
    })
  );
};

const env = (name: string): boolean => Boolean(envKey(name));

/** Documented dependency limits + which have live metrics connected. */
export const dependencyInfo = (): DependencyInfo[] => [
  {
    id: 'cloudflare-containers', label: 'Cloudflare Containers (backend host)',
    freeTier: 'Workers Paid ($5/mo) includes 25 GiB-h memory, 375 vCPU-min, 200 GB-h disk monthly; billed only while awake (sleeps 15 min after the last request).',
    connected: env('CLOUDFLARE_API_TOKEN'), envVar: 'CLOUDFLARE_API_TOKEN',
    docsUrl: 'https://developers.cloudflare.com/containers/pricing/'
  },
  {
    id: 'railway', label: 'Railway (dormant fallback host)',
    freeTier: 'Not serving traffic since Oct 2026 (trial expired). Kept configured for a possible return.',
    connected: env('RAILWAY_API_TOKEN'), envVar: 'RAILWAY_API_TOKEN',
    docsUrl: 'https://docs.railway.com/reference/pricing'
  },
  {
    id: 'cloudflare', label: 'Cloudflare Pages (frontend)',
    freeTier: 'Free: 500 builds/mo, unlimited requests/bandwidth, 100k Functions req/day.',
    connected: env('CLOUDFLARE_API_TOKEN'), envVar: 'CLOUDFLARE_API_TOKEN',
    docsUrl: 'https://developers.cloudflare.com/pages/platform/limits/'
  },
  {
    id: 'supabase', label: 'Supabase (DB / auth / storage)',
    freeTier: 'Free: 500MB DB, 1GB storage, 50k MAU, pauses after 7 days inactivity.',
    connected: env('SUPABASE_SERVICE_ROLE_KEY'), envVar: 'SUPABASE_SERVICE_ROLE_KEY',
    docsUrl: 'https://supabase.com/pricing'
  },
  {
    id: 'openrouter', label: 'OpenRouter (models)',
    freeTier: 'Free models: rate-limited (≈20 req/min, daily cap); paid models billed per token.',
    connected: env('OPENROUTER_API_KEY'), envVar: 'OPENROUTER_API_KEY',
    docsUrl: 'https://openrouter.ai/docs/limits'
  },
  {
    id: 'foursquare', label: 'Foursquare Places',
    freeTier: 'About 500 free calls a month; the daily share is kept under it.',
    connected: Boolean(FOURSQUARE_API_KEY), envVar: 'FOURSQUARE_API_KEY',
    docsUrl: 'https://docs.foursquare.com/'
  },
  {
    id: 'ignav', label: 'Ignav (live flight fares)',
    freeTier: '1,000 searches free once, then from $2 per 1,000.',
    connected: env('IGNAV_API_KEY'), envVar: 'IGNAV_API_KEY',
    docsUrl: 'https://ignav.com/pricing'
  },
  {
    id: 'travelpayouts', label: 'Travelpayouts (fares seen lately)',
    freeTier: 'Free with a partner account; 600 calls a minute.',
    connected: env('TRAVELPAYOUTS_TOKEN'), envVar: 'TRAVELPAYOUTS_TOKEN',
    docsUrl: 'https://support.travelpayouts.com/hc/en-us/articles/203956163-Aviasales-Data-API'
  },
  { id: 'metno', label: 'MET Norway (weather)', freeTier: 'Free, no key, commercial use with credit.', connected: true, docsUrl: 'https://api.met.no/doc/TermsOfService' },
  { id: 'nws', label: 'US National Weather Service (warnings)', freeTier: 'Free, no key, public domain.', connected: true, docsUrl: 'https://www.weather.gov/documentation/services-web-api' },
  {
    id: 'open-meteo', label: 'Open-Meteo (weather with air quality)',
    freeTier: 'The free hosts are for non-commercial use, so weather uses it only with a paid key or your own server.',
    connected: env('OPEN_METEO_API_KEY') || env('OPEN_METEO_BASE_URL'), envVar: 'OPEN_METEO_API_KEY', docsUrl: 'https://open-meteo.com/en/terms'
  },
  { id: 'overpass', label: 'OSM Overpass (places)', freeTier: 'Free, no key: fair-use, shared public instance.', connected: true, docsUrl: 'https://overpass.private.coffee/' },
  {
    id: 'tavily', label: 'Tavily (web search)',
    freeTier: '1,000 searches free a month.',
    connected: env('TAVILY_API_KEY'), envVar: 'TAVILY_API_KEY',
    docsUrl: 'https://docs.tavily.com/documentation/api-credits'
  },
  {
    id: 'brave', label: 'Brave (web search)',
    freeTier: '$5 of credit a month, about 1,000 searches.',
    connected: env('BRAVE_API_KEY'), envVar: 'BRAVE_API_KEY',
    docsUrl: 'https://brave.com/search/api/'
  },
  {
    id: 'exa', label: 'Exa (web search)',
    freeTier: 'Some free credit each month; the daily share assumes about 560 searches.',
    connected: env('EXA_API_KEY'), envVar: 'EXA_API_KEY',
    docsUrl: 'https://exa.ai/pricing'
  },
  {
    id: 'openverse', label: 'Openverse (pictures with an open licence)',
    freeTier: 'Free with a registered app: 10,000 calls a day.',
    connected: env('OPENVERSE_CLIENT_ID') && env('OPENVERSE_CLIENT_SECRET'), envVar: 'OPENVERSE_CLIENT_ID',
    docsUrl: 'https://api.openverse.org/v1/'
  },
  { id: 'google-news', label: 'Google News RSS', freeTier: 'Free, no key: public RSS.', connected: true },
  { id: 'gdelt', label: 'GDELT Project (news, when Google News does not answer)', freeTier: 'Free, no key: a few searches a minute.', connected: true }
];

export const rateLimitSummary = (): { scope: string; perWindow: number; windowMs: number }[] => [
  { scope: 'general', perWindow: RATE_LIMIT_MAX_REQUESTS, windowMs: RATE_LIMIT_WINDOW_MS },
  { scope: 'text/chat', perWindow: RATE_LIMIT_TEXT_MAX_REQUESTS, windowMs: RATE_LIMIT_WINDOW_MS },
  { scope: 'image', perWindow: RATE_LIMIT_IMAGE_MAX_REQUESTS, windowMs: RATE_LIMIT_WINDOW_MS }
];
