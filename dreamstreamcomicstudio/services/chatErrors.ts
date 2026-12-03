// Pure, dependency-free chat error normalization. Kept standalone (no api/supabase imports)
// so it's trivially testable and safe to import from anywhere.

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
  constructor(kind: ChatInterruption, opts: { lightRetry?: boolean } = {}) {
    super(INTERRUPTED_COPY[kind]);
    this.name = 'ChatInterruptedError';
    this.kind = kind;
    this.lightRetry = opts.lightRetry === true;
  }
}

/** The notice a ChatInterruptedError leaves on its turn, or null for any other failure. */
export const interruptedNoticeOf = (
  err: unknown
): { kind: ChatInterruption; message: string; lightRetry?: true } | null => {
  if (!err || typeof err !== 'object') return null;
  const e = err as { code?: unknown; kind?: unknown; lightRetry?: unknown };
  if (e.code !== 'CHAT_INTERRUPTED') return null;
  const kind = e.kind === 'no-answer' ? 'no-answer' : e.kind === 'connection-lost' ? 'connection-lost' : null;
  if (!kind) return null;
  return { kind, message: INTERRUPTED_COPY[kind], ...(e.lightRetry === true ? { lightRetry: true as const } : {}) };
};
