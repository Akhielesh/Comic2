// Table read (fn-readaloud): the lines an owner flagged while their comic was read aloud in the studio, kept on this
// device only (localStorage, one key per comic). A flag is a working note for one sitting; it reaches the Director only
// as text the owner sends. Every storage access is guarded: a private window or blocked storage keeps the flags for the
// visit only.

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ComicDoc } from '../shared/comic/doc';
import { liveTableReadFlags, type TableReadFlag } from '../shared/comic/reviewNotes';

const KEY_PREFIX = 'comicstudio.tableRead.v1.';
/** A comic keeps at most this many flags (the oldest go first). */
export const TABLE_READ_MAX_FLAGS = 200;

const keyOf = (comicId: string) => KEY_PREFIX + comicId;

const valid = (f: unknown): f is TableReadFlag =>
  !!f &&
  typeof f === 'object' &&
  typeof (f as TableReadFlag).lineId === 'string' &&
  typeof (f as TableReadFlag).pageId === 'string' &&
  Number.isFinite((f as TableReadFlag).at) &&
  ((f as TableReadFlag).lang === undefined || typeof (f as TableReadFlag).lang === 'string');

export const readTableReadFlags = (comicId: string): TableReadFlag[] => {
  try {
    const raw = window.localStorage.getItem(keyOf(comicId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(valid).slice(-TABLE_READ_MAX_FLAGS) : [];
  } catch {
    return [];
  }
};

export const writeTableReadFlags = (comicId: string, flags: readonly TableReadFlag[]): void => {
  try {
    if (flags.length) window.localStorage.setItem(keyOf(comicId), JSON.stringify(flags.slice(-TABLE_READ_MAX_FLAGS)));
    else window.localStorage.removeItem(keyOf(comicId));
  } catch {
    // Storage is blocked or full: the flags live for this visit only.
  }
};

/** Flag a line (with the edition it was heard in, when not the comic's own language), or unflag it when it is flagged. */
export const toggleTableReadFlag = (flags: readonly TableReadFlag[], line: { lineId: string; pageId: string; lang?: string }, at: number = Date.now()): TableReadFlag[] =>
  flags.some((f) => f.lineId === line.lineId)
    ? flags.filter((f) => f.lineId !== line.lineId)
    : [...flags, { lineId: line.lineId, pageId: line.pageId, at, ...(line.lang ? { lang: line.lang } : {}) }].slice(-TABLE_READ_MAX_FLAGS);

export interface TableReadFlags {
  /** The flags whose line is still in the comic, in reading order. */
  flags: TableReadFlag[];
  /** The flagged lines' ids (the reader's "Flagged" state). */
  flagged: ReadonlySet<string>;
  /** `lang`: the edition the line was heard in, when not the comic's own language. */
  toggle(line: { lineId?: string; pageId?: string }, lang?: string): void;
  /** Let these lines go (the ones a message to the Director carried); the others stay flagged. */
  remove(lineIds: readonly string[]): void;
  clear(): void;
}

/** The comic's Table read flags on this device, pruned to the lines it still has. */
export function useTableReadFlags(doc: Pick<ComicDoc, 'id' | 'pages'>): TableReadFlags {
  const comicId = doc.id;
  const [stored, setStored] = useState<TableReadFlag[]>(() => readTableReadFlags(comicId));
  useEffect(() => setStored(readTableReadFlags(comicId)), [comicId]);
  const flags = useMemo(() => liveTableReadFlags(doc, stored), [doc, stored]);
  const flagged = useMemo(() => new Set(flags.map((f) => f.lineId)), [flags]);
  const toggle = useCallback(
    (line: { lineId?: string; pageId?: string }, lang?: string) => {
      if (!line.lineId || !line.pageId) return;
      setStored((prev) => {
        const next = toggleTableReadFlag(prev, { lineId: line.lineId!, pageId: line.pageId!, lang });
        writeTableReadFlags(comicId, next);
        return next;
      });
    },
    [comicId]
  );
  const remove = useCallback(
    (lineIds: readonly string[]) => {
      if (!lineIds.length) return;
      const gone = new Set(lineIds);
      setStored((prev) => {
        const next = prev.filter((f) => !gone.has(f.lineId));
        writeTableReadFlags(comicId, next);
        return next;
      });
    },
    [comicId]
  );
  const clear = useCallback(() => {
    writeTableReadFlags(comicId, []);
    setStored([]);
  }, [comicId]);
  return { flags, flagged, toggle, remove, clear };
}
