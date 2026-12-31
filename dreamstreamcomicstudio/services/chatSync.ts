// Optional Supabase-backed sync for chat sessions + projects.
//
// Table-optional + graceful: if the `chat_sync` table doesn't exist (migration not
// applied) or the user is signed out, every call is a safe no-op and the chat keeps
// working from local IndexedDB. Once the table exists, sessions/projects follow the
// user across devices.
//
// LIGHT SYNC (CHAT-0, nav V.3-a). A chat mount used to pull every chat's full body (6.3 MB for the
// heaviest account) and re-upload any row it thought newer. Now a mount pulls a MANIFEST — `key,
// updated_at` only, about 100 B a row — and fetches bodies only for the keys that changed
// (`pullBodies`, `.in('key', …)`). Which side changed is decided against the SYNC BASE: per account,
// the `updated_at` this device last saw agree with its own copy (`readSyncBase`). `chat_sync.updated_at`
// is written from the writer's clock, so "newer timestamp wins" alone drops edits from a device whose
// clock runs behind; with the base, a remote row that moved while the local copy did not is taken
// whatever its timestamp says. Without a base entry (the first sync on a device), the newer timestamp
// wins, as before. The base lives in localStorage; when that is unavailable sync still works, it just
// falls back to the timestamp rule.
//
// TWO DEVICES, ONE CHAT. An upload is the whole chat, so it only takes the place of the copy this device last agreed
// with (its base): the write names that time, and lands on nothing when the row has moved on. The row is then read, the
// two are joined turn by turn (services/chatMerge.ts) and the result goes up instead, so neither device's turns are
// written over by the other's. One extra body read, only when both sides changed.
//
// SECURITY: a row goes up only into the account that owns it. chatStorage tags every row with
// `ownerUserId`; push() refuses a row whose owner isn't the signed-in user (or that has no
// owner at all), so one account's chats can never be uploaded with another account's session.

import { supabase } from './supabase';
import { savedTurns } from '../shared/products/keep';
import { mergeChats } from './chatMerge';
import type { ChatSession, ChatProject } from './chatStorage';

const TABLE = 'chat_sync';
let available = true; // flips off if the table is missing, so we stop hitting it.

const isMissingTable = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: string; message?: string };
  const code = String(e.code || '').toLowerCase();
  const message = String(e.message || '').toLowerCase();
  return code === '42p01' || (message.includes('chat_sync') && message.includes('does not exist'));
};

const keyFor = (kind: 'session' | 'project', id: string) => `${kind}:${id}`;

export const isChatSyncAvailable = (): boolean => available;

// --- Manifest -------------------------------------------------------------------------------------

/** One remote row, without its body. */
export interface ChatSyncManifestEntry {
  key: string;
  kind: 'session' | 'project';
  id: string;
  /** `updated_at` in ms (the writer's clock). */
  updatedAt: number;
}

/** PostgREST's default max-rows (Supabase): the cap the manifest usually meets first. */
export const MANIFEST_PAGE = 1000;
/** Pages read past a capped first answer before giving up (then nothing is treated as missing). */
const MANIFEST_MAX_PAGES = 50;
/** Keys per body request (keeps the `in.(…)` filter well inside URL limits). */
export const BODY_CHUNK = 50;

const parseKey = (key: unknown): { kind: 'session' | 'project'; id: string } | null => {
  if (typeof key !== 'string') return null;
  const at = key.indexOf(':');
  if (at <= 0) return null;
  const kind = key.slice(0, at);
  const id = key.slice(at + 1);
  if ((kind !== 'session' && kind !== 'project') || !id) return null;
  return { kind, id };
};

const msOf = (value: unknown): number => {
  const t = typeof value === 'string' ? Date.parse(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(t) ? t : 0;
};

/**
 * The signed-in user's rows as `key, updated_at` only — no bodies. Null when signed out, when the
 * table is missing, or on any error (the caller then leaves local data exactly as it is).
 */
export const pullManifest = async (): Promise<{ userId: string; entries: ChatSyncManifestEntry[] } | null> => {
  if (!available) return null;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const toEntries = (rows: { key?: unknown; updated_at?: unknown }[]): ChatSyncManifestEntry[] => {
    const out: ChatSyncManifestEntry[] = [];
    for (const row of rows) {
      const parsed = parseKey(row.key);
      if (parsed) out.push({ key: row.key as string, ...parsed, updatedAt: msOf(row.updated_at) });
    }
    return out;
  };
  // One request in the common case. `count` says whether the server capped the answer (PostgREST
  // returns at most its max-rows, whatever that is set to); if it did, read it again in key order,
  // each page starting after the last key read (keyset paging: no page size is assumed, and a row
  // written meanwhile never shifts another out of view), so no row is ever mistaken for missing.
  const first = await supabase.from(TABLE).select('key, updated_at', { count: 'exact' }).eq('user_id', user.id);
  if (first.error) {
    if (isMissingTable(first.error)) available = false;
    return null;
  }
  const firstRows = (first.data || []) as { key?: unknown; updated_at?: unknown }[];
  const total = typeof first.count === 'number' ? first.count : firstRows.length;
  if (total <= firstRows.length) return { userId: user.id, entries: toEntries(firstRows) };

  const entries: ChatSyncManifestEntry[] = [];
  let after: string | null = null;
  for (let page = 0; page < MANIFEST_MAX_PAGES; page++) {
    let q = supabase.from(TABLE).select('key, updated_at').eq('user_id', user.id);
    if (after !== null) q = q.gt('key', after);
    const { data, error } = await q.order('key', { ascending: true });
    if (error) {
      if (isMissingTable(error)) available = false;
      return null;
    }
    const rows = (data || []) as { key?: unknown; updated_at?: unknown }[];
    const last = rows.length ? rows[rows.length - 1].key : undefined;
    // An empty page is the end. (The server orders and filters by its own collation, so the keys are
    // never compared here; a page ending on the key it started after would only loop.)
    if (rows.length === 0 || typeof last !== 'string' || last === after) {
      return { userId: user.id, entries };
    }
    entries.push(...toEntries(rows));
    after = last;
    if (entries.length >= total) return { userId: user.id, entries };
  }
  // Still more after MANIFEST_MAX_PAGES pages: a partial manifest would read the rest as missing.
  return null;
};

/** When the account's copy of one row was last written (ms), or null: it is not there, or could not be asked. */
export const pullOne = async (userId: string, key: string): Promise<number | null> => {
  if (!available) return null;
  const { data, error } = await supabase.from(TABLE).select('key, updated_at').eq('user_id', userId).in('key', [key]);
  if (error) {
    if (isMissingTable(error)) available = false;
    return null;
  }
  const row = (data || [])[0] as { updated_at?: unknown } | undefined;
  return row ? msOf(row.updated_at) : null;
};

/** A chat the account got before a kind of card had a rule about what may be kept: the rest goes no further than here. */
const withoutLent = (chat: ChatSession): ChatSession => {
  const turns = Array.isArray(chat.turns) ? (savedTurns(chat.turns) as ChatSession['turns']) : chat.turns;
  return turns === chat.turns ? chat : { ...chat, turns };
};

/**
 * The bodies of just these keys (the signed-in user's own rows only). Null on any error: nothing
 * is pulled, so the caller must not treat the missing rows as gone.
 */
export const pullBodies = async (
  userId: string,
  keys: string[]
): Promise<{ sessions: ChatSession[]; projects: ChatProject[]; updatedAt: Map<string, number> } | null> => {
  const sessions: ChatSession[] = [];
  const projects: ChatProject[] = [];
  const updatedAt = new Map<string, number>();
  if (!available) return null;
  for (let i = 0; i < keys.length; i += BODY_CHUNK) {
    const chunk = keys.slice(i, i + BODY_CHUNK);
    const { data, error } = await supabase
      .from(TABLE)
      .select('key, kind, data, updated_at')
      .eq('user_id', userId)
      .in('key', chunk);
    if (error) {
      if (isMissingTable(error)) available = false;
      return null;
    }
    for (const row of (data || []) as { key?: unknown; kind?: unknown; data?: unknown; updated_at?: unknown }[]) {
      if (!row.data || typeof row.data !== 'object') continue;
      if (typeof row.key === 'string') updatedAt.set(row.key, msOf(row.updated_at));
      if (row.kind === 'session') sessions.push(withoutLent(row.data as ChatSession));
      else if (row.kind === 'project') projects.push(row.data as ChatProject);
    }
  }
  return { sessions, projects, updatedAt };
};

// --- Sync base (per account, per device) -----------------------------------------------------------

const BASE_KEY = 'dreamstream_chat_sync_base';
const baseKeyFor = (userId: string) => `${BASE_KEY}:${userId.toLowerCase()}`;

/** `key → updated_at (ms)` this device last saw agree with its own copy. Empty when unreadable. */
export const readSyncBase = (userId: string): Record<string, number> => {
  try {
    const raw = localStorage.getItem(baseKeyFor(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
};

/** Replace this account's base (best effort: storage may be full or blocked). */
export const writeSyncBase = (userId: string, base: Record<string, number>): void => {
  try {
    localStorage.setItem(baseKeyFor(userId), JSON.stringify(base));
  } catch {
    /* sync falls back to the timestamp rule */
  }
};

// In the base, a row deleted on this device that the account does not know of yet (no connection, say) has a negative
// number, and the next sync says it again. -(time) speaks of the copy of that time, the one this device knew: words
// another device wrote since are not part of what was deleted, and bring the chat back, as words written here do for one
// deleted elsewhere. REMOVED_HERE speaks of whatever is there: no copy was known, or a save was still on its way.
const REMOVED_HERE = -1;
/** Whether a base entry says that the account's copy of time `at` was deleted here. */
export const removedCopy = (mark: number | undefined, at: number): boolean => mark !== undefined && mark < 0 && (mark === REMOVED_HERE || mark === -at);

const patchSyncBase = (userId: string, key: string, updatedAt: number | null): void => {
  const base = readSyncBase(userId);
  if (updatedAt === null) {
    if (!(key in base)) return;
    delete base[key];
  } else {
    if (base[key] === updatedAt) return;
    base[key] = updatedAt;
  }
  writeSyncBase(userId, base);
};

/**
 * Note the times at which this device and the account agree. A row deleted here keeps its mark: whoever read the account
 * before the delete does not speak for it.
 */
export const noteAgreed = (userId: string, times: Record<string, number>): void => {
  const base = readSyncBase(userId);
  for (const [key, at] of Object.entries(times)) if (!removedHere.has(key) && !(base[key] < 0)) base[key] = at;
  writeSyncBase(userId, base);
};

/**
 * What one sync does with a row both sides have: `same` (nothing), `pull` (take the remote body) or
 * `push` (send the local copy). `base` is the `updated_at` both sides last agreed on (undefined when
 * unknown): a side that still equals it did not change, so the other side's change wins even when
 * its writer's clock was behind. When both changed, or nothing is known, the later timestamp wins.
 */
export const syncDecision = (localAt: number, remoteAt: number, base: number | undefined): 'same' | 'pull' | 'push' => {
  if (localAt === remoteAt) return 'same';
  if (base !== undefined) {
    const localChanged = localAt !== base;
    const remoteChanged = remoteAt !== base;
    if (remoteChanged && !localChanged) return 'pull';
    if (localChanged && !remoteChanged) return 'push';
  }
  return remoteAt > localAt ? 'pull' : 'push';
};

// --- Writes ---------------------------------------------------------------------------------------

/** The account a local row belongs to (chatStorage tags rows on save). */
const ownerOf = (data: unknown): string | null => {
  const owner = data && typeof data === 'object' ? (data as { ownerUserId?: unknown }).ownerUserId : null;
  return typeof owner === 'string' && owner ? owner.toLowerCase() : null;
};

const isoOf = (ms: number): string => new Date(ms).toISOString();

/**
 * One write of a row that must not take the place of a copy nobody here has read: `seen` is the time of the copy this
 * body grew out of (undefined: there was none). 'moved' when the account holds another one, 'failed' when it was refused.
 */
const writeOver = async (row: { key: string; user_id: string; kind: string; data: unknown; updated_at: string }, seen: number | undefined): Promise<'landed' | 'moved' | 'failed'> => {
  const { data, error } = seen === undefined
    ? await supabase.from(TABLE).upsert(row, { onConflict: 'key', ignoreDuplicates: true }).select('key')
    : await supabase
        .from(TABLE)
        .update({ data: row.data, updated_at: row.updated_at })
        .eq('key', row.key)
        .eq('user_id', row.user_id)
        // The times are kept in whole milliseconds here, whatever the row holds beyond them.
        .gte('updated_at', isoOf(seen))
        .lt('updated_at', isoOf(seen + 1))
        .select('key');
  if (error) {
    if (isMissingTable(error)) available = false;
    return 'failed';
  }
  return (data || []).length ? 'landed' : 'moved';
};

/** Tries before an upload is left to the next sync (another device is writing the same chat right now). */
const WRITE_TRIES = 4;

const sendRow = async (next: PendingPush): Promise<void> => {
  if (!available) return;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  if (ownerOf(next.data) !== user.id.toLowerCase()) return; // another account's row (or untagged): never pushed
  const key = keyFor(next.kind, next.id);
  let at = next.updatedAt || Date.now();
  /** The account now holds exactly this copy: the next sync has nothing to move for this row. */
  const agreed = () => {
    // Deleted while it was on its way: the delete that waits for this save takes out this copy.
    if (removedHere.has(key)) landed.set(key, at);
    else patchSyncBase(user.id, key, at);
  };
  if (removedHere.has(key)) return;
  if (next.kind === 'project') {
    const { error } = await supabase.from(TABLE).upsert({ key, user_id: user.id, kind: next.kind, data: next.data, updated_at: isoOf(at) }, { onConflict: 'key' });
    if (error) {
      if (isMissingTable(error)) available = false;
      return;
    }
    agreed();
    return;
  }
  const mine = next.data as ChatSession;
  let body = mine;
  let seen = next.base;
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    if (removedHere.has(key)) return;
    const outcome = await writeOver({ key, user_id: user.id, kind: next.kind, data: body, updated_at: isoOf(at) }, seen);
    if (outcome === 'failed') return;
    if (outcome === 'landed') {
      agreed();
      // A save waiting behind this one grew out of it.
      const waiting = queued.get(key);
      if (body === mine && waiting && waiting.base === next.base) waiting.base = at;
      if (body !== mine) next.onJoined?.(body);
      return;
    }
    const found = await pullBodies(user.id, [key]);
    const theirs = found?.sessions[0];
    if (!found) return;
    if (!theirs) {
      if (seen === undefined) return; // something holds this key, and it is not ours to read
      seen = undefined; // taken out elsewhere while it was in use here: it goes up again, as a new row
      continue;
    }
    seen = found.updatedAt.get(key) ?? 0;
    at = Math.max(at, seen + 1);
    body = { ...mergeChats(body, theirs), updatedAt: at };
  }
};

// At most one upload per row in flight. A save while one is uploading waits, and only the newest of
// the saves made meanwhile goes up after it (each upload is the whole body: a chat that is saved
// several times in a row, e.g. a calendar card recording each event it adds, costs about two
// uploads instead of one per save). No timer: the next upload starts when the previous one ends.
type PendingPush = {
  kind: 'session' | 'project';
  id: string;
  data: unknown;
  updatedAt?: number;
  /** The time of the account's copy this one grew out of (undefined: none known). */
  base?: number;
  /** Told what the account holds when its copy had moved on and the two were joined. */
  onJoined?: (joined: ChatSession) => void;
  waiters: Array<() => void>;
};
const inFlight = new Map<string, Promise<void>>();
const queued = new Map<string, PendingPush>();
/** Rows this page took out: an upload still on its way does not bring them back. */
const removedHere = new Set<string>();
/** The time of the copy a save left in the account although its row was deleted while it was on its way. */
const landed = new Map<string, number>();

const drain = (key: string): void => {
  const run = (async () => {
    for (;;) {
      const next = queued.get(key);
      if (!next) break;
      queued.delete(key);
      try {
        await sendRow(next);
      } catch {
        /* best effort, as before: the next sync moves it */
      } finally {
        for (const done of next.waiters) done();
      }
    }
  })();
  inFlight.set(key, run);
  void run.finally(() => {
    if (inFlight.get(key) !== run) return;
    inFlight.delete(key);
    // A save that arrived after the loop's last look (before this ran) still goes up.
    if (queued.has(key)) drain(key);
  });
};

const push = (body: Omit<PendingPush, 'waiters'>): Promise<void> => {
  const key = keyFor(body.kind, body.id);
  // In use, or in use again: chatStorage sends no row that was deleted on this page.
  removedHere.delete(key);
  const prev = queued.get(key);
  // Resolves once this body, or a newer one that replaced it, has been sent.
  const sent = new Promise<void>((resolve) => {
    queued.set(key, { ...body, waiters: [...(prev?.waiters ?? []), resolve] });
  });
  if (!inFlight.has(key)) drain(key);
  return sent;
};

/** Send a chat. `onJoined` hears what the account holds when another device had changed it: both, joined. */
export const pushSession = (s: ChatSession, onJoined?: (joined: ChatSession) => void): Promise<void> => {
  const owner = ownerOf(s);
  const base = owner ? readSyncBase(owner)[keyFor('session', s.id)] : undefined;
  return push({ kind: 'session', id: s.id, data: s, updatedAt: s.updatedAt, base: base !== undefined && base < 0 ? undefined : base, onJoined });
};
export const pushProject = (p: ChatProject): Promise<void> => push({ kind: 'project', id: p.id, data: p, updatedAt: p.updatedAt });

/** Rows being taken out of the account right now: one that is brought back waits for it. */
const removals = new Map<string, Promise<void>>();

/**
 * Take a row out of the account. `onFound` is given a chat that is taken out with words this device had not seen, before
 * it goes: Undo has them then, whatever becomes of the delete's own answer.
 */
export const removeRemote = (kind: 'session' | 'project', id: string, owner?: string | null, onFound?: (copy: ChatSession) => void): Promise<void> => {
  const key = keyFor(kind, id);
  const running = removals.get(key);
  // It is being told already: a sync that runs meanwhile finds the mark too.
  if (running && removedHere.has(key)) return running;
  const run = takeOut(kind, id, owner, running, onFound)
    .catch(() => {})
    .then(() => {
      if (removals.get(key) === run) removals.delete(key);
    });
  removals.set(key, run);
  return run;
};

/**
 * A row this page took out may go up again (Undo). Resolves when nothing on its way to the account can take it out any
 * more, so the caller sends it after that.
 */
export const allowBack = async (kind: 'session' | 'project', id: string, owner?: string | null): Promise<void> => {
  const key = keyFor(kind, id);
  removedHere.delete(key);
  if (owner) patchSyncBase(owner, key, null);
  await removals.get(key);
};

const takeOut = async (kind: 'session' | 'project', id: string, owner: string | null | undefined, earlier: Promise<void> | undefined, onFound?: (copy: ChatSession) => void): Promise<void> => {
  const key = keyFor(kind, id);
  const base = owner ? readSyncBase(owner)[key] : undefined;
  /** Deleted before now, when the account could not be told: only the copy that was known then is meant. */
  const late = base !== undefined && base < 0;
  /** The time of the copy to take out (undefined: not known). */
  let at = base === undefined || base === REMOVED_HERE ? undefined : Math.abs(base);
  const mark = (time: number | undefined) => {
    if (owner && removedHere.has(key)) patchSyncBase(owner, key, time ? -time : REMOVED_HERE);
  };
  removedHere.add(key);
  const sending = inFlight.get(key);
  if (!late) mark(sending ? undefined : at);
  // A save still waiting to go up would bring the row back after the delete. One already on its way is let through first,
  // so that the delete finds what it wrote.
  const waiting = queued.get(key);
  if (waiting) {
    queued.delete(key);
    for (const done of waiting.waiters) done();
  }
  await sending;
  await earlier;
  const wrote = landed.get(key);
  if (wrote !== undefined) {
    landed.delete(key);
    at = wrote;
    mark(at);
  }
  if (!available) return;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  // Whatever ends this without `told` leaves the mark, and the next sync says it again.
  const told = () => patchSyncBase(user.id, key, null);
  for (let tries = 0; tries < WRITE_TRIES; tries += 1) {
    if (!removedHere.has(key)) return; // brought back meanwhile
    if (at !== undefined) {
      const { data, error } = await supabase
        .from(TABLE)
        .delete()
        .eq('key', key)
        .eq('user_id', user.id)
        .gte('updated_at', isoOf(at))
        .lt('updated_at', isoOf(at + 1))
        .select('key');
      if (error) {
        if (isMissingTable(error)) available = false;
        return;
      }
      if (data?.length) return told();
    }
    // Another device wrote it since, or it is not there.
    const there = await pullBodies(user.id, [key]);
    if (!there) return;
    const time = there.updatedAt.get(key);
    if (time === undefined) return told();
    if (time === at) return; // a table without the right to delete takes nothing out, and does not say so
    if (late && at !== undefined) {
      removedHere.delete(key);
      return told();
    }
    if (there.sessions[0]) onFound?.(there.sessions[0]);
    at = time;
    mark(at);
  }
};
