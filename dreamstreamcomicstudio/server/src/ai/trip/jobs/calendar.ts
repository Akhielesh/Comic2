// What happens when: public holidays, festivals, closures and seasons, and how busy each month is.
//
// Holidays come from a list of dates. Everything else is copied off the travel guide and a few pages, and code reads
// the dates out of the copied words. A page that names only a month gives the whole month and says so; a feast that
// moves from year to year never gets the day of another year.

import { daysBetween, eventsFor, isDay } from '../../../../../shared/trip/when.js';
import type { TripBrief, TripEvent, TripGap, TripMonthMood, TripPlace } from '../../../../../shared/trip/types.js';
import { sentencesOf } from '../../../lib/travel/advisories.js';
import { publicHolidays, type HolidayList, type PublicHoliday } from '../../../lib/travel/holidays.js';
import { fetchGuide, WIKIVOYAGE_CREDIT, type Guide } from '../../../lib/travel/wikivoyage.js';
import { nothing, type TripEnv, type TripJob, type TripJobResult } from '../contract.js';
import type { PullDoc, Pulled } from '../pull.js';
import { monthsFrom, plain } from '../read.js';
import { countriesOf, inTime, joined, mainStop, onlyStop, placeName, searchLink, slug, withThe, type TripCountry } from './countries.js';

const JOB_MS = 24_000;
/** Kept back at the end, so a slow model never costs the holidays. */
const SPARE_MS = 1_500;
const MAX_EVENTS = 60;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const two = (n: number): string => String(n).padStart(2, '0');
/** 29 February is not there every year, and an event must fit any year. */
const LAST_DAY = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// ---------------------------------------------------- dates out of words ------

export interface Span {
  /** YYYY-MM-DD, or MM-DD when `yearly`. */
  from: string;
  to: string;
  yearly?: true;
  /** The words name a month, or a part of one, and not the day. */
  loose?: true;
}

const M = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
const D = '(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)';
const TO = '\\s*(?:-|–|—|\\bto\\b|\\buntil\\b|\\btill\\b|\\bthrough\\b)\\s*';
const Y = '(?:,?\\s*(20\\d\\d))?';
const DAY_RANGE = new RegExp(`\\b${D}\\s*(?:of\\s+)?(?:${M})?${Y}${TO}(?:the\\s+)?${D}\\s*(?:of\\s+)?${M}${Y}`);
const MONTH_RANGE = new RegExp(`\\b${M}\\s*(?:the\\s+)?${D}${Y}${TO}(?:${M}\\s*)?(?:the\\s+)?${D}${Y}`);
const DAY_MONTH = new RegExp(`\\b${D}\\s*(?:of\\s+)?${M}${Y}`);
const MONTH_DAY = new RegExp(`\\b${M}\\s*(?:the\\s+)?${D}${Y}`);
const WEEKDAY = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b/i;
const PART_OF = /\b(?:first|second|third|fourth|last|early|mid|middle|late|end|start|beginning|around|about|usually|sometimes|week|weekend|full moon|new moon)\b/i;

const monthNo = (written: string): number => MONTHS.findIndex((m) => m.toLowerCase().startsWith(written.toLowerCase().slice(0, 3))) + 1;

const spanOf = (d1: number, m1: number, y1: number, d2: number, m2: number, y2: number): Span | null => {
  const good = (d: number, m: number) => m >= 1 && m <= 12 && d >= 1 && d <= (m === 2 ? 29 : LAST_DAY[m - 1]);
  if (!good(d1, m1) || !good(d2, m2)) return null;
  const wraps = m2 < m1 || (m2 === m1 && d2 < d1);
  const year = y2 || y1;
  if (!year) {
    if (wraps && m1 === m2) return null;
    return { from: `${two(m1)}-${two(Math.min(d1, LAST_DAY[m1 - 1]))}`, to: `${two(m2)}-${two(Math.min(d2, LAST_DAY[m2 - 1]))}`, yearly: true };
  }
  const from = `${y1 || (wraps ? year - 1 : year)}-${two(m1)}-${two(d1)}`;
  const to = `${year}-${two(m2)}-${two(d2)}`;
  return isDay(from) && isDay(to) && from <= to ? { from, to } : null;
};

/** Runs of months that follow each other, December to January included. */
const monthRuns = (months: number[]): [number, number][] => {
  if (months.length >= 12) return [[1, 12]];
  const has = new Set(months);
  return months.filter((m) => !has.has(m === 1 ? 12 : m - 1)).map((first) => {
    let last = first;
    while (has.has((last % 12) + 1)) last = (last % 12) + 1;
    return [first, last];
  });
};

/**
 * The dates some copied words name: "24 June", "June 24-30", "November to March", "12 to 14 May 2027". Empty when they
 * name none, or when they cannot be placed ("before June", or a weekday with a day: that is one certain year's date).
 */
export const datesFrom = (words: string): Span[] => {
  const w = words
    .replace(/\s+/g, ' ')
    .replace(/\bbetween (.{3,30}?) and /i, '$1 to ')
    // "24 and 25 June" is one stretch; "1 May and 24 June" is two days, and the first is taken.
    .replace(/\b(\d{1,2})(?:st|nd|rd|th)? (?:and|&) (?=(\d{1,2})\b)/g, (all, a: string, b: string) => (Number(b) === Number(a) + 1 ? `${a} to ` : all))
    .trim();
  if (/\b(?:before|after|since|by)\b/i.test(w)) return [];
  const loose = PART_OF.test(w);
  let m = DAY_RANGE.exec(w);
  let span: Span | null | undefined;
  if (m) span = spanOf(Number(m[1]), monthNo(m[2] ?? m[5]), Number(m[3] ?? 0), Number(m[4]), monthNo(m[5]), Number(m[6] ?? 0));
  else if ((m = MONTH_RANGE.exec(w))) span = spanOf(Number(m[2]), monthNo(m[1]), Number(m[3] ?? 0), Number(m[5]), monthNo(m[4] ?? m[1]), Number(m[6] ?? 0));
  else if ((m = DAY_MONTH.exec(w))) span = spanOf(Number(m[1]), monthNo(m[2]), Number(m[3] ?? 0), Number(m[1]), monthNo(m[2]), Number(m[3] ?? 0));
  else if ((m = MONTH_DAY.exec(w))) span = spanOf(Number(m[2]), monthNo(m[1]), Number(m[3] ?? 0), Number(m[2]), monthNo(m[1]), Number(m[3] ?? 0));
  if (m) {
    if (!span || (span.yearly && WEEKDAY.test(w))) return [];
    if (!loose || !span.yearly) return [span];
    // "Around 24 June": the month is sure, the day is not.
    return [{ from: `${span.from.slice(0, 2)}-01`, to: `${span.to.slice(0, 2)}-${two(LAST_DAY[Number(span.to.slice(0, 2)) - 1])}`, yearly: true, loose: true }];
  }
  const year = /\b(20\d\d)\b/.exec(w)?.[1];
  return monthRuns(monthsFrom(w)).map(([a, b]): Span => {
    const from = `${two(a)}-01`;
    const to = `${two(b)}-${two(LAST_DAY[b - 1])}`;
    if (!year) return { from, to, yearly: true, loose: true };
    const leap = `${year}-02-29`;
    return { from: `${b < a ? Number(year) - 1 : year}-${from}`, to: b === 2 && isDay(leap) ? leap : `${year}-${to}`, loose: true };
  });
};

/** Feasts that follow the moon, Easter or a priest's decision: a day without its year is some other year's day. */
const MOVES =
  /\b(?:easter|holy week|semana santa|good friday|palm sunday|carniva?le?|carnaval|mardi gras|corpus christi|pentecost|whit|ascension|ramadan|ramazan|eid|iftar|ashura|mawlid|diwali|deepavali|holi|navratri|navaratri|dussehra|dasara|durga|ganesh|onam|pongal|janmashtami|raksha|maha shivaratri|losar|dashain|tihar|teej|indra jatra|vesak|wesak|visakha|makha|buddha|loy krathong|yi peng|poson|esala|perahera|nyepi|galungan|lunar|chinese new year|spring festival|t[eê]t|seollal|chuseok|mid-?autumn|dragon boat|qingming|obon|bon festival|passover|pesach|purim|hanukkah|rosh hashanah|yom kippur|sukkot|shavuot|qoyllur|naadam)\b/i;

// ------------------------------------------------------------ holidays ------

const dayWords = (day: string): string => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
const spanWords = (h: PublicHoliday): string => (h.from === h.to ? dayWords(h.from) : `${dayWords(h.from)} to ${dayWords(h.to)}`);

/** Under the 400 characters a source keeps. */
const SHEET_CHARS = 380;

interface CountryDays {
  country: TripCountry;
  list: HolidayList | null;
}

const holidayEvents = (env: TripEnv, found: CountryDays[]): TripEvent[] => {
  const { windowFrom, windowTo } = env.brief;
  const several = found.length > 1;
  return found.flatMap(({ country, list }) => {
    const inside = (list?.holidays ?? []).filter((h) => h.to >= windowFrom && h.from <= windowTo);
    if (!list || !inside.length) return [];
    const line = (h: PublicHoliday) => `${h.name}, ${spanWords(h)}`;
    // One source for as many holidays as its words can show: the board holds a limited number of sources.
    const sheets: PublicHoliday[][] = [];
    let size = Infinity;
    for (const h of inside) {
      if (size + line(h).length + 2 > SHEET_CHARS) {
        sheets.push([]);
        size = country.name.length + 2;
      }
      sheets[sheets.length - 1].push(h);
      size += line(h).length + 2;
    }
    return sheets.flatMap((sheet) => {
      const src = env.book.src({ ...list.source, title: `Public holidays in ${withThe(country.name)}`, snippet: `${country.name}: ${sheet.map(line).join('; ')}` });
      return sheet.map((h): TripEvent => ({
        key: `hol-${country.code}-${h.from}-${slug(h.name).slice(0, 20)}`,
        name: several ? `${h.name} (${country.name})` : h.name,
        from: h.from,
        to: h.to,
        ...(country.stops.length === 1 ? { placeKey: country.stops[0].key } : {}),
        kind: 'holiday',
        ...(h.moon ? { effect: 'Follows the moon, so it can still move by a day or two.' } : {}),
        src
      }));
    });
  });
};

const HOLIDAY_LINK = { label: 'Holidays by country', provider: 'timeanddate.com', template: 'https://www.timeanddate.com/holidays/', note: 'Choose the country and the year there.' };

const holidayGaps = (found: CountryDays[]): TripGap[] => {
  const gap = (country: TripCountry, text: string): TripGap => ({ key: `holidays-${slug(country.name)}`, section: 'calendar', ...onlyStop(country.stops), text, links: [HOLIDAY_LINK] });
  return found.flatMap(({ country, list }) => {
    if (!list || (!list.holidays.length && !list.missingYears.length)) return [gap(country, `We have no list of public holidays for ${withThe(country.name)}.`)];
    if (list.missingYears.length) return [gap(country, `The public holidays of ${withThe(country.name)} for ${joined(list.missingYears.map(String))} are not in our list yet.`)];
    if (list.incomplete) return [gap(country, `Some holidays in ${withThe(country.name)} follow the moon and are missing from our list.`)];
    return [];
  });
};

// ----------------------------------------------------- words off the pages ------

const MONTH_WORD = /\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b/;
const TIME_WORD = /\b(?:season|festivals?|carnival|holidays?|crowd(?:s|ed)|busiest|quiet(?:er|est)?|peak|clos(?:ed|es|ure)|monsoon|rainy|typhoon|hurricane|bloom(?:s|ing)?|(?:in )?flower(?:s|ing)?|blossoms?|foliage|harvest|migration|northern lights|aurora)\b/i;

/** The lines of a text that speak of dates and seasons: a guide is long, and the model reads only so much. */
export const datedLines = (text: string, max: number): string => {
  // Some pages come as one long line: then its sentences count one by one.
  const lines = text.split('\n').flatMap((l) => (l.length > 600 ? sentencesOf(l) : [l.trim()])).filter(Boolean);
  // Lines that name a month first, then those that only speak of a season; in the order of the page.
  const rank = lines.map((l) => (MONTH_WORD.test(l) ? 0 : TIME_WORD.test(l) ? 1 : 2));
  const picked = new Set<number>();
  let size = 0;
  for (const want of [0, 1]) {
    for (let i = 0; i < lines.length; i += 1) {
      if (rank[i] !== want || size + lines[i].length > max) continue;
      picked.add(i);
      size += lines[i].length + 1;
    }
  }
  return lines.filter((_, i) => picked.has(i)).join('\n');
};

const guideDoc = (guide: Guide): PullDoc => {
  // "Get in" holds "Get in/By plane": only the whole sections, each once.
  const text = datedLines([...new Set(Object.entries(guide.sections).filter(([name]) => !name.includes('/')).map(([, t]) => t))].join('\n'), 5_000);
  return { url: guide.url, title: `${guide.title}, travel guide`, text, credit: WIKIVOYAGE_CREDIT, ...(guide.revisedAt ? { publishedAt: guide.revisedAt } : {}) };
};

interface Reading {
  docs: PullDoc[];
  /** Which stop a page is about, by its address; none for a page about a country. */
  about: Map<string, string>;
  /** Nobody could be asked, so silence says nothing. */
  failed: boolean;
}

const read = async (env: TripEnv, main: TripPlace): Promise<Reading> => {
  const stops = [main, ...env.brief.stops.filter((s) => s.key !== main.key)].slice(0, 2);
  const country = countriesOf(env.brief).find((c) => c.stops.some((s) => s.key === main.key));
  const wish = seasonalWish(env.brief);
  const [guides, home, web, timed] = await Promise.all([
    Promise.all(stops.map((s) => fetchGuide(s, env.signal))),
    country && country.name !== main.name ? fetchGuide({ name: country.name }, env.signal) : Promise.resolve(null),
    env.research(`${placeName(main)} best time to visit month by month crowds festivals closures`, { pages: 3, maxChars: 12_000, skip: /wikivoyage\.org|pinterest|facebook|instagram|tiktok|youtube|reddit/i }),
    wish ? env.research(`${wish} ${placeName(main)} dates when to see it`, { pages: 2, maxChars: 8_000, skip: /pinterest|facebook|instagram|tiktok|youtube|reddit/i }) : Promise.resolve(null)
  ]);
  const about = new Map<string, string>();
  const docs: PullDoc[] = [];
  const add = (doc: PullDoc, placeKey?: string) => {
    if (!doc.text.trim() || docs.some((d) => d.url === doc.url)) return;
    docs.push(doc);
    if (placeKey) about.set(doc.url, placeKey);
  };
  guides.forEach((g, i) => g && add(guideDoc(g), stops[i].key));
  for (const d of [...(timed?.docs ?? []), ...web.docs]) add({ ...d, text: datedLines(d.text, 4_500) }, main.key);
  if (home) add(guideDoc(home));
  return { docs, about, failed: web.status === 'error' && !guides.some(Boolean) };
};

// ------------------------------------------------ festivals and closures ------

type Found = Omit<TripEvent, 'src'>;
const KINDS = new Set(['festival', 'closure', 'season', 'event']);
const CLOSED = /\b(?:clos(?:ed|es|ure|ures|ing)|close(?!\s+(?:to|by|at hand))|shuts?|not open|no access|off limits|impassable|suspended|out of service)\b/i;
const SEASON = /\b(?:season|monsoon|rains?|rainy|wet|dry|snow|ski|typhoons?|hurricanes?|cyclones?|summer|winter|spring|autumn|fall|bloom(?:s|ing)?|flower(?:s|ing)?|blossoms?|foliage|leaves turn|harvest|migrat\w+|hatch\w*|nesting|northern lights|aurora)\b/i;

/** Words that make a date a rule of thumb. */
const USUAL = /\b(?:usual(?:ly)?|typical(?:ly)?|on average|average|normal(?:ly)?|generally|tends? to|in most years|most years)\b/i;
/** What some people travel for has its own weeks in the year, and the guide to those weeks is a page of its own. */
const IN_ITS_TIME = /\b(?:cherry|plum|sakura|hanami|blossoms?|bloom\w*|tulips?|lavender|wildflowers?|sunflowers?|foliage|autumn leaves|fall colou?rs|autumn colou?rs|momiji|koyo|harvest|vintage|migration|whales?|turtles?|northern lights|aurora|midnight sun|ski(?:ing)?|snow|festivals?|carnival|christmas markets?|oktoberfest|diwali|holi|songkran|monsoon)\b/i;
const seasonalWish = (brief: TripBrief): string | undefined => [...brief.mustDo, ...brief.interests].find((w) => w.length <= 60 && IN_ITS_TIME.test(w));

const sentence = (s: string): string => {
  const t = s.replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '');
  return t ? `${t[0].toUpperCase()}${t.slice(1)}` : '';
};

const pullEvents = (env: TripEnv, main: TripPlace, reading: Reading): Promise<Pulled<{ list: Found[] }>[]> =>
  env.pull<{ list: Found[] }>(
    {
      what: `Dated things that matter to a visitor of ${joined([...new Set(env.brief.stops.map(placeName))].slice(0, 3))}: festivals and events, the seasons (rainy, dry, high, low${seasonalWish(env.brief) ? `, and above all the weeks of ${seasonalWish(env.brief)}` : ''}), and places, trails, roads or sights that are closed at a certain time of year.`,
      example: { name: 'Inti Raymi', kind: 'festival', dates: '24 June', effect: 'hotels fill up weeks ahead' },
      rules: [
        '"kind" is festival, event, season or closure.',
        '"name" is what it is called on the page; for a closure, what is closed.',
        '"dates" are the words on the page that say when, with the day, month and year as written. Leave the item out when the page gives no date or month.',
        '"effect" is what it changes for a visitor, copied from the quote, or "".',
        `Things in or near ${main.name} come first. Leave out opening hours and things that are over.`
      ],
      copied: ['name', 'dates', 'effect'],
      max: 14,
      keep: (item, doc) => {
        const name = sentence(item.name).slice(0, 90);
        const kind = item.kind.toLowerCase();
        if (name.length < 3 || !KINDS.has(kind) || !item.dates) return null;
        if (kind === 'closure' && !CLOSED.test(item.quote)) return null;
        if (kind === 'season' && !SEASON.test(item.quote)) return null;
        const placeKey = reading.about.get(doc.url);
        const moves = MOVES.test(name);
        const list = datesFrom(item.dates).map((span): Found => {
          let { from, to, loose } = span;
          // A day of a moving feast without its year: keep the month only.
          if (moves && span.yearly && !loose) {
            loose = true;
            from = `${from.slice(0, 2)}-01`;
            to = `${to.slice(0, 2)}-${two(LAST_DAY[Number(to.slice(0, 2)) - 1])}`;
          }
          const exact = kind === 'festival' || kind === 'event';
          // "12-15 March" without a year may be the dates of one certain year.
          const usual = span.yearly && !loose && USUAL.test(item.quote) ? 'These are the usual dates, as the page gives them, and not those of one year.' : '';
          const when = !exact ? usual : loose ? (moves ? 'The day changes every year: check it.' : `The page says "${item.dates}".`) : span.yearly && from !== to ? 'The page gives no year: check the dates.' : '';
          const effect = [item.effect && plain(item.effect) !== plain(item.name) ? `${sentence(item.effect).slice(0, 160)}.` : '', when].filter(Boolean).join(' ');
          return {
            key: `${kind}-${slug(name).slice(0, 40)}-${from}`,
            name,
            from,
            to,
            ...(span.yearly ? { yearly: true } : {}),
            ...(placeKey ? { placeKey } : {}),
            kind: kind as TripEvent['kind'],
            ...(effect ? { effect } : {})
          };
        });
        return list.length ? { list } : null;
      }
    },
    reading.docs
  );

/** Only what can happen inside the window, each thing once, and nothing a list of holidays already has. */
const tidyEvents = (brief: TripBrief, holidays: TripEvent[], pulled: Pulled<{ list: Found[] }>[]): TripEvent[] => {
  const window = { start: brief.windowFrom, nights: daysBetween(brief.windowFrom, brief.windowTo) };
  const dated = new Set(holidays.map((h) => plain(h.name)));
  const out = new Map<string, TripEvent>();
  for (const { list, src } of pulled) {
    for (const found of list) {
      const event: TripEvent = { ...found, src };
      if (dated.has(plain(event.name)) || !eventsFor([event], window).length) continue;
      const id = `${event.kind}|${plain(event.name)}`;
      const known = out.get(id);
      // Two pages about one thing: the one that gives the day wins.
      const width = (e: TripEvent) => (e.yearly ? (Number(e.to.slice(0, 2)) - Number(e.from.slice(0, 2)) + 12) % 12 * 31 + Number(e.to.slice(3)) - Number(e.from.slice(3)) : daysBetween(e.from, e.to));
      if (!known || width(event) < width(known)) out.set(id, event);
    }
  }
  return [...out.values()];
};

// ------------------------------------------------------ how busy it is ------

const QUIET = /\b(?:quiet(?:er|est)?|few(?:er|est)? (?:\w+ )?(?:crowds|visitors|tourists|people|travel+ers)|less (?:crowded|busy|touristy)|least (?:crowded|busy|visited)|(?:not|no) (?:too )?(?:crowds?|crowded|busy)|uncrowded|low(?:er)? season|off[- ]season|off[- ]peak|thin(?:ner)? crowds|crowds (?:thin|drop|ease|disperse))/i;
const NORMAL = /\b(?:shoulder (?:season|months?)|mid(?:dle)?[- ]season|moderate(?:ly)? (?:crowds|busy|crowded)|manageable crowds)\b/i;
const BUSY = /\b(?:bus(?:y|ier|iest)|crowd(?:s|ed)|most (?:crowded|popular|visited|touristy)|high season|peak(?: (?:season|months?|time|period|travel))?|packed|fills? up|sold out|sells? out|most visitors|most tourists)\b/i;

/** What some copied words say about crowds. Null when they say nothing clear. */
export const crowdsFrom = (words: string): TripMonthMood['crowds'] | null => {
  if (QUIET.test(words)) return BUSY.test(words.replace(QUIET, ' ')) ? null : 'quiet';
  if (NORMAL.test(words)) return 'normal';
  if (/\b(?:not|never|n't|without|avoid)\b/i.test(words)) return null;
  return BUSY.test(words) ? 'busy' : null;
};

interface Mood {
  months: number[];
  crowds: NonNullable<TripMonthMood['crowds']>;
  words: string;
}

const pullMoods = (env: TripEnv, main: TripPlace, reading: Reading): Promise<Pulled<Mood>[]> =>
  env.pull<Mood>(
    {
      what: `How busy or quiet each month or season is for visitors in ${placeName(main)}.`,
      example: { months: 'June to August', words: 'the busiest months of the year' },
      rules: [
        '"months" are the month names as written on the page. Leave the item out when the quote names no month.',
        '"words" are the words in the same quote that say how crowded, busy or quiet it is (crowds, high season, low season, peak, quiet). Weather alone does not count.'
      ],
      copied: ['months', 'words'],
      max: 12,
      keep: (item) => {
        const months = monthsFrom(item.months.replace(/\bbetween (.{3,20}?) and /i, '$1 to '));
        const crowds = crowdsFrom(item.words);
        return months.length && months.length < 12 && crowds ? { months, crowds, words: sentence(item.words).slice(0, 120) } : null;
      }
    },
    reading.docs
  );

/** One row a month. Where one page says busy and another quiet, the row says that they differ and picks neither. */
export const moodsByMonth = (found: Pulled<Mood>[]): TripMonthMood[] =>
  Array.from({ length: 12 }, (_, i) => i + 1).flatMap((month): TripMonthMood[] => {
    const about = found.filter((f) => f.months.includes(month));
    if (!about.length) return [];
    const src = [...new Set(about.flatMap((f) => f.src))].slice(0, 4);
    const kinds = new Set(about.map((f) => f.crowds));
    if (kinds.has('busy') && kinds.has('quiet')) return [{ month, text: 'Pages differ: one calls it busy, another quiet.', src }];
    const crowds = (['normal', 'busy', 'quiet'] as const).reduce((best, k) => (about.filter((f) => f.crowds === k).length > about.filter((f) => f.crowds === best).length ? k : best), about[0].crowds);
    // The row that names the fewest months speaks most about this one.
    const nearest = about.filter((f) => f.crowds === crowds).sort((a, b) => a.months.length - b.months.length)[0];
    return [{ month, crowds, text: nearest.words, src }];
  });

// ----------------------------------------------------------------- the job ------

const run = async (env: TripEnv): Promise<TripJobResult> => {
  const began = Date.now();
  const left = () => JOB_MS - SPARE_MS - (Date.now() - began);
  const { brief } = env;
  const main = mainStop(brief);
  if (!main) return nothing('No place to look up');
  const first = Number(brief.windowFrom.slice(0, 4));
  const years = Array.from({ length: Math.min(4, Number(brief.windowTo.slice(0, 4)) - first + 1) }, (_, i) => first + i);
  const [days, reading] = await Promise.all([
    Promise.all(countriesOf(brief).map(async (country): Promise<CountryDays> => ({ country, list: country.code ? await publicHolidays(country.code, years) : null }))),
    inTime(read(env, main), left() - 7_000, { docs: [], about: new Map<string, string>(), failed: true } as Reading)
  ]);
  const holidays = holidayEvents(env, days);
  const [pulled, moodRows] = reading.docs.length
    ? await Promise.all([inTime(pullEvents(env, main, reading), left(), []), inTime(pullMoods(env, main, reading), left(), [])])
    : [[], []];
  const dated = tidyEvents(brief, holidays, pulled);
  const moods = moodsByMonth(moodRows);
  const gaps = holidayGaps(days);
  if (!dated.length) {
    gaps.push({
      key: 'festivals', section: 'calendar', placeKey: main.key,
      text: reading.failed ? `Festivals and closures in ${main.name} could not be checked just now.` : `No page we read gives dates for festivals or closures in ${main.name}.`,
      links: [searchLink('Festivals and events', `${placeName(main)} festivals and events ${brief.windowFrom.slice(0, 4)}`)]
    });
  }
  if (!moods.length) {
    gaps.push({
      key: 'crowds', section: 'calendar', placeKey: main.key,
      text: reading.failed ? `How busy each month is in ${main.name} could not be checked just now.` : `No page we read says which months are busy in ${main.name}.`,
      links: [searchLink('Busy and quiet months', `${placeName(main)} crowds by month`)]
    });
  }
  const events = [...holidays, ...dated].slice(0, MAX_EVENTS);
  if (!events.length && !moods.length) return nothing('Found no holidays, festivals or closures', gaps);
  const said = [
    `${holidays.length} public ${holidays.length === 1 ? 'holiday' : 'holidays'}`,
    ...(dated.length ? [`${dated.length} ${dated.length === 1 ? 'festival, season or closure' : 'festivals, seasons and closures'}`] : []),
    ...(moods.length ? [`how busy ${moods.length} ${moods.length === 1 ? 'month is' : 'months are'}`] : [])
  ];
  return { patch: { events, moods, gaps }, state: gaps.length ? 'partial' : 'ready', note: `Found ${joined(said)}` };
};

export const calendarJob: TripJob = {
  section: 'calendar',
  step: 'trip_calendar',
  ms: JOB_MS,
  key: (brief) => ['calendar', seasonalWish(brief) ?? '', ...brief.stops.map((s) => `${s.key}:${s.countryCode ?? s.country ?? ''}`), mainStop(brief)?.key ?? '', brief.windowFrom, brief.windowTo].join('|'),
  run
};
