// News for the chat, the boards and the stock cards: free feeds, no key.
//
// The order is: Google News RSS, then the GDELT Project's index when that does not answer, then the
// last list we had for the same question (marked with its time), then, for a person's own question,
// recent web results. A list is kept ten minutes per question, place and language, so a headline
// card, a topic chip and a stock quote share one upstream call. Every request goes through http.ts,
// so each source has its budget (lib/providerUsage.ts). The parsers and the grouping are pure and
// unit-tested.

import type { NewsItem, NewsResultsArtifact, NewsStoryLink } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { fetchText } from './http.js';
import { GDELT_CREDIT, gdeltQuery, searchGdelt } from './gdelt.js';
import { webSearch } from './search.js';
import { clusterStories } from './storyMatch.js';

const RSS_BASE = 'https://news.google.com/rss';
const GOOGLE_CREDIT = { label: 'Google News', url: 'https://news.google.com/' };
const WEB_CREDIT = { label: 'Web search' };

/** The first source gets this long, so the backup still fits in a tool's time (toolDeadline.ts). */
const GOOGLE_TIMEOUT_MS = 5_500;
/** Both feeds together, the wait for the backup's queue included. */
const LOAD_BUDGET_MS = 14_000;
/** The web search after that. */
const WEB_BUDGET_MS = 4_500;
/** A list answers the same question for this long. */
export const NEWS_KEEP_MS = 10 * 60_000;
/** After a miss, the last list answers this long before the sources are asked again. */
const RETRY_MS = 60_000;
/** How old the last list may be when nothing answers. */
const LAST_LIST_MAX_AGE_MS = 24 * 3_600_000;
const MAX_LISTS = 200;
/** Stories read from a feed before grouping. */
const FEED_ITEMS = 48;

// Stable Google News section ids for topical feeds. Keyed by the loose topic words
// a model is likely to pass; unmapped topics fall through to a keyword search.
const TOPIC_SECTIONS: Record<string, string> = {
  top: 'TOP',
  headlines: 'TOP',
  world: 'WORLD',
  global: 'WORLD',
  international: 'WORLD',
  nation: 'NATION',
  national: 'NATION',
  business: 'BUSINESS',
  finance: 'BUSINESS',
  economy: 'BUSINESS',
  markets: 'BUSINESS',
  stocks: 'BUSINESS',
  technology: 'TECHNOLOGY',
  tech: 'TECHNOLOGY',
  entertainment: 'ENTERTAINMENT',
  sports: 'SPORTS',
  sport: 'SPORTS',
  science: 'SCIENCE',
  health: 'HEALTH',
  politics: 'NATION'
};

export interface NewsQuery {
  query?: string;
  topic?: string;
  /** ISO country code (e.g. "US", "GB", "IN"). */
  region?: string;
  /** Language code (e.g. "en", "fr"). */
  lang?: string;
}

/** Build the Google News locale params from a region/language pair. */
const localeParams = (region?: string, lang?: string): string => {
  const gl = (region || 'US').toUpperCase();
  const hl = `${(lang || 'en').toLowerCase()}-${gl}`;
  const ceid = `${gl}:${(lang || 'en').toLowerCase()}`;
  return `hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&ceid=${encodeURIComponent(ceid)}`;
};

/** Resolve a NewsQuery to a concrete Google News RSS URL. */
export const buildNewsUrl = (q: NewsQuery): string => {
  const loc = localeParams(q.region, q.lang);
  const query = (q.query || '').trim();
  // A free-text query always wins (most specific). Otherwise use a topical section
  // when we recognize the topic, else fall back to the top-headlines feed.
  if (query) {
    return `${RSS_BASE}/search?q=${encodeURIComponent(query)}&${loc}`;
  }
  const section = q.topic ? TOPIC_SECTIONS[q.topic.trim().toLowerCase()] : 'TOP';
  if (section && section !== 'TOP') {
    return `${RSS_BASE}/headlines/section/topic/${section}?${loc}`;
  }
  return `${RSS_BASE}?${loc}`;
};

const decodeEntities = (text: string): string =>
  text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&#x2F;|&#47;/g, '/')
    .replace(/&nbsp;/g, ' ');

// Google News double-escapes descriptions (&lt;ol&gt;&lt;li&gt;&lt;a href=…), so tags must be
// stripped AFTER entity decoding too — otherwise the UI shows literal markup (a real
// production bug: news cards rendered "<ol><li><a href=…" as text). Decode → strip →
// decode once more (for text like &amp;lt; that survives one pass) → collapse whitespace.
const stripTags = (html: string): string =>
  decodeEntities(decodeEntities(html.replace(/<[^>]+>/g, '')).replace(/<[^>]+>/g, ''))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// Pull the inner text of the first matching tag inside an <item> block.
const tagText = (block: string, tag: string): string | undefined => {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  if (!m) return undefined;
  const inner = m[1].replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '');
  return inner;
};

// Google News RSS tags the outlet as `<source url="https://www.wsj.com">The Wall
// Street Journal</source>`. The url attribute is the AUTHORITATIVE publisher
// homepage — far better than the news.google.com redirect link for picking the real
// favicon. Pull its hostname (sans www) as the canonical source domain. Pure.
export const sourceDomainOf = (block: string): string | undefined => {
  const m = block.match(/<source\b[^>]*\burl=["']([^"']+)["']/i);
  if (!m) return undefined;
  try {
    return new URL(decodeEntities(m[1])).hostname.replace(/^www\./i, '').toLowerCase() || undefined;
  } catch {
    return undefined;
  }
};

// Hard paywalls: outlets whose articles render as a wall (no readable body in-app),
// so a card full of them is a row of dead "open link" stories. We DEPRIORITIZE these
// and drop them entirely when there are enough open alternatives (see prioritizeNews).
const HARD_PAYWALL_DOMAINS = new Set([
  'wsj.com',
  'ft.com',
  'economist.com',
  'bloomberg.com',
  'nytimes.com',
  'washingtonpost.com',
  'theinformation.com',
  'barrons.com',
  'newyorker.com',
  'wired.com',
  'theatlantic.com',
  'businessinsider.com',
  'seekingalpha.com',
  'foreignpolicy.com',
  'hbr.org',
  'thetimes.co.uk',
  'telegraph.co.uk'
]);

/** True when the host (or a parent domain) is a known hard paywall. Pure. */
export const isPaywalled = (domain?: string): boolean => {
  if (!domain) return false;
  const d = domain.replace(/^www\./i, '').toLowerCase();
  if (HARD_PAYWALL_DOMAINS.has(d)) return true;
  // Match subdomains too (e.g. "europe.wsj.com").
  for (const base of HARD_PAYWALL_DOMAINS) if (d.endsWith(`.${base}`)) return true;
  return false;
};

/** Outlets a feed names without an address, so a subscribers-only one is still marked. */
const OUTLET_DOMAINS: Record<string, string> = {
  'the wall street journal': 'wsj.com',
  wsj: 'wsj.com',
  'financial times': 'ft.com',
  'the economist': 'economist.com',
  bloomberg: 'bloomberg.com',
  'bloomberg.com': 'bloomberg.com',
  'the new york times': 'nytimes.com',
  'the washington post': 'washingtonpost.com',
  "barron's": 'barrons.com',
  'the new yorker': 'newyorker.com',
  wired: 'wired.com',
  'the atlantic': 'theatlantic.com',
  'business insider': 'businessinsider.com',
  'the information': 'theinformation.com',
  'seeking alpha': 'seekingalpha.com',
  'foreign policy': 'foreignpolicy.com',
  'the times': 'thetimes.co.uk',
  'the telegraph': 'telegraph.co.uk'
};

/**
 * The other outlets on a story, from the list a headlines feed puts in the description:
 * `<ol><li><a href="…">Headline</a> <font>Outlet</font></li>…</ol>`. The first entry is the story
 * itself. Pure.
 */
export const relatedFromDescription = (descRaw: string | undefined, ownUrl: string): NewsStoryLink[] => {
  if (!descRaw) return [];
  const html = /&lt;(?:ol|li|a)\b/i.test(descRaw) ? decodeEntities(descRaw) : descRaw;
  const out: NewsStoryLink[] = [];
  const entry = /<a\b[^>]{0,2000}?href=["']([^"']{1,2000})["'][^>]{0,200}>([^<]{4,400})<\/a>(?:[^<]{0,40}<font\b[^>]{0,80}>([^<]{1,80})<\/font>)?/gi;
  for (const m of html.matchAll(entry)) {
    const url = decodeEntities(m[1]);
    const title = stripTags(m[2]);
    if (!/^https?:\/\//i.test(url) || !title || url === ownUrl) continue;
    const source = m[3] ? stripTags(m[3]) : undefined;
    const sourceDomain = source ? OUTLET_DOMAINS[source.toLowerCase()] : undefined;
    out.push({ title, url, ...(source ? { source } : {}), ...(sourceDomain ? { sourceDomain, ...(isPaywalled(sourceDomain) ? { paywall: true } : {}) } : {}) });
    if (out.length >= 10) break;
  }
  return out;
};

/**
 * Parse a Google News RSS document into structured items. Pure + testable.
 *
 * Google News titles arrive as "Headline - Source Name"; when a <source> tag is
 * present we strip the trailing " - Source" so the headline reads cleanly and the
 * source is surfaced separately.
 */
export const parseNewsRss = (xml: string, limit = 10): NewsItem[] => {
  const items: NewsItem[] = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null && items.length < limit) {
    const block = m[1];
    const rawTitle = tagText(block, 'title');
    const link = tagText(block, 'link');
    if (!rawTitle || !link) continue;

    const source = tagText(block, 'source');
    const sourceName = source ? stripTags(source) : undefined;
    let title = stripTags(rawTitle);
    if (sourceName && title.endsWith(` - ${sourceName}`)) {
      title = title.slice(0, -1 * ` - ${sourceName}`.length).trim();
    }

    const pubDate = tagText(block, 'pubDate');
    let publishedAt: string | undefined;
    if (pubDate) {
      const d = new Date(stripTags(pubDate));
      if (!Number.isNaN(d.getTime())) publishedAt = d.toISOString();
    }

    // Google News descriptions are usually just "<headline> <source>" with no real
    // summary, so drop anything that merely echoes the title rather than adding info.
    const descRaw = tagText(block, 'description');
    let snippet = descRaw ? stripTags(descRaw).slice(0, 240) : undefined;
    if (snippet && (snippet === title || snippet.startsWith(title))) snippet = undefined;
    // A snippet that still looks like markup/links after stripping adds nothing — drop it.
    if (snippet && /href=|<\w|news\.google\.com/i.test(snippet)) snippet = undefined;

    const sourceDomain = sourceDomainOf(block);
    const paywall = isPaywalled(sourceDomain);
    const related = relatedFromDescription(descRaw, stripTags(link)).filter((r) => r.source !== sourceName);

    items.push({
      title,
      url: stripTags(link),
      source: sourceName,
      ...(sourceDomain ? { sourceDomain } : {}),
      publishedAt,
      snippet,
      ...(paywall ? { paywall: true } : {}),
      ...(related.length ? { related } : {})
    });
  }
  return items;
};

/**
 * Smart paywall policy: keep readable (open) stories first; only fall back to
 * paywalled ones to fill the card when there aren't enough open alternatives. This
 * "automatically removes" dead WSJ/FT/NYT links from a healthy feed while never
 * leaving a thin business/finance feed empty. Stable (preserves feed order). Pure.
 */
export const prioritizeNews = (items: NewsItem[], limit: number): NewsItem[] => {
  const open = items.filter((i) => !i.paywall);
  const walled = items.filter((i) => i.paywall);
  // Enough open stories → drop paywalled entirely. Otherwise top up with the best
  // (highest-ranked) paywalled ones so the card stays full.
  const MIN_OPEN = 5;
  const ranked = open.length >= Math.min(MIN_OPEN, limit) ? open : [...open, ...walled];
  return ranked.slice(0, limit);
};

/** What one source answered, before it is grouped and cut to size. */
interface NewsList {
  items: NewsItem[];
  credit: { label: string; url?: string };
  /** When it was read (epoch ms). */
  readAt: number;
  /** An earlier list, shown because nothing answered. */
  stale?: true;
}

const lists = new TtlCache<NewsList>(NEWS_KEEP_MS, MAX_LISTS);
/** The last list that answered each question, for when no source does. */
const lastLists = new TtlCache<NewsList>(LAST_LIST_MAX_AGE_MS, MAX_LISTS);

/** No source answered and there is no earlier list. The message is safe to show. */
export class NewsUnavailableError extends Error {
  constructor() {
    super('The news sources did not answer');
    this.name = 'NewsUnavailableError';
  }
}

const sectionOf = (q: NewsQuery): string => (q.topic ? TOPIC_SECTIONS[q.topic.trim().toLowerCase()] ?? 'TOP' : 'TOP');

/** One key for the same question: case, spacing and a section's other names do not split it. */
const listKey = (q: NewsQuery): string => {
  const query = (q.query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return [(q.region || 'US').toUpperCase(), (q.lang || 'en').toLowerCase(), query ? `q:${query}` : `t:${sectionOf(q)}`].join('|');
};

const fromGoogle = async (q: NewsQuery): Promise<NewsItem[]> => {
  const xml = await fetchText(buildNewsUrl(q), { timeoutMs: GOOGLE_TIMEOUT_MS, accept: 'application/rss+xml, application/xml, text/xml', retry: false });
  // A consent page or an error page can come with status 200.
  if (!/<rss\b/i.test(xml.slice(0, 2_000))) throw new Error('Google News did not return a feed');
  const items = parseNewsRss(xml, FEED_ITEMS);
  // A search may find nothing; a headlines feed never does.
  if (!items.length && !(q.query || '').trim()) throw new Error('Google News returned an empty feed');
  return items;
};

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
/** The date a web result carries in its address or its first words, or undefined. Pure. */
export const webResultDate = (r: { url: string; snippet?: string }, now: number): string | undefined => {
  const at = (ms: number) => (Number.isFinite(ms) && ms <= now + 86_400_000 ? new Date(ms).toISOString() : undefined);
  const inUrl = /\/(20\d{2})[/-](\d{1,2})[/-](\d{1,2})(?=[/-]|$)/.exec(r.url);
  if (inUrl && Number(inUrl[2]) >= 1 && Number(inUrl[2]) <= 12) return at(Date.UTC(Number(inUrl[1]), Number(inUrl[2]) - 1, Number(inUrl[3])));
  const start = (r.snippet || '').slice(0, 60);
  const ago = /\b(\d{1,2}) (minute|hour|day)s? ago\b/i.exec(start);
  if (ago) return at(now - Number(ago[1]) * { minute: 60_000, hour: 3_600_000, day: 86_400_000 }[ago[2].toLowerCase() as 'minute' | 'hour' | 'day']);
  const named = /\b(?:([a-z]{3})[a-z]*\.? (\d{1,2}),? (20\d{2})|(\d{1,2}) ([a-z]{3})[a-z]*\.? (20\d{2}))\b/i.exec(start);
  if (!named) return undefined;
  const month = MONTHS.indexOf((named[1] || named[5]).toLowerCase());
  return month === -1 ? undefined : at(Date.UTC(Number(named[3] || named[6]), month, Number(named[2] || named[4])));
};

const WEB_NEWS_DAYS = 7;
/** Web results are news only when they say when they are from, and that is this week. */
const fromWeb = async (query: string, signal?: AbortSignal): Promise<NewsItem[]> => {
  const limit = AbortSignal.timeout(WEB_BUDGET_MS);
  const { results } = await webSearch(`${query} news`, signal ? AbortSignal.any([signal, limit]) : limit, 10);
  const now = Date.now();
  return results.flatMap((r): NewsItem[] => {
    const publishedAt = webResultDate(r, now);
    if (!publishedAt || now - Date.parse(publishedAt) > WEB_NEWS_DAYS * 86_400_000) return [];
    let domain = '';
    try {
      domain = new URL(r.url).hostname.replace(/^www\./, '').toLowerCase();
    } catch {
      return [];
    }
    return [{ title: r.title, url: r.url, source: domain, sourceDomain: domain, publishedAt, ...(r.snippet ? { snippet: r.snippet.slice(0, 240) } : {}) }];
  });
};

const markWalls = (items: NewsItem[]): NewsItem[] => items.map((i) => (isPaywalled(i.sourceDomain) ? { ...i, paywall: true } : i));

/** Ask the sources in turn. Runs to its end whoever stops waiting, so the next question finds the list. */
const loadNews = async (q: NewsQuery): Promise<NewsList> => {
  const deadline = Date.now() + LOAD_BUDGET_MS;
  const query = (q.query || '').trim();
  try {
    return { items: await fromGoogle(q), credit: GOOGLE_CREDIT, readAt: Date.now() };
  } catch {
    // Its failure is counted by the meter; the backup answers.
  }
  const words = gdeltQuery({ query, section: sectionOf(q), lang: q.lang, region: q.region });
  if (words) {
    try {
      const items = await searchGdelt(words, deadline);
      if (items.length) return { items: markWalls(items), credit: GDELT_CREDIT, readAt: Date.now() };
    } catch {
      // Busy or down too.
    }
  }
  throw new NewsUnavailableError();
};

/** Wait for shared work without owning it: a cancel or the time limit ends the wait, not the work. */
const waitFor = async <T>(work: Promise<T>, signal: AbortSignal | undefined, maxWaitMs?: number): Promise<T> => {
  signal?.throwIfAborted();
  let stop: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  work.catch(() => undefined); // nobody may be left waiting when it fails
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        stop = () => reject(signal?.reason ?? new DOMException('This operation was aborted', 'AbortError'));
        signal?.addEventListener('abort', stop, { once: true });
        if (maxWaitMs) timer = setTimeout(() => reject(new NewsUnavailableError()), maxWaitMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
    if (stop) signal?.removeEventListener('abort', stop);
  }
};

export interface FetchNewsOptions {
  /** Stop waiting after this long (the list still arrives for the next caller). */
  maxWaitMs?: number;
  /** May it fall back to a web search (a shared, limited quota)? For a person's own question only. */
  web?: boolean;
}

/** The whole list for a question: kept, live, or the last one we had. */
const newsList = async (q: NewsQuery, signal?: AbortSignal, opts: FetchNewsOptions = {}): Promise<NewsList> => {
  const key = listKey(q);
  try {
    return await waitFor(
      lists.getOrSet(key, async () => {
        const fresh = await loadNews(q);
        if (fresh.items.length) lastLists.set(key, fresh);
        return fresh;
      }),
      signal,
      opts.maxWaitMs
    );
  } catch (err) {
    if (signal?.aborted) throw err;
    const last = lastLists.get(key);
    if (last) {
      const kept: NewsList = { ...last, stale: true };
      lists.set(key, kept, RETRY_MS);
      return kept;
    }
    const query = (q.query || '').trim();
    if (!opts.web || !query) throw err;
    const items = markWalls(await fromWeb(query, signal));
    if (!items.length) throw err;
    const found: NewsList = { items, credit: WEB_CREDIT, readAt: Date.now() };
    lists.set(key, found);
    return found;
  }
};

/**
 * News for a query or a section, grouped into stories: each item is one story, led by a piece that
 * is open to read, with the other outlets on it under `related`.
 */
export const fetchNews = async (q: NewsQuery, signal?: AbortSignal, limit = 12, opts: FetchNewsOptions = {}): Promise<NewsResultsArtifact> => {
  const list = await newsList(q, signal, opts);
  const query = (q.query || '').trim();
  // Emit the EFFECTIVE topic so the client's topic chips highlight correctly:
  // a free-text query has no topic; a topical/headline feed normalizes to its
  // section key, defaulting to 'top' for the plain top-headlines feed.
  const topic = query ? undefined : (q.topic || '').trim().toLowerCase() || 'top';
  return {
    query,
    topic,
    items: prioritizeNews(clusterStories(list.items, query), limit),
    credit: list.credit,
    asOf: new Date(list.readAt).toISOString(),
    ...(list.stale ? { stale: true } : {})
  };
};

/** The list as a model reads it: numbered as the sources are, with the other outlets, the times and who answered. Pure. */
export const newsAsText = (data: NewsResultsArtifact, label: string): string => {
  const at = (iso?: string) => (iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : '');
  const lines = data.items.map((n, i) => {
    const others = [...new Set((n.related ?? []).map((r) => r.source ?? r.sourceDomain).filter(Boolean))].slice(0, 5);
    return (
      `[${i + 1}] ${n.title}${n.source ? ` — ${n.source}` : ''}${n.publishedAt ? ` (${at(n.publishedAt)})` : ''}${n.paywall ? ' [subscribers only]' : ''}\n${n.url}` +
      `${n.snippet ? `\n${n.snippet}` : ''}${n.outlets ? `\n${n.outlets} outlets carry this story${others.length ? `, also ${others.join(', ')}` : ''}` : ''}`
    );
  });
  const old = data.stale ? `\n\nThe news sources did not answer now: this is the list from ${at(data.asOf)}. Say so.` : '';
  const from = data.credit ? `\n\n(List from ${data.credit.label}${data.credit.url ? `, ${data.credit.url}` : ''}, read ${at(data.asOf)}. A news card with these stories is shown to the user.)` : '';
  return `Latest ${label}:\n${lines.join('\n\n')}${old}${from}`;
};

/** Every piece a query finds, ungrouped (openCoverage.ts looks for one story in it). */
export const fetchNewsPieces = async (q: NewsQuery, signal?: AbortSignal, opts: FetchNewsOptions = {}): Promise<NewsItem[]> =>
  (await newsList(q, signal, opts)).items.flatMap(({ related, ...item }) => [item, ...(related ?? [])]);

/** Test hook. */
export const __resetNews = (): void => {
  lists.clear();
  lastLists.clear();
};
