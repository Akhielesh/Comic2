// What stands in the cells of one row, ready to be drawn: the words as the file writes them, where they start and how far
// they may run. Long words run over the empty cells beside them, as they do in every sheet; numbers never do.
import { KIND, MOST_COLUMNS, type Area, type SheetTable } from '../../../packages/platform-read/src/cells';
import type { CellLook, TextRun } from '../../../packages/platform-read/src/contract';
import { paint } from './inks';
import type { Layout } from './layout';
import { FONT_PX, PAD, type Measure } from './measure';
import { sizeOf } from './sizes';

export interface Box {
  column: number;
  /** From the start of the first column, in pixels. */
  start: number;
  width: number;
  /** Of joined cells; a row's own height when left out. */
  height?: number;
  top?: number;
  text: string;
  runs?: readonly TextRun[];
  /** Money at the start, the number at the end: where `text` is parted. */
  gap?: number;
  align: 'start' | 'center' | 'end';
  /** Empty for a cell that is only coloured. */
  background?: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  size?: number;
  wrap?: boolean;
  up?: 'top' | 'middle';
  indent?: number;
  line?: { top?: true; bottom?: true };
  /** The words run over the cells beside them: from where and how wide the words are. */
  spill?: { start: number; width: number };
  link?: boolean;
  note?: boolean;
  error?: boolean;
  /** Formula without a saved result. */
  unworked?: boolean;
  bar?: { from: number; to: number; background: string };
}

const joined = (a: CellLook, b: CellLook | undefined): CellLook => (b ? { ...a, ...b } : a);
/** The look a table's style gives a cell that has none of its own. */
const tableLook = (table: SheetTable | undefined, row: number): CellLook | undefined => {
  if (!table?.colour) return undefined;
  const { area } = table;
  if (table.head && row === area.row) return table.solid ? { fill: table.colour, color: '#ffffff', bold: true } : { bold: true, line: { bottom: true } };
  if (table.total && row === area.row + area.rows - 1) return { bold: true, line: { top: true } };
  if (table.banded && (row - area.row - (table.head ? 1 : 0)) % 2 === 0) return { fill: pale(table.colour) };
  return undefined;
};
const pale = (hex: string): string => `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * 0.15).toString(16).padStart(2, '0')).join('')}`;

const quote = (words: string): string => words.replace(/[\r\n]+/g, ' ');

export interface RowDraw {
  layout: Layout;
  night: boolean;
  measure: Measure;
}

const sideOf = (kind: number): Box['align'] => (kind === KIND.number || kind === KIND.date ? 'end' : kind === KIND.boolean || kind === KIND.error ? 'center' : 'start');
/** The name of a column stands over its values, at the same side. */
const sideOver = ({ sheet, shape }: Layout, column: number): Box['align'] => {
  for (let row = shape.body.row; row < Math.min(shape.body.row + 5, sheet.rows); row += 1) {
    const spot = sheet.spot(row, column);
    if (spot) return sideOf(spot.part.kinds[spot.i]);
  }
  return 'start';
};

/** One cell; `into`: the cells joined to it. */
const boxOf = ({ layout, night, measure }: RowDraw, row: number, column: number, into: Area | null): Box | null => {
  const { sheet, columns, zoom, rules } = layout;
  const spot = sheet.spot(row, column);
  const start = columns.start(column);
  const width = into ? columns.length(into.column, into.column + into.columns - 1) : columns.size(column);
  const table = layout.tables.length ? layout.tables.find((t) => row >= t.area.row && row < t.area.row + t.area.rows && column >= t.area.column && column < t.area.column + t.area.columns) : undefined;
  const rule = rules.any ? rules.at(row, column) : null;
  if (!spot && !table && !rule) return sheet.commentAt(row, column) ? { column, start, width, text: '', align: 'start', note: true } : null;
  let look = spot ? sheet.lookOf(spot) : {};
  const given = tableLook(table, row);
  if (given) look = { ...given, ...look };
  look = joined(look, rule?.look);
  const cell = spot ? sheet.cell(row, column) : undefined;
  const heads = layout.csv && row === layout.shape.head;
  if (heads) look = { ...look, bold: true };
  const { background, color } = paint(rule?.fill ?? look.fill, cell?.color ?? look.color, night);
  const kind = spot ? spot.part.kinds[spot.i] : KIND.empty;
  const box: Box = {
    column,
    start,
    width,
    text: rule?.bar?.alone ? '' : (cell?.shown ?? ''),
    align: look.align ?? (heads ? sideOver(layout, column) : sideOf(kind)),
    ...(background ? { background } : {}),
    ...(color ? { color } : {}),
    ...(look.bold ? { bold: true } : {}),
    ...(look.italic ? { italic: true } : {}),
    ...(look.underline ? { underline: true } : {}),
    ...(look.strike ? { strike: true } : {}),
    ...(look.wrap ? { wrap: true } : {}),
    ...(look.up ? { up: look.up } : {}),
    ...(look.indent ? { indent: look.indent } : {}),
    ...(look.line ? { line: look.line } : {}),
    ...(cell?.comment ? { note: true } : {}),
    ...(cell?.link || cell?.to ? { link: true } : {}),
    ...(cell?.gap !== undefined && width > 0 ? { gap: cell.gap } : {}),
    ...(cell?.runs && !rule?.bar?.alone ? { runs: cell.runs } : {}),
    ...(kind === KIND.error ? { error: true } : {})
  };
  const size = sizeOf(look.size);
  if (size !== FONT_PX) box.size = size;
  if (rule?.bar) box.bar = { from: rule.bar.from, to: rule.bar.to, background: paint(rule.bar.colour, undefined, night).background ?? rule.bar.colour };
  if (cell?.kind === 'empty' && cell.formula) {
    box.text = `=${cell.formula}`;
    box.unworked = true;
  }
  if (!box.text) return box;

  // Does it fit?
  if (box.wrap && kind === KIND.text) return box;
  if (box.text.includes('\n')) {
    box.text = quote(box.text);
    delete box.runs;
  }
  const inside = width - PAD * 2 * zoom - (box.indent ?? 0) * 9 * zoom;
  if (box.text.length * size * zoom * 0.25 > inside || box.text.length * size * zoom > inside) {
    const wide = measure(box.text, { bold: box.bold, size }) * zoom;
    if (wide > inside) {
      if (kind === KIND.number || kind === KIND.date) {
        // Never a part of a number.
        if (!cell?.runs) box.text = '#'.repeat(Math.max(1, Math.floor(inside / (measure('#', { size }) * zoom))));
        delete box.gap;
        box.align = 'start';
      } else if ((kind === KIND.text || box.unworked) && !into) {
        const { before, after } = sheet.beside(row, column);
        const need = wide + PAD * 2 * zoom + 1;
        const right = columns.start(Math.min(after, columns.count));
        const left = columns.start(before + 1);
        const [from, to] =
          box.align === 'start' ? [start, Math.min(right, start + need)] : box.align === 'end' ? [Math.max(left, start + width - need), start + width] : [Math.max(left, start + width / 2 - need / 2), Math.min(right, start + width / 2 + need / 2)];
        if (to - from > width + 1) box.spill = { start: from, width: to - from };
      }
    }
  }
  return box;
};

/** The cells of a row between two columns, and those whose words run in from outside. */
export const rowBoxes = (draw: RowDraw, row: number, from: number, to: number): Box[] => {
  const { layout } = draw;
  const { sheet, columns, merges } = layout;
  const out: Box[] = [];
  if (row < 0) return out;
  const covers = merges.any ? merges.inRow(row) : [];
  const under = (column: number): boolean => covers.some((m) => column >= m.column && column < m.column + m.columns);
  const add = (column: number): void => {
    if (columns.size(column) === 0 || under(column)) return;
    const box = boxOf(draw, row, column, null);
    if (box) out.push(box);
  };
  const { before, after } = sheet.beside(row, from);
  if (before >= 0 && before < from) add(before);
  // Every column where a table or a rule paints empty cells too; else only the ones the file says something of.
  const painted = layout.tables.some((t) => t.colour && row >= t.area.row && row < t.area.row + t.area.rows) || (layout.rules.any && sheet.foot?.rules.some((r) => r.rule.as === 'state' && r.areas.some((a) => row >= a.row && row < a.row + a.rows)));
  if (painted) for (let c = from; c <= to; c += 1) add(c);
  else {
    const span = sheet.span(row, from, to);
    const seen = new Set<number>();
    if (span) for (let i = span.first; i < span.end; i += 1) {
      seen.add(span.part.columns[i]);
      add(span.part.columns[i]);
    }
    // A note may hang on a cell that holds nothing.
    if (sheet.foot?.comments.length) for (let c = from; c <= to; c += 1) if (!seen.has(c) && sheet.commentAt(row, c)) add(c);
  }
  if (after > to && after < MOST_COLUMNS && after < columns.count) {
    const late = columns.size(after) && !under(after) ? boxOf(draw, row, after, null) : null;
    if (late?.spill && late.spill.start < columns.start(to + 1)) out.push(late);
  }
  return out.filter((b) => b.column >= from || b.spill);
};

/** Joined cells that show among these lines. */
export const mergedBoxes = (draw: RowDraw, fromLine: number, toLine: number, from: number, to: number): Box[] => {
  const { layout } = draw;
  if (!layout.merges.any) return [];
  const rows = Array.from({ length: Math.max(0, toLine - fromLine + 1) }, (_, i) => layout.row(fromLine + i));
  return layout.merges
    .inView(rows, from, to)
    .flatMap((m) => {
      const line = layout.line(m.row);
      const box = boxOf(draw, m.row, m.column, m) ?? { column: m.column, start: layout.columns.start(m.column), width: layout.columns.length(m.column, m.column + m.columns - 1), text: '', align: 'start' as const };
      return line < 0 ? [] : [{ ...box, background: box.background ?? 'var(--ds-surface)', top: layout.rows.start(line), height: layout.rows.length(line, line + m.rows - 1) }];
    });
};
