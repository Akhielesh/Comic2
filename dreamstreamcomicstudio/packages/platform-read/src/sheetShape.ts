// What a sheet looks like to a person who opens it: which row names the columns, where the rows of data end, which one is
// the total, and what each column holds. Guesses, made the same way for the reader (the heading that stays in view, the
// sort that leaves the total alone) and for the assistant's text.
import { KIND, type Area, type SheetCells } from './cells.js';
import { isoMoment, numberFormat, plainNumber } from './numberFormat.js';

export interface SheetShape {
  /** The row that names the columns, from 0; null when none does. */
  head: number | null;
  /** The rows of data under it (or all rows). `rows` may be 0. */
  body: Area;
  /** Rows right under the data that sum it up. */
  total: number | null;
}

const TOTAL = /^(?:grand\s+|sub[\s-]?)?total(?:s|e|en|es)?\b|^(?:sum|sums|summe|gesamt\w*|insgesamt|somme|totaal|suma|soma|totalt|summa|итого|всего|合计|合計|总计|總計|합계|المجموع|الإجمالي|סה"כ|toplam|razem)\b/iu;

interface RowFacts {
  filled: number;
  words: number;
  /** Words short enough to name something, and those of them that stand there once. */
  short: number;
  names: number;
  years: number;
  first: string;
  bold: number;
}
const factsOf = (sheet: SheetCells, row: number, from: number, to: number): RowFacts => {
  const facts: RowFacts = { filled: 0, words: 0, short: 0, names: 0, years: 0, first: '', bold: 0 };
  const seen = new Set<string>();
  sheet.eachIn(row, (spot, column) => {
    if (column < from || column >= to) return;
    const kind = spot.part.kinds[spot.i];
    if (kind === KIND.empty) return;
    facts.filled += 1;
    if (sheet.lookOf(spot).bold) facts.bold += 1;
    if (kind === KIND.text) {
      facts.words += 1;
      const words = sheet.ownWords(spot)?.trim() ?? '';
      if (!facts.first) facts.first = words;
      if (words && words.length <= 80) {
        facts.short += 1;
        if (!seen.has(words)) facts.names += 1;
      }
      seen.add(words);
    } else if (kind === KIND.date || (kind === KIND.number && spot.part.numbers[spot.i] >= 1900 && spot.part.numbers[spot.i] <= 2100 && Number.isInteger(spot.part.numbers[spot.i]))) facts.years += 1;
  });
  return facts;
};

const LOOK_IN = 25;

const headOf = (sheet: SheetCells, from: number, to: number): number | null => {
  const filter = sheet.foot?.filter;
  if (filter && filter.columns > 1) return filter.row;
  const { rows: frozen } = sheet.head.frozen;
  const last = Math.min(sheet.rows, LOOK_IN);
  const rows = Array.from({ length: Math.max(last, Math.min(frozen, 50)) }, (_, r) => factsOf(sheet, r, from, to));
  const names = (r: RowFacts): boolean => r.filled >= Math.min(2, to - from) && r.names + r.years >= r.filled * 0.95 && r.names > 0;
  // The last row held at the top is the heading when it is all short words, even if one of them comes twice.
  const held = frozen > 0 ? rows[frozen - 1] : undefined;
  if (held && held.filled >= Math.min(2, to - from) && held.short > 0 && held.short + held.years >= held.filled * 0.95) return frozen - 1;
  const widest = Math.max(0, ...rows.map((r) => r.filled));
  if (widest < 1 || rows.length < 2) return null;
  for (let r = 0; r < rows.length - 1; r += 1) {
    const [one, next] = [rows[r], rows[r + 1]];
    if (!one.filled) continue;
    if (one.filled < Math.max(1, widest * 0.6) || (widest > 1 && one.filled < 2)) continue;
    if (!names(one)) return null;
    // Data under it that is not all words, or a heading that looks like one.
    const below = rows.slice(r + 1, r + 9).filter((x) => x.filled);
    if (!below.length || !next.filled) return null;
    if (one.bold >= one.filled * 0.6 && below.some((x) => x.bold < x.filled * 0.6)) return r;
    if (below.some((x) => x.words < x.filled)) return r;
    // All words, above and below: a heading is hardly ever longer than what stands under it, and is not said again.
    const said = new Set<string>();
    sheet.eachIn(r, (spot) => void said.add((sheet.ownWords(spot) ?? '').trim().toLowerCase()));
    let again = 0;
    for (let b = r + 1; b < Math.min(sheet.rows, r + 200); b += 1) sheet.eachIn(b, (spot) => void (said.has((sheet.ownWords(spot) ?? '').trim().toLowerCase()) && (again += 1)));
    return again || rows[r].filled < 2 ? null : r;
  }
  return null;
};

const blank = (sheet: SheetCells, row: number, from: number, to: number): boolean => {
  let found = false;
  sheet.eachIn(row, (spot, column) => {
    if (column >= from && column < to && (spot.part.kinds[spot.i] !== KIND.empty || spot.part.computed?.[spot.i])) found = true;
  });
  return !found;
};

/** `csv`: a file of rows, where the first names the columns and nothing ends the data before its end. */
export const shapeOf = (sheet: SheetCells, how: { csv?: boolean } = {}): SheetShape => {
  const whole: SheetShape = { head: null, body: { row: 0, column: 0, rows: sheet.rows, columns: sheet.columns }, total: null };
  if (!sheet.rows || !sheet.columns) return whole;
  const table = sheet.foot?.tables.filter((t) => t.head).sort((a, b) => b.area.rows * b.area.columns - a.area.rows * a.area.columns)[0];
  if (table) {
    const rows = Math.min(table.area.rows, sheet.rows - table.area.row);
    const total = table.total ? table.area.row + rows - 1 : null;
    return { head: table.area.row, body: { row: table.area.row + 1, column: table.area.column, rows: Math.max(0, rows - 1 - (total === null ? 0 : 1)), columns: table.area.columns }, total };
  }
  const head = headOf(sheet, 0, sheet.columns);
  if (head === null) return whole;
  let [left, right] = [sheet.columns, 0];
  if (how.csv) [left, right] = [0, sheet.columns];
  else {
    // The columns named without a gap in the heading's own row; a second table beside it has its own.
    let end = -1;
    sheet.eachIn(head, (spot, column) => {
      if (spot.part.kinds[spot.i] === KIND.empty) return;
      if (end < 0) left = column;
      if (end < 0 || column === end + 1) end = column;
    });
    right = end + 1;
    // One unnamed column at the start belongs to it when it has something in it (names of rows).
    if (left === 1 && sheet.spot(head + 1, 0)) left = 0;
  }
  let to = sheet.rows;
  if (!how.csv) for (let r = head + 1; r < sheet.rows; r += 1) if (blank(sheet, r, left, right)) {
    to = r;
    break;
  }
  let total: number | null = null;
  if (to - head > 3) {
    const last = factsOf(sheet, to - 1, left, right);
    if (TOTAL.test(last.first)) total = to - 1;
  }
  return { head, body: { row: head + 1, column: left, rows: Math.max(0, (total ?? to) - head - 1), columns: right - left }, total };
};

// ── Columns ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export type ColumnKind = 'words' | 'numbers' | 'days' | 'yes-no' | 'mixed' | 'empty';
export interface ColumnFacts {
  column: number;
  name: string;
  kind: ColumnKind;
  /** Cells that hold something, and those that hold nothing. */
  filled: number;
  empty: number;
  /** Formulas the file holds no result for: neither filled, as nobody knows what they come to, nor empty. */
  unworked: number;
  errors: number;
  numbers: number;
  sum: number;
  min: number;
  max: number;
  whole: boolean;
  /** Different words and how often each stands there; null when there are too many to count. */
  values: Map<string, number> | null;
  /** The number format most of its numbers have. */
  format: string;
  /** Decimals its numbers have, eight at most. */
  digits: number;
  yes: number;
}
const MOST_VALUES = 5000;
const MOST_DIGITS = 8;
/** How many decimals it takes to say a number, `least` or more. */
export const digitsUpTo = (n: number, least: number): number => {
  let digits = least;
  while (digits < MOST_DIGITS && Math.abs(n * 10 ** digits - Math.round(n * 10 ** digits)) > Math.max(1, Math.abs(n * 10 ** digits)) * 1e-11) digits += 1;
  return digits;
};

/** Reads the cells of an area once and says what each column holds. `rows`: only these, when a filter is on. */
export const columnFacts = (sheet: SheetCells, area: Area, head: number | null, only?: (row: number) => boolean): ColumnFacts[] => {
  const facts = Array.from({ length: area.columns }, (_, i): ColumnFacts & { days: number; words: number; percents: number; formats: Map<number, number> } => {
    const spot = head === null ? null : sheet.spot(head, area.column + i);
    return { column: area.column + i, name: spot ? sheet.shown(spot).replace(/\s+/g, ' ').trim() : '', kind: 'empty', filled: 0, empty: 0, unworked: 0, errors: 0, numbers: 0, sum: 0, min: Infinity, max: -Infinity, whole: true, values: new Map(), format: 'General', digits: 0, yes: 0, days: 0, words: 0, percents: 0, formats: new Map() };
  });
  let rows = 0;
  for (const part of sheet.parts) {
    const from = Math.max(area.row, part.from);
    const to = Math.min(area.row + area.rows, part.from + part.rows);
    for (let row = from; row < to; row += 1) {
      if (only && !only(row)) continue;
      rows += 1;
      for (let i = part.at[row - part.from]; i < part.at[row - part.from + 1]; i += 1) {
        const f = facts[part.columns[i] - area.column];
        const kind = part.kinds[i];
        if (f && kind === KIND.empty && part.computed?.[i]) f.unworked += 1;
        if (!f || kind === KIND.empty || (kind === KIND.text && sheet.ownWords({ part, i }) === '')) continue;
        f.filled += 1;
        if (kind === KIND.number || kind === KIND.date) {
          const n = part.numbers[i];
          f.numbers += 1;
          f.sum += n;
          if (n < f.min) f.min = n;
          if (n > f.max) f.max = n;
          if (f.whole && !Number.isInteger(n)) f.whole = false;
          if (kind === KIND.date) f.days += 1;
          else f.digits = digitsUpTo(n, f.digits);
          if (part.words[i] !== -1 && sheet.ownWords({ part, i })?.endsWith('%')) f.percents += 1;
          if (f.formats.size < 50) f.formats.set(part.looks[i], (f.formats.get(part.looks[i]) ?? 0) + 1);
        } else if (kind === KIND.boolean) f.yes += part.numbers[i];
        else if (kind === KIND.error) f.errors += 1;
        else {
          f.words += 1;
          if (f.values) {
            const words = sheet.ownWords({ part, i }) ?? '';
            f.values.set(words, (f.values.get(words) ?? 0) + 1);
            if (f.values.size > MOST_VALUES) f.values = null;
          }
        }
      }
    }
  }
  return facts.map(({ days, words, percents, formats, ...f }): ColumnFacts => {
    const real = f.filled - f.errors;
    const usual = [...formats].sort((a, b) => b[1] - a[1])[0];
    const kind: ColumnKind = !real ? 'empty' : days >= real * 0.9 ? 'days' : f.numbers >= real * 0.9 && days < real * 0.1 ? 'numbers' : words >= real * 0.9 ? 'words' : !f.numbers && !words ? 'yes-no' : 'mixed';
    // Words with "%" stand for a hundredth each, in a file that keeps no format.
    const format = percents > f.numbers / 2 ? '0%' : usual ? (sheet.book.head.formats[usual[0]] ?? 'General') : 'General';
    return { ...f, kind, empty: rows - f.filled - f.unworked, format };
  });
};

/**
 * A number worked out from a column (its sum, its average), written the way the column writes its own. `digits`: the
 * decimals its numbers have. Where the column's own way would round something off, the number itself is given.
 */
export const writtenLike = (value: number, format: string, digits: number): string => {
  const f = numberFormat(format);
  if (f.isLength) return f.write(value).text;
  const exact = (n: number, places: number): string => (Number(n.toFixed(places)) === 0 && n !== 0 ? plainNumber(n) : String(Number(n.toFixed(places))));
  if (f.code === 'General' || f.isDate) return exact(value, digits);
  const { text } = f.write(value);
  const rounded = Number(value.toFixed(digits));
  if (f.step === undefined || Math.abs(rounded - Math.round(rounded / f.step) * f.step) <= Math.abs(rounded) * 1e-4) return text;
  if (f.isPercent) return `${exact(value * 100, Math.max(0, digits - 2))}%`;
  return f.money ? `${text} (${exact(value, digits)})` : exact(value, digits);
};
/** An average needs more decimals than the numbers it is made of. */
export const averageDigits = (digits: number): number => Math.min(MOST_DIGITS, digits + 2);
/** A day or a time as nobody can misread it. */
export const dayWords = (sheet: SheetCells, serial: number, format: string): string => isoMoment(serial, Boolean(sheet.book.how.date1904), numberFormat(format).isTime) ?? plainNumber(serial);
