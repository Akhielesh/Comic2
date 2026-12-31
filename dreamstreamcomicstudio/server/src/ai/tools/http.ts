// Small shared fetch helpers for the free-API tool integrations.
//
// Every tool that calls a public REST endpoint uses these so timeout/abort wiring,
// User-Agent and error shaping are uniform. Network failures throw a clear Error
// which each tool catches and degrades into a plain message (never an unhandled
// rejection that would break the agentic loop).
//
// What happens when a service fails is decided here once, for every tool: the reason is kept
// (failureKind, failureReason), a passing fault is tried a second time when the time left allows
// it, an endpoint that keeps failing is left alone for a while (lib/providerRest.ts), and a
// person's own cancel is never counted against the service.
//
// HTTPS only: every address these helpers fetch — the first one, each redirect hop and the egress
// relay — must be https://. Anything else is refused before a byte is sent (assertHttpsUrl). The
// one exception is a loopback test server while the test runner is running.

import {
  assertProviderBudget,
  noteProviderCall,
  noteProviderCancelled,
  pageProviderFor,
  ProviderBudgetError,
  providerForUrl
} from '../../lib/providerUsage.js';
import { assertAwake, endpointOf, noteAwake, noteEndpointFailure, ProviderRestingError, type FetchFailure } from '../../lib/providerRest.js';
import { egressHeaders, egressUrlFor } from '../../lib/egressProxy.js';
import { HostQueueError, hostTurn } from '../../lib/hostPace.js';
import { fetchPublicUrl } from './mcpClient.js';
import { readTextCapped } from './cappedBody.js';
import { UnsafeUrlError } from './safeNet.js';

const DEFAULT_TIMEOUT_MS = 10_000;

/** Redirect hops followed (each one re-checked) before a request gives up. */
export const MAX_REDIRECTS = 5;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const underTestRunner = (): boolean => process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';

/**
 * Throw unless `url` is an https:// address. Plain http is allowed only to a loopback host
 * (localhost, 127.0.0.1, [::1]) while the test runner is running, so tests can stand up a local
 * server; in the running app it is always refused.
 */
export const assertHttpsUrl = (url: string): void => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UnsafeUrlError('The service address is not a valid URL');
  }
  if (parsed.protocol === 'https:') return;
  if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname) && underTestRunner()) return;
  throw new UnsafeUrlError(`${hostOf(url)} was not called: tools only fetch https:// addresses`);
};

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * The only request headers that follow a redirect to another origin. Everything else (Authorization,
 * provider API keys, the egress relay key, provider-specific headers) belongs to the origin it was
 * written for and is left behind, whatever its name.
 */
const CROSS_ORIGIN_HEADERS = new Set(['accept', 'accept-language', 'user-agent']);

/** `headers` reduced to CROSS_ORIGIN_HEADERS (names arrive lower-cased from Headers). */
export const headersForAnotherOrigin = (headers: HeadersInit | undefined): Headers => {
  const kept = new Headers();
  new Headers(headers).forEach((value, name) => {
    if (CROSS_ORIGIN_HEADERS.has(name)) kept.set(name, value);
  });
  return kept;
};

const originOf = (url: string): string => new URL(url).origin;

/**
 * fetch that follows redirects itself so every hop is checked by assertHttpsUrl: a 3xx whose
 * Location is not https is refused instead of followed. A hop to another origin carries only the
 * CROSS_ORIGIN_HEADERS from then on. Only a GET follows one.
 */
const fetchHttpsOnly = async (url: string, init: RequestInit): Promise<Response> => {
  let current = url;
  let hopInit = init;
  for (let hop = 0; ; hop++) {
    assertHttpsUrl(current);
    const res = await fetch(current, { ...hopInit, redirect: 'manual' });
    const location = REDIRECT_STATUSES.has(res.status) ? res.headers.get('location') : null;
    if (!location) return res;
    await res.body?.cancel().catch(() => undefined);
    // A question sent as a body is not sent again to an address the service named.
    if (init.method && init.method !== 'GET') throw new Error(`${hostOf(url)} moved to another address`);
    if (hop >= MAX_REDIRECTS) throw new Error(`${hostOf(url)} redirected too many times`);
    let next: string;
    try {
      next = new URL(location, current).href;
    } catch {
      throw new Error(`${hostOf(url)} redirected to an invalid address`);
    }
    if (originOf(next) !== originOf(current)) hopInit = { ...hopInit, headers: headersForAnotherOrigin(hopInit.headers) };
    current = next;
  }
};

// A descriptive UA — several free APIs (Wikipedia, Nominatim, USGS) ask callers to
// identify themselves and may rate-limit or block anonymous default agents.
const USER_AGENT = 'DreamStreamComicStudio/1.0 (+https://dreamstreamstudio.ai; AI tool agent)';

interface FetchOptions {
  signal?: AbortSignal;
  /** The whole call, a second try included. */
  timeoutMs?: number;
  headers?: Record<string, string>;
  accept?: string;
  /** False: never try a second time (the caller has another source to ask instead). */
  retry?: boolean;
  /** Text only. True for a body that is no answer although the status says so (a "prove you are human" page). */
  refusal?: (body: string) => boolean;
  /** JSON only. The download stops at this many bytes, and an answer that is longer is no answer. */
  maxBytes?: number;
}
interface RequestOptions extends FetchOptions {
  /** Sent as a POST. */
  body?: string;
}

/** A call that got no answer in time. The message is "<host> timed out after Ns". */
export class HttpTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HttpTimeoutError';
  }
}

/**
 * Run a fetch with a hard timeout chained to an optional caller abort signal. `read` consumes the
 * response INSIDE the same deadline and abort wiring, so a server that sends its headers and then
 * stalls the body can neither hold the call past timeoutMs nor ignore the caller's cancel.
 */
const withTimeout = async <T>(
  url: string,
  accept: string,
  opts: RequestOptions,
  read: (res: Response) => Promise<T>,
  send: (url: string, init: RequestInit) => Promise<Response> = fetchHttpsOnly
): Promise<T> => {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  // Track whether OUR timeout fired so we can turn the otherwise-opaque
  // DOMException "This operation was aborted" into an honest "<host> timed out".
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await send(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: accept, ...(opts.headers || {}) },
      signal: controller.signal,
      ...(opts.body !== undefined ? { method: 'POST', body: opts.body } : {})
    });
    return await read(res);
  } catch (err) {
    // Our timeout → a clear message. A caller-initiated abort (user cancel) or a real
    // network error propagates unchanged so callers can tell them apart.
    if (timedOut) throw new HttpTimeoutError(`${hostOf(url)} timed out after ${Math.round(timeoutMs / 1000)}s`);
    throw err;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
};

/**
 * A service answered with an error. The message stays "<host> returned <status>" (safe to show and log); `detail`
 * is the start of the body, for a caller that must tell a dead key from a busy service. It can hold anything the
 * service chose to write, so clean it before showing it.
 */
export class HttpStatusError extends Error {
  constructor(
    message: string,
    public status: number,
    public detail = '',
    /** The wait the service asked for (Retry-After), in ms. */
    public retryAfterMs?: number
  ) {
    super(message);
    this.name = 'HttpStatusError';
  }
}
/** It answered, and not with what was asked for (an error page served as a good answer). */
export class HttpBodyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HttpBodyError';
  }
}
const ERROR_BODY_BYTES = 2_000;
const ERROR_BODY_WAIT_MS = 1_500;

/** Retry-After in ms: seconds, or a date. */
export const retryAfterMs = (res: Response, now = Date.now()): number | undefined => {
  const raw = res.headers.get('retry-after')?.trim();
  if (!raw) return undefined;
  const ms = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw) - now;
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
};

/** The error for an answer outside 2xx, with the start of its body. A body that stalls is not waited for. */
const statusError = async (url: string, res: Response, via = ''): Promise<HttpStatusError> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const detail = await Promise.race([
    readTextCapped(res, ERROR_BODY_BYTES).then((b) => b.text, () => ''),
    new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve(''), ERROR_BODY_WAIT_MS);
    })
  ]);
  clearTimeout(timer);
  return new HttpStatusError(`${hostOf(url)} returned ${res.status}${via}`, res.status, detail, retryAfterMs(res));
};

// Direct attempt first; for relay-allowlisted hosts (lib/egressProxy.ts) a
// failure retries once through the edge egress worker — several market-data
// upstreams block this backend's datacenter IPs. Only a failed REQUEST (network error,
// timeout, non-2xx) is retried: a body that arrived but would not parse is the upstream's
// answer, and relaying it again would not change it.
const fetchDirectThenEgress = async <T>(
  url: string,
  accept: string,
  opts: RequestOptions,
  read: (res: Response) => Promise<T>
): Promise<T> => {
  let readFailed = false;
  const okThenRead = (via: string) => async (res: Response): Promise<T> => {
    if (!res.ok) throw await statusError(url, res, via);
    try {
      return await read(res);
    } catch (err) {
      readFailed = true;
      throw err;
    }
  };
  try {
    return await withTimeout(url, accept, opts, okThenRead(''));
  } catch (err) {
    const relay = readFailed || opts.body !== undefined || opts.signal?.aborted ? null : egressUrlFor(url);
    if (!relay) throw err;
    return withTimeout(
      relay,
      accept,
      {
        ...opts,
        timeoutMs: Math.max(opts.timeoutMs ?? 0, 14_000),
        headers: { ...(opts.headers || {}), ...egressHeaders() }
      },
      okThenRead(' (via egress)')
    );
  }
};

const isAbortError = (err: unknown): boolean => (err as { name?: string } | null)?.name === 'AbortError';

/** Codes of a request that never got an answer (node's fetch puts them on `cause`). */
const NETWORK_CODES =
  /^(?:ECONN|ENOTFOUND|ENETUNREACH|EHOSTUNREACH|EAI_AGAIN|EPIPE|ETIMEDOUT|EPROTO|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|ERR_TLS|ERR_SSL|UND_ERR_)/;
const codeOf = (err: unknown): string => {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  return String(e?.code ?? e?.cause?.code ?? '');
};

/** What kind of failure this was. `signal`: the caller's own, so its cancel is told from a fault. */
export const failureKind = (err: unknown, signal?: AbortSignal): FetchFailure => {
  if (err instanceof ProviderBudgetError || err instanceof HostQueueError) return 'budget';
  if (err instanceof ProviderRestingError) return 'resting';
  if (err instanceof HttpTimeoutError) return 'timeout';
  if (signal?.aborted || isAbortError(err)) return 'cancelled';
  if (err instanceof UnsafeUrlError) return 'unsafe';
  if (err instanceof HttpBodyError) return 'unreadable';
  if (err instanceof HttpStatusError) {
    const { status } = err;
    if (status === 401 || status === 407) return 'sign_in';
    if (status === 402) return 'payment';
    if (status === 404 || status === 410) return 'missing';
    if (status === 429) return 'busy';
    if (status === 451) return 'legal';
    if (status === 403) return 'refused';
    if (status === 408 || status >= 500) return 'down';
    return 'request';
  }
  if (NETWORK_CODES.test(codeOf(err)) || (err instanceof TypeError && /fetch failed|network|terminated/i.test(err.message))) return 'network';
  return 'unknown';
};

const REASONS: Record<FetchFailure, string> = {
  cancelled: 'stopped',
  budget: 'its limit for now is reached',
  resting: 'not asked: it kept failing',
  timeout: 'no answer in time',
  network: 'no connection',
  sign_in: 'the key was refused',
  payment: 'its allowance is used up',
  refused: 'it refused the request',
  missing: 'not found',
  legal: 'not available for legal reasons',
  busy: 'too busy',
  down: 'an error on its side',
  unreadable: 'an answer that could not be read',
  unsafe: 'an address that may not be called',
  request: 'it did not accept the request',
  unknown: 'it failed'
};

/** Why a call failed, in a few words that are safe to log and show: never a body, an address or a key. */
export const failureReason = (err: unknown, signal?: AbortSignal): string => {
  const why = failureKind(err, signal);
  return err instanceof HttpStatusError ? `${REASONS[why]} (${err.status})` : REASONS[why];
};

/** What a second try needs at the very least to be worth making. */
const MIN_RETRY_MS = 1_200;
const RETRY_WAIT_MS = 400;
const PASSING = new Set([502, 503, 504]);

/** How long to wait before a second try, or null when it would not help. */
const retryWait = (err: unknown, why: FetchFailure, sent: 'GET' | 'POST'): number | null => {
  const asked = err instanceof HttpStatusError ? err.retryAfterMs : undefined;
  const soon = asked ?? RETRY_WAIT_MS + Math.random() * 200;
  if (err instanceof HttpStatusError) {
    // "Too many" without a time: asking again at once only makes it worse.
    if (err.status === 429) return asked ?? null;
    // A POST may have been carried out before a gateway gave up on it; 503 says it was not.
    return (sent === 'GET' ? PASSING.has(err.status) : err.status === 503) ? soon : null;
  }
  return why === 'network' && sent === 'GET' && !/^(?:ENOTFOUND|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_)/.test(codeOf(err)) ? soon : null;
};

const pause = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, signal?.aborted ? 0 : ms);
    signal?.addEventListener('abort', done, { once: true });
  });

/**
 * One metered question to a service: refused before anything is sent while its endpoint rests or its budget is spent,
 * asked a second time after a passing fault when the time allows, and its outcome remembered. `attempt` gets the time
 * left. One deadline covers it all.
 */
const ask = async <T>(url: string, opts: RequestOptions, attempt: (timeoutMs: number) => Promise<T>): Promise<T> => {
  assertHttpsUrl(url); // before the budget: a refused address is neither sent nor metered
  assertAwake(url);
  const endpoint = endpointOf(url);
  const until = Date.now() + (opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  // A relayed host already has a second way in (fetchDirectThenEgress).
  let mayRetry = opts.retry !== false && !egressUrlFor(url);
  const turn = hostTurn(url, until, opts.signal);
  if (turn) await turn;
  assertProviderBudget(url);
  for (;;) {
    try {
      const out = await attempt(Math.max(1, until - Date.now()));
      noteProviderCall(url, true);
      noteAwake(endpoint);
      return out;
    } catch (err) {
      const why = failureKind(err, opts.signal);
      if (why === 'cancelled') {
        noteProviderCancelled(url);
        throw err;
      }
      const reason = failureReason(err);
      noteProviderCall(url, false, Date.now(), undefined, reason);
      const wait = mayRetry ? retryWait(err, why, opts.body === undefined ? 'GET' : 'POST') : null;
      if (wait !== null && Date.now() + wait + MIN_RETRY_MS <= until) {
        mayRetry = false;
        await pause(wait, opts.signal);
        if (opts.signal?.aborted) throw err;
        try {
          await hostTurn(url, until, opts.signal);
          assertProviderBudget(url);
          continue;
        } catch {
          /* no call left for a second try: the first answer stands */
        }
      }
      noteEndpointFailure(endpoint, why, { reason, askedWaitMs: err instanceof HttpStatusError ? err.retryAfterMs : undefined });
      throw err;
    }
  }
};

const readJson = <T>(url: string, maxBytes?: number) => async (res: Response): Promise<T> => {
  try {
    if (maxBytes !== undefined) {
      const { text, truncated } = await readTextCapped(res, maxBytes);
      if (truncated) throw new HttpBodyError(`${hostOf(url)} sent more than it should`);
      return JSON.parse(text) as T;
    }
    return (await res.json()) as T;
  } catch (err) {
    if (isAbortError(err) || err instanceof HttpBodyError) throw err; // our deadline or the caller's cancel, mid-body
    // A non-JSON body (HTML error page served with 200, empty body, gateway error) would
    // otherwise surface as an opaque SyntaxError — map it to a clear, honest message.
    throw new HttpBodyError(`${hostOf(url)} returned an invalid (non-JSON) response`);
  }
};

/**
 * GET JSON, throwing on a non-2xx status or invalid body. Budget-metered. One deadline (and the
 * caller's cancel) covers the headers AND the body.
 */
export const fetchJson = async <T = unknown>(url: string, opts: FetchOptions = {}): Promise<T> =>
  ask(url, opts, (timeoutMs) => fetchDirectThenEgress(url, opts.accept || 'application/json', { ...opts, timeoutMs }, readJson<T>(url, opts.maxBytes)));

/** POST a JSON body (or a form) and read JSON back. Metered like fetchJson; a redirect is refused. */
export const postJson = async <T = unknown>(url: string, body: Record<string, unknown> | URLSearchParams, opts: FetchOptions = {}): Promise<T> => {
  const form = body instanceof URLSearchParams;
  const sent: RequestOptions = {
    ...opts,
    body: form ? body.toString() : JSON.stringify(body),
    headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json', ...(opts.headers || {}) }
  };
  return ask(url, sent, (timeoutMs) => fetchDirectThenEgress(url, opts.accept || 'application/json', { ...sent, timeoutMs }, readJson<T>(url, opts.maxBytes)));
};

const notRefused = (url: string, text: string, opts: FetchOptions): string => {
  if (opts.refusal?.(text)) throw new HttpBodyError(`${hostOf(url)} answered with a check page`);
  return text;
};
const readText = (url: string, opts: FetchOptions) => async (res: Response): Promise<string> => notRefused(url, await res.text(), opts);

/** GET text/XML/CSV, throwing on a non-2xx status. Budget-metered; one deadline covers the body. */
export const fetchText = async (url: string, opts: FetchOptions = {}): Promise<string> =>
  ask(url, opts, (timeoutMs) => fetchDirectThenEgress(url, opts.accept || 'text/plain, */*', { ...opts, timeoutMs }, readText(url, opts)));

/** POST a form and read text back. Metered like fetchText; a redirect is refused. */
export const postForText = async (url: string, form: URLSearchParams, opts: FetchOptions = {}): Promise<string> => {
  const sent: RequestOptions = {
    ...opts,
    body: form.toString(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(opts.headers || {}) }
  };
  return ask(url, sent, (timeoutMs) => fetchDirectThenEgress(url, opts.accept || 'text/plain, */*', { ...sent, timeoutMs }, readText(url, opts)));
};

export interface CappedFetchOptions extends FetchOptions {
  /** Hard cap on body bytes read (decoded). The download stops there; the rest is never fetched. */
  maxBytes: number;
  /**
   * The URL came from a user or a model: every hop goes through fetchPublicUrl (https, public
   * host, resolved IP pinned, each redirect re-checked). Never relayed through the egress worker.
   */
  publicOnly?: boolean;
  /** With `publicOnly`: told every address on the way, redirects included. */
  onHop?: (url: string) => void;
  /** Refuse (before reading the body) a response whose Content-Type is set and does not match. */
  contentTypes?: RegExp;
}

export interface CappedText {
  text: string;
  /** True when the body was longer than maxBytes and the read stopped at the cap. */
  truncated: boolean;
  /** Body bytes kept (after any Content-Encoding was undone). */
  bytes: number;
  contentType: string;
}

const readCapped = async (url: string, res: Response, opts: CappedFetchOptions): Promise<CappedText> => {
  if (!res.ok) throw await statusError(url, res);
  const contentType = res.headers.get('content-type') || '';
  if (opts.contentTypes && contentType && !opts.contentTypes.test(contentType)) {
    await res.body?.cancel().catch(() => undefined);
    throw new HttpBodyError(`${hostOf(url)} returned ${contentType.split(';')[0].trim()}, not a readable page`);
  }
  // Still inside the deadline: the body read is covered by the same timer and signal. The
  // text is decoded in the charset the page declares (Content-Type, BOM or <meta charset>).
  const out = await readTextCapped(res, Math.max(0, opts.maxBytes));
  notRefused(url, out.text, opts);
  return { ...out, contentType };
};

/**
 * GET text with ONE deadline over the whole exchange — headers AND body — and a streamed byte
 * cap, so a server that trickles bytes or sends gigabytes can neither hold a request open past
 * timeoutMs nor fill memory. `publicOnly` routes through fetchPublicUrl for user/model URLs.
 * Throws on a non-2xx status. Budget-metered like fetchText (a publicOnly page in its own
 * per-host bucket: lib/providerUsage.ts pageProviderFor), except that a page is asked for once
 * and never rests: which pages to leave alone is the reader's call (readCache.ts).
 */
export const fetchTextCapped = async (url: string, opts: CappedFetchOptions): Promise<CappedText> => {
  const accept = opts.accept || 'text/plain, */*';
  if (!opts.publicOnly) return ask(url, opts, (timeoutMs) => withTimeout(url, accept, { ...opts, timeoutMs }, (res) => readCapped(url, res, opts)));
  assertHttpsUrl(url);
  // A user/model page is metered in its own per-host bucket, never as a named provider.
  const meter = pageProviderFor(url);
  assertProviderBudget(url, Date.now(), meter);
  let answered = false;
  try {
    // fetchPublicUrl checks every hop itself (https, public host, pinned IP).
    return await withTimeout(url, accept, opts, (res) => {
      answered = true;
      noteProviderCall(url, res.ok, Date.now(), meter);
      return readCapped(url, res, opts);
    }, (address, init) => fetchPublicUrl(address, init, undefined, opts.onHop));
  } catch (err) {
    if (!answered) {
      if (failureKind(err, opts.signal) === 'cancelled') noteProviderCancelled(url, Date.now(), meter);
      else noteProviderCall(url, false, Date.now(), meter, failureReason(err));
    }
    throw err;
  }
};

/** Friendly host label for error messages (e.g. "coingecko.com"). */
export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'the service';
  }
};

/** Title-case a short label/slug for display. */
export const titleCase = (s: string): string =>
  s
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();

/** Read an optional API key from the environment (empty → undefined). */
export const envKey = (name: string): string | undefined => {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
};
