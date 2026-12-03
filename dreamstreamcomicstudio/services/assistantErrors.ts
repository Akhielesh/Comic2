// What the Universal Assistant says when a question gets no answer (docs/features/universal-assistant.md § Errors).
//
// One calm bubble in the thread, in the words of the product: the server's own sentence when it is human copy (the
// usage gate's percent-only sentence, the busy free model's "Nothing was spent — try again in a minute"), and ours
// otherwise. Never "check your API key", never a reason code, never a money figure ($, cents, CT). The bubble is the
// app's own (local): it is shown, and never sent back to the model as history. Pure and duck-typed (no apiClient
// import), so it is testable on its own.

import { isFriendlyMessage } from './apiErrors';
import type { AssistantLocalKind } from './assistantThread';

export interface AssistantFailure {
  kind: AssistantLocalKind;
  /** The bubble's words. */
  text: string;
  /** Whether "Try again" is offered (asking again now can work). */
  retry: boolean;
}

interface ErrorLike {
  status?: unknown;
  code?: unknown;
  message?: unknown;
  details?: unknown;
  retryAfterSeconds?: unknown;
}

/** The usage sentences run to about 300 characters; anything longer is not a sentence for a bubble. */
const SERVER_SENTENCE_MAX = 480;
/** The ledger's fallback when the gate wrote no sentence: "Usage limit reached (DAILY_LIMIT_EXCEEDED)." */
const RAW_LIMIT_FORM = /^usage limit reached \(/i;
/** Money never reaches the assistant's bubbles: a dollar or cent figure, a currency code, a Comic Token figure. */
const MONEY = /[$¢€£]|\bcents?\b|\bUSD\b|\bCT\b|\bcomic tokens?\b/;

export const ASSISTANT_FAILURE_COPY = {
  usageUsedUp: "You've used your DreamStream usage for now, so I can't answer this one. Nothing was spent.",
  assistantLimit: 'The assistant has reached its limit on your account for now. Nothing was spent — try again later.',
  usageUnchecked: "I couldn't check your usage just now, so nothing was spent. Try again in a moment.",
  busy: "The assistant's free model is busy right now. Nothing was spent — try again in a minute.",
  unavailable: "The assistant isn't available right now. Nothing was spent — please try again later.",
  waking: 'DreamStream is waking up. Try again in a moment.',
  rate: "You've asked a lot in a short time. Wait a moment, then ask again.",
  offline: "I couldn't reach DreamStream just now. Check your connection, then try again.",
  signin: 'Your sign-in has ended. Sign in again to keep chatting.',
  error: "That didn't go through. Try again in a moment."
} as const;

/** The server's sentence when a person may read it as it is; otherwise null (the caller says its own). */
export const serverSentence = (message: unknown): string | null => {
  if (!isFriendlyMessage(message, { maxLength: SERVER_SENTENCE_MAX })) return null;
  const text = message.trim();
  if (RAW_LIMIT_FORM.test(text) || MONEY.test(text)) return null;
  return text;
};

const clockTime = (at: number): string | null => {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return null;
  }
};

/** A guest's hourly question limit, in the guest's terms: how many, and when the next one is free. */
const guestLimitText = (details: Record<string, unknown>, retryAfterSeconds: unknown): string => {
  const limit = typeof details.limit === 'number' && details.limit > 0 ? Math.round(details.limit) : null;
  const opening = limit ? `Guests can ask ${limit} ${limit === 1 ? 'question' : 'questions'} an hour.` : 'Guests can ask a few questions an hour.';
  const at = typeof details.resetAt === 'number' && details.resetAt > Date.now() ? clockTime(details.resetAt) : null;
  const minutes = typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0 ? Math.max(1, Math.ceil(retryAfterSeconds / 60)) : null;
  const when = at
    ? `You can ask again at ${at}`
    : minutes
      ? `You can ask again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
      : 'You can ask again later this hour';
  return `${opening} ${when}, or sign in to keep going.`;
};

/** The calm bubble for a failed question. */
export const assistantFailure = (err: unknown): AssistantFailure => {
  const e: ErrorLike = err && typeof err === 'object' ? (err as ErrorLike) : {};
  const status = typeof e.status === 'number' ? e.status : undefined;
  const code = typeof e.code === 'string' ? e.code : '';
  const details = e.details && typeof e.details === 'object' ? (e.details as Record<string, unknown>) : {};

  if (status === 402) {
    // The usage gate (BILLING_LIMIT_EXCEEDED) writes a percent-only sentence; the assistant's own minimum
    // (ASSISTANT_TOKEN_LIMIT_REACHED) and older servers may not, or may name a CT figure: then ours.
    // The gate could not read the usage (usage_budget_unavailable): nothing is used up, and the sentence asks the person
    // to try again in a moment, so Try again is there. A real limit has none.
    const said = serverSentence(e.message);
    if (details.reason === 'usage_budget_unavailable') return { kind: 'limit', text: said ?? ASSISTANT_FAILURE_COPY.usageUnchecked, retry: true };
    return { kind: 'limit', text: said ?? (code === 'BILLING_LIMIT_EXCEEDED' ? ASSISTANT_FAILURE_COPY.usageUsedUp : ASSISTANT_FAILURE_COPY.assistantLimit), retry: false };
  }
  if (status === 503 && code === 'ASSISTANT_BUSY') {
    return { kind: 'busy', text: serverSentence(e.message) ?? ASSISTANT_FAILURE_COPY.busy, retry: true };
  }
  if (status === 503 && code === 'MISSING_ASSISTANT_API_KEY') {
    // The server's sentence is for whoever runs it (an env var name): never shown.
    return { kind: 'unavailable', text: ASSISTANT_FAILURE_COPY.unavailable, retry: false };
  }
  if (status === 429) {
    const guest = details.scope === 'guest' || code === 'ASSISTANT_RATE_LIMITED';
    return { kind: 'rate', text: guest ? guestLimitText(details, e.retryAfterSeconds) : ASSISTANT_FAILURE_COPY.rate, retry: false };
  }
  if (status === 401) return { kind: 'signin', text: ASSISTANT_FAILURE_COPY.signin, retry: false };
  // Status 0: the request never reached the server (offline, a cut connection). A thrown TypeError is the same.
  if (status === 0 || (status === undefined && /failed to fetch|network|load failed/i.test(String(e.message ?? '')))) {
    return { kind: 'offline', text: ASSISTANT_FAILURE_COPY.offline, retry: true };
  }
  // The backend sleeps when idle (and a gateway answers while it wakes): asking again in a moment works.
  if (status === 502 || status === 503 || status === 504 || status === 408) return { kind: 'busy', text: ASSISTANT_FAILURE_COPY.waking, retry: true };
  return { kind: 'error', text: ASSISTANT_FAILURE_COPY.error, retry: true };
};
