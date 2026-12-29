// A change to a board that was asked for in chat. The server names tiles the way the person did; here they are
// found on the board, changed through the same engine as every other change, and remembered by the request's
// id, so scrolling back to the message or opening the chat again never repeats it.
import type { Board, BoardOp, BoardTile } from '../../shared/board/types';
import type { BoardChange, BoardUpdate, DroppedChange } from '../../shared/board/plan';
import { applyOps } from '../../shared/board/ops';
import type { ChatArtifactState } from '../chatStorage';
import { getDashboard, listDashboards, newBoardId } from '../customDashboards';
import { boardHistory, commitOps, undoChange } from './commit';
import { plain, resolveTiles, tileName } from './resolveTiles';
import { retarget } from './retarget';
import { changeTile } from './tileSpecs';

export type ChatUpdateState =
  | { status: 'applied' | 'undone'; boardId: string; receipt: string; entryId?: string; skipped: DroppedChange[] }
  /** Nothing changed, and why. `retry` when trying again could work. */
  | { status: 'none'; boardId?: string; message: string; retry?: boolean }
  /** The board could not be told from the words. */
  | { status: 'which'; message: string; boards: { id: string; name: string }[] };

const STORE = 'ds.board.chatUpdates.v1';
const KEEP = 100;
const ACTIVE_BOARD = 'ds.dashboards.active.v1';

const readAll = (): Record<string, ChatUpdateState> => {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORE) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, ChatUpdateState>) : {};
  } catch {
    return {};
  }
};

const record = (id: string, state: ChatUpdateState): ChatUpdateState => {
  try {
    const all = { ...readAll(), [id]: state };
    window.localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-KEEP))));
  } catch {
    /* no room to remember it: the change itself already reported whether it was saved */
  }
  return state;
};

/** What became of an update on this device, or null when it has not run here. */
export const chatUpdateState = (id: string): ChatUpdateState | null => readAll()[id] ?? null;

type Kept = NonNullable<NonNullable<ChatArtifactState['result']>['board']>;

/** What the chat keeps of an outcome. Null while there is none yet: a board still to be picked, a change to try again. */
export const keptOf = (s: ChatUpdateState): Kept | null => {
  if (s.status === 'which' || (s.status === 'none' && s.retry)) return null;
  if (s.status === 'none') return { status: 'none', ...(s.boardId ? { boardId: s.boardId } : {}), message: s.message };
  return { status: s.status, boardId: s.boardId, receipt: s.receipt, ...(s.skipped.length ? { skipped: s.skipped } : {}) };
};

/** The outcome a chat carries from the device where the change was made. */
export const stateFromKept = (k: Kept | undefined): ChatUpdateState | null => {
  if (!k) return null;
  if (k.status === 'none') return { status: 'none', boardId: k.boardId, message: k.message ?? 'Nothing changed.' };
  return { status: k.status, boardId: k.boardId ?? '', receipt: k.receipt ?? 'Changed the board', skipped: k.skipped ?? [] };
};

const wordsFor = (c: BoardChange): string => {
  switch (c.do) {
    case 'add':
      return `Add ${tileName(c.tile)}`;
    case 'remove':
      return `Remove ${c.tile}`;
    case 'change':
      return `Change ${c.tile} to ${c.to}`;
    case 'replace':
      return `Replace ${c.tile} with ${tileName(c.with)}`;
    case 'size':
      return `Resize ${c.tile}`;
    case 'move':
      return `Move ${c.tile} to the ${c.at === 'first' ? 'top' : 'end'}`;
    case 'board':
      return [c.name && `Rename the board to ${c.name}`, c.about && `Make the board about ${c.about}`].filter(Boolean).join('. ') || 'Change the board\u2019s icon';
  }
};

/** What was asked for, before any of it is done. */
export const describeUpdate = (update: BoardUpdate): string => `${update.changes.map(wordsFor).join('. ')}.`;

const boardFor = (name: string | undefined): Board | { which: string; boards: Board[] } => {
  const boards = listDashboards();
  if (name) {
    const k = plain(name).replace(/^(?:the|my) /, '').replace(/ (?:board|dashboard)$/, '');
    const exact = boards.filter((b) => plain(b.name) === k || (b.key ?? '').replace(/-/g, ' ') === k);
    const near = exact.length ? exact : boards.filter((b) => plain(b.name).includes(k));
    if (near.length === 1) return near[0];
    return { which: near.length ? `Which board did you mean by “${name}”?` : `There is no board called “${name}” on this device.`, boards: near.length ? near : boards };
  }
  let open: string | null = null;
  try {
    open = window.localStorage.getItem(ACTIVE_BOARD);
  } catch {
    /* storage is off: fall through to the only board, or ask */
  }
  const active = boards.find((b) => b.id === open) ?? (boards.length === 1 ? boards[0] : undefined);
  return active ?? { which: boards.length ? 'Which board should this change?' : 'There is no board on this device to change yet.', boards };
};

/** Asked for in so many words, so the tile is the person's: a later rebuild of the board by the AI leaves it alone. */
const asTheirs = (op: BoardOp): BoardOp => (op.op === 'add' ? { ...op, tile: { ...op.tile, by: 'you' } } : op.op === 'update' ? { ...op, by: 'you' } : op);

const opsFor = (c: BoardChange, board: Board): { ops: BoardOp[] } | DroppedChange => {
  if (c.do === 'add') return { ops: [{ op: 'add', tile: { ...c.tile, id: newBoardId('tile') }, ...(c.at === 'first' ? { index: 0 } : {}) }] };
  if (c.do === 'board') {
    const about = c.about ? retarget(board, c.about) : [];
    if (!about) return { label: c.about!, reason: 'I could not tell which tiles that changes' };
    const named: BoardOp[] = c.name || c.icon ? [{ op: 'board', ...(c.name ? { name: c.name } : {}), ...(c.icon ? { icon: c.icon } : {}) }] : [];
    return { ops: [...about, ...named] };
  }
  const found = resolveTiles(c.tile, board);
  if (found.confidence === 'none') return { label: c.tile, reason: 'not on this board' };
  if (found.confidence === 'several') return { label: c.tile, reason: 'more than one tile matches' };
  const tiles = found.tileIds.map((id) => board.tiles.find((t) => t.id === id)).filter((t): t is BoardTile => !!t);
  switch (c.do) {
    case 'remove':
      return { ops: tiles.map((t) => ({ op: 'remove', tileId: t.id })) };
    case 'size':
      return { ops: tiles.map((t) => ({ op: 'size', tileId: t.id, size: c.size, density: c.size === 's' || c.size === 'm' ? 'compact' : 'detailed' })) };
    case 'move':
      return { ops: (c.at === 'first' ? [...tiles].reverse() : tiles).map((t) => ({ op: 'move', tileId: t.id, toIndex: c.at === 'first' ? 0 : board.tiles.length - 1 })) };
    case 'change': {
      const op = tiles.length === 1 ? changeTile(tiles[0], c.to) : null;
      return op ? { ops: [op] } : { label: tiles.length === 1 ? tileName(tiles[0]) : c.tile, reason: tiles.length === 1 ? `cannot show “${c.to}”` : 'more than one tile matches' };
    }
    case 'replace': {
      if (tiles.length !== 1) return { label: c.tile, reason: 'more than one tile matches' };
      const [t] = tiles;
      return { ops: [{ op: 'remove', tileId: t.id }, { op: 'add', tile: { ...c.with, id: newBoardId('tile') }, index: board.tiles.indexOf(t), ...(t.sectionId ? { sectionId: t.sectionId } : {}) }] };
    }
  }
};

/** Run an update once. `boardId` settles which board, when that had to be asked. */
export const applyChatUpdate = (update: BoardUpdate, boardId?: string): ChatUpdateState => {
  const before = chatUpdateState(update.id);
  if (before && (before.status === 'applied' || before.status === 'undone')) return before;
  const target = boardId ? getDashboard(boardId) : boardFor(update.board);
  if (!target) return { status: 'none', message: 'That board is no longer here.' };
  if ('which' in target) return { status: 'which', message: target.which, boards: target.boards.slice(0, 6).map(({ id, name }) => ({ id, name })) };
  if (target.locked) return { status: 'none', boardId: target.id, message: `${target.name} is locked, so nothing changed. Unlock it, then try again.`, retry: true };

  let state = target;
  const ops: BoardOp[] = [];
  const skipped: DroppedChange[] = [];
  for (const change of update.changes) {
    const made = opsFor(change, state);
    if (!('ops' in made)) {
      skipped.push(made);
      continue;
    }
    const asked = made.ops.map(asTheirs);
    ops.push(...asked);
    state = applyOps(state, asked, { now: new Date().toISOString(), newId: newBoardId }).board;
  }
  const why = () => (skipped.length ? ` ${skipped.map((s) => `${s.label}: ${s.reason}`).join('. ')}.` : '');
  if (!ops.length) return record(update.id, { status: 'none', boardId: target.id, message: `Nothing changed on ${target.name}.${why()}` });
  const res = commitOps(target.id, ops, { by: 'ai' });
  if (res.ok) return record(update.id, { status: 'applied', boardId: target.id, receipt: res.receipt, ...(res.entry ? { entryId: res.entry.id } : {}), skipped });
  if (res.reason === 'storage') return { status: 'none', boardId: target.id, message: 'Not saved: this browser’s storage is full. Nothing changed.', retry: true };
  return record(update.id, { status: 'none', boardId: target.id, message: `${target.name} already looks like that.${why()}` });
};

/** Undo is kept for as long as this tab is open. */
export const canUndoChatUpdate = (s: ChatUpdateState | null): boolean => s?.status === 'applied' && !!s.entryId && boardHistory(s.boardId).some((e) => e.id === s.entryId);

export const undoChatUpdate = (id: string): ChatUpdateState | null => {
  const s = chatUpdateState(id);
  if (!s || s.status !== 'applied' || !undoChange(s.boardId, s.entryId).ok) return s;
  return record(id, { ...s, status: 'undone' });
};
