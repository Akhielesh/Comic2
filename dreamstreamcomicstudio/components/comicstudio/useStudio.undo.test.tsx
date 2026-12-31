// useStudio (P1-CLIENTSTATE): undo/redo end to end against a fake server that applies patches and
// echoes them like the real one. Acceptance: undoing a director lettering change restores the exact
// previous doc. Also: coalescing, typed "undo" interception, rejected saves, project switch,
// optimistic render_use, caps-based BYOK, variant URLs, reader/share requests, publication refresh.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { OpsUndo, StreamRequest, StudioEvent } from '../../shared/comic/events';
import { PAID_TAKE_UNDO_NOTE } from '../../shared/comic/undo';
import { applyOps, type DocOp } from '../../shared/comic/ops';
import { emptyRender, normalizeDoc, type ComicDoc, type Page } from '../../shared/comic/doc';
import { reflowBook, reflowOps } from '../../shared/comic/reshape';
import { DEFAULT_CAPS, resolveStudioCaps } from '../../shared/comic/capabilities';
import { makeSampleDoc } from './board/__fixtures__/sampleDoc';
import { comparable, mulberry32, randomLetteringOp } from './useUndo.testkit';
import { __resetFeel, TICK_MS } from './mobile/feedback';
import { REFUSE, SETTLE } from '../chat/studioDesign';

const api = vi.hoisted(() => ({
  loadStudioProject: vi.fn(),
  streamStudio: vi.fn(),
  signStudioUrls: vi.fn(),
  cancelStudio: vi.fn(),
  uploadStudioRef: vi.fn(),
  getPublication: vi.fn()
}));

vi.mock('./studioApi', async (importOriginal) => {
  const real = await importOriginal<typeof import('./studioApi')>();
  return { ...real, ...api };
});

import { useStudio } from './useStudio';

// ── Fake server ──────────────────────────────────────────────────────────────

let server: ComicDoc;
let requests: StreamRequest[];
/** Director batches the next message turn commits ({ops, label}); a job batch may carry its own Undo (VIS-2). */
let directorQueue: { ops: DocOp[]; label?: string; origin?: 'director' | 'job'; undo?: OpsUndo }[];
/** The next patch request is refused in-stream with this code. */
let rejectNextPatch: { code: string; message: string } | null;

const T = 1_760_000_200_000;
const patchRequests = () => requests.filter((r) => r.kind === 'action' && r.action.type === 'patch') as Extract<StreamRequest, { kind: 'action' }>[];
const messageRequests = () => requests.filter((r) => r.kind === 'message');
/** Content only: revision and conversation/spend history are not part of an undo. */
const content = (doc: ComicDoc | null | undefined) => comparable({ ...(doc as ComicDoc), rev: 0, conversation: [], spend: { totalUsd: 0, byKind: {}, entries: [] } });

const commit = (ops: DocOp[]) => {
  server = { ...applyOps(server, ops, T), rev: server.rev + 1 };
  return server.rev;
};

const setup = async (opts: { doc?: ComicDoc; caps?: ReturnType<typeof resolveStudioCaps> | null; urls?: Record<string, string> } = {}) => {
  server = opts.doc ?? normalizeDoc(makeSampleDoc());
  api.loadStudioProject.mockImplementation(async () => ({ doc: server, urls: opts.urls ?? {}, ...(opts.caps ? { caps: opts.caps } : {}) }));
  const hook = renderHook(({ id }) => useStudio(id), { initialProps: { id: 'proj_1' } });
  await waitFor(() => expect(hook.result.current.doc).not.toBeNull());
  return hook;
};

/** Wait until every queued save reached the fake server (saves are debounced by 150 ms). */
const settle = async (result: { current: ReturnType<typeof useStudio> }) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 220));
  });
  await waitFor(() => expect(result.current.doc?.rev).toBe(server.rev));
};

beforeEach(() => {
  requests = [];
  directorQueue = [];
  rejectNextPatch = null;
  window.localStorage.clear();
  api.loadStudioProject.mockReset();
  api.signStudioUrls.mockReset().mockResolvedValue({});
  api.cancelStudio.mockReset().mockResolvedValue(undefined);
  api.uploadStudioRef.mockReset();
  api.getPublication.mockReset();
  api.streamStudio.mockReset().mockImplementation(async (_id: string, req: StreamRequest, onEvent: (e: StudioEvent) => void) => {
    requests.push(req);
    if (req.kind === 'action' && req.action.type === 'patch') {
      if (rejectNextPatch) {
        const { code, message } = rejectNextPatch;
        rejectNextPatch = null;
        onEvent({ type: 'error', message, code });
        return;
      }
      const ops = req.action.ops;
      onEvent({ type: 'ops', rev: commit(ops), ops, origin: 'user' });
    } else if (req.kind === 'message') {
      for (const b of directorQueue.splice(0)) onEvent({ type: 'ops', rev: commit(b.ops), ops: b.ops, origin: b.origin ?? 'director', ...(b.label ? { label: b.label } : {}), ...(b.undo ? { undo: b.undo } : {}) });
    }
    onEvent({ type: 'done', rev: server.rev, spentUsd: 0 });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── Acceptance ───────────────────────────────────────────────────────────────

describe('director edits are undoable', () => {
  it('ACCEPTANCE: undo of a director lettering change restores the exact previous doc (random batches)', async () => {
    const { result } = await setup();
    const r = mulberry32(42);
    for (let i = 0; i < 12; i += 1) {
      const before = result.current.doc!;
      const ops = Array.from({ length: 2 + Math.floor(r() * 3) }, () => randomLetteringOp(before, r));
      directorQueue.push({ ops, label: `Restyle the balloons (${i})` });
      await act(async () => {
        await result.current.send('make the lettering pop');
      });
      await waitFor(() => expect(result.current.canUndo).toBe(true));
      expect(result.current.undoLabel).toBe(`restyle the balloons (${i})`);
      expect(content(result.current.doc)).toEqual(content(applyOps(before, ops, T)));

      act(() => result.current.undo());
      // Instant (optimistic) …
      expect(content(result.current.doc)).toEqual(content(before));
      await settle(result);
      // … and saved: the server's doc is the exact previous doc too.
      expect(content(server)).toEqual(content(before));
      expect(content(result.current.doc)).toEqual(content(before));
      expect(result.current.canRedo).toBe(true);
    }
    // The director was asked 12 times; undo never called it.
    expect(messageRequests()).toHaveLength(12);
  });

  it('one "undo" undoes the whole director reply, however many batches it committed', async () => {
    const { result } = await setup();
    const before = result.current.doc!;
    directorQueue.push(
      { ops: [{ op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l3'], patch: { shape: 'burst' } }], label: 'Restyle a balloon' },
      { ops: [{ op: 'letter_style', patch: { presetId: 'manga' } }], label: 'Switch to manga lettering' },
      { ops: [{ op: 'balloon', pageId: 'pg_5', lineId: 'pg_5_l1', patch: { x: 0.5 } }] }
    );
    await act(async () => {
      await result.current.send('make it feel like a manga');
    });
    await waitFor(() => expect(result.current.undoLabel).toBe('restyle a balloon, switch to manga lettering, move a balloon'));
    await act(async () => {
      await result.current.send('undo');
    });
    expect(content(result.current.doc)).toEqual(content(before));
    await settle(result);
    expect(content(server)).toEqual(content(before));
    expect(result.current.canUndo).toBe(false);
  });

  it('redo re-applies a director change; a director batch without editable ops is not undoable', async () => {
    const { result } = await setup();
    const before = result.current.doc!;
    const ops: DocOp[] = [{ op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l3'], patch: { fill: '#e63946', shape: 'jagged' } }];
    directorQueue.push({ ops, label: 'Red shouts' });
    await act(async () => {
      await result.current.send('make the shouting bubbles red');
    });
    await waitFor(() => expect(result.current.canUndo).toBe(true));
    act(() => result.current.undo());
    await settle(result);
    act(() => result.current.redo());
    expect(content(result.current.doc)).toEqual(content(applyOps(before, ops, T)));
    await settle(result);
    expect(content(server)).toEqual(content(applyOps(before, ops, T)));

    directorQueue.push({ ops: [{ op: 'memory', text: 'likes red' }] });
    await act(async () => {
      await result.current.send('remember that I like red');
    });
    expect(result.current.undoLabel).toBe('red shouts'); // unchanged
  });
});

// ── User edits ───────────────────────────────────────────────────────────────

describe('user edits', () => {
  it('a patch is undoable by default; undo/redo re-patch the inverse/forward ops', async () => {
    const { result } = await setup();
    const before = result.current.doc!;
    await act(async () => {
      await result.current.patch([{ op: 'line', pageId: 'pg_1', panelId: 'pg_1_p3', id: 'pg_1_l4', patch: { text: 'Talk. Now.' } }], { label: 'Edit dialogue' });
    });
    expect(result.current.canUndo).toBe(true);
    expect(result.current.undoLabel).toBe('edit dialogue');
    act(() => result.current.undo());
    expect(content(result.current.doc)).toEqual(content(before));
    await settle(result);
    expect(content(server)).toEqual(content(before));
    expect(result.current.canUndo).toBe(false);
    expect(result.current.redoLabel).toBe('edit dialogue');
    act(() => result.current.redo());
    await settle(result);
    expect(server.pages[0].panels[2].lines[1].text).toBe('Talk. Now.');
    // undo:false edits are never recorded (the timeline's own toast does that).
    await act(async () => {
      await result.current.patch([{ op: 'plan_status', status: 'approved' }], { undo: false });
    });
    expect(result.current.undoLabel).toBe('edit dialogue');
  });

  it('a drag coalesces into one undo entry that restores where it started', async () => {
    const { result } = await setup();
    const before = result.current.doc!;
    act(() => {
      for (let i = 1; i <= 6; i += 1) {
        void result.current.patch([{ op: 'balloon', pageId: 'pg_1', lineId: 'pg_1_l2', patch: { x: 0.1 * i, y: 0.05 * i } }], {
          label: 'Move balloon',
          coalesce: 'balloon:pg_1:pg_1_l2'
        });
      }
    });
    await settle(result);
    act(() => result.current.undo());
    expect(content(result.current.doc)).toEqual(content(before));
    await settle(result);
    expect(result.current.canUndo).toBe(false);
    // The undo went out as ONE small patch (compacted), not six.
    expect(patchRequests().at(-1)!.action).toEqual({ type: 'patch', ops: [{ op: 'balloons', pageId: 'pg_1', balloons: before.pages[0].balloons }] });
  });

  it('a typed "undo" is intercepted locally and never sent to the director', async () => {
    const { result } = await setup();
    const before = result.current.doc!;
    await act(async () => {
      await result.current.send('Undo');
    });
    expect(result.current.notice).toMatchObject({ kind: 'info' });
    await act(async () => {
      await result.current.patch([{ op: 'page', id: 'pg_2', patch: { summary: 'A quieter beat' } }], { label: 'Edit page' });
    });
    await act(async () => {
      await result.current.send('  undo that. ');
    });
    expect(messageRequests()).toHaveLength(0);
    expect(content(result.current.doc)).toEqual(content(before));
    expect(result.current.notice).toMatchObject({ kind: 'undo', text: 'Undid: edit page.', action: 'redo' });
    act(() => result.current.clearNotice?.());
    expect(result.current.notice).toBeNull();
    // Anything longer is a real request for the director.
    await act(async () => {
      await result.current.send('undo the last page and make it funnier');
    });
    expect(messageRequests()).toHaveLength(1);
  });

  it('"go back" undoes what this tab did; after a reload the chat takes back the Director’s work that is still in place', async () => {
    const { result } = await setup();
    const before = result.current.doc!;
    await act(async () => {
      await result.current.patch([{ op: 'page', id: 'pg_2', patch: { summary: 'A quieter beat' } }], { label: 'Edit page' });
    });
    await act(async () => {
      await result.current.send('Go back.');
    });
    expect(messageRequests()).toHaveLength(0);
    expect(content(result.current.doc)).toEqual(content(before));

    // Opened again: this tab has nothing to undo, and the last reply's receipt still holds its change.
    const base = normalizeDoc(makeSampleDoc());
    const check: DocOp[] = [{ op: 'page', id: 'pg_2', patch: { summary: 'Theirs' } }];
    const undo: DocOp[] = [{ op: 'page', id: 'pg_2', patch: { summary: base.pages.find((p) => p.id === 'pg_2')!.summary } }];
    const changed = applyOps(base, check);
    const receipt = { items: [{ id: 'pg_2', kind: 'page', target: 'Page 2', label: 'Changed the story.', undoable: true, undo, check }] };
    const reopened = await setup({ doc: { ...changed, conversation: [...changed.conversation, { id: 'm_receipt', role: 'assistant', text: 'Done.', at: T, receipt } as unknown as ComicDoc['conversation'][number]] } });
    await act(async () => {
      await reopened.result.current.send('undo that');
    });
    expect(messageRequests()).toHaveLength(1);
  });

  it('"take that back" is about the newest change: a drawing or a rewrite made since is never passed over for an older change', async () => {
    const { result } = await setup();
    // A reply that changed page 2, with its Undo on the receipt.
    const was = result.current.doc!.pages.find((p) => p.id === 'pg_2')!.summary;
    const check: DocOp[] = [{ op: 'page', id: 'pg_2', patch: { summary: 'Rain on the roof' } }];
    const say = (id: string, role: 'user' | 'assistant', extra: object = {}): DocOp => ({ op: 'message', msg: { id, role, text: 'Done.', at: T, ...extra } }) as unknown as DocOp;
    const receipt = (item: object) => ({ receipt: { items: [{ id: 'x', kind: 'page', target: 'Page 2', label: 'Changed the story', undoable: false, ...item }] } });
    directorQueue.push(
      { ops: [say('m_ask1', 'user')], origin: 'job' },
      { ops: check, label: 'Edit page' },
      { ops: [say('m_1', 'assistant', receipt({ undoable: true, undo: [{ op: 'page', id: 'pg_2', patch: { summary: was } }], check }))], origin: 'job' }
    );
    await act(async () => void (await result.current.send('make page 2 rain')));
    await waitFor(() => expect(result.current.canUndo).toBe(true));
    // Right after it, the change is this tab's to undo at once.
    await act(async () => void (await result.current.send('take that back')));
    expect(messageRequests()).toHaveLength(1);
    expect(result.current.doc!.pages.find((p) => p.id === 'pg_2')!.summary).toBe(was);
    act(() => result.current.redo());
    await settle(result);

    // Then page 5 is drawn again: it adds nothing to this tab's stack, and it is the newest change.
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
    const prev = 'u/x/p/pages/five-old.webp';
    directorQueue.push(
      { ops: [say('m_ask2', 'user')], origin: 'job' },
      { ops: [{ op: 'render', target: { kind: 'page', id: 'pg_5' }, patch: { status: 'ready', asset: { path: 'u/x/p/pages/five-new.webp', source: 'generated', at: T }, origin: 'render' } } as unknown as DocOp], origin: 'job' },
      { ops: [say('m_2', 'assistant', receipt({ id: 'draw:pg_5', kind: 'drawing', target: 'Drawing', label: 'New version of page 5', draw: { targets: [{ kind: 'page', id: 'pg_5' }], prev } }))], origin: 'job' }
    );
    await act(async () => void (await result.current.send('draw page 5 again')));
    await waitFor(() => expect(result.current.doc!.conversation.at(-1)?.id).toBe('m_2'));
    for (const words of ['take that back', 'undo that']) {
      const asked = messageRequests().length;
      await act(async () => void (await result.current.send(words)));
      // The chat answers for it; the older change stays.
      expect(messageRequests()).toHaveLength(asked + 1);
      expect(result.current.doc!.pages.find((p) => p.id === 'pg_2')!.summary).toBe('Rain on the roof');
    }
    // An edit made after the drawing is the newest again.
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
    await act(async () => void (await result.current.patch([{ op: 'page', id: 'pg_3', patch: { summary: 'Mine' } }], { label: 'Edit page' })));
    const asked = messageRequests().length;
    await act(async () => void (await result.current.send('take that back')));
    expect(messageRequests()).toHaveLength(asked);
    expect(result.current.doc!.pages.find((p) => p.id === 'pg_3')!.summary).not.toBe('Mine');
    expect(result.current.doc!.pages.find((p) => p.id === 'pg_2')!.summary).toBe('Rain on the roof');
  });

  it('a rejected save drops its undo entry and shows calm copy; a failed undo goes back on the stack', async () => {
    const { result } = await setup();
    rejectNextPatch = { code: 'CONTENT_POLICY', message: 'TypeError: blocked' };
    await act(async () => {
      await result.current.patch([{ op: 'line', pageId: 'pg_1', panelId: 'pg_1_p3', id: 'pg_1_l4', patch: { text: 'something rude' } }]);
    });
    await waitFor(() => expect(result.current.error).toMatch(/Couldn't save your change/));
    expect(result.current.error).not.toMatch(/TypeError/);
    expect(result.current.errorCode).toBe('CONTENT_POLICY');
    expect(result.current.canUndo).toBe(false);

    await act(async () => {
      await result.current.patch([{ op: 'page', id: 'pg_2', patch: { summary: 'Beat' } }], { label: 'Edit page' });
    });
    rejectNextPatch = { code: 'CONFLICT', message: "That's busy right now — try again once the current drawing finishes." };
    await act(async () => {
      result.current.undo();
    });
    await waitFor(() => expect(result.current.canUndo).toBe(true));
    expect(result.current.canRedo).toBe(false);
    expect(result.current.undoLabel).toBe('edit page');
  });

  it('a project switch clears the stack', async () => {
    const hook = await setup();
    await act(async () => {
      await hook.result.current.patch([{ op: 'plan_status', status: 'approved' }]);
    });
    expect(hook.result.current.canUndo).toBe(true);
    hook.rerender({ id: 'proj_2' });
    expect(hook.result.current.canUndo).toBe(false);
    expect(hook.result.current.canRedo).toBe(false);
  });

  it('restore_render is an instant, undoable render_use patch', async () => {
    const { result } = await setup();
    await act(async () => {
      await result.current.act({ type: 'restore_render', target: { kind: 'page', id: 'pg_1' }, path: 'u/proj/pages/p1.png.old' });
    });
    const sent = patchRequests().at(-1)!.action;
    expect(sent).toMatchObject({ type: 'patch', ops: [{ op: 'render_use', target: { kind: 'page', id: 'pg_1' }, path: 'u/proj/pages/p1.png.old' }] });
    expect(result.current.doc!.pages[0].render.asset?.path).toBe('u/proj/pages/p1.png.old');
    expect(result.current.undoLabel).toBe('switch versions');
    act(() => result.current.undo());
    expect(result.current.doc!.pages[0].render.asset?.path).toBe('u/proj/pages/p1.png');
    await settle(result);
  });

  it('an undo waiting on an image that is still drawing is kept (never skipped to an older edit)', async () => {
    const { result } = await setup();
    await act(async () => {
      await result.current.patch([{ op: 'page', id: 'pg_2', patch: { summary: 'Older edit' } }], { label: 'Edit page' });
    });
    await act(async () => {
      await result.current.act({ type: 'restore_render', target: { kind: 'page', id: 'pg_1' }, path: 'u/proj/pages/p1.png.old' });
    });
    await settle(result);
    // A redraw of page 1 starts (server-only render op): the version switch can't be undone right now.
    directorQueue.push({ ops: [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'rendering' } }] });
    await act(async () => {
      await result.current.send('redraw page 1');
    });
    const sentBefore = patchRequests().length;
    act(() => result.current.undo());
    expect(result.current.notice).toMatchObject({ kind: 'info', text: expect.stringMatching(/still drawing/) });
    expect(result.current.undoLabel).toBe('switch versions'); // kept, and the older edit was not undone
    expect(result.current.doc!.pages[1].summary).toBe('Older edit');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 220));
    });
    expect(patchRequests()).toHaveLength(sentBefore);
    // The drawing finished: now the same undo applies.
    directorQueue.push({ ops: [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'ready' } }] });
    await act(async () => {
      await result.current.send('thanks');
    });
    act(() => result.current.undo());
    expect(result.current.doc!.pages[0].render.asset?.path).toBe('u/proj/pages/p1.png');
    expect(result.current.undoLabel).toBe('edit page');
    await settle(result);
  });

  it('a typed undo whose save is refused takes its "Undid" notice back', async () => {
    const { result } = await setup();
    await act(async () => {
      await result.current.patch([{ op: 'page', id: 'pg_2', patch: { summary: 'Beat' } }], { label: 'Edit page' });
    });
    await settle(result);
    rejectNextPatch = { code: 'BAD_REQUEST', message: 'That page changed — nothing was changed.' };
    await act(async () => {
      await result.current.send('undo');
    });
    expect(result.current.notice).toMatchObject({ kind: 'undo', text: 'Undid: edit page.' });
    await waitFor(() => expect(result.current.error).toMatch(/Couldn't save your change/));
    expect(result.current.notice).toBeNull();
    expect(result.current.doc!.pages[1].summary).toBe('Beat'); // rolled back to what the server has
    expect(result.current.canUndo).toBe(false); // not retryable: dropped, never replayed out of order
    expect(result.current.canRedo).toBe(false);
  });
});

describe('fn-feel: undo and redo play their moment where they were asked', () => {
  let vibrate: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    __resetFeel();
    vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true, writable: true });
  });
  afterEach(() => {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  });

  it('nothing to undo nudges the page (refuse); an undo settles it (undo), a redo settles it as a save (commit)', async () => {
    const { result } = await setup();
    const page = document.createElement('div');
    act(() => result.current.undo(page));
    expect(page.classList.contains(REFUSE)).toBe(true);
    expect(vibrate).toHaveBeenLastCalledWith(TICK_MS);
    page.dispatchEvent(new Event('animationend'));
    await act(async () => {
      await result.current.patch([{ op: 'line', pageId: 'pg_1', panelId: 'pg_1_p3', id: 'pg_1_l4', patch: { text: 'Talk. Now.' } }], { label: 'Edit dialogue' });
    });
    vibrate.mockClear();
    act(() => result.current.undo(page));
    expect(page.classList.contains(SETTLE)).toBe(true);
    expect(page.classList.contains(REFUSE)).toBe(false);
    expect(vibrate).toHaveBeenCalledTimes(1);
    await settle(result);
    page.dispatchEvent(new Event('animationend'));
    act(() => result.current.redo(page));
    expect(page.classList.contains(SETTLE)).toBe(true);
    expect(vibrate).toHaveBeenCalledTimes(2);
    await settle(result);
  });

  it('a handler passed straight to onClick (an event, not an element) still undoes, with the tick only', async () => {
    const { result } = await setup();
    await act(async () => {
      await result.current.patch([{ op: 'page', id: 'pg_2', patch: { summary: 'A quieter beat' } }], { label: 'Edit page' });
    });
    act(() => (result.current.undo as unknown as (e: unknown) => void)({ type: 'click' }));
    expect(result.current.canUndo).toBe(false);
    expect(vibrate).toHaveBeenCalledWith(TICK_MS);
    await settle(result);
  });
});

describe('signed URLs', () => {
  it('stops re-signing a file that keeps failing to load and falls back from a broken variant to the original', async () => {
    const doc = normalizeDoc(
      makeSampleDoc((d) => {
        d.pages[0].render.asset = { ...d.pages[0].render.asset!, variants: [{ path: 'u/proj/pages/p1.480.webp', w: 480, h: 720 }] };
      })
    );
    const { result } = await setup({ doc, urls: { 'u/proj/pages/p1.png': 'https://cdn/p1', 'u/proj/pages/p1.480.webp': 'https://cdn/p1-480?v=0' } });
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1);
    const asset = result.current.doc!.pages[0].render.asset!;
    expect(result.current.urlFor(asset, { width: 300 })).toBe('https://cdn/p1-480?v=0');
    let n = 0;
    api.signStudioUrls.mockImplementation(async (_id: string, paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://cdn/p1-480?v=${++n}`])));
    // Count only the calls that sign the broken variant. Under load a stale render's urlFor can queue the variant once
    // more after its third re-sign; flushSigning re-checks the cap, so that queued request is dropped, not signed a 4th time.
    const VARIANT = 'u/proj/pages/p1.480.webp';
    const variantSigns = () => api.signStudioUrls.mock.calls.filter((call) => (call[1] as string[]).includes(VARIANT)).length;
    // PF-2 #7: the controller says whether the signer gave up on a path, by urlFor's own test.
    expect(result.current.isUnsignable(VARIANT)).toBe(false);
    const img = document.createElement('img');
    document.body.appendChild(img);
    for (let i = 0; i < 6; i += 1) {
      img.src = result.current.urlFor(asset, { width: 300 })!;
      if (img.src === 'https://cdn/p1') break;
      const calls = variantSigns();
      act(() => {
        img.dispatchEvent(new Event('error'));
      });
      if (i < 3) {
        await waitFor(() => expect(variantSigns()).toBe(calls + 1), { timeout: 4000 });
        // A browser only reports the next error after it loaded the renewed URL, so wait until the round
        // has merged it; firing on the stale src matches no tracked path and the re-sign never happens.
        const failed = img.src;
        await waitFor(() => expect(result.current.urlFor(asset, { width: 300 })).not.toBe(failed), { timeout: 4000 });
      }
    }
    img.remove();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700)); // past the signing debounce
    });
    // Three re-signs (an expired link is renewed), then the broken variant is dropped for the original.
    expect(variantSigns()).toBe(3);
    expect(result.current.urlFor(asset, { width: 300 })).toBe('https://cdn/p1');
    // The chat tiles read this to say "Preview unavailable" instead of a shimmer that never ends.
    expect(result.current.isUnsignable(VARIANT)).toBe(true);
    expect(result.current.isUnsignable('u/proj/pages/p1.png')).toBe(false);
    // The second and third tries wait a moment (1 s, 2 s), so a dropped connection does not use them all at once.
  }, 20_000);
});

describe('signed URLs: the give-up is final for a request already queued (dev 99b870c4, kept by A4 #6)', () => {
  it('a variant queued for signing, then given up on by its image errors before the debounce fires, is never signed', async () => {
    const VARIANT = 'u/proj/pages/p1.480.webp';
    const doc = normalizeDoc(
      makeSampleDoc((d) => {
        d.pages[0].render.asset = { ...d.pages[0].render.asset!, variants: [{ path: VARIANT, w: 480, h: 720 }] };
      })
    );
    const { result } = await setup({ doc, urls: { 'u/proj/pages/p1.png': 'https://cdn/p1', [VARIANT]: 'https://cdn/p1-480?v=0' } });
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1);
    const asset = result.current.doc!.pages[0].render.asset!;
    const img = document.createElement('img');
    img.src = result.current.urlFor(asset, { width: 300 })!;
    expect(img.src).toBe('https://cdn/p1-480?v=0');
    document.body.appendChild(img);
    // Deterministic: only the signing debounce is faked, so every error lands before it fires.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // MAX_SIGN_ATTEMPTS (3) + 1 load failures within the window: the first queues a re-sign, the fourth gives up.
      act(() => {
        for (let i = 0; i < 4; i += 1) img.dispatchEvent(new Event('error'));
      });
      expect(result.current.isUnsignable(VARIANT)).toBe(true);
      expect(api.signStudioUrls).not.toHaveBeenCalled();
      await act(async () => {
        vi.advanceTimersByTime(1000); // past SIGN_DEBOUNCE_MS: flushSigning runs with the variant still queued
        await Promise.resolve();
      });
      expect(api.signStudioUrls).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      img.remove();
    }
    expect(result.current.urlFor(asset, { width: 300 })).toBe('https://cdn/p1');
  });
});

// ── Caps, variants, client actions, publication ──────────────────────────────

describe('caps and BYOK', () => {
  it('BYOK comes from caps; the spend heuristic is only the fallback when the server sent no caps', async () => {
    // The sample doc's latest image spend was paid with an own key.
    const withCaps = await setup({ caps: resolveStudioCaps({ planId: 'free', byok: false, isAdmin: false }) });
    expect(withCaps.result.current.byok).toBe(false);
    withCaps.unmount();
    const offline = await setup({ caps: null });
    expect(offline.result.current.caps).toEqual(DEFAULT_CAPS);
    expect(offline.result.current.byok).toBe(true);
  });
});

describe('urlFor variants', () => {
  it('picks the smallest variant ≥ width × min(dpr, 2); no width ⇒ the original', async () => {
    const doc = normalizeDoc(
      makeSampleDoc((d) => {
        d.pages[0].render.asset = {
          ...d.pages[0].render.asset!,
          variants: [
            { path: 'u/proj/pages/p1.480.webp', w: 480, h: 720 },
            { path: 'u/proj/pages/p1.1080.webp', w: 1080, h: 1620 }
          ]
        };
      })
    );
    const urls = { 'u/proj/pages/p1.png': 'https://cdn/p1', 'u/proj/pages/p1.480.webp': 'https://cdn/p1-480', 'u/proj/pages/p1.1080.webp': 'https://cdn/p1-1080' };
    const { result } = await setup({ doc, urls });
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(3);
    const asset = result.current.doc!.pages[0].render.asset!;
    expect(result.current.urlFor(asset)).toBe('https://cdn/p1');
    expect(result.current.urlFor(asset, { width: 200 })).toBe('https://cdn/p1-480'); // 200 × 2 = 400
    expect(result.current.urlFor(asset, { width: 400 })).toBe('https://cdn/p1-1080'); // 800
    expect(result.current.urlFor(asset, { width: 800 })).toBe('https://cdn/p1'); // 1600 > every variant
    // A bare path string finds the asset's variants in the doc.
    expect(result.current.urlFor('u/proj/pages/p1.png', { width: 200 })).toBe('https://cdn/p1-480');
  });

  it('shows the original while a variant signs, and falls back for good when the server will not sign it', async () => {
    const doc = normalizeDoc(
      makeSampleDoc((d) => {
        d.pages[0].render.asset = { ...d.pages[0].render.asset!, variants: [{ path: 'u/proj/pages/p1.480.webp', w: 480, h: 720 }] };
      })
    );
    const { result } = await setup({ doc, urls: { 'u/proj/pages/p1.png': 'https://cdn/p1' } });
    vi.spyOn(window, 'devicePixelRatio', 'get').mockReturnValue(1);
    const asset = result.current.doc!.pages[0].render.asset!;
    api.signStudioUrls.mockResolvedValueOnce({});
    expect(result.current.urlFor(asset, { width: 300 })).toBe('https://cdn/p1');
    await waitFor(() => expect(api.signStudioUrls).toHaveBeenCalledWith('proj_1', ['u/proj/pages/p1.480.webp']));
    await waitFor(() => expect(result.current.urlFor(asset, { width: 300 })).toBe('https://cdn/p1'));
    expect(api.signStudioUrls).toHaveBeenCalledTimes(1);
  });
});

describe('client actions', () => {
  it('open_reader raises a reader request; open_share asks the Share sheet to open', async () => {
    const { result } = await setup();
    act(() => result.current.runClientAction({ type: 'open_reader', immersive: true }));
    expect(result.current.tab).toBe('read');
    expect(result.current.readerRequest).toEqual({ seq: 1, immersive: true, guided: false });
    act(() => result.current.runClientAction({ type: 'open_reader', guided: true }));
    expect(result.current.readerRequest).toEqual({ seq: 2, immersive: false, guided: true });

    act(() => result.current.setTab('cast'));
    const onOpen = vi.fn((e: Event) => e.preventDefault());
    window.addEventListener('ds:open-share', onOpen);
    act(() => result.current.runClientAction({ type: 'open_share' }));
    window.removeEventListener('ds:open-share', onOpen);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(result.current.tab).toBe('cast'); // handled by the sheet: the board stays put
    expect(result.current.readerRequest).toEqual({ seq: 2, immersive: false, guided: true });
    act(() => result.current.runClientAction({ type: 'open_share' }));
    expect(result.current.tab).toBe('read'); // nobody listening: the Read tab, where sharing lives…
    expect(result.current.readerRequest).toEqual({ seq: 3, immersive: false, guided: false, share: true }); // …opens its Share sheet
  });

  it('"Read from here" names its page: the full-screen reader is asked for it, and nothing is spent or sent', async () => {
    const { result } = await setup();
    act(() => result.current.runClientAction({ type: 'open_reader', pageId: 'pg_2' }));
    expect(result.current.tab).toBe('read');
    expect(result.current.readerRequest).toEqual({ seq: 1, immersive: true, guided: false, pageId: 'pg_2' });
    // A page that says nothing (an old or broken chip) is no page at all: the request is what it always was.
    act(() => result.current.runClientAction({ type: 'open_reader', immersive: true, pageId: '' }));
    expect(result.current.readerRequest).toEqual({ seq: 2, immersive: true, guided: false });
    act(() => result.current.runClientAction({ type: 'open_reader', pageId: 7 as unknown as string }));
    expect(result.current.readerRequest).toEqual({ seq: 3, immersive: false, guided: false });
  });
});

describe('publication', () => {
  it('refreshes the owner view when the doc mirror changes, only once it was asked for', async () => {
    const { result } = await setup();
    const view = { visibility: 'unlisted', status: 'live', slug: 'abcdefghijklmnopq', languages: ['en'] };
    api.getPublication.mockResolvedValue(view);
    const mirror = { status: 'live' as const, visibility: 'unlisted' as const, publishedRev: 12, publishedAt: T, languages: ['en'] };

    directorQueue.push({ ops: [{ op: 'publication', value: mirror }] });
    await act(async () => {
      await result.current.send('publish it');
    });
    expect(api.getPublication).not.toHaveBeenCalled(); // nobody asked yet

    let first: Promise<void> | undefined;
    let second: Promise<void> | undefined;
    act(() => {
      first = result.current.refreshPublication();
      second = result.current.refreshPublication();
    });
    expect(second).toBe(first); // one request for concurrent callers
    expect(result.current.publicationLoading).toBe(true);
    await act(async () => {
      await first;
    });
    expect(result.current.publication).toEqual(view);
    expect(result.current.publicationLoading).toBe(false);
    expect(api.getPublication).toHaveBeenCalledTimes(1);

    directorQueue.push({ ops: [{ op: 'publication', value: null }] });
    await act(async () => {
      await result.current.send('unpublish it');
    });
    await waitFor(() => expect(api.getPublication).toHaveBeenCalledTimes(2));
  });
});

describe('a paid take lands with its own free Undo (VIS-2)', () => {
  const target = { kind: 'page' as const, id: 'pg_1' };
  const TAKE = 'u/proj/pages/p1-take.png';
  const landTake = () => ({
    origin: 'job' as const,
    label: 'redraw of panel 2 on page 1',
    ops: [{ op: 'render', target, patch: { status: 'ready', asset: { path: TAKE, source: 'generated', at: T }, parentPath: 'u/proj/pages/p1.png', change: { kind: 'direct', panelIds: ['pn_2'] } } } as DocOp],
    undo: {
      label: 'redraw of panel 2 on page 1',
      forward: [{ op: 'render_use', target, path: TAKE, at: T } as DocOp],
      inverse: [{ op: 'render_use', target, path: 'u/proj/pages/p1.png', at: T } as DocOp],
      note: PAID_TAKE_UNDO_NOTE
    }
  });

  it('the pill and Ctrl+Z (studio.undo) say what was kept: the take stays in Versions, the spend stays spent', async () => {
    const { result } = await setup();
    directorQueue.push(landTake());
    await act(async () => {
      await result.current.send('redraw panel 2');
    });
    await waitFor(() => expect(result.current.undoLabel).toBe('redraw of panel 2 on page 1'));
    expect(result.current.doc!.pages[0].render.asset?.path).toBe(TAKE);
    // It landed while the studio was open: the Change card may speak for it.
    expect(result.current.takeLanded?.(TAKE)).toBe(true);
    expect(result.current.takeLanded?.('u/proj/pages/p1.png')).toBe(false);
    act(() => result.current.undo());
    expect(result.current.doc!.pages[0].render.asset?.path).toBe('u/proj/pages/p1.png');
    expect(result.current.notice).toMatchObject({ kind: 'undo', text: `Undid: redraw of panel 2 on page 1. ${PAID_TAKE_UNDO_NOTE}` });
    await settle(result);
  });

  it('after a later drawing landed, the take’s Undo never throws that drawing off the page: it goes, and says why', async () => {
    const { result } = await setup();
    directorQueue.push(landTake());
    await act(async () => {
      await result.current.send('redraw panel 2');
    });
    await waitFor(() => expect(result.current.undoLabel).toBe('redraw of panel 2 on page 1'));
    // A whole-page redraw lands (a job with no Undo of its own).
    directorQueue.push({ origin: 'job', ops: [{ op: 'render', target, patch: { status: 'ready', asset: { path: 'u/proj/pages/p1-later.png', source: 'generated', at: T + 1 } } } as DocOp] });
    await act(async () => {
      await result.current.send('redraw page 1');
    });
    await waitFor(() => expect(result.current.doc!.pages[0].render.asset?.path).toBe('u/proj/pages/p1-later.png'));
    const sentBefore = patchRequests().length;
    act(() => result.current.undo());
    expect(result.current.doc!.pages[0].render.asset?.path).toBe('u/proj/pages/p1-later.png');
    expect(result.current.notice).toMatchObject({ kind: 'info', text: expect.stringMatching(/drawing changed since then/) });
    expect(result.current.undoLabel).not.toBe('redraw of panel 2 on page 1');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 220));
    });
    expect(patchRequests()).toHaveLength(sentBefore);
  });
});

describe('the whole comic changed format', () => {
  const page = (n: number): Page => ({
    id: `pg_${n}`, n, summary: `Beat ${n}.`, layout: 'Row 1: one wide panel.', render: emptyRender(), balloons: [],
    panels: [1, 2].map((k) => ({ id: `pn_${n}_${k}`, n: k, size: 'medium' as const, shot: 'medium' as const, action: `Maya climbs ${n}.${k}.`, castIds: [], lines: [] }))
  });
  /** A twelve-page webtoon the Director made a comic book, as the server sends it. */
  const reshaped = async () => {
    const sample = normalizeDoc(makeSampleDoc());
    const hook = await setup({ doc: normalizeDoc({ ...sample, pages: Array.from({ length: 12 }, (_, i) => page(i + 1)), i18n: undefined, format: { ...sample.format, kind: 'webtoon', pageAspect: '9:16', pageCount: 12 } }) });
    const before = hook.result.current.doc!;
    let n = 0;
    const undo = reflowOps(before, reflowBook(before, { kind: 'comic' }, () => `pg_new${++n}`)!);
    directorQueue.push({ ops: undo.forward, label: 'Pages: Made a comic', undo: { label: 'Pages: Made a comic', ...undo } });
    await act(async () => {
      await hook.result.current.send('make it a comic book');
    });
    await waitFor(() => expect(hook.result.current.undoLabel).toBe('made a comic'));
    expect(hook.result.current.doc!.pages.length).toBeLessThan(12);
    return { ...hook, before };
  };

  it('undo brings every page back, here and on the server, and redo makes the change again', async () => {
    const { result, before } = await reshaped();
    const after = result.current.doc!;
    act(() => result.current.undo());
    expect(content(result.current.doc)).toEqual(content(before));
    await settle(result);
    expect(content(server)).toEqual(content(before));
    act(() => result.current.redo());
    await settle(result);
    expect(content(server)).toEqual(content(after));
  });

  it('a page drawn since: undo leaves the comic as it is, says why, and never undoes something older instead', async () => {
    const { result } = await reshaped();
    const target = { kind: 'page' as const, id: result.current.doc!.pages[0].id };
    directorQueue.push({ origin: 'job', ops: [{ op: 'render', target, patch: { status: 'ready', asset: { path: 'u/proj/pages/new.png', source: 'generated', at: T } } } as DocOp] });
    await act(async () => {
      await result.current.send('draw page 1');
    });
    await waitFor(() => expect(result.current.doc!.pages[0].render.asset?.path).toBe('u/proj/pages/new.png'));
    const now = content(result.current.doc);
    act(() => result.current.undo());
    expect(content(result.current.doc)).toEqual(now);
    expect(result.current.notice).toMatchObject({ kind: 'info', text: 'You changed these pages since, so this can’t be undone on its own.' });
    expect(patchRequests()).toHaveLength(0);
  });
});
