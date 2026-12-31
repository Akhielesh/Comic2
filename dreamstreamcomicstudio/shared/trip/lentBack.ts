// The way back of what lent.ts takes off: a board on the screen gets the figures a service lends again, and its sum gets
// the fares. Only for the screen: nothing of this is ever saved.
import type { TripBoardData, TripMode, TripOption, TripPlace } from './types.js';
import { isLentSource, NOT_KEPT, type LentLeg, type LentWay } from './lent.js';
import { legBetween, wayTaken } from './way.js';
import { fliesThere, sumIn, wayFor as costOf } from './when.js';

const plain = (s: string): string => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A taxi, a ride and a hire car take the same road. */
const ROAD: readonly TripMode[] = ['car', 'taxi', 'rideshare'];
/** The way with this name, or the only one of its kind on both sides: never a guess between two. */
const wayFor = (o: TripOption, alike: number, ways: readonly LentWay[]): LentWay | undefined => {
  if (ROAD.includes(o.mode)) return ways.find((w) => w.mode === 'car');
  const kind = ways.filter((w) => w.mode === o.mode);
  const name = plain(o.name);
  return kind.find((w) => plain(w.name) === name) ?? (alike === 1 && kind.length === 1 ? kind[0] : undefined);
};

/**
 * The board while the service is asked (`legs` null, or the journeys in `asking`), and with what it said. A journey nobody
 * asked for yet is not kept. Only for the screen: this is never saved.
 */
export const withLent = (board: TripBoardData, legs: readonly LentLeg[] | null, asking?: ReadonlySet<string>): TripBoardData => {
  const lent = new Set(board.sources.filter(isLentSource).map((s) => s.key));
  return counted({
    ...board,
    legs: board.legs.map((l) => {
      if (!l.options.some((o) => o.lent)) return l;
      const said = legs?.find((x) => x.key === l.key);
      return {
        ...l,
        options: l.options.map((o): TripOption => {
          if (!o.lent) return o;
          if (!legs || asking?.has(l.key)) return { ...o, lent: 'asking' };
          const way = wayFor(o, l.options.filter((x) => x.lent && x.mode === o.mode).length, said?.ways ?? []);
          if (!way) return { ...o, lent: 'away' };
          const { lent: _back, lands: _lands, ...rest } = o;
          const src = o.src.filter((k) => lent.has(k));
          return {
            ...rest,
            ...(way.minutes ? { minutes: way.minutes, minutesBasis: way.basis } : {}),
            ...(way.km ? { km: way.km } : {}),
            ...(way.stops !== undefined ? { stops: way.stops } : {}),
            ...(way.runs ? { runs: way.runs } : {}),
            ...(!o.price && way.price ? { price: { ...way.price, src: src.length ? src : o.src } } : {})
          };
        })
      };
    })
  });
};

/** The journeys the sum has a line for, in the order they are made: `way-1` is the first of them, as the server writes it (server/src/ai/trip/budget.ts). */
const journeysIn = ({ brief, legs, budget }: Pick<TripBoardData, 'brief' | 'legs' | 'budget'>): [TripPlace, TripPlace][] => {
  const { origin, stops } = brief;
  const between = stops.slice(1).map((s, i): [TripPlace, TripPlace] => [stops[i], s]);
  const last = stops[stops.length - 1];
  if (!origin || !last) return between;
  const goes = (from: TripPlace, to: TripPlace) => legs.some((l) => l.kind !== 'local' && l.from === from.key && l.to === to.key);
  // The flight home may leave from an earlier town: then the way back to that one comes before it.
  const port = legBetween(legs, last.key, origin.key) ? undefined : stops.find((s) => s.key !== last.key && goes(s, origin)) ?? stops.find((s) => goes(origin, s) && goes(last, s));
  return [...(fliesThere(budget) ? [] : [[origin, stops[0]] as [TripPlace, TripPlace]]), ...between, ...(port ? [[last, port] as [TripPlace, TripPlace]] : []), [port ?? last, origin]];
};

/** The budget with the fares that are back on the board in it again. A way that has none yet stays among what is not counted. */
const counted = (board: TripBoardData): TripBoardData => {
  const { budget, brief } = board;
  if (!budget?.missing.some((m) => m.endsWith(NOT_KEPT))) return board;
  const journeys = journeysIn(board);
  const back = budget.missing.flatMap((said) => {
    if (!said.endsWith(NOT_KEPT)) return [];
    const label = said.slice(0, -NOT_KEPT.length);
    // A trip may go the same way twice: the line that still stands is not the one that is missing.
    return journeys.flatMap(([from, to], at) => {
      const key = `way-${at + 1}`;
      if (`${from.name} to ${to.name}` !== label || budget.lines.some((l) => l.key === key)) return [];
      const leg = legBetween(board.legs, from.key, to.key);
      const way = leg && wayTaken(board, leg);
      if (!way) return [];
      if (way.lent) return [{ said, line: null, instead: said }];
      const cost = costOf(way, brief, brief.nights, leg!.from !== from.key);
      const sum = cost && sumIn(cost.parts, budget.currency, board.rates);
      return [{ said, line: cost && sum ? { key, label, how: cost.how, basis: cost.basis, scales: cost.scales, src: cost.src, ...sum } : null, instead: cost ? `${label}: priced in ${[...new Set(cost.parts.map((p) => p.currency))].join(' and ')}, and no exchange rate was found` : `${label} by ${way.name}: no price was found` }];
    });
  });
  if (back.every((b) => b.instead === b.said)) return board;
  const lines = back.flatMap((b) => b.line ?? []);
  // The ways stand together, behind the flights and in the order they are gone.
  const nth = (key: string): number => (key === 'flights' ? 0 : /^way-\d+$/.test(key) ? Number(key.slice(4)) : Infinity);
  const all = [...budget.lines, ...lines].map((l, i) => ({ l, i })).sort((a, b) => (nth(a.l.key) === nth(b.l.key) ? 0 : nth(a.l.key) - nth(b.l.key)) || a.i - b.i).map((x) => x.l);
  const missing = budget.missing.flatMap((m) => ((of) => (of.length ? [...new Set(of.flatMap((b) => (b.line ? [] : [b.instead])))] : [m]))(back.filter((b) => b.said === m)));
  return { ...board, budget: { ...budget, lines: all, missing } };
};
