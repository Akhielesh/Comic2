// Every tile in one line, for the brief, the suggestions and the agent bar.
import { useMemo, useSyncExternalStore } from 'react';
import type { Board, TileSummaries } from '../../../shared/board/types';
import type { Dataset } from '../../../shared/board/data/types';
import { summarizeDataset } from '../../../shared/board/data/summarize';
import { summarizeTile } from '../../../shared/board/summarize';
import { PERSONAL_TOOLS } from './data/PersonalTile';
import { isLiveTile } from './BoardTile';
import { tileStore, useTilesVersion } from './tileStore';

/** How to read the person's own datasets. The dataset store registers itself; until then personal tiles say nothing. */
export interface DatasetReader {
  get(id: string): Dataset | null;
  subscribe(listener: () => void): () => void;
  /** Changes whenever any dataset does. */
  version(): number;
}
const none: DatasetReader = { get: () => null, subscribe: () => () => undefined, version: () => 0 };
let reader: DatasetReader = none;
export const registerDatasetReader = (next: DatasetReader): void => {
  reader = next;
};

export const summariesOf = (board: Board | null, now: Date): TileSummaries => {
  const out: TileSummaries = {};
  for (const tile of board?.tiles ?? []) {
    if (PERSONAL_TOOLS.has(tile.tool)) out[tile.id] = { ...summarizeDataset(tile.datasetId ? reader.get(tile.datasetId) : null, tile.view, now), private: true };
    else if (isLiveTile(tile)) {
      const live = tileStore.get(tile.id);
      const artifact = live.artifact && !live.previous ? { type: live.artifact.type, data: live.artifact.data } : null;
      const summary = summarizeTile(tile, artifact, now);
      out[tile.id] = live.phase === 'failed' ? { ...summary, state: artifact ? 'stale' : 'error' } : summary;
    } else out[tile.id] = { ...summarizeTile(tile, tile.snapshot ?? null, now), ...(tile.tool.startsWith('email') || tile.tool.startsWith('calendar') ? { private: true } : {}) };
  }
  return out;
};

export const useBoardSummaries = (board: Board | null): TileSummaries => {
  const tiles = useTilesVersion();
  const datasets = useSyncExternalStore(reader.subscribe, reader.version, reader.version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => summariesOf(board, new Date()), [board, tiles, datasets]);
};
