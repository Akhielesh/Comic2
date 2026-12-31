// The live state of every tile, outside React: a read that finishes re-renders the one tile it belongs to.
//
// A read is keyed by what the tile asks for (its tool and arguments), not by the tile. When someone edits a tile
// while it loads, the new question is asked at once and the old answer is dropped when it arrives.
// Nothing here runs on a clock: the tiles ask (first view, Refresh, a return to stale data).
import { useCallback, useSyncExternalStore } from 'react';
import type { ChatArtifact } from '../../../apiTypes';
import type { BoardTile } from '../../../shared/board/types';
import { tileIdentityOf } from '../../../shared/board/ops';
import { refreshArtifact, type RefreshArtifactResult } from '../../../services/chatApi';
import { isTileLookedUp, loadTiles, peekTile, putTile } from '../../../services/board/tileCache';
import { onTileWipe, tileEra } from '../../../services/board/tileWipe';
import { describeEmptyRead, describeReadError, type TileFailure } from '../../../services/board/tileFailure';
import { changeBetween, type TileChange } from './tileFace';

type Asks = Pick<BoardTile, 'tool' | 'args' | 'label' | 'datasetId' | 'view'>;

export interface TileLive {
  /** What the tile asks for now. */
  key: string;
  /** 'opening' = looking for a saved card; nothing is known yet. */
  phase: 'opening' | 'loading' | 'ready' | 'failed';
  artifact?: ChatArtifact;
  asOf?: string;
  /** Set while the card on show answers an earlier question: the tile was pointed at something else. */
  previous?: { args: Record<string, unknown>; label?: string };
  failure?: TileFailure;
  /** When the read under way began. */
  since?: number;
  /** What moved with the last read. */
  change?: TileChange;
  /** Goes up with every change shown, so the same words can flash twice. */
  changes: number;
  /** For tiles that load themselves (mail, calendar): goes up when they are asked to load again. */
  round?: number;
}

const EMPTY: TileLive = { key: '', phase: 'opening', changes: 0 };

/** The card each tool's answer should carry, for tools that can send more than one. */
const EXPECTED: Record<string, string> = {
  get_weather: 'weather',
  get_news: 'news_results',
  get_stock: 'stock_quote',
  find_places: 'places_results',
  show_map: 'map',
  video_search: 'video_results',
  get_directions: 'directions'
};

const states = new Map<string, TileLive>();
const shows = new Map<string, Asks>();
const running = new Map<string, Promise<RefreshArtifactResult>>();
const listeners = new Map<string, Set<() => void>>();
const everyone = new Set<() => void>();
const onFailed = new Set<(id: string) => void>();
let version = 0;

const set = (id: string, next: TileLive) => {
  states.set(id, next);
  version += 1;
  listeners.get(id)?.forEach((l) => l());
  everyone.forEach((l) => l());
};

/** A read that did not work. Told apart from what the tile shows: a tile with an old card on it failed too. */
const fail = (id: string, next: TileLive) => {
  set(id, { ...next, phase: 'failed', since: undefined });
  if (!next.failure?.passing) onFailed.forEach((l) => l(id));
};

/** Two tiles that ask the same thing at the same moment share one request. */
const ask = (key: string, tile: Asks): Promise<RefreshArtifactResult> => {
  const already = running.get(key);
  if (already) return already;
  const request = refreshArtifact(tile.tool, tile.args).finally(() => {
    if (running.get(key) === request) running.delete(key);
  });
  running.set(key, request);
  return request;
};

export const tileStore = {
  get: (id: string): TileLive => states.get(id) ?? EMPTY,

  /** Point the tile at what it asks for now. Shows a saved card if there is one; asks nobody anything. */
  aim(id: string, tile: Asks): void {
    const key = tileIdentityOf(tile);
    const now = states.get(id);
    if (now?.key === key && now.phase !== 'opening') return;
    const card = peekTile(tile);
    if (card) {
      shows.set(id, tile);
      return set(id, { key, phase: 'ready', artifact: card.artifact as ChatArtifact, asOf: card.asOf, changes: now?.changes ?? 0 });
    }
    if (now?.artifact && now.key !== key) {
      const shown = shows.get(id);
      return set(id, { ...now, key, phase: 'loading', failure: undefined, change: undefined, since: Date.now(), previous: shown && { args: shown.args, label: shown.label } });
    }
    if (isTileLookedUp(tile)) return set(id, { key, phase: 'loading', since: Date.now(), changes: now?.changes ?? 0 });
    set(id, { key, phase: 'opening', changes: now?.changes ?? 0 });
    void loadTiles([tile]).then(() => {
      if (states.get(id)?.key === key && states.get(id)?.phase === 'opening') tileStore.aim(id, tile);
    });
  },

  async read(id: string, tile: Asks): Promise<void> {
    const key = tileIdentityOf(tile);
    const asked = tileEra();
    const before = states.get(id) ?? { ...EMPTY, key };
    set(id, { ...before, key, phase: 'loading', failure: undefined, since: before.phase === 'loading' && before.key === key && before.since ? before.since : Date.now() });
    try {
      const result = await ask(key, tile);
      const artifact = result.artifacts?.find((a) => a.type === EXPECTED[tile.tool]) ?? result.artifacts?.[0];
      const asOf = result.asOf ?? new Date().toISOString();
      // Kept under its own question either way: the answer is right, even when this tile has moved on.
      if (artifact) putTile(tile, { artifact: { type: artifact.type, data: artifact.data }, asOf }, asked);
      const now = states.get(id);
      if (!now || now.key !== key) return;
      if (!artifact) return fail(id, { ...now, failure: describeEmptyRead(result.notice?.message || result.summary) });
      const change = now.artifact && now.asOf && !now.previous ? changeBetween({ artifact: now.artifact, asOf: now.asOf }, artifact, new Date()) : null;
      shows.set(id, tile);
      set(id, { key, phase: 'ready', artifact, asOf, change: change ?? undefined, changes: now.changes + (change ? 1 : 0) });
    } catch (cause) {
      const now = states.get(id);
      if (!now || now.key !== key) return;
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      fail(id, { ...now, failure: describeReadError(cause, online) });
    }
  },

  /** Ask a tile that loads itself to do it again. */
  again(id: string): void {
    const now = states.get(id) ?? EMPTY;
    set(id, { ...now, round: (now.round ?? 0) + 1 });
  },

  /** The tile left the board. */
  forget(id: string): void {
    states.delete(id);
    shows.delete(id);
  },

  subscribe(id: string, listener: () => void): () => void {
    const own = listeners.get(id) ?? new Set();
    listeners.set(id, own.add(listener));
    return () => {
      own.delete(listener);
      if (!own.size) listeners.delete(id);
    };
  },
  subscribeAll(listener: () => void): () => void {
    everyone.add(listener);
    return () => void everyone.delete(listener);
  },
  onFailure(listener: (id: string) => void): () => void {
    onFailed.add(listener);
    return () => void onFailed.delete(listener);
  },
  version: () => version,
  /** Back to an empty store (tests, a new account). */
  reset(): void {
    states.clear();
    shows.clear();
    running.clear();
    version += 1;
  }
};

// A sign-out: what no tile on the page shows any more goes with the saved cards, and an answer still on its way to the
// person who left is not given to the next one who asks the same.
onTileWipe(() => {
  running.clear();
  for (const id of states.keys()) if (!listeners.has(id)) tileStore.forget(id);
});

export const useTileLive = (id: string): TileLive => {
  const subscribe = useCallback((listener: () => void) => tileStore.subscribe(id, listener), [id]);
  const get = useCallback(() => tileStore.get(id), [id]);
  return useSyncExternalStore(subscribe, get, get);
};

/** Changes whenever any tile does. Only for what reads the whole board (the brief), never for a tile. */
export const useTilesVersion = (): number => useSyncExternalStore(tileStore.subscribeAll, tileStore.version, tileStore.version);
