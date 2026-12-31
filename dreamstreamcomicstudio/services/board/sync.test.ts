import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../apiClient', () => import('./testCloud'));

import { addTile, claimBoards, createDashboard, getDashboard, listDashboards, removeDashboard, removeTile, saveBoard, updateDashboard } from '../customDashboards';
import { __resetResumeForTests } from '../resume';
import { saveToAccount, waitingForAccount } from './accountCopy';
import { commitOps } from './commit';
import { setBoardSessionUser } from './owner';
import { PUSH_DELAY_MS, __resetBoardSyncForTests, startBoardSync } from './sync';
import { cloud, resetCloud, storedFor, type Stored } from './testCloud';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const stock = (symbol: string) => ({ tool: 'get_stock', args: { symbol }, density: 'detailed' as const });
const names = () => listDashboards().map((d) => d.name).sort();
const stored = (who = A) => storedFor(who);

// One browser per name: its own storage, and a fresh page each time it is opened.
const disks: Record<string, Record<string, string>> = {};
let current = 'one';
const on = async (name: string, who: string = A): Promise<void> => {
  disks[current] = { ...window.localStorage } as Record<string, string>;
  __resetBoardSyncForTests();
  setBoardSessionUser(null);
  window.localStorage.clear();
  for (const [k, v] of Object.entries(disks[name] ?? {})) window.localStorage.setItem(k, v);
  current = name;
  setBoardSessionUser(who);
  await startBoardSync(who);
};
const settled = () => vi.advanceTimersByTimeAsync(PUSH_DELAY_MS + 50);

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 12) });
  resetCloud();
  for (const k of Object.keys(disks)) delete disks[k];
  current = 'one';
  window.localStorage.clear();
  setBoardSessionUser(null);
});
afterEach(() => {
  __resetBoardSyncForTests();
  __resetResumeForTests();
  vi.useRealTimers();
});

describe('one person, two devices', () => {
  it('carries a board, its later edits and its removal across', async () => {
    await on('one');
    const { id } = createDashboard('Markets', undefined, [stock('NVDA')]);
    await settled();
    await on('two');
    expect(names()).toEqual(['Markets']);
    addTile(id, stock('AMD'));
    await settled();
    await on('one');
    expect(getDashboard(id)!.tiles).toHaveLength(2);
    removeDashboard(id);
    await settled();
    await on('two');
    expect(names()).toEqual([]);
    expect(stored()[0]).toMatchObject({ deleted: true, data: null });
  });

  it('fetches the boards again when this browser was cleared between two visits of one page', async () => {
    await on('one');
    createDashboard('Trip');
    await settled();
    // Their account was deleted here, and they came straight back to keep it.
    setBoardSessionUser(null);
    window.localStorage.clear();
    setBoardSessionUser(A);
    await startBoardSync(A);
    expect(names()).toEqual(['Trip']);
    expect(stored()).toHaveLength(1);
  });

  it('asks only for the list when nothing changed, and sends nothing', async () => {
    await on('one');
    createDashboard('Markets');
    await settled();
    cloud.calls = [];
    await on('one');
    expect(cloud.calls).toEqual(['list']);
    await on('two');
    expect(cloud.calls).toEqual(['list', 'list', 'read 1']);
  });

  it('keeps tiles added on both while apart, and keeps a tile removed on one removed', async () => {
    await on('one');
    const { id } = createDashboard('Markets', undefined, [stock('NVDA'), stock('OLD')]);
    await settled();
    await on('two');
    addTile(id, stock('FROM_TWO'));
    // The page is closed before the save goes out.
    await on('one');
    removeTile(id, getDashboard(id)!.tiles[1].id);
    addTile(id, stock('FROM_ONE'));
    await settled();
    const symbols = () => getDashboard(id)!.tiles.map((t) => t.args.symbol).sort();
    await on('two');
    expect(symbols()).toEqual(['FROM_ONE', 'FROM_TWO', 'NVDA']);
    await on('one');
    expect(symbols()).toEqual(['FROM_ONE', 'FROM_TWO', 'NVDA']);
  });

  it('lets an edit win over a removal, whichever came first', async () => {
    await on('one');
    const { id } = createDashboard('Trip');
    await settled();
    await on('two');
    updateDashboard(id, { name: 'Trip to Porto' });
    await on('one');
    removeDashboard(id);
    await settled();
    await on('two');
    await on('one');
    expect(names()).toEqual(['Trip to Porto']);
  });

  it('brings a removed board back everywhere when its removal is undone', async () => {
    await on('one');
    const board = createDashboard('Trip');
    await settled();
    removeDashboard(board.id);
    await settled();
    await on('two');
    expect(names()).toEqual([]);
    await on('one');
    saveBoard(board);
    await settled();
    await on('two');
    expect(names()).toEqual(['Trip']);
  });

  it('merges when the other device saved while this page was open', async () => {
    await on('one');
    const { id } = createDashboard('Markets', undefined, [stock('NVDA')]);
    await settled();
    // Device two saves behind this page's back.
    const doc = stored()[0] as Stored & { data: { board: { tiles: object[]; name: string } } };
    doc.data.board.tiles.push({ id: 'x1', ...stock('BEHIND') });
    doc.rev += 1;
    addTile(id, stock('HERE'));
    await settled();
    expect(getDashboard(id)!.tiles.map((t) => t.args.symbol)).toEqual(['NVDA', 'HERE', 'BEHIND']);
    expect((stored()[0].data as typeof doc.data).board.tiles).toHaveLength(3);
  });
});

describe('what a page does by itself', () => {
  const symbols = (id: string) => getDashboard(id)!.tiles.map((t) => t.args.symbol);
  const flip = (id: string, auto?: boolean) => commitOps(id, [{ op: 'move', tileId: getDashboard(id)!.tiles[1].id, toIndex: 0 }], { by: 'suggestion', auto });
  const made = async () => {
    await on('one');
    const { id } = createDashboard('Markets', undefined, [stock('A'), stock('B')]);
    await settled();
    return id;
  };

  it('travels like any other change while nobody else changed the board', async () => {
    const id = await made();
    const edited = getDashboard(id)!.editedAt;
    expect(flip(id, true).ok).toBe(true);
    expect(getDashboard(id)).toMatchObject({ rev: 2, editedAt: edited });
    await settled();
    await on('two');
    expect(symbols(id)).toEqual(['B', 'A']);
  });

  it('gives way to what a person did on another device, however much later it ran', async () => {
    const id = await made();
    await on('two');
    updateDashboard(id, { name: 'Tech' });
    await settled();
    // The older copy here tidies itself hours later, and only then hears from the account.
    cloud.fail = { status: 500 };
    await on('one');
    vi.setSystemTime(Date.UTC(2026, 11, 28, 18));
    flip(id, true);
    cloud.fail = null;
    await on('one');
    expect(getDashboard(id)).toMatchObject({ name: 'Tech' });
    expect(symbols(id)).toEqual(['A', 'B']);
    await settled();
    await on('two');
    expect(getDashboard(id)).toMatchObject({ name: 'Tech' });
    expect(symbols(id)).toEqual(['A', 'B']);
  });

  it('does not bring back a board that was removed, whichever side the page was on', async () => {
    const first = await made();
    await on('two');
    removeDashboard(first);
    await settled();
    cloud.fail = { status: 500 };
    await on('one');
    flip(first, true);
    cloud.fail = null;
    await on('one');
    expect(names()).toEqual([]);

    const second = await made();
    await on('two');
    await on('one');
    flip(second, true);
    await settled();
    cloud.fail = { status: 500 };
    await on('two');
    removeDashboard(second);
    cloud.fail = null;
    await on('two');
    expect(names()).toEqual([]);
    await on('one');
    expect(names()).toEqual([]);
  });

  it('never replaces a person\'s change made on a device whose clock is behind', async () => {
    const id = await made();
    await on('two');
    flip(id, true);
    await settled();
    cloud.fail = { status: 500 };
    await on('one');
    vi.setSystemTime(Date.UTC(2026, 11, 28, 9));
    updateDashboard(id, { name: 'Mine' });
    cloud.fail = null;
    await on('one');
    await on('two');
    expect(getDashboard(id)!.name).toBe('Mine');
  });

  it('is told from an edit only by the time of that edit, so two edits still merge as before', async () => {
    const id = await made();
    await on('two');
    addTile(id, stock('TWO'));
    await settled();
    cloud.fail = { status: 500 };
    await on('one');
    flip(id, true);
    addTile(id, stock('ONE'));
    cloud.fail = null;
    await on('one');
    expect(symbols(id).sort()).toEqual(['A', 'B', 'ONE', 'TWO']);
  });
});

describe('what the page knows about the account', () => {
  it('waits for the first read, and stops waiting when it fails or is refused', async () => {
    expect(waitingForAccount()).toBe(false);
    setBoardSessionUser(A);
    expect(waitingForAccount()).toBe(true);
    await startBoardSync(A);
    expect(waitingForAccount()).toBe(false);
    setBoardSessionUser(B);
    expect(waitingForAccount()).toBe(true);
    cloud.disabled = true;
    await startBoardSync(B);
    expect(waitingForAccount()).toBe(false);
    setBoardSessionUser(null);
    expect(waitingForAccount()).toBe(false);
    cloud.fail = { status: 500 };
    await on('two');
    expect(waitingForAccount()).toBe(false);
  });

  it('says a board is in the account only once it is', async () => {
    cloud.disabled = true;
    await on('one');
    const { id } = createDashboard('Markets');
    expect(await saveToAccount(id)).toBe(false);
    cloud.disabled = false;
    cloud.fail = { status: 500 };
    expect(await saveToAccount(id)).toBe(false);
    cloud.fail = null;
    expect(await saveToAccount(id)).toBe(true);
    expect(stored()).toHaveLength(1);
    cloud.fail = { status: 413 };
    updateDashboard(id, { name: 'Huge' });
    expect(await saveToAccount(id)).toBe(false);
    cloud.fail = null;
    setBoardSessionUser(null);
    expect(await saveToAccount(id)).toBe(false);
  });
});

describe('a page still open from before boards had sections and owners', () => {
  const OLD = 'ds.dashboards.v1';
  /** What such a page does with every save: all boards, in the shape it knows. */
  const oldPageSaves = (change: (boards: { id: string; tiles: object[] }[]) => object[]) => {
    const boards = JSON.parse(window.localStorage.getItem(OLD) ?? '[]') as { id: string; name: string; icon?: string; createdAt: string; tiles: Record<string, unknown>[] }[];
    const known = boards.map(({ id, name, icon, createdAt, tiles }) => ({ id, name, icon, createdAt, tiles: tiles.map((t) => ({ id: t.id, tool: t.tool, args: t.args, label: t.label, density: t.density })) }));
    window.localStorage.setItem(OLD, JSON.stringify(change(known)));
  };

  it('leaves the boards arranged here as they are, on this browser, in the account and on the next device', async () => {
    window.localStorage.setItem(OLD, JSON.stringify([{ id: 'trip', name: 'Trip', tiles: [{ id: 't1', ...stock('NVDA') }], createdAt: '2026-11-01T00:00:00.000Z' }, { id: 'other', name: 'Other', tiles: [{ id: 't2', ...stock('AMD') }], createdAt: '2026-11-02T00:00:00.000Z' }]));
    disks.one = { ...window.localStorage } as Record<string, string>;
    await on('one');
    claimBoards();
    commitOps('trip', [{ op: 'size', tileId: 't1', size: 'xl' }, { op: 'section_add', id: 's1', title: 'Money', tileIds: ['t1'] }, { op: 'board', purpose: { kind: 'trip', subject: 'Lisbon', source: 'you' } }], { by: 'you' });
    await settled();
    const arranged = getDashboard('trip');
    expect(arranged).toMatchObject({ sections: [{ id: 's1', title: 'Money' }], purpose: { subject: 'Lisbon' }, tiles: [{ size: 'xl', sectionId: 's1' }], ownerUserId: A });

    oldPageSaves((boards) => boards.map((b) => (b.id === 'other' ? { ...b, tiles: [] } : b)));
    expect(getDashboard('trip')).toEqual(arranged);
    updateDashboard('other', { name: 'Others' });
    await settled();
    expect((stored().find((d) => d.id === 'trip')!.data as { board: object }).board).toMatchObject({ sections: [{ id: 's1', title: 'Money' }], tiles: [{ size: 'xl' }] });
    await on('two');
    expect(getDashboard('trip')).toMatchObject({ sections: [{ id: 's1', title: 'Money' }], purpose: { subject: 'Lisbon' }, tiles: [{ size: 'xl', sectionId: 's1' }] });
  });
});

describe('whose boards travel', () => {
  it('never sends one account\'s boards into another, and shows each their own', async () => {
    await on('one', A);
    createDashboard('Of A');
    await settled();
    await on('one', B);
    expect(names()).toEqual([]);
    createDashboard('Of B');
    await settled();
    expect(stored(A).map((d) => (d.data as { board: { name: string } }).board.name)).toEqual(['Of A']);
    expect(stored(B).map((d) => (d.data as { board: { name: string } }).board.name)).toEqual(['Of B']);
  });

  it('leaves signed-out boards on the device until they are kept in the account', async () => {
    createDashboard('Signed out');
    setBoardSessionUser(A);
    await startBoardSync(A);
    await settled();
    expect(names()).toEqual(['Signed out']);
    expect(stored()).toEqual([]);
    claimBoards();
    await settled();
    expect(stored()).toHaveLength(1);
  });

  it('stops at once when the account changes halfway through', async () => {
    await on('one', A);
    createDashboard('First');
    createDashboard('Second');
    cloud.during = (call) => {
      if (!call.startsWith('save')) return;
      cloud.during = null;
      setBoardSessionUser(B);
    };
    await settled();
    expect(cloud.calls.filter((c) => c.startsWith('save'))).toHaveLength(1);
    expect(stored(B)).toEqual([]);
  });

  it('reads the next account\'s list even when the last account\'s run was still ending', async () => {
    await on('one', A);
    createDashboard('Of A');
    await settled();
    cloud.docs.set(B, new Map([['b1', { id: 'b1', kind: 'board', rev: 1, updatedAt: '2026-12-01T00:00:00.000Z', data: { board: { id: 'b1', name: 'Of B', tiles: [], createdAt: '2026-12-01' } } }]]));
    createDashboard('Of A too');
    cloud.during = (call) => {
      if (!call.startsWith('save')) return;
      cloud.during = null;
      setBoardSessionUser(B);
      void startBoardSync(B);
    };
    await settled();
    await settled();
    expect(names()).toEqual(['Of B']);
  });
});

describe('calm about trouble', () => {
  it('sends nothing before the list has been read, and catches up after the next edit', async () => {
    cloud.fail = { status: 500 };
    await on('one');
    createDashboard('Markets');
    await settled();
    expect(cloud.calls.every((c) => c === 'list')).toBe(true);
    expect(names()).toEqual(['Markets']);
    cloud.fail = null;
    createDashboard('Second');
    await settled();
    expect(stored()).toHaveLength(2);
  });

  it('goes quiet for the page when the account cannot store boards yet', async () => {
    cloud.disabled = true;
    await on('one');
    createDashboard('Markets');
    await settled();
    expect(cloud.calls).toEqual(['list']);
    expect(names()).toEqual(['Markets']);
  });

  it('does not offer a board again that the account would not take, until it changes', async () => {
    await on('one');
    const { id } = createDashboard('Huge');
    cloud.fail = { status: 413 };
    await settled();
    cloud.fail = null;
    cloud.calls = [];
    await on('one');
    expect(cloud.calls).toEqual(['list']);
    updateDashboard(id, { name: 'Smaller' });
    await settled();
    expect(stored()).toHaveLength(1);
  });

  it('offers a board again that the account lost, instead of deleting it here', async () => {
    await on('one');
    createDashboard('Markets');
    await settled();
    cloud.docs.clear();
    await on('one');
    expect(names()).toEqual(['Markets']);
    expect(stored()).toHaveLength(1);
  });

  it('makes no call on its own however long the page stays open', async () => {
    await on('one');
    createDashboard('Markets');
    await settled();
    cloud.calls = [];
    await vi.advanceTimersByTimeAsync(6 * 60 * 60_000);
    expect(cloud.calls).toEqual([]);
  });

  it('gathers a burst of edits into one save', async () => {
    await on('one');
    const { id } = createDashboard('Markets');
    for (const s of ['A', 'B', 'C']) addTile(id, stock(s));
    cloud.calls = [];
    await settled();
    expect(cloud.calls).toEqual([`save ${id} 0`]);
  });
});
