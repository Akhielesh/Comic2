// toggleProjectLike without an owner id (the Library's cards carry none: GALLERY_CARD_SELECT): a new like still tells
// the comic's owner, by reading the owner of that one comic after the like; an unlike, a like of one's own comic, or a
// caller that already knows the owner never reads it. The notification is best effort and the like never waits for it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Call {
  table: string;
  op: 'select' | 'insert' | 'delete';
  columns?: string;
  filters: string[];
  row?: Record<string, unknown>;
}
const backend = vi.hoisted(() => ({
  calls: [] as Call[],
  liked: new Set<string>(),
  owners: {} as Record<string, string>,
  user: 'liker-1' as string | null,
  /** When set, the owner lookup waits for it (a slow network). */
  ownerLookup: null as Promise<void> | null
}));

vi.mock('./supabase', () => {
  const from = (table: string) => {
    const call: Call = { table, op: 'select', filters: [] };
    const builder: Record<string, unknown> = {
      select: (columns: string) => ((call.columns = columns), builder),
      eq: (column: string, value: unknown) => (call.filters.push(`${column}=${String(value)}`), builder),
      insert: (row: Record<string, unknown>) => ((call.op = 'insert'), (call.row = row), builder),
      delete: () => ((call.op = 'delete'), builder),
      maybeSingle: () => builder,
      then: (resolve: (value: unknown) => unknown) => {
        backend.calls.push(call);
        const id = call.filters.find((f) => f.startsWith('project_id=') || f.startsWith('id='))?.split('=')[1] ?? '';
        if (table === 'project_likes' && call.op === 'select') return Promise.resolve({ data: backend.liked.has(id) ? { id: 'like-' + id } : null, error: null }).then(resolve);
        if (table === 'project_likes' && call.op === 'insert') backend.liked.add(String(call.row?.project_id));
        if (table === 'project_likes' && call.op === 'delete') backend.liked.delete(id);
        if (table === 'projects' && call.op === 'select') return (backend.ownerLookup ?? Promise.resolve()).then(() => ({ data: backend.owners[id] ? { user_id: backend.owners[id] } : null, error: null })).then(resolve);
        return Promise.resolve({ data: null, error: null }).then(resolve);
      }
    };
    return builder;
  };
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: backend.user ? { id: backend.user } : null } }) },
      from,
      rpc: vi.fn(async () => ({ data: null, error: null }))
    }
  };
});

const { toggleProjectLike } = await import('./db');
const notifications = () => backend.calls.filter((c) => c.table === 'notifications' && c.op === 'insert').map((c) => c.row);
const ownerReads = () => backend.calls.filter((c) => c.table === 'projects');
/** Lets the unawaited notification (owner lookup, then insert) finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  backend.calls = [];
  backend.liked = new Set();
  backend.owners = { 'comic-1': 'owner-1', 'own-comic': 'liker-1' };
  backend.user = 'liker-1';
  backend.ownerLookup = null;
  localStorage.clear();
});

describe('toggleProjectLike tells the owner without the Library knowing who it is', () => {
  it('a new like reads the owner of that one comic (its user id only) and notifies them', async () => {
    expect(await toggleProjectLike('comic-1', undefined, 'liker-1')).toEqual({ liked: true, persisted: true });
    await settle();
    expect(ownerReads()).toEqual([{ table: 'projects', op: 'select', columns: 'user_id', filters: ['id=comic-1'] }]);
    expect(notifications()).toEqual([{ user_id: 'owner-1', actor_id: 'liker-1', type: 'like', entity_id: 'comic-1' }]);
  });

  it('the like settles without waiting for the owner lookup or the notification', async () => {
    let release!: () => void;
    backend.ownerLookup = new Promise((resolve) => { release = resolve; });
    expect(await toggleProjectLike('comic-1', undefined, 'liker-1')).toEqual({ liked: true, persisted: true });
    expect(notifications()).toEqual([]);
    release();
    await vi.waitFor(() => expect(notifications()).toHaveLength(1));
  });

  it('an unlike reads no owner and notifies nobody', async () => {
    backend.liked.add('comic-1');
    expect(await toggleProjectLike('comic-1', undefined, 'liker-1')).toEqual({ liked: false, persisted: true });
    await settle();
    expect(ownerReads()).toEqual([]);
    expect(notifications()).toEqual([]);
  });

  it('liking one’s own comic notifies nobody', async () => {
    await toggleProjectLike('own-comic', undefined, 'liker-1');
    await settle();
    expect(ownerReads()).toHaveLength(1);
    expect(notifications()).toEqual([]);
  });

  it('a caller that knows the owner (a profile page) is not asked again', async () => {
    await toggleProjectLike('comic-1', 'owner-1', 'liker-1');
    await settle();
    expect(ownerReads()).toEqual([]);
    expect(notifications()).toHaveLength(1);
  });

  it('an owner that cannot be read leaves the like in place, without a notification', async () => {
    backend.owners = {};
    expect(await toggleProjectLike('comic-1', undefined, 'liker-1')).toEqual({ liked: true, persisted: true });
    await settle();
    expect(notifications()).toEqual([]);
  });
});
