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
    if (!isProviderEnabled(def.id)) continue;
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

const getAuthToken = async (): Promise<string | undefined> => {
  if (cachedAccessToken) return cachedAccessToken;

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
  const textModel = options?.stage ? getModelForStage(options.stage) : getSelectedTextModel();
  const textSource = options?.stage ? getSourceForStage(options.stage) : getSelectedTextSource();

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
    if (options?.allowPaidImage && path.split('?')[0] === '/api/image/standalone') delete headers['X-Free-Only'];
    if (options?.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
    const res = await safeFetch(buildApiUrl(path), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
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
  headers.Accept = 'text/event-stream';
  const res = await safeFetch(buildApiUrl(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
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
  const res = await safeFetch(buildApiUrl(path), { method: 'DELETE', headers, signal: options?.signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<TRes>;
};

/** PUT with a JSON body. Throws ApiError on non-OK. */
export const put = async <TReq, TRes>(path: string, body: TReq, options?: { signal?: AbortSignal; expectedAccountId?: string }): Promise<TRes> => {
  const headers = await buildRequestHeaders(path, options);
  const res = await safeFetch(buildApiUrl(path), { method: 'PUT', headers, body: JSON.stringify(body), signal: options?.signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<TRes>;
};

/** PATCH with a JSON body. Throws ApiError on non-OK. */
export const patch = async <TReq, TRes>(path: string, body: TReq, options?: { signal?: AbortSignal }): Promise<TRes> => {
  const headers = await buildRequestHeaders(path);
  const res = await safeFetch(buildApiUrl(path), { method: 'PATCH', headers, body: JSON.stringify(body), signal: options?.signal });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<TRes>;
};

export const get = async <TRes>(path: string, options?: { modelId?: string; signal?: AbortSignal; apiKey?: string; expectedAccountId?: string; allowPaidImage?: boolean; authOnly?: boolean }): Promise<TRes> => {
  if (path.startsWith('/api/image/standalone/route?')) {
    const headers = await buildRequestHeaders(path, options);
    if (options?.allowPaidImage) delete headers['X-Free-Only'];
    const response = await safeFetch(buildApiUrl(path), { headers, signal: options?.signal });
    if (!response.ok) throw await parseError(response);
    return response.json() as Promise<TRes>;
  }
  const token = await getAccountToken(options?.expectedAccountId);
  if (options?.authOnly) {
    const res = await safeFetch(buildApiUrl(path), {
      signal: options.signal,
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) throw await parseError(res);
    return res.json() as Promise<TRes>;
  }
  const res = await safeFetch(buildApiUrl(path), {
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
