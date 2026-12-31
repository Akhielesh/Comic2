import type { BoardPlanResult, PlannerBoard } from '../shared/board/plan';
import type { OpenCoverage, ReadArticleResult } from '../shared/article';
import { get, post, postStream } from './apiClient';
import { ChatInterruptedError, requestLimitWait } from './chatErrors';
import { boardsArrived } from './board/arrived';
import { answerOf, followTurn, hasAnswerToShow, isStreamIdle, isTransportError, stopChatTurn, whenServerIsUp, type ChatStreamHandlers, type ChatStreamResponse, type TurnStreamHandlers } from './turnStream';
import { CHAT_STREAM_HEADER, CHAT_STREAM_V2 } from '../shared/chatStream';
import type { ChatArtifact, ChatCompactRequest, ChatCompactResponse, ChatMemoryResponse, ChatRequest, ChatResponse, SystemDashboard } from '../apiTypes';

// The streaming itself (services/turnStream.ts); existing importers keep working.
export { hasAnswerToShow, isTransportError, StreamIdleError } from './turnStream';
export type { ChatStreamHandlers, ChatStreamMeta, ChatStreamResponse, TurnStreamHandlers as SwarmStreamHandlers } from './turnStream';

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

export type { ReadArticleResult } from '../shared/article';

const readCache = new Map<string, Promise<ReadArticleResult>>();
const readDone = new Map<string, ReadArticleResult>();

/** Put an article in hand, so opening it asks nobody. */
export const keepArticle = (url: string, article: ReadArticleResult): void => {
  readDone.set(url, article);
  readCache.set(url, Promise.resolve(article));
};

/** An article already read this visit, at once. */
export const peekArticle = (url: string): ReadArticleResult | undefined => readDone.get(url);

/** The site may answer next time: such a failure is not kept. */
const passing = (a: ReadArticleResult): boolean => !a.ok && (!a.access || a.access === 'unreachable' || a.access === 'empty');

/** An article as clean text and pictures (asked for once per address; a passing failure is asked again next time). */
export const readArticle = (url: string): Promise<ReadArticleResult> => {
  const cached = readCache.get(url);
  if (cached) return cached;
  const p = get<ReadArticleResult>(`/api/chat/read-url?url=${encodeURIComponent(url)}`)
    .catch((): ReadArticleResult => ({ url, host: '', blocks: [], ok: false, access: 'unreachable', reason: 'fetch_failed' }))
    .then((article) => {
      if (passing(article)) readCache.delete(url);
      else readDone.set(url, article);
      return article;
    });
  readCache.set(url, p);
  return p;
};

/** A page for a card's own picture and first lines: nobody asked to open it, so the server uses only its own free read. */
export const glanceArticle = (url: string): Promise<ReadArticleResult | undefined> =>
  readCache.get(url) ??
  get<ReadArticleResult>(`/api/chat/read-url?url=${encodeURIComponent(url)}&want=glance`)
    .then((article) => {
      if (article.ok) keepArticle(url, article);
      return article;
    })
    .catch(() => undefined);

const coverageCache = new Map<string, Promise<OpenCoverage[]>>();

/** Put the open versions of a story in hand, so offering them asks nobody. */
export const keepOpenCoverage = (url: string, others: OpenCoverage[]): void => {
  coverageCache.set(url, Promise.resolve(others));
};

/** The same story at publishers that are open to read. Empty when there are none, or the check did not go through. */
export const findOpenCoverage = (story: { url: string; title?: string; source?: string; publishedAt?: string; lang?: string }): Promise<OpenCoverage[]> => {
  const cached = coverageCache.get(story.url);
  if (cached) return cached;
  const query = new URLSearchParams({ url: story.url, want: 'coverage' });
  if (story.title) query.set('title', story.title.slice(0, 300));
  if (story.source) query.set('source', story.source.slice(0, 80));
  if (story.publishedAt) query.set('published', story.publishedAt);
  if (story.lang) query.set('lang', story.lang);
  const p = get<{ others?: OpenCoverage[] }>(`/api/chat/read-url?${query.toString()}`)
    .then((r) => r.others ?? [])
    .catch((): OpenCoverage[] => [])
    .then((others) => {
      if (!others.length) coverageCache.delete(story.url);
      return others;
    });
  coverageCache.set(story.url, p);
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
  args: Record<string, unknown>,
  /** `asked`: the person pressed "Try again", so a source the server leaves alone for a while is asked all the same. */
  opts: { asked?: boolean } = {}
): Promise<RefreshArtifactResult> => {
  const { gatherClientContext } = await import('./clientContext');
  const clientContext = await gatherClientContext().catch(() => undefined);
  return post<{ tool: string; args: Record<string, unknown>; clientContext?: unknown; asked?: true }, RefreshArtifactResult>(
    '/api/chat/tool-refresh',
    { tool, args, ...(clientContext ? { clientContext } : {}), ...(opts.asked ? { asked: true as const } : {}) }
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

/** Longer than the server takes with a second model (server/src/routes/chatCompact.ts) after it had to wake up. */
const COMPACT_LIMIT_MS = 180_000;

/**
 * Sum up older messages of a chat, to make room in the model that answers it (docs/features/chat-context.md). It
 * always answers with a summary: a small model's, or one the server picked out of the messages itself.
 */
export const compactChatMessages = async (request: ChatCompactRequest): Promise<ChatCompactResponse> => {
  // A connection that died without a word would leave "Summing up" on screen, and no second try, until a reload.
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), COMPACT_LIMIT_MS);
  try {
    return await post<ChatCompactRequest, ChatCompactResponse>('/api/chat/compact', request, { signal: limit.signal });
  } finally {
    clearTimeout(timer);
  }
};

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

/** A request limit that ends this soon is waited out; a longer one is shown, with the time it takes. */
const SHORT_LIMIT_MS = 10_000;

const waitUnlessStopped = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

/** Send a request again, once, when DreamStream's own limit turned it away for a few seconds: nothing had run. */
const pastShortLimit = async <T>(send: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
  try {
    return await send();
  } catch (err) {
    const wait = requestLimitWait(err);
    if (wait === undefined || wait > SHORT_LIMIT_MS) throw err;
    // A little past the end of the window, or the second one lands inside it too.
    await waitUnlessStopped(wait + 250, signal);
    if (signal?.aborted) throw err;
    return send();
  }
};

const isThinkingHard = (req: ChatRequest): boolean => req.reasoningLevel === 'high' || req.reasoningLevel === 'medium';

/** The request for the endpoint that answers in one piece: light on thinking, and not a run that can be picked up. */
const bufferedRequest = (req: ChatRequest): ChatRequest => {
  const { runId: _runId, ...rest } = req;
  return isThinkingHard(req) ? { ...rest, reasoningLevel: 'none' } : rest;
};

/**
 * The buffered (non-streaming) re-run, for a turn the server NEVER took (no `meta` event arrived:
 * the stream failed to open, a proxy withheld it, or it ended empty before the server spoke). SSE is
 * brittle on mobile networks and proxies; the buffered endpoint is far more proxy-friendly. A dropped
 * connection is tried again a couple of times with backoff; an answer that comes back empty is the
 * answer: it was run and counted, so asking again is the person's choice. A medium/high-thinking turn
 * runs LIGHT: empty and slow turns are both caused by the reasoning budget. The answer is pushed
 * through onDelta so the UI renders it like a streamed one.
 */
const bufferedRecovery = async (req: ChatRequest, handlers: ChatStreamHandlers, cause: unknown): Promise<ChatResponse> => {
  const retryReq = bufferedRequest(req);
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
      const final = await whenServerIsUp(() => pastShortLimit(() => sendChatMessage(retryReq, { signal: guard.signal }), guard.signal), {
        signal: guard.signal,
        onStarting: () => handlers.onLink?.('starting')
      });
      if (!hasAnswerToShow(final) && !final?.notices?.length) throw new ChatInterruptedError('no-answer', { lightRetry: isThinkingHard(req) });
      if (final.text?.trim()) handlers.onDelta?.(final.text);
      return final;
    } catch (retryErr) {
      lastErr = retryErr;
      // A real server response (rate limit, missing key, no words, …) is not worth retrying —
      // surface it immediately so the user sees the actionable message.
      if (!isTransportError(retryErr)) throw retryErr;
    } finally {
      guard.done();
    }
  }
  throw lastErr;
};

/** Ask over the stream; a turn that is no longer on the server is told to end before it is asked for another way. */
const askStream = (path: string, body: ChatRequest, handlers: TurnStreamHandlers, failedWords?: string) =>
  followTurn(
    () => pastShortLimit(() => postStream(path, body, { signal: handlers.signal, headers: { [CHAT_STREAM_HEADER]: CHAT_STREAM_V2 } }), handlers.signal),
    handlers,
    { runId: body.runId, failedWords }
  );

/**
 * Stream a chat completion via SSE. Calls handlers as deltas arrive and resolves
 * with the final ChatResponse (full text, citations, artifacts, usage, billing).
 *
 * Recovery (code-chat-silent-rerun). The `meta` event is the server saying it took the turn: from
 * then on it has reserved it and is running it, and it bills what the turn uses.
 *  - sent with a run id (`req.runId`): a dropped or silent connection joins the same answer again
 *    (services/turnStream.ts), so nothing is asked twice and nothing paid for is lost;
 *  - no `meta` and the server does not have the turn: a transport drop, a silent stall, a timeout or
 *    an empty stream re-runs on the buffered endpoint (bufferedRecovery);
 *  - after `meta`, NOTHING is re-run automatically — not after tool activity, not after an empty
 *    answer. A dropped connection ends with ChatInterruptedError('connection-lost'); an answer that
 *    came back empty with ChatInterruptedError('no-answer'). The turn shows a calm notice with an
 *    explicit Retry (a partial answer stays, with its own Retry);
 *  - a server `error` event is a deliberate answer and is shown as it is (Try again).
 */
export const sendChatMessageStream = async (
  req: ChatRequest,
  handlers: ChatStreamHandlers = {}
): Promise<ChatStreamResponse> => {
  const turn = await askStream('/api/chat/stream', req, handlers);
  if (!turn.accepted && !turn.error && !(turn.final && (turn.received || hasAnswerToShow(turn.final)))) {
    if (req.runId) stopChatTurn(req.runId);
    return bufferedRecovery(req, handlers, turn.cause ?? new Error('The model returned no response.'));
  }
  return answerOf(turn, { lightRetry: isThinkingHard(req) });
};

/**
 * Run a turn through the agent swarm via SSE. Streams the synthesized answer
 * (onDelta) and the live plan/agent trace (onTrace); resolves with the final
 * ChatResponse (answer + swarm_trace and agent artifacts + usage + billing).
 */
export const runSwarmStream = async (
  req: ChatRequest,
  handlers: TurnStreamHandlers = {}
): Promise<ChatStreamResponse> => {
  const turn = await askStream('/api/chat/swarm', { ...req, swarm: true }, handlers, 'The agents did not finish.');
  // The server took it: its planner, agents and synthesis ran (and were settled), so nothing is asked again here.
  if (turn.accepted || turn.error || hasAnswerToShow(turn.final)) return answerOf(turn);
  if (turn.cause) throw turn.cause;
  // The server never took the turn (no `meta`, nothing at all came back). There's no
  // buffered-swarm endpoint, so recover with a regular completion (reasoning downgraded if it
  // was heavy) rather than failing the turn outright.
  if (!handlers.signal?.aborted) {
    try {
      const fallback = await sendChatMessage(bufferedRequest(req), { signal: handlers.signal });
      if (hasAnswerToShow(fallback)) {
        if (fallback.text?.trim()) handlers.onDelta?.(fallback.text);
        return fallback;
      }
    } catch (fallbackErr) {
      if (!isTransportError(fallbackErr)) throw fallbackErr;
    }
  }
  throw new Error('The swarm returned no response.');
};
