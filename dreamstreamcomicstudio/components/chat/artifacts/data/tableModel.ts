// What a table holds and what it says: every column read for its type once, then rows that sort, filter and add up by it.
// Pure; DataTableCard and the chart's own table draw from it. How a cell is read as a number is tableColumns.ts.
import type { DataTableArtifact, DataTableCell, DataTableColumn, DataTableRowCell, DataTableValue } from '../../../../apiTypes';
import { compareCells, describeColumn, isMissing, readNumber, type TableColumn } from '../../tableColumns';
import { compactNumber, formatPercent, formatPriceCompact, formatSigned } from '../kit/format';
import { canTotal, formatDatum, listWords, midSentence } from './figures';

export type CellKind = NonNullable<DataTableColumn['kind']>;

export interface Col {
  index: number;
  label: string;
  kind: CellKind;
  reads: TableColumn;
  /** Numbers stand at the end of their cell, so their digits line up. */
  end: boolean;
  align?: 'left' | 'right' | 'center';
  currency?: string;
  /** The unit typed after the numbers of a column of words that are numbers ("ms", "%"). */
  unit: string;
  sums: boolean;
  sortable: boolean;
}

export interface Cell {
  text: string;
  num: number | null;
  sub?: string;
  href?: string;
  spark?: number[];
  missing: boolean;
}

export interface Line {
  id: number;
  cells: Cell[];
  /** A row that adds up the others: kept last, out of the order, the bars and the sentence. */
  total: boolean;
  search: string;
}

export interface TableModel {
  cols: Col[];
  lines: Line[];
  /** The column that names a row. */
  name: number;
  /** The column the table is about: the one it came sorted by, else what moved, else the first measure. */
  tells: number | null;
}

export interface Sort {
  column: number;
  dir: 'asc' | 'desc';
}

const NUMBERS = new Set<CellKind>(['number', 'currency', 'percent', 'delta', 'deltaPercent']);
const TOTAL = /^(?:grand |sub)?totals?:?$|^sum:?$|^overall:?$|^all (?:rows|of them|together)$/i;

export const toCell = (raw: DataTableRowCell | undefined): DataTableCell =>
  raw !== null && raw !== undefined && typeof raw === 'object' && !Array.isArray(raw) ? raw : { value: (raw ?? null) as DataTableValue };

const numberOf = (value: DataTableValue | undefined): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value ?? '').trim();
  return text && Number.isFinite(Number(text)) ? Number(text) : null;
};

/** A price always says its money, also in a currency without a sign of its own here. */
const priceText = (n: number, currency: string): string => {
  const text = formatPriceCompact(n, currency);
  return /^-?[\d.,]/.test(text) ? `${text} ${currency}` : text;
};

/** One value the way its column writes it. */
export const writeValue = (col: Pick<Col, 'kind' | 'reads' | 'currency' | 'unit'>, n: number, currency?: string): string => {
  if (col.reads.kind === 'order') return String(n);
  switch (col.kind) {
    case 'currency':
      return priceText(n, currency ?? col.currency ?? 'USD');
    case 'percent':
      return `${Number(n.toFixed(2)).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
    case 'deltaPercent':
      return formatPercent(n);
    case 'delta':
      return formatSigned(n);
    case 'number':
      return Math.abs(n) >= 10_000_000 ? compactNumber(n) : n.toLocaleString(undefined, { maximumFractionDigits: 4 });
    default:
      return formatDatum(n, col.unit);
  }
};

const FLAT: TableColumn = { kind: 'text', low: 0, high: 0, bars: false };

const declared = (label: string, kind: CellKind, nums: readonly (number | null)[]): TableColumn => {
  const values = nums.filter((n): n is number => n !== null);
  if (!values.length) return FLAT;
  // Years, ranks and codes are digits that measure nothing, whatever the column was called.
  if (kind === 'number' && values.every(Number.isInteger) && describeColumn(label, values.map(String)).kind === 'order') return { kind: 'order', low: 0, high: 0, bars: false };
  const [min, max] = values.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
  return { kind: kind === 'delta' || kind === 'deltaPercent' ? 'change' : 'measure', low: Math.min(0, min), high: Math.max(0, max), bars: values.length > 1 && min !== max };
};

export const readTable = (data: DataTableArtifact): TableModel => {
  const columns = Array.isArray(data.columns) ? data.columns : [];
  const raws = (Array.isArray(data.rows) ? data.rows : []).filter(Array.isArray);
  const nameIndex = Math.max(0, columns.slice(0, 3).findIndex((c, i) => (c.kind ?? 'text') === 'text' && raws.some((r) => /\p{L}/u.test(String(toCell(r[i]).value ?? '')))));
  const totals = raws.map((r) => TOTAL.test(String(toCell(r[nameIndex]).value ?? toCell(r[0]).value ?? '').trim()));
  // Only the last row or the first one adds up the others; "Total" in the middle is somebody's name for something.
  const isTotal = raws.map((_, i) => raws.length > 2 && totals[i] && (i === raws.length - 1 || i === 0));

  const cols: Col[] = columns.map((c, index) => {
    const kind: CellKind = c.kind ?? 'text';
    const cells = raws.filter((_, i) => !isTotal[i]).map((r) => toCell(r[index]));
    const label = String(c.label ?? '');
    if (kind === 'spark') return { index, label, kind, reads: FLAT, end: true, align: c.align, unit: '', sums: false, sortable: c.sortable ?? true };
    if (NUMBERS.has(kind)) {
      const reads = declared(label, kind, cells.map((x) => numberOf(x.value)));
      const mixed = kind === 'currency' && new Set(cells.map((x) => x.currency ?? c.currency ?? 'USD')).size > 1;
      return { index, label, kind, reads: mixed ? { ...reads, kind: 'figures', bars: false } : reads, end: true, align: c.align, currency: c.currency, unit: '', sums: reads.kind === 'measure' && !mixed && kind !== 'percent' && canTotal(label), sortable: c.sortable ?? true };
    }
    const texts = cells.map((x) => (x.value === null || x.value === undefined ? '' : String(x.value)));
    const reads = kind === 'badge' ? FLAT : describeColumn(label, texts);
    const read = texts.map(readNumber).filter((n) => n !== null);
    const [currency, unit] = [read[0]?.currency ?? '', read[0]?.unit ?? ''];
    const plainUnits = read.every((n) => n.currency === currency && n.unit === unit);
    return { index, label, kind, reads, end: reads.kind !== 'text', align: c.align, unit: currency || unit, sums: reads.kind === 'measure' && plainUnits && canTotal(label, unit), sortable: c.sortable ?? true };
  });

  const lines: Line[] = raws.map((row, id) => {
    const cells = cols.map((col): Cell => {
      const cell = toCell(row[col.index]);
      const extra = { sub: cell.sub || undefined, href: cell.href || undefined };
      if (col.kind === 'spark') {
        const spark = (cell.spark ?? []).filter((v) => Number.isFinite(v));
        const [first, last] = [spark[0], spark[spark.length - 1]];
        // Rows on different scales are put in order by how far each moved, not by where it stands.
        const moved = spark.length > 1 ? (first > 0 ? (last / first - 1) * 100 : last - first) : null;
        return { ...extra, text: spark.join(' '), num: moved, spark, missing: !spark.length };
      }
      if (NUMBERS.has(col.kind)) {
        const num = numberOf(cell.value);
        const text = num === null ? String(cell.value ?? '').trim() : writeValue(col, num, cell.currency);
        return { ...extra, text, num, missing: num === null && isMissing(text) };
      }
      const text = String(cell.value ?? '').trim();
      return { ...extra, text, num: col.reads.kind === 'text' ? null : readNumber(text)?.value ?? null, missing: isMissing(text, col.reads.kind) };
    });
    return { id, cells, total: isTotal[id], search: cells.map((c) => `${c.text} ${c.sub ?? ''}`).join(' ').toLowerCase() };
  });

  const tellable = (i: number | undefined): i is number => i !== undefined && !!cols[i] && (cols[i].reads.kind === 'measure' || cols[i].reads.kind === 'change') && cols[i].reads.bars;
  const sorted = data.sort?.column;
  const first = (kind: TableColumn['kind']) => cols.find((c) => c.index !== nameIndex && c.reads.kind === kind && c.reads.bars)?.index;
  const tells = tellable(sorted) ? sorted : first('change') ?? first('measure') ?? null;
  return { cols, lines, name: nameIndex, tells };
};

/** The rows in the order asked for. An empty cell stays last both ways, and a total under everything. */
export const sortLines = (table: TableModel, lines: readonly Line[], sort: Sort | null): Line[] => {
  const col = sort ? table.cols[sort.column] : undefined;
  const rows = lines.filter((l) => !l.total);
  const totals = lines.filter((l) => l.total);
  if (!sort || !col) return [...rows, ...totals];
  const turn = sort.dir === 'asc' ? 1 : -1;
  const byNumber = NUMBERS.has(col.kind) || col.kind === 'spark';
  rows.sort((a, b) => {
    const [x, y] = [a.cells[sort.column], b.cells[sort.column]];
    if (byNumber) {
      if (x.num === null || y.num === null) return x.num === y.num ? a.id - b.id : x.num === null ? 1 : -1;
      return (x.num - y.num) * turn || a.id - b.id;
    }
    return compareCells(col.reads, x.text, y.text, sort.dir) || a.id - b.id;
  });
  return [...rows, ...totals];
};

export interface Choice {
  column: number;
  label: string;
  values: { value: string; count: number }[];
}

/** Columns worth narrowing by: a few words that come back in many rows. Two at the most. */
export const choicesOf = (table: TableModel): Choice[] => {
  const rows = table.lines.filter((l) => !l.total);
  if (rows.length < 6) return [];
  return table.cols
    .filter((c) => c.reads.kind === 'text' && c.kind !== 'spark' && c.index !== table.name)
    .map((c) => {
      const counts = new Map<string, number>();
      for (const row of rows) {
        const text = row.cells[c.index].text;
        if (text) counts.set(text, (counts.get(text) ?? 0) + 1);
      }
      return { column: c.index, label: c.label, values: [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value)) };
    })
    .filter((c) => c.values.length > 1 && c.values.length <= 12 && c.values.length <= rows.length / 2 && c.values.every((v) => v.value.length <= 40))
    .slice(0, 2);
};

export const narrow = (lines: readonly Line[], query: string, picked: Readonly<Record<number, string>>): Line[] => {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const wants = Object.entries(picked).filter(([, value]) => value);
  if (!words.length && !wants.length) return [...lines];
  // A total of all rows is not the total of these.
  return lines.filter((l) => !l.total && words.every((w) => l.search.includes(w)) && wants.every(([c, value]) => l.cells[Number(c)]?.text === value));
};

/** What the numbers of a column come to over these rows, for the columns where that means something. */
export const totalOf = (table: TableModel, lines: readonly Line[], col: Col): string | null => {
  if (!col.sums) return null;
  const nums = lines.filter((l) => !l.total).map((l) => l.cells[col.index].num).filter((n): n is number => n !== null);
  return nums.length > 1 ? writeValue(col, Number(nums.reduce((a, b) => a + b, 0).toPrecision(12))) : null;
};

export const nameOfLine = (table: TableModel, line: Line): string => {
  const cell = line.cells[table.name];
  return cell && !cell.missing ? cell.text : line.cells.find((c) => !c.missing)?.text ?? `Row ${line.id + 1}`;
};

/** Lowest and highest of a column, with the rows that share them. */
const extremes = (lines: readonly Line[], column: number) => {
  const rows = lines.filter((l) => !l.total && l.cells[column].num !== null);
  const values = rows.map((l) => l.cells[column].num!);
  const max = values.reduce((a, b) => Math.max(a, b), -Infinity);
  const min = values.reduce((a, b) => Math.min(a, b), Infinity);
  return { rows, max, min, top: rows.filter((l) => l.cells[column].num === max), foot: rows.filter((l) => l.cells[column].num === min) };
};

/** The table in one or two true sentences, worked out from the column it is about. */
export const tellTable = (table: TableModel, lines: readonly Line[], column: number | null = table.tells): string => {
  if (column === null) return '';
  const col = table.cols[column];
  const { rows, max, min, top, foot } = extremes(lines, column);
  if (rows.length < 2 || max === min) return '';
  const who = (set: readonly Line[]) => (set.length <= 2 ? listWords(set.map((l) => nameOfLine(table, l))) : `${set.length.toLocaleString()} rows`);
  const value = (line: Line) => line.cells[column].text;
  const missing = lines.filter((l) => !l.total && l.cells[column].num === null).length;
  const gap = missing ? ` ${missing === 1 ? `${nameOfLine(table, lines.find((l) => !l.total && l.cells[column].num === null)!)} has` : `${missing.toLocaleString()} rows have`} no figure.` : '';
  if (col.reads.kind === 'change') {
    const up = rows.filter((l) => l.cells[column].num! > 0).length;
    const down = rows.filter((l) => l.cells[column].num! < 0).length;
    const n = (x: number) => x.toLocaleString();
    const best = `Up the most: ${who(top)}, ${value(top[0])}.`;
    const worst = `Down the most: ${who(foot)}, ${value(foot[0])}.`;
    if (!down) return `${up === rows.length ? `All ${n(rows.length)} are up.` : `${n(up)} of ${n(rows.length)} are up and none is down.`} ${best}${gap}`;
    if (!up) return `${down === rows.length ? `All ${n(rows.length)} are down.` : `${n(down)} of ${n(rows.length)} are down and none is up.`} ${worst}${gap}`;
    return `${n(up)} of ${n(rows.length)} are up. ${best} ${worst}${gap}`;
  }
  const label = midSentence(col.label.trim());
  // Things that are counted have a most and a fewest; prices, rates and levels a highest and a lowest.
  const counted = col.sums && !/\b(?:costs?|spen[dt]|spending|amount|total|revenue|sales|income|profit|budget|value|turnover|paid)\b/i.test(col.label);
  const [most, least] = !counted ? ['Highest', 'Lowest'] : ['Most', /s$/i.test(col.label.replace(/\([^)]*\)/g, '').trim()) || /^sold$/i.test(col.label.trim()) ? 'Fewest' : 'Least'];
  return `${most} ${label}: ${who(top)}, ${value(top[0])}. ${least}: ${who(foot)}, ${value(foot[0])}.${gap}`;
};

/** The table as plain cells, header first, in the order on screen. */
export const gridOf = (table: TableModel, lines: readonly Line[]): string[][] => [
  table.cols.map((c) => c.label),
  ...lines.map((l) => l.cells.map((c) => (c.sub ? `${c.text} (${c.sub})` : c.text)))
];

