// Finding pictures. The general picture search first (it covers the whole web, and says nothing about rights), then
// open collections that state each picture's licence and author. When someone needs pictures they may use, only the
// collections are asked. A licence is passed on only when the source itself states it.

import { TtlCache } from '../../lib/cache.js';
import { ddgImageSearch, type ImageResult } from './duckduckgo.js';
import { stripTagsLinear } from './htmlScan.js';
import { envKey, fetchJson, postJson } from './http.js';
import { decodeText } from './pageTree.js';
import { askSources, type Source, type SourceMiss } from './sources.js';

export type { ImageResult } from './duckduckgo.js';

export interface ImageSearchOptions {
  /** Only pictures whose source states a licence that allows use. */
  freeToUse?: boolean;
}
export interface ImageSearchOutcome {
  results: ImageResult[];
  /** 'empty': a search ran and has nothing. 'error': none could be asked. */
  status: 'ok' | 'empty' | 'error';
  missed: SourceMiss[];
  /** An earlier answer, because no source answers now, and when it was found. */
  asOf?: string;
}

const EACH_MS = 7_000;
/** Inside the time one tool call has. */
const TOTAL_MS = 11_000;
/** Fewer than this is thin: the next source is asked too. */
const THIN = 6;
const THUMB_PX = 500;
const LARGE_PX = 1280;

const words = (v: unknown, max: number): string | undefined =>
  (typeof v === 'string' ? decodeText(stripTagsLinear(v)).replace(/\s+/g, ' ').trim().slice(0, max).trim() : '') || undefined;
const webUrl = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const url = v.trim().replace(/^\/\//, 'https://').replace(/^http:\/\//i, 'https://');
  return /^https:\/\/[^\s]+$/i.test(url) ? url : undefined;
};
const px = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 100_000 ? Math.round(v) : undefined);
const sized = (width?: number, height?: number) => (width && height ? { width, height } : {});

// ------------------------------------------------------------------ Wikimedia Commons ---

interface CommonsPage {
  title?: string;
  index?: number;
  imageinfo?: {
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    mime?: string;
    width?: number;
    height?: number;
    extmetadata?: Record<string, { value?: unknown } | undefined>;
  }[];
}

/** Pictures out of a Commons answer, best match first. A file with no stated licence is left out. Pure. */
export const parseCommons = (json: { query?: { pages?: CommonsPage[] } } | null | undefined): ImageResult[] =>
  (Array.isArray(json?.query?.pages) ? json.query.pages : [])
    .filter((p) => p && typeof p === 'object')
    .sort((a, b) => (a.index ?? 999) - (b.index ?? 999))
    .flatMap((page): ImageResult[] => {
      const info = page.imageinfo?.[0];
      const original = webUrl(info?.url);
      const license = words(info?.extmetadata?.LicenseShortName?.value, 60);
      if (!info || !original || !license || !/^image\/(?:jpeg|png|webp|gif)$/.test(info.mime ?? '')) return [];
      const thumbnail = webUrl(info.thumburl);
      // An original can be tens of megabytes: the same file at a common size is what a screen needs.
      const large = (px(info.width) ?? 0) > LARGE_PX && thumbnail?.includes(`/${THUMB_PX}px-`) ? thumbnail.replace(`/${THUMB_PX}px-`, `/${LARGE_PX}px-`) : original;
      const pageUrl = webUrl(info.descriptionurl);
      const author = words(info.extmetadata?.Artist?.value, 120);
      const licenseUrl = webUrl(info.extmetadata?.LicenseUrl?.value);
      return [
        {
          url: large,
          thumbnail,
          title: words(info.extmetadata?.ObjectName?.value, 160) ?? words(page.title?.replace(/^File:/, '').replace(/\.\w{3,4}$/, '').replace(/_/g, ' '), 160),
          source: pageUrl,
          pageUrl,
          ...sized(px(info.width), px(info.height)),
          license,
          ...(licenseUrl ? { licenseUrl } : {}),
          ...(author ? { author } : {})
        }
      ];
    });

const commons = async (query: string, limit: number, signal: AbortSignal, timeoutMs: number): Promise<ImageResult[]> => {
  const q = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${query} filetype:bitmap`,
    gsrlimit: String(limit),
    prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata',
    iiurlwidth: String(THUMB_PX),
    iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|ObjectName'
  });
  return parseCommons(await fetchJson(`https://commons.wikimedia.org/w/api.php?${q}`, { signal, timeoutMs }));
};

// -------------------------------------------------------------------------- Openverse ---

const OPENVERSE = 'https://api.openverse.org/v1';
let pass: { token: string; until: number } | undefined;

/** Openverse has next to no room for callers without an app of their own, so it is asked only with one. */
const openverseReady = (): boolean => Boolean(envKey('OPENVERSE_CLIENT_ID') && envKey('OPENVERSE_CLIENT_SECRET'));

const openversePass = async (signal: AbortSignal, timeoutMs: number): Promise<string> => {
  if (pass && pass.until > Date.now()) return pass.token;
  const got = await postJson<{ access_token?: unknown; expires_in?: unknown }>(
    `${OPENVERSE}/auth_tokens/token/`,
    new URLSearchParams({ grant_type: 'client_credentials', client_id: envKey('OPENVERSE_CLIENT_ID') ?? '', client_secret: envKey('OPENVERSE_CLIENT_SECRET') ?? '' }),
    { signal, timeoutMs }
  );
  if (typeof got?.access_token !== 'string' || !got.access_token) throw new Error('Openverse gave no access');
  const seconds = typeof got.expires_in === 'number' && got.expires_in > 0 ? got.expires_in : 3_600;
  pass = { token: got.access_token, until: Date.now() + Math.max(0, seconds - 300) * 1_000 };
  return pass.token;
};

/** "by-sa" and "4.0" as people write them. */
const licenceName = (code: unknown, version: unknown): string | undefined => {
  const c = typeof code === 'string' ? code.trim().toLowerCase() : '';
  if (!c) return undefined;
  if (c === 'pdm') return 'Public domain';
  const v = typeof version === 'string' && /^\d(?:\.\d)?$/.test(version) ? ` ${version}` : '';
  return c === 'cc0' ? `CC0${v}` : /^by(?:-(?:nc|nd|sa))*$/.test(c) ? `CC ${c.toUpperCase()}${v}` : undefined;
};

/** Pictures out of an Openverse answer. Pure. */
export const parseOpenverse = (json: { results?: unknown } | null | undefined): ImageResult[] =>
  (Array.isArray(json?.results) ? (json.results as Record<string, unknown>[]) : []).flatMap((r): ImageResult[] => {
    const url = webUrl(r?.url);
    const license = licenceName(r?.license, r?.license_version);
    if (!url || !license) return [];
    const pageUrl = webUrl(r.foreign_landing_url);
    const licenseUrl = webUrl(r.license_url);
    const author = words(r.creator, 120);
    return [
      {
        url,
        title: words(r.title, 160),
        source: pageUrl,
        pageUrl,
        ...sized(px(r.width), px(r.height)),
        license,
        ...(licenseUrl ? { licenseUrl } : {}),
        ...(author ? { author } : {})
      }
    ];
  });

const openverse = async (query: string, limit: number, signal: AbortSignal, timeoutMs: number): Promise<ImageResult[]> => {
  const until = Date.now() + timeoutMs;
  const token = await openversePass(signal, timeoutMs);
  // `commercial`: the person may be making something they sell.
  const q = new URLSearchParams({ q: query, page_size: String(limit), license_type: 'commercial', mature: 'false' });
  return parseOpenverse(
    await fetchJson(`${OPENVERSE}/images/?${q}`, { signal, timeoutMs: Math.max(500, until - Date.now()), headers: { Authorization: `Bearer ${token}` } })
  );
};

// -------------------------------------------------------------------------- the search ---

const KEEP_MS = 30 * 60_000;
const STAND_IN_MS = 86_400_000;
const answered = new TtlCache<ImageSearchOutcome>(KEEP_MS, 200, STAND_IN_MS);
/** Test hook. */
export const __resetImageSearch = (): void => {
  answered.clear();
  pass = undefined;
};

const addressKey = (url: string): string => url.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/\d{2,4}px-/, '/');

/** Search for pictures. Never throws. */
export const imageSearch = async (query: string, signal?: AbortSignal, limit = 12, opts: ImageSearchOptions = {}): Promise<ImageSearchOutcome> => {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!q) return { results: [], status: 'empty', missed: [] };
  const free = opts.freeToUse === true;
  const key = `${free ? 'free' : 'any'}:${limit}:${q.toLowerCase()}`;
  const known = answered.get(key);
  if (known) return known;

  const sources: Source<ImageResult[]>[] = [
    ...(free ? [] : [{ name: 'duckduckgo', ask: (s: AbortSignal, ms: number) => ddgImageSearch(q, s, limit, ms) }]),
    { name: 'commons', ask: (s, ms) => commons(q, limit, s, ms) },
    ...(openverseReady() ? [{ name: 'openverse', ask: (s: AbortSignal, ms: number) => openverse(q, limit, s, ms) }] : [])
  ];
  const { answers, missed } = await askSources(sources, {
    signal,
    totalMs: TOTAL_MS,
    eachMs: EACH_MS,
    enough: (got) => got.reduce((n, a) => n + a.value.length, 0) >= Math.min(THIN, limit)
  });

  const seen = new Set<string>();
  const results = sources
    .flatMap((s) => answers.find((a) => a.source === s.name)?.value ?? [])
    .filter((r) => (seen.has(addressKey(r.url)) ? false : Boolean(seen.add(addressKey(r.url)))))
    .slice(0, limit);
  if (results.length) {
    const out: ImageSearchOutcome = { results, status: 'ok', missed };
    answered.set(key, out);
    return out;
  }
  if (!answers.length && !signal?.aborted) {
    const earlier = answered.getStale(key, STAND_IN_MS);
    if (earlier) return { ...earlier.value, missed, asOf: new Date(earlier.at).toISOString() };
  }
  return { results: [], status: answers.length ? 'empty' : 'error', missed };
};
