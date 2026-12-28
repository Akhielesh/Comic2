import type { TileSummary } from '../types';
import type { Dataset } from './types';

/** One view of a dataset, in one line, for the brief and the suggestions. Always private. */
export const summarizeDataset = (dataset: Dataset | null, _view: string | undefined, _now: Date): TileSummary => ({
  headline: dataset?.title ?? '',
  state: dataset ? 'ok' : 'empty',
  urgency: 0,
  private: true
});
