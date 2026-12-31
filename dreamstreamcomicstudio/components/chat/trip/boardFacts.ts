// What the head of a Trip Board says about itself, and what its helpers are doing while it is being made. Pure words
// worked out from the board, so the page and the chat card say the same thing.
import { canonicalUrl } from '../../../shared/citations';
import type { TripBoardData, TripBrief, TripSectionKey, TripWhen } from '../../../shared/trip/types';
import { bedWhen, endOf, type BudgetView } from '../../../shared/trip/when';
import { formatDay, formatMoney } from './format';
import { bookBy, stopWhen, type DatedLink } from './listModel';
import { fareLinks, inWords, partyWords } from './priceModel';
import { nightsWords } from './railModel';
import { shortWords } from './seek';

// ---------------------------------------------------------------- facts ------

/** How many separate things on the board name a page they were read on, and how many pages that is. */
export const countFacts = (board: TripBoardData): { facts: number; sources: number } => {
  const used = new Set<string>();
  // Three passages of one page are three keys and one page, as under the answer.
  const known = new Map(board.sources.map((s) => [s.key, canonicalUrl(s.url)]));
  let facts = 0;
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const src = (v as { src?: unknown }).src;
    if (Array.isArray(src)) {
      const real = src.filter((k): k is string => typeof k === 'string' && known.has(k));
      if (real.length) facts += 1;
      real.forEach((k) => used.add(known.get(k)!));
    }
    for (const [key, child] of Object.entries(v)) if (key !== 'src') walk(child);
  };
  for (const [key, part] of Object.entries(board)) if (key !== 'sources' && key !== 'status' && key !== 'brief') walk(part);
  return { facts, sources: used.size };
};

const FACT_FORMAT = new Intl.NumberFormat();
export const factWords = (board: TripBoardData): string | null => {
  const { facts, sources } = countFacts(board);
  if (!facts) return null;
  return `${FACT_FORMAT.format(facts)} ${facts === 1 ? 'fact' : 'facts'} from ${FACT_FORMAT.format(sources)} ${sources === 1 ? 'source' : 'sources'}`;
};

// ------------------------------------------------------------------ who ------

const DIET: Partial<Record<TripBrief['diet'][number], string>> = { eggless: 'no eggs' };
/** Every rule about food: their own words, after the choices those words do not already say. No full stop: it stands in a line of facts. */
export const dietWords = (brief: Pick<TripBrief, 'diet' | 'dietNote'>): string => {
  const note = brief.dietNote?.trim().replace(/[.\s]+$/, '') ?? '';
  const others = brief.diet.filter((d) => !note.toLowerCase().includes(d.replace(/-?(?:free|less)$/, '')));
  return [inWords(others.map((d) => DIET[d] ?? d)), note].filter(Boolean).join(', ');
};

/** The same words where they begin a sentence. */
export const dietSentence = (brief: Pick<TripBrief, 'diet' | 'dietNote'>): string => dietWords(brief).replace(/^./, (c) => c.toUpperCase());

/** "2 people, 6 nights". */
export const whoWords = (brief: TripBrief, when: TripWhen): string => `${partyWords(brief)}, ${nightsWords(when.nights)}`;

const country = (code: string): string => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
};

/**
 * The whole trip in one paragraph, for a chat that has never seen it: where, when, who, what they eat, and what they
 * picked. Without it "keep everything as it is" would keep nothing.
 */
export const tripInWords = (board: Pick<TripBoardData, 'brief'>, when: TripWhen, picked: readonly string[] = []): string => {
  const { brief } = board;
  const [home, ...rest] = brief.origin ? routeOf(brief, when) : [null, ...routeOf(brief, when)];
  const towns = inWords(rest.map((s) => (s!.nights === undefined ? s!.name : `${s!.name} (${nightsWords(s!.nights)})`)));
  const food = dietWords(brief);
  return [
    `The trip: ${home ? `from ${home.name} to ` : ''}${towns}, ${formatDay(when.start, 'full')} to ${formatDay(endOf(when), 'full')}, ${whoWords(brief, when)}.`,
    food ? `Food: ${food}.` : '',
    brief.passports?.length ? `Passport: ${inWords(brief.passports.map(country))}.` : '',
    brief.budget ? `Budget: ${formatMoney(brief.budget.amount, brief.budget.currency)} ${brief.budget.per === 'person' ? 'a person' : 'in all'}.` : '',
    brief.mustDo.length ? `Must do: ${brief.mustDo.join(', ')}.` : '',
    brief.interests.length ? `Likes: ${brief.interests.join(', ')}.` : '',
    brief.avoid.length ? `Avoid: ${brief.avoid.join(', ')}.` : '',
    picked.length ? `Already picked: ${picked.join(', ')}.` : ''
  ].filter(Boolean).join(' ');
};

export interface RouteStep {
  key: string;
  name: string;
  /** Nights there on the chosen dates. Absent on the way out and on a one stop trip, where the head says it already. */
  nights?: number;
}
/** The way there, in order, with the nights in a bed each stop gets on the chosen dates, as the rooms and the budget count them. */
export const routeOf = (brief: TripBrief, when: TripWhen): RouteStep[] => {
  const split = brief.stops.length > 1 && brief.stops.every((s) => s.nights);
  return [
    ...(brief.origin ? [{ key: brief.origin.key, name: brief.origin.name }] : []),
    ...brief.stops.map((s) => ({ key: s.key, name: s.name, ...(split ? { nights: stopWhen(brief, s.key, bedWhen(when)).nights } : {}) }))
  ];
};

// ---------------------------------------------------------------- money ------

/** How the total stands against what they want to spend, for a line that has already said the total. */
export const leftWords = ({ limit, currency, high, low, missing }: BudgetView): string | null => {
  if (!limit) return null;
  const money = (n: number) => formatMoney(Math.round(Math.abs(n)), currency);
  const amount = `the ${money(limit.amount)} you want to spend`;
  if (limit.without && limit.verdict !== 'over') return `That is not the whole trip yet, so nobody can say if it fits ${amount}. Still to come: ${inWords(limit.without)}.`;
  if (limit.verdict === 'under') {
    if (Math.round(limit.left) === 0) return `That is all of ${amount}.`;
    return `At least ${money(limit.left)} of ${amount} is left${missing.length ? ' for what is not counted yet' : ''}.`;
  }
  if (limit.verdict === 'close') return `The low end fits ${amount}. The high end is ${money(high - limit.amount)} over it.`;
  return `That is over ${amount}, by at least ${money(low - limit.amount)}.`;
};

// ------------------------------------------------------------- what next ------

export interface NextStep {
  words: string;
  link?: DatedLink;
}
/** The one thing worth doing now: the booking that runs out first, else the exact fare on the chosen dates. */
export const nextStep = (board: TripBoardData, when: TripWhen, hidden: ReadonlySet<string>, today: string): NextStep | null => {
  if (when.start < today) return null;
  const booking = board.sights
    .filter((s) => !hidden.has(s.key))
    .flatMap((s) => {
      const by = bookBy(s.bookAhead, s, board, when, today);
      return by ? [{ name: s.name, ...by }] : [];
    })
    .sort((a, b) => a.by.localeCompare(b.by))[0];
  if (booking) return { words: booking.past ? `${booking.name} is usually booked earlier than this. Look today.` : `Book ${booking.name} by ${formatDay(booking.by, 'weekday')}.` };
  const link = fareLinks(board, 'flight', when)[0];
  return link ? { words: 'Next, the exact fare.', link } : null;
};

// --------------------------------------------------------- being made ------

/** What a helper is doing, in the words of the person it is doing it for. */
export const checkingWords = (key: TripSectionKey, brief: Pick<TripBrief, 'stops' | 'diet' | 'dietNote' | 'origin'>): string => {
  const places = inWords([...new Set(brief.stops.map((s) => s.name))]);
  const words: Record<TripSectionKey, string> = {
    climate: `Reading years of daily weather in ${places}`,
    flights: brief.origin ? `Looking for fares from ${brief.origin.name}, month by month` : 'Looking for fares, month by month',
    ground: 'Comparing trains, buses and cars',
    stays: `Reading what guests say about places to stay in ${places}`,
    food: brief.diet.length || brief.dietNote ? 'Checking which kitchens fit your diet' : `Looking for places to eat in ${places}`,
    sights: 'Checking sights, opening hours and tickets',
    calendar: 'Checking public holidays and events',
    entry: 'Reading entry rules and official advice',
    money: 'Adding up what the trip costs',
    news: 'Looking for news that may change the trip',
    photos: 'Finding pictures with a name to credit',
    days: 'Planning the days, once the rest is in'
  };
  return words[key];
};

export interface Progress {
  done: number;
  total: number;
  /** "Now checking fares and places to stay." */
  now: string;
}
/** How far the helpers are. Null once every one of them has finished. */
export const progressOf = (board: Pick<TripBoardData, 'status'>): Progress | null => {
  const open = board.status.filter((s) => s.state === 'waiting' || s.state === 'working');
  if (!open.length) return null;
  const working = open.filter((s) => s.state === 'working').map((s) => shortWords(s.key));
  const said = working.length > 3 ? `${working.slice(0, 2).join(', ')} and ${working.length - 2} more` : inWords(working);
  return { done: board.status.length - open.length, total: board.status.length, now: said ? `Now checking ${said}.` : 'Starting.' };
};

/** Whether a helper for this part is still at work, and whether it has begun. */
export const partState = (board: Pick<TripBoardData, 'status'>, keys: readonly TripSectionKey[]): 'done' | 'waiting' | 'working' => {
  const states = board.status.filter((s) => keys.includes(s.key)).map((s) => s.state);
  if (states.includes('working')) return 'working';
  return states.includes('waiting') ? 'waiting' : 'done';
};
