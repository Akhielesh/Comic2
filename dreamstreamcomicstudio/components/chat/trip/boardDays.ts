// The day plan on real dates. The plan is written as day 1, day 2, day 3; the slider gives each one a date, so what is
// true of that date can be said on the day itself: a place that is closed on a Monday, a public holiday, the forecast
// once there is one. Facts are looked up on the item the plan points at and never repeated here.
import type { TripBoardData, TripDay, TripDayItem, TripFood, TripForecastDay, TripImage, TripLeg, TripLink, TripMode, TripOption, TripPart, TripPlace, TripPoint, TripPrice, TripSight, TripStay } from '../../../shared/trip/types';
import { legBetween, wayTaken } from '../../../shared/trip/way';
import { addDays, eventsFor, movesOf, plannedDays, type EventView, type TripView } from '../../../shared/trip/when';
import type { TripEdits } from './contract';
import { formatClock, formatDay, formatMinutes, formatSpan, formatTimes } from './format';
import { formatSpans, hoursOn, type Span } from './hours';
import { datedLinks, legLinks, type DatedLink } from './listModel';

export const PART_WORDS: Record<TripPart, string> = { morning: 'Morning', midday: 'Midday', afternoon: 'Afternoon', evening: 'Evening' };
const PART_ORDER: readonly TripPart[] = ['morning', 'midday', 'afternoon', 'evening'];

/** "18 min by car". */
export const MODE_WORDS: Record<TripMode, string> = {
  flight: 'by plane', train: 'by train', bus: 'by bus', shuttle: 'by shuttle', taxi: 'by taxi', rideshare: 'by ride share', car: 'by car', ferry: 'by ferry', metro: 'by metro', walk: 'on foot', bike: 'by bike'
};

export interface DayItemView {
  item: TripDayItem;
  /** What a mark or a note is kept under: the thing itself when there is one, so a pick here is a pick everywhere. */
  key: string;
  sight?: TripSight;
  food?: TripFood;
  stay?: TripStay;
  leg?: TripLeg;
  /** For a leg: the way the trip goes by, their pick first. */
  option?: TripOption;
  /** When in the day. A ticket's own clock knows it better than the plan, and so does a suggested hour. */
  part: TripPart;
  /** What it is called on the line: the place itself when the plan's title is only "Dinner: " and its name. */
  title: string;
  /** "Dinner", "Lunch": said once, before the name. */
  meal?: string;
  /** The plan's own words, unless the line already says them. */
  note?: string;
  /** The real name, when the plan calls it something else ("Lunch in Chiado"). */
  name?: string;
  kind?: string;
  minutes?: number;
  price?: TripPrice;
  image?: TripImage;
  why?: string;
  book?: TripPoint;
  links: DatedLink[];
  src: string[];
  /** Hours on this very day. `closed` is a real problem with the plan. */
  hours?: { text: string; closed?: true };
  /** The clocks on the ticket: "11:35 PM to 1:15 PM next day". Only while the ticket is for this very day. */
  clock?: string;
  /** A suggestion worked out from the opening hours, the length of a visit and the way between: "9:30 AM to 10:30 AM". */
  time?: string;
}

export interface DayView {
  /** 1 is the day they leave home. */
  n: number;
  date: string;
  day: TripDay;
  place?: TripPlace;
  events: EventView[];
  forecast?: TripForecastDay;
  /** They are on the way on this day, in the air or on the `ground`, and arrive on the one named. `stuck`: something is planned there all the same. */
  air?: { until: string; stuck?: true; ground?: true };
  items: DayItemView[];
  /** Put away by the person: still here, one press from coming back. */
  away: DayItemView[];
}

export type DayRow =
  | { kind: 'day'; day: DayView }
  /** Days of the trip nobody planned yet, joined while they follow each other. */
  | { kind: 'free'; from: number; to: number; dates: [string, string]; homeDay: boolean };

export interface DayPlan {
  rows: DayRow[];
  /** Planned days that no longer fit, because the trip was made shorter. */
  over: TripDay[];
  /** How many planned stops are closed on their day. */
  closed: number;
  /** At least one stop carries a suggested time, so the plan says where such times come from. */
  timed: boolean;
}

const sameWords = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

const hoursFor = (raw: string | undefined, date: string, board: TripBoardData, placeKey: string): DayItemView['hours'] => {
  if (!raw) return undefined;
  const day = hoursOn(raw, { start: date, nights: 0 }, board, placeKey)?.days[0];
  // Hours in a form nobody can be sure about are shown as they were published.
  if (!day) return { text: `Hours as published: ${raw}` };
  if (!day.spans.length) return { text: day.holiday ? `Closed on ${day.holiday}` : `Closed on ${formatDay(date, 'weekday')}`, closed: true };
  if (day.unsure) return { text: `Usually ${formatSpans(day.spans)}, but this is ${day.holiday}: check first` };
  return { text: formatSpans(day.spans) === 'all day' ? 'Open all day' : `Open ${formatSpans(day.spans)}` };
};

/**
 * The plan's note opens with the way and its time ("TAP, 2 h 20 min. You land the next day."). The line above it says both
 * already, and for the way they picked, which may be another one: then the note is not about their journey at all.
 */
const journeyNote = (note: string, ways: readonly TripOption[], option: TripOption): string => {
  if (note.startsWith(option.name)) return note.slice(option.name.length).replace(/^(?:, (?:about )?\d[\dhmin ]*)?(?:\.\s*|$)/, '');
  return ways.some((w) => note.startsWith(w.name)) ? '' : note;
};

const viewItem = (item: TripDayItem, date: string, board: TripBoardData, view: TripView, edits: Pick<TripEdits, 'picked' | 'hidden'>): DayItemView => {
  const ref = item.ref;
  const base = { item, part: item.part, title: item.title, ...(item.note ? { note: item.note } : {}), key: ref ?? item.key, links: [] as DatedLink[], src: [] as string[] };
  if (!ref) return base;
  const onDay = { start: date, nights: 1 };
  const links = (list: TripLink[]) => datedLinks(list, onDay, board.brief, view.when);

  const sight = board.sights.find((s) => s.key === ref);
  if (sight) {
    return {
      ...base, sight, kind: sight.kind, minutes: sight.minutes, price: sight.price, image: sight.image, why: sight.why, book: sight.bookAhead, links: links(sight.links), src: sight.src,
      hours: hoursFor(sight.hours, date, board, sight.placeKey), ...(sameWords(sight.name, item.title) ? {} : { name: sight.name })
    };
  }
  const food = board.food.find((f) => f.key === ref);
  if (food) {
    const meal = MEAL_TITLE.exec(item.title);
    const own = meal && sameWords(meal[2], food.name) ? { title: food.name, meal: meal[1] } : {};
    // The line says itself that nobody knows whether this kitchen fits.
    const { note, ...rest } = base;
    return {
      ...rest, ...own, ...(note && !(food.match === 'ask' && ASKS_FIRST.test(note)) ? { note } : {}), food, kind: food.cuisine, price: food.price, image: food.image, links: links(food.links), src: food.src, hours: hoursFor(food.hours, date, board, food.placeKey),
      ...(own.title || sameWords(food.name, item.title) ? {} : { name: food.name })
    };
  }
  const stay = board.stays.find((s) => s.key === ref);
  if (stay) {
    return { ...base, stay, kind: stay.kind, price: stay.price, image: stay.image, links: [], src: stay.src, ...(sameWords(stay.name, item.title) ? {} : { name: stay.name }) };
  }
  const leg = board.legs.find((l) => l.key === ref);
  if (leg) {
    const option = wayTaken(board, leg, edits.picked, edits.hidden);
    const { note: written, ...rest } = base;
    // The leg itself cannot be picked, only a way of doing it: the marks stay on the plan's own item. With no way left the
    // journey is open, and what the plan says of its own way is not about theirs.
    if (!option) return { ...rest, ...(written && !leg.options.some((o) => written.startsWith(o.name)) ? { note: written } : {}), key: item.key, leg };
    const note = written && journeyNote(written, leg.options, option);
    return { ...rest, ...(note ? { note } : {}), key: item.key, leg, option, name: option.name, minutes: option.minutes, price: option.price, ...(option.departs?.slice(0, 10) === date && option.arrives ? { clock: formatTimes(option.departs, option.arrives), part: partOf(option.departs) ?? item.part } : {}), links: legLinks(option, leg, view.when, board.brief), src: option.src };
  }
  return base;
};

/** The plan's own words beside a bed nobody chose yet. */
const NOT_CHOSEN = /^One place to stay here\. Pick another and the plan still holds\.\s*/;
/**
 * The bed they picked in a town stands in the plan where the plan's own was. The way to it and the way on from it were
 * measured from the other one, so neither is said.
 */
const withTheirBeds = (items: readonly TripDayItem[], board: TripBoardData, picked: ReadonlySet<string>): TripDayItem[] => {
  const planned = items.map((item) => (item.kind === 'stay' ? board.stays.find((s) => s.key === item.ref) : undefined));
  const theirs = planned.map((p) => {
    const chosen = p ? board.stays.filter((s) => s.placeKey === p.placeKey && picked.has(s.key)) : [];
    return chosen.length === 1 ? chosen[0] : undefined;
  });
  const moved = (at: number): boolean => !!theirs[at] && theirs[at] !== planned[at];
  return items.map((item, at) => {
    const bed = theirs[at];
    const { hop, note: written, ...rest } = item;
    const note = bed ? written?.replace(NOT_CHOSEN, '') : written;
    return {
      ...rest, ...(note ? { note } : {}), ...(hop && !moved(at) && !moved(at - 1) ? { hop } : {}),
      ...(bed && moved(at) ? { ref: bed.key, title: bed.name } : {})
    };
  });
};

// -------------------------------------------------------------- times ------

const MEAL_TITLE = /^(Breakfast|Lunch|Dinner): (.+)$/;
const ASKS_FIRST = /ask first/i;
const LANDS_NEXT = /^you land the next day\b[^.]*\.?$/i;

/** The earliest a part of the day begins. */
const STARTS: Record<TripPart, number> = { morning: 9 * 60, midday: 12 * 60 + 15, afternoon: 13 * 60 + 30, evening: 19 * 60 };
const MEAL = 75;
/** Kept free for a visit nobody gives a length for. */
const VISIT = 60;
/** Nothing is suggested to begin later than this, and nobody is asked to wait longer for a door to open. */
const LATEST = 21 * 60 + 30;
/** Nobody calls it lunch when it begins after this. */
const LAST_LUNCH = 15 * 60 + 30;
const WAIT = 150;
/** The part of the day a clock falls in. Nobody calls three at night a part of their day, so the plan keeps its own word. */
const partOf = (local: string): TripPart | null => partAt(minutesOf(local));
const partAt = (at: number): TripPart | null => (at < 5 * 60 ? null : at < 12 * 60 ? 'morning' : at < STARTS.afternoon ? 'midday' : at < 18 * 60 ? 'afternoon' : 'evening');
const quarter = (n: number): number => Math.ceil(n / 15) * 15;
const minutesOf = (local: string): number => Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
/** From landing to the first thing in town, and from the last thing to the gate. */
const AFTER = (mode: TripMode): number => (mode === 'flight' ? 90 : 30);
const BEFORE = (mode: TripMode): number => (mode === 'flight' ? 180 : 45);

/**
 * When each stop of a day could be, in the plan's own order. A suggestion and nothing more: it starts from the opening
 * hours of that very day, keeps the time a visit needs and adds the measured way between two stops. Nothing is said for a
 * stop that would not fit before it closes, on a day they fly without a known hour, or after such a gap.
 */
export const dayTimes = (day: Pick<DayView, 'date' | 'items' | 'air'>, board: TripBoardData, placeKey: string | undefined, landed: number | 'unknown' | null): Map<string, Span | { from: number }> => {
  const out = new Map<string, Span | { from: number }>();
  if (day.air || landed === 'unknown') return out;
  const leaves = day.items.find((i) => i.leg && i.option && i.leg.to === board.brief.origin?.key);
  if (leaves && !leaves.clock) return out;
  /** The last minute before the next journey of the day, when its ticket says so. */
  const until = (n: number): number => {
    const next = day.items.slice(n + 1).find((i) => i.leg);
    return next?.clock && next.option?.departs ? minutesOf(next.option.departs) - BEFORE(next.option.mode) : Infinity;
  };
  let at: number | null = landed;
  /** The last hour that was known: a journey without a clock does not begin before it. */
  let known = 0;
  let part: TripPart | null = null;
  for (const [n, v] of day.items.entries()) {
    if (v.part !== part) {
      part = v.part;
      at = Math.max(at ?? known, STARTS[part]);
    }
    if (v.leg) {
      const { option } = v;
      known = at ?? known;
      // On the road without a known hour: the day is picked up again in its next part.
      at = v.clock && option?.arrives?.slice(0, 10) === day.date ? minutesOf(option.arrives) + AFTER(option.mode) : null;
      // Over the date line they are there hours before they left, and lunch is still at noon.
      if (at !== null) part = null;
      continue;
    }
    if ((!v.sight && !v.food) || v.hours?.closed || at === null) continue;
    const raw = v.sight?.hours ?? v.food?.hours;
    const spans = raw ? hoursOn(raw, { start: day.date, nights: 0 }, board, v.sight?.placeKey ?? v.food?.placeKey ?? placeKey)?.days[0]?.spans : undefined;
    const needs = v.food ? MEAL : v.minutes ?? VISIT;
    const early = at + (v.item.hop?.minutes ?? 0);
    // There are hours and nobody can say what they are on this day: the visit keeps its room, and no clock is put on it.
    if (raw && !spans) {
      at = early + needs;
      continue;
    }
    const from = spans ? spans.map((s) => quarter(Math.max(early, s.from))).find((t, i) => t + (v.food ? 60 : needs) <= spans[i].to) : quarter(early);
    if (from === undefined || from > (v.meal === 'Lunch' ? LAST_LUNCH : LATEST) || from - early > WAIT || from + needs > until(n)) continue;
    out.set(v.item.key, v.sight?.minutes ? { from, to: from + needs } : { from });
    at = from + needs;
  }
  return out;
};

/** What belongs to a town stands after the way into it and before the way out of it, whatever part of the day the ticket they picked leaves in. */
const roundTheirWays = (items: DayItemView[], stops: readonly TripPlace[], origin?: string): DayItemView[] => {
  const name = (key: string | undefined) => stops.find((s) => s.key === key)?.name ?? key;
  const town = (i: DayItemView): string | undefined => name((i.sight ?? i.food ?? i.stay)?.placeKey);
  const out = [...items];
  for (const way of items.filter((i) => i.leg && i.leg.kind !== 'local')) {
    const [from, to] = [name(way.leg!.from), name(way.leg!.to)];
    if (from === to) continue;
    // Going home is the last thing of all, whatever town the rest is in.
    const home = way.leg!.to === origin;
    const isFirst = (i: DayItemView): boolean => (home ? !!town(i) || !!i.leg : town(i) === from);
    const isLater = (i: DayItemView): boolean => !home && town(i) === to;
    const at = out.indexOf(way);
    const [before, after] = [out.slice(0, at), out.slice(at + 1)];
    out.splice(0, out.length, ...before.filter((i) => !isLater(i)), ...after.filter(isFirst), way, ...before.filter(isLater), ...after.filter((i) => !isFirst(i)));
  }
  return out;
};

const timeWords = (time: Span | { from: number }): string => ('to' in time && time.to < 1440 ? formatSpans([time]) : formatClock(time.from));

/** The plan is still a first order: its stops may yet change places, so no clock is put on them. */
export const daysDraft = (board: Pick<TripBoardData, 'status' | 'days'>): boolean => board.days.length > 0 && board.status.some((s) => s.key === 'days' && (s.state === 'working' || s.state === 'waiting'));

export const dayPlan = (board: TripBoardData, view: TripView, edits: Pick<TripEdits, 'picked' | 'hidden'>): DayPlan => {
  const { when } = view;
  const last = when.nights + 1;
  const { days: planned, over } = plannedDays(board, when, edits.picked, edits.hidden);
  const rows: DayRow[] = [];
  let next = 1;
  let closed = 0;
  let timed = false;
  const draft = daysDraft(board);
  const moves = movesOf(board.brief, when) ?? [{ go: 0, there: when.lands ?? 0 }];
  /** They go to this stop on the ground, so nobody is in the air. */
  const byGround = (at: number): boolean => {
    const [from, to] = [at ? board.brief.stops[at - 1] : board.brief.origin, board.brief.stops[at]];
    const leg = from && legBetween(board.legs, from.key, to.key);
    const way = leg && wayTaken(board, leg, edits.picked, edits.hidden);
    return !!way && way.mode !== 'flight';
  };
  // The hour somebody arrives somewhere on a day, by the tickets of the plan.
  const arrivals = new Map<string, number>();
  const free = (from: number, to: number) => {
    if (to < from || !board.days.length) return;
    rows.push({ kind: 'free', from, to, dates: [addDays(when.start, from - 1), addDays(when.start, to - 1)], homeDay: from === last });
  };
  for (const day of planned) {
    free(next, day.n - 1);
    next = Math.max(next, day.n + 1);
    const date = addDays(when.start, day.n - 1);
    const all = roundTheirWays(
      withTheirBeds(day.items, board, edits.picked)
        .map((item, at) => ({ item: viewItem(item, date, board, view, edits), at }))
        .sort((a, b) => PART_ORDER.indexOf(a.item.part) - PART_ORDER.indexOf(b.item.part) || a.at - b.at)
        .map(({ item }) => item),
      board.brief.stops, board.brief.origin?.key
    );
    const items = all.filter((i) => !edits.hidden.has(i.key));
    closed += items.filter((i) => i.hours?.closed).length;
    for (const { clock, option } of items) if (clock && option?.arrives) arrivals.set(option.arrives.slice(0, 10), minutesOf(option.arrives) + AFTER(option.mode));
    // The day they set out from home is on the way from its first hour. Leaving another town they were still there that day.
    const flying = moves.findIndex((m) => day.n > m.go && day.n <= m.there);
    const stuck = items.some((i) => (i.sight || i.food || i.stay || (i.item.kind === 'free' && flying === 0)) && (flying === 0 || day.n > moves[flying]?.go + 1 || (i.sight ?? i.food ?? i.stay)?.placeKey === board.brief.stops[flying]?.key));
    const air: DayView['air'] = flying === 0 || (flying > 0 && (stuck || day.n > moves[flying].go + 1))
      ? { until: addDays(when.start, moves[flying].there), ...(stuck ? { stuck: true as const } : {}), ...(byGround(flying) ? { ground: true as const } : {}) } : undefined;
    // The night flight lands on this day: without its hour nobody knows where the day begins.
    const landed = moves.some((m) => m.there > m.go && day.n === m.there + 1) ? arrivals.get(date) ?? 'unknown' : null;
    // The line over the day says already when they land.
    if (air) for (const i of items) if (i.leg && i.note && LANDS_NEXT.test(i.note)) delete i.note;
    if (!draft) {
      for (const [key, time] of dayTimes({ date, items, ...(air ? { air } : {}) }, board, day.placeKey, landed)) {
        const stop = items.find((i) => i.item.key === key)!;
        stop.time = timeWords(time);
        stop.part = partAt(time.from) ?? stop.part;
        timed = true;
      }
      // The words beside the stops follow the clocks and never go back: no midday after an afternoon.
      let so = 0;
      for (const i of items) {
        so = Math.max(so, PART_ORDER.indexOf(i.part));
        i.part = PART_ORDER[so];
      }
    }
    // A feast of one town is not told in the air, nor on the way home from another town.
    const town = day.placeKey ?? (day.n === last ? board.brief.stops.at(-1)?.key : undefined);
    rows.push({
      kind: 'day',
      day: {
        n: day.n, date, day, ...(air ? { air } : {}),
        place: board.brief.stops.find((s) => s.key === day.placeKey),
        events: eventsFor(board.events, { start: date, nights: 0 }).filter((e) => !e.placeKey || (air ? false : !town || e.placeKey === town)),
        forecast: board.forecast.find((f) => f.date === date && f.placeKey === day.placeKey),
        items,
        away: all.filter((i) => edits.hidden.has(i.key))
      }
    });
  }
  free(next, last);
  return { rows, over, closed, timed };
};

/** "18 min by car, 7.4 km". */
export const hopWords = (hop: NonNullable<TripDayItem['hop']>): string => {
  const km = hop.km >= 10 ? Math.round(hop.km) : Math.round(hop.km * 10) / 10;
  return `${formatMinutes(hop.minutes)} ${MODE_WORDS[hop.mode]}${km > 0 ? `, ${km} km` : ''}`;
};

// ------------------------------------------------------- asking in chat ------

/** What a person asks of one day most often. The words go into the sentence as they are. */
export const DAY_ASKS = [
  { label: 'Slow it down', ask: 'slow it down, with fewer stops and more time at each' },
  { label: 'Fit more in', ask: 'fit in one or two more things worth seeing near the ones already there' },
  { label: 'Make it work in rain', ask: 'make it work if it rains, with indoor places first' },
  { label: 'Avoid the crowds', ask: 'pick quieter places or quieter hours' }
] as const;

const KEEP = 'Keep the other days as they are.';
const tripName = (board: Pick<TripBoardData, 'brief'>): string => `my trip "${board.brief.title}"`;
const end = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

/** A whole sentence, because the chat sends it as it is: which trip, which day, what is on it, what to change. */
export const askForDay = (board: Pick<TripBoardData, 'brief'>, day: DayView, ask: string): string => {
  const on = day.items.map((i) => i.item.title).join(', ');
  const where = day.place ? ` in ${day.place.name}` : '';
  return `Change day ${day.n} of ${tripName(board)}, ${formatDay(day.date, 'weekday')}${where}: ${end(ask.trim())}${on ? ` It has ${on} now.` : ''} ${KEEP}`;
};

export const askForFree = (board: Pick<TripBoardData, 'brief'>, row: Extract<DayRow, { kind: 'free' }>): string => {
  const days = row.from === row.to ? `day ${row.from}` : `days ${row.from} to ${row.to}`;
  return `Plan ${days} of ${tripName(board)}, ${row.from === row.to ? formatDay(row.dates[0], 'weekday') : formatSpan(...row.dates)}. ${KEEP}`;
};

export const askForFit = (board: Pick<TripBoardData, 'brief'>, view: TripView): string =>
  `Fit the day plan of ${tripName(board)} into ${view.when.nights} ${view.when.nights === 1 ? 'night' : 'nights'}, ${formatSpan(view.when.start, view.end)}. Keep what matters most.`;
