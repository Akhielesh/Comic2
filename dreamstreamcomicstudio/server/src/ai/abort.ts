// Stopping a chat turn (Stop, deleting the chat, a reload or a closed tab).
//
// The route aborts one AbortController when the client's connection closes (routes/chat.ts
// stopOnClose). Its signal rides on every provider request and tool call of the turn, and the engine
// checks it before every model call and between tool rounds, so a stopped turn starts nothing new.
// What the turn had already spent stays on the thrown error (ai/usage.ts withSpentUsage), so the
// route settles exactly that and releases the rest of the hold.
//
// What the stop does to a request already out:
//  - a STREAM is cancelled (the vendor stops generating): what streamed comes back and is metered;
//    one cut before any output throws TurnStoppedError with `cutInFlight`, and the engine meters its
//    prompt side (the vendor had the prompt);
//  - a BUFFERED request is left to finish: cancelling it saves nothing (the vendor completes and
//    bills it either way) and would lose its usage, so it returns, is metered, and the turn ends.

/** A turn the person stopped (their connection closed). Never shown to them: nobody is listening. */
export class TurnStoppedError extends Error {
  readonly code = 'CHAT_STOPPED';
  /** The stop cut a request that had already gone out with nothing back yet (a stream before its first token). */
  readonly cutInFlight: boolean;
  constructor(opts: { cutInFlight?: boolean } = {}) {
    super('The reply was stopped.');
    // AbortError, so every existing "never retry an abort" check (agents/orchestrator.ts) holds.
    this.name = 'AbortError';
    this.cutInFlight = opts.cutInFlight === true;
  }
}

/** True for a stop of this turn (ours, or a bare AbortError from a fetch the signal cancelled). */
export const isTurnStopped = (err: unknown): boolean =>
  err instanceof TurnStoppedError || (err as { code?: unknown } | null)?.code === 'CHAT_STOPPED';

/** A request the stop cut after it was sent, before anything came back: its prompt was spent. */
export const wasCutInFlight = (err: unknown): boolean =>
  isTurnStopped(err) && (err as { cutInFlight?: unknown }).cutInFlight === true;

/** Throw a fresh TurnStoppedError once the turn was stopped. A fresh one carries no spent usage. */
export const throwIfStopped = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw new TurnStoppedError();
};

/**
 * Abort `controller` when `signal` aborts (a provider's stream controller follows the turn's stop).
 * Returns the unlink, to call when the request settles.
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
