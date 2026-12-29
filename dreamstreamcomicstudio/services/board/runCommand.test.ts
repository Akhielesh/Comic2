// @vitest-environment jsdom
// The board bar end to end on the device, with the planner replaced: what is saved, what is said, what is sent.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board, BoardTile, TileSummaries } from '../../shared/board/types';
import type { BoardPlanResult } from '../../shared/board/plan';

const planDashboard = vi.fn();
vi.mock('../chatApi', () => ({ planDashboard: (...a: unknown[]) => planDashboard(...a) }));

import { ApiError } from '../apiClient';
import { createDashboard, getDashboard, listDashboards, updateDashboard } from '../customDashboards';
import { boardHistory } from './commit';
import { runCommand, runOption, type CommandResult } from './runCommand';

const t = (id: string, tool: string, args: Record<string, unknown>, label: string, more: Partial<BoardTile> = {}): BoardTile => ({ id, tool, args, label, density: 'compact', ...more });
const desk = (): Board =>
  createDashboard('Desk', '⚡', [
    t('aapl', 'get_stock', { symbol: 'AAPL' }, 'Apple'),
    t('gold', 'get_stock', { symbol: 'gold' }, 'Gold'),
    t('wx', 'get_weather', { location: 'Paris' }, 'Weather · Paris'),
    t('news', 'get_news', { topic: 'top' }, 'Top headlines')
  ]);
const now = (b: Board) => getDashboard(b.id)!;
const ids = (b: Board) => now(b).tiles.map((x) => x.id);
const run = (text: string, board: Board | null, summaries: TileSummaries = {}) => runCommand(text, { board, summaries });
const plan = (p: BoardPlanResult | Record<string, unknown>) => planDashboard.mockResolvedValueOnce({ plan: p });
const down = () => planDashboard.mockRejectedValue(new ApiError('No model is set up.', 503));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  planDashboard.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe('changes the device understands', () => {
  it('saves the change, says what it did and can undo it, without the planner', async () => {
    const b = desk();
    const res = await run('remove gold', b);
    expect(res).toMatchObject({ kind: 'applied', receipt: 'Removed Gold' });
    expect(ids(b)).toEqual(['aapl', 'wx', 'news']);
    expect(await run('undo', b)).toMatchObject({ kind: 'applied', receipt: 'Undid: Removed Gold' });
    expect(ids(b)).toEqual(['aapl', 'gold', 'wx', 'news']);
    expect(await run('undo', b)).toEqual({ kind: 'answer', text: 'There is nothing to undo on this board.' });
    expect(planDashboard).not.toHaveBeenCalled();
  });

  it('does one clause and names the other', async () => {
    const b = desk();
    expect(await run('remove gold and platinum', b)).toMatchObject({ kind: 'applied', receipt: 'Removed Gold', dropped: [{ label: 'platinum', reason: 'not on this board' }] });
  });

  it('asks before touching a locked board, and unlocks only when told to', async () => {
    const b = desk();
    updateDashboard(b.id, { locked: true });
    const res = await run('remove gold', b);
    expect(res).toMatchObject({ kind: 'clarify', question: 'This board is locked.', options: [{ label: 'Unlock and do it' }] });
    expect(ids(b)).toHaveLength(4);
    if (res.kind === 'clarify') expect(await runOption(res.options[0], { board: now(b), summaries: {} })).toMatchObject({ kind: 'applied', receipt: 'Removed Gold' });
    expect(now(b).locked).toBeFalsy();
  });

  it('a picked answer and the rest of the sentence are one change with one Undo', async () => {
    const b = desk();
    const res = await run('change stock to NVDA; make the news bigger', b);
    if (res.kind !== 'clarify') throw new Error(res.kind);
    expect(await runOption(res.options[0], { board: now(b), summaries: {} })).toMatchObject({ kind: 'applied', receipt: 'Swapped Apple for NVIDIA. Resized Top headlines' });
    expect(boardHistory(b.id)).toHaveLength(1);
  });

  it('says so when the browser will not save, and writes no receipt', async () => {
    const b = desk();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const res = await run('remove gold', b);
    expect(res.kind).toBe('unavailable');
    expect((res as { message: string }).message).toContain('storage is full');
    expect(ids(b)).toHaveLength(4);
  });

  it('points a whole board somewhere else with one receipt', async () => {
    const b = createDashboard('Trip · Lisbon', '✈️', [t('a', 'get_weather', { location: 'Lisbon' }, 'Weather · Lisbon'), t('b', 'get_news', { query: 'Lisbon' }, 'News · Lisbon')], { purpose: { kind: 'trip', subject: 'Lisbon', source: 'you' } });
    expect(await run('make this about Porto', b)).toMatchObject({ kind: 'applied', receipt: 'This board is now about Porto. Changed 2 tiles' });
    expect(now(b)).toMatchObject({ name: 'Trip · Porto', tiles: [{ args: { location: 'Porto' } }, { args: { query: 'Porto' } }] });
  });
});

describe('an edit never makes a board', () => {
  const edits = ['make it pop', 'move that thing somewhere', 'please change the vibe', 'remove tesla', 'make the weather nicer', 'sort these out', 'delete the calendar'];
  it.each(edits)('with the planner down: %s', async (text) => {
    down();
    const b = desk();
    const before = JSON.stringify(now(b));
    const res = await run(text, b);
    expect(['unavailable', 'clarify', 'answer']).toContain(res.kind);
    if (res.kind === 'unavailable') expect(res.message).toContain('These still work: remove, move, resize, swap, rename and undo.');
    expect(JSON.stringify(now(b))).toBe(before);
    expect(listDashboards()).toHaveLength(1);
  });
  it('even when the planner answers with one', async () => {
    const b = desk();
    plan({ kind: 'create', board: { name: 'Pop', tiles: [{ tool: 'get_news', args: { query: 'pop' }, density: 'detailed' }] }, dropped: [] });
    expect(await run('make it pop', b)).toMatchObject({ kind: 'clarify', options: [{ label: 'Make the new board' }] });
    expect(listDashboards()).toHaveLength(1);
  });
  it('and with no board open it says so', async () => {
    down();
    expect((await run('remove gold', null)).kind).toBe('unavailable');
    expect(listDashboards()).toHaveLength(0);
  });
});

describe('new boards', () => {
  it('the first tile starts the first board', async () => {
    expect(await run('add gold', null)).toMatchObject({ kind: 'created', receipt: 'Built Gold with 1 tile' });
  });
  it('the person’s own kinds of board need no planner', async () => {
    const res = await run('a board for my spending', desk());
    expect(res).toMatchObject({ kind: 'created', receipt: 'Built Money with 4 tiles' });
    if (res.kind === 'created') expect(getDashboard(res.boardId)?.tiles.map((x) => [x.tool, x.view])).toEqual([['my_money', 'month'], ['my_money', 'categories'], ['my_money', 'upcoming'], ['my_money', 'recurring']]);
    expect(planDashboard).not.toHaveBeenCalled();
  });
  it('a trip still works when the planner is down', async () => {
    down();
    const res = await run('plan a trip to Lisbon', desk());
    if (res.kind !== 'created') throw new Error(JSON.stringify(res));
    expect(getDashboard(res.boardId)).toMatchObject({ name: 'Trip · Lisbon', purpose: { kind: 'trip', subject: 'Lisbon' } });
  });
  it('builds what the planner laid out, with its sections', async () => {
    plan({ kind: 'create', board: { name: 'Chips', icon: '📈', reason: 'Chip makers.', purpose: { kind: 'markets', source: 'ai' }, sections: [{ title: 'Prices', tiles: [0] }], tiles: [{ tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'NVIDIA', density: 'compact' }, { tool: 'get_news', args: { query: 'chips' }, label: 'News · chips', density: 'detailed' }] }, dropped: [{ label: 'ASML', reason: 'no data right now' }] });
    const res = await run('build me a board about AI chip makers and their supply chain', null);
    expect(res).toMatchObject({ kind: 'created', receipt: 'Built Chips with 2 tiles. Left out ASML (no data right now)' });
    if (res.kind === 'created') {
      const b = getDashboard(res.boardId)!;
      expect(b.sections).toMatchObject([{ title: 'Prices' }]);
      expect(b.tiles[0].sectionId).toBe(b.sections![0].id);
    }
  });
});

describe('the planner', () => {
  it('gets public tiles with their reading, and only the kind and label of private ones', async () => {
    const b = createDashboard('Mine', '⚡', [
      t('aapl', 'get_stock', { symbol: 'AAPL' }, 'Apple'),
      t('mail', 'email_inbox', { box: 'inbox', query: 'from:bank' }, 'Inbox'),
      t('money', 'my_money', { account: 'Joint' }, 'This month', { view: 'month', datasetId: 'ds-1' }),
      t('pf', 'build_portfolio', { holdings: [{ symbol: 'NVDA', shares: 120 }] }, 'Portfolio')
    ]);
    plan({ kind: 'answer', text: 'Apple is up.', refs: ['t1'] });
    const summaries: TileSummaries = {
      aapl: { headline: '$204.20, up 1.4%', state: 'ok', urgency: 0 },
      mail: { headline: '3 unread from your bank', state: 'ok', urgency: 2, private: true },
      money: { headline: '$4,210 spent', state: 'ok', urgency: 1 },
      pf: { headline: 'Worth $48,900', state: 'ok', urgency: 1 }
    };
    expect(await run('is anything interesting happening', b, summaries)).toEqual({ kind: 'answer', text: 'Apple is up.', tileIds: ['aapl'] });
    const sent = planDashboard.mock.calls[0][1];
    expect(sent.tiles[0]).toMatchObject({ ref: 't1', args: { symbol: 'AAPL' }, now: '$204.20, up 1.4%' });
    expect(sent.tiles[1]).toEqual({ ref: 't2', tool: 'email_inbox', args: {}, label: 'Inbox' });
    expect(sent.tiles[2]).toEqual({ ref: 't3', tool: 'my_money', args: {}, label: 'This month', view: 'month' });
    const wire = JSON.stringify(sent);
    for (const secret of ['bank', 'Joint', '4,210', '48,900', '120', 'ds-1']) expect(wire).not.toContain(secret);
  });

  it('applies its changes to the right tiles and reports only what took effect', async () => {
    const b = desk();
    plan({
      kind: 'ops',
      ops: [
        { op: 'remove', tileId: 't2' },
        { op: 'add', tile: { id: 'new1', tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'NVIDIA', density: 'compact' } },
        { op: 'move', tileId: 'new1', toIndex: 0 },
        { op: 'remove', tileId: 't99' }
      ],
      dropped: [{ label: 'Tea prices', reason: 'no such tile kind' }]
    });
    const res = await run('freshen this up with whatever chips people like', b);
    expect(res).toMatchObject({ kind: 'applied', receipt: 'Added NVIDIA. Removed Gold. Moved NVIDIA' });
    expect((res as Extract<CommandResult, { kind: 'applied' }>).dropped?.map((d) => d.reason)).toEqual(['no such tile kind', 'not on this board']);
    expect(now(b).tiles.map((x) => x.label)).toEqual(['NVIDIA', 'Apple', 'Weather · Paris', 'Top headlines']);
  });

  it('cannot overwrite details it was never shown', async () => {
    const b = createDashboard('Mine', '⚡', [t('pf', 'build_portfolio', { holdings: [{ symbol: 'NVDA', shares: 120 }] }, 'Portfolio')]);
    plan({ kind: 'ops', ops: [{ op: 'update', tileId: 't1', args: { holdings: [{ symbol: 'AMD', shares: 1 }] } }], dropped: [] });
    expect((await run('point my portfolio at whatever is good', b)).kind).toBe('answer');
    expect(now(b).tiles[0].args).toEqual({ holdings: [{ symbol: 'NVDA', shares: 120 }] });
  });

  it('still understands a server that answers in the older shape', async () => {
    const b = desk();
    plan({ action: 'edit', add: [{ tool: 'get_stock', args: { symbol: 'silver' }, label: 'Silver', density: 'compact' }], remove: [1], update: [{ index: 2, args: { location: 'Rome' }, label: 'Weather · Rome' }], message: 'I did lots.' });
    expect(await run('freshen this up', b)).toMatchObject({ kind: 'applied', receipt: 'Swapped Weather · Paris for Weather · Rome. Added Silver. Removed Gold' });
  });

  it('cancelling changes nothing', async () => {
    const b = desk();
    const stop = new AbortController();
    planDashboard.mockImplementationOnce(async () => {
      stop.abort();
      return { plan: { kind: 'ops', ops: [{ op: 'remove', tileId: 't1' }], dropped: [] } };
    });
    await expect(runCommand('freshen this up', { board: b, summaries: {}, signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(ids(b)).toHaveLength(4);
  });

  it('says why it could not help', async () => {
    const b = desk();
    planDashboard.mockRejectedValueOnce(new ApiError('limit', 402));
    expect((await run('freshen this up', b)) as { message: string }).toMatchObject({ message: expect.stringContaining('usage is used up') });
    planDashboard.mockRejectedValueOnce(new ApiError('unreachable', 0));
    expect((await run('freshen this up', b)) as { message: string }).toMatchObject({ message: expect.stringContaining('offline') });
  });

  it('offers something simple for a topic when it is down', async () => {
    down();
    expect(await run('quantum computing', desk())).toMatchObject({ kind: 'clarify', options: [{ label: 'Add news about it', command: 'add news about quantum computing' }, { label: 'New board about it' }] });
    expect(listDashboards()).toHaveLength(1);
  });
});
