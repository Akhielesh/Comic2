// DuckDuckGo search: free, no key. Web pages (its HTML and Lite pages), short facts (its Instant Answer API), pictures
// and videos. Every request goes through http.ts, so it is metered, has a time limit, and an address that keeps refusing
// is left alone for a while.
//
// A server's address is often answered with a "prove you are human" page. That is a refusal, never "nothing found":
// the functions here throw then, and return an empty list only when the search really ran.

import { fetchJson, fetchText, HttpBodyError, postForText } from './http.js';
import { decodeText } from './pageTree.js';
import type { Recency, WebResult } from './searchRank.js';
import { aboutIn, chaptersIn, secondsOf, type VideoChapterMark, type VideoState } from '../../../../shared/videoFacts.js';

export type { WebResult };

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const DEFAULT_TIMEOUT_MS = 12_000;

export interface ImageResult {
  url: string;
  thumbnail?: string;
  title?: string;
  /** The page the picture is on (the Library and older apps read it from here). */
  source?: string;
  /** The same page, under the name the image results card uses. */
  pageUrl?: string;
  /** The full picture's size in px, when the search says. */
  width?: number;
  height?: number;
  /** Only when the source itself states them: the licence ("CC BY-SA 4.0"), its text, and who made the picture. */
  license?: string;
  licenseUrl?: string;
  author?: string;
}

const stripTags = (html: string): string => decodeText(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

// DDG HTML result links are redirects: //duckduckgo.com/l/?uddg=<encoded real url>&...
const resolveDdgUrl = (href: string): string => {
  try {
    const normalized = href.startsWith('//') ? `https:${href}` : href;
    const u = new URL(normalized, 'https://duckduckgo.com');
    const uddg = u.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);
    return normalized;
  } catch {
    return href;
  }
};

/** Parse DuckDuckGo's HTML results page into structured results. Pure + testable. */
export const parseDdgHtml = (html: string, limit = 6): WebResult[] => {
  const results: WebResult[] = [];
  const anchorRe = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/g;

  const snippets: string[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = snippetRe.exec(html)) !== null) snippets.push(stripTags(sm[1]));

  let am: RegExpExecArray | null;
  let idx = 0;
  while ((am = anchorRe.exec(html)) !== null && results.length < limit) {
    const url = resolveDdgUrl(am[1]);
    const title = stripTags(am[2]);
    if (!title || !url) {
      idx += 1;
      continue;
    }
    results.push({ title, url, snippet: snippets[idx] || '' });
    idx += 1;
  }
  return results;
};

/** Parse DuckDuckGo's Lite results page (simpler, more block-tolerant markup). */
export const parseDdgLite = (html: string, limit = 6): WebResult[] => {
  const results: WebResult[] = [];
  const linkRe = /<a[^>]+class="[^"]*result-link[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<td[^>]*class="[^"]*result-snippet[^"]*"[^>]*>([\s\S]*?)<\/td>/g;
  const snippets: string[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = snippetRe.exec(html)) !== null) snippets.push(stripTags(sm[1]));
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = linkRe.exec(html)) !== null && results.length < limit) {
    const url = resolveDdgUrl(m[1]);
    const title = stripTags(m[2]);
    if (title && url) results.push({ title, url, snippet: snippets[idx] || '' });
    idx += 1;
  }
  return results;
};

/** The page shown to a visitor it takes for a machine. */
const isCheckPage = (html: string): boolean => /anomaly-modal|anomaly\.js|challenge-form|g-recaptcha|h-captcha/i.test(html);

const askPage = async (
  url: string,
  query: string,
  parse: (html: string, limit: number) => WebResult[],
  limit: number,
  opts: { signal?: AbortSignal; timeoutMs: number; recency?: Recency }
): Promise<WebResult[]> => {
  const form = new URLSearchParams({ q: query, ...(opts.recency ? { df: opts.recency[0] } : {}) });
  const html = await postForText(url, form, {
    headers: { 'User-Agent': UA },
    accept: 'text/html',
    signal: opts.signal,
    timeoutMs: opts.timeoutMs,
    retry: false,
    refusal: isCheckPage
  });
  // Its own advertisements link back to itself.
  const results = parse(html, limit + 4).filter((r) => !/^https?:\/\/(?:[\w-]+\.)?duckduckgo\.com\//i.test(r.url)).slice(0, limit);
  if (!results.length && !/no[\s-]*(?:more[\s-]*)?results/i.test(html)) throw new HttpBodyError('duckduckgo.com answered with a page without results');
  return results;
};

// DuckDuckGo's Instant Answer JSON API: a short text and related topics on well-known subjects, from another host that
// also answers servers. Not a web search: its silence says nothing about the web.
interface DdgIaTopic { Text?: string; FirstURL?: string; Topics?: DdgIaTopic[] }
const flattenIaTopics = (topics: DdgIaTopic[]): { Text?: string; FirstURL?: string }[] => {
  const out: { Text?: string; FirstURL?: string }[] = [];
  for (const t of topics) {
    if (t.Topics) out.push(...flattenIaTopics(t.Topics));
    else if (t.FirstURL && t.Text) out.push({ Text: t.Text, FirstURL: t.FirstURL });
  }
  return out;
};
export const ddgFacts = async (query: string, signal?: AbortSignal, limit = 6, timeoutMs = 5_000): Promise<WebResult[]> => {
  const data = await fetchJson<{
    Heading?: string; AbstractText?: string; AbstractURL?: string;
    RelatedTopics?: DdgIaTopic[]; Results?: DdgIaTopic[];
  }>(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1&t=dreamstream`, {
    headers: { 'User-Agent': UA },
    signal,
    timeoutMs,
    retry: false
  });
  const results: WebResult[] = [];
  if (data.AbstractText && data.AbstractURL) {
    results.push({ title: data.Heading || query, url: data.AbstractURL, snippet: data.AbstractText });
  }
  for (const r of [...(data.Results || []), ...flattenIaTopics(data.RelatedTopics || [])]) {
    if (results.length >= limit) break;
    // A topic that only leads to its own category page is no source.
    if (r.FirstURL && r.Text && !/^https?:\/\/duckduckgo\.com\//i.test(r.FirstURL)) results.push({ title: r.Text.split(' - ')[0], url: r.FirstURL, snippet: r.Text });
  }
  return results.slice(0, limit);
};

/** Web pages: its HTML page, then the simpler Lite page when that refuses. Throws when neither ran the search. */
export const ddgWebSearch = async (
  query: string,
  signal?: AbortSignal,
  limit = 6,
  opts: { timeoutMs?: number; recency?: Recency } = {}
): Promise<WebResult[]> => {
  const until = Date.now() + (opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    // The second page keeps a third of the time.
    return await askPage('https://html.duckduckgo.com/html/', query, parseDdgHtml, limit, { signal, recency: opts.recency, timeoutMs: Math.round(((until - Date.now()) * 2) / 3) });
  } catch (err) {
    if (signal?.aborted || until - Date.now() < 500) throw err;
    return askPage('https://lite.duckduckgo.com/lite/', query, parseDdgLite, limit, { signal, recency: opts.recency, timeoutMs: until - Date.now() });
  }
};

/** The token its picture and video searches want. */
const getVqd = async (query: string, signal: AbortSignal | undefined, timeoutMs: number): Promise<string> => {
  const html = await fetchText(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`, {
    headers: { 'User-Agent': UA },
    accept: 'text/html',
    signal,
    timeoutMs,
    retry: false,
    refusal: isCheckPage
  });
  const match = html.match(/vqd=["']([\d-]+)["']/) || html.match(/vqd=([\d-]+)&/) || html.match(/"vqd":"([\d-]+)"/);
  if (!match) throw new HttpBodyError('duckduckgo.com gave no search token');
  return match[1];
};

/** The rows of a picture (`i.js`) or video (`v.js`) search. */
const mediaRows = async (kind: 'i' | 'v', query: string, signal: AbortSignal | undefined, timeoutMs: number, filter = kind === 'i' ? ',,,' : ',,,,,'): Promise<any[]> => {
  const until = Date.now() + timeoutMs;
  const vqd = await getVqd(query, signal, timeoutMs);
  const json = await fetchJson<{ results?: any[] }>(
    `https://duckduckgo.com/${kind}.js?l=us-en&o=json&q=${encodeURIComponent(query)}&vqd=${vqd}&f=${filter}&p=1`,
    { headers: { 'User-Agent': UA, Referer: 'https://duckduckgo.com/' }, signal, timeoutMs: Math.max(1, until - Date.now()), retry: false }
  );
  return Array.isArray(json?.results) ? json.results : [];
};

const pixels = (v: unknown): number | undefined => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 && n <= 100_000 ? n : undefined;
};

/** One row of the search answer; null without a picture that can be shown. Exported for its test. */
export const toImageResult = (r: any): ImageResult | null => {
  const url = typeof r?.image === 'string' ? r.image.trim() : '';
  if (!/^https?:\/\//i.test(url)) return null;
  const page = typeof r?.url === 'string' && /^https?:\/\//i.test(r.url) ? r.url : undefined;
  const width = pixels(r?.width);
  const height = pixels(r?.height);
  return {
    url,
    thumbnail: typeof r?.thumbnail === 'string' && r.thumbnail ? r.thumbnail : undefined,
    title: typeof r?.title === 'string' ? stripTags(r.title) || undefined : undefined,
    source: page,
    pageUrl: page,
    // One side alone says nothing about the shape.
    ...(width && height ? { width, height } : {})
  };
};

export const ddgImageSearch = async (query: string, signal?: AbortSignal, limit = 12, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ImageResult[]> => {
  const seen = new Set<string>();
  const out: ImageResult[] = [];
  for (const row of await mediaRows('i', query, signal, timeoutMs)) {
    const image = toImageResult(row);
    if (!image || seen.has(image.url)) continue;
    seen.add(image.url);
    out.push(image);
    if (out.length >= limit) break;
  }
  return out;
};

/** One video as the card shows it (apiTypes.ts VideoResult): only what its site states. */
export interface VideoSearchResult {
  title: string;
  url: string;
  thumbnail?: string;
  poster?: string;
  duration?: string;
  publisher?: string;
  views?: string;
  seconds?: number;
  publishedAt?: string;
  viewCount?: number;
  about?: string;
  chapters?: VideoChapterMark[];
  state?: VideoState;
  captions?: boolean;
  live?: 'now' | 'soon';
}

/** What a video search may be narrowed to: under 4 minutes, 4 to 20, over 20; and how long ago at most. */
export interface VideoFilter {
  length?: 'short' | 'medium' | 'long';
  recent?: 'day' | 'week' | 'month' | 'year';
}

export const formatViews = (n: unknown): string | undefined => {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return undefined;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M views`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K views`;
  return `${v} views`;
};

const isoOf = (v: unknown): string | undefined => {
  const at = typeof v === 'string' ? Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/.test(v) ? v : `${v.replace(/(\.\d{3})\d+$/, '$1')}Z`) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : undefined;
};

/** One row of the video answer; null without a title and an address. Exported for its test. */
export const toVideoResult = (r: any): VideoSearchResult | null => {
  const title = typeof r?.title === 'string' ? stripTags(r.title) : '';
  const url = typeof r?.content === 'string' ? r.content.trim() : '';
  if (!title || !/^https?:\/\//i.test(url)) return null;
  const seconds = secondsOf(r.duration);
  const chapters = chaptersIn(r.description, seconds);
  const views = Number(r?.statistics?.viewCount);
  const publishedAt = isoOf(r.published);
  const about = aboutIn(typeof r.description === 'string' ? decodeText(r.description.replace(/<[^>]+>/g, '')) : undefined);
  return {
    title,
    url,
    thumbnail: (r.images && (r.images.medium || r.images.large || r.images.small)) || undefined,
    duration: typeof r.duration === 'string' && r.duration ? r.duration : undefined,
    publisher: [r.uploader, r.publisher].find((v) => typeof v === 'string' && v) || undefined,
    views: formatViews(views),
    ...(seconds ? { seconds } : {}),
    ...(publishedAt ? { publishedAt } : {}),
    ...(views > 0 ? { viewCount: views } : {}),
    ...(about ? { about } : {}),
    ...(chapters.length ? { chapters } : {})
  };
};

/** Its filter knows a day, a week and a month; a year is left to whoever reads the dates. */
const videoFilter = ({ length, recent }: VideoFilter): string =>
  `${recent && recent !== 'year' ? `publishedAfter:${recent[0]}` : ''},,${length ? `videoDuration:${length}` : ''},,,`;

export const ddgVideoSearch = async (query: string, signal?: AbortSignal, limit = 8, filter: VideoFilter = {}): Promise<VideoSearchResult[]> =>
  (await mediaRows('v', query, signal, DEFAULT_TIMEOUT_MS, videoFilter(filter)))
    .map(toVideoResult)
    .filter((r): r is VideoSearchResult => r !== null)
    .slice(0, limit);
