// Pure state machine behind useStudio (Comic Studio v4).
//
// The server owns the ComicDoc. The client keeps the last server-confirmed copy (`base`)
// and applies the same DocOps the server streams, guarded by revision numbers:
//   - ops.rev === base.rev + 1  → apply, base.rev = ops.rev
//   - ops.rev <= base.rev       → duplicate (every open stream receives every op batch of
//                                 the session, so concurrent streams deliver each batch
//                                 more than once) → ignore
//   - ops.rev  > base.rev + 1   → a gap; remember how far behind we are (`behindRev`) and
//                                 let the hook refetch if no other stream fills it.
// Local edits are applied optimistically on top of `base` (`optimistic`) and dropped when
// their patch request settles, so a rejected edit simply disappears. `doc` is always the
// view the UI renders: base + optimistic patches.
//
// Everything here is deterministic (time comes in on the action) and unit-tested.
//
// v5 (P1-CLIENTSTATE): ops batches carry `origin` ('user' | 'director' | 'job') and an undo
// `label`. A director batch is queued in `undoInbox` together with the exact base it applied to,
// so useStudio can push its inverse (computed BEFORE apply) onto the undo stack. Ops committed
// outside a stream (an upload answer) apply through `server_ops` with the same revision guard.

import { applyOps, CLIENT_PATCHABLE_OPS, isKnownDocOp, type DocOp } from '../../shared/comic/ops';
// --- history (versions plan §11; H0) ---
import { opActor } from '../../shared/comic/history/touched';
import type { VersionRow } from '../../shared/comic/history/types';
import { STEER_LIMITS, hasLiveWork, type AttachmentTarget, type OpsOrigin, type StudioEvent, type StudioFocus, type StudioLive } from '../../shared/comic/events';
import { getRender, renderTargetKey, type AssetRef, type ComicDoc, type Msg, type RefOwner, type RenderTarget } from '../../shared/comic/doc';
import type { ActivityItem, BoardTab, PendingAttachment, PlanPreview, StudioPresence } from './types';
// --- live agent: the visible message queue (agent-editor plan §3 A1) ---
import { add as addNote, edit as editNote, move as moveNote, moveTo as moveNoteTo, remove as removeNote, requeue, type QueuedNote, type QueueEventHold } from './messageQueue';

// ── Signed URLs ──────────────────────────────────────────────────────────────

export { signedUrlExpiry, urlIsFresh, mergeUrls, URL_FALLBACK_TTL_MS, URL_RESIGN_BEFORE_MS } from './signedAssets';
import { mergeUrls, type UrlEntry } from './signedAssets';
import { ownMessageIn } from './live/awayLine';
export type { UrlEntry } from './signedAssets';

/** Storage path for urlFor() inputs (AssetRef, path string, or nothing). */
export const assetPath = (asset?: AssetRef | string | null): string | undefined => {
  if (!asset) return undefined;
  const path = typeof asset === 'string' ? asset : asset.path;
  return typeof path === 'string' && path ? path : undefined;
};

/** Values urlFor() can return as-is (already displayable). */
export const isDirectUrl = (value: string): boolean => /^(data:|blob:|https?:)/i.test(value);

// ── State ────────────────────────────────────────────────────────────────────

export type StreamKind = 'message' | 'action' | 'patch';

export interface StreamInfo {
  id: string;
  kind: StreamKind;
  /** Action type for action streams (render_pages, pick_style, …). */
  actionType?: string;
  /** A `translate` action stream: the languages it was asked to translate (the iPhone app's run counts them). */
  languages?: string[];
  startedAt: number;
  /** Last `error` event this stream delivered. */
  errored?: string;
  /** Its server code (COOLDOWN, CONTENT_POLICY, …). */
  erroredCode?: string;
  /**
   * Message streams only: the director's reply has landed. The stream stays open for the renders
   * the turn started (live progress), but the server accepts the next message, so the composer does.
   */
  replied?: boolean;
}

/** A user message shown immediately, until the server's `message` op for it lands. */
export interface PendingUserMessage {
  id: string;
  text: string;
  attachments: PendingAttachment[];
  at: number;
  status: 'sending' | 'failed';
  error?: string;
  /** Server code of the failure (COOLDOWN, CONTENT_POLICY, …) so the bubble can tailor its hint. */
  code?: string;
  streamId?: string;
  /** What "Try again" re-sends besides the text (SendOptions). */
  inboxPaths?: string[];
  attachmentTargets?: AttachmentTarget[];
  focus?: StudioFocus;
  /** The option card the message answers (OptionCardAnswer in useStudio), re-sent by "Try again". */
  card?: { id: string; choiceIds?: string[]; custom?: string; reopened?: boolean };
  /** The words came from dictation (SendOptions.input), kept for "Try again". */
  input?: 'voice';
  /** A Simple start's first message (SendOptions.start), kept for "Try again". */
  start?: 'simple';
  /** Words typing help fixed in it (SendOptions.fixed): "Try again" sends the same hint. */
  fixed?: number;
  /**
   * Live queue (plan §3 A1): the notes this message carries. If the server answers BUSY (another tab or device holds
   * the turn) they go back to Up next — drained notes at the head, a message sent straight from the composer at the
   * tail — and no failed bubble shows.
   */
  requeue?: { notes: QueuedNote[]; at: 'head' | 'tail' };
  /**
   * Its stream dropped quietly before the server's copy of the message arrived (RES-1: a phone that slept, a network
   * change): it still reads "sending" until the catch-up read says whether it went. There → the bubble goes; not there
   * and no turn running → it fails calmly, with Try again.
   */
  awaitingSync?: true;
  /** It continues a Director turn that stopped part-way (SendOptions.resume, RES-1): its Try again does too. */
  resume?: true;
}

/** A message whose stream dropped before the server's copy came back, and the catch-up read does not have it. */
export const NOT_SENT_COPY = "This didn't reach the Director. Try again.";

/** The live queue ("Up next", plan §3 A1): notes typed while the director works, and why they wait. */
export interface QueueState {
  notes: QueuedNote[];
  /** A hold set by an event: Stop was pressed, the notes came back after a reload, or the server said BUSY. */
  held: QueueEventHold | null;
  /** BUSY answers in a row (the automatic retry is bounded, messageQueue QUEUE_LIMITS.busyRetries). */
  busyRetries: number;
  /** "Send anyway": the next drain goes past an open question or spend gate once. */
  force: boolean;
  /** "Send now" with steering off (D2): this note goes alone as soon as the director has stopped. */
  express: string | null;
}

export const EMPTY_QUEUE: QueueState = Object.freeze({ notes: [], held: null, busyRetries: 0, force: false, express: null }) as QueueState;

/** The queue slice (absent on a fresh state = empty). */
export const queueOf = (state: Pick<StudioState, 'queue'>): QueueState => state.queue ?? EMPTY_QUEUE;

/**
 * Presence (agent-editor plan §3 A2 "Presence", A4): one live activity line whose `start` named where the director works
 * (`activity.where`). The page editor outlines those balloons ("Director is editing this balloon") and the activity line
 * names the place in words.
 */
export interface PresenceEntry {
  /** The activity line it came from: that line's `end` clears it. */
  activityId: string;
  /**
   * The open streams that delivered its start and have not finished. Every open stream receives every session event, so
   * one start can arrive more than once; the entry goes once none of them can still report the end (`done`, `error`,
   * the stream closing).
   */
  streamIds: string[];
  /** What the controller exposes (StudioController.presence); the same object while the entry lives. */
  presence: StudioPresence;
}

/** Live presence entries kept (oldest dropped). The newest is the one the studio shows. */
export const MAX_PRESENCE = 8;
/** Ids longer than this are not ours (page and line ids are short `pg_…` / `ln_…` strings): dropped. */
const MAX_PRESENCE_ID_CHARS = 120;

const presenceId = (v: unknown): string | undefined => (typeof v === 'string' && v && v.length <= MAX_PRESENCE_ID_CHARS ? v : undefined);

/**
 * The place an `activity` event names, bounded: its page id and at most STEER_LIMITS.whereLines distinct line ids, or
 * null when it names nothing usable (no `where`, an empty one, or the wrong shapes). Pure; never throws.
 */
export const presenceWhere = (where: unknown): Pick<StudioPresence, 'pageId' | 'lineIds'> | null => {
  if (!where || typeof where !== 'object') return null;
  const w = where as { pageId?: unknown; lineIds?: unknown };
  const pageId = presenceId(w.pageId);
  const lineIds: string[] = [];
  if (Array.isArray(w.lineIds)) {
    // Bounded work whatever arrives: a few times the cap, then stop.
    for (const raw of w.lineIds.slice(0, STEER_LIMITS.whereLines * 4)) {
      const id = presenceId(raw);
      if (id && !lineIds.includes(id)) lineIds.push(id);
      if (lineIds.length >= STEER_LIMITS.whereLines) break;
    }
  }
  return pageId || lineIds.length ? { ...(pageId ? { pageId } : {}), lineIds } : null;
};

/** Where the director is working right now (the newest live entry), or null. The same object while it lives. */
export const presenceOf = (state: Pick<StudioState, 'presence'>): StudioPresence | null => {
  const list = state.presence;
  return list && list.length ? list[list.length - 1].presence : null;
};

/**
 * Where the director is working, in words: "page 2 · 1 balloon", "page 2", "3 balloons". The page comes from the
 * presence's page id, else from the page that holds its first known balloon (a page the doc does not have yet is left
 * out rather than guessed). Null when there is nothing to say. Pure: the activity line (conversation/ActivityLine.tsx)
 * and the editor's outline and Layers badge (board/) share it.
 */
export const presencePlace = (doc: Pick<ComicDoc, 'pages'> | null | undefined, presence: Pick<StudioPresence, 'pageId' | 'lineIds'> | null | undefined): string | null => {
  if (!presence) return null;
  const lineIds = Array.isArray(presence.lineIds) ? presence.lineIds : [];
  const pages = Array.isArray(doc?.pages) ? doc.pages : [];
  let page = presence.pageId ? pages.find((p) => p.id === presence.pageId) : undefined;
  if (!page && lineIds.length) {
    const ids = new Set(lineIds);
    page = pages.find((p) => p.panels?.some((panel) => panel.lines?.some((line) => ids.has(line.id))));
  }
  const n = lineIds.length;
  const parts = [page && typeof page.n === 'number' ? `page ${page.n}` : null, n ? `${n} ${n === 1 ? 'balloon' : 'balloons'}` : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
};

export interface OptimisticPatch {
  id: string;
  ops: DocOp[];
}

/** A director batch waiting to become an undo entry: the base it applied to + its ops. */
export interface DirectorBatch {
  rev: number;
  before: ComicDoc;
  ops: DocOp[];
  label?: string;
  at: number;
  /** The stream (one director reply) it came from: batches of one reply undo together. */
  streamId?: string;
  /** VIS-2: whose Undo it is ('user': a free action or a directed take the person started). Absent: the Director's. */
  origin?: 'user' | 'director';
  /** VIS-2: the exact ops to replay, named by the server (events.ts OpsUndo). */
  explicit?: { forward: DocOp[]; inverse: DocOp[] };
  /** VIS-2: the notice's second sentence. */
  note?: string;
}

/** VIS-2: how many landed takes a visit remembers for the Change card (the newest are the ones it shows). */
const MAX_TAKES_LANDED = 24;
/** Replies kept in `repliesLanded` (as far back as "undo that" looks: structure/undoLast.ts LOOK_BACK). */
const MAX_REPLIES_LANDED = 40;

/** Keep at most this many director batches queued (the hook drains them every render). */
export const MAX_UNDO_INBOX = 50;

export interface StudioState {
  /** Last server-confirmed doc. */
  base: ComicDoc | null;
  /** What the UI renders: base + optimistic patches. */
  doc: ComicDoc | null;
  optimistic: OptimisticPatch[];
  loading: boolean;
  loadError: string | null;
  urls: Record<string, UrlEntry>;
  drafts: Record<string, string>;
  activity: ActivityItem[];
  streams: Record<string, StreamInfo>;
  pendingMessage: PendingUserMessage | null;
  error: string | null;
  /** Highest revision the server told us about (hello/ops/done). */
  behindRev: number;
  /** The server is at an older revision than us (restart/rollback) — refetch now. */
  hardRefresh: boolean;
  /** A stream broke mid-way — refetch once every stream has settled. */
  syncDue: boolean;
  /**
   * The pending resync was asked for only by live work this tab watched (an attach that dropped, or one that stopped on
   * its backstop; fx-sleep): the person did nothing, so a failed read shows no error line. Optional; absent = not quiet.
   */
  quietSync?: boolean;
  /**
   * The mirror may differ from the server at its own revision (RES-1): a batch that dropped a clear (mayHaveDroppedClears),
   * an op this build does not know (hardRefresh says so too), a history restore or switch, a whole-comic read the page
   * hid before it answered. The next read takes the whole comic, never `since` the revision on screen (that would answer
   * "unchanged" and keep the gap). Cleared by a whole-comic read that answered. Optional; absent = a `since` read is fine.
   */
  fullRead?: true;
  refreshing: boolean;
  cancelling: boolean;
  /** USD the last finished turn/job reported (`done.spentUsd`). */
  lastSpentUsd: number | null;
  /** USD the software saved in the last turn/job (`done.savedUsd`, decisions-final #6). */
  lastSavedUsd: number | null;
  /** Server code of `error` (COOLDOWN, CONTENT_POLICY, LIMIT, NOT_READY, …). */
  errorCode: string | null;
  /** Revision bump counter for "the latest ops touched X" consumers. */
  lastOps: { rev: number; ops: DocOp[]; echo: boolean; origin?: OpsOrigin; label?: string } | null;
  /** Director batches not yet pushed onto the undo stack (oldest first). */
  undoInbox: DirectorBatch[];
  // --- history (versions plan §6.1, §11; optional so an older state shape stays valid) ---
  /** Revision of the latest `history_restore` batch: the hook clears its undo stack (inverses computed against the
   *  old doc would misapply). */
  historyRestoreRev?: number;
  /** When (client clock) the latest AI change the local undo stack cannot invert landed (a re-plan, a translation or
   *  render run): a typed "undo" offers "Restore what you had just before it" instead (history_undo_ai). */
  aiChangeAt?: number;
  /** The latest moment the server saved (the `history` event): an open History panel updates live. */
  lastHistoryVersion?: VersionRow;
  /**
   * VIS-2: the drawings of the directed takes that landed while this studio was open (VersionMeta.change), oldest first.
   * The Change card speaks only for these: a take from an earlier visit is finished work. Optional; absent = none.
   */
  takesLanded?: string[];
  /**
   * The Director's replies with work on them that landed while this studio was open, oldest first (this browser's clock):
   * `asked` when the message it answers landed, `at` when the reply did. "Undo that" reads which is newer, the reply or
   * the last change in this tab. Optional; absent = none.
   */
  repliesLanded?: { id: string; asked: number; at: number }[];
  /** When the newest message of the person's landed (this browser's clock). */
  askedAt?: number;
  /**
   * The revision that last changed each board tab from outside this tab (the Director, a job, a picture landing; never
   * the person's own edit coming back). useStudio reads it against what the person has opened since: a dot on the tab.
   * Optional; absent = nothing changed in this visit.
   */
  touched?: TabRevs;
  // --- live agent (plan §3 A1; optional so an older state shape stays valid; absent = empty) ---
  queue?: QueueState;
  // --- live agent: presence (plan §3 A2/A4; optional; absent = nobody is anywhere) ---
  /** Live activity lines that named where they work, oldest first (presenceOf reads the newest). */
  presence?: PresenceEntry[];
  // --- the page plan as it is written (optional; absent = none is being written) ---
  planPreview?: PlanPreview;
  // --- live work (fx-sleep; optional; absent = no reply streaming) ---
  /**
   * The stream each streaming reply takes its words from (msgId → streamId). Every open stream of a comic hears the
   * session's events, so an attach (or an action stream) beside a message stream delivers each delta too: one source
   * per reply, so no word is written twice. Another stream takes over once that one has ended.
   */
  draftFeeds?: Record<string, string>;
}

/** A revision per board tab (StudioState.touched). */
export type TabRevs = Readonly<Partial<Record<BoardTab, number>>>;

export const initialStudioState = (): StudioState => ({
  base: null,
  doc: null,
  optimistic: [],
  loading: true,
  loadError: null,
  urls: {},
  drafts: {},
  activity: [],
  streams: {},
  pendingMessage: null,
  error: null,
  behindRev: 0,
  hardRefresh: false,
  syncDue: false,
  refreshing: false,
  cancelling: false,
  lastSpentUsd: null,
  lastSavedUsd: null,
  errorCode: null,
  lastOps: null,
  undoInbox: []
});

export type StudioReducerAction =
  | { type: 'load_start' }
  | { type: 'load_success'; doc: ComicDoc; urls?: Record<string, string>; now: number }
  /** The comic as this tab last saw it (live/studioSnapshot.ts), shown while the first read is on its way (RES-1). */
  | { type: 'load_snapshot'; doc: ComicDoc; urls?: Record<string, UrlEntry> }
  | { type: 'load_error'; message: string }
  | { type: 'refresh_start' }
  /**
   * `unchanged`: a `since` read found the server at the revision this read started from (RES-1); `doc` is the studio's
   * own copy then, never taken over a newer base, and a whole-comic read still due stays due.
   */
  | { type: 'refresh_success'; doc: ComicDoc; urls?: Record<string, string>; now: number; live?: StudioLive; unchanged?: true }
  /** `fullRead`: a whole-comic read ended without an answer (the page hid): the next read takes the whole comic. */
  | { type: 'refresh_error'; message?: string; fullRead?: true }
  | { type: 'stream_start'; streamId: string; kind: StreamKind; actionType?: string; languages?: string[]; now: number }
  | { type: 'stream_event'; streamId: string; event: StudioEvent; now: number }
  | { type: 'stream_end'; streamId: string; error?: string; code?: string; aborted?: boolean; lost?: boolean; now: number }
  /** Ops the server committed outside a stream (e.g. a ref upload answer); same revision guard. */
  | { type: 'server_ops'; rev: number; ops: DocOp[]; origin?: OpsOrigin; label?: string; now: number }
  /** The hook pushed every queued director batch up to this revision onto the undo stack. */
  | { type: 'undo_inbox_drain'; upToRev: number }
  | { type: 'message_pending'; message: PendingUserMessage }
  | { type: 'message_dismiss' }
  | { type: 'patch_local'; patch: OptimisticPatch; now: number }
  | { type: 'patch_settled'; ids: string[]; error?: string; code?: string; now: number }
  | { type: 'urls_merge'; urls: Record<string, string>; now: number }
  | { type: 'urls_invalidate'; paths: string[] }
  | { type: 'set_error'; message: string | null; code?: string | null }
  | { type: 'cancel_start' }
  | { type: 'cancel_end' }
  // --- live agent: the message queue (plan §3 A1) ---
  | { type: 'queue_add'; note: QueuedNote }
  | { type: 'queue_edit'; id: string; text: string }
  | { type: 'queue_remove'; id: string }
  | { type: 'queue_move'; id: string; dir: -1 | 1 }
  | { type: 'queue_move_to'; id: string; index: number }
  | { type: 'queue_clear' }
  /** These notes left the queue to be sent (a drain, Send now): the force, the express and a BUSY hold clear; a Stop or reload hold stays on the rest. */
  | { type: 'queue_take'; ids: string[] }
  | { type: 'queue_hold'; held: QueueEventHold }
  /** "Send anyway" / "Send" / "Try again": the hold lifts and the next drain may pass a question or a gate. */
  | { type: 'queue_release' }
  /** The bounded automatic retry after BUSY. */
  | { type: 'queue_retry' }
  /** Notes saved in this tab before a reload: shown, never auto-sent. */
  | { type: 'queue_restore'; notes: QueuedNote[] }
  /**
   * "Send now" with steering off: this note moves to the head and goes alone once the director has stopped. `keepHold`
   * (Send now while offline, ag-queue): a Stop or reload hold stays on the rest, as queue_take keeps it, so only this
   * note goes once the device is back.
   */
  | { type: 'queue_express'; id: string; keepHold?: boolean }
  // --- live turns (liveturn LT-2) ---
  /**
   * The studio opened a comic whose message or action streams kept running while no studio showed it
   * (live/studioStreams.ts): those streams, the reply so far, the steps, presence and the pending bubble join this
   * state, and the doc the streams committed replaces the loaded one only when it is newer (the GET may have been
   * answered before the last commit). Nothing is added twice: ids already here are kept.
   */
  | {
      type: 'streams_adopt';
      streams: StreamInfo[];
      drafts?: Record<string, string>;
      activity?: ActivityItem[];
      presence?: PresenceEntry[];
      planPreview?: PlanPreview | null;
      doc?: ComicDoc | null;
      urls?: Record<string, UrlEntry>;
      pendingMessage?: PendingUserMessage | null;
      /** What the work hit while no studio watched (shown only when this state has no error of its own). */
      error?: { message: string; code?: string } | null;
      now: number;
    };

const MAX_ACTIVITY = 24;

// ── Derivations ──────────────────────────────────────────────────────────────

/** base + optimistic patches. Optimistic ops are client-patchable content edits, all idempotent. */
export const deriveDoc = (base: ComicDoc | null, optimistic: OptimisticPatch[]): ComicDoc | null => {
  if (!base) return null;
  if (!optimistic.length) return base;
  const viewed = optimistic.reduce((doc, patch) => applyOps(doc, patch.ops, base.updatedAt), base);
  return { ...viewed, rev: base.rev };
};

const withView = (state: StudioState): StudioState => ({ ...state, doc: deriveDoc(state.base, state.optimistic) });

/** The action type of an attach stream (useStudio; live-agent.md §11): it hears the comic's running work, runs nothing. */
export const ATTACH_ACTION = 'attach';

/** A resync only live work asked for: quiet unless something else already wants one (see StudioState.quietSync). */
const quietSyncOf = (state: StudioState): boolean => !state.syncDue || !!state.quietSync;

/** True when the client is (or may be) out of sync with the server and should refetch. */
export const needsRefresh = (state: StudioState): boolean =>
  !!state.base && (state.hardRefresh || state.base.rev < state.behindRev || (state.syncDue && !Object.keys(state.streams).length));

/** Streams that make the studio "busy" (patch streams are silent saves). */
export const visibleStreams = (state: StudioState): StreamInfo[] =>
  Object.values(state.streams).filter((s) => s.kind !== 'patch');

/** A director turn is in flight: a message stream whose reply has not landed yet (renders may go on after). */
export const isMessageBusy = (state: StudioState): boolean =>
  Object.values(state.streams).some((s) => s.kind === 'message' && !s.replied);

/** A `plan_pages` action is running: it holds the server's turn lock (routes/comic.ts runExclusive), like a turn. */
export const isPlanning = (state: StudioState): boolean =>
  Object.values(state.streams).some((s) => s.kind === 'action' && s.actionType === 'plan_pages');

/**
 * The server's turn lock is (or may be) held by this tab: a director turn whose reply has not landed, or a
 * `plan_pages` action (plan §3 A1). A message sent now would be refused BUSY, so the live queue keeps it instead.
 */
export const isTurnLocked = (state: StudioState): boolean => isMessageBusy(state) || isPlanning(state);

export const isRenderBusy = (status?: string): boolean => status === 'queued' || status === 'rendering';

export const isTargetRendering = (doc: ComicDoc | null, target: RenderTarget): boolean =>
  !!doc && isRenderBusy(getRender(doc, target)?.status);

/** Pages currently queued or drawing. */
export const renderingPageCount = (doc: ComicDoc | null): number =>
  doc ? doc.pages.filter((p) => isRenderBusy(p.render.status)).length : 0;

/** Everything queued or drawing (pages, sheets, places, style options, cover). */
export const renderingCount = (doc: ComicDoc | null): number => {
  if (!doc) return 0;
  let n = 0;
  doc.pages.forEach((p) => (n += isRenderBusy(p.render.status) ? 1 : 0));
  doc.cast.forEach((c) => (n += isRenderBusy(c.sheet.status) ? 1 : 0));
  doc.places.forEach((p) => (n += isRenderBusy(p.sheet.status) ? 1 : 0));
  doc.style.options.forEach((o) => (n += isRenderBusy(o.render.status) ? 1 : 0));
  n += isRenderBusy(doc.cover.render.status) ? 1 : 0;
  return n;
};

const TAB_BY_RENDER_KIND: Record<RenderTarget['kind'], BoardTab> = {
  page: 'pages',
  cover: 'cover',
  sheet: 'cast',
  place: 'cast',
  style_option: 'style'
};

const tabForOwner = (owner: RefOwner | undefined): BoardTab | null =>
  owner?.kind === 'character' || owner?.kind === 'place' ? 'cast' : owner?.kind === 'style' ? 'style' : null;

const tabForOp = (op: DocOp): BoardTab | null => {
  switch (op.op) {
    case 'character':
    case 'character_remove':
    case 'place':
    case 'place_remove':
      return 'cast';
    case 'style':
    case 'style_option':
    case 'style_options_clear':
      return 'style';
    case 'pages':
    case 'page':
    case 'page_panels':
    case 'panel':
    case 'line':
    case 'line_move':
    case 'balloons':
    case 'balloon':
    case 'plan_status':
      return 'pages';
    case 'cover':
      return 'cover';
    case 'render':
      return TAB_BY_RENDER_KIND[op.target.kind] || null;
    case 'brief':
    case 'note_add':
    case 'source':
      return 'story';
    // v5
    case 'letter_style':
    case 'line_style':
    case 'pages_reorder':
    case 'page_insert':
    case 'page_duplicate':
    case 'page_delete':
    case 'page_restore':
    case 'pages_flow':
    case 'book':
      return 'pages';
    case 'render_use':
      return TAB_BY_RENDER_KIND[op.target?.kind] || null;
    case 'ref_add':
    case 'ref_patch':
    case 'ref_move':
    case 'ref_remove':
      return tabForOwner(op.owner);
    case 'ref_transfer':
      return tabForOwner(op.to);
    case 'edition':
    case 'translation':
    case 'translations':
    case 'edition_text':
    case 'edition_balloon':
    case 'glossary_term':
      return 'languages';
    default:
      // format/settings/message/spend/gate/memory/reader/version_star/asset_meta/safety/publication
      // don't move the board.
      return null;
  }
};

/** The board tabs a batch changed, each once (none for a message, a price, a setting). */
export const tabsChangedBy = (ops: DocOp[]): BoardTab[] => {
  const tabs = new Set<BoardTab>();
  for (const op of ops) {
    const tab = tabForOp(op);
    if (tab) tabs.add(tab);
  }
  return [...tabs];
};

/** Something the Cover page shows: its words, its picture, or the comic's own title, which stands in for a missing one. */
const showsOnCover = (op: DocOp): boolean => tabForOp(op) === 'cover' || (op.op === 'brief' && !!op.patch && 'title' in op.patch);

/** The page plan landing, or a page being drawn: waiting for its turn, on its way, or its new picture. */
const makesPages = (op: DocOp): boolean =>
  op.op === 'pages' || (op.op === 'render' && op.target?.kind === 'page' && (op.patch?.status === 'queued' || op.patch?.status === 'rendering' || !!op.patch?.asset));

/**
 * Where a batch brings the board (null: it stays). Only pages being made do, to Pages: any other change leaves the page
 * the person is on and puts a dot on its own tab (`touched`). The cover is on two pages, its own and a card in Pages, so
 * a run that draws it with the pages leaves neither.
 */
export const followTab = (ops: DocOp[], current: BoardTab): BoardTab | null => {
  if (current === 'pages' || !ops.some(makesPages)) return null;
  return current === 'cover' && ops.some(showsOnCover) ? null : 'pages';
};

/**
 * Server op shapes that always carry a field clear (`error: undefined` when a render is
 * queued/finished, `presetId: undefined` when a style option is locked). JSON drops
 * `undefined`, so when the key is missing on arrival the client can't apply the clear —
 * resync once the studio is idle. (A server that sends `null` keeps the key: no resync.)
 */
export const mayHaveDroppedClears = (ops: DocOp[]): boolean =>
  ops.some((op) => {
    if (op.op === 'render') {
      const status = op.patch?.status;
      return (status === 'queued' || status === 'ready') && !Object.prototype.hasOwnProperty.call(op.patch, 'error');
    }
    if (op.op === 'style') return op.patch?.status === 'locked' && !Object.prototype.hasOwnProperty.call(op.patch, 'presetId');
    return false;
  });

const ownerSig = (v: unknown): string | undefined => {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as { kind?: unknown; id?: unknown };
  return typeof o.kind === 'string' ? (typeof o.id === 'string' ? `${o.kind}:${o.id}` : o.kind) : undefined;
};
const targetSig = (v: unknown): string | undefined => {
  if (!v || typeof v !== 'object' || typeof (v as { kind?: unknown }).kind !== 'string') return undefined;
  try {
    return renderTargetKey(v as RenderTarget);
  } catch {
    return undefined;
  }
};

/** Signature used to recognize the server's echo of our own patch (sanitized values may differ). */
const opSignature = (op: DocOp): string => {
  const o = op as unknown as Record<string, unknown>;
  const lineIds = Array.isArray(o.lineIds) ? (o.lineIds as unknown[]).join(',') : undefined;
  return [op.op, o.id, o.newId, o.pageId, o.panelId, o.lineId, lineIds, o.lang, o.field, o.path, targetSig(o.target), ownerSig(o.owner), ownerSig(o.from), ownerSig(o.to)]
    .filter((v) => v !== undefined && v !== null && v !== '')
    .join(':');
};

export const isEchoOf = (ops: DocOp[], optimistic: OptimisticPatch[]): boolean => {
  if (!optimistic.length) return false;
  const sig = ops.map(opSignature).join('|');
  return optimistic.some((p) => p.ops.map(opSignature).join('|') === sig) || sig === optimistic.flatMap((p) => p.ops).map(opSignature).join('|');
};

/** Live (started, not ended) activity lines, oldest first. */
export const activeActivities = (activity: ActivityItem[]): ActivityItem[] => activity.filter((a) => a.phase === 'start');

/** Conversation messages with any streaming drafts that have no message yet appended. */
export interface ConversationEntry {
  msg: Msg;
  /** Streaming text not yet committed to the message. */
  draft?: string;
}

export const conversationEntries = (doc: ComicDoc | null, drafts: Record<string, string>): ConversationEntry[] => {
  const messages = doc?.conversation || [];
  const ids = new Set(messages.map((m) => m.id));
  const out: ConversationEntry[] = messages.map((msg) => {
    const draft = drafts[msg.id];
    // Show the draft while it is longer than what has been committed (streaming text).
    return draft && draft.length > (msg.text || '').length ? { msg, draft } : { msg };
  });
  for (const [msgId, text] of Object.entries(drafts)) {
    if (ids.has(msgId) || !text) continue;
    out.push({ msg: { id: msgId, role: 'assistant', text: '', at: 0 }, draft: text });
  }
  return out;
};

// ── Event handling ───────────────────────────────────────────────────────────

const upsertActivity = (activity: ActivityItem[], event: Extract<StudioEvent, { type: 'activity' }>, now: number): ActivityItem[] => {
  const idx = activity.findIndex((a) => a.id === event.id);
  if (idx === -1) {
    if (event.phase === 'end') return activity; // an end for a line we never saw (joined late)
    return [
      ...activity,
      { id: event.id, label: event.label, phase: 'start' as const, at: now, ...(event.cost ? { cost: event.cost } : {}), ...(event.source === 'director' ? { source: 'director' as const } : {}) }
    ].slice(-MAX_ACTIVITY);
  }
  const next = activity.slice();
  next[idx] = {
    ...next[idx],
    label: event.label || next[idx].label,
    phase: event.phase,
    ...(event.phase === 'end' ? { ok: event.ok !== false } : {}),
    ...(event.cost ? { cost: event.cost } : {}),
    at: now
  };
  return next;
};

// ── Presence (plan §3 A2 "Presence", A4) ─────────────────────────────────────

/** The state with this presence list (unchanged state when the list did not change). */
const withPresence = (state: StudioState, next: PresenceEntry[] | undefined): StudioState =>
  next === state.presence ? state : { ...state, presence: next };

/**
 * An activity event's effect on presence: a `start` that names a place adds an entry (the same start arriving on
 * another open stream only adds that stream); that activity's `end` removes it, whichever stream delivers it. Events
 * without a usable `where` change nothing.
 */
const presenceOnActivity = (entries: PresenceEntry[] | undefined, streamId: string, event: Extract<StudioEvent, { type: 'activity' }>, now: number): PresenceEntry[] | undefined => {
  const list = entries ?? [];
  const idx = list.findIndex((e) => e.activityId === event.id);
  if (event.phase === 'end') return idx === -1 ? entries : list.filter((_, i) => i !== idx);
  if (event.phase !== 'start') return entries;
  if (idx !== -1) {
    const entry = list[idx];
    if (entry.streamIds.includes(streamId)) return entries;
    const next = list.slice();
    next[idx] = { ...entry, streamIds: [...entry.streamIds, streamId] };
    return next;
  }
  const where = presenceWhere(event.where);
  if (!where) return entries;
  const label = typeof event.label === 'string' ? event.label.trim() : '';
  const entry: PresenceEntry = { activityId: event.id, streamIds: [streamId], presence: { ...where, label: label || 'Working', at: now } };
  return [...list, entry].slice(-MAX_PRESENCE);
};

/**
 * A stream finished (`done`, `error`, or it closed): it can no longer report an end, so it lets go of every entry it
 * delivered. An entry another open stream also delivered stays until that one finishes or the end arrives.
 */
const presenceWithoutStream = (entries: PresenceEntry[] | undefined, streamId: string): PresenceEntry[] | undefined => {
  if (!entries?.length || !entries.some((e) => e.streamIds.includes(streamId))) return entries;
  const next: PresenceEntry[] = [];
  for (const e of entries) {
    if (!e.streamIds.includes(streamId)) next.push(e);
    else if (e.streamIds.length > 1) next.push({ ...e, streamIds: e.streamIds.filter((id) => id !== streamId) });
  }
  return next;
};

const landedText = (msg: Msg | undefined) => (msg?.text || '').trim();

const applyOpsEvent = (state: StudioState, event: Extract<StudioEvent, { type: 'ops' }>, now: number, streamId?: string): StudioState => {
  const base = state.base;
  if (!base || !Array.isArray(event.ops) || typeof event.rev !== 'number') return state;
  if (event.rev <= base.rev) return state; // already applied (another stream delivered it)
  if (event.rev !== base.rev + 1) return { ...state, behindRev: Math.max(state.behindRev, event.rev) };

  const knownIds = new Set(base.conversation.map((m) => m.id));
  const nextBase: ComicDoc = { ...applyOps(base, event.ops, now), rev: event.rev };
  // --- history: an op this build does not know left the mirror unchanged where the server's doc changed — refetch
  //     now (old tabs, newer server; versions plan §11). A restore resets the local undo stack. ---
  const unknownOp = event.ops.some((op) => !isKnownDocOp(op));
  const droppedClears = mayHaveDroppedClears(event.ops);
  const restored = event.ops.some((op) => op?.op === 'history_restore');
  const aiChange =
    !!event.origin && event.origin !== 'user' && event.ops.some((op) => !!op && !CLIENT_PATCHABLE_OPS.has(op.op) && opActor(op, event.origin, base) === 'ai');

  let drafts = state.drafts;
  let pendingMessage = state.pendingMessage;
  let queue = state.queue;
  let replyLanded = false;
  let askedAt = state.askedAt;
  let repliesLanded = state.repliesLanded;
  for (const op of event.ops) {
    if (op.op === 'message') {
      if (!knownIds.has(op.msg.id)) {
        if (op.msg.role === 'user') askedAt = now;
        else if (op.msg.receipt?.items?.length) repliesLanded = [...(repliesLanded ?? []), { id: op.msg.id, asked: askedAt ?? now, at: now }].slice(-MAX_REPLIES_LANDED);
      }
      // The committed assistant text replaces the streamed draft once it has text.
      if (drafts[op.msg.id] !== undefined && landedText(op.msg)) {
        drafts = { ...drafts };
        delete drafts[op.msg.id];
      }
      // Our optimistic user bubble is replaced by the server's copy.
      if (pendingMessage && op.msg.role === 'user' && !knownIds.has(op.msg.id)) {
        // Live queue: the server took a message that carried queued notes, so the BUSY retries start over.
        if (pendingMessage.requeue && queue?.busyRetries) queue = { ...queue, busyRetries: 0 };
        pendingMessage = null;
      }
      // The director's reply: a NEW assistant message with text, committed by the turn itself and
      // delivered by a stream (a job notice carries origin 'job'; an older message re-committed,
      // e.g. with an option answer recorded on its card, is not new; server_ops have no stream).
      if (streamId && op.msg.role === 'assistant' && !event.origin && !knownIds.has(op.msg.id) && landedText(op.msg)) replyLanded = true;
    } else if (op.op === 'message_patch' && typeof op.patch.text === 'string' && op.patch.text.trim() && drafts[op.id] !== undefined) {
      drafts = { ...drafts };
      delete drafts[op.id];
    }
  }
  // One director turn runs at a time, and every open stream delivers every batch (whichever gets
  // it first applies it), so a landed reply answers every message stream still waiting for one.
  const streams =
    replyLanded && Object.values(state.streams).some((s) => s.kind === 'message' && !s.replied)
      ? Object.fromEntries(Object.entries(state.streams).map(([id, s]) => [id, s.kind === 'message' && !s.replied ? { ...s, replied: true } : s]))
      : state.streams;

  const origin = event.origin;
  const label = typeof event.label === 'string' && event.label.trim() ? event.label.trim() : undefined;
  // A director edit is undoable: queue it with the exact base it applied to (inverse before apply).
  // VIS-2: a batch the server says the person can undo (a free action they started, a directed take landing) is queued
  // the same way, under its own name, whatever its origin (events.ts OpsUndo; sent only when exact).
  const undo = event.undo && typeof event.undo === 'object' && typeof event.undo.label === 'string' && event.undo.label.trim() ? event.undo : undefined;
  const queued: DirectorBatch | null = !event.ops.length
    ? null
    : undo
      ? {
          rev: event.rev,
          before: base,
          ops: event.ops,
          label: undo.label,
          at: now,
          origin: origin === 'director' ? 'director' : 'user',
          ...(Array.isArray(undo.forward) && Array.isArray(undo.inverse) ? { explicit: { forward: undo.forward, inverse: undo.inverse } } : {}),
          ...(typeof undo.note === 'string' && undo.note ? { note: undo.note } : {})
        }
      : origin === 'director'
        ? { rev: event.rev, before: base, ops: event.ops, ...(label ? { label } : {}), at: now, ...(streamId ? { streamId } : {}) }
        : null;
  const undoInbox = restored ? [] : queued ? [...state.undoInbox, queued].slice(-MAX_UNDO_INBOX) : state.undoInbox;
  // VIS-2: a directed take landing now (its render patch carries VersionMeta.change) is this visit's to show.
  const landedNow = event.ops.flatMap((op) => {
    if (op?.op !== 'render' || op.target?.kind !== 'page') return [];
    const patch = op.patch as { asset?: { path?: unknown }; change?: { panelIds?: unknown } } | undefined;
    const path = patch?.asset?.path;
    return typeof path === 'string' && path && Array.isArray(patch?.change?.panelIds) && patch.change.panelIds.length ? [path] : [];
  });
  const takesLanded = landedNow.length ? [...(state.takesLanded ?? []).filter((p) => !landedNow.includes(p)), ...landedNow].slice(-MAX_TAKES_LANDED) : state.takesLanded;

  // Our own edit coming back (or another tab of ours): never yank the board for it, and nothing to point out.
  const echo = origin === 'user' || isEchoOf(event.ops, state.optimistic);
  const changed = echo ? [] : tabsChangedBy(event.ops);

  return withView({
    ...state,
    base: nextBase,
    streams,
    drafts,
    pendingMessage,
    ...(changed.length ? { touched: { ...state.touched, ...Object.fromEntries(changed.map((tab) => [tab, event.rev])) } } : {}),
    ...(queue !== state.queue ? { queue } : {}),
    behindRev: Math.max(state.behindRev, event.rev),
    syncDue: state.syncDue || droppedClears,
    // The mirror is now at the server's revision without what that batch dropped: only a whole-comic read mends it.
    ...(droppedClears || unknownOp ? { fullRead: true as const } : {}),
    ...(unknownOp ? { hardRefresh: true } : {}),
    ...(restored ? { historyRestoreRev: event.rev } : {}),
    ...(aiChange ? { aiChangeAt: now } : {}),
    ...(takesLanded !== state.takesLanded ? { takesLanded } : {}),
    ...(repliesLanded !== state.repliesLanded ? { repliesLanded } : {}),
    ...(askedAt !== state.askedAt ? { askedAt } : {}),
    lastOps: {
      rev: event.rev,
      ops: event.ops,
      echo,
      ...(origin ? { origin } : {}),
      ...(label ? { label } : {})
    },
    undoInbox
  });
};

/**
 * An attach that joined mid-reply (its `hello.drafts`, live-agent.md §11): each reply the director is writing, whole so
 * far. It replaces a shorter copy (the part a dropped stream had brought), never a reply that already landed, and this
 * stream brings that reply's next words.
 */
const joinDrafts = (state: StudioState, streamId: string, incoming: Record<string, string> | undefined): StudioState => {
  if (!incoming) return state;
  let drafts: Record<string, string> | null = null;
  let draftFeeds: Record<string, string> | null = null;
  for (const [msgId, text] of Object.entries(incoming)) {
    if (!msgId || typeof text !== 'string' || !text) continue;
    if (landedText(state.base?.conversation.find((m) => m.id === msgId))) continue;
    if ((state.drafts[msgId] || '').length >= text.length) continue;
    drafts = drafts ?? { ...state.drafts };
    drafts[msgId] = text;
    draftFeeds = draftFeeds ?? { ...state.draftFeeds };
    draftFeeds[msgId] = streamId;
  }
  return drafts ? { ...state, drafts, draftFeeds: draftFeeds ?? state.draftFeeds } : state;
};

// ── The page plan as it is written ────────────────────────────────────────────

const withPlanPreview = (state: StudioState, next: PlanPreview | undefined): StudioState => {
  if (next === state.planPreview) return state;
  const { planPreview: _gone, ...rest } = state;
  return next ? { ...rest, planPreview: next } : rest;
};

/**
 * The preview after one plan_progress event. Pages join by number, so a page the writer corrected replaces its own
 * wireframe in place. The same event heard on two streams (this tab's own and an attach) changes nothing twice. A
 * finished or failed plan leaves no preview: the plan itself arrives as ops.
 */
export const planPreviewAfter = (
  prev: PlanPreview | undefined,
  streamId: string,
  event: Extract<StudioEvent, { type: 'plan_progress' }>,
  now: number
): PlanPreview | undefined => {
  if (event.phase === 'done' || event.phase === 'failed') return prev && prev.id !== event.id ? prev : undefined;
  const own = prev?.id === event.id ? prev : undefined;
  const pages = event.pages?.length ? { ...own?.pages, ...Object.fromEntries(event.pages.map((p) => [p.n, p])) } : own?.pages ?? {};
  return {
    id: event.id,
    phase: event.phase,
    total: event.total,
    done: Math.max(own?.done ?? 0, event.done),
    outline: event.outline ?? own?.outline ?? [],
    pages,
    startedAt: own?.startedAt ?? now,
    streamIds: own ? (own.streamIds.includes(streamId) ? own.streamIds : [...own.streamIds, streamId]) : [streamId]
  };
};

const handleEvent = (state: StudioState, streamId: string, event: StudioEvent, now: number): StudioState => {
  switch (event.type) {
    case 'hello': {
      if (!state.base || typeof event.rev !== 'number') return state;
      const joined = joinDrafts(state, streamId, event.drafts);
      // The server is BEHIND us: it restarted from an older save. Our copy can't be trusted.
      if (event.rev < state.base.rev) return { ...joined, hardRefresh: true };
      return { ...joined, behindRev: Math.max(state.behindRev, event.rev) };
    }
    case 'ops':
      return typeof event.rev === 'number' ? applyOpsEvent(state, event, now, streamId) : state;
    case 'delta': {
      if (!event.msgId || typeof event.text !== 'string' || !event.text) return state;
      const feed = state.draftFeeds?.[event.msgId];
      if (feed && feed !== streamId && state.streams[feed]) return state; // another open stream already brings these words
      return {
        ...state,
        drafts: { ...state.drafts, [event.msgId]: (state.drafts[event.msgId] || '') + event.text },
        ...(feed === streamId ? {} : { draftFeeds: { ...state.draftFeeds, [event.msgId]: streamId } })
      };
    }
    case 'activity':
      return event.id
        ? withPresence(
            { ...state, activity: upsertActivity(state.activity, event, now) },
            // While Stop winds down a start names no place (the server has not seen the cancel yet): presence stays
            // cleared, as the activity line says nothing about a place then. An end still removes its entry.
            state.cancelling && event.phase === 'start' ? state.presence : presenceOnActivity(state.presence, streamId, event, now)
          )
        : state;
    case 'urls':
      return { ...state, urls: mergeUrls(state.urls, event.urls, now) };
    case 'plan_progress':
      return withPlanPreview(state, planPreviewAfter(state.planPreview, streamId, event, now));
    case 'error': {
      const message = (event.message || '').trim() || 'Something went wrong in the studio.';
      const stream = state.streams[streamId];
      const code = typeof event.code === 'string' && event.code ? event.code : null;
      return withPresence(
        {
          ...state,
          error: message,
          errorCode: code,
          streams: stream ? { ...state.streams, [streamId]: { ...stream, errored: message, ...(code ? { erroredCode: code } : {}) } } : state.streams
        },
        // The request failed: whatever it was doing there, it is no longer doing it.
        presenceWithoutStream(state.presence, streamId)
      );
    }
    // --- history: a moment was saved; an open History panel reads it. A restore or a switch rewrote the book, so the
    //     doc also resyncs once idle (other moments change nothing in the doc: no GET per request). ---
    case 'history': {
      const version = event.version;
      if (!version || typeof version !== 'object') return state;
      const rewrote = version.kind === 'restore' || version.kind === 'switch';
      return { ...state, lastHistoryVersion: version, syncDue: state.syncDue || rewrote, ...(rewrote ? { fullRead: true as const } : {}) };
    }
    case 'done': {
      const behindRev = typeof event.rev === 'number' ? Math.max(state.behindRev, event.rev) : state.behindRev;
      if (state.streams[streamId]?.actionType === ATTACH_ACTION) {
        // An attach ran nothing of its own: the last turn's spend and saving stay as they were (its `done` carries none),
        // so "Free, done by the editor" from a reply beside it still shows. One that stopped on its backstop while work
        // still runs (`live`) reads the comic once idle, quietly, and that read attaches again.
        const more = hasLiveWork(event.live);
        return withPresence(
          { ...state, behindRev, ...(more ? { syncDue: true, quietSync: quietSyncOf(state) } : {}) },
          presenceWithoutStream(state.presence, streamId)
        );
      }
      return withPresence(
        {
          ...state,
          behindRev,
          lastSpentUsd: typeof event.spentUsd === 'number' && Number.isFinite(event.spentUsd) ? event.spentUsd : state.lastSpentUsd,
          lastSavedUsd: typeof event.savedUsd === 'number' && Number.isFinite(event.savedUsd) && event.savedUsd > 0 ? event.savedUsd : null
        },
        presenceWithoutStream(state.presence, streamId)
      );
    }
    default:
      return state;
  }
};

const endStream = (state: StudioState, action: Extract<StudioReducerAction, { type: 'stream_end' }>): StudioState => {
  const stream = state.streams[action.streamId];
  if (!stream) return state;
  const streams = { ...state.streams };
  delete streams[action.streamId];
  const anyLeft = Object.keys(streams).length > 0;

  let error = state.error;
  let errorCode = state.errorCode;
  let pendingMessage = state.pendingMessage;
  const failure = action.aborted ? undefined : action.error || stream.errored;
  const broke = (!!action.error || !!action.lost) && !action.aborted;

  let queue = state.queue;
  // A message turn that ended before the server recorded the user's message: keep the
  // text on screen as "not sent" (with retry) instead of silently losing it.
  if (stream.kind === 'message' && pendingMessage && pendingMessage.streamId === action.streamId) {
    const failedCode = failure ? (action.error ? action.code : stream.erroredCode) : undefined;
    if (failure && failedCode === 'BUSY' && pendingMessage.requeue?.notes.length) {
      // Live queue (plan §3 A1): another tab or device holds the turn. The notes go back to Up next and wait (a bounded
      // automatic retry, then a tap); never a failed bubble, never lost.
      const q = queueOf(state);
      queue = {
        ...q,
        notes: requeue(q.notes, pendingMessage.requeue.notes, pendingMessage.requeue.at),
        held: 'elsewhere',
        busyRetries: q.busyRetries + 1,
        force: false
      };
      pendingMessage = null;
      if (error === failure) error = null;
    } else if (failure) {
      const code = failedCode;
      pendingMessage = { ...pendingMessage, status: 'failed', error: failure, ...(code ? { code } : {}) };
      if (error === failure) error = null; // shown on the bubble instead
    } else if (action.aborted) {
      pendingMessage = { ...pendingMessage, status: 'failed', error: 'Stopped before it was sent.' };
    } else if (action.lost) {
      // Dropped quietly before the server's copy came back (RES-1): the catch-up read says whether it went.
      pendingMessage = { ...pendingMessage, awaitingSync: true };
    } else {
      pendingMessage = null;
    }
  } else if (action.error && !action.aborted) {
    error = action.error;
    errorCode = action.code ?? null;
  }

  let drafts = state.drafts;
  let activity = state.activity;
  let draftFeeds = state.draftFeeds;
  if (!anyLeft) {
    drafts = {};
    activity = [];
    draftFeeds = undefined;
  } else {
    // Keep live lines (another stream is still working); drop the finished ones.
    activity = activity.filter((a) => a.phase === 'start');
    const doc = state.base;
    if (doc && Object.keys(drafts).length) {
      drafts = Object.fromEntries(
        Object.entries(drafts).filter(([id]) => !landedText(doc.conversation.find((m) => m.id === id)))
      );
    }
  }

  // Presence ends with the stream that brought it (all of it once the studio is idle), like the activity lines.
  const presence = anyLeft ? presenceWithoutStream(state.presence, action.streamId) : state.presence?.length ? [] : state.presence;
  const feeds = state.planPreview?.streamIds.filter((id) => id !== action.streamId && !!streams[id]);
  const planPreview = !state.planPreview || !feeds?.length ? undefined : feeds.length === state.planPreview.streamIds.length ? state.planPreview : { ...state.planPreview, streamIds: feeds };

  return {
    ...state,
    streams,
    error,
    errorCode: error ? errorCode : null,
    pendingMessage,
    ...(queue !== state.queue ? { queue } : {}),
    ...(presence !== state.presence ? { presence } : {}),
    // A plan heard on no open stream any more says nothing: its next words come with the read that follows.
    ...(planPreview !== state.planPreview ? { planPreview } : {}),
    drafts,
    activity,
    draftFeeds,
    // A stream that broke (not cancelled by us) may have missed ops: resync once idle. An attach breaks with `lost` only,
    // and its resync is quiet (the person did nothing: a failed read shows no error line).
    syncDue: state.syncDue || broke,
    ...(broke ? { quietSync: !action.error && quietSyncOf(state) } : {}),
    cancelling: anyLeft ? state.cancelling : false
  };
};

// ── Live turns: adopting streams that ran while the comic was closed (liveturn LT-2) ──

/** Signed URLs from two sources: per path, the one that stays valid longer. */
const mergeUrlEntries = (current: Record<string, UrlEntry>, incoming: Record<string, UrlEntry> | undefined): Record<string, UrlEntry> => {
  if (!incoming) return current;
  let next: Record<string, UrlEntry> | null = null;
  for (const [path, entry] of Object.entries(incoming)) {
    if (!entry || typeof entry.url !== 'string' || !entry.url) continue;
    const mine = current[path];
    if (mine && mine.expiresAt >= entry.expiresAt) continue;
    next = next ?? { ...current };
    next[path] = entry;
  }
  return next ?? current;
};

/**
 * A newer copy of the same comic (a GET) holds a director reply that the streams' copy has not delivered yet: a NEW
 * assistant message with text, the same test applyOpsEvent uses for `replied`. The stream will deliver that batch
 * later with a revision the studio already has, so it would be skipped as applied and never mark the turn replied.
 */
export const replyLandedBeyond = (server: ComicDoc | null | undefined, streamsDoc: ComicDoc | null | undefined): boolean => {
  if (!server || !streamsDoc || server.id !== streamsDoc.id || server.rev <= streamsDoc.rev) return false;
  const known = new Set(streamsDoc.conversation.map((m) => m.id));
  return server.conversation.some((m) => m.role === 'assistant' && !known.has(m.id) && !!landedText(m));
};

/** Every message stream still waiting for its reply is answered (one director turn runs at a time; see applyOpsEvent). */
export const markRepliesLanded = (state: StudioState): StudioState =>
  Object.values(state.streams).some((s) => s.kind === 'message' && !s.replied)
    ? { ...state, streams: Object.fromEntries(Object.entries(state.streams).map(([id, s]) => [id, s.kind === 'message' && !s.replied ? { ...s, replied: true } : s])) }
    : state;

const adoptStreams = (state: StudioState, action: Extract<StudioReducerAction, { type: 'streams_adopt' }>): StudioState => {
  const current = state.base;
  const doc = action.doc;
  // The streams' copy wins only when it is newer than what the GET returned (never a regression, never another comic).
  const base = doc && current && doc.id === current.id && doc.rev > current.rev ? doc : current;
  // The GET kept is ahead of the streams and already holds the reply: the adopted turn is answered.
  const answered = base === current && replyLandedBeyond(current, doc);
  const streams = { ...state.streams };
  for (const s of action.streams || []) {
    if (s && typeof s.id === 'string' && s.id && !streams[s.id]) streams[s.id] = answered && s.kind === 'message' ? { ...s, replied: true } : { ...s };
  }
  const drafts = { ...state.drafts };
  for (const [msgId, text] of Object.entries(action.drafts || {})) {
    if (typeof text !== 'string' || !text) continue;
    if (base && landedText(base.conversation.find((m) => m.id === msgId))) continue; // the reply already landed
    if (!drafts[msgId] || drafts[msgId].length < text.length) drafts[msgId] = text;
  }
  const known = new Set(state.activity.map((a) => a.id));
  const activity = [...state.activity, ...(action.activity || []).filter((a) => !!a && typeof a.id === 'string' && !known.has(a.id))].slice(-MAX_ACTIVITY);
  const presenceKnown = new Set((state.presence ?? []).map((p) => p.activityId));
  const adoptedPresence = (action.presence || []).filter((p) => !!p && !presenceKnown.has(p.activityId));
  const presence = adoptedPresence.length ? [...(state.presence ?? []), ...adoptedPresence].slice(-MAX_PRESENCE) : state.presence;
  const missed = !state.error && action.error && typeof action.error.message === 'string' && action.error.message ? action.error : null;
  return withView({
    ...state,
    base,
    streams,
    drafts,
    activity,
    urls: mergeUrlEntries(state.urls, action.urls),
    ...(presence !== state.presence ? { presence } : {}),
    ...(!state.planPreview && action.planPreview ? { planPreview: action.planPreview } : {}),
    pendingMessage: state.pendingMessage ?? action.pendingMessage ?? null,
    ...(missed ? { error: missed.message, errorCode: missed.code ?? null } : {}),
    behindRev: base ? Math.max(state.behindRev, base.rev) : state.behindRev
  });
};

// ── Coming back: a message whose stream dropped before its echo (RES-1) ──────

const notSent = (pending: PendingUserMessage): PendingUserMessage => {
  const { awaitingSync: _waiting, ...rest } = pending;
  return { ...rest, status: 'failed', error: NOT_SENT_COPY };
};

/**
 * The catch-up read answers a bubble that was waiting to hear whether it went: the server has a new message a person
 * typed → it went (the bubble goes, the server's copy shows); a turn is still running → it may still arrive (the attach
 * brings it); neither → it did not go.
 */
const settleAwaiting = (
  pending: PendingUserMessage | null,
  before: ComicDoc | null,
  after: ComicDoc,
  live: StudioLive | undefined
): PendingUserMessage | null => {
  if (!pending?.awaitingSync) return pending;
  // Any new message a person typed is this bubble arriving, as when a stream brings it (applyOpsEvent): the server may
  // have added a note after the words or hidden them, so the words alone cannot tell (live/awayLine.ts ownMessageIn).
  if (ownMessageIn(before, after, pending.text)) return null;
  if (live?.turn) return pending;
  return notSent(pending);
};

// ── Reducer ──────────────────────────────────────────────────────────────────

export const studioReducer = (state: StudioState, action: StudioReducerAction): StudioState => {
  switch (action.type) {
    case 'load_start':
      return { ...initialStudioState(), loading: true };
    case 'load_success': {
      const { fullRead: _whole, ...rest } = state;
      return withView({
        ...rest,
        base: action.doc,
        loading: false,
        refreshing: false,
        loadError: null,
        urls: mergeUrls(state.urls, action.urls, action.now),
        behindRev: action.doc.rev,
        hardRefresh: false,
        syncDue: false,
        ...(state.quietSync ? { quietSync: undefined } : {})
      });
    }
    case 'load_error':
      // The comic could not be opened: a recalled snapshot shown meanwhile goes too (RES-1), so the fatal screen shows
      // instead of a comic that is gone or no longer this person's.
      return { ...state, base: null, doc: null, optimistic: [], loading: false, refreshing: false, loadError: action.message || 'This comic could not be opened.' };
    case 'refresh_start':
      return { ...state, refreshing: true };
    case 'load_snapshot':
      // Shown at once while the first read revalidates it; that read (load_success) replaces it.
      // `refreshing` says the read that revalidates it is on its way (load_success or load_error ends it).
      if (!state.loading || state.base) return state;
      return withView({ ...state, base: action.doc, loading: false, loadError: null, refreshing: true, behindRev: action.doc.rev, ...(action.urls ? { urls: { ...action.urls, ...state.urls } } : {}) });
    case 'refresh_success': {
      const current = state.base;
      // Never regress: a stream may have applied newer ops while the GET was in flight. A `since` read that found nothing
      // new hands back the studio's own copy: it never replaces the base (RES-1).
      const take = !current || (!action.unchanged && (state.hardRefresh || action.doc.rev >= current.rev));
      const base = take || !current ? action.doc : current;
      // A whole-comic read that became due while this small read was out stays due, with its resync: the effect reads
      // again at once, whole, and that read mends it.
      const stillDue = action.unchanged
        ? { hardRefresh: state.hardRefresh, syncDue: !!state.fullRead && state.syncDue, ...(state.fullRead ? { fullRead: true as const } : {}) }
        : { hardRefresh: false, syncDue: false };
      const { fullRead: _answered, ...rest } = state;
      return withView({
        ...rest,
        ...(state.errorCode === 'SYNC_READ' ? { error: null, errorCode: null } : {}),
        pendingMessage: settleAwaiting(state.pendingMessage, current, base, action.live),
        base,
        refreshing: false,
        loading: false,
        loadError: null,
        urls: mergeUrls(state.urls, action.urls, action.now),
        // What the server just returned is the newest state we can get; never keep
        // chasing a revision it can't serve (that would loop refetches).
        behindRev: base.rev,
        ...stillDue,
        ...(state.quietSync ? { quietSync: undefined } : {})
      });
    }
    case 'refresh_error':
      return {
        ...state,
        // A message still waiting to hear whether it went stays "sending" (RES-1): a read that failed says nothing about
        // it (its stream may well have reached the Director), so it never claims "didn't reach". The next read that
        // answers (Try again on the banner, the next return) settles it.
        ...(action.fullRead ? { fullRead: true as const } : {}),
        refreshing: false,
        syncDue: false,
        ...(state.quietSync ? { quietSync: undefined } : {}),
        hardRefresh: false,
        // A failed read stops the chase, as a successful one does: a revision gap no longer asks again by itself (that
        // looped against a server that was down). The next stream event that shows a gap, or the person's return, does.
        ...(state.base && state.behindRev > state.base.rev ? { behindRev: state.base.rev } : {}),
        // Retrying a failed first load keeps the fatal screen, with the newest reason.
        ...(action.message ? (state.base ? { error: action.message, errorCode: 'SYNC_READ' } : { loadError: action.message }) : {})
      };
    case 'stream_start':
      return {
        ...state,
        streams: {
          ...state.streams,
          [action.streamId]: {
            id: action.streamId,
            kind: action.kind,
            ...(action.actionType ? { actionType: action.actionType } : {}),
            ...(action.languages?.length ? { languages: [...action.languages] } : {}),
            startedAt: action.now
          }
        }
      };
    case 'stream_event':
      // Late events from a stream we already closed (e.g. after a project switch) are dropped.
      if (!state.streams[action.streamId]) return state;
      return handleEvent(state, action.streamId, action.event, action.now);
    case 'stream_end':
      return endStream(state, action);
    case 'message_pending':
      return { ...state, pendingMessage: action.message };
    case 'message_dismiss':
      return { ...state, pendingMessage: null };
    case 'patch_local':
      return withView({ ...state, optimistic: [...state.optimistic, action.patch] });
    case 'patch_settled': {
      const ids = new Set(action.ids);
      return withView({
        ...state,
        optimistic: state.optimistic.filter((p) => !ids.has(p.id)),
        ...(action.error ? { error: action.error, errorCode: action.code ?? null } : {})
      });
    }
    case 'urls_merge':
      return { ...state, urls: mergeUrls(state.urls, action.urls, action.now) };
    case 'urls_invalidate': {
      if (!action.paths.some((p) => state.urls[p])) return state;
      const urls = { ...state.urls };
      action.paths.forEach((p) => {
        if (urls[p]) urls[p] = { ...urls[p], expiresAt: 0, until: urls[p].until ?? urls[p].expiresAt };
      });
      return { ...state, urls };
    }
    case 'set_error':
      return { ...state, error: action.message, errorCode: action.message ? action.code ?? null : null };
    case 'server_ops':
      // Not tied to a stream: apply with the same revision guard (a gap triggers a refetch).
      return applyOpsEvent(state, { type: 'ops', rev: action.rev, ops: action.ops, ...(action.origin ? { origin: action.origin } : {}), ...(action.label ? { label: action.label } : {}) }, action.now);
    case 'undo_inbox_drain': {
      if (!state.undoInbox.length) return state;
      const undoInbox = state.undoInbox.filter((b) => b.rev > action.upToRev);
      return undoInbox.length === state.undoInbox.length ? state : { ...state, undoInbox };
    }
    case 'cancel_start':
      // Stop: the director is no longer editing anything (its streams may take a moment to close).
      return { ...state, cancelling: true, ...(state.presence?.length ? { presence: [] } : {}) };
    case 'cancel_end':
      return { ...state, cancelling: false };
    case 'streams_adopt':
      return adoptStreams(state, action);
    default:
      return reduceQueue(state, action);
  }
};

// ── The live queue (plan §3 A1) ──────────────────────────────────────────────

/**
 * A queue that ran out of notes forgets its hold, force and express. A Stop hold set on an empty queue stays until the
 * turn it stopped is over (useStudio's drain clears it then), so notes typed while "Stopping…" are held.
 */
const settleQueue = (q: QueueState): QueueState => (q.notes.length ? q : EMPTY_QUEUE);

const withQueue = (state: StudioState, next: QueueState): StudioState => (next === queueOf(state) ? state : { ...state, queue: next });

const reduceQueue = (state: StudioState, action: StudioReducerAction): StudioState => {
  const q = queueOf(state);
  switch (action.type) {
    case 'queue_add': {
      const res = addNote(q.notes, action.note);
      return res.added ? withQueue(state, { ...q, notes: res.notes }) : state;
    }
    case 'queue_edit':
      return withQueue(state, { ...q, notes: editNote(q.notes, action.id, action.text) });
    case 'queue_remove':
      return withQueue(state, settleQueue({ ...q, notes: removeNote(q.notes, action.id), express: q.express === action.id ? null : q.express }));
    case 'queue_move':
      return withQueue(state, { ...q, notes: moveNote(q.notes, action.id, action.dir) });
    case 'queue_move_to':
      return withQueue(state, { ...q, notes: moveNoteTo(q.notes, action.id, action.index) });
    case 'queue_clear':
      return withQueue(state, EMPTY_QUEUE);
    case 'queue_take': {
      const ids = new Set(action.ids);
      const notes = q.notes.filter((n) => !ids.has(n.id));
      // The BUSY count survives a take: the notes may come straight back (another BUSY), and the retries stay bounded.
      // It resets once the server records the message (applyOpsEvent).
      if (!notes.length) return withQueue(state, q.busyRetries ? { ...EMPTY_QUEUE, busyRetries: q.busyRetries } : EMPTY_QUEUE);
      // A Stop or reload hold is about the notes still waiting: "Send now" on one of them sends that one, and the rest
      // keep waiting for a tap (only queue_release, queue_retry and queue_express lift a hold). BUSY's hold was about
      // the notes that went, so a take may lift it.
      const held = q.held === 'stopped' || q.held === 'restored' ? q.held : null;
      return withQueue(state, { ...q, notes, held, force: false, express: q.express && ids.has(q.express) ? null : q.express });
    }
    case 'queue_hold':
      return q.held === action.held ? state : withQueue(state, { ...q, held: action.held });
    case 'queue_release':
      return withQueue(state, settleQueue({ ...q, held: null, force: true, busyRetries: 0 }));
    case 'queue_retry':
      return q.held === 'elsewhere' ? withQueue(state, { ...q, held: null }) : state;
    case 'queue_restore': {
      const notes = requeue(q.notes, action.notes, 'head');
      return notes.length === q.notes.length ? state : withQueue(state, { ...q, notes, held: 'restored' });
    }
    case 'queue_express': {
      if (!q.notes.some((n) => n.id === action.id)) return state;
      const held = action.keepHold && (q.held === 'stopped' || q.held === 'restored') ? q.held : null;
      return withQueue(state, { ...q, notes: moveNoteTo(q.notes, action.id, 0), express: action.id, held });
    }
    default:
      return state;
  }
};
