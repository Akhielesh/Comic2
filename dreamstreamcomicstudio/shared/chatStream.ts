// Chat stream protocol, version 2: what the server says while a turn runs, so the person can see which model
// is answering, whether it was switched, and why a turn failed.
//
// The web client opts in with the header `X-Chat-Stream: 2`. Without it the stream is exactly version 1, so tabs
// that are already open and the iOS app keep working.
//
// Order: status preparing, meta, status asking, then any of (status, attempt, reasoning, delta, reset, agent_step,
// artifact), then answer_done, then final; or error. `meta` still means "the turn is reserved": nothing before it
// counts as started. A refusal found after the stream opened arrives as `refused` with the status and body the JSON
// answer would have had.
//
// A turn sent with a `runId` (ChatRequest.runId) is kept for a while, so a dropped connection or a reload can pick it
// up at POST /api/chat/turns/:runId/resume. That stream opens with `resumed` ({ running }): empty what was shown of the
// turn, it is told again from its start in short form, then goes on live. Such a turn does not end with its connection:
// Stop is said at POST /api/chat/turns/:runId/stop. 404 TURN_NOT_KEPT: gone, or not this person's.

export const CHAT_STREAM_HEADER = 'X-Chat-Stream';
export const CHAT_STREAM_V2 = '2';

export type ChatPhase = 'preparing' | 'asking' | 'thinking' | 'tools' | 'writing' | 'switching';

export type ChatFailureCode =
  | 'MODEL_TIMEOUT'
  | 'MODEL_OVERLOADED'
  /** Its service failed or could not be reached: not busy, not slow. */
  | 'MODEL_DOWN'
  | 'RATE_LIMITED'
  | 'MODEL_UNAVAILABLE'
  | 'KEY_INVALID'
  | 'KEY_LIMIT'
  | 'PLATFORM_CAPPED'
  | 'EMPTY_ANSWER'
  /** The conversation is longer than the model can read. */
  | 'CONTEXT_TOO_LONG'
  | 'REFUSED'
  | 'UNKNOWN';

/** SSE `status`. */
export interface ChatStatusEvent {
  phase: ChatPhase;
  /** Model id and the name to show. */
  model?: string;
  modelName?: string;
  provider?: string;
  /** Phase 'tools': the tools running now. */
  tools?: string[];
  /** Usual time to the first words, from real turns. Absent when not known: never guessed. */
  expectedMs?: number;
  /** Phase 'switching': who did not answer, and why. */
  from?: string;
  fromName?: string;
  reason?: ChatFailureCode;
  /** Phase 'preparing': the server had just started for this request. */
  coldStart?: boolean;
}

/** SSE `attempt`, and one row of `final.attempts`. */
export interface ChatAttempt {
  model: string;
  modelName?: string;
  provider: string;
  ok: boolean;
  code?: ChatFailureCode;
  ttftMs?: number;
  ms: number;
  /** Asked with the person's own key: a rate limit then is that key's, not news about the model. */
  byok?: true;
  /**
   * The message held content from connected accounts, which only services that keep none of it may answer. "Not
   * available" is then about that message: the model may well answer any other.
   */
  private?: true;
}

export type ChatFailureAction = 'retry' | 'switch_model' | 'open_keys' | 'open_usage' | 'wait';

/**
 * In every sentence about a turn that could not go on because of the connected-account content it holds. Such a sentence
 * says what was not sent and why, so it is shown whole; a swarm, a recipe and version 1 send words alone, so the words
 * are how the page knows it (services/chatErrors.ts).
 */
export const CONNECTED_CONTENT = 'content from your connected accounts';
/** In such a sentence while it is true of the whole answer: no step of it had reached a model yet. */
export const NOTHING_SENT = 'so nothing was sent';

/** SSE `error` in version 2 (version 1 sends only `message`). */
export interface ChatFailure {
  code: ChatFailureCode;
  /** Plain words, already safe to show. */
  message: string;
  model?: string;
  modelName?: string;
  provider?: string;
  retryable: boolean;
  action: ChatFailureAction;
  retryAfterSec?: number;
  attempts?: ChatAttempt[];
}

/** SSE `artifact`: a card ready before the answer is. `final.artifacts` replaces the list; same key, same card. */
export interface ChatArtifactEvent {
  key: string;
  round: number;
  index: number;
  tool: string;
  artifact: { type: string; data: unknown };
}

/** SSE `refused`. */
export interface ChatRefusedEvent {
  status: number;
  body: Record<string, unknown>;
}

/** A lookup the model still wanted when the turn had to stop: named, never run. */
export interface ChatOpenTask {
  tool: string;
  /** What it was for: the words, address or place it would have looked up. */
  query?: string;
}

/**
 * A finished lookup of an answer that is not complete, short enough to keep on the turn. Continue sends the list back as
 * `ChatRequest.gathered`, so the next turn starts from it instead of looking the same things up again. Results from
 * connected accounts are never in it.
 */
export interface ChatGathered {
  tool: string;
  query?: string;
  text: string;
}

/** Fields version 2 adds to `final`. */
export interface ChatFinalReceipt {
  attempts?: ChatAttempt[];
  /** 'steps': a written answer, but the turn stopped looking things up before it was done (`stoppedBy`). Offer Continue. */
  finishReason?: 'stop' | 'length' | 'cut' | 'steps';
  /** Why no more was looked up: the rounds of one turn, its time, or the usage held for it. */
  stoppedBy?: 'steps' | 'time' | 'usage';
  /** What was still to be looked up. Absent when nothing was, or when it is not known. */
  openTasks?: ChatOpenTask[];
  /** What was found, for Continue (ChatRequest.gathered). Only on an answer that is not complete. */
  gathered?: ChatGathered[];
  /** The tools worked but the model could not write it up: the cards are real, the text is not complete. */
  partial?: boolean;
  /** The `artifact` key of each entry of `final.artifacts`, in the same order. */
  artifactKeys?: string[];
  timings?: { prepareMs: number; ttftMs?: number; totalMs: number };
}

// ------------------------------------------------------------------ model health ------

/** GET /api/chat/models/health. Memory only: no vendor is asked. 'unknown' is said as "Not used recently". */
export type ModelHealthState = 'working' | 'slow' | 'trouble' | 'unknown';

export interface ModelHealth {
  state: ModelHealthState;
  ok: number;
  failed: number;
  lastOkAt?: number;
  lastFailAt?: number;
  reason?: ChatFailureCode;
  p50TtftMs?: number;
  /** Counted from earlier today, before this server started. */
  seeded?: boolean;
}

export interface ModelHealthReport {
  models: Record<string, ModelHealth>;
  providers: Record<string, ModelHealth>;
  checkedAt: string;
}
