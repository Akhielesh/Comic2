// The time slider, as arithmetic. Everything here is pure: a researched board plus a date gives what the board
// shows for that date. Moving the slider asks nobody anything, so it can follow a finger.
//
// Honesty lives here too. A month nobody published a price for has no price (never a neighbour's), a stay that
// has no forecast yet shows the range of past years and says so, and a budget line that could not be moved to the
// chosen month says which month it is still from.

import type {
  ClimateWeek, TripBoardData, TripBrief, TripBudget, TripBudgetLine, TripDay, TripDayItem, TripEvent, TripLeg, TripLink, TripMonthMood, TripMonthPrice, TripOption, TripPart, TripPlace,
  TripPrice, TripRate, TripSpread, TripWhen
} from './types.js';
import { addDays, daysBetween, isDay, kmApart, landsAfter } from './basics.js';
import { entersFree } from './free.js';
import { legBetween, missingOut, ticketWith, wayTaken, wayTitle } from './way.js';

const NOTHING: ReadonlySet<string> = new Set();

// ---------------------------------------------------------------- days ------

export { addDays, daysBetween, isDay, landsAfter };

export const monthOf = (day: string): string => day.slice(0, 7);
/** The day they come home. */
export const endOf = (when: TripWhen): string => addDays(when.start, when.nights);
/** 1 on 1 January. */
export const dayOfYear = (day: string): number => daysBetween(`${day.slice(0, 4)}-01-01`, day) + 1;
/** 0 to 51: the climate week a day falls in (the last days of December belong to week 51). */
export const weekOf = (day: string): number => Math.min(51, Math.floor((dayOfYear(day) - 1) / 7));

/** Every month from one day to another, as YYYY-MM. */
export const monthsBetween = (from: string, to: string): string[] => {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const last = monthOf(to);
  for (let i = 0; i < 36; i += 1) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > last) break;
    out.push(key);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
};

/** The longest trip one board holds. */
const MOST_NIGHTS = 60;
const clampNights = (n: number): number => Math.max(1, Math.min(MOST_NIGHTS, Math.round(n)));

/** Where the slider may stand: the first and last day the trip can start and still end inside its window. */
export const startRange = (brief: Pick<TripBrief, 'windowFrom' | 'windowTo'>, nights: number): { from: string; to: string } => {
  const last = addDays(brief.windowTo, -clampNights(nights));
  return { from: brief.windowFrom, to: last < brief.windowFrom ? brief.windowFrom : last };
};

/** A choice moved inside the window. */
export const clampWhen = (brief: Pick<TripBrief, 'windowFrom' | 'windowTo'>, when: TripWhen): TripWhen => {
  const nights = clampNights(when.nights);
  const { from, to } = startRange(brief, nights);
  const start = !isDay(when.start) || when.start < from ? from : when.start > to ? to : when.start;
  return { start, nights };
};

/** Where the slider stands before anyone moved it: their exact dates, the month they named, or the middle of the window. */
export const firstWhen = (brief: TripBrief): TripWhen => {
  const known = brief.start ?? brief.opens;
  if (known) return clampWhen(brief, { start: known, nights: brief.nights });
  const { from, to } = startRange(brief, brief.nights);
  return { start: addDays(from, Math.round(daysBetween(from, to) / 2)), nights: clampNights(brief.nights) };
};

// ------------------------------------------------------ the days of a stop ------

type Stops = Pick<TripBrief, 'stops'>;

/**
 * Where the stops begin and end, in whole nights after leaving: one more edge than there are stops. They follow each
 * other, never overlap, and add up to the trip.
 *
 * The nights of the plan stand while they add up to the trip. On a longer or a shorter one every stop keeps about its
 * share and at least a night, given out one at a time, so a longer trip never takes a night from anybody. Whoever lands
 * a day later than they leave gets that night back at the first stop as soon as the trip is longer than its plan. With
 * fewer nights than towns the longest stays keep one each and the others get none (`nightless` says why).
 *
 * Null when a trip of several stops does not say how long each one is.
 */
const nightEdges = ({ stops }: Stops, { nights, lands = 0 }: TripWhen): number[] | null => {
  if (stops.length < 2) return [0, nights];
  if (stops.some((s) => !(s.nights! >= 0))) return null;
  const planned = stops.map((s) => s.nights!);
  const sum = planned.reduce((a, b) => a + b, 0);
  if (!sum) return null;
  let own = planned;
  if (nights !== sum) {
    // A town without a night in a plan of too few nights is waiting for one; in any other plan they only pass through it.
    const share = planned.map((n) => (sum < stops.length ? Math.max(1, n) : n));
    const asks = share.map((n, i) => ({ n, i })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.i - b.i);
    own = share.map(() => 0);
    for (const { i } of asks.slice(0, nights)) own[i] = 1;
    let left = Math.max(0, nights - asks.length);
    const back = own[0] ? Math.min(lands, left, Math.max(0, nights - sum)) : 0;
    own[0] += back;
    for (left -= back; left > 0; left -= 1) {
      const next = asks.reduce((best, x) => (x.n / (2 * own[x.i] + 1) > best.n / (2 * own[best.i] + 1) ? x : best));
      own[next.i] += 1;
    }
  }
  let past = 0;
  return [0, ...own.map((n) => (past += n))];
};

/** One stop as the trip goes there, in whole days after leaving home. */
export interface Move {
  /** The day they set out for it: when its nights begin by the plan, and never before they have reached the stop before. */
  go: number;
  /** The day they reach it. */
  there: number;
  /** The day of the first bed there. */
  bed: number;
  /** The day its nights end. */
  until: number;
}
/** Every stop with the nights the ways there take off it. Null when a trip of several stops does not say how long each one is. */
export const movesOf = (brief: Stops, when: TripWhen): Move[] | null => {
  const edges = nightEdges(brief, when);
  let there = 0;
  return edges && brief.stops.map((s, i) => {
    const { lands = 0, bed = lands } = (i ? when.onward?.[s.key] : when) ?? {};
    const go = i ? Math.min(Math.max(edges[i], there), when.nights) : 0;
    there = go + lands;
    const has = edges[i + 1] > edges[i];
    // Down before dawn on the day they move on: the rest of that night is still slept in a bed.
    const until = has && bed < lands ? Math.max(edges[i + 1], there) : edges[i + 1];
    return { go, there, bed: go + bed, until: Math.min(until, when.nights) };
  });
};

/** So many days after leaving as the trip was planned, on a trip the person made longer or shorter: a day moves with its stop, and nobody is in a stop before they have reached the one before it. */
export const dayOnTrip = (brief: Stops, day: number, when: TripWhen): number => {
  const [edges, moves] = [nightEdges(brief, when), movesOf(brief, when)];
  if (!edges || !moves || edges.length < 3) return Math.min(day, when.nights);
  let past = 0;
  const from = [0, ...brief.stops.map((s) => (past += s.nights!))];
  if (day >= past) return when.nights;
  const at = from.findIndex((n, i) => day >= n && day < from[i + 1]);
  return Math.max(Math.min(edges[at] + day - from[at], edges[at + 1]), moves[at].go);
};

/**
 * The days spent at one stop. Whoever lands a day later than they set out spends the first night on the way, so the stop
 * begins that much later. `nights` is 0 for a town that has no night of its own: never the nights of another one, and
 * never the whole trip. A place that is not a stop has the whole trip.
 */
export const stopWhen = (brief: Stops, placeKey: string, when: TripWhen): TripWhen => {
  const { start, nights } = when;
  const at = brief.stops.findIndex((s) => s.key === placeKey);
  const move = at < 0 ? null : movesOf(brief, when)?.[at];
  if (!move) return { start, nights };
  const from = Math.min(move.bed, nights);
  return { start: addDays(start, from), nights: Math.max(0, move.until - from) };
};

const inBed = <T extends Pick<TripWhen, 'lands' | 'early' | 'bed'>>({ early, ...way }: T): Omit<T, 'early'> => (early ? { ...way, bed: Math.max(0, (way.lands ?? 0) - 1) } : way);
/**
 * The dates as the rooms count them: whoever lands at 1 AM sleeps that night too, so the room is booked from the day
 * before. `lands` still says how the nights are shared out.
 */
export const bedWhen = (when: TripWhen): TripWhen =>
  when.early || Object.values(when.onward ?? {}).some((w) => w.early)
    ? { ...inBed(when), ...(when.onward ? { onward: Object.fromEntries(Object.entries(when.onward).map(([key, way]) => [key, inBed(way)])) } : {}) }
    : when;

/** The nights each stop has in the plan of these dates, the ones spent on the way there included: together they are the trip. Null when nobody said how long each stop is. */
export const plannedNights = (brief: Stops, when: TripWhen): number[] | null => nightEdges(brief, when)?.slice(1).map((n, i, all) => n - (i ? all[i - 1] : 0)) ?? null;

/**
 * Why a stop has no night of its own on these dates. `lands`: its only night is spent on the way there, so they are in
 * the town for a day. `short`: the trip has fewer nights than towns, and this one does not fit: it has no dates at all.
 * `passing`: the plan itself only passes through it. Null when it has a night.
 */
export const nightless = (brief: Stops, placeKey: string, when: TripWhen): 'lands' | 'short' | 'passing' | null => {
  const at = brief.stops.findIndex((s) => s.key === placeKey);
  if (at < 0 || stopWhen(brief, placeKey, when).nights > 0) return null;
  const edges = nightEdges(brief, when);
  if (!edges || edges[at + 1] > edges[at]) return 'lands';
  const towns = brief.stops.filter((s) => s.nights! > 0).length;
  return brief.stops[at].nights! > 0 || brief.stops.reduce((sum, s) => sum + s.nights!, 0) < brief.stops.length || when.nights < towns ? 'short' : 'passing';
};

/** The towns the trip is too short for, in the order of the trip. */
export const tooShortFor = (brief: Stops, when: TripWhen): TripPlace[] => brief.stops.filter((s) => nightless(brief, s.key, when) === 'short');

/** The shortest longer trip on which every one of these stops has a night of its own. Null when no trip on this board has. */
export const nightsUntil = (brief: Stops, placeKeys: readonly string[], when: TripWhen): number | null => {
  for (let nights = when.nights + 1; nights <= MOST_NIGHTS; nights += 1) {
    if (placeKeys.every((key) => stopWhen(brief, key, { ...when, nights }).nights > 0)) return nights;
  }
  return null;
};

/** The day the bed of a stop is ready for them, and why it is booked from another one. Days of the trip: 1 is the day they leave home. */
export interface FirstNight {
  n: number;
  from: number;
  /** They land after midnight and before dawn (`dawn`), or the night before is spent on the way (`night`). */
  late?: 'dawn' | 'night';
}
/** Null when nobody sleeps there on these dates, or nobody said how long the stops are. */
export const firstNight = (brief: Stops, placeKey: string, when: TripWhen): FirstNight | null => {
  const beds = bedWhen(when);
  const move = movesOf(brief, beds)?.[brief.stops.findIndex((s) => s.key === placeKey)];
  if (!move || !stopWhen(brief, placeKey, beds).nights) return null;
  return { n: move.there + 1, from: move.bed + 1, ...(move.bed < move.there ? { late: 'dawn' as const } : move.there > move.go ? { late: 'night' as const } : {}) };
};
const ANY_BED = 'One place to stay here. Pick another and the plan still holds.';
const FIRST_NIGHT = /\s*(?:You land before dawn|The night before is on the way), so you need the room from day \d+\./;
/** What stands beside a bed in the plan: whose choice it is, and from which day it has to be booked. */
export const bedNote = (night: FirstNight, note = ANY_BED): string =>
  `${note.replace(FIRST_NIGHT, '')}${night.late ? ` ${night.late === 'dawn' ? 'You land before dawn' : 'The night before is on the way'}, so you need the room from day ${night.from}.` : ''}`.trim();

type PlanBoard = Pick<TripBoardData, 'days' | 'brief'> & Partial<Pick<TripBoardData, 'stays' | 'legs'>>;
const REST = 'Rest after the journey';
const PARTS: readonly TripPart[] = ['morning', 'midday', 'afternoon', 'evening'];

/**
 * The plan was made for one way of getting to each town. With another one, or on other dates, the line of the journey says
 * how they go now, the bed stands on the day they reach it and nowhere else, and the rest after the journey is after it.
 */
const byTheirWays = (days: TripDay[], over: readonly TripDay[], board: PlanBoard, when: TripWhen, picks: ReadonlySet<string>, hidden: ReadonlySet<string>): TripDay[] => {
  const { brief, stays = [], legs = [] } = board;
  const moves = movesOf(brief, when);
  if (!moves || !days.length) return days;
  const out = days.map((d) => ({ ...d, items: [...d.items] }));
  const on = (n: number) => out.find((d) => d.n === n);
  const sameTown = (a: string, b: string): boolean => a === b || (([x, y]) => !!x && !!y && x.name === y.name && kmApart(x, y) < 25)([a, b].map((key) => brief.stops.find((s) => s.key === key)));
  const journeys = brief.stops.map((s, i) => { const from = i ? brief.stops[i - 1] : brief.origin; return from && legBetween(legs, from.key, s.key); });
  /** Takes an item off a day. Whatever was measured from it is measured from nothing now. */
  const take = (d: TripDay, item: TripDayItem): void => {
    const at = d.items.indexOf(item);
    const next = d.items[at + 1];
    d.items.splice(at, next?.hop ? 2 : 1, ...(next?.hop ? [(({ hop: _gone, ...rest }) => rest)(next)] : []));
  };
  const put = (d: TripDay, at: number, item: TripDayItem): void => {
    const next = d.items[at];
    d.items.splice(at, next?.hop ? 1 : 0, (({ hop: _gone, ...rest }) => rest)(item), ...(next?.hop ? [(({ hop: _gone, ...rest }) => rest)(next)] : []));
  };
  const isBed = (i: TripDayItem) => i.kind === 'stay' && stays.some((x) => x.key === i.ref);
  brief.stops.forEach((s, i) => {
    const { go, there } = moves[i];
    const leg = journeys[i];
    const own = (d: TripDay, i: TripDayItem): boolean => i.kind === 'travel' && !!leg && i.ref === leg.key && (d.n <= there + 1 || leg.from !== brief.origin?.key);
    // They set out once they are there: a town reached late is left late.
    const [left] = leg && i ? out.flatMap((d) => d.items.filter((x) => own(d, x) && !IN_THE_AIR.test(x.title) && d.placeKey === s.key).map((item) => ({ d, item }))) : [];
    const goes = on(go + 1);
    // A town they reach on the day they go on has no day of its own, and the journey there is still made.
    const lost = leg && i && !left && nightless(brief, s.key, when) !== 'short' ? over.flatMap((d) => (d.placeKey === s.key ? d.items.filter((x) => own(d, x) && !IN_THE_AIR.test(x.title)) : []))[0] : undefined;
    const late = left && left.d.n < go + 1 ? left.item : lost;
    if (goes && late) {
      if (left) take(left.d, late);
      // Behind the journeys that come before it.
      put(goes, goes.items.reduce((n, x, at) => (x.kind === 'travel' && journeys.slice(0, i).some((l) => l?.key === x.ref) ? at + 1 : n), 0), late);
    }
    for (const d of out) for (const x of [...d.items]) if (own(d, x) && IN_THE_AIR.test(x.title) && (d.n <= go + 1 || d.n > there)) {
      take(d, x);
      if (IN_THE_AIR.test(d.title)) d.title = d.items.some((y) => y.kind === 'sight') ? d.title : `Arrive in ${s.name}`;
    }
    // The bed: once, on the day they get to it.
    const stopOf = (d: TripDay, x: TripDayItem): string => { const at = stays.find((y) => y.key === x.ref)!.placeKey; return d.placeKey && sameTown(d.placeKey, at) ? d.placeKey : at; };
    const beds = out.flatMap((d) => d.items.filter((x) => isBed(x) && stopOf(d, x) === s.key).map((item) => ({ d, item })));
    const night = firstNight(brief, s.key, when);
    const spare = night && !beds.length ? over.flatMap((d) => d.items.filter((x) => isBed(x) && stopOf(d, x) === s.key))[0] : undefined;
    let day = night && on(night.n);
    const kept = beds.find((b) => b.d === day);
    for (const b of beds) if (b !== kept) take(b.d, b.item);
    // A town that had no night when the plan was made has no bed in it. It gets one with its night.
    const mine = night && !beds.length && !spare && !stopWhen(brief, s.key, bedWhen(onTheirWays(board, firstWhen(brief)).when)).nights ? stays.find((x) => sameTown(x.placeKey, s.key) && !hidden.has(x.key)) : undefined;
    const bed: TripDayItem | undefined = beds[0]?.item ?? spare ?? (mine && { key: `bed-${s.key}`, part: 'morning', kind: 'stay', ref: mine.key, title: mine.name });
    if (night && bed && !day) {
      // Nobody planned that day yet, and they need a door to knock on.
      day = { key: `arrive-${s.key}`, n: night.n, placeKey: s.key, title: `Arrive in ${s.name}`, items: [] };
      out.splice(out.findIndex((d) => d.n > night.n) < 0 ? out.length : out.findIndex((d) => d.n > night.n), 0, day);
    }
    if (night && day && bed) {
      const note = bedNote(night, bed.note);
      if (kept) day.items[day.items.indexOf(kept.item)] = { ...kept.item, note };
      else {
        const came = night.late ? -1 : day.items.findIndex((x) => own(day, x));
        const part = night.late ? 'morning' : PARTS[Math.max(2, PARTS.indexOf(day.items[came]?.part ?? 'morning'))];
        put(day, came + 1, { ...bed, part, note });
      }
    }
    // Nobody rests in a town before they are in it.
    const landing = on(there + 1);
    for (const d of out) for (const x of [...d.items]) if (x.kind === 'free' && x.title === REST && d.placeKey === s.key && d.n > go && d.n <= there) {
      take(d, x);
      const at = landing ? landing.items.findIndex((y) => isBed(y)) + 1 : 0;
      if (landing && !landing.items.some((y) => y.title === REST)) put(landing, at, { ...x, part: landing.items[at - 1]?.part ?? 'morning' });
    }
  });
  for (const d of out) d.items = d.items.map((x) => {
    const leg = x.kind === 'travel' ? legs.find((l) => l.key === x.ref) : undefined;
    const title = leg && leg.kind !== 'local' ? wayTitle(x.title, wayTaken(board as PlanBoard & Pick<TripBoardData, 'legs'>, leg, picks, hidden)?.mode) : x.title;
    if (title === x.title) return x;
    if (d.title === x.title) d.title = title;
    return { ...x, title };
  });
  return out;
};
const IN_THE_AIR = /^On the way to /;

/**
 * The day plan on a trip the person made longer or shorter. A day moves with its stop, so the plan of a town stands on
 * the nights spent there, and the way home stays on the last day. `n` is the day of the trip it now falls on. What a
 * shorter stop has no room for is given back in `over`, as it was planned. With what they picked and put away, the
 * journeys are the ones they make.
 */
export const plannedDays = (board: PlanBoard, when: TripWhen, picks: ReadonlySet<string> = NOTHING, hidden: ReadonlySet<string> = NOTHING): { days: TripDay[]; over: TripDay[] } => {
  const { brief } = board;
  const plan = [...(board.days ?? [])].filter((d) => d.n >= 1).sort((a, b) => a.n - b.n);
  const edges = brief.stops.length > 1 ? nightEdges(brief, when) : null;
  // The days of a town begin with the one they set out for it, in the plan as now: a first town they were two days on the
  // way to was left late.
  const goes = (on: TripWhen): number[] => [...((edges && movesOf(brief, on)?.map((m) => m.go)) || [0]), on.nights];
  const [from, to] = [goes({ ...onTheirWays(board, firstWhen(brief)).when, nights: brief.nights }), goes(when)];
  const now = (n: number): number | null => {
    if (when.nights === brief.nights) return n <= when.nights + 1 ? n : null;
    const at = n - 1;
    const last = from.length - 1;
    if (at >= from[last]) return at === from[last] ? when.nights + 1 : null;
    let i = 0;
    while (from[i + 1] <= at) i += 1;
    // The shorter trip leaves this town out.
    if (edges && brief.stops[i].nights! > 0 && edges[i + 1] === edges[i]) return null;
    const day = to[i] + at - from[i];
    return day < to[i + 1] ? day + 1 : null;
  };
  const days: TripDay[] = [];
  const over: TripDay[] = [];
  for (const d of plan) {
    const n = now(d.n);
    if (n === null) over.push(d);
    else days.push(n === d.n ? d : { ...d, n });
  }
  return { days: byTheirWays(days, over, board, when, picks, hidden), over };
};

/** The nights at a stop counted from the day they leave home, the ones spent on the way there too. */
const byPlan = (brief: Stops, placeKey: string, when: TripWhen): TripWhen => {
  const at = brief.stops.findIndex((s) => s.key === placeKey);
  const edges = at < 0 ? null : nightEdges(brief, when);
  return edges ? { start: addDays(when.start, edges[at]), nights: edges[at + 1] - edges[at] } : { start: when.start, nights: when.nights };
};

/** Which dates a leg is about: the way out, the day of the change, the rides at a stop, or the way home. */
export const legWhen = (brief: TripBrief, leg: Pick<TripLeg, 'from' | 'to' | 'kind'>, when: TripWhen): TripWhen => {
  const [from, to] = [leg.from, leg.to].map((key) => brief.stops.findIndex((s) => s.key === key));
  if (leg.from === leg.to) return stopWhen(brief, leg.to, when);
  if (from < 0 && leg.from === brief.origin?.key) return when;
  // Back to the town the flight home leaves from: the last thing they do, though they were there before.
  if (from > 0 && from === brief.stops.length - 1 && to >= 0) return { start: endOf(when), nights: when.nights };
  if (leg.kind === 'local') {
    // From the airport to the town on the day they land, and back to it on the day they leave.
    if (to >= 0) return stopWhen(brief, leg.to, when);
    if (from >= 0) {
      const own = stopWhen(brief, leg.from, when);
      return { start: endOf(own), nights: own.nights };
    }
  }
  if (to < 0 && leg.to === brief.origin?.key) return { start: endOf(when), nights: when.nights };
  // The day they move on is the day the stop begins by the plan, and never one before they have reached the town they leave.
  if (to >= 0) return { start: addDays(when.start, movesOf(brief, when)?.[to].go ?? 0), nights: byPlan(brief, leg.to, when).nights };
  return when;
};

// ------------------------------------------------------------- landing ------

export interface Landing {
  /** Days after leaving that they land at the first stop. Null: it may be the next day, and nothing here says so for certain. */
  days: number | null;
  /** "01:21", when the ticket for this very day lands after midnight and before the day begins: a bed that night is booked from the day before. */
  early?: string;
}
/** Who lands before this goes to bed first. */
const DAWN = '05:00';
export const landsAtNight = (option: Pick<TripOption, 'arrives'> | null | undefined): boolean => !!option?.arrives && option.arrives.slice(11, 16) < DAWN;

type WayBoard = Pick<TripBoardData, 'brief'> & Partial<Pick<TripBoardData, 'legs' | 'days'>>;

/**
 * On which day after `day` they reach the stop at this place of the trip, by the way the plan takes: the one they picked,
 * or the one that suits them best. When that one does not say, all the others do together, or the day plan, if it has the
 * room there on a later day. Null when the board has no way there yet.
 */
const landingAt = (board: WayBoard, at: number, day: string, picks: ReadonlySet<string> = NOTHING, hidden: ReadonlySet<string> = NOTHING): Landing | null => {
  const { brief, legs = [], days: plan = [] } = board;
  const [from, to] = [at ? brief.stops[at - 1] : brief.origin, brief.stops[at]];
  const leg = from && to && legBetween(legs, from.key, to.key);
  if (!leg) return null;
  // The same way turned round says how long it takes and not when it leaves.
  const turned = leg.from !== from.key;
  const asGone = (o: TripOption): TripOption => (turned ? { ...o, departs: undefined, arrives: undefined, lands: undefined } : o);
  const options = leg.options.filter((o) => !brief.refuse?.includes(o.mode) && !hidden.has(o.key));
  if (!options.length) return null;
  const chosen = options.filter((o) => picks.has(o.key));
  // Several picks are not one way yet.
  const taken = chosen.length > 1 ? null : wayTaken({ brief, legs, days: plan }, leg, picks, hidden);
  const lands = taken && landsAfter(asGone(taken), from, to, day);
  if (lands !== null) {
    // The hour of a flight on other dates is not theirs (landing.ts): only the number of days is.
    const theirs = !turned && taken?.departs?.slice(0, 10) === day;
    return { days: lands, ...(lands > 0 && theirs && landsAtNight(taken) ? { early: taken!.arrives!.slice(11, 16) } : {}) };
  }
  const days = [...new Set((chosen.length ? chosen : options).map((o) => landsAfter(asGone(o), from, to, day)))];
  if (days.length === 1) return { days: days[0] };
  const bed = plan.filter((d) => d.placeKey === to.key && d.items.some((i) => i.kind === 'stay')).map((d) => d.n);
  const before = brief.stops.slice(0, at).reduce((n, s) => n + (s.nights ?? 0), 0);
  const nights = bed.length ? Math.min(...bed) - 1 - before : 0;
  return { days: !chosen.length && nights > 0 && days.includes(nights) ? nights : null };
};

/** On which day they land at the first stop. */
export const landingOf = (board: WayBoard, day: string, picks?: ReadonlySet<string>, hidden?: ReadonlySet<string>): Landing | null =>
  board.brief.origin ? landingAt(board, 0, day, picks, hidden) : null;

const asWay = (landing: Landing | null): Pick<TripWhen, 'lands' | 'early'> | null => (landing?.days ? { lands: landing.days, ...(landing.early ? { early: true } : {}) } : null);
/**
 * The dates with the nights the ways there take: to the first stop, and to every other one. All that is counted by nights,
 * the rooms, the links and the days, goes by this, on the server and on the page.
 */
export const onTheirWays = (board: WayBoard, { start, nights }: TripWhen, picks?: ReadonlySet<string>, hidden?: ReadonlySet<string>): { when: TripWhen; landing: Landing | null } => {
  const { brief } = board;
  const landing = landingOf(board, start, picks, hidden);
  let when: TripWhen = { start, nights, ...asWay(landing) };
  const asPlanned = brief.stops.reduce((n, s) => n + (s.nights ?? 0), 0) === nights;
  brief.stops.forEach((s, i) => {
    // Nobody goes to a town the trip is too short for, nor on from it. On its own length the plan still passes through them.
    if (!i || (!asPlanned && [brief.stops[i - 1], s].some((x) => nightless(brief, x.key, when) === 'short'))) return;
    const go = movesOf(brief, when)?.[i].go;
    const way = go === undefined ? null : asWay(landingAt(board, i, addDays(when.start, go), picks, hidden));
    if (way) when = { ...when, onward: { ...when.onward, [s.key]: way } };
  });
  return { when, landing };
};

// --------------------------------------------------------------- links ------

/** Put the chosen dates into a link. Null when something it needs is missing, or it is not an https link. */
export const fillLink = (link: Pick<TripLink, 'template'>, when: TripWhen, brief: Pick<TripBrief, 'adults'>): string | null => {
  const back = endOf(when);
  const short = (d: string) => d.slice(2).replace(/-/g, '');
  const parts: Record<string, string> = {
    depart: when.start,
    return: back,
    month: monthOf(when.start),
    adults: String(brief.adults),
    nights: String(when.nights),
    departYYMMDD: short(when.start),
    returnYYMMDD: short(back)
  };
  let missing = false;
  const url = link.template.replace(/\{(\w+)\}/g, (_, name: string) => {
    // {day3} is the third day after leaving, for a leg or a stay in the middle of the trip; never past the way home.
    const later = /^day(\d{1,2})(YYMMDD)?$/.exec(name);
    if (later) {
      const day = addDays(when.start, Math.min(Number(later[1]), when.nights));
      return later[2] ? short(day) : day;
    }
    if (!(name in parts)) missing = true;
    return encodeURIComponent(parts[name] ?? '');
  });
  if (missing) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
};

// ------------------------------------------------------------- climate ------

const round1 = (n: number) => Math.round(n * 10) / 10;

export interface ClimateView {
  placeKey: string;
  /** `forecast` only when every day of the stay there has one. */
  from: 'forecast' | 'history';
  highC: TripSpread;
  lowC: TripSpread;
  /** Days with rain to expect over the stay. */
  wetDays: number;
  wetShare: number;
  /** How many days that is out of: the days at this place. */
  days: number;
  years?: string;
  caution?: string;
  src: string[];
}

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
const spreadOf = (weeks: ClimateWeek[], pick: (w: ClimateWeek) => TripSpread): TripSpread => ({
  low: round1(Math.min(...weeks.map((w) => pick(w).low))),
  mid: round1(mean(weeks.map((w) => pick(w).mid))),
  high: round1(Math.max(...weeks.map((w) => pick(w).high)))
});

/** What the weather is likely to be at one place over the chosen dates. */
export const climateFor = (board: Pick<TripBoardData, 'climate' | 'forecast'>, placeKey: string, when: TripWhen): ClimateView | null => {
  const stay = Array.from({ length: when.nights + 1 }, (_, i) => addDays(when.start, i));
  const ahead = stay.map((d) => board.forecast.find((f) => f.placeKey === placeKey && f.date === d));
  if (ahead.every((f) => !!f)) {
    const days = ahead as NonNullable<(typeof ahead)[number]>[];
    const of = (list: number[]): TripSpread => ({ low: Math.min(...list), mid: round1(mean(list)), high: Math.max(...list) });
    // A day without a stated chance of rain cannot be counted as dry.
    const chances = days.map((d) => d.rainChance).filter((c): c is number => typeof c === 'number');
    if (chances.length === days.length) {
      const wetDays = chances.reduce((a, b) => a + b / 100, 0);
      return {
        placeKey, from: 'forecast', highC: of(days.map((d) => d.highC)), lowC: of(days.map((d) => d.lowC)),
        wetDays: Math.round(wetDays), wetShare: wetDays / days.length, days: stay.length, src: [...new Set(days.flatMap((d) => d.src))]
      };
    }
  }
  const past = board.climate.find((c) => c.placeKey === placeKey);
  if (!past) return null;
  const wanted = new Set(stay.map(weekOf));
  const weeks = past.weeks.filter((w) => wanted.has(w.week));
  if (weeks.length !== wanted.size) return null;
  const wetShare = mean(stay.map((d) => past.weeks.find((w) => w.week === weekOf(d))!.wet));
  return {
    placeKey, from: 'history', highC: spreadOf(weeks, (w) => w.highC), lowC: spreadOf(weeks, (w) => w.lowC),
    wetDays: Math.round(wetShare * stay.length), wetShare, days: stay.length, years: past.years, ...(past.caution ? { caution: past.caution } : {}), src: past.src
  };
};

/** Hours between sunrise and sunset, worked out from the latitude and the date. */
export const daylightHours = (lat: number, day: string): number => {
  const rad = Math.PI / 180;
  const tilt = 23.44 * Math.sin(rad * (360 / 365) * (dayOfYear(day) - 81));
  // -0.833 degrees: the sun's upper edge on the horizon, with the air bending the light.
  const cos = (Math.sin(rad * -0.833) - Math.sin(rad * lat) * Math.sin(rad * tilt)) / (Math.cos(rad * lat) * Math.cos(rad * tilt));
  if (cos >= 1) return 0;
  if (cos <= -1) return 24;
  return round1((2 * Math.acos(cos)) / rad / 15);
};

// -------------------------------------------------------------- prices ------

/** Money moved to another currency at the board's published rates. Null when no rate says how. */
export const convert = (amount: number, from: string, to: string, rates: TripRate[]): number | null => {
  if (from === to) return amount;
  const direct = rates.find((r) => r.from === from && r.to === to);
  if (direct) return amount * direct.rate;
  const back = rates.find((r) => r.from === to && r.to === from);
  if (back && back.rate > 0) return amount / back.rate;
  // Through a shared currency (USD to EUR to PEN).
  for (const a of rates) {
    const [mid, first] = a.from === from ? [a.to, a.rate] : a.to === from && a.rate > 0 ? [a.from, 1 / a.rate] : [null, 0];
    if (!mid) continue;
    const b = rates.find((r) => (r.from === mid && r.to === to) || (r.from === to && r.to === mid && r.rate > 0));
    if (b) return amount * first * (b.from === mid ? b.rate : 1 / b.rate);
  }
  return null;
};

/** The price of a month: one for that very month, or one a source gives for that month of any year. */
export const priceForMonth = (list: TripMonthPrice[], what: TripMonthPrice['what'], month: string): TripMonthPrice | null => {
  const of = (m: string) => {
    const hits = list.filter((p) => p.what === what && p.month === m);
    // The best known figure first: from a booking service, then published, then reported.
    const rank = { live: 0, published: 1, reported: 2, estimate: 3 } as const;
    return [...hits].sort((a, b) => rank[a.basis] - rank[b.basis] || a.low - b.low)[0] ?? null;
  };
  return of(month) ?? of(month.slice(5));
};

const DAY_PRICE = /^\d{4}-\d{2}-\d{2}$/;

const NOT_SAID = /\bdoes not say\b|\b(?:one[- ]way or round[- ]trip|round[- ]trip or one[- ]way)[^,;.]* not (?:stated|said|given|known)\b/i;
/** A return ticket or a single, as the price says it. Null when it does not. */
export const tripKind = (covers: string | undefined): 'round' | 'one' | null =>
  NOT_SAID.test(covers ?? '') ? null : /\b(?:round[- ]?trip|return|there and (?:home|back))\b/i.test(covers ?? '') ? 'round' : /\bone[- ]?way\b/i.test(covers ?? '') ? 'one' : null;

/**
 * Whether a fare is for the day of the journey. A price somebody asked for one day says nothing about another one, and a
 * return ticket is for its two days, so a longer or shorter stay is another fare. Null when the price names no date.
 */
export const fareFits = (price: Pick<TripPrice, 'when' | 'covers'>, day: string, nights: number, planned: number): boolean | null => {
  if (!price.when) return null;
  if (!DAY_PRICE.test(price.when)) return price.when === monthOf(day);
  return price.when === day && (tripKind(price.covers) !== 'round' || nights === planned);
};

/** Whether a room price is for one of the nights at that stop. Null when the price names no date. */
export const roomFits = (price: Pick<TripPrice, 'when'>, brief: Pick<TripBrief, 'stops'>, placeKey: string, trip: TripWhen): boolean | null => {
  if (!price.when) return null;
  // Counted from the day they leave as well: rooms are asked for before anyone knows the first night is on the way.
  const own = byPlan(brief, placeKey, trip);
  if (!DAY_PRICE.test(price.when)) return price.when === monthOf(own.start);
  return stopWhen(brief, placeKey, trip).nights > 0 && price.when >= own.start && price.when < endOf(own);
};

/** A price of a month as it stands for the chosen dates. */
export interface MonthPriceView extends TripMonthPrice {
  /** It was asked for one day, or for a return ticket of another length, so it is a sign of the month and no price of theirs. */
  stale?: true;
}

/** The price of the chosen month, and whether it is for the chosen days. */
const priceOn = (board: Pick<TripBoardData, 'monthPrices' | 'brief'>, what: TripMonthPrice['what'], when: TripWhen): MonthPriceView | null => {
  const price = priceForMonth(board.monthPrices, what, monthOf(when.start));
  if (!price || !DAY_PRICE.test(price.when ?? '')) return price;
  const fits = what === 'flight' ? fareFits(price, when.start, when.nights, board.brief.nights) !== false : price.when! >= when.start && price.when! < endOf(when);
  return fits ? price : { ...price, stale: true };
};

/** The lowest fare there and home read for these very days, in the money and for the number of people of `like`: the one the total counts. Null when nobody read one. */
const fareRead = (board: Pick<TripBoardData, 'legs' | 'brief'>, when: TripWhen, like: Pick<TripPrice, 'currency' | 'per'> | null): MonthPriceView | null => {
  const home = board.brief.origin?.key;
  const read = (board.legs ?? []).filter((l) => l.kind === 'main' && l.from === home).flatMap((leg) => leg.options.flatMap(({ mode, price }) =>
    mode === 'flight' && price && tripKind(price.covers) === 'round' && (!like || (price.currency === like.currency && price.per === like.per))
      && fareFits(price, legWhen(board.brief, leg, when).start, when.nights, board.brief.nights) ? [price] : []));
  const [best] = read.sort((a, b) => a.low - b.low);
  return best ? { ...best, what: 'flight', month: monthOf(when.start) } : null;
};

export interface BudgetPick {
  names: string[];
  /** Why the line keeps its range although something was picked. */
  kept?: 'dates' | 'one way' | 'no price' | 'no night';
  /** The day the price of the pick was seen for, when that is not one of theirs. */
  seenFor?: string;
  /** The picks cover only some of the nights; the rest is still a range. */
  part?: true;
  /** Added to what was already counted, not put in its place. */
  added?: true;
}
export interface BudgetLineView extends TripBudgetLine {
  /** No figure of it is in the sum: it has no price, or one in money there is no rate for. */
  uncounted?: true;
  /** Set when a price that depends on the month could not be moved to the chosen one. */
  notForMonth?: true;
  /** The day its prices were seen for, when that is not one of the chosen days. */
  seenFor?: string;
  /** What they picked, and what it did to this line. */
  pick?: BudgetPick;
}
export interface BudgetView {
  currency: string;
  lines: BudgetLineView[];
  low: number;
  high: number;
  missing: string[];
  /**
   * Against what they said they want to spend, for the whole group. `without` names a flight or the rooms when they are
   * not in the total: then nobody can say yet that the trip fits.
   */
  limit?: { amount: number; left: number; verdict: 'under' | 'close' | 'over'; without?: string[] };
  /** What the picks add to the lowest total, or take off it. Absent when they change nothing. */
  picked?: number;
}

const people = (brief: Pick<TripBrief, 'adults' | 'children'>): number => brief.adults + (brief.children ?? 0);

/**
 * The rooms, or the beds in a dorm, that everybody needs at this price: as many adults in each as the price says it is
 * for, two when it does not say, and children beside them up to four in a room.
 */
export const roomsTaken = (brief: Pick<TripBrief, 'adults' | 'children'>, covers = ''): number => {
  if (/\bbed in a dorm\b/i.test(covers)) return people(brief);
  const adultsIn = Number(/\broom for (\d+) adults?\b/i.exec(covers)?.[1] ?? 2);
  return Math.max(1, Math.ceil(brief.adults / Math.max(1, adultsIn)), Math.ceil(people(brief) / 4));
};
/** The cars everybody needs when a price is for one: four people in each, as a taxi or a hire car takes them. */
export const carsTaken = (brief: Pick<TripBrief, 'adults' | 'children'>): number => Math.max(1, Math.ceil(people(brief) / 4));
const roomWords = (counts: number[], beds = false): string => {
  const [low, high] = [Math.min(...counts), Math.max(...counts)];
  if (high === 1) return beds ? 'one bed' : 'one room';
  return `${low === high ? high : `${low} to ${high}`} ${beds ? 'beds' : 'rooms'}`;
};

/** "2 rooms" or "5 beds" at this price, and nothing for one room: what a sum beside a hotel has to say. */
export const manyRooms = (brief: Pick<TripBrief, 'adults' | 'children'>, covers = ''): { rooms: number; words: string } => {
  const rooms = roomsTaken(brief, covers);
  return { rooms, words: rooms > 1 ? roomWords([rooms], /\bbed in a dorm\b/i.test(covers)) : '' };
};

/** How many times one price is paid over the trip. Null when the unit does not say. */
const timesPaid = ({ per, covers }: Pick<TripPrice, 'per' | 'covers'>, brief: TripBrief, nights: number): number | null => {
  if (per === 'person' || per === 'ticket') return people(brief);
  if (per === 'group') return 1;
  if (per === 'night') return nights * roomsTaken(brief, covers);
  return null;
};

type BudgetBoard = Pick<TripBoardData, 'budget' | 'brief' | 'monthPrices' | 'rates'> & Partial<Pick<TripBoardData, 'stays' | 'legs' | 'sights' | 'days'>>;
interface Sum { low: number; high: number }
/** The least sure of several: a sum is only as good as its weakest part. */
const SURE = { live: 0, seen: 0, published: 1, reported: 2, estimate: 3 } as const;
const weakest = (list: TripBudgetLine['basis'][]): TripBudgetLine['basis'] => list.reduce((a, b) => (SURE[b] > SURE[a] ? b : a));

const isRooms = (l: TripBudgetLine): boolean => l.scales === 'month-stay' || l.key === 'stays' || (l.scales === 'nights' && /\b(?:rooms?|stays?|places? to stay|hotels?)\b/i.test(l.label));
/** Nights that need a room: the ones on the way to a town do not. */
const roomNights = (brief: Stops, when: TripWhen): number => {
  const beds = bedWhen(when);
  return movesOf(brief, beds) ? brief.stops.reduce((n, s) => n + stopWhen(brief, s.key, beds).nights, 0) : Math.max(0, when.nights - (beds.bed ?? beds.lands ?? 0));
};

/** How often a price is paid, in words. */
const paidBy = ({ per, covers }: Pick<TripPrice, 'per' | 'covers'>, brief: TripBrief, nights: number): string =>
  per === 'person' || per === 'ticket' ? `${people(brief)} ${people(brief) === 1 ? 'person' : 'people'}` : per === 'night' ? `${nightWords(nights)}, ${roomWords([roomsTaken(brief, covers)])}` : 'the whole group';

/** What a price comes to for everyone, in the budget's money. */
const forAll = (price: TripPrice, board: BudgetBoard, currency: string, nights: number): Sum | null => {
  const times = price.per === 'ride' ? carsTaken(board.brief) : timesPaid(price, board.brief, nights);
  if (!times) return null;
  const low = convert(price.low * times, price.currency, currency, board.rates);
  const high = convert((price.high ?? price.low) * times, price.currency, currency, board.rates);
  return low === null || high === null ? null : { low, high };
};

const nightWords = (n: number): string => `${n} ${n === 1 ? 'night' : 'nights'}`;
/** "June 2027", or "June" for a month of any year. */
const monthName = (month: string): string =>
  new Date(`${month.length === 7 ? month : `2028-${month}`}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC', ...(month.length === 7 ? { year: 'numeric' as const } : {}) });

/** Money for everyone, in the currency its price was read in. */
export interface Paid extends Sum {
  currency: string;
}
/**
 * A line of the budget added up from the board for one choice of dates. The server writes the line with this and the
 * slider moves it with this, so the two never tell two stories.
 */
export interface Counted extends Pick<TripBudgetLine, 'label' | 'basis' | 'how' | 'src' | 'scales'> {
  parts: Paid[];
  /** The day its prices were seen for, when that is not one of the chosen days. */
  seenFor?: string;
  /** Nothing is for the chosen month: the figure is from another one, and the words say which. */
  notForMonth?: true;
  /** What it leaves out, to be named. */
  missing: string[];
}
type Seen = { price: TripPrice; fits: boolean | null };

/** From the cheapest to the dearest of several prices, for everyone, in the money of the first one. */
const spanOf = (list: Seen[], board: BudgetBoard, nights: number): Paid => {
  const { currency } = list[0].price;
  const sums = list.flatMap(({ price }) => forAll(price, board, currency, nights) ?? []);
  return { low: Math.min(...sums.map((x) => x.low)), high: Math.max(...sums.map((x) => x.high)), currency };
};
const sourcesOf = (list: Seen[]): string[] => [...new Set(list.flatMap((x) => x.price.src))];
const oldest = (list: Seen[]): string | undefined => list.find((x) => x.fits === false)?.price.when;

/** The price of the chosen month, or the one of the nearest month that has any: `other` says which month that is. */
const nearestMonth = (list: TripMonthPrice[], what: TripMonthPrice['what'], month: string): { price: TripMonthPrice; other?: string } | null => {
  const exact = priceForMonth(list, what, month);
  if (exact) return { price: exact };
  const away = (m: string): number => {
    const full = m.length === 7 ? [m] : [-1, 0, 1].map((y) => `${Number(month.slice(0, 4)) + y}-${m}`);
    return Math.min(...full.map((x) => Math.abs(daysBetween(`${month}-15`, `${x}-15`))));
  };
  const near = list.filter((p) => p.what === what).sort((a, b) => away(a.month) - away(b.month) || SURE[a.basis] - SURE[b.basis] || a.low - b.low)[0];
  return near ? { price: near, other: near.month } : null;
};

/**
 * The flights there and home. First the fare somebody asked for on these very days, then what the month costs, then a
 * fare for other days, which says so. A single is only ever counted as the way it is for.
 */
export const flightsFor = (board: BudgetBoard, when: TripWhen, hidden: ReadonlySet<string> = NOTHING): Counted | null => {
  const { brief } = board;
  const home = brief.origin?.key;
  const first = brief.stops[0];
  const last = brief.stops[brief.stops.length - 1];
  const legs = (board.legs ?? []).filter((l) => l.kind === 'main');
  const seats = (mine: (l: TripLeg) => boolean): Seen[] => legs.filter(mine).flatMap((leg) => leg.options.flatMap((o) =>
    o.mode === 'flight' && !hidden.has(o.key) && !o.withOut && o.price && timesPaid(o.price, brief, when.nights) ? [{ price: o.price, fits: fareFits(o.price, legWhen(brief, leg, when).start, when.nights, brief.nights) }] : []));
  const [out, back] = [seats((l) => l.from === home), seats((l) => l.to === home)];
  const kind = (x: Seen) => tripKind(x.price.covers);
  const both = out.filter((x) => kind(x) !== 'one');
  const [there, homeward] = [out, back].map((list) => list.filter((x) => kind(x) === 'one'));

  const line = (ways: Seen[][], more: { label?: string; other?: string; missing?: string[] } = {}): Counted => {
    const all = ways.flat();
    const said = [...new Set(all.map((x) => (x.fits === false || more.other ? plainCovers(x.price.covers) : x.price.covers ?? '')))];
    // A month is priced for a return to the first town, whichever town they come home from.
    const jaw = ways.length === 1 && 'month' in all[0].price && kind(all[0]) !== 'one' && last !== first && legs.some((l) => l.to === home && l.from !== first.key && l.options.some((o) => o.mode === 'flight'));
    const old = more.other ? undefined : oldest(all);
    return {
      label: more.label ?? 'Flights', scales: 'month-flight', parts: ways.map((w) => spanOf(w, board, when.nights)), basis: weakest(all.map((x) => x.price.basis)), src: sourcesOf(all),
      how: [
        paidBy(all[0].price, brief, when.nights), said.length === 1 ? said[0] : ways.length > 1 ? 'a single there and a single home' : kind(all[0]) === 'round' ? 'round trip' : '',
        all.length > ways.length && `from the cheapest to the dearest of ${all.length} fares on this board`, jaw && `priced as a return to ${first.name}, though you fly home from ${last.name}`, more.other && `at ${monthName(more.other)} prices`
      ].filter(Boolean).join(', '),
      ...(old ? { seenFor: old } : {}), ...(more.other ? { notForMonth: true as const } : {}),
      missing: more.missing ?? (ways.length === 1 && kind(all[0]) === null ? ['Flight home, if the fare is for one way: its page does not say'] : [])
    };
  };
  const now = (list: Seen[]) => list.filter((x) => x.fits === true);
  if (now(both).length) return line([now(both)]);
  if (now(there).length && now(homeward).length) return line([now(there), now(homeward)]);
  const ofMonth = (single: boolean): { list: Seen[]; other?: string } | null => {
    const found = nearestMonth(board.monthPrices.filter((p) => (tripKind(p.covers) === 'one') === single && timesPaid(p, brief, when.nights)), 'flight', monthOf(when.start));
    return found && { list: [{ price: found.price, fits: found.other ? null : fareFits(found.price, when.start, when.nights, brief.nights) }], other: found.other };
  };
  const usual = ofMonth(false);
  if (usual) return line([usual.list], { other: usual.other });
  if (both.length) return line([both]);
  const single = now(there).length ? { list: now(there) } : ofMonth(true) ?? (there.length ? { list: there } : null);
  const way = now(homeward).length ? now(homeward) : homeward;
  if (single && way.length) return line([single.list, way], single);
  if (single) return line([single.list], { ...single, label: 'Flight there', missing: ['Flight home: no fare was found'] });
  return way.length ? line([way], { label: 'Flight home', missing: ['Flight there: no fare was found'] }) : null;
};

/**
 * The rooms, each town for its own nights at its own prices: the ones seen for these nights, else what a room there
 * costs in the month of each night, else a room on this board seen for other nights, else another month. A town nobody
 * gave a price for is named. `skip` leaves out the towns whose room was picked, `hidden` the rooms they put away.
 */
export const roomsFor = (board: BudgetBoard, trip: TripWhen, skip: ReadonlySet<string> = NOTHING, hidden: ReadonlySet<string> = NOTHING): Counted | null => {
  const when = bedWhen(trip);
  const { brief } = board;
  const { stops } = brief;
  const split = stops.length < 2 || !!nightEdges(brief, when);
  /** A town they come back to is priced once, under its first name on the board. */
  const about = (s: TripPlace, key: string): boolean => s.key === key || stops.some((x) => x.key === key && x.name === s.name && x.countryCode === s.countryCode);
  const all = stops.map((s) => ({ s, own: split ? stopWhen(brief, s.key, when) : { start: when.start, nights: s.nights ?? 0 } })).filter((t) => t.own.nights > 0);
  const months = board.monthPrices.filter((p) => p.what === 'stay' && timesPaid(p, brief, 1));
  const priced = all.filter((t) => !skip.has(t.s.key)).map(({ s, own }): { name: string; nights: number; list: Seen[]; parts: Paid[]; month?: true; other?: string } => {
    const rooms = (board.stays ?? []).flatMap((x): Seen[] => (x.price?.per === 'night' && !hidden.has(x.key) && about(s, x.placeKey) ? [{ price: x.price, fits: roomFits(x.price, brief, s.key, when) }] : []));
    const byRooms = (list: Seen[]) => ({ name: s.name, nights: own.nights, list, parts: [spanOf(list, board, own.nights)] });
    const byMonth = (list: { nights: number; price: TripMonthPrice }[], other?: string) => {
      const seen = list.map((x): Seen => ({ price: x.price, fits: null }));
      return { name: s.name, nights: own.nights, month: true as const, list: seen, parts: list.map((x, i) => spanOf([seen[i]], board, x.nights)), other };
    };
    const now = rooms.filter((x) => x.fits === true);
    if (now.length) return byRooms(now);
    // Without a town on it, a price for rooms can only be about the one town there is.
    const mine = months.filter((p) => (p.placeKey ? about(s, p.placeKey) : all.length === 1));
    const night = new Map<string, number>();
    for (let i = 0; i < own.nights; i += 1) night.set(monthOf(addDays(own.start, i)), (night.get(monthOf(addDays(own.start, i))) ?? 0) + 1);
    const each = [...night].flatMap(([m, nights]) => ((price) => (price ? [{ nights, price }] : []))(priceForMonth(mine, 'stay', m)));
    if (each.length === night.size) return byMonth(each);
    const undated = rooms.filter((x) => x.fits === null);
    if (rooms.length) return byRooms(undated.length ? undated : rooms);
    const near = nearestMonth(mine, 'stay', monthOf(own.start));
    return near ? byMonth([{ nights: own.nights, price: near.price }], near.other) : { name: s.name, nights: own.nights, list: [], parts: [] };
  });
  // Once the sum has its currency, a town whose prices there is no rate for is named and does not hold up the others.
  const into = board.budget?.currency;
  const foreign = priced.filter((t) => into && !sumIn(t.parts, into, board.rates));
  const known = priced.filter((t) => t.parts.length && !foreign.includes(t));
  if (!known.length) return null;
  const list = known.flatMap((t) => t.list);
  const range = (n: number): string => (n === 1 ? 'at the one place with a price on this board' : `from the cheapest to the dearest of ${n} places on this board`);
  const words = (t: (typeof known)[number]): string => (t.month ? [t.list[0].price.covers, t.other && `at ${monthName(t.other)} prices`].filter(Boolean).join(', ') : range(t.list.length));
  const ranges = known.every((t) => !t.month) ? range(list.length) : known.length === 1 ? words(known[0]) : '';
  const paid = `${nightWords(known.reduce((n, t) => n + t.nights, 0))}, ${roomWords(list.map((x) => roomsTaken(brief, x.price.covers)), list.every((x) => /\bbed in a dorm\b/i.test(x.price.covers ?? '')))}`;
  const dark = priced.filter((t) => !t.parts.length).map((t) => t.name);
  const old = oldest(list);
  return {
    label: 'Places to stay', scales: known.some((t) => t.month) ? 'month-stay' : 'nights', parts: known.flatMap((t) => t.parts), basis: weakest(list.map((x) => x.price.basis)), src: sourcesOf(list),
    how: ranges || known.length === 1 ? [paid, ranges].filter(Boolean).join(', ') : `${paid}: ${known.map((t) => [t.name, words(t)].filter(Boolean).join(', ')).join('; ')}`,
    ...(old ? { seenFor: old } : {}), ...(known.some((t) => t.other) ? { notForMonth: true as const } : {}),
    missing: [
      ...(dark.length ? [`Rooms in ${dark.join(' and ')}`] : []),
      ...foreign.map((t) => `Rooms in ${t.name}: priced in ${[...new Set(t.parts.map((p) => p.currency))].join(' and ')}, and no exchange rate was found`)
    ]
  };
};

/** A journey with its own line: who goes by what, and at which price. Null when nobody gave a price for it. `turned`: only the other direction has one. */
export const wayFor = (option: TripOption, brief: TripBrief, nights: number, turned = false): Counted | null => {
  const { price, name } = option;
  const cars = carsTaken(brief);
  const n = !price || price.per === 'night' ? null : price.per === 'ride' ? cars : timesPaid(price, brief, nights);
  if (!price || !n) return null;
  const who = price.per === 'ride' ? (cars === 1 ? 'one ride' : `${cars} cars, up to four people in each`) : paidBy(price, brief, nights);
  return {
    label: name, scales: 'fixed', basis: turned ? 'estimate' : price.basis, src: price.src, missing: [],
    how: [name, who, price.covers, turned && 'at the price of the other direction'].filter(Boolean).join(', '), parts: [{ low: price.low * n, high: (price.high ?? price.low) * n, currency: price.currency }]
  };
};

/** What the sights of the day plan cost at the door. `without`: how many of them nobody gave a price for. */
export const ticketsFor = (board: Pick<TripBoardData, 'brief'> & Partial<Pick<TripBoardData, 'sights' | 'days'>>, nights: number, hidden: ReadonlySet<string> = NOTHING): (Counted & { without: number }) | null => {
  const { brief } = board;
  const planned = new Set((board.days ?? []).flatMap((d) => d.items.flatMap((i) => (i.kind === 'sight' && i.ref && !hidden.has(i.key) ? [i.ref] : []))));
  const sights = (board.sights ?? []).filter((s) => planned.has(s.key) && !hidden.has(s.key) && !entersFree(s));
  const paid = sights.flatMap(({ price }) => {
    const n = price && price.per !== 'night' ? (price.per === 'ride' ? carsTaken(brief) : timesPaid(price, brief, nights)) : null;
    return price && n ? [{ price, n }] : [];
  });
  if (!sights.length) return null;
  const all = people(brief);
  return {
    label: 'Tickets', scales: 'fixed', without: sights.length - paid.length, missing: [], src: [...new Set(paid.flatMap((t) => t.price.src))], basis: paid.length ? weakest(paid.map((t) => t.price.basis)) : 'estimate',
    how: `${all} ${all === 1 ? 'person' : 'people'}, ${paid.length} ${paid.length === 1 ? 'sight' : 'sights'} in the plan`,
    parts: paid.map(({ price, n }) => ({ low: price.low * n, high: (price.high ?? price.low) * n, currency: price.currency }))
  };
};

/** Several amounts in one currency. Null when no rate says how. */
export const sumIn = (parts: readonly Paid[], currency: string, rates: TripRate[]): Sum | null =>
  parts.reduce<Sum | null>((sum, p) => {
    const [low, high] = [convert(p.low, p.currency, currency, rates), convert(p.high, p.currency, currency, rates)];
    return sum && low !== null && high !== null ? { low: sum.low + low, high: sum.high + high } : null;
  }, { low: 0, high: 0 });

/** Who and what a price of a month was counted for, from that price itself: the words of another month say nothing here. */
const howFor = (price: MonthPriceView, brief: TripBrief, nights: number): string => {
  return [paidBy(price, brief, nights), price.stale ? plainCovers(price.covers) : price.covers].filter(Boolean).join(', ');
};
/** "for these exact dates only" is said of the dates a fare was asked for, and is not true of any other. */
export const plainCovers = (words: string | undefined): string => (words ?? '').replace(/[;,]? for these exact dates only\b/i, '');

/** The day the fare of a way between two places was seen for, when they go on another day. */
const otherDay = (line: TripBudgetLine, board: BudgetBoard, when: TripWhen): string | undefined => {
  const { stops, origin } = board.brief;
  const name = (key: string): string | undefined => [origin, ...stops].find((p) => p?.key === key)?.name;
  const seen = (board.legs ?? []).filter((l) => `${name(l.from)} to ${name(l.to)}` === line.label)
    .flatMap((leg) => leg.options.flatMap((o): Seen[] => (o.price && o.price.src.every((k) => line.src.includes(k)) ? [{ price: o.price, fits: fareFits(o.price, legWhen(board.brief, leg, when).start, when.nights, board.brief.nights) }] : [])));
  return seen.length && seen.every((x) => x.fits === false) ? oldest(seen) : undefined;
};

/** Towns nobody gave a price for a room in, as `roomsFor` names them. The night before they land is another matter (server/src/ai/trip/budget.ts). */
const ROOMS_OPEN = /^Rooms in (?!.* for the night before)/;
/** Parts so large that no total can be called inside the budget without them, by how `missing` begins. */
const BIG_PART = /^(?:Flights?\b|Places to stay\b|Rooms in\b|The way home\b)/;
/** On a trip by train the journeys are what the flights are on any other: the total means little without them. */
const GROUND_PART = /\bon the ground without a price$|: the fare is not kept$/;
const bigParts = ({ lines, missing }: Pick<TripBudget, 'lines' | 'missing'>): string[] => {
  const flies = lines.some((l) => l.key === 'flights' || l.scales === 'month-flight') || missing.some((m) => /^Flights?\b/.test(m));
  return [...new Set(missing.flatMap((m) => {
    if (BIG_PART.test(m)) return [`${m.charAt(0).toLowerCase()}${m.slice(1).split(/[:,]/)[0]}`];
    // "Berlin to Munich" keeps its capital: it is a name.
    return !flies && GROUND_PART.test(m) ? [m.replace(/^One\b/, 'one').replace(/ without a price$/, '').split(':')[0]] : [];
  }))];
};

/** A line with what they picked in it: its own price where the range was, when that price is for these dates. */
/** The sum has the flights there and home in a line of their own, so `way-1` is the way on from the first town (server/src/ai/trip/budget.ts). */
export const fliesThere = (budget: TripBoardData['budget']): boolean => !!budget && (budget.lines.some((l) => l.key === 'flights') || budget.missing.some((m) => m.startsWith('Flights:')));
/** Of the journeys between the two towns of a line, the one it is about: a trip may go the same way twice. */
const legsOfLine = ({ budget, brief }: Pick<BudgetBoard, 'budget' | 'brief'>, key: string, same: TripLeg[]): TripLeg[] => {
  const nth = Number(/^way-(\d+)$/.exec(key)?.[1] ?? 0);
  if (same.length < 2 || !nth) return same;
  const from = [...(fliesThere(budget) ? [] : [brief.origin]), ...brief.stops][nth - 1]?.key;
  const own = same.filter((l) => l.from === from);
  return own.length ? own : same;
};
const withPicks = (line: BudgetLineView, board: BudgetBoard, currency: string, trip: TripWhen, picks: ReadonlySet<string>, hidden: ReadonlySet<string>): BudgetLineView => {
  const { brief } = board;
  const when = isRooms(line) ? bedWhen(trip) : trip;
  const src = (more: string[]) => [...new Set([...more, ...(line.src ?? [])])];
  /** `said`: who and what the picks cost, when they are all the line counts. The words of the plan are about another room or another company. */
  const placed = (sum: Sum, names: string[], price: TripPrice[], said: string, more: Partial<BudgetPick> = {}): BudgetLineView => {
    const { notForMonth: _m, seenFor: _s, uncounted: _u, ...rest } = line;
    const kept = more.part || more.added ? { ...rest, ...(line.notForMonth ? { notForMonth: true as const } : {}), ...(line.seenFor ? { seenFor: line.seenFor } : {}) } : rest;
    const how = more.part || more.added ? line.how : said;
    return { ...kept, how, ...sum, basis: more.part || more.added ? weakest([line.basis, ...price.map((p) => p.basis)]) : weakest(price.map((p) => p.basis)), src: more.part || more.added ? src(price.flatMap((p) => p.src)) : [...new Set(price.flatMap((p) => p.src))], pick: { names, ...more } };
  };
  const kept = (names: string[], why: NonNullable<BudgetPick['kept']>, seenFor?: string): BudgetLineView => ({ ...line, pick: { names, kept: why, ...(seenFor ? { seenFor } : {}) } });

  if (isRooms(line)) {
    const chosen = (board.stays ?? []).filter((s) => picks.has(s.key));
    if (!chosen.length) return line;
    const names = chosen.map((s) => s.name);
    const priced = chosen.filter((s) => s.price?.per === 'night');
    if (!priced.length) return kept(names, 'no price');
    const slept = priced.filter((s) => stopWhen(brief, s.placeKey, when).nights > 0);
    if (!slept.length) return kept(names, 'no night');
    const good = slept.filter((s) => roomFits(s.price!, brief, s.placeKey, when) !== false);
    if (!good.length) return kept(names, 'dates', slept[0].price!.when);
    const nights = Math.max(1, roomNights(brief, when));
    let covered = 0;
    const sum: Sum = { low: 0, high: 0 };
    for (const key of new Set(good.map((s) => s.placeKey))) {
      const own = stopWhen(brief, key, when).nights;
      const here = good.filter((s) => s.placeKey === key).map((s) => forAll(s.price!, board, currency, own));
      if (here.some((h) => !h)) return line;
      covered += own;
      sum.low += Math.min(...here.map((h) => h!.low));
      sum.high += Math.max(...here.map((h) => h!.high));
    }
    const towns = new Set(good.map((s) => s.placeKey));
    const left = Math.max(0, nights - covered) / nights;
    const others = line.key === 'stays' ? sumIn(roomsFor(board, when, towns, hidden)?.parts ?? [], currency, board.rates) : null;
    const said = [nightWords(covered), roomWords(good.map((s) => roomsTaken(brief, s.price!.covers)), good.every((s) => /\bbed in a dorm\b/i.test(s.price!.covers ?? '')))].join(', ');
    return placed({ low: sum.low + (others?.low ?? line.low * left), high: sum.high + (others?.high ?? line.high * left) }, good.map((s) => s.name), good.map((s) => s.price!), said, left > 0 ? { part: true } : {});
  }

  if (line.key === 'tickets' || /\btickets?\b/i.test(line.label)) {
    const inPlan = new Set((board.days ?? []).flatMap((d) => d.items.flatMap((i) => (i.ref ? [i.ref] : []))));
    const more = (board.sights ?? []).filter((s) => picks.has(s.key) && !inPlan.has(s.key) && s.price);
    const sums = more.map((s) => forAll(s.price!, board, currency, when.nights));
    if (!more.length || sums.some((x) => !x)) return line;
    return placed(sums.reduce<Sum>((a, b) => ({ low: a.low + b!.low, high: a.high + b!.high }), { low: line.low, high: line.high }), more.map((s) => s.name), more.map((s) => s.price!), '', { added: true });
  }

  const legs = (board.legs ?? []).filter((l) => l.kind !== 'local');
  const home = brief.origin?.key;
  const place = (key: string, name: string): string => (key === home ? brief.origin!.name : brief.stops.find((s) => s.key === key)?.name ?? name);
  const isAir = line.scales === 'month-flight' || line.key === 'flights';
  // A picked train or bus is no fare of the flights: it has a line of its own (budgetFor).
  const pickOf = (l: TripLeg) => l.options.filter((o) => picks.has(o.key) && (!isAir || o.mode === 'flight')).map((option) => ({ option, leg: l }));
  const homes = legs.filter((l) => l.to === home).flatMap(pickOf);
  const [out, back] = isAir
    ? [legs.filter((l) => l.from === home).flatMap((l) => pickOf(l).map((x) => ({ ...x, option: ticketWith(x.option, homes.map((h) => h.option), l) }))), homes]
    : [legsOfLine(board, line.key, legs.filter((l) => `${place(l.from, l.fromName)} to ${place(l.to, l.toName)}` === line.label)).flatMap(pickOf), []];
  if (!out.length) return line;
  const fits = (x: (typeof out)[number]) => fareFits(x.option.price!, legWhen(brief, x.leg, when).start, when.nights, brief.nights);
  const names = [...new Set(out.map((x) => x.option.name))];
  const priced = out.filter((x) => x.option.price && forAll(x.option.price, board, currency, when.nights));
  if (!priced.length) return kept(names, 'no price');
  const good = priced.filter((x) => fits(x) !== false);
  if (!good.length) return kept(names, 'dates', priced[0].option.price!.when);
  const range = (list: typeof out): Sum => {
    const sums = list.map((x) => forAll(x.option.price!, board, currency, when.nights)!);
    return { low: Math.min(...sums.map((x) => x.low)), high: Math.max(...sums.map((x) => x.high)) };
  };
  const covers = [...new Set(good.map((x) => x.option.price!.covers))];
  const who = [paidBy(good[0].option.price!, brief, when.nights), covers.length === 1 && covers[0]].filter(Boolean).join(', ');
  if (!isAir) return placed(range(good), names, good.map((x) => x.option.price!), good.length === 1 ? wayFor(good[0].option, brief, when.nights)?.how ?? who : `${names.join(' or ')}, ${who}`);
  if (good.every((x) => tripKind(x.option.price!.covers) === 'round')) return placed(range(good), names, good.map((x) => x.option.price!), who);
  // Two singles make a return: the line is for both ways, so both have to be picked and priced.
  const ways = back.filter((x) => x.option.price && fits(x) !== false && tripKind(x.option.price.covers) === 'one' && forAll(x.option.price, board, currency, when.nights));
  if (!ways.length || good.some((x) => tripKind(x.option.price!.covers) !== 'one')) return kept(names, 'one way');
  const [a, b] = [range(good), range(ways)];
  return placed({ low: a.low + b.low, high: a.high + b.high }, [...new Set([...names, ...ways.map((x) => x.option.name)])], [...good, ...ways].map((x) => x.option.price!), `${paidBy(good[0].option.price!, brief, when.nights)}, a single there and a single home`);
};

/** Every way home that is left is half of a ticket they do not fly out on. */
export const HOME_OPEN = 'The way home: no fare for that way alone is on this board';
/** The journeys of the trip as they make them now, for the lines of the sum. */
const waysIn = (board: BudgetBoard, when: TripWhen, currency: string, picks: ReadonlySet<string>, hidden: ReadonlySet<string>) => {
  const { brief } = board;
  const { origin, stops } = brief;
  const legs = (board.legs ?? []).filter((l) => l.kind !== 'local');
  const now = (leg: TripLeg | undefined) => (leg ? wayTaken({ ...board, legs: board.legs ?? [] }, leg, picks, hidden) : null);
  const name = (key: string, said: string): string => [origin, ...stops].find((p) => p?.key === key)?.name ?? said;
  const road = (l: TripLeg, back = false): string => (([a, b]) => (back ? `${b} to ${a}` : `${a} to ${b}`))([name(l.from, l.fromName), name(l.to, l.toName)]);
  const out = origin && legs.find((l) => l.from === origin.key && l.to === stops[0]?.key);
  const home = origin && legs.find((l) => l.to === origin.key);
  const missing: string[] = [];
  /** A price that was only lent may have been there: nobody can say that it was not found. */
  const unpriced = (o: TripOption): string => (o.lent ? 'its price is not on this board now' : 'no price was found');
  /** One line from one or two journeys: `missing` names what has no price, and what has one in money there is no rate for. */
  const line = (was: BudgetLineView, parts: (Counted | null)[], more: Partial<BudgetLineView>, day?: string): BudgetLineView => {
    const priced = parts.filter((x) => x !== null);
    const sums = priced.map((x) => sumIn(x.parts, currency, board.rates));
    const sum = sums.reduce<Sum>((all, x) => ({ low: all.low + (x?.low ?? 0), high: all.high + (x?.high ?? 0) }), { low: 0, high: 0 });
    const foreign = [...new Set(priced.flatMap((x, i) => (sums[i] ? [] : x.parts.map((p) => p.currency).filter((c) => c !== currency))))];
    if (foreign.length) missing.push(`${more.label ?? was.label}: priced in ${foreign.join(' and ')}, and no exchange rate was found`);
    // Nothing to pay, as inside the price of a ticket, is another thing.
    const uncounted = parts.length > 0 && sums.every((x) => !x);
    const { pick: _p, seenFor: _s, notForMonth: _n, ...rest } = was;
    return { ...rest, scales: 'fixed', basis: priced.length ? weakest(priced.map((x) => x.basis)) : was.basis, src: [...new Set(priced.flatMap((x) => x.src))], how: '', ...sum, ...(uncounted ? { uncounted } : {}), ...(day ? { seenFor: day } : {}), ...more };
  };
  const old = (leg: TripLeg | undefined, o: TripOption | null): string | undefined => (leg && o?.price && fareFits(o.price, legWhen(brief, leg, when).start, when.nights, brief.nights) === false ? o.price.when : undefined);

  /** The flights there and home, when they go there on the ground: that way in its place, and the way home with it unless it has a line of its own. */
  const onGround = (was: BudgetLineView, others: readonly TripBudgetLine[]): BudgetLineView | null => {
    const there = now(out);
    if (!out || !there || there.mode === 'flight') return null;
    const label = road(out);
    const back = home && !others.some((l) => l !== was && l.label === road(home)) ? now(home) : undefined;
    const [a, b] = [wayFor(there, brief, when.nights), back && !back.withOut ? wayFor(back, brief, when.nights) : null];
    if (!a) missing.push(`${label} by ${there.name}: ${unpriced(there)}`);
    if (back !== undefined && !b) missing.push(back ? `The way home by ${back.name}: ${unpriced(back)}` : HOME_OPEN);
    const names = [there, ...(b && back ? [back] : [])].filter((o) => picks.has(o.key)).map((o) => o.name);
    return line(was, [a, b], {
      key: 'way-0', label: b ? `${label} and home` : label, how: [a?.how ?? `${there.name}, ${unpriced(there)}`, b && `home by ${b.how}`].filter(Boolean).join('; '), ...(names.length ? { pick: { names } } : {})
    }, old(out, there) ?? (b ? old(home, back ?? null) : undefined));
  };
  /** A line between two places, when they go another way than the plan did and it is not one they picked. */
  const between = (was: BudgetLineView): BudgetLineView | null => {
    const turned = !legs.some((l) => road(l) === was.label);
    const [leg] = legsOfLine(board, was.key, legs.filter((l) => road(l, turned) === was.label));
    if (!leg) return null;
    const [o, plan] = [now(leg), wayTaken({ ...board, legs: board.legs ?? [] }, leg)];
    if (o?.key === plan?.key || (o && picks.has(o.key) && !o.withOut)) return null;
    // A return ticket has already paid for it.
    if (o?.withOut) return line(was, [], { how: `${o.name}, in the price of the way out`, ...(picks.has(o.key) ? { pick: { names: [o.name] } } : {}) });
    const counted = o && wayFor(o, brief, when.nights, turned);
    if (!counted) missing.push(`${was.label}${o ? ` by ${o.name}: ${unpriced(o)}` : ': no price was found'}`);
    return line(was, [counted], { how: counted?.how ?? (o ? `${o.name}, ${unpriced(o)}` : 'no way is left on this board') }, old(leg, o));
  };
  /** They fly there and go home another way than the ticket of the flights: no line of them has its price. */
  const homeApart = (lines: readonly TripBudgetLine[]): void => {
    const [there, back] = [now(out), now(home)];
    if (home && there?.mode === 'flight' && back && back.mode !== 'flight' && !lines.some((l) => l.label === road(home))) missing.push(`The way home by ${back.name}: its price is not in this sum`);
    // Half of a return ticket, and they fly out on another one: the sum has the price of the one they fly out on.
    const outs = back?.withOut ? missingOut(back, { ...board, legs: board.legs ?? [] }, picks, hidden) : [];
    if (outs.length) missing.push(`The way home by ${back!.name}: it is sold only with ${[...new Set(outs.map((o) => o.name))].join(' or ')} out, and that price is not in this sum`);
  };
  return { onGround, between, homeApart, missing };
};

/**
 * The budget on the chosen dates. With `picks`, what they picked stands in its line with its own price, as long as that
 * price is for these dates; `picked` then says what the picks do to the total. What they put away (`hidden`) is in no line,
 * and a journey is counted the way they make it now.
 */
export const budgetFor = (board: BudgetBoard, when: TripWhen, picks: ReadonlySet<string> = NOTHING, hidden: ReadonlySet<string> = NOTHING): BudgetView | null => {
  const { budget, brief } = board;
  if (!budget?.lines.length) return null;
  // A town the trip is too short for is not gone to: neither its rooms nor the ways in and out of it are counted.
  const skipped = tooShortFor(brief, when).map((s) => s.name);
  const goesPast = (l: TripBudgetLine): boolean => /^way-\d+$/.test(l.key) && skipped.some((name) => l.label.startsWith(`${name} to `) || l.label.endsWith(` to ${name}`));
  const kept = skipped.length ? budget.lines.filter((l) => !goesPast(l)) : budget.lines;
  const rateSrc = new Set(board.rates.flatMap((r) => r.src));
  /** Every line for one set of picks. The sum without them says what they add. */
  const linesOf = (mine: ReadonlySet<string>): { lines: BudgetLineView[]; missing: string[] } => {
    const ways = waysIn(board, when, budget.currency, mine, hidden);
    const lines = kept.map((line): BudgetLineView => {
      const way = line.key === 'flights' ? ways.onGround(line, kept) : /^way-\d+$/.test(line.key) ? ways.between(line) : null;
      if (way) return way;
      const moved = lineOn(line, mine, ways.missing);
      return mine.size ? withPicks(moved, board, budget.currency, when, mine, hidden) : moved;
    });
    ways.homeApart(lines);
    return { lines, missing: ways.missing };
  };
  const lineOn = (line: TripBudgetLine, mine: ReadonlySet<string>, missing: string[]): BudgetLineView => {
    // The lines the server adds up itself are added up again. Any other line is moved by its own figure, below.
    const count = (away: ReadonlySet<string>): Counted | null => (line.key === 'flights' ? flightsFor(board, when, away) : line.key === 'stays' ? roomsFor(board, when, NOTHING, away) : null);
    const again = count(hidden);
    if (line.key === 'stays' && again?.missing.length) missing.push(...(roomsFor(board, when, new Set((board.stays ?? []).filter((s) => mine.has(s.key) && s.price?.per === 'night').map((s) => s.placeKey)), hidden) ?? again).missing);
    // Everything with a price is put away: then the figure of the plan is about nothing any more.
    if (!again && hidden.size && count(NOTHING)) {
      missing.push(line.key === 'flights' ? 'Flights: every fare on this board is put away' : `Rooms in ${brief.stops.filter((s) => stopWhen(brief, s.key, bedWhen(when)).nights).map((s) => s.name).join(' and ')}`);
      return { ...line, how: 'nothing with a price is left', low: 0, high: 0, uncounted: true };
    }
    const total = again && sumIn(again.parts, budget.currency, board.rates);
    if (again && total) {
      const { label, basis, how, scales, seenFor, notForMonth } = again;
      return { ...line, label, basis, how, scales, ...total, src: [...new Set([...again.src, ...line.src.filter((k) => rateSrc.has(k))])], ...(seenFor ? { seenFor } : {}), ...(notForMonth ? { notForMonth } : {}) };
    }
    if (line.key === 'tickets' && hidden.size && board.sights) {
      const [all, left] = [ticketsFor(board, when.nights), ticketsFor(board, when.nights, hidden)];
      const sum = left && sumIn(left.parts, budget.currency, board.rates);
      if (all && all.parts.length !== (left?.parts.length ?? 0)) return { ...line, how: left?.parts.length ? left.how : 'no sight with a price is left in the plan', low: sum?.low ?? 0, high: sum?.high ?? 0 };
    }
    if (line.scales === 'fixed') {
      const seenFor = otherDay(line, board, when);
      return seenFor ? { ...line, seenFor } : line;
    }
    const rooms = isRooms(line);
    // They eat there from the day they land. A flight that takes two days leaves fewer of them than there are nights.
    const nights = rooms ? roomNights(brief, when) : line.key === 'food' ? Math.min(when.nights, when.nights + 1 - (when.lands ?? 0)) : when.nights;
    if (!nights) return { ...line, how: 'no night in a room', low: 0, high: 0 };
    const share = nights / Math.max(1, brief.nights);
    // "7 nights, one room" is written for the trip as it was planned.
    const howLong = (n: number): string => line.how.replace(/^\d+ nights?\b/, nightWords(n)).replace(/\bfor \d+ days?\b/, `for ${n} ${n === 1 ? 'day' : 'days'}`);
    if (line.scales === 'nights') {
      const priced = rooms ? (board.stays ?? []).filter((s) => s.price?.per === 'night' && s.price.when) : [];
      const old = priced.length > 0 && priced.every((s) => roomFits(s.price!, brief, s.placeKey, bedWhen(when)) === false) ? priced[0].price!.when : undefined;
      const slept = rooms ? Math.max(1, Math.round(Number(/^\d+/.exec(line.how)?.[0] ?? nights) * share)) : nights;
      return { ...line, how: howLong(slept), low: line.low * share, high: line.high * share, ...(old ? { seenFor: old } : {}) };
    }
    const what = line.scales === 'month-flight' ? 'flight' : 'stay';
    const stretch = what === 'stay' ? share : 1;
    const price = priceOn(board, what, when);
    const times = price ? timesPaid(price, brief, nights) : null;
    const low = price && times !== null ? convert(price.low * times, price.currency, budget.currency, board.rates) : null;
    const high = price && times !== null ? convert((price.high ?? price.low) * times, price.currency, budget.currency, board.rates) : null;
    if (low === null || high === null || !price) return { ...line, how: plainCovers(rooms ? howLong(nights) : line.how), low: line.low * stretch, high: line.high * stretch, notForMonth: true };
    // The server's sentence is about the price it used; any other price brings its own words.
    const same = !price.stale && Math.abs(low - line.low) < 0.5 && Math.abs(high - line.high) < 0.5;
    return { ...line, how: same ? line.how : howFor(price, brief, nights), low, high, basis: price.basis, src: price.src, ...(price.stale ? { seenFor: price.when } : {}) };
  };
  const { lines, missing: open } = linesOf(picks);
  const low = lines.reduce((sum, l) => sum + l.low, 0);
  const high = lines.reduce((sum, l) => sum + l.high, 0);
  const more = picks.size ? low - linesOf(NOTHING).lines.reduce((sum, l) => sum + l.low, 0) : 0;
  const asked = brief.budget;
  const amount = asked ? convert(asked.amount * (asked.per === 'person' ? people(brief) : 1), asked.currency, budget.currency, board.rates) : null;
  // Which towns have no price for a room goes by the nights there now: another flight or a shorter stay moves them. What the plan said of it is not said twice.
  const again = budget.lines.some((l) => l.key === 'stays') && !!roomsFor(board, when, NOTHING, hidden);
  const planned = budget.missing.filter((m) => !(again && ROOMS_OPEN.test(m) && !open.includes(m)));
  const missing = [...new Set([...(kept.length < budget.lines.length ? [`The way past ${skipped.join(' and ')}`] : []), ...open.filter((m) => !planned.includes(m)), ...planned])];
  const without = bigParts({ lines, missing });
  return {
    currency: budget.currency, lines, low, high, missing,
    ...(amount !== null ? { limit: { amount, left: amount - high, verdict: high <= amount ? 'under' : low <= amount ? 'close' : 'over', ...(without.length ? { without } : {}) } as const } : {}),
    ...(Math.abs(more) >= 0.5 ? { picked: more } : {})
  };
};

// -------------------------------------------------------------- events ------

/** The dates an event has around the trip (a yearly one is placed in the trip's years). */
const datesOf = (e: TripEvent, year: number): { from: string; to: string } | null => {
  if (!e.yearly) return isDay(e.from) && isDay(e.to) ? { from: e.from, to: e.to } : null;
  const from = `${year}-${e.from}`;
  const to = e.to < e.from ? `${year + 1}-${e.to}` : `${year}-${e.to}`;
  return isDay(from) && isDay(to) ? { from, to } : null;
};

export interface EventView extends TripEvent {
  /** This time around, as full days. */
  on: { from: string; to: string };
}

/** What happens during the stay, in order. */
export const eventsFor = (events: TripEvent[], when: TripWhen): EventView[] => {
  const end = endOf(when);
  const year = Number(when.start.slice(0, 4));
  const out: EventView[] = [];
  for (const e of events) {
    for (const y of e.yearly ? [year - 1, year, year + 1] : [year]) {
      const on = datesOf(e, y);
      if (on && on.from <= end && on.to >= when.start) {
        out.push({ ...e, on });
        break;
      }
    }
  }
  return out.sort((a, b) => a.on.from.localeCompare(b.on.from));
};

export const moodFor = (moods: TripMonthMood[], when: TripWhen): TripMonthMood | null => {
  const month = Number(when.start.slice(5, 7));
  return moods.find((m) => m.month === month) ?? null;
};

// ---------------------------------------------------------------- view ------

export interface TripView {
  when: TripWhen;
  end: string;
  month: string;
  climate: ClimateView[];
  /** At the first stop. */
  daylight: number | null;
  flight: MonthPriceView | null;
  /** The fare the sum of the trip begins with: read for these very days, else the month's. Two dates are compared by it. */
  fare: MonthPriceView | null;
  stay: MonthPriceView | null;
  budget: BudgetView | null;
  events: EventView[];
  mood: TripMonthMood | null;
  /** The day they land at the first stop. `when.lands` holds it too, so everything counted from `when` follows it. */
  landing?: Landing;
}

/** Everything the board shows for one choice of dates, with what they picked and what they put away when it is given. */
export const tripView = (board: TripBoardData, choice: TripWhen, picks?: ReadonlySet<string>, hidden?: ReadonlySet<string>): TripView => {
  const { when, landing } = onTheirWays(board, clampWhen(board.brief, choice), picks, hidden);
  const first = board.brief.stops[0];
  const month = monthOf(when.start);
  const flight = priceOn(board, 'flight', when);
  return {
    when,
    end: endOf(when),
    month,
    // A town the trip is too short for has no days there, so it has no weather either.
    climate: board.brief.stops.map((s) => (nightless(board.brief, s.key, when) === 'short' ? null : climateFor(board, s.key, stopWhen(board.brief, s.key, when)))).filter((c): c is ClimateView => !!c),
    daylight: first ? daylightHours(first.lat, when.start) : null,
    flight,
    // Without a fare of their own days, what the month costs, which may be for a cheaper day.
    fare: fareRead(board, when, flight) ?? flight,
    stay: priceOn(board, 'stay', when),
    budget: budgetFor(board, when, picks, hidden),
    events: eventsFor(board.events, when),
    mood: moodFor(board.moods, when),
    ...(landing ? { landing } : {})
  };
};

// ------------------------------------------------------------- compare ------

export interface TripDiff {
  what: 'flight' | 'stay' | 'total' | 'high' | 'low' | 'rain' | 'daylight' | 'nights';
  a: number;
  b: number;
  /** b minus a. */
  change: number;
  unit: 'money' | 'celsius' | 'days' | 'hours' | 'nights';
  currency?: string;
  /** False when a and b are known in different ways ("published" against "reported"): shown with a caution. */
  like: boolean;
}

/** What changes between two choices of dates. Only figures both dates really have are compared. */
export const compareViews = (board: TripBoardData, a: TripView, b: TripView): TripDiff[] => {
  const out: TripDiff[] = [];
  const push = (d: Omit<TripDiff, 'change'>) => out.push({ ...d, change: d.b - d.a });
  for (const what of ['flight', 'stay'] as const) {
    const [pa, pb] = what === 'flight' ? [a.fare, b.fare] : [a.stay, b.stay];
    if (!pa || !pb || pa.per !== pb.per) continue;
    const moved = convert(pb.low, pb.currency, pa.currency, board.rates);
    if (moved === null) continue;
    push({ what, a: pa.low, b: moved, unit: 'money', currency: pa.currency, like: pa.basis === pb.basis && pa.covers === pb.covers && !pa.stale && !pb.stale });
  }
  // A total is only a comparison when every line that moves with the month could be moved, on both sides.
  const moved = (v: TripView) => !!v.budget && v.budget.lines.every((l) => !l.notForMonth);
  if (moved(a) && moved(b)) {
    const there = new Map(b.budget!.lines.map((l) => [l.key, l]));
    // A fare or a room seen for other dates stands on both sides with the same figure: what it would cost is not known on either.
    const like = a.budget!.lines.length === there.size && a.budget!.lines.every((l) => l.basis === there.get(l.key)?.basis && l.seenFor === there.get(l.key)?.seenFor && !(l.seenFor && BIG_PART.test(l.label)));
    push({ what: 'total', a: a.budget!.low, b: b.budget!.low, unit: 'money', currency: a.budget!.currency, like });
  }
  const [ca, cb] = [a.climate[0], b.climate[0]];
  if (ca && cb && ca.placeKey === cb.placeKey) {
    const like = ca.from === cb.from;
    push({ what: 'high', a: ca.highC.mid, b: cb.highC.mid, unit: 'celsius', like });
    push({ what: 'low', a: ca.lowC.mid, b: cb.lowC.mid, unit: 'celsius', like });
    push({ what: 'rain', a: ca.wetDays, b: cb.wetDays, unit: 'days', like: like && a.when.nights === b.when.nights });
  }
  if (a.daylight !== null && b.daylight !== null) push({ what: 'daylight', a: a.daylight, b: b.daylight, unit: 'hours', like: true });
  if (a.when.nights !== b.when.nights) push({ what: 'nights', a: a.when.nights, b: b.when.nights, unit: 'nights', like: true });
  return out.filter((d) => Math.abs(d.change) > 1e-9);
};

// ------------------------------------------------------------- suggest ------

export interface TripSuggestion {
  kind: 'cheapest' | 'weather' | 'quiet';
  when: TripWhen;
  /** The figures behind it, for the words on the chip. */
  month: string;
  price?: TripMonthPrice;
  climate?: ClimateView;
  /** Weather: what the chosen dates have at the same place, for the words beside it. */
  than?: ClimateView;
  /** Weather on a trip with several stops, when only this one gains by it. */
  placeKey?: string;
  /** The chosen dates are already about as good as any, or already cost less. Nothing to press. */
  already?: true;
  /** Cheapest: the fare read for the chosen dates, when no month is expected to be lower. */
  own?: MonthPriceView;
}

/**
 * How pleasant a stay is likely to be, 0 to 1: dry days count most, then days that are neither cold nor hot.
 * Full marks for a typical high of 16 to 27 degrees, none at 0 or 40.
 */
export const comfortOf = (c: Pick<ClimateView, 'highC' | 'wetShare'>): number => {
  const t = c.highC.mid;
  const warmth = t < 16 ? Math.max(0, t / 16) : t > 27 ? Math.max(0, 1 - (t - 27) / 13) : 1;
  return Math.round((0.6 * (1 - c.wetShare) + 0.4 * warmth) * 1000) / 1000;
};

/** How much better a stay has to be before it is worth moving a trip for: about one dry day in ten. */
const CLEAR_GAIN = 0.05;

/**
 * Dates worth jumping to. A suggestion appears only when the board can really compare the months. With `now`, the
 * weather is held against the chosen dates: it is offered when the gain is clear, and else the board says so.
 */
export const suggestWhen = (board: TripBoardData, nights = board.brief.nights, now?: TripWhen): TripSuggestion[] => {
  const { brief } = board;
  const range = startRange(brief, nights);
  const months = monthsBetween(range.from, range.to);
  const inMonth = (month: string): TripWhen => {
    const mid = `${month}-10`;
    return clampWhen(brief, { start: mid < range.from ? range.from : mid > range.to ? range.to : mid, nights });
  };
  const out: TripSuggestion[] = [];

  // Cheapest: at least two months priced in the same way, or there is nothing to be cheaper than.
  const priced = months.map((m) => ({ month: m, price: priceForMonth(board.monthPrices, 'flight', m) })).filter((p): p is { month: string; price: TripMonthPrice } => !!p.price);
  const groups = new Map<string, typeof priced>();
  for (const p of priced) {
    const key = [p.price.basis, p.price.currency, p.price.per, p.price.covers ?? ''].join('|');
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const best = [...groups.values()].sort((a, b) => b.length - a.length)[0];
  if (best && best.length > 1) {
    const low = best.reduce((x, y) => (y.price.low < x.price.low ? y : x));
    const dearest = Math.max(...best.map((p) => p.price.low));
    // A month nobody should move to: the fare found for their own days is lower than the lowest month. What their month
    // costs is no fare of theirs: it may be for its cheapest day.
    const mine = now ? fareRead(board, now, low.price) : null;
    const own = mine && mine.low < low.price.low ? mine : null;
    if (low.price.low < dearest) out.push({ kind: 'cheapest', when: inMonth(low.month), month: low.month, price: low.price, ...(own ? { own, already: true as const } : {}) });
  }

  // Weather: the best stay of the whole window, a week at a time, every stop weighed by its nights.
  const known = brief.stops.filter((s) => board.climate.some((c) => c.placeKey === s.key) && nightless(brief, s.key, { ...(now ?? { start: range.from }), nights: clampNights(nights) }) !== 'short');
  const weigh = (when: TripWhen, forecast: TripBoardData['forecast'] = []) => {
    const stops = known.map((s) => {
      const own = stopWhen(brief, s.key, when);
      const climate = climateFor({ climate: board.climate, forecast }, s.key, own);
      // A town they are in for a day counts for that day.
      return climate && { climate, nights: Math.max(1, own.nights), score: comfortOf(climate) };
    });
    if (!stops.length || stops.some((s) => !s)) return null;
    const list = stops as NonNullable<(typeof stops)[number]>[];
    return { when, list, score: list.reduce((a, s) => a + s.score * s.nights, 0) / list.reduce((a, s) => a + s.nights, 0) };
  };
  if (known.length) {
    let top: NonNullable<ReturnType<typeof weigh>> | null = null;
    for (let d = range.from; d <= range.to; d = addDays(d, 7)) {
      const one = weigh({ start: d, nights: clampNights(nights), ...(now?.lands ? { lands: now.lands } : {}) });
      if (one && (!top || one.score > top.score)) top = one;
    }
    const mine = now ? weigh(now) : null;
    if (top) {
      const when = { start: top.when.start, nights: top.when.nights };
      const base = { kind: 'weather' as const, when, month: monthOf(when.start) };
      if (!mine) out.push({ ...base, climate: top.list[0].climate });
      else if (top.score - mine.score < CLEAR_GAIN) out.push({ ...base, climate: top.list[0].climate, already: true });
      else {
        // The words are about the stop that gains most; it is named when the others hardly gain.
        const gains = top.list.map((s, i) => s.score - mine.list[i].score);
        const most = gains.indexOf(Math.max(...gains));
        const alone = gains.every((g, i) => i === most || g < CLEAR_GAIN / 2);
        out.push({ ...base, climate: top.list[most].climate, than: mine.list[most].climate, ...(alone && known.length > 1 ? { placeKey: known[most].key } : {}) });
      }
    }
  }

  const quiet = months.find((m) => board.moods.find((x) => x.month === Number(m.slice(5)))?.crowds === 'quiet');
  if (quiet) out.push({ kind: 'quiet', when: inMonth(quiet), month: quiet });
  return out;
};
