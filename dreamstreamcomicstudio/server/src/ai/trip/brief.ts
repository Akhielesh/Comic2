// What the person asked for, made whole: real places, dates that exist, nights that add up. Everything chosen for
// them is said in `assumed`, in plain words, so a wrong guess is one short sentence to correct.

import { agesInWords, agesOf, OLDEST_CHILD } from '../../../../shared/trip/ages.js';
import { TRIP_CONTEXT_LIMITS } from '../../../../shared/trip/context.js';
import { addDays, daysBetween, endOf, firstWhen, isDay, stopWhen } from '../../../../shared/trip/when.js';
import {
  TRIP_LIMITS, type TripBrief, type TripDiet, type TripGap, type TripMode, type TripPace, type TripPlace, type TripWhen
} from '../../../../shared/trip/types.js';
import { ALLERGY, dietsFrom, foodRules } from '../../lib/travel/diet.js';
import type { TripRunDeps } from './contract.js';
import { datesIn } from './languages.js';
import { mapLink } from './links.js';
import { countryCodeOf, countryName, findPlaces, placeAt, roughly, stateNamed, type FoundPlace } from './place.js';
import { plain } from './read.js';

type Home = NonNullable<TripRunDeps['home']>;
type Args = Record<string, unknown>;

export interface BriefContext {
  /** YYYY-MM-DD where the person is. */
  today: string;
  home?: Home;
  /** The trip being changed: what the arguments leave out comes from here. */
  base?: TripBrief;
  /** Looks places up. Tests pass their own. */
  find?: (texts: string[]) => Promise<FoundPlace[][]>;
}

export type BriefAnswer =
  | { ok: true; brief: TripBrief; when: TripWhen; gaps: TripGap[]; /** The money they think in, when they said. */ homeCurrency?: string }
  /** `down`: the map did not answer, which says nothing about the place. */
  | { ok: false; say: string; down?: true };

// -------------------------------------------------------------- reading ------

const DIETS: readonly TripDiet[] = ['vegetarian', 'vegan', 'eggless', 'pescatarian', 'halal', 'kosher', 'jain', 'gluten-free', 'dairy-free', 'nut-free'];
const MODES: readonly TripMode[] = ['flight', 'train', 'bus', 'shuttle', 'taxi', 'rideshare', 'car', 'ferry'];
const PACES: readonly TripPace[] = ['easy', 'steady', 'full'];

const words = (v: unknown, max = 80): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';
/** Undefined when it was left out; a list, even an empty one, when it was given. */
const wordList = (v: unknown, max = 12): string[] | undefined => {
  if (typeof v === 'string') v = v.split(/[,;\n]/);
  if (!Array.isArray(v)) return undefined;
  const seen = new Set<string>();
  return v.map((x) => words(x)).filter((x) => x && !seen.has(plain(x)) && seen.add(plain(x))).slice(0, max);
};
const known = <T extends string>(v: unknown, all: readonly T[]): T[] | undefined =>
  wordList(v, 20)?.map((x) => x.toLowerCase().replace(/[\s_]+/g, '-') as T).filter((x) => all.includes(x));
const whole = (v: unknown, min: number, max: number): number | undefined => {
  // "5 noches" is five.
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(/^\s*(-?\d+(?:\.\d+)?)(?!\s*[-–\d])/.exec(v)?.[1] ?? NaN) : NaN;
  return Number.isFinite(n) && Math.round(n) >= min ? Math.min(max, Math.round(n)) : undefined;
};
/** The ages of children in whole years, youngest first: 4, "9 years", "18 months". What is no child's age is left out. */
const agesFrom = (v: unknown): number[] => {
  const list = typeof v === 'string' ? v.split(/[,;&]|\band\b/i) : Array.isArray(v) ? v : typeof v === 'number' ? [v] : [];
  return list.slice(0, 40).flatMap((x) => {
    const n = typeof x === 'number' ? x : typeof x === 'string' ? Number(/\d+(?:\.\d+)?/.exec(x)?.[0] ?? NaN) : NaN;
    const years = typeof x === 'string' && /\b(?:months?|mos?)\b/i.test(x) ? n / 12 : n;
    return years >= 0 && years < OLDEST_CHILD + 1 ? [Math.floor(years)] : [];
  }).sort((a, b) => a - b);
};
const money = (v: unknown): string | undefined => {
  const code = words(v, 3).toUpperCase();
  return /^[A-Z]{3}$/.test(code) && MONEY.has(code) ? code : undefined;
};
const MONEY = new Set(Intl.supportedValuesOf('currency'));

const joined = (list: string[]): string => (list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "10 April 2027". */
export const dayWords = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** "April 2027". */
export const monthWords = (month: string): string => dayWords(`${month.slice(0, 7)}-01`).replace(/^\d+ /, '');

// --------------------------------------------------------------- nights ------

/** Nights when they did not say: one place, then each of several. */
const ONE_STOP: Record<TripPace, number> = { easy: 6, steady: 5, full: 4 };
const EACH_STOP: Record<TripPace, number> = { easy: 4, steady: 3, full: 2 };

/** Share nights out by weight. Every stop gets one before any gets two; with too few, the last stops are passed through. */
export const shareNights = (total: number, weights: number[]): number[] => {
  const n = weights.length;
  if (total <= n) return weights.map((_, i) => (i < total ? 1 : 0));
  // Stops that all weigh nothing share alike.
  const own = weights.some((w) => w > 0) ? weights.map((w) => Math.max(0, w) || 0) : weights.map(() => 1);
  const sum = own.reduce((a, b) => a + b, 0);
  const ideal = own.map((w) => 1 + ((total - n) * w) / sum);
  const out = ideal.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  for (const i of ideal.map((v, k) => [v - Math.floor(v), k] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, k]) => k)) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
};

/** How the slider shares another length out over these stops: the board and the next plan must not tell two stories. */
export const sliderShare = (planned: number[], total: number): number[] => {
  const stops = planned.map((nights, i) => ({ key: String(i), name: '', lat: 0, lng: 0, nights }));
  return stops.map((s) => stopWhen({ stops }, s.key, { start: '2027-01-01', nights: total }).nights);
};

const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);
/** How many stops have a night of their own. */
const stopsOf = (nights: number[]): number => nights.filter((n) => n > 0).length;
/** Dates they gave themselves. The range we open round a day or a month is far wider. */
const isNarrow = (b: Pick<TripBrief, 'windowFrom' | 'windowTo'>): boolean => daysBetween(b.windowFrom, b.windowTo) < 120;

/** The nights of every stop. A trip that only gets longer or shorter keeps its proportions, as under the slider; `names` are its towns. */
const shareOut = (asked: (number | undefined)[], total: number | undefined, pace: TripPace, names?: string[]): { nights: number[]; said: string[] } => {
  const had = asked.filter((n): n is number => n !== undefined);
  if (!names || total === undefined || had.length < asked.length || !sum(had) || sum(had) === total) return planNights(asked, total, pace);
  const max = Math.min(total, TRIP_LIMITS.nights);
  const nights = sliderShare(had, max);
  return {
    nights,
    said: [
      ...(total > max ? [`${count(max, 'night')}, the longest trip one board holds`] : []),
      ...(names.length > 1 ? [`${joined(nights.map((n, i) => `${count(n, 'night')} in ${names[i]}`))}, shared out as before`] : [])
    ]
  };
};

/** Nights at each stop, always adding up to the trip. `asked` holds what is known for each stop. */
export const planNights = (asked: (number | undefined)[], total: number | undefined, pace: TripPace): { nights: number[]; said: string[] } => {
  const said: string[] = [];
  const n = asked.length;
  const usual = n === 1 ? ONE_STOP[pace] : EACH_STOP[pace];
  const guessed = asked.filter((a) => a === undefined).length;
  let nights = asked.map((a) => a ?? usual);
  let sum = nights.reduce((a, b) => a + b, 0);
  if (total !== undefined) {
    const max = Math.min(total, TRIP_LIMITS.nights);
    const given = asked.reduce((a: number, b) => a + (b ?? 0), 0);
    if (guessed && max - given >= guessed) {
      // What they said for some stops stands; the rest share what is left.
      const rest = shareNights(max - given, new Array(guessed).fill(1));
      nights = asked.map((a) => a ?? rest.shift()!);
    } else if (sum !== max) {
      nights = shareNights(max, nights);
      if (!guessed) said.push(`The nights at each stop were changed to add up to ${max}`);
    }
    if (total > max) said.push(`${count(max, 'night')}, the longest trip one board holds`);
    if (max < n) said.push(`${count(max, 'night')} for ${n} places, so some are only passed through`);
  } else {
    if (sum > TRIP_LIMITS.nights) {
      nights = shareNights(TRIP_LIMITS.nights, nights);
      said.push(`${TRIP_LIMITS.nights} nights, the longest trip one board holds`);
    } else if (guessed) said.push(n === 1 ? count(usual, 'night') : guessed === n ? `${count(usual, 'night')} in each place` : `${count(usual, 'night')} where you did not say how long`);
  }
  sum = nights.reduce((a, b) => a + b, 0);
  if (sum < 1) nights[0] = 1;
  return { nights, said };
};

// ---------------------------------------------------------------- dates ------

/** A trip that starts sooner than this is rarely still being planned; fares further out are not sold yet. */
const SOONEST = 21;
const FURTHEST = 335;
/** How far the slider reaches either side of dates or a month they named. */
const AROUND = 150;
const LONGEST_WINDOW = 400;

const nextYear = (day: string): string => {
  const next = `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;
  // 29 February has no day of its own most years.
  return day.endsWith('-02-29') ? `${next.slice(0, 7)}-28` : next;
};
const later = (a: string, b: string): string => (a > b ? a : b);
const sooner = (a: string, b: string): string => (a < b ? a : b);

export interface TripDates {
  windowFrom: string;
  windowTo: string;
  start?: string;
  opens?: string;
  said: string[];
}

/** YYYY-MM from "2027-04", "2027-4", or a month as anybody writes it ("April", "mayo", "5月", "अगले महीने"). */
const monthFrom = (v: unknown, today: string): string | undefined => {
  const s = words(v, 40);
  const m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(s);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return `${m[1]}-${m[2].padStart(2, '0')}`;
  const { from, month } = s ? datesIn(s, today) : {};
  return month ?? from?.slice(0, 7);
};

/** Where 3/5 is the 5th of March. */
const MONTH_FIRST = new Set(['US', 'PH', 'FM', 'PW', 'MH']);
/**
 * The dates of the call as YYYY-MM-DD, whatever language or shape they were passed on in: "3 de mayo", "03.05.2027",
 * "del 3 al 10 de mayo". A day without a year is the next one to come, and nobody needs to be told so.
 */
export const plainDates = (args: Args, today: string, country?: string): Args => {
  const out: Args = { ...args };
  const monthFirst = country ? MONTH_FIRST.has(country.toUpperCase()) : undefined;
  const read = (v: unknown) => {
    const got = datesIn(words(v, 80), today, monthFirst);
    const first = got.from ?? got.month;
    // Both ends move together: "28 December to 4 January" stays one week.
    const passed = !!first && !got.yearSaid && first < today.slice(0, first.length);
    const ahead = (d: string | undefined) => (d && passed ? `${Number(d.slice(0, 4)) + 1}${d.slice(4)}` : d);
    const [from, to] = [ahead(got.from), ahead(got.to)];
    return { from: isDay(from) ? from : undefined, to: isDay(to) ? to : undefined, month: ahead(got.month) };
  };
  for (const key of ['start', 'windowFrom', 'windowTo'] as const) {
    const said = words(args[key], 80);
    if (!said || isDay(said)) continue;
    const { from, to, month } = read(said);
    delete out[key];
    if (key === 'windowTo') out.windowTo = to ?? from ?? (month ? addDays(`${addDays(`${month}-28`, 7).slice(0, 7)}-01`, -1) : undefined);
    else if (from) {
      out[key] = from;
      if (to && !words(args.windowTo)) out.windowTo = to;
    } else if (month && key === 'windowFrom') out.windowFrom = `${month}-01`;
    else if (month && !words(args.month)) out.month = month;
    if (out[key] === undefined) delete out[key];
  }
  const month = words(out.month, 80);
  if (month && !/^\d{4}-\d{1,2}$/.test(month)) {
    const { from, to, month: named } = read(month);
    // A day was put where the month goes.
    if (from && !out.start && !out.windowFrom) {
      out.start = from;
      if (to && !out.windowTo) out.windowTo = to;
    }
    if (from || named) out.month = named ?? from!.slice(0, 7);
  }
  return out;
};

const DATE_KEYS = ['start', 'windowFrom', 'windowTo', 'month'] as const;
/** Words that say there is no date yet, which is an answer too. */
const NO_DATE = /\b(?:flexib|flexív|any ?(?:time|day|date|month)|when ?ever|soon|asap|not (?:sure|fixed|decided|known|specified)|un(?:known|decided|specified|sure)|tb[cd]|none|null|undefined|no (?:fixed |exact )?(?:date|idea|preference)|open|egal|cuando sea|n'importe)/i;
const lastDayOf = (month: string): string => addDays(`${addDays(`${month}-28`, 7).slice(0, 7)}-01`, -1);
/**
 * What the dates of a call hold that cannot be planned: a day no calendar has is moved to the last one of its month, and
 * words that are no date at all are handed back. Neither may turn into "no dates given".
 */
const checkDates = (call: Args, today: string, country?: string): { call: Args; said: string[]; unread: string[] } => {
  const out: Args = { ...call };
  const said: string[] = [];
  const unread: string[] = [];
  for (const key of DATE_KEYS) {
    const written = words(call[key], 80);
    if (!written || isDay(written)) continue;
    const got = plainDates({ [key]: written }, today, country);
    const month = monthFrom(got.month, today) ?? (key === 'windowTo' || key === 'windowFrom' ? words(got[key]).slice(0, 7) || undefined : undefined);
    const iso = /^\d{4}-\d{1,2}-(\d{1,2})$/.exec(written);
    const named = Number((iso ?? /(?<!\d)(29|30|31)(?!\d)/.exec(written))?.[1] ?? 0);
    if (key !== 'month' && month && !isDay(got.start) && named > 28 && named <= 31 && named > Number(lastDayOf(month).slice(8))) {
      out[key] = lastDayOf(month);
      said.push(`There is no ${named} ${monthWords(month)}, so this takes ${dayWords(lastDayOf(month))}`);
    } else if (key === 'month' ? !month && !isDay(got.start) : !Object.keys(got).length) {
      delete out[key];
      if (!NO_DATE.test(written)) unread.push(written);
    }
  }
  return { call: out, said, unread };
};

export const planDates = (args: Args, today: string, nights: number, fixedNights: boolean): TripDates => {
  const said: string[] = [];
  const first = addDays(today, SOONEST);
  const last = addDays(today, FURTHEST);
  const dayArg = (v: unknown): string | undefined => (isDay(v) ? v : undefined);
  /** The slider's range round a day: about five months each way, inside the next eleven, and always holding the trip. */
  const around = (day: string) => ({
    windowFrom: later(sooner(first, day), addDays(day, -AROUND)),
    windowTo: sooner(later(last, addDays(day, nights)), addDays(day, AROUND + nights))
  });

  let from = dayArg(args.windowFrom);
  let to = dayArg(args.windowTo);
  if (from && to && to < from) {
    [from, to] = [to, from];
    said.push('The first and last day were the wrong way round, so they were swapped');
  }
  if (to && to <= today) {
    const past = to;
    while (to <= today) {
      to = nextYear(to);
      if (from) from = nextYear(from);
    }
    said.push(`${dayWords(past)} has passed, so this looks at the same time a year on`);
  }
  if (from && from < today) from = today;
  let start = dayArg(args.start);
  if (start && start < today) {
    const past = start;
    while (start < today) start = nextYear(start);
    said.push(`${dayWords(past)} has passed, so this plans ${dayWords(start)}`);
  }
  let month = monthFrom(args.month, today);
  if (month && month < today.slice(0, 7)) {
    const past = month;
    while (month < today.slice(0, 7)) month = `${Number(month.slice(0, 4)) + 1}${month.slice(4)}`;
    if (/\d{4}/.test(String(args.month))) said.push(`${monthWords(past)} has passed, so this plans ${monthWords(month)}`);
  }

  // Their own window, whole or half of it.
  let window: { windowFrom: string; windowTo: string } | null = null;
  if (from || to) {
    const a = from ?? sooner(first, addDays(to!, -nights));
    let b = to ?? sooner(addDays(a, AROUND + nights), later(last, addDays(a, nights)));
    if (daysBetween(a, b) < nights) {
      b = addDays(a, nights);
      if (fixedNights) said.push(`${count(nights, 'night')} did not fit between those days, so the last day is ${dayWords(b)}`);
    }
    if (daysBetween(a, b) > LONGEST_WINDOW) b = addDays(a, LONGEST_WINDOW);
    window = { windowFrom: later(a, today), windowTo: b };
  }
  const holds = (w: { windowFrom: string; windowTo: string }, day: string) => day >= w.windowFrom && addDays(day, nights) <= w.windowTo;

  if (start) return { ...(window && holds(window, start) && daysBetween(window.windowFrom, window.windowTo) > nights ? window : around(start)), start, said };
  if (month) {
    const length = daysBetween(`${month}-01`, addDays(`${month}-28`, 4).slice(0, 7) + '-01');
    const middle = addDays(`${month}-01`, Math.max(0, Math.floor((length - nights) / 2)));
    // A month that has begun: the days left of it, not the ones gone by.
    const opens = later(middle, addDays(today, 1));
    return { ...(window && holds(window, opens) ? window : around(opens)), opens, said };
  }
  if (window) return { ...window, said };
  said.push(`No dates given, so this covers ${dayWords(first)} to ${dayWords(last)}`);
  return { windowFrom: first, windowTo: last, said };
};

// ------------------------------------------------------------- the brief ------

/** Do these words mean this place of the trip? Every part counts: "Portland, Oregon" is not the Portland in Maine. */
const samePlace = (text: string, place: TripPlace): boolean => {
  const [name = '', ...rest] = text.split(',').map((s) => s.trim()).filter(Boolean);
  return plain(name) === plain(place.name) && rest.every((part) => {
    const state = stateNamed(part);
    if (place.region && plain(state ?? part) === plain(place.region)) return true;
    const cc = countryCodeOf(part);
    return cc ? !place.countryCode || cc === place.countryCode : !state && !place.region;
  });
};

const homePlace = (home: Home | undefined): TripPlace | null => {
  if (!home || typeof home.lat !== 'number' || typeof home.lng !== 'number' || !Number.isFinite(home.lat) || !Number.isFinite(home.lng)) return null;
  const cc = home.country && /^[A-Za-z]{2}$/.test(home.country) ? home.country : (countryCodeOf(home.country) ?? undefined);
  // Their browser may know the house they sit in. The trip needs the part of town, and its board is kept.
  const place = placeAt({ key: 'home', name: home.city || home.region || 'Home', lat: roughly(home.lat), lng: roughly(home.lng), ...(cc ? { countryCode: cc } : {}) });
  return home.timezone && !place.tz ? { ...place, tz: home.timezone } : place;
};
const homeText = (home: Home | undefined): string | null => {
  if (!home?.city) return null;
  return [home.city, home.region, countryName(home.country) ?? home.country].filter(Boolean).join(', ');
};

const titleOf = (stops: TripPlace[]): string => {
  const names = stops.map((s) => s.name).filter((n, i, all) => all.indexOf(n) === i);
  if (names.length < 4) return joined(names);
  const [country] = stops.map((s) => s.country);
  return country && stops.every((s) => s.country === country) ? `${names.length} places in ${country}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
};

const quote = (list: string[]): string => joined(list.map((t) => `"${t}"`));
/** The most people of a kind one board plans for: more is a group booking. */
const MOST_PEOPLE = 20;
const MOST_WISHES = TRIP_CONTEXT_LIMITS.list;
/** Passports one board looks up entry rules for (jobs/entry.ts). */
const MOST_PASSPORTS = 2;

/** Their words about food, one remark at a time. */
const notePieces = (note: string | undefined): string[] => (note ?? '').split(/\s*;\s*/).filter(Boolean);
/** What they said about food before and now, each thing once. With too little room an allergy stays and the rest goes. */
const joinNotes = (before: string | undefined, now: string): { note?: string; cut?: string } => {
  const all = [...notePieces(before), ...notePieces(now)];
  const once = all.filter((p, i) => !all.some((o, k) => k !== i && plain(o).includes(plain(p)) && (plain(o) !== plain(p) || k < i)));
  const first = [...once.filter((p) => ALLERGY.test(p)), ...once.filter((p) => !ALLERGY.test(p))];
  const kept: string[] = [];
  let cut = '';
  for (const piece of first) {
    const room = TRIP_CONTEXT_LIMITS.note - kept.join('; ').length - (kept.length ? 2 : 0);
    if (piece.length <= room) kept.push(piece);
    else {
      if (!kept.length) kept.push(piece.slice(0, room).trim());
      cut ||= kept.length === 1 && piece.startsWith(kept[0]) ? piece.slice(room).trim() : piece;
    }
  }
  const note = once.filter((p) => kept.includes(p)).join('; ') || kept.join('; ');
  return { ...(note ? { note } : {}), ...(cut ? { cut } : {}) };
};

/** Do these words name this entry of the trip? "museum" is "the Museum", and part of "Inca museum". */
const names = (dropped: string, entry: string): boolean => {
  const [a, b] = [plain(dropped), plain(entry)];
  return !!a && !!b && (a === b || (a.length > 3 && ` ${b} `.includes(` ${a} `)) || (b.length > 3 && ` ${a} `.includes(` ${b} `)));
};
/** What they say now, then what stood before, without what the newest words speak against. */
const together = (now: string[], before: string[] | undefined, against: string[]): string[] => {
  const seen = new Set<string>();
  return [...now, ...(before ?? []).filter((w) => !against.some((a) => plain(a) === plain(w)))].filter((w) => !seen.has(plain(w)) && seen.add(plain(w)));
};

type Kept = Pick<TripBrief, 'diet' | 'dietNote' | 'mustDo' | 'interests' | 'avoid' | 'prefer' | 'refuse'>;
/** The trip without what they said no longer holds. */
const dropFrom = (base: Kept, dropped: string[]): Kept & { said: string[] } => {
  const said: string[] = [];
  const diets = new Set(dropped.flatMap((d) => [...(known([d], DIETS) ?? []), ...dietsFrom(d)]));
  const modes = new Set(known(dropped, MODES) ?? []);
  const hit = new Set<string>();
  const gone = (entry: string): boolean => {
    const by = dropped.find((d) => names(d, entry));
    if (by) hit.add(by);
    return !!by;
  };
  // A remark goes when all it says was dropped: "no eggs" with eggless. One that holds another rule too ("peanut
  // allergy, no eggs") stays whole: a rule is kept too long rather than lost.
  const offMenu = new Set(dropped.flatMap((d) => plain(d).split(' ')));
  const spoken = (piece: string): boolean => {
    const same = dropped.find((d) => plain(d) === plain(piece) && d.trim().length > 1);
    const { rules, open } = foodRules({ diet: [], dietNote: piece });
    const all = !!rules.length || open.some((o) => o.foods) ? rules.every((r) => diets.has(r)) && open.every((o) => !!o.foods && plain(o.foods).split(' ').every((w) => offMenu.has(w))) : false;
    if (all) dropped.filter((d) => names(d, piece)).forEach((d) => hit.add(d));
    if (same) hit.add(same);
    return !!same || all;
  };
  const pieces = notePieces(base.dietNote);
  const left = pieces.filter((p) => !spoken(p));
  const held = left.filter((p) => foodRules({ diet: [], dietNote: p }).rules.some((r) => diets.has(r)));
  for (const p of held) for (const r of foodRules({ diet: [], dietNote: p }).rules) diets.delete(r);
  if (held.length) said.push(`Still keeping to ${quote(held)}, because it holds another food rule too. Say every food rule again to change it`);
  const out = {
    diet: base.diet.filter((d) => !diets.has(d)),
    ...(left.length ? { dietNote: left.join('; ') } : {}),
    mustDo: base.mustDo.filter((w) => !gone(w)),
    interests: base.interests.filter((w) => !gone(w)),
    avoid: base.avoid.filter((w) => !gone(w)),
    prefer: base.prefer?.filter((m) => !modes.has(m)),
    refuse: base.refuse?.filter((m) => !modes.has(m))
  };
  const food = [...base.diet.filter((d) => diets.has(d)), ...pieces.filter((p) => !left.includes(p)).map((p) => `"${p}"`)];
  if (food.length) said.push(`No longer keeping to ${joined(food)}, as you said`);
  const nothing = dropped.filter((d) => !hit.has(d) && !(known([d], DIETS) ?? []).length && !dietsFrom(d).length && !(known([d], MODES) ?? []).length);
  if (nothing.length) said.push(`${quote(nothing)} was not part of the trip, so nothing was taken off for it`);
  return { ...out, said };
};

const OFFLINE = 'The map service did not answer, so no place could be looked up and nothing was planned. Say so in one sentence and offer to try again. Do not plan from memory.';

export const readBrief = async (call: Args, ctx: BriefContext): Promise<BriefAnswer> => {
  const { today, home, base } = ctx;
  const checked = checkDates(call, today, home?.country);
  if (checked.unread.length) {
    return { ok: false, say: `Nothing was planned yet: ${quote(checked.unread)} is not a date that can be looked up. Today is ${today}. Work out the day they mean and call plan_trip again with it as YYYY-MM-DD, or with the month as YYYY-MM. If it could mean two days, ask them. If they have no dates, leave it out.` };
  }
  const args = plainDates(checked.call, today, home?.country);
  const find = ctx.find ?? findPlaces;
  const assumed: string[] = [...checked.said];
  const gaps: TripGap[] = [];

  // Kept as written, repeats included: "Lima, Cusco, Lima" is a real way round.
  const written = (Array.isArray(args.stops) ? args.stops : typeof args.stops === 'string' ? args.stops.split(/[;\n]/) : []).map((s) => words(s, 120)).slice(0, 20);
  const anyStop = written.some((s) => plain(s));
  if (!anyStop && !base?.stops.length) return { ok: false, say: 'Nothing was planned: no destination was given. Ask where they want to go.' };
  const pace = known(args.pace === undefined ? undefined : [args.pace], PACES)?.[0] ?? base?.pace ?? 'steady';

  // Places. The ones already on the trip being changed are not looked up again.
  const fromText = words(args.from);
  const homeAt = homePlace(home);
  const originText = fromText && !(base?.origin && samePlace(fromText, base.origin)) ? fromText : !fromText && !base?.origin && !homeAt ? homeText(home) : null;
  const taken = new Set<TripPlace>();
  const slots: { text: string; places: (TripPlace & { nights?: number })[]; missing: FoundPlace[] }[] = anyStop
    ? written.map((text) => {
        // A town they pass twice keeps the nights of each time.
        const same = base?.stops.filter((s) => samePlace(text, s)) ?? [];
        const old = same.find((s) => !taken.has(s)) ?? same[0];
        if (old) taken.add(old);
        return { text, places: old ? [old] : [], missing: [] };
      })
    : [{ text: '', places: base!.stops, missing: [] }];
  const open = slots.filter((s) => !s.places.length && plain(s.text));
  const answers = await find([...open.map((s) => s.text), ...(originText ? [originText] : [])]);
  open.forEach((slot, i) => {
    slot.places = answers[i].flatMap((f) => (f.place ? [f.place] : []));
    slot.missing = answers[i].filter((f) => !f.place);
  });
  for (const f of answers.flat()) {
    if (f.place && f.unsure) assumed.push(`${f.place.name} is taken as the one in ${f.unsure}. The map could not check the rest of "${f.text}" just now`);
    if (!f.place || !f.namesakes) continue;
    assumed.push(`${f.place.name} is taken as the one in ${f.namesakes.here}. There is also one in ${f.namesakes.others.join(' and one in ')}`);
  }
  const missing = slots.flatMap((s) => s.missing);
  const placed = slots.flatMap((s) => s.places);
  if (!placed.length) {
    if (missing.some((m) => m.why === 'offline')) return { ok: false, say: OFFLINE, down: true };
    const wide = missing.filter((m) => m.why === 'wide').map((m) => m.text);
    if (wide.length) {
      return { ok: false, say: `${quote(wide)} ${wide.length === 1 ? 'is' : 'are'} too large to plan as one place. Choose two to four towns there that fit their wishes best and call plan_trip again with each town as its own stop. Do not ask them first.` };
    }
    return { ok: false, say: `The map does not know ${quote(missing.map((m) => m.text))}. If you know the usual spelling, call plan_trip again with "town, country"; otherwise ask which place they mean.` };
  }
  for (const m of missing) {
    const text = m.why === 'wide' ? `${m.text} is a whole region, so it is not planned. Name a town there to add it.` : m.why === 'offline' ? `${m.text} could not be looked up just now, so it is left out.` : `${m.text} was not found on the map, so it is left out.`;
    gaps.push({ key: `gap-place-${gaps.length + 1}`, section: 'days', text, links: [mapLink(m.text)] });
    assumed.push(text.replace(/\.$/, ''));
  }

  // Nights: what they said now, then what the trip had, then the usual for their pace.
  const perStop = Array.isArray(args.nightsPerStop) ? args.nightsPerStop.map((n) => whole(n, 0, TRIP_LIMITS.nights)) : [];
  const total = whole(args.nights, 1, 400);
  const nightsSaid = total !== undefined || perStop.some((n) => n !== undefined);
  let list = slots.flatMap((slot, i) => {
    const asked = anyStop ? perStop[i] : undefined;
    const shared = asked === undefined ? undefined : shareNights(asked, slot.places.map(() => 1));
    // Without a word about nights, a stop keeps the ones it had.
    return slot.places.map((place, k) => ({ place, nights: shared?.[k] ?? (!anyStop ? perStop[k] : undefined) ?? (total === undefined || !perStop.length ? place.nights : undefined) }));
  });
  // The same place twice in a row is one stay.
  list = list.reduce<typeof list>((all, s) => {
    const before = all[all.length - 1];
    if (!before || s.place.name !== before.place.name || s.place.countryCode !== before.place.countryCode) return [...all, s];
    const nights = before.nights === undefined && s.nights === undefined ? undefined : (before.nights ?? 0) + (s.nights ?? 0);
    return [...all.slice(0, -1), { ...before, nights }];
  }, []);
  if (list.length > TRIP_LIMITS.stops) {
    const names = [...new Set(list.slice(TRIP_LIMITS.stops).map((s) => s.place.name))];
    assumed.push(`One board holds ${TRIP_LIMITS.stops} places, so ${joined(names)} ${names.length === 1 ? 'is' : 'are'} not on it. Ask for ${names.length === 1 ? 'it' : 'them'} as a second trip`);
    list = list.slice(0, TRIP_LIMITS.stops);
  }
  if (anyStop && base) {
    const gone = [...new Set(base.stops.filter((s) => !list.some((x) => x.place.name === s.name && x.place.countryCode === s.countryCode)).map((s) => s.name))];
    if (gone.length) assumed.push(`${joined(gone)} ${gone.length === 1 ? 'is' : 'are'} no longer on this trip`);
  }

  // Dates they named now, and what those leave of the nights: a last day they gave is a promise to somebody.
  const start = isDay(args.start) ? args.start : undefined;
  const ends = [args.windowFrom, args.windowTo].map((d) => (isDay(d) ? d : undefined));
  const [from, until] = ends[0] && ends[1] && ends[1] < ends[0] ? [ends[1], ends[0]] : ends;
  const datesSaid = ['start', 'month', 'windowFrom', 'windowTo'].some((k) => words(args[k]));
  const each = list.map((s) => s.nights);
  const share = (n: number | undefined) => shareOut(each, n, pace, base && !perStop.length ? list.map((s) => s.place.name) : undefined);
  const span = start && until && until > start ? daysBetween(start, until) : !base && from && until && daysBetween(from, until) > 0 && daysBetween(from, until) <= 7 ? daysBetween(from, until) : undefined;
  let split = share(total ?? (span && (each.every((n) => n === undefined) || (base && start && !nightsSaid)) ? span : undefined));
  let nights = sum(split.nights);
  const shorten = (room: number, last: string) => {
    const given = nightsSaid ? sum(each.map((n) => n ?? 0)) : 0;
    if (total !== undefined || room < 1 || room - given < (nightsSaid ? each.filter((n) => n === undefined).length || Infinity : 0)) return;
    split = share(room);
    nights = sum(split.nights);
    split.said = [...split.said, `${count(nights, 'night')}, so that you are back by ${dayWords(last)}`];
  };

  let dated: Args = args;
  let opens: string | undefined;
  if (base && base.windowTo > today && !start && !words(args.month) && (from || until) && (!until || until > today)) {
    // One end of the dates moved ("home by 9 May"): the day the trip stands on is kept while it fits, and never moves in silence.
    const stands = firstWhen(base).start;
    let day = from && stands < from ? from : stands;
    if (until && addDays(day, nights) > until) {
      const room = daysBetween(day, until);
      if (base.start === day && !nightsSaid && room >= stopsOf(split.nights) && room * 2 >= nights) shorten(room, until);
      else {
        day = later(addDays(until, -nights), from ?? addDays(today, 1));
        if (addDays(day, nights) > until) shorten(daysBetween(day, until), until);
      }
    }
    if (base.start && day !== base.start) assumed.push(`The trip starts on ${dayWords(day)} and no longer on ${dayWords(base.start)}`);
    dated = { windowFrom: from ?? later(sooner(base.windowFrom, day), today), windowTo: until ?? later(base.windowTo, addDays(day, nights)), ...(base.start ? { start: day } : {}) };
    opens = day;
  } else if (datesSaid || !base) {
    const first = start ?? from;
    // A last day that has passed is moved on with its first one (planDates), so only the days between them count.
    const room = !until || until === first ? undefined : until <= today ? first && Math.abs(daysBetween(first, until)) : daysBetween(first && first >= today ? first : today, until);
    if (until && room && nights > room) shorten(room, until);
    // Their own narrow window still holds a day they pick inside it.
    if (base && start && !from && !until && isNarrow(base) && base.windowTo > today) dated = { ...args, windowFrom: base.windowFrom, windowTo: base.windowTo };
  } else {
    // Not a word about dates: the ones the trip had, a trip that has begun included. One that is over is planned a year on.
    const over = base.start ? endOf({ start: base.start, nights: base.nights }) < today : base.windowTo <= today;
    dated = over && base.start ? { start: base.start } : { windowFrom: base.windowFrom, windowTo: base.windowTo, ...(base.start ? { start: base.start } : {}) };
    opens = base.opens;
    if (base.start && !over && addDays(base.start, nights) > endOf({ start: base.start, nights: base.nights })) {
      assumed.push(`${count(nights, 'night')} now, so the trip ends on ${dayWords(addDays(base.start, nights))}${isNarrow(base) && addDays(base.start, nights) > base.windowTo ? `, after ${dayWords(base.windowTo)}, the last day you gave` : ''}`);
    }
  }
  assumed.push(...split.said);
  const keys = new Set(['home']);
  const stops: TripPlace[] = list.map(({ place }, i) => {
    let { key } = place;
    for (let n = 2; keys.has(key); n += 1) key = `${place.key}-${n}`;
    keys.add(key);
    return { ...place, key, nights: split.nights[i] };
  });

  const begun = !datesSaid && base?.start && base.start < today && dated.windowFrom ? base.start : undefined;
  const dates: TripDates = begun
    ? { windowFrom: begun, windowTo: later(base!.windowTo, addDays(begun, nights)), start: begun, said: [] }
    : planDates(dated, today, nights, nightsSaid);
  if (opens && !dates.start && opens >= dates.windowFrom && addDays(opens, nights) <= dates.windowTo) dates.opens = opens;
  assumed.push(...dates.said);

  // Where they start.
  const homeCurrency = money(args.homeCurrency);
  let origin: TripPlace | undefined;
  if (originText) {
    const found = answers[answers.length - 1]?.[0];
    if (found?.place) {
      origin = found.place;
      if (!fromText) assumed.push(`Leaving from ${found.place.name}, where you are now`);
    } else if (homeAt && countryCodeOf(originText) && countryCodeOf(originText) === homeAt.countryCode) {
      origin = homeAt;
      assumed.push(`Leaving from ${homeAt.name}, where you are now`);
    } else if (fromText) {
      assumed.push(found?.why === 'wide' ? `${fromText} is a whole region, so the journey from there is left out. Name the town you leave from` : `${fromText} was not found on the map, so the journey from there is left out`);
    }
  } else if (base?.origin) origin = base.origin;
  else if (homeAt) {
    origin = homeAt;
    assumed.push(homeAt.name === 'Home' ? 'Leaving from where you are now' : `Leaving from ${homeAt.name}, where you are now`);
  }
  if (!origin && !fromText) assumed.push('No starting place known, so the journey there is left out');
  // The money they think in is the money of the place they start from, unless they said otherwise.
  if (origin) origin = { ...origin, key: 'home', ...(homeCurrency ? { currency: homeCurrency } : {}) };
  if (origin) delete origin.nights;

  // Who, and what they like.
  const adults = whole(args.adults, 1, MOST_PEOPLE) ?? base?.adults;
  if (adults === undefined) assumed.push('One adult');
  const agesNow = agesFrom(args.childAges).slice(0, MOST_PEOPLE);
  // "They are 4 and 9" says how many there are as well.
  const children = Math.max(whole(args.children, 0, MOST_PEOPLE) ?? base?.children ?? 0, agesNow.length);
  // Ages count only with one for every child, and only for the children they were given for.
  const childAges = agesNow.length ? agesNow : base?.childAges;
  const ages = agesOf({ children, childAges });
  if (agesNow.length && !ages) assumed.push(`You gave ${agesNow.length === 1 ? 'one age' : `${agesNow.length} ages`} (${agesInWords(agesNow)}) for ${children} children, so the prices are asked without ages`);
  for (const [v, one, many] of [[args.adults, 'adult', 'adults'], [args.children, 'child', 'children']] as const) {
    const n = whole(v, 1, 100_000);
    if (n && n > MOST_PEOPLE) assumed.push(`One board plans for up to ${MOST_PEOPLE} ${many}, so the prices are for ${MOST_PEOPLE} and not for ${n} ${n === 1 ? one : many}. Ask hotels and airlines for a group price`);
  }
  const passportsNow = wordList(args.passports, 4) ?? [];
  const papers = passportsNow.map((p) => countryCodeOf(p) ?? (/^[A-Za-z]{2}$/.test(p) && countryName(p) ? p.toUpperCase() : null));
  const unknownPapers = passportsNow.filter((_, i) => !papers[i]);
  if (unknownPapers.length) assumed.push(`No entry rules were looked up for ${quote(unknownPapers)}: name the country that gave the passport`);
  const passports = papers.some(Boolean) ? [...new Set(papers.filter((c): c is string => !!c))] : base?.passports;
  if (passports && passports.length > MOST_PASSPORTS) assumed.push(`Entry rules are looked up for ${MOST_PASSPORTS} passports: ${joined(passports.slice(0, MOST_PASSPORTS).map((c) => countryName(c) ?? c))}. Ask for the others next`);
  if (args.pace === undefined && !base) assumed.push('A steady pace');
  // A change adds to what the trip had. Only `drop` takes something off, and a food rule never goes without a word.
  const off = base ? dropFrom(base, wordList(args.drop, 12) ?? []) : null;
  if (off) assumed.push(...off.said);
  const refuseNow = known(args.refuse, MODES) ?? [];
  const preferNow = known(args.prefer, MODES);
  const refuse = [...new Set([...refuseNow, ...(off?.refuse ?? []).filter((m) => !preferNow?.includes(m))])];
  const prefer = (preferNow ?? off?.prefer ?? []).filter((m) => !refuse.includes(m));

  const dietNow = known(args.diet, DIETS) ?? [];
  const noteNow = words(args.dietNote, 1_000);
  const diet = [...new Set([...(off?.diet ?? []), ...dietNow])];
  const { note: dietNote, cut } = joinNotes(off?.dietNote, noteNow);
  if (cut) assumed.push(`There was no room for all their words about food: "${cut.slice(0, 80)}" was left out. Say it again if it matters`);
  if (off && (dietNow.length || noteNow)) {
    const still = [...off.diet.filter((d) => !dietNow.includes(d)), ...notePieces(off.dietNote).filter((p) => !plain(noteNow).includes(plain(p))).map((p) => `"${p}"`)];
    if (still.length) assumed.push(`Still keeping to ${joined(still)} from before`);
  }

  // Wishes: what they say now stands before what they said earlier, and wins over it.
  const avoidNow = wordList(args.avoid) ?? [];
  const wishNow = { mustDo: wordList(args.mustDo) ?? [], interests: wordList(args.interests) ?? [] };
  const lists = {
    mustDo: together(wishNow.mustDo, off?.mustDo, avoidNow),
    interests: together(wishNow.interests, off?.interests, avoidNow),
    avoid: together(avoidNow, off?.avoid, [...wishNow.mustDo, ...wishNow.interests])
  };
  const over = Object.values(lists).flatMap((l) => l.slice(MOST_WISHES));
  if (over.length) assumed.push(`One trip keeps ${MOST_WISHES} wishes of a kind, so ${quote(over.slice(0, 4))} ${over.length === 1 ? 'was' : 'were'} left out`);

  let budget = base?.budget;
  const asked = args.budget as { amount?: unknown; currency?: unknown; per?: unknown } | undefined;
  const amount = asked && typeof asked === 'object' ? Number(typeof asked.amount === 'string' ? asked.amount.replace(/[,\s]/g, '') : asked.amount) : NaN;
  if (Number.isFinite(amount) && amount > 0) {
    const currency = money(asked!.currency) ?? homeCurrency ?? base?.budget?.currency ?? origin?.currency ?? stops[0].currency ?? 'USD';
    const per = asked!.per === 'person' || asked!.per === 'group' ? asked!.per : 'group';
    if (!money(asked!.currency)) assumed.push(`The budget is in ${currency}`);
    if (asked!.per !== per && (adults ?? 1) + children > 1) assumed.push('The budget is for everyone together');
    budget = { amount, currency, per };
  }

  const brief: TripBrief = {
    title: titleOf(stops),
    ...(origin ? { origin } : {}),
    stops,
    windowFrom: dates.windowFrom,
    windowTo: dates.windowTo,
    nights,
    ...(dates.start ? { start: dates.start } : dates.opens ? { opens: dates.opens } : {}),
    adults: adults ?? 1,
    ...(children ? { children } : {}),
    ...(ages ? { childAges: ages } : {}),
    ...(passports?.length ? { passports: passports.slice(0, MOST_PASSPORTS) } : {}),
    ...(budget ? { budget } : {}),
    diet,
    ...(dietNote ? { dietNote } : {}),
    pace,
    interests: lists.interests.slice(0, MOST_WISHES),
    mustDo: lists.mustDo.slice(0, MOST_WISHES),
    avoid: lists.avoid.slice(0, MOST_WISHES),
    ...(prefer.length ? { prefer } : {}),
    ...(refuse.length ? { refuse } : {}),
    assumed: [...new Set(assumed)]
  };
  const when = firstWhen(brief);
  // Nights they asked for win over the last day they gave, and that is said.
  if (until && until > today && endOf(when) > until && !dates.said.some((t) => t.includes('did not fit'))) {
    brief.assumed.push(`${count(nights, 'night')} from ${dayWords(when.start)} end on ${dayWords(endOf(when))}, after ${dayWords(until)}, the last day you gave`);
  }
  return { ok: true, brief, when, gaps, ...(homeCurrency ? { homeCurrency } : {}) };
};
