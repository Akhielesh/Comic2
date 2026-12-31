// Client-side persistence for the AI Chat Platform.
//
// Chat sessions live in their own IndexedDB database (isolated from the project
// cache in db.ts) so the feature is self-contained and survives reloads without
// requiring a Supabase migration. Per-user "memory" (durable facts the user wants
// the AI to remember across chats) is kept in localStorage, keyed by user id.
//
// SECURITY — rows are scoped to their owner. The database is shared by everyone who signs in
// on this browser, so every session/project is tagged with `ownerUserId` when saved: the account
// signed in on THIS tab (setChatSessionUser, kept current by contexts/AuthContext), or — when no
// tab account is known — the account that owns this device's data (services/localOwner). Listing
// and loading show only that account's rows; rows from before the tags existed belong to the
// account that claimed this device's unowned data (localOwner.getUnownedDataOwner). Cloud sync
// pushes only rows owned by the signed-in user. After an account switch the previous owner's
// rows stay on the device, hidden and never pushed — they come back when that account signs in
// again. Tagging by the TAB's account matters with "Remember me" off (one session per tab):
// when another tab switches the device to account B, a tab still running as A keeps tagging
// what A writes as A's — never as B's, whose next sync would upload it.

import type { AgentActivityStep, ChatCitation, ChatReasoningLevel, ChatToolEvent, ChatToolImage, ChatArtifact, CapabilityNotice } from '../apiTypes';
import type { ModelSourceId } from './modelSelection';
import type { ChatAttempt, ChatFinalReceipt, ChatGathered, ChatOpenTask } from '../shared/chatStream';
import { recordForCopy } from '../shared/context/copies';
import type { ChatContextRecord } from '../shared/context/record';
import { stableStringify } from '../shared/comic/hash';
import { savedTurns } from '../shared/products/keep';
import type { ChatTurnFailure } from './chatErrors';
import { mergeChats } from './chatMerge';
import type { LibraryRef } from './library/reference';
import type { FileRef } from './reader/askAbout';
import { allowBack, noteAgreed, pullBodies, pullManifest, pullOne, pushSession, pushProject, readSyncBase, removedCopy, removeRemote, syncDecision, writeSyncBase } from './chatSync';
import { getLocalOwner, getUnownedDataOwner } from './localOwner';

const DB_NAME = 'dreamstream_chat';
const DB_VERSION = 2;
const SESSIONS_STORE = 'sessions';
const PROJECTS_STORE = 'projects';

export type ChatRole = 'user' | 'assistant';

/** A folder that groups chat sessions. */
export interface ChatProject {
  id: string;
  name: string;
  /** Lucide icon name (see chatProjectStyle.ts). */
  icon: string;
  /** Color token key (see chatProjectStyle.ts). */
  color: string;
  createdAt: number;
  updatedAt: number;
  /** The account this project belongs to (set on save while signed in). */
  ownerUserId?: string;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  /**
   * 'image'    → sent to vision models.
   * 'document' → viewer-only (PDF/CSV…); read by server tools, not inlined to the model.
   * 'text'     → a long block the user pasted; shown as a compact chip and inlined into
   *              the message so the model reads it without flooding the composer.
   */
  kind?: 'image' | 'document' | 'text';
  /** data:...;base64,... — images go to vision models; documents open in the viewer. */
  dataUrl: string;
  /** A book or document from the library: `dataUrl` holds what the model was given of it (services/library/reference.ts). */
  library?: LibraryRef;
  /** Words from a file that is not in the library, for a question asked while reading it (services/reader/askAbout.ts). */
  file?: FileRef;
}

/** How an answer that is not the whole of it ended (ChatFinalReceipt.finishReason). */
export type UnfinishedReason = Exclude<NonNullable<ChatFinalReceipt['finishReason']>, 'stop'>;

/**
 * A question whose answer is being written now (kept on the question's own turn, saved with the chat). A page that opens
 * the chat and finds it picks the same answer up from the server (services/turnStream.ts) instead of asking again.
 */
export interface PendingAnswer {
  /** The answer's turn: a new one, or the one being regenerated. */
  turnId: string;
  /** ChatRequest.runId of this run. */
  runId: string;
  startedAt: number;
  /** The stream said this answer may carry connected-account content: what is kept of it stays marked. */
  connectorPrivacy?: true;
}

/**
 * A snapshot of one generated assistant answer. Regenerating keeps prior answers
 * here so the user can flip between versions (‹ 1/3 ›) without losing any.
 */
export interface ChatTurnVariant {
  content: string;
  /** The run that wrote it (PendingAnswer.runId): the same answer picked up in two places is one version. */
  runId?: string;
  model?: string;
  requestedModel?: string;
  reasoningLevel?: ChatReasoningLevel;
  webSearch?: boolean;
  reasoning?: string;
  citations?: ChatCitation[];
  toolEvents?: ChatToolEvent[];
  images?: ChatToolImage[];
  artifacts?: ChatArtifact[];
  notices?: CapabilityNotice[];
  createdAt: number;
  /** Wall-clock time the model took to produce this answer, in ms (shown as a timer). */
  durationMs?: number;
  error?: boolean;
  /** Connected-account content entered this answer (the server's `connectorData` on the reply). */
  connectorData?: boolean;
  /**
   * The follow-up chips bought for THIS answer, once, right after it finished
   * (components/chat/followUps.ts). Never fetched again: not on open, switch or reload.
   */
  followUps?: string[];
  /** Every model asked for this answer, in order (more than one when it was switched). */
  attempts?: ChatAttempt[];
  /** The answer ended before it was finished: its length limit, the model stopped part-way, or it stopped looking things up. */
  finishReason?: UnfinishedReason;
  /** The cards are real, but the model could not write them up. */
  partial?: boolean;
  /** What an unfinished answer still wanted to look up, and what it had found, for Continue (shared/chatStream.ts). */
  openTasks?: ChatOpenTask[];
  gathered?: ChatGathered[];
  /** This version ended early with some words, beside an earlier one: how it ended (as on the turn that shows it). */
  stopped?: true;
  interrupted?: ChatTurnInterruption;
  failure?: ChatTurnFailure;
}

/**
 * A calm notice standing in for an answer that was not sent (components/chat/connectorPrivacy.ts):
 * 'standard-model' — the chat carries connected-account content and the turn would have run on a
 * free model; 'budget' — the usage is used up and the free fallback is off for this chat. The turn's
 * content is the server's own copy. A notice is not an error and is never sent back as history.
 */
export interface ChatTurnNotice {
  kind: 'standard-model' | 'budget';
}

/**
 * A reply that ended without a new answer after the server took it (services/chatErrors.ts
 * ChatInterruptedError): 'connection-lost' — the connection dropped; 'no-answer' — the model finished
 * without writing anything. Never re-run automatically. Kept in its own field, which older app
 * versions ignore, so a chat opened in an older tab still renders.
 *  - A first answer that never came: the turn is also `error: true` (out of the history; an older
 *    version shows it as a failed turn with Try again), and the card offers Retry.
 *  - A regenerate that was cut: the version that was shown comes back as the answer, and this only
 *    adds a short note under it.
 */
export interface ChatTurnInterruption {
  kind: 'connection-lost' | 'no-answer';
  /** 'no-answer' on a medium/high-thinking turn: Retry runs once with light thinking. */
  lightRetry?: boolean;
  /** Some of this answer had arrived: its words stay, and the note says the rest did not come. */
  partial?: boolean;
  /** The server could not be asked whether it still has this answer: looking again under this id costs nothing. */
  runId?: string;
}

/**
 * What became of an artifact that ACTS for the user (a calendar write, the clarify answers): kept on
 * its turn so a reload, a second tab or another device never offers the action again (CHAT-0, settle
 * §6). Small by design: an outcome, never a copy of the artifact's data.
 */
export interface ChatArtifactState {
  /**
   * 'pending' — the write was sent and its answer never came back here (the page went away
   * mid-request); shown as "may already be in your calendar", never offered again.
   * 'done' — the action finished. 'sent' — answers were sent as the next message.
   */
  status: 'pending' | 'done' | 'sent';
  /** When the status was recorded (ms epoch). */
  at: number;
  /**
   * What the card would do, the same wherever it stands (components/chat/artifacts/cardOutcomes.ts cardIdentity).
   * Older records have none and are read by their place.
   */
  of?: string;
  result?: {
    /** The written event's page (calendar create/update). */
    htmlLink?: string;
    /**
     * Batch create: each listed row's outcome, by its index in the card's original list ('pending':
     * its write was sent and may have landed — never sent again).
     */
    rows?: Array<'idle' | 'pending' | 'done' | 'error'>;
    /** Batch create: rows the user removed before adding (indexes in the original list). */
    removed?: number[];
    /** Batch create: what identifies each listed event, so another card that proposes it knows it was added. */
    events?: string[];
    /** Clarify: how many questions were answered. */
    answered?: number;
    /** A board change asked for in chat: what it did, so another device tells it instead of doing it again. */
    board?: {
      status: 'applied' | 'undone' | 'none';
      boardId?: string;
      receipt?: string;
      /** Why nothing changed. */
      message?: string;
      skipped?: { label: string; reason: string }[];
    };
    /**
     * Next steps: which way was taken and what came of it. A drawn picture is named by its id in the person's saved
     * pictures, never by an address (those run out).
     */
    next?: { did: 'asked' | 'watching' | 'drawing' | 'drawn'; route: number; imageId?: string; at?: string };
  };
}

/** The `artifactState` key of artifact `artifactIndex` in the turn's answer version `variantIndex`. */
export const artifactStateKey = (variantIndex: number, artifactIndex: number): string => `${variantIndex}:${artifactIndex}`;

/** The answer version a turn shows (its artifacts are that version's). */
export const shownVariantIndex = (turn: Pick<ChatTurn, 'activeVariant' | 'variants'>): number =>
  typeof turn.activeVariant === 'number' ? turn.activeVariant : Math.max(0, (turn.variants?.length ?? 0) - 1);

export interface ChatTurn {
  id: string;
  role: ChatRole;
  content: string;
  attachments?: ChatAttachment[];
  /** All generated answers for this assistant turn (regenerate history). */
  variants?: ChatTurnVariant[];
  /** Index of the variant currently shown (defaults to the last). */
  activeVariant?: number;
  /** Model that produced an assistant turn (for the "answered by" label). */
  model?: string;
  /** Model the user/app asked for; shown when it differs from `model` (coercion/fallback). */
  requestedModel?: string;
  /** Typed rich-output artifacts (weather, etc.) rendered as components. */
  artifacts?: ChatArtifact[];
  reasoningLevel?: ChatReasoningLevel;
  webSearch?: boolean;
  /** Step-by-step reasoning trace, shown in the "thinking" dropdown. */
  reasoning?: string;
  /** Web sources cited when web search was on. */
  citations?: ChatCitation[];
  /** Tools the agent ran (DuckDuckGo etc.). */
  toolEvents?: ChatToolEvent[];
  /** Images surfaced by an image-search tool. */
  images?: ChatToolImage[];
  /** Capability gaps surfaced this turn (degraded/failed/missing tools). */
  notices?: CapabilityNotice[];
  createdAt: number;
  /** When generation started (ms epoch) — drives the live "thinking" timer. */
  startedAt?: number;
  /** How long the answer took to generate, in ms — shown as a timer on the turn. */
  durationMs?: number;
  /** True when this assistant turn is an error placeholder. */
  error?: boolean;
  /**
   * Connected-account content entered this answer: the server said so (`connectorData: true` on its
   * reply). Echoed on the request message for this turn (AIChatPlatform toRequestMessage).
   */
  connectorData?: boolean;
  /** Set on a calm notice turn instead of an answer (never together with `error`). */
  notice?: ChatTurnNotice;
  /** The reply ended without a new answer (ChatTurnInterruption). */
  interrupted?: ChatTurnInterruption;
  /** The person stopped this answer; what had arrived stays. */
  stopped?: true;
  /**
   * Why this answer failed (services/chatErrors.ts classifyChatFailure). With no words the turn is also `error: true`,
   * which keeps it out of the history and lets older app versions show it as failed; with some words it stays an
   * answer and this says why it stopped.
   */
  failure?: ChatTurnFailure;
  /**
   * The tool steps of the answer being written. A finished answer keeps `toolEvents` instead; a stopped one keeps these,
   * without what a connected account was asked or said (AIChatPlatform toStoppedTurn).
   */
  activity?: AgentActivityStep[];
  /** Every model asked for the shown answer (ChatTurnVariant.attempts). */
  attempts?: ChatAttempt[];
  /** ChatTurnVariant.finishReason of the shown answer. */
  finishReason?: UnfinishedReason;
  /** ChatTurnVariant.partial of the shown answer. */
  partial?: boolean;
  /** ChatTurnVariant.openTasks and .gathered of the shown answer. */
  openTasks?: ChatOpenTask[];
  gathered?: ChatGathered[];
  /** On a question: its answer is being written. Gone once the answer has ended, however it ended. */
  pendingAnswer?: PendingAnswer;
  /** On a question: when the newest run that is over set out, so a copy that still waits for it is told (chatMerge.ts). */
  lastRunAt?: number;
  /** On a question: when its words were last changed. The later change is the one kept (chatMerge.ts). */
  editedAt?: number;
  /** The shown answer version's follow-up chips (ChatTurnVariant.followUps); older turns have none. */
  followUps?: string[];
  /**
   * Outcomes of this turn's acting artifacts. Each names what its card would do (`of`), which is how it is found: a
   * card that moves, or an event that a later answer proposes again, keeps its outcome. The key is the place it was
   * settled at (`artifactStateKey(version, index)`, all that older versions of the app read), or that identity while
   * the answer was still arriving.
   */
  artifactState?: Record<string, ChatArtifactState>;
}

export interface ChatSession {
  id: string;
  title: string;
  /** True while the title was set automatically (deterministic fallback or the AI
   *  auto-title). A manual rename sets it false so the AI title never clobbers it. */
  titleAuto?: boolean;
  modelId: string | null;
  modelName?: string;
  source: ModelSourceId | null;
  reasoningLevel: ChatReasoningLevel;
  webSearch: boolean;
  /** When on, turns are routed through the multi-agent swarm orchestrator. Off by default. */
  swarm?: boolean;
  /** When on, the chat may use the user's sanitized DreamStream workspace context. Off by default. */
  dreamstreamAccess: boolean;
  /** Enabled agentic tool names (DuckDuckGo etc.). Empty = no tools. */
  tools: string[];
  /** Enabled custom MCP server ids (configs resolved from the local registry at send). */
  mcpServers?: string[];
  /** Auto mode: the app picks the best model + tools per message. */
  autoMode?: boolean;
  /** In Auto mode, restrict picks to this source (null = any allowed source). */
  lockedSource?: ModelSourceId | null;
  /** With a chosen model: that one or none, never another in its place when it cannot answer. */
  onlyThisModel?: boolean;
  systemPrompt?: string;
  turns: ChatTurn[];
  createdAt: number;
  updatedAt: number;
  /** Set when this session was branched from another conversation. */
  parentSessionId?: string;
  /** Project (folder) this chat belongs to; null/undefined = unfiled. */
  projectId?: string | null;
  /** The account this chat belongs to (set on save while signed in). */
  ownerUserId?: string;
  /**
   * Read each new answer aloud (a chat opened by "Talk by voice"). Undefined on every other chat: off, and no switch
   * is shown for it.
   */
  spokenReplies?: boolean;
  /**
   * The summary of this chat's older turns, the turns kept word for word, and what the last answer measured
   * (docs/features/chat-context.md). Extra to the turns, which it never changes.
   */
  context?: ChatContextRecord;
  /** Turns the person took out by changing an earlier question: another device's copy does not bring them back. */
  removedTurns?: string[];
  /** On this device's stored row only, never sent: which writer's copy it is (putSession). */
  rev?: string;
}

// Open the IndexedDB. Hardened so it can NEVER hang the caller: a timeout and an
// onblocked handler (fired when another tab holds an older DB version open) reject
// instead of leaving the promise pending forever — which is what froze the chat on
// an eternal loading spinner.
const DB_OPEN_TIMEOUT_MS = 6000;
const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (action: () => void) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      action();
    };
    let request: IDBOpenDBRequest;
    try {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('IndexedDB open threw'));
      return;
    }
    timer = setTimeout(() => settle(() => reject(new Error('IndexedDB open timed out'))), DB_OPEN_TIMEOUT_MS);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        const store = db.createObjectStore(SESSIONS_STORE, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => settle(() => resolve(request.result));
    request.onerror = () => settle(() => reject(request.error || new Error('IndexedDB open failed')));
    // Fires when an upgrade is needed but another tab holds the DB open — without this
    // handler the request silently waits forever.
    request.onblocked = () => settle(() => reject(new Error('IndexedDB open blocked (another tab is open)')));
  });

const runTransaction = async <T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
  storeName: string = SESSIONS_STORE
): Promise<T> => {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const request = fn(store);
    let result: T;
    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || request.error);
  });
};

/** Take a row away, unless it was written again after it was read. */
const dropUnchanged = async (storeName: string, row: { id: string; updatedAt?: number }): Promise<void> => {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const read = store.get(row.id) as IDBRequest<{ updatedAt?: number } | undefined>;
    read.onsuccess = () => { if (read.result && read.result.updatedAt === row.updatedAt) store.delete(row.id); };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || read.error);
  });
};

/** Read one stored chat and write what `change` makes of it, with nothing else writing in between (null: leave it). */
const changeSessionRow = async (id: string, change: (stored: ChatSession | undefined) => ChatSession | null): Promise<void> => {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SESSIONS_STORE, 'readwrite');
    const store = tx.objectStore(SESSIONS_STORE);
    const read = store.get(id) as IDBRequest<ChatSession | undefined>;
    read.onsuccess = () => {
      try {
        const next = change(read.result);
        if (next) store.put(next);
      } catch (err) {
        reject(err);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || read.error);
  });
};

// Backfill defaults for sessions saved before newer fields existed.
const normalizeSession = (s: ChatSession): ChatSession => ({
  ...s,
  reasoningLevel: s.reasoningLevel || 'none',
  webSearch: Boolean(s.webSearch),
  swarm: Boolean(s.swarm),
  dreamstreamAccess: Boolean(s.dreamstreamAccess),
  tools: Array.isArray(s.tools) ? s.tools : [],
  mcpServers: Array.isArray(s.mcpServers) ? s.mcpServers : [],
  // A chat stored before a kind of card had such a rule still holds what may not be kept: nobody is shown it (tidyRows).
  turns: Array.isArray(s.turns) ? (savedTurns(s.turns) as ChatTurn[]) : []
});

// --- Ownership ------------------------------------------------------------------

type Owned = { ownerUserId?: string | null };

// The account signed in on THIS tab. contexts/AuthContext sets it with every session change
// (null when signed out). Rows are shown, tagged and pushed for this account rather than for the
// device-wide owner marker, which another tab may have moved to a different account meanwhile.
let chatSessionUser: string | null = null;

/** Record the account signed in on this tab (AuthContext), or null when nobody is. */
export const setChatSessionUser = (userId: string | null | undefined): void => {
  chatSessionUser = typeof userId === 'string' && userId ? userId.toLowerCase() : null;
};

/** Whose rows this tab shows, tags and pushes: its signed-in account, else the device's owner. */
const currentUser = (): string | null => chatSessionUser ?? getLocalOwner();

/** The account a stored row belongs to: its tag, or — untagged, from before tags — the claimant. */
const rowOwner = (row: Owned): string | null =>
  (typeof row.ownerUserId === 'string' && row.ownerUserId ? row.ownerUserId.toLowerCase() : null) ?? getUnownedDataOwner();

/** Rows handed out carry their resolved owner, so a later save never re-tags them. */
const withResolvedOwner = <T extends Owned>(row: T): T => {
  const owner = rowOwner(row);
  return owner && row.ownerUserId !== owner ? { ...row, ownerUserId: owner } : row;
};

/** Shown to this tab's account (or the device's owner; signed out on an unowned device: only rows nobody owns). */
const isVisible = (row: Owned): boolean => rowOwner(row) === currentUser();

/** True when this tab may show the chat (it is the tab's account's, as listChatSessions decides). */
export const isChatSessionVisible = (session: Pick<ChatSession, 'ownerUserId'>): boolean => isVisible(session);

/**
 * Tag a row on save: it keeps the owner it was loaded with (rows handed out carry it — a late
 * save after an account switch stays with the old account); a new row belongs to this tab's
 * account. (Never the unowned-data claimant: that only resolves rows already stored untagged.)
 */
const tagForSave = <T extends Owned>(row: T): { row: T; owner: string | null } => {
  const tagged = typeof row.ownerUserId === 'string' && row.ownerUserId ? row.ownerUserId.toLowerCase() : null;
  const owner = tagged ?? currentUser();
  return { row: owner ? { ...row, ownerUserId: owner } : row, owner };
};

/** True when a chat (by its `ownerUserId`) belongs to `userId` — an untagged chat belongs to no one. */
export const isChatOwnedBy = (owner: string | null | undefined, userId: string | null | undefined): boolean =>
  !!owner && !!userId && owner.toLowerCase() === userId.toLowerCase();

/** Only this tab's account's rows ever go up (chatSync re-checks against the session's user). */
const pushable = (owner: string | null): boolean => !!owner && owner === currentUser();

const listAllSessionRows = async (): Promise<ChatSession[]> =>
  (await runTransaction<ChatSession[]>('readonly', (store) => store.getAll())) || [];

const listAllProjectRows = async (): Promise<ChatProject[]> =>
  (await runTransaction<ChatProject[]>('readonly', (store) => store.getAll(), PROJECTS_STORE)) || [];

const keptTurns = (s: ChatSession | undefined): ChatTurn[] | null => {
  if (!s || !Array.isArray(s.turns)) return null;
  const turns = savedTurns(s.turns) as ChatTurn[];
  return turns === s.turns ? null : turns;
};
/**
 * Chats stored before such a rule lose on the disk what they lose when they are read, whoever they belong to. Their times
 * stay as they are, so nothing is sent for it.
 */
const tidyRows = async (rows: ChatSession[]): Promise<void> => {
  for (const { id } of rows.filter(keptTurns)) {
    await changeSessionRow(id, (stored) => {
      const turns = keptTurns(stored);
      return stored && turns ? { ...stored, turns } : null;
    });
  }
};

export const listChatSessions = async (): Promise<ChatSession[]> => {
  try {
    const all = await listAllSessionRows();
    void tidyRows(all).catch(() => {}); // no room, or closing: the next visit does it
    return all.filter(isVisible).map(withResolvedOwner).map(normalizeSession).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
};

export const getChatSession = async (id: string): Promise<ChatSession | undefined> => {
  try {
    const s = await runTransaction<ChatSession | undefined>('readonly', (store) => store.get(id));
    return s && isVisible(s) ? normalizeSession(withResolvedOwner(s)) : undefined;
  } catch {
    return undefined;
  }
};

export const saveChatSession = async (session: ChatSession): Promise<void> => {
  const saved = await putSession(session);
  if (saved && pushable(saved.owner)) sendSession(saved.row);
};

/**
 * Save an answer that is still being written, on this device only: a page closed on it loses nothing, and the other
 * devices get the chat once, when the answer has ended.
 */
export const saveChatSessionHere = async (session: ChatSession): Promise<void> => {
  await putSession(session);
};

// --- One chat, more than one writer ---------------------------------------------
//
// Every save writes the whole chat, and a chat can be open in two tabs and on two devices. A copy that did not grow out
// of the stored row is therefore joined with it (chatMerge.ts), never written over it. `rev` on the stored row says which
// write it is: one of this page's own (its next save grew out of it), or one of another tab, the account or a merge, which
// a copy grew out of only when it carries the same mark. Each write has a mark of its own: a page's second save holds more
// than the first one, which another tab may have read. The account's copy is guarded the same way (chatSync.ts).

const PAGE_REV = `page.${crypto.randomUUID()}.`;
let writes = 0;
const ownRev = (): string => `${PAGE_REV}${(writes += 1)}`;
const wroteHere = (row: ChatSession): boolean => Boolean(row.rev?.startsWith(PAGE_REV));
const joinedRev = (): string => `joined.${crypto.randomUUID()}`;

/** Whether a copy held by this page already has everything the stored row has. */
const grewFrom = (copy: ChatSession, stored: ChatSession): boolean => stored.rev === copy.rev || wroteHere(stored);

/** A chat's stored row changed under the copies held by this page. */
export interface ChatRowChange {
  session: ChatSession;
  /** The time of the row it took the place of: a copy of that time holds nothing the new row does not. */
  replaced?: number;
}
const rowListeners = new Set<(change: ChatRowChange) => void>();

/** Hear about a chat whose stored copy was joined with, or replaced by, one written elsewhere. */
export const onChatRowChanged = (listener: (change: ChatRowChange) => void): (() => void) => {
  rowListeners.add(listener);
  return () => rowListeners.delete(listener);
};
const tellRowChanged = (change: ChatRowChange): void => {
  for (const listener of Array.from(rowListeners)) {
    try {
      listener({ ...change, session: normalizeSession(withResolvedOwner(change.session)) });
    } catch {
      /* a listener never stops a save */
    }
  }
};

const putSession = async (session: ChatSession): Promise<{ row: ChatSession; owner: string | null } | null> => {
  // Never resurrect a chat the user deleted THIS session. Many saves are fire-and-forget
  // (stream finalize, a late auto-title, background memory updates) and can land AFTER a
  // delete — without this guard that late put re-creates the local row and pushSession then
  // syncs it back to every device. Same tombstone syncFromCloud already trusts; a genuinely
  // new chat gets a fresh uuid, so it can never collide with a deleted id.
  if (deletedThisSession.has(session.id)) return null;
  // Shop prices may only be kept for minutes, and a map service's times not at all: the saved card asks again when it is opened.
  const turns = savedTurns(session.turns ?? []) as ChatTurn[];
  const tagged = tagForSave(session.turns && turns !== session.turns ? { ...session, turns } : session);
  let row: ChatSession = { ...tagged.row, rev: ownRev() };
  let joined = false;
  try {
    await changeSessionRow(session.id, (stored) => {
      if (stored && !grewFrom(tagged.row, stored) && rowOwner(stored) === tagged.owner) {
        joined = true;
        row = { ...mergeChats(tagged.row, normalizeSession(stored)), updatedAt: Math.max(tagged.row.updatedAt || 0, (stored.updatedAt || 0) + 1), rev: joinedRev() };
      }
      return row;
    });
  } catch {
    /* best-effort persistence */
  }
  if (joined) tellRowChanged({ session: row });
  return { row, owner: tagged.owner };
};

/** Send a stored chat to the account. When the account's copy had moved on, the two are joined there, and here. */
const sendSession = (row: ChatSession): void => {
  if (deletedThisSession.has(row.id)) return; // deleted while it was being read or written here
  const { rev: _here, ...sent } = row;
  void pushSession(sent, (joined) => void keepJoined(joined)).catch(() => {});
};

/** What the account's copy became when it was joined with this device's: kept here too. Resolves with the row it became. */
const keepJoined = async (joined: ChatSession): Promise<ChatSession | null> => {
  let row: ChatSession | null = null;
  try {
    await changeSessionRow(joined.id, (stored) => {
      if (deletedThisSession.has(joined.id)) keepForUndo(joined);
      if (!stored || deletedThisSession.has(joined.id) || rowOwner(stored) !== rowOwner(joined)) return null;
      // Saved again while it was being sent: that save goes up after this one, and is joined there in turn.
      row = { ...mergeChats(normalizeSession(stored), joined), updatedAt: Math.max(stored.updatedAt || 0, joined.updatedAt || 0), rev: joinedRev() };
      return row;
    });
  } catch {
    /* the next sync brings it */
  }
  if (row) tellRowChanged({ session: row });
  return row;
};

const contentOf = (s: ChatSession): string => stableStringify({ ...normalizeSession(s), updatedAt: 0, rev: undefined, ownerUserId: undefined });

/**
 * Take the account's copy of a chat (its time there: `at`) onto this device. A chat changed here since the two last
 * agreed (`base`) is joined with it instead of replaced; true when the account does not have the result yet.
 */
const takeRemote = async (remote: ChatSession, at: number, owner: string, base: number | undefined): Promise<{ row: ChatSession; ahead: boolean } | null> => {
  let taken: { row: ChatSession; ahead: boolean } | null = null;
  let replaced: number | undefined;
  await changeSessionRow(remote.id, (stored) => {
    // The row's time is the cloud's, so the next manifest reads it as already in step.
    const row: ChatSession = { ...remote, updatedAt: at || remote.updatedAt || 0, ownerUserId: owner, rev: `cloud.${at}` };
    const mine = stored && rowOwner(stored) === owner ? stored : undefined;
    if (stored && !mine && rowOwner(stored) !== null) return null; // another account's row with this id
    replaced = mine?.updatedAt;
    taken = { row, ahead: false };
    if (mine && mine.updatedAt !== base) {
      const joined = mergeChats(normalizeSession(mine), row);
      if (contentOf(joined) !== contentOf(row)) {
        taken = { row: { ...joined, updatedAt: Math.max(mine.updatedAt || 0, row.updatedAt + 1), rev: joinedRev() }, ahead: true };
      }
    }
    return taken.row;
  });
  const done = taken as { row: ChatSession; ahead: boolean } | null;
  if (done) tellRowChanged({ session: done.row, ...(done.ahead || replaced === undefined ? {} : { replaced }) });
  return done;
};

/**
 * Bring one chat up to date with what another tab or another device did to it (the open chat, once each time the person
 * comes back to the page, and one chosen in the list: one small request, and its body only when it changed there). Quiet
 * when it cannot be asked.
 */
export const refreshChatSession = async (id: string): Promise<void> => {
  try {
    const stored = await runTransaction<ChatSession | undefined>('readonly', (store) => store.get(id));
    if (!stored || !isVisible(stored) || deletedThisSession.has(id)) return;
    if (!wroteHere(stored)) tellRowChanged({ session: stored });
    const owner = rowOwner(stored);
    if (!pushable(owner) || !owner) return;
    const key = `session:${id}`;
    const there = await pullOne(owner, key);
    const base = readSyncBase(owner)[key];
    if (there === null || there === base) return;
    const bodies = await pullBodies(owner, [key]);
    const remote = bodies?.sessions[0];
    if (!remote || remote.id !== id || deletedThisSession.has(id)) return;
    const at = bodies.updatedAt.get(key) ?? there;
    const taken = await takeRemote(remote, at, owner, base);
    if (!taken) return;
    noteAgreed(owner, { [key]: at });
    if (taken.ahead) sendSession(taken.row);
  } catch {
    /* the next save joins the two */
  }
};

// Session-lifetime tombstones: ids deleted in THIS browsing session. Cloud sync now runs
// in the background after the UI is up, so a pull snapshot taken before a delete (or a
// remote delete still in flight) could re-insert the row and "resurrect" the chat — in
// the UI, in IndexedDB, and then back up to the cloud via the local→remote push.
const deletedThisSession = new Set<string>();

/** Ids of sessions/projects deleted during this browsing session (resurrection guard). */
export const wasDeletedThisSession = (id: string): boolean => deletedThisSession.has(id);

/**
 * Copies of chats deleted on this page with words it had not seen: another device's, met by the delete or by a save on its
 * way. They wait here for Undo, also through a second delete, until the chat is stored on this device again.
 */
const forUndo = new Map<string, ChatSession>();
const keepForUndo = (copy: ChatSession): void => {
  const other = forUndo.get(copy.id);
  forUndo.set(copy.id, other && other !== copy ? mergeChats(other, copy) : copy);
};

/** Deletes still being written: one that is undone at once waits for its own. */
const deleting = new Map<string, Promise<ChatSession | undefined>>();

/** Resolves with this device's row (another tab may have written it last), for Undo. The account is told after that. */
export const deleteChatSession = (id: string): Promise<ChatSession | undefined> => {
  deletedThisSession.add(id);
  const run = deleteSessionRow(id).finally(() => {
    if (deleting.get(id) === run) deleting.delete(id);
  });
  deleting.set(id, run);
  return run;
};

const deleteSessionRow = async (id: string): Promise<ChatSession | undefined> => {
  let here: ChatSession | undefined;
  try {
    // Only the current owner's chat (a stale screen after an account switch can't delete another's).
    const existing = await runTransaction<ChatSession | undefined>('readonly', (store) => store.get(id));
    if (!existing || isVisible(existing)) {
      await runTransaction('readwrite', (store) => store.delete(id));
      here = existing;
    }
  } catch {
    /* ignore */
  }
  void removeRemote('session', id, currentUser(), keepForUndo);
  return here;
};

/**
 * Undo of a delete: the chat as it was, on this device at once and in the account when the delete there has ended.
 * `taken` is what deleteChatSession gave: what another tab or another device had added comes back with it.
 */
export const restoreChatSession = async (session: ChatSession, taken?: Promise<ChatSession | undefined>): Promise<void> => {
  // With the delete over, the chat may be shown at once: what the caller tells the other views is not turned away.
  const running = deleting.get(session.id);
  if (running) await running;
  deletedThisSession.delete(session.id);
  const saved = await putSession({ ...session, updatedAt: Date.now() });
  if (!saved) return; // deleted again meanwhile: it stays gone
  let { row } = saved;
  const takeIn = async (copy: ChatSession): Promise<boolean> => {
    const kept = await keepJoined(copy);
    row = kept ?? mergeChats(row, copy);
    return Boolean(kept);
  };
  const here = await taken?.catch(() => undefined);
  if (here && !grewFrom(session, here)) await takeIn(here);
  await allowBack('session', session.id, saved.owner);
  const there = forUndo.get(session.id);
  if (there && (await takeIn(there))) forUndo.delete(session.id);
  if (pushable(saved.owner)) sendSession(row);
};

// --- Projects (folders) ------------------------------------------------------

export const listChatProjects = async (): Promise<ChatProject[]> => {
  try {
    const all = await listAllProjectRows();
    return all.filter(isVisible).map(withResolvedOwner).sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
};

export const saveChatProject = async (project: ChatProject): Promise<void> => {
  // Same resurrection guard as saveChatSession — a late save mustn't re-create a project
  // the user deleted this session (deleteChatProject already tombstones the id).
  if (deletedThisSession.has(project.id)) return;
  const { row, owner } = tagForSave(project);
  try {
    await runTransaction('readwrite', (store) => store.put(row), PROJECTS_STORE);
  } catch {
    /* ignore */
  }
  if (pushable(owner) && !deletedThisSession.has(project.id)) void pushProject(row).catch(() => {});
};

/** `{ ownerUserId }` of this tab's account (else the device's owner), or nothing (nobody). */
const currentOwnerTag = (): { ownerUserId?: string } => {
  const owner = currentUser();
  return owner ? { ownerUserId: owner } : {};
};

export const createChatProject = (name: string, icon: string, color: string): ChatProject => {
  const now = Date.now();
  // Owned from birth: a save that lands after an account switch stays with the creator.
  return { id: crypto.randomUUID(), name: name.trim() || 'New project', icon, color, createdAt: now, updatedAt: now, ...currentOwnerTag() };
};

/** Delete a project. Its chats are reassigned to "unfiled" (projectId = null). */
export const deleteChatProject = async (id: string): Promise<void> => {
  deletedThisSession.add(id);
  try {
    const existing = await runTransaction<ChatProject | undefined>('readonly', (store) => store.get(id), PROJECTS_STORE);
    if (existing && !isVisible(existing)) return; // another account's project
    await runTransaction('readwrite', (store) => store.delete(id), PROJECTS_STORE);
    const sessions = await listChatSessions();
    await Promise.all(
      sessions
        .filter((s) => s.projectId === id)
        .map((s) => saveChatSession({ ...s, projectId: null, updatedAt: Date.now() }))
    );
  } catch {
    /* ignore */
  }
  void removeRemote('project', id, currentUser());
};

/** Undo of a project's delete. Its chats are filed in it again by the caller, who knows which ones they were. */
export const restoreChatProject = async (project: ChatProject): Promise<void> => {
  deletedThisSession.delete(project.id);
  await allowBack('project', project.id, currentUser());
  await saveChatProject({ ...project, updatedAt: Date.now() });
};

/**
 * Two-way sync with Supabase (no-op until the chat_sync table exists or while signed out). Call on
 * startup, in the background, after listing.
 *
 * Light (CHAT-0, nav V.3-a): one manifest request (`key, updated_at`), then bodies only for the rows
 * this device lacks or that changed remotely, and uploads only for rows that changed here — a mount
 * with nothing new moves no bodies either way. Which side changed is judged against the sync base
 * (chatSync `syncDecision`), so an edit from a device whose clock runs behind still arrives.
 *
 * True when the account answered and everything it holds is here; false when it could not be asked, or a body did not come.
 */
export const syncFromCloud = async (): Promise<boolean> => {
  // Read before the account is: what it held then and holds no more was deleted, not merely sent a moment ago.
  const heldOwner = getLocalOwner();
  const held = heldOwner ? readSyncBase(heldOwner) : {};
  const manifest = await pullManifest();
  if (!manifest) return false;
  const owner = manifest.userId.toLowerCase();
  // This device's chat data belongs to whoever owns it now (services/localOwner). If that
  // isn't the signed-in user (mid-switch, another tab's session), touch nothing.
  if (getLocalOwner() !== owner) return false;
  let allSessions: ChatSession[] = [];
  let allProjects: ChatProject[] = [];
  try {
    [allSessions, allProjects] = await Promise.all([listAllSessionRows(), listAllProjectRows()]);
  } catch {
    /* IndexedDB unavailable: nothing local to reconcile */
  }
  const rawS = new Map(allSessions.map((s) => [s.id, s]));
  const rawP = new Map(allProjects.map((p) => [p.id, p]));
  const unclaimed = (row: Owned) => rowOwner(row) === null;
  const base = readSyncBase(owner);
  const nextBase: Record<string, number> = {};

  // Decide per remote row: pull its body, push the local copy, or nothing.
  const toPull: string[] = [];
  const pushS = new Set<string>();
  const pushP = new Set<string>();
  const remoteAt = new Map<string, number>();
  for (const entry of manifest.entries) {
    remoteAt.set(entry.key, entry.updatedAt);
    // Deleted here while the account could not be told: it is told now, and the row never comes back.
    if (removedCopy(base[entry.key], entry.updatedAt)) {
      void removeRemote(entry.kind, entry.id, owner, keepForUndo);
      continue;
    }
    // Rows deleted during this browsing session are never re-inserted (or pushed), even if the
    // manifest predates the delete — otherwise a just-deleted chat resurrects everywhere.
    if (deletedThisSession.has(entry.id)) continue;
    // Deleted here on an earlier visit, and written in on another device since: it comes back with those words.
    if (base[entry.key] < 0) {
      delete base[entry.key];
      void allowBack(entry.kind, entry.id, owner);
    }
    const local: Owned & { updatedAt?: number } | undefined = entry.kind === 'session' ? rawS.get(entry.id) : rawP.get(entry.id);
    // A local row with the same id that belongs to another account is left alone.
    if (local && !unclaimed(local) && rowOwner(local) !== owner) continue;
    // Missing here, or an untagged row nobody claimed (from before ownership tags): the cloud copy
    // proves the chat is this account's, and it already holds the content — take it.
    if (!local || unclaimed(local)) {
      toPull.push(entry.key);
      continue;
    }
    const decision = syncDecision(local.updatedAt || 0, entry.updatedAt, base[entry.key]);
    if (decision === 'same') nextBase[entry.key] = entry.updatedAt;
    else if (decision === 'pull') toPull.push(entry.key);
    else if (entry.kind === 'session') pushS.add(entry.id);
    else pushP.add(entry.id);
  }

  // Remote → local: write the changed rows into IndexedDB (without re-pushing), tagged as this
  // account's. If the bodies can't be fetched, nothing is pulled this time and the rows decided
  // "pull" are left exactly as they are (never pushed over the newer remote copy).
  const bodies = toPull.length ? await pullBodies(manifest.userId, toPull) : null;
  // Chats changed on both sides: joined here, and sent once the base knows what the account had.
  const joinedHere: ChatSession[] = [];
  if (bodies) {
    for (const rs of bodies.sessions) {
      if (!rs || typeof rs.id !== 'string' || deletedThisSession.has(rs.id)) continue;
      const key = `session:${rs.id}`;
      const at = bodies.updatedAt.get(key) ?? remoteAt.get(key) ?? rs.updatedAt ?? 0;
      try {
        const taken = await takeRemote(rs, at, owner, base[key]);
        if (!taken) continue;
        nextBase[key] = at;
        if (taken.ahead) joinedHere.push(taken.row);
      } catch {
        /* ignore */
      }
    }
    for (const rp of bodies.projects) {
      if (!rp || typeof rp.id !== 'string' || deletedThisSession.has(rp.id)) continue;
      const key = `project:${rp.id}`;
      const at = bodies.updatedAt.get(key) ?? remoteAt.get(key) ?? rp.updatedAt ?? 0;
      const row: ChatProject = { ...rp, updatedAt: at || rp.updatedAt || 0, ownerUserId: owner };
      try {
        await runTransaction('readwrite', (store) => store.put(row), PROJECTS_STORE);
        nextBase[key] = at;
      } catch {
        /* ignore */
      }
    }
  }

  // Record what this sync settled; keep what the base knew about everything else (a failed pull, a
  // push that landed meanwhile — chatSync records each push as it lands).
  noteAgreed(owner, nextBase);

  for (const row of joinedHere) sendSession(row);

  // Deleted on another device: gone here too, unless it changed here since. An account that reads as holding nothing
  // this device knows (all of it deleted, or not this account's after all) takes nothing away.
  const sameAccount = manifest.entries.some((e) => held[e.key] > 0);
  const deletedElsewhere = (key: string, updatedAt: number | undefined): boolean =>
    sameAccount && held[key] > 0 && !remoteAt.has(key) && (updatedAt || 0) === held[key];
  const forgotten: string[] = [];

  // Local → remote: this account's rows that changed here, or that the cloud does not have — never
  // another account's, never an unclaimed one.
  for (const ls of allSessions) {
    if (rowOwner(ls) !== owner || deletedThisSession.has(ls.id)) continue;
    if (deletedElsewhere(`session:${ls.id}`, ls.updatedAt)) {
      await dropUnchanged(SESSIONS_STORE, ls).then(() => forgotten.push(`session:${ls.id}`), () => {});
      continue;
    }
    if (pushS.has(ls.id) || !remoteAt.has(`session:${ls.id}`)) sendSession(normalizeSession(withResolvedOwner(ls)));
  }
  for (const lp of allProjects) {
    if (rowOwner(lp) !== owner || deletedThisSession.has(lp.id)) continue;
    if (deletedElsewhere(`project:${lp.id}`, lp.updatedAt)) {
      await dropUnchanged(PROJECTS_STORE, lp).then(() => forgotten.push(`project:${lp.id}`), () => {});
      continue;
    }
    if (pushP.has(lp.id) || !remoteAt.has(`project:${lp.id}`)) void pushProject(withResolvedOwner(lp)).catch(() => {});
  }
  if (forgotten.length) {
    const left = readSyncBase(owner);
    for (const key of forgotten) delete left[key];
    writeSyncBase(owner, left);
  }
  return !toPull.length || Boolean(bodies);
};

/**
 * The model a new chat shows (its header chip): Auto, which picks a model per message. Chat has no fixed default model,
 * so anything that previews a new chat (the main site's home page) names this, never a model id.
 */
export const NEW_CHAT_MODEL_NAME = 'Auto';

export const createEmptySession = (overrides: Partial<ChatSession> = {}): ChatSession => {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: 'New chat',
    modelId: null,
    source: null,
    reasoningLevel: 'none',
    webSearch: false,
    swarm: false,
    dreamstreamAccess: false,
    tools: [],
    // Auto mode ON by default: the app picks a model AND auto-enables the right live
    // tools (web/news/weather/places/maps/stocks) per message — so a fresh chat
    // actually searches and shows rich results instead of answering from memory.
    autoMode: true,
    modelName: NEW_CHAT_MODEL_NAME,
    turns: [],
    createdAt: now,
    updatedAt: now,
    // Owned from birth: a chat on screen when another tab switches accounts — still streaming,
    // still editable — keeps saving as its creator's, never the new account's.
    ...currentOwnerTag(),
    ...overrides
  };
};

// --- Branching ---------------------------------------------------------------

/** Create a new session containing the turns up to (and including) the given turn. */
export const branchSession = (source: ChatSession, throughTurnId: string): ChatSession => {
  const idx = source.turns.findIndex((t) => t.id === throughTurnId);
  const newIds = new Map<string, string>();
  const turns = (idx >= 0 ? source.turns.slice(0, idx + 1) : source.turns).map((t) => {
    const id = crypto.randomUUID();
    newIds.set(t.id, id);
    // The answer on its way belongs to the chat it was asked in.
    return { ...t, id, ...(t.pendingAnswer ? { pendingAnswer: undefined } : {}) };
  });
  const context = recordForCopy(source.context, newIds);
  const now = Date.now();
  return {
    ...createEmptySession(),
    title: source.title === 'New chat' ? 'New chat' : `${source.title} (branch)`,
    modelId: source.modelId,
    modelName: source.modelName,
    source: source.source,
    reasoningLevel: source.reasoningLevel,
    webSearch: source.webSearch,
    dreamstreamAccess: source.dreamstreamAccess,
    tools: [...source.tools],
    mcpServers: [...(source.mcpServers || [])],
    systemPrompt: source.systemPrompt,
    turns,
    ...(context ? { context } : {}),
    // A branch belongs to whoever owns the chat it came from (not to whoever is signed in now).
    ...(source.ownerUserId ? { ownerUserId: source.ownerUserId } : {}),
    parentSessionId: source.id,
    createdAt: now,
    updatedAt: now
  };
};

// --- Cross-navigation handoff (e.g. "Chat with this model" in the Library) ----

const PENDING_MODEL_KEY = 'dreamstream_chat_pending_model';

export interface PendingChatModel {
  id: string;
  name: string;
  source: ModelSourceId;
}

export const setPendingChatModel = (model: PendingChatModel | null): void => {
  try {
    if (model) sessionStorage.setItem(PENDING_MODEL_KEY, JSON.stringify(model));
    else sessionStorage.removeItem(PENDING_MODEL_KEY);
  } catch {
    /* ignore */
  }
};

export const consumePendingChatModel = (): PendingChatModel | null => {
  try {
    const raw = sessionStorage.getItem(PENDING_MODEL_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PENDING_MODEL_KEY);
    const parsed = JSON.parse(raw) as PendingChatModel;
    if (parsed && typeof parsed.id === 'string' && typeof parsed.source === 'string') return parsed;
    return null;
  } catch {
    return null;
  }
};

// --- Handoff into a new chat ("Ask the chat" from anywhere in the app) ------------
//
// A draft another view hands to Chat (QuickFinder's "Ask the chat" / "Add to calendar") is queued here, not fired as
// a timed window event: Chat may still be loading its code and its chats when the person picks it, and an event with
// no listener was simply lost. Chat takes the queue once its chats are loaded (and whenever something is queued while
// it is open). sessionStorage, so a reload on the way (a chunk retry) keeps it; memory when storage is unavailable.

const CHAT_SEEDS_KEY = 'dreamstream_chat_pending_seeds';
/** Fired on `window` after something is queued. */
export const CHAT_SEED_QUEUED = 'dreamstream:chat-seed-queued';
const MAX_CHAT_SEEDS = 5;
let memorySeeds: string[] = [];

const readSeeds = (): string[] => {
  try {
    const raw = sessionStorage.getItem(CHAT_SEEDS_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string' && t.trim().length > 0) : [];
  } catch {
    return [...memorySeeds];
  }
};

const writeSeeds = (list: string[]): void => {
  memorySeeds = list;
  try {
    if (list.length) sessionStorage.setItem(CHAT_SEEDS_KEY, JSON.stringify(list));
    else sessionStorage.removeItem(CHAT_SEEDS_KEY);
  } catch {
    /* memory only */
  }
};

/** Queue a draft for Chat to open in a new chat (or, when a chat is already open, after its draft). */
export const queueChatSeed = (text: string): void => {
  if (!text || !text.trim()) return;
  writeSeeds([...readSeeds(), text].slice(-MAX_CHAT_SEEDS));
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CHAT_SEED_QUEUED));
};

/** Every queued draft, oldest first; the queue is empty afterwards. */
export const takeChatSeeds = (): string[] => {
  const list = readSeeds();
  if (list.length || memorySeeds.length) writeSeeds([]);
  return list;
};

/** Call `handler` whenever a draft is queued. Returns the unsubscribe. */
export const onChatSeedQueued = (handler: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(CHAT_SEED_QUEUED, handler);
  return () => window.removeEventListener(CHAT_SEED_QUEUED, handler);
};

// --- Session continuity ---------------------------------------------------------
//
// Which chat was open last. Without this, every reload (F5, Chrome discarding the
// background tab, navigating away and back) dropped the user into the newest session
// instead of the one they were reading — "the chat keeps resetting to the start".

const LAST_SESSION_KEY = 'dreamstream_chat_last_session';

export const getLastActiveChatSessionId = (): string | null => {
  try {
    return localStorage.getItem(LAST_SESSION_KEY);
  } catch {
    return null;
  }
};

export const setLastActiveChatSessionId = (id: string | null): void => {
  try {
    if (id) localStorage.setItem(LAST_SESSION_KEY, id);
    else localStorage.removeItem(LAST_SESSION_KEY);
  } catch {
    /* ignore */
  }
};

// --- Durable per-user memory --------------------------------------------------

const MEMORY_KEY = 'dreamstream_chat_memory';

/** Hard cap for the stored memory text (matches the historical 4000-char limit). */
export const MAX_CHAT_MEMORY_CHARS = 4000;

// Cloud-sync hook: AuthContext registers a listener so memory/agent changes follow
// the account like keys and settings do (they used to silently stay on one device).
let chatDataChangeListener: (() => void) | null = null;
export const setChatDataChangeListener = (fn: (() => void) | null) => { chatDataChangeListener = fn; };
export const notifyChatDataChanged = () => {
  if (chatDataChangeListener) {
    try { chatDataChangeListener(); } catch { /* never break local writes */ }
  }
};

export const getChatMemory = (userId?: string): string => {
  try {
    return localStorage.getItem(`${MEMORY_KEY}:${userId || 'anon'}`) || '';
  } catch {
    return '';
  }
};

export const setChatMemory = (text: string, userId?: string): void => {
  try {
    localStorage.setItem(`${MEMORY_KEY}:${userId || 'anon'}`, text.slice(0, MAX_CHAT_MEMORY_CHARS));
    // Clearing the memory clears what it was distilled from.
    if (!text.trim()) localStorage.removeItem(`${MEMORY_CONNECTED_KEY}:${userId || 'anon'}`);
  } catch {
    /* ignore */
  }
  notifyChatDataChanged();
};

// Memory distilled from a conversation that carries (or may carry) connected-account content
// (POST /api/chat/memory answered `connectorData: true`). Sticky until the memory is cleared:
// a later exchange without connected content does not make the facts already learnt any less
// connected. The chat never composes flagged memory into a turn that may run on a free model.
const MEMORY_CONNECTED_KEY = 'dreamstream_chat_memory_connected';

/** True when the user's local memory may hold facts distilled from connected-account content. */
export const isChatMemoryConnected = (userId?: string): boolean => {
  try {
    return localStorage.getItem(`${MEMORY_CONNECTED_KEY}:${userId || 'anon'}`) === '1';
  } catch {
    // Unreadable storage: assume the safer answer.
    return true;
  }
};

/** Flag the user's local memory as distilled from connected-account content (no-op while it is empty). */
export const markChatMemoryConnected = (userId?: string): void => {
  if (!getChatMemory(userId).trim() || isChatMemoryConnected(userId)) return;
  try {
    localStorage.setItem(`${MEMORY_CONNECTED_KEY}:${userId || 'anon'}`, '1');
  } catch {
    /* ignore */
  }
  notifyChatDataChanged();
};
