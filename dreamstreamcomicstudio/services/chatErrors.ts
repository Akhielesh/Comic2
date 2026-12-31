// Pure, dependency-free chat error normalization. Kept standalone (no api/supabase imports)
// so it's trivially testable and safe to import from anywhere.

import { CONNECTED_CONTENT, NOTHING_SENT, type ChatAttempt, type ChatFailure, type ChatFailureAction, type ChatFailureCode } from '../shared/chatStream';
import { MISSED_WORDS } from '../shared/modelHealth';

/**
 * Turn a raw chat failure into a short, actionable, human message. The server now maps
 * upstream timeouts to friendly text, but a bare abort/timeout can still slip through
 * (e.g. a cut SSE connection), and "This operation was aborted" / "Failed to fetch" mean
 * nothing to a user — so we normalize them here too.
 */
export const friendlyChatError = (err: unknown): string => {
  const msg = String((err as Error)?.message || '').trim();
  const lower = msg.toLowerCase();
  if (!msg) return 'The request failed. Please try again.';
  if (
    lower.includes('aborted') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('stopped responding')
  ) {
    return 'The model took too long to respond and the connection timed out. Try again, or switch to a faster model.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network error') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('network connection was lost')
  ) {
    return 'The connection to the AI server was interrupted. Check your internet and try again.';
  }
  // A model that's in the catalog but not enabled on the user's provider account.
  // NVIDIA returns 404 "Function '…': Not found for account '…'"; OpenRouter returns
  // "No endpoints found for <model>". Both mean: this model isn't callable for you.
  if (
    lower.includes('not found for account') ||
    lower.includes('no endpoints found') ||
    (lower.includes('not found') && lower.includes('function'))
  ) {
    return "That model isn't available on your provider account (it's listed in the catalog but your key can't call it). Pick a different model or source.";
  }
  // Shared-key spend cap hit (OpenRouter 403 "Key limit exceeded (total limit)") or out of
  // credits (402 "requires more credits"). Never leak the raw provider JSON — give an action.
  if (
    lower.includes('key limit exceeded') ||
    (lower.includes('403') && lower.includes('limit')) ||
    lower.includes('payment required') ||
    lower.includes('requires more credits') ||
    lower.includes('insufficient credits') ||
    lower.includes('quota')
  ) {
    return 'The shared AI service is at capacity right now. Try again shortly, switch to a free model, or add your own API key in Settings.';
  }
  // Rate limited.
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many requests right now — wait a moment and try again, or switch to a different model.';
  }
  // Internal/DB error strings (e.g. Postgres "invalid input syntax for type uuid",
  // "violates foreign key constraint", "schema cache") must never reach the user verbatim.
  if (
    lower.includes('invalid input syntax') ||
    lower.includes('violates foreign key') ||
    lower.includes('schema cache') ||
    lower.includes('relation') && lower.includes('does not exist') ||
    /\buuid\b/.test(lower)
  ) {
    return 'Something went wrong on our end with that request. Please try again.';
  }
  return msg;
};

// ── A reply that ended without an answer after the server took the turn ──────────────────────
// Once the stream's `meta` event arrived, the server has reserved the turn and is running it.
// Sending the request again would buy a second turn while the first may still be running, so the
// client never re-runs it on its own (code-chat-silent-rerun): the turn ends with a calm notice and
// an explicit Retry (components/chat/ChatMessageView.tsx InterruptedNoticeCard). The copy says what
// the person saw and never claims the server stopped: a phone that lost signal may not have told it.

/** Why the reply ended: the connection dropped, or the model finished without writing anything. */
export type ChatInterruption = 'connection-lost' | 'no-answer';

/** The notice's own copy (the card adds the title and the Retry button). */
export const INTERRUPTED_COPY: Record<ChatInterruption, string> = {
  'connection-lost': 'The connection dropped before the answer could arrive.',
  'no-answer': 'The model finished without writing an answer.'
};

/**
 * The note under a partial answer that was cut the same way: the words that arrived stay on screen
 * above it, so it never says the answer did not arrive.
 */
export const INTERRUPTED_PARTIAL_COPY: Record<ChatInterruption, string> = {
  'connection-lost': "The connection dropped, so the rest of this reply didn't arrive.",
  'no-answer': 'The model stopped before finishing this reply.'
};

/**
 * The note under the earlier answer when a regenerate was cut: that version is shown again (it is
 * still the answer, and still history), so the note says only that the new one did not come.
 */
export const INTERRUPTED_KEPT_COPY: Record<ChatInterruption, string> = {
  'connection-lost': 'The connection dropped before the new version arrived. Your earlier answer is still here.',
  'no-answer': 'The new version came back empty. Your earlier answer is still here.'
};

export class ChatInterruptedError extends Error {
  readonly code = 'CHAT_INTERRUPTED';
  readonly kind: ChatInterruption;
  /** Retry once with light thinking: a medium/high-thinking turn spent its budget thinking. */
  readonly lightRetry: boolean;
  /** The server could not be asked whether it still has the answer: looking again costs nothing. */
  readonly canPickUp: boolean;
  constructor(kind: ChatInterruption, opts: { lightRetry?: boolean; canPickUp?: boolean } = {}) {
    super(INTERRUPTED_COPY[kind]);
    this.name = 'ChatInterruptedError';
    this.kind = kind;
    this.lightRetry = opts.lightRetry === true;
    this.canPickUp = opts.canPickUp === true;
  }
}

/** The notice a ChatInterruptedError leaves on its turn, or null for any other failure. */
export const interruptedNoticeOf = (
  err: unknown
): { kind: ChatInterruption; message: string; lightRetry?: true; canPickUp?: true } | null => {
  if (!err || typeof err !== 'object') return null;
  const e = err as { code?: unknown; kind?: unknown; lightRetry?: unknown; canPickUp?: unknown };
  if (e.code !== 'CHAT_INTERRUPTED') return null;
  const kind = e.kind === 'no-answer' ? 'no-answer' : e.kind === 'connection-lost' ? 'connection-lost' : null;
  if (!kind) return null;
  return {
    kind,
    message: INTERRUPTED_COPY[kind],
    ...(e.lightRetry === true ? { lightRetry: true as const } : {}),
    ...(e.canPickUp === true ? { canPickUp: true as const } : {})
  };
};

// ── A turn that failed, by cause ────────────────────────────────────────────────────────────
// What went wrong is kept as data on the turn (chatStorage.ts ChatTurn.failure), never written into
// the answer, so the card can offer the way forward that fits the cause
// (components/chat/TurnNotice.tsx). API settings are offered only when a key is the problem.

export type ChatFailureKind =
  | 'timeout'
  | 'busy'
  /** DreamStream's own limit on requests a minute: it ends by itself at a known time. */
  | 'too-fast'
  | 'down'
  | 'model-unavailable'
  | 'model-cannot'
  | 'too-long'
  | 'needs-key'
  | 'key-refused'
  /** The service turned DreamStream's own key down: nobody's own key is the problem. */
  | 'service-refused'
  | 'key-limit'
  | 'usage-used-up'
  | 'capacity'
  | 'refused'
  | 'offline'
  | 'starting'
  | 'unreachable'
  | 'signed-out'
  | 'server';

export interface ChatTurnFailure {
  kind: ChatFailureKind;
  /** The server's code, for support. */
  code?: string;
  /** The server's own plain words, kept only where they say more than our copy does. */
  detail?: string;
  model?: string;
  modelName?: string;
  retryAfterSec?: number;
  /** When asking again works (epoch ms), for a limit that ends by itself. */
  retryAt?: number;
  attempts?: ChatAttempt[];
  /** Offline: the person asked for this message to be sent once when the connection is back. Lives with the page only. */
  waiting?: true;
}

/** A stream `error` event in protocol version 2, thrown so the caller keeps every fact it carried. */
export class ChatFailureError extends Error {
  readonly failure: ChatFailure;
  constructor(failure: ChatFailure) {
    super(failure.message || 'The request failed.');
    this.name = 'ChatFailureError';
    this.failure = failure;
  }
}

const KEY_CODES = new Set([
  'MISSING_CHAT_API_KEY', 'OPENROUTER_KEY_MISSING', 'NVIDIA_KEY_MISSING', 'TEXT_KEY_MISSING', 'NO_TEXT_KEY',
  'SWARM_REQUIRES_OPENROUTER', 'RECIPE_REQUIRES_OPENROUTER'
]);
const USAGE_CODES = new Set([
  'BUDGET_EXCEEDED', 'BILLING_DENIED', 'BILLING_LIMIT_EXCEEDED', 'BILLING_LIMIT_REACHED', 'USAGE_LIMIT', 'FREE_MODEL_DAILY_LIMIT_REACHED'
]);
const CANNOT_CODES = new Set(['MODEL_NO_VISION', 'NO_FREE_VISION_MODEL', 'MODEL_NOT_CHAT_CAPABLE', 'MODEL_NOT_ALLOWED_FOR_PLAN', 'PROVIDER_REJECTED']);

const kindOfCode = (code: string, action?: ChatFailureAction): ChatFailureKind | null => {
  if (code === 'MODEL_TIMEOUT') return 'timeout';
  if (code === 'MODEL_OVERLOADED' || code === 'RATE_LIMITED') return 'busy';
  if (code === 'MODEL_DOWN' || code === 'BAD_GATEWAY') return 'down';
  if (code === 'MODEL_UNAVAILABLE' || code === 'MODEL_NOT_FOUND' || code === 'NO_FREE_MODEL_AVAILABLE' || code === 'CONNECTED_DATA_NO_PRIVATE_ENDPOINT') return 'model-unavailable';
  // The server offers the keys page only when it was the person's own key.
  if (code === 'KEY_INVALID') return action === 'switch_model' ? 'service-refused' : 'key-refused';
  if (code === 'PROVIDER_KEY_REJECTED') return 'service-refused';
  if (code === 'KEY_LIMIT') return 'key-limit';
  if (code === 'PLATFORM_CAPPED') return action === 'open_usage' ? 'usage-used-up' : 'capacity';
  if (code === 'PROVIDER_CAPACITY') return 'capacity';
  if (code === 'REFUSED' || code === 'CONTENT_POLICY' || code === 'SAFETY_BLOCKED') return 'refused';
  if (code === 'UNAUTHORIZED' || code === 'AUTH_TOKEN_EXPIRED') return 'signed-out';
  if (code === 'CONTEXT_TOO_LONG') return 'too-long';
  if (code === 'backend_starting' || code === 'backend_unreachable') return 'starting';
  if (KEY_CODES.has(code)) return 'needs-key';
  if (USAGE_CODES.has(code)) return 'usage-used-up';
  if (CANNOT_CODES.has(code)) return 'model-cannot';
  return null;
};

/** The server's words when it is the person's own key that has run out, not the shared one. */
const OWN_KEY_SPENT = /\bYour (?:[\w ]+ )?key is (?:out of credit|over its spending limit)/;

/** The server's words when it is the person's own key that was turned down, not DreamStream's. */
const OWN_KEY_REFUSED = /\bYour (?:[\w ]+ )?key was refused/;

/** Our own limit on requests names its bucket (server/src/middleware/rateLimit.ts); a busy model's does not. */
const ownLimitMs = (details: unknown): number | undefined => {
  const d = (details && typeof details === 'object' ? details : {}) as { scope?: unknown; retryAfterMs?: unknown };
  if (typeof d.scope !== 'string') return undefined;
  return typeof d.retryAfterMs === 'number' && d.retryAfterMs > 0 ? d.retryAfterMs : 0;
};

/** How long DreamStream's own request limit still lasts, in milliseconds. Undefined when that is not what failed. */
export const requestLimitWait = (err: unknown): number | undefined => {
  const e = (err && typeof err === 'object' ? err : {}) as { status?: unknown; code?: unknown; details?: unknown; retryAfterSeconds?: unknown };
  const ms = e.status === 429 && e.code === 'RATE_LIMITED' ? ownLimitMs(e.details) : undefined;
  return ms === 0 && typeof e.retryAfterSeconds === 'number' ? e.retryAfterSeconds * 1000 : ms;
};

/** The last resort, for a failure that arrived as words alone (an older server, a proxy). */
const kindOfText = (text: string): ChatFailureKind => {
  const t = text.toLowerCase();
  if (/timed out|timeout|too long|stopped responding|aborted/.test(t)) return 'timeout';
  if (/failed to fetch|network ?error|load failed|connection was lost|connection to the ai server/.test(t)) return 'unreachable';
  if (/no endpoints found|not found for account|isn't available|not available|function .*not found|no (?:endpoint|service) for this model/.test(t)) return 'model-unavailable';
  if (OWN_KEY_SPENT.test(text)) return 'key-limit';
  if (/at capacity|out of credits?|key limit exceeded|requires more credits|insufficient credits|payment required|quota/.test(t)) return 'capacity';
  if (/429|rate limit|too many requests|overloaded|busy/.test(t)) return 'busy';
  if (/(needs?|requires?|missing|add) .*\bkey\b/.test(t)) return 'needs-key';
  if (/(invalid|incorrect|expired) .*\bkey\b/.test(t)) return 'key-refused';
  return 'server';
};

/** Kinds whose own server message says something our copy cannot (a plan limit, a missing ability). */
const KEEPS_DETAIL = new Set<ChatFailureKind>(['model-cannot', 'too-long', 'needs-key', 'usage-used-up', 'refused', 'server']);

/** Server words fit to show: friendlyChatError's own cleaning, and nothing that reads like a dump. */
const safeDetail = (message: string): string | undefined => {
  const text = friendlyChatError(new Error(message)).trim();
  if (!text || text.length > 400 || /[{}<>]|https?:\/\/|\bat \S+:\d+/.test(text)) return undefined;
  return /^(the request failed|internal server error|bad gateway|service unavailable|something went wrong)/i.test(text) ? undefined : text;
};

/**
 * The server's words to keep. What it says about connected-account content is always kept: nobody else can say that
 * nothing was sent, and why.
 */
const detailOf = (kind: ChatFailureKind, message: string): string | undefined =>
  message && (KEEPS_DETAIL.has(kind) || message.includes(CONNECTED_CONTENT)) ? safeDetail(message) : undefined;

/**
 * What a failed turn is, from the most exact fact available: the stream's failure code, then the
 * response's code and status, then the words. `online` is the browser's own word on the connection.
 */
export const classifyChatFailure = (err: unknown, ctx: { online?: boolean; model?: string; modelName?: string } = {}): ChatTurnFailure => {
  const e = (err && typeof err === 'object' ? err : {}) as {
    message?: unknown; status?: unknown; code?: unknown; details?: { code?: unknown; contentType?: unknown } | null; retryAfterSeconds?: unknown; failure?: ChatFailure;
  };
  const v2 = e.failure && typeof e.failure === 'object' ? e.failure : undefined;
  const message = String(v2?.message ?? e.message ?? '');
  const code = [v2?.code, e.code, e.details?.code].find((c): c is string => typeof c === 'string' && c.length > 0);
  const status = typeof e.status === 'number' ? e.status : undefined;
  let kind: ChatFailureKind | null = code ? kindOfCode(code, v2?.action) : null;
  if (!kind && status === 0) kind = 'unreachable';
  if (!kind && status === 401) kind = 'signed-out';
  if (!kind && status === 402) kind = 'usage-used-up';
  if (!kind && status === 429) kind = 'busy';
  if (!kind && status === 504) kind = 'timeout';
  // Nothing of ours answered: still starting. A web page in place of the answer is an address that leads elsewhere.
  if (!kind && !code && (status === 502 || status === 503)) kind = typeof e.details?.contentType === 'string' ? 'unreachable' : 'starting';
  if (!kind) kind = kindOfText(message);
  if (kind === 'capacity' && OWN_KEY_SPENT.test(message)) kind = 'key-limit';
  if (kind === 'service-refused' && OWN_KEY_REFUSED.test(message)) kind = 'key-refused';
  const limitMs = kind === 'busy' && !v2 ? requestLimitWait(err) : undefined;
  if (limitMs !== undefined) kind = 'too-fast';
  if ((kind === 'unreachable' || kind === 'server' || kind === 'starting') && ctx.online === false) kind = 'offline';
  const retryAfter =
    v2?.retryAfterSec ?? (limitMs ? Math.ceil(limitMs / 1000) : typeof e.retryAfterSeconds === 'number' ? e.retryAfterSeconds : undefined);
  const detail = detailOf(kind, message);
  const model = v2?.model ?? ctx.model;
  const modelName = v2?.modelName ?? ctx.modelName;
  return {
    kind,
    ...(code ? { code } : {}),
    ...(detail ? { detail } : {}),
    ...(model ? { model } : {}),
    ...(modelName ? { modelName } : {}),
    ...(retryAfter && retryAfter > 0 ? { retryAfterSec: Math.round(retryAfter) } : {}),
    ...(kind === 'too-fast' && retryAfter ? { retryAt: Date.now() + retryAfter * 1000 } : {}),
    ...(v2?.attempts?.length ? { attempts: v2.attempts } : {})
  };
};

export type FailureActionId =
  | 'retry' | 'faster' | 'choose-model' | 'use-auto' | 'open-keys' | 'open-usage' | 'new-chat' | 'sign-in'
  /** Offline: send this once when the connection is back, or no longer. */
  | 'when-online' | 'cancel-wait'
  /** Free only is on and no free model can take this message: a paid one may, for this message alone. */
  | 'allow-paid'
  /** The server may still have this answer: ask it again, which costs nothing. */
  | 'pick-up';

/** The failure is about the connected-account content in the chat, and `detail` says so. */
export const saysNothingWasSent = (f: ChatTurnFailure): f is ChatTurnFailure & { detail: string } => Boolean(f.detail?.includes(CONNECTED_CONTENT));

/** The card's words and its ways forward, the likeliest first. */
export const failureCopy = (f: ChatTurnFailure): { title: string; body: string; actions: FailureActionId[] } => {
  const who = f.modelName || 'The model';
  if (saysNothingWasSent(f)) {
    // Connected content never goes to a free model, so past a spent key or a full service only waiting or a key helps.
    const title = f.detail.includes(NOTHING_SENT) ? 'This message was not sent to a model' : 'The answer could not be finished';
    if (f.kind === 'capacity') return { title, body: f.detail, actions: ['retry', 'open-keys'] };
    if (f.kind === 'key-limit') return { title, body: f.detail, actions: ['open-keys', 'retry'] };
    if (f.kind === 'model-unavailable') return { title: `${who} cannot take this message`, body: f.detail, actions: ['choose-model', 'use-auto', 'retry'] };
  }
  const again = f.retryAfterSec ? ` Try again in ${waitWords(f.retryAfterSec)}.` : '';
  switch (f.kind) {
    case 'timeout':
      return { title: `${who} did not answer in time`, body: 'Your message is saved here.', actions: ['retry', 'faster'] };
    case 'down':
      return { title: `${who} did not answer`, body: 'The service that runs it has a problem. Your message is saved here.', actions: ['use-auto', 'retry', 'choose-model'] };
    case 'busy':
      return { title: `${who} is too busy right now`, body: `Too many people are asking it at once.${again || ' Try again in a moment, or use another model.'}`, actions: ['retry', 'use-auto', 'choose-model'] };
    case 'too-fast':
      return {
        title: 'Many requests in a short time',
        body: `Your message is saved here. ${f.retryAfterSec ? `You can go on in ${waitWords(f.retryAfterSec)}.` : 'You can go on now.'}`,
        actions: ['retry']
      };
    case 'service-refused':
      return { title: 'The AI service refused this', body: 'This is on our side, not yours. Your message is saved here.', actions: ['use-auto', 'choose-model', 'retry'] };
    case 'model-unavailable':
      return { title: `${who} is not available`, body: 'It is listed, but it cannot be used for this message right now.', actions: ['choose-model', 'use-auto'] };
    case 'model-cannot':
      if (f.code === 'NO_FREE_VISION_MODEL') {
        return {
          title: 'No free model can see this picture',
          body: 'Nothing was sent. A paid model can answer this one message, and it counts toward your usage.',
          actions: ['allow-paid', 'choose-model']
        };
      }
      return { title: `${who} cannot do this`, body: f.detail || 'Another model can.', actions: ['choose-model', 'use-auto'] };
    case 'too-long':
      return { title: `${who} cannot read a chat this long`, body: f.detail || 'Use a model that reads more, or start a new chat.', actions: ['choose-model', 'use-auto', 'new-chat'] };
    case 'needs-key':
      return { title: f.code === 'MISSING_CHAT_API_KEY' ? 'There is no key to use here' : 'This model needs your own key', body: f.detail || 'Add a key for it, or let Auto use a model that needs none.', actions: ['open-keys', 'use-auto'] };
    case 'key-refused':
      return { title: 'Your key was not accepted', body: 'The provider turned it down. Check that it is still valid.', actions: ['open-keys', 'use-auto'] };
    case 'key-limit':
      return { title: 'Your key has reached its limit', body: 'The provider will not take more on this key until its limit is raised or resets.', actions: ['open-keys', 'use-auto'] };
    case 'usage-used-up':
      return { title: 'You have used your allowance', body: f.detail || 'It comes back when your usage resets.', actions: ['open-usage', 'retry'] };
    case 'capacity':
      return { title: 'The shared AI service is full right now', body: `DreamStream shares it between everyone.${again || ' Try again shortly, or use another model.'}`, actions: ['use-auto', 'choose-model', 'retry'] };
    case 'refused':
      return { title: `${who} would not answer this`, body: f.detail || 'You can reword it, or ask another model.', actions: ['choose-model'] };
    case 'offline':
      return f.waiting
        ? { title: 'Waiting for your connection', body: 'Your message is sent once, when you are back online. Keep this page open.', actions: ['cancel-wait'] }
        : { title: 'You are offline', body: 'Your message is saved here. It can be sent when you are back online.', actions: ['when-online', 'retry'] };
    case 'starting':
      return { title: 'The server is still starting', body: 'It is taking longer than usual. Your message is saved here.', actions: ['retry'] };
    case 'unreachable':
      return { title: 'DreamStream could not be reached', body: 'The connection failed before an answer started.', actions: ['retry'] };
    case 'signed-out':
      return { title: 'You are signed out', body: 'Sign in again, then send this once more. Your message is saved here.', actions: ['sign-in', 'retry'] };
    default:
      return { title: 'Something went wrong on our side', body: f.detail || 'Your message is saved here.', actions: ['retry', 'use-auto', 'choose-model'] };
  }
};

const waitWords = (sec: number): string =>
  sec < 1.5 ? '1 second' : sec < 90 ? `${Math.round(sec)} seconds` : sec < 5400 ? `${Math.round(sec / 60)} minutes` : `${Math.round(sec / 3600)} hours`;

/** Plain words for one failed attempt in a receipt: the switch line's own, without "was". */
export const attemptWords = (code?: ChatFailureCode): string => MISSED_WORDS[code ?? 'UNKNOWN'].replace(/^was /, '');

// Turns saved before `failure` existed carry the failure inside their words. They are read back into the same card
// when shown; the saved turn is left as it is.
const LEGACY_FAILED = /^\*\*Couldn't complete that\.\*\*\s*/;
const LEGACY_KEY_HINT = /\s*If this keeps happening, check your API key in Settings → API Configuration\.\s*$/;
const LEGACY_CUT = /\n+---\n\*⚠️ Response interrupted: ([\s\S]*?)\*\s*$/;

/** The failure an older saved error turn stands for. */
export const legacyFailureOf = (content: string): ChatTurnFailure => {
  const words = content.replace(LEGACY_FAILED, '').replace(LEGACY_KEY_HINT, '').trim();
  const kind = kindOfText(words);
  const detail = detailOf(kind, words);
  return { kind, ...(detail ? { detail } : {}) };
};

/** An older partial answer: its own words, and why it stopped. Null when the text carries no such note. */
export const legacyCutOf = (content: string): { content: string; note: string } | null => {
  const m = LEGACY_CUT.exec(content);
  return m ? { content: content.slice(0, m.index).trimEnd(), note: m[1].trim() } : null;
};
