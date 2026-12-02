// @vitest-environment node
// Live boards end to end on the server side: the routing helpers (needsFreshData, liveToolsBlock),
// pin_live_board's coercion + preflight, the trip board plan_trip emits, and the Dashboards
// command-bar planner's validation. No network: tools are fakes.
import { describe, expect, it, vi } from 'vitest';
import { needsFreshData, liveToolsBlock, tripGuidanceBlock, localWallClock, buildContextBlock } from './chat.js';
import { coerceLiveBoardTiles, liveBoardKey, makeLiveBoardTool } from './tools/liveBoard.js';
import { tripLiveBoard } from './tools/travel.js';
import { parseDashboardPlan, plannerSystemPrompt, tileToolCheatsheet } from './dashboardPlanner.js';
import type { ChatTool } from './tools/types.js';
import type { ItineraryArtifact, LiveBoardArtifact } from '../../../apiTypes.js';

const fakeTool = (name: string, required: string[], execute: ChatTool['execute']): ChatTool => ({
  name,
  description: `${name}. More text.`,
  parameters: { type: 'object', properties: Object.fromEntries(required.map((k) => [k, { type: 'string' }])), required },
  execute
});
const okCard = (type: string) => async () => ({ content: 'ok', artifacts: [{ type, data: {} }] });

describe('needsFreshData: the web plugin only where freshness is the point', () => {
  it('fires on news, prices, weather, events, a recent year and "still"', () => {
    for (const t of ['latest on the Fed', 'NVDA stock price', 'weather in Lisbon tomorrow', 'who won the match', 'best phones 2026', 'is the Louvre still open late?']) {
      expect(needsFreshData(t), t).toBe(true);
    }
  });
  it('stays off for writing, explaining, planning and code', () => {
    for (const t of ['write me a cover letter for a data engineer role', 'explain how transformers work', 'refactor this function to be async', 'help me plan a study schedule']) {
      expect(needsFreshData(t), t).toBe(false);
    }
  });
});

describe('liveToolsBlock: short, and domain lines only when their tools are present', () => {
  it('is compact and names the tools', () => {
    const block = liveToolsBlock(['web_search', 'read_url', 'render_chart']);
    expect(block).toContain('web_search, read_url, render_chart');
    expect(block.length).toBeLessThan(2400);
    expect(block).not.toContain('calendar_find_free_time');
    expect(block).not.toContain('pin_live_board');
  });
  it('adds the calendar and live-board lines when those tools are on the table', () => {
    const block = liveToolsBlock(['calendar_agenda', 'calendar_find_free_time', 'pin_live_board']);
    expect(block).toContain('calendar_find_free_time');
    expect(block).toContain('pin_live_board');
  });
});

describe('trip guidance: one plan_trip, no widget pile', () => {
  it('asks only when essentials are missing and folds budget/packing into the itinerary', () => {
    const block = tripGuidanceBlock('plan a trip to Lisbon');
    expect(block).toContain('ONE plan_trip itinerary');
    expect(block).toContain('do NOT also call render_packing_list, render_trip_budget');
  });
});

describe('the user context block carries the local wall clock', () => {
  it('renders the time in the user\'s zone next to UTC', () => {
    const now = new Date('2026-12-03T03:30:00Z'); // still Dec 2 in New York
    expect(localWallClock(now, 'America/New_York')).toContain('December 2, 2026');
    const block = buildContextBlock({ now: now.toISOString(), timezone: 'America/New_York' });
    expect(block).toContain("User's local date & time: Wednesday, December 2, 2026");
    expect(localWallClock(now, 'Not/AZone')).toBe('');
  });
});

describe('pin_live_board', () => {
  it('keeps whitelisted tools only, dedupes, caps at 8', () => {
    const tiles = coerceLiveBoardTiles([
      { tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'NVDA' },
      { tool: 'get_stock', args: { symbol: 'NVDA' } },
      { tool: 'run_python', args: { code: 'x' } },
      { tool: 'calendar_agenda', args: {} },
      ...Array.from({ length: 10 }, (_, i) => ({ tool: 'get_news', args: { query: `t${i}` } }))
    ]);
    expect(tiles[0]).toMatchObject({ tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'NVDA', density: 'compact' });
    expect(tiles.filter((t) => t.tool === 'get_stock')).toHaveLength(1);
    expect(tiles.some((t) => t.tool === 'run_python')).toBe(false);
    expect(tiles.some((t) => t.tool === 'calendar_agenda')).toBe(true);
    expect(tiles).toHaveLength(8);
  });

  it('a stable key per board name', () => {
    expect(liveBoardKey('Trip · Lisbon')).toBe('trip-lisbon');
    expect(liveBoardKey('Trip · Lisbon')).toBe(liveBoardKey('trip - lisbon'));
  });

  it('preflights tiles: drops the ones that fail or miss required args, keeps the rest', async () => {
    const tools: Record<string, ChatTool> = {
      get_stock: fakeTool('get_stock', ['symbol'], async (args) => {
        if (args.symbol === 'BADX') throw new Error('unknown symbol');
        return { content: 'q', artifacts: [{ type: 'stock_quote', data: {} }] };
      }),
      get_weather: fakeTool('get_weather', ['location'], okCard('weather')),
      get_news: fakeTool('get_news', [], async () => ({ content: 'none', notice: { level: 'warn', message: 'feed down' } }))
    };
    const resolve = (names: string[]) => names.map((n) => tools[n]).filter(Boolean);
    const tool = makeLiveBoardTool({}, resolve);
    const out = await tool.execute({
      name: 'Chips watch',
      icon: '📈',
      tiles: [
        { tool: 'get_stock', args: { symbol: 'NVDA' } },
        { tool: 'get_stock', args: { symbol: 'BADX' } },
        { tool: 'get_weather', args: {} },
        { tool: 'get_news', args: { query: 'chips' } },
        { tool: 'calendar_agenda', args: {} }
      ]
    });
    const board = out.artifacts?.[0]?.data as LiveBoardArtifact;
    expect(out.artifacts?.[0]?.type).toBe('live_board');
    expect(board.key).toBe('chips-watch');
    expect(board.tiles.map((t) => `${t.tool}:${JSON.stringify(t.args)}`)).toEqual(['get_stock:{"symbol":"NVDA"}', 'calendar_agenda:{}']);
    expect(board.dropped).toHaveLength(3);
    expect(out.content).toContain('missing location');
  });

  it('saves nothing when no tile returns data', async () => {
    const resolve = () => [fakeTool('get_news', [], async () => ({ content: 'none' }))];
    const out = await makeLiveBoardTool({}, resolve).execute({ name: 'X', tiles: [{ tool: 'get_news', args: { query: 'a' } }] });
    expect(out.artifacts).toBeUndefined();
    expect(out.notice?.level).toBe('warn');
  });
});

describe('plan_trip emits a context-aware live board', () => {
  const plan: ItineraryArtifact = {
    title: 'Lisbon long weekend',
    destination: 'Lisbon, Portugal',
    startDate: '2026-12-20',
    currency: 'EUR',
    days: [
      {
        label: 'Day 1',
        date: '2026-12-20',
        stops: [
          { name: 'Fly to Lisbon', kind: 'flight', transport: { mode: 'flight', code: 'TP 202', from: 'JFK', to: 'LIS', depart: '08:15' } },
          { name: 'Belém Tower', kind: 'sight', lat: 38.69, lng: -9.21 },
          { name: 'Tram 28', kind: 'transit' },
          { name: 'Metro to Baixa', kind: 'train' }
        ]
      }
    ]
  };
  it('weather, map, flight, FX, transit, news and food — keyed by destination', () => {
    const board = tripLiveBoard(plan)!;
    expect(board.key).toBe('trip-lisbon');
    const tools = board.tiles.map((t) => t.tool);
    expect(tools).toEqual(['get_weather', 'show_map', 'get_flight_status', 'convert_currency', 'find_places', 'get_news', 'find_places']);
    expect(board.tiles.find((t) => t.tool === 'get_flight_status')?.args).toEqual({ flightNumber: 'TP202' });
    expect(board.tiles.find((t) => t.tool === 'convert_currency')?.args).toMatchObject({ from: 'USD', to: 'EUR' });
  });
  it('a domestic trip without flights stays lean', () => {
    const board = tripLiveBoard({ title: 'Austin', destination: 'Austin, TX', currency: 'USD', days: [{ stops: [{ name: 'Zilker Park', kind: 'sight' }] }] })!;
    expect(board.tiles.map((t) => t.tool)).toEqual(['get_weather', 'get_news', 'find_places']);
  });
});

describe('the Dashboards planner', () => {
  const tools: Record<string, ChatTool> = {
    get_stock: fakeTool('get_stock', ['symbol'], okCard('stock_quote')),
    get_weather: fakeTool('get_weather', ['location'], okCard('weather')),
    get_news: fakeTool('get_news', [], okCard('news_results'))
  };
  const resolve = (names: string[]) => names.map((n) => tools[n]).filter(Boolean);

  it('builds its tool cheatsheet from the real specs', () => {
    const sheet = tileToolCheatsheet(resolve);
    expect(sheet).toContain('get_stock(symbol*: string)');
    expect(sheet).toContain('calendar_agenda()');
    expect(plannerSystemPrompt(sheet)).toContain('Reply with ONLY a JSON object');
  });

  it('validates a create plan: drops unknown tools and tiles missing required args', () => {
    const plan = parseDashboardPlan(
      JSON.stringify({
        action: 'create',
        name: 'Chips',
        icon: '📈',
        add: [
          { tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'NVDA' },
          { tool: 'get_stock', args: {} },
          { tool: 'delete_everything', args: {} },
          { tool: 'get_news', args: { query: 'chips' }, size: 'detailed' }
        ],
        message: 'Built it.'
      }),
      null,
      resolve
    )!;
    expect(plan.action).toBe('create');
    expect(plan.add.map((t) => t.tool)).toEqual(['get_stock', 'get_news']);
    expect(plan.add[1].density).toBe('detailed');
  });

  it('validates an edit plan against the current board', () => {
    const board = { name: 'Markets', tiles: [{ tool: 'get_stock', args: { symbol: '^GSPC' } }, { tool: 'get_news', args: { query: 'markets' } }] };
    const plan = parseDashboardPlan(
      '```json\n{"action":"edit","update":[{"index":0,"args":{"symbol":"^IXIC"},"label":"Nasdaq"},{"index":7,"args":{}}],"remove":[1,9],"add":[{"tool":"get_stock","args":{"symbol":"gold"}}],"message":"Swapped."}\n```',
      board,
      resolve
    )!;
    expect(plan.action).toBe('edit');
    expect(plan.update).toEqual([{ index: 0, args: { symbol: '^IXIC' }, label: 'Nasdaq' }]);
    expect(plan.remove).toEqual([1]);
    expect(plan.add.map((t) => t.args)).toEqual([{ symbol: 'gold' }]);
  });

  it('an edit with no current board becomes a create; garbage is null', () => {
    expect(parseDashboardPlan('{"action":"edit","add":[]}', null, resolve)?.action).toBe('create');
    expect(parseDashboardPlan('no json here', null, resolve)).toBeNull();
  });
});

// Keep vi referenced for environments that tree-shake unused imports in typecheck.
void vi;
