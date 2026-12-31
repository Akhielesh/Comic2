// Carries boards (and any other saved thing that registers a store, services/board/spaceStore.ts) between a person's
// devices. The same shape as chat sync: read a small list of what the account holds, fetch only what moved, then send
// only what changed here.
//
//   - Reads happen at sign-in and when the page comes back after a while; saves happen shortly after an edit. Nothing
//     here repeats on a clock, so an open tab never keeps the server awake.
//   - For every document this device remembers the revision and a fingerprint of the copy both sides last agreed on.
//     That says which side changed without trusting either clock. When both did, the store merges the two.
//   - Nothing is sent before this page has read the account's list once: a fresh device must learn what exists first.
//   - An edit always wins over a removal, and a document missing from the account is sent again, never deleted here.
//   - What a page did by itself (a board that tidies itself) is not an edit: a person's change or removal wins over it,
//     whichever came later.
//   - Only documents owned by the signed-in account are listed, and every request names that account, so a switch
//     halfway through can never put one person's boards into another's account.
//
// Trouble is silent: everything is already saved in this browser, and the next edit or return tries again.
import { ApiError, del, get, post, put } from '../apiClient';
import '../customDashboards';
// Loads the person's own data with the boards, so both reach a new device at the same sign-in.
import './datasets';
import { isAbort, isWakeError, onPageHidden, onReturn, quietRetry } from '../resume';
import { reportAccountCopy, setAccountSaver } from './accountCopy';
import { BOARD_OWNER_CHANGED, boardOwner } from './owner';
import { onSpaceStore, spaceStores, type SpaceDoc, type SpaceStore } from './spaceStore';

const API = '/api/account/space';
const BASE_KEY = 'ds.space.sync.v1';
export const PUSH_DELAY_MS = 2000;
export const PULL_AFTER_MS = 5 * 60_000;
const BODIES = 20;

/** What both sides last agreed on. `print` is null when this device still has something to send. */
interface Agreed {
  rev: number;
  print: string | null;
  items?: string[];
  /** When a person had last changed the copy both sides agreed on (SpaceStore.edited). */
  edited?: string;
  /** The account would not take this version (too large, or full): not offered again until it changes. */
  refused?: string;
}
type Base = Record<string, Agreed>;

interface Head {
  id: string;
  kind: string;
  rev: number;
  updatedAt: string;
  deleted?: boolean;
}
type Remote = Head & { data: unknown };

// ------------------------------------------------------------- fingerprints ---

const ordered = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== 'object') return value;
  const from = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(from).sort().filter((k) => from[k] !== undefined).map((k) => [k, ordered(from[k])]));
};

const print = (doc: { deleted?: boolean; data: unknown }): string => {
  if (doc.deleted) return 'removed';
  const text = JSON.stringify(ordered(doc.data)) ?? '';
  let [a, b] = [0x811c9dc5, 0x1000193];
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13);
  }
  return `${text.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
};

// ------------------------------------------------ what both sides agreed on ---

let bases: Record<string, Base> | null = null;
const readBases = (): Record<string, Base> => {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(BASE_KEY) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return { ...bases, ...(parsed as Record<string, Base>) };
  } catch {
    /* blocked or damaged: this page's memory, else start over and let the merge sort it out */
  }
  return bases ?? {};
};
const baseOf = (owner: string): Base => ({ ...readBases()[owner] });
const agree = (owner: string, id: string, entry: Agreed | null): void => {
  const mine = baseOf(owner);
  if (entry) mine[id] = entry;
  else delete mine[id];
  bases = { ...readBases(), [owner]: mine };
  try {
    window.localStorage.setItem(BASE_KEY, JSON.stringify(bases));
  } catch {
    /* no room: it lasts as long as this page does */
  }
};

// ------------------------------------------------------------------ one run ---

let owner: string | null = null;
let pulled = false;
let pulledAt = 0;
let off = false;
let applying = false;
let running: Promise<void> | null = null;
let again: 'pull' | 'push' | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let stopListening: (() => void)[] = [];

class Stop extends Error {}
/** The account this run began for must still be the one signed in, here and in the store it reads. */
const still = (me: string): void => {
  if (owner !== me || boardOwner() !== me) throw new Stop();
};
const as = (me: string) => ({ expectedAccountId: me });

/** The server answers calmly while storage is off or its table is not there yet; boards then simply stay here. */
const accepted = <T extends object>(res: T): T => {
  if ((res as { ok?: boolean }).ok !== true) {
    off = true;
    throw new Stop();
  }
  return res;
};

const storeFor = (kind: string): SpaceStore | undefined => spaceStores().find((s) => s.owns(kind));

const listLocal = async (me: string): Promise<Map<string, SpaceDoc>> => {
  const lists = await Promise.all(spaceStores().map((s) => s.list(me)));
  still(me);
  return new Map(lists.flat().map((d) => [d.id, d]));
};

/** Both sides hold this document now. */
const agreed = (store: SpaceStore, rev: number, doc: SpaceDoc): Agreed => {
  const edited = doc.deleted ? undefined : store.edited?.(doc);
  return { rev, print: print(doc), ...(!doc.deleted && store.items ? { items: store.items(doc) } : {}), ...(edited ? { edited } : {}) };
};
/** No person changed this copy since the two sides last agreed: whatever is different, a page did by itself. */
const onlyAutomatic = (store: SpaceStore, known: Agreed | undefined, doc: SpaceDoc): boolean => !!known?.edited && !doc.deleted && store.edited?.(doc) === known.edited;

const save = async (me: string, store: SpaceStore, doc: SpaceDoc): Promise<void> => {
  applying = true;
  try {
    await store.apply(me, doc);
  } finally {
    applying = false;
  }
};

/** Bring one document from the account together with the copy here. Leaves it marked as unsent when this device has more to say. */
const settle = async (me: string, remote: Remote, local: SpaceDoc | undefined): Promise<void> => {
  const store = storeFor(remote.kind);
  if (!store) return;
  const known = baseOf(me)[remote.id];
  const unsent = { rev: remote.rev, print: null, ...(known?.items ? { items: known.items } : {}) };
  const take = async () => {
    await save(me, store, remote);
    // What the store kept, not what was sent: it may drop fields this version does not know.
    const now = (await store.list(me)).find((d) => d.id === remote.id);
    agree(me, remote.id, agreed(store, remote.rev, now ?? remote));
  };

  const changedHere = !!local && (!known || known.print !== print(local));
  if (!local || !changedHere) return remote.deleted && !local ? agree(me, remote.id, { rev: remote.rev, print: 'removed' }) : take();
  if (local.deleted) {
    // Removed on both sides, or here while the other device kept editing. Without a shared past, the later one counts.
    if (remote.deleted) return agree(me, remote.id, { rev: remote.rev, print: 'removed' });
    const removalStands = onlyAutomatic(store, known, remote) || (!known && local.updatedAt > remote.updatedAt);
    return removalStands ? agree(me, remote.id, unsent) : take();
  }
  if (onlyAutomatic(store, known, local)) return take();
  if (remote.deleted) return agree(me, remote.id, unsent);
  if (print(local) === print(remote)) return agree(me, remote.id, agreed(store, remote.rev, local));

  const { keep, also } = store.merge(local, { ...remote, deleted: undefined }, known ? { items: known.items, edited: known.edited } : undefined);
  await save(me, store, { ...keep, id: remote.id, kind: remote.kind });
  if (also) await save(me, store, also);
  agree(me, remote.id, { ...unsent, ...(store.items ? { items: store.items(remote) } : {}) });
};

const pull = async (me: string): Promise<void> => {
  const { docs } = accepted(await quietRetry(() => get<{ ok: boolean; docs: Head[] }>(`${API}`, as(me))));
  still(me);
  const base = baseOf(me);
  const moved = docs.filter((d) => storeFor(d.kind) && base[d.id]?.rev !== d.rev);
  const bodies = new Map<string, Remote>();
  const wanted = moved.filter((d) => !d.deleted).map((d) => d.id);
  for (let i = 0; i < wanted.length; i += BODIES) {
    const res = accepted(await post<{ ids: string[] }, { ok: boolean; docs: Remote[] }>(`${API}/bodies`, { ids: wanted.slice(i, i + BODIES) }, as(me)));
    still(me);
    for (const doc of res.docs) bodies.set(doc.id, doc);
  }
  // Read what is here only now, so an edit made while the answers were on their way is part of the decision.
  const here = await listLocal(me);
  // Oldest first: when the account holds two boards from the same chat, the first one saved is met first.
  for (const h of moved.slice().reverse()) {
    const remote = h.deleted ? { ...h, data: null } : bodies.get(h.id);
    if (remote) await settle(me, remote, here.get(h.id));
    still(me);
  }
  // Not in the account any more (cleared long after a removal, or a restored database): offer our copy as new.
  const listed = new Set(docs.map((d) => d.id));
  for (const [id, was] of Object.entries(base)) if (was.rev > 0 && !listed.has(id) && here.has(id)) agree(me, id, null);
  pulled = true;
  pulledAt = Date.now();
};

const conflictOf = (err: unknown): { current: Remote | null; rev: number } | null =>
  err instanceof ApiError && err.status === 409 ? (err.details as { current: Remote | null; rev: number }) : null;

const send = async (me: string, doc: SpaceDoc, retry = true): Promise<void> => {
  const store = storeFor(doc.kind);
  const known = baseOf(me)[doc.id];
  const mark = print(doc);
  if (!store || known?.print === mark || known?.refused === mark) return;
  // Never reached the account, so there is nothing to remove from it.
  if (doc.deleted && !known) return;
  const path = `${API}/${encodeURIComponent(doc.id)}`;
  try {
    const res = accepted(
      doc.deleted
        ? await del<{ ok: boolean; rev: number }>(`${path}?rev=${known!.rev}`, as(me))
        : await put<unknown, { ok: boolean; rev: number }>(path, { kind: doc.kind, baseRev: known?.rev ?? 0, data: doc.data }, as(me))
    );
    still(me);
    agree(me, doc.id, agreed(store, res.rev, doc));
  } catch (err) {
    const conflict = conflictOf(err);
    if (conflict) {
      still(me);
      const here = (await listLocal(me)).get(doc.id);
      if (conflict.current) await settle(me, conflict.current, here);
      // There but unreadable: replace it with the copy that can be read. Not there at all: save it as new.
      else agree(me, doc.id, conflict.rev && here ? { rev: conflict.rev, print: null } : null);
      const next = (await listLocal(me)).get(doc.id);
      if (retry && next) await send(me, next, false);
      return;
    }
    if (err instanceof ApiError && (err.status === 413 || err.status === 422 || err.status === 400)) {
      still(me);
      agree(me, doc.id, { ...known, rev: known?.rev ?? 0, print: known?.print ?? null, refused: mark });
      return;
    }
    throw err;
  }
};

const push = async (me: string): Promise<void> => {
  for (const doc of (await listLocal(me)).values()) await send(me, doc);
};

const run = async (what: 'pull' | 'push'): Promise<void> => {
  const me = owner;
  if (!me || off || boardOwner() !== me) return;
  if (running) {
    if (again !== 'pull') again = what;
    return running;
  }
  running = (async () => {
    let next: 'pull' | 'push' | null = what;
    // At most one more round for what came in meanwhile; anything later has its own edit or return.
    for (let round = 0; next && round < 2; round += 1) {
      again = null;
      try {
        if (next === 'pull' || !pulled) await pull(me);
        reportAccountCopy(me);
        await push(me);
      } catch (err) {
        // It could not be read, so there is nothing more to wait for: what is here is what there is.
        if (owner === me && boardOwner() === me) reportAccountCopy(me);
        if (!(err instanceof Stop) && !isAbort(err) && !isWakeError(err) && import.meta.env.DEV) console.warn('Board sync stopped', err);
        return;
      }
      next = again;
    }
  })().finally(() => {
    running = null;
    // Another account signed in while this run was ending: its first read was waiting for the slot.
    const waitingFor = again;
    if (waitingFor && owner && owner !== me) void run(waitingFor);
  });
  return running;
};

// ------------------------------------------------------------ when it runs ---

const clear = () => {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
};
const changed = () => {
  if (applying || !owner || off) return;
  clear();
  timer = setTimeout(() => {
    timer = undefined;
    void run('push');
  }, PUSH_DELAY_MS);
};

const stop = () => {
  clear();
  owner = null;
  // The browser's copy is the one that counts from here on. When that is gone too (the account was deleted here, then
  // kept), everything is read from the account again instead of being taken for what is here already.
  bases = null;
  pulled = false;
  off = false;
  again = null;
  for (const fn of stopListening) fn();
  stopListening = [];
  reportAccountCopy(null);
  setAccountSaver(null);
};

/** A person asked for this board to be in the account: try now, even if saving there was off, and say whether it is. */
const saveNow = async (id: string): Promise<boolean> => {
  const me = owner;
  if (!me) return false;
  const isThere = async () => {
    const here = owner === me ? (await listLocal(me)).get(id) : undefined;
    return !!here && !here.deleted && baseOf(me)[id]?.print === print(here);
  };
  clear();
  off = false;
  // Twice at most: the first may only join a round that began before this board was ready to go.
  for (let i = 0; i < 2 && !off && owner === me; i += 1) {
    await run('push');
    if (await isThere()) return true;
  }
  return false;
};

/** Start (or carry on) keeping this account's boards in step. Called at sign-in; a sign-out or a switch ends it by itself. */
export const startBoardSync = (userId: string): Promise<void> => {
  const me = userId.toLowerCase();
  if (owner === me) return running ?? Promise.resolve();
  stop();
  if (boardOwner() !== me) return Promise.resolve();
  owner = me;
  setAccountSaver(saveNow);
  const leave = () => {
    if (boardOwner() !== me) stop();
  };
  window.addEventListener(BOARD_OWNER_CHANGED, leave);
  stopListening = [
    () => window.removeEventListener(BOARD_OWNER_CHANGED, leave),
    ...spaceStores().map((s) => s.subscribe(changed)),
    onSpaceStore((s) => {
      stopListening.push(s.subscribe(changed));
      void run('pull');
    }),
    onReturn(() => (Date.now() - pulledAt > PULL_AFTER_MS ? run('pull') : undefined), { lane: 'later' }),
    onPageHidden(() => {
      if (timer === undefined) return;
      clear();
      void run('push');
    })
  ];
  return run('pull');
};

/** Tests: forget everything this module holds in memory. */
export const __resetBoardSyncForTests = (): void => {
  stop();
  bases = null;
  running = null;
};
