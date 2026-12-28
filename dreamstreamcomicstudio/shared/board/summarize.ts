import type { BoardTile, TileSummary } from './types';

/** A live tile's card, in one line. Unknown types give the label and nothing else. */
export const summarizeTile = (tile: BoardTile, artifact: { type: string; data: unknown } | null, _now: Date): TileSummary => ({
  headline: tile.label ?? '',
  state: artifact ? 'ok' : 'empty',
  urgency: 0
});
