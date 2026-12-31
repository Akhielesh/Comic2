// A reading shelf: what somebody wants to read, reads and has finished, the pages they logged, and what follows from
// them (pace, the day they finish, the year so far, what to read next). Pure: the caller passes "today".
import type { FoundBook } from '../../../apiTypes.js';
import { byAuthor, sameTitle, titleFit, titleKey } from '../../books/match.js';
import { freeText } from '../../books/ways.js';
import { addDays, dayWords, daysBetween, weekStart } from './dates.js';
import type { Mood, ReadingData, ReadingLog, ShelfBook, ShelfList } from './types.js';

export const SHELF_WORDS: Record<ShelfList, string> = { want: 'Want to read', reading: 'Reading now', finished: 'Finished' };
export const MOOD_WORDS: Record<Mood, string> = { light: 'Light', gripping: 'Gripping', warm: 'Warm', weighty: 'Deep' };
export const MOODS: readonly Mood[] = ['light', 'gripping', 'warm', 'weighty'];

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
const whole = (n: unknown): number | undefined => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n) : undefined);

// ── The three lists ──────────────────────────────────────────────────────────

const lastLog = (d: ReadingData, bookId: string): ReadingLog | undefined =>
  d.logs.filter((l) => l.bookId === bookId && !l.past).reduce<ReadingLog | undefined>((best, l) => (!best || l.date > best.date || (l.date === best.date && l.page >= best.page) ? l : best), undefined);
/** The page somebody is on, in the reading that goes on now. */
export const pageOf = (d: ReadingData, bookId: string): number => lastLog(d, bookId)?.page ?? 0;

export const listOf = (d: ReadingData, list: ShelfList): ShelfBook[] => {
  const books = d.books.filter((b) => b.list === list);
  if (list === 'want') return books.sort((a, b) => a.place - b.place || a.added.localeCompare(b.added));
  if (list === 'finished') return books.sort((a, b) => (b.finished ?? '').localeCompare(a.finished ?? '') || b.place - a.place);
  // The book in hand first: the one read last.
  const at = (b: ShelfBook): string => lastLog(d, b.id)?.date ?? b.started ?? b.added;
  return books.sort((a, b) => at(b).localeCompare(at(a)) || b.place - a.place);
};

const first = (by: string): string => by.split(/,| and /)[0];
const sameAuthor = (a?: string, b?: string): boolean => !a || !b || titleKey(a) === titleKey(b) || byAuthor([first(a)], first(b)) || byAuthor([first(b)], first(a));
/** The same book, by its number or by its whole title and author. Another book of the same series is another book. */
export const onShelf = (d: ReadingData, book: { work?: string; title: string; by?: string }): ShelfBook | undefined =>
  d.books.find((b) => (book.work && b.work ? b.work === book.work : sameTitle(b.title, book.title) && sameAuthor(b.by, book.by)));
/** The book somebody means by a title they said: that very one, or the only one it can be. */
export const saidBook = (d: ReadingData, title: string): ShelfBook | undefined => {
  const exact = d.books.filter((b) => sameTitle(b.title, title));
  const near = exact.length ? exact : d.books.filter((b) => titleFit(b.title, title) >= 0.8);
  return near.length === 1 ? near[0] : near.find((b) => b.list === 'reading' && near.every((n) => n === b || n.list !== 'reading'));
};
/** How long it is, unless a page past its end was logged: then the copy in hand is another one, and its length is not known. */
export const lengthOf = (d: ReadingData, book: ShelfBook): number | undefined => (book.pages && pageOf(d, book.id) <= book.pages ? book.pages : undefined);
/** Every day it was finished, the latest last. */
const finishes = (b: ShelfBook): string[] => [...(Array.isArray(b.before) ? b.before : []), ...(b.list === 'finished' && b.finished ? [b.finished] : [])];

// ── Changes ──────────────────────────────────────────────────────────────────

/** What the shelf keeps of a book from the catalogue. */
export const shelfFields = (b: FoundBook, mood?: Mood): Omit<ShelfBook, 'id' | 'list' | 'place' | 'added'> => ({
  title: b.title,
  ...(b.by.length ? { by: b.by.slice(0, 2).join(', ') } : {}),
  work: b.id,
  ...(b.pages ? { pages: b.pages } : {}),
  ...(b.year ? { year: b.year } : {}),
  ...(b.cover ? { cover: b.cover } : {}),
  ...(b.gutenberg ? { gutenberg: b.gutenberg } : {}),
  ...(b.standardEbooks ? { standardEbooks: b.standardEbooks } : {}),
  ...(b.gutenberg && freeText(b)?.language ? { textIn: b.textIn ?? b.languages?.[0] } : {}),
  ...(mood ? { mood } : {})
});

/** Put a book on a list. One that is already there moves instead of standing twice. What was read before stays on record. */
export const addToShelf = (d: ReadingData, book: Omit<ShelfBook, 'id' | 'list' | 'place' | 'added'>, list: ShelfList, id: string, today: string): ReadingData => {
  const there = onShelf(d, book);
  if (there) return moveTo(d, there.id, list, today);
  const place = Math.max(0, ...d.books.map((b) => b.place)) + 1;
  return { ...d, books: [...d.books, { ...book, id, list, place, added: today, ...(list === 'want' ? {} : { started: today }), ...(list === 'finished' ? { finished: today } : {}) }] };
};

/** A finished book that goes back to another list is read again: from the first page, with the day it was finished kept. */
export const moveTo = (d: ReadingData, id: string, list: ShelfList, today: string): ReadingData => {
  const book = d.books.find((b) => b.id === id);
  if (!book || book.list === list) return d;
  const { finished: was, started, ...rest } = book;
  const again = book.list === 'finished';
  const moved: ShelfBook = {
    ...rest,
    list,
    ...(again && was ? { before: [...finishes(book)] } : {}),
    ...(list === 'want' ? (started && !again ? { started } : {}) : { started: again ? today : started ?? today }),
    ...(list === 'finished' ? { finished: today } : {})
  };
  return {
    ...d,
    books: d.books.map((b) => (b.id === id ? moved : b)),
    logs: again ? d.logs.map((l) => (l.bookId === id && !l.past ? { ...l, past: true as const } : l)) : d.logs
  };
};

export const patchBook = (d: ReadingData, id: string, patch: Partial<ShelfBook>): ReadingData => ({
  ...d,
  books: d.books.map((b) => (b.id === id ? (Object.fromEntries(Object.entries({ ...b, ...patch, id }).filter(([, v]) => v !== undefined)) as unknown as ShelfBook) : b))
});

/** Off the shelf, with its logs. */
export const takeOff = (d: ReadingData, id: string): ReadingData => ({ ...d, books: d.books.filter((b) => b.id !== id), logs: d.logs.filter((l) => l.bookId !== id) });

/** Move a wanted book to another place in the list. */
export const reorder = (d: ReadingData, id: string, to: number): ReadingData => {
  const ids = listOf(d, 'want').map((b) => b.id);
  const from = ids.indexOf(id);
  if (from < 0) return d;
  ids.splice(from, 1);
  ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
  return { ...d, books: d.books.map((b) => (b.list === 'want' && b.place !== ids.indexOf(b.id) + 1 ? { ...b, place: ids.indexOf(b.id) + 1 } : b)) };
};

/**
 * Pages read, given as the page somebody is on or as how many they read. Several sittings of one day are one row. The
 * first page given is a starting place: nobody read all of it today. The last page finishes the book, a page past it does
 * not: that copy is longer than the one listed. Going back a page or two is a correction, not reading.
 */
export const logPages = (d: ReadingData, bookId: string, said: { page?: number; pages?: number }, id: string, today: string): ReadingData => {
  const book = d.books.find((b) => b.id === bookId);
  if (!book) return d;
  const was = book.list === 'finished' ? 0 : pageOf(d, bookId);
  const read = whole(said.pages);
  const page = whole(said.page) ?? was + (read ?? 0);
  if (page === was) return d;
  const at = moveTo(d, bookId, 'reading', today);
  const mine = at.logs.filter((l) => l.bookId === bookId && !l.past);
  const todays = mine.find((l) => l.date === today);
  const before = mine.filter((l) => l.date < today).reduce<ReadingLog | undefined>((best, l) => (!best || l.date > best.date ? l : best), undefined);
  // Without a day before this one: from the page the counting began at, or the pages they say they read.
  const from = before?.page ?? Math.min(page, todays?.from ?? page - (read ?? 0));
  const row: ReadingLog = { ...(todays ?? { id, bookId, date: today }), page, pages: Math.max(0, page - Math.max(0, from)), ...(before ? {} : { from: Math.max(0, from) }) };
  const next = { ...at, logs: todays ? at.logs.map((l) => (l.id === todays.id ? row : l)) : [...at.logs, row] };
  return book.pages && page === book.pages ? moveTo(next, bookId, 'finished', today) : next;
};

export const setGoal = (d: ReadingData, year: number, books: number): ReadingData => {
  const rest = d.goals.filter((g) => g.year !== year);
  return { ...d, goals: books > 0 ? [...rest, { ...(d.goals.find((g) => g.year === year) ?? { id: String(year) }), year, books: Math.min(999, Math.round(books)) }] : rest };
};

// ── Pace ─────────────────────────────────────────────────────────────────────

const PACE_DAYS = 21;
/**
 * Pages a day over the last three weeks, days off included, of one book or of all of them. Needs two days with a page
 * logged: one evening is not a pace, and a starting place says only where the counting begins.
 */
export const paceOf = (d: ReadingData, today: string, bookId?: string): { perDay: number; readDays: number; over: number } | null => {
  const from = addDays(today, 1 - PACE_DAYS);
  const recent = d.logs.filter((l) => l.date >= from && l.date <= today && (bookId === undefined || (l.bookId === bookId && !l.past)));
  const days = [...new Set(recent.map((l) => l.date))].sort();
  const pages = recent.reduce((n, l) => n + Math.max(0, l.pages), 0);
  if (days.length < 2 || !pages) return null;
  // The day of a starting place counts for nothing: what was read on it is not known.
  const over = daysBetween(days[0], today) + (recent.some((l) => l.date === days[0] && l.pages > 0) ? 1 : 0);
  return { perDay: Math.round((pages / over) * 10) / 10, readDays: new Set(recent.filter((l) => l.pages > 0).map((l) => l.date)).size, over };
};
/** The day the last page is read at that pace, today counted when nothing was read yet. */
export const finishDay = (left: number, perDay: number, today: string): string | null => {
  if (left <= 0) return today;
  if (!(perDay > 0)) return null;
  const days = Math.ceil(left / perDay);
  return days > 3_650 ? null : addDays(today, days);
};

export interface Progress {
  page: number;
  pages?: number;
  left?: number;
  part?: number;
  finish?: string;
  /** The pace is that of everything they read: this book has none of its own yet. */
  byAll?: true;
}
export const progressOf = (d: ReadingData, book: ShelfBook, today: string): Progress => {
  const page = pageOf(d, book.id);
  const pages = lengthOf(d, book);
  if (!pages) return { page };
  const left = pages - page;
  const own = paceOf(d, today, book.id)?.perDay;
  const pace = own ?? paceOf(d, today)?.perDay;
  const finish = pace ? finishDay(left, pace, today) : null;
  return { page, pages, left, part: page / pages, ...(finish ? { finish, ...(own ? {} : { byAll: true as const }) } : {}) };
};

export const pagesByWeek = (d: ReadingData, today: string, weeks = 12): { start: string; pages: number }[] => {
  const first = addDays(weekStart(today), -7 * (weeks - 1));
  const rows = Array.from({ length: weeks }, (_, i) => ({ start: addDays(first, 7 * i), pages: 0 }));
  for (const l of d.logs) {
    const at = Math.floor(daysBetween(first, l.date) / 7);
    if (at >= 0 && at < weeks && l.date <= today) rows[at].pages += l.pages;
  }
  return rows;
};

/** The year so far, and whether the goal is in reach at the same rate. */
export const yearOf = (d: ReadingData, today: string): { year: number; done: number; goal?: number; onTrack?: number } => {
  const year = Number(today.slice(0, 4));
  const done = d.books.flatMap(finishes).filter((day) => day.startsWith(`${year}-`) && day <= today).length;
  const goal = d.goals.find((g) => g.year === year)?.books;
  const past = (daysBetween(`${year}-01-01`, today) + 1) / (daysBetween(`${year}-01-01`, `${year}-12-31`) + 1);
  // Books ahead (or behind) of an even pace through the year.
  return { year, done, ...(goal ? { goal, onTrack: Math.round((done - goal * past) * 10) / 10 } : {}) };
};

// ── What to read next ────────────────────────────────────────────────────────

const MOOD_SIGNS: [Mood, RegExp][] = [
  ['light', /\b(?:humou?r|humorous|comic|comedy|satire|wit|parody|funny|adventure|fairy tales|children|picnic)/i],
  ['gripping', /\b(?:thrillers?|suspense|mystery|detective|crime|horror|spy|spies|murder|ghost)/i],
  ['warm', /\b(?:love|romance|friendship|famil(?:y|ies)|courtship|marriage|country life|animals|food|cooking)/i],
  ['weighty', /\b(?:philosoph|war\b|history|politic|ethics|religio|biograph|death|slavery|totalitarian|economics|existential|psycholog)/i]
];
/** A mood from the subjects a library filed it under. A guess: the person can change it. */
export const moodFrom = (subjects: readonly string[] | undefined): Mood | undefined => {
  for (const s of subjects ?? []) for (const [mood, sign] of MOOD_SIGNS) if (sign.test(s)) return mood;
  return undefined;
};

export type LengthWish = 'short' | 'middle' | 'long';
export const LENGTHS: Record<LengthWish, { label: string; min: number; max: number }> = {
  short: { label: 'Short', min: 0, max: 250 },
  middle: { label: 'Medium', min: 251, max: 450 },
  long: { label: 'Long', min: 451, max: Infinity }
};
export interface Pick { book: ShelfBook; why: string[]; fits: boolean }
/** Wanted books, the best fit first, with the reasons that are true of each. */
export const pickNext = (d: ReadingData, wish: { length?: LengthWish; mood?: Mood }, today: string): Pick[] => {
  const pace = paceOf(d, today)?.perDay;
  return listOf(d, 'want')
    .map((book, i) => {
      const range = wish.length && LENGTHS[wish.length];
      const long = range && book.pages ? book.pages >= range.min && book.pages <= range.max : undefined;
      const mood = wish.mood && book.mood ? book.mood === wish.mood : undefined;
      const waited = daysBetween(book.added, today);
      const why: string[] = [];
      if (range && long) why.push(`${book.pages} pages`);
      if (range && long === undefined) why.push('page count not listed');
      if (wish.mood && mood) why.push(MOOD_WORDS[wish.mood].toLowerCase());
      if (wish.mood && !book.mood) why.push('no mood set yet');
      if (pace && book.pages) why.push(`${plural(Math.ceil(book.pages / pace), 'day')} at your pace`);
      if (waited >= 60) why.push(`on the list for ${plural(Math.round(waited / 30), 'month')}`);
      const score = (long === undefined ? 0 : long ? 4 : -4) + (mood === undefined ? 0 : mood ? 4 : -4) - i * 0.1 + Math.min(1, waited / 365);
      return { book, why, fits: long !== false && mood !== false && !(range && long === undefined && wish.mood && mood === undefined), score };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ score: _s, ...p }) => p);
};

/** The shelf in one line, for a board's brief. */
export const shelfLine = (d: ReadingData, today: string): { headline: string; value?: number; unit?: string } => {
  const book = listOf(d, 'reading')[0];
  if (book) {
    const p = progressOf(d, book, today);
    return { headline: `${book.title}: ${p.pages ? `page ${p.page} of ${p.pages}` : p.page ? `page ${p.page}` : 'just started'}${p.finish && p.left && !p.byAll ? `, done by ${dayWords(p.finish, today)}` : ''}`, ...(p.left !== undefined ? { value: p.left, unit: 'pages left' } : {}) };
  }
  const want = listOf(d, 'want');
  const { done, year } = yearOf(d, today);
  return { headline: want.length ? `${want.length} to read, next ${want[0].title}` : `${done} finished in ${year}` };
};
