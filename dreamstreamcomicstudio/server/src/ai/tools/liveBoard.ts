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

import type { ChatTool, ToolContext, ToolExecResult } from './types.js';
import { REFRESHABLE_TOOLS, type LiveBoardArtifact, type LiveBoardTile } from '../../../../apiTypes.js';

/** Client tiles that fetch their own data (no server refresh): the user's calendar and inbox. */
export const LIVE_BOARD_CLIENT_TILES = ['calendar_agenda', 'email_inbox'] as const;

const DATA_TOOLS = new Set<string>(REFRESHABLE_TOOLS);
const CLIENT_TILES = new Set<string>(LIVE_BOARD_CLIENT_TILES);
const MAX_TILES = 8;
const PREFLIGHT_TIMEOUT_MS = 6_000;

const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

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
const missingRequired = (tool: ChatTool, args: Record<string, unknown>): string[] => {
  const required = (tool.parameters as { required?: unknown })?.required;
  if (!Array.isArray(required)) return [];
  return required.filter((k): k is string => typeof k === 'string' && (args[k] === undefined || args[k] === null || args[k] === ''));
};

/**
 * Run each data tile once, in parallel, under a short deadline. A tile is dropped only when it
 * DEFINITELY fails (throws, or returns no card); a slow upstream keeps its tile (the board will
 * fetch it again on its own).
 */
const preflight = async (
  tiles: LiveBoardTile[],
  resolve: Resolver,
  ctx: ToolContext | undefined,
  signal?: AbortSignal
): Promise<{ kept: LiveBoardTile[]; dropped: { label: string; reason: string }[] }> => {
  const dropped: { label: string; reason: string }[] = [];
  const results = await Promise.all(
    tiles.map(async (tile) => {
      const label = tile.label || tile.tool;
      if (CLIENT_TILES.has(tile.tool)) return true; // self-fetching on the client, nothing to check here
      const impl = resolve([tile.tool], ctx)[0];
      if (!impl) {
        dropped.push({ label, reason: 'tool unavailable' });
        return false;
      }
      const missing = missingRequired(impl, tile.args);
      if (missing.length) {
        dropped.push({ label, reason: `missing ${missing.join(', ')}` });
        return false;
      }
      const deadline = AbortSignal.timeout(PREFLIGHT_TIMEOUT_MS);
      const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // Not every tool honours the abort signal, so the deadline is also raced directly.
        const out = await Promise.race([
          impl.execute(tile.args, combined),
          new Promise<'slow'>((r) => {
            timer = setTimeout(() => r('slow'), PREFLIGHT_TIMEOUT_MS);
          })
        ]);
        if (out === 'slow') return true;
        if (!out.artifacts?.length) {
          dropped.push({ label, reason: out.notice?.message || 'no data' });
          return false;
        }
        return true;
      } catch (err) {
        if (combined.aborted && !signal?.aborted) return true; // our own deadline: keep it, the board retries
        dropped.push({ label, reason: (err as Error)?.message?.slice(0, 120) || 'failed' });
        return false;
      } finally {
        if (timer) clearTimeout(timer);
      }
    })
  );
  return { kept: tiles.filter((_, i) => results[i]), dropped };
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

export const makeLiveBoardTool = (ctx: ToolContext | undefined, resolve: Resolver): ChatTool => ({
  name: 'pin_live_board',
  description:
    'Save a LIVE dashboard for the user — tiles that keep re-fetching real data on their own (stocks, crypto, weather, news, places, maps, directions, FX, flight status, macro, the user\'s calendar/inbox). ' +
    'Use it when the user wants to track, watch, monitor or keep an eye on something over time (a watchlist, an upcoming trip, a commute, a market, a topic), or right after you planned something they will follow. ' +
    '2–8 tiles that tell one story. Pinning the same board name again UPDATES that board. It appears in Dashboards automatically — keep your prose to one line about it.',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Board name, e.g. "Trip · Lisbon", "AI chips watchlist", "Morning commute".' },
      icon: { type: 'string', description: 'One emoji for the board.' },
      reason: { type: 'string', description: 'One short line on what the board is for.' },
      tiles: { type: 'array', items: tileItemSchema, description: '2–8 tiles.' }
    },
    required: ['name', 'tiles']
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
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
