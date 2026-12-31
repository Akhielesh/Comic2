// What the trip adds up to, from prices on the board and nothing else. A line stands only on a figure somebody
// gave; what nobody gave a figure for is named in `missing`, so the total never looks complete when it is not.

import type { TripBoardData, TripBrief, TripBudget, TripBudgetLine, TripOption, TripPlace, TripPrice, TripWhen } from '../../../../shared/trip/types.js';
import { wayTaken } from '../../../../shared/trip/way.js';
import { convert, daysBetween, flightsFor, HOME_OPEN, onTheirWays, roomsFor, roomsTaken, sumIn, ticketsFor, tripKind, wayFor, type Counted, type Paid } from '../../../../shared/trip/when.js';
import { landsBefore, legBetween, waysHome } from './days.js';

type Board = Pick<TripBoardData, 'brief' | 'legs' | 'monthPrices' | 'stays' | 'food' | 'sights' | 'rates' | 'days'>;
type Range = Pick<TripPrice, 'low' | 'high'>;

const peopleOf = (b: TripBrief): number => b.adults + (b.children ?? 0);
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const topOf = (p: Range): number => p.high ?? p.low;

/** A line in the money its prices were read in, before it is moved to the trip's own. */
interface RawLine extends Omit<TripBudgetLine, 'low' | 'high'> {
  parts: Paid[];
}

/** Every line and every hole. Pure: the same board always gives the same budget. */
export const composeBudget = (board: Board, dates: TripWhen, homeCurrency?: string): TripBudget | undefined => {
  const { brief } = board;
  // A night on the way to a town is no night in a room there.
  const { when } = onTheirWays(board, dates);
  const { stops, origin } = brief;
  const nights = when.nights;
  const group = peopleOf(brief);
  const raw: RawLine[] = [];
  const missing: string[] = [];
  const add = (line: Omit<RawLine, 'parts'>, ...parts: RawLine['parts']) => raw.push({ ...line, parts });
  const counting = (key: string, { label, basis, how, src, scales, parts }: Counted) => add({ key, label, basis, how, src, scales }, ...parts);
  /** A line the slider adds up again in the same way. What it leaves out is named. */
  const counted = (key: string, line: Counted | null, none: string) => {
    if (line) counting(key, line);
    missing.push(...(line ? line.missing : [none]));
  };

  // Getting there and moving on. The way that is counted is the one the day plan takes.
  const wayOf = (from: TripPlace, to: TripPlace): { option: TripOption | null; turned: boolean } => {
    const leg = legBetween(board.legs, from.key, to.key);
    return { option: leg ? wayTaken(board, leg) : null, turned: !!leg && leg.from !== from.key };
  };
  const hops: [TripPlace, TripPlace, boolean][] = stops.slice(1).map((s, i) => [stops[i], s, false]);
  if (origin) {
    const out = wayOf(origin, stops[0]).option;
    const ways = waysHome(board).map(({ from, to }) => ({ from, to, option: wayOf(from, to).option }));
    const back = ways[ways.length - 1];
    const flies = out ? out.mode === 'flight' : !brief.refuse?.includes('flight') && back?.option?.mode !== 'flight' && board.monthPrices.some((p) => p.what === 'flight');
    if (flies) counted('flights', flightsFor(board, when), 'Flights: no fare was found');
    else hops.unshift([origin, stops[0], true]);
    // Back to the town the flight home leaves from, then home. The flights are one line for both ways.
    if (ways.length > 1) hops.push([ways[0].from, ways[0].to, false]);
    if (back && (!flies || (back.option && back.option.mode !== 'flight'))) hops.push([back.from, back.to, true]);
  }
  let unpriced = 0;
  hops.forEach(([from, to, main], i) => {
    if (from.key === to.key) return;
    const { option, turned } = wayOf(from, to);
    // A return ticket already paid for the way back.
    if (main && i > 0 && option?.price && tripKind(option.price.covers) === 'round' && raw.some((l) => l.key === 'way-1')) return;
    const line = option && wayFor(option, brief, nights, turned);
    if (line) return counting(`way-${i + 1}`, { ...line, label: `${from.name} to ${to.name}` });
    // Only halves of return tickets are left: nobody sells one of them alone.
    if (!option && to.key === origin?.key && board.legs.some((l) => l.kind !== 'local' && l.to === to.key && l.options.some((o) => o.withOut))) missing.push(HOME_OPEN);
    else if (option?.mode === 'flight') missing.push(`Flight from ${from.name} to ${to.name}: no fare was found`);
    else unpriced += 1;
  });
  if (unpriced) missing.push(unpriced === 1 ? 'One journey on the ground without a price' : `${unpriced} journeys on the ground without a price`);

  const rooms = roomsFor(board, when);
  const asIfThere = rooms ? null : roomsFor(board, dates);
  // Every night is on the way. The line stands all the same: one night more and there is a room to pay.
  if (asIfThere) counting('stays', { ...asIfThere, how: 'no night in a room', parts: [{ low: 0, high: 0, currency: asIfThere.parts[0].currency }] });
  else counted('stays', rooms, 'Places to stay: no price was found');
  // Across the date line the ticket may land the day before: that night needs a bed, and no line above has it.
  if (origin && raw.some((l) => l.key === 'stays') && landsBefore(wayOf(origin, stops[0]).option)) missing.push(`Rooms in ${stops[0].name} for the night before: you land there the day before you left`);
  if (group > 2 && roomsTaken(brief) === 1 && raw.some((l) => l.key === 'stays')) missing.push('A second room, if you need one');

  // Tickets for the sights the day plan really visits.
  const tickets = ticketsFor(board, nights);
  if (tickets?.parts.length) counting('tickets', tickets);
  if (tickets?.without) missing.push(tickets.parts.length ? `Tickets for ${count(tickets.without, 'more sight')} without a published price` : 'Tickets: no price was found');

  // Food: only when several kitchens on this board gave a price, and then it is an estimate that says so.
  const meals = board.food.flatMap((f) => (f.price && (f.price.per === 'meal' || f.price.per === 'person') ? [f.price] : []));
  if (meals.length > 1) {
    const currency = meals[0].currency;
    const inOne = meals.flatMap((p) => {
      const [low, high] = [convert(p.low, p.currency, currency, board.rates), convert(topOf(p), p.currency, currency, board.rates)];
      return low === null || high === null ? [] : [{ low, high }];
    });
    const n = group * nights * 2;
    add(
      { key: 'food', label: 'Food', basis: 'estimate', scales: 'nights', src: [...new Set(meals.flatMap((p) => p.src))], how: `${count(group, 'person', 'people')}, two meals a day for ${count(nights, 'day')}, at the prices of ${meals.length} places on this board` },
      { low: Math.min(...inOne.map((p) => p.low)) * n, high: Math.max(...inOne.map((p) => p.high)) * n, currency }
    );
  } else missing.push('Food: too few prices were found');
  missing.push('Rides around town and to the airport', 'Travel insurance', 'Shopping and extras');

  // One currency for all: theirs, or else the one most lines can be told in.
  const choices = [...new Set([brief.budget?.currency, homeCurrency, origin?.currency, stops[0].currency, ...raw.flatMap((l) => l.parts.map((p) => p.currency))].filter((c): c is string => !!c))];
  const inside = (line: RawLine, to: string) => sumIn(line.parts, to, board.rates);
  const reach = (c: string): number => raw.filter((l) => inside(l, c)).length;
  const currency = choices.reduce<string | undefined>((best, c) => (best === undefined || reach(c) > reach(best) ? c : best), undefined);
  if (!currency) return undefined;
  const lines = raw.flatMap((line): TripBudgetLine[] => {
    const sum = inside(line, currency);
    const { parts, ...rest } = line;
    if (!sum) {
      missing.unshift(`${line.label}: priced in ${[...new Set(parts.map((p) => p.currency))].join(' and ')}, and no exchange rate was found`);
      return [];
    }
    // A sum in another currency also stands on the rate it was moved with.
    const moved = parts.some((p) => p.currency !== currency) ? board.rates.filter((r) => [r.from, r.to].some((c) => parts.some((p) => p.currency === c)) || [r.from, r.to].includes(currency)).slice(0, 2).flatMap((r) => r.src) : [];
    return [{ ...rest, low: Math.round(sum.low * 100) / 100, high: Math.round(sum.high * 100) / 100, src: [...new Set([...rest.src, ...moved])] }];
  });
  return lines.length ? { currency, lines, missing } : undefined;
};
