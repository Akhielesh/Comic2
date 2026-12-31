// Any file of tables, by its bytes: a workbook of Excel's or OpenDocument's, or plain words with marks between them. The
// reader's worker, the text for the assistant and the small previews all come in here.
import { READ_CAPS, type ReadCaps } from './caps.js';
import { BookCells, columnLetters, toWorkbook, type OnSheetPart } from './cells.js';
import { streamCsv, type CsvFacts, type DecimalSign, type Delimiter } from './csv.js';
import { ReadRefusal, type Cell, type CellValue, type Workbook } from './contract.js';
import { streamOds } from './ods.js';
import { chartsOn } from './sheetCharts.js';
import { shapeOf } from './sheetShape.js';
import { streamXlsx } from './xlsx.js';
import { openZip } from './zip.js';

export type TableFormat = 'xlsx' | 'ods' | 'csv';
export interface TableOptions {
  /** Rows of each sheet, and sheets; everything when left out. */
  rows?: number;
  sheets?: number;
  encoding?: string;
  delimiter?: Delimiter;
  decimal?: DecimalSign;
  /** A language tag: the short date is written the way it has it. American when left out. */
  locale?: string;
  progress?: (done: number) => void;
}
export interface TableFacts {
  format: TableFormat;
  /** What the file has and the reader does not show, in words. */
  left: string[];
  words?: CsvFacts;
}

export const tableFormat = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): TableFormat => {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return openZip(bytes, caps, { listing: true }).has('content.xml') ? 'ods' : 'xlsx';
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new ReadRefusal('unsupported', 'This is an Excel file in the old .xls format, or one with a password. In Excel or LibreOffice, save it as .xlsx without a password, then open that copy here.');
  return 'csv';
};

/** Hands over the tables of a file part by part, first rows first. */
export const streamTables = (bytes: Uint8Array, caps: ReadCaps, on: OnSheetPart, options: TableOptions = {}): TableFacts => {
  if (!bytes.length) throw new ReadRefusal('empty');
  const format = tableFormat(bytes, caps);
  if (format === 'csv') {
    const { left, ...words } = streamCsv(bytes, caps, on, options);
    return { format, left, words };
  }
  return { format, left: (format === 'ods' ? streamOds : streamXlsx)(bytes, caps, on, options).left };
};

/** All of it at once, as the reader holds it. */
export const readTables = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS, options: TableOptions = {}): { book: BookCells; facts: TableFacts } => {
  const book = new BookCells(options.locale);
  const facts = streamTables(bytes, caps, (part) => book.take(part), options);
  return { book, facts };
};
/** The contract's own form. */
export const readWorkbook = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS, options: TableOptions = {}): Workbook => {
  const { book, facts } = readTables(bytes, caps, options);
  return { ...toWorkbook(book, chartsOn), left: facts.left };
};

/** The top of a table: enough for a small preview or for a table in the chat. */
export interface TableGlance {
  /** The file's name. */
  name: string;
  /** Every sheet that is not hidden; `sheet` is the one shown here. A file of plain words has one. */
  sheets: string[];
  sheet: string;
  /** The names of the columns, when the first rows give any. */
  head: string[] | null;
  rows: { text: string; value: CellValue; kind: Cell['kind'] }[][];
  /** The first row of `rows` in the file, from 1. */
  from: number;
  /** All rows and columns of the sheet, the heading counted. */
  rowCount: number;
  columnCount: number;
}
/** A few rows of a file of tables. A formula gives the result it was saved with. */
export const readTable = (bytes: Uint8Array, name: string, { rows = 20, columns = 30, caps = READ_CAPS, sheet, locale }: { rows?: number; columns?: number; caps?: ReadCaps; sheet?: string; locale?: string } = {}): TableGlance => {
  const { book, facts } = readTables(bytes, caps, { rows: rows + 30, locale, ...(sheet === undefined ? { sheets: 1 } : {}) });
  const one = book.sheets.find((s) => s.name === sheet) ?? book.sheets[book.head.active] ?? book.sheets[0];
  const { head } = shapeOf(one, { csv: facts.format === 'csv' });
  const wide = Math.min(columns, one.columns);
  const first = head === null ? 0 : head + 1;
  const words = (row: number, column: number): string => one.cell(row, column)?.shown.replace(/\s+/g, ' ').trim() ?? '';
  return {
    name,
    sheets: book.head.sheets.filter((s) => !s.hidden).map((s) => s.name),
    sheet: one.name,
    head: head === null ? null : Array.from({ length: wide }, (_, c) => words(head, c) || columnLetters(c)),
    rows: Array.from({ length: Math.max(0, Math.min(rows, one.rows - first)) }, (_, r) =>
      Array.from({ length: wide }, (_c, c) => {
        const cell = one.cell(first + r, c);
        return { text: cell ? cell.shown || (cell.formula && cell.kind === 'empty' ? `=${cell.formula}` : '') : '', value: cell?.value ?? null, kind: cell?.kind ?? 'empty' };
      })
    ),
    from: first + 1,
    rowCount: one.rows + (one.foot?.cut?.rows ?? 0),
    columnCount: one.columns + (one.foot?.cut?.columns ?? 0)
  };
};
