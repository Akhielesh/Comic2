// How somebody told the reader to read a file of plain words: its letters, what parts its columns, how its numbers are
// written. The assistant is given the same words from then on (services/library/text.ts), so both speak of one file. Kept
// while the page is open, by the hash of the bytes.
import type { TableOptions } from '../../packages/platform-read/src/readTables';
import type { FileKey } from './types';

export type ReadAs = Pick<TableOptions, 'encoding' | 'delimiter' | 'decimal'>;
export interface ToldFile {
  key: FileKey;
  name: string;
  blob: Blob;
}

const told = new Map<FileKey, ReadAs>();
const watchers = new Set<(file: ToldFile) => void>();

export const readAsOf = (key: FileKey | undefined): ReadAs | undefined => (key ? told.get(key) : undefined);
export const tellReadAs = (file: ToldFile, how: ReadAs): void => {
  told.set(file.key, { ...told.get(file.key), ...how });
  watchers.forEach((w) => w(file));
};
/** For whoever holds words that were taken from such a file: they have to be taken again. */
export const onReadAs = (watcher: (file: ToldFile) => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
