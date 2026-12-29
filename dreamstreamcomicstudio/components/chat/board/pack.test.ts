import { describe, expect, it } from 'vitest';
import type { TileSize } from '../../../shared/board/types';
import { fillOf, packTiles, roomAfter, type PackItem, type Placed } from './pack';
import { colsFor, defaultSizeOf, nearestSize, roomSize, sizeOf, spanOf, type BoardCols } from './tileSizes';

const COLS: BoardCols[] = [12, 6, 4, 2];
const items = (...sizes: TileSize[]): PackItem[] => sizes.map((size, i) => ({ id: `t${i}`, size }));
const overlaps = (placed: Placed[]) => {
  const seen = new Set<string>();
  return placed.some((p) => {
    for (let r = p.row; r < p.row + p.h; r += 1)
      for (let c = p.col; c < p.col + p.w; c += 1) {
        if (seen.has(`${r}:${c}`)) return true;
        seen.add(`${r}:${c}`);
      }
    return false;
  });
};
/** A small repeatable generator, so a failure names the board that broke. */
const boards = Array.from({ length: 200 }, (_, seed) => {
  let x = seed * 7919 + 13;
  return items(...Array.from({ length: 1 + (seed % 14) }, () => ((x = (x * 1103515245 + 12345) % 2147483648), (['s', 'm', 'l', 'xl'] as const)[Math.floor(x / 65536) % 4])));
});

describe('packTiles', () => {
  it('fills a mixed board: weather, a stock, news, places, a currency, market mood', () => {
    const sample = ['get_weather', 'get_stock', 'get_news', 'find_places', 'exchange_rate', 'get_market_sentiment'].map((tool, i) => ({ id: `t${i}`, size: defaultSizeOf({ tool }) }));
    for (const cols of COLS) expect(fillOf(packTiles(sample, cols), cols)).toBeGreaterThanOrEqual(0.9);
  });

  it('never overlaps, never leaves the grid, keeps every tile and gives the same answer twice', () => {
    for (const board of boards)
      for (const cols of COLS) {
        const placed = packTiles(board, cols);
        expect(overlaps(placed)).toBe(false);
        expect(placed.every((p) => p.col >= 0 && p.col + p.w <= cols)).toBe(true);
        expect(placed.map((p) => p.id).sort()).toEqual(board.map((t) => t.id).sort());
        expect(packTiles(board, cols)).toEqual(placed);
      }
  });

  it('lists tiles in reading order, so Tab follows the eye', () => {
    for (const board of boards) {
      const placed = packTiles(board, 6);
      expect([...placed].sort((a, b) => a.row - b.row || a.col - b.col)).toEqual(placed);
    }
  });

  it('gives no tile less room than its size asks for', () => {
    for (const board of boards) for (const p of packTiles(board, 6)) {
      const want = spanOf(board.find((t) => t.id === p.id)!.size, 6);
      expect(p.w >= want.w && p.h >= want.h).toBe(true);
    }
  });

  it('only a small tile moves up to fill a hole, and at most four places', () => {
    const order = (...sizes: TileSize[]) => packTiles(items(...sizes), 6).map((p) => p.id);
    expect(order('m', 'xl', 's')).toEqual(['t0', 't2', 't1']);
    expect(order('m', 'xl', 'm')).toEqual(['t0', 't1', 't2']);
    expect(order('m', 'xl', 'xl', 'xl', 'xl', 'xl', 's')[1]).toBe('t1');
  });

  it('a last small tile beside a tall one leaves no gap between them', () => {
    const placed = packTiles(items('m', 'l', 's'), 6);
    expect(placed.find((p) => p.id === 't2')).toMatchObject({ col: 0, row: 1, w: 3 });
  });

  it('a lone small tile spans the board instead of sitting beside a void', () => {
    expect(packTiles(items('s'), 6)[0]).toMatchObject({ w: 6, h: 1 });
  });
});

describe('tile sizes', () => {
  it('reads what older boards saved as the nearest named size', () => {
    expect(sizeOf({ tool: 'get_stock' })).toBe('s');
    expect(sizeOf({ tool: 'get_stock', colSpan: 3 })).toBe('xl');
    expect(sizeOf({ tool: 'get_stock', heightPx: 420 })).toBe('l');
    expect(sizeOf({ tool: 'get_news', heightPx: 170, colSpan: 2 })).toBe('m');
    expect(sizeOf({ tool: 'get_news', heightPx: 170, size: 'xl' })).toBe('xl');
  });

  it('snaps a dragged edge to the nearest size', () => {
    expect(nearestSize(330, 150, 1000, 6)).toBe('s');
    expect(nearestSize(500, 160, 1000, 6)).toBe('m');
    expect(nearestSize(480, 300, 1000, 6)).toBe('l');
    expect(nearestSize(960, 330, 1000, 6)).toBe('xl');
  });
});

describe('the room a tile got', () => {
  it('draws a grown tile for its room, and leaves the rest alone', () => {
    expect(roomSize('s', 6, 1, 6)).toBe('m');
    expect(roomSize('m', 3, 2, 6)).toBe('l');
    expect(roomSize('s', 2, 1, 6)).toBe('s');
    expect(roomSize('s', 1, 2, 2)).toBe('s');
    expect(roomSize('xl', 6, 3, 6)).toBe('xl');
  });

  it('puts three large tiles across on a wide screen and two on a laptop', () => {
    const across = (width: number) => packTiles(items('l', 'l', 'l'), colsFor(width)).filter((p) => p.row === 0).length;
    expect(across(1700)).toBe(3);
    expect(across(1136)).toBe(2);
    expect(across(358)).toBe(1);
  });
});

describe('room after the last tile', () => {
  it('counts what fits beside it without adding a row', () => {
    expect(roomAfter(items('s'), 6, 3)).toBe(2);
    expect(roomAfter(items('l', 's'), 6, 3)).toBe(1);
    expect(roomAfter(items('s', 's', 's'), 6, 3)).toBe(0);
    expect(roomAfter(items('s'), 2, 3)).toBe(1);
  });
});
