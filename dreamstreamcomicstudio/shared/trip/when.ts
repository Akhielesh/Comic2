// The time slider, as arithmetic. Everything here is pure: a researched board plus a date gives what the board
// shows for that date. Moving the slider asks nobody anything, so it can follow a finger.
//
// Honesty lives here too. A month nobody published a price for has no price (never a neighbour's), a stay that
// has no forecast yet shows the range of past years and says so, and a budget line that could not be moved to the
// chosen month says which month it is still from.

import type {
  ClimateWeek, TripBoardData, TripBrief, TripBudget, TripBudgetLine, TripDay, TripEvent, TripLeg, TripLink, TripMonthMood, TripMonthPrice, TripOption, TripPlace,
  TripPrice, TripRate, TripSpread, TripWhen
} from './types.js';
import { wayTaken } from './way.js';

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------- days ------

/** Midday UTC, so no time zone or clock change moves a day. */
const at = (day: string): number => Date.parse(`${day}T12:00:00Z`);
export const isDay = (v: unknown): v is string => typeof v === 'string' && ISO_DAY.test(v) && !Number.isNaN(at(v)) && new Date(at(v)).toISOString().startsWith(v);
export const addDays = (day: string, n: number): string => new Date(at(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string): number => Math.round((at(b) - at(a)) / DAY_MS);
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

/** So many days after leaving as the trip was planned, on a trip the person made longer or shorter: a day moves with its stop. */
export const dayOnTrip = (brief: Stops, day: number, when: TripWhen): number => {
  const edges = nightEdges(brief, when);
  if (!edges || edges.length < 3) return Math.min(day, when.nights);
  let past = 0;
  const from = [0, ...brief.stops.map((s) => (past += s.nights!))];
  if (day >= past) return when.nights;
  const at = from.findIndex((n, i) => day >= n && day < from[i + 1]);
  return Math.min(edges[at] + day - from[at], edges[at + 1]);
};

/**
 * The days spent at one stop. Whoever lands a day later than they leave spends the first night on the way, so the first
 * stop begins that much later. `nights` is 0 for a town that has no night of its own: never the nights of another one,
 * and never the whole trip. A place that is not a stop has the whole trip.
 */
export const stopWhen = (brief: Stops, placeKey: string, when: TripWhen): TripWhen => {
  const { lands = 0, ...trip } = when;
  const at = brief.stops.findIndex((s) => s.key === placeKey);
  const edges = at < 0 ? null : nightEdges(brief, when);
  if (!edges) return trip;
  const from = Math.min(Math.max(edges[at], lands), edges[at + 1]);
  return { start: addDays(trip.start, from), nights: edges[at + 1] - from };
};

/** The dates as the rooms count them: whoever lands at 1 AM sleeps that night too, so the room is booked from the day before. */
export const bedWhen = (when: TripWhen): TripWhen => {
  const { early, lands = 0, ...trip } = when;
  return !early ? when : lands > 1 ? { ...trip, lands: lands - 1 } : trip;
};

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

/**
 * The day plan on a trip the person made longer or shorter. A day moves with its stop, so the plan of a town stands on
 * the nights spent there, and the way home stays on the last day. `n` is the day of the trip it now falls on. What a
 * shorter stop has no room for is given back in `over`, as it was planned.
 */
export const plannedDays = (board: Pick<TripBoardData, 'days' | 'brief'>, when: TripWhen): { days: TripDay[]; over: TripDay[] } => {
  const { brief } = board;
  const plan = [...(board.days ?? [])].filter((d) => d.n >= 1).sort((a, b) => a.n - b.n);
  const edges = brief.stops.length > 1 ? nightEdges(brief, when) : null;
  let past = 0;
  const from = edges ? [0, ...brief.stops.map((s) => (past += s.nights!))] : [0, brief.nights];
  const to = edges ?? [0, when.nights];
  const now = (n: number): number | null => {
    if (when.nights === brief.nights) return n <= when.nights + 1 ? n : null;
    const at = n - 1;
    const last = from.length - 1;
    if (at >= from[last]) return at === from[last] ? when.nights + 1 : null;
    let i = 0;
    while (from[i + 1] <= at) i += 1;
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
  return { days, over };
};

/** The nights at a stop counted from the day they leave home, the ones spent on the way there too. */
const byPlan = (brief: Stops, placeKey: string, when: TripWhen): TripWhen => {
  const at = brief.stops.findIndex((s) => s.key === placeKey);
  const edges = at < 0 ? null : nightEdges(brief, when);
  return edges ? { start: addDays(when.start, edges[at]), nights: edges[at + 1] - edges[at] } : { start: when.start, nights: when.nights };
};

/** Which dates a leg is about: the way out, the day of the change, the rides at a stop, or the way home. */
export const legWhen = (brief: TripBrief, leg: Pick<TripLeg, 'from' | 'to' | 'kind'>, when: TripWhen): TripWhen => {
  const stop = (key: string) => brief.stops.some((s) => s.key === key);
  if (leg.from === leg.to) return stopWhen(brief, leg.to, when);
  if (leg.from === brief.origin?.key) return when;
  if (leg.kind === 'local') {
    // From the airport to the town on the day they land, and back to it on the day they leave.
    if (stop(leg.to)) return stopWhen(brief, leg.to, when);
    if (stop(leg.from)) {
      const own = stopWhen(brief, leg.from, when);
      return { start: endOf(own), nights: own.nights };
    }
  }
  if (leg.to === brief.origin?.key) return { start: endOf(when), nights: when.nights };
  // The day they move on is the day the stop begins by the plan, whatever the landing did to the first one.
  if (stop(leg.to)) return byPlan(brief, leg.to, when);
  return when;
};

// ------------------------------------------------------------- landing ------

const zones = new Map<string, Intl.DateTimeFormat | null>();
/** Hours a zone is ahead of UTC at midday on a day. Null for a zone nobody knows. */
const hoursAhead = (tz: string | undefined, day: string): number | null => {
  if (!tz) return null;
  if (!zones.has(tz)) {
    try {
      zones.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }));
    } catch {
      zones.set(tz, null);
    }
  }
  const format = zones.get(tz);
  if (!format) return null;
  const parts = format.formatToParts(at(day));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return (Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute')) - at(day)) / 3_600_000;
};

/** Kilometres in a straight line. */
const kmApart = (a: Pick<TripPlace, 'lat' | 'lng'>, b: Pick<TripPlace, 'lat' | 'lng'>): number => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** No airliner covers more ground than this in an hour, so a flight of unknown length takes at least this long. */
const JET_KMH = 1_000;
/** With the clock this many hours on at landing, whoever leaves by noon or later lands the next day. */
const NEXT_DAY_HOURS = 12;
/** From here on an evening departure lands the next day, so nobody can be sure without the times. */
const MAYBE_HOURS = 8;

export interface Landing {
  /** Days after leaving that they land at the first stop. Null: it may be the next day, and nothing here says so for certain. */
  days: number | null;
  /** "01:21", when they land after midnight and before the day begins: a bed that night is booked from the day before. */
  early?: string;
}
/** Who lands before this goes to bed first. */
const DAWN = '05:00';
export const landsAtNight = (option: Pick<TripOption, 'arrives'> | null | undefined): boolean => !!option?.arrives && option.arrives.slice(11, 16) < DAWN;

/** By the times on the ticket; else by the hours on the way and the two clocks. */
export const landsAfter = (option: TripOption, from: TripPlace, to: TripPlace, day: string): number | null => {
  if (option.departs && option.arrives) {
    const days = daysBetween(option.departs.slice(0, 10), option.arrives.slice(0, 10));
    if (days >= 0 && days <= 3) return days;
  }
  if (option.mode !== 'flight') return 0;
  const [a, b] = [hoursAhead(from.tz, day), hoursAhead(to.tz, day)];
  if (a === null || b === null) return option.minutes && option.minutes < 5 * 60 ? 0 : null;
  const on = (option.minutes ? option.minutes / 60 : kmApart(from, to) / JET_KMH) + b - a;
  if (on >= NEXT_DAY_HOURS) return Math.floor((on + NEXT_DAY_HOURS) / 24);
  // Without a length the hours are only the least it can take, and a stop on the way adds to them.
  return on >= (option.minutes ? MAYBE_HOURS : MAYBE_HOURS / 2) ? null : 0;
};

/**
 * On which day they land at the first stop, by the way the plan takes: the one they picked, or the one that suits them
 * best. When that one does not say, all the others do together, or the day plan, if it has the first room on a later
 * day. Null when the board has no way there yet.
 */
export const landingOf = (board: Pick<TripBoardData, 'brief'> & Partial<Pick<TripBoardData, 'legs' | 'days'>>, day: string, picks?: ReadonlySet<string>, hidden?: ReadonlySet<string>): Landing | null => {
  const { origin, stops } = board.brief;
  const first = stops[0];
  if (!origin || !first) return null;
  const legs = board.legs ?? [];
  const ways = legs.filter((l) => l.kind !== 'local' && l.from === origin.key && l.to === first.key);
  const options = ways.flatMap((l) => l.options).filter((o) => !board.brief.refuse?.includes(o.mode));
  if (!options.length) return null;
  const chosen = options.filter((o) => picks?.has(o.key));
  // Several picks are not one way yet.
  const taken = chosen.length > 1 ? null : wayTaken({ brief: board.brief, legs }, ways.find((l) => l.options.length)!, picks, hidden);
  const lands = taken && landsAfter(taken, origin, first, day);
  if (lands !== null) {
    return { days: lands, ...(lands > 0 && landsAtNight(taken) ? { early: taken!.arrives!.slice(11, 16) } : {}) };
  }
  const days = [...new Set((chosen.length ? chosen : options).map((o) => landsAfter(o, origin, first, day)))];
  if (days.length === 1) return { days: days[0] };
  const bed = (board.days ?? []).filter((d) => d.placeKey === first.key && d.items.some((i) => i.kind === 'stay')).map((d) => d.n);
  const nights = bed.length ? Math.min(...bed) - 1 : 0;
  return { days: !chosen.length && nights > 0 && days.includes(nights) ? nights : null };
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

/** A return ticket or a single, as the price says it. Null when it does not. */
export const tripKind = (covers: string | undefined): 'round' | 'one' | null =>
  /\bdoes not say\b/i.test(covers ?? '') ? null : /\b(?:round[- ]?trip|return|there and (?:home|back))\b/i.test(covers ?? '') ? 'round' : /\bone[- ]?way\b/i.test(covers ?? '') ? 'one' : null;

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

/** The lowest fare there and home read for these very days: the one the total counts. Without one, what the month costs, which may be for a cheaper day. */
const fareOn = (board: Pick<TripBoardData, 'legs' | 'brief'>, when: TripWhen, month: MonthPriceView | null): MonthPriceView | null => {
  const home = board.brief.origin?.key;
  const read = (board.legs ?? []).filter((l) => l.kind === 'main' && l.from === home).flatMap((leg) => leg.options.flatMap(({ mode, price }) =>
    mode === 'flight' && price && tripKind(price.covers) === 'round' && (!month || (price.currency === month.currency && price.per === month.per))
      && fareFits(price, legWhen(board.brief, leg, when).start, when.nights, board.brief.nights) ? [price] : []));
  const [best] = read.sort((a, b) => a.low - b.low);
  return best ? { ...best, what: 'flight', month: monthOf(when.start) } : month;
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
const NOTHING: ReadonlySet<string> = new Set();
/** The least sure of several: a sum is only as good as its weakest part. */
const SURE = { live: 0, seen: 0, published: 1, reported: 2, estimate: 3 } as const;
const weakest = (list: TripBudgetLine['basis'][]): TripBudgetLine['basis'] => list.reduce((a, b) => (SURE[b] > SURE[a] ? b : a));

const isRooms = (l: TripBudgetLine): boolean => l.scales === 'month-stay' || l.key === 'stays' || (l.scales === 'nights' && /\b(?:rooms?|stays?|places? to stay|hotels?)\b/i.test(l.label));
/** Nights that need a room: the ones on the way there do not. */
const roomNights = (when: TripWhen): number => Math.max(0, when.nights - (bedWhen(when).lands ?? 0));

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
export const flightsFor = (board: BudgetBoard, when: TripWhen): Counted | null => {
  const { brief } = board;
  const home = brief.origin?.key;
  const first = brief.stops[0];
  const last = brief.stops[brief.stops.length - 1];
  const legs = (board.legs ?? []).filter((l) => l.kind === 'main');
  const seats = (mine: (l: TripLeg) => boolean): Seen[] => legs.filter(mine).flatMap((leg) => leg.options.flatMap((o) =>
    o.mode === 'flight' && !o.withOut && o.price && timesPaid(o.price, brief, when.nights) ? [{ price: o.price, fits: fareFits(o.price, legWhen(brief, leg, when).start, when.nights, brief.nights) }] : []));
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
 * gave a price for is named. `skip` leaves out the towns whose room was picked.
 */
export const roomsFor = (board: BudgetBoard, trip: TripWhen, skip: ReadonlySet<string> = NOTHING): Counted | null => {
  const when = bedWhen(trip);
  const { brief } = board;
  const { stops } = brief;
  const split = stops.length < 2 || !!nightEdges(brief, when);
  /** A town they come back to is priced once, under its first name on the board. */
  const about = (s: TripPlace, key: string): boolean => s.key === key || stops.some((x) => x.key === key && x.name === s.name && x.countryCode === s.countryCode);
  const all = stops.map((s) => ({ s, own: split ? stopWhen(brief, s.key, when) : { start: when.start, nights: s.nights ?? 0 } })).filter((t) => t.own.nights > 0);
  const months = board.monthPrices.filter((p) => p.what === 'stay' && timesPaid(p, brief, 1));
  const priced = all.filter((t) => !skip.has(t.s.key)).map(({ s, own }): { name: string; nights: number; list: Seen[]; parts: Paid[]; month?: true; other?: string } => {
    const rooms = (board.stays ?? []).flatMap((x): Seen[] => (x.price?.per === 'night' && about(s, x.placeKey) ? [{ price: x.price, fits: roomFits(x.price, brief, s.key, when) }] : []));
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
  const known = priced.filter((t) => t.parts.length);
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
    missing: dark.length ? [`Rooms in ${dark.join(' and ')}`] : []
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

/** Parts so large that no total can be called inside the budget without them, by how `missing` begins. */
const BIG_PART = /^(?:Flights?\b|Places to stay\b|Rooms in\b)/;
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
const withPicks = (line: BudgetLineView, board: BudgetBoard, currency: string, trip: TripWhen, picks: ReadonlySet<string>): BudgetLineView => {
  const { brief } = board;
  const when = isRooms(line) ? bedWhen(trip) : trip;
  const src = (more: string[]) => [...new Set([...more, ...(line.src ?? [])])];
  const placed = (sum: Sum, names: string[], price: TripPrice[], more: Partial<BudgetPick> = {}): BudgetLineView => {
    const { notForMonth: _m, seenFor: _s, ...rest } = line;
    const kept = more.part || more.added ? { ...rest, ...(line.notForMonth ? { notForMonth: true as const } : {}), ...(line.seenFor ? { seenFor: line.seenFor } : {}) } : rest;
    // Nothing is left of the range its words describe.
    const how = more.part || more.added ? line.how : line.how.replace(/, (?:from the cheapest to the dearest|at the one place)\b[^,]*/, '').replace(/, at [\p{L}\d ]+ prices$/u, '');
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
    const nights = Math.max(1, roomNights(when));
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
    const others = line.key === 'stays' ? sumIn(roomsFor(board, when, towns)?.parts ?? [], currency, board.rates) : null;
    return placed({ low: sum.low + (others?.low ?? line.low * left), high: sum.high + (others?.high ?? line.high * left) }, good.map((s) => s.name), good.map((s) => s.price!), left > 0 ? { part: true } : {});
  }

  if (line.key === 'tickets' || /\btickets?\b/i.test(line.label)) {
    const inPlan = new Set((board.days ?? []).flatMap((d) => d.items.flatMap((i) => (i.ref ? [i.ref] : []))));
    const more = (board.sights ?? []).filter((s) => picks.has(s.key) && !inPlan.has(s.key) && s.price);
    const sums = more.map((s) => forAll(s.price!, board, currency, when.nights));
    if (!more.length || sums.some((x) => !x)) return line;
    return placed(sums.reduce<Sum>((a, b) => ({ low: a.low + b!.low, high: a.high + b!.high }), { low: line.low, high: line.high }), more.map((s) => s.name), more.map((s) => s.price!), { added: true });
  }

  const legs = (board.legs ?? []).filter((l) => l.kind !== 'local');
  const home = brief.origin?.key;
  const place = (key: string, name: string): string => (key === home ? brief.origin!.name : brief.stops.find((s) => s.key === key)?.name ?? name);
  const pickOf = (l: TripLeg) => l.options.filter((o) => picks.has(o.key)).map((option) => ({ option, leg: l }));
  const isAir = line.scales === 'month-flight' || line.key === 'flights';
  const [out, back] = isAir
    ? [legs.filter((l) => l.from === home).flatMap(pickOf), legs.filter((l) => l.to === home).flatMap(pickOf)]
    : [legs.filter((l) => `${place(l.from, l.fromName)} to ${place(l.to, l.toName)}` === line.label).flatMap(pickOf), []];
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
  if (!isAir || good.every((x) => tripKind(x.option.price!.covers) === 'round')) return placed(range(good), names, good.map((x) => x.option.price!));
  // Two singles make a return: the line is for both ways, so both have to be picked and priced.
  const ways = back.filter((x) => x.option.price && fits(x) !== false && tripKind(x.option.price.covers) === 'one' && forAll(x.option.price, board, currency, when.nights));
  if (!ways.length || good.some((x) => tripKind(x.option.price!.covers) !== 'one')) return kept(names, 'one way');
  const [a, b] = [range(good), range(ways)];
  return placed({ low: a.low + b.low, high: a.high + b.high }, [...new Set([...names, ...ways.map((x) => x.option.name)])], [...good, ...ways].map((x) => x.option.price!));
};

/**
 * The budget on the chosen dates. With `picks`, what they picked stands in its line with its own price, as long as that
 * price is for these dates; `picked` then says what the picks do to the total.
 */
export const budgetFor = (board: BudgetBoard, when: TripWhen, picks: ReadonlySet<string> = NOTHING): BudgetView | null => {
  const { budget, brief } = board;
  if (!budget?.lines.length) return null;
  // A town the trip is too short for is not gone to: neither its rooms nor the ways in and out of it are counted.
  const skipped = tooShortFor(brief, when).map((s) => s.name);
  const goesPast = (l: TripBudgetLine): boolean => /^way-\d+$/.test(l.key) && skipped.some((name) => l.label.startsWith(`${name} to `) || l.label.endsWith(` to ${name}`));
  const kept = skipped.length ? budget.lines.filter((l) => !goesPast(l)) : budget.lines;
  const rateSrc = new Set(board.rates.flatMap((r) => r.src));
  const moved = kept.map((line): BudgetLineView => {
    // The lines the server adds up itself are added up again. Any other line is moved by its own figure, below.
    const again = line.key === 'flights' ? flightsFor(board, when) : line.key === 'stays' ? roomsFor(board, when) : null;
    const total = again && sumIn(again.parts, budget.currency, board.rates);
    if (again && total) {
      const { label, basis, how, scales, seenFor, notForMonth } = again;
      return { ...line, label, basis, how, scales, ...total, src: [...new Set([...again.src, ...line.src.filter((k) => rateSrc.has(k))])], ...(seenFor ? { seenFor } : {}), ...(notForMonth ? { notForMonth } : {}) };
    }
    if (line.scales === 'fixed') {
      const seenFor = otherDay(line, board, when);
      return seenFor ? { ...line, seenFor } : line;
    }
    const rooms = isRooms(line);
    // They eat there from the day they land. A flight that takes two days leaves fewer of them than there are nights.
    const nights = rooms ? roomNights(when) : line.key === 'food' ? Math.min(when.nights, when.nights + 1 - (when.lands ?? 0)) : when.nights;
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
  });
  const lines = picks.size ? moved.map((line) => withPicks(line, board, budget.currency, when, picks)) : moved;
  const low = lines.reduce((sum, l) => sum + l.low, 0);
  const high = lines.reduce((sum, l) => sum + l.high, 0);
  const more = low - moved.reduce((sum, l) => sum + l.low, 0);
  const asked = brief.budget;
  const amount = asked ? convert(asked.amount * (asked.per === 'person' ? people(brief) : 1), asked.currency, budget.currency, board.rates) : null;
  const without = bigParts(budget);
  return {
    currency: budget.currency, lines, low, high, missing: kept.length < budget.lines.length ? [`The way past ${skipped.join(' and ')}`, ...budget.missing] : budget.missing,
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
  const plain = clampWhen(board.brief, choice);
  const landing = landingOf(board, plain.start, picks, hidden);
  const when: TripWhen = landing?.days ? { ...plain, lands: landing.days, ...(landing.early ? { early: true } : {}) } : plain;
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
    fare: fareOn(board, when, flight),
    stay: priceOn(board, 'stay', when),
    budget: budgetFor(board, when, picks),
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
    // A month nobody should move to: the fare found for their own days is lower than the lowest month.
    const mine = now ? fareOn(board, now, priceOn(board, 'flight', now)) : null;
    const own = mine && mine.currency === low.price.currency && mine.per === low.price.per && mine.low < low.price.low ? mine : null;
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
