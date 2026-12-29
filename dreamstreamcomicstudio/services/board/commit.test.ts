// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDashboard, getDashboard, upsertLiveBoard } from '../customDashboards';
import { boardHistory, commitOps, undoChange } from './commit';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

const make = () =>
  createDashboard('Markets', '📈', [
    { tool: 'get_stock', args: { symbol: 'AAPL' }, label: 'Apple', density: 'compact', size: 's', by: 'you' },
    { tool: 'get_news', args: { topic: 'top' }, label: 'News', density: 'compact' }
  ]);

describe('commitOps', () => {
  it('saves, gives a receipt, and undoes', () => {
    const b = make();
    const done = commitOps(b.id, [{ op: 'remove', tileId: b.tiles[0].id }], { by: 'you' });
    expect(done).toMatchObject({ ok: true, receipt: 'Removed Apple' });
    expect(getDashboard(b.id)?.tiles).toHaveLength(1);
    expect(undoChange(b.id).ok).toBe(true);
    expect(getDashboard(b.id)?.tiles[0]).toMatchObject({ label: 'Apple', size: 's', by: 'you' });
    expect(boardHistory(b.id)).toEqual([]);
  });

  it('says so when the browser refuses the save, and changes nothing', () => {
    const b = make();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(commitOps(b.id, [{ op: 'remove', tileId: b.tiles[0].id }], { by: 'you' })).toMatchObject({ ok: false, reason: 'storage' });
    vi.restoreAllMocks();
    expect(getDashboard(b.id)?.tiles).toHaveLength(2);
  });

  it('keeps the last twenty changes per board', () => {
    const b = make();
    for (let i = 0; i < 25; i++) commitOps(b.id, [{ op: 'board', name: `Name ${i}` }], { by: 'you' });
    expect(boardHistory(b.id)).toHaveLength(20);
    expect(boardHistory(b.id)[0].label).toBe('Renamed the board to Name 24');
  });

  it('brings a removed tile back when the board has filled up since', () => {
    const tile = (symbol: string) => ({ tool: 'get_stock', args: { symbol }, density: 'compact' as const });
    const b = createDashboard('Full', undefined, Array.from({ length: 40 }, (_, i) => tile(`S${i}`)));
    commitOps(b.id, [{ op: 'remove', tileId: b.tiles[0].id }], { by: 'you' });
    const removal = boardHistory(b.id)[0];
    commitOps(b.id, [{ op: 'add', tile: tile('NEW') }], { by: 'you' });
    expect(undoChange(b.id, removal.id).ok).toBe(true);
    expect(getDashboard(b.id)?.tiles).toHaveLength(41);
  });
});

describe('an AI re-pin', () => {
  it('keeps the tiles the person added', () => {
    const tile = (symbol: string) => ({ tool: 'get_stock', args: { symbol }, density: 'compact' as const });
    const { board } = upsertLiveBoard({ key: 'k', name: 'Chips', tiles: [tile('NVDA'), tile('AMD')] });
    commitOps(board.id, [{ op: 'add', tile: { tool: 'get_weather', args: { location: 'Paris' }, density: 'compact' } }], { by: 'you' });
    const again = upsertLiveBoard({ key: 'k', name: 'Chips', tiles: [tile('NVDA'), tile('TSM')] }).board;
    expect(again.tiles.map((t) => t.args.symbol ?? t.args.location)).toEqual(['NVDA', 'TSM', 'Paris']);
  });
});
