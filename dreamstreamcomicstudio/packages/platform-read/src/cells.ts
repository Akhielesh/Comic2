// The cells of a workbook, held small. A sheet of a million cells as objects takes a phone's whole memory, so rows travel
// and stay as columns of numbers (`RowsPart`, about 17 bytes a cell), and a `Cell` of the contract is made when somebody
// looks at it: its text is written by the file's number format then, not before.
//
// Every reader of tables (xlsx.ts, ods.ts, csv.ts) hands its file over as `SheetPart`s, the first rows first. `BookCells`
// puts them together again, in the page as in a test: parts are plain data and cross from the worker as they are.
import type { Cell, CellLook, CellValue, Sheet, TextRun, Workbook } from './contract.js';
import { numberFormat, type FormatOptions, type NumberFormat } from './numberFormat.js';
import type { CsvFacts } from './csv.js';
import type { SheetChartSource } from './sheetCharts.js';
import type { SheetRule } from './sheetRules.js';

export const KINDS = ['empty', 'text', 'number', 'date', 'boolean', 'error'] as const satisfies readonly Cell['kind'][];
export const KIND = { empty: 0, text: 1, number: 2, date: 3, boolean: 4, error: 5 } as const;

/** Rows and columns from 0; `rows` and `columns` are how many. */
export interface Area {
  row: number;
  column: number;
  rows: number;
  columns: number;
}

/** A run of rows. The bytes sit in this record, so the worker gives them away instead of copying them. */
export interface RowsPart {
  sheet: number;
  /** The first row, from 0, and how many follow it here, empty ones counted. */
  from: number;
  rows: number;
  /** Where each row's cells begin; one more than there are rows. A row's cells stand in the order of their columns. */
  at: Uint32Array;
  columns: Uint16Array;
  kinds: Uint8Array;
  numbers: Float64Array;
  /** A cell's words: -1 when its number format writes them, else an index into `texts`, or -2 minus one into the book's words. */
  words: Int32Array;
  looks: Uint16Array;
  texts: string[];
  /** 0 for none, else 1 more than an index into `formulas`; less than 0 for a formula shared with the cells beside it. */
  computed?: Int32Array;
  formulas: string[];
  masters: { text: string; row: number; column: number }[];
  /** Row to pixels, and the rows that are hidden, where the file says so. */
  heights: [row: number, height: number][];
  hidden: number[];
}

export interface BookHead {
  /** How a file of plain words was read. */
  read?: CsvFacts;
  sheets: { name: string; hidden?: true }[];
  /** The sheet that was open when it was saved. */
  active: number;
  date1904?: true;
  /** Per style of a cell: how it looks and how its number is written. */
  looks: CellLook[];
  formats: string[];
  /** What a rule puts on a cell (sheetRules.ts). */
  ruleLooks: CellLook[];
  /** Named ranges, for the contents: "Totals" is Sheet1!B2:B9. */
  names: { name: string; sheet: number; area: Area }[];
  left: string[];
}

export interface SheetHead {
  /** As the file says before it is read; larger or smaller than what it turns out to be. */
  rows: number;
  columns: number;
  direction?: 'rtl';
  /** First and last column, both included, with their width in pixels. */
  widths: [first: number, last: number, width: number][];
  hiddenColumns: [first: number, last: number][];
  width?: number;
  height?: number;
  frozen: { rows: number; columns: number };
  /** The file draws no lines between its cells. */
  bare?: true;
  /** The colour of its tab. */
  tab?: string;
}

export interface SheetTable {
  name: string;
  area: Area;
  head: boolean;
  total: boolean;
  /** Its columns' names, as the file keeps them. */
  columns: string[];
  /** The colour of its heading and of every second row, when it has a style. */
  colour?: string;
  banded?: true;
  /** The heading is filled with the colour, not only underlined. */
  solid?: true;
}

/** Where a corner of a picture lies: a cell, and pixels from the cell's own corner. */
export interface SheetSpot {
  row: number;
  column: number;
  x?: number;
  y?: number;
}
/** A picture that lies on the sheet. Its bytes are asked for by `part` once it is near (sheetPicture.ts). */
export interface SheetPicture {
  part: string;
  at: SheetSpot;
  /** Its other corner, or its size in pixels. */
  to?: SheetSpot;
  width?: number;
  height?: number;
  alt?: string;
}
export const MOST_PICTURES = 500;

export interface SheetFoot {
  rows: number;
  columns: number;
  /** Rows and columns the file has and that were not read. */
  cut?: { rows?: number; columns?: number };
  /** The rest of it could not be read. */
  broken?: true;
  merges: Area[];
  links: { area: Area; link?: string; to?: string }[];
  comments: { row: number; column: number; text: string }[];
  charts: SheetChartSource[];
  pictures?: SheetPicture[];
  tables: SheetTable[];
  /** Where the file filters its rows. */
  filter?: Area;
  rules: SheetRule[];
}

/** What a reader of tables hands over, in this order: the book, its words, then each sheet's head, rows and foot. */
export type SheetPart =
  | { what: 'book'; book: BookHead }
  | { what: 'words'; texts: string[]; runs?: [index: number, runs: TextRun[]][] }
  | { what: 'head'; sheet: number; head: SheetHead }
  | { what: 'rows'; rows: RowsPart }
  | { what: 'foot'; sheet: number; foot: SheetFoot };
export type OnSheetPart = (part: SheetPart) => void;

export const NO_FOOT: SheetFoot = { rows: 0, columns: 0, merges: [], links: [], comments: [], charts: [], tables: [], rules: [] };

/** Column 0 is A, 26 is AA. */
export const columnLetters = (index: number): string => {
  let name = '';
  for (let i = index; i >= 0; i = Math.floor(i / 26) - 1) name = String.fromCharCode(65 + (i % 26)) + name;
  return name;
};
export const cellName = (row: number, column: number): string => `${columnLetters(column)}${row + 1}`;
export const areaName = (a: Area): string => (a.rows <= 1 && a.columns <= 1 ? cellName(a.row, a.column) : `${cellName(a.row, a.column)}:${cellName(a.row + a.rows - 1, a.column + a.columns - 1)}`);

export const MOST_ROWS = 1_048_576;
export const MOST_COLUMNS = 16_384;
/** "B4", "$B$4:D9", "A:C", "3:8" as an area; null for what is none. A whole column runs to the last row there can be. */
export const areaOf = (ref: string): Area | null => {
  const [a, b = a, more] = ref.replace(/\$/g, '').split(':');
  if (more !== undefined) return null;
  const one = (words: string): { row: number | null; column: number | null } | null => {
    const m = /^([a-z]{1,3})?(\d{1,7})?$/i.exec(words);
    if (!m || (!m[1] && !m[2])) return null;
    const column = m[1] ? [...m[1].toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : null;
    const row = m[2] ? Number(m[2]) - 1 : null;
    return (column !== null && column >= MOST_COLUMNS) || (row !== null && (row < 0 || row >= MOST_ROWS)) ? null : { row, column };
  };
  const [from, to] = [one(a), one(b)];
  if (!from || !to || (from.row === null) !== (to.row === null) || (from.column === null) !== (to.column === null)) return null;
  const rows = from.row === null || to.row === null ? [0, MOST_ROWS - 1] : [Math.min(from.row, to.row), Math.max(from.row, to.row)];
  const columns = from.column === null || to.column === null ? [0, MOST_COLUMNS - 1] : [Math.min(from.column, to.column), Math.max(from.column, to.column)];
  return { row: rows[0], column: columns[0], rows: rows[1] - rows[0] + 1, columns: columns[1] - columns[0] + 1 };
};
export const inArea = (a: Area, row: number, column: number): boolean => row >= a.row && row < a.row + a.rows && column >= a.column && column < a.column + a.columns;

/**
 * A formula moved to another cell: `A1*$B$1` one row down is `A2*$B$1`. Names, words in quotes and functions ("LOG10(")
 * are left alone.
 */
export const moveFormula = (formula: string, rows: number, columns: number): string => {
  if (!rows && !columns) return formula;
  return formula.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'!?|(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![\w(.!])|[A-Za-z_\\][\w.\\]*/g, (all: string, heldColumn: string | undefined, letters: string | undefined, heldRow: string | undefined, digits: string | undefined, at: number, whole: string) => {
    if (letters === undefined || digits === undefined) return all;
    // The end of a longer name, or of a number.
    if (at > 0 && /[\w.\\]/.test(whole[at - 1])) return all;
    const column = heldColumn ? null : [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 + columns;
    const row = heldRow ? null : Number(digits) - 1 + rows;
    if ((column !== null && (column < 0 || column >= MOST_COLUMNS)) || (row !== null && (row < 0 || row >= MOST_ROWS))) return '#REF!';
    return `${column === null ? `$${letters}` : columnLetters(column)}${row === null ? `$${digits}` : row + 1}`;
  });
};

// ── Writing rows ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The first rows go out at once, then larger runs. */
const FIRST_ROWS = 200;
const PART_CELLS = 60_000;
const PART_ROWS = 20_000;
/** A gap longer than this starts a new part instead of being written out. */
const LONG_GAP = 1000;

export class RowsWriter {
  private from = -1;
  private last = -1;
  private at: number[] = [];
  private n = 0;
  private size = 4096;
  private columns = new Uint16Array(this.size);
  private kinds = new Uint8Array(this.size);
  private numbers = new Float64Array(this.size);
  private words = new Int32Array(this.size);
  private looks = new Uint16Array(this.size);
  private computed: Int32Array | null = null;
  private texts: string[] = [];
  private known = new Map<string, number>();
  private formulas: string[] = [];
  private masters: RowsPart['masters'] = [];
  private masterOf = new Map<unknown, number>();
  private heights: RowsPart['heights'] = [];
  private hidden: number[] = [];
  private sent = 0;
  /** Where the cell written last was put. */
  private put = 0;
  /** Cells written so far, over all parts. */
  count = 0;

  constructor(private readonly sheet: number, private readonly give: (part: RowsPart) => void) {}

  /** The next row; its number is larger than the one before. */
  row(index: number, height?: number, hidden?: boolean): void {
    if (this.from >= 0 && (index - this.last > LONG_GAP || this.n >= PART_CELLS || index - this.from >= PART_ROWS || (!this.sent && index - this.from >= FIRST_ROWS))) this.flush();
    if (this.from < 0) this.from = index;
    while (this.at.length <= index - this.from) this.at.push(this.n);
    this.last = index;
    if (height !== undefined) this.heights.push([index, height]);
    if (hidden) this.hidden.push(index);
  }

  /** A cell of the row, usually to the right of the one before. `words`: a text, an index into the book's words as -2 minus it, or null. */
  cell(column: number, kind: number, number: number, words: string | number | null, look: number): void {
    if (this.n === this.size) this.grow();
    let i = this.n;
    // They are looked up by halves, so one that comes late is put where it belongs.
    for (const from = this.at[this.at.length - 1] ?? 0; i > from && this.columns[i - 1] > column; i -= 1) for (const list of [this.columns, this.kinds, this.numbers, this.words, this.looks, ...(this.computed ? [this.computed] : [])]) list[i] = list[i - 1];
    if (this.computed) this.computed[i] = 0;
    this.put = i;
    this.columns[i] = column;
    this.kinds[i] = kind;
    this.numbers[i] = number;
    this.words[i] = words === null ? -1 : typeof words === 'number' ? words : this.text(words);
    this.looks[i] = look;
    this.n += 1;
    this.count += 1;
  }

  /** The formula of the cell written last. `shared` names the group of cells that have it, and `row` and `column` where the first stands. */
  formula(text: string, shared?: { key: unknown; row: number; column: number }): void {
    this.computed ??= new Int32Array(this.size);
    if (!shared) {
      this.formulas.push(text);
      this.computed[this.put] = this.formulas.length;
      return;
    }
    let at = this.masterOf.get(shared.key);
    if (at === undefined) {
      at = this.masters.push({ text, row: shared.row, column: shared.column });
      this.masterOf.set(shared.key, at);
    }
    this.computed[this.put] = -at;
  }

  private text(words: string): number {
    const known = this.known.get(words);
    if (known !== undefined) return known;
    const at = this.texts.push(words) - 1;
    if (this.known.size < 20_000 && words.length < 200) this.known.set(words, at);
    return at;
  }

  private grow(): void {
    this.size *= 2;
    const larger = <T extends { set(from: ArrayLike<number>): void }>(next: T, was: ArrayLike<number>): T => {
      next.set(was);
      return next;
    };
    this.columns = larger(new Uint16Array(this.size), this.columns);
    this.kinds = larger(new Uint8Array(this.size), this.kinds);
    this.numbers = larger(new Float64Array(this.size), this.numbers);
    this.words = larger(new Int32Array(this.size), this.words);
    this.looks = larger(new Uint16Array(this.size), this.looks);
    if (this.computed) this.computed = larger(new Int32Array(this.size), this.computed);
  }

  flush(): void {
    if (this.from < 0) return;
    const rows = this.last - this.from + 1;
    const at = Uint32Array.from({ length: rows + 1 }, (_, i) => this.at[i] ?? this.n);
    at[rows] = this.n;
    this.give({
      sheet: this.sheet,
      from: this.from,
      rows,
      at,
      columns: this.columns.slice(0, this.n),
      kinds: this.kinds.slice(0, this.n),
      numbers: this.numbers.slice(0, this.n),
      words: this.words.slice(0, this.n),
      looks: this.looks.slice(0, this.n),
      texts: this.texts,
      ...(this.computed ? { computed: this.computed.slice(0, this.n) } : {}),
      formulas: this.formulas,
      masters: this.masters,
      heights: this.heights,
      hidden: this.hidden
    });
    this.sent += 1;
    this.from = this.last = -1;
    this.at = [];
    this.n = 0;
    this.computed = null;
    this.texts = [];
    this.known = new Map();
    this.formulas = [];
    this.masters = [];
    this.masterOf = new Map();
    this.heights = [];
    this.hidden = [];
  }
}

// ── Reading them ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** One cell where it stands in its part. */
export interface Spot {
  part: RowsPart;
  i: number;
}

const EMPTY_LOOK: CellLook = {};

/** What a cell's text is made with, for one sheet of a book. */
export class SheetCells {
  head: SheetHead = { rows: 0, columns: 0, widths: [], hiddenColumns: [], frozen: { rows: 0, columns: 0 } };
  foot: SheetFoot | null = null;
  readonly parts: RowsPart[] = [];
  readonly heights = new Map<number, number>();
  readonly hiddenRows = new Set<number>();
  /** Read so far. */
  rows = 0;
  columns = 0;
  cells = 0;
  private comments = new Map<number, string>();
  private links = new Map<number, { link?: string; to?: string }>();
  private wideLinks: SheetFoot['links'] = [];

  constructor(
    readonly book: BookCells,
    readonly index: number
  ) {}

  get name(): string {
    return this.book.head.sheets[this.index]?.name ?? '';
  }

  add(part: RowsPart): void {
    this.parts.push(part);
    this.cells += part.columns.length;
    for (const [row, height] of part.heights) this.heights.set(row, height);
    for (const row of part.hidden) this.hiddenRows.add(row);
    // A cell that only has a colour does not make the sheet longer or wider.
    for (let r = 0; r < part.rows; r += 1)
      for (let i = part.at[r + 1] - 1; i >= part.at[r]; i -= 1) {
        if (part.kinds[i] === KIND.empty && !part.computed?.[i]) continue;
        this.rows = part.from + r + 1;
        if (part.columns[i] >= this.columns) this.columns = part.columns[i] + 1;
        break;
      }
  }

  end(foot: SheetFoot): void {
    this.foot = foot;
    this.rows = foot.rows;
    this.columns = foot.columns;
    for (const c of foot.comments) this.comments.set(c.row * MOST_COLUMNS + c.column, c.text);
    for (const l of foot.links) {
      if (l.area.rows * l.area.columns > 200) this.wideLinks.push(l);
      else for (let r = 0; r < l.area.rows; r += 1) for (let c = 0; c < l.area.columns; c += 1) this.links.set((l.area.row + r) * MOST_COLUMNS + l.area.column + c, l);
    }
  }

  /** The part a row stands in, by halves. */
  partOf(row: number): RowsPart | null {
    let [low, high] = [0, this.parts.length - 1];
    while (low <= high) {
      const mid = (low + high) >> 1;
      const p = this.parts[mid];
      if (row < p.from) high = mid - 1;
      else if (row >= p.from + p.rows) low = mid + 1;
      else return p;
    }
    return null;
  }

  spot(row: number, column: number): Spot | null {
    const part = this.partOf(row);
    if (!part) return null;
    let [low, high] = [part.at[row - part.from], part.at[row - part.from + 1] - 1];
    while (low <= high) {
      const mid = (low + high) >> 1;
      const c = part.columns[mid];
      if (c === column) return { part, i: mid };
      if (c < column) low = mid + 1;
      else high = mid - 1;
    }
    return null;
  }

  /** The cells of a row that hold something, from the left. */
  eachIn(row: number, on: (spot: Spot, column: number) => void): void {
    const part = this.partOf(row);
    if (!part) return;
    const end = part.at[row - part.from + 1];
    for (let i = part.at[row - part.from]; i < end; i += 1) on({ part, i }, part.columns[i]);
  }

  /** Where the cells of a row between two columns, both included, stand in its part. */
  span(row: number, from: number, to: number): { part: RowsPart; first: number; end: number } | null {
    const part = this.partOf(row);
    if (!part) return null;
    const [start, stop] = [part.at[row - part.from], part.at[row - part.from + 1]];
    const from0 = (column: number): number => {
      let [low, high] = [start, stop];
      while (low < high) {
        const mid = (low + high) >> 1;
        if (part.columns[mid] < column) low = mid + 1;
        else high = mid;
      }
      return low;
    };
    const first = from0(from);
    return { part, first, end: to >= MOST_COLUMNS ? stop : from0(to + 1) };
  }

  /** The last cell with something in it before a column, and the first after it: how far long words may run. */
  beside(row: number, column: number): { before: number; after: number } {
    let before = -1;
    let after = Infinity;
    const part = this.partOf(row);
    if (part) {
      const end = part.at[row - part.from + 1];
      for (let i = part.at[row - part.from]; i < end; i += 1) {
        // A formula the file holds no result for is shown as it is written, so it has something in it.
        if (part.kinds[i] === KIND.empty && !part.computed?.[i]) continue;
        if (part.columns[i] < column) before = part.columns[i];
        else if (part.columns[i] > column) {
          after = part.columns[i];
          break;
        }
      }
    }
    return { before, after };
  }

  lookOf({ part, i }: Spot): CellLook {
    return this.book.head.looks[part.looks[i]] ?? EMPTY_LOOK;
  }
  formatOf({ part, i }: Spot): NumberFormat {
    return numberFormat(this.book.head.formats[part.looks[i]] ?? 'General');
  }

  /** The words a cell carries itself; null when its number format writes them. */
  ownWords({ part, i }: Spot): string | null {
    const at = part.words[i];
    return at === -1 ? null : at >= 0 ? (part.texts[at] ?? '') : (this.book.words[-2 - at] ?? '');
  }

  value(spot: Spot): CellValue {
    const { part, i } = spot;
    switch (part.kinds[i]) {
      case KIND.empty:
        return null;
      case KIND.number:
      case KIND.date:
        return part.numbers[i];
      case KIND.boolean:
        return part.numbers[i] === 1;
      default:
        return this.ownWords(spot) ?? '';
    }
  }

  shown(spot: Spot): string {
    const { part, i } = spot;
    const kind = part.kinds[i];
    const own = this.ownWords(spot);
    if (kind === KIND.text) return own ? this.formatOf(spot).write(own).text : '';
    if (own !== null) return own;
    if (kind === KIND.empty) return '';
    return this.formatOf(spot).write(kind === KIND.boolean ? part.numbers[i] === 1 : part.numbers[i], this.book.how).text;
  }

  formula({ part, i }: Spot, row: number, column: number): string | undefined {
    const at = part.computed?.[i] ?? 0;
    if (!at) return undefined;
    if (at > 0) return part.formulas[at - 1];
    const master = part.masters[-at - 1];
    return master && moveFormula(master.text, row - master.row, column - master.column);
  }

  commentAt(row: number, column: number): string | undefined {
    return this.comments.get(row * MOST_COLUMNS + column);
  }
  linkAt(row: number, column: number): { link?: string; to?: string } | undefined {
    return this.links.get(row * MOST_COLUMNS + column) ?? this.wideLinks.find((l) => inArea(l.area, row, column));
  }

  /** Everything about one cell; undefined for one the file says nothing of. */
  cell(row: number, column: number): Cell | undefined {
    const spot = this.spot(row, column);
    const comment = this.comments.size ? this.commentAt(row, column) : undefined;
    const link = this.links.size || this.wideLinks.length ? this.linkAt(row, column) : undefined;
    if (!spot) return comment || link ? { value: null, shown: '', kind: 'empty', ...(comment ? { comment } : {}) } : undefined;
    const { part, i } = spot;
    const kind = KINDS[part.kinds[i]];
    const own = this.ownWords(spot);
    const written = own === null || kind === 'text' ? this.formatOf(spot).write(kind === 'text' ? own : this.value(spot), this.book.how) : { text: own };
    const formula = this.formula(spot, row, column);
    const shared = part.words[i] <= -2 ? this.book.runs.get(-2 - part.words[i]) : undefined;
    const address = link ?? (formula ? linkInFormula(formula) : undefined);
    return {
      value: this.value(spot),
      shown: written.text,
      kind,
      look: part.looks[i],
      ...(written.color ? { color: written.color } : {}),
      ...(written.gap === undefined ? {} : { gap: written.gap }),
      ...(shared ? { runs: shared } : {}),
      ...(formula === undefined ? {} : { formula }),
      ...(address?.link ? { link: address.link } : {}),
      ...(address?.to ? { to: address.to } : {}),
      ...(comment ? { comment } : {})
    };
  }
}

/** Only an address a person could open: https, http and mailto. */
export const openable = (address: string | undefined): string | undefined => {
  const plain = address?.trim();
  return plain && plain.length < 4000 && /^(?:https?:\/\/|mailto:)[^\s]/i.test(plain) ? plain : undefined;
};
/** `HYPERLINK("https://…", "words")` with its address written out. One that is worked out is not followed. */
const linkInFormula = (formula: string): { link?: string; to?: string } | undefined => {
  const m = /^HYPERLINK\(\s*"((?:[^"]|"")*)"\s*(?:[,;)]|$)/i.exec(formula);
  if (!m) return undefined;
  const address = m[1].replace(/""/g, '"');
  return address.startsWith('#') ? { to: address.slice(1) } : { link: openable(address) };
};

export class BookCells {
  head: BookHead = { sheets: [], active: 0, looks: [], formats: [], ruleLooks: [], names: [], left: [] };
  /** The words many cells share. */
  words: string[] = [];
  readonly runs = new Map<number, TextRun[]>();
  sheets: SheetCells[] = [];
  how: FormatOptions = {};

  constructor(private readonly locale?: string) {}

  take(part: SheetPart): void {
    switch (part.what) {
      case 'book':
        this.head = part.book;
        this.how = { ...(part.book.date1904 ? { date1904: true } : {}), ...(this.locale ? { locale: this.locale } : {}) };
        this.sheets = part.book.sheets.map((_, i) => new SheetCells(this, i));
        break;
      case 'words': {
        const from = this.words.length;
        for (const text of part.texts) this.words.push(text);
        for (const [i, runs] of part.runs ?? []) this.runs.set(from + i, runs);
        break;
      }
      case 'head':
        this.sheets[part.sheet].head = part.head;
        break;
      case 'rows':
        this.sheets[part.rows.sheet].add(part.rows);
        break;
      case 'foot':
        this.sheets[part.sheet].end(part.foot);
        break;
    }
  }
}

/** The contract's own form, every cell written out. For small workbooks and tests; the reader keeps `BookCells`. */
export const toWorkbook = (book: BookCells, chartsOf: (sheet: SheetCells) => Sheet['charts']): Workbook => ({
  sheets: book.sheets.map((s): Sheet => {
    const cells: Sheet['cells'] = new Map();
    const place = (row: number, column: number): void => {
      const cell = s.cell(row, column);
      if (!cell) return;
      let line = cells.get(row);
      if (!line) cells.set(row, (line = new Map<number, Cell>()));
      line.set(column, cell);
    };
    for (const p of s.parts) for (let r = 0; r < p.rows; r += 1) for (let i = p.at[r]; i < p.at[r + 1]; i += 1) place(p.from + r, p.columns[i]);
    const foot = s.foot ?? NO_FOOT;
    for (const c of foot.comments) if (!cells.get(c.row)?.has(c.column)) place(c.row, c.column);
    const widths: Sheet['widths'] = new Map();
    const hiddenColumns: Sheet['hiddenColumns'] = new Set();
    const last = Math.max(s.columns, 1);
    for (const [from, to, width] of s.head.widths) for (let c = from; c <= Math.min(to, last - 1); c += 1) widths.set(c, width);
    for (const [from, to] of s.head.hiddenColumns) for (let c = from; c <= Math.min(to, last - 1); c += 1) hiddenColumns.add(c);
    const meta = book.head.sheets[s.index];
    return {
      name: meta.name,
      ...(meta.hidden ? { hidden: true as const } : {}),
      ...(s.head.direction ? { direction: s.head.direction } : {}),
      rows: s.rows,
      columns: s.columns,
      cells,
      looks: book.head.looks,
      widths,
      heights: s.heights,
      merges: foot.merges,
      frozen: s.head.frozen,
      hiddenRows: s.hiddenRows,
      hiddenColumns,
      charts: chartsOf(s),
      ...(foot.cut ? { cut: foot.cut } : {})
    };
  }),
  left: book.head.left
});
