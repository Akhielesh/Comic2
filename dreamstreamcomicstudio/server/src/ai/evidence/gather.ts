// Everything the evidence board does with the outside world for one claim: two web searches (one for it, one against),
// the pages behind them, the register of papers, and what publishers later said about those papers. All under one clock.
// What was read is kept in memory for a few hours, so the same claim costs nothing again. Published fact checks are not
// kept (evidence/sources.ts) and are asked for by the tool itself.

import type { EvidenceBoardArtifact, EvidenceFinding, EvidenceKind } from '../../../../apiTypes.js';
import type { ArticleBlock } from '../../../../shared/article.js';
import { speaksOfItself } from '../../../../shared/evidence/bodies.js';
import { canonicalUrl } from '../../../../shared/citations.js';
import { TtlCache } from '../../lib/cache.js';
import { hostOf } from '../tools/http.js';
import { isFetchableUrl, readArticleKept } from '../tools/readArticle.js';
import { webSearch, type WebSearchOutcome } from '../tools/search.js';
import { askSources, type Source } from '../tools/sources.js';
import { headlineOverlap, headlineWords } from '../tools/storyMatch.js';
import { crossrefNotices, crossrefPaper, crossrefPapers, openAlexPapers, openAlexReady, titleMarks, type Paper } from './sources.js';
import { designIn, doiIn, isPreprint, kindOf, peopleIn } from './kinds.js';
import { originsOf, paragraphsOf, passagesOn, sentencesIn, type Passage } from './passages.js';

const TOTAL_MS = 16_000;
const SEARCH_MS = 8_000;
const PAGE_MS = 6_500;
const NOTICE_MS = 3_500;
const MOST_PAGES = 8;
const MOST_PAPERS = 4;
const MOST_ORIGINS = 11;
const KEEP_MS = 6 * 3_600_000;

/** Places where anyone can write anything, shops, and pages with nothing to read. */
const NOT_READ =
  /(?:^|\.)(?:youtube|youtu|tiktok|facebook|instagram|twitter|x|threads|linkedin|pinterest|reddit|quora|snapchat|tumblr|telegram|t|amazon|ebay|walmart|etsy|aliexpress|temu|scribd|slideshare|coursehero|chegg|answers|brainly|gutefrage)\.[a-z.]{2,6}$/i;
const mayRead = (url: string): boolean => isFetchableUrl(url) && !NOT_READ.test(hostOf(url));

export interface Origin extends Omit<EvidenceFinding, 'id' | 'quote' | 'side'> {
  passages: Passage[];
  /** The whole text that was read, to check a name or a quote against. */
  text: string;
}
export interface Gathered {
  claim: string;
  about: EvidenceBoardArtifact['about'];
  sources: Origin[];
  pages: EvidenceBoardArtifact['pages'];
  checks: Omit<EvidenceBoardArtifact['checks'], 'factChecks'>;
  /** Why the web search failed, in safe words. */
  why?: string;
  at: string;
}
export interface Question {
  claim: string;
  against: string;
  /** Key words for the register of papers. */
  papers?: string;
  about: EvidenceBoardArtifact['about'];
}

const kept = new TtlCache<Gathered>(KEEP_MS, 60);
/** For tests. */
export const __resetGather = (): void => kept.clear();
const keyOf = (q: Question): string => `${q.about}|${q.claim.toLowerCase().replace(/\s+/g, ' ')}`;

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
const cut = (s: string | undefined, max: number): string => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const siteOf = (url: string): string => hostOf(url).replace(/^www\./, '');
const RETELLS: ReadonlySet<EvidenceKind> = new Set(['news', 'page', 'opinion', 'company']);

const paperLinks = (blocks: readonly ArticleBlock[], text: string): string[] => {
  const links = blocks.flatMap((b) => (b.type === 'p' || b.type === 'quote' ? (b.spans ?? []) : b.type === 'list' ? b.items.flatMap((i) => i.spans ?? []) : [])).flatMap((s) => (s.href ? (doiIn(s.href) ?? []) : []));
  const written = [...text.matchAll(/\b10\.\d{4,9}\/\S+/g)].slice(0, 40).flatMap((m) => doiIn(m[0]) ?? []);
  return [...new Set([...links, ...written])];
};

/**
 * The DOI a page gives for itself in its text: on a line of its own near the top, or in "Cite this article". Any other
 * one it holds is a paper it cites.
 */
export const ownDoi = (paragraphs: readonly string[]): string | undefined => {
  const lines = paragraphs.filter(Boolean);
  const alone = lines.slice(0, 15).find((l) => l.length < 240 && /^(?:doi:?\s*|https?:\/\/(?:dx\.)?doi\.org\/|doi:?\s*https?:\/\/(?:dx\.)?doi\.org\/)10\.\d{4,9}\/\S+$/i.test(l));
  const cited = lines.find((l) => l.length < 800 && /^(?:how to )?(?:cite (?:this|as)|citation:|to cite this)/i.test(l) && doiIn(l));
  return alone || cited ? doiIn((alone ?? cited)!) : undefined;
};

/** The words a site puts at the top of a paper that was taken back. */
const TAKEN_BACK = /\bthis (?:article|paper|study|manuscript|preprint) (?:has been|was|is) (?:retracted|withdrawn)\b/i;

/** The first words of a byline that are a name, not a list of links and dates. */
const writer = (byline: string | undefined): string | undefined => {
  const s = cut(byline, 120).replace(/^by\s+/i, '').split(/\s*(?:\||\u2022|\u00b7|\bpublished\b|\bupdated\b)\s*/i)[0];
  return s && s.length <= 80 && !/https?:|@/.test(s) ? s : undefined;
};

type Read = { source: Origin; dois: string[] } | { url: string; title: string };
const readOne = async (r: { url: string; title: string }, q: Question, words: Map<string, number>, signal: AbortSignal | undefined, ms: number): Promise<Read> => {
  const miss = { url: r.url, title: r.title };
  if (ms < 1_000) return miss;
  const page = await readArticleKept(r.url, signal, { allowJina: false, timeoutMs: Math.min(PAGE_MS, ms) }).catch(() => null);
  if (!page?.ok) return miss;
  const url = page.resolvedUrl ?? page.url ?? r.url;
  const written = cut(page.title, 240) || r.title;
  const paragraphs = paragraphsOf(page.blocks);
  const text = paragraphs.filter(Boolean).join('\n');
  const kind = kindOf({ url, title: written, siteName: page.siteName, section: page.section, byline: page.byline, publishedAt: page.publishedAt }, q.claim);
  // A journal's page, or one nobody knows, may be a paper that was taken back. A headline "Retracted: ..." is news about one.
  const mayBePaper = kind === 'study' || kind === 'page' || Boolean(page.doi);
  const marks = mayBePaper ? titleMarks(written) : { title: written, withdrawn: false };
  const title = cut(marks.title, 200);
  const takenBack = marks.withdrawn || (kind === 'study' && TAKEN_BACK.test(text.slice(0, 1_200)));
  const dois = paperLinks(page.blocks, text);
  const top = text.slice(0, 4_000);
  const date = /^\d{4}-\d{2}-\d{2}/.exec(page.publishedAt ?? '')?.[0];
  const source = clean<Origin>({
    url, title, site: siteOf(url), kind, readAt: new Date().toISOString(), date, who: writer(page.byline),
    ...(kind === 'study' ? { doi: doiIn(page.doi ?? '') ?? doiIn(url) ?? ownDoi(paragraphs), design: designIn(title, top), people: peopleIn(top), preprint: isPreprint(url) ? (true as const) : undefined } : {}),
    ...(kind === 'official' && speaksOfItself(siteOf(url), q.claim, q.about) ? { own: true as const } : {}),
    ...(takenBack ? { notice: { kind: 'retracted' as const, url } } : {}),
    passages: passagesOn(page.dek && !text.includes(page.dek) ? [page.dek, '', ...paragraphs] : paragraphs, words), text: `${title}\n${page.byline ?? ''}\n${page.siteName ?? ''}\n${page.dek ?? ''}\n${text}`
  });
  return { source, dois };
};

/** A paper someone asked about by its DOI is on the board whatever its summary says: its opening words stand in. */
const opening = (p: Paper): Passage[] => {
  const s = p.summary ?? '';
  const all = sentencesIn(s);
  const to = all.find((x) => x.to >= 120 && x.to <= 340)?.to ?? all.filter((x) => x.to <= 340).pop()?.to;
  return [{ text: to ? s.slice(0, to).trim() : p.title, score: 0 }];
};

const fromPaper = (p: Paper, words: Map<string, number>, asked: boolean): Origin => {
  const found = passagesOn([p.summary ?? ''], words, 2);
  return clean<Origin>({
    url: p.url, title: p.title, site: p.journal ?? 'doi.org', kind: 'study', readAt: new Date().toISOString(), date: p.date, who: p.who, doi: p.doi, journal: p.journal,
    design: designIn(p.title, p.summary ?? ''), people: peopleIn(p.summary ?? ''), abstract: true, preprint: p.preprint, notice: p.notice,
    passages: found.length || !asked ? found : opening(p), text: `${p.title}\n${p.who ?? ''}\n${p.journal ?? ''}\n${p.summary ?? ''}`
  });
};

/** A number on a page could still be another paper's: nothing is copied from a record whose title is a different one. */
const samePaper = (a: string, b: string): boolean => headlineOverlap(headlineWords(a), headlineWords(b)).score >= 0.6;

/** The papers that bear on the claim, the closest first; how often a paper is cited only settles a near tie. */
export const pickPapers = (papers: readonly Paper[], words: Map<string, number>, most = MOST_PAPERS): Paper[] => {
  const byDoi = new Map<string, Paper>();
  for (const p of papers) {
    const had = byDoi.get(p.doi);
    byDoi.set(p.doi, had ? { ...p, ...had, summary: had.summary ?? p.summary, notice: had.notice ?? p.notice } : p);
  }
  return [...byDoi.values()]
    .flatMap((p) => {
      const title = headlineOverlap(headlineWords(p.title), words);
      const whole = headlineOverlap(headlineWords(`${p.title}. ${p.summary ?? ''}`), words);
      const review = designIn(p.title, '')?.type === 'review' ? 0.2 : 0;
      return p.summary && whole.shared >= Math.min(2, words.size) ? [{ p, score: title.score + whole.score + review + Math.min(0.3, Math.log10(1 + (p.cited ?? 0)) / 12) }] : [];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map((x) => x.p);
};

/** First of one list, first of the other, and so on: neither side of the question gets the better places. */
const taking = <T>(a: readonly T[], b: readonly T[]): T[] => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter((x): x is T => x !== undefined);

const pickPages = (found: readonly WebSearchOutcome[]): { url: string; title: string }[] => {
  const seen = new Set<string>();
  const perHost = new Map<string, number>();
  return taking(found[0].results, found[1].results).flatMap((r) => {
    const key = canonicalUrl(r.url);
    const host = hostOf(r.url);
    if (seen.has(key) || !mayRead(r.url) || (perHost.get(host) ?? 0) >= 2) return [];
    seen.add(key);
    perHost.set(host, (perHost.get(host) ?? 0) + 1);
    return [{ url: r.url, title: cut(r.title, 200) || siteOf(r.url) }];
  }).slice(0, MOST_PAGES);
};

/** Never throws, except for the person's own stop. */
export const gather = async (q: Question, signal?: AbortSignal): Promise<Gathered> => {
  const known = kept.get(keyOf(q));
  if (known) return known;
  const until = Date.now() + TOTAL_MS;
  const left = (most: number) => Math.min(most, until - Date.now());
  const words = headlineWords(q.claim.replace(/\S*\b10\.\d{4,9}\/\S+/g, ' '));
  const soon = AbortSignal.any([AbortSignal.timeout(SEARCH_MS), ...(signal ? [signal] : [])]);
  const named = doiIn(q.claim);

  const registers: Source<Paper[]>[] = [
    ...(named ? [{ name: 'named', ask: async (s: AbortSignal, ms: number) => { const p = await crossrefPaper(named, { signal: s, timeoutMs: ms }); return p ? [p] : []; } }] : []),
    { name: 'crossref', ask: (s, ms) => crossrefPapers(q.papers ?? q.claim, { signal: s, timeoutMs: ms }) },
    ...(openAlexReady() ? [{ name: 'openalex', ask: (s: AbortSignal, ms: number) => openAlexPapers(q.papers ?? q.claim, { signal: s, timeoutMs: ms }) }] : [])
  ];
  const wantsPapers = q.about === 'science' || Boolean(named);
  const [forIt, against, papers] = await Promise.all([
    webSearch(q.claim, soon, 8),
    webSearch(q.against, soon, 8),
    wantsPapers ? askSources(registers, { signal, totalMs: SEARCH_MS, eachMs: SEARCH_MS - 500, together: registers.length, enough: (got) => got.length === registers.length }) : null
  ]);
  signal?.throwIfAborted();

  const read = await Promise.all(pickPages([forIt, against]).map((r) => readOne(r, q, words, signal, left(PAGE_MS))));
  signal?.throwIfAborted();
  const pagesRead = read.flatMap((r) => ('source' in r ? [r] : []));

  const allPapers = papers?.answers.flatMap((a) => a.value) ?? [];
  const byDoi = new Map(allPapers.map((p) => [p.doi, p]));
  for (const { source } of pagesRead) {
    const paper = source.doi ? byDoi.get(source.doi) : undefined;
    // The register knows the journal and the day better than the page's own layout says it, when it is the same paper.
    if (paper && samePaper(source.title, paper.title)) Object.assign(source, clean({ journal: source.journal ?? paper.journal, date: source.date ?? paper.date, who: source.who ?? paper.who, notice: source.notice ?? paper.notice, preprint: source.preprint ?? paper.preprint }));
  }
  const onBoard = new Set(pagesRead.flatMap(({ source }) => source.doi ?? []));
  const first = named ? allPapers.filter((p) => p.doi === named) : [];
  const others = pickPapers(allPapers.filter((p) => !onBoard.has(p.doi) && p.doi !== named), words);
  const fromRegister = [...first.filter((p) => !onBoard.has(p.doi)), ...others].map((p) => ({ source: fromPaper(p, words, p.doi === named), dois: [p.doi] }));

  const all = [...fromRegister.filter((x) => x.source.doi === named), ...taking(pagesRead, fromRegister.filter((x) => x.source.doi !== named))];
  const useful = all.filter((x) => x.source.passages.length > 0);
  const groups = originsOf(useful.map(({ source, dois }) => ({ title: source.title, text: source.text, dois, doi: source.doi, retells: RETELLS.has(source.kind), ...(source.preprint ? { preprint: true as const } : {}) })));
  const sources = groups.slice(0, MOST_ORIGINS).map(([lead, ...rest]) => {
    const { source } = useful[lead];
    if (!rest.length) return source;
    const others = rest.map((i) => useful[i].source);
    // One copy of a paper that is marked as taken back speaks for all of them.
    const gone = source.kind === 'study' && !source.notice ? others.find((o) => o.notice?.kind === 'retracted' && (o.doi === source.doi || !o.doi || !source.doi))?.notice : undefined;
    return { ...source, ...(source.doi ? {} : clean({ doi: others.find((o) => o.kind === 'study')?.doi })), ...(gone ? { notice: gone } : {}), copies: others.map((o) => ({ url: o.url, site: o.site, title: o.title })) };
  });

  // Not every paper can be looked up: some pages give no number, and the register cannot be asked for one with a comma.
  const dois = sources.flatMap((s) => (s.kind === 'study' && s.doi && !s.doi.includes(',') ? [s.doi] : []));
  let notices: Gathered['checks']['notices'] = dois.length ? 'missed' : 'none';
  if (dois.length && left(NOTICE_MS) >= 1_000) {
    const { answers } = await askSources([{ name: 'crossref', ask: (s, ms) => crossrefNotices(dois, { signal: s, timeoutMs: ms }) }], { signal, totalMs: left(NOTICE_MS), eachMs: left(NOTICE_MS), enough: (got) => got.length > 0 });
    signal?.throwIfAborted();
    if (answers[0]) {
      notices = 'ok';
      for (const s of sources) {
        const n = s.doi ? answers[0].value.get(s.doi) : undefined;
        // A paper known to be withdrawn stays withdrawn whatever else is on record.
        if (n && s.notice?.kind !== 'retracted') s.notice = n;
        else if (n?.kind === 'retracted') s.notice = n;
      }
    }
  }

  const failed = [forIt, against].filter((o) => o.status === 'error').length;
  const out: Gathered = {
    claim: q.claim, about: q.about, sources,
    pages: [
      ...pagesRead.filter(({ source }) => !source.passages.length).map(({ source }) => ({ url: source.url, site: source.site, title: source.title, state: 'nothing' as const })),
      ...read.flatMap((r) => ('source' in r ? [] : [{ url: r.url, site: siteOf(r.url), title: r.title, state: 'unread' as const }]))
    ],
    checks: {
      web: failed === 2 ? 'missed' : failed ? 'part' : 'ok',
      papers: !papers ? 'off' : papers.answers.some((a) => a.source !== 'named') ? 'ok' : 'missed',
      notices
    },
    ...(failed === 2 ? { why: forIt.missed?.[0]?.reason ?? 'no answer' } : {}),
    at: new Date().toISOString()
  };
  // Half an answer is not kept: the next person asks again and may get the whole one.
  if (sources.length && out.checks.web === 'ok' && out.checks.papers !== 'missed' && out.checks.notices !== 'missed') kept.set(keyOf(q), out);
  return out;
};
