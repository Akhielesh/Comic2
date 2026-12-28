// The Dashboards command bar's planner: one natural-language command ("a board for my Tokyo trip
// next month", "swap the S&P for the Nasdaq and add gold") → a validated plan the client applies.
//
// The model only PLANS (JSON, fast model, no tools); the plan is then checked against the real
// tool specs: tools must be live-refreshable (or a self-fetching client tile), required arguments
// must be present, edits must point at real tiles. Anything that fails is dropped — never
// "fixed up" by guessing — so a bad plan becomes a smaller board, not a broken one.

import { REFRESHABLE_TOOLS, type LiveBoardTile } from '../../../apiTypes.js';
import type { ChatTool, ToolContext } from './tools/types.js';
import { coerceLiveBoardTiles, LIVE_BOARD_CLIENT_TILES } from './tools/liveBoard.js';
import { coerceJsonOrNull } from './jsonCoerce.js';

export interface PlannerBoard {
  name: string;
  tiles: { tool: string; args: Record<string, unknown>; label?: string }[];
}

export interface DashboardPlan {
  action: 'create' | 'edit';
  name?: string;
  icon?: string;
  reason?: string;
  /** Tiles to add (create: the whole board). */
  add: LiveBoardTile[];
  /** Edit only: indexes of existing tiles to remove. */
  remove: number[];
  /** Edit only: new args/label for existing tiles. */
  update: { index: number; args?: Record<string, unknown>; label?: string }[];
  /** One short line for the command bar. */
  message: string;
}

type Resolver = (names: string[], ctx?: ToolContext) => ChatTool[];

/** "get_weather(location*: string) — Current weather and forecast…" for each refreshable tool, from its real spec. */
export const tileToolCheatsheet = (resolve: Resolver): string => {
  const lines: string[] = [];
  for (const tool of resolve([...REFRESHABLE_TOOLS])) {
    const params = (tool.parameters as { properties?: Record<string, { type?: string }>; required?: string[] }) || {};
    const required = new Set(params.required || []);
    const args = Object.entries(params.properties || {})
      .slice(0, 6)
      .map(([k, v]) => `${k}${required.has(k) ? '*' : ''}: ${v?.type || 'any'}`)
      .join(', ');
    const firstSentence = (tool.description || '').split(/(?<=\.)\s/)[0].slice(0, 140);
    lines.push(`- ${tool.name}(${args}) — ${firstSentence}`);
  }
  lines.push('- calendar_agenda() — the user\'s own Google Calendar (needs Calendar connected).');
  lines.push('- email_inbox() — the user\'s own Gmail inbox (needs Gmail connected).');
  return lines.join('\n');
};

export const plannerSystemPrompt = (cheatsheet: string): string => `You plan live dashboards for DreamStream. A board is 2–8 tiles; each tile is ONE live call that the app re-runs on its own to stay current.

Tile tools (args marked * are required):
${cheatsheet}

Reply with ONLY a JSON object, no prose:
{"action":"create"|"edit","name":"short board name","icon":"one emoji","reason":"one line on what the board is for","add":[{"tool":"…","args":{…},"label":"short title","size":"compact"|"detailed"}],"remove":[tile indexes],"update":[{"index":0,"args":{…},"label":"…"}],"message":"one short line telling the user what you did"}

Rules:
- "create" when the user asks for a new board/topic, or there is no current board; "edit" when they change the current board (add, remove, swap, retarget). For edit, use the tile indexes shown.
- Pick tiles that tell ONE story for the user's goal — the most useful 3–6, not everything. Use real tickers/coins/cities. Resolve "near me"/"here"/"my city" from the user context.
- size: compact for glanceable numbers (quotes, FX, flight), detailed for rich cards (weather, map, news, places).
- Use calendar_agenda / email_inbox only when the user asks about their own schedule or mail.
- If the request can't be a live board (e.g. a one-off question), return {"action":"create","add":[],"message":"<one line suggesting what you can build instead>"}.`;

/** Parse and validate the model's plan. Required args are checked against the real specs. */
export const parseDashboardPlan = (
  raw: string,
  board: PlannerBoard | null,
  resolve: Resolver,
  ctx?: ToolContext
): DashboardPlan | null => {
  const obj = coerceJsonOrNull(raw);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const r = obj as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

  const hasRequired = (tile: { tool: string; args: Record<string, unknown> }): boolean => {
    if ((LIVE_BOARD_CLIENT_TILES as readonly string[]).includes(tile.tool)) return true;
    const impl = resolve([tile.tool], ctx)[0];
    if (!impl) return false;
    const required = (impl.parameters as { required?: unknown })?.required;
    return !Array.isArray(required) || required.every((k) => typeof k !== 'string' || (tile.args[k] !== undefined && tile.args[k] !== null && tile.args[k] !== ''));
  };

  const add = coerceLiveBoardTiles(r.add).filter(hasRequired);
  const action: DashboardPlan['action'] = r.action === 'edit' && board ? 'edit' : 'create';
  const tileCount = board?.tiles.length ?? 0;
  const validIndex = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < tileCount;
  const remove = action === 'edit' && Array.isArray(r.remove) ? [...new Set(r.remove.filter(validIndex))] : [];
  const update =
    action === 'edit' && Array.isArray(r.update)
      ? r.update
          .map((u) => (u && typeof u === 'object' ? (u as Record<string, unknown>) : null))
          .filter((u): u is Record<string, unknown> => !!u && validIndex(u.index) && !remove.includes(u.index as number))
          .map((u) => {
            const index = u.index as number;
            const args = u.args && typeof u.args === 'object' && !Array.isArray(u.args) ? (u.args as Record<string, unknown>) : undefined;
            const existing = board!.tiles[index];
            if (args && !hasRequired({ tool: existing.tool, args })) return null;
            return { index, ...(args ? { args } : {}), ...(str(u.label, 60) ? { label: str(u.label, 60) } : {}) };
          })
          .filter((u): u is DashboardPlan['update'][number] => !!u && (u.args !== undefined || u.label !== undefined))
      : [];

  return {
    action,
    name: str(r.name, 60),
    icon: str(r.icon, 8),
    reason: str(r.reason, 160),
    add,
    remove,
    update,
    message: str(r.message, 200) || (action === 'edit' ? 'Updated the board.' : 'Built the board.')
  };
};
