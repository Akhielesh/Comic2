// Which headlines tell the same story. Pure text work, no network: headlines become sets of
// telling words, and two headlines match when they share enough of them. Used to group a news
// list into stories and to find the same story at another publisher.

import type { NewsItem, NewsStoryLink } from '../../../../apiTypes.js';

const STOP = new Set(
  (
    'a an the and or but nor so yet if then than as at by for from in into of off on onto out over per to up via with without within about above after against ' +
    'along amid among around before behind below between beyond during since through throughout under until upon is are was were be been being am do does did has have had ' +
    'having can could may might must shall should will would it its this that these those he she they them his her their our your we you i who whom whose which what when ' +
    'where why how not no yes all any both each few more most other some such only own same too very just also now new news latest live update updates updated report reports ' +
    'reported says said say saying here there today yesterday tomorrow week year day days first last one two us vs video watch photos opinion analysis explained exclusive breaking'
  ).split(/\s+/)
);

const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/;

/** Light stemming: enough for "rates" to meet "rate" and "strikes" to meet "strike". */
const stem = (w: string): string => {
  if (w.length > 5 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 5 && /(?:sses|shes|ches|xes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) return w.slice(0, -1);
  if (w.length > 6 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 5 && w.endsWith('ed')) return w.slice(0, -2);
  return w;
};

/**
 * The telling words of a headline with their weight: names and numbers count double, since two
 * outlets keep those and change the rest.
 */
export const headlineWords = (title: string): Map<string, number> => {
  const out = new Map<string, number>();
  const raw = title.normalize('NFKC').match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || [];
  // In Title Case every word starts with a capital, so a capital says nothing about names.
  const words = raw.filter((w) => /\p{L}/u.test(w));
  const capitals = words.filter((w) => /^\p{Lu}/u.test(w)).length;
  const titleCase = words.length > 3 && capitals / words.length > 0.7;
  raw.forEach((w, i) => {
    if (UNSPACED.test(w)) {
      // No spaces between words: overlapping pairs of characters stand in for them.
      const chars = [...w];
      for (let k = 0; k + 1 < chars.length; k += 1) out.set(chars[k] + chars[k + 1], 1);
      return;
    }
    const plain = w.toLowerCase().replace(/['’]s$/, '').replace(/['’.]/g, '').replace(/^-+|-+$/g, '');
    if (plain.length < 2 || STOP.has(plain)) return;
    const isNumber = /^\d/.test(plain);
    const isName = !titleCase && i > 0 && /^\p{Lu}/u.test(w);
    const isAcronym = /^\p{Lu}{2,}$/u.test(w) && !(raw.length > 3 && raw.every((r) => r === r.toUpperCase()));
    const key = stem(plain);
    out.set(key, Math.max(out.get(key) ?? 0, isNumber || isName || isAcronym ? 2 : 1));
  });
  return out;
};

const total = (m: Map<string, number>): number => [...m.values()].reduce((n, w) => n + w, 0);

/**
 * How much two headlines share, 0 to 1 (against the shorter one), and how many words that is.
 * `ignore` holds words that say nothing here, like the ones the person searched for.
 */
export const headlineOverlap = (
  a: Map<string, number>,
  b: Map<string, number>,
  ignore: ReadonlySet<string> = new Set()
): { score: number; shared: number } => {
  const pick = (m: Map<string, number>) => (ignore.size ? new Map([...m].filter(([k]) => !ignore.has(k))) : m);
  const x = pick(a);
  const y = pick(b);
  const less = Math.min(total(x), total(y));
  if (!less) return { score: 0, shared: 0 };
  let weight = 0;
  let shared = 0;
  for (const [k, w] of x) {
    const v = y.get(k);
    if (v === undefined) continue;
    shared += 1;
    weight += Math.min(w, v);
  }
  return { score: Math.min(1, weight / less), shared };
};

const HOURS = 3_600_000;
/** Two pieces further apart than this are two days' stories, whatever their words. */
const SAME_STORY_WINDOW_H = 72;

const near = (a?: string, b?: string): boolean => {
  if (!a || !b) return true;
  const gap = Math.abs(Date.parse(a) - Date.parse(b));
  return !Number.isFinite(gap) || gap <= SAME_STORY_WINDOW_H * HOURS;
};

/** Two headlines about one story: three shared words covering a good part, or two covering most. */
export const sameStory = (o: { score: number; shared: number }): boolean => (o.shared >= 3 && o.score >= 0.45) || (o.shared >= 2 && o.score >= 0.6);

const outletOf = (i: { source?: string; sourceDomain?: string; url: string }): string => (i.sourceDomain || i.source || i.url).toLowerCase();

const asLink = (i: NewsItem | NewsStoryLink): NewsStoryLink => ({
  title: i.title,
  url: i.url,
  ...(i.source ? { source: i.source } : {}),
  ...(i.sourceDomain ? { sourceDomain: i.sourceDomain } : {}),
  ...(i.publishedAt ? { publishedAt: i.publishedAt } : {}),
  ...(i.paywall ? { paywall: true } : {})
});

/** At most this many other outlets are listed under a story (`outlets` still counts them all). */
const MAX_RELATED = 8;

/**
 * Group a feed into stories, in feed order. The piece that leads a story is the first one open to
 * read, so a subscribers-only original never hides an open version. Words in the search itself, or
 * in most of the headlines, do not make two pieces one story.
 */
export const clusterStories = (items: readonly NewsItem[], query = ''): NewsItem[] => {
  const words = items.map((i) => headlineWords(i.title));
  const ignore = new Set(headlineWords(query).keys());
  const seenIn = new Map<string, number>();
  for (const w of words) for (const k of w.keys()) seenIn.set(k, (seenIn.get(k) ?? 0) + 1);
  if (items.length >= 6) for (const [k, n] of seenIn) if (n > items.length * 0.45) ignore.add(k);

  const groups: { members: number[] }[] = [];
  items.forEach((item, i) => {
    const home = groups.find((g) =>
      g.members.some((m) => near(items[m].publishedAt, item.publishedAt) && sameStory(headlineOverlap(words[m], words[i], ignore)))
    );
    if (home) home.members.push(i);
    else groups.push({ members: [i] });
  });

  return groups.map(({ members }) => {
    const all = members.map((m) => items[m]);
    const lead = all.find((i) => !i.paywall) ?? all[0];
    const others = new Map<string, NewsStoryLink>();
    const add = (link: NewsStoryLink) => {
      const key = outletOf(link);
      if (key === outletOf(lead) || link.url === lead.url || others.has(key)) return;
      others.set(key, link);
    };
    for (const i of all) if (i !== lead) add(asLink(i));
    // What the feed itself lists under a story.
    for (const i of all) for (const r of i.related ?? []) add(asLink(r));
    const related = [...others.values()].sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
    const { related: _r, outlets: _o, ...own } = lead;
    return related.length ? { ...own, outlets: related.length + 1, related: related.slice(0, MAX_RELATED) } : own;
  });
};

/** The words of a headline to search for, in its own order: names and numbers first when there are too many. Pure. */
export const searchWords = (title: string, max = 7): string => {
  const all = (title.normalize('NFKC').match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) || [])
    .map((w) => w.replace(/['’]s$/, '').replace(/[.'’-]+$/, ''))
    .filter((w) => headlineWords(w).size > 0);
  const weights = headlineWords(title);
  const weightOf = (w: string) => Math.max(0, ...[...headlineWords(w).keys()].map((k) => weights.get(k) ?? 0));
  const unique = [...new Map(all.map((w) => [w.toLowerCase(), w])).values()];
  const keep = new Set([...unique].sort((a, b) => weightOf(b) - weightOf(a)).slice(0, max));
  return unique.filter((w) => keep.has(w)).join(' ');
};

/** A headline from an address that spells it ("/2026/12/29/night-ferry-returns-after-ten-years"), or undefined. Pure. */
export const headlineFromUrl = (url: string): string | undefined => {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return undefined;
  }
  const best = path
    .split('/')
    .map((p) => p.replace(/\.[a-z]{2,5}$/i, '').split(/[-_]+/).filter((w) => /\p{L}/u.test(w) && !/^(?=.*\d)[a-z0-9]{7,}$/i.test(w)))
    .sort((a, b) => b.length - a.length)[0];
  return best && best.length >= 4 ? best.join(' ') : undefined;
};
