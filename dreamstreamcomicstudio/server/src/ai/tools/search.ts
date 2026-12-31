// Web search: which sources to ask, in which order, and one clean list out of what they gave.
//
// Sources (one without its key is left out):
//   our own SearXNG      SEARXNG_URL       a metasearch we run ourselves: no quota, so always first
//   Tavily, Brave, Exa   *_API_KEY         search APIs with a free allowance by the month (lib/providerUsage.ts)
//   Serper               SERPER_API_KEY    one-time credits, so after the free sources
//   DuckDuckGo, Bing                       their public result pages; both often refuse a server's address
//   public SearXNG                         volunteers' instances, two at a time
//   Wikipedia, DuckDuckGo's facts          an encyclopedia, not a web search
//
// The monthly allowances go where they matter: a research run and a question about now ask an API first; a settled
// subject asks the free sources first; anything else asks an API while more than a third of the day's share is left.
// The next source is asked when one fails, is slow, or gives fewer than three pages, and what they gave is merged and
// ranked (searchRank.ts).
//
// "Nothing found" is only said when a web search really ran. When none did, the last good answer to the same question
// stands in, marked with its time; else the outcome is an error, with the reason of every source.

import { ddgFacts, ddgWebSearch, type WebResult } from './duckduckgo.js';
import { envKey, fetchJson, fetchText, postJson } from './http.js';
import { cleanResult, mergeResults, RECENCY_DAYS, searchNeed, type Recency, type SearchNeed } from './searchRank.js';
import { askSources, type Source, type SourceMiss } from './sources.js';
import { TtlCache } from '../../lib/cache.js';
import { providerRoomToday } from '../../lib/providerUsage.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const PER_SOURCE_MS = 7_000;
/** Under the turn's own limit for a search (toolDeadline.ts), so it ends by itself. */
const TOTAL_MS = 17_000;
/** Fewer pages than this and one more source is asked. */
const THIN = 3;
/** What the APIs accept: 400 characters, 50 words. */
const MAX_QUERY_CHARS = 380;
const MAX_QUERY_WORDS = 48;

interface Asking {
  query: string;
  limit: number;
  need: SearchNeed;
  recency?: Recency;
}
type Raw = Parameters<typeof cleanResult>[0];
interface Engine {
  name: string;
  /** The keys it needs. */
  keys?: string[];
  /** An encyclopedia: its silence, or its answer, says nothing about whether the web was searched. */
  reference?: true;
  run: (a: Asking, signal: AbortSignal, timeoutMs: number) => Promise<Raw[]>;
}

const once = (signal: AbortSignal, timeoutMs: number) => ({ signal, timeoutMs, retry: false });
const since = (r: Recency): string => new Date(Date.now() - RECENCY_DAYS[r] * 86_400_000).toISOString();

// ------------------------------------------------------------------------ with a key ---

const tavily: Engine = {
  name: 'tavily',
  keys: ['TAVILY_API_KEY'],
  run: async ({ query, limit, need, recency }, signal, timeoutMs) => {
    const data = await postJson<{ results?: { title?: string; url?: string; content?: string; published_date?: string }[] }>(
      'https://api.tavily.com/search',
      // "basic" is one credit; news answers carry their dates.
      { query, max_results: limit, search_depth: 'basic', topic: need.news ? 'news' : 'general', ...(recency ? { time_range: recency } : {}) },
      { ...once(signal, timeoutMs), headers: { Authorization: `Bearer ${envKey('TAVILY_API_KEY')}` } }
    );
    return (data.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: r.content, date: r.published_date }));
  }
};

const FRESHNESS: Record<Recency, string> = { day: 'pd', week: 'pw', month: 'pm', year: 'py' };
const brave: Engine = {
  name: 'brave',
  keys: ['BRAVE_API_KEY'],
  run: async ({ query, limit, recency }, signal, timeoutMs) => {
    const params = new URLSearchParams({ q: query, count: String(Math.min(20, limit)), ...(recency ? { freshness: FRESHNESS[recency] } : {}) });
    const data = await fetchJson<{ web?: { results?: { title?: string; url?: string; description?: string; page_age?: string }[] } }>(
      `https://api.search.brave.com/res/v1/web/search?${params}`,
      { ...once(signal, timeoutMs), headers: { 'X-Subscription-Token': envKey('BRAVE_API_KEY') ?? '' } }
    );
    return (data.web?.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: r.description, date: r.page_age }));
  }
};

const exa: Engine = {
  name: 'exa',
  keys: ['EXA_API_KEY'],
  run: async ({ query, limit, recency }, signal, timeoutMs) => {
    const data = await postJson<{ results?: { title?: string; url?: string; publishedDate?: string; highlights?: string[] }[] }>(
      'https://api.exa.ai/search',
      { query, type: 'auto', numResults: Math.min(10, limit), contents: { highlights: true }, ...(recency ? { startPublishedDate: since(recency) } : {}) },
      { ...once(signal, timeoutMs), headers: { 'x-api-key': envKey('EXA_API_KEY') ?? '' } }
    );
    return (data.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: (r.highlights ?? []).join(' … '), date: r.publishedDate }));
  }
};

const serper: Engine = {
  name: 'serper',
  keys: ['SERPER_API_KEY'],
  run: async ({ query, limit, recency }, signal, timeoutMs) => {
    const data = await postJson<{ organic?: { title?: string; link?: string; snippet?: string; date?: string }[] }>(
      'https://google.serper.dev/search',
      { q: query, num: Math.min(10, limit), ...(recency ? { tbs: `qdr:${recency[0]}` } : {}) },
      { ...once(signal, timeoutMs), headers: { 'X-API-KEY': envKey('SERPER_API_KEY') ?? '' } }
    );
    return (data.organic ?? []).map((r) => ({ title: r.title, url: r.link, snippet: r.snippet, date: r.date }));
  }
};

// ---------------------------------------------------------------------- without a key ---

/** Bing links through its own address and carries the page's in `u` ("a1" and the address in base64). */
const unwrapBing = (href: string): string => {
  try {
    const u = new URL(href);
    if (!/(^|\.)bing\.com$/.test(u.hostname) || !u.pathname.startsWith('/ck/')) return href;
    const real = Buffer.from((u.searchParams.get('u') ?? '').replace(/^a1/, ''), 'base64url').toString('utf8');
    return /^https?:\/\//.test(real) ? real : '';
  } catch {
    return '';
  }
};

/** Parse Bing's organic results (`li.b_algo`). Pure + testable. */
export const parseBingHtml = (html: string, limit = 6): WebResult[] => {
  const results: WebResult[] = [];
  const blockRe = /<li class="b_algo"[\s\S]*?(?=<li class="b_algo"|<\/ol>|$)/g;
  let bm: RegExpExecArray | null;
  while ((bm = blockRe.exec(html)) !== null && results.length < limit) {
    const block = bm[0];
    const a = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    const p = block.match(/<p[^>]*class="[^"]*b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const result = cleanResult({ title: a[2], url: unwrapBing(a[1].replace(/&amp;/g, '&')), snippet: p?.[1] });
    if (result) results.push(result);
  }
  return results;
};

const bing: Engine = {
  name: 'bing',
  run: async ({ query, limit }, signal, timeoutMs) => {
    const html = await fetchText(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=en&cc=us`, {
      ...once(signal, timeoutMs),
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
      accept: 'text/html',
      // A real answer has its list, even an empty one.
      refusal: (page) => !/id="b_results"|class="b_no\b/i.test(page)
    });
    return parseBingHtml(html, limit);
  }
};

const duckduckgo: Engine = {
  name: 'duckduckgo',
  run: ({ query, limit, recency }, signal, timeoutMs) => ddgWebSearch(query, signal, limit, { timeoutMs, recency })
};

const facts: Engine = { name: 'duckduckgo-facts', reference: true, run: ({ query, limit }, signal, timeoutMs) => ddgFacts(query, signal, limit, timeoutMs) };

/** Wikipedia full-text search: always answers, good on a settled subject, never a search of the web. */
export const wikipediaSearch = async (query: string, signal: AbortSignal, limit: number, timeoutMs = PER_SOURCE_MS): Promise<Raw[]> => {
  const data = await fetchJson<{ query?: { search?: { title?: string; snippet?: string }[] } }>(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json&origin=*`,
    { signal, timeoutMs }
  );
  return (data.query?.search ?? [])
    .filter((r) => r.title)
    .map((r) => ({ title: r.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent((r.title as string).replace(/ /g, '_'))}`, snippet: r.snippet }));
};
const wikipedia: Engine = { name: 'wikipedia', reference: true, run: ({ query, limit }, signal, timeoutMs) => wikipediaSearch(query, signal, limit, timeoutMs) };

export interface SearxResult {
  title?: string;
  url?: string;
  content?: string;
  publishedDate?: string;
}
export const parseSearxngJson = (data: { results?: SearxResult[] }, limit: number): WebResult[] =>
  (data.results ?? [])
    .filter((r) => r.title)
    .map((r) => cleanResult({ title: r.title, url: r.url, snippet: r.content, date: r.publishedDate }))
    .filter((r): r is WebResult => r !== null)
    .slice(0, limit);

const askSearxng = async (base: string, { query, limit, recency }: Asking, signal: AbortSignal, timeoutMs: number): Promise<WebResult[]> => {
  const params = new URLSearchParams({ q: query, format: 'json', language: 'en', safesearch: '0', ...(recency ? { time_range: recency } : {}) });
  return parseSearxngJson(await fetchJson<{ results?: SearxResult[] }>(`${base.replace(/\/$/, '')}/search?${params}`, once(signal, timeoutMs)), limit);
};

const searxng: Engine = { name: 'searxng', keys: ['SEARXNG_URL'], run: (a, signal, timeoutMs) => askSearxng(envKey('SEARXNG_URL') as string, a, signal, timeoutMs) };

/** Volunteers' instances. They come and go, and most refuse programs, so two are asked at once and none is waited for long. */
const PUBLIC_SEARXNG = ['https://searx.be', 'https://searx.tiekoetter.com', 'https://search.bus-hit.me', 'https://priv.au'];
const searxngPublic: Engine = {
  name: 'searxng-public',
  run: async (a, signal, timeoutMs) => {
    const asked = await askSources(
      PUBLIC_SEARXNG.map((base): Source<WebResult[]> => ({ name: base, ask: (s, ms) => askSearxng(base, a, s, ms) })),
      { enough: (got) => got.some((g) => g.value.length > 0), signal, totalMs: timeoutMs, eachMs: 3_500, together: 2 }
    );
    const best = asked.answers.find((g) => g.value.length) ?? asked.answers[0];
    if (!best) throw new Error('no public instance answered');
    return best.value;
  }
};

// ------------------------------------------------------------------------------ order ---

const MONTHLY = [tavily, brave, exa];
const hasKeys = (e: Engine): boolean => (e.keys ?? []).every((k) => envKey(k));
/** Below this share of its day, an API is kept for research and for questions about now. */
const KEEP_BACK = 1 / 3;

/** The sources for one question, first to last. */
export const searchOrder = (need: SearchNeed, research: boolean): string[] => orderOf(need, research).map((e) => e.name);
const orderOf = (need: SearchNeed, research: boolean): Engine[] => {
  const room = new Map(MONTHLY.map((e) => [e, providerRoomToday(e.name)]));
  // The one with the most left first, so they wear down together.
  const apis = MONTHLY.filter((e) => hasKeys(e) && room.get(e)! > 0).sort((a, b) => room.get(b)! - room.get(a)!);
  const important = research || need.timely;
  const now = need.background && !research ? [] : apis.filter((e) => important || room.get(e)! > KEEP_BACK);
  const later = apis.filter((e) => !now.includes(e));
  return [searxng, ...now, ...(important ? [serper] : []), duckduckgo, bing, ...later, ...(important ? [] : [serper]), searxngPublic, wikipedia, facts].filter(hasKeys);
};

// -------------------------------------------------------------------------- the search ---

export interface WebSearchOutcome {
  results: WebResult[];
  /** The sources the results came from ("tavily", "duckduckgo+bing"), or 'none'. */
  provider: string;
  /** Sources that were asked, or were not allowed to be ("tavily(budget)"), for diagnostics. */
  tried: string[];
  /**
   *   'ok'    there are results.
   *   'empty' a web search ran and found nothing for these words.
   *   'error' no web search ran (refused, too slow, over a limit): that says nothing about what exists.
   */
  status: 'ok' | 'empty' | 'error';
  /** The sources that did not answer, and why, in safe words. */
  missed?: SourceMiss[];
  /** Results, but only out of an encyclopedia, because no web search ran: they may not know about now. */
  referenceOnly?: true;
  /** An earlier answer to the same question, because nothing answered now, and when it was found. */
  stale?: true;
  asOf?: string;
}

export interface WebSearchOptions {
  /** A research run: the best sources first, and a second one for more pages. */
  purpose?: 'research';
  recency?: Recency;
}

// The same question again costs nothing for a while: five minutes for one about now, six hours for the rest. It is
// kept longer than that only to stand in when nothing answers.
const TIMELY_KEEP_MS = 5 * 60_000;
const KEEP_MS = 6 * 3_600_000;
const TIMELY_STAND_IN_MS = 6 * 3_600_000;
const STAND_IN_MS = 3 * 86_400_000;
const answered = new TtlCache<WebSearchOutcome>(KEEP_MS, 400, STAND_IN_MS);
/** Test hook. */
export const __resetWebSearch = (): void => answered.clear();

const tidyQuery = (query: string): string => query.replace(/\s+/g, ' ').trim().split(' ').slice(0, MAX_QUERY_WORDS).join(' ').slice(0, MAX_QUERY_CHARS);

/** Search the web. Never throws. */
export const webSearch = async (query: string, signal?: AbortSignal, limit = 6, opts: WebSearchOptions = {}): Promise<WebSearchOutcome> => {
  const q = tidyQuery(query);
  const { recency } = opts;
  const research = opts.purpose === 'research';
  const asked = searchNeed(q);
  const need: SearchNeed = recency ? { ...asked, timely: true, background: false } : asked;
  const key = `${limit}:${recency ?? ''}:${research ? 'r' : ''}:${q.toLowerCase()}`;
  const known = answered.get(key);
  if (known) return known;
  if (!q) return { results: [], provider: 'none', tried: [], status: 'empty' };

  const asking: Asking = { query: q, limit: Math.max(limit, 8), need, recency };
  const engines = orderOf(need, research);
  const pages = (lists: WebResult[][], n: number) => mergeResults(lists, { query: q, limit: n, timely: need.timely, recency });
  const isReference = (name: string): boolean => Boolean(engines.find((e) => e.name === name)?.reference);
  const wanted = research ? limit : Math.min(THIN, limit);
  // A settled subject asks the encyclopedia at the same time as the first web source.
  if (need.background) engines.splice(1, 0, ...engines.splice(engines.indexOf(wikipedia), 1));

  const { answers, missed } = await askSources(
    engines.map((e): Source<WebResult[]> => ({
      name: e.name,
      ask: async (s, ms) => (await e.run(asking, s, ms)).map((r) => cleanResult(r)).filter((r): r is WebResult => r !== null)
    })),
    {
      signal,
      totalMs: TOTAL_MS,
      eachMs: PER_SOURCE_MS,
      together: need.background ? 2 : 1,
      enough: (got) => {
        const web = got.filter((g) => !isReference(g.source));
        if (!web.length && need.timely) return false;
        const found = pages(web.map((g) => g.value), wanted).length;
        return found >= wanted || (need.background && found > 0 && pages(got.map((g) => g.value), wanted).length >= wanted);
      }
    }
  );

  const tried = [...answers.map((a) => a.source), ...missed.map((m) => (m.why === 'budget' ? `${m.source}(budget)` : m.source))];
  const webRan = answers.some((a) => !isReference(a.source));
  // An encyclopedia fills a web answer only when that is thin: it is asked last for a reason.
  const used = answers.filter((a) => a.value.length);
  const web = used.filter((a) => !isReference(a.source));
  const from = web.length && !need.background && pages(web.map((a) => a.value), wanted).length >= wanted ? web : used;
  const results = pages(from.map((a) => a.value), limit);
  const said = missed.length ? { missed } : {};

  if (results.length && (webRan || need.background)) {
    const out: WebSearchOutcome = { results, provider: from.map((a) => a.source).join('+'), tried, status: 'ok', ...said };
    answered.set(key, out, need.timely ? TIMELY_KEEP_MS : KEEP_MS);
    return out;
  }
  if (!webRan && !signal?.aborted) {
    const earlier = answered.getStale(key, need.timely ? TIMELY_STAND_IN_MS : STAND_IN_MS);
    if (earlier) return { ...earlier.value, ...said, tried, stale: true, asOf: new Date(earlier.at).toISOString() };
  }
  if (results.length) return { results, provider: from.map((a) => a.source).join('+'), tried, status: 'ok', referenceOnly: true, ...said };
  return { results: [], provider: 'none', tried, status: webRan ? 'empty' : 'error', ...said };
};
