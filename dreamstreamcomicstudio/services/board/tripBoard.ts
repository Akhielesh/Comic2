// A researched trip, saved. The research is one dataset (kind `tripboard`), shown by one full-width tile on a board of its
// own, so undo, sync, moving and sharing the board work as they do for every other board.
//
// What the person does with it lives beside the research, never in it: the dates they chose, what they picked, what they
// put away, their notes. Planning the trip again replaces the research and keeps all of that.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { TRIP_LIMITS, type TripBoardArtifact, type TripBoardData, type TripWhen } from '../../shared/trip/types';
import { clampWhen, endOf } from '../../shared/trip/when';
import { lentLegs, withoutLent } from '../../shared/trip/lent';
import { sameValue } from '../../shared/board/data/rows';
import { blankData, isEmptyDataset } from '../../shared/board/data/shapes';
import { datesOf, dropLost, findMarks, fitTripBoard, isFinished, readTripBoard, researchOf, takeResearch, toggleHidden, togglePick, tripPlaces, writeTripNote, type TripDates, type TripMarks } from '../../shared/board/data/tripBoard';
import { picksToTrip, savedWords } from '../../shared/board/data/tripPicks';
import { TRIP_CHOICE, type DatasetOf, type TripBoardSaved, type TripData } from '../../shared/board/data/types';
import { samePlace } from '../../shared/board/places';
import type { Board, BoardOp, BoardPurpose, NewTile } from '../../shared/board/types';
import type { TripEdits } from '../../components/chat/trip/contract';
import { findDashboardByKey, getDashboard, isAsMade, listDashboards, newBoardId, onDashboardsChanged, removeDashboard, requestOpenDashboard, saveBoard, upsertLiveBoard } from '../customDashboards';
import { commitOps, undoChange, type CommitResult } from './commit';
import { boardOwner } from './owner';
import { keepWhole } from './lentFacts';
import { claimDatasets, createDataset, datasetReader, datasetsUnsaved, defaultDataset, getDataset, homeCurrency, listDatasets, loadDatasets, patchDataset, removeDataset, settleDatasets, signedOutDatasets, undoDatasetChange, useDataset, useDatasets, writeRows, type WrittenRows } from './datasets';

export const TRIP_TILE = 'trip_board';
/** How long the slider rests before the dates are written down. */
export const SETTLE_MS = 400;

type Saved = DatasetOf<'tripboard'>;
const boardKey = (tripId: string) => `trip-${tripId}`.slice(0, 80);
const tripDataset = (id: string | undefined): Saved | null => {
  const d = id ? getDataset(id) : null;
  return d?.kind === 'tripboard' ? (d as Saved) : null;
};
const ownBoard = (d: Pick<TripBoardSaved, 'tripId'>): Board | undefined => (d.tripId ? findDashboardByKey(boardKey(d.tripId)) : undefined);
const newest = (a: Saved, b: Saved) => (researchOf(b.data)?.asOf ?? '').localeCompare(researchOf(a.data)?.asOf ?? '');
const datasetFor = (tripId: string): Saved | null => listDatasets('tripboard').filter((d) => d.data.tripId === tripId).sort(newest)[0] ?? null;
const holds = (board: Board | undefined, datasetId: string) => !!board?.tiles.some((t) => t.tool === TRIP_TILE && t.datasetId === datasetId);

/** The tile that shows a saved trip, for its own board or any other one. */
export const tripTile = (datasetId: string, title: string): NewTile => ({ tool: TRIP_TILE, args: {}, datasetId, label: title.slice(0, 60), density: 'detailed', size: 'xl' });

/** What the trip's board is for. Dates nobody has chosen are left out, so nothing counts down to them. */
const purposeFor = (d: TripBoardSaved, b: TripBoardData): BoardPurpose => {
  const { when, from } = datesOf(d, b.brief);
  return { kind: 'trip', subject: tripPlaces(b.brief).slice(0, 200), ...(from === 'open' ? {} : { start: when.start, end: endOf(when) }), source: from === 'you' ? 'you' : 'ai' };
};
/** The purpose the trip's own board should have now, or null when it already has it (or the person made it another kind of board). */
const newPurpose = (board: Board, d: TripBoardSaved): BoardPurpose | null => {
  const research = researchOf(d);
  if (!research || (board.purpose && board.purpose.kind !== 'trip')) return null;
  const next = purposeFor(d, research);
  return sameValue(next, board.purpose) ? null : next;
};
/** Bring the own board's dates in step after a change that was not made on it: an undo, another tab, another board. */
const followDates = (datasetId: string): void => {
  const d = tripDataset(datasetId);
  const board = d && ownBoard(d.data);
  if (!d || !board || board.locked) return;
  const purpose = newPurpose(board, d.data);
  if (purpose) saveBoard({ ...board, purpose }, { auto: true });
};
/** Two devices that both planned the trip again hold two runs after a merge. Only the newest is shown, so only it is kept. */
const dropOldRuns = (datasetId: string): void => {
  const d = tripDataset(datasetId);
  if (!d || d.data.research.length < 2) return;
  const top = researchOf(d.data);
  // A run this version cannot read may be the newer one: it is left alone.
  const old = d.data.research.filter((r) => top && r.id !== top.runId && r.asOf <= top.asOf && readTripBoard(r.payload));
  if (old.length) patchDataset<'tripboard'>(datasetId, (x) => ({ ...x, research: x.research.filter((r) => !old.some((o) => o.id === r.id)) }), 'Kept the newest research');
};

// ----------------------------------------------------------------- saving ------

export type TripSaveStatus =
  /** Kept now, or this very research was kept already. */
  | 'saved' | 'kept'
  /** Helpers are still working on it: nothing was written. */
  | 'unfinished'
  /** The board has newer research than this. */
  | 'older'
  /** The person locked the board. */
  | 'locked'
  | 'storage' | 'too_big' | 'full' | 'unreadable';

export interface TripSave {
  status: TripSaveStatus;
  /** The trip's own board, when there is one. */
  board?: Board;
  datasetId?: string;
  /** This save made the board. */
  created: boolean;
  /** Kept in this tab only: the browser refused to store it. */
  unsaved?: boolean;
  /** Takes back what this save did. False when something on it has changed since, and nothing was taken back. */
  undo?: () => boolean;
}

/** Why nothing was saved, for the person. */
export const TRIP_SAVE_WORDS: Record<Exclude<TripSaveStatus, 'saved' | 'kept' | 'unfinished'>, string> = {
  older: 'Your board already has newer research for this trip, so it was left as it is.',
  locked: 'This trip\u2019s board is locked, so nothing changed. Unlock it, then try again.',
  storage: 'Not saved: this browser\u2019s storage is full. Nothing changed.',
  full: 'This trip\u2019s board is full. Remove a tile, then try again.',
  too_big: 'This trip is too large to keep as a board.',
  unreadable: 'This trip was made by a newer version and cannot be saved here.'
};

/** The saved trip: its rows and, unless it was removed, its own board. */
export const tripBoardFor = (tripId: string): { datasetId: string; board?: Board } | null => {
  const d = datasetFor(tripId);
  return d ? { datasetId: d.id, board: findDashboardByKey(boardKey(tripId)) } : null;
};
/** The trips a board shows. */
export const tripIdsOn = (board: Pick<Board, 'tiles'>): string[] =>
  board.tiles.flatMap((t) => (t.tool === TRIP_TILE && tripDataset(t.datasetId)?.data.tripId) || []);
/** Open the trip's board. False when it has none any more. */
export const openTripBoard = (tripId: string): boolean => {
  const board = findDashboardByKey(boardKey(tripId));
  if (!board) return false;
  requestOpenDashboard(board.id);
  return true;
};

/** Keep the research: a new trip gets rows and a board, a known one gets newer research and nothing else. */
const keep = (raw: TripBoardData): TripSave => {
  // What a service only lends is not written down. It stays on the screen while this page is open.
  const own = withoutLent(raw);
  if (own !== raw && !lentLegs(raw).length) keepWhole(raw);
  const fitted = fitTripBoard(own);
  if (fitted.dropped.length && import.meta.env.DEV) console.info(`[trip board] ${fitted.bytes} bytes after leaving out ${fitted.dropped.join(', ')}`);
  if (fitted.bytes > TRIP_LIMITS.bytes) return { status: 'too_big', created: false };
  const next = fitted.board;
  const title = (next.brief.title.trim() || tripPlaces(next.brief)).slice(0, 60);
  const was = datasetFor(next.tripId);
  const before = was && researchOf(was.data);
  const board = findDashboardByKey(boardKey(next.tripId));
  if (board?.locked) return { status: 'locked', board, ...(was ? { datasetId: was.id } : {}), created: false };
  if (before && before.runId !== next.runId && before.asOf > next.asOf && holds(board, was!.id)) return { status: 'older', board, datasetId: was!.id, created: false };
  // A board that was removed comes back with the newest research there is.
  const current = before && (before.runId === next.runId || before.asOf > next.asOf);
  if (current && holds(board, was!.id)) return { status: 'kept', board, datasetId: was!.id, created: false };

  const made = was ? null : createDataset('tripboard', { title, data: takeResearch(blankData('tripboard'), next) });
  const change = was && !current ? patchDataset<'tripboard'>(was.id, (d) => takeResearch(d, next), 'Planned the trip again', { title }) : null;
  const datasetId = (was ?? made!.dataset).id;
  const takeBack = () => (made ? undoDatasetChange(made.entry.id) : change ? undoDatasetChange(change.id) : true);
  const data = () => tripDataset(datasetId)!.data;

  if (board) {
    // Its name follows the plan until the person gives it one of their own.
    const old = before && (before.brief.title.trim() || tripPlaces(before.brief)).slice(0, 60);
    const renamed = !!old && board.name === old && old !== title;
    // So does the tile's: the page that says the trip's name has to say the board's, or the head says it a second time.
    const named = (b: Board, from: string, to: string): Board => ({ ...b, tiles: b.tiles.map((t) => (t.datasetId === datasetId && t.label === from ? { ...t, label: to } : t)) });
    // The tile was taken off, and the trip was asked for again. Everything else on the board stays.
    const back = holds(board, datasetId) ? null : commitOps(board.id, [{ op: 'add', tile: { ...tripTile(datasetId, title), by: 'ai' }, index: 0 }], { by: 'ai', label: 'Put the trip back' });
    if (back && !back.ok) {
      takeBack();
      return { status: back.reason === 'storage' ? 'storage' : 'full', board, created: false };
    }
    const now = getDashboard(board.id)!;
    const purpose = newPurpose(now, data());
    const relabelled = !!old && old !== title && now.tiles.some((t) => t.datasetId === datasetId && t.label === old);
    const after: Board = { ...(relabelled ? named(now, old!, title) : now), ...(renamed ? { name: title } : {}), ...(purpose ? { purpose } : {}) };
    if ((renamed || relabelled || purpose) && !saveBoard(after, { auto: true })) {
      if (back?.entry) undoChange(board.id, back.entry.id);
      takeBack();
      return { status: 'storage', board, created: false };
    }
    return {
      status: 'saved', board: getDashboard(board.id) ?? after, datasetId, created: false,
      undo: () => {
        const last = getDashboard(board.id);
        if (!last || last.locked || !takeBack()) return false;
        if (back?.entry) undoChange(board.id, back.entry.id);
        const left = getDashboard(board.id);
        if (left && (renamed || relabelled)) saveBoard({ ...(relabelled ? named(left, title, old!) : left), ...(renamed && left.name === title ? { name: board.name } : {}) }, { auto: true });
        followDates(datasetId);
        return true;
      }
    };
  }

  const put = upsertLiveBoard({ key: boardKey(next.tripId), name: title, tiles: [tripTile(datasetId, title)] });
  if (put.reason) {
    takeBack();
    return { status: 'storage', created: false };
  }
  saveBoard({ ...put.board, purpose: purposeFor(data(), researchOf(data())!) }, { auto: true });
  const shown = getDashboard(put.board.id) ?? put.board;
  const rows = data();
  return {
    status: 'saved', board: shown, datasetId, created: true,
    undo: () => {
      // Dates, picks and notes are work too, though the board itself looks untouched.
      if (!isAsMade(shown) || !sameValue(tripDataset(datasetId)?.data, rows) || !takeBack()) return false;
      return removeDashboard(shown.id);
    }
  };
};

const saving = new Map<string, Promise<TripSave>>();
/**
 * Save a researched trip. Safe to call as often as the answer names it: work in progress is ignored, the same research
 * changes nothing, and newer research for a known trip leaves the person's dates, picks and notes where they are.
 */
export const saveTripBoard = (artifact: TripBoardArtifact | TripBoardData): Promise<TripSave> => {
  const { density: _shown, ...rest } = artifact as TripBoardArtifact;
  const raw = readTripBoard(rest);
  if (!raw) return Promise.resolve({ status: 'unreadable', created: false });
  if (!isFinished(raw)) return Promise.resolve({ status: 'unfinished', created: false });
  const at = saving.get(raw.runId);
  if (at) return at;
  const run = (async (): Promise<TripSave> => {
    await loadDatasets();
    const done = keep(raw);
    if (done.status !== 'saved') return done;
    await settleDatasets();
    return datasetsUnsaved() ? { ...done, unsaved: true } : done;
  })().finally(() => saving.delete(raw.runId));
  saving.set(raw.runId, run);
  return run;
};

// What became of the trips that answers brought while this page is open, so a card can say it and take it back.
const results = new Map<string, TripSave>();
const resultKey = (runId: string) => `${boardOwner() ?? ''} ${runId}`;
const keepResult = (runId: string, save: TripSave): TripSave => {
  const was = results.get(resultKey(runId));
  // The same answer names its cards more than once: the save that did something is the one to show.
  if (save.status !== 'unfinished' && !(was && save.status === 'kept')) results.set(resultKey(runId), save);
  told();
  return save;
};
/** Called as an answer comes in (arrived.ts). A chat that is opened again saves nothing by itself. */
export const saveArrivedTrip = async (artifact: TripBoardArtifact): Promise<void> => {
  const save = await saveTripBoard(artifact);
  if (artifact.runId) keepResult(artifact.runId, save);
};

/** The trips only this board shows: their dates, picks and notes go when it is deleted. */
export const tripsOnlyOn = (board: Pick<Board, 'id' | 'tiles'>): string[] => {
  const ids = [...new Set(board.tiles.filter((t) => t.tool === TRIP_TILE && t.datasetId).map((t) => t.datasetId!))];
  const others = listDashboards().filter((b) => b.id !== board.id);
  return ids.filter((id) => tripDataset(id) && !others.some((b) => holds(b, id)));
};

/**
 * The trip's board is going away, so its rows go with it unless another board shows them. Returns how to bring them back,
 * for the board's own Undo. Picks and notes are in there: nothing is removed for good while Undo is offered.
 */
export const removeTripsOf = (board: Board): (() => void) => {
  const gone = tripsOnlyOn(board).map((id) => removeDataset(id)).filter((e) => !!e);
  return () => gone.forEach((e) => undoDatasetChange(e.id));
};

/** A board that was made while signed out goes into the account with the trip it shows. */
export const claimTripsOf = (board: Pick<Board, 'tiles'>): void => claimDatasets(board.tiles.filter((t) => t.tool === TRIP_TILE && t.datasetId).map((t) => t.datasetId!));

// ------------------------------------------------------------- the slider ------

interface Moving { when: TripWhen; timer?: ReturnType<typeof setTimeout>; boardId?: string }
/** Where the slider is while it moves, per trip: the board and its opened copy move together. */
const moving = new Map<string, Moving>();
const watchers = new Set<() => void>();
const told = () => watchers.forEach((fn) => fn());
const watch = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};

/** The board a change is written down on: the one being looked at, else the trip's own, else any that shows it. */
const homeOf = (d: Saved, boardId?: string): Board | undefined => (boardId ? getDashboard(boardId) : undefined) ?? ownBoard(d.data) ?? listDashboards().find((b) => holds(b, d.id));
const isLocked = (d: Saved, boardId?: string): boolean => !!homeOf(d, boardId)?.locked || !!ownBoard(d.data)?.locked;

/** One change to the trip, as one step the board's Undo takes back. */
const write = (datasetId: string, boardId: string | undefined, change: (d: TripBoardSaved) => TripBoardSaved, label: string): CommitResult | null => {
  const d = tripDataset(datasetId);
  if (!d || isLocked(d, boardId)) return null;
  const rows = writeRows<'tripboard'>(datasetId, change, label);
  if (!rows) return null;
  const board = homeOf(tripDataset(datasetId)!, boardId);
  if (!board) return null;
  const mine = ownBoard(d.data)?.id === board.id;
  const purpose = mine ? newPurpose(board, tripDataset(datasetId)!.data) : null;
  const tileId = board.tiles.find((t) => t.tool === TRIP_TILE && t.datasetId === datasetId)?.id;
  const kept = [{ ...rows, ...(tileId ? { tileId } : {}) }];
  const done = commitOps(board.id, purpose ? [{ op: 'board', purpose }] : [], { by: 'you', label, rows: kept });
  // The rows are written even when the board could not be: they still need their Undo.
  const said = done.ok || !purpose ? done : commitOps(board.id, [], { by: 'you', label, rows: kept });
  if (!mine) followDates(datasetId);
  return said;
};

const choose = (when: TripWhen) => (d: TripBoardSaved): TripBoardSaved => ({ ...d, choices: [{ id: TRIP_CHOICE, start: when.start, nights: when.nights }] });

const settle = (datasetId: string): void => {
  const m = moving.get(datasetId);
  if (!m?.timer) return;
  clearTimeout(m.timer);
  moving.delete(datasetId);
  const d = tripDataset(datasetId);
  const b = d && researchOf(d.data);
  if (d && b) {
    const now = datesOf(d.data, b.brief);
    if (now.from === 'open' || !sameValue(now.when, m.when)) write(datasetId, m.boardId, choose(m.when), 'Moved the dates');
  }
  told();
};
/** Write down whatever still moves: the page is closing or going out of sight. */
export const settleTripDates = (): void => [...moving.keys()].forEach(settle);
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', settleTripDates);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') settleTripDates();
  });
}

const move = (datasetId: string, boardId: string | undefined, to: TripWhen): void => {
  const d = tripDataset(datasetId);
  const b = d && researchOf(d.data);
  if (!d || !b) return;
  const when = clampWhen(b.brief, to);
  const was = moving.get(datasetId);
  if (was?.timer) clearTimeout(was.timer);
  // A locked board can still be looked at for other dates. They are not written down.
  moving.set(datasetId, { when, boardId, ...(isLocked(d, boardId) ? {} : { timer: setTimeout(() => settle(datasetId), SETTLE_MS) }) });
  told();
};

// ------------------------------------------------------------------- picks ------

/** The person's trip these picks belong in, or null when a new one has to be made. */
const tripFor = (d: Saved, b: TripBoardData): DatasetOf<'trip'> | null => {
  const { when } = datesOf(d.data, b.brief);
  const all = listDatasets('trip');
  const known = all.find((t) => t.data.fromBoard?.tripId === b.tripId) ?? all.find((t) => t.data.stops.some((s) => s.id.startsWith(`tb|${b.tripId}|`)));
  if (known) return known;
  const here = (t: TripData) => t.destination === tripPlaces(b.brief) || b.brief.stops.some((s) => samePlace(s.name, t.destination));
  const near = (t: TripData) => !t.start || !t.end || (t.start <= endOf(when) && t.end >= when.start);
  const match = all.find((t) => here(t.data) && near(t.data));
  if (match) return match;
  // A trip nobody has written anything in yet is this one.
  const blank = defaultDataset('trip');
  return blank && isEmptyDataset(blank) ? blank : null;
};

export interface PicksResult {
  ok: boolean;
  /** For the toast: "Saved to your trip: 3 to book and 5 plans". */
  says: string;
  /** For undoChange. */
  undo?: { boardId: string; entryId: string };
}
/** Tiles that show the person's own trip, added under the research the first time. */
const MY_TRIP: { view: string; size: NewTile['size'] }[] = [{ view: 'timeline', size: 'l' }, { view: 'bookings', size: 'm' }, { view: 'budget', size: 'm' }];

/** Write what was picked, the days and the costs into the person's own trip: one step, one Undo, never twice. */
export const savePicksToTrip = (datasetId: string, boardId?: string): PicksResult => {
  settle(datasetId);
  const d = tripDataset(datasetId);
  const b = d && researchOf(d.data);
  const board = d && homeOf(d, boardId);
  if (!d || !b || !board) return { ok: false, says: 'This trip is no longer here, so nothing was saved.' };
  if (isLocked(d, boardId)) return { ok: false, says: 'This board is locked, so nothing was saved. Unlock it, then try again.' };
  const { when, from } = datesOf(d.data, b.brief);
  // A trip needs dates. Saving it for the ones on the slider is choosing them, and the toast says which.
  const chosen = from === 'open' ? writeRows<'tripboard'>(datasetId, choose(when), 'Chose the dates') : null;
  const found = tripFor(d, b);
  const target = found ?? createDataset('trip', { title: tripPlaces(b.brief), data: { ...blankData('trip', homeCurrency()) } }).dataset;
  const out = picksToTrip(tripDataset(datasetId)!.data, b, target.data);
  const wrote = out.same ? null : writeRows<'trip'>(target.id, () => out.data, 'Saved your picks to your trip');
  const shows = board.tiles.some((t) => t.tool === 'my_trip' && (t.datasetId ?? defaultDataset('trip')?.id) === target.id);
  const tiles = shows ? [] : MY_TRIP.map((t) => ({ id: newBoardId('tile'), tile: t }));
  const purpose = ownBoard(d.data)?.id === board.id ? newPurpose(board, tripDataset(datasetId)!.data) : null;
  const ops: BoardOp[] = [
    ...(purpose ? [{ op: 'board', purpose } as BoardOp] : []),
    ...tiles.map(({ id, tile }): BoardOp => ({ op: 'add', tile: { id, tool: 'my_trip', args: {}, view: tile.view, datasetId: target.id, density: 'detailed', size: tile.size, by: 'you' } }))
  ];
  const leftWords = out.left.length ? [`Left out, because these dates have no night there: ${out.left.join(', ')}`] : [];
  if (!wrote && !chosen && !ops.length) return { ok: true, says: ['Your trip already has all of this', ...leftWords].join('. ') };
  const rows: (WrittenRows & { tileId?: string })[] = [...(chosen ? [chosen] : []), ...(wrote ? [{ ...wrote, ...(found ? {} : { made: true }), ...(tiles[0] ? { tileId: tiles[0].id } : {}) }] : [])];
  if (chosen && !purpose) followDates(datasetId);
  let done = commitOps(board.id, ops, { by: 'you', label: 'Saved your picks to your trip', rows });
  if (!done.ok && rows.length) done = commitOps(board.id, [], { by: 'you', label: 'Saved your picks to your trip', rows });
  const words = savedWords(out);
  const says = [words ? `Saved to your trip: ${words}` : wrote ? 'Your trip is up to date with this board' : 'Your trip already has all of this', ...leftWords].join('. ');
  return { ok: true, says, ...(done.entry ? { undo: { boardId: board.id, entryId: done.entry.id } } : {}) };
};

/** How the person's own trip stands to a trip board: nothing from it yet, behind it, or up to date with it. */
export type TripInMine = 'none' | 'behind' | 'same';
export const useTripInMine = (datasetId: string | undefined): TripInMine => {
  const trips = useDatasets('trip');
  const { dataset } = useDataset('tripboard', datasetId);
  return useMemo(() => {
    const b = dataset && dataset.id === datasetId ? researchOf(dataset.data) : null;
    const mine = b && trips.find((t) => t.data.fromBoard?.tripId === b.tripId);
    if (!b || !mine) return 'none';
    return picksToTrip(dataset!.data, b, mine.data).same ? 'same' : 'behind';
  }, [trips, dataset, datasetId]);
};

// ------------------------------------------------------------------- React ------

export interface TripSaveState {
  /** `making`: helpers are still working. `offer`: it is not on a board, and `save` puts it there. */
  status: 'making' | 'loading' | 'saved' | 'offer' | 'problem';
  /** The saved trip, for useTripBoard. Only when the board shows this very research. */
  datasetId?: string;
  /** The board has newer research than this answer. */
  newer: boolean;
  /** Why it was not saved, or that it is kept in this tab only. */
  says?: string;
  open?: () => void;
  save?: () => void;
  /** Takes back what this answer did. Returns false when the board has been worked on since. */
  undo?: () => boolean;
}
/** What a chat card needs to know about the board its trip is on. */
export const useTripSave = (artifact: TripBoardArtifact): TripSaveState => {
  const { tripId, runId } = artifact;
  const all = useDatasets('tripboard');
  const board = useSyncExternalStore(onDashboardsChanged, () => findDashboardByKey(boardKey(tripId))?.id, () => undefined);
  const result = useSyncExternalStore(watch, () => results.get(resultKey(runId)), () => undefined);
  const loaded = useSyncExternalStore(datasetReader.subscribe, datasetReader.ready, () => false);
  const own = useMemo(() => all.filter((d) => d.data.tripId === tripId).sort(newest)[0], [all, tripId]);
  const run = own && researchOf(own.data);
  const shown = !!own && !!board && holds(getDashboard(board), own.id);
  const save = useCallback(() => void saveTripBoard(artifact).then((s) => keepResult(artifact.runId, s)), [artifact]);
  const undo = useCallback((): boolean => {
    const done = !!result?.undo?.();
    if (done) results.delete(resultKey(runId));
    told();
    return done;
  }, [result, runId]);
  if (!isFinished(artifact)) return { status: 'making', newer: false };
  if (!loaded) return { status: 'loading', newer: false };
  const problem = result && result.status in TRIP_SAVE_WORDS && result.status !== 'older' ? TRIP_SAVE_WORDS[result.status as keyof typeof TRIP_SAVE_WORDS] : undefined;
  if (!shown) return { status: problem ? 'problem' : 'offer', newer: false, ...(problem ? { says: problem } : {}), save };
  const open = () => requestOpenDashboard(board!);
  if (run?.runId !== runId) return { status: problem ? 'problem' : 'saved', newer: !!run && run.asOf > artifact.asOf, open, save, ...(problem ? { says: problem } : {}) };
  return {
    status: 'saved', datasetId: own!.id, newer: false, open,
    ...(result?.status === 'saved' && result.undo ? { undo } : {}),
    ...(result?.unsaved ? { says: 'This browser would not store it, so it is kept in this tab only.' } : {})
  };
};

const NO_MARKS: TripMarks = { picked: new Set(), hidden: new Set(), notes: {}, lost: { picks: [], notes: [] } };

export interface TripBoardState {
  /** `waiting`: it was saved here before anyone signed in, and is nobody's until they say so. */
  status: 'loading' | 'ready' | 'missing' | 'waiting';
  board: TripBoardData | null;
  when: TripWhen | null;
  /** Who chose the dates: the person, their question, or nobody yet. */
  dates: TripDates['from'];
  /** Moves the slider. Kept in memory while it moves, written down once it rests. */
  setWhen(when: TripWhen): void;
  edits: TripEdits;
  /** Marks on things the newest research no longer has. */
  lost: TripMarks['lost'];
  /** Let go of those marks. Absent on a locked board, or when there are none. */
  clearLost?: () => void;
  locked: boolean;
  /** The last change is in this tab only: the browser refused to store it. */
  unsaved: boolean;
}

const LOCK = { read: (id?: string, boardId?: string) => { const d = tripDataset(id); return !!d && isLocked(d, boardId); }, watch: (fn: () => void) => onDashboardsChanged(fn) };

/** A saved trip as a card, a tile or a page shows it. `boardId`: the board it is being looked at on. */
export const useTripBoard = (datasetId: string | undefined, boardId?: string): TripBoardState => {
  const { status, dataset, unsaved } = useDataset('tripboard', datasetId);
  // The store falls back to the first dataset of a kind; a trip is this trip or none.
  const own = dataset && dataset.id === datasetId ? dataset : null;
  const live = useSyncExternalStore(watch, () => (datasetId ? moving.get(datasetId) : undefined), () => undefined);
  const locked = useSyncExternalStore(LOCK.watch, () => LOCK.read(datasetId, boardId), () => false);
  const data = own?.data;
  const board = useMemo(() => (data ? researchOf(data) : null), [data]);
  const marks = useMemo(() => (data && board ? findMarks(data, board) : NO_MARKS), [data, board]);
  const settled = useMemo(() => (data && board ? datesOf(data, board.brief) : null), [data, board]);

  // The board's own dates follow an undo here or a change made in another tab.
  useEffect(() => {
    if (!datasetId || !own) return;
    dropOldRuns(datasetId);
    followDates(datasetId);
  }, [datasetId, own]);
  // Dates looked at while the board was locked were never written down, so unlocking goes back to the saved ones.
  const looking = !!live && !live.timer;
  useEffect(() => {
    if (!datasetId || locked || !looking) return;
    moving.delete(datasetId);
    told();
  }, [datasetId, locked, looking]);

  const setWhen = useCallback((when: TripWhen) => void (datasetId && move(datasetId, boardId, when)), [datasetId, boardId]);
  const edits = useMemo((): TripEdits => {
    const seen = { picked: marks.picked, hidden: marks.hidden, notes: marks.notes };
    if (!datasetId || !board || locked) return seen;
    const change = (f: (d: TripBoardSaved) => { data: TripBoardSaved; label: string }) => {
      const now = tripDataset(datasetId);
      if (now) write(datasetId, boardId, (d) => f(d).data, f(now.data).label);
    };
    return {
      ...seen,
      pick: (key) => change((d) => togglePick(d, board, key)),
      hide: (key) => change((d) => toggleHidden(d, board, key)),
      note: (key, text) => change((d) => writeTripNote(d, board, key, text))
    };
  }, [marks, datasetId, boardId, board, locked]);

  const gone = marks.lost.picks.length + marks.lost.notes.length > 0;
  const clearLost = useMemo(() => (datasetId && board && gone && !locked ? () => void write(datasetId, boardId, (d) => dropLost(d, board).data, 'Cleared the picks that are gone') : undefined), [datasetId, boardId, board, gone, locked]);

  const waiting = !own && !!datasetId && signedOutDatasets('tripboard').some((d) => d.id === datasetId);
  return {
    status: own && board ? 'ready' : status === 'loading' ? 'loading' : waiting ? 'waiting' : 'missing',
    board,
    when: live?.when ?? settled?.when ?? null,
    dates: live?.timer ? 'you' : (settled?.from ?? 'open'),
    setWhen,
    edits,
    lost: marks.lost,
    ...(clearLost ? { clearLost } : {}),
    locked,
    unsaved
  };
};

/** Tests only. */
export const resetTripBoardForTests = (): void => {
  for (const m of moving.values()) if (m.timer) clearTimeout(m.timer);
  moving.clear();
  saving.clear();
  results.clear();
};
