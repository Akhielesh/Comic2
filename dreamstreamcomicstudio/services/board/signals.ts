// What happens on a board, kept on this device: when it was opened, which tiles are used, what a number was last time,
// which suggestions were turned down. It feeds the brief and the suggestions and goes nowhere else. Only numbers are kept
// from tiles, and none from mail or the calendar. Each account has its own record, also of a board everybody here can see.
import { tileIdentityOf } from '../../shared/board/ops';
import { ownerTag } from './owner';
import type { Board, BoardTile, TileSummaries, TileSummary } from '../../shared/board/types';

export interface TileSignals {
  /** What the tile showed when these were recorded; a retargeted tile starts again. */
  identity: string;
  firstSeenAt: string;
  opens: string[];
  refreshes: string[];
  resizes: number;
  failures: { at: string; visit: string }[];
  /** The last open, refresh or resize. */
  lastTouchAt?: string;
  lastOpenAt?: string;
  /** Written when the number changed; `seen` is the last time it was still that. */
  values: { at: string; v: number; seen?: string }[];
  layout?: string;
}

export interface BoardSignals {
  /** When each visit began, oldest first. A visit ends after 30 quiet minutes. */
  visits: string[];
  lastSeenAt?: string;
  tiles: Record<string, TileSignals>;
  removed: { identity: string; at: string }[];
  /** By rule and subject: how often it was turned down, and until when it stays away (null = until brought back). */
  dismissed: Record<string, { n: number; until: string | null }>;
  accepted: Record<string, number>;
  /** When each open suggestion that can wait was first shown. */
  shown: Record<string, string>;
  /** The visit in which the board last tidied itself. */
  tidiedVisit?: string;
}

const STORAGE = 'ds.board.signals.v1';
export const SIGNALS_CHANGED = 'dreamstream:board-signals-changed';

export const VISIT_GAP_MS = 30 * 60_000;
const FAILURE_GAP_MS = 60_000;
const MAX = { visits: 30, opens: 20, refreshes: 10, failures: 6, values: 24, removed: 20, boards: 60 } as const;
/** Connected accounts: nothing they show is kept, not even a count. */
const NOTHING_KEPT = new Set(['email_inbox', 'email_compose', 'important_mail', 'calendar_agenda']);

const blank = (): BoardSignals => ({ visits: [], tiles: {}, removed: [], dismissed: {}, accepted: {}, shown: {} });

const readAll = (): Record<string, BoardSignals> => {
  if (typeof window === 'undefined') return {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, BoardSignals>) : {};
  } catch {
    return {};
  }
};

const writeAll = (all: Record<string, BoardSignals>) => {
  if (typeof window === 'undefined') return;
  const ids = Object.keys(all);
  if (ids.length > MAX.boards) {
    ids.sort((a, b) => (all[a].lastSeenAt ?? '').localeCompare(all[b].lastSeenAt ?? ''));
    for (const id of ids.slice(0, ids.length - MAX.boards)) delete all[id];
  }
  try {
    window.localStorage.setItem(STORAGE, JSON.stringify(all));
  } catch {
    /* no room: the board works the same, it only remembers less */
  }
};

const said = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SIGNALS_CHANGED));
};

const recordOf = (boardId: string): string => `${boardId}|${ownerTag()}`;

export const signalsFor = (boardId: string): BoardSignals => ({ ...blank(), ...(readAll()[recordOf(boardId)] ?? {}) });

const change = (boardId: string, edit: (s: BoardSignals) => boolean | void): BoardSignals => {
  const all = readAll();
  const id = recordOf(boardId);
  const s: BoardSignals = { ...blank(), ...(all[id] ?? {}) };
  if (edit(s) === false) return s;
  all[id] = s;
  writeAll(all);
  return s;
};

const keep = <T>(list: T[], item: T, max: number): T[] => [...list, item].slice(-max);
const layoutOf = (t: BoardTile) => [t.size ?? '', t.colSpan ?? '', t.heightPx ?? ''].join('/');
const freshTile = (t: BoardTile, at: string): TileSignals => ({ identity: tileIdentityOf(t), firstSeenAt: at, opens: [], refreshes: [], resizes: 0, failures: [], values: [], layout: layoutOf(t) });

const currentVisit = (s: BoardSignals, at: string) => s.visits[s.visits.length - 1] ?? at;

/** Bring the record in line with the tiles on the board: new tiles start, resized ones are noted, gone ones are remembered as removed. */
const follow = (s: BoardSignals, board: Pick<Board, 'tiles'>, at: string) => {
  const here = new Set(board.tiles.map((t) => t.id));
  for (const [id, t] of Object.entries(s.tiles)) {
    if (here.has(id)) continue;
    s.removed = keep(s.removed.filter((r) => r.identity !== t.identity), { identity: t.identity, at }, MAX.removed);
    delete s.tiles[id];
  }
  for (const t of board.tiles) {
    const known = s.tiles[t.id];
    const identity = tileIdentityOf(t);
    if (!known || known.identity !== identity) {
      s.tiles[t.id] = freshTile(t, at);
      s.removed = s.removed.filter((r) => r.identity !== identity);
      continue;
    }
    const layout = layoutOf(t);
    if (known.layout !== undefined && known.layout !== layout) {
      known.resizes += 1;
      known.lastTouchAt = at;
    }
    known.layout = layout;
  }
};

/** The board is on screen. Starts a visit when the last one ended. */
export const recordVisit = (board: Pick<Board, 'id' | 'tiles'>, now = new Date()): BoardSignals =>
  change(board.id, (s) => {
    const at = now.toISOString();
    if (!s.lastSeenAt || now.getTime() - Date.parse(s.lastSeenAt) > VISIT_GAP_MS || !s.visits.length) s.visits = keep(s.visits, at, MAX.visits);
    s.lastSeenAt = at;
    follow(s, board, at);
  });

const noteValue = (t: TileSignals, v: number, at: string): boolean => {
  const last = t.values[t.values.length - 1];
  if (last && last.v === v) {
    // Once a visit is enough to say "still that".
    if (Date.parse(at) - Date.parse(last.seen ?? last.at) < VISIT_GAP_MS) return false;
    last.seen = at;
    return true;
  }
  t.values = keep(t.values, { at, v }, MAX.values);
  return true;
};

const noteFailure = (s: BoardSignals, t: TileSignals, at: string): boolean => {
  const last = t.failures[t.failures.length - 1];
  if (last && Date.parse(at) - Date.parse(last.at) < FAILURE_GAP_MS) return false;
  t.failures = keep(t.failures, { at, visit: currentVisit(s, at) }, MAX.failures);
  return true;
};

/** What the tiles say now: keeps the numbers that changed, and counts reads that failed in a row. */
export const recordSummaries = (board: Pick<Board, 'id' | 'tiles'>, summaries: TileSummaries, now = new Date()): BoardSignals =>
  change(board.id, (s) => {
    const at = now.toISOString();
    let changed = false;
    for (const tile of board.tiles) {
      const said: TileSummary | undefined = summaries[tile.id];
      if (!said) continue;
      const t = (s.tiles[tile.id] ??= freshTile(tile, at));
      if (said.state === 'error') changed = noteFailure(s, t, at) || changed;
      if (said.state !== 'ok') continue;
      if (t.failures.length) {
        t.failures = [];
        changed = true;
      }
      if (typeof said.value === 'number' && !NOTHING_KEPT.has(tile.tool)) changed = noteValue(t, said.value, at) || changed;
    }
    return changed;
  });

const touch = (boardId: string, tileId: string, now: Date, edit: (t: TileSignals, at: string, s: BoardSignals) => boolean | void) =>
  change(boardId, (s) => {
    const t = s.tiles[tileId];
    if (!t) return false;
    const at = now.toISOString();
    if (edit(t, at, s) === false) return false;
    s.lastSeenAt = at;
    return undefined;
  });

/** The person opened, tapped into or jumped to a tile. */
export const recordOpen = (boardId: string, tileId: string, now = new Date()) =>
  touch(boardId, tileId, now, (t, at) => {
    t.opens = keep(t.opens, at, MAX.opens);
    t.lastOpenAt = t.lastTouchAt = at;
  });

/** The person asked a tile to read again. Automatic reads do not count. */
export const recordRefresh = (boardId: string, tileId: string, now = new Date()) =>
  touch(boardId, tileId, now, (t, at) => {
    t.refreshes = keep(t.refreshes, at, MAX.refreshes);
    t.lastTouchAt = at;
  });

export const recordFailure = (boardId: string, tileId: string, now = new Date()) => touch(boardId, tileId, now, (t, at, s) => noteFailure(s, t, at));

/** The number a tile showed when the person was last here, before this visit. */
export const valueAtLastVisit = (s: BoardSignals, tileId: string): { v: number; at: string } | null => {
  const start = s.visits[s.visits.length - 1];
  const before = s.visits.length > 1 ? s.tiles[tileId]?.values.filter((x) => x.at < start) : undefined;
  const last = before?.[before.length - 1];
  return last ? { v: last.v, at: last.seen && last.seen < start ? last.seen : last.at } : null;
};

export const lastVisitAt = (s: BoardSignals): string | null => (s.visits.length > 1 ? s.visits[s.visits.length - 2] : null);

// ---------------------------------------------------------------- learning ------

const DAY = 86_400_000;

/** Not now: away for 14 days, the second time 60, the third until the person brings it back. */
export const dismissSuggestion = (boardId: string, key: string, now = new Date()): BoardSignals => {
  const s = change(boardId, (x) => {
    const n = (x.dismissed[key]?.n ?? 0) + 1;
    x.dismissed = { ...x.dismissed, [key]: { n, until: n >= 3 ? null : new Date(now.getTime() + (n === 1 ? 14 : 60) * DAY).toISOString() } };
  });
  said();
  return s;
};

export const isDismissed = (s: BoardSignals, key: string, now: Date): boolean => {
  const d = s.dismissed[key];
  return !!d && (d.until === null || Date.parse(d.until) > now.getTime());
};

export const acceptSuggestion = (boardId: string, rule: string, key: string): BoardSignals => {
  const s = change(boardId, (x) => {
    x.accepted = { ...x.accepted, [rule]: (x.accepted[rule] ?? 0) + 1 };
    // Taking one makes room for the next in the same visit.
    const { [key]: _taken, ...rest } = x.shown;
    x.shown = rest;
  });
  said();
  return s;
};

/** How many suggestions this person has turned away on this board and could bring back. */
export const hiddenSuggestions = (s: BoardSignals, now = new Date()): number => Object.keys(s.dismissed).filter((k) => isDismissed(s, k, now)).length;

export const bringBackSuggestions = (boardId: string): void => {
  change(boardId, (s) => {
    s.dismissed = {};
    s.shown = {};
  });
  said();
};

export const recordShown = (boardId: string, keys: string[], now = new Date()): BoardSignals =>
  change(boardId, (s) => {
    const fresh = keys.filter((k) => !s.shown[k]);
    if (!fresh.length) return false;
    const at = now.toISOString();
    s.shown = Object.fromEntries([...Object.entries(s.shown), ...fresh.map((k) => [k, at] as const)].slice(-40));
    return undefined;
  });

/** True once per visit: the board may tidy itself. */
export const claimTidy = (boardId: string): boolean => {
  let mine = false;
  change(boardId, (s) => {
    const visit = s.visits[s.visits.length - 1];
    if (!visit || s.tidiedVisit === visit) return false;
    s.tidiedVisit = visit;
    mine = true;
    return undefined;
  });
  return mine;
};

/** Stop remembering anything about a board. */
export const forgetSignals = (boardId: string): void => {
  const all = readAll();
  const gone = Object.keys(all).filter((id) => id.startsWith(`${boardId}|`));
  if (!gone.length) return;
  for (const id of gone) delete all[id];
  writeAll(all);
};
