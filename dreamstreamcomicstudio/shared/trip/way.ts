// Which of several ways a trip goes by. A leg has up to a dozen ways of doing it, and the day plan, the budget, the
// nights in the first room and the short lines at the top all have to mean the same one: the one they picked, else the
// one that suits them best. A way home that is sold with a way out goes with that ticket and with no other.
//
// Pure: the board, the server and the tests agree here on whose way it is.
import type { TripBoardData, TripBrief, TripLeg, TripMode, TripOption } from './types.js';
import { costOf, EXTRA_MINUTES, minutesWords, orderOf, TIME_IN_NOTE } from './basics.js';

export { EXTRA_MINUTES, minutesWords, orderOf, TIME_IN_NOTE };

const NOTHING: ReadonlySet<string> = new Set();

const least = <T>(list: readonly T[], cost: (x: T) => number): T | null => list.reduce<T | null>((best, x) => (best === null || cost(x) < cost(best) ? x : best), null);
/** The figures it was weighed by were only lent, and are not here now. */
const isGone = (o: TripOption): boolean => !!o.lent && !o.minutes;

/** The way they would most likely go: never one they ruled out, never a boat nobody sells while there is another, first the ones they asked for, then the quickest. Of two flights the quicker one, unless it saves little for a lot more money. */
export const bestOption = (leg: Pick<TripLeg, 'options' | 'order'>, brief: Pick<TripBrief, 'prefer' | 'refuse'>, hidden: ReadonlySet<string> = NOTHING): TripOption | null => {
  const open = leg.options.filter((o) => !brief.refuse?.includes(o.mode) && !hidden.has(o.key));
  const { order } = leg;
  const now = costOf(open, brief);
  if (!order || !open.some(isGone)) return least(open, now);
  // The kept board goes the way the board on the screen goes. What has no time any more took a little more than the last
  // one that stood before it. The flights are weighed again: once the cheapest is put away or has left, the others are
  // not that dear any more.
  const rank = (o: TripOption): number => (order.includes(o.key) ? order.indexOf(o.key) : order.length);
  const was = costOf(leg.options, brief);
  const before = (o: TripOption): number => Math.max(-1, ...leg.options.filter((x) => !isGone(x) && rank(x) < rank(o)).map(was));
  return least(open, (o) => (isGone(o) ? before(o) + (rank(o) + 1) / 1_000 : now(o)));
};

type Ways = Pick<TripBoardData, 'legs'> & Partial<Pick<TripBoardData, 'days'>> & { brief: Pick<TripBrief, 'origin' | 'prefer' | 'refuse'> & { stops: readonly { key: string }[] } };

/** One fare is one source, and both of its flights stand on it. */
const oneTicket = (home: TripOption, out: TripOption): boolean => home.src.some((k) => out.src.includes(k));
const waysOut = ({ legs, brief }: Ways): TripLeg | undefined =>
  legs.find((l) => l.kind !== 'local' && l.from === brief.origin?.key && l.to === brief.stops[0]?.key);

/** The flights out that this way home is sold with. Empty when it is sold on its own, or nothing says with which. */
export const soldWith = (home: TripOption, board: Ways): TripOption[] =>
  home.withOut ? (waysOut(board)?.options ?? []).filter((o) => o.mode === 'flight' && !o.withOut && oneTicket(home, o)) : [];

/** The same flight on the same day, whatever ticket it is on. */
export const sameFlight = (a: TripOption, b: TripOption): boolean => !!a.flights?.length && a.departs === b.departs && a.flights.join() === b.flights?.join();

/** The return ticket of the way home they picked, when it begins with this same flight: one flight out may be sold with two ways home, at two prices. */
export const ticketWith = (out: TripOption, homes: readonly TripOption[], leg: Pick<TripLeg, 'options'>): TripOption => {
  const picked = homes.filter((h) => h.withOut);
  if (!picked.length || !out.flights?.length || picked.some((h) => oneTicket(h, out))) return out;
  return leg.options.find((o) => sameFlight(out, o) && picked.some((h) => oneTicket(h, o))) ?? out;
};

/** The word a journey begins with in the day plan. */
export const GOES: Record<TripMode, string> = {
  flight: 'Fly', train: 'Train', bus: 'Bus', shuttle: 'Shuttle', taxi: 'Taxi', rideshare: 'Ride', car: 'Drive', ferry: 'Ferry', metro: 'Metro', walk: 'Walk', bike: 'Cycle'
};
const JOURNEY = new RegExp(`^(?:Travel|${Object.values(GOES).join('|')}) to (.+?)( by way of .+)?$`);
/** The line of a journey for the way they take now: "Fly to Porto" is "Bus to Porto" once they picked the bus. Any other line stays as it is. */
export const wayTitle = (title: string, mode: TripMode | undefined): string => {
  const [, to, via] = JOURNEY.exec(title) ?? [];
  // By way of another town's airport is a flight.
  return !to || (via && mode === 'flight') ? title : `${mode ? GOES[mode] : 'Travel'} to ${to}`;
};

/** The way the day plan was made with: its note opens with the name of it, and then says how long it takes. */
const plannedWith = ({ days, brief }: Ways, leg: TripLeg, open: readonly TripOption[]): TripOption | null => {
  const notes = (days ?? []).flatMap((d) => d.items.flatMap((i) => (i.ref === leg.key && i.note ? [i.note] : [])));
  // "Express" and "Express coach" both begin that note: the longer name is the one it means.
  const [name] = open.filter((o) => notes.some((n) => n.startsWith(o.name))).map((o) => o.name).sort((a, b) => b.length - a.length);
  if (!name) return null;
  // An airline flies more than once a day: the time tells its flights apart.
  const same = open.filter((o) => o.name === name);
  const timed = same.filter((o) => o.minutes && notes.some((n) => n.startsWith(name) && TIME_IN_NOTE.exec(n.slice(name.length))?.[1] === minutesWords(o.minutes!)));
  return bestOption({ options: timed.length ? timed : same }, brief);
};

/** The journey between two places: this way round, or else the same one the other way. */
export const legBetween = (legs: readonly TripLeg[], from: string, to: string): TripLeg | undefined => {
  const open = legs.filter((l) => l.kind !== 'local');
  return open.find((l) => l.from === from && l.to === to) ?? open.find((l) => l.from === to && l.to === from);
};

/** The journey that is over when this one begins. */
export const legBefore = ({ brief: { origin, stops }, legs }: Ways, leg: TripLeg): TripLeg | undefined => {
  const road = [origin?.key, ...stops.map((s) => s.key)];
  const last = stops[stops.length - 1]?.key;
  // The flight home may leave from an earlier town: then the way back to that one comes before it.
  const from = leg.to === origin?.key && last !== origin?.key && leg.from !== last ? last : road[road.indexOf(leg.from) - 1];
  return from === undefined || leg.kind === 'local' ? undefined : legs.find((l) => l.kind !== 'local' && l.from === from && l.to === leg.from);
};
/** When the journey before this one is over, by its own ticket: what has left by then is no way on. */
const downBy = (board: Ways, leg: TripLeg, picks: ReadonlySet<string>, hidden: ReadonlySet<string>): string | undefined => {
  const before = legBefore(board, leg);
  return before && wayTaken(board, before, picks, hidden)?.arrives;
};

/**
 * The way this leg is done: the one they picked, else the one on the same ticket as the way out, else the best one that
 * has not left when the journey before it ends. Null when nothing is left of it. Half of a return ticket is no way
 * home for whoever does not fly out on it: nobody sells it alone.
 */
export const wayTaken = (board: Ways, leg: TripLeg, picks: ReadonlySet<string> = NOTHING, hidden: ReadonlySet<string> = NOTHING): TripOption | null => {
  const { brief, legs } = board;
  let open = leg.options.filter((o) => !hidden.has(o.key));
  const out = waysOut(board);
  const isOut = !!out && leg.key === out.key;
  const own = open.find((o) => picks.has(o.key));
  // One flight out may be sold with two ways home: with the one they picked it has another price.
  if (own && isOut) return ticketWith(own, legs.filter((l) => l.kind !== 'local' && l.to === brief.origin?.key).flatMap((l) => l.options.filter((o) => picks.has(o.key))), { options: open });
  if (own && !(own.withOut && isPutAway(soldWith(own, board), hidden))) return own;
  if (isOut) {
    // They picked the way home of a return ticket: it is sold with its own way out, and with no other.
    const home = legs.find((l) => l.kind !== 'local' && l.to === brief.origin?.key)?.options.find((o) => picks.has(o.key));
    const with_ = home ? soldWith(home, board).filter((o) => !hidden.has(o.key)) : [];
    if (with_.length) return bestOption({ options: with_ }, brief) ?? with_[0];
  } else if (out && leg.kind !== 'local' && leg.to === brief.origin?.key && open.some((o) => o.withOut)) {
    const there = wayTaken(board, out, picks, hidden);
    const back = there ? open.filter((o) => o.withOut && oneTicket(o, there)) : [];
    // Fares that were all read on one page share that page: then it is at least the same airline.
    const same = back.filter((o) => o.name === there!.name);
    if (back.length) return bestOption({ options: same.length ? same : back }, brief) ?? back[0];
    open = open.filter((o) => !o.withOut);
  }
  const down = downBy(board, leg, picks, hidden);
  const later = down ? open.filter((o) => !o.departs || o.departs >= down) : open;
  if (later.length) open = later;
  // The figures it was chosen by were only lent and are gone from a kept board: the plan still goes the way it was made with.
  const planned = !leg.order && open.some(isGone) ? plannedWith(board, leg, open) : null;
  return planned ?? bestOption(leg, brief, new Set(leg.options.flatMap((o) => (open.includes(o) ? [] : [o.key]))));
};
const isPutAway = (ticket: readonly TripOption[], hidden: ReadonlySet<string>): boolean => ticket.length > 0 && ticket.every((o) => hidden.has(o.key));

/** The ways out a way home is sold with, when they take none of them: it cannot be had without one. Empty when all is well. */
export const missingOut = (home: TripOption, board: Ways, picks: ReadonlySet<string> = NOTHING, hidden: ReadonlySet<string> = NOTHING): TripOption[] => {
  const outs = soldWith(home, board);
  const out = waysOut(board);
  const there = out && outs.length ? wayTaken(board, out, picks, hidden) : null;
  return there && !outs.some((o) => o.key === there.key) ? outs : [];
};
