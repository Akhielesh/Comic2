// What kind of page this is, and for a study its type and size. Told from the address, the page's own section and byline,
// and its own words: nothing is guessed. A study's type and size are given only in the words the page uses for itself.

import type { EvidenceFinding, EvidenceKind } from '../../../../apiTypes.js';
import { isLearned, isPolitics } from '../../../../shared/evidence/bodies.js';

const PREPRINTS = /(?:^|\.)(?:arxiv\.org|medrxiv\.org|biorxiv\.org|ssrn\.com|researchsquare\.com|preprints\.org|psyarxiv\.com|osf\.io)$/i;
const JOURNALS =
  /(?:^|\.)(?:pubmed\.ncbi\.nlm\.nih\.gov|pmc\.ncbi\.nlm\.nih\.gov|europepmc\.org|cochranelibrary\.com|thelancet\.com|nejm\.org|jamanetwork\.com|acpjournals\.org|sciencedirect\.com|cell\.com|link\.springer\.com|springeropen\.com|biomedcentral\.com|onlinelibrary\.wiley\.com|plos\.org|frontiersin\.org|mdpi\.com|academic\.oup\.com|tandfonline\.com|journals\.sagepub\.com|pnas\.org|elifesciences\.org|cambridge\.org|ahajournals\.org|journals\.uchicago\.edu|aeaweb\.org|iopscience\.iop\.org|journals\.aps\.org|pubs\.acs\.org|semanticscholar\.org|doi\.org)$/i;
/** Hosts that are a journal on some pages and a newsroom on others. */
const JOURNAL_PATHS: [RegExp, RegExp][] = [
  [/(?:^|\.)nature\.com$/i, /^\/articles\/(?!d4)/i],
  [/(?:^|\.)science\.org$/i, /^\/doi\//i],
  [/(?:^|\.)bmj\.com$/i, /^\/content\/\d/i],
  [/^(?:www\.)?ncbi\.nlm\.nih\.gov$/i, /^\/(?:pmc|pubmed)\//i]
];
const FACT_CHECKERS =
  /(?:^|\.)(?:snopes\.com|politifact\.com|factcheck\.org|fullfact\.org|leadstories\.com|science\.feedback\.org|sciencefeedback\.co|healthfeedback\.org|climatefeedback\.org|factcheck\.afp\.com|factcheckni\.org|africacheck\.org|altnews\.in|boomlive\.in|chequeado\.com|maldita\.es|newtral\.es|correctiv\.org|mimikama\.org|pagellapolitica\.it|euvsdisinfo\.eu)$/i;
const OFFICIAL =
  /\.(?:gov|mil|int)$|\.(?:gov|gouv|gob|gov\.uk|govt|go|gc|admin|mil)\.[a-z]{2}$|\.(?:state|co|ci)\.[a-z]{2}\.us$|(?:^|\.)(?:europa\.eu|nhs\.uk|nice\.org\.uk|un\.org|unicef\.org|unhcr\.org|ohchr\.org|unaids\.org|paho\.org|fao\.org|ilo\.org|unesco\.org|unep\.org|undp\.org|icc-cpi\.int|osce\.org|cochrane\.org|elections\.ca|electoralcommission\.org\.uk|elections\.nz|worldbank\.org|imf\.org|oecd\.org|ipcc\.ch|iaea\.org|canada\.ca|gc\.ca|admin\.ch|bund\.de|rki\.de|parliament\.uk|judiciary\.uk|nationalacademies\.org|royalsociety\.org|wmo\.int|icj-cij\.org)$/i;
const REFERENCE =
  /(?:^|\.)(?:wikipedia\.org|wikimedia\.org|britannica\.com|mayoclinic\.org|clevelandclinic\.org|webmd\.com|healthline\.com|medicalnewstoday\.com|verywellhealth\.com|investopedia\.com|plato\.stanford\.edu|encyclopedia\.com|ourworldindata\.org|worldhistory\.org|dictionary\.com|merriam-webster\.com)$/i;
const NEWSROOMS =
  /(?:^|\.)(?:reuters\.com|apnews\.com|afp\.com|bbc\.co\.uk|bbc\.com|theguardian\.com|nytimes\.com|washingtonpost\.com|wsj\.com|ft\.com|bloomberg\.com|economist\.com|cnn\.com|nbcnews\.com|cbsnews\.com|abcnews\.go\.com|foxnews\.com|cnbc\.com|npr\.org|pbs\.org|aljazeera\.com|dw\.com|france24\.com|lemonde\.fr|elpais\.com|spiegel\.de|zeit\.de|tagesschau\.de|theatlantic\.com|time\.com|newsweek\.com|politico\.com|politico\.eu|axios\.com|usatoday\.com|latimes\.com|independent\.co\.uk|telegraph\.co\.uk|thetimes\.co\.uk|news\.sky\.com|itv\.com|cbc\.ca|globalnews\.ca|theglobeandmail\.com|abc\.net\.au|smh\.com\.au|rnz\.co\.nz|scientificamerican\.com|newscientist\.com|statnews\.com|sciencenews\.org|livescience\.com|wired\.com|arstechnica\.com|theverge\.com|techcrunch\.com|propublica\.org|vox\.com|forbes\.com|thehindu\.com|indianexpress\.com|timesofindia\.indiatimes\.com|hindustantimes\.com|ndtv\.com|scmp\.com|japantimes\.co\.jp|straitstimes\.com|theconversation\.com|slate\.com|thehill\.com|euronews\.com|nature\.com|science\.org|bmj\.com)$/i;
const WIRES = /(?:^|\.)(?:prnewswire\.com|prnewswire\.co\.uk|businesswire\.com|globenewswire\.com|newswire\.com|accesswire\.com|einpresswire\.com)$/i;
const BLOGS = /(?:^|\.)(?:medium\.com|substack\.com|blogspot\.com|wordpress\.com|tumblr\.com|ghost\.io|blogger\.com)$/i;
const OPINION_PATH = /\/(?:opinions?|commentisfree|editorials?|op-?eds?|columnists?|columns|letters|blogs?)(?:\/|$)/i;
const NEWSY = /\b(?:news|times|post|herald|tribune|gazette|chronicle|daily|observer|courier|telegraph|standard|mercury|dispatch|examiner|broadcasting)\b/i;

export interface PageFacts {
  url: string;
  title: string;
  siteName?: string;
  section?: string;
  byline?: string;
  publishedAt?: string;
}

const parts = (url: string): { host: string; path: string } => {
  try {
    const u = new URL(url);
    return { host: u.hostname.toLowerCase(), path: u.pathname };
  } catch {
    return { host: '', path: '' };
  }
};

export const isPreprint = (url: string): boolean => PREPRINTS.test(parts(url).host);

/** `claim` tells a company from a stranger: a page of the very name the claim is about speaks for itself. */
export const kindOf = (p: PageFacts, claim: string): EvidenceKind => {
  const { host, path } = parts(p.url);
  if (!host) return 'page';
  if (FACT_CHECKERS.test(host) || /\/(?:fact-?check(?:s|ing|er)?|reality-?check|ap-fact-check|faktencheck|verificat)/i.test(path)) return 'factcheck';
  if (BLOGS.test(host) || OPINION_PATH.test(path) || /^(?:opinions?|comment|editorials?|op-ed|commentary|letters)$/i.test(p.section ?? '') || /^(?:opinion|editorial|comment)\s*[:|]/i.test(p.title)) return 'opinion';
  if (PREPRINTS.test(host) || JOURNALS.test(host) || JOURNAL_PATHS.some(([h, at]) => h.test(host) && at.test(path))) return 'study';
  // An address that ends in .gov can still be one politician's own page.
  if (isPolitics(host)) return 'opinion';
  if (OFFICIAL.test(host)) return 'official';
  if (REFERENCE.test(host) || (isLearned(host) && !/^\/~/.test(path))) return 'reference';
  if (WIRES.test(host)) return 'company';
  if (NEWSROOMS.test(host)) return 'news';
  const names = host.split('.').filter((l) => l !== 'www');
  const own = names.length > 1 ? names[names.length - (/^(?:com?|org|net|ac)$/.test(names[names.length - 2]) && names.length > 2 ? 3 : 2)] : '';
  if (own.length > 2 && new RegExp(`(?:^|[^\\p{L}\\p{N}])${own.replace(/[^\p{L}\p{N}-]/gu, '')}(?:[^\\p{L}\\p{N}]|$)`, 'iu').test(claim)) return 'company';
  if (NEWSY.test(`${p.siteName ?? ''} ${own.replace(/-/g, ' ')}`) && p.publishedAt) return 'news';
  return 'page';
};

// ----------------------------------------------------------------------- a study's own words ---

type Design = NonNullable<EvidenceFinding['design']>;
const DESIGNS: [Design['type'], RegExp][] = [
  ['review', /\b(?:systematic review(?: and (?:network )?meta-analys[ei]s)?|(?:network )?meta-analys[ei]s|umbrella review|cochrane review|pooled analys[ei]s)\b/i],
  ['trial', /\b(?:(?:cluster[- ])?randomi[sz]ed(?:[ ,-]+[a-z]+-blind(?:ed)?)?(?:[ ,-]+placebo-controlled)?(?:[ ,-]+controlled)?(?:[ ,-]+(?:clinical )?)?trials?|(?:phase (?:[1-4]|i{1,3}v?) )?clinical trial|randomi[sz]ed controlled study)\b/i],
  ['cohort', /\b(?:(?:[a-z]+(?:wide)? )?cohort stud(?:y|ies)|case-control study|longitudinal study|(?:prospective|retrospective) (?:observational )?study)\b/i],
  ['survey', /\b(?:cross-sectional (?:study|survey|analysis)|questionnaire survey|representative survey)\b/i],
  ['case', /\b(?:case report|case series)\b/i],
  ['animal', /\b(?:mouse model|animal (?:study|model)|(?:in|on) (?:mice|rats|zebrafish|macaques)|murine model)\b/i],
  ['lab', /\b(?:in vitro|cell lines?|cultured cells)\b/i],
  ['model', /\b(?:modelling study|modeling study|simulation study|simulation model|mathematical model)\b/i]
];

/** How the paper describes itself. Undefined when it names several types and does not say which one it is. */
export const designIn = (title: string, summary: string): Design | undefined => {
  const top = summary.slice(0, 3_000);
  const at = (text: string): Design[] => DESIGNS.flatMap(([type, re]) => {
    const words = re.exec(text)?.[0];
    return words ? [{ type, words: words.replace(/\s+/g, ' ') }] : [];
  });
  const inTitle = at(title);
  if (inTitle.length) return inTitle[0];
  const itself = [...top.matchAll(/\b(?:we (?:conducted|performed|carried out|did|undertook|ran)|(?:in )?this|the present|our|study design|design:?|methods:?)\b[^.]{0,110}/gi)].flatMap((m) => at(m[0]));
  if (itself.length) return itself[0];
  const all = at(top);
  return all.length === 1 ? all[0] : undefined;
};

const WHO = '(?:participants|people|persons|patients|children|adults|men|women|individuals|subjects|volunteers|infants|babies|adolescents|students|respondents|households|births|pregnancies|veterans|nurses|workers)';
const COUNT = '(\\d{1,3}(?:[, \\u00a0\\u202f]\\d{3})+|\\d+(?:\\.\\d+)?)(\\s+(?:million|thousand))?';
const SIZES = [
  new RegExp(`\\b(?:included?|including|enrolled|involving|comprising|comprised|recruited|randomi[sz]ed|assigned|followed|surveyed|studied|analy[sz]ed|total of|sample of|cohort of|among|data (?:from|on)|of|with|in)\\s+(?:a total of |more than |over |about |approximately |all |the )?${COUNT}\\s+(?:[\\p{L}-]+\\s+){0,3}${WHO}\\b`, 'iu'),
  new RegExp(`\\b[nN]\\s?=\\s?${COUNT}`, 'u'),
  new RegExp(`(?:^|\\.\\s+)${COUNT}\\s+(?:[\\p{L}-]+\\s+){0,3}${WHO}\\s+(?:were|was|took part|participated|completed|enrolled)\\b`, 'iu')
];

/** How many took part, when the summary says so. */
export const peopleIn = (summary: string): EvidenceFinding['people'] => {
  const top = summary.slice(0, 3_500);
  for (const re of SIZES) {
    const m = re.exec(top);
    if (!m) continue;
    const base = Number(m[1].replace(/[, \u00a0\u202f]/g, ''));
    const count = Math.round(base * (/million/i.test(m[2] ?? '') ? 1e6 : /thousand/i.test(m[2] ?? '') ? 1e3 : 1));
    // A year is not a group of people, and neither is a handful of studies.
    if (!Number.isFinite(count) || count < 5 || count > 5e8 || (/^(?:19|20)\d\d$/.test(m[1]) && !/[, ]/.test(m[1]))) continue;
    return { count, words: m[0].replace(/^\.\s+/, '').replace(/\s+/g, ' ').trim() };
  }
  return undefined;
};

const DOI = /\b10\.\d{4,9}\/[^\s"'<>?#&]+/;
/** A DOI written in a text or an address, without the punctuation around it. */
export const doiIn = (text: string): string | undefined => {
  let s: string;
  try {
    s = decodeURIComponent(text);
  } catch {
    s = text;
  }
  const doi = DOI.exec(s)?.[0].replace(/[.,;:)\]}]+$/, '').replace(/\/(?:full|abstract|pdf|epub|fulltext|summary)(?:\.pdf)?$/i, '').replace(/\.(?:pdf|full|abstract)$/i, '').replace(/v\d+$/, (v) => (/10\.1101\//.test(s) ? '' : v));
  return doi && doi.length <= 200 ? doi.toLowerCase() : undefined;
};
