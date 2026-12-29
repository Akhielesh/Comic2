// The board bar's on-device commands: what each phrase does to one ordinary board. Every phrase that used to
// build a junk board of news and videos is here, with what it must do now.
import { describe, expect, it } from 'vitest';
import type { Board, BoardOp, BoardTile, TileSummaries } from '../../shared/board/types';
import { applyOps, describeOps } from '../../shared/board/ops';
import { isCreateSentence, isEditSentence, parseLocal, type GrammarContext, type LocalCommand } from './commandGrammar';

const NOW = new Date('2026-12-28T09:00:00');
const tile = (id: string, tool: string, args: Record<string, unknown>, label: string, more: Partial<BoardTile> = {}): BoardTile => ({ id, tool, args, label, density: 'compact', ...more });

const DESK: Board = {
  id: 'b1',
  name: 'Desk',
  createdAt: '2026-01-01T00:00:00Z',
  tiles: [
    tile('aapl', 'get_stock', { symbol: 'AAPL' }, 'Apple'),
    tile('spx', 'get_stock', { symbol: '^GSPC' }, 'S&P 500'),
    tile('gold', 'get_stock', { symbol: 'gold' }, 'Gold'),
    tile('wx', 'get_weather', { location: 'Paris' }, 'Weather · Paris', { density: 'detailed' }),
    tile('news', 'get_news', { topic: 'top' }, 'Top headlines', { density: 'detailed', by: 'you', addedAt: '2026-03-03T10:00:00Z' }),
    tile('btc', 'crypto_price', { coin: 'bitcoin' }, 'Bitcoin')
  ]
};
const TRIP: Board = {
  id: 'b2',
  name: 'Trip · Lisbon',
  reason: 'Planning a trip to Lisbon.',
  purpose: { kind: 'trip', subject: 'Lisbon', source: 'you' },
  createdAt: '2026-01-01T00:00:00Z',
  tiles: [
    tile('wx', 'get_weather', { location: 'Lisbon, Portugal' }, 'Weather · Lisbon'),
    tile('eat', 'find_places', { query: 'ramen', near: 'Lisbon' }, 'Ramen near Lisbon'),
    tile('map', 'show_map', { places: ['Belém Tower', 'Alfama'] }, 'Map · Lisbon'),
    tile('fx', 'exchange_rate', { from: 'USD', to: 'EUR' }, 'USD → EUR'),
    tile('news', 'get_news', { query: 'Lisbon' }, 'News · Lisbon'),
    tile('pack', 'my_trip', { destination: 'Lisbon' }, 'Packing list · Lisbon', { view: 'packing' }),
    tile('days', 'my_trip', {}, 'Lisbon days', { view: 'timeline', datasetId: 'd1' })
  ]
};

let n = 0;
const ctx = (more: GrammarContext = {}): GrammarContext => ({ now: NOW, newId: (p) => `${p}-${(n += 1)}`, ...more });
const run = (text: string, board: Board | null = DESK, more?: GrammarContext) => {
  n = 0;
  return parseLocal(text, board, ctx(more));
};
/** The board after a command, as "label" per tile, plus its receipt. */
const after = (text: string, board: Board = DESK, more?: GrammarContext) => {
  const out = run(text, board, more);
  if (out.kind !== 'ops') throw new Error(`${text}: ${JSON.stringify(out)}`);
  const res = applyOps(board, out.ops, { now: NOW.toISOString(), newId: (p) => p, by: 'you' });
  expect(res.rejected, text).toEqual([]);
  return { board: res.board, receipt: describeOps(board, res.applied), ids: res.board.tiles.map((t) => t.id), labels: res.board.tiles.map((t) => t.label), notes: out.notes, ops: out.ops };
};
const added = (text: string, board: Board = DESK, more?: GrammarContext) =>
  after(text, board, more).ops.filter((o): o is Extract<BoardOp, { op: 'add' }> => o.op === 'add').map((o) => ({ tool: o.tile.tool, args: o.tile.args, view: o.tile.view, label: o.tile.label }));

describe('taking tiles off', () => {
  it.each([
    ['remove the weather', ['wx']],
    ['delete bitcoin', ['btc']],
    ['hide the news', ['news']],
    ['remove gold', ['gold']],
    ['please remove the gold tile', ['gold']],
    ['can you get rid of the S&P', ['spx']],
    ['drop apple and gold', ['aapl', 'gold']],
    ['take off the crypto', ['btc']],
    ['remove the first one', ['aapl']],
    ['delete the last tile', ['btc']],
    ['remove all the stocks', ['aapl', 'spx', 'gold']],
    ['remove the first two', ['aapl', 'spx']],
    ['remove everything except the news', ['aapl', 'spx', 'gold', 'wx', 'btc']],
    ['Remove the news tile', ['news']],
    ['stop showing the news', ['news']],
    ['no more news', ['news']],
    ["I don't need the news anymore", ['news']]
  ])('%s', (text, gone) => {
    expect(after(text).ids).toEqual(DESK.tiles.map((t) => t.id).filter((id) => !gone.includes(id)));
  });

  it('asks which one when several match, and never takes them all by itself', () => {
    const out = run('remove the stock');
    expect(out).toMatchObject({ kind: 'clarify', question: 'Remove which one?' });
    if (out.kind === 'clarify') expect(out.options.map((o) => o.label)).toEqual(['Apple', 'S&P 500', 'Gold', 'All 3']);
  });

  it('says so when there is no such tile, and changes nothing', () => {
    expect(run('remove the calendar')).toEqual({ kind: 'miss', message: 'There is no calendar tile on this board.', ops: [], notes: [] });
    expect(run('remove tesla')).toMatchObject({ kind: 'miss', message: 'Nothing on this board matches “tesla”.' });
  });

  it('removes what is there and names what is not', () => {
    const out = after('remove gold and platinum');
    expect(out.ids).not.toContain('gold');
    expect(out.notes).toEqual([{ label: 'platinum', reason: 'not on this board' }]);
  });

  it('never deletes the board', () => {
    expect(run('delete this board').kind).toBe('answer');
  });
});

describe('adding', () => {
  it.each<[string, { tool: string; args?: Record<string, unknown>; view?: string }[]]>([
    ['add gold and silver', [{ tool: 'get_stock', args: { symbol: 'gold' } }, { tool: 'get_stock', args: { symbol: 'silver' } }]],
    ['add weather tokyo and paris', [{ tool: 'get_weather', args: { location: 'Tokyo' } }, { tool: 'get_weather', args: { location: 'Paris' } }]],
    ['add the tokyo and madrid weather', [{ tool: 'get_weather', args: { location: 'Tokyo' } }, { tool: 'get_weather', args: { location: 'Madrid' } }]],
    ['add apple and tesla', [{ tool: 'get_stock', args: { symbol: 'AAPL' } }, { tool: 'get_stock', args: { symbol: 'TSLA' } }]],
    ['add NVDA', [{ tool: 'get_stock', args: { symbol: 'NVDA' } }]],
    ['track rivian', [{ tool: 'get_stock', args: { symbol: 'RIVN' } }]],
    ['pin ethereum', [{ tool: 'crypto_price', args: { coin: 'ethereum' } }]],
    ['add eur', [{ tool: 'exchange_rate', args: { from: 'USD', to: 'EUR' } }]],
    ['add gbp to inr', [{ tool: 'exchange_rate', args: { from: 'GBP', to: 'INR' } }]],
    ['watch the news', [{ tool: 'get_news', args: { topic: 'top' } }]],
    ['add news about cats and dogs', [{ tool: 'get_news', args: { query: 'cats and dogs' } }]],
    ['add a note', [{ tool: 'my_pad', view: 'note' }]],
    ['add a checklist', [{ tool: 'my_pad', view: 'checklist' }]],
    ['add countdown to 14 March', [{ tool: 'my_pad', view: 'countdown', args: { title: '14 march', at: '2027-03-14' } }]],
    ['add a countdown to my exam on March 14', [{ tool: 'my_pad', view: 'countdown', args: { title: 'Exam', at: '2027-03-14' } }]],
    ['add calendar', [{ tool: 'calendar_agenda', args: { view: 'agenda' } }]],
    ['add the economic calendar', [{ tool: 'get_econ_calendar' }]],
    ['add my email', [{ tool: 'email_inbox', args: { box: 'inbox' } }]],
    ['show my important emails', [{ tool: 'important_mail' }]],
    ['track my spending', [{ tool: 'my_money', view: 'month' }]],
    ['track my spending this month', [{ tool: 'my_money', view: 'month' }]],
    ['add my budget', [{ tool: 'my_money', view: 'month' }]],
    ['add upcoming bills', [{ tool: 'my_money', view: 'upcoming' }]],
    ['add my subscriptions', [{ tool: 'my_money', view: 'recurring' }]],
    ['a packing list for Lisbon', [{ tool: 'my_trip', view: 'packing', args: { destination: 'Lisbon' } }]],
    ['plan my studying', [{ tool: 'my_study', view: 'next' }]],
    ['add flashcards', [{ tool: 'my_study', view: 'cards' }]],
    ['add a meal plan and a shopping list', [{ tool: 'my_kitchen', view: 'week' }, { tool: 'my_kitchen', view: 'shopping' }]],
    ['add my habits', [{ tool: 'my_habits', view: 'today' }]],
    ['add my portfolio', [{ tool: 'my_holdings', view: 'summary' }]],
    ['add fear and greed', [{ tool: 'get_market_sentiment' }]],
    ['add directions from home to Dulles Airport', [{ tool: 'get_directions', args: { from: 'home', to: 'Dulles Airport' } }]],
    ['coffee near Shibuya', [{ tool: 'find_places', args: { query: 'coffee', near: 'Shibuya' } }]],
    ['add flight UA2402', [{ tool: 'get_flight_status', args: { flightNumber: 'UA2402' } }]],
    ['compare nvidia, amd and intel', [{ tool: 'compare_stocks', args: { symbols: ['NVDA', 'AMD', 'INTC'] } }]],
    ['add snake', [{ tool: 'play_game', args: { game: 'snake' } }]],
    ['https://youtu.be/dQw4w9WgXcQ', [{ tool: 'embed', args: { url: 'https://youtu.be/dQw4w9WgXcQ' } }]]
  ])('%s', (text, want) => {
    const got = added(text, { ...DESK, tiles: [] });
    expect(got).toHaveLength(want.length);
    want.forEach((w, i) => expect(got[i]).toMatchObject(w));
  });

  it('puts it where asked', () => {
    expect(after('add silver next to gold').ids.indexOf('tile-1')).toBe(3);
    expect(after('add NVDA at the top').ids[0]).toBe('tile-1');
  });

  it('never reads a plain word as a ticker', () => {
    for (const text of ['add calm', 'add now', 'track lunch', 'add more stocks', 'add cat']) {
      const out = run(text);
      const tools = out.kind === 'ops' ? out.ops.map((o) => (o.op === 'add' ? o.tile.tool : o.op)) : [];
      expect(tools, text).not.toContain('get_stock');
    }
  });

  it('points at a tile that is already there', () => {
    expect(run('add gold')).toMatchObject({ kind: 'answer', tileIds: ['gold'] });
  });

  it('asks for the place when the weather has none, and uses the board’s own when it has one', () => {
    expect(run('add the weather', { ...DESK, tiles: [] }, { places: ['Tokyo'] })).toMatchObject({ kind: 'clarify', question: 'Weather for which place?', fill: 'add weather in ', options: [{ label: 'Tokyo' }] });
    const trip = { ...TRIP, tiles: TRIP.tiles.filter((t) => t.tool !== 'get_weather') };
    expect(added('add the weather', trip)[0]).toMatchObject({ tool: 'get_weather', args: { location: 'Lisbon' } });
  });
});

describe('sizes', () => {
  const size = (text: string, id: string) => after(text).board.tiles.find((t) => t.id === id)?.size;
  it.each([
    ['make the weather bigger', 'wx', 'l'],
    ['make the first one bigger', 'aapl', 'm'],
    ['make apple a lot bigger', 'aapl', 'l'],
    ['shrink the news', 'news', 'm'],
    ['make the news full width', 'news', 'xl'],
    ['make the weather compact', 'wx', 's'],
    ['weather bigger', 'wx', 'l'],
    ['enlarge gold', 'gold', 'm'],
    ['set the weather to large', 'wx', 'l']
  ])('%s', (text, id, want) => expect(size(text, id)).toBe(want));

  it('two in one sentence', () => {
    const b = after('make the weather bigger and the news smaller').board;
    expect([b.tiles[3].size, b.tiles[4].size]).toEqual(['l', 'm']);
  });
  it('"it" is the tile last touched', () => {
    expect(after('make it bigger', DESK, { lastTouchedTileId: 'gold' }).receipt).toBe('Resized Gold');
    expect(run('make it bigger').kind).toBe('clarify');
  });
});

describe('order', () => {
  it.each([
    ['move news to the top', ['news', 'aapl', 'spx', 'gold', 'wx', 'btc']],
    ['put weather first', ['wx', 'aapl', 'spx', 'gold', 'news', 'btc']],
    ['weather first', ['wx', 'aapl', 'spx', 'gold', 'news', 'btc']],
    ['move apple to the bottom', ['spx', 'gold', 'wx', 'news', 'btc', 'aapl']],
    ['put bitcoin before the weather', ['aapl', 'spx', 'gold', 'btc', 'wx', 'news']],
    ['move apple after gold', ['spx', 'gold', 'aapl', 'wx', 'news', 'btc']],
    ['move gold up', ['aapl', 'gold', 'spx', 'wx', 'news', 'btc']],
    ['move the news and the weather to the top', ['news', 'wx', 'aapl', 'spx', 'gold', 'btc']],
    ['move bitcoin to position 2', ['aapl', 'btc', 'spx', 'gold', 'wx', 'news']],
    ['swap the weather and the news', ['aapl', 'spx', 'gold', 'news', 'wx', 'btc']],
    ['sort by name', ['aapl', 'btc', 'gold', 'spx', 'news', 'wx']]
  ])('%s', (text, ids) => expect(after(text).ids).toEqual(ids));

  it('sorts by numbers the tiles carry, and says so when none do', () => {
    const summaries: TileSummaries = { gold: { headline: '$4,000', value: 4000, changePct: 0.2, state: 'ok', urgency: 0 }, aapl: { headline: '$204', value: 204, changePct: 1.4, state: 'ok', urgency: 0 } };
    expect(after('sort by price', DESK, { summaries }).ids.slice(0, 2)).toEqual(['gold', 'aapl']);
    expect(after('sort by change', DESK, { summaries: { ...summaries, gold: { ...summaries.gold, changePct: 3 } } }).ids[0]).toBe('gold');
    expect(run('sort by price')).toMatchObject({ kind: 'answer' });
  });
});

describe('names, groups and the rest', () => {
  it.each([
    ['rename this to Work', 'Work'],
    ['rename this board to Food and Drink', 'Food and Drink'],
    ['call this board Work', 'Work'],
    ['change the name to My desk', 'My desk']
  ])('%s', (text, name) => expect(after(text).board.name).toBe(name));

  it('renames one tile', () => {
    expect(after('rename gold to Bullion').labels).toContain('Bullion');
    expect(after('call the first one Fruit').labels[0]).toBe('Fruit');
  });

  it('groups tiles into sections', () => {
    const b = after('group news and weather into a section called Morning').board;
    expect(b.sections).toMatchObject([{ title: 'Morning' }]);
    expect(b.tiles.filter((t) => t.sectionId === b.sections![0].id).map((t) => t.id)).toEqual(['wx', 'news']);
    expect(after('split into sections').board.sections?.map((s) => s.title)).toEqual(['Markets', 'Places', 'News and video']);
  });

  it('refreshes', () => {
    expect(after('refresh everything').ops).toEqual([{ op: 'refresh', tileIds: DESK.tiles.map((t) => t.id) }]);
    expect(after('refresh the news').ops).toEqual([{ op: 'refresh', tileIds: ['news'] }]);
  });

  it.each<[string, LocalCommand]>([
    ['undo', { kind: 'undo' }],
    ['undo that', { kind: 'undo' }],
    ['lock this board', { kind: 'lock', locked: true }],
    ['unlock', { kind: 'lock', locked: false }]
  ])('%s', (text, want) => expect(run(text)).toEqual(want));

  it('says why a tile is here', () => {
    expect(run('why is the news here')).toMatchObject({ kind: 'answer', tileIds: ['news'] });
    expect((run('why is the news here?') as { text: string }).text).toContain('You added Top headlines on');
    expect(run('why is this here', DESK, { lastTouchedTileId: 'gold' })).toMatchObject({ kind: 'answer', tileIds: ['gold'] });
    expect(run('why is this here').kind).toBe('clarify');
  });

  it('answers from a tile only when the tile has a reading', () => {
    const summaries: TileSummaries = { gold: { headline: '$4,000, up 0.2%', state: 'ok', urgency: 0 } };
    expect(run('how is gold doing?', DESK, { summaries })).toEqual({ kind: 'answer', text: 'Gold: $4,000, up 0.2%.', tileIds: ['gold'] });
    expect(run('how is gold doing?').kind).toBe('miss');
  });
});

describe('changing one tile', () => {
  it('asks which stock instead of overwriting all three', () => {
    const out = run('change stock to NVDA');
    expect(out).toMatchObject({ kind: 'clarify', question: 'Which one should become NVIDIA?' });
    if (out.kind === 'clarify') {
      expect(out.options.map((o) => o.label)).toEqual(['Apple', 'S&P 500', 'Gold', 'Add NVIDIA instead']);
      expect(out.options[0].ops).toEqual([{ op: 'update', tileId: 'aapl', args: { symbol: 'NVDA' }, label: 'NVIDIA' }]);
    }
  });
  it.each([
    ['swap AAPL for NVDA', 'Swapped Apple for NVIDIA'],
    ['change the weather to Porto', 'Swapped Weather · Paris for Weather · Porto'],
    ['actually change the weather to Porto', 'Swapped Weather · Paris for Weather · Porto'],
    ['change news to AI chips', 'Swapped Top headlines for News · AI chips'],
    ['switch crypto to solana', 'Swapped Bitcoin for Solana'],
    ['use silver instead of gold', 'Swapped Gold for Silver'],
    ['replace bitcoin with tesla', 'Swapped Bitcoin for Tesla'],
    ['swap the S&P for the Nasdaq and add silver', 'Swapped S&P 500 for Nasdaq Composite. Added Silver']
  ])('%s', (text, receipt) => expect(after(text).receipt).toBe(receipt));

  it('a swap to another kind of tile keeps its place', () => {
    expect(after('replace gold with bitcoin and tesla'.replace('bitcoin', 'ethereum')).labels.slice(2, 4)).toEqual(['Ethereum', 'Tesla']);
  });
});

describe('pointing the whole board somewhere else', () => {
  it('moves every tile that is about the old place, and leaves the person’s own trip alone', () => {
    const { board } = after('make this about Tokyo', TRIP);
    expect(board).toMatchObject({ name: 'Trip · Tokyo', reason: 'Planning a trip to Tokyo.', purpose: { kind: 'trip', subject: 'Tokyo' } });
    expect(board.tiles.map((t) => [t.id, t.args, t.label])).toEqual([
      ['wx', { location: 'Tokyo' }, 'Weather · Tokyo'],
      ['eat', { query: 'ramen', near: 'Tokyo' }, 'Ramen near Tokyo'],
      ['map', { places: ['Tokyo'] }, 'Map · Tokyo'],
      ['fx', { from: 'USD', to: 'JPY' }, 'USD → JPY'],
      ['news', { query: 'Tokyo' }, 'News · Tokyo'],
      ['pack', { destination: 'Tokyo' }, 'Packing list · Tokyo'],
      ['days', {}, 'Lisbon days']
    ]);
  });
  it.each(['switch this board to Porto', 'change the city to Porto', 'swap Lisbon for Porto', 'same but for Porto'])('%s', (text) => expect(after(text, TRIP).board.name).toBe('Trip · Porto'));

  it('does not guess when the board has no one subject', () => {
    expect(run('make this about Lisbon')).toMatchObject({ kind: 'miss' });
  });
  it('a company board follows a new company', () => {
    const board: Board = { ...DESK, name: 'Apple watch', tiles: [tile('a', 'get_stock', { symbol: 'AAPL' }, 'Apple'), tile('b', 'get_news', { query: 'Apple' }, 'News · Apple')] };
    expect(after('make this about nvidia', board).board).toMatchObject({ name: 'NVIDIA watch', tiles: [{ args: { symbol: 'NVDA' } }, { args: { query: 'NVIDIA' } }] });
  });
});

describe('new boards', () => {
  it.each(['build me a study dashboard for machine learning', 'a board for my Tokyo trip', 'plan a trip to Lisbon', 'my Tokyo trip next month', 'new board called Chips with NVDA and AMD', 'A morning briefing: weather here, my calendar, top headlines'])('%s is one', (text) => {
    expect(isCreateSentence(text)).toBe(true);
    expect(run(text).kind).toBe('create');
  });
  it.each(['rename this to Work', 'add a note', 'make this board about Lisbon', 'show my board', 'add my trip budget', 'make the board bigger', 'plan my studying', 'quantum computing', 'remove the weather from my dashboard'])('%s is not', (text) => {
    expect(isCreateSentence(text)).toBe(false);
  });
  it('builds a listed board and a personal one on the device', () => {
    expect(run('new board called Chips with NVDA, AMD and chip news')).toMatchObject({ kind: 'create', plan: { name: 'Chips', tiles: [{ label: 'NVIDIA' }, { label: 'AMD' }, { label: 'News · chip' }] } });
    expect(run('A markets snapshot: S&P 500, Nasdaq, NVDA, bitcoin and business headlines')).toMatchObject({ kind: 'create', plan: { name: 'Markets snapshot', tiles: { length: 5 } } });
    expect(run('a board for my spending')).toMatchObject({ kind: 'create', plan: { name: 'Money' } });
    expect(run('new board').kind).toBe('clarify');
  });
  it('knows an edit when it sees one', () => {
    for (const text of ['remove gold', 'make the first one bigger', 'sort these out', 'move that thing somewhere', 'please change the vibe', 'show it']) expect(isEditSentence(text), text).toBe(true);
    for (const text of ['quantum computing', 'plan a trip to Lisbon', 'a board about chips']) expect(isEditSentence(text), text).toBe(false);
  });
});

describe('several changes in one sentence', () => {
  it('runs them in order, and a later one sees the earlier', () => {
    expect(after('remove gold, rename this to Work and then move bitcoin to the top')).toMatchObject({ receipt: 'Removed Gold. Moved Bitcoin. Renamed the board to Work' });
    expect(after('add silver and move it to the top').labels[0]).toBe('Silver');
  });
  it('keeps the rest of the sentence behind a question', () => {
    const out = run('remove gold and change stock to NVDA; make the news bigger');
    expect(out).toMatchObject({ kind: 'clarify' });
    if (out.kind === 'clarify') expect(out.options[0]).toMatchObject({ ops: [{ op: 'remove', tileId: 'gold' }, { op: 'update', tileId: 'aapl' }], command: 'make the news bigger' });
  });
});

describe('what it does not understand', () => {
  it.each(['what should I watch', 'how do I add gold', 'whats the weather', 'translate the news to french', 'explain this board', 'make the weather nicer', 'remove the calendar', 'move that thing somewhere', 'remind me to call mum'])('%s never adds a tile', (text) => {
    expect(run(text).kind).toBe('miss');
  });
  it('asks what to show about a place on its own', () => {
    const out = run('add Tokyo');
    expect(out).toMatchObject({ kind: 'clarify', question: 'What about Tokyo?' });
    if (out.kind === 'clarify') expect(out.options.map((o) => o.label)).toEqual(['Weather', 'Map', 'Things to see', 'News']);
  });
  it.each(['make it pop', 'find me something nice', 'the vibes are off', 'add the usual things my dad reads'])('%s changes nothing', (text) => {
    const out = run(text);
    expect(['miss', 'clarify']).toContain(out.kind);
    if (out.kind === 'miss') expect(out.ops ?? []).toEqual([]);
  });
});
