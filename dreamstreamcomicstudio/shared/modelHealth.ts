// How well a text model has been answering, from real chat turns only: nobody is probed or paid for this.
// Pure rules; the server keeps the outcomes (server/src/ai/textModelHealth.ts) and the picker shows the
// result. Comic Studio's image routes have their own rules (shared/comic/modelHealth.ts).

import type { ChatFailureCode, ModelHealth, ModelHealthState } from './chatStream.js';

export interface ModelOutcome {
  at: number;
  ok: boolean;
  /** The model asked (a provider's record holds several). */
  model: string;
  code?: ChatFailureCode;
  ttftMs?: number;
}

export const MODEL_HEALTH_RULES = {
  /** Outcomes kept per model, and for how long they count. */
  keep: 20,
  windowMs: 30 * 60_000,
  /** Trouble: this many failures in the last `recent`, or `inARow` failures with no success since. */
  recent: 5,
  recentFailures: 3,
  inARow: 2,
  /** Slow: the usual wait for the first words is over this many times the model's own 7-day figure. */
  slowFactor: 2,
  /** Slow in anybody's words: the first words usually take this long. Also when a wait says so in the chat. */
  slowMs: 8_000,
  /** Auto leaves a model in trouble alone for this long, then tries it once more. */
  retryAfterMs: 8 * 60_000
} as const;

/** Failures that say something about the model, not about a key, a spend limit or the request itself. */
const COUNTED: ReadonlySet<ChatFailureCode> = new Set<ChatFailureCode>(['MODEL_TIMEOUT', 'MODEL_OVERLOADED', 'MODEL_DOWN', 'RATE_LIMITED', 'MODEL_UNAVAILABLE', 'EMPTY_ANSWER']);

/** Why a model did not answer, the same words in the chat, the picker and the server's own sentences. */
export const MISSED_WORDS: Record<ChatFailureCode, string> = {
  MODEL_TIMEOUT: 'did not answer in time',
  MODEL_OVERLOADED: 'was too busy',
  MODEL_DOWN: 'did not answer',
  RATE_LIMITED: 'was too busy',
  MODEL_UNAVAILABLE: 'was not available',
  EMPTY_ANSWER: 'wrote nothing',
  CONTEXT_TOO_LONG: 'could not read a chat this long',
  KEY_INVALID: 'did not accept the key',
  KEY_LIMIT: 'could not be used, the key is at its limit',
  PLATFORM_CAPPED: 'could not be used, the shared service is full',
  REFUSED: 'would not answer this',
  UNKNOWN: 'did not answer'
};

/** A model in trouble, in the present: the three things it can mean for the person choosing one. */
export const troubleWords = (code?: ChatFailureCode): 'not available' | 'too busy' | 'not answering' =>
  code === 'MODEL_UNAVAILABLE' ? 'not available' : code === 'RATE_LIMITED' || code === 'MODEL_OVERLOADED' ? 'too busy' : 'not answering';

export const countsForHealth = (outcome: { ok: boolean; code?: ChatFailureCode; byok?: boolean; private?: boolean }): boolean => {
  if (outcome.ok) return true;
  // Not available to a message with connected content: any other message may still be answered.
  if (outcome.private && outcome.code === 'MODEL_UNAVAILABLE') return false;
  // On someone's own key, a rate limit is that key's limit, and a model it cannot reach may only be shut out
  // by that account's own settings.
  if (outcome.byok && (outcome.code === 'RATE_LIMITED' || outcome.code === 'MODEL_UNAVAILABLE')) return false;
  return outcome.code !== undefined && COUNTED.has(outcome.code);
};

export const median = (values: number[]): number | undefined => {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
};

/** The state of one model (or one provider) from its outcomes, oldest first. */
export const assessModelHealth = (
  outcomes: ModelOutcome[],
  opts: { now: number; usualTtftMs?: number; windowMs?: number }
): ModelHealth => {
  const rules = MODEL_HEALTH_RULES;
  const live = outcomes.filter((o) => opts.now - o.at <= (opts.windowMs ?? rules.windowMs)).slice(-rules.keep);
  const ok = live.filter((o) => o.ok);
  const failed = live.filter((o) => !o.ok);
  const lastFail = failed[failed.length - 1];
  const p50TtftMs = median(ok.flatMap((o) => (o.ttftMs !== undefined ? [o.ttftMs] : [])));
  const state = ((): ModelHealthState => {
    if (!live.length) return 'unknown';
    const last = live[live.length - 1];
    // A model its service no longer offers is not a hiccup: once is enough, until it answers again.
    if (!last.ok && last.code === 'MODEL_UNAVAILABLE') return 'trouble';
    // One miss alone is a miss, not a state: the picker says when it was.
    if (!ok.length && live.length < rules.inARow) return 'unknown';
    if (live.slice(-rules.recent).filter((o) => !o.ok).length >= rules.recentFailures) return 'trouble';
    if (live.length >= rules.inARow && live.slice(-rules.inARow).every((o) => !o.ok)) return 'trouble';
    if (p50TtftMs !== undefined && p50TtftMs >= rules.slowMs) return 'slow';
    if (p50TtftMs !== undefined && opts.usualTtftMs && p50TtftMs > opts.usualTtftMs * rules.slowFactor) return 'slow';
    return 'working';
  })();
  return {
    state,
    ok: ok.length,
    failed: failed.length,
    ...(ok.length ? { lastOkAt: ok[ok.length - 1].at } : {}),
    ...(lastFail ? { lastFailAt: lastFail.at } : {}),
    ...(lastFail?.code ? { reason: lastFail.code } : {}),
    ...(p50TtftMs !== undefined ? { p50TtftMs } : {})
  };
};

/** A provider is in trouble only when more than one of its models is failing: one dead model is not an outage. */
export const assessProviderHealth = (outcomes: ModelOutcome[], opts: { now: number }): ModelHealth => {
  const health = assessModelHealth(outcomes, opts);
  if (health.state !== 'trouble') return health;
  const recent = outcomes.filter((o) => !o.ok && opts.now - o.at <= MODEL_HEALTH_RULES.windowMs).slice(-MODEL_HEALTH_RULES.recent);
  if (new Set(recent.map((o) => o.model)).size > 1) return health;
  return { ...health, state: health.ok ? 'working' : 'unknown' };
};
