// What governments tell their people about a country, in their own words.
//
// UK: GOV.UK foreign travel advice (Content API, Open Government Licence). Whole pages: warnings, entry rules, safety,
//     health, emergency numbers. The entry rules are written for British passport holders.
// US: State Department advisories (public domain). One list for all countries with a level from 1 to 4. It answered
//     with an empty list for days in 2026, so a short list is an outage and never "no warning".
//
// Null means "could not be read". Nothing here turns silence into "safe".

import { fetchTextCapped } from '../../ai/tools/http.js';
import { forEachBlock, stripTagsLinear } from '../../ai/tools/htmlScan.js';
import { TtlCache } from '../cache.js';

export interface Country {
  /** ISO 3166-1 alpha-2. */
  code: string;
  name?: string;
}

// -------------------------------------------------------- names of countries ------

/**
 * Names the two governments use that differ from the common English one. The US list has codes of its own that look
 * like ISO codes and are not (its CH is China), so countries are matched by their whole name, never by code.
 */
const ALSO: Record<string, string[]> = {
  AE: ['United Arab Emirates'], BS: ['The Bahamas'], CD: ['Democratic Republic of the Congo'], CG: ['Republic of the Congo', 'Congo'],
  CI: ["Cote d'Ivoire", 'Ivory Coast'], CN: ['China', 'Mainland China'], CV: ['Cape Verde', 'Cabo Verde'], CZ: ['Czech Republic', 'Czechia'],
  FK: ['Falkland Islands'], FM: ['Micronesia', 'Federated States of Micronesia'], GB: ['United Kingdom'], GM: ['The Gambia'], HK: ['Hong Kong'],
  IL: ['Israel', 'Israel, the West Bank and Gaza'], KN: ['St Kitts and Nevis'], KP: ['North Korea'], KR: ['South Korea'], LA: ['Laos'],
  LC: ['St Lucia'], MK: ['North Macedonia'], MM: ['Myanmar', 'Burma', 'Myanmar (Burma)', 'Burma (Myanmar)'], MO: ['Macao', 'Macau'],
  PS: ['Palestine', 'The Occupied Palestinian Territories', 'Israel, the West Bank and Gaza'], RU: ['Russia'], ST: ['Sao Tome and Principe'],
  SX: ['Sint Maarten', 'St Maarten'], SZ: ['Eswatini'], TL: ['Timor-Leste', 'East Timor'], TR: ['Turkey', 'Turkiye'], TW: ['Taiwan'],
  US: ['USA', 'United States', 'United States of America'], VA: ['Vatican City', 'Holy See'], VC: ['St Vincent and the Grenadines'], VN: ['Vietnam']
};

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
/** "Peru" for PE. Undefined for a code nobody uses. */
export const countryName = (code: string): string | undefined => {
  try {
    const name = regionNames.of(code.toUpperCase());
    return name && name !== code.toUpperCase() ? name : undefined;
  } catch {
    return undefined;
  }
};

/** One spelling of a country name: "Türkiye", "Saint Lucia" and "St. Lucia" each have one. */
const spelling = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[’']/g, '')
    .replace(/[^a-z]+/g, ' ')
    .replace(/\bsaint\b/g, 'st')
    .replace(/\bthe\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const namesOf = (c: Country): Set<string> => new Set([c.name, countryName(c.code), ...(ALSO[c.code.toUpperCase()] ?? [])].filter((n): n is string => !!n).map(spelling));

/** Is this the name of this country? The whole name counts: Niger is not Nigeria, and Guinea is not Guinea-Bissau. */
export const isCountryName = (written: string, c: Country): boolean => {
  const names = namesOf(c);
  return names.has(spelling(written)) || names.has(spelling(written.replace(/\s*\([^)]*\)/g, '')));
};

// ------------------------------------------------------------------ html ------

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', pound: '£', euro: '€' };
const wordsOf = (html: string): string =>
  stripTagsLinear(html)
    .replace(/&(?:#(x?)([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, hex: string, num: string, name: string) => {
      const code = num ? parseInt(num, hex ? 16 : 10) : NaN;
      if (name) return ENTITY[name.toLowerCase()] ?? all;
      return code > 31 && code < 0x110000 && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : ' ';
    })
    .replace(/\s+/g, ' ')
    .replace(/ ([,.;:)])/g, '$1')
    .trim();

export interface AdviceBlock {
  /** The heading it stands under, or '' for the opening. */
  heading: string;
  /** Its paragraphs and list items, one per line. A list item starts with "• ". */
  lines: string[];
}
const ITEM = '• ';

/** An advice page as headings with the lines under them. Pure. */
export const adviceBlocks = (html: string): AdviceBlock[] => {
  const out: AdviceBlock[] = [{ heading: '', lines: [] }];
  forEachBlock(html, ['h2', 'h3', 'h4', 'p', 'li', 'td'], (name, inner) => {
    const words = wordsOf(inner);
    if (!words) return;
    if (name[0] === 'h') out.push({ heading: words, lines: [] });
    else out[out.length - 1].lines.push(name === 'li' ? `${ITEM}${words}` : words);
  });
  return out.filter((b) => b.heading || b.lines.length);
};

// ---------------------------------------------------------------- GOV.UK ------

export interface AdvicePart {
  slug: string;
  title: string;
  url: string;
  blocks: AdviceBlock[];
}

export interface UkAdvice {
  country: string;
  url: string;
  title: string;
  /** Last change of the advice itself (ISO). */
  updatedAt?: string;
  parts: AdvicePart[];
}

export const UK_CREDIT = 'Contains public sector information licensed under the Open Government Licence v3.0';
const UK = 'https://www.gov.uk';
const HOUR = 3_600_000;

interface UkIndex {
  links?: { children?: { base_path?: string; details?: { country?: { slug?: string; name?: string; synonyms?: string[] } } }[] };
}
interface UkPage {
  base_path?: string;
  title?: string;
  public_updated_at?: string;
  withdrawn_notice?: { explanation?: string };
  details?: { country?: { name?: string }; updated_at?: string; parts?: { slug?: string; title?: string; body?: string }[] };
}

const readJson = async <T>(url: string, maxBytes: number): Promise<T> => {
  const { text, truncated } = await fetchTextCapped(url, { maxBytes, timeoutMs: 6_000, accept: 'application/json', contentTypes: /json/i });
  if (truncated) throw new Error('The answer was longer than expected');
  return JSON.parse(text) as T;
};

const ukIndex = new TtlCache<{ slug: string; names: string[] }[]>(24 * HOUR, 2);
const ukPages = new TtlCache<UkAdvice>(4 * HOUR, 200);

/** A country page of the Content API as parts with headings. Null when it is not one. Pure. */
export const readUkPage = (body: unknown): UkAdvice | null => {
  const p = (body ?? {}) as UkPage;
  const path = p.base_path;
  const parts = p.details?.parts;
  // A withdrawn page keeps its old words: they are no longer advice.
  if (!path?.startsWith('/foreign-travel-advice/') || !Array.isArray(parts) || p.withdrawn_notice?.explanation) return null;
  const updatedAt = p.details?.updated_at ?? p.public_updated_at;
  return {
    country: p.details?.country?.name ?? '',
    url: `${UK}${path}`,
    title: p.title ?? 'Foreign travel advice',
    ...(updatedAt ? { updatedAt } : {}),
    parts: parts.flatMap((part, i) =>
      part?.slug && part.body
        ? // The first part is the country's own page; the others have an address each.
          [{ slug: part.slug, title: part.title ?? part.slug, url: `${UK}${path}${i ? `/${part.slug}` : ''}`, blocks: adviceBlocks(part.body) }]
        : []
    )
  };
};

/** GOV.UK advice for a country. Null when it has none (the UK itself) or does not answer. Never throws. */
export const ukAdvice = async (country: Country): Promise<UkAdvice | null> => {
  try {
    const index = await ukIndex.getOrSet('index', async () => {
      const list = ((await readJson<UkIndex>(`${UK}/api/content/foreign-travel-advice`, 3_000_000)).links?.children ?? []).flatMap((c) => {
        const d = c.details?.country;
        const slug = d?.slug ?? c.base_path?.split('/').pop();
        return slug && /^[a-z0-9-]+$/.test(slug) && d?.name ? [{ slug, names: [d.name, ...(d.synonyms ?? [])] }] : [];
      });
      if (list.length < 100) throw new Error('The list of countries was not complete');
      return list;
    });
    // The page's own name first: a synonym can belong to a neighbour.
    const hit = index.find((c) => isCountryName(c.names[0], country)) ?? index.find((c) => c.names.some((n) => isCountryName(n, country)));
    if (!hit) return null;
    return await ukPages.getOrSet(hit.slug, async () => {
      const page = readUkPage(await readJson(`${UK}/api/content/foreign-travel-advice/${hit.slug}`, 2_000_000));
      if (!page) throw new Error('No advice on this page');
      return page;
    });
  } catch {
    return null;
  }
};

export interface UkWarning {
  /** GOV.UK's own phrase for this kind of warning. */
  level: string;
  /** Against going to the country at all, not to some areas of it. */
  whole: boolean;
  /** The sentences as they stand on the page. */
  words: string[];
}

const AGAINST = /\badvises? against (all but essential|all) travel to\b/gi;
/** Right before it: a warning that was lifted. Only right before it, so "if you do not have a visa, FCDO advises against…" stands. */
const LIFTED = /\b(?:no longer|not|never|previously|formerly|once|stopped)\s+(?:currently\s+|now\s+)?$/i;
const LIFTED_ADVICE = /\b(?:no longer|not|never|previously|formerly|once)\s+(?:currently\s+|now\s+)?advis\w+ against\b/gi;

/** The part that holds the warnings. */
const warningPart = (a: UkAdvice): AdvicePart | undefined => a.parts.find((p) => /warning|summary/i.test(`${p.slug} ${p.title}`));

/**
 * "FCDO advises against ..." as it stands on the page, strongest first. An empty list: the warnings were read and hold
 * no such sentence. Null: the page has no part for warnings, or words we cannot read, so nothing can be said.
 */
export const ukWarnings = (a: UkAdvice): UkWarning[] | null => {
  const part = warningPart(a);
  if (!part || !part.blocks.some((b) => b.lines.length)) return null;
  const found = new Map<string, UkWarning>();
  for (const block of part.blocks) {
    block.lines.forEach((written, i) => {
      const line = written.replace(ITEM, '');
      const rest = block.lines.slice(i + 1);
      const end = rest.findIndex((l) => !l.startsWith(ITEM));
      const items = end < 0 ? rest : rest.slice(0, end);
      for (const sentence of sentencesOf(line)) {
        const m = [...sentence.matchAll(AGAINST)].find((x) => !LIFTED.test(sentence.slice(0, x.index)));
        // "...if you travel against advice" and headings are not warnings.
        if (!m || !/\b(FCDO|FCO|Foreign)\b/.test(sentence)) continue;
        const where = sentence
          .slice(m.index + m[0].length)
          .replace(/,?\s+(?:based on|due to|because|given|unless|at this time)\b.*$/i, '')
          .replace(/^\s*(?:the\s+)?(?:whole|rest) of\s+/i, '')
          .replace(/[.:\s]+$/, '');
        const whole = !!where && spelling(where) === spelling(a.country);
        const kind = m[1].toLowerCase() === 'all' ? 'all' : 'all but essential';
        const level = `FCDO advises against ${kind} travel to ${whole ? '' : 'parts of '}${a.country}`;
        const entry = found.get(level) ?? { level, whole, words: [] };
        found.set(level, entry);
        // "…travel to:" is finished by the list under it.
        entry.words.push(/:\s*$/.test(sentence) && items.length ? runningText([sentence, ...items], 400) : sentence);
      }
    });
  }
  // Words of a warning in a form we do not know: that is not "no warning".
  if (!found.size && part.blocks.some((b) => b.lines.some((l) => /\badvis\w+ against\b|\bdo not travel\b/i.test(l.replace(LIFTED_ADVICE, ''))))) return null;
  const rank = (w: UkWarning) => (w.whole ? 0 : 2) + (/against all travel/.test(w.level) ? 0 : 1);
  return [...found.values()].sort((x, y) => rank(x) - rank(y));
};

/** The lines under a heading as running text: a list goes behind its opening, separated by semicolons. */
export const runningText = (lines: string[], max: number): string => {
  let out = '';
  let inList = false;
  for (const line of lines) {
    const item = line.startsWith(ITEM);
    const words = item ? line.slice(ITEM.length) : line;
    const join = !out ? '' : item && inList ? '; ' : /[.!?:;]$/.test(out) ? ' ' : '. ';
    if (out.length + join.length + words.length > max) break;
    inList = item;
    out += `${join}${words}`;
  }
  // An opening whose list did not fit says nothing.
  return out.replace(/(?:^|(?<=[.!?]) )[^.!?]*:$/, '').trim();
};

export interface Passage {
  text: string;
  url: string;
  title: string;
}

/** What a part of the page says under the first heading that fits, in its own words. Null when it is not there. */
export const ukPassage = (a: UkAdvice, part: RegExp, heading: RegExp, max = 380): Passage | null => {
  for (const p of a.parts) {
    if (!part.test(`${p.slug} ${p.title}`)) continue;
    // A short part has no headings of its own: then its title is the heading.
    const block = p.blocks.find((b) => heading.test(b.heading || p.title) && b.lines.length);
    const text = block && runningText(block.lines, max);
    if (text) return { text, url: p.url, title: `${a.title}: ${p.title}` };
  }
  return null;
};

/** Sentences of one line of text. Good enough for guides and advice pages; "St." and "e.g." do not end one. */
export const sentencesOf = (text: string): string[] =>
  text
    .replace(/\b(St|Mt|Dr|Mr|Mrs|Ms|No|approx|incl|e\.g|i\.e|etc|vs|a\.m|p\.m|U\.S|U\.K)\. (?=\S)/g, '$1.\u0001')
    .split(/(?<=[.!?]["”’)]?)\s+(?=["“‘(]?[\p{Lu}\d])/u)
    .map((s) => s.replace(/\u0001/g, ' ').trim())
    .filter(Boolean);

// ------------------------------------------------------ US State Department ------

export interface UsAdvisory {
  /** "Level 2: Exercise increased caution" */
  level: string;
  number: 1 | 2 | 3 | 4;
  title: string;
  url: string;
  /** The opening of the advisory, as published. */
  summary: string;
  publishedAt?: string;
}

const US_LIST = 'https://cadataapi.state.gov/api/TravelAdvisories';
const US_RSS = 'https://travel.state.gov/_res/rss/TAsTWs.xml';
export const US_PAGE = 'https://travel.state.gov/en/international-travel/travel-advisories.html';
export const US_CREDIT = 'U.S. Department of State, Bureau of Consular Affairs';
/** The full list has over 200 rows. Fewer than this is an outage, whatever the service calls it. */
const FULL_LIST = 150;

interface UsRow {
  Title?: string;
  Link?: string;
  Summary?: string;
  Published?: string;
  Updated?: string;
}

const LEVEL = /^(.+?)(?:\s+Travel Advisory)?\s*[-–]\s*Level\s*([1-4])\s*:\s*(.+?)(?:\s*[-–]\s*See Summar\w+)?\s*$/i;

const isoOf = (written: string | undefined): string | undefined => {
  const t = Date.parse(written ?? '');
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};

type Advisory = UsAdvisory & { country: string };
const advisoryOf = (row: UsRow): Advisory[] => {
  const m = LEVEL.exec((row.Title ?? '').trim());
  if (!m) return [];
  let url = US_PAGE;
  try {
    const u = new URL((row.Link ?? '').trim());
    if (u.protocol === 'https:' && /(^|\.)state\.gov$/.test(u.hostname)) url = u.href;
  } catch {
    // The list page is always there.
  }
  const publishedAt = isoOf(row.Updated) ?? isoOf(row.Published);
  return [{ country: m[1], level: `Level ${m[2]}: ${m[3]}`, number: Number(m[2]) as 1 | 2 | 3 | 4, title: row.Title!.trim(), url, summary: wordsOf(row.Summary ?? '').slice(0, 1_200), ...(publishedAt ? { publishedAt } : {}) }];
};

/** The JSON list. Throws when it is too short to be the whole list. Pure. */
export const readUsList = (body: unknown): Advisory[] => {
  const rows = Array.isArray(body) ? (body as UsRow[]) : [];
  if (rows.length < FULL_LIST) throw new Error('The advisory list was not complete');
  return rows.flatMap(advisoryOf);
};

/** The RSS feed, which has the same words. Throws when it is too short. Pure. */
export const readUsRss = (xml: string): Advisory[] => {
  const rows: UsRow[] = [];
  const field = (item: string, name: string): string => {
    let out = '';
    forEachBlock(item, [name], (_, inner) => {
      out = inner.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '');
      return false;
    });
    return out;
  };
  forEachBlock(xml, ['item'], (_, item) => {
    // Descriptions are escaped HTML: one pass brings the tags back, advisoryOf takes them out.
    rows.push({ Title: wordsOf(field(item, 'title')), Link: wordsOf(field(item, 'link')), Summary: wordsOf(field(item, 'description')), Published: field(item, 'pubDate') || field(item, 'pubdate') });
  });
  return readUsList(rows);
};

const usList = new TtlCache<Advisory[]>(4 * HOUR, 1);
/** The last full list, for when the service is down. It keeps the dates of its advisories. */
let lastGood: { at: number; rows: Advisory[] } | null = null;
const STAND_IN_MS = 7 * 24 * HOUR;

const usAll = (): Promise<Advisory[]> =>
  usList.getOrSet('all', async () => {
    const tries = [
      async () => readUsList(await readJson(US_LIST, 6_000_000)),
      async () => readUsRss((await fetchTextCapped(US_RSS, { maxBytes: 6_000_000, timeoutMs: 4_000, accept: 'application/rss+xml, application/xml' })).text)
    ];
    for (const read of tries) {
      const rows = await read().catch(() => null);
      if (rows?.length) {
        lastGood = { at: Date.now(), rows };
        return rows;
      }
    }
    if (lastGood && Date.now() - lastGood.at < STAND_IN_MS) return lastGood.rows;
    throw new Error('The advisory list could not be read');
  });

/** The US advisory for a country, or null when it could not be read or covers no country of that name. Never throws. */
export const usAdvisory = async (country: Country): Promise<UsAdvisory | null> => {
  const rows = await usAll().catch(() => null);
  const hits = rows?.filter((r) => isCountryName(r.country, country)) ?? [];
  // Two rows for one name means the name does not settle it.
  if (hits.length !== 1) return null;
  const { country: _, ...advisory } = hits[0];
  return advisory;
};

/** Test hook. */
export const __resetAdvisories = (): void => {
  ukIndex.clear();
  ukPages.clear();
  usList.clear();
  lastGood = null;
};
