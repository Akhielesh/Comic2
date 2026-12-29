// How big a tile is, in grid cells. Four named sizes, so a board always lines up. Which size a tile has is decided in
// shared/board/tileKinds.ts, so the board, the command bar and the suggestions agree.
import type { TileDensity, TileSize } from '../../../shared/board/types';

export { defaultSizeOf, sizeOf } from '../../../shared/board/tileKinds';

export type BoardCols = 2 | 4 | 6 | 12;

/** The height of one row. On a phone a list has finger-high rows, and three whole ones fit under the tile's name. */
export const rowPx = (cols: BoardCols): number => (cols === 2 ? 176 : 152);
export const GAP_PX = 12;

export const SIZE_NAMES: Record<TileSize, string> = { s: 'Small', m: 'Medium', l: 'Large', xl: 'Extra large' };

const SPANS: Record<BoardCols, Record<TileSize, { w: number; h: number }>> = {
  // A wide screen gets three large tiles across instead of wider ones.
  12: { s: { w: 2, h: 1 }, m: { w: 4, h: 1 }, l: { w: 4, h: 2 }, xl: { w: 8, h: 2 } },
  6: { s: { w: 2, h: 1 }, m: { w: 3, h: 1 }, l: { w: 3, h: 2 }, xl: { w: 6, h: 2 } },
  4: { s: { w: 2, h: 1 }, m: { w: 2, h: 1 }, l: { w: 4, h: 2 }, xl: { w: 4, h: 3 } },
  2: { s: { w: 1, h: 1 }, m: { w: 2, h: 1 }, l: { w: 2, h: 2 }, xl: { w: 2, h: 3 } }
};

export const spanOf = (size: TileSize, cols: BoardCols): { w: number; h: number } => SPANS[cols][size];

/** Columns for a board this wide. It follows the board, not the window, so an open sidebar counts. */
export const colsFor = (width: number): BoardCols => (width >= 1536 ? 12 : width >= 840 ? 6 : width >= 520 ? 4 : 2);

/** Room for two things side by side. */
export const isWide = (w: number, cols: BoardCols, size: TileSize): boolean =>
  cols === 12 ? w >= 4 : cols === 6 ? w >= 3 : cols === 4 ? w > 2 || size !== 's' : w === 2;

/** The size to draw in the room a tile really got: one that was grown to close a gap shows more instead of a void. */
export const roomSize = (size: TileSize, w: number, h: number, cols: BoardCols): TileSize => {
  if ((size !== 's' && size !== 'm') || !isWide(w, cols, size)) return size;
  return h > 1 ? 'l' : 'm';
};

export const heightOf = (rows: number, cols: BoardCols): number => rows * rowPx(cols) + (rows - 1) * GAP_PX;

/** Small tiles get the short version of a card, large ones the full one. */
export const densityFor = (size: TileSize): TileDensity => (size === 's' || size === 'm' ? 'compact' : 'detailed');

/** The named size nearest to a box being dragged, in pixels. */
export const nearestSize = (width: number, height: number, boardWidth: number, cols: BoardCols): TileSize => {
  const cell = (boardWidth - GAP_PX * (cols - 1)) / cols;
  let best: TileSize = 's';
  let bestGap = Infinity;
  for (const size of ['s', 'm', 'l', 'xl'] as const) {
    const { w, h } = spanOf(size, cols);
    const gap = Math.hypot(w * cell + (w - 1) * GAP_PX - width, heightOf(h, cols) - height);
    // Strictly nearer: where two sizes share a shape (tablet S and M), the first one wins.
    if (gap < bestGap) {
      best = size;
      bestGap = gap;
    }
  }
  return best;
};
