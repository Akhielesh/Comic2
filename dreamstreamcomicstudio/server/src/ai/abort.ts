// Stopping a chat turn (Stop, deleting the chat, a reload or a closed tab).
//
// The route aborts one AbortController when the client's connection closes (routes/chat.ts
// stopOnClose). Its signal rides on every provider request and tool call of the turn, and the engine
// checks it before every model call and between tool rounds, so a stopped turn starts nothing new.
// What the turn had already spent stays on the thrown error (ai/usage.ts withSpentUsage), so the
// route settles exactly that and releases the rest of the hold.

/** A turn the person stopped (their connection closed). Never shown to them: nobody is listening. */
export class TurnStoppedError extends Error {
  readonly code = 'CHAT_STOPPED';
  constructor(message = 'The reply was stopped.') {
    super(message);
    // AbortError, so every existing "never retry an abort" check (agents/orchestrator.ts) holds.
    this.name = 'AbortError';
  }
}

/** True for a stop of this turn (ours, or a bare AbortError from a fetch the signal cancelled). */
export const isTurnStopped = (err: unknown): boolean =>
  err instanceof TurnStoppedError || (err as { code?: unknown } | null)?.code === 'CHAT_STOPPED';

/** Throw a fresh TurnStoppedError once the turn was stopped. A fresh one carries no spent usage. */
export const throwIfStopped = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw new TurnStoppedError();
};

/**
 * Abort `controller` when `signal` aborts (a provider's own timeout controller follows the turn's
 * stop). Returns the unlink, to call when the request settles.
 */
export const followAbort = (signal: AbortSignal | undefined, controller: AbortController): (() => void) => {
  if (!signal) return () => undefined;
  if (signal.aborted) {
    controller.abort();
    return () => undefined;
  }
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  return () => signal.removeEventListener('abort', onAbort);
};
