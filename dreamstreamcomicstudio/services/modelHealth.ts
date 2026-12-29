// How each model has been doing lately, for the model picker (GET /api/chat/models/health). Asked when the picker
// opens and kept for a moment; never on a timer. The server answers from memory, so asking costs no model anything.

import type { ChatAttempt, ModelHealth, ModelHealthReport } from '../shared/chatStream';
import { MISSED_WORDS, MODEL_HEALTH_RULES, countsForHealth, troubleWords } from '../shared/modelHealth';
import { modelKey } from '../shared/modelIdentity';
import { get } from './apiClient';

const KEEP_MS = 45_000;
/** How long a chat's own experience of a model, or the last report, is still worth saying beside its name. */
const RECENT_MS = 600_000;
let kept: { at: number; stale?: boolean; report: ModelHealthReport } | null = null;
let asking: Promise<ModelHealthReport | null> | null = null;

/** The newest report, or null when there is none to be had (an older server, no connection): nothing is then claimed. */
export const fetchModelHealth = (): Promise<ModelHealthReport | null> => {
  if (kept && !kept.stale && Date.now() - kept.at < KEEP_MS) return Promise.resolve(kept.report);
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

/** What this device's own chats saw of a model last, newer than any report. */
const seen = new Map<string, { at: number; attempt: ChatAttempt; misses: number }>();
const listeners = new Set<() => void>();
export const subscribeModelHealth = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** One settled ask of a turn here. The next opening of the picker asks the server afresh, so the two agree. */
export const noteModelAttempt = (attempt: ChatAttempt, now = Date.now()): void => {
  if (!countsForHealth(attempt)) return;
  const key = modelKey(attempt.model);
  seen.set(key, { at: now, attempt, misses: attempt.ok ? 0 : (seen.get(key)?.misses ?? 0) + 1 });
  if (kept) kept.stale = true;
  listeners.forEach((l) => l());
};

/**
 * A model's trouble in a few words, from the last ask here or the last report: one miss is said as what happened, and
 * only a second one, or a model that is gone, as how the model is. The picker draws the same line. Never asks the server.
 */
export const knownModelTrouble = (modelId: string, now = Date.now()): string | null => {
  const own = seen.get(modelKey(modelId));
  const health = kept && now - kept.at < RECENT_MS ? modelHealthIn(kept.report, modelId) : undefined;
  if (own && now - own.at < RECENT_MS) {
    const { ok, code } = own.attempt;
    const state = own.misses >= MODEL_HEALTH_RULES.inARow || code === 'MODEL_UNAVAILABLE' || health?.state === 'trouble';
    if (!ok) return state ? troubleWords(code) : MISSED_WORDS[code ?? 'UNKNOWN'];
    if ((own.attempt.ttftMs ?? 0) >= MODEL_HEALTH_RULES.slowMs) return 'slow';
  }
  if (health?.state === 'slow') return 'slow';
  return !own && health?.state === 'trouble' ? troubleWords(health.reason) : null;
};

/** Test seam. */
export const __resetModelHealthForTests = (): void => { kept = null; asking = null; seen.clear(); };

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

const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * One model's state in words: working, slow, not answering, too busy or not available, and when that was last seen.
 * Only what real answers showed: a model nobody has asked lately says so, with its usual time when that was measured.
 */
export const healthWords = (health: ModelHealth | undefined, opts: { now: number; reported: boolean; usualMs?: number }): HealthWords | null => {
  const ago = (at?: number): string => (at ? agoWords(at, opts.now) : '');
  const starts = health?.p50TtftMs ? `starts in ${wait(health.p50TtftMs)}` : '';
  const answered = health?.lastOkAt ? `last answered ${ago(health.lastOkAt)}` : '';
  const line = (...parts: string[]): string => parts.filter(Boolean).join(', ');
  const missedLast = Boolean(health?.lastFailAt && health.lastFailAt > (health.lastOkAt ?? 0));
  if (health?.state === 'trouble') {
    return { tone: 'trouble', text: line(capital(troubleWords(health.reason)), health.lastFailAt ? `last tried ${ago(health.lastFailAt)}` : '', answered) };
  }
  if (health?.state === 'slow') return { tone: 'slow', text: line('Slow', starts, answered) };
  if (health?.state === 'working' && health.ok > 0) {
    // Hours old: a fact about then, not a claim about now.
    if (health.seeded) return { tone: 'quiet', text: line(capital(answered) || 'Answered earlier today', starts) };
    return missedLast
      ? { tone: 'working', text: line('Working', `but ${MISSED_WORDS[health.reason ?? 'UNKNOWN']} ${ago(health.lastFailAt)}`) }
      : { tone: 'working', text: line('Working', answered, starts) };
  }
  if (missedLast) return { tone: 'trouble', text: `${capital(MISSED_WORDS[health?.reason ?? 'UNKNOWN'])} ${ago(health?.lastFailAt)}` };
  if (opts.usualMs) return { tone: 'quiet', text: `Usually answers in ${wait(opts.usualMs)}` };
  return opts.reported ? { tone: 'quiet', text: 'Not used recently' } : null;
};
