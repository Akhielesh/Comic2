// Which of several ways a trip goes by. A leg has up to a dozen ways of doing it, and the day plan, the budget, the
// nights in the first room and the short lines at the top all have to mean the same one: the one they picked, else the
// one that suits them best. A way home that is sold with a way out goes with that ticket and with no other.
//
// Pure: the board, the server and the tests agree here on whose way it is.
import type { TripBoardData, TripBrief, TripLeg, TripMode, TripOption } from './types.js';

const NOTHING: ReadonlySet<string> = new Set();

/** What a way of travelling costs beyond its own minutes, for choosing one: airports, a car to hire, a ride to find. */
export const EXTRA_MINUTES: Partial<Record<TripMode, number>> = { flight: 150, car: 60, taxi: 20, rideshare: 20, bike: 60 };
/** A flight at twice the lowest fare has to save this much time to be worth it, and a dearer one in proportion. */
const MINUTES_FOR_DOUBLE = 600;

/** The way they would most likely go: never one they ruled out, never a boat nobody sells while there is another, first the ones they asked for, then the quickest. Of two flights the quicker one, unless it saves little for a lot more money. */
export const bestOption = (leg: Pick<TripLeg, 'options'>, brief: Pick<TripBrief, 'prefer' | 'refuse'>, hidden: ReadonlySet<string> = NOTHING): TripOption | null => {
  const open = leg.options.filter((o) => !brief.refuse?.includes(o.mode) && !hidden.has(o.key));
  const fares = open.flatMap((o) => (o.mode === 'flight' && o.price && o.price.low > 0 ? [o.price] : []));
  const dearer = ({ mode, price }: TripOption): number => {
    if (mode !== 'flight' || !price) return 0;
    const like = fares.filter((f) => f.currency === price.currency && f.per === price.per);
    return like.length > 1 ? (price.low / Math.min(...like.map((f) => f.low)) - 1) * MINUTES_FOR_DOUBLE : 0;
  };
  const cost = (o: TripOption) =>
    (o.offSale ? 1_000_000 : 0) + (brief.prefer?.includes(o.mode) ? 0 : 100_000) + (o.minutes ?? 9_000) + (EXTRA_MINUTES[o.mode] ?? 0) + ((o.mode === 'taxi' || o.mode === 'rideshare') && (o.km ?? 0) > 100 ? 120 : 0) + dearer(o);
  return open.reduce<TripOption | null>((best, o) => (!best || cost(o) < cost(best) ? o : best), null);
};

type Ways = Pick<TripBoardData, 'legs'> & { brief: Pick<TripBrief, 'origin' | 'prefer' | 'refuse'> & { stops: readonly { key: string }[] } };

/** One fare is one source, and both of its flights stand on it. */
const oneTicket = (home: TripOption, out: TripOption): boolean => home.src.some((k) => out.src.includes(k));
const waysOut = ({ legs, brief }: Ways): TripLeg | undefined =>
  legs.find((l) => l.kind !== 'local' && l.from === brief.origin?.key && l.to === brief.stops[0]?.key);

/** The flights out that this way home is sold with. Empty when it is sold on its own, or nothing says with which. */
export const soldWith = (home: TripOption, board: Ways): TripOption[] =>
  home.withOut ? (waysOut(board)?.options ?? []).filter((o) => o.mode === 'flight' && !o.withOut && oneTicket(home, o)) : [];

/** The way this leg is done: the one they picked, else the one on the same ticket as the way out, else the best one. Null when nothing is left of it. */
export const wayTaken = (board: Ways, leg: TripLeg, picks: ReadonlySet<string> = NOTHING, hidden: ReadonlySet<string> = NOTHING): TripOption | null => {
  const { brief, legs } = board;
  const open = leg.options.filter((o) => !hidden.has(o.key));
  const own = open.find((o) => picks.has(o.key));
  if (own) return own;
  const out = waysOut(board);
  if (out && leg.key === out.key) {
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
  }
  return bestOption(leg, brief, hidden);
};
