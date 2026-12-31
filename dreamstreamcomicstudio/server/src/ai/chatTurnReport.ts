// What a version 2 chat stream says about its own turn (shared/chatStream.ts): which model is being
// asked, what each attempt came to, and the receipt under the finished answer. Version 1 streams never
// construct one, so they stay exactly as they were.

import {
  CHAT_STREAM_HEADER,
  CHAT_STREAM_V2,
  NOTHING_SENT,
  type ChatArtifactEvent,
  type ChatAttempt,
  type ChatFailure,
  type ChatFailureCode,
  type ChatFinalReceipt,
  type ChatStatusEvent
} from '../../../shared/chatStream.js';
import { connectedDataCapacityError, isCapacityFailure } from './privacy/openrouterPolicy.js';
import { classifyChatError } from './providers/errors.js';
import { expectedFirstTokenMs } from './textModelHealth.js';

/** A server up for less than this was asleep when the message arrived. */
const COLD_START_SEC = 30;

export const wantsStreamV2 = (req: { header(name: string): string | undefined }): boolean =>
  (req.header(CHAT_STREAM_HEADER) || '').trim() === CHAT_STREAM_V2;

export type SendEvent = (event: string, data: unknown) => void;

export interface TurnReport {
  status(event: ChatStatusEvent): void;
  attempt(attempt: ChatAttempt): void;
  artifact(event: ChatArtifactEvent): void;
  /** The turn is reserved: everything before this was preparation. */
  reserved(): void;
  /** Words reached the person (called for each piece; the first one counts). */
  words(): void;
  answerDone(result: { model: string; finishReason: ChatFinalReceipt['finishReason'] }): void;
  receipt(result: Pick<ChatFinalReceipt, 'finishReason' | 'partial' | 'artifactKeys' | 'stoppedBy' | 'openTasks' | 'gathered'>): ChatFinalReceipt;
  failure(error: unknown, turn: { model: string; provider: string; byok: boolean; pinned: boolean; connected?: boolean }): ChatFailure;
}

/** The service turned the request away before a model read it. After any other attempt, something had been sent. */
const TURNED_AWAY: readonly (ChatFailureCode | undefined)[] = ['MODEL_UNAVAILABLE', 'KEY_INVALID', 'KEY_LIMIT', 'PLATFORM_CAPPED', 'RATE_LIMITED'];

export const createTurnReport = (
  send: SendEvent,
  /** The name to show for a model id; undefined when the catalog does not have one. */
  nameOf: (model: string) => string | undefined,
  now: () => number = Date.now
): TurnReport => {
  const startedAt = now();
  const attempts: ChatAttempt[] = [];
  let reservedAt: number | undefined;
  let firstWordsAt: number | undefined;
  const named = (id: string | undefined, key: 'modelName' | 'fromName') => {
    const name = id ? nameOf(id) : undefined;
    return name ? { [key]: name } : {};
  };
  return {
    status(event) {
      const expected = event.phase === 'asking' || event.phase === 'switching' ? event.model && expectedFirstTokenMs(event.model) : undefined;
      send('status', {
        ...event,
        ...named(event.model, 'modelName'),
        ...named(event.from, 'fromName'),
        ...(expected ? { expectedMs: Math.round(expected) } : {}),
        ...(event.phase === 'preparing' && process.uptime() < COLD_START_SEC ? { coldStart: true } : {})
      } satisfies ChatStatusEvent);
    },
    attempt(attempt) {
      const row: ChatAttempt = { ...attempt, ...named(attempt.model, 'modelName') };
      attempts.push(row);
      send('attempt', row);
    },
    artifact(event) {
      send('artifact', event);
    },
    reserved() {
      reservedAt ??= now();
    },
    words() {
      firstWordsAt ??= now();
    },
    answerDone(result) {
      send('answer_done', { finishReason: result.finishReason, model: result.model });
    },
    receipt(result) {
      return {
        ...(attempts.length ? { attempts } : {}),
        ...(result.finishReason ? { finishReason: result.finishReason } : {}),
        ...(result.partial ? { partial: true } : {}),
        ...(result.artifactKeys ? { artifactKeys: result.artifactKeys } : {}),
        ...(result.stoppedBy ? { stoppedBy: result.stoppedBy } : {}),
        ...(result.openTasks?.length ? { openTasks: result.openTasks } : {}),
        ...(result.gathered?.length ? { gathered: result.gathered } : {}),
        timings: {
          prepareMs: (reservedAt ?? now()) - startedAt,
          ...(firstWordsAt !== undefined ? { ttftMs: firstWordsAt - startedAt } : {}),
          totalMs: now() - startedAt
        }
      };
    },
    failure(error, turn) {
      // The model that failed last, not the one the turn set out with.
      const last = attempts[attempts.length - 1];
      const model = last && !last.ok ? last.model : turn.model;
      const modelName = nameOf(model);
      // A provider asked directly knows nothing of the turn's content; its limit is told like OpenRouter's.
      const failed = classifyChatError(turn.connected && isCapacityFailure(error) ? connectedDataCapacityError(error) : error, {
        model,
        ...(modelName ? { modelName } : {}),
        provider: last?.provider ?? turn.provider,
        byok: turn.byok,
        pinned: turn.pinned
      });
      // The sentence is about the request that failed. An earlier step of this answer may have gone to a model.
      const begun = attempts.some((a) => a.ok || !TURNED_AWAY.includes(a.code));
      return {
        ...failed,
        ...(begun ? { message: failed.message.replace(NOTHING_SENT, 'so nothing more was sent') } : {}),
        ...(attempts.length ? { attempts } : {})
      };
    }
  };
};
