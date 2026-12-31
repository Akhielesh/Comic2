// Every request to GitHub goes through here, so the rules about the token hold in one place: it is sent to
// api.github.com only, never follows a redirect to another host, and never reaches an error message.

import { ConnectorAuthError } from '../types.js';
import { GithubError, type GithubProblem } from './contract.js';

const API = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const TIMEOUT_MS = 20_000;
/** A 1 MB file is 1.4 MB as base64. An answer that can be larger names its own limit. */
const MAX_RESPONSE_BYTES = 12_000_000;
const MAX_ERROR_BYTES = 64_000;
/** getValidAccessToken answers with a token that is good for at least a minute. */
const TOKEN_REUSE_MS = 30_000;
/** What a GitHub token is made of. Anything else would be refused by fetch in an error that quotes it. */
const TOKEN_RE = /^[A-Za-z0-9_.~+/=-]{20,1024}$/;

export const isGithubTokenShape = (value: unknown): value is string => typeof value === 'string' && TOKEN_RE.test(value);

export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export const abortableSleep: Sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/** A path with every value encoded, so a branch or a file name can never become another endpoint. */
export const route = (strings: TemplateStringsArray, ...values: (string | number)[]): string =>
  strings.reduce((path, part, i) => {
    if (i >= values.length) return path + part;
    const value = String(values[i]);
    if (!value || value === '.' || value === '..') throw new GithubError('invalid', 'That is not a name GitHub can look up.');
    return path + part + encodeURIComponent(value);
  }, '');

/** GitHub's own words, cut to one short line and without anything that looks like a token. */
export const shortWords = (value: unknown, max = 200): string => {
  const text = String(value ?? '')
    .replace(/\b(?:gh[a-z]_|github_pat_)[A-Za-z0-9_]+/g, '[token]')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\s]+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** A refusal with its status and GitHub's own words, for the engine's decisions. Callers see a GithubError. */
export class GithubHttpError extends GithubError {
  constructor(problem: GithubProblem, message: string, readonly status: number, readonly detail: string, retryAfterSeconds?: number) {
    super(problem, message, retryAfterSeconds);
  }
}

export interface GithubRequest {
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  accept?: string;
  /** The largest answer to read, where it can be more than an ordinary one. */
  maxBytes?: number;
  /** What is being asked for, for the words of a refusal: "the repository octo/app". */
  what?: string;
}

/** `link`: the answer is a redirect to a file kept on another host, and the caller wants that address. */
type InnerRequest = GithubRequest & { link?: boolean };

export interface GithubAnswer<T> {
  data: T;
  headers: Headers;
}

export interface GithubClient {
  json<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, request?: GithubRequest): Promise<T>;
  /** The answer with its headers (the scopes of a token, for one). */
  answer<T>(path: string, request?: GithubRequest): Promise<GithubAnswer<T>>;
  /** A text answer, cut at `maxBytes`. */
  text(path: string, maxBytes: number, request?: GithubRequest): Promise<{ text: string; truncated: boolean }>;
  graphql<T>(query: string, variables: Record<string, unknown>, what?: string): Promise<T>;
  /** Follows a download link to wherever GitHub keeps the file, without the token. `read` has to finish inside the time limit. */
  download<T>(path: string, timeoutMs: number, read: (body: Response) => Promise<T>, what?: string): Promise<T>;
}

export interface GithubClientInput {
  getAccessToken: () => Promise<string>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: Sleep;
}

/** Lets go of a body nobody will read. Not waited for: a slow connection must not hold the answer up. */
const drop = (body: { cancel(): Promise<void> } | null | undefined): void => {
  void body?.cancel().catch(() => {});
};

/** Reads a body up to `max` bytes; the rest is left unread. */
const readBytes = async (res: Response, max: number): Promise<{ bytes: Buffer; more: boolean }> => {
  const reader = res.body?.getReader?.();
  if (!reader) {
    const all = Buffer.from(await res.arrayBuffer());
    return { bytes: all.subarray(0, max), more: all.length > max };
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { bytes: Buffer.concat(chunks), more: false };
    chunks.push(Buffer.from(value));
    size += value.byteLength;
    if (size > max) {
      drop(reader);
      return { bytes: Buffer.concat(chunks).subarray(0, max), more: true };
    }
  }
};

/** `message` and `errors[]` of GitHub's error body as one line. */
const refusalWords = (bytes: Buffer): string => {
  try {
    const body = JSON.parse(bytes.toString('utf8')) as { message?: unknown; errors?: unknown };
    const errors = (Array.isArray(body.errors) ? body.errors : [])
      .slice(0, 3)
      .map((e) => {
        if (typeof e === 'string') return e;
        const item = (e || {}) as { message?: unknown; field?: unknown; code?: unknown };
        return typeof item.message === 'string' ? item.message : [item.field, item.code].filter((v) => typeof v === 'string').join(' ');
      })
      .filter(Boolean);
    return shortWords([typeof body.message === 'string' ? body.message : '', ...errors].filter(Boolean).join(': '), 300);
  } catch {
    return '';
  }
};

const waitWords = (seconds: number): string =>
  seconds < 90 ? `in about ${Math.max(1, Math.ceil(seconds))} seconds` : `in about ${Math.ceil(seconds / 60)} minutes`;

/** Seconds to wait when this refusal is a rate limit, else null. */
const rateLimitWait = (status: number, headers: Headers, detail: string, nowMs: number): number | null => {
  if (status !== 403 && status !== 429) return null;
  const after = Number(headers.get('retry-after') || NaN);
  if (Number.isFinite(after) && after >= 0) return Math.max(1, Math.ceil(after));
  if (headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(headers.get('x-ratelimit-reset') || NaN);
    return Number.isFinite(reset) ? Math.max(1, Math.ceil(reset - nowMs / 1000)) : 60;
  }
  // GitHub's rule when it names no time: at least a minute.
  return status === 429 || /secondary rate limit|abuse detection/i.test(detail) ? 60 : null;
};

const forbiddenWords = (headers: Headers, detail: string): string => {
  if (/required/i.test(headers.get('x-github-sso') || '')) {
    return 'The organisation that owns this asks for single sign-on. Authorise this connection for it in your GitHub settings, then try again.';
  }
  if (/OAuth App access restrictions/i.test(detail)) {
    return 'The organisation that owns this has not approved DreamStream. One of its owners can approve it in the organisation settings on GitHub, under third-party access.';
  }
  if (/workflow.*scope|scope.*workflow/i.test(detail)) {
    return 'This connection may not change workflow files. Connect GitHub again and allow the "workflow" permission.';
  }
  if (/not accessible by personal access token/i.test(detail)) {
    const needs = (headers.get('x-accepted-github-permissions') || '').trim();
    return `The token lacks a permission this needs${/^[a-z_=,; ]{1,200}$/.test(needs) ? ` (${needs})` : ''}. Give it that permission on GitHub, or connect with a new token.`;
  }
  return `GitHub does not allow this${detail ? `: ${detail}` : ''}. The connection may lack the permission, or the organisation has not approved the app.`;
};

const refusal = (status: number, headers: Headers, detail: string, what: string, nowMs: number): Error => {
  if (status === 401) {
    return new ConnectorAuthError('unauthorized', 'GitHub no longer accepts this connection. Connect GitHub again.');
  }
  const wait = rateLimitWait(status, headers, detail, nowMs);
  if (wait !== null) {
    return new GithubHttpError('rate_limited', `GitHub allows no more requests for this account right now. Try again ${waitWords(wait)}.`, status, detail, wait);
  }
  const make = (problem: GithubProblem, message: string) => new GithubHttpError(problem, message, status, detail);
  const said = detail ? ` GitHub says: ${detail}` : '';
  if (/archived/i.test(detail) && status === 403) return make('archived', 'This repository is archived, so nothing in it can change. Its owner can unarchive it on GitHub.');
  if (/repository is empty/i.test(detail)) {
    return make('empty_repo', 'This repository has no commit yet, so there is nothing in it to read. The first change to it shows the person a card whose button adds a README; after that it works like any other.');
  }
  if (status === 403 || status === 451) return make('forbidden', forbiddenWords(headers, detail));
  if (status === 404) return make('not_found', `GitHub cannot find ${what}. It may not exist, or this account may not have access to it.`);
  if (status === 409) return make('conflict', `${what[0].toUpperCase()}${what.slice(1)} changed on GitHub at the same time.${said}`);
  if (status >= 500) return make('unavailable', 'GitHub is not answering properly right now. Try again in a minute.');
  return make('invalid', `GitHub did not accept this.${said}`);
};

export const createGithubClient = (input: GithubClientInput): GithubClient => {
  // Looked up on every call, so a test that stubs fetch later still reaches it.
  const fetchImpl: typeof fetch = input.fetchImpl ?? ((url, init) => fetch(url, init));
  const now = input.now ?? Date.now;
  const sleep = input.sleep ?? abortableSleep;
  let held: { token: string; until: number } | null = null;

  const token = async (): Promise<string> => {
    if (held && held.until > now()) return held.token;
    const value = await input.getAccessToken();
    if (!isGithubTokenShape(value)) throw new ConnectorAuthError('unauthorized', 'The saved GitHub token cannot be used. Connect GitHub again.');
    held = { token: value, until: now() + TOKEN_REUSE_MS };
    return value;
  };

  /** One exchange with its own time limit, which also covers reading the body. */
  const timed = async <T>(timeoutMs: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    if (input.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    const timer = setTimeout(onAbort, timeoutMs);
    input.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await run(controller.signal);
    } catch (err) {
      if (input.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (err instanceof GithubError || err instanceof ConnectorAuthError) throw err;
      // A network fault or the time limit. fetch's own message can quote what was sent, so it is not repeated.
      throw new GithubError('unavailable', 'GitHub could not be reached. Try again in a minute.');
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener('abort', onAbort);
    }
  };

  const urlFor = (path: string, query?: GithubRequest['query']): string => {
    const url = new URL(path, API);
    for (const [key, value] of Object.entries(query || {})) if (value !== undefined) url.searchParams.set(key, String(value));
    return url.toString();
  };

  /** One request, following GitHub's redirects for a renamed repository only while they stay on api.github.com. */
  const send = async (method: string, url: string, request: InnerRequest, bearer: string, signal: AbortSignal): Promise<Response> => {
    let target = url;
    for (let hop = 0; ; hop++) {
      if (new URL(target).origin !== API) throw new GithubError('unavailable', 'GitHub answered with an address DreamStream does not follow.');
      const res = await fetchImpl(target, {
        method,
        headers: {
          Authorization: `Bearer ${bearer}`,
          Accept: request.accept || 'application/vnd.github+json',
          'X-GitHub-Api-Version': API_VERSION,
          'User-Agent': 'DreamStream',
          ...(request.body !== undefined ? { 'Content-Type': 'application/json' } : {})
        },
        body: request.body !== undefined ? JSON.stringify(request.body) : undefined,
        redirect: 'manual',
        signal
      });
      const next = res.headers.get('location');
      const moved = res.status === 301 || res.status === 302 || res.status === 307 || res.status === 308;
      if (!moved || !next || request.link || hop >= 2) return res;
      drop(res.body);
      target = new URL(next, target).toString();
    }
  };

  /** `send` with the retry rules: a refused token once with a fresh one, a GET once after a fault on GitHub's side. */
  const exchange = async <T>(method: string, path: string, request: InnerRequest, read: (res: Response) => Promise<T>): Promise<T> => {
    const url = urlFor(path, request.query);
    let refreshed = false;
    let retried = false;
    for (;;) {
      const bearer = await token();
      try {
        return await timed(TIMEOUT_MS, async (signal) => {
          const res = await send(method, url, request, bearer, signal);
          if (res.ok || (request.link && res.status === 302)) return read(res);
          const { bytes } = await readBytes(res, MAX_ERROR_BYTES);
          throw refusal(res.status, res.headers, refusalWords(bytes), request.what || 'that', now());
        });
      } catch (err) {
        if (err instanceof ConnectorAuthError && err.code === 'unauthorized' && !refreshed) {
          // Another request may have refreshed the connection a moment ago, which ends the token this one held.
          refreshed = true;
          held = null;
          if ((await token()) !== bearer) continue;
        }
        if (method === 'GET' && !retried && err instanceof GithubError && err.problem === 'unavailable') {
          retried = true;
          await sleep(400, input.signal);
          continue;
        }
        throw err;
      }
    }
  };

  const readJson = async <T>(res: Response, maxBytes = MAX_RESPONSE_BYTES): Promise<T> => {
    if (res.status === 204) return undefined as T;
    const { bytes, more } = await readBytes(res, maxBytes);
    if (more) throw new GithubHttpError('invalid', 'GitHub sent more than DreamStream can read at once. Ask for a smaller part.', res.status, '');
    if (!bytes.length) return undefined as T;
    try {
      return JSON.parse(bytes.toString('utf8')) as T;
    } catch {
      throw new GithubError('unavailable', 'GitHub sent an answer DreamStream could not read. Try again in a minute.');
    }
  };

  return {
    json: <T>(method: string, path: string, request: GithubRequest = {}) => exchange(method, path, request, (res) => readJson<T>(res, request.maxBytes)),

    answer: <T>(path: string, request: GithubRequest = {}) =>
      exchange('GET', path, request, async (res) => ({ data: await readJson<T>(res, request.maxBytes), headers: res.headers })),

    text: (path, maxBytes, request = {}) =>
      exchange('GET', path, request, async (res) => {
        const { bytes, more } = await readBytes(res, maxBytes);
        return { text: new TextDecoder().decode(bytes), truncated: more };
      }),

    async graphql<T>(query: string, variables: Record<string, unknown>, what?: string): Promise<T> {
      const answer = await exchange('POST', '/graphql', { body: { query, variables }, what }, (res) =>
        readJson<{ data?: T; errors?: { type?: string; message?: string }[] }>(res)
      );
      const error = answer?.errors?.[0];
      if (!error) return answer?.data as T;
      const detail = shortWords(error.message);
      if (error.type === 'RATE_LIMITED') throw new GithubHttpError('rate_limited', 'GitHub allows no more requests for this account right now. Try again in about 60 seconds.', 200, detail, 60);
      if (error.type === 'NOT_FOUND') throw new GithubHttpError('not_found', `GitHub cannot find ${what || 'that'}.`, 200, detail);
      if (error.type === 'FORBIDDEN' || /not accessible|permission/i.test(detail)) {
        throw new GithubHttpError('forbidden', forbiddenWords(new Headers(), detail), 200, detail);
      }
      throw new GithubHttpError('invalid', `GitHub did not accept this.${detail ? ` GitHub says: ${detail}` : ''}`, 200, detail);
    },

    async download<T>(path: string, timeoutMs: number, read: (body: Response) => Promise<T>, what?: string): Promise<T> {
      const link = await exchange('GET', path, { link: true, what }, async (res) => {
        const location = res.headers.get('location');
        drop(res.body);
        return location;
      });
      const url = link ? new URL(link, API) : null;
      if (!url || url.protocol !== 'https:' || url.username || url.password) {
        throw new GithubError('unavailable', 'GitHub did not say where this file is. Try again in a minute.');
      }
      return timed(timeoutMs, async (signal) => {
        // Another host, and its own signed address: the token stays behind.
        const res = await fetchImpl(url.toString(), { headers: { 'User-Agent': 'DreamStream' }, signal });
        if (!res.ok) {
          drop(res.body);
          throw new GithubError(res.status === 404 ? 'not_found' : 'unavailable', 'GitHub could not hand over this file right now.');
        }
        return read(res);
      });
    }
  };
};
