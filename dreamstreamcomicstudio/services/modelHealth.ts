// How each model has been doing lately, for the model picker (GET /api/chat/models/health). Asked when the picker
// opens and kept for a moment; never on a timer. The server answers from memory, so asking costs no model anything.

import type { ModelHealth, ModelHealthReport } from '../shared/chatStream';
import { modelKey } from '../shared/modelIdentity';
import { get } from './apiClient';

const KEEP_MS = 45_000;
let kept: { at: number; report: ModelHealthReport } | null = null;
let asking: Promise<ModelHealthReport | null> | null = null;

/** The newest report, or null when there is none to be had (an older server, no connection): nothing is then claimed. */
export const fetchModelHealth = (): Promise<ModelHealthReport | null> => {
  if (kept && Date.now() - kept.at < KEEP_MS) return Promise.resolve(kept.report);
  asking ??= get<Partial<ModelHealthReport>>('/api/chat/models/health')
    .then((res) => {
      if (!res?.models || typeof res.models !== 'object') return null;
      const report: ModelHealthReport = { models: res.models, providers: res.providers ?? {}, checkedAt: res.checkedAt ?? new Date().toISOString() };
      kept = { at: Date.now(), report };
      return report;
    })
    .catch(() => null)
    .finally(() => { asking = null; });
  return asking;
};

/** What the report says of one model. It is keyed by `modelKey`: a dated or capitalised id is the same model. */
export const modelHealthIn = (report: ModelHealthReport | null, modelId: string): ModelHealth | undefined => report?.models[modelKey(modelId)];

/** A model's trouble, if the last report (up to ten minutes old) told of any. Never asks. */
export const knownModelTrouble = (modelId: string): string | null => {
  const state = kept && Date.now() - kept.at < 600_000 ? modelHealthIn(kept.report, modelId)?.state : undefined;
  return state === 'trouble' ? 'having trouble' : state === 'slow' ? 'slow today' : null;
};

/** Test seam. */
export const __resetModelHealthForTests = (): void => { kept = null; asking = null; };

export type HealthTone = 'working' | 'slow' | 'trouble' | 'quiet';
export interface HealthWords {
  tone: HealthTone;
  text: string;
}

const wait = (ms: number): string => (ms < 950 ? 'under 1 s' : ms < 2_950 ? `about ${Math.round(ms / 100) / 10} s` : `about ${Math.round(ms / 1000)} s`);

export const agoWords = (at: number, now: number): string => {
  const min = Math.round(Math.max(0, now - at) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hours = Math.round(min / 60);
  return hours < 24 ? `${hours} ${hours === 1 ? 'hour' : 'hours'} ago` : 'over a day ago';
};

/**
 * One model's state in words. "Working" is said only of a model that has answered lately; a model nobody has asked is
 * "Not used recently", with its usual time over the past days when that has been measured.
 */
export const healthWords = (health: ModelHealth | undefined, opts: { now: number; reported: boolean; usualMs?: number }): HealthWords | null => {
  const usual = opts.usualMs ? `Usually answers in ${wait(opts.usualMs)}` : null;
  if (health?.state === 'trouble') {
    return { tone: 'trouble', text: health.lastFailAt ? `Having trouble, last failed ${agoWords(health.lastFailAt, opts.now)}` : 'Having trouble' };
  }
  if (health?.state === 'slow') {
    return { tone: 'slow', text: health.p50TtftMs ? `Slow today, starts in ${wait(health.p50TtftMs)}` : 'Slow today' };
  }
  if (health?.state === 'working' && health.ok > 0) {
    return { tone: 'working', text: health.p50TtftMs ? `Working, starts in ${wait(health.p50TtftMs)}` : 'Working' };
  }
  if (usual) return { tone: 'quiet', text: usual };
  return opts.reported ? { tone: 'quiet', text: 'Not used recently' } : null;
};
