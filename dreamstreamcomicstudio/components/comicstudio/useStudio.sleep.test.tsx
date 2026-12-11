// useStudio keeps the backend sleepable (fx-sleep; docs/features/live-agent.md §11, COST_RUNBOOK.md §2.0): an open
// comic calls /api on no timer. Ported from the sweep's repros (idle revision poll, private art renewal timer), plus the
// attach stream that replaces the poll for work running elsewhere. Fake timers stand for half an hour on a desk.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ComicDoc } from '../../shared/comic/doc';
import type { StreamAttachRequest, StreamRequest, StudioEvent } from '../../shared/comic/events';
import { makeSampleDoc } from './conversation/testing/fixtures';

const api = vi.hoisted(() => ({
  loadStudioProject: vi.fn(),
  streamStudio: vi.fn(),
  signStudioUrls: vi.fn(),
  cancelStudio: vi.fn()
}));
vi.mock('./studioApi', async (importOriginal) => {
  const real = await importOriginal<typeof import('./studioApi')>();
  return { ...real, ...api };
});
// Every real call to /api goes through apiClient: record the path of each (the studio's own transport is faked above,
// so in these tests any call here is one the studio made on its own).
const http = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('../../services/apiClient', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../services/apiClient')>();
  const record = <F extends (path: string, ...rest: never[]) => unknown>(fn: F) =>
    ((path: string, ...rest: never[]) => {
      http.calls.push(path);
      return fn(path, ...rest);
    }) as unknown as F;
  return { ...real, get: record(real.get), post: record(real.post), put: record(real.put), patch: record(real.patch), del: record(real.del), postStream: record(real.postStream) };
});
// A signed-in creator (the old poll ran only with an account): read, never changed.
vi.mock('../../contexts/AuthContext', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../contexts/AuthContext')>();
  return { ...real, useAuth: () => ({ user: { id: 'acct1' }, loading: false }) };
});

import { StudioApiError } from './studioApi';
import { ATTACH_MAX_BREAKS, SYNC_UNREACHABLE_COPY, useStudio } from './useStudio';
import { WAKE_DELAYS_MS } from '../../services/resume';
import { studioReducer, initialStudioState, type StudioState } from './studioReducer';

const U = '11111111-1111-4111-8111-111111111111';
const P = '22222222-2222-4222-8222-222222222222';
/** A legacy page path: protected, five-minute links (signedAssets legacyArtScope). */
const PAGE = `u/${U}/p/${P}/img/pg_1.webp`;
const CAST = `u/${U}/p/${P}/img/c_maya.webp`;
const signed = (path: string) => {
  const now = Date.now();
  const jwt = 'x.' + btoa(JSON.stringify({ exp: Math.floor(now / 1000) + 300, iat: Math.floor(now / 1000), url: 'comic-assets/' + path })) + '.x';
  return `https://placeholder.supabase.co/storage/v1/object/sign/comic-assets/${path}?token=${jwt}`;
};

/** The sample comic with nothing queued or drawing; page 1 (and Maya's sheet) carry private art. */
const idleDoc = (): ComicDoc => {
  const base = makeSampleDoc();
  const settle = <T extends { status: string }>(r: T): T => ({ ...r, status: r.status === 'rendering' || r.status === 'queued' ? 'ready' : r.status });
  return {
    ...base,
    pages: base.pages.map((p, i) => ({ ...p, render: i === 0 ? { ...settle(p.render), status: 'ready' as const, asset: { path: PAGE, source: 'generated' as const, at: 1 } } : settle(p.render) })),
    cast: base.cast.map((c, i) => ({ ...c, sheet: i === 0 ? { ...settle(c.sheet), status: 'ready' as const, asset: { path: CAST, source: 'generated' as const, at: 1 } } : settle(c.sheet) })),
    places: base.places.map((c) => ({ ...c, sheet: settle(c.sheet) })),
    style: { ...base.style, options: base.style.options.map((o) => ({ ...o, render: settle(o.render) })) },
    cover: { ...base.cover, render: settle(base.cover.render) }
  };
};

interface FakeStream {
  req: StreamRequest | StreamAttachRequest;
  emit: (e: StudioEvent) => void;
  resolve: () => void;
  reject: (err: unknown) => void;
  signal?: AbortSignal;
}
let streams: FakeStream[] = [];
/** The last URL the fake signer issued per path. */
let issued: Record<string, string> = {};
const attaches = () => streams.filter((s) => s.req.kind === 'attach');
const apiFetches = (spy: ReturnType<typeof vi.spyOn>) =>
  spy.mock.calls.filter(([url]) => String(url instanceof Request ? url.url : url).includes('/api/'));

const idleMinutes = async (n: number) => {
  for (let i = 0; i < n; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
};
const loaded = async (result: { current: ReturnType<typeof useStudio> }) => {
  // A comic opened again shows what this tab last saw at once (RES-1, live/studioSnapshot.ts) while its read revalidates
  // it (`refreshing`): loaded means that read has answered.
  for (let i = 0; i < 20 && (!result.current.doc || result.current.refreshing); i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  expect(result.current.doc).not.toBeNull();
  expect(result.current.refreshing).toBe(false);
};

beforeEach(() => {
  streams = [];
  issued = {};
  http.calls = [];
  api.loadStudioProject.mockReset().mockImplementation(async () => ({ doc: idleDoc(), urls: {} }));
  api.signStudioUrls.mockReset().mockImplementation(async (_id: string, paths: string[]) => {
    for (const p of paths) issued[p] = signed(p);
    return Object.fromEntries(paths.map((p) => [p, issued[p]]));
  });
  api.cancelStudio.mockReset().mockResolvedValue(undefined);
  api.streamStudio.mockReset().mockImplementation(
    (_id: string, req: StreamRequest | StreamAttachRequest, onEvent: (e: StudioEvent) => void, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        streams.push({ req, emit: onEvent, resolve, reject, signal });
        signal?.addEventListener('abort', () => reject(new StudioApiError('aborted', 'Cancelled.')));
      })
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('an idle, visible studio calls /api on no timer', () => {
  it('nothing drawing, signed in: one load, then nothing in 30 minutes (the sweep counted 34 revision reads)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    expect(hook.result.current.renderingTotal).toBe(0);
    await idleMinutes(30);
    expect(api.loadStudioProject).toHaveBeenCalledTimes(1);
    expect(api.streamStudio).not.toHaveBeenCalled();
    expect(api.signStudioUrls).not.toHaveBeenCalled();
    expect(http.calls).toEqual([]);
    expect(apiFetches(fetchSpy)).toEqual([]);
    hook.unmount();
  });

  it('a draft that never started (directorDraft "ready") is no reason to read the comic either', async () => {
    api.loadStudioProject.mockImplementation(async () => ({ doc: { ...idleDoc(), directorDraft: { status: 'ready', idea: 'A lunar ferry.' } }, urls: {} }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    await idleMinutes(30);
    expect(api.loadStudioProject).toHaveBeenCalledTimes(1);
    expect(api.streamStudio).not.toHaveBeenCalled();
    expect(http.calls).toEqual([]);
    hook.unmount();
  });
});

describe('five-minute private art is renewed while the person is here, never on a timer', () => {
  it('a page shown once: no POST /urls in 30 idle minutes (the sweep counted 18); coming back asks once', async () => {
    api.loadStudioProject.mockImplementationOnce(async () => ({ doc: idleDoc(), urls: { [PAGE]: signed(PAGE) } }));
    const hook = renderHook(() => {
      const s = useStudio('proj_1');
      s.urlFor(PAGE); // a page thumbnail rendered once, as the board does
      return s;
    });
    await loaded(hook.result);
    expect(hook.result.current.urlFor(PAGE)).toMatch(/^https:\/\/placeholder\.supabase\.co\//);
    await idleMinutes(30);
    expect(api.signStudioUrls).not.toHaveBeenCalled();
    // Back at the desk: the expired link is hidden and renewed in one call.
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1);
    expect(api.signStudioUrls.mock.calls[0][1]).toEqual([PAGE]);
    expect(hook.result.current.urlFor(PAGE)).toBe(issued[PAGE]);
    await idleMinutes(30);
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it('someone working never sees it run out: a press with under 2 minutes left renews early, one look per 15 s', async () => {
    api.loadStudioProject.mockImplementationOnce(async () => ({ doc: idleDoc(), urls: { [PAGE]: signed(PAGE) } }));
    const hook = renderHook(() => {
      const s = useStudio('proj_1');
      s.urlFor(PAGE);
      return s;
    });
    await loaded(hook.result);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    act(() => void window.dispatchEvent(new Event('pointerdown')));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(api.signStudioUrls).not.toHaveBeenCalled(); // four minutes left: nothing to do
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    act(() => void window.dispatchEvent(new Event('keydown')));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1);
    expect(hook.result.current.urlFor(PAGE)).toBe(issued[PAGE]);
    act(() => void window.dispatchEvent(new Event('pointerdown')));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it('an early renewal that failed (a network blip) is asked again at the next press, and at the next return', async () => {
    api.loadStudioProject.mockImplementationOnce(async () => ({ doc: idleDoc(), urls: { [PAGE]: signed(PAGE) } }));
    const sign = api.signStudioUrls.getMockImplementation()!;
    api.signStudioUrls.mockImplementationOnce(async () => { throw new StudioApiError('network', 'Offline.'); });
    // A page shown by a memoised view (a still board): it calls urlFor again only when urlFor changes (new links), never
    // because time passed. The test itself never calls urlFor before the end (that would count as showing it again).
    let shownWith: unknown = null;
    const hook = renderHook(() => {
      const s = useStudio('proj_1');
      if (s.doc && shownWith !== s.urlFor) {
        shownWith = s.urlFor;
        s.urlFor(PAGE);
      }
      return s;
    });
    await loaded(hook.result);
    await act(async () => { await vi.advanceTimersByTimeAsync(190_000); });
    act(() => void window.dispatchEvent(new Event('pointerdown')));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1); // failed
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    act(() => void window.dispatchEvent(new Event('keydown')));
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(2);
    // And a failure caught on a return: the next return asks again.
    api.signStudioUrls.mockImplementationOnce(async () => { throw new StudioApiError('network', 'Offline.'); }).mockImplementation(sign);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200_000);
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(4);
    expect(hook.result.current.urlFor(PAGE)).toBe(issued[PAGE]);
    hook.unmount();
  });

  it('early renewals that keep failing (a tunnel, a deploy) never give up on a link that still works: the return signs it', async () => {
    api.loadStudioProject.mockImplementationOnce(async () => ({ doc: idleDoc(), urls: { [PAGE]: signed(PAGE) } }));
    const fail = async () => { throw new StudioApiError('network', 'Offline.'); };
    api.signStudioUrls.mockImplementationOnce(fail).mockImplementationOnce(fail).mockImplementationOnce(fail);
    let shownWith: unknown = null;
    const hook = renderHook(() => {
      const s = useStudio('proj_1');
      if (s.doc && shownWith !== s.urlFor) {
        shownWith = s.urlFor;
        s.urlFor(PAGE);
      }
      return s;
    });
    await loaded(hook.result);
    const press = async (after: number, type = 'keydown') => {
      await act(async () => { await vi.advanceTimersByTimeAsync(after); });
      act(() => void window.dispatchEvent(new Event(type)));
      await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    };
    await press(190_000, 'pointerdown');
    await press(15_000);
    await press(30_000);
    // Three early asks failed (as many as the studio's give-up count), with a minute of the link left.
    expect(api.signStudioUrls).toHaveBeenCalledTimes(3);
    expect(hook.result.current.isUnsignable(PAGE)).toBe(false); // no "Preview unavailable" over working art
    expect(hook.result.current.urlFor(PAGE)).toMatch(/^https:\/\/placeholder\.supabase\.co\//);
    // Back from the tunnel: the return asks again, and it lands.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(4);
    expect(hook.result.current.urlFor(PAGE)).toBe(issued[PAGE]);
    expect(hook.result.current.isUnsignable(PAGE)).toBe(false);
    hook.unmount();
  });

  it('renews only what is still on screen: a path whose view is gone is renewed at most once more', async () => {
    api.loadStudioProject.mockImplementationOnce(async () => ({ doc: idleDoc(), urls: { [PAGE]: signed(PAGE), [CAST]: signed(CAST) } }));
    let showCast = true;
    const hook = renderHook(() => {
      const s = useStudio('proj_1');
      s.urlFor(PAGE);
      if (showCast) s.urlFor(CAST);
      return s;
    });
    await loaded(hook.result);
    showCast = false; // the Cast tab closes; its sheet leaves the screen
    await act(async () => {
      await vi.advanceTimersByTimeAsync(290_000);
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1);
    expect([...api.signStudioUrls.mock.calls[0][1]].sort()).toEqual([CAST, PAGE].sort());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(290_000);
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(api.signStudioUrls).toHaveBeenCalledTimes(2);
    expect(api.signStudioUrls.mock.calls[1][1]).toEqual([PAGE]);
    hook.unmount();
  });
});

describe('work running elsewhere arrives by one attach stream (no polling)', () => {
  it('nothing running: no attach', async () => {
    api.loadStudioProject.mockImplementation(async () => ({ doc: idleDoc(), urls: {}, live: { turn: false, jobs: 0 } }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    await idleMinutes(1);
    expect(api.streamStudio).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('a turn from another device streams in (steps, reply, ops) and the studio shows it as working until it settles', async () => {
    const doc = idleDoc();
    api.loadStudioProject.mockImplementation(async () => ({ doc, urls: {}, live: { turn: true, jobs: 0 } }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    expect(attaches()).toHaveLength(1);
    const s = attaches()[0];
    expect(hook.result.current.busy).toBe(true);
    act(() => {
      s.emit({ type: 'hello', rev: doc.rev, turnId: 'attach_1' });
      s.emit({ type: 'activity', id: 'plan', label: 'Planning the pages', phase: 'start' });
      s.emit({ type: 'delta', msgId: 'a1', text: 'Here is ' });
      s.emit({ type: 'delta', msgId: 'a1', text: 'the plan.' });
    });
    expect(hook.result.current.activity.map((a) => a.id)).toEqual(['plan']);
    expect(hook.result.current.drafts.a1).toBe('Here is the plan.');
    act(() => {
      s.emit({ type: 'ops', rev: doc.rev + 1, ops: [{ op: 'message', msg: { id: 'a1', role: 'assistant', text: 'Here is the plan.', at: 2 } }], origin: 'director' });
      s.emit({ type: 'done', rev: doc.rev + 1, spentUsd: 0 });
    });
    await act(async () => s.resolve());
    expect(hook.result.current.busy).toBe(false);
    expect(hook.result.current.doc?.conversation.at(-1)).toMatchObject({ id: 'a1', text: 'Here is the plan.' });
    hook.unmount();
  });

  it('a reload mid-reply shows the reply from its first word (the attach hello carries it), then its next words', async () => {
    const doc = idleDoc();
    api.loadStudioProject.mockImplementation(async () => ({ doc, urls: {}, live: { turn: true, jobs: 0 } }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    const s = attaches()[0];
    expect(hook.result.current.attachOnly).toBe(true); // busy only with work heard from elsewhere
    act(() => {
      s.emit({ type: 'hello', rev: doc.rev, turnId: 'attach_1', drafts: { a1: 'Here is the plan: ' } });
      s.emit({ type: 'delta', msgId: 'a1', text: 'six pages.' });
    });
    expect(hook.result.current.drafts.a1).toBe('Here is the plan: six pages.');
    act(() => void hook.result.current.send('Make it seven'));
    expect(hook.result.current.attachOnly).toBe(false); // this tab's own stream now
    hook.unmount();
  });

  it('a tab with its own stream does not attach (its stream already hears everything)', async () => {
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    act(() => void hook.result.current.send('Plan a rooftop chase'));
    expect(streams).toHaveLength(1);
    api.loadStudioProject.mockImplementation(async () => ({ doc: idleDoc(), urls: {}, live: { turn: true, jobs: 2 } }));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(api.loadStudioProject).toHaveBeenCalledTimes(2);
    expect(attaches()).toHaveLength(0);
    hook.unmount();
  });

  it('leaving the comic hands the attach over; coming back adopts it and opens no second one', async () => {
    const doc = idleDoc();
    api.loadStudioProject.mockImplementation(async () => ({ doc, urls: {}, live: { turn: false, jobs: 1 } }));
    const first = renderHook(() => useStudio('proj_1'));
    await loaded(first.result);
    expect(attaches()).toHaveLength(1);
    const s = attaches()[0];
    first.unmount();
    expect(s.signal?.aborted).toBe(false);
    const back = renderHook(() => useStudio('proj_1'));
    await loaded(back.result);
    expect(attaches()).toHaveLength(1);
    expect(back.result.current.busy).toBe(true);
    act(() => {
      s.emit({ type: 'ops', rev: doc.rev + 1, ops: [{ op: 'brief', patch: { title: 'Drawn while you were away' } }], origin: 'job' });
      s.emit({ type: 'done', rev: doc.rev + 1, spentUsd: 0 });
    });
    await act(async () => s.resolve());
    expect(back.result.current.doc?.brief.title).toBe('Drawn while you were away');
    expect(back.result.current.busy).toBe(false);
    back.unmount();
  });

  it('a dropped attach shows no error line; the studio holding it then (here one that adopted it) reads once and attaches again', async () => {
    api.loadStudioProject.mockImplementation(async () => ({ doc: idleDoc(), urls: {}, live: { turn: false, jobs: 1 } }));
    const first = renderHook(() => useStudio('proj_1'));
    await loaded(first.result);
    const s = attaches()[0];
    first.unmount();
    const back = renderHook(() => useStudio('proj_1'));
    await loaded(back.result);
    expect(attaches()).toHaveLength(1);
    const reads = api.loadStudioProject.mock.calls.length;
    await act(async () => s.reject(new StudioApiError('connection_lost', 'The connection dropped.')));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(back.result.current.error).toBeNull();
    expect(api.loadStudioProject).toHaveBeenCalledTimes(reads + 1);
    expect(attaches()).toHaveLength(2);
    back.unmount();
  });

  it('an attach that stopped on its backstop while work still runs reads the comic once and attaches again; one that ended on settle does not', async () => {
    const doc = idleDoc();
    api.loadStudioProject.mockImplementation(async () => ({ doc, urls: {}, live: { turn: false, jobs: 1 } }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    expect(attaches()).toHaveLength(1);
    const first = attaches()[0];
    act(() => first.emit({ type: 'done', rev: doc.rev, spentUsd: 0, live: { turn: false, jobs: 1 } }));
    await act(async () => first.resolve());
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(api.loadStudioProject).toHaveBeenCalledTimes(2);
    expect(attaches()).toHaveLength(2);
    const second = attaches()[1];
    api.loadStudioProject.mockImplementation(async () => ({ doc, urls: {}, live: { turn: false, jobs: 0 } }));
    act(() => second.emit({ type: 'done', rev: doc.rev, spentUsd: 0 }));
    await act(async () => second.resolve());
    await idleMinutes(30);
    expect(api.loadStudioProject).toHaveBeenCalledTimes(2);
    expect(attaches()).toHaveLength(2);
    hook.unmount();
  });

  it('a dropped attach whose resync meets a waking backend tries again quietly (RES-1): no error line, then it reattaches', async () => {
    api.loadStudioProject.mockImplementation(async () => ({ doc: idleDoc(), urls: {}, live: { turn: false, jobs: 1 } }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    const s = attaches()[0];
    api.loadStudioProject.mockImplementationOnce(async () => { throw new StudioApiError('network', 'You appear to be offline.'); });
    await act(async () => s.reject(new StudioApiError('connection_lost', 'The connection dropped.')));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(api.loadStudioProject).toHaveBeenCalledTimes(2);
    expect(hook.result.current.error).toBeNull();
    // One quiet try again after the first wait (a bounded backoff, not a clock): the comic, and the attach is back.
    await act(async () => { await vi.advanceTimersByTimeAsync(WAKE_DELAYS_MS[0]); });
    expect(api.loadStudioProject).toHaveBeenCalledTimes(3);
    expect(hook.result.current.error).toBeNull();
    expect(attaches()).toHaveLength(2);
    hook.unmount();
  });

  it('a resync whose backend stays down is tried a bounded number of times, then one calm line with Try again; never a loop', async () => {
    const doc = idleDoc();
    api.loadStudioProject.mockImplementation(async () => ({ doc, urls: {}, live: { turn: false, jobs: 1 } }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    const s = attaches()[0];
    // A server that is down answers after a moment (as over a network), so each failed read is its own render.
    api.loadStudioProject.mockImplementation(
      () => new Promise((_resolve, reject) => setTimeout(() => reject(new StudioApiError('server', 'The server is restarting.', { status: 503 })), 50))
    );
    act(() => s.emit({ type: 'hello', rev: doc.rev + 3, turnId: 'attach_1' })); // work landed between the read and the attach
    for (let i = 0; i < 120; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    // The first load, then one catch-up: its first try and one more per wait.
    expect(api.loadStudioProject).toHaveBeenCalledTimes(2 + WAKE_DELAYS_MS.length);
    expect(hook.result.current.error).toBe(SYNC_UNREACHABLE_COPY);
    expect(hook.result.current.errorCode).toBe('SYNC_READ');
    await idleMinutes(30); // and nothing retries on a clock
    expect(api.loadStudioProject).toHaveBeenCalledTimes(2 + WAKE_DELAYS_MS.length);
    // The person's return reads again.
    api.loadStudioProject.mockImplementation(async () => ({ doc: { ...doc, rev: doc.rev + 3 }, urls: {}, live: { turn: false, jobs: 0 } }));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(api.loadStudioProject).toHaveBeenCalledTimes(3 + WAKE_DELAYS_MS.length);
    expect(hook.result.current.error).toBeNull();
    hook.unmount();
  });

  it('a finished drawing whose error clear JSON dropped reads the whole comic (never `since` its own revision), and the warning goes', async () => {
    const base = idleDoc();
    const failedId = base.pages[1].id;
    const doc: ComicDoc = { ...base, pages: base.pages.map((p) => (p.id === failedId ? { ...p, render: { ...p.render, status: 'failed' as const, error: 'The drawing failed.' } } : p)) };
    api.loadStudioProject.mockImplementation(async () => ({ doc, urls: {}, live: { turn: false, jobs: 1 } }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    const s = attaches()[0];
    const ready = { status: 'ready' as const, asset: { path: `u/${U}/p/${P}/img/${failedId}.webp`, source: 'generated' as const, at: 2 } };
    // The server committed `error: undefined` with the redraw; JSON dropped the key, so the mirror keeps the old error.
    act(() => s.emit({ type: 'ops', rev: doc.rev + 1, ops: [{ op: 'render', target: { kind: 'page', id: failedId }, patch: ready }], origin: 'job' }));
    expect(hook.result.current.doc?.pages[1].render.error).toBe('The drawing failed.');
    const server: ComicDoc = { ...doc, rev: doc.rev + 1, pages: doc.pages.map((p) => (p.id === failedId ? { ...p, render: { ...p.render, ...ready, error: undefined } } : p)) };
    api.loadStudioProject.mockImplementation(async (_id: string, opts?: { since?: { rev: number } }) =>
      opts?.since && opts.since.rev === server.rev ? { doc: hook.result.current.doc!, urls: {}, unchanged: true, live: { turn: false, jobs: 0 } } : { doc: server, urls: {}, live: { turn: false, jobs: 0 } }
    );
    act(() => s.emit({ type: 'done', rev: doc.rev + 1, spentUsd: 0 }));
    await act(async () => s.resolve());
    await idleMinutes(2);
    const reads = api.loadStudioProject.mock.calls;
    expect(reads).toHaveLength(2);
    expect((reads[1][1] as { since?: unknown } | undefined)?.since).toBeUndefined();
    expect(hook.result.current.doc?.pages[1].render.status).toBe('ready');
    expect(hook.result.current.doc?.pages[1].render.error).toBeUndefined();
    hook.unmount();
  });

  it('an op this build does not know reads the whole comic too: an "unchanged" answer would keep the mirror behind', async () => {
    const doc = idleDoc();
    api.loadStudioProject.mockImplementation(async () => ({ doc, urls: {}, live: { turn: false, jobs: 1 } }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    const s = attaches()[0];
    const server: ComicDoc = { ...doc, rev: doc.rev + 1, brief: { ...doc.brief, title: 'Set by a newer server' } };
    api.loadStudioProject.mockImplementation(async (_id: string, opts?: { since?: { rev: number } }) =>
      opts?.since ? { doc: hook.result.current.doc!, urls: {}, unchanged: true } : { doc: server, urls: {} }
    );
    act(() => s.emit({ type: 'ops', rev: doc.rev + 1, ops: [{ op: 'from_the_future', value: 1 } as never], origin: 'job' }));
    await idleMinutes(2);
    // One whole read, then nothing more (a read that mends it ends the chase).
    const reads = api.loadStudioProject.mock.calls;
    expect(reads).toHaveLength(2);
    expect((reads[1][1] as { since?: unknown } | undefined)?.since).toBeUndefined();
    expect(hook.result.current.doc?.brief.title).toBe('Set by a newer server');
    hook.unmount();
  });

  it('a first read the page hid before it answered reads nothing while hidden, then goes again on the return', async () => {
    let visibility: DocumentVisibilityState = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    // A backend still waking: the read hangs until it is cancelled.
    api.loadStudioProject.mockImplementation(
      (_id: string, opts?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => opts?.signal?.addEventListener('abort', () => reject(new StudioApiError('aborted', 'Cancelled.'))))
    );
    const hook = renderHook(() => useStudio('proj_1'));
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(api.loadStudioProject).toHaveBeenCalledTimes(1);
    await act(async () => {
      visibility = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await idleMinutes(5);
    expect(api.loadStudioProject).toHaveBeenCalledTimes(1);
    expect(hook.result.current.loadError).toBeNull();
    api.loadStudioProject.mockImplementation(async () => ({ doc: idleDoc(), urls: {} }));
    await act(async () => {
      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);
    });
    await loaded(hook.result);
    expect(api.loadStudioProject).toHaveBeenCalledTimes(2);
    hook.unmount();
  });

  it('leaving the comic ends its catch-up: no quiet retries for a studio that is gone', async () => {
    api.loadStudioProject.mockImplementation(async () => ({ doc: idleDoc(), urls: {}, live: { turn: false, jobs: 1 } }));
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    const s = attaches()[0];
    api.loadStudioProject.mockImplementation(async () => {
      throw new StudioApiError('server', 'The server is restarting.', { status: 503 });
    });
    await act(async () => s.reject(new StudioApiError('connection_lost', 'The connection dropped.')));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    const reads = api.loadStudioProject.mock.calls.length;
    expect(reads).toBe(2); // the catch-up's first try, waiting to try again
    hook.unmount();
    await idleMinutes(2);
    expect(api.loadStudioProject).toHaveBeenCalledTimes(reads);
  });

  it(`a connection that keeps breaking is tried ${ATTACH_MAX_BREAKS} times, then waits for the person to come back`, async () => {
    api.loadStudioProject.mockImplementation(async () => ({ doc: idleDoc(), urls: {}, live: { turn: false, jobs: 1 } }));
    api.streamStudio.mockImplementation(async () => {
      streams.push({ req: { kind: 'attach' }, emit: () => undefined, resolve: () => undefined, reject: () => undefined });
      throw new StudioApiError('connection_lost', 'The connection dropped.');
    });
    const hook = renderHook(() => useStudio('proj_1'));
    await loaded(hook.result);
    await idleMinutes(30);
    expect(attaches()).toHaveLength(ATTACH_MAX_BREAKS);
    const reads = api.loadStudioProject.mock.calls.length;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(api.loadStudioProject.mock.calls.length).toBeGreaterThan(reads);
    expect(attaches().length).toBeGreaterThan(ATTACH_MAX_BREAKS);
    hook.unmount();
  });
});

describe('an attach ran nothing of its own', () => {
  it('its done leaves the last turn’s saving and spend as they were, so “Free, done by the editor” still shows', () => {
    let s: StudioState = studioReducer(initialStudioState(), { type: 'load_success', doc: idleDoc(), urls: {}, now: 1 });
    s = studioReducer(s, { type: 'stream_start', streamId: 'att', kind: 'action', actionType: 'attach', now: 1 });
    s = studioReducer(s, { type: 'stream_start', streamId: 'msg', kind: 'message', now: 1 });
    s = studioReducer(s, { type: 'stream_event', streamId: 'msg', event: { type: 'done', rev: s.base!.rev, spentUsd: 0, savedUsd: 0.02 }, now: 2 });
    s = studioReducer(s, { type: 'stream_end', streamId: 'msg', aborted: false, now: 2 });
    expect(s.lastSavedUsd).toBe(0.02);
    s = studioReducer(s, { type: 'stream_event', streamId: 'att', event: { type: 'done', rev: s.base!.rev, spentUsd: 0.4 }, now: 3 });
    s = studioReducer(s, { type: 'stream_end', streamId: 'att', aborted: false, now: 3 });
    expect(s.lastSavedUsd).toBe(0.02);
    expect(s.lastSpentUsd).toBe(0);
    expect(s.syncDue).toBe(false);
  });
});

describe('a reply heard by two streams is written once', () => {
  it('the first stream to bring a reply feeds it; another takes over only once that one has ended', () => {
    let s: StudioState = studioReducer(initialStudioState(), { type: 'load_success', doc: idleDoc(), urls: {}, now: 1 });
    s = studioReducer(s, { type: 'stream_start', streamId: 'msg', kind: 'message', now: 1 });
    s = studioReducer(s, { type: 'stream_start', streamId: 'att', kind: 'action', actionType: 'attach', now: 1 });
    for (const id of ['msg', 'att']) s = studioReducer(s, { type: 'stream_event', streamId: id, event: { type: 'delta', msgId: 'a1', text: 'Love ' }, now: 2 });
    for (const id of ['att', 'msg']) s = studioReducer(s, { type: 'stream_event', streamId: id, event: { type: 'delta', msgId: 'a1', text: 'it' }, now: 3 });
    expect(s.drafts.a1).toBe('Love it');
    s = studioReducer(s, { type: 'stream_end', streamId: 'msg', aborted: false, now: 4 });
    s = studioReducer(s, { type: 'stream_event', streamId: 'att', event: { type: 'delta', msgId: 'a1', text: '!' }, now: 5 });
    expect(s.drafts.a1).toBe('Love it!');
  });
});

describe('the board tab is kept when the person (or a task) chose one while the comic loaded', () => {
  it('a tab chosen before the doc arrives wins over the default', async () => {
    vi.useRealTimers();
    let release!: () => void;
    api.loadStudioProject.mockImplementation(() => new Promise((r) => (release = () => r({ doc: idleDoc(), urls: {} }))));
    const hook = renderHook(() => useStudio('proj_1'));
    act(() => hook.result.current.setTab('cast'));
    await act(async () => release());
    await waitFor(() => expect(hook.result.current.doc).not.toBeNull());
    expect(hook.result.current.tab).toBe('cast');
    hook.unmount();
  });
});
