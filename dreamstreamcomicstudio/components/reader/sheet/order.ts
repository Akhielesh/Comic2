// Putting rows in another order, and leaving some out, for the eye only: the file stays as it is. What comes out is a list
// of the file's rows in the order they are drawn. The heading, what stands above it and the total stay where they are.
import { KIND, type Area, type SheetCells } from '../../../packages/platform-read/src/cells';
import type { SheetShape } from '../../../packages/platform-read/src/sheetShape';
import { fold } from '../flow/flowWords';

export interface Sort {
  column: number;
  down: boolean;
}
export interface Filter {
  /** Only rows that hold one of these, as shown; '' stands for an empty cell. */
  only?: ReadonlySet<string>;
  /** Only rows with these letters in them. */
  has?: string;
  /** Only numbers (or days) from and to these. */
  from?: number;
  to?: number;
}
export interface Ordering {
  sort: Sort | null;
  filters: ReadonlyMap<number, Filter>;
}
export const PLAIN_ORDER: Ordering = { sort: null, filters: new Map() };
export const isPlain = (o: Ordering): boolean => !o.sort && !o.filters.size;

/** The rows that are sorted and filtered when it is asked of a column: its table's, or the sheet's own data. */
export const bodyOf = (sheet: SheetCells, shape: SheetShape, column: number): Area => {
  const table = sheet.foot?.tables.find((t) => t.head && column >= t.area.column && column < t.area.column + t.area.columns);
  if (!table) return shape.body;
  const rows = Math.min(table.area.rows, sheet.rows - table.area.row) - 1 - (table.total ? 1 : 0);
  return { row: table.area.row + 1, column: table.area.column, rows: Math.max(0, rows), columns: table.area.columns };
};

const wordsIn = (sheet: SheetCells, row: number, column: number): string => {
  const spot = sheet.spot(row, column);
  return spot ? sheet.shown(spot) : '';
};

const keeps = (sheet: SheetCells, column: number, f: Filter): ((row: number) => boolean) => {
  const has = f.has?.trim() ? fold(f.has.trim()).text : '';
  const numbers = f.from !== undefined || f.to !== undefined;
  return (row) => {
    if (numbers) {
      const spot = sheet.spot(row, column);
      const kind = spot?.part.kinds[spot.i];
      if (!spot || (kind !== KIND.number && kind !== KIND.date)) return false;
      const n = spot.part.numbers[spot.i];
      if (n < (f.from ?? -Infinity) || n > (f.to ?? Infinity)) return false;
    }
    if (!f.only && !has) return true;
    const words = wordsIn(sheet, row, column);
    return (!f.only || f.only.has(words)) && (!has || fold(words).text.includes(has));
  };
};

const RANK = { [KIND.number]: 0, [KIND.date]: 0, [KIND.text]: 1, [KIND.boolean]: 2, [KIND.error]: 3, [KIND.empty]: 4 } as const;

/** The rows in their new order; null when it is the file's own. */
export const orderRows = (sheet: SheetCells, body: Area, { sort, filters }: Ordering): Int32Array | null => {
  if ((!sort && !filters.size) || body.rows < 1) return null;
  const tests = [...filters].map(([column, f]) => keeps(sheet, column, f));
  const picked: number[] = [];
  const end = Math.min(sheet.rows, body.row + body.rows);
  for (let row = body.row; row < end; row += 1) if (tests.every((t) => t(row))) picked.push(row);

  if (sort) {
    const n = picked.length;
    const ranks = new Uint8Array(n).fill(4);
    const keys = new Float64Array(n);
    const words = new Map<string, number>();
    const texts: string[] = Array.from({ length: n }, () => '');
    picked.forEach((row, i) => {
      const spot = sheet.spot(row, sort.column);
      if (!spot) return;
      const kind = spot.part.kinds[spot.i] as keyof typeof RANK;
      ranks[i] = RANK[kind];
      if (ranks[i] === 0 || ranks[i] === 2) keys[i] = spot.part.numbers[spot.i];
      else if (ranks[i] === 1) {
        texts[i] = (sheet.ownWords(spot) ?? '').trim();
        if (texts[i]) words.set(texts[i], 0);
        else ranks[i] = 4;
      }
    });
    // Each different word is compared once with the others, however many rows have it.
    const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    [...words.keys()].sort(compare).forEach((w, i, all) => words.set(w, i && compare(all[i - 1], w) === 0 ? (words.get(all[i - 1]) as number) : i));
    for (let i = 0; i < n; i += 1) if (ranks[i] === 1) keys[i] = words.get(texts[i]) as number;
    const by = sort.down ? -1 : 1;
    const at = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => {
      // Empty cells and faults stand last, whichever way it goes.
      if (ranks[a] !== ranks[b]) return ranks[a] >= 3 || ranks[b] >= 3 ? ranks[a] - ranks[b] : (ranks[a] - ranks[b]) * by;
      return (keys[a] - keys[b]) * by || a - b;
    });
    const sorted = Array.from(at, (i) => picked[i]);
    picked.splice(0, n);
    for (const row of sorted) picked.push(row);
  }
  const out = new Int32Array(body.row + picked.length + Math.max(0, sheet.rows - end));
  for (let row = 0; row < body.row; row += 1) out[row] = row;
  out.set(picked, body.row);
  for (let row = end; row < sheet.rows; row += 1) out[body.row + picked.length + row - end] = row;
  return out;
};

export interface ColumnValue {
  words: string;
  rows: number;
}
/** What stands in a column and how often, the empty cells as ''; null when there is too much to choose from. */
export const valuesIn = (sheet: SheetCells, body: Area, column: number, most = 1000): ColumnValue[] | null => {
  const seen = new Map<string, { rows: number; key: number | null }>();
  const end = Math.min(sheet.rows, body.row + body.rows);
  for (let row = body.row; row < end; row += 1) {
    const spot = sheet.spot(row, column);
    const words = spot ? sheet.shown(spot) : '';
    const was = seen.get(words);
    if (was) was.rows += 1;
    else {
      if (seen.size >= most) return null;
      const kind = spot?.part.kinds[spot.i];
      seen.set(words, { rows: 1, key: spot && (kind === KIND.number || kind === KIND.date) ? spot.part.numbers[spot.i] : null });
    }
  }
  const { compare } = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...seen]
    .sort(([a, x], [b, y]) => Number(a === '') - Number(b === '') || (x.key !== null && y.key !== null ? x.key - y.key : x.key !== null ? -1 : y.key !== null ? 1 : compare(a, b)))
    .map(([words, { rows }]) => ({ words, rows }));
};
