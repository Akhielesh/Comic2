// Custom Dashboards — localStorage-backed store for user-built live dashboards.
//
// A dashboard is a named collection of widget tiles. Each tile pins ONE
// whitelisted live-data tool call (REFRESHABLE_TOOLS in apiTypes.ts); the view
// re-executes it via services/chatApi.refreshArtifact() and renders the result
// with the same artifact cards the chat uses. Saved in this browser first;
// services/board/sync.ts keeps the signed-in account's copy in step. Every board
// belongs to an account (services/board/owner.ts): another account's stay stored
// here but are never listed.

import {
  PURPOSE_KINDS,
  isBy,
  isTileSize,
  type Board,
  type BoardPurpose,
  type BoardSection,
  type BoardTile
} from '../shared/board/types';
import { BOARD_LIMITS } from '../shared/board/types';
import { tileIdentityOf } from '../shared/board/ops';
import { BOARD_OWNER_CHANGED, boardOwner, canSee, ownerTag, rowOwner } from './board/owner';
import { forgetSignals } from './board/signals';
import { registerSpaceStore, type SpaceDoc, type SpaceStore } from './board/spaceStore';

/** One tile. The full shape (sizes, sections, datasets, who added it) lives in shared/board/types.ts. */
export type DashboardTile = BoardTile;

/** Tile tool id for a frozen chat card (no live-data fetch — renders `snapshot`). */
export const PINNED_TILE = 'pinned_artifact';

/** One board. Change it through services/board/commit.ts so the change has a receipt and an Undo. */
export type CustomDashboard = Board;

/** A starter dashboard offered by the empty state's "Start from template". */
export interface DashboardTemplate {
  id: string;
  name: string;
  icon: string;
  description: string;
  tiles: Array<Omit<DashboardTile, 'id'>>;
}

const STORAGE = 'ds.dashboards.v1';
export const DASHBOARDS_CHANGED = 'dreamstream:dashboards-changed';

const str = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined);

const isDensity = (v: unknown): v is DashboardTile['density'] => v === 'compact' || v === 'detailed';
const isColSpan = (v: unknown): v is NonNullable<DashboardTile['colSpan']> => v === 1 || v === 2 || v === 3;

const sanitizeTile = (t: unknown): DashboardTile | null => {
  if (!t || typeof t !== 'object') return null;
  const tile = t as Partial<DashboardTile>;
  if (typeof tile.id !== 'string' || !tile.id || typeof tile.tool !== 'string' || !tile.tool) return null;
  return {
    id: tile.id,
    tool: tile.tool,
    args: tile.args && typeof tile.args === 'object' && !Array.isArray(tile.args) ? (tile.args as Record<string, unknown>) : {},
    ...(typeof tile.label === 'string' && tile.label ? { label: tile.label } : {}),
    density: isDensity(tile.density) ? tile.density : 'detailed',
    ...(typeof tile.heightPx === 'number' && tile.heightPx > 0 ? { heightPx: Math.round(tile.heightPx) } : {}),
    ...(isColSpan(tile.colSpan) ? { colSpan: tile.colSpan } : {}),
    ...(isTileSize(tile.size) ? { size: tile.size } : {}),
    ...(str(tile.datasetId) ? { datasetId: tile.datasetId } : {}),
    ...(str(tile.view) ? { view: tile.view } : {}),
    ...(str(tile.why) ? { why: str(tile.why) } : {}),
    ...(str(tile.sectionId) ? { sectionId: tile.sectionId } : {}),
    ...(isBy(tile.by) ? { by: tile.by } : {}),
    ...(str(tile.addedAt) ? { addedAt: tile.addedAt } : {}),
    ...(tile.snapshot && typeof tile.snapshot === 'object' && typeof (tile.snapshot as { type?: unknown }).type === 'string'
      ? { snapshot: { type: (tile.snapshot as { type: string }).type, data: (tile.snapshot as { data?: unknown }).data } }
      : {})
  };
};

const sanitizePurpose = (p: unknown): BoardPurpose | undefined => {
  if (!p || typeof p !== 'object') return undefined;
  const v = p as Partial<BoardPurpose>;
  if (!v.kind || !PURPOSE_KINDS.includes(v.kind)) return undefined;
  return {
    kind: v.kind,
    ...(str(v.subject) ? { subject: str(v.subject) } : {}),
    ...(str(v.start, 10) ? { start: str(v.start, 10) } : {}),
    ...(str(v.end, 10) ? { end: str(v.end, 10) } : {}),
    source: isBy(v.source) || v.source === 'inferred' ? v.source : 'inferred'
  };
};

const sanitizeSections = (list: unknown): BoardSection[] | undefined => {
  if (!Array.isArray(list)) return undefined;
  const out = list
    .filter((s): s is BoardSection => !!s && typeof s === 'object' && !!str((s as BoardSection).id) && !!str((s as BoardSection).title))
    .map((s) => ({ id: s.id, title: s.title.slice(0, 60), ...(s.collapsed === true ? { collapsed: true } : {}) }));
  return out.length ? out : undefined;
};

/** A board from storage or another device, with anything malformed dropped. */
export const sanitizeDashboard = (d: unknown): CustomDashboard | null => {
  if (!d || typeof d !== 'object') return null;
  const dash = d as Partial<CustomDashboard>;
  if (typeof dash.id !== 'string' || !dash.id || typeof dash.name !== 'string' || !dash.name) return null;
  return {
    id: dash.id,
    name: dash.name,
    ...(typeof dash.icon === 'string' && dash.icon ? { icon: dash.icon } : {}),
    tiles: Array.isArray(dash.tiles) ? dash.tiles.map(sanitizeTile).filter((t): t is DashboardTile => t !== null) : [],
    createdAt: typeof dash.createdAt === 'string' && dash.createdAt ? dash.createdAt : new Date().toISOString(),
    ...(dash.locked === true ? { locked: true } : {}),
    ...(typeof dash.key === 'string' && dash.key ? { key: dash.key.slice(0, 80) } : {}),
    ...(typeof dash.reason === 'string' && dash.reason ? { reason: dash.reason.slice(0, 200) } : {}),
    ...(typeof dash.updatedAt === 'string' && dash.updatedAt ? { updatedAt: dash.updatedAt } : {}),
    ...(sanitizePurpose(dash.purpose) ? { purpose: sanitizePurpose(dash.purpose) } : {}),
    ...(sanitizeSections(dash.sections) ? { sections: sanitizeSections(dash.sections) } : {}),
    ...(dash.tidy === 'off' || dash.tidy === 'suggest' || dash.tidy === 'auto' ? { tidy: dash.tidy } : {}),
    ...(typeof dash.rev === 'number' && Number.isFinite(dash.rev) ? { rev: dash.rev } : {}),
    ...(str(dash.editedAt) ? { editedAt: dash.editedAt } : {}),
    ...(str(dash.ownerUserId) ? { ownerUserId: dash.ownerUserId } : {})
  };
};

/** Every board stored here, whoever it belongs to. */
const readAll = (): CustomDashboard[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeDashboard).filter((d): d is CustomDashboard => d !== null);
  } catch {
    return [];
  }
};

const read = (): CustomDashboard[] => readAll().filter((d) => canSee(d.ownerUserId));

/** False when the browser refused the save (storage full or blocked), so the caller can say so. */
const store = (list: CustomDashboard[]): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(STORAGE, JSON.stringify(list));
  } catch {
    return false;
  }
  return true;
};

const announceChange = (ids: string[]) => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(DASHBOARDS_CHANGED, { detail: { ids } }));
};
if (typeof window !== 'undefined') window.addEventListener(BOARD_OWNER_CHANGED, () => announceChange([]));

const content = (d: CustomDashboard): string => JSON.stringify({ ...d, rev: 0, editedAt: '' });

/**
 * Save this account's boards. A board that changed counts one revision (unless the change already counted itself), a new one
 * gets its owner, and boards of other accounts are carried over untouched.
 */
const write = (list: CustomDashboard[]): boolean => {
  const before = readAll();
  const known = new Map(before.map((d) => [d.id, d]));
  const now = new Date().toISOString();
  const changed: string[] = [];
  const mine = list.map((d): CustomDashboard => {
    const was = known.get(d.id);
    if (was && content(was) === content(d) && was.rev === d.rev) return d;
    changed.push(d.id);
    if (!was) return { ...d, rev: d.rev ?? 1, editedAt: d.editedAt ?? now, ownerUserId: d.ownerUserId ?? ownerTag() };
    return (d.rev ?? 0) > (was.rev ?? 0) ? d : { ...d, rev: (was.rev ?? 0) + 1, editedAt: now };
  });
  const here = new Set(list.map((d) => d.id));
  const gone = before.filter((d) => canSee(d.ownerUserId) && !here.has(d.id));
  if (!store([...mine, ...before.filter((d) => !canSee(d.ownerUserId) && !here.has(d.id))])) return false;
  if (gone.length) {
    remember(gone.map((d) => ({ id: d.id, owner: rowOwner(d.ownerUserId) ?? '', rev: (d.rev ?? 0) + 1, at: now })));
    for (const d of gone) forgetSignals(d.id);
  }
  const back = mine.filter((d) => changed.includes(d.id)).map((d) => d.id);
  if (back.length) forget(back);
  announceChange([...changed, ...gone.map((d) => d.id)]);
  return true;
};

// Boards that were removed here, so the account's other devices remove them too instead of bringing them back.
interface GoneBoard {
  id: string;
  owner: string;
  rev: number;
  at: string;
}
const GONE = 'ds.dashboards.gone.v1';
const MAX_GONE = 200;

const readGone = (): GoneBoard[] => {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(GONE) || '[]');
    return Array.isArray(parsed) ? (parsed as GoneBoard[]).filter((g) => g && typeof g.id === 'string' && typeof g.owner === 'string') : [];
  } catch {
    return [];
  }
};
const writeGone = (list: GoneBoard[]) => {
  try {
    window.localStorage.setItem(GONE, JSON.stringify(list.slice(-MAX_GONE)));
  } catch {
    /* no room: the board is gone here; another device may keep its copy */
  }
};
const remember = (list: GoneBoard[]) => {
  const owned = list.filter((g) => g.owner);
  if (owned.length) writeGone([...readGone().filter((g) => !owned.some((o) => o.id === g.id)), ...owned]);
};
const forget = (ids: string[]) => {
  const all = readGone();
  if (all.some((g) => ids.includes(g.id))) writeGone(all.filter((g) => !ids.includes(g.id)));
};

const uuid = (prefix: string) =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const newBoardId = uuid;

/** A tile as saved: every known field kept, an id when it had none. */
const newTile = (t: Omit<DashboardTile, 'id'> & { id?: string }): DashboardTile | null => sanitizeTile({ ...t, args: { ...t.args }, id: t.id || uuid('tile') });

// ------------------------------------------------------------------ CRUD ------

export const listDashboards = (): CustomDashboard[] => read();

export const getDashboard = (id: string): CustomDashboard | undefined => read().find((d) => d.id === id);

/** Replace one saved board whole. Only services/board/commit.ts and sync should call this. */
export const saveBoard = (board: CustomDashboard): boolean => {
  const list = read();
  return write(list.some((d) => d.id === board.id) ? list.map((d) => (d.id === board.id ? board : d)) : [...list, board]);
};

export const createDashboard = (
  name: string,
  icon?: string,
  tiles?: Array<Omit<DashboardTile, 'id'> & { id?: string }>,
  more?: Pick<CustomDashboard, 'purpose' | 'sections' | 'reason'>
): CustomDashboard => {
  const dash: CustomDashboard = {
    id: uuid('dash'),
    name: name.trim() || 'My dashboard',
    ...(icon && icon.trim() ? { icon: icon.trim() } : {}),
    tiles: (tiles ?? []).map(newTile).filter((t): t is DashboardTile => t !== null),
    createdAt: new Date().toISOString(),
    ...(more?.purpose ? { purpose: more.purpose } : {}),
    ...(more?.sections?.length ? { sections: more.sections } : {}),
    ...(more?.reason ? { reason: more.reason.slice(0, 200) } : {})
  };
  write([...read(), dash]);
  return dash;
};

export const updateDashboard = (id: string, patch: { name?: string; icon?: string; locked?: boolean; reason?: string }) => {
  write(
    read().map((d) => {
      if (d.id !== id) return d;
      const next: CustomDashboard = { ...d };
      if (typeof patch.name === 'string') next.name = patch.name.trim() || next.name;
      if (patch.icon !== undefined) next.icon = patch.icon.trim() || undefined;
      if (typeof patch.locked === 'boolean') next.locked = patch.locked || undefined;
      if (patch.reason !== undefined) next.reason = patch.reason.trim().slice(0, 200) || undefined;
      return next;
    })
  );
};

export const removeDashboard = (id: string) => write(read().filter((d) => d.id !== id));

// ------------------------------------------------------------------ tiles -----

export const addTile = (dashId: string, tile: Omit<DashboardTile, 'id'> & { id?: string }): DashboardTile => {
  const entry = newTile(tile) ?? { id: uuid('tile'), tool: tile.tool, args: { ...tile.args }, density: 'detailed' as const };
  write(read().map((d) => (d.id === dashId ? { ...d, tiles: [...d.tiles, entry] } : d)));
  return entry;
};

export const updateTile = (
  dashId: string,
  tileId: string,
  patch: Partial<Omit<DashboardTile, 'id'>>
) => {
  write(
    read().map((d) => {
      if (d.id !== dashId) return d;
      return {
        ...d,
        tiles: d.tiles.map((t) => {
          if (t.id !== tileId) return t;
          const next: DashboardTile = { ...t };
          if (typeof patch.tool === 'string' && patch.tool) next.tool = patch.tool;
          if (patch.args && typeof patch.args === 'object') next.args = { ...patch.args };
          if (patch.label !== undefined) next.label = patch.label || undefined;
          if (isDensity(patch.density)) next.density = patch.density;
          if ('heightPx' in patch) next.heightPx = typeof patch.heightPx === 'number' && patch.heightPx > 0 ? Math.round(patch.heightPx) : undefined;
          if ('colSpan' in patch) next.colSpan = isColSpan(patch.colSpan) ? patch.colSpan : undefined;
          return next;
        })
      };
    })
  );
};

export const removeTile = (dashId: string, tileId: string) => {
  write(read().map((d) => (d.id === dashId ? { ...d, tiles: d.tiles.filter((t) => t.id !== tileId) } : d)));
};

/** Move a tile to an exact position (drag-drop reorder). */
export const reorderTile = (dashId: string, tileId: string, toIndex: number) => {
  write(
    read().map((d) => {
      if (d.id !== dashId) return d;
      const from = d.tiles.findIndex((t) => t.id === tileId);
      const to = Math.max(0, Math.min(d.tiles.length - 1, toIndex));
      if (from < 0 || from === to) return d;
      const tiles = [...d.tiles];
      const [moved] = tiles.splice(from, 1);
      tiles.splice(to, 0, moved);
      return { ...d, tiles };
    })
  );
};

/** Swap a tile with its neighbor (dir: -1 = up/earlier, 1 = down/later). */
export const moveTile = (dashId: string, tileId: string, dir: -1 | 1) => {
  write(
    read().map((d) => {
      if (d.id !== dashId) return d;
      const idx = d.tiles.findIndex((t) => t.id === tileId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= d.tiles.length) return d;
      const tiles = [...d.tiles];
      const [moved] = tiles.splice(idx, 1);
      tiles.splice(target, 0, moved);
      return { ...d, tiles };
    })
  );
};

// ------------------------------------------------------- AI live boards ------
// A chat turn (pin_live_board, plan_trip) can hand the app a LIVE board: tiles that are each one
// refreshable call. The board is saved on arrival, keyed so the same board is updated, never
// duplicated — and the AI never re-creates a board the user deleted on this device.

export interface LiveBoardInput {
  key: string;
  name: string;
  icon?: string;
  reason?: string;
  tiles: Array<Omit<DashboardTile, 'id'>>;
}

// Per board key, the revisions (content signatures) this device has already applied. A card that
// re-renders an artifact it has seen (reopening an old chat) is a REPLAY and changes nothing — so a
// board the user removed stays removed, and an older revision never overwrites a newer one. An
// unseen signature is a NEW revision the user just asked for (a re-pin with another symbol, a
// re-planned trip): it is applied.
const AUTO_SAVED = 'ds.dashboards.autoSaved.v2';
const MAX_REVISIONS_PER_KEY = 20;

const readAutoSaved = (): Record<string, string[]> => {
  if (typeof window === 'undefined') return {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(AUTO_SAVED) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === 'string');
    }
    return out;
  } catch {
    return {};
  }
};

/** A stable signature of a board revision: its name and its tiles (tool + args), in order. */
export const liveBoardSignature = (input: Pick<LiveBoardInput, 'name' | 'tiles'>): string => {
  const text = JSON.stringify([input.name.trim(), input.tiles.map((t) => [t.tool, t.args ?? {}])]);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${text.length.toString(36)}.${(h >>> 0).toString(36)}`;
};

/** Has this device already auto-saved any revision of the board with this key? */
export const wasAutoSaved = (key: string): boolean => (readAutoSaved()[key]?.length ?? 0) > 0;

const markAutoSaved = (key: string, signature?: string) => {
  if (typeof window === 'undefined') return;
  try {
    const all = readAutoSaved();
    const prior = (all[key] ?? []).filter((s) => s !== signature);
    all[key] = signature ? [signature, ...prior].slice(0, MAX_REVISIONS_PER_KEY) : prior.length ? prior : ['*'];
    const keys = Object.keys(all);
    if (keys.length > 200) keys.slice(200).forEach((k) => delete all[k]);
    window.localStorage.setItem(AUTO_SAVED, JSON.stringify(all));
  } catch {
    /* private mode */
  }
};

export const findDashboardByKey = (key: string): CustomDashboard | undefined => read().find((d) => d.key === key);

const tileIdentity = (t: { tool: string; args: Record<string, unknown> }) => tileIdentityOf(t);

/**
 * Save (or update) an AI live board. An existing board with the same key keeps its id, lock and the
 * user's per-tile sizing for tiles that are still there; its tiles become the new set.
 */
export const upsertLiveBoard = (input: LiveBoardInput): { board: CustomDashboard; created: boolean } => {
  const list = read();
  const existing = list.find((d) => d.key === input.key);
  const now = new Date().toISOString();
  const previous = new Map((existing?.tiles ?? []).map((t) => [tileIdentity(t), t]));
  const tiles: DashboardTile[] = input.tiles.map((t) => {
    const prior = previous.get(tileIdentity(t));
    return {
      id: prior?.id || uuid('tile'),
      tool: t.tool,
      args: { ...t.args },
      ...(t.label ? { label: t.label } : {}),
      density: isDensity(t.density) ? t.density : 'detailed',
      ...(t.why ? { why: t.why } : {}),
      ...(prior?.size || t.size ? { size: prior?.size ?? t.size } : {}),
      ...(prior?.sectionId ? { sectionId: prior.sectionId } : {}),
      ...(prior?.heightPx ? { heightPx: prior.heightPx } : {}),
      ...(prior?.colSpan ? { colSpan: prior.colSpan } : {}),
      by: prior?.by ?? 'ai',
      addedAt: prior?.addedAt ?? now
    };
  });
  // What the person added themselves stays, after the AI's new set.
  const kept = new Set(tiles.map((t) => t.id));
  tiles.push(...(existing?.tiles ?? []).filter((t) => t.by === 'you' && !kept.has(t.id)));
  const board: CustomDashboard = existing
    ? {
        ...existing,
        name: input.name.trim() || existing.name,
        ...(input.icon ? { icon: input.icon } : {}),
        ...(input.reason ? { reason: input.reason } : {}),
        tiles,
        updatedAt: now
      }
    : {
        id: uuid('dash'),
        name: input.name.trim() || 'Live board',
        ...(input.icon ? { icon: input.icon } : {}),
        ...(input.reason ? { reason: input.reason } : {}),
        tiles,
        createdAt: now,
        updatedAt: now,
        key: input.key
      };
  write(existing ? list.map((d) => (d.id === existing.id ? board : d)) : [...list, board]);
  markAutoSaved(input.key, liveBoardSignature(input));
  return { board, created: !existing };
};

/**
 * Apply an AI live board the first time this device sees THIS revision of it (create, or update the
 * board with the same key). A revision seen before is a replay: nothing changes, and the result is
 * the board as it stands — or null when the user has removed it (their removal wins).
 */
export const autoSaveLiveBoard = (input: LiveBoardInput): CustomDashboard | null => {
  const seen = readAutoSaved()[input.key] ?? [];
  if (seen.includes(liveBoardSignature(input))) return findDashboardByKey(input.key) ?? null;
  return upsertLiveBoard(input).board;
};

// ---------------------------------------------------------- open a board ------
// A chat card's "Open dashboard": remember the board to open, then ask the shell to switch views.

export const OPEN_DASHBOARD_EVENT = 'dreamstream:open-dashboard';
const PENDING_OPEN = 'ds.dashboards.pendingOpen.v1';

export const requestOpenDashboard = (id: string) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PENDING_OPEN, id);
  } catch {
    /* private mode — the event below still carries the id */
  }
  window.dispatchEvent(new CustomEvent(OPEN_DASHBOARD_EVENT, { detail: { id } }));
};

/** The board a card asked to open (read once). */
export const consumePendingOpenDashboard = (): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    const id = window.localStorage.getItem(PENDING_OPEN);
    if (id) window.localStorage.removeItem(PENDING_OPEN);
    return id;
  } catch {
    return null;
  }
};

// ------------------------------------------------------- refresh cadence ------
// Each kind of data goes stale at its own pace: prices in a minute, weather in half an hour,
// places hardly at all. Boards refresh each tile on ITS cadence instead of everything every 5 min.

const MIN = 60_000;
const CADENCE: Record<string, number> = {
  get_stock: 1 * MIN,
  compare_stocks: 5 * MIN,
  crypto_price: 1 * MIN,
  get_ticker_tape: 1 * MIN,
  build_portfolio: 2 * MIN,
  get_funding_rates: 5 * MIN,
  get_market_sentiment: 15 * MIN,
  get_stablecoins: 15 * MIN,
  exchange_rate: 15 * MIN,
  convert_currency: 15 * MIN,
  get_flight_status: 2 * MIN,
  get_directions: 5 * MIN,
  get_news: 10 * MIN,
  get_predictions: 10 * MIN,
  get_weather: 20 * MIN,
  get_yield_curve: 30 * MIN,
  get_national_debt: 30 * MIN,
  get_cot_positioning: 6 * 60 * MIN,
  get_econ_calendar: 60 * MIN,
  get_earnings_calendar: 60 * MIN,
  show_macro_tiles: 60 * MIN,
  video_search: 6 * 60 * MIN,
  find_places: 6 * 60 * MIN,
  show_map: 24 * 60 * MIN
};

/** How long a tile's data stays fresh before the board re-fetches it. */
export const tileRefreshMs = (tool: string): number => CADENCE[tool] ?? 10 * MIN;

// ---------------------------------------------------------- tile cache --------
// The last good card per tile, kept on this device so a board paints instantly on open (then
// refreshes whatever is stale) instead of a wall of spinners.

export interface CachedTile {
  artifact: { type: string; data: unknown };
  asOf: string;
}

const TILE_CACHE = 'ds.dashboards.tileCache.v1';
const TILE_CACHE_MAX_ENTRIES = 80;
const TILE_CACHE_MAX_ENTRY_CHARS = 60_000;

const readTileCache = (): Record<string, CachedTile & { key: string }> => {
  if (typeof window === 'undefined') return {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(TILE_CACHE) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, CachedTile & { key: string }>) : {};
  } catch {
    return {};
  }
};

/** The cached card for a tile, only if it was fetched for the tile's CURRENT tool + args. */
export const getCachedTile = (tile: Pick<DashboardTile, 'id' | 'tool' | 'args'>): CachedTile | null => {
  const hit = readTileCache()[tile.id];
  if (!hit || hit.key !== tileIdentity(tile) || !hit.artifact || typeof hit.asOf !== 'string') return null;
  return { artifact: hit.artifact, asOf: hit.asOf };
};

export const putCachedTile = (tile: Pick<DashboardTile, 'id' | 'tool' | 'args'>, entry: CachedTile) => {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(entry.artifact);
    if (serialized.length > TILE_CACHE_MAX_ENTRY_CHARS) return; // a huge card isn't worth the storage
    const cache = readTileCache();
    cache[tile.id] = { ...entry, key: tileIdentity(tile) };
    const ids = Object.keys(cache);
    if (ids.length > TILE_CACHE_MAX_ENTRIES) {
      ids
        .sort((a, b) => Date.parse(cache[a].asOf) - Date.parse(cache[b].asOf))
        .slice(0, ids.length - TILE_CACHE_MAX_ENTRIES)
        .forEach((id) => delete cache[id]);
    }
    window.localStorage.setItem(TILE_CACHE, JSON.stringify(cache));
  } catch {
    /* storage full or unavailable — the board just fetches live */
  }
};

export const onDashboardsChanged = (handler: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const h = () => handler();
  window.addEventListener(DASHBOARDS_CHANGED, h);
  return () => window.removeEventListener(DASHBOARDS_CHANGED, h);
};

// ------------------------------------------------------ account and sync ------

/** Someone is signed in and this board is not in anyone's account: made while signed out, or from before boards had owners. */
export const isUnclaimed = (d: Pick<CustomDashboard, 'ownerUserId'>): boolean => !!boardOwner() && rowOwner(d.ownerUserId) === null;
export const unclaimedBoards = (): CustomDashboard[] => read().filter(isUnclaimed);

/** Put unclaimed boards (these, or all of them) in the signed-in account. Only ever on the person's word. */
export const claimBoards = (only?: string[]): number => {
  const owner = boardOwner();
  const ids = new Set(unclaimedBoards().map((d) => d.id).filter((id) => !only || only.includes(id)));
  if (!owner || !ids.size) return 0;
  if (!store(readAll().map((d) => (ids.has(d.id) ? { ...d, ownerUserId: owner } : d)))) return 0;
  announceChange([...ids]);
  return ids.size;
};

/** What travels: the board, and which AI revisions of it were already applied, so a replayed chat card leaves it alone. */
interface BoardDocData {
  board: Omit<CustomDashboard, 'ownerUserId'>;
  seen?: string[];
}

const changedAt = (d: CustomDashboard): string => d.editedAt ?? d.updatedAt ?? d.createdAt;

const toDoc = (d: CustomDashboard): SpaceDoc => {
  const { ownerUserId: _owner, ...board } = d;
  const seen = d.key ? readAutoSaved()[d.key] : undefined;
  return { id: d.id, kind: 'board', rev: d.rev ?? 0, updatedAt: changedAt(d), data: { board, ...(seen?.length ? { seen } : {}) } satisfies BoardDocData };
};

const boardIn = (doc: SpaceDoc): CustomDashboard | null => {
  const board = sanitizeDashboard((doc.data as Partial<BoardDocData> | null)?.board);
  return board && board.id === doc.id ? board : null;
};

const untouched = (d: CustomDashboard) => !d.tiles.some((t) => t.by === 'you') && (d.rev ?? 0) <= 1;

/** Boards as the account sync sees them. */
export const boardSpaceStore: SpaceStore = {
  owns: (kind) => kind === 'board',

  list: async (ownerUserId) => {
    const owner = ownerUserId.toLowerCase();
    return [
      ...readAll().filter((d) => rowOwner(d.ownerUserId) === owner).map(toDoc),
      ...readGone().filter((g) => g.owner === owner).map((g): SpaceDoc => ({ id: g.id, kind: 'board', rev: g.rev, updatedAt: g.at, deleted: true, data: null }))
    ];
  },

  apply: async (ownerUserId, doc) => {
    const owner = ownerUserId.toLowerCase();
    const all = readAll();
    const here = all.find((d) => d.id === doc.id);
    // A document can only ever replace this account's own board.
    if (here && (rowOwner(here.ownerUserId) ?? owner) !== owner) return;
    if (doc.deleted) {
      if (here && !store(all.filter((d) => d.id !== doc.id))) throw new Error('storage');
      forget([doc.id]);
      forgetSignals(doc.id);
      if (here) announceChange([doc.id]);
      return;
    }
    const board = boardIn(doc);
    if (!board) return;
    // Opening the same chat on two devices saves the same AI board twice; the later, untouched one gives way.
    const twin = board.key ? all.find((d) => d.key === board.key && d.id !== board.id && rowOwner(d.ownerUserId) === owner && untouched(d) && d.createdAt >= board.createdAt) : undefined;
    const next = { ...board, ownerUserId: owner };
    const list = here ? all.map((d) => (d.id === doc.id ? next : d)) : [...all, next];
    if (!store(list.filter((d) => d !== twin))) throw new Error('storage');
    if (twin) remember([{ id: twin.id, owner, rev: (twin.rev ?? 0) + 1, at: new Date().toISOString() }]);
    forget([doc.id]);
    if (board.key) for (const seen of [...((doc.data as BoardDocData).seen ?? [])].reverse()) markAutoSaved(board.key, seen);
    announceChange([doc.id, ...(twin ? [twin.id] : [])]);
  },

  items: (doc) => boardIn(doc)?.tiles.map((t) => t.id) ?? [],

  // The later edit decides the layout. Tiles added on either device since the two last agreed are kept; a tile that was
  // there then and is missing on one side now was taken off on purpose, and stays off.
  merge: (local, remote, base) => {
    const [mine, theirs] = [boardIn(local), boardIn(remote)];
    if (!mine || !theirs) return { keep: mine ? local : remote };
    const localWins = changedAt(mine) >= changedAt(theirs);
    const [first, second] = localWins ? [mine, theirs] : [theirs, mine];
    const shared = new Set(base?.items ?? []);
    const theirsNow = new Set(second.tiles.map((t) => t.id));
    const kept = first.tiles.filter((t) => theirsNow.has(t.id) || !shared.has(t.id));
    const same = new Set(kept.map(tileIdentity));
    const known = new Set([...first.tiles.map((t) => t.id), ...shared]);
    const added = second.tiles.filter((t) => !known.has(t.id) && (t.tool === PINNED_TILE || !same.has(tileIdentity(t))));
    const sections = new Set((first.sections ?? []).map((x) => x.id));
    const joined = added.map(({ sectionId, ...t }): DashboardTile => (sectionId && sections.has(sectionId) ? { ...t, sectionId } : t));
    const winner = localWins ? local : remote;
    const board = { ...first, tiles: [...kept, ...joined].slice(0, BOARD_LIMITS.tiles), rev: Math.max(mine.rev ?? 0, theirs.rev ?? 0) + 1 };
    return { keep: { ...winner, rev: board.rev, data: { ...(winner.data as BoardDocData), board } } };
  },

  subscribe: (onChange) => {
    if (typeof window === 'undefined') return () => undefined;
    const h = (e: Event) => {
      const ids = (e as CustomEvent<{ ids?: string[] }>).detail?.ids ?? [];
      for (const id of ids) onChange(id);
    };
    window.addEventListener(DASHBOARDS_CHANGED, h);
    return () => window.removeEventListener(DASHBOARDS_CHANGED, h);
  }
};
registerSpaceStore(boardSpaceStore);

// -------------------------------------------------------------- templates -----

// get_weather REQUIRES a `location` argument (server registry: required:
// ['location'], no client-context fallback), so the "My day" template can't send
// `{}`. Best effort: derive a city from the IANA timezone ("Asia/Tokyo" → "Tokyo")
// so the starter dashboard lands close to home; the user can retarget the tile.
const timezoneCity = (): string => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const city = tz.split('/').pop()?.replace(/_/g, ' ').trim();
    if (city && !/^(UTC|GMT|Etc)/i.test(city)) return city;
  } catch {
    /* fall through */
  }
  return 'New York';
};

export const DASHBOARD_TEMPLATES: DashboardTemplate[] = [
  {
    id: 'markets',
    name: 'Markets',
    icon: '📈',
    description: 'Apple and the S&P 500 at a glance, with business headlines alongside.',
    tiles: [
      { tool: 'get_stock', args: { symbol: 'AAPL' }, label: 'Apple', density: 'compact' },
      { tool: 'get_stock', args: { symbol: '^GSPC' }, label: 'S&P 500', density: 'compact' },
      { tool: 'get_news', args: { topic: 'business' }, label: 'Business news', density: 'compact' }
    ]
  },
  {
    id: 'my-day',
    name: 'My day',
    icon: '☀️',
    description: 'Weather where you are plus today’s top headlines.',
    tiles: [
      { tool: 'get_weather', args: { location: timezoneCity() }, label: 'Weather', density: 'detailed' },
      { tool: 'get_news', args: { topic: 'top' }, label: 'Top headlines', density: 'compact' }
    ]
  },
  {
    id: 'trader-desk',
    name: 'Trader desk',
    icon: '🖥️',
    description: 'The live tape, Fear & Greed, the yield curve and speculative positioning — one screen.',
    tiles: [
      { tool: 'get_ticker_tape', args: {}, label: 'Market tape', density: 'detailed' },
      { tool: 'get_market_sentiment', args: { market: 'both' }, label: 'Fear & Greed', density: 'compact' },
      { tool: 'get_yield_curve', args: {}, label: 'Yield curve', density: 'compact' },
      { tool: 'get_cot_positioning', args: {}, label: 'COT positioning', density: 'compact' }
    ]
  },
  {
    // Every tile here self-populates from keyless live data — the previous
    // version shipped econ-calendar/macro-tile widgets that render EMPTY without
    // optional FRED/Finnhub keys, which read as "the dashboard is broken".
    id: 'macro-watch',
    name: 'Macro watch',
    icon: '🏛️',
    description: 'The yield curve, the national debt clock, market mood and economy headlines — all live.',
    tiles: [
      { tool: 'get_yield_curve', args: {}, label: 'Yield curve', density: 'detailed' },
      { tool: 'get_national_debt', args: {}, label: 'Debt clock', density: 'compact' },
      { tool: 'get_market_sentiment', args: { market: 'both' }, label: 'Fear & Greed', density: 'compact' },
      { tool: 'get_news', args: { query: 'economy inflation federal reserve' }, label: 'Economy news', density: 'compact' }
    ]
  },
  {
    id: 'metals-energy',
    name: 'Metals & energy',
    icon: '🥇',
    description: 'Gold, silver, copper and crude — live commodity quotes on one screen.',
    tiles: [
      { tool: 'get_stock', args: { symbol: 'gold' }, label: 'Gold', density: 'compact' },
      { tool: 'get_stock', args: { symbol: 'silver' }, label: 'Silver', density: 'compact' },
      { tool: 'get_stock', args: { symbol: 'copper' }, label: 'Copper', density: 'compact' },
      { tool: 'get_stock', args: { symbol: 'crude oil' }, label: 'Crude oil', density: 'compact' },
      { tool: 'get_news', args: { query: 'gold price commodities metals' }, label: 'Commodities news', density: 'compact' }
    ]
  },
  {
    id: 'crypto-pulse',
    name: 'Crypto pulse',
    icon: '🪙',
    description: 'BTC, perp-funding positioning and the stablecoin peg watch.',
    tiles: [
      { tool: 'crypto_price', args: { coin: 'bitcoin' }, label: 'Bitcoin', density: 'compact' },
      { tool: 'get_funding_rates', args: {}, label: 'Perp funding', density: 'compact' },
      { tool: 'get_stablecoins', args: {}, label: 'Stablecoins', density: 'compact' },
      { tool: 'get_market_sentiment', args: { market: 'crypto' }, label: 'Crypto sentiment', density: 'compact' }
    ]
  }
];
