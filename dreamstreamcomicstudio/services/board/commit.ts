// Every change to a board goes through here: applied, saved, described and undoable.
import { applyOps, describeOps, invertOps } from '../../shared/board/ops';
import type { BoardOp, By, RejectReason } from '../../shared/board/types';
import { getDashboard, newBoardId, saveBoard } from '../customDashboards';
import { boardHistory, forgetChange, rememberChange, type HistoryEntry } from './history';

export { BOARD_HISTORY_CHANGED, boardHistory, type HistoryEntry } from './history';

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

/** `auto`: nobody asked for this just now (a board that tidies itself), so an edit made on another device still counts as newer. */
export const commitOps = (boardId: string, ops: readonly BoardOp[], meta: { by: By; label?: string; auto?: boolean }): CommitResult => {
  const empty = { receipt: '', applied: [], rejected: [], changedTileIds: [], touchedTileIds: [] };
  const before = getDashboard(boardId);
  if (!before) return { ok: false, reason: 'missing', ...empty };
  const now = new Date().toISOString();
  const { board, applied, rejected, changedTileIds, touchedTileIds } = applyOps(before, ops, { now, newId: newBoardId, by: meta.by, auto: meta.auto });
  if (!applied.length) return { ok: false, reason: rejected.some((r) => r.reason === 'locked') ? 'locked' : 'nothing', ...empty, rejected };
  const receipt = meta.label || describeOps(before, applied);
  const inverse = invertOps(before, applied);
  if (inverse.length && !saveBoard(board)) return { ok: false, reason: 'storage', ...empty, rejected };
  if (!inverse.length) return { ok: true, receipt, applied, rejected, changedTileIds, touchedTileIds };
  const entry: HistoryEntry = { id: newBoardId('change'), boardId, label: receipt, by: meta.by, at: now, inverse };
  rememberChange(entry);
  return { ok: true, entry, receipt, applied, rejected, changedTileIds, touchedTileIds };
};

/** Undo one change (the latest by default). Later changes stay. Undoing leaves no entry of its own. */
export const undoChange = (boardId: string, entryId?: string): CommitResult => {
  const empty = { receipt: '', applied: [], rejected: [], changedTileIds: [], touchedTileIds: [] };
  const entry = entryId ? boardHistory(boardId).find((e) => e.id === entryId) : boardHistory(boardId)[0];
  const before = entry && getDashboard(boardId);
  if (!entry || !before) return { ok: false, reason: 'missing', ...empty };
  const { board, applied, rejected, changedTileIds, touchedTileIds } = applyOps(before, entry.inverse, { now: new Date().toISOString(), newId: newBoardId, restoring: true });
  if (!applied.length) return { ok: false, reason: rejected.some((r) => r.reason === 'locked') ? 'locked' : 'nothing', ...empty, rejected };
  if (!saveBoard(board)) return { ok: false, reason: 'storage', ...empty, rejected };
  forgetChange(entry.id);
  return { ok: true, receipt: `Undid: ${entry.label}`, applied, rejected, changedTileIds, touchedTileIds };
};
