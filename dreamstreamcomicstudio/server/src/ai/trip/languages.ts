// Names people write in their own language: countries, months, and the words round a date. Countries and months come
// from Intl's own tables, so no list of translations is kept here. Used to read a brief (brief.ts, place.ts) and to
// notice that a message is about a trip (tripWords.ts).

import { addDays, isDay } from '../../../../shared/trip/when.js';
import { plain } from './read.js';

const LANGUAGES = [
  'en', 'es', 'fr', 'de', 'pt', 'it', 'nl', 'tr', 'id', 'ms', 'pl', 'cs', 'ro', 'hu', 'sv', 'da', 'nb', 'fi', 'ca', 'hr', 'vi', 'fil', 'sw', 'el', 'ru', 'uk', 'bg',
  'ar', 'fa', 'ur', 'he', 'hi', 'mr', 'bn', 'ta', 'te', 'gu', 'pa', 'th', 'ja', 'zh', 'zh-Hant', 'ko'
];

/** Lower case, accents of the Latin, Greek and Cyrillic scripts off, one form for each letter. Punctuation stays. */
export const fold = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064b-\u0652\u0640]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/ı/g, 'i')
    // Arabic, Persian and Hindi figures.
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    // Arabic is typed with and without the marks on these letters.
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    // Hindi's dotted letters are mostly typed without the dot.
    .replace(/\u093c/g, '');

// ------------------------------------------------------------ countries ------

/** A country's name in one language that is a well-known town in another: Granada is not Grenada here. */
const ALSO_A_TOWN = new Set(['granada', 'san marino', 'monaco', 'luxembourg', 'luxemburgo', 'singapore', 'guatemala', 'panama', 'kuwait', 'jersey', 'georgia']);

let codes: string[] | null = null;
const regionCodes = (): string[] => {
  if (codes) return codes;
  const en = new Intl.DisplayNames(['en'], { type: 'region' });
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  // Groupings and made-up codes are not countries.
  const not = new Set(['EU', 'EZ', 'UN', 'XA', 'XB', 'ZZ', 'QO', 'AC', 'CP', 'CQ', 'DG', 'EA', 'IC', 'TA', 'SU', 'DD', 'YU', 'CS', 'TP', 'BU', 'ZR', 'FX', 'UK', 'AN', 'NT', 'VD', 'YD', 'HV', 'DY', 'NH', 'RH']);
  codes = letters.flatMap((a) => letters.map((b) => a + b)).filter((c) => !not.has(c) && en.of(c) !== c);
  return codes;
};

let byName: Map<string, string> | null = null;
/** Folded country name in any of the languages, to its code. */
const countryNames = (): Map<string, string> => {
  if (byName) return byName;
  byName = new Map();
  for (const language of LANGUAGES) {
    const names = new Intl.DisplayNames([language], { type: 'region', fallback: 'none' });
    for (const cc of regionCodes()) {
      const name = plain(fold(names.of(cc) ?? ''));
      if (name.length > 1 && !byName.has(name) && (language === 'en' || !ALSO_A_TOWN.has(name))) byName.set(name, cc);
    }
  }
  return byName;
};
/** "Italien", "イタリア", "इटली": the country these words are, in any of the languages, or null. */
export const countryInAnyLanguage = (words: string): string | null => countryNames().get(plain(fold(words))) ?? null;

// ------------------------------------------------- finding them in a text ------

const LETTER = '[\\p{L}\\p{M}]';
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Russian and Greek bend the end of a name ("в Португалию"), Arabic hangs words on its front ("للبرتغال"). */
const stem = (word: string): string =>
  /\p{Script=Arabic}/u.test(word) ? word.replace(/^(?:و|ف)?(?:بال|لل|ال|ل|ب)(?=.{3})/u, '') : word.length > 5 ? word.replace(/[аяыиеюоуιαηοςυ]+$/u, '') : word;
/** Turkish endings typed without the apostrophe: "italyaya", "japonyada". */
const TURKISH_END = /^(.{4,}?)(?:[dt][ae]n?|y?[aeiu]|n?in|n?un)$/u;

interface NameSets {
  /** Whole names and their stems, words joined by one space. */
  words: Set<string>;
  /** Names in scripts without spaces, by their first two letters. */
  open: Map<string, string[]>;
}
/** Country names that are everyday words in another language: "that", "cargo", "financial", "song". */
const EVERYDAY_NAMES = new Set(['того', 'груз', 'мали', 'مالي', 'مالی', 'gana', 'indie', 'chili', 'polen', 'jersey', 'jersei', 'gine', 'curacao', 'sili', 'viro', 'kena', 'recko']);
let nameSets: NameSets | null = null;
const names = (): NameSets => {
  if (nameSets) return nameSets;
  const sets: NameSets = { words: new Set(), open: new Map() };
  for (const name of countryNames().keys()) {
    if (NO_SPACES.test(name)) sets.open.set(name.slice(0, 2), [...(sets.open.get(name.slice(0, 2)) ?? []), name]);
    else if (name.length > 3 || (name.length === 3 && /\p{Script=Cyrillic}/u.test(name))) {
      for (const form of [name, name.split(' ').map(stem).join(' ')]) if (form.length > 2 && !EVERYDAY_NAMES.has(form)) sets.words.add(form);
    }
  }
  return (nameSets = sets);
};
/** Is any country named in these folded words, in any of the languages? */
export const namesACountry = (folded: string): boolean => {
  const { words, open } = names();
  if (NO_SPACES.test(folded)) for (let i = 0; i < folded.length - 1; i += 1) if (open.get(folded.slice(i, i + 2))?.some((n) => folded.startsWith(n, i))) return true;
  const typed = folded.split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  for (let i = 0; i < typed.length; i += 1) {
    for (let n = 1; n <= 4 && i + n <= typed.length; n += 1) {
      const some = typed.slice(i, i + n);
      if (words.has(some.join(' ')) || words.has(some.map(stem).join(' '))) return true;
    }
    const turkish = TURKISH_END.exec(typed[i]);
    if (turkish && typed[i].length > 6 && words.has(turkish[1])) return true;
  }
  return false;
};

// --------------------------------------------------------------- months ------

/** Written names that Intl does not give: the case after "in" in Russian and Polish, and how people shorten them. */
const MORE_MONTHS: Record<string, number> = {
  январе: 1, феврале: 2, марте: 3, апреле: 4, мае: 5, июне: 6, июле: 7, августе: 8, сентябре: 9, октябре: 10, ноябре: 11, декабре: 12,
  styczniu: 1, lutym: 2, marcu: 3, kwietniu: 4, maju: 5, czerwcu: 6, lipcu: 7, sierpniu: 8, wrzesniu: 9, pazdzierniku: 10, listopadzie: 11, grudniu: 12,
  january: 1, february: 2, setembro: 9, setiembre: 9, نيسان: 4, ايار: 5, حزيران: 6, تموز: 7, اب: 8, ايلول: 9, شباط: 2, اذار: 3
};
/** Months that are also everyday words in some language: beside a figure they are the month. */
const EVERYDAY = new Set(['may', 'mai', 'mar', 'march', 'mars', 'ağu', 'mart', 'eki', 'set', 'ago', 'dec', 'jun', 'mei', 'juni', 'mag', 'lug', 'ott', 'out', 'dez', 'mrt', 'okt', 'nov', 'jan', 'feb', 'apr', 'jul', 'aug', 'sep', 'oct', 'مه', 'مای', 'מאי', 'מרץ', 'اب', 'kas', 'oca', 'sub', 'tem', 'haz', 'nis']);

let monthNames: Map<string, number> | null = null;
const months = (): Map<string, number> => {
  if (monthNames) return monthNames;
  monthNames = new Map();
  for (const language of LANGUAGES) {
    for (const shape of [{ month: 'long' }, { month: 'long', day: 'numeric' }, { month: 'short' }] as Intl.DateTimeFormatOptions[]) {
      const format = new Intl.DateTimeFormat(`${language}-u-ca-gregory-nu-latn`, { ...shape, timeZone: 'UTC' });
      for (let m = 1; m <= 12; m += 1) {
        const name = fold(format.formatToParts(new Date(Date.UTC(2027, m - 1, 3))).find((p) => p.type === 'month')?.value ?? '').replace(/[.\s]+$/, '');
        // Japanese, Chinese and Korean write the figure; that is read apart.
        if (/^\d|\d$/.test(name) || [...name].length < 2 || monthNames.has(name)) continue;
        monthNames.set(name, m);
      }
    }
  }
  for (const [name, m] of Object.entries(MORE_MONTHS)) if (!monthNames.has(fold(name))) monthNames.set(fold(name), m);
  return monthNames;
};
let monthPattern: RegExp | null = null;
const monthWord = (): RegExp => {
  const names = [...months().keys()].sort((a, b) => b.length - a.length).map(escaped);
  // Turkish hangs its endings on ("mayısta", "Mayıs'ta"), Arabic puts "in" before the name.
  monthPattern ??= new RegExp(`(?<!${LETTER})(?:ب)?(${names.join('|')})(?:(?:'|’)?(?:ta|te|da|de|in|un|ayi))?(?!${LETTER})|(?<!\\d)(1[0-2]|0?[1-9])\\s*(?:月|월)`, 'gu');
  return monthPattern;
};

interface MonthHit {
  month: number;
  at: number;
  end: number;
  everyday: boolean;
}
/** The months some words name, in order, in any of the languages. */
const monthHits = (folded: string): MonthHit[] =>
  [...folded.matchAll(monthWord())].map((m) => ({ month: m[1] ? months().get(m[1])! : Number(m[2]), at: m.index!, end: m.index! + m[0].length, everyday: !!m[1] && EVERYDAY.has(m[1]) }));

// ------------------------------------------------------------ whole dates ------

const NEXT = 'next|proxim[oa]s?|que viene|que vem|prochaine?s?|nachste[nsr]?|kommende[nsr]?|prossim[oa]|volgende?|gelecek|onumuzdeki|depan|следующ[а-я]+|наступн[а-я]+|przyszl[a-z]+|agl[aei]|अगल[ाेी]|आने वाल[ाेी]|القادمه?|المقبله?|الجاي|sau|toi';
const MONTH_UNIT = 'month|mes|mois|monats?|mese|maand|ay|aya|bulan|месяц[а-я]*|miesiac[a-z]*|mahin[ae]|mah|महीन[ाे]|माह|شهر|الشهر|thang';
/** "Next month" in the languages people ask in, whichever word comes first. */
const NEXT_MONTH = new RegExp(`(?<!${LETTER})(?:(?:${NEXT})\\s+(?:${MONTH_UNIT})|(?:${MONTH_UNIT})\\s+(?:${NEXT}))(?!${LETTER})|来月|來月|下个?月|下個月|다음\\s?달`, 'u');

const day = (y: number, m: number, d: number): string | undefined => {
  const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isDay(s) ? s : undefined;
};

export interface WrittenDates {
  /** First and last day, YYYY-MM-DD. One day has no `to`. */
  from?: string;
  to?: string;
  /** YYYY-MM, when no day was written. */
  month?: string;
  /** A year was written, so a time gone by is really meant that way. */
  yearSaid?: true;
}

/**
 * The days or the month some words name, in any of the languages: "3 de mayo", "del 3 al 10 de mayo", "03.05.2027",
 * "5月", "अगले महीने". Empty when they name none, or when 03/05 could be two days (`monthFirst` settles it).
 */
export const datesIn = (words: string, today: string, monthFirst?: boolean): WrittenDates => {
  const text = fold(words).replace(/\s+/g, ' ').trim();
  const thisYear = Number(today.slice(0, 4));

  const iso = [...text.matchAll(/(?<!\d)(\d{4})[-/.年년]\s*(\d{1,2})[-/.月월]\s*(\d{1,2})(?!\d)/g)].map((m) => day(Number(m[1]), Number(m[2]), Number(m[3]))).filter((d): d is string => !!d);
  if (iso.length) return { from: iso[0], ...(iso[1] && iso[1] > iso[0] ? { to: iso[1] } : {}), yearSaid: true };
  const isoMonth = /(?<![\d-])(\d{4})[-/.年년]\s*(\d{1,2})(?!\d)/.exec(text);
  if (isoMonth && Number(isoMonth[2]) >= 1 && Number(isoMonth[2]) <= 12) return { month: `${isoMonth[1]}-${isoMonth[2].padStart(2, '0')}`, yearSaid: true };

  // 03.05.2027, 3/5: a dot is always day first; a stroke only when it can be nothing else or we know who writes.
  const figures = [...text.matchAll(/(?<![\d.,/-])(\d{1,2})([./-])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?![\d/-])/g)].flatMap((m) => {
    const [a, b] = [Number(m[1]), Number(m[3])];
    const dayFirst = m[2] === '.' || a > 12 ? true : b > 12 ? false : monthFirst === undefined ? undefined : !monthFirst;
    if (dayFirst === undefined) return [];
    // "2.5" is a figure, "2.5.2027" a date.
    if (m[2] !== '/' && !m[4]) return [];
    const year = m[4] ? Number(m[4]) + (m[4].length === 2 ? 2000 : 0) : thisYear;
    const found = day(year, dayFirst ? b : a, dayFirst ? a : b);
    return found ? [{ found, said: !!m[4] }] : [];
  });
  if (figures.length) return { from: figures[0].found, ...(figures[1] && figures[1].found > figures[0].found ? { to: figures[1].found } : {}), ...(figures[0].said ? { yearSaid: true as const } : {}) };

  const written = /(?<!\d)(20\d{2})(?!\d)/.exec(text);
  const year = written ? Number(written[1]) : thisYear;
  const said = written ? { yearSaid: true as const } : {};
  const hits = monthHits(text);
  if (hits.length) {
    // The figures between one month and the next belong to a day; four together are the year.
    const days = (from: number, to: number): number[] => [...text.slice(Math.max(0, from), to).matchAll(/(?<!\d)([0-3]?\d)(?!\d)/g)].map((m) => Number(m[1])).filter((n) => n >= 1 && n <= 31);
    const [a, b] = hits;
    const before = days(a.at - 24, a.at);
    const after = days(a.end, b ? b.at : a.end + 14);
    if (b && b.month !== a.month) {
      // "28 abril al 4 mayo", "April 28 to May 4".
      const first = before.length ? before[before.length - 1] : after[0];
      const last = before.length ? after[after.length - 1] : days(b.end, b.end + 14)[0];
      const from = first ? day(year, a.month, first) : undefined;
      const to = last ? day(b.month < a.month ? year + 1 : year, b.month, last) : undefined;
      if (from) return { from, ...(to && to > from ? { to } : {}), ...said };
    }
    const own = (before.length ? before.slice(-2) : after).slice(0, 2);
    const from = own.length ? day(year, a.month, own[0]) : undefined;
    if (from) {
      const to = own[1] && own[1] > own[0] ? day(year, a.month, own[1]) : undefined;
      return { from, ...(to ? { to } : {}), ...said };
    }
    return { month: `${year}-${String(a.month).padStart(2, '0')}`, ...said };
  }
  if (NEXT_MONTH.test(text)) return { month: addDays(`${today.slice(0, 7)}-28`, 7).slice(0, 7), yearSaid: true };
  return {};
};

/** Is a month or a day of one named here, in any of the languages? For telling what a message is about. Folded text. */
export const namesATime = (folded: string): boolean => NEXT_MONTH.test(folded) || monthHits(folded).some((h) => !h.everyday || /\d{1,2}\s*(?:de |of |\.)?$/.test(folded.slice(Math.max(0, h.at - 6), h.at)) || /^\.?\s*\d/.test(folded.slice(h.end, h.end + 4)));
