// @vitest-environment jsdom
// A change asked for in chat: it lands on the right board, once, with an Undo, and says what it left alone.
import { beforeEach, describe, expect, it } from 'vitest';
import type { BoardChange } from '../../shared/board/plan';
import { createDashboard, getDashboard, updateDashboard, upsertLiveBoard } from '../customDashboards';
import { applyChatUpdate, canUndoChatUpdate, chatUpdateState, undoChatUpdate } from './chatUpdate';

const desk = (name = 'Desk') =>
  createDashboard(name, '⚡', [
    { tool: 'get_stock', args: { symbol: 'AAPL' }, label: 'Apple', density: 'compact' },
    { tool: 'get_stock', args: { symbol: 'gold' }, label: 'Gold', density: 'compact' },
    { tool: 'get_weather', args: { location: 'Paris' }, label: 'Weather · Paris', density: 'compact' }
  ]);
const labels = (id: string) => getDashboard(id)!.tiles.map((t) => t.label);
const update = (id: string, changes: BoardChange[], board?: string) => ({ id, changes, ...(board ? { board } : {}) });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('a board change from chat', () => {
  it('changes the only board, once, and can be undone', () => {
    const b = desk();
    const u = update('u1', [{ do: 'change', tile: 'the weather', to: 'Porto' }, { do: 'remove', tile: 'gold' }, { do: 'add', tile: { tool: 'my_money', args: {}, view: 'month', density: 'compact', label: 'This month' }, at: 'first' }]);
    expect(applyChatUpdate(u)).toMatchObject({ status: 'applied', receipt: 'Swapped Weather · Paris for Weather · Porto. Added This month. Removed Gold', skipped: [] });
    expect(labels(b.id)).toEqual(['This month', 'Apple', 'Weather · Porto']);
    applyChatUpdate(u); // the message is drawn again, or the chat is opened again
    expect(labels(b.id)).toHaveLength(3);
    expect(canUndoChatUpdate(chatUpdateState('u1'))).toBe(true);
    expect(undoChatUpdate('u1')).toMatchObject({ status: 'undone' });
    expect(labels(b.id)).toEqual(['Apple', 'Gold', 'Weather · Paris']);
    expect(applyChatUpdate(u)).toMatchObject({ status: 'undone' });
    expect(labels(b.id)).toHaveLength(3);
  });

  it('leaves alone what it cannot tell apart, and says so', () => {
    const b = desk();
    expect(applyChatUpdate(update('u2', [{ do: 'remove', tile: 'the stock' }, { do: 'remove', tile: 'the map' }, { do: 'size', tile: 'the weather', size: 'l' }]))).toMatchObject({
      status: 'applied', receipt: 'Resized Weather · Paris', skipped: [{ label: 'the stock', reason: 'more than one tile matches' }, { label: 'the map', reason: 'not on this board' }]
    });
    expect(labels(b.id)).toHaveLength(3);
  });

  it('finds the board by name, uses the open one, and asks when it cannot tell', () => {
    const [a, b] = [desk('Trip · Lisbon'), desk('Work')];
    const change: BoardChange[] = [{ do: 'remove', tile: 'gold' }];
    expect(applyChatUpdate(update('u3', change, 'my Lisbon board'))).toMatchObject({ status: 'applied', boardId: a.id });
    expect(applyChatUpdate(update('u4', change))).toMatchObject({ status: 'which', boards: [{ name: 'Trip · Lisbon' }, { name: 'Work' }] });
    expect(applyChatUpdate(update('u4', change), b.id)).toMatchObject({ status: 'applied', boardId: b.id });
    localStorage.setItem('ds.dashboards.active.v1', b.id);
    expect(applyChatUpdate(update('u5', [{ do: 'remove', tile: 'apple' }]))).toMatchObject({ status: 'applied', boardId: b.id });
  });

  it('does not touch a locked board, and works once it is unlocked', () => {
    const b = desk();
    updateDashboard(b.id, { locked: true });
    const u = update('u6', [{ do: 'remove', tile: 'gold' }]);
    expect(applyChatUpdate(u)).toMatchObject({ status: 'none', retry: true });
    expect(labels(b.id)).toHaveLength(3);
    updateDashboard(b.id, { locked: false });
    expect(applyChatUpdate(u)).toMatchObject({ status: 'applied', receipt: 'Removed Gold' });
  });
});

describe('whose tiles chat makes', () => {
  it('marks what was asked for as the person’s, swaps and new subjects too', () => {
    const { board } = upsertLiveBoard({ key: 'desk', name: 'Desk', tiles: ['NVDA', 'AMD', 'TSM'].map((symbol) => ({ tool: 'get_stock', args: { symbol }, label: symbol, density: 'compact' as const })) });
    const state = applyChatUpdate(update('u7', [
      { do: 'add', tile: { tool: 'get_news', args: { query: 'chips' }, label: 'Chip news', density: 'compact' } },
      { do: 'replace', tile: 'AMD', with: { tool: 'get_weather', args: { location: 'Taipei' }, label: 'Taipei', density: 'compact' } },
      { do: 'change', tile: 'TSM', to: 'Intel' }
    ]));
    expect(state.status).toBe('applied');
    expect(getDashboard(board.id)!.tiles.map((t) => t.by)).toEqual(['ai', 'you', 'you', 'you']);
    // Undo gives the AI its own tiles back.
    undoChatUpdate('u7');
    expect(getDashboard(board.id)!.tiles).toEqual(board.tiles);
  });
});
