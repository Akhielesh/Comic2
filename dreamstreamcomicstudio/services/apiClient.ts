import { buildApiUrl } from './clientConfig';
import { getProviderKeyValue } from './apiKeys';
import { getSelectedTextModel, getModelForStage, getSelectedTextSource, getSourceForStage } from './modelSelection';
import { isStoredSession, supabase } from './supabase';
import { isFreeOnly } from './freeOnlyMode';
import { isProviderEnabled, allowedSourcesHeader } from './sourceGovernance';
import { PROVIDERS_ORDERED } from '../shared/providers';
import { withRetry, type RetryOptions } from './retry';
import { isRetryableError } from './apiErrors';
import { appStatus } from './appStatus';
import { markReachable } from '../components/ds/useOnline';
import { isQuiet } from './resume';
import { routeUsesProviderKeys } from './providerKeyRoutes';
import { allowsPaidTurn, isChatModelPath, withChatRouting } from './chatRouting';
import { leavesOwnKeyHome } from './chatPayWith';

let cachedAccessToken: string | undefined;
/** The account `cachedAccessToken` belongs to. */
let cachedUserId: string | undefined;

// Keep token fresh in memory to avoid redundant storage reads. Only this tab's own session:
// supabase-js announces another tab's sign-in here without storing it, and with "Remember me"
// off that session was never this tab's — its token must not ride on this tab's requests.
supabase.auth.onAuthStateChange((event, session) => {
  if (event !== 'SIGNED_OUT' && !isStoredSession(session)) {
    // Another tab's session. A DIFFERENT account's means that tab took this device over and this
    // tab steps aside (contexts/AuthContext forgets its stored session): the token cached here is
    // for an account this tab no longer acts as, so it goes — the next request reads whatever
    // this tab has stored now (nothing), instead of riding on the old account for the rest of
    // the page's life. The same account's (its token refresh) changes nothing.
    if (cachedAccessToken && session?.user?.id && session.user.id !== cachedUserId) {
      cachedAccessToken = undefined;
      cachedUserId = undefined;
    }
    return;
  }
  cachedAccessToken = session?.access_token;
  cachedUserId = session?.user?.id;
});

/**
 * Forget the cached bearer token. A sign-out the auth server could not be told about fires no
 * SIGNED_OUT of its own: contexts/AuthContext drops the stored session itself and announces the
 * sign-out afterwards — when the server gave no answer in time, only once that call settles — so
 * the token cached here goes first instead of riding on requests meanwhile.
 */
export const clearCachedAuthToken = (): void => {
  cachedAccessToken = undefined;
  cachedUserId = undefined;
};

// The BYOK headers for a request to `path`. Only the AI routes that call a provider with the
// caller's key get any (services/providerKeyRoutes.ts); every other call goes without them.
// Each enabled text provider in the shared registry sends its key (honoring governance; the
// original providers keep their legacy single-key fallbacks), then the image-only providers
// (pixazo/ideogram), Sarvam on explicit opt-in, and the legacy image path's explicit Gemini key.
const providerKeyHeaders = (path: string, options?: { apiKey?: string; useSarvamKey?: boolean }): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (!routeUsesProviderKeys(path)) return headers;
  for (const def of PROVIDERS_ORDERED) {
    // Chat set to DreamStream usage: the person's own key stays on this device (services/chatPayWith.ts).
    if (!isProviderEnabled(def.id) || leavesOwnKeyHome(path, def)) continue;
    const key = getProviderKeyValue(def.id);
    if (key) headers[def.header] = key;
  }
  // Explicit per-call Gemini key override (used by the legacy image path) wins.
  if (options?.apiKey && isProviderEnabled('gemini')) headers['X-Gemini-Key'] = options.apiKey.trim();
  const fluxKey = isProviderEnabled('pixazo') ? getProviderKeyValue('pixazo') : null;
  if (fluxKey) headers['X-Pixazo-Key'] = fluxKey;
  const ideogramKey = isProviderEnabled('ideogram') ? getProviderKeyValue('ideogram') : null;
  if (ideogramKey) headers['X-Ideogram-Key'] = ideogramKey;
  const sarvamKey = options?.useSarvamKey && isProviderEnabled('sarvam') ? getProviderKeyValue('sarvam') : null;
  if (sarvamKey) headers['X-Sarvam-Key'] = sarvamKey;
  return headers;
};

export class ApiError extends Error {
  status: number;
  details?: unknown;
  code?: string;
  retryAfterSeconds?: number;
  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const parseError = async (res: Response) => {
  try {
    const data = await res.json();
    const message = data?.error?.message || res.statusText;
    const error = new ApiError(message, res.status, data?.error?.details ?? data);
    error.code = typeof data?.error?.code === 'string' ? data.error.code : undefined;
    const retryAfter = res.headers.get('Retry-After');
    if (retryAfter && /^\d+$/.test(retryAfter)) error.retryAfterSeconds = Number(retryAfter);
    return error;
  } catch {
    return new ApiError(res.statusText, res.status);
  }
};

/**
 * `fetch` rejects with a TypeError ("Failed to fetch" / "NetworkError" / "Load failed")
 * when the request never reaches the server — the usual culprits are a CORS block, a wrong
 * or empty `VITE_API_BASE_URL`, mixed http/https content, or the backend being asleep/down.
 * Browsers deliberately hide the detail, so we turn that opaque failure into one actionable
 * message (status 0) instead of a bare "network error" the user can't act on. User-initiated
 * aborts are rethrown untouched so callers can detect cancellation.
 */
const safeFetch = async (url: string, init: RequestInit): Promise<Response> => {
  try {
    const res = await fetch(url, init);
    // Any answer, whatever its status, proves the server is reachable: end useOnline's "unreachable" hold now (DS-R1).
    markReachable();
    return res;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    if ((err as Error)?.name === 'AbortError') throw err;
    const target = url || 'the API server';
    // Surface "backend unreachable" in the in-app status bar — this is the failure users
    // hit most and can't otherwise see without the DevTools console/network tab. Not while the
    // browser is waking up (hidden, or settling after a return: services/resume.ts), nor while the
    // device says it is offline: a phone's first requests after it wakes often fail before the network
    // is back, and that is no error to show (RES-1). The caller still gets the failure (its own
    // bounded retry or calm message decides what the person sees).
    if (!isQuiet() && !(typeof navigator !== 'undefined' && navigator.onLine === false)) {
      appStatus.report('error', "Couldn't reach the server", {
        detail: `${(err as Error)?.message || 'network error'} · ${url}`,
        source: 'network'
      });
    }
    throw new ApiError(
      `Couldn't reach the AI server (${target}). This is usually a connectivity or CORS issue, or the API URL isn't configured. ` +
        `Check your internet connection and try again — if it persists, the server may be misconfigured.`,
      0,
      { cause: (err as Error)?.message, url }
    );
  }
};

/** The server refused the sign-in before it did anything (server/src/middleware/auth.ts). */
const TOKEN_EXPIRED = 'AUTH_TOKEN_EXPIRED';
/** A token this close to its end is renewed before it is sent. */
const RENEW_BEFORE_MS = 30_000;

/** When a token runs out and whose it is, as the token says; empty when it cannot be read. */
const claimsOf = (token: string): { exp?: number; sub?: string } => {
  try {
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return { ...(typeof claims.exp === 'number' ? { exp: claims.exp } : {}), ...(typeof claims.sub === 'string' ? { sub: claims.sub } : {}) };
  } catch {
    return {};
  }
};

/** Turned off once a brand new token looks used up as well: then it is this device's clock that is wrong. */
let clockIsRight = true;
const runsOut = (token: string): boolean => {
  const { exp } = claimsOf(token);
  return clockIsRight && exp !== undefined && exp * 1000 - Date.now() < RENEW_BEFORE_MS;
};

let renewal: Promise<void> | null = null;
/**
 * A token to use in place of `used`, for the same account only: a request never goes out as someone else because
 * another account signed in meanwhile. One renewal at a time serves every request that waits for it.
 */
const renewToken = async (used: string): Promise<string | undefined> => {
  const owner = claimsOf(used).sub ?? (used === cachedAccessToken ? cachedUserId : undefined);
  if (!owner) return undefined;
  if (used === cachedAccessToken) {
    renewal ??= supabase.auth.refreshSession()
      .then(({ data }) => {
        const { session } = data;
        // Signed out, or someone else signed in, while it was renewed: the new token is nobody's to use here.
        if (cachedUserId !== owner || !session?.access_token || session.user?.id !== owner || !isStoredSession(session)) return;
        cachedAccessToken = session.access_token;
        cachedUserId = session.user.id;
        if (runsOut(session.access_token)) clockIsRight = false;
      })
      .catch(() => {})
      .finally(() => { renewal = null; });
    await renewal;
  }
  return cachedAccessToken && cachedAccessToken !== used && cachedUserId === owner ? cachedAccessToken : undefined;
};

/** Send a request; when its sign-in has run out, renew that and send it once more. */
const sendSigned = async (url: string, init: RequestInit & { headers: Record<string, string> }): Promise<Response> => {
  const res = await safeFetch(url, init);
  const used = init.headers.Authorization?.replace(/^Bearer /, '');
  if (res.status !== 401 || !used || typeof res.clone !== 'function') return res;
  const refused = await res.clone().json().catch(() => null);
  if (refused?.error?.code !== TOKEN_EXPIRED) return res;
  const token = await renewToken(used);
  if (!token) return res;
  return safeFetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
};

const getAuthToken = async (): Promise<string | undefined> => {
  // Kept before the wait: by the time a renewal ends, the cached token may be nobody's, or the next account's.
  const mine = cachedAccessToken;
  if (mine) return runsOut(mine) ? (await renewToken(mine)) ?? mine : mine;

  const { data: { session } } = await supabase.auth.getSession();
  if (session?.access_token) {
    cachedAccessToken = session.access_token;
    cachedUserId = session.user?.id;
  }
  return session?.access_token;
};

const getAccountToken = async (expectedAccountId?: string): Promise<string | undefined> => {
  const token = await getAuthToken();
  if (expectedAccountId && (!token || token !== cachedAccessToken || cachedUserId !== expectedAccountId)) {
    throw new ApiError('The active account changed. Sign in again and retry.', 401);
  }
  return token;
};

// Build the common request headers (provider keys for AI routes, honoring governance; auth
// token, model/source selection, free-only, allowed-sources). Shared by every method.
const buildRequestHeaders = async (path: string, options?: { apiKey?: string; modelId?: string; stage?: string; expectedAccountId?: string; useSarvamKey?: boolean }): Promise<Record<string, string>> => {
  const providerHeaders = providerKeyHeaders(path, options);
  const token = await getAccountToken(options?.expectedAccountId);
  // A chat has its own model and source (services/chatRouting.ts): the comic tools' text model is no choice for it.
  const chat = isChatModelPath(path);
  const textModel = chat ? null : options?.stage ? getModelForStage(options.stage) : getSelectedTextModel();
  const textSource = chat ? null : options?.stage ? getSourceForStage(options.stage) : getSelectedTextSource();

  return {
    'Content-Type': 'application/json',
    ...providerHeaders,
    ...(textModel ? { 'X-Text-Model': textModel } : {}),
    ...(textSource ? { 'X-Text-Source': textSource as string } : {}),
    ...(options?.stage ? { 'X-Pipeline-Stage': options.stage } : {}),
    ...(options?.modelId ? { 'X-Gemini-Model': options.modelId } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(isFreeOnly() ? { 'X-Free-Only': 'true' } : {}),
    'X-Allowed-Sources': allowedSourcesHeader()
  };
};

export const post = async <TReq, TRes>(path: string, body: TReq, options?: { signal?: AbortSignal; apiKey?: string; modelId?: string; stage?: string; retry?: RetryOptions; expectedAccountId?: string; useSarvamKey?: boolean; idempotencyKey?: string; allowPaidImage?: boolean }): Promise<TRes> => {
  const attempt = async (): Promise<TRes> => {
    const headers = await buildRequestHeaders(path, options);
    if (allowsPaidTurn(path, body)) delete headers['X-Free-Only'];
    if (options?.allowPaidImage && path.split('?')[0] === '/api/image/standalone') delete headers['X-Free-Only'];
    if (options?.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
    const res = await sendSigned(buildApiUrl(path), {
      method: 'POST',
      headers,
      body: JSON.stringify(withChatRouting(path, body)),
      signal: options?.signal
    });

    if (!res.ok) throw await parseError(res);
    return res.json() as Promise<TRes>;
  };
  // Opt-in automatic retry (idempotent calls only) — recovers from a backend cold start or a
  // transient network blip instead of surfacing "Couldn't reach the AI server" on the first miss.
  return options?.retry ? withRetry(attempt, isRetryableError, options.retry) : attempt();
};

/** POST that returns the raw Response for streaming (SSE) reads. Throws ApiError on non-OK. */
export const postStream = async <TReq>(path: string, body: TReq, options?: { signal?: AbortSignal; headers?: Record<string, string> }): Promise<Response> => {
  const headers = { ...(await buildRequestHeaders(path)), ...(options?.headers ?? {}) };
  if (allowsPaidTurn(path, body)) delete headers['X-Free-Only'];
  headers.Accept = 'text/event-stream';
  const res = await sendSigned(buildApiUrl(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(withChatRouting(path, body)),
    signal: options?.signal
  });
  if (!res.ok) throw await parseError(res);
  // If the request was misrouted to the static site (e.g. VITE_API_BASE_URL unset, so the
  // call hit the SPA instead of the API), the body is HTML, not an event stream — which
  // otherwise reads as "no response" / hangs. Fail with an actionable message instead.
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    // Status 502 (not 0) so this is NOT treated as a retryable transport error — the
    // buffered endpoint would return the same HTML; surface the actionable message directly.
    throw new ApiError(
      `The chat backend wasn't reachable — the request returned a web page, not a data stream. The API URL is likely misconfigured (VITE_API_BASE_URL).`,
      502,
      { url: buildApiUrl(path), contentType }
    );
  }
  return res;
};

/** DELETE that returns parsed JSON. Throws ApiError on non-OK. */
export const del = async <TRes>(path: string, options?: { signal?: AbortSignal; expectedAccountId?: string }): Promise<TRes> => {
  const headers = await buildRequestHeaders(path, options);
  const res = await sendSigned(buildApiUrl(path), { method: 'DELETE', headers, signal: options?.signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<TRes>;
};

/** PUT with a JSON body. Throws ApiError on non-OK. */
export const put = async <TReq, TRes>(path: string, body: TReq, options?: { signal?: AbortSignal; expectedAccountId?: string }): Promise<TRes> => {
  const headers = await buildRequestHeaders(path, options);
  const res = await sendSigned(buildApiUrl(path), { method: 'PUT', headers, body: JSON.stringify(body), signal: options?.signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<TRes>;
};

/** PATCH with a JSON body. Throws ApiError on non-OK. */
export const patch = async <TReq, TRes>(path: string, body: TReq, options?: { signal?: AbortSignal; expectedAccountId?: string }): Promise<TRes> => {
  const headers = await buildRequestHeaders(path, options);
  const res = await sendSigned(buildApiUrl(path), { method: 'PATCH', headers, body: JSON.stringify(body), signal: options?.signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<TRes>;
};

export const get = async <TRes>(path: string, options?: { modelId?: string; signal?: AbortSignal; apiKey?: string; expectedAccountId?: string; allowPaidImage?: boolean; authOnly?: boolean }): Promise<TRes> => {
  if (path.startsWith('/api/image/standalone/route?')) {
    const headers = await buildRequestHeaders(path, options);
    if (options?.allowPaidImage) delete headers['X-Free-Only'];
    const response = await sendSigned(buildApiUrl(path), { headers, signal: options?.signal });
    if (!response.ok) throw await parseError(response);
    return response.json() as Promise<TRes>;
  }
  const token = await getAccountToken(options?.expectedAccountId);
  if (options?.authOnly) {
    const res = await sendSigned(buildApiUrl(path), {
      signal: options.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) throw await parseError(res);
    return res.json() as Promise<TRes>;
  }
  const res = await sendSigned(buildApiUrl(path), {
    signal: options?.signal,
    headers: {
      ...providerKeyHeaders(path),
      ...(getSelectedTextModel() ? { 'X-Text-Model': getSelectedTextModel() as string } : {}),
      ...(getSelectedTextSource() ? { 'X-Text-Source': getSelectedTextSource() as string } : {}),
      ...(options?.modelId ? { 'X-Gemini-Model': options.modelId } : {}),
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      ...(isFreeOnly() ? { 'X-Free-Only': 'true' } : {}),
      'X-Allowed-Sources': allowedSourcesHeader()
    }
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<TRes>;
};

/** Send one file as the whole body (Chat's library). It carries the sign-in and nothing else: no model choice, no keys. */
export const sendFile = async <TRes>(method: 'POST' | 'PUT', path: string, file: Blob, options?: { signal?: AbortSignal; headers?: Record<string, string>; expectedAccountId?: string }): Promise<TRes> => {
  const token = await getAccountToken(options?.expectedAccountId);
  const res = await sendSigned(buildApiUrl(path), {
    method,
    headers: { 'Content-Type': 'application/octet-stream', ...options?.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: file,
    signal: options?.signal
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<TRes>;
};

/** A small question whose answer is a file (Chat's reader opening a link). It carries the sign-in and nothing else. Throws ApiError on non-OK. */
export const postForFile = async <TReq>(path: string, body: TReq, options?: { signal?: AbortSignal }): Promise<Response> => {
  const token = await getAccountToken();
  const res = await sendSigned(buildApiUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal: options?.signal
  });
  if (!res.ok) throw await parseError(res);
  return res;
};
