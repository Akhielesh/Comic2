// What the parsers give the readers. No DOM, no network, no Node: the same files run in the reader's worker and in tests.
// The parsers rebuild a file's content as plain data. Markup from a file is never kept as markup, a script never survives,
// and nothing in a file can make the app fetch something.

/** Marked runs of one paragraph. `link` is https, http or mailto; `to` is a block inside the same file. */
export interface TextRun {
  text: string;
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  code?: true;
  /** Raised or lowered. */
  shift?: 'up' | 'down';
  /** The file's own highlighting or letter colour, as #rrggbb. */
  mark?: string;
  color?: string;
  link?: string;
  to?: string;
  /** A foot or end note's id. */
  note?: string;
  /** Small letters written over it that say how it is read (ruby). Not part of the words. */
  over?: string;
}

export type Align = 'start' | 'center' | 'end' | 'justify';

interface BlockBase {
  /** Steady for the same file: what places and highlights are written down with. */
  id: string;
  /** Which way it is written, when the file says so. Left out: as its first strong letter says. */
  direction?: 'ltr' | 'rtl';
}
export type Block =
  | (BlockBase & { as: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; runs: TextRun[]; align?: Align })
  | (BlockBase & { as: 'text'; runs: TextRun[]; align?: Align; indent?: number })
  /** A list's item. `mark` is the number or letter as the file counts it; none for a bullet. */
  | (BlockBase & { as: 'item'; depth: number; ordered: boolean; mark?: string; runs: TextRun[] })
  | (BlockBase & { as: 'quote'; runs: TextRun[] })
  | (BlockBase & { as: 'code'; text: string; language?: string })
  /** `picture` is a key of `Pages.pictures`. Sizes in CSS pixels when the file gives them. */
  | (BlockBase & { as: 'picture'; picture: string; alt?: string; width?: number; height?: number; caption?: TextRun[] })
  | (BlockBase & { as: 'table'; rows: TableRow[]; widths?: number[]; caption?: TextRun[] })
  | (BlockBase & { as: 'formula'; text: string })
  | (BlockBase & { as: 'rule' })
  /** Where the file starts a new page. */
  | (BlockBase & { as: 'page' })
  /** Something the reader cannot draw (a chart, an embedded object), said in words. */
  | (BlockBase & { as: 'missing'; what: string });

export interface TableRow {
  head?: true;
  cells: { blocks: Block[]; across?: number; down?: number; fill?: string }[];
}

export interface Chapter {
  id: string;
  title: string;
  blocks: Block[];
}

export interface OutlineNode {
  title: string;
  depth: number;
  block: string;
}

/** A Word file, a rich text file or a book. A document is one chapter. */
export interface Pages {
  title?: string;
  author?: string;
  language?: string;
  direction?: 'ltr' | 'rtl';
  chapters: Chapter[];
  outline: OutlineNode[];
  notes: Record<string, Block[]>;
  /** Bytes by key, with a type decided from the bytes. Only pictures a browser draws safely. */
  pictures: Record<string, { bytes: Uint8Array; mime: string }>;
  cover?: string;
  /** What was left out, in plain words: "2 embedded files", "macros". */
  left: string[];
}

export type CellValue = string | number | boolean | null;
export interface CellLook {
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  color?: string;
  fill?: string;
  align?: 'start' | 'center' | 'end';
  wrap?: true;
  /** A line under or over the cell. */
  line?: { top?: true; bottom?: true };
  /** Steps in from the side it starts at. */
  indent?: number;
  /** The size of its letters in CSS pixels, when it is not the file's usual one. */
  size?: number;
  /** Where it stands in a tall row; at the bottom when left out. */
  up?: 'top' | 'middle';
}
export interface Cell {
  value: CellValue;
  /** As the file's own number format writes it. */
  shown: string;
  kind: 'text' | 'number' | 'date' | 'boolean' | 'error' | 'empty';
  /** Without the "=". The stored result is shown; nothing is worked out again. */
  formula?: string;
  /** Index into `Sheet.looks`. */
  look?: number;
  link?: string;
  comment?: string;
  /** Where a link inside the file leads: "Fees!B2", or the name of a range. */
  to?: string;
  /** The colour its number format asks for, as #rrggbb ("[Red]"). */
  color?: string;
  /** An accounting format keeps the money at the start of the cell and the number at its end: where `shown` is parted. */
  gap?: number;
  /** The words in their pieces, when they do not all look alike. */
  runs?: TextRun[];
}
export interface Sheet {
  name: string;
  hidden?: true;
  /** Its first column is on the right. */
  direction?: 'rtl';
  rows: number;
  columns: number;
  /** Rows as they are read, by index; a row that is all empty is left out. */
  cells: Map<number, Map<number, Cell>>;
  looks: CellLook[];
  /** In CSS pixels, by index, where the file sets them. */
  widths: Map<number, number>;
  heights: Map<number, number>;
  merges: { row: number; column: number; rows: number; columns: number }[];
  frozen: { rows: number; columns: number };
  /** Hidden rows and columns, by index. */
  hiddenRows: Set<number>;
  hiddenColumns: Set<number>;
  charts: SheetChart[];
  /** The sheet is larger than what was read: say so. */
  cut?: { rows?: number; columns?: number };
}
export interface SheetChart {
  as: 'bar' | 'column' | 'line' | 'area' | 'pie' | 'scatter';
  title?: string;
  labels: string[];
  /** `x`: where each point of a scatter stands. */
  series: { name: string; values: (number | null)[]; x?: (number | null)[] }[];
  at: { row: number; column: number };
  /** The cell its lower corner reaches, when the file says so. */
  to?: { row: number; column: number };
  /** Bars and areas put on top of each other. */
  stacked?: true;
}
export interface Workbook {
  sheets: Sheet[];
  left: string[];
}

/** One stretch of a file in reading order, for the assistant and for find. The same shape as the library's sections. */
export interface ReadSection {
  index: number;
  /** "Page 12", "Slide 3", "Sheet1, rows 1 to 40". */
  label: string;
  /** Written as services/reader/types.ts says. */
  at: string;
  text: string;
}
export interface ReadText {
  sections: ReadSection[];
  total: number;
  outline: { title: string; at: string; depth: number }[];
  title?: string;
  author?: string;
  language?: string;
  pageCount?: number;
  /** Pages that hold only a picture: their words could not be taken. */
  wordless?: number;
  /** Those pages by number, the first ones when there are very many. */
  wordlessPages?: number[];
  /** Rows of a table, its headings counted: more than `sections` holds when some are left out. */
  rowCount?: number;
  /** What the words are without, in plain words: "3 comments". */
  left?: string[];
}

export type RefusalCode = 'password' | 'damaged' | 'too-large' | 'unsupported' | 'unsafe' | 'empty';
export class ReadRefusal extends Error {
  constructor(
    readonly code: RefusalCode,
    readonly say?: string
  ) {
    super(say ?? code);
    this.name = 'ReadRefusal';
  }
}
