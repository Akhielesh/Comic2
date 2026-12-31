// What the open web says about products: which ones testers name for a need, and per product the values asked about and
// what a tester liked and did not. One search for the guides and at most one a product, a few pages each, all at once
// and all under one clock. What was read is kept for a day, so the same question costs nothing again.

import type { ProductItem, ProductSpec } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { isFetchableUrl, readArticleKept } from '../tools/readArticle.js';
import { hostOf } from '../tools/http.js';
import { webSearch } from '../tools/search.js';
import { nameInHeading, namesProduct, sameProduct, tidy } from './names.js';
import { isAbout, pageFrom, pageKind, partAbout, prosAndCons, settle, specOn, type NeedWords, type ProductPage } from './pages.js';

const DAY = 24 * 3_600_000;
const PAGE_MS = 7_000;

/** Shops that forbid it or only sell, and places where anyone can write anything. Their pages are not read. */
const NOT_READ =
  /(?:^|\.)(?:amazon|ebay|walmart|bestbuy|target|costco|homedepot|lowes|wayfair|aliexpress|alibaba|temu|shein|etsy|youtube|reddit|quora|pinterest|facebook|instagram|tiktok|twitter|x|threads|linkedin|medium|slickdeals|camelcamelcamel|keepa)\.[a-z.]{2,6}$/i;
const mayRead = (url: string): boolean => isFetchableUrl(url) && !NOT_READ.test(hostOf(url));

const readPage = async (url: string, signal: AbortSignal | undefined, ms: number): Promise<ProductPage | null> => {
  if (ms < 1_000) return null;
  // Never through the reader proxy: that quota is for a page someone asked for by name.
  return pageFrom(await readArticleKept(url, signal, { allowJina: false, timeoutMs: Math.min(PAGE_MS, ms) }));
};

// ------------------------------------------------------------------------------ guides ---

export interface Guides {
  pages: ProductPage[];
  /** Products named in the guides' headings, the most named first. */
  names: string[];
  /** No web search ran: that says nothing about what exists. */
  down?: true;
}

const guidesKept = new TtlCache<Guides>(DAY, 60);
const GUIDE = /\b(?:best|top|tested|review|reviews|guide|picks|recommended|alternatives?|vs)\b/i;

/** The products that guides put in their headings, each once, the most named first. */
export const namesIn = (pages: readonly ProductPage[]): string[] => {
  const found: { name: string; pages: Set<string>; at: number }[] = [];
  for (const p of pages) {
    let n = 0;
    for (const b of p.blocks) {
      const name = b.type === 'h' && n < 14 ? nameInHeading(b.text) : null;
      if (!name) continue;
      n += 1;
      const had = found.find((f) => sameProduct(f.name, name));
      if (had) had.pages.add(p.site);
      else found.push({ name, pages: new Set([p.site]), at: found.length });
    }
  }
  return found.sort((a, b) => b.pages.size - a.pages.size || a.at - b.at).map((f) => f.name);
};

/** Tests and guides for a need. Never throws, except for the person's own stop. */
export const readGuides = async (question: string, what: string, signal: AbortSignal | undefined, until: number): Promise<Guides> => {
  const key = question.toLowerCase();
  const known = guidesKept.get(key);
  if (known) return known;
  const found = await webSearch(question, signal, 8);
  signal?.throwIfAborted();
  const urls = found.results.filter((r) => mayRead(r.url) && isAbout(r.title, what) && GUIDE.test(r.title)).slice(0, 3);
  const pages = (await Promise.all(urls.map((r) => readPage(r.url, signal, until - Date.now()).catch(() => null)))).filter((p): p is ProductPage => p !== null);
  signal?.throwIfAborted();
  const out: Guides = { pages, names: namesIn(pages), ...(found.status === 'error' ? { down: true } : {}) };
  if (pages.length) guidesKept.set(key, out);
  return out;
};

// ------------------------------------------------------------------------- one product ---

export type ProductFacts = Pick<ProductItem, 'specs' | 'liked' | 'disliked' | 'pages'> & { readAt: string; down?: true };

const factsKept = new TtlCache<ProductFacts>(DAY, 200);
/** For tests. */
export const __resetResearch = (): void => {
  guidesKept.clear();
  factsKept.clear();
};

const MOST_QUOTES = 3;

/** What these pages say about one product, by plain reading. */
export const factsFrom = (pages: readonly ProductPage[], name: string, needs: readonly NeedWords[], others: readonly string[]): Omit<ProductFacts, 'readAt'> => {
  const used = pages.flatMap((page) => {
    const part = partAbout(page, name, others);
    const kind = pageKind(page.site, name, page.title);
    return [{ page, part, kind }];
  });
  const specs = needs.flatMap((need): ProductSpec[] => {
    const one = settle(used.flatMap(({ page, part, kind }) => specOn(page, part, name, need, kind) ?? []));
    return one ? [one] : [];
  });
  const [liked, disliked]: [ProductFacts['liked'], ProductFacts['disliked']] = [[], []];
  for (const { page, part, kind } of used) {
    // A maker praising its own product is not a tester.
    if (kind !== 'test' || !part) continue;
    const got = prosAndCons(page, part);
    liked.push(...got.liked);
    disliked.push(...got.disliked);
  }
  const cited = new Set([...specs.flatMap((s) => [s.url, ...(s.other ? [s.other.url] : [])]), ...liked.map((q) => q.url), ...disliked.map((q) => q.url)]);
  return {
    specs,
    liked: liked.slice(0, MOST_QUOTES),
    disliked: disliked.slice(0, MOST_QUOTES),
    pages: used.filter(({ page, part }) => part || cited.has(page.url)).map(({ page, kind }) => ({ url: page.url, title: page.title.slice(0, 160), site: page.site, kind })).slice(0, 5)
  };
};

const enough = (f: Omit<ProductFacts, 'readAt'>, needs: readonly NeedWords[]): boolean => f.specs.length >= needs.length && f.liked.length > 0 && f.disliked.length > 0;

/**
 * The facts about one product. The guides already read are looked through first, and a search of its own is made only
 * for what they leave open. Never throws, except for the person's own stop.
 */
export const factsFor = async (
  o: { name: string; needs: readonly NeedWords[]; others: readonly string[]; guides: readonly ProductPage[]; pages: number },
  signal: AbortSignal | undefined,
  until: number
): Promise<ProductFacts> => {
  const key = JSON.stringify([o.name.toLowerCase(), o.needs.map((n) => [n.id, n.unit, n.words])]);
  const known = factsKept.get(key);
  if (known) return known;
  const now = () => new Date().toISOString();
  const first = factsFrom(o.guides, o.name, o.needs, o.others);
  if (enough(first, o.needs) || until - Date.now() < 2_500) return { ...first, readAt: now() };
  const open = o.needs.filter((n) => !first.specs.some((s) => s.need === n.id));
  const found = await webSearch(tidy(`${o.name} ${open.slice(0, 2).map((n) => n.label).join(' ')} ${o.pages > 1 ? 'review' : ''} specifications`), signal, 8);
  signal?.throwIfAborted();
  const rank = { maker: 0, test: 1, page: 2 };
  const seen = new Set(o.guides.map((g) => g.url));
  const about = found.results
    .filter((r) => mayRead(r.url) && !seen.has(r.url) && (namesProduct(r.title, o.name) || namesProduct(r.url.replace(/^https?:\/\/(?:www\.)?|[-_/.+]+|%[0-9a-f]{2}/gi, ' '), o.name)))
    .map((r) => ({ ...r, kind: pageKind(hostOf(r.url), o.name, r.title) }));
  // The maker's page for the figures and a test for the opinions, before a second of either.
  const best = [about.find((r) => r.kind === 'maker'), about.find((r) => r.kind === 'test'), ...about.sort((a, b) => rank[a.kind] - rank[b.kind])];
  const pick = [...new Map(best.flatMap((r) => (r ? [[r.url, r] as const] : []))).values()].slice(0, o.pages);
  const pages = (await Promise.all(pick.map((r) => readPage(r.url, signal, until - Date.now()).catch(() => null)))).filter((p): p is ProductPage => p !== null);
  signal?.throwIfAborted();
  const facts: ProductFacts = { ...factsFrom([...pages, ...o.guides], o.name, o.needs, o.others), readAt: now(), ...(found.status === 'error' ? { down: true as const } : {}) };
  // A half answer is not kept for a day.
  if (!facts.down && pages.length === pick.length && facts.pages.length) factsKept.set(key, facts);
  return facts;
};
