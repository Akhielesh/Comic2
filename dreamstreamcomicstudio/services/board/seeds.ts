// What someone already said when they asked for one of their own tiles ("a note: buy milk", "a trip to Lisbon"). It is
// written into their data once, the first time the tile is on screen, so nobody is asked for it again.
import type { Board, BoardTile } from '../../shared/board/types';
import type { DatasetKind, DatasetShapes } from '../../shared/board/data/types';
import { PERSONAL_TILE_KINDS, viewOf } from '../../shared/board/tileKinds';
import { isDay } from '../../shared/board/data/dates';
import { createDataset, datasetReader, datasetsUnsaved, defaultDataset, listDatasets, newRowId, patchDataset, rowsStayHere, staysHereWithRows } from './datasets';
import { ownerTag } from './owner';

/** What changes on the tile once its words are in the data. `noteId` is the note it should open on. */
export interface Planted { args: Record<string, unknown>; datasetId?: string; noteId?: string }

const words = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const write = <K extends DatasetKind>(kind: K, tile: BoardTile, change: (d: DatasetShapes[K]) => DatasetShapes[K], label: string): void => {
  const id = datasetReader.forTile(kind, tile.datasetId)?.id ?? createDataset(kind).dataset.id;
  patchDataset<K>(id, change, label);
};

/** A board can name the trip and its dates; a tile alone only names the place. */
const plantTrip = (tile: BoardTile, place: string, purpose: Board['purpose']): string | undefined => {
  const start = purpose?.kind === 'trip' && isDay(purpose.start) ? purpose.start! : '';
  const end = start && isDay(purpose?.end) ? purpose!.end! : start;
  const own = datasetReader.forTile('trip', tile.datasetId);
  const known = listDatasets('trip').filter((d) => same(d.data.destination, place));
  const match = known.find((d) => !start || !d.data.start || d.data.start === start);
  if (match) return match.id === defaultDataset('trip')?.id && !tile.datasetId ? undefined : match.id;
  const data = { destination: place, start, end };
  // A trip nobody has named yet is this one; another place is another trip.
  if (own && own.kind === 'trip' && !(own.data as DatasetShapes['trip']).destination) {
    patchDataset<'trip'>(own.id, (d) => ({ ...d, ...data, start: d.start || start, end: d.end || end }), `Planned ${place}`, { title: place });
    return undefined;
  }
  const { dataset } = createDataset('trip', { title: place });
  patchDataset<'trip'>(dataset.id, (d) => ({ ...d, ...data }), `Planned ${place}`);
  return dataset.id;
};

/** Null when the tile carries nothing to write down. */
const plantTile = (tile: BoardTile, purpose?: Board['purpose']): Planted | null => {
  if (!PERSONAL_TILE_KINDS[tile.tool] || !datasetReader.ready()) return null;
  const { destination, title, at, text, course, ...args } = tile.args;
  const view = viewOf(tile);
  if (tile.tool === 'my_trip' && words(destination)) return { args, datasetId: plantTrip(tile, words(destination), purpose) };
  if (tile.tool === 'my_study' && words(course)) {
    write('study', tile, (d) => (d.courses.some((c) => same(c.name, words(course))) ? d : { ...d, courses: [...d.courses, { id: newRowId('c'), name: words(course) }] }), `Added ${words(course)}`);
    return { args };
  }
  if (tile.tool !== 'my_pad') return null;
  if (view === 'note' && words(text)) {
    const id = newRowId('n');
    write('pad', tile, (d) => ({ ...d, notes: [...d.notes, { id, text: words(text) }] }), 'Wrote a note');
    return { args, noteId: id };
  }
  if (view === 'checklist' && words(text)) {
    write('pad', tile, (d) => ({ ...d, checklist: [...d.checklist, { id: newRowId('i'), text: words(text), done: false }] }), `Added ${words(text)}`);
    return { args };
  }
  const day = words(at).slice(0, 10);
  if (view === 'countdown' && isDay(day)) {
    const time = /T(\d{2}:\d{2})/.exec(words(at))?.[1];
    write('pad', tile, (d) => ({ ...d, countdowns: [...d.countdowns, { id: newRowId('k'), title: words(title) || 'Countdown', date: day, ...(time ? { time } : {}) }] }), `Added ${words(title) || 'a countdown'}`);
    return { args };
  }
  return null;
};

/**
 * The marked tiles this device has had rows for, by account. Only such a device may take a mark off again: on any other,
 * no rows says nothing about whether there are some elsewhere.
 */
const HAD_ROWS_KEY = 'ds.board.hadRows.v1';
const readHadRows = (): string[] => {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(HAD_ROWS_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/** Marks the tiles whose rows are here, and takes the mark off once the last row is gone. Null when nothing changes. */
export const markRows = (board: Board): Board | null => {
  if (!datasetReader.ready()) return null;
  const before = readHadRows();
  const had = new Set(before);
  let changed = false;
  const tiles = board.tiles.map((tile) => {
    const kind = PERSONAL_TILE_KINDS[tile.tool]?.dataset;
    if (!kind || !rowsStayHere(kind)) return tile;
    const key = `${ownerTag()} ${tile.id}`;
    if (staysHereWithRows(kind)) {
      had.add(key);
      if (tile.hasRows) return tile;
      changed = true;
      return { ...tile, hasRows: true as const };
    }
    // Rows that could not be read are not gone.
    if (!had.has(key) || datasetsUnsaved()) return tile;
    had.delete(key);
    if (!tile.hasRows) return tile;
    changed = true;
    const { hasRows: _was, ...rest } = tile;
    return rest;
  });
  const now = [...had];
  if (now.length !== before.length || now.some((k, i) => k !== before[i])) {
    try {
      window.localStorage.setItem(HAD_ROWS_KEY, JSON.stringify(now.slice(-400)));
    } catch {
      /* storage full: the mark stays until it can be noted */
    }
  }
  return changed ? { ...board, tiles } : null;
};

/** Written in this visit, so bringing a removed tile back does not write its words twice. */
const planted = new Set<string>();

/**
 * Writes down what the board's new tiles were asked with, and marks the ones whose rows stay on this device. Returns
 * the board as it should be saved, or null when nothing on it changes.
 */
export const plantBoard = (board: Board): { board: Board; notes: Record<string, string> } | null => {
  const notes: Record<string, string> = {};
  const marked = markRows(board);
  let changed = !!marked;
  const tiles = (marked ?? board).tiles.map((tile) => {
    if (planted.has(tile.id)) return tile;
    const done = plantTile(tile, board.purpose);
    if (!done) return tile;
    planted.add(tile.id);
    changed = true;
    if (done.noteId) notes[tile.id] = done.noteId;
    return { ...tile, args: done.args, ...(done.datasetId ? { datasetId: done.datasetId } : {}) };
  });
  return changed ? { board: { ...board, tiles }, notes } : null;
};
