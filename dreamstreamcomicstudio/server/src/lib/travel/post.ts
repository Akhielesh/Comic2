// POST for the travel services that need one (the helpers in ai/tools/http.ts only read with GET). Same rules as
// there: https only, one deadline over headers and body, a cap on the body, metered by host, and an error that
// keeps the status and the start of the body without ever naming a key.
//
// Every request of the trip planner says who asks, has a limit of time and a limit of size (manners.test.ts).

import { assertHttpsUrl, hostOf, HttpStatusError } from '../../ai/tools/http.js';
import { readTextCapped } from '../../ai/tools/cappedBody.js';
import { assertProviderBudget, noteProviderCall, noteProviderCancelled, providerForUrl } from '../providerUsage.js';

/** Says who is calling and where to reach us: the public map servers ask for both. */
export const TRAVEL_USER_AGENT = 'DreamStreamComicStudio/1.0 (+https://dreamstream.app; travel planner)';

/** More than any of these services sends for one question. */
export const TRAVEL_MAX_BYTES = 4_000_000;

/** The JSON of an answer. Reading stops at `maxBytes`, and an answer that is longer is no answer. */
export const jsonCapped = async (res: Response, host: string, maxBytes = TRAVEL_MAX_BYTES): Promise<unknown> => {
  const { text, truncated } = await readTextCapped(res, maxBytes);
  if (truncated) throw new Error(`${host} sent more than expected`);
  return JSON.parse(text);
};

export interface PostOptions {
  body: string;
  contentType: string;
  headers?: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
  maxBytes?: number;
  /** The budget it counts against, when the host does not say (a map server of our own). */
  provider?: string;
}

/** The answer as text; '' for "204, nothing to say". Throws HttpStatusError on any other status outside 2xx. */
export const postText = async (url: string, opts: PostOptions): Promise<string> => {
  assertHttpsUrl(url);
  const meter = opts.provider ?? providerForUrl(url);
  assertProviderBudget(url, Date.now(), meter);
  const stop = new AbortController();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    stop.abort();
  }, opts.timeoutMs);
  const onAbort = () => stop.abort();
  if (opts.signal?.aborted) stop.abort();
  else opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, {
      method: 'POST',
      // A key must not follow a redirect to another address.
      redirect: 'manual',
      headers: { 'User-Agent': TRAVEL_USER_AGENT, Accept: 'application/json', 'Content-Type': opts.contentType, ...(opts.headers ?? {}) },
      body: opts.body,
      signal: stop.signal
    });
    if (res.status === 204) {
      noteProviderCall(url, true, Date.now(), meter);
      return '';
    }
    const { text, truncated } = await readTextCapped(res, opts.maxBytes ?? TRAVEL_MAX_BYTES);
    if (!res.ok) throw new HttpStatusError(`${hostOf(url)} returned ${res.status}`, res.status, text.slice(0, 2_000));
    if (truncated) throw new Error(`${hostOf(url)} sent more than expected`);
    noteProviderCall(url, true, Date.now(), meter);
    return text;
  } catch (err) {
    // Let go by the caller, for one because another server was faster: that says nothing about this service.
    if (stop.signal.aborted && !late) noteProviderCancelled(url, Date.now(), meter);
    else noteProviderCall(url, false, Date.now(), meter);
    if (late) throw new Error(`${hostOf(url)} timed out after ${Math.round(opts.timeoutMs / 1000)}s`);
    throw err;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
};

/** Wait for a shared piece of work, but not longer than `ms` or past a cancel. The work itself goes on for the others. */
export const waitFor = <T>(work: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const end = (fn: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => end(() => reject(new DOMException('Stopped', 'AbortError')));
    const timer = setTimeout(() => end(() => reject(new Error('It took too long'))), Math.max(0, ms));
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    work.then((v) => end(() => resolve(v)), (e) => end(() => reject(e)));
  });
