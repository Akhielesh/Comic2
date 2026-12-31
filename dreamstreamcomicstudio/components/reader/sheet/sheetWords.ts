// The sentences around a sheet.
import { areaOf, cellName, columnLetters, KIND, type Area, type SheetCells } from '../../../packages/platform-read/src/cells';
import type { Layout } from './layout';
import { fullValue, type Figures } from './selection';

const count = (n: number): string => n.toLocaleString('en-US');
export const many = (n: number, one: string, more = `${one}s`): string => `${count(n)} ${n === 1 ? one : more}`;
const listed = (all: readonly string[]): string => (all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`);

/** What names a column at a row: the heading of its table, or of the sheet. */
export type Named = Pick<Layout, 'sheet' | 'shape' | 'tables'>;
export const columnName = (layout: Named, column: number, row = Infinity): string => {
  const { sheet, shape, tables } = layout;
  const table = tables.find((t) => t.head && column >= t.area.column && column < t.area.column + t.area.columns && row > t.area.row && row < t.area.row + t.area.rows);
  const at = table ? table.area.row : shape.head;
  if (at === null || at === undefined || row <= at) return '';
  const spot = sheet.spot(at, column);
  return spot ? sheet.shown(spot).replace(/\s+/g, ' ').trim() : '';
};

/** A cell for somebody who hears it. */
export const cellWords = (layout: Layout, line: number, column: number): string => {
  const { sheet } = layout;
  const row = layout.row(line);
  const m = layout.merges.at(row, column);
  const [r, c] = m ? [m.row, m.column] : [row, column];
  const cell = sheet.cell(r, c);
  const { value, shown, formula } = fullValue(sheet, r, c);
  return [columnName(layout, c, r), shown || (formula ? '' : 'empty'), shown !== value && value ? value : '', formula ? `formula ${formula}` : '', cell?.comment ? `comment: ${cell.comment}` : '', cell?.link || cell?.to ? 'link' : '', cellName(r, c)].filter(Boolean).join(', ');
};

export const sheetSize = (sheet: SheetCells): string => (sheet.rows && sheet.columns ? `${many(sheet.rows, 'row')} and ${many(sheet.columns, 'column')}` : 'nothing in it');

export interface Figure {
  key: string;
  name: string;
  shown: string;
  /** What is copied. */
  raw: string;
}
/** The figures of marked cells, those that mean something. */
export const figureList = (f: Figures): Figure[] => {
  const out: Figure[] = [];
  const raw = (n: number): string => String(Number(n.toPrecision(15)));
  if (f.sum !== undefined && f.average !== undefined) {
    out.push({ key: 'sum', name: 'Sum', shown: f.sum, raw: raw(f.raw.sum) });
    if (f.numbers > 1) out.push({ key: 'average', name: 'Average', shown: f.average, raw: raw(f.raw.average) });
  }
  if (f.least !== undefined && f.most !== undefined && f.numbers > 1) {
    const days = f.sum === undefined;
    out.push({ key: 'least', name: days ? 'Earliest' : 'Smallest', shown: f.least, raw: days ? f.least : raw(f.raw.least) }, { key: 'most', name: days ? 'Latest' : 'Largest', shown: f.most, raw: days ? f.most : raw(f.raw.most) });
  }
  out.push({ key: 'count', name: f.numbers && f.numbers !== f.filled ? 'Numbers' : 'Count', shown: count(f.numbers && f.numbers !== f.filled ? f.numbers : f.filled), raw: String(f.numbers && f.numbers !== f.filled ? f.numbers : f.filled) });
  if (f.numbers && f.numbers !== f.filled) out.push({ key: 'filled', name: 'Filled', shown: count(f.filled), raw: String(f.filled) });
  return out;
};

export interface Say {
  id: string;
  say: string;
  action?: 'reveal' | 'hide' | 'numbers';
}
const unworked = (sheet: SheetCells): boolean => {
  let looked = 0;
  for (const part of sheet.parts) {
    if (!part.computed) continue;
    for (let i = 0; i < part.computed.length; i += 1) {
      if (!part.computed[i]) continue;
      if (part.kinds[i] === KIND.empty) return true;
      if ((looked += 1) > 200) return false;
    }
  }
  return false;
};

/** What a person should know about this sheet that they cannot see, the most important first. */
export const sheetNotes = (layout: Layout, { left, broken, revealed, open = [] }: { left: readonly string[]; broken: string | null; revealed: boolean; open?: readonly number[] }): Say[] => {
  const { sheet, hidden } = layout;
  const out: Say[] = [];
  if (broken) out.push({ id: 'broken', say: `${broken} What came before it is shown.` });
  else if (sheet.foot?.broken) out.push({ id: 'broken', say: 'A part of this sheet is damaged. The rows before it are shown.' });
  const cut = sheet.foot?.cut;
  if (cut) {
    const parts = [cut.rows ? many(cut.rows, 'more row') : '', cut.columns ? many(cut.columns, 'more column') : ''].filter(Boolean);
    out.push({ id: 'cut', say: `This sheet has ${listed(parts)} than fit here. Download the file to see them all.` });
  }
  if (open.length) out.push({ id: 'numbers', say: `The numbers in ${open.length === 1 ? 'column' : 'columns'} ${listed(open.slice(0, 5).map(columnLetters))}${open.length > 5 ? ' and more' : ''} can be read two ways, so they are not added up.`, action: 'numbers' });
  if (sheet.foot && unworked(sheet)) out.push({ id: 'unworked', say: 'The file holds some formulas without their results, so the formulas are shown.' });
  if (hidden.rows || hidden.columns) {
    const parts = [hidden.rows ? many(hidden.rows, 'row') : '', hidden.columns ? many(hidden.columns, 'column') : ''].filter(Boolean);
    out.push(revealed ? { id: 'hidden', say: `${listed(parts)} that the file hides ${hidden.rows + hidden.columns === 1 ? 'is' : 'are'} shown.`, action: 'hide' } : { id: 'hidden', say: `The file hides ${listed(parts)} here.`, action: 'reveal' });
  }
  if (left.length) out.push({ id: 'left', say: `Not shown from this file: ${listed(left)}.` });
  return out;
};

/** "B4", "Fees!B2:C9" or a name the file gives to some cells, as a sheet and its cells. */
export const findTarget = (words: string, sheets: readonly SheetCells[], here: SheetCells): { sheet: SheetCells; area: Area } | null => {
  const plain = words.trim().replace(/^[=#]+/, '');
  if (!plain) return null;
  const mark = plain.lastIndexOf('!');
  const name = mark > 0 ? plain.slice(0, mark).replace(/^'|'$/g, '').replace(/''/g, "'").toLowerCase() : null;
  const sheet = name === null ? here : sheets.find((s) => s.name.toLowerCase() === name);
  const area = areaOf(mark > 0 ? plain.slice(mark + 1) : plain);
  if (sheet && area) return { sheet, area };
  const { names } = here.book.head;
  const named = names.find((n) => n.name.toLowerCase() === plain.toLowerCase());
  if (named && sheets[named.sheet]) return { sheet: here.book.sheets[named.sheet], area: named.area };
  for (const s of here.book.sheets) for (const t of s.foot?.tables ?? []) if (t.name.toLowerCase() === plain.toLowerCase()) return { sheet: s, area: t.area };
  const only = sheets.find((s) => s.name.toLowerCase() === plain.toLowerCase());
  return only ? { sheet: only, area: { row: 0, column: 0, rows: 1, columns: 1 } } : null;
};
