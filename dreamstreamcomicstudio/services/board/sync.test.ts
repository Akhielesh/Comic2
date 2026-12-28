import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The account's side of the wire, in memory: revisions, conflicts and tombstones exactly as server/src/routes/spaceDocs.ts answers.
interface Stored { id: string; kind: string; rev: number; updatedAt: string; deleted?: boolean; data: unknown }
const cloud = vi.hoisted(() => ({
  docs: new Map<string, Map<string, unknown>>(),
  calls: [] as string[],
  disabled: false,
  fail: null as { status: number; code?: string } | null,
  during: null as null | ((call: string) => void),
  clock: 0
}));
vi.mock('../apiClient', () => {
  class ApiError extends Error {
    constructor(message: string, public status: number, public details?: unknown) {
      super(message);
    }
  }
  const mine = (o?: { expectedAccountId?: string }) => {
    const id = o?.expectedAccountId ?? 'nobody';
    if (!cloud.docs.has(id)) cloud.docs.set(id, new Map());
    return cloud.docs.get(id) as Map<string, Stored>;
  };
  const answer = async <T,>(call: string, fn: () => T): Promise<T | { ok: false; reason: string }> => {
    cloud.calls.push(call);
    await Promise.resolve();
    cloud.during?.(call);
    if (cloud.fail) throw new ApiError('no', cloud.fail.status);
    if (cloud.disabled) return { ok: false, reason: 'storage_disabled' };
    return JSON.parse(JSON.stringify(fn())) as T;
  };
  const stamp = () => new Date(Date.UTC(2026, 11, 1) + (cloud.clock += 1000)).toISOString();
  const id = (path: string) => decodeURIComponent(path.split('/').pop()!.split('?')[0]);
  const conflict = (current?: Stored) => new ApiError('conflict', 409, { current: current ?? null, rev: current?.rev ?? 0 });
  return {
    ApiError,
    get: (_p: string, o?: object) => answer('list', () => ({ ok: true, docs: [...mine(o).values()].reverse().map(({ data: _d, ...h }) => h) })),
    post: (_p: string, b: { ids: string[] }, o?: object) => answer(`read ${b.ids.length}`, () => ({ ok: true, docs: b.ids.map((x) => mine(o).get(x)).filter(Boolean) })),
    put: (p: string, b: { kind: string; baseRev: number; data: unknown }, o?: object) =>
      answer(`save ${id(p)} ${b.baseRev}`, () => {
        const now = mine(o).get(id(p));
        if ((now?.rev ?? 0) !== b.baseRev) throw conflict(now);
        mine(o).set(id(p), { id: id(p), kind: b.kind, rev: b.baseRev + 1, updatedAt: stamp(), data: b.data });
        return { ok: true, rev: b.baseRev + 1 };
      }),
    del: (p: string, o?: object) =>
      answer(`remove ${id(p)}`, () => {
        const now = mine(o).get(id(p));
        const rev = Number(p.split('rev=')[1]);
        if (now?.rev !== rev) throw conflict(now);
        mine(o).set(id(p), { ...now, rev: rev + 1, updatedAt: stamp(), deleted: true, data: null });
        return { ok: true, rev: rev + 1 };
      })
  };
});

import { addTile, claimBoards, createDashboard, getDashboard, listDashboards, removeDashboard, removeTile, saveBoard, updateDashboard } from '../customDashboards';
import { __resetResumeForTests } from '../resume';
import { setBoardSessionUser } from './owner';
import { PUSH_DELAY_MS, __resetBoardSyncForTests, startBoardSync } from './sync';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const stock = (symbol: string) => ({ tool: 'get_stock', args: { symbol }, density: 'detailed' as const });
const names = () => listDashboards().map((d) => d.name).sort();
const stored = (who = A) => [...((cloud.docs.get(who) ?? new Map()) as Map<string, Stored>).values()];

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
  Object.assign(cloud, { docs: new Map(), calls: [], disabled: false, fail: null, during: null, clock: 0 });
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
