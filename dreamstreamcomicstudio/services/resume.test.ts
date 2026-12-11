// The resume coordinator (services/resume.ts, RES-1): one catch-up per return, lanes in order, hiding cancels what has
// not run, the quiet window, the bounded wake retry and shared reads.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FOCUS_RETURN_MIN_MS,
  LATER_GAP_MS,
  QUIET_TAIL_MS,
  RETURN_COLLAPSE_MS,
  WAKE_DELAYS_MS,
  __resetResumeForTests,
  hideSignal,
  isQuiet,
  isWakeError,
  onPageHidden,
  onPageShown,
  onReturn,
  quietRetry,
  shareRead
} from './resume';

let visibility: DocumentVisibilityState = 'visible';
const hide = () => {
  visibility = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
};
const show = () => {
  visibility = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
};
const page = (type: string, persisted?: boolean) => {
  const e = new Event(type) as Event & { persisted?: boolean };
  if (persisted !== undefined) Object.defineProperty(e, 'persisted', { value: persisted });
  window.dispatchEvent(e);
};
const flush = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
};

beforeEach(() => {
  __resetResumeForTests();
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  __resetResumeForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('one return per burst', () => {
  it('resume, pageshow, visible, focus and online together are one return; the urgent handler runs once, at once', async () => {
    const urgent = vi.fn();
    onReturn(urgent, { lane: 'urgent' });
    hide();
    document.dispatchEvent(new Event('freeze'));
    page('pagehide', true);
    await flush(20 * 60_000);
    document.dispatchEvent(new Event('resume'));
    page('pageshow', true);
    show();
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    expect(urgent).toHaveBeenCalledTimes(1);
    // `resume` and `pageshow` came while the page still read hidden (a frozen tab can thaw in the background), so the
    // return is the moment it is visible.
    expect(urgent.mock.calls[0][0]).toMatchObject({ cause: 'visible', online: true });
    expect(urgent.mock.calls[0][0].awayMs).toBeGreaterThanOrEqual(20 * 60_000);
    // A second return after the collapse window is a new one.
    await flush(RETURN_COLLAPSE_MS + 10);
    hide();
    show();
    expect(urgent).toHaveBeenCalledTimes(2);
  });

  it('a signal while still hidden (the network back in the background) waits for the person', () => {
    const urgent = vi.fn();
    onReturn(urgent, { lane: 'urgent' });
    hide();
    window.dispatchEvent(new Event('online'));
    expect(urgent).not.toHaveBeenCalled();
    show();
    expect(urgent).toHaveBeenCalledTimes(1);
  });

  it('a page loaded fresh (pageshow not persisted) is no return', () => {
    const urgent = vi.fn();
    onReturn(urgent, { lane: 'urgent' });
    page('pageshow', false);
    expect(urgent).not.toHaveBeenCalled();
  });

  it(`a glance at another window (blur under ${FOCUS_RETURN_MIN_MS / 1000} s) is no return; a real absence is`, async () => {
    const urgent = vi.fn();
    onReturn(urgent, { lane: 'urgent' });
    window.dispatchEvent(new Event('blur'));
    await flush(3000);
    window.dispatchEvent(new Event('focus'));
    expect(urgent).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('blur'));
    await flush(FOCUS_RETURN_MIN_MS + 1);
    window.dispatchEvent(new Event('focus'));
    expect(urgent).toHaveBeenCalledTimes(1);
  });
});

describe('lanes', () => {
  it('soon waits for the urgent catch-up; later follows after a gap; each once', async () => {
    const order: string[] = [];
    let release!: () => void;
    onReturn(() => {
      order.push('urgent');
      return new Promise<void>((r) => (release = r));
    }, { lane: 'urgent' });
    onReturn(() => void order.push('soon'), { lane: 'soon' });
    onReturn(() => void order.push('later'), { lane: 'later' });
    hide();
    show();
    await flush(5000);
    expect(order).toEqual(['urgent']);
    release();
    await flush(0);
    expect(order).toEqual(['urgent', 'soon']);
    await flush(LATER_GAP_MS - 10);
    expect(order).toEqual(['urgent', 'soon']);
    await flush(20);
    expect(order).toEqual(['urgent', 'soon', 'later']);
  });

  it('hiding again before the lanes ran cancels them (nothing reads for a page nobody sees)', async () => {
    const later = vi.fn();
    const soon = vi.fn();
    onReturn(() => new Promise<void>((r) => setTimeout(r, 2000)), { lane: 'urgent' });
    onReturn(soon, { lane: 'soon' });
    onReturn(later, { lane: 'later' });
    hide();
    show();
    await flush(500);
    hide();
    await flush(60_000);
    expect(soon).not.toHaveBeenCalled();
    expect(later).not.toHaveBeenCalled();
  });

  it('with no urgent read under way (no studio open), soon and later run at once, in order', () => {
    const order: string[] = [];
    onReturn(() => void order.push('later'), { lane: 'later' });
    onReturn(() => void order.push('soon'), { lane: 'soon' });
    onReturn(() => void order.push('urgent, nothing to read'), { lane: 'urgent' });
    hide();
    show();
    expect(order).toEqual(['urgent, nothing to read', 'soon', 'later']);
  });

  it('a handler that throws never stops the others; unsubscribe stops it', () => {
    const a = vi.fn(() => {
      throw new Error('boom');
    });
    const b = vi.fn();
    const offA = onReturn(a, { lane: 'urgent' });
    onReturn(b, { lane: 'urgent' });
    hide();
    show();
    expect(b).toHaveBeenCalledTimes(1);
    offA();
  });

  it('hide and show listeners hear the page go and come back', () => {
    const hidden = vi.fn();
    const shown = vi.fn();
    onPageHidden(hidden);
    onPageShown(shown);
    hide();
    expect(hidden).toHaveBeenCalledTimes(1);
    show();
    expect(shown).toHaveBeenCalledTimes(1);
  });
});

describe('the quiet window', () => {
  it('quiet while hidden, while the catch-up settles, and for a short tail after; loud otherwise', async () => {
    expect(isQuiet()).toBe(false);
    let release!: () => void;
    onReturn(() => new Promise<void>((r) => (release = r)), { lane: 'urgent' });
    hide();
    expect(isQuiet()).toBe(true);
    show();
    await flush(QUIET_TAIL_MS + 1000);
    expect(isQuiet()).toBe(true); // still settling
    release();
    await flush(0);
    expect(isQuiet()).toBe(false);
  });

  it('a quick double app switch (hide and show twice inside the collapse window) still catches up, and the quiet window ends', async () => {
    // The catch-up a hide aborts settles (rejects) after the page went again; the second show must not be swallowed as
    // part of the first return's burst, nor leave that first return's settling on.
    const urgent = vi.fn((_info: unknown) => {
      const { signal, dispose } = hideSignal();
      return new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => {
          dispose();
          resolve();
        }, 300);
        signal.addEventListener('abort', () => {
          clearTimeout(t);
          dispose();
          reject(new Error('aborted'));
        });
      });
    });
    onReturn(urgent, { lane: 'urgent' });
    hide();
    await flush(60_000);
    show();
    expect(urgent).toHaveBeenCalledTimes(1);
    await flush(100);
    hide(); // 0.1 s after the return: its catch-up aborts
    await flush(400);
    show(); // 0.5 s after the first return: inside RETURN_COLLAPSE_MS, yet a return of its own
    expect(urgent).toHaveBeenCalledTimes(2);
    await flush(300); // the second catch-up settles
    await flush(QUIET_TAIL_MS);
    expect(isQuiet()).toBe(false);
  });

  it('hideSignal aborts when the page hides', () => {
    const { signal, dispose } = hideSignal();
    expect(signal.aborted).toBe(false);
    hide();
    expect(signal.aborted).toBe(true);
    dispose();
  });
});

describe('quietRetry: a waking backend', () => {
  const waking = (status: number) => Object.assign(new Error('waking'), { status });

  it('retries 502/503/504 and transport failures with the bounded backoff, then succeeds', async () => {
    const fn = vi.fn().mockRejectedValueOnce(waking(503)).mockRejectedValueOnce({ kind: 'network', status: 0 }).mockResolvedValue('doc');
    const p = quietRetry(fn);
    await flush(WAKE_DELAYS_MS[0]);
    await flush(WAKE_DELAYS_MS[1]);
    await expect(p).resolves.toBe('doc');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it(`gives up after ${WAKE_DELAYS_MS.length + 1} tries with the last error (a cap, never a loop)`, async () => {
    const fn = vi.fn().mockRejectedValue(waking(503));
    const p = quietRetry(fn);
    const caught = p.catch((e: unknown) => e);
    for (const d of WAKE_DELAYS_MS) await flush(d);
    expect(await caught).toMatchObject({ status: 503 });
    expect(fn).toHaveBeenCalledTimes(WAKE_DELAYS_MS.length + 1);
    await flush(10 * 60_000);
    expect(fn).toHaveBeenCalledTimes(WAKE_DELAYS_MS.length + 1);
  });

  it('a real error (not found, a refusal) is not retried', async () => {
    const fn = vi.fn().mockRejectedValue(Object.assign(new Error('no'), { status: 404 }));
    await expect(quietRetry(fn)).rejects.toMatchObject({ status: 404 });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('hiding (its signal) ends the waits at once with an abort, which is never a failure', async () => {
    const { signal } = hideSignal();
    const fn = vi.fn().mockRejectedValue(waking(503));
    const caught = quietRetry(fn, { signal }).catch((e: unknown) => e);
    await flush(0);
    hide();
    expect(await caught).toMatchObject({ name: 'AbortError' });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('offline it stops at once (the network coming back is a return)', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fn = vi.fn().mockRejectedValue({ kind: 'network', status: 0 });
    await expect(quietRetry(fn)).rejects.toMatchObject({ kind: 'network' });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('isWakeError: what a wake looks like', () => {
    expect(isWakeError({ status: 503 })).toBe(true);
    expect(isWakeError({ kind: 'connection_lost' })).toBe(true);
    expect(isWakeError({ status: 500 })).toBe(false);
    expect(isWakeError({ name: 'AbortError', status: 0 })).toBe(false);
  });
});

describe('shareRead', () => {
  it('concurrent identical reads share one promise; the next read after it settles reads again', async () => {
    let n = 0;
    const read = () => new Promise<number>((r) => setTimeout(() => r(++n), 100));
    const a = shareRead('k', read);
    const b = shareRead('k', read);
    expect(a).toBe(b);
    await flush(100);
    expect(await a).toBe(1);
    const c = shareRead('k', read);
    await flush(100);
    expect(await c).toBe(2);
  });
});
