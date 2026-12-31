// Every tile in one line, for the brief, the suggestions and the agent bar.
import { useMemo, useSyncExternalStore } from 'react';
import type { Board, BoardTile, TileSummaries, TileSummary } from '../../../shared/board/types';
import { summarizeDataset } from '../../../shared/board/data/summarize';
import type { TripBoardSaved } from '../../../shared/board/data/types';
import { failedSummary, summarizeTile } from '../../../shared/board/summarize';
import { datasetReader, getDataset } from '../../../services/board/datasets';
import { asOnScreen, lentFacts } from '../../../services/board/lentFacts';
import { TRIP_TILE } from '../../../services/board/tripBoard';
import { isLiveTile } from './BoardTile';
import { personalTool, personalView } from './data/personalTiles';
import { tileSays } from './data/tileSays';
import { tileStore, useTilesVersion } from './tileStore';

const NOTHING: TileSummary = { headline: '', state: 'empty', urgency: 0 };

const live = (tile: BoardTile, now: Date): TileSummary | null => {
  const { artifact, previous, phase, failure } = tileStore.get(tile.id);
  if (!artifact || previous) return phase !== 'failed' ? null : failure?.passing ? NOTHING : failedSummary(failure?.text ?? '');
  const summary = summarizeTile(tile, { type: artifact.type, data: artifact.data }, now);
  return phase === 'failed' ? { ...summary, state: 'stale' } : summary;
};

const personal = (tile: BoardTile, now: Date): TileSummary | null => {
  const said = tileSays.get(tile.id);
  if (said) return said;
  const kind = personalTool(tile.tool)?.kind;
  if (!kind) return { ...NOTHING, private: true };
  return datasetReader.ready() ? summarizeDataset(datasetReader.forTile(kind, tile.datasetId), personalView(tile), now) : null;
};

/** With the fares that are asked for again on its page, so the words above it say the same total. */
const shownTrip = (d: ReturnType<typeof getDataset>): ReturnType<typeof getDataset> => (d?.kind === 'tripboard' ? { ...d, data: asOnScreen(d.data as TripBoardSaved) } : d);

/** A tile that is still loading is left out, so nobody writes a sentence about it before it has spoken. */
export const summariesOf = (board: Board | null, now: Date): TileSummaries => {
  const out: TileSummaries = {};
  const put = (id: string, summary: TileSummary | null) => {
    if (summary) out[id] = summary;
  };
  for (const tile of board?.tiles ?? []) {
    if (personalTool(tile.tool)) put(tile.id, personal(tile, now));
    // This trip or none: another saved trip never speaks for it.
    else if (tile.tool === TRIP_TILE) put(tile.id, datasetReader.ready() ? summarizeDataset(shownTrip(tile.datasetId ? getDataset(tile.datasetId) : null), undefined, now) : null);
    else if (isLiveTile(tile)) put(tile.id, live(tile, now));
    else out[tile.id] = { ...summarizeTile(tile, tile.snapshot ?? null, now), ...(tile.tool.startsWith('email') || tile.tool.startsWith('calendar') ? { private: true } : {}) };
  }
  return out;
};

export const useBoardSummaries = (board: Board | null): TileSummaries => {
  const tiles = useTilesVersion();
  const datasets = useSyncExternalStore(datasetReader.subscribe, datasetReader.version, datasetReader.version);
  const says = useSyncExternalStore(tileSays.subscribe, tileSays.version, tileSays.version);
  const lent = useSyncExternalStore(lentFacts.subscribe, lentFacts.version, lentFacts.version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => summariesOf(board, new Date()), [board, tiles, datasets, says, lent]);
};
