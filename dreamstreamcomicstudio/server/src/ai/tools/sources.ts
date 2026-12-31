// Asking several sources for the same thing.
//
// The first in the list is asked first. The next one is asked when it fails, when its answer is not enough, or when it
// has not answered after a moment (it keeps its chance: whichever comes first counts). So one source that hangs costs a
// few seconds, not the whole wait, and a good first answer costs one call. Every source that did not answer comes back
// with the reason, so the caller can tell "nothing found" from "could not ask".

import type { FetchFailure } from '../../lib/providerRest.js';
import { failureKind, failureReason } from './http.js';

export interface Source<T> {
  name: string;
  /** Asks it. `signal` ends when the person stops or when another source's answer was enough. */
  ask: (signal: AbortSignal, timeoutMs: number) => Promise<T>;
  /** Its own longest wait, when shorter than `eachMs`. */
  timeoutMs?: number;
}
export interface SourceAnswer<T> {
  source: string;
  value: T;
}
export interface SourceMiss {
  source: string;
  why: FetchFailure;
  /** A few safe words: "no answer in time". */
  reason: string;
}
export interface AskOptions<T> {
  /** True when what is there is good enough to stop. */
  enough: (answers: readonly SourceAnswer<T>[]) => boolean;
  signal?: AbortSignal;
  /** The whole wait. */
  totalMs: number;
  /** One source's longest wait. */
  eachMs: number;
  /** A source silent this long gets company. */
  hedgeMs?: number;
  /** With something in hand, how much longer to wait for more. */
  extraMs?: number;
  /** How many are asked at once from the start (default 1). */
  together?: number;
}
export interface Asked<T> {
  /** In the order they came in. */
  answers: SourceAnswer<T>[];
  /** Asked, or not allowed to be asked, and no answer. */
  missed: SourceMiss[];
}

/** Never throws; a person's cancel ends it with what is there. */
export const askSources = <T>(sources: readonly Source<T>[], opts: AskOptions<T>): Promise<Asked<T>> => {
  const { enough, signal, totalMs, eachMs, hedgeMs = 3_500, extraMs = 4_000, together = 1 } = opts;
  const answers: SourceAnswer<T>[] = [];
  const missed: SourceMiss[] = [];
  const waiting = new Set<string>();
  const queue = [...sources];
  const stop = new AbortController();
  let until = Date.now() + totalMs;
  return new Promise((resolve) => {
    let over = false;
    let end: ReturnType<typeof setTimeout> | undefined;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const finish = (): void => {
      if (over) return;
      over = true;
      clearTimeout(end);
      clearTimeout(hedge);
      signal?.removeEventListener('abort', finish);
      // Whoever is still working is not needed, or was too slow.
      const why = signal?.aborted ? ({ why: 'cancelled', reason: 'stopped' } as const) : ({ why: 'timeout', reason: 'no answer in time' } as const);
      if (!answers.length || !enough(answers)) for (const source of waiting) missed.push({ source, ...why });
      stop.abort();
      resolve({ answers, missed });
    };
    const armHedge = (): void => {
      clearTimeout(hedge);
      if (queue.length) hedge = setTimeout(next, hedgeMs);
    };
    const settled = (name: string, failed: boolean): void => {
      waiting.delete(name);
      if (answers.length && enough(answers)) finish();
      // After an answer that is not enough, one still on its way gets its chance first (or the hedge calls the next).
      else if (queue.length && (failed || !waiting.size)) next();
      else if (!waiting.size) finish();
    };
    const next = (): void => {
      if (over) return;
      const source = queue.shift();
      if (!source) return;
      waiting.add(source.name);
      const ms = Math.max(1, Math.min(source.timeoutMs ?? eachMs, eachMs, until - Date.now()));
      Promise.resolve()
        .then(() => source.ask(stop.signal, ms))
        .then(
          (value) => {
            if (over) return;
            answers.push({ source: source.name, value });
            if (answers.length === 1 && Date.now() + extraMs < until) {
              until = Date.now() + extraMs;
              clearTimeout(end);
              end = setTimeout(finish, extraMs);
            }
            settled(source.name, false);
          },
          (err) => {
            if (over) return;
            missed.push({ source: source.name, why: failureKind(err), reason: failureReason(err) });
            settled(source.name, true);
          }
        );
      armHedge();
    };
    if (signal?.aborted || !queue.length) {
      finish();
      return;
    }
    signal?.addEventListener('abort', finish, { once: true });
    end = setTimeout(finish, totalMs);
    for (let i = 0; i < Math.max(1, together); i += 1) next();
  });
};
