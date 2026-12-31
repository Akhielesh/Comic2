// The same story at publishers that are open to read. Used when a site does not let us read a piece
// or keeps it for its subscribers: the headline is matched against the news feed, pieces from other
// outlets are opened, and only what can really be read is offered, with a word on how each differs.

import type { NewsItem } from '../../../../apiTypes.js';
import type { ArticleBlock, OpenCoverage } from '../../../../shared/article.js';
import { TtlCache } from '../../lib/cache.js';
import { fetchNewsPieces, isPaywalled } from './news.js';
import { isGoogleNewsUrl } from './googleNews.js';
import { hostOf } from './http.js';
import { isHostBlocked, noteHostRefusal } from './readCache.js';
import { readArticleKept, type ReadArticleResult } from './readArticle.js';
import { headlineFromUrl, headlineOverlap, headlineWords, searchWords } from './storyMatch.js';

export interface StoryAsked {
  url: string;
  title?: string;
  /** The outlet's name or address, so its own pieces are left out. */
  source?: string;
  publishedAt?: string;
  /** Two-letter language of the piece. */
  lang?: string;
}

const MAX_OFFERED = 5;
/** Pages opened to check that they can be read. */
const MAX_OPENED = 5;
const OPEN_TIMEOUT_MS = 6_000;
/** The whole check: a person is waiting. */
const CHECK_MS = 8_500;
const NEWS_WAIT_MS = 7_000;
const SAME_WEEK_MS = 7 * 86_400_000;

/** Where a language's news is read, when all we know is the language. */
const REGION_OF: Record<string, string> = {
  en: 'US', fr: 'FR', de: 'DE', es: 'ES', it: 'IT', pt: 'BR', nl: 'NL', sv: 'SE', no: 'NO', da: 'DK', fi: 'FI', pl: 'PL', cs: 'CZ', hu: 'HU', ro: 'RO', el: 'GR',
  tr: 'TR', ru: 'RU', uk: 'UA', ar: 'EG', he: 'IL', hi: 'IN', bn: 'BD', ta: 'IN', te: 'IN', ja: 'JP', ko: 'KR', zh: 'TW', th: 'TH', vi: 'VN', id: 'ID'
};

const outletKey = (s: string | undefined): string => (s || '').toLowerCase().replace(/^the\s+/, '').replace(/^www\./, '').replace(/\.(?:com|org|net|co|news|info|co\.uk|[a-z]{2})$/i, '').replace(/[^\p{L}\p{N}]/gu, '');

/** Pieces on the asked story from other outlets that are open, best match first, one per outlet. Pure. */
export const matchPieces = (asked: StoryAsked & { title: string }, pieces: readonly NewsItem[]): NewsItem[] => {
  const words = headlineWords(asked.title);
  const own = new Set([outletKey(asked.source), isGoogleNewsUrl(asked.url) ? '' : outletKey(hostOf(asked.url))].filter(Boolean));
  const seen = new Set<string>();
  return pieces
    .map((item) => ({ item, ...headlineOverlap(words, headlineWords(item.title)) }))
    .filter(({ item, score, shared }) => {
      if (shared < 2 || score < 0.4) return false;
      if (item.paywall || isPaywalled(item.sourceDomain) || isPaywalled(hostOf(item.url)) || item.url === asked.url) return false;
      if ([item.sourceDomain, item.source, isGoogleNewsUrl(item.url) ? undefined : hostOf(item.url)].some((o) => own.has(outletKey(o)))) return false;
      if (asked.publishedAt && item.publishedAt && Math.abs(Date.parse(item.publishedAt) - Date.parse(asked.publishedAt)) > SAME_WEEK_MS) return false;
      return true;
    })
    .sort((a, b) => b.score - a.score || (b.item.publishedAt || '').localeCompare(a.item.publishedAt || ''))
    .filter(({ item }) => {
      const key = outletKey(item.sourceDomain || item.source || item.url);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(({ item }) => item);
};

const running = (blocks: readonly ArticleBlock[]): string => blocks.filter((b) => b.type === 'p' || b.type === 'quote' || b.type === 'list').map((b) => b.text).join('\n');

/** Names a text uses more than once in the middle of a sentence. */
const namesIn = (text: string): string[] => {
  const count = new Map<string, number>();
  for (const m of text.matchAll(/(?<=[\p{Ll},;] )(\p{Lu}[\p{L}'’-]{2,}(?: \p{Lu}[\p{L}'’-]+){0,2})/gu)) count.set(m[1], (count.get(m[1]) ?? 0) + 1);
  return [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([name]) => name);
};

const both = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** How a piece differs from the one asked for and from the other pieces, in plain words. Pure. */
export const howItDiffers = (
  piece: { publishedAt?: string; text: string },
  asked: { title: string; publishedAt?: string },
  others: readonly string[]
): string | undefined => {
  const said: string[] = [];
  if (piece.publishedAt && asked.publishedAt) {
    const minutes = Math.round((Date.parse(piece.publishedAt) - Date.parse(asked.publishedAt)) / 60_000);
    const far = Math.abs(minutes);
    if (far >= 60) {
      const n = far >= 2_880 ? Math.round(far / 1_440) : Math.round(far / 60);
      said.push(`${n} ${far >= 2_880 ? 'day' : 'hour'}${n === 1 ? '' : 's'} ${minutes > 0 ? 'newer' : 'older'}`);
    }
  }
  const known = `${asked.title}\n${others.join('\n')}`;
  const names = namesIn(piece.text).filter((name) => !known.includes(name)).slice(0, 2);
  if (names.length) said.push(`${said.length ? 'also' : 'Also'} brings in ${both(names)}`);
  return said.length ? said.join(', ') : undefined;
};

const describe = (item: NewsItem, page: ReadArticleResult | undefined, asked: { title: string; publishedAt?: string }, others: string[]): OpenCoverage => {
  const text = page?.ok ? running(page.blocks) : '';
  const publishedAt = page?.publishedAt ?? item.publishedAt;
  const differs = text ? howItDiffers({ publishedAt, text }, asked, others) : undefined;
  const dek = page?.ok ? page.dek ?? page.blocks.find((b) => b.type === 'p')?.text : item.snippet;
  const domain = item.sourceDomain ?? page?.resolvedHost ?? (isGoogleNewsUrl(item.url) ? undefined : hostOf(item.url));
  return {
    title: page?.title ?? item.title,
    url: page?.resolvedUrl ?? item.url,
    ...(item.source ?? page?.siteName ? { source: item.source ?? page?.siteName } : {}),
    ...(domain ? { sourceDomain: domain } : {}),
    ...(publishedAt ? { publishedAt } : {}),
    ...(dek ? { dek: dek.slice(0, 280) } : {}),
    ...(page?.ok && page.readMinutes ? { readMinutes: page.readMinutes } : {}),
    ...(differs ? { differs } : {}),
    ...(page?.ok ? { ready: true as const } : {})
  };
};

const FOUND_MS = 20 * 60_000;
const NONE_MS = 2 * 60_000;
const found = new TtlCache<OpenCoverage[]>(FOUND_MS, 200);

/** Test hook. */
export const __resetCoverage = (): void => found.clear();

const look = async (asked: StoryAsked & { title: string }): Promise<OpenCoverage[]> => {
  const lang = (asked.lang || 'en').toLowerCase().slice(0, 2);
  const where = { lang, region: REGION_OF[lang] ?? 'US' };
  let matches: NewsItem[] = [];
  // The headline's own words, then only its most telling ones.
  for (const max of [7, 4]) {
    const query = searchWords(asked.title, max);
    if (!query) break;
    const pieces = await fetchNewsPieces({ query, ...where }, undefined, { maxWaitMs: NEWS_WAIT_MS }).catch((): NewsItem[] => []);
    const more = matchPieces(asked, [...matches, ...pieces]);
    if (more.length) matches = more;
    if (matches.length >= 2) break;
  }
  if (!matches.length) return [];

  // Open them, so what is offered can really be read.
  const cut = AbortSignal.timeout(CHECK_MS);
  const tried = await Promise.all(
    matches.slice(0, MAX_OPENED).map(async (item) => {
      const host = item.sourceDomain ?? hostOf(item.url);
      if (isHostBlocked(host)) return { item, page: undefined, closed: true };
      const page = await readArticleKept(item.url, cut, { allowJina: false, timeoutMs: OPEN_TIMEOUT_MS }).catch(() => undefined);
      if (page?.siteWide && !cut.aborted) noteHostRefusal(page.resolvedHost ?? host, page.resolvedUrl ?? item.url);
      return { item, page, closed: !!page && !page.ok && page.access !== 'unreachable' };
    })
  );
  const open = tried.filter((t) => t.page?.ok);
  const texts = open.map((t) => running(t.page?.blocks ?? []));
  const ready = open.map((t, i) => describe(t.item, t.page, asked, texts.filter((_, k) => k !== i)));
  if (ready.length >= 2) return ready.slice(0, MAX_OFFERED);
  // Fewer than two could be checked: name the ones we did not get to, without promising they open here.
  const unchecked = [...tried.filter((t) => !t.page?.ok && !t.closed).map((t) => t.item), ...matches.slice(MAX_OPENED)];
  return [...ready, ...unchecked.map((item) => describe(item, undefined, asked, []))].slice(0, 3);
};

/** The same story, open to read elsewhere: up to five pieces, or none. Never throws. */
export const findOpenCoverage = async (asked: StoryAsked): Promise<OpenCoverage[]> => {
  const title = (asked.title || headlineFromUrl(asked.url) || '').trim().slice(0, 300);
  if (headlineWords(title).size < 2) return [];
  const key = `${(asked.lang || 'en').slice(0, 2)}|${outletKey(asked.source)}|${title.toLowerCase()}`;
  try {
    const out = await found.getOrSet(key, () => look({ ...asked, title }));
    if (!out.length) found.set(key, out, NONE_MS);
    return out;
  } catch {
    return [];
  }
};
