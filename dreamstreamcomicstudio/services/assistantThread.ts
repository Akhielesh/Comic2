// The Universal Assistant's conversation, kept outside the component (docs/features/universal-assistant.md § Thread).
//
// App mounts the assistant only on some views (services/assistantChrome.ts): a visit to Chat or to a Comic Studio comic
// unmounts it, and a reload starts the page again. The thread lives here instead: one per identity (the account id, or
// 'guest'), in module memory for this page and mirrored to sessionStorage for a reload in this tab. Every storage read
// and write sits in try/catch: a private window or a full quota only loses the reload, never the thread on screen.
// Anything read back is sanitized; nothing stored is trusted.

import { useCallback, useSyncExternalStore } from 'react';
import type { AssistantMessage } from '../apiTypes';

/** A bubble the app wrote itself (a limit, a busy model, a failure): shown in the thread, never sent to the model. */
export type AssistantLocalKind = 'limit' | 'busy' | 'rate' | 'offline' | 'signin' | 'unavailable' | 'error';

const LOCAL_KINDS: readonly AssistantLocalKind[] = ['limit', 'busy', 'rate', 'offline', 'signin', 'unavailable', 'error'];

export interface AssistantThreadItem {
  id: string;
  role: 'user' | 'model';
  text: string;
  /** The server's canned answer to a question outside the platform's scope. */
  offTopicBlocked?: boolean;
  /** Set on the app's own bubbles. They stay out of the model's history. */
  local?: AssistantLocalKind;
  /** On a local bubble the person may retry: the question it answers. */
  retryText?: string;
  /** A question stopped before its reply (Stop, or leaving the page while it was on its way). */
  stopped?: boolean;
  /** The comic open when the question was asked. Its reply saves there, never into a comic opened later. */
  projectId?: string;
  /** The reply was saved to its comic. */
  saved?: boolean;
}

export interface AssistantThreadProject {
  id: string;
  name: string;
}

export interface AssistantThread {
  items: AssistantThreadItem[];
  /** The comic the last question was asked about (none when no comic was open). */
  project?: AssistantThreadProject;
}

export const ASSISTANT_THREAD_PREFIX = 'ds.assistant.thread.v1.';
export const ASSISTANT_THREAD_LIMITS = {
  /** Bubbles kept (the newest). The model only ever hears the last 24 (the server's cap). */
  items: 80,
  /** Characters kept per bubble. */
  itemChars: 20_000,
  /** Characters one stored thread may take. */
  storedChars: 300_000
} as const;

const EMPTY: AssistantThread = Object.freeze({ items: [] }) as AssistantThread;

/** The store key for an identity: the account id, or 'guest' signed out. */
export const assistantThreadKey = (accountId?: string | null): string => (accountId ? accountId : 'guest');

const memory = new Map<string, AssistantThread>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

/** One stored bubble as a valid item, or null (anything malformed is dropped). */
export const sanitizeAssistantItem = (raw: unknown): AssistantThreadItem | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id, 80);
  const role = r.role === 'user' || r.role === 'model' ? r.role : null;
  const text = str(r.text, ASSISTANT_THREAD_LIMITS.itemChars);
  if (!id || !role || !text.trim()) return null;
  const local = role === 'model' ? LOCAL_KINDS.find((k) => k === r.local) : undefined;
  const retryText = local ? str(r.retryText, ASSISTANT_THREAD_LIMITS.itemChars) : '';
  const projectId = str(r.projectId, 120);
  return {
    id,
    role,
    text,
    ...(r.offTopicBlocked === true && !local ? { offTopicBlocked: true } : {}),
    ...(local ? { local } : {}),
    ...(retryText.trim() ? { retryText } : {}),
    ...(role === 'user' && r.stopped === true ? { stopped: true } : {}),
    ...(projectId ? { projectId } : {}),
    ...(role === 'model' && !local && r.saved === true ? { saved: true } : {})
  };
};

const sanitizeThread = (raw: unknown): AssistantThread => {
  if (!raw || typeof raw !== 'object') return EMPTY;
  const r = raw as { v?: unknown; items?: unknown; project?: unknown };
  if (r.v !== 1 || !Array.isArray(r.items)) return EMPTY;
  const seen = new Set<string>();
  const items: AssistantThreadItem[] = [];
  for (const entry of r.items.slice(-ASSISTANT_THREAD_LIMITS.items)) {
    const item = sanitizeAssistantItem(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  const p = r.project as { id?: unknown; name?: unknown } | undefined;
  const project = p && typeof p.id === 'string' && p.id ? { id: p.id.slice(0, 120), name: str(p.name, 200) } : undefined;
  return items.length ? { items, ...(project ? { project } : {}) } : EMPTY;
};

const load = (key: string): AssistantThread => {
  try {
    const raw = storage()?.getItem(ASSISTANT_THREAD_PREFIX + key);
    if (!raw || raw.length > ASSISTANT_THREAD_LIMITS.storedChars) return EMPTY;
    return sanitizeThread(JSON.parse(raw));
  } catch {
    return EMPTY;
  }
};

const persist = (key: string, thread: AssistantThread) => {
  try {
    const store = storage();
    if (!store) return;
    if (!thread.items.length) {
      store.removeItem(ASSISTANT_THREAD_PREFIX + key);
      return;
    }
    let items = thread.items;
    let raw = JSON.stringify({ v: 1, items, ...(thread.project ? { project: thread.project } : {}) });
    // Too big for one record: keep the newest bubbles that fit (the thread on screen is untouched).
    while (raw.length > ASSISTANT_THREAD_LIMITS.storedChars && items.length > 1) {
      items = items.slice(Math.ceil(items.length / 4));
      raw = JSON.stringify({ v: 1, items, ...(thread.project ? { project: thread.project } : {}) });
    }
    if (raw.length > ASSISTANT_THREAD_LIMITS.storedChars) return;
    store.setItem(ASSISTANT_THREAD_PREFIX + key, raw);
  } catch {
    /* private mode or a full quota: the thread still works for this page */
  }
};

/** This identity's thread (the same object until it changes, as useSyncExternalStore needs). */
export const readAssistantThread = (key: string): AssistantThread => {
  const cached = memory.get(key);
  if (cached) return cached;
  const loaded = load(key);
  memory.set(key, loaded);
  return loaded;
};

/** Change this identity's thread. The newest ASSISTANT_THREAD_LIMITS.items bubbles are kept. */
export const updateAssistantThread = (key: string, change: (thread: AssistantThread) => AssistantThread): AssistantThread => {
  const before = readAssistantThread(key);
  const after = change(before);
  if (after === before) return before;
  const items = after.items.length > ASSISTANT_THREAD_LIMITS.items ? after.items.slice(-ASSISTANT_THREAD_LIMITS.items) : after.items;
  const next: AssistantThread = items.length ? { items, ...(after.project ? { project: after.project } : {}) } : EMPTY;
  memory.set(key, next);
  persist(key, next);
  notify();
  return next;
};

/** Forget this identity's thread (New conversation, Start fresh). */
export const clearAssistantThread = (key: string): void => {
  updateAssistantThread(key, () => EMPTY);
};

/**
 * Keep only the current identity's thread: a sign-out, or another account signing in on this tab, drops the previous
 * account's conversation from memory and from this tab's storage. App calls it once the identity has settled.
 */
export const forgetOtherAssistantThreads = (key: string): void => {
  let changed = false;
  for (const k of [...memory.keys()]) {
    if (k !== key) {
      memory.delete(k);
      changed = true;
    }
  }
  try {
    const store = storage();
    if (store) {
      for (let i = store.length - 1; i >= 0; i--) {
        const k = store.key(i);
        if (k?.startsWith(ASSISTANT_THREAD_PREFIX) && k !== ASSISTANT_THREAD_PREFIX + key) store.removeItem(k);
      }
    }
  } catch {
    /* storage unavailable: memory is already clean */
  }
  if (changed) notify();
};

/** Test helper: empty every thread in memory (storage is the test's own to clear). */
export const resetAssistantThreadsForTests = (): void => {
  memory.clear();
  notify();
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** The thread for one identity, and a way to change it. */
export const useAssistantThread = (key: string): [AssistantThread, (change: (thread: AssistantThread) => AssistantThread) => void] => {
  const thread = useSyncExternalStore(subscribe, () => readAssistantThread(key), () => EMPTY);
  const update = useCallback((change: (thread: AssistantThread) => AssistantThread) => {
    updateAssistantThread(key, change);
  }, [key]);
  return [thread, update];
};

// ── Pure edits ──────────────────────────────────────────────────────────────

/**
 * What the model hears again: answered questions and their replies only. A question goes in only when the next bubble
 * is a real reply; the app's own bubbles (a limit, a busy model, a failure) and stopped or unanswered questions never do.
 */
export const assistantHistoryOf = (items: readonly AssistantThreadItem[]): AssistantMessage[] => {
  const out: AssistantMessage[] = [];
  items.forEach((item, i) => {
    if (item.role === 'model') {
      if (!item.local) out.push({ role: 'model', text: item.text });
      return;
    }
    const next = items[i + 1];
    if (!item.stopped && next?.role === 'model' && !next.local) out.push({ role: 'user', text: item.text });
  });
  return out;
};

/** Mark a question stopped in place (its reply will not come). */
export const markStopped = (thread: AssistantThread, questionId: string): AssistantThread => {
  if (!thread.items.some((m) => m.id === questionId && m.role === 'user' && !m.stopped)) return thread;
  return { ...thread, items: thread.items.map((m) => (m.id === questionId ? { ...m, stopped: true } : m)) };
};

/** Remove bubbles by id (Try again, Ask again). */
export const withoutItems = (thread: AssistantThread, ids: readonly string[]): AssistantThread => {
  const drop = new Set(ids);
  if (!thread.items.some((m) => drop.has(m.id))) return thread;
  return { ...thread, items: thread.items.filter((m) => !drop.has(m.id)) };
};
