// A researched trip as the person keeps it: the newest research, the dates they chose and their own marks on it.
//
// The research is replaced whole when the trip is planned again, and its keys are given out anew: `stay-1` may be another
// hotel tomorrow. So a mark remembers WHAT it was put on (a stay in Lisbon by this name, a flight by its number), and finds
// it again in the new research. What cannot be found again is kept and said, never moved onto something else.
//
// Pure: the tile, the brief, the merge tests and the store all read the same trip here.
import { addDays, bedWhen, clampWhen, endOf, firstWhen, plannedDays, stopWhen, tooShortFor, tripView, type TripView } from '../../trip/when.js';
import type { TripBoardData, TripBrief, TripOption, TripPlace, TripWhen } from '../../trip/types.js';
import { TRIP_LIMITS } from '../../trip/types.js';
import { soldWith } from '../../trip/way.js';
import { wholeTrip } from '../../trip/whole.js';
import { daysBetween, isDay, shortDay } from './dates.js';
import { money } from './money.js';
import { TRIP_CHOICE, type TripBoardSaved, type TripMark, type TripMarkNote } from './types.js';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

// ------------------------------------------------------------ the research ------

const read = new WeakMap<object, TripBoardData | null>();

/** A saved or received board that can be drawn, with every list there, at every depth. Null when it is from a version this one cannot read. */
export const readTripBoard = (raw: unknown): TripBoardData | null => {
  if (!isRec(raw)) return null;
  const known = read.get(raw);
  if (known !== undefined) return known;
  const b = raw.brief as Partial<TripBrief> | undefined;
  const ok =
    raw.v === 1 && typeof raw.tripId === 'string' && !!raw.tripId && typeof raw.runId === 'string' && !!raw.runId && typeof raw.asOf === 'string' &&
    isRec(b) && typeof b.title === 'string' && Array.isArray(b.stops) && isDay(b.windowFrom) && isDay(b.windowTo) && typeof b.nights === 'number' && Number.isFinite(b.nights);
  const board = ok ? wholeTrip(raw) : null;
  read.set(raw, board);
  return board;
};

/** The newest research. Two devices that each planned the trip again hold both runs until one of them saves. */
export const researchOf = (d: Pick<TripBoardSaved, 'research'>): TripBoardData | null =>
  [...d.research].sort((a, b) => b.asOf.localeCompare(a.asOf)).map((r) => readTripBoard(r.payload)).find((b) => !!b) ?? null;

/** Every helper is done with it, so it can be kept. */
export const isFinished = (b: Pick<TripBoardData, 'status'>): boolean => !b.status.some((s) => s.state === 'waiting' || s.state === 'working');

// --------------------------------------------------------------- the dates ------

const same = (a: TripWhen, b: TripWhen) => a.start === b.start && a.nights === b.nights;
/** The dates can be had inside what was researched. */
export const fitsWindow = (brief: TripBrief, when: TripWhen): boolean => same(clampWhen(brief, when), when);

export interface TripDates {
  when: TripWhen;
  /** `you`: the slider was moved. `asked`: the dates in their question. `open`: nobody has said, the board only opens there. */
  from: 'you' | 'asked' | 'open';
}
export const datesOf = (d: Pick<TripBoardSaved, 'choices'>, brief: TripBrief): TripDates => {
  const own = d.choices.find((c) => c.id === TRIP_CHOICE);
  const when = own && { start: own.start, nights: own.nights };
  if (when && fitsWindow(brief, when)) return { when, from: 'you' };
  return { when: firstWhen(brief), from: brief.start ? 'asked' : 'open' };
};

// ---------------------------------------------------------- what is marked ------

export type TripItemKind = 'stay' | 'food' | 'sight' | 'option' | 'day' | 'plan' | 'leg' | 'event' | 'note' | 'gap' | 'other';
export interface TripItem {
  key: string;
  what: string;
  /** The same without the flight numbers and the place among its namesakes: what kind of thing it is, where, and its name. */
  about: string;
  /** How marks were written before a flight was known by its number. */
  old?: string;
  kind: TripItemKind;
  title: string;
  /** Only one of these can be picked at a time. */
  oneOf?: string;
}

const plain = (s: string): string => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 80);
const index = new WeakMap<TripBoardData, Map<string, TripItem>>();

/** Everything on the board a person can mark, by key. */
export const tripItems = (b: TripBoardData): Map<string, TripItem> => {
  const known = index.get(b);
  if (known) return known;
  const out = new Map<string, TripItem>();
  const seen = new Map<string, number>();
  const placeName = (key: string | undefined) => plain(b.brief.stops.find((s) => s.key === key)?.name ?? key ?? '');
  /** The first of its name goes by the name alone, the next one by its place behind it. */
  const count = (base: string): string => {
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}#${n}`;
  };
  const put = (key: string, kind: TripItemKind, title: string, names: (string | number | undefined)[], oneOf?: string, numbers = '') => {
    if (typeof key !== 'string' || !key || out.has(key)) return;
    const about = [kind, ...names.map((x) => plain(String(x ?? '')))].join(':');
    const old = count(about);
    out.set(key, { key, kind, title: title || key, about, what: numbers ? count(`${about}:${numbers}`) : old, ...(numbers ? { old } : {}), ...(oneOf ? { oneOf } : {}) });
  };
  /** An airline flies more than once a day, and one flight out may be sold with two ways home. Its numbers say which one this is. */
  const flownBy = (o: TripOption): string => (o.flights ?? []).map(plain).filter(Boolean).join(' ');
  const homes = b.legs.filter((l) => l.kind !== 'local' && l.to === b.brief.origin?.key).flatMap((l) => l.options);
  const numbersOf = (o: TripOption, options: readonly TripOption[]): string => {
    const own = flownBy(o);
    if (!own || !options.some((x) => x !== o && x.departs === o.departs && flownBy(x) === own)) return own;
    const back = homes.filter((h) => soldWith(h, b).includes(o)).map(flownBy).filter(Boolean).sort();
    return back.length ? `${own} home ${back.join(' or ')}` : own;
  };
  for (const s of b.stays) put(s.key, 'stay', s.name, [placeName(s.placeKey), s.name], `stay:${placeName(s.placeKey)}`);
  for (const f of b.food) put(f.key, 'food', f.name, [placeName(f.placeKey), f.name]);
  for (const s of b.sights) put(s.key, 'sight', s.name, [placeName(s.placeKey), s.name]);
  for (const l of b.legs) {
    put(l.key, 'leg', `${l.fromName} to ${l.toName}`, [l.fromName, l.toName]);
    // Getting around a city is done in several ways; a journey is made in one.
    for (const o of l.options) put(o.key, 'option', o.name, [l.fromName, l.toName, o.mode, o.name], l.kind === 'local' ? undefined : `leg:${plain(l.fromName)}:${plain(l.toName)}`, numbersOf(o, l.options));
  }
  for (const d of b.days) {
    put(d.key, 'day', `Day ${d.n}`, [d.n]);
    for (const i of d.items) put(i.key, 'plan', i.title, [d.n, i.title]);
  }
  for (const e of b.events) put(e.key, 'event', e.name, [e.name]);
  for (const n of b.notes) put(n.key, 'note', n.text, [n.topic, n.text]);
  for (const g of b.gaps) put(g.key, 'gap', g.text, [g.section, g.text]);
  index.set(b, out);
  return out;
};
/** What they picked, by name and each name once. One airline flies them out and home: then each of the two says which way it is, and a name two towns share says its town. */
export const pickedNames = (b: TripBoardData, picked: ReadonlySet<string>): string[] => {
  const all = tripItems(b);
  const items = [...picked].flatMap((key) => all.get(key) ?? []);
  const { origin, stops } = b.brief;
  const town = (key: string | undefined): string | undefined => stops.find((s) => s.key === key)?.name;
  return [...new Set(items.map((i) => {
    if (items.filter((x) => x.title === i.title).length < 2) return i.title;
    const leg = i.kind === 'option' ? b.legs.find((l) => l.options.some((o) => o.key === i.key)) : undefined;
    if (leg?.kind === 'local') return `${i.title} in ${town(leg.to) ?? town(leg.from) ?? leg.toName}`;
    if (leg) return leg.from === origin?.key ? `${i.title} out` : leg.to === origin?.key ? `${i.title} home` : `${i.title} to ${town(leg.to) ?? leg.toName}`;
    const where = town([...b.stays, ...b.food, ...b.sights].find((x) => x.key === i.key)?.placeKey);
    return where ? `${i.title} in ${where}` : i.title;
  }))];
};
const itemOf = (b: TripBoardData, key: string): TripItem => tripItems(b).get(key) ?? { key, kind: 'other', about: `other:${key}`, what: `other:${key}`, title: key };

export interface TripMarks {
  picked: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
  notes: Readonly<Record<string, string>>;
  /** Marks on things the newest research does not have. */
  lost: { picks: TripMark[]; notes: TripMarkNote[] };
}
/** What a flight goes by without the way home it is sold with. */
const noHome = (what: string): string => what.replace(/ home [^:#]*(?=#|$)/, '');
/**
 * Which thing on this board a mark is on. Its own key comes first, as long as the same thing still has it: an airline
 * with one flight more has its rows at other places in the list, and the mark would move on to another flight.
 */
const finder = (b: TripBoardData): ((m: TripMark) => string | undefined) => {
  const items = tripItems(b);
  const all = [...items.values()];
  const by = (of: (i: TripItem) => string | undefined): Map<string, string> => {
    const out = new Map<string, string>();
    for (const i of all) {
      const what = of(i);
      if (what && !out.has(what)) out.set(what, i.key);
    }
    return out;
  };
  const [byWhat, byOld, byFlight] = [by((i) => i.what), by((i) => i.old), by((i) => i.old && noHome(i.what))];
  return (m) => {
    // Something marked by a key this list does not know (a section of a later version) can only be found by that key.
    if (m.what?.startsWith('other:')) return byWhat.get(m.what) ?? m.key;
    const own = items.get(m.key);
    const still = !!own && !!m.what && (own.what === m.what || (!!own.old && noHome(own.what) === noHome(m.what)) || own.about === m.what.replace(/#\d+$/, '') || (!own.old && m.what.startsWith(`${own.about}:`)));
    return still ? own.key : byWhat.get(m.what) ?? byOld.get(m.what) ?? byFlight.get(noHome(m.what ?? ''));
  };
};
/** The person's marks, on the keys this research uses. */
export const findMarks = (d: Pick<TripBoardSaved, 'picks' | 'hidden' | 'notes'>, b: TripBoardData): TripMarks => {
  const keyFor = finder(b);
  const keys = (list: TripMark[]) => new Set(list.map(keyFor).filter((k): k is string => !!k));
  const notes: Record<string, string> = {};
  for (const n of d.notes) {
    const key = keyFor(n);
    if (key) notes[key] = n.text;
  }
  return { picked: keys(d.picks), hidden: keys(d.hidden), notes, lost: { picks: d.picks.filter((m) => !keyFor(m)), notes: d.notes.filter((m) => !keyFor(m)) } };
};

/**
 * A saved trip as its page draws it: on its own dates, with its picks in the total and the day they land by the flight
 * they picked. The tile, the headline and the costs in the person's own trip read it here, so they all say one sum.
 */
export const savedView = (d: TripBoardSaved, b: TripBoardData): { view: TripView; from: TripDates['from']; marks: TripMarks } => {
  const { when, from } = datesOf(d, b.brief);
  const marks = findMarks(d, b);
  return { view: tripView(b, when, marks.picked, marks.hidden), from, marks };
};

const markRow = (list: 'pick' | 'hide' | 'note', i: TripItem): TripMark => ({ id: `${list}|${i.what}`, key: i.key, what: i.what, title: i.title.slice(0, 120) });
/** The marks as this board names their things now, so two of them never go by one name. A mark on something that is gone stays as it was. */
const renew = <T extends TripMark>(list: 'pick' | 'hide' | 'note', marks: T[], b: TripBoardData): T[] => {
  const keyFor = finder(b);
  const done = new Set<string>();
  return marks.flatMap((m): T[] => {
    const item = tripItems(b).get(keyFor(m) ?? '');
    const row = item && (item.what !== m.what || item.key !== m.key) ? { ...m, ...markRow(list, item) } : m;
    if (done.has(row.id)) return [];
    done.add(row.id);
    return [row];
  });
};
const short = (title: string) => (title.length > 48 ? `${title.slice(0, 47).trimEnd()}\u2026` : title);
type Change = { data: TripBoardSaved; label: string };

/** The marks but the one on this thing. The others stay the rows they were. */
const without = (marks: TripMark[], b: TripBoardData, item: TripItem): TripMark[] => {
  const keyFor = finder(b);
  return marks.filter((m) => m.what !== item.what && keyFor(m) !== item.key);
};
/** Pick it, or let it go when it was picked. One way per journey and one bed per stop: a new pick takes the old one's place. */
export const togglePick = (d: TripBoardSaved, b: TripBoardData, key: string): Change => {
  const item = itemOf(b, key);
  const picks = renew('pick', d.picks, b);
  if (picks.some((m) => m.what === item.what)) return { data: { ...d, picks: picks.filter((m) => m.what !== item.what) }, label: `Took back your pick: ${short(item.title)}` };
  const rivals = new Set(item.oneOf ? [...tripItems(b).values()].filter((i) => i.oneOf === item.oneOf).map((i) => i.what) : []);
  return {
    data: { ...d, picks: [...picks.filter((m) => !rivals.has(m.what)), markRow('pick', item)], hidden: without(d.hidden, b, item) },
    label: `Picked ${short(item.title)}`
  };
};
/** Put it away, or bring it back. */
export const toggleHidden = (d: TripBoardSaved, b: TripBoardData, key: string): Change => {
  const item = itemOf(b, key);
  const hidden = renew('hide', d.hidden, b);
  if (hidden.some((m) => m.what === item.what)) return { data: { ...d, hidden: hidden.filter((m) => m.what !== item.what) }, label: `Brought back ${short(item.title)}` };
  return { data: { ...d, hidden: [...hidden, markRow('hide', item)], picks: without(d.picks, b, item) }, label: `Put away ${short(item.title)}` };
};
export const writeTripNote = (d: TripBoardSaved, b: TripBoardData, key: string, text: string): Change => {
  const item = itemOf(b, key);
  const words = text.trim().slice(0, 1000);
  const notes = renew('note', d.notes, b);
  const rest = notes.filter((m) => m.what !== item.what);
  if (!words) return { data: { ...d, notes: rest }, label: `Removed your note on ${short(item.title)}` };
  const row: TripMarkNote = { ...markRow('note', item), text: words };
  const at = notes.findIndex((m) => m.what === item.what);
  return { data: { ...d, notes: at < 0 ? [...notes, row] : notes.map((m, i) => (i === at ? row : m)) }, label: `${at < 0 ? 'Wrote a note on' : 'Changed your note on'} ${short(item.title)}` };
};

/** Let go of the marks on things the newest research no longer has. */
export const dropLost = (d: TripBoardSaved, b: TripBoardData): Change => {
  const { picks, notes } = findMarks(d, b).lost;
  return { data: { ...d, picks: d.picks.filter((m) => !picks.includes(m)), notes: d.notes.filter((m) => !notes.includes(m)) }, label: 'Cleared the picks that are gone' };
};

// ------------------------------------------------------------ planned again ------

/**
 * The same trip with newer research. Marks stay on their things, by the names and the keys the research before it had for
 * them: a mark of long ago would else look for a key that was given out anew twice since. The dates the person chose stay too, unless the new window
 * cannot hold them, or the new plan was asked for with other dates or another length: then that is their newest word.
 */
export const takeResearch = (d: TripBoardSaved, next: TripBoardData): TripBoardSaved => {
  const before = researchOf(d);
  const own = d.choices.find((c) => c.id === TRIP_CHOICE);
  const asked = !!before && ((!!next.brief.start && next.brief.start !== before.brief.start) || next.brief.nights !== before.brief.nights);
  const keep = !!own && !asked && fitsWindow(next.brief, { start: own.start, nights: own.nights });
  const marks = before ? { picks: renew('pick', d.picks, before), hidden: renew('hide', d.hidden, before), notes: renew('note', d.notes, before) } : {};
  return { ...d, ...marks, tripId: next.tripId, research: [{ id: next.runId, asOf: next.asOf, payload: next }], choices: keep ? d.choices : [] };
};

/** What it takes up when it is saved and sent, in bytes. */
const sizeOf = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;
export interface FittedBoard { board: TripBoardData; bytes: number; dropped: ('photos' | 'pictures' | 'snippets')[] }
/** Small enough to be kept in an account. The photo strip goes first, then the pictures on cards, then the quoted words. */
export const fitTripBoard = (board: TripBoardData, limit: number = TRIP_LIMITS.bytes): FittedBoard => {
  let out = board;
  let bytes = sizeOf(out);
  const dropped: FittedBoard['dropped'] = [];
  const bare = <T extends { image?: unknown }>(list: T[]): T[] => list.map(({ image: _gone, ...rest }) => rest as T);
  const steps: [FittedBoard['dropped'][number], (b: TripBoardData) => TripBoardData][] = [
    ['photos', (b) => ({ ...b, photos: [] })],
    ['pictures', (b) => ({ ...b, stays: bare(b.stays), food: bare(b.food), sights: bare(b.sights) })],
    ['snippets', (b) => ({ ...b, sources: b.sources.map(({ snippet: _gone, ...rest }) => rest) })]
  ];
  for (const [what, step] of steps) {
    if (bytes <= limit) break;
    const next = step(out);
    const size = sizeOf(next);
    if (size === bytes) continue;
    out = next;
    bytes = size;
    dropped.push(what);
  }
  return { board: out, bytes, dropped };
};

// ----------------------------------------------------------------- in words ------

const list = (names: string[]): string => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
/** "Lisbon and Porto". Past three it is the first two and how many more. */
export const tripPlaces = (brief: Pick<TripBrief, 'stops' | 'title'>): string => {
  const names = brief.stops.map((s) => s.name).filter(Boolean);
  if (!names.length) return brief.title.trim() || 'Your trip';
  return names.length <= 3 ? list(names) : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
};
export const nightsWords = (n: number): string => `${n} ${n === 1 ? 'night' : 'nights'}`;
/** "Jun 15 to Jun 21". */
export const whenWords = (when: TripWhen, locale?: string): string => `${shortDay(when.start, locale)} to ${shortDay(endOf(when), locale)}`;

/**
 * Which stop each day belongs to. The last day belongs to the last stop they sleep at. Null on a day spent on the way
 * there, and when several stops do not say how long each one is.
 */
export const stopOnDay = (brief: Pick<TripBrief, 'stops' | 'nights'>, n: number, nights: number, lands = 0, onward?: TripWhen['onward']): TripPlace | null => {
  const { stops } = brief;
  if (n <= lands || (stops.length > 1 && stops.some((s) => s.nights === undefined))) return null;
  const start = '2027-01-01';
  const day = addDays(start, n - 1);
  const there = stops.map((s) => ({ s, own: stopWhen(brief, s.key, { start, nights, lands, ...(onward ? { onward } : {}) }) })).filter((x) => x.own.start <= day);
  return ([...there].reverse().find((x) => x.own.nights > 0) ?? there[0])?.s ?? null;
};

export interface TripLine {
  headline: string;
  subject: string;
  /** Absent while nobody has chosen dates. */
  span?: { start: string; end: string };
  phase: 'open' | 'before' | 'during' | 'after';
  daysLeft?: number;
  /** What the first half of the headline leaves out, as a sentence of its own: the price and the picks, or that the dates are open. */
  also?: string;
}
/** The trip in one line: where, when, what it should cost and how much is settled. */
export const tripLine = (d: TripBoardSaved, b: TripBoardData, today: string, locale?: string): TripLine => {
  const { view, from, marks } = savedView(d, b);
  const { when, budget: cost } = view;
  const subject = tripPlaces(b.brief);
  const picks = marks.picked.size;
  const parts = [
    ...(cost ? [`${money(cost.low, cost.currency, { whole: true, locale })} to ${money(cost.high, cost.currency, { whole: true, locale })}${cost.missing.length ? ' for the parts with a price' : ' in all'}`] : []),
    ...(picks ? [`${picks} picked`] : [])
  ];
  const also = parts.join(', ');
  const tail = also ? `. ${also}` : '';
  if (from === 'open') {
    return { headline: `${subject}, ${nightsWords(when.nights)} between ${shortDay(b.brief.windowFrom, locale)} and ${shortDay(b.brief.windowTo, locale)}, dates not chosen yet${tail}`, subject, phase: 'open', also: `The dates are not chosen yet${also ? `. ${also}` : ''}` };
  }
  const span = { start: when.start, end: endOf(when) };
  if (today > span.end) return { headline: `${subject} ended ${shortDay(span.end, locale)}`, subject, span, phase: 'after' };
  if (today < span.start) {
    const left = daysBetween(today, span.start);
    return { headline: `${subject}, ${whenWords(when, locale)}, ${left === 1 ? 'starts tomorrow' : `in ${left} days`}${tail}`, subject, span, phase: 'before', daysLeft: left, ...(also ? { also } : {}) };
  }
  const n = daysBetween(span.start, today) + 1;
  const plan = plannedDays(b, when, marks.picked, marks.hidden).days.find((x) => x.n === n)?.title;
  const where = n <= (when.lands ?? 0) ? `, on the way to ${b.brief.stops[0]?.name ?? subject}` : ` in ${stopOnDay(b.brief, n, when.nights, when.lands, when.onward)?.name ?? subject}`;
  return { headline: `Day ${n} of ${when.nights + 1}${where}${plan ? `. Today: ${plan}` : ''}`, subject, span, phase: 'during', ...(plan ? { also: `Today: ${plan}` } : {}) };
};

/** The same facts one by one, for a tile with room for a few lines. Nothing is said that the board does not hold. */
export const tripFacts = (d: TripBoardSaved, b: TripBoardData, today: string, locale?: string): { label: string; value: string }[] => {
  const { view, from, marks } = savedView(d, b);
  const { when, budget: cost } = view;
  const line = tripLine(d, b, today, locale);
  const picks = marks.picked.size;
  const short = new Set(tooShortFor(b.brief, when).map((s) => s.key));
  const whole = (n: number) => money(n, cost!.currency, { whole: true, locale });
  const starts = line.phase === 'before' ? (line.daysLeft === 1 ? 'Tomorrow' : `In ${line.daysLeft} days`) : line.phase === 'during' ? `Day ${daysBetween(when.start, today) + 1} of ${when.nights + 1}` : line.phase === 'after' ? 'Over' : '';
  return [
    { label: 'Dates', value: from === 'open' ? 'Not chosen yet' : whenWords(when, locale) },
    ...(starts ? [{ label: line.phase === 'during' ? 'Today' : 'Starts', value: starts }] : [{ label: 'Length', value: nightsWords(when.nights) }]),
    ...(cost ? [{ label: cost.missing.length ? 'So far' : 'In all', value: cost.low === cost.high ? whole(cost.low) : `${whole(cost.low)} to ${whole(cost.high)}` }] : []),
    { label: 'Picked', value: picks ? String(picks) : 'Nothing yet' },
    ...(b.brief.stops.length > 1 ? b.brief.stops.slice(0, 4).map((s) => {
      const { nights } = stopWhen(b.brief, s.key, bedWhen(when));
      return { label: s.name, value: s.nights === undefined ? 'A stop' : nights ? nightsWords(nights) : short.has(s.key) ? 'Too short for it' : 'No night there' };
    }) : [])
  ];
};

/** The planned days still ahead, dated by the slider. Nothing here has a time, because the research gives none. */
export const planDates = (d: TripBoardSaved, b: TripBoardData, today: string): { at: string; label: string; travel: boolean; place?: string }[] => {
  const { view, from, marks } = savedView(d, b);
  if (from === 'open') return [];
  const { when } = view;
  const { picked, hidden: away } = marks;
  return plannedDays(b, when, picked, away).days
    .flatMap((x) => x.items.filter((i) => i.kind !== 'tip' && i.kind !== 'free' && !away.has(i.key) && !(i.ref && away.has(i.ref))).map((i) => ({
      at: addDays(when.start, x.n - 1), label: i.title, travel: i.kind === 'travel', ...(b.brief.stops.find((s) => s.key === x.placeKey) ? { place: b.brief.stops.find((s) => s.key === x.placeKey)!.name } : {})
    })))
    .filter((x) => x.at >= today)
    .slice(0, 14);
};
