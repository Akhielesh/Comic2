// The board tab a comic was last on, kept across days: the small record itself (per account, capped, storage that fails),
// and the real studio hook opening a comic again after a restart. A tab picked by rule is never kept as if it was chosen,
// and where something waits for the person the comic's own state decides.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { StreamRequest, StudioEvent } from '../../../shared/comic/events';
import type { ComicDoc, Gate } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { makeSampleDoc } from '../conversation/testing/fixtures';

const api = vi.hoisted(() => ({ loadStudioProject: vi.fn(), streamStudio: vi.fn(), signStudioUrls: vi.fn(), cancelStudio: vi.fn() }));
const who = vi.hoisted(() => ({ id: 'reader-one' as string | undefined }));
vi.mock('../studioApi', async (original) => ({ ...(await original<typeof import('../studioApi')>()), ...api }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: who.id ? { id: who.id } : null }) }));

import { StudioApiError } from '../studioApi';
import { useStudio } from '../useStudio';
import { __resetStudioSnapshotsForTests } from './studioSnapshot';
import { LAST_TABS_MAX, forgetLastTab, lastTabKey, recallLastTab, rememberLastTab } from './lastTab';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the record', () => {
  it('is per account and per comic, and the latest tab wins', () => {
    rememberLastTab('a', 'p1', 'cast');
    rememberLastTab('a', 'p1', 'style');
    rememberLastTab('a', 'p2', 'read');
    expect(recallLastTab('a', 'p1')).toBe('style');
    expect(recallLastTab('a', 'p2')).toBe('read');
    expect(recallLastTab('b', 'p1')).toBeNull();
    expect(recallLastTab('a', 'constructor')).toBeNull();
    expect(recallLastTab('', 'p1')).toBeNull();
    forgetLastTab('a', 'p1');
    expect(recallLastTab('a', 'p1')).toBeNull();
    expect(recallLastTab('a', 'p2')).toBe('read');
    forgetLastTab('a', 'p2');
    expect(localStorage.getItem(lastTabKey('a'))).toBeNull();
  });

  it('keeps the latest comics only, and nothing of a comic but its tab', () => {
    const now = vi.spyOn(Date, 'now');
    for (let i = 0; i < LAST_TABS_MAX + 5; i += 1) {
      now.mockReturnValue(1000 + i);
      rememberLastTab('a', `p${i}`, 'cast');
    }
    expect(recallLastTab('a', 'p4')).toBeNull();
    expect(recallLastTab('a', 'p5')).toBe('cast');
    const stored = JSON.parse(localStorage.getItem(lastTabKey('a'))!) as Record<string, unknown>;
    expect(Object.keys(stored)).toHaveLength(LAST_TABS_MAX);
    expect(stored.p5).toEqual({ tab: 'cast', at: 1005 });
  });

  it('a record somebody changed, or storage that is closed, is no tab and never an error', () => {
    for (const bad of ['not json', 'null', '[1]', '{"p1":null}', '{"p1":{"tab":7,"at":1}}', '{"p1":"cast"}']) {
      localStorage.setItem(lastTabKey('a'), bad);
      expect(recallLastTab('a', 'p1')).toBeNull();
    }
    rememberLastTab('a', 'p1', 'cast');
    expect(recallLastTab('a', 'p1')).toBe('cast');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('closed');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(recallLastTab('a', 'p1')).toBeNull();
    expect(() => rememberLastTab('a', 'p1', 'cast')).not.toThrow();
    expect(() => forgetLastTab('a', 'p1')).not.toThrow();
  });
});

describe('opening the comic again', () => {
  let emitTo: ((e: StudioEvent) => void) | null = null;
  beforeEach(() => {
    who.id = 'reader-one';
    emitTo = null;
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    api.signStudioUrls.mockResolvedValue({});
    api.streamStudio.mockImplementation((_id: string, _req: StreamRequest, onEvent: (e: StudioEvent) => void) => {
      emitTo = onEvent;
      return new Promise<void>(() => undefined);
    });
    comicIs(makeSampleDoc());
  });
  const comicIs = (doc: ComicDoc, caps?: StudioCaps) => api.loadStudioProject.mockImplementation(async (id: string) => ({ doc: { ...doc, id }, urls: {}, ...(caps ? { caps } : {}) }));
  const open = async (id = 'proj_1') => {
    const studio = renderHook(({ projectId }: { projectId: string }) => useStudio(projectId), { initialProps: { projectId: id } });
    await waitFor(() => expect(studio.result.current.doc?.id).toBe(id));
    return studio;
  };
  /** Another day: this browser, a new tab (nothing of the last visit in memory or in the tab's own storage). */
  const anotherDay = () => {
    cleanup();
    __resetStudioSnapshotsForTests();
  };
  const early = (): ComicDoc => makeSampleDoc({ pages: [], cast: [], style: { ...makeSampleDoc().style, options: [] } });
  const gate: Gate = { id: 'g1', title: 'Draw 2 pages', items: [], estUsd: 1, action: { type: 'render_pages' }, status: 'open' } as unknown as Gate;

  it('the board is on the tab the person left', async () => {
    const first = await open();
    expect(first.result.current.tab).toBe('pages');
    act(() => first.result.current.setTab('cast'));
    anotherDay();
    expect((await open()).result.current.tab).toBe('cast');
    // Still, and in another tab of the browser at the same time.
    expect((await open()).result.current.tab).toBe('cast');
  });

  it('each comic has its own, also when one studio moves from one comic to the next', async () => {
    const one = await open('proj_1');
    act(() => one.result.current.setTab('cast'));
    one.rerender({ projectId: 'proj_2' });
    await waitFor(() => expect(one.result.current.doc?.id).toBe('proj_2'));
    expect(one.result.current.tab).toBe('pages');
    act(() => one.result.current.setTab('story'));
    anotherDay();
    expect((await open('proj_1')).result.current.tab).toBe('cast');
    expect((await open('proj_2')).result.current.tab).toBe('story');
    expect((await open('proj_3')).result.current.tab).toBe('pages');
  });

  it('a tab nobody chose is not kept: a comic that has grown opens where it is now', async () => {
    comicIs(early());
    expect((await open()).result.current.tab).toBe('story');
    anotherDay();
    comicIs(makeSampleDoc());
    expect((await open()).result.current.tab).toBe('pages');
  });

  it('pages being drawn brought the board to Pages after a choice: that is where it was left', async () => {
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    const first = await open();
    act(() => first.result.current.setTab('cast'));
    act(() => void first.result.current.act({ type: 'render_pages' }));
    now.mockReturnValue(1_100_000);
    const draws: DocOp = { op: 'render', target: { kind: 'page', id: 'pg_2' }, patch: { status: 'queued' } };
    act(() => emitTo!({ type: 'ops', rev: 6, origin: 'director', ops: [draws] } as StudioEvent));
    expect(first.result.current.tab).toBe('pages');
    expect(recallLastTab('reader-one', 'proj_1')).toBe('pages');
  });

  it('a tab brought back does not hold the board: pages being drawn still bring it to Pages', async () => {
    rememberLastTab('reader-one', 'proj_1', 'cast');
    const again = await open();
    expect(again.result.current.tab).toBe('cast');
    act(() => void again.result.current.act({ type: 'render_pages' }));
    act(() => emitTo!({ type: 'ops', rev: 6, origin: 'director', ops: [{ op: 'render', target: { kind: 'page', id: 'pg_2' }, patch: { status: 'queued' } }] } as StudioEvent));
    expect(again.result.current.tab).toBe('pages');
  });

  it('something waits for the person: the comic decides, and the tab they left is kept for later', async () => {
    rememberLastTab('reader-one', 'proj_1', 'cast');
    comicIs(makeSampleDoc({ gate }));
    expect((await open()).result.current.tab).toBe('pages');
    anotherDay();
    comicIs(makeSampleDoc());
    expect((await open()).result.current.tab).toBe('cast');
  });

  it('another account on the same browser never opens on the first one’s tab', async () => {
    rememberLastTab('reader-one', 'proj_1', 'cast');
    who.id = 'reader-two';
    expect((await open()).result.current.tab).toBe('pages');
  });

  it('a tab that is not one any more is passed over: an unknown name, and History while it is off', async () => {
    rememberLastTab('reader-one', 'proj_1', 'sketches' as never);
    expect((await open()).result.current.tab).toBe('pages');
    anotherDay();
    rememberLastTab('reader-one', 'proj_1', 'history');
    expect((await open()).result.current.tab).toBe('pages');
    anotherDay();
    rememberLastTab('reader-one', 'proj_1', 'history');
    comicIs(makeSampleDoc(), { ...DEFAULT_CAPS, history: true });
    expect((await open()).result.current.tab).toBe('history');
  });

  it('a tab picked while the comic loads wins', async () => {
    rememberLastTab('reader-one', 'proj_1', 'cast');
    const studio = renderHook(() => useStudio('proj_1'));
    act(() => studio.result.current.setTab('read'));
    await waitFor(() => expect(studio.result.current.doc).not.toBeNull());
    expect(studio.result.current.tab).toBe('read');
  });

  it('a comic that is gone is forgotten', async () => {
    rememberLastTab('reader-one', 'proj_1', 'cast');
    api.loadStudioProject.mockRejectedValue(new StudioApiError('not_found', 'This comic is not here any more.', { status: 404 }));
    const studio = renderHook(() => useStudio('proj_1'));
    await waitFor(() => expect(studio.result.current.loadError).toBeTruthy());
    expect(recallLastTab('reader-one', 'proj_1')).toBeNull();
  });
});
