// What the money sections of the Trip Board work out before they draw: one price a month on one scale, how the figures
// are known, the links that open on the chosen dates, and how a total stands against what the person wants to spend.
import { childrenInWords } from '../../../shared/trip/ages';
import type { TripBasis, TripBoardData, TripLink, TripMonthPrice, TripPlace, TripWhen } from '../../../shared/trip/types';
import { bedWhen, convert, monthsBetween, priceForMonth, type BudgetView } from '../../../shared/trip/when';
import { BASIS_WORDS, formatMoney, formatMonth, inWords, isQuoted } from './format';
import { datedLinks, daysAt, gapLinks, type DatedLink } from './listModel';

export interface MonthFare {
  month: string;
  price: TripMonthPrice | null;
  /** In the money of the chart. Absent when there is no price, or no published rate to move it with. */
  low?: number;
  high?: number;
}

export interface FareYear {
  what: TripMonthPrice['what'];
  currency: string;
  months: MonthFare[];
  /** Months quoted in a currency nothing converts: they are said in words, not drawn on a scale that is not theirs. */
  apart: MonthFare[];
}

const commonest = (list: readonly string[]): string => {
  const count = new Map<string, number>();
  for (const v of list) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
};

/** Every month of the window with its price, in the currency most of them are quoted in. Null when none has one. */
export const fareYear = (board: Pick<TripBoardData, 'monthPrices' | 'brief' | 'rates'>, what: TripMonthPrice['what']): FareYear | null => {
  const found = monthsBetween(board.brief.windowFrom, board.brief.windowTo).map((month) => ({ month, price: priceForMonth(board.monthPrices, what, month) }));
  const currency = commonest(found.flatMap((m) => (m.price ? [m.price.currency] : [])));
  if (!currency) return null;
  const months = found.map(({ month, price }): MonthFare => {
    if (!price) return { month, price };
    const low = convert(price.low, price.currency, currency, board.rates);
    const high = price.high === undefined ? null : convert(price.high, price.currency, currency, board.rates);
    return { month, price, ...(low === null ? {} : { low, ...(high === null ? {} : { high }) }) };
  });
  return { what, currency, months, apart: months.filter((m) => m.price && m.low === undefined) };
};

const alike = (a: TripMonthPrice, b: TripMonthPrice): boolean => a.basis === b.basis && a.per === b.per && (a.covers ?? '') === (b.covers ?? '');

/** The chosen month against the cheapest one that is known in the same way. Null when there is nothing to compare. */
export const againstCheapest = (year: FareYear, month: string): { month: string; more: number; /** Every month that costs as little. */ least: string[]; of: number } | null => {
  const here = year.months.find((m) => m.month === month);
  if (!here?.price || here.low === undefined) return null;
  const others = year.months.filter((m) => m.price && m.low !== undefined && alike(m.price, here.price!));
  if (others.length < 2) return null;
  const least = others.reduce((a, b) => (b.low! < a.low! ? b : a));
  const same = others.filter((m) => Math.round(m.low!) === Math.round(least.low!)).map((m) => m.month);
  return { month: least.month, more: here.low - least.low!, least: same, of: others.length };
};

export { inWords };

/** A part of the cost inside a sentence. "Lisbon to Porto: the fare is not kept" begins with a name, which keeps its capital. */
export const partInLine = (part: string): string => (/: the fare is not kept$/.test(part) ? part : part.charAt(0).toLowerCase() + part.slice(1));

const QUOTED = { live: 'live prices', seen: 'prices when checked' };
/** How the figures are known: one sentence when they all are in the same way, else which months are which. */
export const basisSentence = (year: FareYear): string => {
  const groups = new Map<TripBasis, string[]>();
  for (const m of year.months) if (m.price) groups.set(m.price.basis, [...(groups.get(m.price.basis) ?? []), m.month]);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  // A live fare is asked for one day, so it is not a live price for the rest of its month.
  const oneDay = year.months.every((m) => !m.price || !isQuoted(m.price.basis) || (m.price.when?.length ?? 0) > 7);
  if (groups.size === 1) {
    const [basis] = [...groups.keys()];
    if (isQuoted(basis)) return `${cap(QUOTED[basis === 'live' ? 'live' : 'seen'])}${oneDay ? ', each seen for one day of its month' : ''}.`;
    return basis === 'estimate' ? 'All estimates.' : `All ${BASIS_WORDS[basis]}.`;
  }
  return `${[...groups.entries()].map(([basis, months]) => `${cap(isQuoted(basis) ? `${QUOTED[basis === 'live' ? 'live' : 'seen']}${oneDay ? ', each seen for one day' : ''}` : basis === 'estimate' ? 'estimates' : BASIS_WORDS[basis])}: ${inWords(months.map((m) => formatMonth(m)))}`).join('. ')}.`;
};

/** Where the exact price is: the links of the main journeys and of the gap in this section, on the chosen dates. */
export const fareLinks = (board: Pick<TripBoardData, 'legs' | 'gaps' | 'stays' | 'brief'>, what: TripMonthPrice['what'], when: TripWhen): DatedLink[] => {
  const dated = (template: string) => /\{(?:depart|return|month|day\d)/.test(template);
  const own = (links: readonly TripLink[]) => links.filter((l) => dated(l.template));
  const gaps = (section: 'flights' | 'stays', on: TripWhen) => board.gaps.filter((g) => g.section === section).flatMap((g) => gapLinks(board.brief, { ...g, links: own(g.links) }, on));
  const beds = bedWhen(when);
  const links =
    what === 'flight'
      ? [...datedLinks(own(board.legs.filter((l) => l.kind === 'main').flatMap((l) => l.options.filter((o) => o.mode === 'flight').flatMap((o) => o.links))), when, board.brief), ...gaps('flights', when)]
      // A room is for the nights at its own stop, from the day the first bed is needed.
      : [...board.stays.flatMap((s) => datedLinks(own(s.links), daysAt(board.brief, s.placeKey, beds), board.brief, beds)), ...gaps('stays', beds)];
  // One way in for each service: five fares of one site are one page there.
  const seen = new Set<string>();
  return links.filter((l) => !seen.has(l.provider) && !!seen.add(l.provider)).slice(0, 4);
};

// -------------------------------------------------------------- budget ------

/** The total against what they said they want to spend, in words. Nothing is called "good": it is their money. */
export const limitWords = (budget: BudgetView): string | null => {
  const { limit, currency, low, high, missing } = budget;
  if (!limit) return null;
  const money = (n: number) => formatMoney(Math.round(Math.abs(n)), currency);
  const amount = `the ${money(limit.amount)} you want to spend`;
  const total = Math.round(low) === Math.round(high) ? money(low) : `${money(low)} to ${money(high)}`;
  // Without a flight or the rooms, a low total says nothing about the trip.
  if (limit.without && limit.verdict !== 'over') return `${total} is not the whole trip yet, so nobody can say if it fits ${amount}. Still to come: ${inWords(limit.without)}.`;
  if (limit.verdict === 'under') {
    if (Math.round(limit.left) === 0) return `${total} is all of ${amount}${missing.length ? ', and not everything is counted yet' : ''}.`;
    return `${total} is within ${amount}, with at least ${money(limit.left)} left${missing.length ? ' for what is not counted yet' : ''}.`;
  }
  const more = missing.length ? ' Not everything is counted yet.' : '';
  if (limit.verdict === 'close') return `The low end of ${total} fits ${amount}. The high end is ${money(high - limit.amount)} over it.${more}`;
  return `${total} is over ${amount}, by at least ${money(low - limit.amount)}.${more}`;
};

/** The line of the budget a place or a journey is counted in, so that pointing at one lights the other. */
export const budgetLineOf = (board: Pick<TripBoardData, 'budget' | 'legs' | 'stays' | 'food' | 'sights'>, key: string | null | undefined): string | null => {
  const lines = board.budget?.lines ?? [];
  if (!key || !lines.length) return null;
  const leg = board.legs.find((l) => l.key === key || l.options.some((o) => o.key === key));
  if (leg) {
    const way = `${leg.fromName} to ${leg.toName}`.toLowerCase();
    return (lines.find((l) => l.label.toLowerCase() === way) ?? (leg.kind === 'main' ? lines.find((l) => l.scales === 'month-flight') : undefined))?.key ?? null;
  }
  const line = (k: string) => lines.find((l) => l.key === k)?.key ?? null;
  if (board.stays.some((s) => s.key === key)) return line('stays') ?? lines.find((l) => l.scales === 'month-stay' || /^(?:rooms?|places to stay)$/i.test(l.label))?.key ?? null;
  if (board.food.some((f) => f.key === key)) return line('food');
  return board.sights.some((s) => s.key === key && s.price) ? line('tickets') : null;
};

/** "2 people" for a total that covers the group. */
export const partyWords = (brief: { adults: number; children?: number; childAges?: number[] }): string => {
  const adults = `${brief.adults} ${brief.children ? (brief.adults === 1 ? 'adult' : 'adults') : brief.adults === 1 ? 'person' : 'people'}`;
  return brief.children ? `${adults} and ${childrenInWords(brief)}` : adults;
};

export const placesOf = (board: { brief: { origin?: TripPlace; stops: TripPlace[] } }): string | null => {
  const { origin, stops } = board.brief;
  return origin && stops[0] ? `${origin.name} to ${stops[0].name}` : null;
};
