// Whether something is missing because nobody has looked yet, because the answer ended before anybody could, or because
// it was looked for and is not there. Three different sentences: only the last one is "not found".
import type { TripBoardData, TripBrief, TripSectionKey } from '../../../shared/trip/types';
import { todayHere } from './listModel';

export type Seek = 'looking' | 'cut' | 'done';

type Status = Pick<TripBoardData, 'status'>;

const isOpen = (state: string): boolean => state === 'waiting' || state === 'working';

/** Where the search for these parts stands. While one of them is still being looked for, all of them are. */
export const seekOf = ({ status }: Status, keys: readonly TripSectionKey[]): Seek => {
  const own = status.filter((s) => keys.includes(s.key));
  return own.some((s) => isOpen(s.state)) ? 'looking' : own.some((s) => s.cut) ? 'cut' : 'done';
};

const FARE: Record<Seek, string> = { looking: 'checking fares', cut: 'not checked', done: 'no fare known' };
/** They want no flights, so nobody looked for a fare and none is missing. */
export const noFlights = ({ brief, monthPrices }: Pick<TripBoardData, 'brief' | 'monthPrices'>): boolean => !!brief.refuse?.includes('flight') && !monthPrices.some((p) => p.what === 'flight');
/**
 * In the place of a fare, once the search is over. Not every month of a long window is asked for, so it is "known" and
 * not "found": which months were asked is said in the gap of the flights.
 */
export const noFare = (board: Pick<TripBoardData, 'status' | 'brief' | 'monthPrices'>): string => (noFlights(board) ? 'no flights, as you asked' : FARE[seekOf(board, ['flights'])]);

const WEATHER: Record<Seek, string> = { looking: 'checking past years', cut: 'not checked', done: 'not known' };
export const noWeather = (board: Status): string => WEATHER[seekOf(board, ['climate'])];

/** What the board itself says about a town with an empty list: nobody looked there, nobody answered, or it was searched. */
export type Sought = 'skipped' | 'unanswered' | 'searched';
export const soughtIn = ({ gaps }: Pick<TripBoardData, 'gaps'>, section: TripSectionKey, name: string, keys: readonly string[]): Sought => {
  // The same said of many towns is one gap that names them all and belongs to none.
  const said = gaps.filter((g) => g.section === section && g.text.includes(name) && (!g.placeKey || keys.includes(g.placeKey))).map((g) => g.text);
  return said.some((t) => /\bnot looked up\b/i.test(t)) ? 'skipped' : said.some((t) => /\bjust now\b/i.test(t)) ? 'unanswered' : 'searched';
};

export const CUT_NOTE = 'Not finished. The answer ended before this was checked.';

/**
 * A board whose answer is over. A part that says "working" then is not: nobody works on it, and the page would wait for
 * ever. It is marked as cut off, which every part of the board can say.
 */
export const settleBoard = (board: TripBoardData, live: boolean): TripBoardData =>
  live || !board.status.some((s) => isOpen(s.state)) ? board : { ...board, status: board.status.map((s) => (isOpen(s.state) ? { ...s, state: 'none', cut: true, note: CUT_NOTE } : s)) };

/** A plan is made in well under a minute. */
const MAKING_MS = 3 * 60_000;
/** Away from its answer (a shared page, a copy) only the clock can tell whether somebody may still be at work. */
export const mayBeLive = (board: Pick<TripBoardData, 'asOf'>, now = Date.now()): boolean => {
  const age = now - Date.parse(board.asOf);
  return Number.isFinite(age) && age < MAKING_MS;
};

const SHORT: Record<TripSectionKey, string> = {
  climate: 'weather', flights: 'fares', ground: 'trains and roads', stays: 'places to stay', food: 'places to eat', sights: 'sights',
  calendar: 'holidays and events', entry: 'entry rules', money: 'costs', news: 'news', photos: 'pictures', days: 'the day plan'
};
/** One part in the fewest words: "fares", "places to stay". */
export const shortWords = (key: TripSectionKey): string => SHORT[key];

/** The parts the answer did not get to. */
export const cutParts = ({ status }: Status): TripSectionKey[] => status.filter((s) => s.cut).map((s) => s.key);

const list = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
export const cutWords = (keys: readonly TripSectionKey[]): string => list(keys.map(shortWords));

/** The whole request, because the chat sends it as it stands. */
export const askAgain = (brief: Pick<TripBrief, 'title'>, keys: readonly TripSectionKey[]): string =>
  `Finish my trip "${brief.title}". Look again for ${cutWords(keys)}. Keep the dates and everything else as they are.`;

// ----------------------------------------------------------------- age ------

const reworded = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(reworded);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'basis' && v === 'live' ? 'seen' : reworded(v)]));
};
/**
 * A board opened on a later day than it was checked: what a booking service answered then is no live price any more. Only
 * the word for it changes, never an amount, and it is said of what is on the screen, not written into what is saved.
 */
export const agedBoard = (board: TripBoardData, now = new Date()): TripBoardData =>
  todayHere(new Date(board.asOf)) === todayHere(now) ? board : (reworded(board) as TripBoardData);

/** The parts of an older board with prices that move from day to day. */
export const agedParts = (board: Pick<TripBoardData, 'legs' | 'stays' | 'monthPrices'>): TripSectionKey[] => {
  const seen = (price?: { basis: string }) => price?.basis === 'seen';
  const ways = board.legs.flatMap((l) => l.options).filter((o) => seen(o.price));
  return [
    ...(ways.some((o) => o.mode === 'flight') || board.monthPrices.some((m) => m.what === 'flight' && seen(m)) ? (['flights'] as const) : []),
    ...(ways.some((o) => o.mode !== 'flight') ? (['ground'] as const) : []),
    ...(board.stays.some((s) => seen(s.price)) || board.monthPrices.some((m) => m.what !== 'flight' && seen(m)) ? (['stays'] as const) : [])
  ];
};

export const askPrices = (brief: Pick<TripBrief, 'title'>, keys: readonly TripSectionKey[]): string =>
  `Look up the prices of my trip "${brief.title}" again: ${cutWords(keys)}. Keep the dates and everything else as they are.`;
