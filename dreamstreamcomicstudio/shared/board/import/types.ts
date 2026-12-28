// What reading a paste or a file gives back: rows to look at, what was left out and why, and how to add them.
import type { DatasetKind, DatasetShapes } from '../data/types.js';

export type ImportFormat = 'bank' | 'broker' | 'calendar' | 'dated' | 'recipe' | 'deck' | 'list';

export interface Skipped { line: number; text: string; why: string }
export interface PreviewRow {
  id: string;
  cells: string[];
  /** The value was not found in the source (only the AI read can produce this). */
  check?: boolean;
  /** Read, but probably not wanted (a lecture topic between deadlines): starts unticked. */
  off?: boolean;
}
export type ColumnRole = 'date' | 'payee' | 'amount' | 'debit' | 'credit' | 'type' | 'category' | 'note' | 'symbol' | 'shares' | 'cost' | 'name';
export type ColumnMap = Partial<Record<ColumnRole, number>>;

export interface ImportChoices {
  /** Which comes first in 03/04. Only asked when the file does not settle it. */
  order?: 'mdy' | 'dmy';
  /** The file writes purchases as positive numbers, as many card statements do. */
  flip?: boolean;
  columns?: ColumnMap;
}

export interface ImportResult<K extends DatasetKind = DatasetKind> {
  kind: K;
  format: ImportFormat;
  /** "412 rows", "9 dates", "1 recipe". */
  count: string;
  headings: string[];
  rows: PreviewRow[];
  skipped: Skipped[];
  from?: string;
  to?: string;
  /** For a new dataset: what to call it. */
  title?: string;
  /** Columns the person can re-point, for tables. */
  table?: { header: string[]; map: ColumnMap; roles: ColumnRole[] };
  choices: ImportChoices;
  /** Questions the text did not settle. */
  ask: { order?: boolean; flip?: boolean };
  /** Something the person should know before adding. */
  note?: string;
  /** Adds the rows except the ones left out. Pure: rows already there are counted, not added again. */
  apply: (data: DatasetShapes[K], leaveOut?: ReadonlySet<string>) => { data: DatasetShapes[K]; added: number; already: number };
}

export interface ReadContext {
  today: string;
  newId: (prefix: string) => string;
  currency: string;
  choices?: ImportChoices;
  /** What is there now, so rules and courses can be used while reading. */
  current?: unknown;
}

/** A short stable id from text, the same on every device. */
export const hashId = (prefix: string, text: string): string => {
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 13;
  }
  return `${prefix}${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
};
