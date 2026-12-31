// Workbooks, CSV and TSV outside of the reader, both read in the worker by packages/platform-read:
//
//   extractSheetText                       the words, for services/library/text.ts; a place is `x:<sheet>!<cells>`
//   previewTable(blob, name, options)      the first rows (`TableGlance`)
//   dataTableOf(glance)                    those rows as the chat's data table card takes them
import type { DataTableArtifact } from '../../apiTypes';
import type { TableGlance } from '../../packages/platform-read/src/readTables';
import type { DocText, TextExtractor } from '../library/text';
import { readOnce } from './readerClient';

export type { TableGlance };

export const extractSheetText: TextExtractor = async (file, doc, range, signal, progress): Promise<DocText> => {
  const { sections, ...rest } = await readOnce(file, 'tables-text', doc?.readAs ?? {}, { signal, progress });
  return { ...rest, sections: sections.slice(range?.from ?? 0, range?.to === undefined ? undefined : range.to + 1) };
};

export const previewTable = (file: Blob, name: string, { signal, ...options }: { rows?: number; columns?: number; sheet?: string; signal?: AbortSignal } = {}): Promise<TableGlance> => readOnce(file, 'tables-glance', { name, locale: navigator.language, ...options }, { signal });

/** For `DataTableCard`: a column of plain numbers goes as numbers, so the card sorts and adds it up; the rest as written. */
export const dataTableOf = (glance: TableGlance): DataTableArtifact => {
  const { head, rows, from, rowCount } = glance;
  const width = head?.length ?? rows[0]?.length ?? 0;
  const plain = (c: number): boolean => {
    const filled = rows.map((r) => r[c]).filter((cell) => cell?.text);
    return filled.length > 0 && filled.every((cell) => typeof cell.value === 'number' && /^[-\d.,\s\u00a0\u202f'’]+$/.test(cell.text));
  };
  const numbers = Array.from({ length: width }, (_, c) => plain(c));
  const all = Math.max(rows.length, rowCount - from + 1);
  return {
    title: glance.name,
    ...(glance.sheets.length > 1 ? { subtitle: glance.sheet } : {}),
    columns: numbers.map((n, c) => ({ label: head?.[c] ?? `Column ${c + 1}`, kind: n ? 'number' : 'text' })),
    rows: rows.map((r) => r.slice(0, width).map((cell, c) => (cell.text ? (numbers[c] ? (cell.value as number) : cell.text) : null))),
    ...(all > rows.length ? { caption: `The first ${rows.length.toLocaleString('en-US')} of ${all.toLocaleString('en-US')} rows.` } : {})
  };
};
