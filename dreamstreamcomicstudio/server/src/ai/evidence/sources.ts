// The registers behind the evidence board. Crossref lists papers and what publishers later said about them (withdrawn,
// doubted, corrected). OpenAlex, with a key, adds papers Crossref has no summary for. Google's list of published fact
// checks is read only with a key, only for showing right away: it is never cached here and never saved (shared/evidence/keep.ts).
//
// Every reader finds fields by name and leaves out a row it cannot read. Text from these services is data.

import type { EvidenceFactCheck, EvidenceNotice } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { envKey, fetchJson } from '../tools/http.js';
import { decodeText } from '../tools/pageTree.js';
import { plainText } from '../tools/recipePage.js';
import { doiIn } from './kinds.js';

const DAY = 24 * 3_600_000;
export const CROSSREF = 'https://api.crossref.org';
export const OPENALEX = 'https://api.openalex.org';
export const FACT_CHECKS = 'https://factchecktools.googleapis.com/v1alpha1/claims:search';

export interface Paper {
  doi: string;
  url: string;
  title: string;
  /** "A. Lee and others". */
  who?: string;
  journal?: string;
  date?: string;
  /** Its own summary as plain text. */
  summary?: string;
  preprint?: true;
  cited?: number;
  notice?: EvidenceNotice;
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max = 400): string => plainText(v, max);
const drop = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;

export const doiUrl = (doi: string): string => `https://doi.org/${encodeURI(doi)}`;

/** [[2021, 3, 9]] as 2021-03-09, 2021-03 or 2021. */
export const dateParts = (v: unknown): string | undefined => {
  const [y, m, d] = list(list(rec(v)['date-parts'])[0]).map(Number);
  if (!Number.isInteger(y) || y < 1600 || y > 2200) return undefined;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${y}${m >= 1 && m <= 12 ? `-${two(m)}${d >= 1 && d <= 31 ? `-${two(d)}` : ''}` : ''}`;
};

const NOTICE_KINDS: Record<string, EvidenceNotice['kind']> = {
  retraction: 'retracted', withdrawal: 'retracted', removal: 'retracted', retracted: 'retracted',
  expression_of_concern: 'concern', partial_retraction: 'concern',
  correction: 'corrected', corrigendum: 'corrected', erratum: 'corrected', addendum: 'corrected', clarification: 'corrected'
};
const WEIGHT = { retracted: 3, concern: 2, corrected: 1 } as const;
const graver = (a: EvidenceNotice | undefined, b: EvidenceNotice | undefined): EvidenceNotice | undefined => (!a ? b : !b ? a : WEIGHT[b.kind] > WEIGHT[a.kind] ? b : a);

/** Marks a publisher puts on the title of a paper it took back: "RETRACTED: ...", "[Withdrawn] ...", "... (Retracted article. See vol. 3)". */
const WITHDRAWN = [
  /^\s*[[(]\s*(?:retracted|withdrawn)(?:\s+(?:article|paper|chapter))?\s*[\])]\s*[:.\u2013\u2014-]?\s*/i,
  /^\s*(?:retracted|withdrawn)(?:\s+(?:article|paper|chapter))?\s*(?::|\.\s|\s[\u2013\u2014-]\s)\s*/i,
  /^\s*(?:RETRACTED(?:\s+(?:ARTICLE|PAPER))?\s+(?=\S)|WITHDRAWN(?:\s+(?:ARTICLE|PAPER))?\s+(?=\S*[a-z]))/,
  /\s*[[(]\s*(?:retracted|withdrawn)\b[^\])]{0,80}[\])]?\s*$/i
];
/** The title without such a mark, and whether it had one. "Withdrawn patients in trials" is only a title. */
export const titleMarks = (written: string): { title: string; withdrawn: boolean } => {
  const mark = WITHDRAWN.find((re) => re.test(written));
  return mark ? { title: written.replace(mark, '').trim() || written, withdrawn: true } : { title: written, withdrawn: false };
};
/** A notice about another paper, not a paper. "Withdrawal symptoms in children" is a paper. */
const IS_NOTICE =
  /^\s*(?:notice of (?:retraction|correction|withdrawal|concern)\b|(?:publisher |author |editorial )?(?:retraction|correction|corrigend(?:um|a)|errat(?:um|a)|expression of concern|withdrawal|addend(?:um|a))(?:\s+(?:note|notice))?\s*(?:$|[:.\u2013\u2014-]|to\b|of\s*[:"'\u2018\u201c]|for\b.{0,120}\bet al\b))/i;

const byline = (names: string[]): string | undefined => {
  const all = names.filter(Boolean);
  return !all.length ? undefined : all.length === 1 ? all[0] : all.length === 2 ? `${all[0]} and ${all[1]}` : `${all[0]} and others`;
};

/** The summary without its small headings, in the paper's own words and order. "p < 0.05" is not a tag. */
export const summaryText = (v: unknown): string =>
  typeof v !== 'string' ? '' : decodeText(v.slice(0, 20_000).replace(/<(?:jats:)?title[^<>]*>[^<]*<\/(?:jats:)?title>/gi, ' ').replace(/<\/?[a-z][^<>]*>/gi, ' '))
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:abstract|summary)\b[:.]?\s*/i, '').slice(0, 6_000);

/** One record of Crossref. Null for a notice, or a record with no title or DOI. */
export const paperFromCrossref = (v: unknown): Paper | null => {
  const r = rec(v);
  const doi = doiIn(str(r.DOI, 300));
  const written = str(list(r.title)[0]);
  if (!doi || !written || IS_NOTICE.test(written)) return null;
  const { title, withdrawn } = titleMarks(written);
  const type = str(r.type, 40);
  if (type && !['journal-article', 'posted-content', 'proceedings-article', 'report', 'report-component', 'dissertation'].includes(type)) return null;
  const names = list(r.author).map((a) => str(rec(a).name, 80) || [str(rec(a).given, 40), str(rec(a).family, 60)].filter(Boolean).join(' '));
  const date = dateParts(r.issued) ?? dateParts(r.published);
  let notice: EvidenceNotice | undefined = withdrawn ? { kind: 'retracted', url: doiUrl(doi) } : undefined;
  for (const u of list(r['updated-by'])) notice = graver(notice, noticeOf(u));
  return drop<Paper>({
    doi, url: doiUrl(doi), title, who: byline(names), journal: str(list(r['container-title'])[0], 120) || undefined, date,
    summary: summaryText(r.abstract) || undefined, preprint: type === 'posted-content' ? true : undefined,
    cited: typeof r['is-referenced-by-count'] === 'number' ? r['is-referenced-by-count'] : undefined, notice
  });
};

function noticeOf(entry: unknown, about?: { doi: string; date?: string }): EvidenceNotice | undefined {
  const e = rec(entry);
  const kind = NOTICE_KINDS[str(e.type, 40).toLowerCase().replace(/[\s-]+/g, '_')];
  const doi = about?.doi ?? doiIn(str(e.DOI, 300));
  if (!kind || !doi) return undefined;
  return drop<EvidenceNotice>({ kind, date: dateParts(e.updated) ?? about?.date, url: doiUrl(doi) });
}

/** The notices in this answer, by the paper each one is about. */
export const noticesFrom = (body: unknown, about: readonly string[]): Map<string, EvidenceNotice> => {
  const wanted = new Set(about.map((d) => d.toLowerCase()));
  const out = new Map<string, EvidenceNotice>();
  for (const item of itemsOf(body)) {
    const r = rec(item);
    const own = doiIn(str(r.DOI, 300));
    if (!own) continue;
    for (const u of list(r['update-to'])) {
      const paper = doiIn(str(rec(u).DOI, 300));
      const one = paper && wanted.has(paper) ? noticeOf(u, { doi: own, date: dateParts(r.issued) }) : undefined;
      if (paper && one) out.set(paper, graver(out.get(paper), one)!);
    }
  }
  return out;
};

/** The rows of an answer. Throws when it is not the documented shape, so it is never read as "nothing found". */
const itemsOf = (body: unknown): unknown[] => {
  const items = rec(rec(body).message).items;
  if (!Array.isArray(items)) throw new Error('The register of papers answered in a shape we do not know.');
  return items;
};

const contact = (): string => {
  // A product address the owner chose, for the register's better service. Never a person's.
  const mail = envKey('CROSSREF_MAILTO');
  return mail && /^[^\s@&]+@[^\s@&]+\.[a-z]{2,}$/i.test(mail) ? `&mailto=${encodeURIComponent(mail)}` : '';
};

const papersKept = new TtlCache<Paper[]>(DAY, 200);
const noticesKept = new TtlCache<Map<string, EvidenceNotice>>(DAY, 300);
/** For tests. */
export const __resetEvidenceSources = (): void => {
  papersKept.clear();
  noticesKept.clear();
};

interface Ask {
  signal?: AbortSignal;
  timeoutMs: number;
}

/** Papers with a summary on these words, the closest first. */
export const crossrefPapers = async (words: string, o: Ask): Promise<Paper[]> =>
  papersKept.getOrSet(`c|${words.toLowerCase()}`, async () => {
    const q = `${CROSSREF}/works?query.bibliographic=${encodeURIComponent(words)}&filter=has-abstract:true&rows=20&select=DOI,title,author,issued,type,container-title,abstract,is-referenced-by-count${contact()}`;
    return itemsOf(await fetchJson<unknown>(q, { ...o, maxBytes: 2_000_000 })).flatMap((i) => paperFromCrossref(i) ?? []);
  });

/** One paper by its DOI. Null when the register has no such paper. */
export const crossrefPaper = async (doi: string, o: Ask): Promise<Paper | null> => {
  const [one] = await papersKept.getOrSet(`d|${doi}`, async () => {
    const body = await fetchJson<unknown>(`${CROSSREF}/works/${encodeURIComponent(doi)}${contact().replace('&', '?')}`, { ...o, maxBytes: 1_000_000 });
    const paper = paperFromCrossref(rec(body).message);
    return paper ? [paper] : [];
  });
  return one ?? null;
};

/** What publishers later said about these papers. A paper that is not in the answer has no notice on record. */
export const crossrefNotices = async (dois: readonly string[], o: Ask): Promise<Map<string, EvidenceNotice>> => {
  // A comma parts two filters, so a DOI that has one cannot be asked for in this way.
  const ask = [...new Set(dois.map((d) => d.toLowerCase()))].filter((d) => !d.includes(',')).sort().slice(0, 20);
  if (!ask.length) return new Map();
  return noticesKept.getOrSet(ask.join('|'), async () => {
    const filter = ask.map((d) => `updates:${encodeURIComponent(d)}`).join(',');
    return noticesFrom(await fetchJson<unknown>(`${CROSSREF}/works?filter=${filter}&rows=40&select=DOI,title,issued,type,update-to${contact()}`, { ...o, maxBytes: 1_000_000 }), ask);
  });
};

// ------------------------------------------------------------------------------ OpenAlex ---

/** OpenAlex keeps a summary as "word: places". Put back in order. */
export const fromInverted = (v: unknown): string => {
  const words: string[] = [];
  for (const [word, places] of Object.entries(rec(v))) for (const p of list(places)) if (typeof p === 'number' && Number.isInteger(p) && p >= 0 && p < 3_000) words[p] = word;
  return words.filter(Boolean).join(' ').replace(/^(?:abstract|summary)\b[:.]?\s*/i, '');
};

export const paperFromOpenAlex = (v: unknown): Paper | null => {
  const r = rec(v);
  const doi = doiIn(str(r.doi, 300));
  const written = str(r.title) || str(r.display_name);
  if (!doi || !written || IS_NOTICE.test(written)) return null;
  const { title, withdrawn } = titleMarks(written);
  const type = str(r.type, 40);
  if (type && !['article', 'review', 'preprint', 'report', 'dissertation'].includes(type)) return null;
  // A paper known only by its year is often listed under 1 January, so that day is read as the year alone.
  const date = str(r.publication_date, 10).replace(/-01-01$/, '');
  const year = Number(r.publication_year);
  return drop<Paper>({
    doi, url: doiUrl(doi), title, who: byline(list(r.authorships).map((a) => str(rec(rec(a).author).display_name, 80))),
    journal: str(rec(rec(r.primary_location).source).display_name, 120) || undefined,
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : Number.isInteger(year) ? String(year) : undefined,
    summary: fromInverted(r.abstract_inverted_index) || undefined, preprint: type === 'preprint' ? true : undefined,
    cited: typeof r.cited_by_count === 'number' ? r.cited_by_count : undefined,
    notice: r.is_retracted === true || withdrawn ? { kind: 'retracted', url: doiUrl(doi) } : undefined
  });
};

export const openAlexReady = (): boolean => Boolean(envKey('OPENALEX_API_KEY'));
export const openAlexPapers = async (words: string, o: Ask): Promise<Paper[]> =>
  papersKept.getOrSet(`o|${words.toLowerCase()}`, async () => {
    const key = envKey('OPENALEX_API_KEY');
    const body = await fetchJson<unknown>(`${OPENALEX}/works?search=${encodeURIComponent(words)}&filter=has_abstract:true&per-page=20&api_key=${encodeURIComponent(key ?? '')}`, { ...o, maxBytes: 3_000_000 });
    const rows = rec(body).results;
    if (!Array.isArray(rows)) throw new Error('The second register of papers answered in a shape we do not know.');
    return rows.flatMap((r) => paperFromOpenAlex(r) ?? []);
  });

// ---------------------------------------------------------------------- published fact checks ---

const webUrl = (v: unknown): string => {
  try {
    const u = new URL(str(v, 2_000));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
};

export const factChecksFrom = (body: unknown): EvidenceFactCheck[] => {
  const b = rec(body);
  // An empty object is this service's way of saying it knows of none.
  if (b.claims !== undefined && !Array.isArray(b.claims)) throw new Error('The list of fact checks answered in a shape we do not know.');
  return list(b.claims).flatMap((c) => {
    const claim = str(rec(c).text, 300);
    return list(rec(c).claimReview).slice(0, 2).flatMap((x): EvidenceFactCheck[] => {
      const review = rec(x);
      const url = webUrl(review.url);
      const publisher = str(rec(review.publisher).name, 80) || str(rec(review.publisher).site, 80);
      const rating = str(review.textualRating, 160);
      if (!claim || !url || !publisher || !rating) return [];
      return [drop<EvidenceFactCheck>({ claim, claimant: str(rec(c).claimant, 80) || undefined, publisher, url, title: str(review.title, 200) || undefined, date: /^\d{4}-\d{2}-\d{2}/.exec(str(review.reviewDate, 40))?.[0], rating })];
    });
  });
};

export const factChecksReady = (): boolean => Boolean(envKey('GOOGLE_FACTCHECK_API_KEY'));
/** Asked again each time: its terms do not allow a copy to be kept. */
export const factChecks = async (words: string, o: Ask): Promise<EvidenceFactCheck[]> =>
  factChecksFrom(await fetchJson<unknown>(`${FACT_CHECKS}?query=${encodeURIComponent(words)}&languageCode=en&pageSize=10`, { ...o, maxBytes: 500_000, headers: { 'x-goog-api-key': envKey('GOOGLE_FACTCHECK_API_KEY') ?? '' } }));
