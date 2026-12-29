import { describe, expect, it } from 'vitest';
import { applyOps, describeOps, invertOps } from './ops';
import { BOARD_LIMITS, type Board, type BoardOp } from './types';

const board = (over: Partial<Board> = {}): Board => ({
  id: 'b',
  name: 'Markets',
  createdAt: '2026-01-01T00:00:00Z',
  tiles: [
    { id: 'a', tool: 'get_stock', args: { symbol: 'AAPL' }, label: 'Apple', density: 'compact' },
    { id: 'b', tool: 'get_weather', args: { location: 'Paris' }, label: 'Weather', density: 'detailed', colSpan: 2, heightPx: 300 },
    { id: 'c', tool: 'get_news', args: { topic: 'top' }, label: 'News', density: 'compact' }
  ],
  ...over
});

let n = 0;
const opts = () => ({ now: '2026-02-02T00:00:00Z', newId: (p: string) => `${p}-${++n}`, by: 'you' as const });
const strip = ({ rev, editedAt, ...rest }: Board) => (void rev, void editedAt, rest);

describe('board ops', () => {
  const cases: Record<string, BoardOp[]> = {
    add: [{ op: 'add', tile: { tool: 'crypto_price', args: { coin: 'bitcoin' }, density: 'compact' }, index: 1 }],
    remove: [{ op: 'remove', tileId: 'b' }],
    update: [{ op: 'update', tileId: 'a', args: { symbol: 'NVDA' }, label: 'NVIDIA' }],
    size: [{ op: 'size', tileId: 'b', size: 'xl', density: 'compact' }],
    move: [{ op: 'move', tileId: 'c', toIndex: 0 }],
    board: [{ op: 'board', name: 'My stocks', icon: '📈', purpose: { kind: 'markets', source: 'you' }, tidy: 'auto' }],
    section: [{ op: 'section_add', id: 's', title: 'Prices', tileIds: ['a', 'c'] }, { op: 'section_update', id: 's', title: 'Quotes', collapsed: true }],
    regroup: [
      { op: 'section_add', id: 's', title: 'One', tileIds: ['a'] },
      { op: 'section_add', id: 't', title: 'Two', tileIds: ['a', 'b'] },
      { op: 'section_remove', id: 't' }
    ],
    several: [{ op: 'remove', tileId: 'a' }, { op: 'add', tile: { tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'NVIDIA', density: 'compact' }, index: 0 }, { op: 'move', tileId: 'b', toIndex: 2 }]
  };
  for (const [name, ops] of Object.entries(cases)) {
    it(`undoes ${name} exactly`, () => {
      const before = board();
      const done = applyOps(before, ops, opts());
      expect(done.rejected).toEqual([]);
      expect(done.board).not.toEqual(before);
      const undone = applyOps(done.board, invertOps(before, done.applied), { ...opts(), by: undefined, restoring: true });
      const { tidy, ...rest } = strip(undone.board);
      expect([undefined, 'suggest']).toContain(tidy);
      expect(rest).toEqual(strip(before));
    });
  }

  it('an undo keeps what was changed after it', () => {
    const before = board();
    const removed = applyOps(before, [{ op: 'remove', tileId: 'b' }], opts());
    const later = applyOps(removed.board, [{ op: 'update', tileId: 'a', args: { symbol: 'NVDA' }, label: 'NVIDIA' }], opts());
    const undone = applyOps(later.board, invertOps(before, removed.applied), { ...opts(), by: undefined, restoring: true });
    expect(undone.board.tiles.map((t) => t.label)).toEqual(['NVIDIA', 'Weather', 'News']);
  });

  it('marks who added a tile, whether or not it came with an id, and says nothing new about one that comes back', () => {
    const tile = { id: 'n', tool: 'get_stock', args: { symbol: 'AMD' }, density: 'compact' as const };
    const by = (o: object) => applyOps(board(), [{ op: 'add', tile }], { ...opts(), ...o }).board.tiles.at(-1)!;
    expect(by({ by: 'ai' })).toMatchObject({ id: 'n', by: 'ai', addedAt: '2026-02-02T00:00:00Z' });
    expect(by({ by: undefined, restoring: true })).toEqual(tile);
  });

  it('makes a tile the person\'s once they point it at something else, and gives it back with Undo', () => {
    const before = board({ tiles: board().tiles.map((t) => ({ ...t, by: 'ai' as const })) });
    const whose = (b: Board) => b.tiles.map((t) => t.by);
    const named = applyOps(before, [{ op: 'update', tileId: 'a', label: 'AAPL' }], opts());
    expect(whose(named.board)).toEqual(['ai', 'ai', 'ai']);
    const turned = applyOps(before, [{ op: 'update', tileId: 'a', args: { symbol: 'NVDA' } }], opts());
    expect(whose(turned.board)).toEqual(['you', 'ai', 'ai']);
    expect(strip(applyOps(turned.board, invertOps(before, turned.applied), { ...opts(), by: undefined, restoring: true }).board)).toEqual(before);
    expect(whose(applyOps(before, [{ op: 'update', tileId: 'a', args: { symbol: 'NVDA' } }], { ...opts(), by: 'ai' }).board)).toEqual(['ai', 'ai', 'ai']);
    expect(applyOps(before, [{ op: 'update', tileId: 'a', args: { symbol: 'AAPL' }, by: 'you' }], opts()).rejected[0].reason).toBe('no_change');
  });

  it('leaves the time of the last edit alone when nobody asked for the change', () => {
    const before = board({ rev: 3, editedAt: '2026-01-05T00:00:00Z' });
    const op: BoardOp = { op: 'move', tileId: 'c', toIndex: 0 };
    expect(applyOps(before, [op], { ...opts(), auto: true }).board).toMatchObject({ rev: 4, editedAt: '2026-01-05T00:00:00Z' });
    expect(applyOps(before, [op], opts()).board).toMatchObject({ rev: 4, editedAt: '2026-02-02T00:00:00Z' });
  });

  it('refuses edits to a locked board but still refreshes it', () => {
    const out = applyOps(board({ locked: true }), [{ op: 'remove', tileId: 'a' }, { op: 'refresh', tileIds: ['a', 'zzz'] }], opts());
    expect(out.rejected.map((r) => r.reason)).toEqual(['locked']);
    expect(out.changedTileIds).toEqual(['a']);
    expect(out.board.rev).toBeUndefined();
  });

  it('refuses duplicates, unknown tiles, no-ops and a full board', () => {
    const same: BoardOp = { op: 'add', tile: { tool: 'get_stock', args: { symbol: 'AAPL' }, density: 'compact' } };
    expect(applyOps(board(), [same], opts()).rejected[0].reason).toBe('duplicate');
    expect(applyOps(board(), [{ ...same, allowDuplicate: true }], opts()).rejected).toEqual([]);
    expect(applyOps(board(), [{ op: 'remove', tileId: 'zzz' }], opts()).rejected[0].reason).toBe('no_such_tile');
    expect(applyOps(board(), [{ op: 'update', tileId: 'a', label: 'Apple' }], opts()).rejected[0].reason).toBe('no_change');
    const full = board({ tiles: Array.from({ length: BOARD_LIMITS.tiles }, (_, i) => ({ id: `t${i}`, tool: 'get_stock', args: { symbol: `S${i}` }, density: 'compact' as const })) });
    expect(applyOps(full, [same], opts()).rejected[0].reason).toBe('limit');
  });

  it('swaps a tile and takes a removal back on a board from before the limit, but adds no more to it', () => {
    const tiles = Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, tool: 'get_stock', args: { symbol: `S${i}` }, density: 'compact' as const }));
    const old = board({ tiles });
    const next: BoardOp = { op: 'add', index: 3, tile: { tool: 'get_stock', args: { symbol: 'AAPL' }, density: 'compact' } };
    const swapped = applyOps(old, [{ op: 'remove', tileId: 't3' }, next], opts());
    expect([swapped.rejected, swapped.board.tiles.length, swapped.board.tiles[3].args.symbol]).toEqual([[], 60, 'AAPL']);
    const back = applyOps(swapped.board, invertOps(old, swapped.applied), { ...opts(), restoring: true });
    expect(back.board.tiles.map((t) => t.id)).toEqual(tiles.map((t) => t.id));
    expect(applyOps(old, [next], opts()).rejected[0].reason).toBe('limit');
  });

  it('asks for a new read only when a tile shows something else', () => {
    expect(applyOps(board(), cases.update, opts()).changedTileIds).toEqual(['a']);
    expect(applyOps(board(), [{ op: 'update', tileId: 'a', label: 'AAPL' }], opts()).changedTileIds).toEqual([]);
    expect(applyOps(board(), cases.size, opts()).changedTileIds).toEqual([]);
    // Resizing needs no reading, but the person still wants to see which tile it was.
    expect(applyOps(board(), cases.size, opts()).touchedTileIds).toEqual(['b']);
  });

  it('writes the receipt from what took effect', () => {
    const say = (ops: BoardOp[], b = board()) => describeOps(b, applyOps(b, ops, opts()).applied);
    expect(say(cases.update)).toBe('Swapped Apple for NVIDIA');
    expect(say(cases.several.slice(0, 2))).toBe('Swapped Apple for NVIDIA');
    expect(say([{ op: 'remove', tileId: 'a' }, { op: 'remove', tileId: 'c' }, { op: 'remove', tileId: 'nope' }])).toBe('Removed Apple and News');
    expect(say([{ op: 'board', name: 'Tokyo' }])).toBe('Renamed the board to Tokyo');
    expect(say([{ op: 'section_add', id: 's', title: 'Prices', tileIds: ['a', 'c'] }])).toBe('Grouped Apple and News into Prices');
    expect(say([{ op: 'remove', tileId: 'nope' }])).toBe('');
  });
});
