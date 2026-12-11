// Table read (fn-readaloud): the lines an owner flagged while their comic was read aloud in the studio, kept on this
// device only (localStorage, one key per comic). A flag is a working note for one sitting; it reaches the Director only
// as text the owner sends. Every storage access is guarded: a private window or blocked storage keeps the flags for the
// visit only.
//
// The cast Table read (TR-1): a flag remembers the take it was heard in (`take`, its recording's `at`), and "Do these
// lines again" stamps the take it replaces before it asks. Once the doc shows that line recorded again (the redo ran,
// even if the connection dropped before its answer, or an Update recorded it), the flag has done its job and leaves:
// it is never offered, or paid for, twice.

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ComicDoc } from '../shared/comic/doc';
import { sameLanguage } from '../shared/comic/languages';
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
  ((f as TableReadFlag).lang === undefined || typeof (f as TableReadFlag).lang === 'string') &&
  ((f as TableReadFlag).take === undefined || Number.isFinite((f as TableReadFlag).take));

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

/**
 * Flag a line (with the edition it was heard in, when not the comic's own language, and the cast's take it was heard
 * in), or unflag it when it is flagged.
 */
export const toggleTableReadFlag = (flags: readonly TableReadFlag[], line: { lineId: string; pageId: string; lang?: string; take?: number }, at: number = Date.now()): TableReadFlag[] =>
  flags.some((f) => f.lineId === line.lineId)
    ? flags.filter((f) => f.lineId !== line.lineId)
    : [...flags, { lineId: line.lineId, pageId: line.pageId, at, ...(line.lang ? { lang: line.lang } : {}), ...(Number.isFinite(line.take) ? { take: line.take } : {}) }].slice(-TABLE_READ_MAX_FLAGS);

/** The cast's recording of a flagged line in the edition it was heard in (the doc keys an edition as tableReadStatus does). */
export const takeOfFlag = (doc: Pick<ComicDoc, 'format' | 'tableRead'>, flag: Pick<TableReadFlag, 'lineId' | 'lang'>): number | undefined => {
  const source = doc.format?.language || 'en';
  const edition = flag.lang && !sameLanguage(flag.lang, source) ? flag.lang : source;
  return doc.tableRead?.editions[edition]?.clips[flag.lineId]?.at;
};

/** Flags whose line the cast recorded again since the take they name: their job is done (the take changed). */
export const retakenTableReadFlags = (doc: Pick<ComicDoc, 'format' | 'tableRead'>, flags: readonly TableReadFlag[]): string[] =>
  flags.filter((f) => {
    if (f.take === undefined) return false;
    const now = takeOfFlag(doc, f);
    return now !== undefined && now !== f.take;
  }).map((f) => f.lineId);

export interface TableReadFlags {
  /** The flags whose line is still in the comic, in reading order. */
  flags: TableReadFlag[];
  /** The flagged lines' ids (the reader's "Flagged" state). */
  flagged: ReadonlySet<string>;
  /** `lang`: the edition the line was heard in, when not the comic's own language; `take`: the cast's take heard. */
  toggle(line: { lineId?: string; pageId?: string }, lang?: string, take?: number): void;
  /** Let these lines go (the ones a message to the Director carried); the others stay flagged. */
  remove(lineIds: readonly string[]): void;
  /** Remember the take each of these lines is about to replace ("Do these lines again", before it asks). */
  stamp(takes: Readonly<Record<string, number>>): void;
  clear(): void;
}

/**
 * The comic's Table read flags on this device, pruned to the lines it still has; a flag whose line the cast recorded
 * again since its take leaves (retakenTableReadFlags).
 */
export function useTableReadFlags(doc: Pick<ComicDoc, 'id' | 'pages' | 'format' | 'tableRead'>): TableReadFlags {
  const comicId = doc.id;
  const [stored, setStored] = useState<TableReadFlag[]>(() => readTableReadFlags(comicId));
  useEffect(() => setStored(readTableReadFlags(comicId)), [comicId]);
  const flags = useMemo(() => liveTableReadFlags(doc, stored), [doc, stored]);
  const flagged = useMemo(() => new Set(flags.map((f) => f.lineId)), [flags]);
  const toggle = useCallback(
    (line: { lineId?: string; pageId?: string }, lang?: string, take?: number) => {
      if (!line.lineId || !line.pageId) return;
      setStored((prev) => {
        const next = toggleTableReadFlag(prev, { lineId: line.lineId!, pageId: line.pageId!, lang, ...(take !== undefined ? { take } : {}) });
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
  const stamp = useCallback(
    (takes: Readonly<Record<string, number>>) => {
      if (!Object.keys(takes).length) return;
      setStored((prev) => {
        const next = prev.map((f) => (Number.isFinite(takes[f.lineId]) ? { ...f, take: takes[f.lineId] } : f));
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
  // Recorded again since the take a flag names (a redo that ran, also one whose answer the connection lost; an Update):
  // the flag leaves. Only when the doc shows the new take, so a refused or still-waiting redo keeps its flags.
  const retakenKey = useMemo(() => retakenTableReadFlags(doc, stored).join('\n'), [doc, stored]);
  useEffect(() => {
    if (retakenKey) remove(retakenKey.split('\n'));
  }, [retakenKey, remove]);
  return { flags, flagged, toggle, remove, stamp, clear };
}
