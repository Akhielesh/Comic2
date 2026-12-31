// A place in a file, written down and read back. The written form is what `ReadingPlace.at` and `LibraryHighlight.at` keep
// (shared/library/types.ts), so it has to say the same thing next year: the forms are listed at `ReaderPlace` (types.ts).
import type { ReaderPassage, ReaderPlace } from './types';

/** 0.4183 is written 0.418: a thousandth of a page is less than a line. */
const short = (n: number): string => String(Math.round(n * 1000) / 1000);
const whole = (words: string, least: number): number | null => {
  if (!/^\d{1,9}$/.test(words)) return null;
  const n = Number(words);
  return n >= least ? n : null;
};
const number = (words: string): number | null => (/^\d{1,9}(?:\.\d{1,9})?$/.test(words) ? Number(words) : null);
/** Names may hold any character; the two that part a place are written as codes. A lone half of a pair cannot be written at all. */
const coded = (name: string): string => encodeURIComponent(name.replace(/\p{Surrogate}/gu, '')).replace(/[!:]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const plain = (written: string): string | null => {
  try {
    return decodeURIComponent(written);
  } catch {
    return null;
  }
};
const CELLS = /^\$?([A-Z]{1,3})\$?(\d{1,7})(?::\$?([A-Z]{1,3})\$?(\d{1,7}))?$/i;

export const placeToAt = (place: ReaderPlace): string => {
  switch (place.in) {
    case 'page':
      return place.down ? `p:${place.page}:${short(Math.min(1, Math.max(0, place.down)))}` : `p:${place.page}`;
    case 'slide':
      return `s:${place.slide}`;
    case 'cells':
      return `x:${coded(place.sheet)}!${place.range}`;
    case 'block':
      // A block's id is the parser's own; one with a colon or a percent sign in it still comes back whole.
      return `b:${place.block.replace(/[%:]/g, (c) => (c === '%' ? '%25' : '%3A'))}${place.offset ? `:${Math.round(place.offset)}` : ''}`;
    case 'words':
      return `c:${Math.max(0, Math.round(place.offset))}`;
    case 'line':
      return `l:${place.line}`;
    case 'path':
      return `j:${place.path}`;
    case 'time':
      return `t:${short(Math.max(0, place.seconds))}`;
  }
};

/** What a highlight's place says besides where it begins: `~2`, the second time these words stand there, and `-14`, the
 *  page or slide it ends on. */
const MORE = /(?:~(\d{1,4}))?(?:-(\d{1,9}))?$/;
export const passageToAt = ({ from, to, nth }: Pick<ReaderPassage, 'from' | 'to' | 'nth'>): string => {
  if (from.in !== 'page' && from.in !== 'slide' && from.in !== 'line') return placeToAt(from);
  const last = from.in === 'page' && to?.in === 'page' ? to.page : from.in === 'slide' && to?.in === 'slide' ? to.slide : 0;
  return `${placeToAt(from)}${nth && nth > 1 ? `~${nth}` : ''}${last > (from.in === 'page' ? from.page : from.in === 'slide' ? from.slide : Infinity) ? `-${last}` : ''}`;
};
export const atToPassage = (at: string | null | undefined): Pick<ReaderPassage, 'from' | 'to' | 'nth'> | null => {
  const from = atToPlace(at);
  if (!from || !at) return null;
  const [, nth, last] = /^[psl]:/.test(at) ? (MORE.exec(at) as RegExpExecArray) : [];
  const end = whole(last ?? '', 1);
  return {
    from,
    ...(end && from.in === 'page' && end > from.page ? { to: { in: 'page' as const, page: end } } : end && from.in === 'slide' && end > from.slide ? { to: { in: 'slide' as const, slide: end } } : {}),
    ...(Number(nth) > 1 ? { nth: Number(nth) } : {})
  };
};

/** Null for words that are no place: a place from another program, or from a version that is not written yet. */
export const atToPlace = (at: string | null | undefined): ReaderPlace | null => {
  if (!at || at[1] !== ':') return null;
  const rest = /^[psl]/.test(at) ? at.slice(2).replace(MORE, '') : at.slice(2);
  switch (at[0]) {
    case 'p': {
      const [first, second, more] = rest.split(':');
      const page = whole(first, 1);
      if (page === null || more !== undefined) return null;
      if (second === undefined) return { in: 'page', page };
      const down = number(second);
      return down === null || down > 1 ? null : down ? { in: 'page', page, down } : { in: 'page', page };
    }
    case 's': {
      const slide = whole(rest, 1);
      return slide === null ? null : { in: 'slide', slide };
    }
    case 'x': {
      const mark = rest.lastIndexOf('!');
      const sheet = mark > 0 ? plain(rest.slice(0, mark)) : null;
      const range = rest.slice(mark + 1);
      return sheet === null || !CELLS.test(range) ? null : { in: 'cells', sheet, range: range.replace(/\$/g, '').toUpperCase() };
    }
    case 'b': {
      const mark = rest.indexOf(':');
      const block = (mark === -1 ? rest : rest.slice(0, mark)).replace(/%3A/g, ':').replace(/%25/g, '%');
      if (!block) return null;
      if (mark === -1) return { in: 'block', block };
      const offset = whole(rest.slice(mark + 1), 0);
      return offset === null ? null : offset ? { in: 'block', block, offset } : { in: 'block', block };
    }
    case 'c': {
      const offset = whole(rest, 0);
      return offset === null ? null : { in: 'words', offset };
    }
    case 'l': {
      const line = whole(rest, 1);
      return line === null ? null : { in: 'line', line };
    }
    case 'j':
      return { in: 'path', path: rest };
    case 't': {
      const seconds = number(rest);
      return seconds === null ? null : { in: 'time', seconds };
    }
    default:
      return null;
  }
};

/** Column 0 is A, 26 is AA. */
export const columnName = (index: number): string => {
  let name = '';
  for (let i = index; i >= 0; i = Math.floor(i / 26) - 1) name = String.fromCharCode(65 + (i % 26)) + name;
  return name;
};
export const columnIndex = (name: string): number => [...name.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Rows and columns from 0, the first corner up and to the left of the second. */
export interface CellRange {
  row: number;
  column: number;
  lastRow: number;
  lastColumn: number;
}
export const rangeToCells = (range: string): CellRange | null => {
  const m = CELLS.exec(range);
  if (!m) return null;
  const [row, column] = [Number(m[2]) - 1, columnIndex(m[1])];
  const [otherRow, otherColumn] = m[3] ? [Number(m[4]) - 1, columnIndex(m[3])] : [row, column];
  if (row < 0 || otherRow < 0) return null;
  return { row: Math.min(row, otherRow), column: Math.min(column, otherColumn), lastRow: Math.max(row, otherRow), lastColumn: Math.max(column, otherColumn) };
};
export const cellsToRange = (cells: CellRange): string => {
  const first = `${columnName(cells.column)}${cells.row + 1}`;
  const last = `${columnName(cells.lastColumn)}${cells.lastRow + 1}`;
  return first === last ? first : `${first}:${last}`;
};

const clock = (seconds: number): string => {
  const all = Math.floor(seconds);
  const [h, m, s] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
  const two = (n: number): string => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
};

/**
 * The place in words: "Page 12", "Slide 3", "Sheet1, B4 to D9", "Line 120", "1:03:05". A block or a character has no name
 * of its own, so its reader gives one ("Chapter 3"); without it the place says nothing.
 */
export const placeLabel = (place: ReaderPlace, named?: string): string => {
  switch (place.in) {
    case 'page':
      return `Page ${place.page}`;
    case 'slide':
      return `Slide ${place.slide}`;
    case 'cells':
      return `${place.sheet}, ${place.range.replace(':', ' to ')}`;
    case 'line':
      return `Line ${place.line}`;
    case 'time':
      return clock(place.seconds);
    case 'path':
      return place.path || 'The whole file';
    case 'block':
    case 'words':
      return named ?? '';
  }
};

const RANK: Record<ReaderPlace['in'], number> = { page: 0, slide: 1, cells: 2, block: 3, words: 4, line: 5, path: 6, time: 7 };
/** Which of two block ids comes first: they are counted through the file ("4.12" stands before "4.12.1" and "4.13"). */
export const compareIds = (a: string, b: string): number => {
  const [x, y] = [a.split(/[.]/), b.split(/[.]/)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    const [p, q] = [/^(\D*)(\d*)(.*)$/.exec(x[i]) as RegExpExecArray, /^(\D*)(\d*)(.*)$/.exec(y[i]) as RegExpExecArray];
    if (p[1] !== q[1]) return p[1] < q[1] ? -1 : 1;
    if (Number(p[2]) !== Number(q[2])) return Number(p[2]) - Number(q[2]);
    if (p[3] !== q[3]) return p[3] < q[3] ? -1 : 1;
  }
  return 0;
};

/** Which of two places comes first in the file. Paths have no order of their own: 0, unless they are one. */
export const comparePlaces = (a: ReaderPlace, b: ReaderPlace): number => {
  if (a.in === 'page' && b.in === 'page') return a.page - b.page || (a.down ?? 0) - (b.down ?? 0);
  if (a.in === 'slide' && b.in === 'slide') return a.slide - b.slide;
  if (a.in === 'words' && b.in === 'words') return a.offset - b.offset;
  if (a.in === 'line' && b.in === 'line') return a.line - b.line;
  if (a.in === 'time' && b.in === 'time') return a.seconds - b.seconds;
  if (a.in === 'block' && b.in === 'block') return compareIds(a.block, b.block) || (a.offset ?? 0) - (b.offset ?? 0);
  if (a.in === 'cells' && b.in === 'cells' && a.sheet === b.sheet) {
    const [x, y] = [rangeToCells(a.range), rangeToCells(b.range)];
    return x && y ? x.row - y.row || x.column - y.column : 0;
  }
  return RANK[a.in] - RANK[b.in];
};

export const samePlace = (a: ReaderPlace | null | undefined, b: ReaderPlace | null | undefined): boolean =>
  a === b || (Boolean(a && b) && placeToAt(a as ReaderPlace) === placeToAt(b as ReaderPlace));
