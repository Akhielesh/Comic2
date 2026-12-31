// What the trip adds up to, from prices on the board and nothing else. A line stands only on a figure somebody
// gave; what nobody gave a figure for is named in `missing`, so the total never looks complete when it is not.

import type { TripBasis, TripBoardData, TripBrief, TripBudget, TripBudgetLine, TripOption, TripPlace, TripPrice, TripWhen } from '../../../../shared/trip/types.js';
import { entersFree } from '../../../../shared/trip/free.js';
import { wayTaken } from '../../../../shared/trip/way.js';
import { carsTaken, convert, daysBetween, flightsFor, roomsFor, roomsTaken, sumIn, type Counted, type Paid } from '../../../../shared/trip/when.js';
import { landsBefore, legBetween, waysHome } from './days.js';

type Board = Pick<TripBoardData, 'brief' | 'legs' | 'monthPrices' | 'stays' | 'food' | 'sights' | 'rates' | 'days'>;
type Range = Pick<TripPrice, 'low' | 'high'>;

const peopleOf = (b: TripBrief): number => b.adults + (b.children ?? 0);
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const topOf = (p: Range): number => p.high ?? p.low;

/** How many times a price is paid. Null when its unit cannot say (a day of car hire, a meal). */
const times = (per: TripPrice['per'], brief: TripBrief, nights: number): number | null =>
  per === 'person' || per === 'ticket' ? peopleOf(brief) : per === 'group' ? 1 : per === 'ride' ? carsTaken(brief) : per === 'night' ? nights : null;
const timesWords = (per: TripPrice['per'], brief: TripBrief, nights: number): string =>
  per === 'person' || per === 'ticket' ? count(peopleOf(brief), 'person', 'people') : per === 'night' ? `${count(nights, 'night')}, one room` : per === 'ride' ? (carsTaken(brief) === 1 ? 'one ride' : `${carsTaken(brief)} cars, up to four people in each`) : 'the whole group';

/** The least sure of several: a sum is only as good as its weakest part. */
const WORST: Record<TripBasis, number> = { live: 0, seen: 0, published: 1, reported: 2, estimate: 3 };
const weakest = (list: TripBasis[]): TripBasis => list.reduce((a, b) => (WORST[b] > WORST[a] ? b : a));

/** A line in the money its prices were read in, before it is moved to the trip's own. */
interface RawLine extends Omit<TripBudgetLine, 'low' | 'high'> {
  parts: Paid[];
}

/** Every line and every hole. Pure: the same board always gives the same budget. */
export const composeBudget = (board: Board, when: TripWhen, homeCurrency?: string): TripBudget | undefined => {
  const { brief } = board;
  const { stops, origin } = brief;
  const nights = when.nights;
  const group = peopleOf(brief);
  const raw: RawLine[] = [];
  const missing: string[] = [];
  const add = (line: Omit<RawLine, 'parts'>, ...parts: RawLine['parts']) => raw.push({ ...line, parts });
  /** A line the slider adds up again in the same way. What it leaves out is named. */
  const counted = (key: string, line: Counted | null, none: string) => {
    if (line) add({ key, label: line.label, basis: line.basis, how: line.how, src: line.src, scales: line.scales }, ...line.parts);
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
    const flies = out ? out.mode === 'flight' : !brief.refuse?.includes('flight') && back.option?.mode !== 'flight' && board.monthPrices.some((p) => p.what === 'flight');
    if (flies) counted('flights', flightsFor(board, when), 'Flights: no fare was found');
    else hops.unshift([origin, stops[0], true]);
    // Back to the town the flight home leaves from, then home. The flights are one line for both ways.
    if (ways.length > 1) hops.push([ways[0].from, ways[0].to, false]);
    if (!flies || (back.option && back.option.mode !== 'flight')) hops.push([back.from, back.to, true]);
  }
  let unpriced = 0;
  hops.forEach(([from, to, main], i) => {
    if (from.key === to.key) return;
    const { option, turned } = wayOf(from, to);
    const price = option?.price;
    const n = price && times(price.per, brief, nights);
    // A return ticket already paid for the way back.
    const paid = main && i > 0 && /\b(?:round|return)\b/i.test(price?.covers ?? '') && raw.some((l) => l.key === 'way-1');
    if (paid) return;
    if (!option || !price || !n || price.per === 'night') {
      if (option?.mode === 'flight') missing.push(`Flight from ${from.name} to ${to.name}: no fare was found`);
      else unpriced += 1;
      return;
    }
    add(
      {
        key: `way-${i + 1}`, label: `${from.name} to ${to.name}`, basis: turned ? 'estimate' : price.basis, scales: 'fixed', src: price.src,
        how: [option.name, timesWords(price.per, brief, nights), price.covers, turned && 'at the price of the other direction'].filter(Boolean).join(', ')
      },
      { low: price.low * n, high: topOf(price) * n, currency: price.currency }
    );
  });
  if (unpriced) missing.push(unpriced === 1 ? 'One journey on the ground without a price' : `${unpriced} journeys on the ground without a price`);

  counted('stays', roomsFor(board, when), 'Places to stay: no price was found');
  // Across the date line the ticket may land the day before: that night needs a bed, and no line above has it.
  if (origin && raw.some((l) => l.key === 'stays') && landsBefore(wayOf(origin, stops[0]).option)) missing.push(`Rooms in ${stops[0].name} for the night before: you land there the day before you left`);
  if (group > 2 && roomsTaken(brief) === 1 && raw.some((l) => l.key === 'stays')) missing.push('A second room, if you need one');

  // Tickets for the sights the day plan really visits.
  const planned = new Set(board.days.flatMap((d) => d.items.flatMap((i) => (i.kind === 'sight' && i.ref ? [i.ref] : []))));
  const sights = board.sights.filter((s) => planned.has(s.key) && !entersFree(s));
  const tickets = sights.flatMap((s) => {
    const n = s.price && times(s.price.per, brief, nights);
    return s.price && n && s.price.per !== 'night' ? [{ price: s.price, n }] : [];
  });
  if (tickets.length) {
    add(
      { key: 'tickets', label: 'Tickets', basis: weakest(tickets.map((t) => t.price.basis)), scales: 'fixed', src: [...new Set(tickets.flatMap((t) => t.price.src))], how: `${count(group, 'person', 'people')}, ${count(tickets.length, 'sight')} in the plan` },
      ...tickets.map(({ price, n }) => ({ low: price.low * n, high: topOf(price) * n, currency: price.currency }))
    );
  }
  if (sights.length > tickets.length) missing.push(tickets.length ? `Tickets for ${count(sights.length - tickets.length, 'more sight')} without a published price` : 'Tickets: no price was found');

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
