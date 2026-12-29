import type { BoardPlanResult, PlannerBoard } from '../shared/board/plan';
import { get, post, postStream, ApiError } from './apiClient';
import { ChatFailureError, ChatInterruptedError } from './chatErrors';
import { boardsArrived } from './board/arrived';
import {
  CHAT_STREAM_HEADER,
  CHAT_STREAM_V2,
  type ChatArtifactEvent,
  type ChatAttempt,
  type ChatFailure,
  type ChatFinalReceipt,
  type ChatRefusedEvent,
  type ChatStatusEvent
} from '../shared/chatStream';
import type { AgentActivityEvent, ChatArtifact, ChatMemoryResponse, ChatRequest, ChatResponse, SwarmTraceArtifact, SystemDashboard } from '../apiTypes';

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

// Re-exported from the dependency-free module so existing importers keep working.
export { friendlyChatError, ChatInterruptedError, interruptedNoticeOf } from './chatErrors';

/** Admin-only: live system dashboard (capabilities, tool health, limits, gaps). */
export const getSystemDashboard = (): Promise<SystemDashboard> => get<SystemDashboard>('/api/system/dashboard');

export interface UnfurlResult {
  url: string;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  error?: string;
}

const unfurlCache = new Map<string, Promise<UnfurlResult>>();

/** Fetch OG/meta preview for a link (cached per URL). */
export const unfurlLink = (url: string): Promise<UnfurlResult> => {
  const cached = unfurlCache.get(url);
  if (cached) return cached;
  const p = get<UnfurlResult>(`/api/chat/unfurl?url=${encodeURIComponent(url)}`).catch((): UnfurlResult => ({ url }));
  unfurlCache.set(url, p);
  return p;
};

export interface ReadArticleResult {
  url: string;
  host: string;
  title?: string;
  byline?: string;
  image?: string;
  blocks: { type: 'h' | 'p'; text: string }[];
  ok: boolean;
  error?: string;
}

const readCache = new Map<string, Promise<ReadArticleResult>>();

/** Fetch extracted reader-mode content for an article URL (cached per URL). */
export const readArticle = (url: string): Promise<ReadArticleResult> => {
  const cached = readCache.get(url);
  if (cached) return cached;
  const p = get<ReadArticleResult>(`/api/chat/read-url?url=${encodeURIComponent(url)}`).catch(
    (): ReadArticleResult => ({ url, host: '', blocks: [], ok: false, error: 'fetch failed' })
  );
  readCache.set(url, p);
  return p;
};

/**
 * Send a chat completion request to the AI Chat Platform backend (non-streaming).
 *
 * The selected model/source travel in the body (the server reads them before the
 * global header selection), so a chat session's model is independent of whatever
 * model the rest of the app has pinned.
 */
export const sendChatMessage = async (
  req: ChatRequest,
  options?: { signal?: AbortSignal }
): Promise<ChatResponse> => {
  const res = await post<ChatRequest, ChatResponse>('/api/chat', req, options);
  boardsArrived(res?.artifacts);
  return res;
};

/**
 * Re-execute the tool call that produced a live-data widget (its `origin`) and get
 * fresh artifacts back. Server-whitelisted to pure data tools — no model involved.
 * `args` may patch the original call (e.g. a news widget switching topic).
 */
export interface RefreshArtifactResult {
  artifacts: ChatArtifact[];
  asOf?: string;
  /** Tool-supplied failure/degradation notice (present when something went wrong). */
  notice?: { level?: string; message?: string };
  /** Tool's own text when it produced no artifacts — the honest "why". */
  summary?: string;
}

export const refreshArtifact = async (
  tool: string,
  args: Record<string, unknown>
): Promise<RefreshArtifactResult> => {
  const { gatherClientContext } = await import('./clientContext');
  const clientContext = await gatherClientContext().catch(() => undefined);
  return post<{ tool: string; args: Record<string, unknown>; clientContext?: unknown }, RefreshArtifactResult>(
    '/api/chat/tool-refresh',
    { tool, args, ...(clientContext ? { clientContext } : {}) }
  );
};

/**
 * Improve a rough prompt draft without changing the user's intent. Returns the
 * enhanced text for the user to accept or discard — it never auto-sends.
 */
export interface EnhancePromptResult {
  enhanced: string;
  model?: string;
  /**
   * `'usage'`: the included usage is used up, so the server spent nothing and echoed the draft back
   * unchanged (routes/chat.ts /api/chat/enhance). The composer then says so instead of "enhancing".
   */
  skipped?: 'usage';
}

export const enhancePrompt = (text: string, options?: { signal?: AbortSignal }): Promise<EnhancePromptResult> =>
  post<{ text: string }, EnhancePromptResult>('/api/chat/enhance', { text }, options);

/**
 * Name a conversation from what the user is actually trying to do (a concise, specific
 * AI title) rather than the first 48 chars of their opening message. Runs once after
 * the first exchange; best-effort — returns an empty title on failure / no key, and the
 * caller keeps the deterministic fallback. The caller only adopts it when the title is
 * still auto-generated (a manual rename always wins).
 */
export const generateChatTitle = (
  messages: ChatRequest['messages'],
  source?: string,
  options?: { signal?: AbortSignal }
): Promise<{ title: string; model?: string }> =>
  post<{ messages: ChatRequest['messages']; source?: string }, { title: string; model?: string }>(
    '/api/chat/title',
    { messages, source },
    options
  );

/**
 * Distill durable facts about the user from a recent exchange and merge them into
 * their long-term memory. Returns the updated memory (or the existing one if there
 * was nothing new / no key configured), and `connectorData: true` when the exchange
 * may carry connected-account content. Best-effort — callers ignore failures.
 */
export const updateChatMemory = (
  messages: ChatRequest['messages'],
  memory: string,
  options?: {
    signal?: AbortSignal;
    /** `memory` was distilled from connected-account content (the sticky flag): the merge follows that policy. */
    memoryConnected?: boolean;
    /**
     * The model source the turn ran on (AIChatPlatform passes reqSource, as the auto-title gets it): the
     * merge runs on that provider and its key, under the same connected-account rules. Sent only when
     * given (the server's auto pick otherwise).
     */
    source?: string;
  }
): Promise<ChatMemoryResponse> =>
  post<{ messages: ChatRequest['messages']; memory: string; memoryConnected?: boolean; source?: string }, ChatMemoryResponse>(
    '/api/chat/memory',
    {
      messages,
      memory,
      ...(options?.memoryConnected ? { memoryConnected: true } : {}),
      ...(options?.source ? { source: options.source } : {})
    },
    options?.signal ? { signal: options.signal } : undefined
  );

/**
 * Absorb memories/custom-instructions exported from another AI tool (ChatGPT, Claude,
 * Gemini, …) into the user's long-term memory here. The server distills the content
 * into the standard bullet format and merges it with the existing memory; the caller
 * shows the result for review before saving.
 */
export const importChatMemory = (
  source: 'chatgpt' | 'claude' | 'gemini' | 'other',
  content: string,
  memory: string,
  options?: { signal?: AbortSignal }
): Promise<{ memory: string; model?: string }> =>
  post<{ source: string; content: string; memory: string }, { memory: string; model?: string }>(
    '/api/chat/memory/import',
    { source, content, memory },
    options
  );

/**
 * After an answer, fetch a few proactive follow-up suggestions the user is likely to
 * want next (rendered as clickable chips). Best-effort — callers ignore failures, and
 * the server returns an empty list when there's nothing useful or no key is configured.
 */
export const fetchFollowUps = (
  messages: ChatRequest['messages'],
  source?: string,
  options?: { signal?: AbortSignal }
): Promise<{ suggestions: string[]; model?: string }> =>
  post<{ messages: ChatRequest['messages']; source?: string }, { suggestions: string[]; model?: string }>(
    '/api/chat/followups',
    { messages, source },
    options
  );

/** The plan shape of the previous server, still understood while an older one may be answering. */
export interface LegacyDashboardPlan {
  action: 'create' | 'edit';
  name?: string;
  icon?: string;
  reason?: string;
  add: { tool: string; args: Record<string, unknown>; label?: string; density: 'compact' | 'detailed' }[];
  remove: number[];
  update: { index: number; args?: Record<string, unknown>; label?: string }[];
  message: string;
}

export interface DashboardPlanResponse {
  plan: BoardPlanResult | LegacyDashboardPlan;
  model?: string;
}

/** Ask the planner (server: ai/dashboardPlanner.ts) to turn a sentence into board changes, a board or an answer. */
export const planDashboard = async (
  command: string,
  board: PlannerBoard | null,
  options?: { signal?: AbortSignal; recent?: string[] }
): Promise<DashboardPlanResponse> => {
  const { gatherClientContext } = await import('./clientContext');
  const clientContext = await gatherClientContext().catch(() => undefined);
  return post<Record<string, unknown>, DashboardPlanResponse>(
    '/api/chat/dashboard-plan',
    { command, board, v: 2, ...(options?.recent?.length ? { recent: options.recent } : {}), ...(clientContext ? { clientContext } : {}) },
    { signal: options?.signal }
  );
};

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
  signal?: AbortSignal;
}

/** A finished reply, with what protocol version 2 adds to it. */
export type ChatStreamResponse = ChatResponse & ChatFinalReceipt;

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

/** The events both streams share. True when the event was one of them. */
const dispatchCommon = (event: string, parsed: any, handlers: ChatStreamHandlers): boolean => {
  if (event === 'status') handlers.onStatus?.(parsed as ChatStatusEvent);
  else if (event === 'attempt') handlers.onAttempt?.(parsed as ChatAttempt);
  else if (event === 'artifact') {
    if (parsed?.artifact && typeof parsed.artifact.type === 'string') handlers.onArtifact?.(parsed as ChatArtifactEvent);
  } else if (event === 'answer_done') handlers.onAnswerDone?.();
  else return false;
  return true;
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
const isStreamIdle = (err: unknown): boolean => (err as { code?: unknown } | null)?.code === 'STREAM_IDLE';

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

/**
 * Derive an AbortSignal that fires when the parent aborts OR after `ms` — so a single
 * request can be bounded by both user-cancel and a hard timeout. Call `done()` to clear.
 */
const withTimeoutSignal = (parent: AbortSignal | undefined, ms: number): { signal: AbortSignal; done: () => void } => {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (parent) {
    if (parent.aborted) ctrl.abort();
    else parent.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(new DOMException('Request timed out', 'TimeoutError')), ms);
  return {
    signal: ctrl.signal,
    done: () => {
      clearTimeout(timer);
      parent?.removeEventListener('abort', onAbort);
    }
  };
};

/**
 * The buffered (non-streaming) re-run, for a turn the server NEVER took (no `meta` event arrived:
 * the stream failed to open, a proxy withheld it, or it ended empty before the server spoke). SSE is
 * brittle on mobile networks and proxies; the buffered endpoint is far more proxy-friendly. Retried a
 * couple of times with backoff so one transient drop or a cold start doesn't sink the turn, and a
 * medium/high-thinking turn retries LIGHT: empty and slow turns are both caused by the reasoning
 * budget. The answer is pushed through onDelta so the UI renders it like a streamed one.
 */
const bufferedRecovery = async (req: ChatRequest, handlers: ChatStreamHandlers, cause: unknown): Promise<ChatResponse> => {
  const highReasoning = req.reasoningLevel === 'high' || req.reasoningLevel === 'medium';
  const retryReq: ChatRequest = highReasoning ? { ...req, reasoningLevel: 'none' } : req;
  let lastErr: unknown = cause;
  // A turn that already ran out the server's clock gets ONE more try, not three: three more full-length
  // attempts kept people staring at a spinner for minutes. A dropped connection (cheap to retry, usually
  // transient) keeps its three.
  const timedOut = isStreamIdle(cause) || /timed out|too long|timeout/i.test(cause instanceof Error ? cause.message : '');
  const attempts = timedOut ? 1 : 3;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (handlers.signal?.aborted) break;
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1000 * attempt));
    // Bound each buffered attempt so a dead/slow server can't hang the UI forever.
    const guard = withTimeoutSignal(handlers.signal, 120_000);
    try {
      const final = await sendChatMessage(retryReq, { signal: guard.signal });
      if (hasAnswerToShow(final)) {
        if (final.text?.trim()) handlers.onDelta?.(final.text);
        return final;
      }
      // Buffered also returned empty — keep trying (with the downgrade applied).
      lastErr = new Error('The model returned no response.');
    } catch (retryErr) {
      lastErr = retryErr;
      // A real server response (rate limit, missing key, …) is not worth retrying —
      // surface it immediately so the user sees the actionable message.
      if (!isTransportError(retryErr)) throw retryErr;
    } finally {
      guard.done();
    }
  }
  throw lastErr;
};

/**
 * Stream a chat completion via SSE. Calls handlers as deltas arrive and resolves
 * with the final ChatResponse (full text, citations, artifacts, usage, billing).
 *
 * Recovery (code-chat-silent-rerun). The `meta` event is the server saying it took the turn: from
 * then on it has reserved it and is running it, and it bills what the turn uses. (The server stops
 * the turn when it sees this connection close; a phone that loses signal may not tell it, so the
 * turn can also run on to its end.) So:
 *  - no `meta` (the server never took the turn): a transport drop, a silent stall, a timeout or an
 *    empty stream re-runs on the buffered endpoint (bufferedRecovery);
 *  - after `meta`, NOTHING is re-run automatically — not after tool activity, not after an empty
 *    answer. A dropped or stalled connection ends with ChatInterruptedError('connection-lost'); an
 *    answer that came back empty with ChatInterruptedError('no-answer'). The turn shows a calm
 *    notice with an explicit Retry (a partial answer stays, with its own Retry);
 *  - a server `error` event is a deliberate answer and is shown as it is (Try again).
 */
export const sendChatMessageStream = async (
  req: ChatRequest,
  handlers: ChatStreamHandlers = {}
): Promise<ChatStreamResponse> => {
  // Whether actual ANSWER CONTENT reached the user. Reasoning ("thinking") tokens and tool steps do
  // not count: a high-reasoning turn can stream a long thought trace and end with no answer.
  // (Set inside the event callback: `as` keeps TypeScript from narrowing them to their initial value.)
  let receivedContent = false as boolean;
  // The server took the turn (`meta`): never re-run it behind the person's back.
  let accepted = false as boolean;
  let final = null as ChatStreamResponse | null;
  let streamError = null as Error | null;
  try {
    const res = await postStream('/api/chat/stream', req, { signal: handlers.signal, headers: { [CHAT_STREAM_HEADER]: CHAT_STREAM_V2 } });
    await consumeEventStream(res, (event, parsed) => {
      if (dispatchCommon(event, parsed, handlers)) return;
      if (event === 'meta') {
        accepted = true;
        handlers.onMeta?.(parsed as ChatStreamMeta);
      } else if (event === 'delta' && typeof parsed.content === 'string') {
        receivedContent = true;
        handlers.onDelta?.(parsed.content);
      } else if (event === 'reasoning' && typeof parsed.reasoning === 'string') {
        handlers.onReasoning?.(parsed.reasoning);
      } else if (event === 'agent_step') {
        // Live tool-loop step: the turn is alive and its tools are running (and spending). Not
        // answer content.
        handlers.onAgentStep?.(parsed as unknown as AgentActivityEvent);
      } else if (event === 'reset') {
        // A reset wipes the content streamed so far from the screen (pre-tool narration
        // dropped before the real answer). So any content counted before this point did
        // NOT reach the user.
        receivedContent = false;
        handlers.onReset?.();
      } else if (event === 'final') {
        // A card-only answer (a chart, an itinerary, a calendar draft) IS an answer: its text may be
        // empty by design. Counting only text here failed every widget-only turn as "no response".
        if (hasAnswerToShow(parsed as unknown as ChatResponse)) receivedContent = true;
        final = parsed as ChatStreamResponse;
      } else if (event === 'refused') {
        // Refused after the stream opened: the server never ran the turn, and a second try would be refused too.
        streamError = refusalError(parsed as ChatRefusedEvent);
      } else if (event === 'error') {
        streamError = streamFailure(parsed, 'The request failed.');
      }
    });
  } catch (err) {
    if (handlers.signal?.aborted) throw err; // the person stopped: the partial turn stays
    if (streamError) throw streamError; // the server had already said why; the drop after it adds nothing
    // A whole `final` arrived and only the stream's closing bytes were lost: the turn is complete,
    // and is handled below exactly as if the stream had ended cleanly.
    if (!final) {
      if (!accepted) {
        const msg = err instanceof Error ? err.message : '';
        const tookTooLong = /timed out|too long|timeout/i.test(msg);
        if (isTransportError(err) || isStreamIdle(err) || tookTooLong) return bufferedRecovery(req, handlers, err);
        throw err;
      }
      // The server took the turn and the connection dropped (or went silent).
      throw new ChatInterruptedError('connection-lost');
    }
  }
  const lightRetry = req.reasoningLevel === 'high' || req.reasoningLevel === 'medium';
  if (streamError instanceof ChatFailureError && streamError.failure.code === 'EMPTY_ANSWER') {
    throw new ChatInterruptedError('no-answer', { lightRetry });
  }
  if (streamError) throw streamError;
  // An answer: words reached the person, or the final carries what its tools made (an image, a chart).
  if (final && (receivedContent || hasAnswerToShow(final))) return final;
  if (!accepted) {
    // The stream ended empty before the server ever spoke: it never took the turn.
    return bufferedRecovery(req, handlers, new Error('The model returned no response.'));
  }
  // No `final` after `meta`: the connection ended before the answer did. A `final` with nothing to
  // show (the model finished, and was billed, without writing anything or making anything): say so;
  // Retry runs light on a medium/high-thinking turn.
  if (!final) throw new ChatInterruptedError('connection-lost');
  throw new ChatInterruptedError('no-answer', { lightRetry });
};

export interface SwarmStreamHandlers extends ChatStreamHandlers {
  /** Live plan/agent progress trace for the swarm UI. */
  onTrace?: (trace: SwarmTraceArtifact) => void;
}

/**
 * Run a turn through the agent swarm via SSE. Streams the synthesized answer
 * (onDelta) and the live plan/agent trace (onTrace); resolves with the final
 * ChatResponse (answer + swarm_trace and agent artifacts + usage + billing).
 */
export const runSwarmStream = async (
  req: ChatRequest,
  handlers: SwarmStreamHandlers = {}
): Promise<ChatStreamResponse> => {
  // The server took the turn (`meta`): its planner, agents and synthesis are running and billed.
  let accepted = false as boolean;
  let final = null as ChatStreamResponse | null;
  let streamError = null as Error | null;
  try {
    const res = await postStream('/api/chat/swarm', { ...req, swarm: true }, { signal: handlers.signal, headers: { [CHAT_STREAM_HEADER]: CHAT_STREAM_V2 } });
    await consumeEventStream(res, (event, parsed) => {
      if (dispatchCommon(event, parsed, handlers)) return;
      if (event === 'meta') {
        accepted = true;
        handlers.onMeta?.(parsed as ChatStreamMeta);
      } else if (event === 'delta' && typeof parsed.content === 'string') handlers.onDelta?.(parsed.content);
      else if (event === 'reasoning' && typeof parsed.reasoning === 'string') handlers.onReasoning?.(parsed.reasoning);
      else if (event === 'trace') handlers.onTrace?.(parsed as SwarmTraceArtifact);
      else if (event === 'final') final = parsed as ChatStreamResponse;
      else if (event === 'refused') streamError = refusalError(parsed as ChatRefusedEvent);
      else if (event === 'error') streamError = streamFailure(parsed, 'The agents did not finish.');
    });
  } catch (err) {
    if (handlers.signal?.aborted) throw err;
    if (streamError) throw streamError;
    // A whole `final` arrived and only the stream's closing bytes were lost: handled below as usual.
    if (!final) {
      if (!accepted) throw err;
      throw new ChatInterruptedError('connection-lost');
    }
  }
  if (streamError) throw streamError;
  // A `final` with nothing to show is NOT a usable answer (reasoning consumed the budget, or the
  // agents produced nothing). One whose synthesis is empty but whose agents made cards is.
  if (!final || !hasAnswerToShow(final)) {
    // The swarm ran (and settled) its planner, agents and synthesis: a second, buffered turn would
    // be bought behind the person's back. The turn says what happened and offers Retry instead.
    if (accepted) throw new ChatInterruptedError(final ? 'no-answer' : 'connection-lost');
    // The server never took the turn (no `meta`, nothing at all came back). There's no
    // buffered-swarm endpoint, so recover with a regular completion (reasoning downgraded if it
    // was heavy) rather than failing the turn outright.
    if (!handlers.signal?.aborted) {
      const highReasoning = req.reasoningLevel === 'high' || req.reasoningLevel === 'medium';
      const fallbackReq: ChatRequest = highReasoning ? { ...req, reasoningLevel: 'none' } : req;
      try {
        const fallback = await sendChatMessage(fallbackReq, { signal: handlers.signal });
        if (hasAnswerToShow(fallback)) {
          if (fallback.text?.trim()) handlers.onDelta?.(fallback.text);
          return fallback;
        }
      } catch (fallbackErr) {
        if (!isTransportError(fallbackErr)) throw fallbackErr;
      }
    }
    throw new Error('The swarm returned no response.');
  }
  return final;
};
