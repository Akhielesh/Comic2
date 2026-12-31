// Chat work that outlives one mounted chat view (CHAT-0, nav V.3-d).
//
// Chat Studio unmounts on every view switch (App.tsx keeps one heavy surface mounted). A reply that
// is still streaming keeps running in the background and must land in IndexedDB, and a chat view
// mounted again meanwhile must (a) know the chat is still busy, so its composer shows Stop instead
// of letting a second send race the first, and (b) see the reply arrive, so its next edit does not
// save a stale copy over it. Component state cannot do either: it dies with the view.
//
// This module is that shared memory, scoped to the page (never persisted, never sent anywhere):
//  - which chats are generating, with the AbortController that stops each one;
//  - the newest in-memory copy of every chat written recently ("hot" sessions), so whichever view is
//    mounted — or none — reads and writes the same copy. Every write in AIChatPlatform goes through
//    here and then to IndexedDB, outside any React updater;
//  - which artifact writes (a calendar Confirm) are in flight, so a remounted card shows "Adding…"
//    instead of offering the write again;
//  - what each running answer is doing (its model, stage, attempts): heard only by the line that shows it, so a new
//    stage never re-renders the chat list or the platform;
//  - which chats got an answer the person has not seen yet (notify NF-3: Chat's list shows an ink dot until the
//    chat is opened). Page scope only: a reload forgets them, like the rest of this module.
// Hot copies are kept only while they can matter: while a chat view is mounted (up to
// HOT_SESSION_LIMIT idle chats), and after the last view unmounts only for chats with work still in
// flight (a reply streaming, a calendar write). The rest is dropped then, so leaving Chat Studio does
// not keep megabytes of chats in memory; a late write on a dropped chat reads it from IndexedDB.
// Subscribers (useSyncExternalStore) are told about every change. Nothing here touches the network
// or a timer.

import type { ChatSession } from './chatStorage';
import type { ChatAttempt, ChatFailureCode, ChatPhase } from '../shared/chatStream';
import type { TurnLink } from './turnStream';

type Listener = () => void;

/** How many idle (not generating) chats stay hot. Generating chats are always kept. */
export const HOT_SESSION_LIMIT = 8;

const controllers = new Map<string, AbortController>();
/** Insertion order = recency (oldest first). */
const hot = new Map<string, ChatSession>();
const artifactWrites = new Set<string>();
/** Chats with an answer that landed while the person was not looking at them. */
const unseen = new Set<string>();
const listeners = new Set<Listener>();
/** Chat views mounted now (retainChatView). */
let views = 0;
/** Chats with a read-modify-write in flight outside any view (holdHotSession), by count. */
const holds = new Map<string, number>();

let version = 0;
let streamingSnapshot: ReadonlySet<string> = new Set();
let unseenSnapshot: ReadonlySet<string> = new Set();

const emit = () => {
  version += 1;
  for (const fn of Array.from(listeners)) {
    try {
      fn();
    } catch {
      /* a listener never breaks a write */
    }
  }
};

const refreshStreaming = () => {
  streamingSnapshot = new Set(controllers.keys());
};

/** Subscribe to every change (busy set, hot sessions, artifact writes). Returns the unsubscribe. */
export const subscribeChatStreams = (fn: Listener): (() => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** A number that changes with every change (a cheap useSyncExternalStore snapshot). */
export const getChatStreamsVersion = (): number => version;

// --- Generating chats ----------------------------------------------------------------------------

/** A generation started for this chat. */
export const beginStream = (sessionId: string, controller: AbortController): void => {
  controllers.set(sessionId, controller);
  refreshStreaming();
  emit();
};

/** The generation driven by `controller` ended (a newer one for the same chat is left alone). */
export const endStream = (sessionId: string, controller: AbortController): void => {
  if (controllers.get(sessionId) !== controller) return;
  controllers.delete(sessionId);
  refreshStreaming();
  trimHot();
  emit();
};

/** True while a reply for this chat is being generated, whichever view started it. */
export const isStreaming = (sessionId: string): boolean => controllers.has(sessionId);

/** The ids of every chat generating now. The same Set until something changes (snapshot-safe). */
export const streamingIds = (): ReadonlySet<string> => streamingSnapshot;

/** Why a stream ended when nobody asked for its answer to stop: the account left this page. */
const LEFT = new DOMException('The account left this page.', 'AbortError');

/**
 * Whether the stream ended because the account left this page. An answer this page only joined is then let go of, not
 * stopped: the device that asked for it is still waiting.
 */
export const endedByLeaving = (signal: AbortSignal): boolean => signal.aborted && signal.reason === LEFT;

/** Stop this chat's generation (Stop, or the chat was deleted). */
export const abortStream = (sessionId: string, reason?: DOMException): void => {
  const controller = controllers.get(sessionId);
  if (!controller) return;
  controllers.delete(sessionId);
  refreshStreaming();
  try {
    controller.abort(reason);
  } catch {
    /* already aborted */
  }
  emit();
};

/**
 * Stop every running answer: the person signed out or another account took over. An answer belongs to the account that
 * asked, so it neither runs on nor lands in another account's chats.
 */
export const stopAllStreams = (): void => {
  for (const id of Array.from(controllers.keys())) abortStream(id, LEFT);
  for (const controller of Array.from(elsewhere)) controller.abort(LEFT);
};

/** Answers that belong to no chat (a recipe's run, a board's quick question): they end with the account too. */
const elsewhere = new Set<AbortController>();

/** Tell stopAllStreams about such an answer. Returns the end of it. */
export const beginStreamElsewhere = (controller: AbortController): (() => void) => {
  elsewhere.add(controller);
  return () => void elsewhere.delete(controller);
};

// --- Stops on their way to the server --------------------------------------------------------------

/** How long signing out waits for its stops to be heard. */
export const STOP_HEARD_MS = 1_500;
const stopping = new Set<Promise<unknown>>();

/** The server is being told to end an answer (services/turnStream.ts stopChatTurn). */
export const noteStopping = (said: Promise<unknown>): void => {
  stopping.add(said);
  const over = () => stopping.delete(said);
  said.then(over, over);
};

/**
 * Wait until the server heard every stop, at most STOP_HEARD_MS; null when none is on its way. It ends an answer only for
 * the person it belongs to, so a sign-out that overtook the stop would let the answer run on, on that person's usage.
 */
export const stopsHeard = (): Promise<unknown> | null =>
  stopping.size ? Promise.race([Promise.allSettled([...stopping]), new Promise((r) => setTimeout(r, STOP_HEARD_MS))]) : null;

// --- Hot sessions --------------------------------------------------------------------------------

/** True while a write may still arrive for this chat: a reply streaming, an artifact write, a held save. */
const hasWorkInFlight = (id: string): boolean => {
  if (controllers.has(id) || holds.has(id)) return true;
  const prefix = `${id}:`;
  for (const key of artifactWrites) if (key.startsWith(prefix)) return true;
  return false;
};

const trimHot = () => {
  // No chat view mounted: keep only the chats a write may still arrive for.
  const limit = views > 0 ? HOT_SESSION_LIMIT : 0;
  let idle = 0;
  for (const id of hot.keys()) if (!hasWorkInFlight(id)) idle += 1;
  if (idle <= limit) return;
  for (const id of Array.from(hot.keys())) {
    if (idle <= limit) break;
    if (hasWorkInFlight(id)) continue;
    hot.delete(id);
    idle -= 1;
  }
};

/**
 * A chat view mounted. Returns its release: when the last view goes, idle hot copies are dropped
 * (chats with a reply or an artifact write in flight stay until it ends).
 */
export const retainChatView = (): (() => void) => {
  views += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    views = Math.max(0, views - 1);
    trimHot();
  };
};

/** The newest in-memory copy of a chat written this page session, if it is still kept. */
export const getHotSession = (id: string): ChatSession | undefined => hot.get(id);

/** Every kept chat copy (oldest write first). */
export const hotSessions = (): ChatSession[] => Array.from(hot.values());

/**
 * Record the newest copy of a chat and tell every subscriber. `notify: false` records it silently
 * (a view mirroring a change it already shows).
 */
export const putHotSession = (session: ChatSession, opts: { notify?: boolean } = {}): void => {
  const prev = hot.get(session.id);
  if (prev === session && opts.notify === false) return;
  hot.delete(session.id); // re-insert: most recent last
  hot.set(session.id, session);
  trimHot();
  if (opts.notify !== false && prev !== session) emit();
};

/** Forget a chat (it was deleted): no view may bring it back from here. */
export const dropHotSession = (id: string): void => {
  if (!hot.delete(id)) return;
  emit();
};

/**
 * Keep this chat's hot copy while a change to it is saved outside any view (read from IndexedDB,
 * changed, written back), so a second late change made meanwhile builds on the first instead of on
 * the stored copy. Returns the release.
 */
export const holdHotSession = (id: string): (() => void) => {
  holds.set(id, (holds.get(id) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (holds.get(id) ?? 1) - 1;
    if (left > 0) holds.set(id, left);
    else holds.delete(id);
    trimHot();
  };
};

// --- In-flight artifact writes (calendar Confirm / Add all) --------------------------------------

/** The key of one artifact on one turn: `${sessionId}:${turnId}:${artifactKey}`. */
export const artifactWriteKey = (sessionId: string, turnId: string, artifactKey: string): string =>
  `${sessionId}:${turnId}:${artifactKey}`;

export const beginArtifactWrite = (key: string): void => {
  if (artifactWrites.has(key)) return;
  artifactWrites.add(key);
  emit();
};

export const endArtifactWrite = (key: string): void => {
  if (!artifactWrites.delete(key)) return;
  trimHot();
  emit();
};

export const isArtifactWriteInFlight = (key: string): boolean => artifactWrites.has(key);

// --- Answers not seen yet (the "new answer" dot) ---------------------------------------------------

/** An answer landed in this chat while the person was not looking at it. */
export const markAnswerUnseen = (sessionId: string): void => {
  if (!sessionId || unseen.has(sessionId)) return;
  unseen.add(sessionId);
  unseenSnapshot = new Set(unseen);
  emit();
};

/** The person opened (or came back to) this chat. */
export const markAnswerSeen = (sessionId: string): void => {
  if (!unseen.delete(sessionId)) return;
  unseenSnapshot = new Set(unseen);
  emit();
};

/** The chats with an unseen answer. The same Set until something changes (snapshot-safe). */
export const unseenAnswerIds = (): ReadonlySet<string> => unseenSnapshot;

// --- What a running answer is doing ----------------------------------------------------------------

/** The live facts of one running answer (components/chat/turnStage.ts turns them into words). Never saved. */
export interface TurnLive {
  phase: ChatPhase;
  /** When this run was asked for, and when its current stage began. */
  startedAt: number;
  phaseAt: number;
  /** The server took the turn (`meta`). */
  accepted?: boolean;
  model?: string;
  modelName?: string;
  /** Usual time to the first words. Absent when not known. */
  expectedMs?: number;
  coldStart?: boolean;
  /** The model that was given up on, and why (kept until words arrive). */
  fromName?: string;
  reason?: ChatFailureCode;
  tools?: string[];
  attempts?: ChatAttempt[];
  /** Every word is on screen; the server is only settling the turn. */
  answerDone?: boolean;
  /** The connection, while it is not simply there: the server is starting, or this answer is being joined again. */
  link?: Exclude<TurnLink, 'live'>;
  /** The person asked for a quicker model, and one is being looked for. */
  findingFaster?: boolean;
}

const turnLive = new Map<string, TurnLive>();
const turnLiveListeners = new Set<Listener>();
const emitTurnLive = () => {
  for (const fn of Array.from(turnLiveListeners)) {
    try {
      fn();
    } catch {
      /* a listener never breaks a stream */
    }
  }
};

/** Change a running answer's live facts. Entering another stage stamps when it began. */
export const setTurnLive = (turnId: string, patch: Partial<TurnLive>): void => {
  const now = Date.now();
  const prev = turnLive.get(turnId);
  const next: TurnLive = { phase: 'preparing', startedAt: now, phaseAt: now, ...prev, ...patch };
  if (prev && patch.phase && patch.phase !== prev.phase && patch.phaseAt === undefined) next.phaseAt = now;
  turnLive.set(turnId, next);
  emitTurnLive();
};

export const getTurnLive = (turnId: string): TurnLive | undefined => turnLive.get(turnId);

export const clearTurnLive = (turnId: string): void => {
  if (turnLive.delete(turnId)) emitTurnLive();
};

export const subscribeTurnLive = (fn: Listener): (() => void) => {
  turnLiveListeners.add(fn);
  return () => {
    turnLiveListeners.delete(fn);
  };
};

/** Test-only: forget everything (module state outlives a test file's renders). */
export const __resetChatStreamsForTests = (): void => {
  controllers.clear();
  elsewhere.clear();
  hot.clear();
  artifactWrites.clear();
  unseen.clear();
  unseenSnapshot = new Set();
  listeners.clear();
  turnLive.clear();
  turnLiveListeners.clear();
  views = 0;
  holds.clear();
  refreshStreaming();
  version = 0;
};
