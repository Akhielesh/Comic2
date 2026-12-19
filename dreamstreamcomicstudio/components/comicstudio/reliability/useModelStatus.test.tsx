// useModelStatus (reliability.md § Outages; dr-resume): one read when watching starts, never a timer, a re-read once per
// return while a watched model is in trouble (through the resume coordinator, never a listener of its own), and Check now.
// "Wait and retry" is not here any more: the wait lives on the outage card and the server tries it on a request.
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HealthState, ModelHealth } from '../../../shared/comic/modelHealth';
import { __resetResumeForTests } from '../../../services/resume';
import { __resetStatusStore, __setStatusFetcherForTests, incidentSince, loadStatus, putStatus } from './statusStore';
import { isBack, useModelStatus } from './useModelStatus';

const NB21 = 'nano-banana-2.1';
const OR_MODEL = 'google/gemini-nano-banana-2.1';

const healthOf = (modelId: string, state: HealthState, at = Date.now()): ModelHealth => ({
  modelId,
  state,
  checkedAt: at,
  routes: [{ route: 'openrouter', model: OR_MODEL, state, checkedAt: at, source: state === 'unknown' ? 'none' : 'openrouter' }]
});

let states: Record<string, HealthState>;
const answerFromStates = async (ids: readonly string[]) => ids.map((id) => healthOf(id, states[id] ?? 'ok'));
const fetcher = vi.fn(answerFromStates);

let visibility: DocumentVisibilityState = 'visible';
const setVisibility = (v: DocumentVisibilityState) => {
  visibility = v;
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-22T16:52:00Z'));
  states = {};
  fetcher.mockReset();
  fetcher.mockImplementation(answerFromStates);
  __resetStatusStore();
  __resetResumeForTests();
  __setStatusFetcherForTests(fetcher);
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});

afterEach(() => {
  __setStatusFetcherForTests(null);
  __resetResumeForTests();
  vi.useRealTimers();
});

const flush = async (ms = 0) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

/** The person leaves for a while and comes back (one return for the coordinator). */
const leaveAndReturn = async (awayMs = 5 * 60_000) => {
  await act(async () => setVisibility('hidden'));
  await flush(awayMs);
  await act(async () => setVisibility('visible'));
  await flush(2_000);
};

describe('useModelStatus', () => {
  it('asks once and never again on a clock, whatever the state (a day of fake time → 1 request)', async () => {
    for (const state of ['ok', 'unknown', 'degraded', 'down'] as const) {
      fetcher.mockClear();
      __resetStatusStore();
      states = { [NB21]: state };
      const { result, unmount } = renderHook(() => useModelStatus([NB21]));
      await flush();
      expect(result.current.byId[NB21]?.state, state).toBe(state);
      await flush(24 * 60 * 60_000);
      expect(fetcher, state).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount(), state).toBe(0);
      unmount();
    }
  });

  it('re-reads once per return while the model is in trouble, and stops once it reads fine', async () => {
    states = { [NB21]: 'down' };
    const { result } = renderHook(() => useModelStatus([NB21]));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await leaveAndReturn();
    expect(fetcher).toHaveBeenCalledTimes(2);
    // A burst of return signals (focus, online) is the same return: no second read.
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    await flush(1_000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    states = { [NB21]: 'ok' };
    await leaveAndReturn();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(result.current.byId[NB21]?.state).toBe('ok');
    // Fine now: a return asks nothing.
    await leaveAndReturn();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('a model that is fine, or a read-once watcher (poll: false), asks nothing on a return', async () => {
    states = { [NB21]: 'ok', 'nano-banana-pro': 'down' };
    renderHook(() => useModelStatus([NB21]));
    renderHook(() => useModelStatus(['nano-banana-pro'], { poll: false }));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(2);
    await leaveAndReturn();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('Check now reads at once (fresh or not) and says it is checking until the answer lands', async () => {
    states = { [NB21]: 'down' };
    const { result } = renderHook(() => useModelStatus([NB21]));
    await flush();
    let release: () => void = () => undefined;
    fetcher.mockImplementationOnce((ids) => new Promise((resolve) => (release = () => resolve(ids.map((id) => healthOf(id, 'ok'))))));
    let done = false;
    await act(async () => {
      void result.current.refresh().then(() => (done = true));
    });
    expect(result.current.checking).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(async () => release());
    await flush();
    expect(done).toBe(true);
    expect(result.current.checking).toBe(false);
    expect(result.current.byId[NB21]?.state).toBe('ok');
  });

  it('a disabled watcher asks nothing, and its Check now does nothing', async () => {
    const { result } = renderHook(() => useModelStatus([NB21], { enabled: false }));
    await flush();
    await act(async () => result.current.refresh());
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('isBack: only ok (unsteady may be a half-open probe; unknown is no data)', () => {
    expect(isBack('ok')).toBe(true);
    for (const s of ['degraded', 'down', 'unknown', undefined] as const) expect(isBack(s)).toBe(false);
  });

  it('the incident is seen since the earliest server evidence, never later than this page’s first look', async () => {
    const now = Date.now();
    const failedAt = now - 38 * 60_000;
    putStatus([
      { modelId: NB21, state: 'down', checkedAt: now, routes: [{ route: 'openrouter', model: OR_MODEL, state: 'down', observed: { ok: 0, upstreamFailures: 3, lastCode: 'RATE_LIMIT', lastFailureAt: failedAt }, checkedAt: failedAt, source: 'observed' }] }
    ]);
    expect(incidentSince(NB21)).toBe(failedAt);
    // A later read with a newer failure keeps the earliest evidence; a server clock ahead of ours never moves it later.
    putStatus([{ modelId: NB21, state: 'down', checkedAt: now, routes: [{ route: 'openrouter', model: OR_MODEL, state: 'down', observed: { ok: 0, upstreamFailures: 4, lastFailureAt: now + 60_000 }, checkedAt: now, source: 'observed' }] }], now + 1000);
    expect(incidentSince(NB21)).toBe(failedAt);
  });

  it('shares one request between components and remembers when the incident started', async () => {
    states = { [NB21]: 'down' };
    renderHook(() => useModelStatus([NB21]));
    renderHook(() => useModelStatus([NB21, NB21]));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    const since = incidentSince(NB21);
    expect(since).toBe(Date.now());
    await leaveAndReturn();
    // Two watchers of the same model, one read on the return.
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(incidentSince(NB21)).toBe(since); // the same incident
    states = { [NB21]: 'ok' };
    await leaveAndReturn();
    expect(incidentSince(NB21)).toBeUndefined();
  });

  it('keeps the old answer and reports the error when a request fails', async () => {
    putStatus([healthOf(NB21, 'down')], Date.now() - 60_000);
    fetcher.mockRejectedValueOnce(new Error('offline'));
    await loadStatus([NB21]);
    const { result } = renderHook(() => useModelStatus([NB21]));
    expect(result.current.byId[NB21]?.state).toBe('down');
    expect(result.current.error).toBe('offline');
  });
});
