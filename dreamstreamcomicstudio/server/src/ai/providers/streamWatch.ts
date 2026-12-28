// How long a streamed model call may stay silent, one implementation for every stream adapter.
//
//  - First token (`firstTokenMs`, set by the chat chain while another model can still answer): nothing
//    readable came in time, so the request is cancelled and the next model is asked.
//  - Idle (`idleMs`): no bytes at all for this long.
//  - Queued: a vendor can hold a request open with keep-alive comments and never answer. Those bytes
//    are not an answer, so before the first token they only extend the wait to twice the idle limit.
//  - Total: a hard cap on one stream.

import { CHAT_STREAM_MAX_TOTAL_MS } from '../../config.js';
import { streamTimeoutError, type TaggedError } from './errors.js';

export interface StreamWatch {
  /** Bytes arrived (keep-alive comments included). False when the total cap is over: stop reading. */
  bytes(): boolean;
  /** Text, thinking or a tool call arrived. */
  token(): void;
  /** One of our own limits ended the stream. */
  expired(): boolean;
  /** The timeout to report when nothing usable came. */
  error(): TaggedError;
  clear(): void;
}

export const watchStream = (controller: AbortController, opts: { idleMs: number; firstTokenMs?: number }): StreamWatch => {
  const { idleMs } = opts;
  const deadline = Date.now() + Math.max(CHAT_STREAM_MAX_TOTAL_MS, idleMs * 2);
  let over: number | null = null;
  let started = false;
  const expire = (ms: number) => () => {
    over ??= ms;
    controller.abort();
  };
  let idle = setTimeout(expire(idleMs), idleMs);
  const first = opts.firstTokenMs && opts.firstTokenMs < idleMs ? setTimeout(expire(opts.firstTokenMs), opts.firstTokenMs) : undefined;
  const queued = setTimeout(expire(idleMs * 2), idleMs * 2);
  return {
    bytes() {
      clearTimeout(idle);
      if (over !== null) return false;
      idle = setTimeout(expire(idleMs), idleMs);
      if (Date.now() <= deadline) return true;
      expire(idleMs)();
      return false;
    },
    token() {
      if (started) return;
      started = true;
      clearTimeout(first);
      clearTimeout(queued);
    },
    expired: () => over !== null,
    error: () => streamTimeoutError(over ?? idleMs),
    clear() {
      clearTimeout(idle);
      clearTimeout(first);
      clearTimeout(queued);
    }
  };
};
