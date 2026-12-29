import { beforeEach, describe, expect, it } from 'vitest';
import { applyOps } from '../../shared/board/ops';
import type { Board, BoardTile, TileSummaries } from '../../shared/board/types';
import type { BoardSignals, TileSignals } from './signals';
import { SUGGESTION_RULES, isRearrangement, liveTileFor, pickForVisit, suggest, touchedTiles } from './suggest';
import { board, says, stock, tile } from './testBoards';

const NOW = new Date('2026-12-28T12:00:00');
const iso = (day: string, time = '09:00') => new Date(`${day}T${time}:00`).toISOString();
const daysAgo = (n: number, h = 12) => new Date(NOW.getTime() - n * 86_400_000 + (h - 12) * 3_600_000).toISOString();
const signals = (more: Partial<BoardSignals> = {}): BoardSignals => ({ visits: [iso('2026-12-28')], tiles: {}, removed: [], dismissed: {}, accepted: {}, shown: {}, ...more });
const used = (more: Partial<TileSignals> = {}): TileSignals => ({ identity: '', firstSeenAt: daysAgo(40), opens: [], refreshes: [], resizes: 0, failures: [], values: [], ...more });

const run = (b: Board, s: TileSummaries = {}, sig = signals(), now = NOW) => suggest(b, s, sig, now, { homeCurrency: 'USD' });
const only = (rule: string, b: Board, s?: TileSummaries, sig?: BoardSignals, now?: Date) => run(b, s, sig, now).filter((x) => x.rule === rule);
const after = (b: Board, ops: Parameters<typeof applyOps>[1]) => applyOps(b, ops, { now: NOW.toISOString(), newId: () => 'new' }).board;

const covered = new Set<string>();
const fires = (rule: string, b: Board, s?: TileSummaries, sig?: BoardSignals, now?: Date) => {
  covered.add(rule);
  const [first] = only(rule, b, s, sig, now);
  expect(first, `${rule} should fire`).toBeDefined();
  return first;
};
const silent = (rule: string, b: Board, s?: TileSummaries, sig?: BoardSignals, now?: Date) => expect(only(rule, b, s, sig, now), `${rule} should stay silent`).toEqual([]);

const trip = (start: string, end: string, tiles: BoardTile[]) => board(tiles, { name: 'Lisbon', purpose: { kind: 'trip', subject: 'Lisbon', start, end, source: 'you' } });

describe('each rule at its threshold', () => {
  it('broken', () => {
    const b = board([tile('get_stock', { symbol: 'ACME' }, { id: 's', label: 'Acme' }), tile('get_news')]);
    const fail = (visits: string[]) => signals({ tiles: { s: used({ failures: visits.map((visit, i) => ({ at: `${i}`, visit })) }) } });
    expect(fires('broken', b, {}, fail(['v1', 'v1', 'v2']))).toMatchObject({ title: 'Remove Acme', ops: [{ op: 'remove', tileId: 's' }] });
    silent('broken', b, {}, fail(['v1', 'v1', 'v1']));
    silent('broken', b, {}, fail(['v1', 'v2']));
    fires('broken', b, { s: says('No quote found for "ACME".', { state: 'error' }) });
    silent('broken', b, { s: says('The service is busy', { state: 'error' }) });
    const typo = board([tile('get_stock', { symbol: 'nvidia' }, { id: 's', label: 'Nvidia' })]);
    expect(fires('broken', typo, { s: says('No quote found for "nvidia".', { state: 'error' }) }).ops).toEqual([{ op: 'update', tileId: 's', args: { symbol: 'NVDA' } }]);
  });

  it('duplicate', () => {
    const b = board([tile('get_stock', { symbol: 'NVDA' }, { id: 'a' }), tile('get_stock', { symbol: 'nvda' }, { id: 'b' }), tile('pinned_artifact', {}, { id: 'c' }), tile('pinned_artifact', {}, { id: 'd' })]);
    expect(only('duplicate', b)).toHaveLength(1);
    expect(fires('duplicate', b).ops).toEqual([{ op: 'remove', tileId: 'b' }]);
    expect(fires('duplicate', b, {}, signals({ tiles: { b: used({ opens: [daysAgo(1)] }) } })).ops).toEqual([{ op: 'remove', tileId: 'a' }]);
    silent('duplicate', board([tile('get_stock', { symbol: 'NVDA' }), tile('get_stock', { symbol: 'AAPL' })]));
  });

  it('trip_soon', () => {
    const tiles = [tile('get_news'), tile('my_trip', {}, { id: 'p', view: 'packing', size: 'm' }), tile('get_weather', { location: 'Lisbon' }, { id: 'w' }), tile('get_flight_status', { flightNumber: 'TP1' }, { id: 'f' })];
    const s = fires('trip_soon', trip('2026-12-31', '2027-01-04', tiles));
    expect(s.title).toBe('Put the flight and weather first');
    expect(s.reason).toBe('Lisbon starts on Thursday. The packing list gets more room too.');
    const next = after(trip('2026-12-31', '2027-01-04', tiles), s.ops);
    expect(next.tiles.map((t) => t.id).slice(0, 2)).toEqual(['f', 'w']);
    expect(next.tiles.find((t) => t.id === 'p')!.size).toBe('l');
    silent('trip_soon', trip('2027-01-01', '2027-01-04', tiles));
    silent('trip_soon', trip('2026-12-28', '2027-01-04', tiles));
    silent('trip_soon', next);
  });

  it('trip_today', () => {
    const tiles = [tile('get_news'), tile('my_trip', {}, { id: 'today', view: 'today' }), tile('get_weather', { location: 'Lisbon' }, { id: 'w' })];
    const s = { today: says('3 stops', { dates: [{ at: '2026-12-28T10:00', label: 'Alfama', kind: 'stop' }, { at: '2026-12-28T15:00', label: 'Belém Tower', kind: 'stop' }] }) };
    const all = only('trip_today', trip('2026-12-27', '2026-12-30', tiles), s);
    expect(all.map((x) => x.title)).toEqual(['Put today at the top', 'Add directions to Belém Tower']);
    fires('trip_today', trip('2026-12-27', '2026-12-30', tiles), s);
    expect(all[1].ops[0]).toMatchObject({ op: 'add', tile: { tool: 'get_directions', args: { from: 'Alfama, Lisbon', to: 'Belém Tower, Lisbon' } } });
    silent('trip_today', trip('2026-12-29', '2026-12-30', tiles), s);
    silent('trip_today', trip('2026-12-20', '2026-12-27', tiles), s);
  });

  it('trip_over', () => {
    const tiles = [tile('my_trip', {}, { view: 'budget' }), tile('get_weather', { location: 'Lisbon' }, { id: 'w' }), tile('get_flight_status', {}, { id: 'f' })];
    expect(fires('trip_over', trip('2026-12-20', '2026-12-25', tiles)).ops[0]).toMatchObject({ op: 'section_add', collapsed: true, tileIds: ['w', 'f'] });
    silent('trip_over', trip('2026-12-20', '2026-12-26', tiles));
    const b = trip('2026-12-20', '2026-12-25', tiles);
    silent('trip_over', after(b, only('trip_over', b)[0].ops));
  });

  it('big_move', () => {
    const b = board([tile('get_stock', { symbol: 'NVDA' }, { id: 'n' }), tile('crypto_price', { coin: 'bitcoin' }, { id: 'c' })]);
    const s = fires('big_move', b, { n: stock('NVDA', 'NVIDIA', -3) });
    // A price nobody has sized shows small on the board, so one step up is medium.
    expect(s).toMatchObject({ title: 'Look closer at NVIDIA', reason: 'It is down 3%. This makes it bigger and adds its news.', when: 'now' });
    expect(s.ops).toMatchObject([{ op: 'size', tileId: 'n', size: 'm' }, { op: 'add', index: 1, tile: { tool: 'get_news', args: { query: 'NVIDIA' } } }]);
    silent('big_move', b, { n: stock('NVDA', 'NVIDIA', -2.9) });
    silent('big_move', b, { c: { ...stock('BTC', 'Bitcoin', 5.9), movers: [{ name: 'Bitcoin', symbol: 'BTC', changePct: 5.9, crypto: true }] } });
    fires('big_move', b, { c: { ...stock('BTC', 'Bitcoin', 6), movers: [{ name: 'Bitcoin', symbol: 'BTC', changePct: 6, crypto: true }] } });
  });

  it('big_move finds something held that has no tile of its own', () => {
    const b = board([tile('my_holdings', {}, { id: 'h' })]);
    const s = fires('big_move', b, { h: says('', { private: true, movers: [{ name: 'Apple', symbol: 'AAPL', changePct: 4.2 }] }) });
    expect(s).toMatchObject({ title: 'Add Apple', reason: 'You hold it and it is up 4.2%.' });
  });

  it('event_near', () => {
    const b = board([tile('get_stock', { symbol: 'ORCL' }, { id: 'o' }), tile('get_news'), tile('get_news', { query: 'x' }), tile('get_earnings_calendar', {}, { id: 'e' })]);
    const on = (day: string) => ({ o: stock('ORCL', 'Oracle', 0), e: says('', { dates: [{ at: day, label: 'Oracle reports earnings', kind: 'earnings' as const, subject: 'ORCL' }] }) });
    const s = fires('event_near', b, on('2027-01-04'));
    expect(s.reason).toBe('Oracle reports on 4 January.');
    expect(after(b, s.ops).tiles.map((t) => t.id)[1]).toBe('e');
    silent('event_near', b, on('2027-01-05'));
    const macro = board([tile('show_macro_tiles', {}, { id: 'm' })]);
    expect(fires('event_near', macro, { m: says('', { dates: [{ at: '2026-12-30', label: 'CPI is updated', kind: 'release' }] }) }).reason).toBe('CPI is updated on Wednesday.');
  });

  it('wet_day', () => {
    const b = trip('2026-12-29', '2027-01-02', [tile('get_weather', { location: 'Lisbon' }, { id: 'w' }), tile('my_trip', {}, { id: 't', view: 'timeline' })]);
    const with_ = (rain: number, stop: object) => ({
      w: says('', { subject: 'Lisbon', forecast: [{ day: '2026-12-30', label: 'Rain likely', rain }] }),
      t: says('', { dates: [{ at: '2026-12-30T10:00', label: 'Sintra', kind: 'stop' as const, ...stop }] })
    });
    const s = fires('wet_day', b, with_(60, { outdoors: true }));
    expect(s).toMatchObject({ reason: '60% chance of rain on Wednesday, the day of Sintra.', when: 'now' });
    expect(s.ops[0]).toMatchObject({ op: 'add', tile: { tool: 'find_places', args: { near: 'Lisbon' } } });
    silent('wet_day', b, with_(59, { outdoors: true }));
    silent('wet_day', b, with_(90, { outdoors: false }));
    const home = { ...b, tiles: [tile('get_weather', { location: 'Oslo' }, { id: 'w' }), b.tiles[1]] };
    silent('wet_day', home, { ...with_(90, { outdoors: true }), w: says('', { subject: 'Oslo', forecast: [{ day: '2026-12-30', label: 'Rain', rain: 90 }] }) });
  });

  it('missing_piece', () => {
    const b = trip('2027-01-10', '2027-01-14', [tile('my_trip', {}, { view: 'timeline' })]);
    expect(only('missing_piece', b).map((x) => x.title)).toEqual(['Add the weather in Lisbon', 'Add USD to EUR']);
    fires('missing_piece', b);
    expect(suggest(b, {}, signals(), NOW, { homeCurrency: 'EUR' }).map((x) => x.subject)).toEqual(['weather']);
    silent('missing_piece', b, {}, signals({ removed: [{ identity: 'get_weather|{"location":"Porto"}||', at: daysAgo(3) }, { identity: 'convert_currency|{}||', at: daysAgo(3) }] }));
    silent('missing_piece', trip('2026-12-20', '2026-12-26', [tile('my_trip')]));
    expect(fires('missing_piece', board([tile('get_stock', { symbol: 'NVDA' }, { label: 'NVIDIA' }), tile('get_stock', { symbol: 'AAPL' }, { label: 'Apple' })])).title).toBe('Add news about NVIDIA and Apple');
    silent('missing_piece', board([tile('get_stock', { symbol: 'NVDA' })]));
  });

  it('used_most', () => {
    const b = board([tile('a'), tile('b'), tile('c'), tile('get_news', {}, { id: 'n', label: 'News' })]);
    const opened = (n: number, ago = 1) => signals({ tiles: { n: used({ opens: Array.from({ length: n }, () => daysAgo(ago)) }) } });
    expect(fires('used_most', b, {}, opened(5))).toMatchObject({ title: 'Move News to the top', ops: [{ op: 'move', tileId: 'n', toIndex: 0 }] });
    silent('used_most', b, {}, opened(4));
    silent('used_most', b, {}, opened(9, 8));
    silent('used_most', board(b.tiles.slice(1)), {}, opened(5));
  });

  it('ignored', () => {
    const b = board([tile('get_news', {}, { id: 'a' }), tile('get_weather', {}, { id: 'b', label: 'Weather' })]);
    const visits = Array.from({ length: 6 }, (_, i) => daysAgo(i * 3));
    const sig = (more: Partial<TileSignals> = {}) => signals({ visits, tiles: { a: used({ opens: [daysAgo(1)], lastTouchAt: daysAgo(1) }), b: used({ firstSeenAt: daysAgo(22), ...more }) } });
    expect(fires('ignored', b, {}, sig())).toMatchObject({ title: 'Make Weather small', ops: [{ op: 'size', tileId: 'b', size: 's' }] });
    silent('ignored', b, {}, sig({ firstSeenAt: daysAgo(20) }));
    silent('ignored', b, {}, sig({ lastTouchAt: daysAgo(10) }));
    silent('ignored', b, {}, { ...sig(), visits: visits.slice(1) });
    // With no opens on record at all, "not opened" would be a guess.
    silent('ignored', b, {}, signals({ visits, tiles: { a: used(), b: used() } }));
  });

  it('budget_over', () => {
    const b = board([tile('get_news'), tile('my_money', {}, { id: 'm', view: 'month', datasetId: 'd' })]);
    const s = fires('budget_over', b, { m: says('', { value: 1600, limit: 2000 }) });
    expect(s).toMatchObject({ reason: '80% of the plan is spent.', when: 'soon' });
    expect(s.ops).toMatchObject([{ op: 'move', tileId: 'm', toIndex: 0 }, { op: 'add', tile: { tool: 'my_money', datasetId: 'd', view: 'upcoming' } }]);
    silent('budget_over', b, { m: says('', { value: 1599, limit: 2000 }) });
    expect(fires('budget_over', b, { m: says('$2,100 of $2,000 spent') })).toMatchObject({ reason: 'You have spent more than you planned.', when: 'now' });
  });

  it('bill_due', () => {
    const b = board([tile('get_news'), tile('my_money', {}, { id: 'u', view: 'upcoming', datasetId: 'd' })]);
    const due = (at: string) => ({ u: says('', { dates: [{ at, label: 'Rent', kind: 'bill' as const }] }) });
    expect(fires('bill_due', b, due('2026-12-31'))).toMatchObject({ reason: 'Rent is due on Thursday.', ops: [{ op: 'move', tileId: 'u', toIndex: 0 }] });
    silent('bill_due', b, due('2027-01-01'));
    silent('bill_due', b, due('2026-12-27'));
  });

  it('exam_near', () => {
    const b = board([tile('get_news'), tile('my_study', {}, { id: 'n', view: 'next', datasetId: 'd' }), tile('my_study', {}, { id: 'c', view: 'cards', datasetId: 'd' })]);
    const on = (at: string) => ({ n: says('', { dates: [{ at, label: 'Biology exam', kind: 'exam' as const }] }) });
    const s = fires('exam_near', b, on('2027-01-04'));
    expect(s.reason).toBe('Biology exam is on 4 January.');
    expect(after(b, s.ops).tiles.map((t) => t.id).slice(0, 2)).toEqual(['c', 'n']);
    silent('exam_near', b, on('2027-01-05'));
  });

  it('time_of_day', () => {
    const b = board([tile('get_news'), tile('get_weather', {}, { id: 'w', label: 'Weather' }), tile('calendar_agenda', {}, { id: 'c', label: 'Agenda' })], { name: 'My day', purpose: { kind: 'day', source: 'you' } });
    const morning = new Date('2026-12-28T08:00:00');
    const mornings = (n: number) => signals({ visits: Array.from({ length: 5 }, (_, i) => iso(`2026-12-${24 + i}`, i >= 5 - n ? '08:00' : '14:00')) });
    const s = fires('time_of_day', b, {}, mornings(3), morning);
    expect(s.title).toBe('Put Agenda and Weather first');
    expect(after(b, s.ops).tiles.map((t) => t.id).slice(0, 2)).toEqual(['c', 'w']);
    silent('time_of_day', b, {}, mornings(2), morning);
    silent('time_of_day', b, {}, mornings(5), new Date('2026-12-28T14:00:00'));
    silent('time_of_day', { ...b, purpose: { kind: 'markets', source: 'you' } }, {}, mornings(5), morning);
  });

  it('frozen_copy', () => {
    const card = (addedAt: string) => board([tile('get_news'), tile('pinned_artifact', {}, { id: 'p', addedAt, size: 'l', snapshot: { type: 'stock_quote', data: { symbol: 'NVDA', name: 'NVIDIA Corporation', price: 1 } } })]);
    const s = fires('frozen_copy', card(daysAgo(15)));
    expect(s).toMatchObject({ title: 'Make NVIDIA live', reason: 'This copy is 15 days old.' });
    expect(after(card(daysAgo(15)), s.ops).tiles[1]).toMatchObject({ tool: 'get_stock', args: { symbol: 'NVDA' }, size: 'l' });
    silent('frozen_copy', card(daysAgo(14)));
    expect(liveTileFor(tile('pinned_artifact', {}, { snapshot: { type: 'weather', data: {} } }))).toBeNull();
    expect(liveTileFor(tile('pinned_artifact', {}, { snapshot: { type: 'poem', data: { a: 1 } } }))).toBeNull();
  });

  it('covers every rule there is', () => {
    expect([...covered].sort()).toEqual([...SUGGESTION_RULES].sort());
  });
});

describe('manners', () => {
  const b = board([tile('get_stock', { symbol: 'NVDA' }, { id: 'n' }), tile('get_stock', { symbol: 'nvda' }, { id: 'n2' })]);
  const s = { n: stock('NVDA', 'NVIDIA', -8) };

  it('says nothing on a locked board, or when suggestions are off', () => {
    expect(run(b, s).length).toBeGreaterThan(0);
    expect(run({ ...b, locked: true }, s)).toEqual([]);
    expect(run({ ...b, tidy: 'off' }, s)).toEqual([]);
  });

  it('leaves out what was turned down, and never offers back what was taken off', () => {
    const key = run(b, s)[0].id;
    expect(run(b, s, signals({ dismissed: { [key]: { n: 1, until: iso('2027-01-05') } } })).map((x) => x.id)).not.toContain(key);
    expect(run(b, s, signals({ dismissed: { [key]: { n: 1, until: iso('2026-12-01') } } })).map((x) => x.id)).toContain(key);
    const removed = signals({ removed: [{ identity: 'get_news|{"query":"NVIDIA"}||', at: daysAgo(2) }] });
    expect(only('big_move', b, s, removed)).toEqual([]);
  });

  it('ranks a rule higher once it was taken twice', () => {
    const plain = only('duplicate', b, s)[0].score;
    expect(only('duplicate', b, s, signals({ accepted: { duplicate: 1 } }))[0].score).toBe(plain);
    expect(only('duplicate', b, s, signals({ accepted: { duplicate: 2 } }))[0].score).toBe(plain + 15);
  });

  it('brings in one new suggestion per visit unless it matters now', () => {
    const make = (id: string, when: 'now' | 'soon' | 'tidy') => ({ id, rule: id, subject: '', title: id, reason: '', ops: [], score: 1, when });
    const all = [make('n', 'now'), make('s1', 'soon'), make('s2', 'soon'), make('t', 'tidy')];
    const visit = signals().visits[0];
    expect(pickForVisit(all, signals()).map((x) => x.id)).toEqual(['n', 's1']);
    // s1 was shown in this visit and turned down: nothing takes its place.
    expect(pickForVisit(all.filter((x) => x.id !== 's1'), signals({ shown: { s1: visit } })).map((x) => x.id)).toEqual(['n']);
    // Next visit: the ones seen before are still there, and one more may join.
    expect(pickForVisit(all, signals({ shown: { s1: daysAgo(2) } })).map((x) => x.id)).toEqual(['n', 's1', 's2']);
  });

  it('only calls a change a rearrangement when nothing is added, removed or retargeted', () => {
    expect(isRearrangement({ ops: [{ op: 'move', tileId: 'a', toIndex: 0 }, { op: 'size', tileId: 'a', size: 's' }] })).toBe(true);
    expect(isRearrangement({ ops: [{ op: 'move', tileId: 'a', toIndex: 0 }, { op: 'remove', tileId: 'a' }] })).toBe(false);
    expect(isRearrangement({ ops: [{ op: 'update', tileId: 'a', args: {} }] })).toBe(false);
    expect(isRearrangement({ ops: [{ op: 'board', name: 'x' }] })).toBe(false);
    expect(isRearrangement({ ops: [] })).toBe(false);
    expect(touchedTiles({ ops: [{ op: 'size', tileId: 'a' }, { op: 'section_add', id: 's', title: 'S', tileIds: ['a', 'b'] }] })).toEqual(['a', 'b']);
  });
});
