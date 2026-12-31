// One model call of a chat turn, with the models that may stand in when the first one fails.
//
// Attempts run one after another, never side by side: two at once would be billed twice. A switch
// happens only while no answer text has been shown, and only for a cause another model can fix
// (providers/errors.ts canSwitchAfter). A refused key, a spend cap, a refusal and the person's own
// stop end the call where it is.
//
// Money: the caller filters the steps first (free only, no paid retry, connected accounts), every
// attempt is metered by `call`, and `canSpend` is asked before each further attempt.

import type { ChatAttempt, ChatFailureCode, ChatStatusEvent } from '../../../shared/chatStream.js';
import type { GenerateTextResult } from './providers/types.js';
import { canSwitchAfter, chatFailureCode, partialResultOf } from './providers/errors.js';
import { isFreeModelId } from './privacy/connectorData.js';
import { isTurnStopped, throwIfStopped } from './abort.js';
import { sameModel } from '../../../shared/modelIdentity.js';
import { isFastLaneChat, isTrivialChat } from './chatIntent.js';

export interface ChainStep {
  provider: string;
  model: string;
  /** OpenRouter's own routing list for this request (it skips a model that answers 404 or 429). */
  models?: string[];
}

export interface ChainPolicy {
  /** The longest wait for the first token while another step is left. */
  firstTokenMs?: number;
  maxAttempts: number;
}

export interface ChainCall {
  /** Unset on the last step: with nobody left to ask, only the idle limit applies. */
  firstTokenMs?: number;
  /** Position in the chain: 0 is the planned model. */
  index: number;
}

export interface ChainHooks {
  onStatus?(event: ChatStatusEvent): void;
  /** Thinking from the attempt that failed is on screen: discard it before the next model starts. */
  onReset?(): void;
  onAttempt?(attempt: ChatAttempt): void;
  /**
   * The vendor went past this model, inside one request, before another one of the list answered. Not an
   * attempt of ours: only the health record hears of it.
   */
  onPassedOver?(model: string): void;
  /** A reply with nothing in it is a failed attempt; what to do about it stays with the caller. */
  isEmpty?(result: GenerateTextResult): boolean;
  /** Does the next model's worst case still fit the turn's hold? */
  canSpend?(step: ChainStep): boolean | Promise<boolean>;
  /** The service itself failed and another one can take the turn: the rest of its models are not asked. */
  handOver?(error: unknown, code: ChatFailureCode): boolean | Promise<boolean>;
}

export interface ChainOutcome {
  result: GenerateTextResult;
  /** The step that answered, so later rounds of the turn start there. */
  index: number;
}

/** What the call reports back while it runs. */
export interface ChainProgress {
  /** Answer text reached the person during this attempt. */
  answerShown: boolean;
  /** Anything (thinking included) reached the person during this attempt. */
  anythingShown: boolean;
  /** Milliseconds to the first token of this attempt. */
  ttftMs?: number;
}

/** The models of a routing list ahead of the one that answered. None when the answer came from outside the list. */
const passedOver = (step: ChainStep, answeredBy: string | undefined): string[] => {
  const list = Array.from(new Set([step.model, ...(step.models || [])]));
  const at = list.findIndex((m) => sameModel(m, answeredBy));
  return at > 0 ? list.slice(0, at) : [];
};

export const runModelChain = async (
  steps: ChainStep[],
  policy: ChainPolicy,
  call: (step: ChainStep, opts: ChainCall, progress: ChainProgress) => Promise<GenerateTextResult>,
  hooks: ChainHooks = {},
  stop?: AbortSignal,
  startAt = 0
): Promise<ChainOutcome> => {
  const last = Math.min(steps.length, startAt + Math.max(1, policy.maxAttempts)) - 1;
  for (let index = startAt; ; index += 1) {
    const step = steps[index];
    const next = index < last ? steps[index + 1] : undefined;
    const progress: ChainProgress = { answerShown: false, anythingShown: false };
    const startedAt = Date.now();
    const report = (ok: boolean, model: string, code?: ChatFailureCode) =>
      hooks.onAttempt?.({
        model,
        provider: step.provider,
        ok,
        ...(code ? { code } : {}),
        ...(progress.ttftMs !== undefined ? { ttftMs: progress.ttftMs } : {}),
        ms: Date.now() - startedAt
      });
    try {
      const result = await call(step, { index, ...(next && policy.firstTokenMs ? { firstTokenMs: policy.firstTokenMs } : {}) }, progress);
      const code = result.finishReason === 'cut' ? 'MODEL_TIMEOUT' : hooks.isEmpty?.(result) ? 'EMPTY_ANSWER' : undefined;
      report(!code, result.model || step.model, code);
      for (const model of passedOver(step, result.model)) hooks.onPassedOver?.(model);
      return { result, index };
    } catch (err) {
      if (stop?.aborted || isTurnStopped(err)) throw err;
      const code = chatFailureCode(err);
      report(false, step.model, code);
      if (progress.answerShown) {
        // The person is already reading: keep the words, never start a second answer over them.
        const partial = partialResultOf(err);
        if (partial?.text?.trim()) return { result: { ...partial, toolCalls: undefined, finishReason: 'cut' }, index };
        throw err;
      }
      if (!next || !canSwitchAfter(code)) throw err;
      if (await hooks.handOver?.(err, code)) throw err;
      if (hooks.canSpend && !(await hooks.canSpend(next))) throw err;
      throwIfStopped(stop);
      if (progress.anythingShown) hooks.onReset?.();
      hooks.onStatus?.({ phase: 'switching', model: next.model, provider: next.provider, from: step.model, reason: code });
    }
  }
};

/**
 * The models a chat turn may use, in order: the planned one (with OpenRouter's own routing list),
 * then the rest of its chain, then the paid net the caller reserved for. Ids the turn may not use
 * are left out here, before anything runs.
 */
export const chainSteps = (p: {
  provider: string;
  model: string;
  models?: string[];
  /** The paid safety net (undefined on a free-only turn). */
  fallbackModel?: string;
  /** The turn carries connected-account content: no free model may take over. */
  noFree?: boolean;
}): ChainStep[] => {
  const first: ChainStep = { provider: p.provider, model: p.model, ...(p.models?.length ? { models: p.models } : {}) };
  if (p.provider !== 'openrouter') return [first];
  const rest = Array.from(new Set([...(p.models || []), p.fallbackModel || ''].map((m) => m.trim()))).filter(
    (m) => m && m !== p.model && !(p.noFree && isFreeModelId(m))
  );
  return [first, ...rest.map((model) => ({ provider: p.provider, model }))];
};

// ── First-token deadlines ───────────────────────────────────────────────────────────────────────
// Starting values, to be tuned from the recorded ttftMs. CHAT_FIRST_TOKEN_MS overrides them all.

const REASONING_ID_RE = /(?:^|[/:_-])(?:o[134](?:-mini|-pro)?|r1|qwq|magistral)(?:[:_-]|$)|reason|thinking|gpt-5|grok-3-mini/i;
/** The web plugin searches before the model starts, so its first token comes later. */
const WEB_SEARCH_MS = 5_000;

export const firstTokenDeadlineMs = (p: {
  model: string;
  userText: string;
  reasoning: boolean;
  autoRouted: boolean;
  webSearch: boolean;
}): number => {
  const override = Number(process.env.CHAT_FIRST_TOKEN_MS);
  if (Number.isFinite(override) && override > 0) return override;
  const extra = p.webSearch ? WEB_SEARCH_MS : 0;
  if (p.reasoning || REASONING_ID_RE.test(p.model)) return 45_000;
  if (!p.autoRouted) return 20_000 + extra;
  return (isTrivialChat(p.userText) || isFastLaneChat(p.userText) ? 8_000 : 15_000) + extra;
};
