import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DASHBOARDS_CHANGED, addTile, autoSaveLiveBoard, boardSpaceStore, claimBoards, createDashboard, findDashboardByKey, getDashboard, listDashboards, removeDashboard, saveBoard, unclaimedBoards, updateDashboard, upsertLiveBoard
} from '../customDashboards';
import { LOCAL_OWNER_KEY, UNOWNED_DATA_OWNER_KEY } from '../localOwner';
import { commitOps } from './commit';
import { recordUntaggedOwner, setBoardSessionUser } from './owner';
import type { SpaceDoc } from './spaceStore';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const names = () => listDashboards().map((d) => d.name);
const raw = () => (JSON.parse(window.localStorage.getItem('ds.dashboards.v2') || '{"boards":[]}') as { boards: { name: string; ownerUserId?: string }[] }).boards;
const news = { tool: 'get_news', args: { query: 'x' }, density: 'compact' as const };

beforeEach(() => {
  window.localStorage.clear();
  setBoardSessionUser(null);
});

describe('whose boards are shown', () => {
  it('hides another account\'s boards without deleting them, and carries them through every save', () => {
    setBoardSessionUser(A);
    const a = createDashboard('Of A', undefined, [news]);
    setBoardSessionUser(B);
    expect(names()).toEqual([]);
    expect(getDashboard(a.id)).toBeUndefined();
    const b = createDashboard('Of B');
    addTile(b.id, news);
    removeDashboard(b.id);
    removeDashboard(a.id);
    expect(raw().map((d) => d.name)).toEqual(['Of A']);
    setBoardSessionUser(A);
    expect(names()).toEqual(['Of A']);
    setBoardSessionUser(null);
    expect(names()).toEqual([]);
  });

  it('says so when the account changes, so an open view reads again', () => {
    const heard = vi.fn();
    window.addEventListener(DASHBOARDS_CHANGED, heard);
    setBoardSessionUser(A);
    setBoardSessionUser(A.toUpperCase());
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(DASHBOARDS_CHANGED, heard);
  });

  it('leaves boards from before owners nobody\'s when two accounts have used the browser', async () => {
    window.localStorage.setItem('ds.dashboards.v1', JSON.stringify([{ id: 'old', name: 'Old', tiles: [], createdAt: '2026-01-01' }]));
    window.localStorage.setItem(UNOWNED_DATA_OWNER_KEY, A);
    window.localStorage.setItem(LOCAL_OWNER_KEY, B);
    recordUntaggedOwner();
    for (const account of [A, B]) {
      setBoardSessionUser(account);
      expect(unclaimedBoards().map((d) => d.name)).toEqual(['Old']);
      expect(await boardSpaceStore.list(account)).toEqual([]);
    }
  });

  it('gives them to the one account that ever used the browser', () => {
    window.localStorage.setItem('ds.dashboards.v1', JSON.stringify([{ id: 'old', name: 'Old', tiles: [], createdAt: '2026-01-01' }]));
    window.localStorage.setItem(UNOWNED_DATA_OWNER_KEY, A);
    window.localStorage.setItem(LOCAL_OWNER_KEY, A);
    recordUntaggedOwner();
    setBoardSessionUser(B);
    expect(names()).toEqual([]);
    setBoardSessionUser(A);
    expect(names()).toEqual(['Old']);
    expect(unclaimedBoards()).toEqual([]);
  });

  it('gives them to whoever was signed in when owners arrived, never to the next person to sign in', () => {
    window.localStorage.setItem('ds.dashboards.v1', JSON.stringify([{ id: 'old', name: 'Old', tiles: [], createdAt: '2026-01-01' }]));
    window.localStorage.setItem(LOCAL_OWNER_KEY, A);
    recordUntaggedOwner();
    window.localStorage.setItem(LOCAL_OWNER_KEY, B);
    recordUntaggedOwner();
    setBoardSessionUser(B);
    expect(names()).toEqual([]);
    setBoardSessionUser(A);
    expect(names()).toEqual(['Old']);
  });

  it('leaves them nobody\'s when nobody was signed in then', () => {
    window.localStorage.setItem('ds.dashboards.v1', JSON.stringify([{ id: 'old', name: 'Old', tiles: [], createdAt: '2026-01-01' }]));
    recordUntaggedOwner();
    setBoardSessionUser(B);
    expect(unclaimedBoards().map((d) => d.name)).toEqual(['Old']);
  });

  it('keeps signed-out boards on the device until the person says to keep them in the account', async () => {
    const board = createDashboard('Made signed out');
    setBoardSessionUser(A);
    expect(names()).toEqual(['Made signed out']);
    updateDashboard(board.id, { name: 'Renamed' });
    expect(await boardSpaceStore.list(A)).toEqual([]);
    expect(unclaimedBoards()).toHaveLength(1);
    expect(claimBoards()).toBe(1);
    expect((await boardSpaceStore.list(A)).map((d) => d.id)).toEqual([board.id]);
    setBoardSessionUser(B);
    expect(names()).toEqual([]);
    expect(claimBoards()).toBe(0);
  });
});

describe('every change counts once', () => {
  it('for the older helpers and for the change engine alike', () => {
    setBoardSessionUser(A);
    const { id } = createDashboard('One', undefined, [news]);
    expect(getDashboard(id)!.rev).toBe(1);
    updateDashboard(id, { name: 'Two' });
    expect(getDashboard(id)!.rev).toBe(2);
    updateDashboard(id, { name: 'Two' });
    expect(getDashboard(id)!.rev).toBe(2);
    commitOps(id, [{ op: 'board', name: 'Three' }], { by: 'you' });
    expect(getDashboard(id)).toMatchObject({ rev: 3, name: 'Three', ownerUserId: A });
    expect(getDashboard(id)!.editedAt).toBeTruthy();
  });
});

describe('boards as documents', () => {
  const doc = (over: Partial<SpaceDoc> & { board?: object } = {}): SpaceDoc => {
    const { board, ...rest } = over;
    return { id: 'r1', kind: 'board', rev: 4, updatedAt: '2026-12-02T00:00:00.000Z', data: { board: { id: 'r1', name: 'Remote', tiles: [{ id: 't1', ...news }], createdAt: '2026-11-01T00:00:00.000Z', rev: 4, editedAt: '2026-12-02T00:00:00.000Z', ...board } }, ...rest };
  };

  it('leaves a trace of a removed board, and drops it when the board comes back', async () => {
    setBoardSessionUser(A);
    const saved = createDashboard('Gone');
    const kept = getDashboard(saved.id)!;
    removeDashboard(saved.id);
    expect(await boardSpaceStore.list(A)).toEqual([expect.objectContaining({ id: saved.id, deleted: true, data: null })]);
    expect(await boardSpaceStore.list(B)).toEqual([]);
    saveBoard(kept);
    expect((await boardSpaceStore.list(A)).map((d) => !!d.deleted)).toEqual([false]);
  });

  it('never says who owns a board inside the document', async () => {
    setBoardSessionUser(A);
    createDashboard('Mine');
    expect(JSON.stringify(await boardSpaceStore.list(A))).not.toContain(A);
  });

  it('takes a board from another device as it is, and never over another account\'s board', async () => {
    setBoardSessionUser(A);
    await boardSpaceStore.apply(A, doc());
    expect(getDashboard('r1')).toMatchObject({ name: 'Remote', rev: 4, ownerUserId: A });
    setBoardSessionUser(B);
    await boardSpaceStore.apply(B, doc({ board: { name: 'Stolen' } }));
    setBoardSessionUser(A);
    expect(getDashboard('r1')!.name).toBe('Remote');
    await boardSpaceStore.apply(A, { ...doc(), deleted: true, data: null });
    expect(names()).toEqual([]);
  });

  it('ignores a document that is not a board', async () => {
    setBoardSessionUser(A);
    await boardSpaceStore.apply(A, { ...doc(), data: { board: { id: 'someone-else', name: 'x' } } });
    await boardSpaceStore.apply(A, { ...doc(), data: 'nonsense' });
    expect(names()).toEqual([]);
  });

  it('does not double an AI board that both devices saved from the same chat', async () => {
    setBoardSessionUser(A);
    const input = { key: 'trip-lisbon', name: 'Trip', tiles: [news] };
    const here = upsertLiveBoard(input).board;
    await boardSpaceStore.apply(A, { ...doc({ board: { key: 'trip-lisbon', name: 'Trip' } }), data: { board: { ...(doc().data as { board: object }).board, key: 'trip-lisbon', name: 'Trip' }, seen: ['sig'] } });
    expect(listDashboards().map((d) => d.id)).toEqual(['r1']);
    expect((await boardSpaceStore.list(A)).find((d) => d.id === here.id)?.deleted).toBe(true);
    // Reopening the chat on this device changes nothing.
    expect(autoSaveLiveBoard(input)?.id).toBe('r1');
    expect(findDashboardByKey('trip-lisbon')!.id).toBe('r1');
  });

  it('merges two edits: the later one wins, tiles added on either side stay, removed ones stay removed', () => {
    const base = { items: ['t0', 't1'] };
    const old = { id: 't0', tool: 'get_stock', args: { symbol: 'OLD' }, density: 'detailed', addedAt: '2026-10-01T00:00:00.000Z' };
    const fresh = { id: 't9', tool: 'get_stock', args: { symbol: 'NEW' }, density: 'detailed', addedAt: '2026-12-01T10:00:00.000Z' };
    const local = doc({ board: { name: 'Local', tiles: [{ id: 't1', ...news }, old, fresh], editedAt: '2026-12-01T10:00:00.000Z', rev: 5 } });
    const remote = doc({ board: { name: 'Remote', tiles: [{ id: 't1', ...news }] } });
    const { keep, also } = boardSpaceStore.merge(local, remote, base);
    const board = (keep.data as { board: { name: string; tiles: { id: string }[]; rev: number } }).board;
    expect(board).toMatchObject({ name: 'Remote', rev: 6 });
    expect(board.tiles.map((t) => t.id)).toEqual(['t1', 't9']);
    expect(also).toBeUndefined();
    // More tiles than a board takes today still all stay.
    const many = (from: string) => Array.from({ length: 35 }, (_, i) => ({ id: `${from}${i}`, tool: 'get_stock', args: { symbol: `${from}${i}` }, density: 'compact', addedAt: '2026-12-01T10:00:00.000Z' }));
    const both = boardSpaceStore.merge(doc({ board: { tiles: many('A') } }), doc({ board: { tiles: many('B') } }), { items: [] });
    expect((both.keep.data as { board: { tiles: unknown[] } }).board.tiles).toHaveLength(70);
    // Nothing known about what they last agreed on: lose nothing.
    expect(((boardSpaceStore.merge(local, remote).keep.data as { board: { tiles: unknown[] } }).board.tiles)).toHaveLength(3);
  });
});
