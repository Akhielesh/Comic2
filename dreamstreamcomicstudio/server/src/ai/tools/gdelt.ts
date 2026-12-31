// The GDELT Project's article search: the backup for the news feed. Free, no key, and open to any
// use as long as the GDELT Project is named with a link (gdeltproject.org/about.html), which the
// news card does. It asks for no more than one request every five seconds, so every caller here
// shares one queue, and it sometimes answers an error as plain text with status 200, so the body
// is checked before it is read as a list.

import { failureKind, fetchText } from './http.js';
import type { NewsItem } from '../../../../apiTypes.js';

export const GDELT_CREDIT = { label: 'GDELT Project', url: 'https://www.gdeltproject.org/' };
const DOC_API = 'https://api.gdeltproject.org/api/v2/doc/doc';
/** One request every five seconds, with a little room for clock differences. */
export const GDELT_SPACING_MS = 5_200;

/** The languages the index can be limited to, by our two-letter codes. */
const LANGUAGES: Record<string, string> = {
  ar: 'arabic', bn: 'bengali', cs: 'czech', da: 'danish', de: 'german', el: 'greek', en: 'english', es: 'spanish', fa: 'persian', fi: 'finnish',
  fr: 'french', he: 'hebrew', hi: 'hindi', hu: 'hungarian', id: 'indonesian', it: 'italian', ja: 'japanese', ko: 'korean', nl: 'dutch', no: 'norwegian',
  pl: 'polish', pt: 'portuguese', ro: 'romanian', ru: 'russian', sv: 'swedish', ta: 'tamil', te: 'telugu', th: 'thai', tr: 'turkish', uk: 'ukrainian',
  ur: 'urdu', vi: 'vietnamese', zh: 'chinese'
};

/** The index has no sections, so a section is a few words its stories use. */
const SECTION_WORDS: Record<string, string> = {
  TOP: '(government OR president OR minister OR parliament OR court OR economy)',
  WORLD: '(diplomacy OR summit OR sanctions OR ceasefire OR "foreign minister")',
  NATION: '(election OR congress OR parliament OR senate OR governor)',
  BUSINESS: '(markets OR earnings OR inflation OR "interest rates" OR merger)',
  TECHNOLOGY: '(software OR smartphone OR chipmaker OR cybersecurity OR "artificial intelligence")',
  ENTERTAINMENT: '(film OR album OR streaming OR "box office" OR festival)',
  SPORTS: '(championship OR league OR tournament OR playoff OR coach)',
  SCIENCE: '(scientists OR researchers OR telescope OR spacecraft OR fossil)',
  HEALTH: '(hospital OR vaccine OR patients OR outbreak OR "clinical trial")'
};

/** One side of a search: whole words the index accepts (it refuses very short ones), as a phrase when quoted. */
const searchTerms = (part: string): string => {
  const phrases: string[] = [];
  const rest = part.replace(/"([^"]{3,80})"/g, (_, p: string) => {
    const words = p.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (words.length >= 3) phrases.push(words.includes(' ') ? `"${words}"` : words);
    return ' ';
  });
  const words = rest
    .replace(/\b(?:when|site|intitle|inurl|before|after|source|allintitle):\S+/gi, ' ')
    .replace(/(^|\s)-\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ''))
    .filter((w) => w.length >= 3 && !/^(?:and|the|for|news|latest)$/i.test(w));
  return [...phrases, ...words].slice(0, 8).join(' ');
};

/** The index's search string, or null when nothing in the words can be searched for. Pure. */
export const gdeltQuery = (q: { query?: string; section?: string; lang?: string; region?: string }): string | null => {
  const language = LANGUAGES[(q.lang || 'en').toLowerCase().slice(0, 2)];
  const scope = language ? ` sourcelang:${language}` : '';
  const text = (q.query || '').trim();
  if (!text) {
    const words = SECTION_WORDS[q.section || 'TOP'] ?? SECTION_WORDS.TOP;
    let country = '';
    if (q.region && q.section !== 'WORLD') {
      try {
        const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(q.region.toUpperCase());
        if (name && /^[A-Za-z ]+$/.test(name)) country = ` sourcecountry:${name.replace(/ /g, '').toLowerCase()}`;
      } catch {
        // An unknown country code: search every country.
      }
    }
    return `${words}${country}${scope}`;
  }
  const sides = text.split(/\s+OR\s+/).map((s) => searchTerms(s)).filter(Boolean);
  if (!sides.length) return null;
  const joined =
    sides.length === 1 ? sides[0] : `(${sides.slice(0, 5).map((s) => (/\s/.test(s) && !s.startsWith('"') ? `"${s.replace(/"/g, '')}"` : s)).join(' OR ')})`;
  return `${joined}${scope}`;
};

/** "20261230T120000Z" as an ISO time. */
const seenAt = (raw?: string): string | undefined => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(raw || '');
  if (!m) return undefined;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.000Z`;
  return Number.isNaN(Date.parse(iso)) ? undefined : iso;
};

/** The index splits punctuation off with spaces ("rates , says"); headlines read without them. */
const tidyTitle = (t: string): string =>
  t
    .replace(/\s+/g, ' ')
    .replace(/ ([,.:;!?%)\]])/g, '$1')
    .replace(/([([$£€]) /g, '$1')
    .replace(/ (['’]) ?(s|t|re|ve|ll|d|m)\b/gi, '$1$2')
    .trim();

interface GdeltArticle {
  url?: string;
  title?: string;
  seendate?: string;
  socialimage?: string;
  domain?: string;
}

/** It asked for a slower pace, in words, with a good status. */
class SlowDownError extends Error {}

/** The answer as news items. Throws when the body is not a list (its notices come as plain text). */
export const parseGdelt = (body: string): NewsItem[] => {
  const text = body.trim();
  if (!text || !text.startsWith('{')) throw /limit requests/i.test(text) ? new SlowDownError('GDELT asked for a slower pace') : new Error('GDELT did not return a list');
  let data: { articles?: GdeltArticle[] };
  try {
    data = JSON.parse(text) as { articles?: GdeltArticle[] };
  } catch {
    // Some titles carry raw control characters, which JSON does not allow.
    // eslint-disable-next-line no-control-regex
    data = JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' ')) as { articles?: GdeltArticle[] };
  }
  const seen = new Set<string>();
  const items: NewsItem[] = [];
  for (const a of Array.isArray(data.articles) ? data.articles : []) {
    if (typeof a?.url !== 'string' || typeof a.title !== 'string' || !/^https?:\/\//i.test(a.url)) continue;
    const domain = (a.domain || '').toLowerCase().replace(/^www\./, '');
    let title = tidyTitle(a.title);
    // "Headline - Outlet" or "Headline | Outlet": the outlet is shown on its own.
    title = title.replace(/\s+[|–—-]\s+[^|–—]{2,40}$/u, (tail) => {
      const outlet = tail.replace(/^[\s|–—-]+/u, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      return outlet && domain.replace(/[^a-z0-9]/g, '').includes(outlet.replace(/^the/, '')) ? '' : tail;
    });
    const key = `${title.toLowerCase()}|${domain}`;
    if (!title || seen.has(key)) continue;
    seen.add(key);
    const publishedAt = seenAt(a.seendate);
    items.push({
      title,
      url: a.url.replace(/^http:\/\//i, 'https://'),
      ...(domain ? { source: domain, sourceDomain: domain } : {}),
      ...(publishedAt ? { publishedAt } : {}),
      ...(a.socialimage && /^https:\/\//i.test(a.socialimage) && a.socialimage.length <= 2048 ? { image: a.socialimage } : {})
    });
  }
  return items;
};

let nextSlot = 0;
/** Test hook: the queue starts empty. */
export const __resetGdeltQueue = (): void => {
  nextSlot = 0;
};

const sleep = (ms: number): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, ms).unref?.();
  });

const isBusy = (err: unknown): boolean => failureKind(err) === 'busy' || err instanceof SlowDownError;

/**
 * Search the index. Waits its turn in the one queue and asks once more when told to slow down;
 * gives up (throws) rather than run past `deadline` (epoch ms).
 */
export const searchGdelt = async (query: string, deadline: number): Promise<NewsItem[]> => {
  const url = `${DOC_API}?query=${encodeURIComponent(query)}&mode=artlist&format=json&maxrecords=50&sort=datedesc&timespan=3d`;
  for (let attempt = 0; ; attempt += 1) {
    const now = Date.now();
    const at = Math.max(now, nextSlot);
    // Not enough time left for our turn and an answer: say so now.
    if (at + 1_500 > deadline) throw new Error('GDELT is busy');
    nextSlot = at + GDELT_SPACING_MS;
    if (at > now) await sleep(at - now);
    try {
      return parseGdelt(await fetchText(url, { timeoutMs: Math.min(6_000, deadline - Date.now()), accept: 'application/json', retry: false }));
    } catch (err) {
      if (attempt > 0 || !isBusy(err)) throw err;
      nextSlot = Math.max(nextSlot, Date.now() + GDELT_SPACING_MS);
    }
  }
};
