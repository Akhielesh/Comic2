// The hour they land, for the way from the airport. In the research every specialist works at the same time, so the
// timetable of that way is read for the morning. Once a flight is known, its own hour is the one that counts: whoever
// lands at midnight wants to know whether anything still runs.
//
// Pure: the board, the server and the tests agree here on whose hour it is.
import type { TripBoardData, TripLeg, TripMode, TripOption, TripWhen } from './types.js';
import { wayTaken } from './way.js';
import { daysBetween, legWhen } from './when.js';

/** Said by the research while nothing it read tells how late the way into town runs. */
export const NO_LATE_WORDS = 'Nothing read says how late the trains and buses run. If you land late, check first or plan on a taxi or a ride.';

export interface LandingHour {
  /** "2027-05-15T23:40", on the clocks of the place. */
  at: string;
  /** The flight whose hour it is. */
  flight: string;
  /** They picked it. Otherwise it is the one the plan goes by, and there are `others`. */
  picked: boolean;
  others: number;
}

const NOTHING: ReadonlySet<string> = new Set();
const CLOCK = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d/;
export const isClock = (v: unknown): v is string => typeof v === 'string' && new RegExp(`${CLOCK.source}$`).test(v) && !Number.isNaN(Date.parse(`${v}:00Z`));

/** The way out of an airport into a town of the trip. */
export const isWayIn = (leg: Pick<TripLeg, 'kind' | 'from' | 'to'>, brief: Pick<TripBoardData['brief'], 'stops' | 'origin'>): boolean =>
  leg.kind === 'local' && leg.from !== leg.to && leg.from !== brief.origin?.key && !brief.stops.some((s) => s.key === leg.from) && brief.stops.some((s) => s.key === leg.to);

/**
 * When they land for this way into town. Null when no flight on the board says so for the chosen dates: the hour of a
 * flight on other dates is not theirs.
 */
export const landingHour = (board: Pick<TripBoardData, 'brief' | 'legs'>, leg: Pick<TripLeg, 'kind' | 'from' | 'to'>, trip: TripWhen, picks: ReadonlySet<string> = NOTHING, hidden: ReadonlySet<string> = NOTHING): LandingHour | null => {
  const { brief, legs } = board;
  if (!isWayIn(leg, brief)) return null;
  const into = legs.filter((l) => l.kind !== 'local' && l.to === leg.to);
  const flights = into.flatMap((l) => l.options.filter((o) => o.mode === 'flight' && !hidden.has(o.key)).map((o) => ({ o, day: legWhen(brief, l, trip).start })));
  if (brief.refuse?.includes('flight') || !flights.length) return null;
  const hourOf = ({ o, day }: { o: TripOption; day: string }): string | null => {
    if (!o.departs || !o.arrives || !CLOCK.test(o.arrives) || o.departs.slice(0, 10) !== day) return null;
    const days = daysBetween(day, o.arrives.slice(0, 10));
    return days >= -1 && days <= 3 ? o.arrives.slice(0, 16) : null;
  };
  // Who goes there on the ground does not land, however many flights there are. Any flight will do only while nobody knows how they go.
  const taken = into.flatMap((l) => wayTaken(board, l, picks, hidden) ?? []);
  const known = taken.length ? flights.find((f) => taken.some((o) => o.key === f.o.key) && hourOf(f)) : flights.find((f) => hourOf(f));
  const at = known && hourOf(known);
  return at ? { at, flight: known.o.name, picked: picks.has(known.o.key), others: flights.length - 1 } : null;
};

const RIDES: readonly TripMode[] = ['train', 'bus', 'shuttle', 'ferry', 'metro'];
/** Words about the end of the day and the night. */
const NIGHT = /\b(?:nights?|midnight|overnight|24[- ]?h(?:ours?|rs?)?|24\/7|(?:round|around) the clock|any hour|last (?:train|bus|metro|tram|boat|ferry|one|departure|service)|(?:until|till) \d)/i;

/** What the pages on the board say themselves about the way into town late in the day: their words, never a conclusion. */
export const nightWords = (leg: Pick<TripLeg, 'options'>): { name: string; text: string; src: string[] }[] =>
  leg.options
    .filter((o) => RIDES.includes(o.mode))
    .flatMap((o) => [...(o.runs ? [{ text: o.runs, src: o.src }] : []), ...o.pros, ...o.cons].filter((p) => NIGHT.test(p.text)).map((p) => ({ name: o.name, text: p.text, src: [...p.src] })));
