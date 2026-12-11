// Coming back to the studio (RES-1, owner decision 25; docs/features/reliability.md): the reproduction of the owner's
// complaint, "the moment I switch tabs or close the app and come back it keeps doing resync and errors". A comic with a
// page drawing and a Director reply streaming goes hidden (visibilitychange, freeze, pagehide with the page kept), both
// streams are cut while it is hidden, the backend falls asleep and takes two reads to wake up, the private art runs out,
// and then the person comes back (resume, pageshow persisted, visible, focus, online all at once, as a waking phone sends
// them). The record lists every read, every stream and every error the person would see.
//
// Before RES-1 (base 69e7be24) the record was {"readsWhileHidden":1,"readsAfterReturn":1,"attaches":2,"errorsSeen":
// ["Connection lost — the studio stopped responding. Resyncing your comic…","Couldn't resync the comic. The studio server
// is starting up or briefly unavailable. Try again in a moment."],"reply":null,"page2":"rendering"}: a read fired while
// the phone was still locked (and opened a second attach that went nowhere), the one read on return hit the waking
// backend and gave up with an error, and the reply and the finished page never arrived. The assertions are the fix.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { StreamAttachRequest, StreamRequest, StudioEvent } from '../../../shared/comic/events';
import { makeSampleDoc } from '../conversation/testing/fixtures';

const api = vi.hoisted(() => ({
  loadStudioProject: vi.fn(),
  streamStudio: vi.fn(),
  signStudioUrls: vi.fn(),
  cancelStudio: vi.fn()
}));
vi.mock('../studioApi', async (importOriginal) => {
  const real = await importOriginal<typeof import('../studioApi')>();
  return { ...real, ...api };
});
vi.mock('../../../contexts/AuthContext', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../contexts/AuthContext')>();
  return { ...real, useAuth: () => ({ user: { id: 'acct_back' }, loading: false }) };
});

import { StudioApiError } from '../studioApi';
import { useStudio } from '../useStudio';
import { __resetResumeForTests } from '../../../services/resume';

interface FakeStream {
  req: StreamRequest | StreamAttachRequest;
  emit: (e: StudioEvent) => void;
  resolve: () => void;
  reject: (err: unknown) => void;
}
let streams: FakeStream[] = [];
let visibility: DocumentVisibilityState = 'visible';

const setVisibility = (v: DocumentVisibilityState) => {
  visibility = v;
  document.dispatchEvent(new Event('visibilitychange'));
};
const pageEvent = (type: string, persisted?: boolean) => {
  const e = new Event(type) as Event & { persisted?: boolean };
  if (persisted !== undefined) Object.defineProperty(e, 'persisted', { value: persisted });
  window.dispatchEvent(e);
};

/** The comic as it opens: page 2 drawing (a job), nothing else running. */
const openingDoc = (): ComicDoc => {
  const base = makeSampleDoc();
  return { ...base, pages: base.pages.map((p) => (p.id === 'pg_2' ? { ...p, render: { ...p.render, status: 'rendering' as const, updatedAt: 1 } } : p)) };
};

beforeEach(() => {
  __resetResumeForTests();
  streams = [];
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  api.loadStudioProject.mockReset();
  api.signStudioUrls.mockReset().mockResolvedValue({});
  api.cancelStudio.mockReset().mockResolvedValue(undefined);
  api.streamStudio.mockReset().mockImplementation(
    (_id: string, req: StreamRequest | StreamAttachRequest, onEvent: (e: StudioEvent) => void, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        streams.push({ req, emit: onEvent, resolve, reject });
        signal?.addEventListener('abort', () => reject(new StudioApiError('aborted', 'Cancelled.')));
      })
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('coming back after the phone slept mid-turn', () => {
  it('one quiet catch-up: no read while hidden, no error, the reply and the finished page in place, the attach back', async () => {
    const opening = openingDoc();
    // A read made before the server finished (none should be made while hidden) finds the turn and the page still running.
    api.loadStudioProject.mockResolvedValue({ doc: opening, urls: {}, live: { turn: true, jobs: 1 } });
    api.loadStudioProject.mockResolvedValueOnce({ doc: opening, urls: {}, live: { turn: false, jobs: 1 } });
    const hook = renderHook(() => useStudio('proj_1'));
    for (let i = 0; i < 20 && !hook.result.current.doc; i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(hook.result.current.doc?.rev).toBe(opening.rev);
    const attach = streams.find((s) => s.req.kind === 'attach')!;
    expect(attach).toBeTruthy();

    // The person sends a message; the server takes it and starts writing the reply.
    await act(async () => { await hook.result.current.send('Make page 2 rainier.'); });
    const message = streams.find((s) => s.req.kind === 'message')!;
    await act(async () => {
      message.emit({ type: 'hello', rev: opening.rev, turnId: 't1' });
      message.emit({ type: 'ops', rev: opening.rev + 1, ops: [{ op: 'message', msg: { id: 'u1', role: 'user', text: 'Make page 2 rainier.', at: 2 } }] });
      message.emit({ type: 'delta', msgId: 'a1', text: 'On it — ' });
    });
    expect(hook.result.current.pendingMessage).toBeNull();

    // The phone locks: hidden, frozen, the page kept for later.
    await act(async () => {
      setVisibility('hidden');
      pageEvent('freeze');
      pageEvent('pagehide', true);
    });
    // The OS cuts both connections while the app is in the background.
    await act(async () => {
      message.reject(new StudioApiError('connection_lost', 'Connection lost — the studio stopped responding. Resyncing your comic…', { retryable: true }));
      attach.reject(new StudioApiError('connection_lost', 'Connection lost — the studio stopped responding. Resyncing your comic…', { retryable: true }));
    });
    // Twenty minutes away: the backend falls asleep, the five-minute art runs out. The server finished the work meanwhile.
    await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000); });
    const readsWhileHidden = api.loadStudioProject.mock.calls.length - 1;
    const after: ComicDoc = {
      ...opening,
      rev: opening.rev + 3,
      conversation: [
        { id: 'u1', role: 'user', text: 'Make page 2 rainier.', at: 2 },
        { id: 'a1', role: 'assistant', text: 'On it — page 2 is redrawn with heavier rain.', at: 3 }
      ],
      pages: opening.pages.map((p) => (p.id === 'pg_2' ? { ...p, render: { status: 'ready' as const, history: [], asset: { path: 'u/x/p/pg_2.webp', source: 'generated' as const, at: 4 } } } : p))
    };
    // The sleeping backend answers 503 twice while it wakes, then the comic.
    api.loadStudioProject
      .mockRejectedValueOnce(new StudioApiError('server', 'The studio server is starting up or briefly unavailable. Try again in a moment.', { status: 503, retryable: true }))
      .mockRejectedValueOnce(new StudioApiError('server', 'The studio server is starting up or briefly unavailable. Try again in a moment.', { status: 503, retryable: true }))
      .mockResolvedValue({ doc: after, urls: { 'u/x/p/pg_2.webp': 'https://cdn.test/pg_2' }, live: { turn: false, jobs: 0 } });

    const errorsSeen = new Set<string>();
    const note = () => {
      const s = hook.result.current;
      if (s.error) errorsSeen.add(s.error);
      if (s.pendingMessage?.status === 'failed') errorsSeen.add(`bubble: ${s.pendingMessage.error}`);
    };
    note();
    // Back: everything a waking phone sends, at once.
    await act(async () => {
      pageEvent('resume');
      pageEvent('pageshow', true);
      setVisibility('visible');
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    note();
    for (let i = 0; i < 60; i += 1) {
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      note();
    }
    const s = hook.result.current;
    const record = {
      readsWhileHidden,
      readsAfterReturn: api.loadStudioProject.mock.calls.length - 1 - readsWhileHidden,
      attaches: streams.filter((x) => x.req.kind === 'attach').length,
      errorsSeen: [...errorsSeen],
      reply: s.doc?.conversation.find((m) => m.id === 'a1')?.text ?? null,
      page2: s.doc?.pages.find((p) => p.id === 'pg_2')?.render.status
    };
    console.info('[coming back]', JSON.stringify(record));

    expect(record.readsWhileHidden).toBe(0);
    // One catch-up: the two 503s while the backend woke were retried quietly, then the comic (3 reads, one catch-up).
    expect(record.readsAfterReturn).toBe(3);
    expect(record.errorsSeen).toEqual([]);
    expect(record.reply).toBe('On it — page 2 is redrawn with heavier rain.');
    expect(record.page2).toBe('ready');
    // Nothing runs any more, so no second attach.
    expect(record.attaches).toBe(1);
    expect(s.resumeLine?.away?.text).toMatch(/^While you were away: page 2 finished/);
    hook.unmount();
  });
});

describe('coming back: the rest of the contract', () => {
  const settle = async (result: { current: ReturnType<typeof useStudio> }) => {
    for (let i = 0; i < 20 && (!result.current.doc || result.current.refreshing); i += 1) await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  };

  it('a comic opened again shows what this tab last saw at once (no skeleton), and the read replaces it', async () => {
    const doc = makeSampleDoc();
    api.loadStudioProject.mockResolvedValue({ doc, urls: {} });
    const first = renderHook(() => useStudio('proj_1'));
    await settle(first.result);
    first.unmount();
    let answer!: (v: unknown) => void;
    api.loadStudioProject.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const back = renderHook(() => useStudio('proj_1'));
    expect(back.result.current.doc?.id).toBe('proj_1'); // the same render: no skeleton
    expect(back.result.current.loading).toBe(false);
    expect(back.result.current.refreshing).toBe(true);
    await act(async () => answer({ doc: { ...doc, rev: doc.rev + 1, brief: { ...doc.brief, title: 'Newer' } }, urls: {} }));
    expect(back.result.current.doc?.brief.title).toBe('Newer');
    expect(back.result.current.refreshing).toBe(false);
    back.unmount();
  });

  it('back while offline: no request, "Offline — showing what you had"; the network coming back catches up', async () => {
    api.loadStudioProject.mockResolvedValue({ doc: makeSampleDoc(), urls: {} });
    const hook = renderHook(() => useStudio('proj_1'));
    await settle(hook.result);
    const reads = api.loadStudioProject.mock.calls.length;
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await act(async () => {
      setVisibility('hidden');
      setVisibility('visible');
    });
    expect(api.loadStudioProject).toHaveBeenCalledTimes(reads);
    expect(hook.result.current.resumeLine?.state).toBe('offline');
    expect(hook.result.current.error).toBeNull();
    online.mockReturnValue(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(api.loadStudioProject).toHaveBeenCalledTimes(reads + 1);
    expect(hook.result.current.resumeLine?.state).toBeNull();
    hook.unmount();
  });

  it('a catch-up that waits on a waking backend says "Reconnecting…" only after the grace, then nothing', async () => {
    const doc = makeSampleDoc();
    api.loadStudioProject.mockResolvedValue({ doc, urls: {} });
    const hook = renderHook(() => useStudio('proj_1'));
    await settle(hook.result);
    api.loadStudioProject.mockRejectedValueOnce(new StudioApiError('server', 'Starting up.', { status: 503 }));
    api.loadStudioProject.mockRejectedValueOnce(new StudioApiError('server', 'Starting up.', { status: 503 }));
    await act(async () => {
      setVisibility('hidden');
      setVisibility('visible');
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(hook.result.current.resumeLine?.state).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(hook.result.current.resumeLine?.state).toBe('reconnecting');
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(hook.result.current.resumeLine?.state).toBeNull();
    expect(hook.result.current.error).toBeNull();
    hook.unmount();
  });

  it('two tabs of one comic stay in step with no network: a batch one tab hears reaches the other (one read on a gap)', async () => {
    // A BroadcastChannel both "tabs" (two studios in one page) share, as the browser's would.
    const channels = new Map<string, Set<{ onmessage: ((e: { data: unknown }) => void) | null }>>();
    class FakeChannel {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      constructor(private name: string) {
        channels.set(name, (channels.get(name) ?? new Set()).add(this));
      }
      postMessage(data: unknown) {
        for (const c of channels.get(this.name) ?? []) if (c !== this) c.onmessage?.({ data: structuredClone(data) });
      }
      close() {
        channels.get(this.name)?.delete(this);
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    const doc = makeSampleDoc();
    api.loadStudioProject.mockResolvedValue({ doc, urls: {} });
    const a = renderHook(() => useStudio('proj_1'));
    const b = renderHook(() => useStudio('proj_1'));
    await settle(a.result);
    await settle(b.result);
    const reads = api.loadStudioProject.mock.calls.length;
    // Tab A runs an action; its stream brings a batch from the server.
    act(() => void a.result.current.act({ type: 'render_cover' }));
    const s = streams[streams.length - 1];
    act(() => s.emit({ type: 'ops', rev: doc.rev + 1, ops: [{ op: 'brief', patch: { title: 'Seen in both tabs' } }], origin: 'director' }));
    expect(a.result.current.doc?.brief.title).toBe('Seen in both tabs');
    expect(b.result.current.doc?.brief.title).toBe('Seen in both tabs');
    expect(api.loadStudioProject).toHaveBeenCalledTimes(reads);
    // A batch tab B missed one before (a gap): one read, not a loop.
    api.loadStudioProject.mockResolvedValue({ doc: { ...doc, rev: doc.rev + 3, brief: { ...doc.brief, title: 'Caught up' } }, urls: {} });
    act(() => s.emit({ type: 'ops', rev: doc.rev + 3, ops: [{ op: 'note_add', text: 'after a gap' }] }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(b.result.current.doc?.brief.title).toBe('Caught up');
    // One read per tab that saw the gap (B at once, A once its stream's grace passed), never a loop.
    await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60_000); });
    expect(api.loadStudioProject.mock.calls.length - reads).toBe(2);
    a.unmount();
    b.unmount();
    vi.unstubAllGlobals();
  });

  it('Try again on a reply that stopped part-way sends the message with resume', async () => {
    api.loadStudioProject.mockResolvedValue({ doc: makeSampleDoc(), urls: {} });
    const hook = renderHook(() => useStudio('proj_1'));
    await settle(hook.result);
    await act(async () => { await hook.result.current.runNextStep({ label: 'Try again', say: 'Draw the last two pages', resume: true }); });
    const sent = streams[streams.length - 1].req;
    expect(sent).toMatchObject({ kind: 'message', text: 'Draw the last two pages', resume: true });
    await act(async () => { await hook.result.current.runNextStep({ label: 'Make it rainy', say: 'Make it rainy' }); });
    hook.unmount();
  });
});
