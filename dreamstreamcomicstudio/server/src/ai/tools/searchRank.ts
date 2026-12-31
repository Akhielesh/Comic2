// What a web search needs, and what to do with what came back. Pure text work, no network.

import { canonicalUrl, copyWords } from '../../../../shared/citations.js';
import { hostOf } from './http.js';
import { decodeText } from './pageTree.js';

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
  /** When the page was published or last changed, as a day (YYYY-MM-DD), when the source says. */
  date?: string;
}

/** Only pages from this long ago until now. */
export type Recency = 'day' | 'week' | 'month' | 'year';
export const RECENCY_DAYS: Record<Recency, number> = { day: 2, week: 8, month: 32, year: 370 };
export const isRecency = (v: unknown): v is Recency => typeof v === 'string' && Object.hasOwn(RECENCY_DAYS, v);

export interface SearchNeed {
  /** The answer changes from day to day: ask the best source, keep it briefly, new pages first. */
  timely: boolean;
  /** Asked for the news itself. */
  news: boolean;
  /** A settled subject (what something is, who someone was): free sources and an encyclopedia do. */
  background: boolean;
}

const NEWS = /\b(?:news|headlines?|breaking)\b/i;
const TIMELY =
  /\b(?:today|tonight|yesterday|tomorrow|now|currently|current|latest|newest|recent(?:ly)?|this (?:week|weekend|month|year|morning|season|summer|winter|spring|autumn|fall)|last (?:night|week|month)|next (?:week|month|year)|scores?|standings|fixtures|prices?|cost|weather|forecast|schedule|release date|announced?|election|polls?|who (?:won|is winning)|open now|ceo of|president of|prime minister|closed|cancell?ed|strike|status|deals?|sale)\b/i;
const BACKGROUND =
  /^(?:what (?:is|are|was|were|does)|who (?:is|was|were)|when (?:was|were|did)|where (?:is|was)|how (?:do|does|did) .{3,60} work|define|explain)\b|\b(?:definition|meaning|etymology|biography|history) of\b|\b(?:definition|meaning|etymology|biography)$/i;

export const searchNeed = (query: string, now = new Date()): SearchNeed => {
  const q = query.trim();
  const news = NEWS.test(q);
  const years = [...q.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1]));
  const timely = news || TIMELY.test(q) || years.some((y) => y >= now.getUTCFullYear());
  return { timely, news, background: !timely && BACKGROUND.test(q) };
};

// ---------------------------------------------------------------- what a source gave ---

const DAY = 86_400_000;
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const ago = /^(?:(\d{1,3}|an?) (minute|hour|day|week|month)s? ago|yesterday|today)$/i;
const AGO_DAYS: Record<string, number> = { minute: 0, hour: 0, day: 1, week: 7, month: 30 };

/** A day (YYYY-MM-DD) out of whatever a source calls a date, or undefined. A day in the future is not a publish date. */
export const dayOf = (raw: unknown, now = Date.now()): string | undefined => {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const text = raw.trim();
  let at = Number.NaN;
  const since = ago.exec(text);
  if (since) at = now - (/^yesterday$/i.test(text) ? DAY : since[2] ? (Number(since[1]) || 1) * AGO_DAYS[since[2].toLowerCase()] * DAY : 0);
  else {
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    const words = /^(?:[a-z]{3,9},? )?(?:(\d{1,2})\.? ([a-z]{3,9})\.?|([a-z]{3,9})\.? (\d{1,2})),? (\d{4})\b/i.exec(text);
    if (iso) at = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    else if (words) {
      const month = MONTHS.indexOf((words[2] ?? words[3]).slice(0, 3).toLowerCase());
      if (month >= 0) at = Date.UTC(Number(words[5]), month, Number(words[1] ?? words[4]));
    }
  }
  if (!Number.isFinite(at) || at > now + DAY || at < Date.UTC(1990, 0, 1)) return undefined;
  return new Date(at).toISOString().slice(0, 10);
};

/** A search page's snippet often begins with the page's date: "Dec 3, 2026 · The ferry…", "2 days ago — …". */
const LEADING_DATE =
  /^((?:\d{1,3}|an?) (?:minute|hour|day|week|month)s? ago|yesterday|[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}|\d{1,2}\.? [A-Z][a-z]{2,8}\.? \d{4}|\d{4}-\d{2}-\d{2})\s*(?:[·—–|:-]|\.{3}|…)\s*/;

/** The most of a page's text a result carries. */
export const RESULT_SNIPPET_MAX = 400;

/** One clean result: plain text, the date taken out of the snippet, cut after a whole word. Null when it is no page. */
export const cleanResult = (raw: { title?: unknown; url?: unknown; snippet?: unknown; date?: unknown }, now = Date.now()): WebResult | null => {
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!/^https?:\/\/[^/\s]+\./i.test(url)) return null;
  const plain = (v: unknown): string =>
    typeof v === 'string'
      ? decodeText(v.replace(/<\/?[a-z][^<>]{0,300}>/gi, ''))
          .replace(/!\[[^\]]{0,200}\]\([^)]{0,500}\)/g, ' ')
          .replace(/\[([^\]]{1,200})\]\(https?:[^)]{0,500}\)/g, '$1')
          .replace(/(?:^|\s)#{1,6}\s+/g, ' ')
          .replace(/[\u200b\u200e\u200f\u202a-\u202e\ufeff]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
  let snippet = plain(raw.snippet);
  let date = dayOf(raw.date, now);
  const lead = LEADING_DATE.exec(snippet);
  if (lead) {
    snippet = snippet.slice(lead[0].length);
    date ??= dayOf(lead[1], now);
  }
  return { title: copyWords(plain(raw.title), 160) || hostOf(url), url, snippet: copyWords(snippet, RESULT_SNIPPET_MAX), ...(date ? { date } : {}) };
};

/** One page, also when a source links its phone or AMP copy. */
export const pageKey = (url: string): string => {
  try {
    const u = new URL(canonicalUrl(url));
    u.hostname = u.hostname.replace(/^(?:m|mobile|amp)\.(?=[^.]+\.[^.]+)/, '');
    u.pathname = u.pathname.replace(/\/amp\/?$/i, '') || '/';
    u.searchParams.delete('amp');
    return u.toString().replace(/\/$/, '');
  } catch {
    return url;
  }
};

// ------------------------------------------------------------------------- ranking ---

const PUBLIC_BODY = /(?:^|\.)(?:gov|mil|edu|int)(?:\.[a-z]{2})?$|\.(?:europa\.eu|ac\.[a-z]{2}|gouv\.fr|gob\.[a-z]{2}|go\.[a-z]{2}|bund\.de|gc\.ca|admin\.ch|govt\.nz)$/;

/** "python.org" for a question about Python: the subject's own site. */
const ownSite = (host: string, words: ReadonlySet<string>): boolean => {
  const labels = host.split('.');
  const at = labels.length >= 3 && labels[labels.length - 2].length <= 3 ? labels.length - 3 : labels.length - 2;
  const name = labels[at];
  return Boolean(name && name.length >= 4 && words.has(name));
};

const ageFactor = (date: string | undefined, now: number): number => {
  if (!date) return 1;
  const days = (now - Date.parse(date)) / DAY;
  return days <= 3 ? 1.3 : days <= 10 ? 1.2 : days <= 45 ? 1.1 : days <= 400 ? 1 : 0.75;
};

/** How many pages of one site come before the others get their turn. */
const PER_SITE = 2;

/**
 * One list out of what several sources gave: the same page once (with the longer text and any date), pages that more
 * sources name higher, public bodies and the subject's own site a little higher, new pages higher when the question is
 * about now, and at most two pages of a site before others get a place.
 */
export const mergeResults = (
  lists: readonly (readonly WebResult[])[],
  opts: { query: string; limit: number; timely?: boolean; recency?: Recency; now?: number }
): WebResult[] => {
  const now = opts.now ?? Date.now();
  const oldest = opts.recency ? new Date(now - RECENCY_DAYS[opts.recency] * DAY).toISOString().slice(0, 10) : '';
  const words = new Set(opts.query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const pages = new Map<string, { result: WebResult; score: number }>();
  for (const list of lists) {
    let rank = 0;
    for (const r of list) {
      // A source may ignore the window asked for: what says it is older does not belong.
      if (r.date && r.date < oldest) continue;
      const key = pageKey(r.url);
      const score = 1 / (10 + rank);
      rank += 1;
      const known = pages.get(key);
      if (!known) {
        pages.set(key, { result: { ...r }, score });
        continue;
      }
      known.score += score;
      if (r.snippet.length > known.result.snippet.length) known.result.snippet = r.snippet;
      known.result.date ??= r.date;
    }
  }
  const ranked = [...pages.values()].map(({ result, score }) => {
    const host = hostOf(result.url);
    const trust = PUBLIC_BODY.test(host) ? 1.2 : ownSite(host, words) ? 1.15 : 1;
    return { result, host, score: score * trust * (opts.timely || opts.recency ? ageFactor(result.date, now) : 1) };
  });
  ranked.sort((a, b) => b.score - a.score);
  const perSite = new Map<string, number>();
  const first: WebResult[] = [];
  const later: WebResult[] = [];
  for (const { result, host } of ranked) {
    const n = (perSite.get(host) ?? 0) + 1;
    perSite.set(host, n);
    (n <= PER_SITE ? first : later).push(result);
  }
  return [...first, ...later].slice(0, opts.limit);
};
