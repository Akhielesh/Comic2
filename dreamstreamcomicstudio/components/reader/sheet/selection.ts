// What is marked in a sheet, and what can be said of it: its place, its figures, and its cells for the clipboard.
import { areaName, columnLetters, KIND, type Area, type SheetCells } from '../../../packages/platform-read/src/cells';
import { isoMoment, numberFormat } from '../../../packages/platform-read/src/numberFormat';
import { averageDigits, dayWords, digitsUpTo, writtenLike } from '../../../packages/platform-read/src/sheetShape';
import type { Layout } from './layout';

/** Lines and columns as they are drawn. `line`, `column` is the cell somebody stands on, `toLine`, `toColumn` the other corner. */
export interface Selection {
  line: number;
  column: number;
  toLine: number;
  toColumn: number;
  /** Whole columns or rows: they reach as far as the sheet does, however long it still gets. */
  whole?: 'columns' | 'rows' | 'all';
}

export interface Block {
  first: number;
  last: number;
  from: number;
  to: number;
}
export const blockOf = (s: Selection, layout: Layout): Block => {
  const block = { first: Math.min(s.line, s.toLine), last: Math.max(s.line, s.toLine), from: Math.min(s.column, s.toColumn), to: Math.max(s.column, s.toColumn) };
  if (s.whole === 'columns' || s.whole === 'all') [block.first, block.last] = [0, Math.max(0, layout.rows.count - 1)];
  if (s.whole === 'rows' || s.whole === 'all') [block.from, block.to] = [0, Math.max(0, layout.columns.count - 1)];
  if (s.whole || !layout.merges.any) return block;
  // Joined cells are marked whole.
  for (let grown = true, tries = 0; grown && tries < 8; tries += 1) {
    grown = false;
    const rows = block.last - block.first < 2000 ? Array.from({ length: block.last - block.first + 1 }, (_, i) => layout.row(block.first + i)) : [layout.row(block.first), layout.row(block.last)];
    for (const m of layout.merges.among(rows)) {
      if (m.column > block.to || m.column + m.columns - 1 < block.from) continue;
      const line = layout.line(m.row);
      const next = { first: Math.min(block.first, line), last: Math.max(block.last, line + m.rows - 1), from: Math.min(block.from, m.column), to: Math.max(block.to, m.column + m.columns - 1) };
      if (next.first < block.first || next.last > block.last || next.from < block.from || next.to > block.to) {
        Object.assign(block, next);
        grown = true;
      }
    }
  }
  return block;
};

/** One cell, or cells that are one. */
export const isOne = (block: Block, layout: Layout): boolean => {
  if (block.first === block.last && block.from === block.to) return true;
  const m = layout.merges.at(layout.row(block.first), block.from);
  return Boolean(m && m.rows === block.last - block.first + 1 && m.columns === block.to - block.from + 1);
};

const shownLines = (block: Block, layout: Layout): number[] => {
  const out: number[] = [];
  for (let l = block.first; l <= block.last; l += 1) if (layout.rows.size(l)) out.push(l);
  return out;
};
/** The file's rows under a block, as they are drawn. */
export const rowsIn = (block: Block, layout: Layout): number[] => shownLines(block, layout).map((l) => layout.row(l));

const ordered = (rows: readonly number[]): boolean => rows.every((r, i) => !i || r === rows[i - 1] + 1);

export interface Marked {
  /** The cells in the file: all of them when they stand together there, else the first row's. */
  range: string;
  /** "B4 to D9", "column C", "12 rows of B to D". */
  words: string;
  area: Area;
  /** Rows that do not stand together in the file. */
  apart: readonly number[] | null;
}
export const describe = (s: Selection, layout: Layout): Marked => {
  const block = blockOf(s, layout);
  const { sheet } = layout;
  const columns = { column: block.from, columns: block.to - block.from + 1 };
  const last = Math.max(0, sheet.rows - 1);
  if (!layout.ordered) {
    const area = { ...columns, row: block.first, rows: Math.min(block.last, Math.max(last, block.first)) - block.first + 1 };
    const range = areaName(area);
    const names = columns.columns === 1 ? `column ${columnLetters(block.from)}` : `columns ${columnLetters(block.from)} to ${columnLetters(block.to)}`;
    const words = s.whole === 'columns' ? names : s.whole === 'rows' ? (area.rows === 1 ? `row ${area.row + 1}` : `rows ${area.row + 1} to ${area.row + area.rows}`) : s.whole === 'all' ? 'all cells' : range.replace(':', ' to ');
    return { range, words, area, apart: null };
  }
  const rows = rowsIn(block, layout).filter((r) => r >= 0);
  if (rows.length && ordered(rows)) {
    const area = { ...columns, row: rows[0], rows: rows.length };
    return { range: areaName(area), words: areaName(area).replace(':', ' to '), area, apart: null };
  }
  const low = Math.min(...(rows.length < 50_000 ? rows : [rows.reduce((a, b) => Math.min(a, b), Infinity)]));
  const high = rows.reduce((a, b) => Math.max(a, b), 0);
  const names = columns.columns === 1 ? columnLetters(block.from) : `${columnLetters(block.from)} to ${columnLetters(block.to)}`;
  const listed = rows.length <= 4 ? `rows ${rows.map((r) => r + 1).join(', ').replace(/, (\d+)$/, ' and $1')}` : `${rows.length.toLocaleString('en-US')} rows`;
  return { range: areaName({ ...columns, row: rows[0] ?? 0, rows: 1 }), words: `${listed} of ${names}`, area: { ...columns, row: low, rows: high - low + 1 }, apart: rows };
};

// ── Figures ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Figures {
  cells: number;
  filled: number;
  numbers: number;
  /** Written the way the cells are written. */
  sum?: string;
  average?: string;
  least?: string;
  most?: string;
  /** The same as plain numbers, for the clipboard. */
  raw: { sum: number; average: number; least: number; most: number };
}
export const figuresOf = (s: Selection, layout: Layout): Figures => {
  const block = blockOf(s, layout);
  const { sheet } = layout;
  let [filled, numbers, days, percents, sum, least, most, lost] = [0, 0, 0, 0, 0, Infinity, -Infinity, 0];
  let look = -1;
  let digits = 0;
  let shownColumns = 0;
  for (let c = block.from; c <= block.to; c += 1) if (layout.columns.size(c)) shownColumns += 1;
  let lines = 0;
  for (let l = block.first; l <= block.last; l += 1) {
    if (!layout.rows.size(l)) continue;
    lines += 1;
    const span = sheet.span(layout.row(l), block.from, block.to);
    if (!span) continue;
    const { part } = span;
    for (let i = span.first; i < span.end; i += 1) {
      const kind = part.kinds[i];
      if (kind === KIND.empty || !layout.columns.size(part.columns[i]) || (kind === KIND.text && sheet.ownWords({ part, i }) === '')) continue;
      filled += 1;
      if (kind !== KIND.number && kind !== KIND.date) continue;
      const n = part.numbers[i];
      numbers += 1;
      if (kind === KIND.date) days += 1;
      else digits = digitsUpTo(n, digits);
      if (part.words[i] !== -1 && sheet.ownWords({ part, i })?.endsWith('%')) percents += 1;
      // What is too small to be added now is added at the end (Neumaier), so ten thousand cents stay exact.
      const next = sum + n;
      lost += Math.abs(sum) >= Math.abs(n) ? sum - next + n : n - next + sum;
      sum = next;
      if (n < least) least = n;
      if (n > most) most = n;
      if (look < 0) look = part.looks[i];
    }
  }
  sum += lost;
  const raw = { sum, average: numbers ? sum / numbers : 0, least, most };
  const base = { cells: lines * shownColumns, filled, numbers, raw };
  if (!numbers) return base;
  const format = percents === numbers ? '0%' : (sheet.book.head.formats[look] ?? 'General');
  // Days have an earliest and a latest, but no sum. Lengths of time do: they are numbers here.
  if (days === numbers) {
    const f = numberFormat(format);
    const day = (n: number): string => f.write(n, sheet.book.how).text || (isoMoment(n, Boolean(sheet.book.how.date1904), f.isTime) ?? '');
    return { ...base, least: day(least), most: day(most) };
  }
  if (days) return base;
  const like = (n: number, places = digits): string => writtenLike(n, format, places);
  return { ...base, sum: like(sum), average: like(raw.average, averageDigits(digits)), least: like(least), most: like(most) };
};

// ── For the clipboard ────────────────────────────────────────────────────────────────────────────────────────────────

/** More cells than this in one go would stop the page. */
export const MOST_COPIED = 400_000;

const field = (words: string): string => (/[\t\r\n"]/.test(words) ? `"${words.replace(/"/g, '""')}"` : words);
const escaped = (words: string): string => words.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface Copied {
  text: string;
  html: string;
  cells: number;
  /** Not all of it was taken. */
  cut: boolean;
}
/**
 * Rows and columns with tabs between, and the same as a table that keeps the numbers whole. `plainDays`: a day is written
 * as year, month and day, for a reader who cannot see which way round this device writes it.
 */
export const copyOf = (s: Selection, layout: Layout, { html = true, most = MOST_COPIED, plainDays = false }: { html?: boolean; most?: number; plainDays?: boolean } = {}): Copied => {
  const block = blockOf(s, layout);
  const { sheet } = layout;
  const columns: number[] = [];
  // Whole rows and columns end where the sheet's own cells do.
  for (let c = block.from; c <= Math.min(block.to, Math.max(block.from, sheet.columns - 1)); c += 1) if (layout.columns.size(c)) columns.push(c);
  const lines: string[] = [];
  const rows: string[] = [];
  const end = Math.min(block.last, Math.max(block.first, layout.ordered ? layout.rows.count - 1 : sheet.rows - 1));
  let cells = 0;
  let cut = false;
  for (let l = block.first; l <= end; l += 1) {
    if (!layout.rows.size(l)) continue;
    if (cells + columns.length > most) {
      cut = true;
      break;
    }
    const row = layout.row(l);
    const words: string[] = [];
    let line = '';
    for (const c of columns) {
      cells += 1;
      const spot = sheet.spot(row, c);
      const kind = spot ? spot.part.kinds[spot.i] : KIND.empty;
      const own = spot ? (plainDays && kind === KIND.date && sheet.ownWords(spot) === null ? dayWords(sheet, spot.part.numbers[spot.i], sheet.formatOf(spot).code) : sheet.shown(spot)) || (kind === KIND.empty && sheet.formula(spot, row, c) ? `=${sheet.formula(spot, row, c)}` : '') : '';
      words.push(field(own));
      if (!html) continue;
      const number = spot && (kind === KIND.number || kind === KIND.date) ? spot.part.numbers[spot.i] : null;
      const link = spot ? sheet.cell(row, c)?.link : undefined;
      const inner = link ? `<a href="${escaped(link)}">${escaped(own)}</a>` : escaped(own).replace(/\n/g, '<br>');
      line += `<td${kind === KIND.number && number !== null ? ` sdval="${number}" x:num="${number}"` : ''}>${inner && spot && sheet.lookOf(spot).bold ? `<b>${inner}</b>` : inner}</td>`;
    }
    lines.push(words.join('\t'));
    if (html) rows.push(`<tr>${line}</tr>`);
  }
  return { text: lines.join('\n'), html: html ? `<meta charset="utf-8"><table>${rows.join('')}</table>` : '', cells, cut };
};

/** The cell as it says it in full, for the line above the sheet. `unworked`: the file holds no result for its formula. */
export const fullValue = (sheet: SheetCells, row: number, column: number): { value: string; shown: string; formula?: string; unworked?: true } => {
  const cell = sheet.cell(row, column);
  if (!cell) return { value: '', shown: '' };
  const spot = sheet.spot(row, column);
  const { isPercent, isLength } = spot ? sheet.formatOf(spot) : { isPercent: false, isLength: false };
  const exact = (n: number): string => String(Number(n.toPrecision(15)));
  const full = typeof cell.value === 'number' && cell.kind === 'number' && !isLength ? (isPercent ? `${exact(cell.value * 100)}%` : cell.shown.endsWith('%') ? cell.shown : exact(cell.value)) : cell.shown;
  return { value: full, shown: cell.shown, ...(cell.formula === undefined ? {} : { formula: cell.formula, ...(cell.kind === 'empty' ? { unworked: true as const } : {}) }) };
};
