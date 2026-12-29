// What was changed on each board while this tab is open, and how to take it back.
import type { BoardOp, By } from '../../shared/board/types';
import type { WrittenRows } from './datasets';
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

/** Kept for this account, whoever writes it down. */
export const rememberChange = (entry: Omit<HistoryEntry, 'owner'>): void => {
  const all = readHistory();
  const own = all.filter((e) => e.boardId === entry.boardId);
  const drop = new Set(own.slice(0, Math.max(0, own.length - PER_BOARD + 1)).map((e) => e.id));
  writeHistory([...all.filter((e) => !drop.has(e.id)), { ...entry, owner: ownerTag() }]);
};

export const forgetChange = (entryId: string): void => writeHistory(readHistory().filter((e) => e.id !== entryId));
