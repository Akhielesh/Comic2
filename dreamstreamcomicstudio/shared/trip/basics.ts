// The few sums of a trip that a chat needs to put one away (lent.ts): the days, the day somebody lands, and which way of
// a journey suits them best. A chat page loads this file with its first screen, so what only a board on the screen needs
// belongs in when.ts, way.ts or lentBack.ts.
//
// Pure, like everything beside it.
import type { TripBrief, TripLeg, TripMode, TripOption, TripPlace } from './types.js';

const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Midday UTC, so no time zone or clock change moves a day. */
const at = (day: string): number => Date.parse(`${day}T12:00:00Z`);
export const isDay = (v: unknown): v is string => typeof v === 'string' && ISO_DAY.test(v) && !Number.isNaN(at(v)) && new Date(at(v)).toISOString().startsWith(v);
export const addDays = (day: string, n: number): string => new Date(at(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string): number => Math.round((at(b) - at(a)) / DAY_MS);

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
export const kmApart = (a: Pick<TripPlace, 'lat' | 'lng'>, b: Pick<TripPlace, 'lat' | 'lng'>): number => {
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

/** By the times on the ticket; else by the hours on the way and the two clocks. */
export const landsAfter = (option: TripOption, from: TripPlace, to: TripPlace, day: string): number | null => {
  if (option.departs && option.arrives) {
    const days = daysBetween(option.departs.slice(0, 10), option.arrives.slice(0, 10));
    if (days >= 0 && days <= 3) return days;
  }
  // Its times were only lent and are gone. What was worked out from them then is all there is to go by.
  if (option.lent && !option.minutes) return option.lands ?? (option.mode === 'flight' ? null : 0);
  if (option.mode !== 'flight') return 0;
  const [a, b] = [hoursAhead(from.tz, day), hoursAhead(to.tz, day)];
  if (a === null || b === null) return option.minutes && option.minutes < 5 * 60 ? 0 : null;
  const on = (option.minutes ? option.minutes / 60 : kmApart(from, to) / JET_KMH) + b - a;
  if (on >= NEXT_DAY_HOURS) return Math.floor((on + NEXT_DAY_HOURS) / 24);
  // Without a length the hours are only the least it can take, and a stop on the way adds to them.
  return on >= (option.minutes ? MAYBE_HOURS : MAYBE_HOURS / 2) ? null : 0;
};

/** What a way of travelling costs beyond its own minutes, for choosing one: airports, a car to hire, a ride to find. */
export const EXTRA_MINUTES: Partial<Record<TripMode, number>> = { flight: 150, car: 60, taxi: 20, rideshare: 20, bike: 60 };
/** A flight at twice the lowest fare has to save this much time to be worth it, and a dearer one in proportion. */
const MINUTES_FOR_DOUBLE = 600;
/** Stands behind every way somebody gives a time for. */
const NO_TIME = 9_000;

/** The least is the way they would take. */
export const costOf = (open: readonly TripOption[], brief: Pick<TripBrief, 'prefer'>): ((o: TripOption) => number) => {
  const fares = open.flatMap((o) => (o.mode === 'flight' && o.price && o.price.low > 0 ? [o.price] : []));
  const dearer = ({ mode, price }: TripOption): number => {
    if (mode !== 'flight' || !price) return 0;
    const like = fares.filter((f) => f.currency === price.currency && f.per === price.per);
    return like.length > 1 ? (price.low / Math.min(...like.map((f) => f.low)) - 1) * MINUTES_FOR_DOUBLE : 0;
  };
  // A time that was only lent and is gone (lent.ts) is no sign of a slow way.
  const quickest = Math.min(NO_TIME, ...open.flatMap((o) => o.minutes ?? []));
  return (o) =>
    (o.offSale ? 1_000_000 : 0) + (brief.prefer?.includes(o.mode) ? 0 : 100_000) + (o.minutes ?? (o.lent ? quickest : NO_TIME)) + (EXTRA_MINUTES[o.mode] ?? 0) + ((o.mode === 'taxi' || o.mode === 'rideshare') && (o.km ?? 0) > 100 ? 120 : 0) + dearer(o);
};

/** Every way of a leg, the one they would take first. Written on a leg before lent figures are taken off it. */
export const orderOf = (leg: Pick<TripLeg, 'options'>, brief: Pick<TripBrief, 'prefer'>): string[] => {
  const cost = costOf(leg.options, brief);
  return leg.options.map((o, i) => ({ o, i })).sort((a, b) => cost(a.o) - cost(b.o) || a.i - b.i).map(({ o }) => o.key);
};

/** "3 h 5 min", as the day plan writes it. */
export const minutesWords = (m: number): string => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
/** What stands behind the name in the note of a journey: ", about 3 h 5 min". */
export const TIME_IN_NOTE = /^, (?:about )?((?:\d+ h)?(?: ?\d+ min)?)(?=[.\s]|$)/;
