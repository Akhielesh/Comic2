// Never lose a draft (G20; docs/features/composer-drafts.md): what someone has written in a message box, and the files
// they added to it, outlives the box. A visit to another page, a switch to another chat or comic, a phone sheet that
// closes, a reload or a full-page jump to Settings all come back to the same words.
//
// One store for every message box (the Comic Director's box and its phone Ask sheet, an options card's own answer,
// Chat, the floating assistant). A draft belongs to an owner (the account id, or 'guest' signed out:
// sessionIdentity.identityKey), a surface and the conversation it is for (a comic, a chat, a card).
//
//  - Module memory holds the one copy every box renders (useSyncExternalStore, one slot per draft). A box that mounts
//    again, a second box on the same slot and a send that answers late all read and write that copy, so a sent file can
//    never come back as a second copy beside the one that went. Attachments, with their bytes, live here for this page
//    only.
//  - This tab's sessionStorage keeps one record per owner (IDENTITY_RECORDS.composerDrafts + owner): per draft its
//    text, when it last changed, the seeds already placed in it, and per attachment only its id, its name and, for a
//    photo already in a comic's inbox, that inbox path. Never bytes. Saves wait for a pause in typing and also run when
//    the page is hidden or left (pagehide, visibilitychange). Every storage call is in try/catch: a private window or a
//    full quota keeps the drafts on screen and drops the oldest from storage first.
//  - After a reload a surface rebuilds what it can from those refs (a Comic Studio photo still in the inbox); the rest
//    are named in `lost`, and the box says so once (draftLostNotice).
//  - A draft clears when its box sends it (the box takes out exactly what went), after seven days without an edit, and
//    when the identity changes: sessionIdentity.forgetOtherIdentities drops the other owners' drafts from memory and
//    storage, and a late write for an owner who left is ignored.
//  - No timer here calls the network: the only timer is the local save.

import { createContext, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { IDENTITY_RECORDS, onForgetOtherIdentities } from './sessionIdentity';

export const COMPOSER_DRAFTS_PREFIX = IDENTITY_RECORDS.composerDrafts;

export const DRAFT_LIMITS = {
  /** A draft nobody edited for this long is gone. */
  maxAgeMs: 7 * 24 * 60 * 60 * 1000,
  /** The pause in typing before a save. */
  saveDelayMs: 400,
  /** Characters one owner's stored record may take (the newest drafts that fit are kept). */
  storedChars: 1_000_000,
  /** Attachment refs kept per draft. */
  refs: 16,
  /** Seed ids remembered per draft. */
  seeds: 20
} as const;

/**
 * Which box: the Comic Director's docked box, its phone "Ask the Director" sheet (its own slot: each box has its own
 * upload pipeline), an options card's typed answer, a Chat conversation, the floating assistant.
 */
export type DraftSurface = 'director' | 'director-ask' | 'director-answer' | 'chat' | 'assistant';

export interface DraftScope {
  /** sessionIdentity.identityKey: the account id, or 'guest'. */
  owner: string;
  surface: DraftSurface;
  /** The conversation the draft is for: a comic id, a chat id, `comicId:cardId`, 'thread'. */
  id: string;
}

/** What storage keeps of an attachment: never its bytes. */
export interface DraftRef {
  id: string;
  name: string;
  /** A photo already in a comic's inbox (the server has it; the box can show and send it by path). */
  inboxPath?: string;
  /** That inbox copy was stored by this box (taking the photo out of the draft deletes it); a reused one never is. */
  owned?: true;
}

/** An attachment that could not come back with its draft, by name. */
export interface DraftLoss {
  name: string;
  /** 'reload': the page reloaded and its bytes are never stored; 'upload': it was still uploading when the box closed. */
  why: 'reload' | 'upload';
}

export interface ComposerDraft<A> {
  text: string;
  attachments: A[];
  /** Seeds (a new comic's idea, the assistant's notes for the Director) already placed in this draft, by id. */
  seeds: string[];
  /** Attachments that did not come back; the box says so once and clears this. */
  lost: DraftLoss[];
  /** Sent from the box, but still waiting its turn there. Stored in front of the words, so a reload brings both back. */
  waiting?: { text: string; attachments: A[] };
  /** Last change (ms); 0 for an empty draft. */
  at: number;
}

/** How a surface's attachments go to storage and back. `fromRef` returns null for one it cannot rebuild. */
export interface DraftCodec<A> {
  toRef(attachment: A): DraftRef | null;
  fromRef(ref: DraftRef): A | null;
}

export interface ComposerDraftHandle<A> {
  draft: ComposerDraft<A>;
  setText(next: string | ((previous: string) => string)): void;
  setAttachments(next: A[] | ((previous: A[]) => A[])): void;
  /** Change several fields at once (return the same object for no change). */
  update(fn: (draft: ComposerDraft<A>) => ComposerDraft<A>): void;
  clearLost(): void;
}

/** The owner of the drafts below: Comic Studio and Chat provide it (identityKey of the signed-in account). */
export const DraftOwnerContext = createContext<string | undefined>(undefined);

// ── Store ────────────────────────────────────────────────────────────────────

type Entry = ComposerDraft<unknown>;
interface StoredSlot {
  text: string;
  at: number;
  seeds: string[];
  attachments: DraftRef[];
}

const SEP = '\u0001';
/** A box with no owner (a test, the QA scenes): memory only, gone with the box. */
const LOCAL = '\u0000local';
const EMPTY: Entry = Object.freeze({ text: '', attachments: Object.freeze([]) as unknown[], seeds: Object.freeze([]) as string[], lost: Object.freeze([]) as DraftLoss[], at: 0 }) as Entry;

const memory = new Map<string, Entry>();
/** Stored drafts not read yet, by owner then slot (they move to memory on first read). */
const stored = new Map<string, Map<string, StoredSlot>>();
const loadedOwners = new Set<string>();
const codecs = new Map<string, { current?: DraftCodec<unknown> }>();
const listeners = new Map<string, Set<() => void>>();
const dirty = new Set<string>();
/** Set by the identity sweep: writes for anyone else are a late answer for an owner who left, and are ignored. */
let activeOwner: string | undefined;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycleBound = false;
let localSeq = 0;

const slotOf = (scope: DraftScope) => `${scope.surface}:${scope.id}`;
const keyOf = (scope: DraftScope) => `${scope.owner}${SEP}${slotOf(scope)}`;
const split = (key: string): { owner: string; slot: string } => {
  const at = key.indexOf(SEP);
  return { owner: key.slice(0, at), slot: key.slice(at + 1) };
};
const isLocal = (key: string) => key.startsWith(LOCAL + SEP);
const ownerAllowed = (owner: string) => owner === LOCAL || activeOwner === undefined || owner === activeOwner;
const expired = (at: number, now = Date.now()) => at > 0 && now - at > DRAFT_LIMITS.maxAgeMs;
const isBlank = (e: Entry) => !e.text && !e.attachments.length && !e.seeds.length && !e.lost.length && !e.waiting;

const session = (): Storage | null => {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

const strings = (raw: unknown, max: number, chars: number): string[] =>
  Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string' && !!s).slice(0, max).map((s) => s.slice(0, chars)) : [];

const sanitizeRef = (raw: unknown): DraftRef | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id) return null;
  const name = typeof r.name === 'string' && r.name ? r.name.slice(0, 200) : 'Attachment';
  const inboxPath = typeof r.inboxPath === 'string' && r.inboxPath ? r.inboxPath.slice(0, 400) : undefined;
  return { id: r.id.slice(0, 120), name, ...(inboxPath ? { inboxPath, ...(r.owned === true ? { owned: true as const } : {}) } : {}) };
};

const sanitizeSlot = (raw: unknown, now: number): StoredSlot | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const at = typeof r.at === 'number' && Number.isFinite(r.at) ? r.at : 0;
  if (!at || expired(at, now)) return null;
  const text = typeof r.text === 'string' ? r.text : '';
  const attachments = Array.isArray(r.attachments) ? r.attachments.map(sanitizeRef).filter((x): x is DraftRef => !!x).slice(0, DRAFT_LIMITS.refs) : [];
  const seeds = strings(r.seeds, DRAFT_LIMITS.seeds, 120);
  if (!text && !attachments.length && !seeds.length) return null;
  return { text, at, seeds, attachments };
};

/** Read one owner's stored record once per page (anything malformed or expired reads as nothing). */
const loadOwner = (owner: string): void => {
  if (owner === LOCAL || loadedOwners.has(owner)) return;
  loadedOwners.add(owner);
  const slots = new Map<string, StoredSlot>();
  try {
    const raw = session()?.getItem(COMPOSER_DRAFTS_PREFIX + owner);
    if (raw && raw.length <= DRAFT_LIMITS.storedChars * 2) {
      const parsed = JSON.parse(raw) as { v?: unknown; drafts?: unknown };
      if (parsed && parsed.v === 1 && parsed.drafts && typeof parsed.drafts === 'object') {
        const now = Date.now();
        for (const [slot, value] of Object.entries(parsed.drafts as Record<string, unknown>)) {
          const clean = sanitizeSlot(value, now);
          if (clean) slots.set(slot, clean);
        }
      }
    }
  } catch {
    /* unreadable storage: nothing to restore */
  }
  stored.set(owner, slots);
};

const notify = (key: string) => listeners.get(key)?.forEach((fn) => fn());

const readEntry = (key: string): Entry => {
  const hit = memory.get(key);
  const { owner, slot } = split(key);
  if (hit) {
    if (!expired(hit.at)) return hit;
    memory.delete(key);
    markDirty(owner);
    return EMPTY;
  }
  if (owner === LOCAL || !ownerAllowed(owner)) return EMPTY;
  loadOwner(owner);
  const raw = stored.get(owner)?.get(slot);
  if (!raw) return EMPTY;
  stored.get(owner)?.delete(slot);
  const codec = codecs.get(key)?.current;
  const attachments: unknown[] = [];
  const lost: DraftLoss[] = [];
  for (const ref of raw.attachments) {
    let back: unknown = null;
    try {
      back = codec ? codec.fromRef(ref) : null;
    } catch {
      back = null;
    }
    if (back) attachments.push(back);
    else lost.push({ name: ref.name, why: 'reload' });
  }
  const entry: Entry = { text: raw.text, attachments, seeds: raw.seeds, lost, at: raw.at };
  memory.set(key, entry);
  return entry;
};

const writeEntry = (key: string, next: Entry): void => {
  const { owner, slot } = split(key);
  if (!ownerAllowed(owner)) return;
  if (owner !== LOCAL) {
    loadOwner(owner);
    stored.get(owner)?.delete(slot);
  }
  if (isBlank(next)) memory.delete(key);
  else memory.set(key, next);
  markDirty(owner);
  notify(key);
};

const refsOf = (key: string, entry: Entry): DraftRef[] => {
  const codec = codecs.get(key)?.current;
  const out: DraftRef[] = [];
  for (const a of [...(entry.waiting?.attachments ?? []), ...entry.attachments]) {
    let ref: DraftRef | null = null;
    try {
      if (codec) ref = codec.toRef(a);
      else {
        const r = a as { id?: unknown; name?: unknown };
        ref = typeof r.id === 'string' ? { id: r.id, name: typeof r.name === 'string' ? r.name : 'Attachment' } : null;
      }
    } catch {
      ref = null;
    }
    const clean = sanitizeRef(ref);
    if (clean) out.push(clean);
  }
  return out.slice(0, DRAFT_LIMITS.refs);
};

/** Write the owners' records now (the pause in typing ended, or the page is going away). */
export const flushComposerDrafts = (): void => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const store = session();
  const owners = [...dirty];
  dirty.clear();
  if (!store) return;
  const now = Date.now();
  for (const owner of owners) {
    if (owner === LOCAL || !ownerAllowed(owner)) continue;
    const slots: Array<[string, StoredSlot]> = [];
    for (const [key, entry] of memory) {
      const where = split(key);
      if (where.owner !== owner || expired(entry.at, now)) continue;
      const attachments = refsOf(key, entry);
      const text = [entry.waiting?.text, entry.text].filter(Boolean).join('\n\n');
      if (!text && !attachments.length && !entry.seeds.length) continue;
      slots.push([where.slot, { text, at: entry.at || now, seeds: entry.seeds.slice(-DRAFT_LIMITS.seeds), attachments }]);
    }
    for (const [slot, raw] of stored.get(owner) ?? []) if (!expired(raw.at, now)) slots.push([slot, raw]);
    // Newest first; a record past the cap keeps the newest drafts that fit (one too big for storage stays on screen).
    slots.sort((a, b) => b[1].at - a[1].at);
    let budget = DRAFT_LIMITS.storedChars;
    let kept = slots.filter(([slot, raw]) => {
      const size = slot.length + JSON.stringify(raw).length + 4;
      if (size > budget) return false;
      budget -= size;
      return true;
    });
    const key = COMPOSER_DRAFTS_PREFIX + owner;
    for (;;) {
      try {
        if (!kept.length) store.removeItem(key);
        else store.setItem(key, JSON.stringify({ v: 1, drafts: Object.fromEntries(kept) }));
        break;
      } catch {
        // A full quota: keep the newer half and try again (the drafts on screen are untouched).
        if (!kept.length) break;
        kept = kept.slice(0, Math.floor(kept.length / 2));
      }
    }
  }
};

const bindLifecycle = (): void => {
  if (lifecycleBound || typeof window === 'undefined') return;
  lifecycleBound = true;
  window.addEventListener('pagehide', flushComposerDrafts);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushComposerDrafts();
    });
  }
};

function markDirty(owner: string): void {
  if (owner === LOCAL) return;
  dirty.add(owner);
  bindLifecycle();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushComposerDrafts, DRAFT_LIMITS.saveDelayMs);
}

// A sign-out, or another account on this tab: the other owners' drafts leave memory (the sweep clears their storage),
// and nothing written for them later is kept.
onForgetOtherIdentities((keep) => {
  activeOwner = keep;
  const touched: string[] = [];
  for (const key of [...memory.keys()]) {
    const { owner } = split(key);
    if (owner !== LOCAL && owner !== keep) {
      memory.delete(key);
      touched.push(key);
    }
  }
  for (const owner of [...stored.keys()]) if (owner !== keep) stored.delete(owner);
  for (const owner of [...loadedOwners]) if (owner !== keep) loadedOwners.delete(owner);
  for (const owner of [...dirty]) if (owner !== keep) dirty.delete(owner);
  touched.forEach(notify);
});

/** A draft as it is now (a non-React reader). */
export const readComposerDraft = <A = unknown>(scope: DraftScope): ComposerDraft<A> => readEntry(keyOf(scope)) as ComposerDraft<A>;

/** Change a draft from outside its box: a question of the reader that comes back to it (services/reader/waitingAsks.ts). */
export const changeComposerDraft = <A = unknown>(scope: DraftScope, change: (draft: ComposerDraft<A>) => ComposerDraft<A>): void => {
  const key = keyOf(scope);
  writeEntry(key, { ...(change(readEntry(key) as ComposerDraft<A>) as Entry), at: Date.now() });
};

/** Forget a draft (its chat was deleted). */
export const dropComposerDraft = (scope: DraftScope): void => {
  const key = keyOf(scope);
  const { owner, slot } = split(key);
  loadOwner(owner);
  stored.get(owner)?.delete(slot);
  if (!memory.has(key)) {
    markDirty(owner);
    return;
  }
  writeEntry(key, EMPTY);
};

/** Test-only: forget every draft (module memory outlives a test's renders; tests/setup.ts calls this). */
export const __resetComposerDraftsForTests = (): void => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  memory.clear();
  stored.clear();
  loadedOwners.clear();
  codecs.clear();
  dirty.clear();
  activeOwner = undefined;
  try {
    const store = session();
    for (let i = (store?.length ?? 0) - 1; i >= 0; i--) {
      const k = store?.key(i);
      if (k?.startsWith(COMPOSER_DRAFTS_PREFIX)) store?.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
};

/** Test-only: what a reload leaves (the page is left, so the drafts are saved; then module memory is gone). */
export const __reloadComposerDraftsForTests = (): void => {
  flushComposerDrafts();
  memory.clear();
  stored.clear();
  loadedOwners.clear();
  codecs.clear();
  activeOwner = undefined;
};

if (import.meta.env.MODE === 'test') {
  (globalThis as { __resetComposerDraftsForTests?: () => void }).__resetComposerDraftsForTests = __resetComposerDraftsForTests;
}

// ── Words ────────────────────────────────────────────────────────────────────

/** An earlier prefill: the box's text right after it went in, and the words it added. */
export interface PlacedPrefill {
  text: string;
  add: string;
}

/**
 * Put words in a draft without losing what is there: after the draft, on a new line (a blank line between). The same
 * words already at the end are not added twice. `last` is the prefill placed before: while the draft is still exactly
 * as it left it (nobody typed), a new prefill takes that one's place instead of stacking under it ("Change page 2: "
 * then "Change page 3: "), and the person's own words before it stay.
 */
export const withPrefill = (draft: string, add: string, last?: PlacedPrefill | null): string => {
  if (!add) return draft;
  let base = draft;
  if (last && last.add && draft === last.text && draft.endsWith(last.add)) base = draft.slice(0, draft.length - last.add.length);
  if (!base.trim()) return add;
  const head = base.replace(/\s+$/, '');
  const tail = add.replace(/\s+$/, '');
  if (tail && head.endsWith(tail)) return base;
  return `${head}\n\n${add}`;
};

/** What a box remembers after a prefill (null when the words did not land at the end, or were the person's own). */
export const placedPrefill = (text: string, add: string): PlacedPrefill | null => (add && text.endsWith(add) ? { text, add } : null);

const short = (name: string) => (name.length > 60 ? `${name.slice(0, 57)}…` : name);

/** The box's one line about attachments that did not come back, or null. */
export const draftLostNotice = (lost: readonly DraftLoss[]): string | null => {
  if (!lost.length) return null;
  const upload = lost.filter((l) => l.why === 'upload');
  const reload = lost.filter((l) => l.why === 'reload');
  const parts: string[] = [];
  if (upload.length === 1) parts.push(`“${short(upload[0].name)}” was still uploading when you left. Add it again.`);
  else if (upload.length > 1) parts.push(`${upload.length} photos were still uploading when you left. Add them again.`);
  if (reload.length === 1) parts.push(`“${short(reload[0].name)}” wasn’t kept when the page reloaded. Add it again.`);
  else if (reload.length > 1) parts.push(`${reload.length} attachments weren’t kept when the page reloaded. Add them again.`);
  return parts.join(' ');
};

// ── Hook ─────────────────────────────────────────────────────────────────────

/**
 * The draft for one box. With no scope (no owner known) the box gets a slot of its own in memory that goes with it, as
 * plain component state would. `initialText` is put in the draft on the first render (after anything already there),
 * so a box handed a first draft renders filled from its first frame.
 */
export function useComposerDraft<A = never>(
  scope: DraftScope | null | undefined,
  codec?: DraftCodec<A>,
  opts?: { initialText?: string }
): ComposerDraftHandle<A> {
  const localKey = useRef<string | null>(null);
  if (!scope && !localKey.current) localKey.current = `${LOCAL}${SEP}${(localSeq += 1)}`;
  const key = scope ? keyOf(scope) : (localKey.current as string);

  // The latest codec, readable from the store (a reload's first read, and every save, even after the box went away).
  const codecRef = useRef<DraftCodec<unknown> | undefined>(codec as DraftCodec<unknown> | undefined);
  codecRef.current = codec as DraftCodec<unknown> | undefined;
  if (codecs.get(key) !== codecRef) codecs.set(key, codecRef);

  const seededFor = useRef<string | null>(null);
  if (opts?.initialText && seededFor.current !== key) {
    seededFor.current = key;
    const current = readEntry(key);
    const text = withPrefill(current.text, opts.initialText);
    // During render: the slot changes before anything reads it for this frame, so no one needs telling.
    if (text !== current.text && ownerAllowed(split(key).owner)) {
      memory.set(key, { ...current, text, at: Date.now() });
      markDirty(split(key).owner);
    }
  }

  const subscribe = useCallback(
    (fn: () => void) => {
      const set = listeners.get(key) ?? new Set<() => void>();
      set.add(fn);
      listeners.set(key, set);
      return () => {
        set.delete(fn);
        if (!set.size) listeners.delete(key);
      };
    },
    [key]
  );
  const getSnapshot = useCallback(() => readEntry(key), [key]);
  const draft = useSyncExternalStore(subscribe, getSnapshot, getSnapshot) as ComposerDraft<A>;

  // A box of its own goes with the box (a microtask later, so a remount in the same commit keeps it). Writes to it after
  // that are dropped; a scoped draft takes writes at any time (a send that answers after the box closed).
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (!isLocal(key)) return;
      queueMicrotask(() => {
        if (listeners.get(key)?.size) return;
        memory.delete(key);
        codecs.delete(key);
      });
    };
  }, [key]);

  const update = useCallback(
    (fn: (d: ComposerDraft<A>) => ComposerDraft<A>) => {
      if (isLocal(key) && !alive.current) return;
      const current = readEntry(key) as ComposerDraft<A>;
      const next = fn(current);
      if (next === current) return;
      writeEntry(key, { ...(next as Entry), at: Date.now() });
    },
    [key]
  );
  const setText = useCallback(
    (next: string | ((previous: string) => string)) =>
      update((d) => {
        const text = typeof next === 'function' ? next(d.text) : next;
        return text === d.text ? d : { ...d, text };
      }),
    [update]
  );
  const setAttachments = useCallback(
    (next: A[] | ((previous: A[]) => A[])) =>
      update((d) => {
        const attachments = typeof next === 'function' ? next(d.attachments) : next;
        return attachments === d.attachments ? d : { ...d, attachments };
      }),
    [update]
  );
  const clearLost = useCallback(() => update((d) => (d.lost.length ? { ...d, lost: [] } : d)), [update]);

  return useMemo(() => ({ draft, setText, setAttachments, update, clearLost }), [draft, setText, setAttachments, update, clearLost]);
}
