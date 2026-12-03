// The Universal Assistant's conversation, kept outside the component (docs/features/universal-assistant.md § Thread).
//
// App mounts the assistant only on some views (services/assistantChrome.ts): a visit to Chat or to a Comic Studio comic
// unmounts it, and a reload starts the page again. The thread lives here instead: one per identity (the account id, or
// 'guest'), in a per-identity store (services/identityStore.ts: module memory for this page, mirrored to sessionStorage
// for a reload in this tab, every storage call in try/catch). Anything read back is sanitized; nothing stored is trusted.

import { useCallback, useSyncExternalStore } from 'react';
import type { AssistantMessage } from '../apiTypes';
import { createIdentityStore } from './identityStore';
import { IDENTITY_RECORDS, identityKey } from './sessionIdentity';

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

export const ASSISTANT_THREAD_PREFIX = IDENTITY_RECORDS.assistantThread;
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
export const assistantThreadKey = identityKey;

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

/**
 * A thread read back from this tab is on a new page, where no request from it can still answer: a question with no
 * reply after it (the page reloaded, or the tab came back, while it was on its way) says "Stopped" in place, with
 * Ask again, instead of waiting for good.
 */
const settleUnanswered = (items: AssistantThreadItem[]): AssistantThreadItem[] =>
  items.map((m, i) => (m.role === 'user' && !m.stopped && items[i + 1]?.role !== 'model' ? { ...m, stopped: true } : m));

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
  return items.length ? { items: settleUnanswered(items), ...(project ? { project } : {}) } : EMPTY;
};

const encodeThread = (thread: AssistantThread): string | null => {
  if (!thread.items.length) return null;
  const record = (items: AssistantThreadItem[]) => JSON.stringify({ v: 1, items, ...(thread.project ? { project: thread.project } : {}) });
  let items = thread.items;
  let raw = record(items);
  // Too big for one record: keep the newest bubbles that fit (the thread on screen is untouched).
  while (raw.length > ASSISTANT_THREAD_LIMITS.storedChars && items.length > 1) {
    items = items.slice(Math.ceil(items.length / 4));
    raw = record(items);
  }
  return raw.length > ASSISTANT_THREAD_LIMITS.storedChars ? null : raw;
};

const threads = createIdentityStore<AssistantThread>('assistantThread', {
  empty: EMPTY,
  maxChars: ASSISTANT_THREAD_LIMITS.storedChars,
  decode: sanitizeThread,
  encode: encodeThread
});

/** This identity's thread (the same object until it changes, as useSyncExternalStore needs). */
export const readAssistantThread = (key: string): AssistantThread => threads.read(key);

/** Change this identity's thread. The newest ASSISTANT_THREAD_LIMITS.items bubbles are kept. */
export const updateAssistantThread = (key: string, change: (thread: AssistantThread) => AssistantThread): AssistantThread => {
  const before = threads.read(key);
  const after = change(before);
  if (after === before) return before;
  const items = after.items.length > ASSISTANT_THREAD_LIMITS.items ? after.items.slice(-ASSISTANT_THREAD_LIMITS.items) : after.items;
  const next: AssistantThread = items.length ? { items, ...(after.project ? { project: after.project } : {}) } : EMPTY;
  threads.write(key, next);
  return next;
};

/** Forget this identity's thread (New conversation, Start fresh). */
export const clearAssistantThread = (key: string): void => {
  updateAssistantThread(key, () => EMPTY);
};

/** Test helper: empty every thread in memory, as a reload does (storage is the test's own to clear). */
export const resetAssistantThreadsForTests = (): void => threads.resetForTests();

/** The thread for one identity, and a way to change it. */
export const useAssistantThread = (key: string): [AssistantThread, (change: (thread: AssistantThread) => AssistantThread) => void] => {
  const thread = useSyncExternalStore(threads.subscribe, () => threads.read(key), () => EMPTY);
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
