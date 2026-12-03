// Custom Dashboards — localStorage-backed store for user-built live dashboards.
//
// A dashboard is a named collection of widget tiles. Each tile pins ONE
// whitelisted live-data tool call (REFRESHABLE_TOOLS in apiTypes.ts); the view
// re-executes it via services/chatApi.refreshArtifact() and renders the result
// with the same artifact cards the chat uses. Pure client-side state — same
// pattern as services/mcpServers.ts (local list + change event).

export interface DashboardTile {
  id: string;
  /** Whitelisted live-data tool, e.g. 'get_stock' (see REFRESHABLE_TOOLS). */
  tool: string;
  /** Arguments for the tool call (e.g. { symbol: 'AAPL' }). */
  args: Record<string, unknown>;
  /** Friendly label shown in loading/error states ("AAPL", "Business news"). */
  label?: string;
  /** Which version of the widget card to render. */
  density: 'compact' | 'detailed';
  /** User-dragged tile height in px (undefined = natural height). */
  heightPx?: number;
  /** User-dragged tile width in grid columns (1–3; undefined = density default). */
  colSpan?: 1 | 2 | 3;
  /** Frozen artifact for non-refreshable cards pinned from chat (tool = 'pinned_artifact'):
   *  the card renders this stored data forever instead of fetching live. */
  snapshot?: { type: string; data: unknown };
}

/** Tile tool id for a frozen chat card (no live-data fetch — renders `snapshot`). */
export const PINNED_TILE = 'pinned_artifact';

export interface CustomDashboard {
  id: string;
  name: string;
  /** Small emoji shown next to the name in the switcher. */
  icon?: string;
  tiles: DashboardTile[];
  createdAt: string;
  /** Locked = view-only pulse mode: tile toolbars hidden, no move/remove/add. */
  locked?: boolean;
  /** Set on boards the AI built (a chat live board, a trip): re-pinning the same key updates this board. */
  key?: string;
  /** One line on what the board is for (shown under the name). */
  reason?: string;
  /** When the AI last rebuilt this board (ISO). */
  updatedAt?: string;
}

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
    ...(tile.snapshot && typeof tile.snapshot === 'object' && typeof (tile.snapshot as { type?: unknown }).type === 'string'
      ? { snapshot: { type: (tile.snapshot as { type: string }).type, data: (tile.snapshot as { data?: unknown }).data } }
      : {})
  };
};

const sanitizeDashboard = (d: unknown): CustomDashboard | null => {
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
    ...(typeof dash.updatedAt === 'string' && dash.updatedAt ? { updatedAt: dash.updatedAt } : {})
  };
};

const read = (): CustomDashboard[] => {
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

const write = (list: CustomDashboard[]) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent(DASHBOARDS_CHANGED));
  } catch {
    /* storage unavailable (private mode) — dashboards just don't persist */
  }
};

const uuid = (prefix: string) =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

// ------------------------------------------------------------------ CRUD ------

export const listDashboards = (): CustomDashboard[] => read();

export const createDashboard = (
  name: string,
  icon?: string,
  tiles?: Array<Omit<DashboardTile, 'id'> & { id?: string }>
): CustomDashboard => {
  const dash: CustomDashboard = {
    id: uuid('dash'),
    name: name.trim() || 'My dashboard',
    ...(icon && icon.trim() ? { icon: icon.trim() } : {}),
    tiles: (tiles ?? []).map((t) => ({
      id: t.id || uuid('tile'),
      tool: t.tool,
      args: { ...t.args },
      ...(t.label ? { label: t.label } : {}),
      density: isDensity(t.density) ? t.density : 'detailed',
      ...(t.snapshot ? { snapshot: t.snapshot } : {})
    })),
    createdAt: new Date().toISOString()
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
  const entry: DashboardTile = {
    id: tile.id || uuid('tile'),
    tool: tile.tool,
    args: { ...tile.args },
    ...(tile.label ? { label: tile.label } : {}),
    density: isDensity(tile.density) ? tile.density : 'detailed',
    ...(tile.snapshot ? { snapshot: tile.snapshot } : {})
  };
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

const tileIdentity = (t: { tool: string; args: Record<string, unknown> }) => `${t.tool}:${JSON.stringify(t.args ?? {})}`;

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
      ...(prior?.heightPx ? { heightPx: prior.heightPx } : {}),
      ...(prior?.colSpan ? { colSpan: prior.colSpan } : {})
    };
  });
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
