// @vitest-environment node
// Live boards end to end on the server side: the routing helpers (needsFreshData, liveToolsBlock),
// pin_live_board's coercion + preflight, the trip board plan_trip emits, and the Dashboards
// command-bar planner's validation. No network: tools are fakes.
import { describe, expect, it, vi } from 'vitest';
import { needsFreshData, liveToolsBlock, tripGuidanceBlock, localWallClock, buildContextBlock } from './chat.js';
import { LIVE_BOARD_INTENT, coerceLiveBoardTiles, liveBoardKey, makeLiveBoardTool } from './tools/liveBoard.js';
import { tripLiveBoard } from './tools/travel.js';
import { boardBlock, coercePlannerBoard, parseBoardPlan, plannerSystemPrompt, tileToolCheatsheet, toLegacyPlan } from './dashboardPlanner.js';
import type { PlannerBoard } from '../../../shared/board/plan.js';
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
  it('tells the model to change a board the person has, not to make a second one', () => {
    expect(liveToolsBlock(['pin_live_board'])).toContain('("my board"), call it with mode "update"');
  });
});

describe('when a chat message is about a live board', () => {
  it('hears "my board" and changes to it, as well as wanting to follow something', () => {
    for (const t of ['add bitcoin to my board', 'Remove the weather from my trip board', 'put this on the board', 'what is on my dashboards', 'track NVDA for me', 'keep an eye on the yen']) {
      expect(LIVE_BOARD_INTENT.test(t), t).toBe(true);
    }
  });
  it('leaves other boards alone', () => {
    for (const t of ['prepare slides for my board meeting', 'an email to my board members', 'a storyboard for page 3', 'I have my board exam on Friday', 'cut a wooden board to size']) {
      expect(LIVE_BOARD_INTENT.test(t), t).toBe(false);
    }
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

describe('pin_live_board changing a board the person has', () => {
  const resolve = (names: string[]) => names.map((n) => (n === 'get_stock' ? fakeTool('get_stock', ['symbol'], async (a) => (a.symbol === 'BADX' ? { content: 'none' } : { content: 'q', artifacts: [{ type: 'stock_quote', data: {} }] })) : null)).filter((t): t is ChatTool => !!t);

  it('sends checked changes in the person’s words, each request with its own id, and claims nothing', async () => {
    const run = () => makeLiveBoardTool({}, resolve).execute({ mode: 'update', name: 'Trip · Lisbon', changes: [
      { do: 'change', tile: 'the weather', to: 'Porto' },
      { do: 'replace', tile: 'gold', new_tile: { tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'NVIDIA' } },
      { do: 'add', new_tile: { tool: 'get_stock', args: { symbol: 'BADX' }, label: 'Bad' } },
      { do: 'add', new_tile: { tool: 'my_money', view: 'upcoming' } },
      { do: 'add', new_tile: { tool: 'run_python', args: {} } },
      { do: 'size', tile: 'the news', size: 'enormous' }
    ] });
    const [out, again] = [await run(), await run()];
    const data = out.artifacts![0].data as LiveBoardArtifact;
    expect(data.tiles).toEqual([]);
    expect(data.update).toMatchObject({ board: 'Trip · Lisbon', changes: [{ do: 'change', tile: 'the weather', to: 'Porto' }, { do: 'replace', tile: 'gold', with: { tool: 'get_stock' } }, { do: 'add', tile: { tool: 'my_money', view: 'upcoming', args: {} } }] });
    expect(data.update!.changes).toHaveLength(3);
    expect((again.artifacts![0].data as LiveBoardArtifact).update!.id).not.toBe(data.update!.id);
    expect(out.content).toContain('do not claim it worked');
    expect(out.content).toContain('Bad: no data');
  });

  it('sends nothing when no change makes sense', async () => {
    const out = await makeLiveBoardTool({}, resolve).execute({ mode: 'update', changes: [{ do: 'remove' }] });
    expect(out.artifacts).toBeUndefined();
    expect(out.content).toContain('remove needs tile');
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

  it('builds its tool cheatsheet from the real specs, with the person’s own tiles', () => {
    const sheet = tileToolCheatsheet(resolve);
    expect(sheet).toContain('get_stock(symbol*: string)');
    expect(sheet).toContain('calendar_agenda()');
    expect(sheet).toContain('my_money views month|categories|upcoming|recurring|activity');
    expect(plannerSystemPrompt(sheet)).toContain('Reply with ONLY one JSON object');
  });

  const board: PlannerBoard = {
    name: 'Markets',
    sections: [{ ref: 's1', title: 'Prices' }],
    tiles: [
      { ref: 't1', tool: 'get_stock', args: { symbol: '^GSPC' }, label: 'S&P 500', section: 's1', now: '5,200.10, up 1.4%' },
      { ref: 't2', tool: 'get_news', args: { query: 'markets' }, label: 'News' },
      { ref: 't3', tool: 'my_money', view: 'month', args: {}, label: 'This month' }
    ]
  };
  const parse = (reply: unknown, b: PlannerBoard | null = board, r = resolve) => parseBoardPlan(typeof reply === 'string' ? reply : JSON.stringify(reply), b, r);

  it('turns changes into board ops, keeping only tiles and tools that exist', async () => {
    const plan = await parse(
      '```json\n' +
        JSON.stringify({
          do: 'change',
          changes: [
            { op: 'update', tile: 't1', args: { symbol: '^IXIC' }, label: 'Nasdaq' },
            { op: 'update', tile: 't9', args: { symbol: 'X' } },
            { op: 'remove', tile: 't2' },
            { op: 'add', tool: 'get_stock', args: { symbol: 'gold' }, label: 'Gold', at: 'after t1', section: 's1' },
            { op: 'add', tool: 'my_trip', view: 'packing', args: { destination: 'Porto', cardNumber: 'x' } },
            { op: 'add', tool: 'get_stock', args: {}, label: 'Tesla' },
            { op: 'add', tool: 'delete_everything', args: {}, label: 'Everything' }
          ]
        }) +
        '\n```'
    );
    expect(plan).toMatchObject({
      kind: 'ops',
      ops: [
        { op: 'update', tileId: 't1', args: { symbol: '^IXIC' }, label: 'Nasdaq' },
        { op: 'remove', tileId: 't2' },
        { op: 'add', index: 1, sectionId: 's1', tile: { id: 'new1', tool: 'get_stock', args: { symbol: 'gold' }, size: 's' } },
        { op: 'add', tile: { id: 'new2', tool: 'my_trip', view: 'packing', args: { destination: 'Porto' } } }
      ],
      dropped: [{ label: 'Tesla', reason: 'no symbol given' }, { label: 'Everything', reason: 'not something a board can show' }]
    });
    expect(plan!.kind === 'ops' && plan!.ops).toHaveLength(4);
  });

  it('a replacement with no data leaves the old tile where it is', async () => {
    const noData = (names: string[]) => names.map((n) => (n === 'get_stock' ? fakeTool('get_stock', ['symbol'], async () => ({ content: 'none' })) : tools[n])).filter(Boolean);
    expect(await parse({ do: 'change', changes: [{ op: 'replace', tile: 't2', tool: 'get_stock', args: { symbol: 'ZZZZ' }, label: 'Zed' }] }, board, noData)).toEqual({ kind: 'ops', ops: [], dropped: [{ label: 'Zed', reason: 'no live data right now' }] });
  });

  it('never writes the contents of a tile it cannot see', async () => {
    expect(await parse({ do: 'change', changes: [{ op: 'update', tile: 't3', args: { account: 'x' } }, { op: 'update', tile: 't3', view: 'upcoming' }] })).toMatchObject({ kind: 'ops', ops: [{ op: 'update', tileId: 't3', view: 'upcoming' }] });
  });

  it('drops private contents from the request as well', () => {
    const sent = coercePlannerBoard({ name: 'Mine', tiles: [
      { ref: 't1', tool: 'my_money', args: { account: 'Joint' }, label: 'This month', now: '$4,210 spent' },
      { ref: 't2', tool: 'build_portfolio', args: { holdings: [{ symbol: 'NVDA', shares: 120 }] }, label: 'Portfolio', now: 'Worth $48,900' },
      { ref: 't3', tool: 'get_stock', args: { symbol: 'AAPL' }, label: 'Apple', now: '$204.20' }
    ] });
    const text = boardBlock(sent);
    for (const secret of ['Joint', '4,210', '120', '48,900']) expect(text).not.toContain(secret);
    expect(text).toContain('now: $204.20');
  });

  it('answers only with numbers the board shows', async () => {
    expect(await parse({ do: 'answer', text: 'The S&P 500 is up 1.4% at 5,200.10.', tiles: ['t1', 't8'] })).toEqual({ kind: 'answer', text: 'The S&P 500 is up 1.4% at 5,200.10.', refs: ['t1'] });
    expect(await parse({ do: 'answer', text: 'The S&P 500 is up 3.2%.', tiles: ['t1'] })).toMatchObject({ kind: 'answer', text: 'The tiles on this board do not show that.' });
  });

  it('asks with commands that settle it', async () => {
    expect(await parse({ do: 'ask', question: 'Which news?', options: [{ label: 'Business', command: 'change the news to business' }, { label: 'broken' }] })).toEqual({ kind: 'clarify', question: 'Which news?', options: [{ label: 'Business', command: 'change the news to business' }] });
  });

  it('lays out a new board with sections and a purpose', async () => {
    const plan = await parse({ do: 'create', board: { name: 'Lisbon', icon: '✈️', purpose: { kind: 'trip', subject: 'Lisbon', start: '2027-03-05', end: '2027-03-01' }, tiles: [
      { tool: 'get_weather', args: { location: 'Lisbon' }, label: 'Weather', section: 'There' },
      { tool: 'my_trip', view: 'packing', args: { destination: 'Lisbon' }, section: 'Before' },
      { tool: 'get_weather', args: { location: 'Lisbon' }, label: 'Weather again' },
      { tool: 'get_weather', args: {} }
    ] } }, null);
    expect(plan).toMatchObject({ kind: 'create', board: { name: 'Lisbon', purpose: { kind: 'trip', subject: 'Lisbon', start: '2027-03-05', source: 'ai' }, sections: [{ title: 'There', tiles: [0] }, { title: 'Before', tiles: [1] }], tiles: [{ tool: 'get_weather', size: 'm' }, { tool: 'my_trip', view: 'packing' }] } });
    expect(plan!.kind === 'create' && plan!.board.purpose!.end).toBeFalsy();
  });

  it('with no board open, tiles to add start one; nonsense is null', async () => {
    expect(await parse({ do: 'change', changes: [{ op: 'add', tool: 'get_stock', args: { symbol: 'gold' }, label: 'Gold' }] }, null)).toMatchObject({ kind: 'create', board: { tiles: [{ label: 'Gold' }] } });
    expect(await parse('no json here')).toBeNull();
  });

  it('a tab from before this version still gets the shape it knows', async () => {
    const plan = (await parse({ do: 'change', changes: [{ op: 'remove', tile: 't2' }, { op: 'add', tool: 'get_stock', args: { symbol: 'gold' }, label: 'Gold' }, { op: 'add', tool: 'my_pad' }, { op: 'board', name: 'Metals' }] }))!;
    expect(toLegacyPlan(plan, board)).toEqual({ action: 'edit', name: 'Metals', add: [{ tool: 'get_stock', args: { symbol: 'gold' }, label: 'Gold', density: 'compact' }], remove: [1], update: [], message: 'Updated the board.' });
  });
});

// Keep vi referenced for environments that tree-shake unused imports in typecheck.
void vi;
