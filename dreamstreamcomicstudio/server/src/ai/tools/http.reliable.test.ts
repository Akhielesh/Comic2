// @vitest-environment node
//
// What the fetch helpers do when a service fails: the reason is kept, a passing fault is tried once more
// inside the same deadline, an endpoint that keeps failing is left alone, and a person's own cancel or our
// own limit is never counted against the service.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  failureKind,
  failureReason,
  fetchJson,
  fetchText,
  fetchTextCapped,
  HttpStatusError,
  HttpTimeoutError,
  postJson,
  retryAfterMs
} from './http.js';
import { __resetProviderUsage, assertProviderBudget, getProviderUsageSnapshot, pageProviderFor, ProviderBudgetError } from '../../lib/providerUsage.js';
import { askedByPerson, ProviderRestingError, restingEndpoints } from '../../lib/providerRest.js';
import { __setNetForTests, UnsafeUrlError } from './safeNet.js';

const URL_ = 'https://api.example.org/v1/quotes?symbol=AB';
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const refusedConnection = () => new TypeError('fetch failed', { cause: Object.assign(new Error('reset'), { code: 'ECONNRESET' }) });

const net = (...answers: (Response | Error | (() => Response | Error))[]) => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
    const next = answers.length > 1 ? answers.shift()! : answers[0];
    const out = typeof next === 'function' ? next() : next;
    if (out instanceof Error) throw out;
    return out.clone();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const row = (provider = 'api.example.org') => getProviderUsageSnapshot().find((r) => r.provider === provider);

beforeEach(() => {
  __resetProviderUsage();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('a second try', () => {
  it.each([502, 503, 504])('after %i the same question is asked once more, and both calls are counted', async (status) => {
    const fetchMock = net(json({}, status), json({ ok: 1 }));
    expect(await fetchJson(URL_)).toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(row()).toMatchObject({ todayCalls: 2, todayErrors: 1 });
  });

  it('after a dropped connection too', async () => {
    const fetchMock = net(refusedConnection(), json({ ok: 1 }));
    expect(await fetchText(URL_)).toBe('{"ok":1}');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 403, 404, 422, 429, 500])('never after %i', async (status) => {
    const fetchMock = net(json({}, status));
    await expect(fetchJson(URL_)).rejects.toThrow(`api.example.org returned ${status}`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('waits as long as the service asks, and not at all when that does not fit', async () => {
    let fetchMock = net(json({}, 429, { 'retry-after': '1' }), json({ ok: 1 }));
    const from = Date.now();
    await fetchJson(URL_);
    expect(Date.now() - from).toBeGreaterThanOrEqual(950);
    fetchMock = net(json({}, 503, { 'retry-after': '30' }));
    await expect(fetchJson(URL_)).rejects.toMatchObject({ status: 503, retryAfterMs: 30_000 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('is left out when little time is left, when the caller says so, and when the budget is spent', async () => {
    let fetchMock = net(json({}, 503));
    await expect(fetchJson(URL_, { timeoutMs: 1_500 })).rejects.toThrow('503');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock = net(json({}, 503));
    await expect(fetchJson(URL_, { retry: false })).rejects.toThrow('503');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.stubEnv('PROVIDER_BUDGETS', JSON.stringify({ 'api.example.org': { perDay: 1 } }));
    __resetProviderUsage();
    fetchMock = net(json({}, 503));
    await expect(fetchJson(URL_)).rejects.toThrow('api.example.org returned 503');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllEnvs();
  });

  it('a question sent as a body is only repeated when the service says it did nothing with it', async () => {
    let fetchMock = net(json({}, 502));
    await expect(postJson(URL_, { q: 'tea' })).rejects.toThrow('502');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"q":"tea"}', headers: { 'Content-Type': 'application/json' } });
    fetchMock = net(json({}, 503), json({ ok: 1 }));
    expect(await postJson(URL_, new URLSearchParams({ q: 'tea' }))).toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ body: 'q=tea', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    fetchMock = net(new Response(null, { status: 307, headers: { location: 'https://other.example.org/' } }));
    await expect(postJson(URL_, { q: 'tea' })).rejects.toThrow('moved to another address');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('an endpoint that keeps failing', () => {
  it('is left alone after three rounds: nothing is sent, nothing is spent, and its neighbour still answers', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-01T10:00:00Z') });
    const fetchMock = net(() => json({}, 500));
    for (let i = 0; i < 3; i += 1) {
      await expect(fetchJson(URL_)).rejects.toThrow('returned 500');
      vi.setSystemTime(Date.now() + 5_000);
    }
    await expect(fetchJson(URL_)).rejects.toBeInstanceOf(ProviderRestingError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(row()?.todayCalls).toBe(3);
    net(json({ ok: 1 }));
    expect(await fetchJson('https://api.example.org/v1/calendar')).toEqual({ ok: 1 });
    vi.setSystemTime(Date.now() + 3 * 60_000);
    expect(await fetchJson(URL_)).toEqual({ ok: 1 });
    expect(restingEndpoints()).toEqual([]);
  });

  it('somebody who presses for it gets a real try, one for everybody in a while, and an answer ends the rest', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-01T10:00:00Z') });
    const down = net(() => json({}, 500));
    for (let i = 0; i < 3; i += 1) {
      await expect(fetchJson(URL_)).rejects.toThrow('returned 500');
      vi.setSystemTime(Date.now() + 5_000);
    }
    await expect(askedByPerson(() => fetchJson(URL_))).rejects.toThrow('returned 500');
    expect(down).toHaveBeenCalledTimes(4);
    // Pressed again at once: the same answer, without another request.
    await expect(askedByPerson(() => fetchJson(URL_))).rejects.toBeInstanceOf(ProviderRestingError);
    expect(down).toHaveBeenCalledTimes(4);
    vi.setSystemTime(Date.now() + 11_000);
    net(json({ ok: 1 }));
    await expect(fetchJson(URL_)).rejects.toBeInstanceOf(ProviderRestingError);
    expect(await askedByPerson(() => fetchJson(URL_))).toEqual({ ok: 1 });
    expect(await fetchJson(URL_)).toEqual({ ok: 1 });
    expect(restingEndpoints()).toEqual([]);
  });
});

describe('what is not a failure of the service', () => {
  const hangs = () =>
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) =>
      new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))));

  it.each([
    ['fetchJson', (signal: AbortSignal) => fetchJson(URL_, { signal })],
    ['fetchTextCapped', (signal: AbortSignal) => fetchTextCapped(URL_, { signal, maxBytes: 100 })]
  ])("%s: a person's own cancel is counted as a call and not as an error", async (_name, run) => {
    hangs();
    const stop = new AbortController();
    const done = run(stop.signal);
    const failed = expect(done).rejects.toThrow();
    stop.abort();
    await failed;
    expect(row()).toMatchObject({ todayCalls: 1, todayErrors: 0 });
  });

  it('no answer in time is one, and says so', async () => {
    hangs();
    const err = await fetchJson(URL_, { timeoutMs: 40 }).catch((e) => e);
    expect(err).toBeInstanceOf(HttpTimeoutError);
    expect(row()).toMatchObject({ todayErrors: 1, lastError: 'no answer in time' });
  });
});

describe('the reason', () => {
  it('is named the same way for every caller, and never holds a body or a key', async () => {
    const err = await (net(json({ message: 'key sk-123 is wrong' }, 401)), fetchJson(`${URL_}&key=sk-123`)).catch((e) => e as Error) as Error;
    expect(err).toBeInstanceOf(HttpStatusError);
    expect(err.message).toBe('api.example.org returned 401');
    expect(failureKind(err)).toBe('sign_in');
    expect(failureReason(err)).toBe('the key was refused (401)');
    expect(row()?.lastError).toBe('the key was refused (401)');
  });

  it('covers the rest', () => {
    const status = (n: number) => failureKind(new HttpStatusError(`x returned ${n}`, n));
    expect([402, 403, 404, 410, 422, 429, 451, 500, 503].map(status)).toEqual([
      'payment', 'refused', 'missing', 'missing', 'request', 'busy', 'legal', 'down', 'down'
    ]);
    expect(failureKind(new ProviderBudgetError('x', 'day'))).toBe('budget');
    expect(failureKind(refusedConnection())).toBe('network');
    expect(failureKind(new Error('odd'))).toBe('unknown');
    expect(failureKind(new UnsafeUrlError('no'))).toBe('unsafe');
  });

  it('reads Retry-After as seconds or a date', () => {
    const now = Date.parse('2026-12-01T10:00:00Z');
    const of = (v?: string) => retryAfterMs(new Response(null, v ? { headers: { 'retry-after': v } } : {}), now);
    expect(of('12')).toBe(12_000);
    expect(of('Tue, 01 Dec 2026 10:00:30 GMT')).toBe(30_000);
    expect(of('soon')).toBeUndefined();
    expect(of()).toBeUndefined();
  });
});

describe('a page someone linked to', () => {
  it('is asked for once whatever it answers, in its own bucket, and an address we never call is told apart', async () => {
    const transport = vi.fn(async () => json({}, 503));
    const undo = __setNetForTests({ resolve: async () => [{ address: '93.184.216.34', family: 4 }], transport });
    try {
      const page = 'https://news.example.net/a';
      await expect(fetchTextCapped(page, { maxBytes: 100, publicOnly: true })).rejects.toMatchObject({ status: 503 });
      expect(transport).toHaveBeenCalledTimes(1);
      expect(getProviderUsageSnapshot()).toEqual([]);
      for (let i = 0; i < 59; i += 1) assertProviderBudget(page, Date.now(), pageProviderFor(page));
      expect(() => assertProviderBudget(page, Date.now(), pageProviderFor(page))).toThrow(ProviderBudgetError);
      __setNetForTests({ resolve: async () => [{ address: '10.0.0.4', family: 4 }] });
      const err = await fetchTextCapped('https://inside.example.net/', { maxBytes: 100, publicOnly: true }).catch((e) => e);
      expect(failureKind(err)).toBe('unsafe');
    } finally {
      undo();
    }
  });
});
