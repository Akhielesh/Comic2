// One streamed answer, from asking to its last word: the part the chat, the agent team and the recipes share.
//
//  - The server is starting: a request it could not take yet is sent again by itself for up to a minute, and only then
//    (nothing ran, nothing was spent).
//  - The connection drops: a turn sent with a run id (ChatRequest.runId) is kept on the server for a while
//    (server/src/ai/turnLog.ts), so the page joins the same answer again instead of asking for a new one. It waits for
//    the network to come back; it never polls.
//  - Nothing here asks a model twice. Who may ask again, and when, is decided by the callers (services/chatApi.ts).
import type { AgentActivityEvent, ChatResponse, SwarmTraceArtifact } from '../apiTypes';
import type {
  ChatArtifactEvent, ChatAttempt, ChatFailure, ChatFinalReceipt, ChatRefusedEvent, ChatStatusEvent
} from '../shared/chatStream';
import { ApiError, post, postStream } from './apiClient';
import { boardsArrived } from './board/arrived';
import { ChatFailureError, ChatInterruptedError } from './chatErrors';
import { noteStopping } from './chatStreams';
import { isWakeError, onReturn, quietRetry } from './resume';

/** The `meta` event that opens a chat, swarm or recipe stream. */
export interface ChatStreamMeta {
  model?: string;
  requestedModel?: string;
  source?: string;
  /**
   * The turn may carry connected-account content (the server denies data collection on it). The
   * client keeps it for a reply the user stops before `final`, so the stopped reply still goes back
   * marked (components/chat/connectorPrivacy.ts stoppedTurnMarker).
   */
  connectorPrivacy?: boolean;
}

/** What the connection is doing, for the line above the answer: 'live' once events arrive again. */
export type TurnLink = 'starting' | 'reconnecting' | 'offline' | 'live';

export interface ChatStreamHandlers {
  /** The stream's opening `meta` event. */
  onMeta?: (meta: ChatStreamMeta) => void;
  /** Incremental answer text. */
  onDelta?: (content: string) => void;
  /** Incremental reasoning trace. */
  onReasoning?: (text: string) => void;
  /**
   * The server is starting a new turn after running tools — discard the streamed
   * content/reasoning so far so the prior turn's pre-tool narration doesn't bleed into
   * the final answer on screen.
   */
  onReset?: () => void;
  /**
   * Live tool-loop activity (default chat loop): one event as each tool starts and
   * settles, so the UI can show the agent working (search → read → fetch) during the
   * long tool-grounded window before the answer streams.
   */
  onAgentStep?: (event: AgentActivityEvent) => void;
  /** Protocol version 2 (shared/chatStream.ts). A version 1 server sends none of these. */
  onStatus?: (status: ChatStatusEvent) => void;
  onAttempt?: (attempt: ChatAttempt) => void;
  /** A card ready before the answer is. The final's list replaces these. */
  onArtifact?: (event: ChatArtifactEvent) => void;
  /** Every word has been sent; only the final receipt is still to come. */
  onAnswerDone?: () => void;
  /** The server is starting, or the page is joining its answer again. */
  onLink?: (link: TurnLink) => void;
  /** The whole turn is about to be told again from its start: forget what was collected so far. */
  onResumed?: () => void;
  signal?: AbortSignal;
}

export interface TurnStreamHandlers extends ChatStreamHandlers {
  /** Live plan/agent progress trace for the swarm UI. */
  onTrace?: (trace: SwarmTraceArtifact) => void;
}

/** A finished reply, with what protocol version 2 adds to it. */
export type ChatStreamResponse = ChatResponse & ChatFinalReceipt;

/**
 * True when an error looks like a transport/connectivity failure rather than a
 * deliberate server response (4xx/5xx with a body). Mobile networks, captive
 * proxies and some CDNs terminate long-lived SSE streams mid-flight — the body
 * read then rejects with a bare "network error" / "Load failed" / "Failed to
 * fetch". `safeFetch` also surfaces unreachable-server failures as ApiError
 * status 0. In those cases the buffered (non-streaming) endpoint usually still
 * works, so callers can safely retry there.
 */
export const isTransportError = (err: unknown): boolean => {
  if (err instanceof ApiError) return err.status === 0;
  const msg = String((err as Error)?.message || '').toLowerCase();
  return (
    msg.includes('network error') ||
    msg.includes('networkerror') ||
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('network connection was lost') ||
    msg.includes('streaming is not supported')
  );
};

// If the stream goes completely silent for this long, treat the connection as dead and
// fail with an actionable error instead of "loading" forever. The server sends an SSE
// keep-alive comment every 15s, so a live (even slow, tool-heavy) turn always delivers
// bytes well within this window — only a genuinely stalled/buffered/dead connection trips it.
const STREAM_IDLE_TIMEOUT_MS = 45_000;

/**
 * The idle watchdog fired. Its own type (and words that are NOT a transport error's): whether it may
 * be retried is decided by whether the server took the turn, never by its message text.
 */
export class StreamIdleError extends Error {
  readonly code = 'STREAM_IDLE';
  constructor() {
    super(`The reply stopped arriving: nothing came through for ${STREAM_IDLE_TIMEOUT_MS / 1000} seconds.`);
    this.name = 'StreamIdleError';
  }
}
export const isStreamIdle = (err: unknown): boolean => (err as { code?: unknown } | null)?.code === 'STREAM_IDLE';

/** The connection went, rather than the server saying no: a drop, a silent stall, or a wait that ran out. */
export const isLostConnection = (err: unknown): boolean =>
  isTransportError(err) || isStreamIdle(err) || (!(err instanceof ApiError) && /timed out|too long|timeout/i.test(err instanceof Error ? err.message : ''));

/**
 * Whether a reply has something to show: answer text, or what its tools made (a generated image, a
 * chart, a weather card). A paid image with no words is an answer, never "No answer came back" (whose
 * Retry would buy the image again). The live tool trace and the swarm's plan are not an answer.
 */
export const hasAnswerToShow = (r: Pick<ChatResponse, 'text' | 'images' | 'artifacts'> | null | undefined): boolean =>
  Boolean(
    r &&
      ((typeof r.text === 'string' && r.text.trim()) ||
        (r.images?.length ?? 0) > 0 ||
        (r.artifacts || []).some((a) => a.type !== 'agent_activity' && a.type !== 'swarm_trace'))
  );

/** The same error the JSON refusal of this status and body gives (services/apiClient.ts parseError). */
const refusalError = (event: ChatRefusedEvent): ApiError => {
  const body = (event.body ?? {}) as { error?: { message?: unknown; code?: unknown; details?: unknown }; retryAfterSeconds?: unknown };
  const message = typeof body.error?.message === 'string' && body.error.message ? body.error.message : 'The request was refused.';
  const err = new ApiError(message, Number(event.status) || 400, body.error?.details ?? body);
  if (typeof body.error?.code === 'string') err.code = body.error.code;
  return err;
};

/** A stream `error` event: version 2 carries the cause as data, version 1 only words. */
const streamFailure = (parsed: Record<string, unknown>, fallback: string): Error => {
  const message = String(parsed.message || fallback);
  if (typeof parsed.code === 'string' && typeof parsed.action === 'string') {
    return new ChatFailureError({ ...(parsed as unknown as ChatFailure), message });
  }
  return new Error(message);
};

/** Consume an SSE stream, dispatching each parsed record to `onRecord`. Aborts on a silent stall. */
const consumeEventStream = async (
  res: Response,
  onRecord: (event: string, parsed: any) => void
): Promise<void> => {
  if (!res.body) throw new Error('Streaming is not supported by this response.');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  // The cards come early and again in the final answer; together they are one arrival.
  const answer = {};

  const handleRecord = (record: string) => {
    const lines = record.split('\n');
    let event = 'message';
    let data = '';
    for (const line of lines) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (!data) return;
    let parsed: any;
    try { parsed = JSON.parse(data); } catch { return; }
    if (event === 'artifact') boardsArrived([parsed?.artifact], answer);
    else if (event === 'final') boardsArrived(parsed?.artifacts, answer);
    onRecord(event, parsed);
  };

  // Idle watchdog: race each read against a timeout so a stalled connection can't hang
  // the UI indefinitely. ANY byte (including the server's keep-alive comments) resets it.
  // eslint-disable-next-line no-constant-condition
  while (true) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const idle = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new StreamIdleError()), STREAM_IDLE_TIMEOUT_MS);
    });
    let result: ReadableStreamReadResult<Uint8Array>;
    try {
      result = await Promise.race([reader.read(), idle]);
    } catch (err) {
      await reader.cancel().catch(() => {});
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
    const { done, value } = result;
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const records = buffer.split('\n\n');
    buffer = records.pop() || '';
    for (const record of records) handleRecord(record);
  }
  if (buffer.trim()) handleRecord(buffer);
};

// ── The server is starting ──────────────────────────────────────────────────────────────────

/** How long a request keeps waiting for a server that is starting, from its first "not yet". */
export const STARTING_LIMIT_MS = 60_000;
const STARTING_DELAYS_MS: readonly number[] = [1000, 2000, 4000, 8000, 10_000, 10_000, 10_000, 15_000];

/**
 * The backend is not up yet: the edge says so (api-proxy), or nothing of ours answered (502 or 503 without a code). A web page in
 * place of the stream is a wrong address, not a server that starts, and a code of our own is an answer.
 */
export const isServerStarting = (err: unknown): boolean => {
  if (!(err instanceof ApiError)) return false;
  if (err.code === 'backend_starting' || err.code === 'backend_unreachable') return true;
  const page = typeof (err.details as { contentType?: unknown } | null | undefined)?.contentType === 'string';
  return (err.status === 502 || err.status === 503) && !err.code && !page;
};

/** `ask`, sent again while the server starts (it never took the request, so nothing runs twice). */
export const whenServerIsUp = <T>(ask: () => Promise<T>, opts: { signal?: AbortSignal; onStarting?: () => void } = {}): Promise<T> => {
  let since = 0;
  return quietRetry(ask, {
    signal: opts.signal,
    delays: STARTING_DELAYS_MS,
    retryable: (err) => {
      if (!isServerStarting(err)) return false;
      since ||= Date.now();
      return Date.now() - since < STARTING_LIMIT_MS;
    },
    onRetry: () => opts.onStarting?.()
  });
};

// ── One turn ────────────────────────────────────────────────────────────────────────────────

/** What a streamed turn came to, before anyone decides what to do about it. */
export interface TurnOutcome {
  /** The server took the turn (`meta`, or it still had it): it is running or has run, and must not be asked again. */
  accepted: boolean;
  /** Answer words reached the person (thoughts and steps do not count). */
  received: boolean;
  final: ChatStreamResponse | null;
  /** The server said why there is no answer. */
  error: Error | null;
  /** The connection ended before the server had finished. */
  cause?: unknown;
  /** The server could not be asked whether it still has the answer: worth another look later. */
  outOfReach?: boolean;
}

const freshOutcome = (): TurnOutcome => ({ accepted: false, received: false, final: null, error: null });

const recorder = (state: TurnOutcome, handlers: TurnStreamHandlers, words: string) => (event: string, parsed: any): void => {
  switch (event) {
    case 'status': handlers.onStatus?.(parsed as ChatStatusEvent); return;
    case 'attempt': handlers.onAttempt?.(parsed as ChatAttempt); return;
    case 'artifact':
      if (parsed?.artifact && typeof parsed.artifact.type === 'string') handlers.onArtifact?.(parsed as ChatArtifactEvent);
      return;
    case 'answer_done': handlers.onAnswerDone?.(); return;
    case 'meta':
      state.accepted = true;
      handlers.onMeta?.(parsed as ChatStreamMeta);
      return;
    case 'delta':
      if (typeof parsed.content !== 'string') return;
      state.received = true;
      handlers.onDelta?.(parsed.content);
      return;
    case 'reasoning':
      if (typeof parsed.reasoning === 'string') handlers.onReasoning?.(parsed.reasoning);
      return;
    // A tool started or settled: the turn is alive (and spending), but this is no answer content.
    case 'agent_step': handlers.onAgentStep?.(parsed as AgentActivityEvent); return;
    case 'trace': handlers.onTrace?.(parsed as SwarmTraceArtifact); return;
    // Narration written before the tools ran is cleared from the screen, so it no longer counts as an answer.
    case 'reset':
      state.received = false;
      handlers.onReset?.();
      return;
    case 'final': state.final = parsed as ChatStreamResponse; return;
    // Refused after the stream opened: the server never ran the turn, and a second try would be refused too.
    case 'refused': state.error = refusalError(parsed as ChatRefusedEvent); return;
    case 'error': state.error = streamFailure(parsed, words); return;
    default:
  }
};

const settled = (s: TurnOutcome): boolean => Boolean(s.final || s.error);

/** Waits between looks for a kept answer. The network coming back is a look of its own. */
const RESUME_DELAYS_MS: readonly number[] = [0, 1000, 2000, 4000, 8000, 15_000];
const MAX_RESUMES = 12;
/** A finished answer is kept this long (server/src/ai/turnLog.ts KEEP_FINISHED_MS): offline longer than that, it is gone. */
const KEPT_FOR_MS = 15 * 60_000;

const offline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** `ms`, or until the person or the network comes back. Offline, only a return ends it: nothing is tried for nothing. */
const untilWorthTrying = (ms: number, signal?: AbortSignal): Promise<'time' | 'return'> =>
  new Promise((resolve, reject) => {
    if (ms <= 0 && !offline()) return resolve('time');
    let limit: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let off = () => {};
    const end = (go: () => void) => {
      clearTimeout(timer);
      clearTimeout(limit);
      off();
      signal?.removeEventListener('abort', stopped);
      go();
    };
    const stopped = () => end(() => reject(new DOMException('Stopped', 'AbortError')));
    if (signal?.aborted) return stopped();
    signal?.addEventListener('abort', stopped, { once: true });
    timer = setTimeout(() => { if (!offline()) end(() => resolve('time')); }, ms);
    limit = setTimeout(() => end(() => resolve('time')), KEPT_FOR_MS);
    off = onReturn(() => { if (!offline()) end(() => resolve('return')); }, { lane: 'urgent' });
  });

const turnPath = (runId: string, what: 'resume' | 'stop'): string => `/api/chat/turns/${encodeURIComponent(runId)}/${what}`;

/** Join the answer the server keeps under `runId` and follow it to its end. 'gone': the server no longer has it. */
const pickUp = async (runId: string, state: TurnOutcome, handlers: TurnStreamHandlers, words: string): Promise<'done' | 'gone' | 'out-of-reach'> => {
  const record = recorder(state, handlers, words);
  let quiet = 0;
  for (let look = 0; look < MAX_RESUMES && quiet < RESUME_DELAYS_MS.length; look += 1) {
    handlers.onLink?.(offline() ? 'offline' : 'reconnecting');
    const woke = await untilWorthTrying(RESUME_DELAYS_MS[quiet], handlers.signal);
    let joined = false;
    let running = true;
    try {
      const res = await postStream(turnPath(runId, 'resume'), {}, { signal: handlers.signal });
      await consumeEventStream(res, (event, parsed) => {
        if (event !== 'resumed') return record(event, parsed);
        joined = true;
        running = parsed?.running !== false;
        state.accepted = true;
        state.received = false;
        handlers.onLink?.('live');
        handlers.onResumed?.();
      });
      if (settled(state)) return 'done';
      if (joined && !running) return 'gone';
    } catch (err) {
      if (handlers.signal?.aborted) throw err;
      if (settled(state)) return 'done';
      // Too many requests, or a fault of the server's own, says nothing about the answer: it is looked for again.
      const refused = err instanceof ApiError && !isWakeError(err) && err.status !== 429 && err.status < 500;
      if (refused) return err.status === 401 ? 'out-of-reach' : 'gone';
    }
    quiet = joined || woke === 'return' ? 1 : quiet + 1;
  }
  return 'out-of-reach';
};

/**
 * Ask for a turn and follow it to its end, through a server that is starting and a connection that drops. Throws only
 * when the person stopped it or the server answered with a refusal before it took the turn; everything else is in the
 * outcome.
 */
export const followTurn = async (
  ask: () => Promise<Response>,
  handlers: TurnStreamHandlers,
  opts: { runId?: string; failedWords?: string } = {}
): Promise<TurnOutcome> => {
  const state = freshOutcome();
  const words = opts.failedWords ?? 'The request failed.';
  let opened = false;
  try {
    const res = await whenServerIsUp(ask, { signal: handlers.signal, onStarting: () => handlers.onLink?.('starting') });
    opened = true;
    handlers.onLink?.('live');
    await consumeEventStream(res, recorder(state, handlers, words));
  } catch (err) {
    if (handlers.signal?.aborted) throw err; // the person stopped: the partial turn stays
    // Already settled: a whole `final` (or the server's own reason) arrived and only the closing bytes were lost.
    if (settled(state)) return state;
    if (!state.accepted && !isLostConnection(err)) throw err;
    // Sent without a connection: it went nowhere, and sending it later is the person's choice.
    if (!opened && offline()) throw err;
    state.cause = err;
  }
  if (settled(state) || !opts.runId) return state;
  if ((await pickUp(opts.runId, state, handlers, words)) === 'out-of-reach') {
    if (!opened) throw state.cause;
    state.outOfReach = true;
  }
  return state;
};

/** The answer a turn came to, or the error that says what its card should: never a second ask. */
export const answerOf = (state: TurnOutcome, opts: { lightRetry?: boolean } = {}): ChatStreamResponse => {
  const { lightRetry } = opts;
  if (state.error instanceof ChatFailureError && state.error.failure.code === 'EMPTY_ANSWER') {
    throw new ChatInterruptedError('no-answer', { lightRetry });
  }
  if (state.error) throw state.error;
  // Words reached the person, or the final carries what its tools made (an image, a chart).
  if (state.final && (state.received || hasAnswerToShow(state.final))) return state.final;
  if (!state.final) throw new ChatInterruptedError('connection-lost', { canPickUp: state.outOfReach });
  throw new ChatInterruptedError('no-answer', { lightRetry });
};

/** The answer kept under this id is not on the server any more (it was picked up, stopped, or too long ago). */
export class TurnNotKeptError extends Error {
  readonly code = 'TURN_NOT_KEPT';
  constructor() {
    super('That answer is no longer kept.');
    this.name = 'TurnNotKeptError';
  }
}

/** Pick up an answer this page did not ask for itself (it was reloaded, or another device asked). */
export const resumeChatTurn = async (runId: string, handlers: TurnStreamHandlers): Promise<ChatStreamResponse> => {
  const state = freshOutcome();
  const got = await pickUp(runId, state, handlers, 'The request failed.');
  if (got === 'gone') throw new TurnNotKeptError();
  if (got === 'out-of-reach') state.outOfReach = true;
  return answerOf(state);
};

/**
 * End a turn on the server: a kept one does not end with its connection. Best effort; without a connection it is said
 * once more when the network is back.
 */
export const stopChatTurn = (runId: string): void => {
  const say = () => post<Record<string, never>, { stopped: boolean }>(turnPath(runId, 'stop'), {});
  const said = say();
  noteStopping(said);
  void said.catch((err) => {
    if (!isWakeError(err)) return;
    const off = onReturn(() => {
      off();
      void say().catch(() => {});
    }, { lane: 'later' });
  });
};
