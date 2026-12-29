// How big a tile is, in grid cells. Four named sizes, so a board always lines up; the pixel sizes older boards
// saved are read as the nearest named one.
import type { BoardTile, TileDensity, TileSize } from '../../../shared/board/types';

export type BoardCols = 2 | 4 | 6;

export const ROW_PX = 152;
export const GAP_PX = 12;

export const SIZE_NAMES: Record<TileSize, string> = { s: 'Small', m: 'Medium', l: 'Large', xl: 'Extra large' };

const SPANS: Record<BoardCols, Record<TileSize, { w: number; h: number }>> = {
  6: { s: { w: 2, h: 1 }, m: { w: 3, h: 1 }, l: { w: 3, h: 2 }, xl: { w: 6, h: 2 } },
  4: { s: { w: 2, h: 1 }, m: { w: 2, h: 1 }, l: { w: 4, h: 2 }, xl: { w: 4, h: 3 } },
  2: { s: { w: 1, h: 1 }, m: { w: 2, h: 1 }, l: { w: 2, h: 2 }, xl: { w: 2, h: 3 } }
};

export const spanOf = (size: TileSize, cols: BoardCols): { w: number; h: number } => SPANS[cols][size];

/** Columns for a board this wide. It follows the board, not the window, so an open sidebar counts. */
export const colsFor = (width: number): BoardCols => (width >= 840 ? 6 : width >= 520 ? 4 : 2);

export const heightOf = (rows: number): number => rows * ROW_PX + (rows - 1) * GAP_PX;

const DEFAULTS: Record<string, TileSize> = {
  get_stock: 's',
  crypto_price: 's',
  exchange_rate: 's',
  convert_currency: 's',
  get_flight_status: 's',
  get_national_debt: 's',
  get_weather: 'm',
  get_market_sentiment: 'm',
  get_yield_curve: 'm',
  get_ticker_tape: 'm',
  my_habits: 'm',
  email_compose: 'm'
};

/** What a tile gets until someone picks a size: one number is small, a list or a map is large. */
export const defaultSizeFor = (tool: string): TileSize => DEFAULTS[tool] ?? 'l';

export const sizeOf = (tile: Pick<BoardTile, 'tool' | 'size' | 'colSpan' | 'heightPx'>): TileSize => {
  if (tile.size) return tile.size;
  if (tile.colSpan === 3) return 'xl';
  if (tile.heightPx) {
    const rows = Math.max(1, Math.round((tile.heightPx + GAP_PX) / (ROW_PX + GAP_PX)));
    if (rows >= 2) return 'l';
    return tile.colSpan === 2 ? 'm' : 's';
  }
  return defaultSizeFor(tile.tool);
};

/** Small tiles get the short version of a card, large ones the full one. */
export const densityFor = (size: TileSize): TileDensity => (size === 's' || size === 'm' ? 'compact' : 'detailed');

/** The named size nearest to a box being dragged, in pixels. */
export const nearestSize = (width: number, height: number, boardWidth: number, cols: BoardCols): TileSize => {
  const cell = (boardWidth - GAP_PX * (cols - 1)) / cols;
  let best: TileSize = 's';
  let bestGap = Infinity;
  for (const size of ['s', 'm', 'l', 'xl'] as const) {
    const { w, h } = spanOf(size, cols);
    const gap = Math.hypot(w * cell + (w - 1) * GAP_PX - width, heightOf(h) - height);
    // Strictly nearer: where two sizes share a shape (tablet S and M), the first one wins.
    if (gap < bestGap) {
      best = size;
      bestGap = gap;
    }
  }
  return best;
};
