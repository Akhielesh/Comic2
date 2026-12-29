// Which text models have been answering, remembered from the chat turns this server ran. No model is
// ever asked just to find out. The memory is this process's own: after a sleep it is empty, so it is
// filled once, in the background, from today's telemetry. That part comes from browsers, so it is shown
// (as "earlier today") and never keeps Auto away from a model.

import type { ChatFailureCode, ModelHealth, ModelHealthReport } from '../../../shared/chatStream.js';
import {
  MODEL_HEALTH_RULES,
  assessModelHealth,
  assessProviderHealth,
  countsForHealth,
  median,
  type ModelOutcome
} from '../../../shared/modelHealth.js';
import { modelKey } from '../../../shared/modelIdentity.js';
import { getRecentTextOutcomes } from '../services/telemetryAnalytics.js';

const DAY_MS = 24 * 3_600_000;
/** Distinct ids remembered; the least recently used one goes first (a pinned id is any string). */
const MAX_IDS = 500;

const models = new Map<string, ModelOutcome[]>();
const providers = new Map<string, ModelOutcome[]>();
const earlier = new Map<string, ModelOutcome[]>();
let seeding: Promise<void> | null = null;

const remember = (map: Map<string, ModelOutcome[]>, key: string, outcome: ModelOutcome): void => {
  const list = map.get(key) || [];
  map.delete(key);
  map.set(key, [...list, outcome].slice(-MODEL_HEALTH_RULES.keep));
  if (map.size > MAX_IDS) map.delete(map.keys().next().value as string);
};

/** Record one settled attempt (ai/chat.ts, every provider call). A turn the person stopped is never one. */
export const recordTextOutcome = (o: {
  provider: string;
  model: string;
  ok: boolean;
  code?: ChatFailureCode;
  ttftMs?: number;
  byok: boolean;
  private?: boolean;
  at?: number;
}): void => {
  const key = modelKey(o.model);
  if (!key || !countsForHealth(o)) return;
  const outcome: ModelOutcome = {
    at: o.at ?? Date.now(),
    ok: o.ok,
    model: key,
    ...(o.code && !o.ok ? { code: o.code } : {}),
    ...(o.ttftMs !== undefined ? { ttftMs: o.ttftMs } : {})
  };
  remember(models, key, outcome);
  remember(providers, o.provider, outcome);
};

/**
 * A model its provider went past before another one answered. The provider itself did answer, and it does not say why:
 * so this is one miss ("did not answer"), never "no longer offered", which would count as trouble the first time.
 */
export const recordPassedOver = (model: string): void => {
  const key = modelKey(model);
  if (key) remember(models, key, { at: Date.now(), ok: false, model: key, code: 'MODEL_DOWN' });
};

/** Fill in today's earlier turns, once per process, without holding anybody up. */
export const seedTextModelHealth = (): Promise<void> => {
  seeding ??= getRecentTextOutcomes()
    .then((rows) => {
      for (const row of rows) {
        const key = modelKey(row.model);
        // A browser's report does not say whose key was used, so what a key alone can cause is left out.
        if (key && countsForHealth({ ...row, byok: true })) earlier.set(key, [...(earlier.get(key) || []), { ...row, model: key }]);
      }
    })
    .catch(() => undefined);
  return seeding;
};

/** The model's usual wait for its first words, from real turns; undefined when it was not measured. */
const usualTtftMs = (key: string): number | undefined => {
  const seen = (earlier.get(key) || []).flatMap((o) => (o.ok && o.ttftMs !== undefined ? [o.ttftMs] : []));
  return seen.length >= 3 ? median(seen) : undefined;
};

export const healthOf = (model: string, now = Date.now()): ModelHealth => {
  const key = modelKey(model);
  const usual = usualTtftMs(key);
  const live = assessModelHealth(models.get(key) || [], { now, usualTtftMs: usual });
  if (live.state !== 'unknown') return live;
  const today = earlier.get(key);
  if (!today) return live;
  const before = assessModelHealth(today, { now, windowMs: DAY_MS });
  return before.state === 'unknown' ? live : { ...before, seeded: true };
};

/** When the first words usually arrive, to tell a slow turn from a normal one. Never a guess. */
export const expectedFirstTokenMs = (model: string): number | undefined => healthOf(model).p50TtftMs ?? usualTtftMs(modelKey(model));

/**
 * Should Auto leave this model alone right now? Only on what this server saw itself, and only until it
 * is due another try.
 */
export const isInTrouble = (model: string, now = Date.now()): boolean => {
  const health = healthOf(model, now);
  return health.state === 'trouble' && !health.seeded && now - (health.lastFailAt ?? 0) < MODEL_HEALTH_RULES.retryAfterMs;
};

/** Everything known, for the model picker (GET /api/chat/models/health). Holds nothing about anyone. */
export const textModelHealthReport = (now = Date.now()): ModelHealthReport => {
  const report: ModelHealthReport = { models: {}, providers: {}, checkedAt: new Date(now).toISOString() };
  for (const key of new Set([...models.keys(), ...earlier.keys()])) {
    const health = healthOf(key, now);
    if (health.ok || health.failed) report.models[key] = health;
  }
  for (const [provider, outcomes] of providers) {
    const health = assessProviderHealth(outcomes, { now });
    if (health.ok || health.failed) report.providers[provider] = health;
  }
  return report;
};

/** Test hook. */
export const __resetTextModelHealth = (): void => {
  models.clear();
  providers.clear();
  earlier.clear();
  seeding = null;
};
