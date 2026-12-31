// Shared, typed provider errors.
//
// A model-call timeout is an UPSTREAM / model condition (the chosen model was too slow),
// NOT a server bug. Surfacing it as a generic 500 INTERNAL_ERROR mislabels it in the
// logs and masks the actionable message in production. This tags it as a 504 with a
// user-safe message so the API answers with GATEWAY_TIMEOUT / MODEL_TIMEOUT and the
// "pick a faster model" guidance reaches the user instead of "Unexpected server error".

import { redactSecrets } from '../../lib/redact.js';
import { CONNECTED_CONTENT, type ChatFailure, type ChatFailureAction, type ChatFailureCode } from '../../../../shared/chatStream.js';
import type { GenerateTextResult } from './types.js';

export type TaggedError = Error & {
  status?: number;
  publicCode?: string;
  /** A message that is safe to show the user even in production (not masked as a 5xx). */
  publicMessage?: string;
  /** The vendor's own HTTP status (vendorHttpError); `status` is what our API answers. */
  vendorStatus?: number;
  /** The failed call used the person's own key. */
  byok?: boolean;
  /** Seconds the vendor asked us to wait (a Retry-After header). */
  retryAfterSec?: number;
  /** The request had gone out and we cut it: the vendor had the prompt, so it is metered. */
  cutInFlight?: boolean;
};

// Build a tagged 504 timeout error. `message` is kept for logs; `publicMessage`
// (defaults to `message`) is what the user sees — keep it free of internal labels.
export const makeTimeoutError = (message: string, publicMessage?: string): TaggedError => {
  const err = new Error(message) as TaggedError;
  err.status = 504;
  err.publicCode = 'MODEL_TIMEOUT';
  err.publicMessage = publicMessage ?? message;
  return err;
};

export const modelTimeoutError = (timeoutMs: number): TaggedError => {
  const seconds = Math.round(timeoutMs / 1000);
  return makeTimeoutError(`The model took too long to respond (timed out after ${seconds}s). Please try again, or pick a faster model.`);
};

/** A stream we cancelled because nothing (or nothing more) came: the vendor had the prompt. */
export const streamTimeoutError = (timeoutMs: number): TaggedError => {
  const err = modelTimeoutError(timeoutMs);
  err.cutInFlight = true;
  return err;
};

/** Seconds from a Retry-After header (a number, or an HTTP date). Undefined when absent or unreadable. */
export const retryAfterSeconds = (value: string | null | undefined, now = Date.now()): number | undefined => {
  const raw = String(value ?? '').trim();
  if (!raw) return undefined;
  const seconds = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : (Date.parse(raw) - now) / 1000;
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(3_600, Math.ceil(seconds)) : undefined;
};

/**
 * Keep the words that had already streamed on the error of a stream that broke part-way, so the chat
 * engine can meter them and show them. Non-enumerable: it never reaches a log line or a payload.
 */
export const withPartialResult = <E extends object>(err: E, partial: GenerateTextResult): E => {
  Object.defineProperty(err, 'partialResult', { value: partial, enumerable: false, configurable: true });
  return err;
};

export const partialResultOf = (err: unknown): GenerateTextResult | undefined =>
  (err as { partialResult?: GenerateTextResult } | null | undefined)?.partialResult;

// Map an upstream provider HTTP failure to a tagged error that carries a server-safe status
// and a user-safe publicMessage. Without this, a provider 403/402/4xx/5xx is thrown as a bare
// Error with no `.status`, so the error handler defaults it to 500 "Unexpected server error"
// (mislabeling it in server_error telemetry) and the raw provider JSON can leak via the SSE
// path. The original `logMessage` is preserved as the Error message for logs AND so the
// existing message-based retriable checks (which look for "404"/"429"/"rate limit") still work.
export const makeProviderError = (
  status: number,
  logMessage: string,
  opts: { byok?: boolean; retryAfterSec?: number } = {}
): TaggedError => {
  const err = new Error(logMessage) as TaggedError;
  const lower = logMessage.toLowerCase();
  err.vendorStatus = status;
  if (opts.byok !== undefined) err.byok = opts.byok;
  if (opts.retryAfterSec !== undefined) err.retryAfterSec = opts.retryAfterSec;
  // Shared-key spend cap (OpenRouter 403 "Key limit exceeded (total limit)") → capacity, not a bug.
  if (status === 403 && /key limit|limit exceeded|quota|insufficient/.test(lower)) {
    err.status = 503;
    err.publicCode = 'PROVIDER_CAPACITY';
    err.publicMessage = opts.byok
      ? 'Your key is over its spending limit. Raise the limit or top it up, then try again.'
      : 'The shared AI service is at capacity right now. Try again shortly, switch to a free model, or add your own API key in Settings.';
    return err;
  }
  // Out of credits (402 "requires more credits, or fewer max_tokens").
  if (status === 402 || /requires more credits|insufficient credits|payment required/.test(lower)) {
    err.status = 503;
    err.publicCode = 'PROVIDER_CAPACITY';
    err.publicMessage = opts.byok
      ? 'Your key is out of credit. Top it up, then try again.'
      : 'The shared AI service is temporarily out of credits. Switch to a free model or add your own API key in Settings.';
    return err;
  }
  // Rate limited.
  if (status === 429 || /rate.?limit|too many requests/.test(lower)) {
    err.status = 429;
    err.publicCode = 'RATE_LIMITED';
    err.publicMessage = 'Too many requests right now — wait a moment and try again, or switch to a different model.';
    return err;
  }
  // A bad/unknown model id passed through to the provider (e.g. an image model on the chat path).
  if (status === 400 && /not a valid model|valid model id|unknown model|no such model/.test(lower)) {
    err.status = 400;
    err.publicCode = 'MODEL_NOT_FOUND';
    err.publicMessage = "That model isn't available. Pick another model from the Model Library, or use Auto.";
    return err;
  }
  // Upstream 5xx is the provider's fault, not ours → 502 Bad Gateway with a safe message.
  if (status >= 500) {
    err.status = 502;
    err.publicCode = 'BAD_GATEWAY';
    err.publicMessage = 'The AI provider had a temporary problem. Please try again.';
    return err;
  }
  // A refused key (a 403 about the content is not one). The status is kept for existing callers.
  if (status === 401 || (status === 403 && !/moderation|flagged|safety|content.?policy/.test(lower))) {
    err.status = status;
    err.publicCode = 'PROVIDER_KEY_REJECTED';
    err.publicMessage = opts.byok
      ? 'Your API key was refused. Check it in Settings → API keys.'
      : 'The AI service refused the request. Please try again later.';
    return err;
  }
  // Other 4xx: preserve the status but don't expose the raw body.
  err.status = status;
  return err;
};

// A failed vendor HTTP call, made with a person's key or the platform's. The message keeps the
// shape the rest of the server reads ("<Label> <path> failed: <status> …": comic/llm.ts statusOf,
// the fallback and retry checks that look for 404/429/503) and the vendor's short error code (so
// words like content_policy_violation still reach the safety classifiers), but never the raw body:
// the detail is the vendor's own error message, redacted (lib/redact.ts) and capped, because some
// vendors echo the key they refused.
//
// The vendor's status is kept as `.vendorStatus` (and in the message); `.status` is what our own
// API answers, mapped like makeProviderError: a vendor 401 passed through would read as "your
// session expired" in the app, a 403 as "check your plan", a 404 as "the app may be mid-deploy",
// and a vendor 4xx would drop out of the server_error telemetry.
const VENDOR_CODE_RE = /^[A-Za-z0-9_.-]{1,48}$/;
const VENDOR_DETAIL_MAX = 160;
const VENDOR_STATUS_TEXT_MAX = 60;
/** Bodies past this size are not parsed as JSON; their first characters are the detail. */
const VENDOR_JSON_MAX = 65_536;

const vendorCode = (...candidates: unknown[]): string | undefined => {
  for (const c of candidates) {
    if (typeof c !== 'string' && typeof c !== 'number') continue;
    const s = String(c);
    // A numeric code only repeats the HTTP status (OpenRouter, Gemini); a word says more.
    if (/^\d+$/.test(s)) continue;
    // A "code" shaped like a key is dropped, never printed: the code is not redacted otherwise.
    if (VENDOR_CODE_RE.test(s) && redactSecrets(s) === s) return s;
  }
  return undefined;
};

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

/** The vendor's error code and message from an OpenAI, Anthropic, Gemini or OpenRouter style body. */
const readVendorBody = (bodyText: string): { code?: string; message?: string } => {
  if (!bodyText || bodyText.length > VENDOR_JSON_MAX) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return {};
  }
  const root = (Array.isArray(parsed) ? parsed[0] : parsed) as Record<string, unknown> | null;
  if (!root || typeof root !== 'object') return {};
  const inner = root.error;
  if (typeof inner === 'string') return { code: vendorCode(root.code, root.type, root.status), message: inner };
  const e = (inner && typeof inner === 'object' ? inner : root) as Record<string, unknown>;
  const message = [e.message, root.message, root.detail, root.error_description].find((m): m is string => typeof m === 'string' && m.trim() !== '');
  return { code: vendorCode(e.code, e.type, e.status), message };
};

/** A spend cap or an empty balance, in a vendor's words (a 403 that is not a refused key). */
const VENDOR_CAPACITY_RE = /key limit|limit exceeded|spending limit|quota|insufficient|credit|billing|balance/i;
/** A refusal of the content rather than of the key. */
const VENDOR_SAFETY_RE = /content.?policy|safety|moderation|flagged|prohibited/i;

/** Our status, public code and user-safe sentence for a vendor's HTTP failure. */
const mapVendorStatus = (
  label: string,
  status: number,
  text: string,
  byok: boolean
): { status: number; publicCode: string; publicMessage: string } => {
  if (status === 402 || (status === 403 && VENDOR_CAPACITY_RE.test(text))) {
    return {
      status: 503,
      publicCode: 'PROVIDER_CAPACITY',
      publicMessage: byok
        ? `Your ${label} key is out of credit or over its spending limit. Top it up or raise the limit, then try again.`
        : 'The AI service is out of credit right now. Try again later, or add your own key in Settings → API keys.'
    };
  }
  // A 403 for the content (a safety filter) is not a refused key: it takes the generic sentence.
  if (status === 401 || (status === 403 && !VENDOR_SAFETY_RE.test(text))) {
    return {
      status: 502,
      publicCode: 'PROVIDER_KEY_REJECTED',
      publicMessage: byok
        ? `Your ${label} key was refused. Check it in Settings → API keys.`
        : 'The AI service refused the request. Please try again later.'
    };
  }
  if (status === 404) {
    return { status: 502, publicCode: 'MODEL_NOT_FOUND', publicMessage: `That model isn't available from ${label} right now. Pick another model.` };
  }
  if (status === 429) {
    return { status: 429, publicCode: 'RATE_LIMITED', publicMessage: `${label} is busy right now (too many requests). Wait a moment and try again.` };
  }
  if (status >= 500) {
    return { status: 502, publicCode: 'BAD_GATEWAY', publicMessage: `${label} had a temporary problem. Please try again.` };
  }
  // Any other vendor 4xx (400, 413, 422 …) is a request the vendor turned down: still the
  // upstream's answer, not a bad request from our client, and worth a server_error row. Its own
  // code (not BAD_GATEWAY) so comic/llm.ts keeps treating it as a refusal, not a blip to retry.
  return { status: 502, publicCode: 'PROVIDER_REJECTED', publicMessage: `${label} couldn't take this request. Try again, rephrase it, or pick another model.` };
};

export const vendorHttpError = (
  label: string,
  path: string,
  status: number,
  statusText: string,
  bodyText: string,
  opts: { byok?: boolean; retryAfterSec?: number } = {}
): TaggedError => {
  const body = typeof bodyText === 'string' ? bodyText : '';
  const { code, message } = readVendorBody(body);
  // A non-JSON (or message-less) body gives its first characters. Redaction runs before the clip
  // (redactSecrets caps its own input and drops a token the cap cuts), so no key fragment is kept.
  const detail = clip(redactSecrets(message ?? body), VENDOR_DETAIL_MAX);
  const reason = clip(redactSecrets(String(statusText || '')), VENDOR_STATUS_TEXT_MAX);
  const parts = [`${label} ${path} failed: ${status}`];
  if (reason) parts.push(reason);
  if (code) parts.push(`(${code})`);
  if (detail) parts.push(detail);
  const err = new Error(parts.join(' ')) as TaggedError;
  err.vendorStatus = status;
  if (opts.byok !== undefined) err.byok = opts.byok;
  if (opts.retryAfterSec !== undefined) err.retryAfterSec = opts.retryAfterSec;
  const mapped = mapVendorStatus(label, status, `${code ?? ''} ${detail}`, Boolean(opts.byok));
  err.status = mapped.status;
  err.publicCode = mapped.publicCode;
  err.publicMessage = mapped.publicMessage;
  return err;
};

// Produce a message that is always safe to show the user (used on the SSE error path, which
// bypasses the Express error handler). Prefers an explicit publicMessage; otherwise passes
// through only short, detail-free upstream phrasings and falls back to a generic line — so raw
// provider JSON, SQL, or stack text never reaches the chat transcript.
export const safeClientMessage = (error: unknown, fallback = 'The request failed. Please try again.'): string => {
  const e = error as TaggedError | undefined;
  if (e && typeof e.publicMessage === 'string' && e.publicMessage.trim()) return e.publicMessage;
  const msg = String((e as Error)?.message || '').trim();
  // Allow only clean, actionable phrasings with no internal markers (no JSON, "failed:", codes, SQL).
  if (
    msg &&
    msg.length <= 180 &&
    !/[{}]|failed:|status|syntax|constraint|schema cache|http|\b\d{3}\b/i.test(msg) &&
    /no response|too long|timed out|no endpoints|not available|try again|faster model/i.test(msg)
  ) {
    return msg;
  }
  return fallback;
};

// ── What went wrong, for the chat chain and the person ──────────────────────────────────────────

/** The vendor could not be reached, or the connection dropped. */
const UNREACHABLE_RE = /fetch failed|network|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up|other side closed|\bterminated\b/i;
/** Words of a refusal of the content itself (a safety filter), not of the key. */
const CONTENT_REFUSED_RE = /content.?policy|content.?filter|safety|moderation|flagged|prohibited content/i;
/** A model that cannot serve this account, region or request shape at all. */
const NOT_SERVED_RE = /no endpoints|not a valid model|valid model id|unknown model|no such model|model.{0,20}not (?:found|available|exist)|not (?:supported|available) in your (?:country|region)|region.{0,20}not supported/i;

/** The conversation does not fit what the model can read, in the vendors' words. */
const TOO_LONG_RE =
  /context.?length|context.?window|maximum context|(?:prompt|input|request|messages?).{0,24}(?:is|are) too (?:long|large)|too many (?:input )?tokens|reduce the length|(?:input|prompt) tokens?.{0,40}(?:exceed|limit)|exceeds? .{0,40}(?:maximum|max|limit).{0,24}tokens/i;

/** How many tokens the model reads at most, when its refusal says so ("maximum context length is 8192 tokens"). */
export const contextLimitFrom = (error: unknown): number | undefined => {
  const text = String((error as Error | undefined)?.message || error || '');
  const said =
    /(?:maximum context length|context length|context window|maximum|limit)(?: of| is|:)?\s*(\d[\d,]{3,})(?:\s*tokens)?/i.exec(text)?.[1] ??
    /(\d[\d,]{3,})\s*(?:tokens? )?(?:maximum|max|limit)/i.exec(text)?.[1] ??
    /allowed \((\d+)\)/i.exec(text)?.[1];
  const tokens = Number(said?.replace(/,/g, ''));
  return Number.isFinite(tokens) && tokens >= 1_000 ? tokens : undefined;
};

const isTimeoutLike = (err: TaggedError | undefined, text: string): boolean =>
  err?.publicCode === 'MODEL_TIMEOUT' || /timed out|took too long|stopped responding/i.test(text);

/** The cause of a failed model call. Total: anything it cannot read is UNKNOWN. */
export const chatFailureCode = (error: unknown): ChatFailureCode => {
  const err = (error && typeof error === 'object' ? error : undefined) as TaggedError | undefined;
  const text = String(err?.message || error || '');
  const code = err?.publicCode;
  // The HTTP status the vendor answered: tagged, or in the "failed: NNN" shape every adapter writes.
  const status = err?.vendorStatus ?? (Number(/\bfailed:\s*(\d{3})\b/.exec(text)?.[1]) || undefined);
  if (code === 'EMPTY_ANSWER') return 'EMPTY_ANSWER';
  if (code === 'CONNECTED_DATA_NEEDS_STANDARD_MODEL') return 'REFUSED';
  if (code === 'CONNECTED_DATA_NO_PRIVATE_ENDPOINT') return 'MODEL_UNAVAILABLE';
  if (code === 'PROVIDER_CAPACITY') return err?.byok ? 'KEY_LIMIT' : 'PLATFORM_CAPPED';
  if (isTimeoutLike(err, text)) return 'MODEL_TIMEOUT';
  if (code === 'RATE_LIMITED' || status === 429) return 'RATE_LIMITED';
  // Asked before the model checks: some of these answers name the model too.
  if ((status === undefined || status === 400 || status === 413 || status === 422) && TOO_LONG_RE.test(text)) return 'CONTEXT_TOO_LONG';
  if (code === 'MODEL_NOT_FOUND' || status === 404 || NOT_SERVED_RE.test(text)) return 'MODEL_UNAVAILABLE';
  if ((status === undefined || status < 500) && CONTENT_REFUSED_RE.test(text)) return 'REFUSED';
  if (code === 'PROVIDER_KEY_REJECTED' || status === 401 || status === 403) return 'KEY_INVALID';
  if (status === 503 || status === 529 || /\boverloaded\b/i.test(text)) return 'MODEL_OVERLOADED';
  if (code === 'BAD_GATEWAY' || (status !== undefined && status >= 500) || UNREACHABLE_RE.test(text)) return 'MODEL_DOWN';
  return 'UNKNOWN';
};

/**
 * Causes another model can fix. A key, a spend cap or a refusal follows the person to the next model; a chat that is too
 * long needs one that reads more, which the turn picks itself (ai/chat.ts).
 */
export const canSwitchAfter = (code: ChatFailureCode): boolean =>
  code !== 'KEY_INVALID' && code !== 'KEY_LIMIT' && code !== 'PLATFORM_CAPPED' && code !== 'REFUSED' && code !== 'CONTEXT_TOO_LONG';

/**
 * A failed chat turn as the person should hear it: the cause, one plain sentence and the one thing
 * that helps. `open_keys` is offered only when the turn ran on the person's own key.
 */
export const classifyChatError = (
  error: unknown,
  ctx: { model?: string; modelName?: string; provider?: string; byok?: boolean; pinned?: boolean } = {}
): ChatFailure => {
  const err = (error && typeof error === 'object' ? error : undefined) as TaggedError | undefined;
  const code = chatFailureCode(error);
  const own = err?.byok ?? ctx.byok ?? false;
  const name = ctx.modelName || 'The model';
  // A turn that holds connected-account content has its own sentence, which says what was not sent and why.
  const connected = Boolean(err?.publicMessage?.includes(CONNECTED_CONTENT));
  const words: Record<ChatFailureCode, { message: string; action: ChatFailureAction; retryable: boolean }> = {
    MODEL_TIMEOUT: { message: `${name} did not answer in time. Try again, or use another model.`, action: 'retry', retryable: true },
    MODEL_OVERLOADED: { message: `${name} is too busy right now. Try again, or use another model.`, action: 'retry', retryable: true },
    MODEL_DOWN: { message: `${name} is not answering right now. Try again, or use another model.`, action: 'retry', retryable: true },
    RATE_LIMITED: {
      message: err?.retryAfterSec
        ? `${name} is too busy right now. Wait ${err.retryAfterSec} seconds, or use another model.`
        : `${name} is too busy right now. Wait a moment, or use another model.`,
      action: 'wait',
      retryable: true
    },
    MODEL_UNAVAILABLE: { message: `${name} is not available right now. Use another model.`, action: 'switch_model', retryable: false },
    KEY_INVALID: own
      ? { message: 'Your API key was refused. Check it in Settings.', action: 'open_keys', retryable: false }
      : { message: 'The AI service refused the request. This is on our side, not yours. Use another model, or try again later.', action: 'switch_model', retryable: false },
    KEY_LIMIT: { message: 'Your API key is out of credit or over its spending limit. Top it up, then try again.', action: 'open_keys', retryable: false },
    // Auto plans the next turn on free models (ai/providerCircuit.ts), so trying again works there; a
    // pinned paid model would only hit the same limit. Connected content goes to no free model, so it waits.
    PLATFORM_CAPPED: ctx.pinned && !connected
      ? { message: 'The shared AI service has reached its limit. Pick a free model, or add your own API key in Settings.', action: 'switch_model', retryable: false }
      : { message: 'The shared AI service has reached its limit. Try again to use a free model, or add your own API key in Settings.', action: 'retry', retryable: true },
    EMPTY_ANSWER: { message: `${name} sent back an empty answer. Try again, or use another model.`, action: 'retry', retryable: true },
    CONTEXT_TOO_LONG: {
      message: `${name} cannot read a chat of this length. Use a model that reads more, or start a new chat.`,
      action: 'switch_model',
      retryable: false
    },
    REFUSED: { message: `${name} declined this request. Rephrase it, or use another model.`, action: 'switch_model', retryable: false },
    UNKNOWN: {
      message: 'The request failed. Try again.',
      action: 'retry',
      retryable: true
    }
  };
  const picked = words[code];
  const keep = connected || /^CONNECTED_DATA_/.test(err?.publicCode || '') || (code === 'UNKNOWN' && Boolean(err?.publicMessage?.trim()));
  return {
    code,
    message: keep ? String(err?.publicMessage) : picked.message,
    ...(ctx.model ? { model: ctx.model } : {}),
    ...(ctx.modelName ? { modelName: ctx.modelName } : {}),
    ...(ctx.provider ? { provider: ctx.provider } : {}),
    retryable: picked.retryable,
    action: picked.action,
    ...(err?.retryAfterSec ? { retryAfterSec: err.retryAfterSec } : {})
  };
};
