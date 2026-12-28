// Places tiles on the grid with no holes, in reading order. Pure: the same tiles always land in the same places,
// so a drag preview, the page and the tests agree.
import type { TileSize } from '../../../shared/board/types';
import { spanOf, type BoardCols } from './tileSizes';

export interface PackItem {
  id: string;
  size: TileSize;
}

export interface Placed {
  id: string;
  /** Zero-based. */
  col: number;
  row: number;
  w: number;
  h: number;
}

/** How far a small tile may move up the order to fill a hole. Further than this and the board stops feeling like yours. */
const REACH = 4;

/** The result is in reading order, so rendering it in order keeps the Tab key and the eye together. */
export const packTiles = (tiles: readonly PackItem[], cols: BoardCols): Placed[] => {
  const queue = [...tiles];
  const placed: Placed[] = [];
  const grid: (Placed | null | undefined)[][] = [];
  const at = (row: number, col: number) => grid[row]?.[col];
  const isFree = (row: number, col: number, w: number, h: number) => {
    if (col + w > cols) return false;
    for (let r = row; r < row + h; r += 1) for (let c = col; c < col + w; c += 1) if (at(r, c) !== undefined) return false;
    return true;
  };
  const fill = (p: Placed) => {
    for (let r = p.row; r < p.row + p.h; r += 1) {
      grid[r] ??= [];
      for (let c = p.col; c < p.col + p.w; c += 1) grid[r][c] = p;
    }
  };

  for (let row = 0; queue.length; row += 1) {
    for (let col = 0; col < cols && queue.length; col += 1) {
      if (at(row, col) !== undefined) continue;
      const fits = (t: PackItem) => {
        const { w, h } = spanOf(t.size, cols);
        return isFree(row, col, w, h);
      };
      let pick = fits(queue[0]) ? 0 : -1;
      if (pick < 0) pick = queue.findIndex((t, i) => i > 0 && i <= REACH && t.size === 's' && fits(t));
      if (pick >= 0) {
        const [tile] = queue.splice(pick, 1);
        const p: Placed = { id: tile.id, col, row, ...spanOf(tile.size, cols) };
        placed.push(p);
        fill(p);
        continue;
      }
      // Nothing fits here: the tile on the left takes the space, or the cell stays empty.
      let run = 1;
      while (col + run < cols && at(row, col + run) === undefined) run += 1;
      const left = col > 0 ? at(row, col - 1) : null;
      if (left && left.row === row && isFree(row, col, run, left.h)) {
        left.w += run;
        fill(left);
      } else {
        grid[row] ??= [];
        for (let c = col; c < col + run; c += 1) grid[row][c] = null;
      }
    }
  }

  // Close the last rows: a tile with nothing to its right reaches the edge, one with nothing below reaches the bottom.
  const rows = placed.reduce((n, p) => Math.max(n, p.row + p.h), 0);
  for (const p of [...placed].reverse()) {
    let w = 0;
    while (isFree(p.row, p.col + p.w + w, 1, p.h)) w += 1;
    if (w && p.col + p.w + w === cols) {
      p.w += w;
      fill(p);
    }
    while (p.row + p.h < rows && isFree(p.row + p.h, p.col, p.w, 1)) {
      p.h += 1;
      fill(p);
    }
  }
  return placed;
};

/** How many small extra tiles fit in the space left after the last tile, without moving or adding a row. */
export const roomAfter = (tiles: readonly PackItem[], cols: BoardCols, most: number): number => {
  const rowsOf = (list: readonly Placed[]) => list.reduce((n, p) => Math.max(n, p.row + p.h), 0);
  const rows = rowsOf(packTiles(tiles, cols));
  for (let n = most; n > 0; n -= 1) {
    const extra = Array.from({ length: n }, (_, i): PackItem => ({ id: `extra-${i}`, size: 's' }));
    const placed = packTiles([...tiles, ...extra], cols);
    if (rowsOf(placed) === rows && placed.slice(0, tiles.length).every((p) => !p.id.startsWith('extra-'))) return n;
  }
  return 0;
};

/** The share of the grid's area that tiles cover, 0 to 1. */
export const fillOf = (placed: readonly Placed[], cols: BoardCols): number => {
  const rows = placed.reduce((n, p) => Math.max(n, p.row + p.h), 0);
  return rows ? placed.reduce((n, p) => n + p.w * p.h, 0) / (rows * cols) : 1;
};
