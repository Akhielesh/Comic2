// Every change to a board goes through here: applied, saved, described and undoable.
import { applyOps, describeOps, invertOps } from '../../shared/board/ops';
import type { BoardOp, By, RejectReason } from '../../shared/board/types';
import { getDashboard, newBoardId, saveBoard } from '../customDashboards';
import { rowsChangedSince, takeBackRows, type WrittenRows } from './datasets';
import { canSee, ownerTag } from './owner';

export interface HistoryEntry {
  id: string;
  boardId: string;
  /** The receipt: "Swapped Apple for NVIDIA". */
  label: string;
  by: By;
  at: string;
  inverse: BoardOp[];
  /** Rows of the person's own data written with it, and the tile that shows them. */
  rows?: (WrittenRows & { tileId?: string })[];
  /** Whose change it was. A board everybody here can see still keeps each account's changes to itself. */
  owner?: string;
}

export interface CommitResult {
  ok: boolean;
  /** Why nothing was saved. 'storage' = the browser refused the write: say so, never pretend. */
  reason?: 'missing' | 'locked' | 'storage' | 'nothing';
  /** Present when the change can be undone. */
  entry?: HistoryEntry;
  receipt: string;
  applied: BoardOp[];
  rejected: { op: BoardOp; reason: RejectReason }[];
  /** Tiles to read again now. */
  changedTileIds: string[];
  /** Tiles the change was about, whether or not they need reading. */
  touchedTileIds: string[];
}

const HISTORY = 'ds.board.history.v1';
const PER_BOARD = 20;
export const BOARD_HISTORY_CHANGED = 'dreamstream:board-history-changed';

const readHistory = (): HistoryEntry[] => {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(HISTORY) || '[]');
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]).filter((e) => e && typeof e.id === 'string' && Array.isArray(e.inverse)) : [];
  } catch {
    return [];
  }
};

const writeHistory = (all: HistoryEntry[]) => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(HISTORY, JSON.stringify(all));
  } catch {
    /* no room for history: the change itself is saved, only its Undo is lost */
  }
  window.dispatchEvent(new CustomEvent(BOARD_HISTORY_CHANGED));
};

/** This account's changes, newest first. */
export const boardHistory = (boardId: string): HistoryEntry[] => readHistory().filter((e) => e.boardId === boardId && canSee(e.owner)).reverse();

export const commitOps = (boardId: string, ops: readonly BoardOp[], meta: { by: By; label?: string; rows?: HistoryEntry['rows'] }): CommitResult => {
  const empty = { receipt: '', applied: [], rejected: [], changedTileIds: [], touchedTileIds: [] };
  const before = getDashboard(boardId);
  if (!before) return { ok: false, reason: 'missing', ...empty };
  const now = new Date().toISOString();
  const { board, applied, rejected, changedTileIds, touchedTileIds } = applyOps(before, ops, { now, newId: newBoardId, by: meta.by });
  const rows = meta.rows ?? [];
  if (!applied.length && !rows.length) return { ok: false, reason: rejected.some((r) => r.reason === 'locked') ? 'locked' : 'nothing', ...empty, rejected };
  const receipt = meta.label || describeOps(before, applied);
  const inverse = applied.length ? invertOps(before, applied) : [];
  if (inverse.length && !saveBoard(board)) return { ok: false, reason: 'storage', ...empty, rejected };
  if (!inverse.length && !rows.length) return { ok: true, receipt, applied, rejected, changedTileIds, touchedTileIds };
  const entry: HistoryEntry = { id: newBoardId('change'), boardId, label: receipt, by: meta.by, at: now, inverse, ...(rows.length ? { rows } : {}), owner: ownerTag() };
  const all = readHistory();
  const own = all.filter((e) => e.boardId === boardId);
  const drop = new Set(own.slice(0, Math.max(0, own.length - PER_BOARD + 1)).map((e) => e.id));
  writeHistory([...all.filter((e) => !drop.has(e.id)), entry]);
  return { ok: true, entry, receipt, applied, rejected, changedTileIds, touchedTileIds };
};

/** Undo one change (the latest by default). Later changes stay. Undoing leaves no entry of its own. */
export const undoChange = (boardId: string, entryId?: string): CommitResult => {
  const empty = { receipt: '', applied: [], rejected: [], changedTileIds: [], touchedTileIds: [] };
  const entry = entryId ? boardHistory(boardId).find((e) => e.id === entryId) : boardHistory(boardId)[0];
  const before = entry && getDashboard(boardId);
  if (!entry || !before) return { ok: false, reason: 'missing', ...empty };
  const rows = entry.rows ?? [];
  // Rows the person has worked on since stay, and so does the tile that shows them.
  const worked = rows.filter(rowsChangedSince);
  const inverse = entry.inverse.filter((o) => o.op !== 'remove' || !worked.some((r) => r.tileId === o.tileId));
  const { board, applied, rejected, changedTileIds, touchedTileIds } = applyOps(before, inverse, { now: new Date().toISOString(), newId: newBoardId, restoring: true });
  if (rejected.some((r) => r.reason === 'locked')) return { ok: false, reason: 'locked', ...empty, rejected };
  if (applied.length && !saveBoard(board)) return { ok: false, reason: 'storage', ...empty, rejected };
  const taken = rows.filter(takeBackRows);
  if (!applied.length && !taken.length && !worked.length) return { ok: false, reason: 'nothing', ...empty, rejected };
  writeHistory(readHistory().filter((e) => e.id !== entry.id));
  return { ok: true, receipt: `Undid: ${entry.label}${worked.length ? '. What you changed since is kept' : ''}`, applied, rejected, changedTileIds, touchedTileIds };
};
