// pin_live_board — the chat turns something the user will keep following into a LIVE dashboard.
//
// The model names a board and picks 2–8 tiles, each ONE whitelisted live-data call
// (REFRESHABLE_TOOLS: stocks, crypto, weather, news, places, maps, directions, FX, flights, macro…)
// or one of the client's self-fetching tiles (the user's calendar / inbox). The tool:
//   1. coerces and de-duplicates the tiles, keeping only whitelisted tools;
//   2. checks each tile's required arguments against the real tool spec;
//   3. PREFLIGHTS the data tiles in parallel (short timeout) and drops the ones that definitely
//      fail — an empty tile reads as "the dashboard is broken";
//   4. emits a `live_board` artifact. The client saves it to Dashboards on arrival (idempotent by
//      `key`: re-pinning the same board updates it instead of duplicating), where every tile keeps
//      refreshing itself on its own cadence.
// Dashboards live in the user's own browser storage — no account write, so no confirmation card.
//
// mode "update" changes a board that is already there. The server cannot see the board, so a tile is named the
// way the person named it ("the weather"); the app finds it, applies what it can and shows a receipt with Undo.

import { randomUUID } from 'node:crypto';
import type { BoardChange } from '../../../../shared/board/plan.js';
import { isTileSize, type NewTile } from '../../../../shared/board/types.js';
import { PERSONAL_TILE_KINDS, isPersonalTool, personalTile } from '../../../../shared/board/tileKinds.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';
import { REFRESHABLE_TOOLS, type ChatArtifact, type LiveBoardArtifact, type LiveBoardSeen, type LiveBoardTile } from '../../../../apiTypes.js';

/** Client tiles that fetch their own data (no server refresh): the user's calendar and inbox. */
export const LIVE_BOARD_CLIENT_TILES = ['calendar_agenda', 'email_inbox'] as const;

const DATA_TOOLS = new Set<string>(REFRESHABLE_TOOLS);
const CLIENT_TILES = new Set<string>(LIVE_BOARD_CLIENT_TILES);
const MAX_TILES = 8;
const PREFLIGHT_TIMEOUT_MS = 6_000;

const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

/** "track / watch / keep an eye on / every morning": the user wants to keep following it. "My board": they already do, and want it changed. */
export const LIVE_BOARD_INTENT =
  /\b(track(?:ing)?|watch ?list|keep (?:an )?eye on|keep (?:me )?(?:posted|updated)|monitor(?:ing)?|follow(?:ing)? (?:the|my)|dashboards?|live boards?|my (?:\p{L}+ )?boards?(?! (?:meeting|members?|exams?|games?|of|certif\p{L}*))|(?:on|to|from|off) (?:the|this) board|every (?:morning|day|week))(?!\p{L})/iu;

/** A stable key for a board name, so "Trip · Lisbon" pinned twice updates one board. */
export const liveBoardKey = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'board';

type Resolver = (names: string[], ctx?: ToolContext) => ChatTool[];

/** Coerce the model's tile list: whitelisted tools only, plain-object args, no exact duplicates. */
export const coerceLiveBoardTiles = (raw: unknown): LiveBoardTile[] => {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: LiveBoardTile[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const tool = typeof r.tool === 'string' ? r.tool.trim() : '';
    if (!DATA_TOOLS.has(tool) && !CLIENT_TILES.has(tool)) continue;
    const args = r.args && typeof r.args === 'object' && !Array.isArray(r.args) ? (r.args as Record<string, unknown>) : {};
    const key = `${tool}:${JSON.stringify(args)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      tool,
      args,
      label: str(r.label, 60),
      density: r.size === 'detailed' || r.density === 'detailed' ? 'detailed' : 'compact'
    });
    if (out.length >= MAX_TILES) break;
  }
  return out;
};

/** Required parameters the model left out, read from the tool's own JSON schema. */
export const missingRequired = (tool: ChatTool, args: Record<string, unknown>): string[] => {
  const required = (tool.parameters as { required?: unknown })?.required;
  if (!Array.isArray(required)) return [];
  return required.filter((k): k is string => typeof k === 'string' && (args[k] === undefined || args[k] === null || args[k] === ''));
};

const FLIGHT_PHASES = ['scheduled', 'active', 'landed', 'cancelled', 'diverted'] as const;

/** The one or two facts of a tile's first read that the card in the chat shows. A type it does not know gives nothing. */
export const seenIn = (artifact: ChatArtifact | undefined): LiveBoardSeen | undefined => {
  const d = (artifact?.data ?? {}) as Record<string, unknown>;
  const n = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const seen: LiveBoardSeen = {};
  if (artifact?.type === 'stock_quote') Object.assign(seen, { price: n(d.price), currency: str(d.currency, 8), changePct: n(d.changePercent) });
  else if (artifact?.type === 'weather') {
    const now = (d.current ?? {}) as Record<string, unknown>;
    Object.assign(seen, { tempC: n(now.tempC), sky: str(now.description, 60) });
  } else if (artifact?.type === 'currency_converter') Object.assign(seen, { rate: n(d.rate), currency: str(d.to, 8) });
  else if (artifact?.type === 'news_results') seen.story = str((Array.isArray(d.items) ? (d.items[0] as Record<string, unknown> | undefined) : undefined)?.title, 160);
  else if (artifact?.type === 'flight_status' && d.unavailable !== true) {
    const status = FLIGHT_PHASES.find((p) => p === d.status);
    if (status) Object.assign(seen, { status, delayMin: n(d.delayMin) });
  }
  const kept = Object.fromEntries(Object.entries(seen).filter(([, v]) => v !== undefined)) as LiveBoardSeen;
  // A currency on its own is not a reading.
  return Object.keys(kept).some((k) => k !== 'currency') ? kept : undefined;
};

/**
 * Try one tile. `why` is why it cannot be shown, or null when it can, and `seen` what it read. A tile is refused only when it DEFINITELY
 * fails (throws, or returns no card); a slow upstream keeps its tile (the board will fetch it again on its own).
 */
const readTile = async (
  tile: { tool: string; args: Record<string, unknown> },
  resolve: Resolver,
  ctx: ToolContext | undefined,
  opts: { timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<{ why: string | null; seen?: LiveBoardSeen }> => {
  if (!DATA_TOOLS.has(tile.tool)) return { why: null }; // reads its own data in the app, nothing to check here
  const impl = resolve([tile.tool], ctx)[0];
  if (!impl) return { why: 'tool unavailable' };
  const missing = missingRequired(impl, tile.args);
  if (missing.length) return { why: `missing ${missing.join(', ')}` };
  const { signal, timeoutMs = PREFLIGHT_TIMEOUT_MS } = opts;
  const deadline = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Not every tool honours the abort signal, so the deadline is also raced directly.
    const out = await Promise.race([
      impl.execute(tile.args, combined),
      new Promise<'slow'>((r) => {
        timer = setTimeout(() => r('slow'), timeoutMs);
      })
    ]);
    if (out === 'slow') return { why: null };
    if (!out.artifacts?.length) return { why: out.notice?.message || 'no data' };
    const seen = seenIn(out.artifacts[0]);
    return { why: null, ...(seen ? { seen } : {}) };
  } catch (err) {
    if (combined.aborted && !signal?.aborted) return { why: null }; // our own deadline: keep it, the board retries
    return { why: (err as Error)?.message?.slice(0, 120) || 'failed' };
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/** Why a tile cannot be shown, or null when it can. */
export const checkTile = async (...args: Parameters<typeof readTile>): Promise<string | null> => (await readTile(...args)).why;

const preflight = async (
  tiles: LiveBoardTile[],
  resolve: Resolver,
  ctx: ToolContext | undefined,
  signal?: AbortSignal
): Promise<{ kept: LiveBoardTile[]; dropped: { label: string; reason: string }[] }> => {
  const reads = await Promise.all(tiles.map((tile) => readTile(tile, resolve, ctx, { signal })));
  return {
    kept: tiles.flatMap((t, i) => (reads[i].why ? [] : [{ ...t, ...(reads[i].seen ? { seen: reads[i].seen } : {}) }])),
    dropped: tiles.flatMap((t, i) => (reads[i].why ? [{ label: t.label || t.tool, reason: reads[i].why as string }] : []))
  };
};

const tileItemSchema = {
  type: 'object',
  properties: {
    tool: {
      type: 'string',
      enum: [...REFRESHABLE_TOOLS, ...LIVE_BOARD_CLIENT_TILES],
      description:
        'The live tool this tile re-runs. Same tools and args as in chat (get_stock {symbol}, crypto_price {coin}, get_weather {location}, get_news {query}, find_places {query, near}, show_map {places[]}, get_directions {from,to}, convert_currency {from,to,amount}, get_flight_status {flightNumber}, …). calendar_agenda / email_inbox show the user\'s own calendar / inbox (args {}).'
    },
    args: { type: 'object', description: 'Arguments for that tool.' },
    label: { type: 'string', description: 'Short tile title, e.g. "NVDA" or "Lisbon weather".' },
    size: { type: 'string', enum: ['compact', 'detailed'], description: 'compact for a glance (quotes, FX), detailed for rich cards (weather, maps, news).' }
  },
  required: ['tool', 'args']
};

const PERSONAL_TOOLS = Object.keys(PERSONAL_TILE_KINDS);
const MAX_CHANGES = 12;

const changeSchema = {
  type: 'object',
  properties: {
    do: { type: 'string', enum: ['add', 'remove', 'change', 'replace', 'size', 'move', 'board'] },
    tile: { type: 'string', description: 'Which existing tile, in the user\'s words: "the weather", "gold", "NVDA". Not for add or board.' },
    to: { type: 'string', description: 'change: what the same tile should show instead, e.g. "Porto" for the weather or "AMD" for a stock.' },
    new_tile: {
      type: 'object',
      description: `add / replace: the tile to put there. A live tool with its args, or one of the user's own tiles (${PERSONAL_TOOLS.join(', ')}) with an optional view and no args.`,
      properties: {
        tool: { type: 'string', enum: [...REFRESHABLE_TOOLS, ...LIVE_BOARD_CLIENT_TILES, ...PERSONAL_TOOLS] },
        view: { type: 'string' },
        args: { type: 'object' },
        label: { type: 'string' }
      },
      required: ['tool']
    },
    size: { type: 'string', enum: ['s', 'm', 'l', 'xl'] },
    at: { type: 'string', enum: ['first', 'last'], description: 'add / move: where it goes.' },
    name: { type: 'string', description: 'board: a new name for the board.' },
    about: { type: 'string', description: 'board: point the whole board at another place, company or topic, e.g. "Porto".' }
  },
  required: ['do']
};

/** The changes the app can carry out, in its own words; the rest with a reason the model can act on. */
export const coerceBoardChanges = (raw: unknown): { changes: BoardChange[]; problems: string[] } => {
  const changes: BoardChange[] = [];
  const problems: string[] = [];
  for (const item of (Array.isArray(raw) ? raw : []).slice(0, MAX_CHANGES)) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const tile = str(c.tile, 60);
    const made = (): NewTile | null => {
      const t = c.new_tile && typeof c.new_tile === 'object' ? (c.new_tile as Record<string, unknown>) : {};
      const tool = str(t.tool, 60) ?? '';
      if (isPersonalTool(tool)) return personalTile(tool, str(t.view, 24), { label: str(t.label, 60) });
      const [live] = coerceLiveBoardTiles([t]);
      return live ?? null;
    };
    const need = (what: string) => void problems.push(`${String(c.do)} needs ${what}`);
    switch (c.do) {
      case 'add': {
        const t = made();
        if (t) changes.push({ do: 'add', tile: t, ...(c.at === 'first' || c.at === 'last' ? { at: c.at } : {}) });
        else need('new_tile with a tool from the list');
        break;
      }
      case 'replace': {
        const t = made();
        if (t && tile) changes.push({ do: 'replace', tile, with: t });
        else need('tile and new_tile');
        break;
      }
      case 'remove':
        if (tile) changes.push({ do: 'remove', tile });
        else need('tile');
        break;
      case 'change': {
        const to = str(c.to, 80);
        if (tile && to) changes.push({ do: 'change', tile, to });
        else need('tile and to');
        break;
      }
      case 'size':
        if (tile && isTileSize(c.size)) changes.push({ do: 'size', tile, size: c.size });
        else need('tile and size');
        break;
      case 'move':
        if (tile && (c.at === 'first' || c.at === 'last')) changes.push({ do: 'move', tile, at: c.at });
        else need('tile and at');
        break;
      case 'board': {
        const [name, icon, about] = [str(c.name, 60), str(c.icon, 8), str(c.about, 60)];
        if (name || icon || about) changes.push({ do: 'board', ...(name ? { name } : {}), ...(icon ? { icon } : {}), ...(about ? { about } : {}) });
        else need('name or about');
        break;
      }
    }
  }
  return { changes, problems };
};

const updateBoard = async (args: Record<string, unknown>, resolve: Resolver, ctx: ToolContext | undefined, signal?: AbortSignal): Promise<ToolExecResult> => {
  const { changes, problems } = coerceBoardChanges(args.changes);
  const failed: string[] = [];
  const checked = await Promise.all(changes.map(async (c) => {
    const t = c.do === 'add' ? c.tile : c.do === 'replace' ? c.with : null;
    const why = t ? await checkTile(t, resolve, ctx, { signal }) : null;
    if (why && t) failed.push(`${t.label || t.tool}: ${why}`);
    return !why;
  }));
  const kept = changes.filter((_, i) => checked[i]);
  const left = [...problems, ...failed];
  if (!kept.length) return { content: `Nothing to change on the board${left.length ? ` (${left.join('; ')})` : ''}. Fix the changes and try again, or ask the user what they want changed.` };
  const name = str(args.name, 60);
  const board: LiveBoardArtifact = {
    key: name ? liveBoardKey(name) : '',
    name: name ?? '',
    tiles: [],
    update: { id: randomUUID(), ...(name ? { board: name } : {}), changes: kept }
  };
  return {
    content:
      `Sent ${kept.length} change${kept.length === 1 ? '' : 's'} to the user's board. The app applies them and shows a card with what really changed and an Undo; you cannot see the result, so do not claim it worked.` +
      `${left.length ? ` Not sent: ${left.join('; ')}.` : ''} Say one short line, like "Here is the change to your board."`,
    artifacts: [{ type: 'live_board', data: board }]
  };
};

export const makeLiveBoardTool = (ctx: ToolContext | undefined, resolve: Resolver): ChatTool => ({
  name: 'pin_live_board',
  description:
    'Save a LIVE dashboard for the user — tiles that keep re-fetching real data on their own (stocks, crypto, weather, news, places, maps, directions, FX, flight status, macro, the user\'s calendar/inbox) — or change one they already have. ' +
    'Use it when the user wants to track, watch, monitor or keep an eye on something over time (a watchlist, an upcoming trip, a commute, a market, a topic), or right after you planned something they will follow. ' +
    '2–8 tiles that tell one story. Pinning the same board name again UPDATES that board. It appears in Dashboards automatically — keep your prose to one line about it. ' +
    'When the user asks to add, remove, swap, resize or move something on "my board" / "my dashboard", use mode "update" with only the changes they asked for; never rebuild the board to change one tile.',
  parameters: {
    type: 'object',
    properties: {
      mode: { type: 'string', enum: ['save', 'update'], description: 'save (default): a whole board from tiles. update: change a board the user already has, with changes.' },
      name: { type: 'string', description: 'Board name, e.g. "Trip · Lisbon", "AI chips watchlist", "Morning commute". For update, the board\'s name if the user said it; leave it out for the one they have open.' },
      icon: { type: 'string', description: 'One emoji for the board.' },
      reason: { type: 'string', description: 'One short line on what the board is for.' },
      tiles: { type: 'array', items: tileItemSchema, description: 'save: 2–8 tiles.' },
      changes: { type: 'array', items: changeSchema, description: 'update: the changes, in order.' }
    },
    required: []
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    if (args.mode === 'update' || (!args.tiles && Array.isArray(args.changes))) return updateBoard(args, resolve, ctx, signal);
    const name = str(args.name, 60);
    if (!name) return { content: 'Give the board a short name.' };
    const coerced = coerceLiveBoardTiles(args.tiles);
    if (!coerced.length) {
      return {
        content: `No usable tiles: every tile must use one of ${[...REFRESHABLE_TOOLS, ...LIVE_BOARD_CLIENT_TILES].join(', ')} with its arguments.`
      };
    }
    const { kept, dropped } = await preflight(coerced, resolve, ctx, signal);
    if (!kept.length) {
      return {
        content: `None of the tiles returned live data (${dropped.map((d) => `${d.label}: ${d.reason}`).join('; ')}). Fix the arguments (e.g. a valid ticker or city) and try again, or skip the board.`,
        notice: { level: 'warn', message: 'The live board could not load any data, so it was not saved.' }
      };
    }
    const board: LiveBoardArtifact = {
      key: liveBoardKey(name),
      name,
      icon: str(args.icon, 8),
      reason: str(args.reason, 160),
      tiles: kept,
      ...(kept.some((t) => t.seen) ? { seenAt: new Date().toISOString() } : {}),
      ...(dropped.length ? { dropped: dropped.map((d) => d.label) } : {})
    };
    const droppedNote = dropped.length
      ? ` Left out ${dropped.length} tile${dropped.length === 1 ? '' : 's'} that returned no data (${dropped.map((d) => `${d.label}: ${d.reason}`).join('; ')}).`
      : '';
    return {
      content: `Saved the live board "${name}" with ${kept.length} self-refreshing tiles (${kept.map((t) => t.label || t.tool).join(', ')}). The user sees a card linking to it in Dashboards.${droppedNote} Mention it in one short line.`,
      artifacts: [{ type: 'live_board', data: board }]
    };
  }
});

export const LIVE_BOARD_TOOL_NAME = 'pin_live_board' as const;
