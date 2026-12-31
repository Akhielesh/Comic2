// Which book was meant, how well it fits, and how long it takes to read. Plain sums over what the catalogue says, the
// same on the server and on the card.
import type { BookAsk, BookEdition, FoundBook } from '../../apiTypes.js';

/** Pages an hour for a steady reader. The card says so wherever it shows a time. */
export const PAGES_AN_HOUR = 40;

export const plain = (s: string): string =>
  s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A title without its article ("The Example", "Example, The") and its subtitle: "The Left Hand of Darkness: a novel" and "Left hand of darkness" are one. */
export const titleKey = (title: string): string => plain(title.split(/[:;(]/)[0].trim().replace(/, ?(?:the|an?)$/i, '') || title).replace(/^(?:the|an?|le|la|les|der|die|das|el|los|las) (?=.)/, '');
const words = (s: string): string[] => plain(s).split(' ').filter(Boolean);

/** A subtitle that only says what kind of book it is ("a novel") tells no two books apart. */
const KIND_ONLY = /^(?:(?:an?|the|or|ein|eine|un|une|unabridged|complete|illustrated|classic|annotated|short|collected|selected) )*(?:novels?|novellas?|memoirs?|stories|story|tales?|poems?|plays?|biography|autobiography|romance|thriller|mystery|fiction|edition|version|roman|novela|erzahlung)(?: (?:edition|version))?$/;
/** A title in its two parts: what stands before the first colon, semicolon or bracket, and what tells it from the other books of a series. */
const partsOf = (title: string): { head: string; tail: string } => {
  const at = title.search(/[:;(]/);
  const tail = at > 0 ? plain(title.slice(at)) : '';
  // Behind a bracket stands the series or the publisher ("The Second Stone (Saga, 2)"), unless it is a bare "(Volume 2)".
  return { head: titleKey(title), tail: KIND_ONLY.test(tail) || (title[at] === '(' && telling(tail).some((w) => !numbersIn(w))) ? '' : tail };
};
const SMALL = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'in', 'to', 'for', 'on', 'book', 'part', 'volume', 'vol', 'no']);
const telling = (s: string): string[] => words(s).filter((w) => !SMALL.has(w));
/** The numbers a title holds: "Example Saga 2" is not "Example Saga". */
const numbersIn = (s: string): string => words(s).filter((w) => /\d/.test(w) || /^(?:ii|iii|iv|vi|vii|viii|ix)$/.test(w)).sort().join(' ');

/** The same title: word for word, apart from the article and a subtitle that names no more than the kind of book. */
export const sameTitle = (a: string, b: string): boolean => {
  const [x, y] = [partsOf(a), partsOf(b)];
  return Boolean(x.head) && (plain(a) === plain(b) || (x.head === y.head && x.tail === y.tail));
};

/** Whether somebody is one of the authors: the whole last name, and the first name or its letter when one was given. */
export const byAuthor = (by: readonly string[], asked: string): boolean => {
  const want = words(asked);
  const last = want[want.length - 1];
  if (!last) return false;
  return by.some((name) => {
    const have = words(name);
    return have.includes(last) && (want.length < 2 || have.some((w) => w !== last && w[0] === want[0][0]));
  });
};

/** Below this a title is another book: another one of the series, usually. */
export const TITLE_FITS = 0.4;
const shared = (a: readonly string[], b: readonly string[]): number => {
  const [x, y] = [new Set(a), new Set(b)];
  return x.size && y.size ? [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size) : 0;
};
/**
 * 0 to 1: how much of the asked title the book's title is. 1 only when nothing that was asked for is missing from it: a
 * subtitle nobody asked about may stand in the title, but "Saga: The Second Stone" is not "Saga", nor another "Saga".
 */
export const titleFit = (title: string, asked: string): number => {
  const [a, b] = [partsOf(title), partsOf(asked)];
  if (!a.head || !b.head) return 0;
  if (sameTitle(title, asked)) return 1;
  if (a.head === b.head) {
    if (!b.tail) return 1;
    // The catalogue's title has no second part: it may be this book, or the first of the series.
    if (!a.tail) return numbersIn(b.tail) ? 0.35 : 0.8;
    return numbersIn(a.tail) === numbersIn(b.tail) && shared(telling(a.tail), telling(b.tail)) >= 0.6 ? 0.85 : 0.35;
  }
  // "Saga: The Second Stone" is listed by its own name.
  if (b.tail && !a.tail && a.head === partsOf(b.tail).head) return 1;
  const fit = shared(words(title), words(asked)) * 0.9;
  return numbersIn(title) === numbersIn(asked) ? fit : Math.min(fit, 0.35);
};
/** The same for a book of the catalogue, whose subtitle stands in a field of its own. */
export const bookFit = (b: Pick<FoundBook, 'title' | 'subtitle'>, asked: string): number =>
  b.subtitle && !/[:;(]/.test(b.title) ? Math.max(titleFit(`${b.title}: ${b.subtitle}`, asked), sameTitle(b.title, asked) ? 1 : 0) : titleFit(b.title, asked);

/** How well known a book is, 0 to 1, from its ratings and editions. Only ever breaks a tie. */
const known = (b: FoundBook): number => Math.min(1, Math.log10(1 + (b.rating?.count ?? 0) + (b.editions ?? 0) * 3) / 4);

/** The catalogue's own order is kept where nothing better is known: a title or an author that was asked for comes first. */
export const rankBooks = (books: readonly FoundBook[], ask: BookAsk): FoundBook[] => {
  const score = (b: FoundBook, i: number): number => {
    let s = (1 - i / Math.max(1, books.length)) * 0.6 + known(b) * 0.4 + (b.cover ? 0.15 : 0);
    const title = ask.title ?? ask.words;
    if (title) s += bookFit(b, title) * (ask.title ? 6 : 1.5);
    if (ask.author) s += byAuthor(b.by, ask.author) ? 3 : 0;
    if (ask.line) s += (b.passageMatch ?? 0) * 4;
    return s;
  };
  return books.map((b, i) => ({ b, s: score(b, i), i })).sort((x, y) => y.s - x.s || x.i - y.i).map((x) => x.b);
};

const secondPart = (b: FoundBook): string => partsOf(b.subtitle ? `${b.title}: ${b.subtitle}` : b.title).tail;
/** Whether the first book is surely the one that was named. `among`: the others found, for a name that several books of one author share. */
export const isTheOne = (book: FoundBook | undefined, ask: BookAsk, among: readonly FoundBook[] = []): boolean => {
  if (!book || !ask.title || bookFit(book, ask.title) < 1 || (ask.author && !byAuthor(book.by, ask.author))) return false;
  if (sameTitle(book.title, ask.title) || !secondPart(book)) return true;
  return !among.some((b) => b.id !== book.id && bookFit(b, ask.title!) === 1 && secondPart(b) && secondPart(b) !== secondPart(book) && !!book.by[0] && byAuthor(b.by, book.by[0]));
};

export interface Narrow {
  maxPages?: number;
  minPages?: number;
  from?: number;
  to?: number;
  language?: string;
  free?: boolean;
}
/** Can be read or heard to the end for nothing. The sources promise that for the USA only: every word about it says so. */
export const isFree = (b: FoundBook): boolean => b.access === 'free' || Boolean(b.gutenberg || b.standardEbooks || b.librivox);

/** The books that fit, and how many could not be judged because the catalogue does not say. */
export const narrowBooks = (books: readonly FoundBook[], n: Narrow): { fit: FoundBook[]; unknown: number } => {
  let unknown = 0;
  const fit = books.filter((b) => {
    if (n.language && b.languages?.length && !b.languages.includes(n.language)) return false;
    if (n.free && !isFree(b)) return false;
    if (b.year !== undefined && ((n.from !== undefined && b.year < n.from) || (n.to !== undefined && b.year > n.to))) return false;
    if (b.pages !== undefined && ((n.maxPages !== undefined && b.pages > n.maxPages) || (n.minPages !== undefined && b.pages < n.minPages))) return false;
    const blind = (b.pages === undefined && (n.maxPages !== undefined || n.minPages !== undefined)) || (b.year === undefined && (n.from !== undefined || n.to !== undefined));
    if (blind) unknown += 1;
    return !blind;
  });
  return { fit, unknown };
};

export type BookOrder = 'fit' | 'short' | 'long' | 'old' | 'new' | 'rated';
/** Books with nothing to sort by go last, in the order they had. */
export const sortBooks = (books: readonly FoundBook[], order: BookOrder): FoundBook[] => {
  if (order === 'fit') return [...books];
  // A handful of ratings says little: weigh them against an ordinary one.
  const of = (b: FoundBook): number | undefined =>
    order === 'short' || order === 'long' ? b.pages : order === 'rated' ? (b.rating ? (b.rating.value * b.rating.count + 3.5 * 20) / (b.rating.count + 20) : undefined) : b.year;
  const down = order === 'long' || order === 'new' || order === 'rated' ? -1 : 1;
  return books.map((b, i) => ({ b, v: of(b), i })).sort((x, y) => (x.v === undefined || y.v === undefined ? (x.v === undefined ? 1 : 0) - (y.v === undefined ? 1 : 0) || x.i - y.i : (x.v - y.v) * down || x.i - y.i)).map((x) => x.b);
};

export const readingMinutes = (pages: number, anHour = PAGES_AN_HOUR): number => Math.round((pages / anHour) * 60);
/** "45 min", "about 7 hours": a guess is never given to the minute. */
export const hoursWords = (minutes: number): string => {
  if (minutes < 55) return `${Math.max(5, Math.round(minutes / 5) * 5)} min`;
  const h = minutes < 600 ? Math.round(minutes / 30) / 2 : Math.round(minutes / 60);
  return `${String(h).replace('.5', '\u00bd')} hour${h === 1 ? '' : 's'}`;
};

// ── Editions ─────────────────────────────────────────────────────────────────

/** Languages an edition can be picked in, the most editions first. */
export const editionLanguages = (editions: readonly BookEdition[]): { tag: string; count: number }[] => {
  const count = new Map<string, number>();
  for (const e of editions) if (e.language) count.set(e.language, (count.get(e.language) ?? 0) + 1);
  return [...count].map(([tag, n]) => ({ tag, count: n })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
};
/** How much the catalogue knows of an edition: what makes it worth choosing. */
const told = (e: BookEdition): number => (e.cover ? 3 : 0) + (e.pages ? 2 : 0) + (e.isbn ? 2 : 0) + (e.publisher ? 1 : 0) + (e.translator ? 1 : 0);
/** One of each printing (same year, publisher and language), the best described of them. */
export const distinctEditions = (editions: readonly BookEdition[], max = 60): BookEdition[] => {
  const best = new Map<string, BookEdition>();
  for (const e of editions) {
    const key = `${e.language ?? ''}|${e.year ?? e.id}|${plain(e.publisher ?? '').split(' ')[0]}|${plain(e.translator ?? '')}`;
    const was = best.get(key);
    if (!was || told(e) > told(was)) best.set(key, e);
  }
  return [...best.values()].sort((a, b) => told(b) - told(a)).slice(0, max).sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
};
/** The edition to start on: one with a cover and an ISBN in the wanted language, the newest of them. */
export const startEdition = (editions: readonly BookEdition[], language?: string): BookEdition | undefined => {
  const pool = editions.filter((e) => !language || e.language === language);
  return [...(pool.length ? pool : editions)].sort((a, b) => told(b) - told(a) || (b.year ?? 0) - (a.year ?? 0))[0];
};

// ── Why it fits, in a few words ──────────────────────────────────────────────

/** Reasons that are true of this book and answer what was asked, the strongest first. */
export const fitWords = (b: FoundBook, ask: BookAsk): string[] => {
  const out: string[] = [];
  if (ask.line && b.passageMatch !== undefined) out.push(b.passageMatch >= 0.95 ? 'Has the line word for word' : 'Has most of the words of the line');
  if (ask.maxPages && b.pages && b.pages <= ask.maxPages) out.push(`Under ${ask.maxPages} pages`);
  if (ask.minPages && b.pages && b.pages >= ask.minPages) out.push(`Over ${ask.minPages} pages`);
  if (b.rating && b.rating.count >= 20 && b.rating.value >= 3.8) out.push(`Rated ${b.rating.value.toFixed(1)} of 5 by ${b.rating.count.toLocaleString('en')} readers`);
  if (ask.free && isFree(b)) out.push('Free in the USA');
  if (b.series?.place && /^1(?:\.0)?$/.test(b.series.place)) out.push(`First of ${b.series.name}`);
  return out;
};
