import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeIndexedDb } from '../tests/fakeIndexedDb';

vi.mock('./supabase', () => ({
  supabase: { auth: {} },
  getAuthPersistMode: () => 'local',
  getStoredSessionOwnerId: () => null,
  isStoredSession: () => true
}));
const { loadLearnProgress, loadReaderState, saveLearnProgress, saveReaderState } = await import('./db');
const { setBoardSessionUser } = await import('./board/owner');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const disk = createFakeIndexedDb();
vi.stubGlobal('indexedDB', disk);
const lesson = (done: string) => ({ moduleId: 'inking', completedLessons: [done], updatedAt: 1 });

beforeEach(() => {
  disk.reset();
  window.localStorage.clear();
  setBoardSessionUser(A);
});

describe('lessons done and places in comics, on this device', () => {
  it('are each account’s own', async () => {
    await saveLearnProgress(lesson('by A'));
    await saveReaderState({ projectId: 'comic', mode: 'flip', pageIndex: 7, updatedAt: 1 } as never);
    setBoardSessionUser(B);
    expect(await loadLearnProgress()).toEqual([]);
    expect(await loadReaderState('comic')).toBeUndefined();
    await saveLearnProgress(lesson('by B'));
    setBoardSessionUser(A);
    expect(await loadLearnProgress()).toMatchObject([{ moduleId: 'inking', completedLessons: ['by A'] }]);
    expect(await loadReaderState('comic')).toMatchObject({ projectId: 'comic', pageIndex: 7 });
    // Tagged, so deleting an account finds them (services/deviceData/erase.ts).
    expect(disk.rows('dreamstream_local_cache', 'learn_progress').map((r) => r.owner)).toEqual([A, B]);
  });

  it('from before that are read as board/owner.ts reads such rows, and a newer one wins', async () => {
    await loadLearnProgress();
    disk.seed('dreamstream_local_cache', 'learn_progress', [lesson('long ago')]);
    window.localStorage.setItem('ds.dashboards.beforeOwners.v1', A);
    expect(await loadLearnProgress()).toMatchObject([{ moduleId: 'inking', completedLessons: ['long ago'] }]);
    setBoardSessionUser(B);
    expect(await loadLearnProgress()).toEqual([]);
    setBoardSessionUser(A);
    await saveLearnProgress(lesson('today'));
    expect(await loadLearnProgress()).toMatchObject([{ completedLessons: ['today'] }]);
  });
});
