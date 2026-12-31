// useStudio — the Comic Studio (v4) controller: mirrored doc, live streams, URL cache.
//
// One hook instance per open project. It loads the doc, runs director turns and UI
// actions as SSE streams (studioApi.streamStudio) and folds every event into the pure
// studioReducer. Rules it enforces:
//   - One director turn at a time; actions (renders, gates, picks) may run alongside it.
//   - Content edits (patch) apply instantly and are saved in order: rapid edits coalesce
//     into one request, and a rejected edit rolls back with a notice.
//   - Signed URLs are cached with their expiry and re-signed lazily (when rendered with
//     < 5 min left, or when an <img> fails to load; five-minute private art also when the person
//     comes back or acts, usePrivateUrlRenewal) — never on an idle timer, so an open tab doesn't
//     keep the backend awake.
//   - When the client may have missed changes (rev gap, broken stream) it refetches, bounded and only
//     while needed. Nothing reads the comic on a timer: work running on the server while this tab has no
//     stream of its own (a reload mid-render, another tab, a dropped connection) arrives through one
//     attach stream, opened when a load says `live` work runs (fx-sleep, live-agent.md §11).
//   - Coming back (RES-1, reliability.md): the one resume coordinator (services/resume.ts) calls the studio's
//     catch-up once per return, in its urgent lane: a conditional read (`since` the revision on screen: nothing
//     new costs one small request and signs nothing), never while hidden or offline, retried quietly while the
//     backend wakes (bounded), with "Reconnecting…" only after a 2 s grace and one calm message only if it truly
//     fails. A dropped stream is never an error: it ends `lost` and the catch-up reattaches. What changed while away
//     says so in one quiet line. The comic shows at once from what this tab last saw (live/studioSnapshot.ts), and
//     two tabs of it stay in step with no network (live/tabSync.ts).
//
// v5 (contract §13.1, P1-CLIENTSTATE):
//   - caps come from the project load (`byok` from caps; the spend-entry heuristic is only the
//     offline fallback when the server sent no caps); the Easy/Pro view is useStudioMode().
//   - Undo/redo (useUndo + shared inverseOps): every user patch is undoable by default (coalesced
//     drags/scrubs), director batches (`ops.origin === 'director'`) are pushed with the inverse
//     computed against the exact base they applied to, a typed "undo" is intercepted here and
//     never sent to the director (no AI cost), and a project switch clears the stack.
//   - `restore_render` is an optimistic, undoable `render_use` patch (instant, free).
//   - urlFor(asset, {width}) picks the smallest stored variant ≥ width × min(dpr, 2).
//   - uploadRef streams the bytes via XHR with real progress and abort, and applies the
//     server's ref ops directly (no refetch).
//   - The owner's publication view is fetched lazily and refreshed when the doc's mirror changes.
//
// Live agent (agent-editor plan §3 A1, behind caps.liveAgent.queue):
//   - send() resolves what it did with the message (SendOutcome) as soon as that is decided: 'sent' once the stream
//     has started, 'queued' / 'held' when the note went to Up next, 'refused' when nothing was sent or queued (the
//     composer keeps the draft). With the queue off, a send while a turn is in flight is 'refused' and nothing else
//     changes (it used to return silently).
//   - While the server's turn lock is held (a director turn whose reply has not landed, or plan_pages), notes queue.
//     When the reply lands the queue drains as ONE message (D1), split only by differing focus; it holds while the last
//     message failed before the server took it (the drain never replaces that failed bubble), and for an open
//     question or spend gate, after Stop, after a reload (never auto-sent) and after a BUSY from another tab (a bounded
//     retry). BUSY puts the notes back in Up next instead of showing a failed bubble.
//   - sendNow(id): with caps.liveAgent.steer and a steer function, the note joins the running turn
//     (studioApi.steerStudio, A2; injectable through UseStudioDeps); otherwise Stop the director, then send (D2).
//   - The queue is saved per project in sessionStorage (messageQueue.ts), every access in try/catch.
//
// Live agent, presence (agent-editor plan §3 A2 "Presence", wave 2 A4): `presence` is where the director is working
// right now, from the `where` of an activity start (studioReducer presenceOf). It clears on that activity's end, on its
// stream's done or error, and on Stop. No event carries `where` → it stays null and nothing else changes. No timer.
//
// Live turns (liveturn LT-2): message and action streams are registered with the page-scope registry
// (live/studioStreams.ts) and their events and end reach this reducer through it. Leaving the comic (Settings, My
// comics, Chat, another comic) detaches them instead of aborting them: they keep reading, and the studio that mounts for
// the same comic later adopts the reply so far, the steps and the busy state (`streams_adopt`, right after its load) and
// hears the rest, once. Stop, the queue and steering work on adopted streams as on its own. Patch streams still flush
// on unmount. A studio that has unmounted opens no new message or action stream: a card's sequence ("approve, then
// draw") stops at the step that was running when the person left, as it did when leaving aborted that step. The
// registry tells alerts when a reply lands or work settles, mounted or not (subscribeStudioMoments), and a sign-out
// aborts what was left running. The account comes from useAuth (read, never changed).

import { PRIVATE_RENEW_EARLY_MS, directDisplayUrl, isProtectedStudioPath, signingAccessDenied } from './signedAssets';
import { usePrivateUrlRenewal } from './usePrivateUrlRenewal';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../services/supabase';
import { applyOps, CLIENT_PATCHABLE_OPS, type DocOp, type StudioAction } from '../../shared/comic/ops';
import { undoLast, UNDO_SAYING_RE } from '../../shared/comic/structure/undoLast';
import {
  STEER_LIMITS,
  STREAM_ATTACH,
  hasLiveWork,
  HINT_FIXED_MAX,
  type AttachmentTarget,
  type SteerRequest,
  type SteerResponse,
  type StreamAttachRequest,
  type StreamRequest,
  type StudioEvent,
  type StudioFocus,
  type StudioHint,
  type StudioLive
} from '../../shared/comic/events';
import type { StudioHintSource } from './voice/studioHint';
import {
  mapAssetRefs,
  variantFor,
  type AssetRef,
  type ClientAction,
  type ComicDoc,
  type NextStep,
  type RefOwner,
  type RenderTarget
} from '../../shared/comic/doc';
import { DEFAULT_CAPS, historyEnabled, liveQueueOn, steerOn, type StudioCaps } from '../../shared/comic/capabilities';
import { getImageModel } from '../../shared/comic/models';
import { rebasePinOps } from '../../shared/comic/direct/pins';
import type { PublicationOwnerView } from '../../shared/comic/publication';
import { needsYouOf } from '../../shared/comic/attention';
import type {
  BoardTab,
  PatchOptions,
  PendingAttachment,
  ReaderRequest,
  RefUploadOptions,
  RefUploadResult,
  SendOptions,
  SendOutcome,
  StreamOutcome,
  StudioActOutcome,
  StudioController,
  StudioNotice,
  StudioResumeLine,
  StudioSelection
} from './types';
import {
  cancelStudio,
  friendlyErrorMessage,
  getPublication,
  isAbortError,
  loadStudioProject,
  rememberCaps,
  signStudioUrls,
  steerStudio,
  streamStudio,
  toStudioApiError,
  uploadStudioRef
} from './studioApi';
import {
  ATTACH_ACTION,
  assetPath,
  followTab,
  initialStudioState,
  isDirectUrl,
  isMessageBusy,
  isPlanning,
  isTargetRendering,
  isTurnLocked,
  needsRefresh,
  presenceOf,
  queueOf,
  renderingCount,
  replyLandedBeyond,
  studioReducer,
  urlIsFresh,
  visibleStreams,
  type PendingUserMessage,
  type TabRevs,
  type StreamKind,
  type StudioState
} from './studioReducer';
import { boardInUse, onBoardTyping } from './board/boardWriting';
import { useStudioMode } from './useStudioMode';
import { requestOpenSettings, settingsSectionOf } from './openSettings';
import { requestNewComic } from './newComic';
import { API_KEYS_HREF } from '../usage/links';
import { explicitUndoEntry, flowOutdated, isNoopOn, makeUndoEntry, renderPairCurrent, useUndo, waitsOnDrawing, type UndoEntry } from './useUndo';
// --- history (versions plan §8, §6.1; H0 seams — the intents are stubs until H5) ---
import { handleHistoryIntent, historyUndoFallback, matchHistoryIntent, type HistoryIntentHost } from './history/intents';
import { requestOpenHistory } from './history/index';
import type { VersionRow } from '../../shared/comic/history/types';
// --- live agent: the message queue (agent-editor plan §3 A1) ---
import {
  add as addToQueue,
  batchesForDrain,
  drainRequest,
  holdReason,
  QUEUE_LIMITS,
  QUEUE_RETRY_MS,
  readStoredQueue,
  sendNowAction,
  withoutQueuePrefix,
  writeStoredQueue,
  type DrainRequest,
  type QueueAddRefusal,
  type QueueEventHold,
  type QueueHold,
  type QueueHoldInput,
  type QueuedNote
} from './messageQueue';
import { useConnectivity } from '../ds/useOnline';
import { composeInStudio } from './conversation/composerBus';
import { unlockSpeech } from '../../services/speech';
// --- coming back (RES-1) ---
import { hideSignal, isQuiet, isWakeError, onPageHidden, onReturn, pageAway, quietRetry } from '../../services/resume';
import { awayLine } from './live/awayLine';
import { forgetStudio, persistStudio, recallStudio, rememberStudio } from './live/studioSnapshot';
import { forgetLastTab, recallLastTab, rememberLastTab } from './live/lastTab';
import { dropLoaded, forgetLinks, pictureLinksChanged, providePictureLinks, recallLinks, rememberLinks } from './live/pictureLinks';
import { openTabSync, type TabSync } from './live/tabSync';
// --- the iPhone app (bridge v2): its run accessory and its one notification ask ---
import { useAppRuns } from './live/appRuns';
import { feel } from './mobile/feedback';
// --- live turns: the module-scope stream registry (liveturn LT-2) ---
import {
  begin as liveBegin,
  claim as liveClaim,
  detach as liveDetach,
  end as liveEnd,
  event as liveEvent,
  noteStop as liveNoteStop,
  noteStudioAccount,
  studioStreamKey,
  subscribe as liveSubscribe,
  syncMirror as liveSyncMirror,
  type LiveStreamKind,
  type StudioSink
} from './live/studioStreams';

// The registry follows the account this tab acts as: a sign-out, or another account signing in on this tab, aborts the
// streams left running for the old one (studioStreams noteStudioAccount). This only listens; auth is never changed.
try {
  supabase.auth.onAuthStateChange((_event, session) => noteStudioAccount(session?.user?.id ?? null));
} catch {
  /* no auth client in this environment: nothing to follow */
}

/**
 * What holds the live queue, read from the studio state: the one input the send path, the Up next line and the drain all
 * pass to holdReason, so they cannot drift (SETTLE-UI #3). It carries this tab's pending message: a 'sending' one passes
 * the question it follows, so Up next never says "Answer the question above first" while that answer is on its way.
 */
export const queueHoldInputOf = (s: StudioState, offline = false): QueueHoldInput => ({
  doc: s.doc,
  held: queueOf(s).held,
  planning: isPlanning(s),
  failed: s.pendingMessage?.status === 'failed',
  pending: s.pendingMessage,
  ...(offline ? { offline: true } : {})
});

// Back-compat re-exports (consumers and tests import these from './useStudio').
export { MODE_STORAGE_KEY, resolveStudioMode } from './useStudioMode';

/**
 * The option card a message answers, named by the card (OptionsCard: `send(reply, { card: { id,
 * choiceIds } })`, or `custom` with a typed answer): the server records the answer on THAT card —
 * a typed answer too, and the right card when two share labels. Without it the server matches the
 * text against the open cards. (Additive request field `card`; see routes/comic.ts parseOptionAnswer.)
 */
export interface OptionCardAnswer {
  id: string;
  choiceIds?: string[];
  custom?: string;
  /** The person reopened a question that was over and answered it now (shared/comic/questions.ts). */
  reopened?: boolean;
}

/** send()'s options: SendOptions plus the option card the message answers. */
export type MessageSendOptions = SendOptions & { card?: OptionCardAnswer };

/** A message about to start a director turn (send(), a drained batch, Send now). */
interface OutgoingMessage {
  text: string;
  files: PendingAttachment[];
  inbox: string[];
  targets?: AttachmentTarget[];
  focus?: StudioFocus;
  card?: OptionCardAnswer;
  /** The notes it carries, put back in Up next if the server answers BUSY (plan §3 A1). */
  requeue?: { notes: QueuedNote[]; at: 'head' | 'tail' };
  /** The words came from dictation. */
  input?: 'voice';
  /** New comic's Simple start (SendOptions.start). */
  start?: 'simple';
  /** Words typing help fixed in it (SendOptions.fixed). */
  fixed?: number;
  /** Try again on a reply that stopped part-way: the turn continues (SendOptions.resume, RES-1). */
  resume?: true;
}

/** Extra state the conversation pane uses on top of the shared StudioController contract. */
export interface ComicStudioController extends StudioController {
  /**
   * As StudioController's, plus the option card the message answers (MessageSendOptions.card). The live controller
   * resolves a SendOutcome as soon as it is decided (plan §3 A1); test fakes may resolve void (read it as 'sent').
   */
  send(text: string, opts?: MessageSendOptions | PendingAttachment[]): Promise<SendOutcome | void>;
  /** The comic's pages are on screen beside the chat (the shell says so): a chip that only opens them is not offered. */
  pagesInView?: boolean;
  /** A director turn is streaming (the composer waits; actions may still run). */
  messageBusy: boolean;
  /** The user's message, shown until the server records it (or marked failed). */
  pendingMessage: PendingUserMessage | null;
  retryPendingMessage(): void;
  dismissPendingMessage(): void;
  /** Stop was requested; streams are winding down. */
  cancelling: boolean;
  refreshing: boolean;
  /** USD the last finished turn/job reported. */
  lastSpentUsd: number | null;
  /** USD the software saved in the last turn/job ("Free — done by the editor"), null when none. */
  lastSavedUsd?: number | null;
  /** Images are paid with the user's own key: caps.byok (the latest image spend only when offline). */
  byok: boolean;
  /** Pages + sheets + options + cover currently queued or drawing. */
  renderingTotal: number;
  /**
   * Busy only because this tab hears work started elsewhere (every open stream is an attach: a reload mid-render,
   * another tab or device; live-agent.md §11). The activity line then says what the comic shows ("2 images still
   * drawing…"), as it did with no stream at all. Absent = false.
   */
  attachOnly?: boolean;
  /** This tab asked for the pages to be written and they are still coming: the Book card waits for them. Absent = false. */
  writingPages?: boolean;
  /** Comic History: the latest moment the server saved (the `history` event) — an open History panel updates live. */
  lastHistoryVersion?: VersionRow;
}

/** The steer call (studioApi.steerStudio, A2): a note for the running director turn (plan §3 A2). */
export type SteerStudioFn = (projectId: string, req: SteerRequest) => Promise<SteerResponse>;

/** The studio's calls to the backend that a QA page or a test can answer itself (studioApi's functions by default). */
export interface StudioTransport {
  loadStudioProject: typeof loadStudioProject;
  streamStudio: typeof streamStudio;
  cancelStudio: typeof cancelStudio;
  signStudioUrls: typeof signStudioUrls;
}

/** Injectable dependencies (tests; the live wiring uses the defaults). */
export interface UseStudioDeps {
  /** Overrides the steer call; absent = DEFAULT_STEER. */
  steerStudio?: SteerStudioFn;
  /** Overrides some backend calls (the QA `live-turn` scene streams a scripted turn); absent = studioApi's. */
  transport?: Partial<StudioTransport>;
  /**
   * The per-message hint (voice/studioHint.ts): the shell builds it from its layout and the account's voice preference.
   * Read when a message or an action starts; absent = no hint (the server reads a desktop and the comic's own voice).
   */
  hint?: StudioHintSource;
}

/** The transport in use: each call read at call time, so a test's module mock of studioApi still answers. */
const transportOf = (deps: UseStudioDeps): StudioTransport => ({
  loadStudioProject: deps.transport?.loadStudioProject ?? loadStudioProject,
  streamStudio: deps.transport?.streamStudio ?? streamStudio,
  cancelStudio: deps.transport?.cancelStudio ?? cancelStudio,
  signStudioUrls: deps.transport?.signStudioUrls ?? signStudioUrls
});

/**
 * The steer call "Send now" uses while caps.liveAgent.steer is on: POST /projects/:id/steer (studioApi.steerStudio, A2).
 * Steering itself stays behind COMIC_STEER; with it off the caps say so and "Send now" is D2 (Stop the director, then
 * send).
 */
const DEFAULT_STEER: SteerStudioFn | undefined = steerStudio;

/** Never silent: why a note could not go to Up next (the message itself is kept where it was typed). */
const QUEUE_REFUSAL_COPY: Record<QueueAddRefusal | 'inline' | 'card', string> = {
  empty: 'There’s nothing to add to Up next yet.',
  full: `Up next is full (${QUEUE_LIMITS.notes} notes). Send or remove one, then add this again.`,
  too_long: 'That’s too long to wait in Up next. Send it once the director finishes this step.',
  too_many_photos: `Up to ${QUEUE_LIMITS.inboxPaths} photos can wait with one note. Send the rest once the director finishes this step.`,
  inline: 'Script files and photos that didn’t upload can’t wait in Up next. Send this once the director finishes this step.',
  card: 'Answer that question once the director finishes this step.'
};

/**
 * "Send now" with steering on, when the note cannot join the running step (POST /steer's refusals, agent-editor plan
 * §3 A2). Every refusal keeps the note: the 409s and a long note go next without stopping the director; a cooldown keeps
 * it in its place.
 */
export const STEER_GOES_NEXT_COPY = {
  BUSY: `The director already has ${STEER_LIMITS.inbox} notes in hand — yours stays in Up next and goes when it finishes.`,
  LIMIT: 'That note is long, so it goes as its own message once the director finishes.'
} as const;

/**
 * Up next off and a message is in flight: a send from the board, the timeline or the lettering inspector is refused,
 * and keepRefusedInComposer moves its words to the message box (the composer's own Send is disabled while busy). This
 * says why the words moved there instead of going.
 */
export const BUSY_REFUSED_COPY = 'The director is still working on your last message, so this one is waiting in the message box. Send it when it finishes.';

/** Send now / Add to this while the device is offline (ag-queue): the note goes first, by itself, once it is back. */
export const OFFLINE_GOES_FIRST_COPY = 'You’re offline — it goes first when you’re back online.';

/** Don't auto-switch the board tab within this long of the user picking one. */
export const MANUAL_TAB_HOLD_MS = 20_000;
/** Paths asked for in one render are signed together, a moment later: a screen full of pictures is one request. */
const SIGN_COALESCE_MS = 30;
/** While a stream is open its own `urls` event follows a new picture: wait for it before asking for the same path. */
const SIGN_STREAM_WAIT_MS = 600;
/** The first quiet retry of a request for links that failed; the next waits four times as long. */
const SIGN_RETRY_MS = 2_000;
/** A file whose fresh link would not load either waits this long before the next try, then twice as long. */
const LOAD_RETRY_MS = 1_000;
/** Give up re-signing a path after this many failed attempts (until reload). */
const MAX_SIGN_ATTEMPTS = 3;
/** More than MAX_SIGN_ATTEMPTS image load failures of one path within this window = a broken file. */
const IMG_ERROR_WINDOW_MS = 120_000;
/** Coalesce rapid edits (steppers, toggles) into one save. */
const PATCH_DEBOUNCE_MS = 150;
const MAX_PATCH_OPS = 200;
/** The most taps an Approve reports (KID-5 counter; the server caps it the same way). */
const TAPS_MAX = 99;
/** A rev gap may be filled by another open stream; wait this long before refetching. */
const GAP_GRACE_MS = 1500;
/** Attach streams that broke in a row before the studio stops re-attaching (until the person comes back). */
export const ATTACH_MAX_BREAKS = 3;
/** Safety: clear "Stopping…" if the server never closes the streams. */
const CANCEL_SAFETY_MS = 20_000;
/** A catch-up still running after this long says "Reconnecting…" (quietly); a quick one says nothing (RES-1). */
export const RECONNECT_GRACE_MS = 2000;
/** The one calm message when the catch-up truly could not reach the studio (its quiet retries are used up). */
export const SYNC_UNREACHABLE_COPY = "Couldn't reach the studio just now. Your comic is as you left it.";
/**
 * What an action whose connection dropped after the server took it hands its card (RES-1): neither done nor failed. A
 * card that shows `error` (or falls back to its own "didn't go through" words) says this instead, and the catch-up read
 * shows what became of it. Never a claim that nothing changed.
 */
export const LOST_ACTION_COPY = 'The connection dropped before the studio answered, so this may have gone through. Your comic will show it in a moment.';

/** What the catch-up says when its read truly failed: one calm line, the banner offers Try again. */
const syncFailureCopy = (e: { message: string; kind?: string; status?: number }): string =>
  isWakeError(e) ? SYNC_UNREACHABLE_COPY : `Couldn't resync the comic. ${e.message}`;

/**
 * Which failures of a stream's request are worth another quiet try while the backend wakes (RES-1): a gateway that
 * answered 502/503/504 never handed the request to the studio, so any stream may go again. A request that got no answer
 * at all may have arrived, so only what is safe to send twice goes again (a patch, an attach). A stream the server had
 * already taken (`connection_lost`) is never resent: the catch-up reads what became of it.
 */
const streamRetryable = (kind: StreamKind, attach: boolean) => (err: unknown): boolean => {
  if (!isWakeError(err)) return false;
  const e = err as { kind?: unknown; status?: unknown };
  if (e.kind === 'connection_lost') return false;
  if (e.status === 502 || e.status === 503 || e.status === 504) return true;
  return kind === 'patch' || attach;
};

const IMAGE_SPEND_KINDS = new Set(['style', 'sheet', 'page', 'edit', 'cover']);

/** Inbox paths per message (the server enforces the same cap). */
const MAX_INBOX_ATTACHMENTS = QUEUE_LIMITS.inboxPaths;
/** StudioFocus.lineIds cap. */
const MAX_FOCUS_LINES = 80;
/** A typed message that is an undo request: handled here, never sent (contract §13.1). */
export const TYPED_UNDO_RE = /^\s*undo( that| it)?\s*[.!]?\s*$/i;
/** Window event the Share sheet listens for (share/ShareButton.tsx OPEN_SHARE_EVENT). */
const OPEN_SHARE_EVENT = 'ds:open-share';
/** Window event the model picker host answers (models/openPicker.ts OPEN_MODEL_PICKER_EVENT; kept in sync by a test). */
export const OPEN_MODEL_PICKER_REQUEST = 'ds:open-model-picker';
/** A suggestion from a chip, the outage card or the banner: a registry id only (a route id maps to its registry id). */
const pickerSuggestion = (value: unknown): string | undefined => (typeof value === 'string' && value ? getImageModel(value.slice(0, 160))?.id : undefined);
/** Every built-in board tab (an `open_tab` chip naming anything else — but History, below — is ignored). */
const STUDIO_TABS: ReadonlySet<string> = new Set<BoardTab>(['story', 'cast', 'style', 'pages', 'cover', 'media', 'languages', 'read']);
/**
 * Comic History's board tab (history/index.ts HISTORY_TAB_ID; a local literal so a module cycle can never see it
 * uninitialized). It is opened, kept and shown only while caps.history is on: with History off, setTab('history') and
 * an `open_tab` chip naming it change nothing, and a reload that turns History off moves the board off it at once.
 */
const HISTORY_TAB: BoardTab = 'history';

/**
 * Offline fallback only: guess "own key" from the latest image spend. The server's caps.byok is
 * authoritative whenever the project load sent caps.
 */
export const byokFromDoc = (doc: ComicDoc | null | undefined): boolean => {
  const entry = doc?.spend.entries.find((e) => IMAGE_SPEND_KINDS.has(e.kind));
  return !!entry?.byok;
};

const devicePixelRatioNow = (): number => (typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1);

/** The turn focus a selection implies (what the user is looking at when they send). */
export const focusFromSelection = (sel: StudioSelection | null): StudioFocus | undefined => {
  if (!sel || !sel.pageId) return undefined;
  const lineIds = sel.lineIds.filter((id) => typeof id === 'string' && id).slice(0, MAX_FOCUS_LINES);
  return {
    pageId: sel.pageId,
    ...(lineIds.length ? { lineIds } : {}),
    ...(typeof sel.panelN === 'number' ? { panelN: sel.panelN } : {}),
    surface: sel.surface
  };
};

let localSeq = 0;
const localId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${(localSeq = (localSeq + 1) % 1e6).toString(36)}`;

/** Clearing an optional field (null) doesn't survive the JSON ops echo — resync after such saves. */
const hasClearIntent = (ops: DocOp[]) =>
  ops.some((op) => {
    const patch = (op as { patch?: unknown }).patch;
    return !!patch && typeof patch === 'object' && Object.values(patch as Record<string, unknown>).some((v) => v === null);
  });

const initialTabFor = (state: StudioState): BoardTab => {
  const doc = state.base;
  if (!doc) return 'story';
  if (doc.pages.length) return 'pages';
  if (doc.style.options.length && doc.style.status !== 'locked') return 'style';
  if (doc.cast.length) return 'cast';
  return 'story';
};

/** Something in this comic waits for the person's answer. */
const waitsForPerson = (doc: ComicDoc): boolean => {
  try {
    return !!needsYouOf(doc);
  } catch {
    return false; // an old comic it cannot read keeps the person's tab
  }
};

interface QueuedPatch {
  id: string;
  ops: DocOp[];
  resolve: () => void;
  /** Its edit is on the undo stack (a rejected save drops the entry). */
  recorded?: boolean;
  /** Undo/redo application: told whether the save failed and whether trying again could work. */
  onFailed?: (retryable: boolean) => void;
  /** A named one-tap edit (a pick, a rename): its save says so (the comic_picked_change counter's only source). */
  pick?: boolean;
}

// What a finished stream reported (StreamOutcome) and what `act()` resolves to (StudioActOutcome: the
// stream's outcome plus `gated`). Both live in types.ts with the StudioController contract
// (`act(): Promise<StudioActOutcome | void>`) and are re-exported here under their original names.
export type { StreamOutcome, StudioActOutcome } from './types';

const skippedOutcome = (error?: string): StudioActOutcome => ({
  ok: false,
  aborted: false,
  retryable: false,
  gated: false,
  skipped: true,
  ...(error ? { error } : {})
});
const localOutcome: StudioActOutcome = { ok: true, aborted: false, retryable: false, gated: false };

// A StudioActOutcome from whatever `studio.act()` resolved to (null for a controller that resolves void): a leaf module,
// so a part that loads on its own reads it without importing this file and the whole studio behind it.
export { actOutcomeOf } from './actOutcome';

/** The stream event committed an open approval gate. */
const opensGate = (event: StudioEvent): boolean =>
  event.type === 'ops' &&
  Array.isArray(event.ops) &&
  event.ops.some((op) => !!op && op.op === 'gate' && !!op.gate && typeof op.gate === 'object' && op.gate.status === 'open');

/**
 * Comic History: the moment a `history_restore` stream's `done` event names as saved just before it (§6.1 step 8),
 * copied onto the act outcome so the restore toast's Undo needs no lookup. The shared done type carries it; the value is
 * still checked here (not through a studioApi helper) so tests that stub studioApi and hand over raw events keep working.
 */
const doneBeforeVersionId = (event: StudioEvent): string | undefined => {
  if (event.type !== 'done') return undefined;
  const before: unknown = event.beforeVersionId;
  return typeof before === 'string' && before ? before : undefined;
};

/** Server codes that mean "try again later", not "this can never be saved". */
const RETRYABLE_CODES = new Set(['CONFLICT', 'RATE_LIMIT', 'COOLDOWN', 'TIMEOUT', 'INTERNAL', 'NOT_AVAILABLE', 'PROVIDER_ERROR']);

let noticeSeq = 0;

/** The browser's IANA time zone (history's "this morning"), or undefined when the runtime can't tell. */
export const browserTimeZone = (): string | undefined => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof tz === 'string' && tz ? tz : undefined;
  } catch {
    return undefined;
  }
};

/**
 * A stream request carrying the sender's time zone (only while Comic History is on, or scheduled releases are: the
 * Director reads "Sunday morning" in it; otherwise unchanged).
 */
export const withTimeZone = (request: StreamRequest, caps: StudioCaps): StreamRequest => {
  if (!historyEnabled(caps) && caps?.releaseScheduling !== true) return request;
  const tz = browserTimeZone();
  return tz ? { ...request, tz } : request;
};


/**
 * The hint for a message or an action (UseStudioDeps.hint); a source that throws sends none (a hint only shapes words).
 * A Simple start's first message always carries one, so the server knows to set the book up (KID-4): with no source it
 * is the plain chat hint.
 */
export const hintFrom = (deps: Pick<UseStudioDeps, 'hint'>, input?: 'voice', start?: 'simple', fixed?: number): StudioHint | undefined => {
  let hint: StudioHint | undefined;
  try {
    hint = deps.hint?.(input);
  } catch {
    hint = undefined;
  }
  // Typing help's count (KID-5) rides on the hint the message already has; it never makes one on its own.
  const fixes = typeof fixed === 'number' && Number.isFinite(fixed) && fixed > 0 ? Math.min(HINT_FIXED_MAX, Math.floor(fixed)) : 0;
  if (start !== 'simple') return hint && fixes ? { ...hint, fixed: fixes } : hint;
  return { ...(hint ?? { surface: 'desktop', input: input === 'voice' ? 'voice' : 'mouse', viewing: 'chat' }), start, ...(fixes ? { fixed: fixes } : {}) };
};

/** An action's stream carries the hint too, so the studio's own lines for it speak the same way (patches excluded). */
export const withActionHint = (request: StreamRequest, deps: UseStudioDeps): StreamRequest => {
  if (request.kind !== 'action' || request.hint || request.action?.type === 'patch') return request;
  const hint = hintFrom(deps);
  return hint ? { ...request, hint } : request;
};

export function useStudio(projectId: string, deps: UseStudioDeps = {}): ComicStudioController {
  const [state, dispatch] = useReducer(studioReducer, undefined, initialStudioState);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const stateRef = useRef(state);
  stateRef.current = state;
  /** The doc the user sees, including edits queued earlier in this same tick (undo baselines). */
  const viewRef = useRef<ComicDoc | null>(state.doc);
  viewRef.current = state.doc;

  const projectRef = useRef(projectId);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  const controllersRef = useRef(new Map<string, { ctrl: AbortController; kind: StreamKind }>());
  /** The message stream whose director reply is still awaited (null: the composer may send). */
  const messageInFlightRef = useRef<string | null>(null);
  const actionsInFlightRef = useRef(new Set<string>());
  /**
   * The taps the person made in this comic on this visit: messages sent, card and button actions, named edits (KID-5,
   * simple-creation.md § KID-5 counters). A count only, sent once with approve_work_plan as `taps` for the
   * comic_simple_taps counter; a reload or another comic starts it again.
   */
  const tapsRef = useRef(0);
  const patchQueueRef = useRef<QueuedPatch[]>([]);
  const patchInFlightRef = useRef(false);
  // Every queued edit's save, until it settles (whenSaved: Publish waits for a field it just left).
  const pendingSavesRef = useRef(new Set<Promise<void>>());
  const patchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshPromiseRef = useRef<Promise<void> | null>(null);
  const cancelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** What the last Stop stopped (the server decides the same way): the director turn in flight, or all drawing. */
  const cancelScopeRef = useRef<'turn' | 'drawing'>('drawing');
  /** The project whose saved queue has been read: only then may the queue be written back (a switch never wipes it). */
  const queueReadyRef = useRef<string | null>(null);
  /** The next Stop is "Send now"'s (D2): it must not hold the rest of the queue. */
  const stopForSendNowRef = useRef(false);
  /**
   * Queued notes "Send now" is steering into the running turn, until the steer call answers. The drain leaves them
   * out: the server may already have put a note in that turn's inbox when the turn ends first, and the note must not
   * also go as a new message.
   */
  const steeringRef = useRef(new Set<string>());
  /**
   * The device says it is offline (components/ds/useOnline.ts, reason 'offline': the browser's own signal, never a
   * sleeping or unreachable server). Up next waits instead of draining into a failure, and a note typed meanwhile joins
   * it; the store's `online` event lets the drain run again (no timer, nothing reads /api for it).
   */
  const offline = useConnectivity().reason === 'offline';
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  // --- live turns (liveturn LT-2) ---
  const { user } = useAuth();
  const accountId = (user?.id ?? '').toLowerCase();
  // Inside a v2 iPhone app (bridge `run.state`, `notify.ask`): this comic's runs for the app's accessory, read from this
  // state as it changes, and the app's one notification ask after the first approved run. Nothing outside the app.
  useAppRuns(projectId, accountId, state);
  /** This comic's key in the stream registry (set with each load). */
  const liveKeyRef = useRef(studioStreamKey(accountId, projectId));
  /** This load's sink: where the registry delivers the events of the comic's message and action streams. */
  const liveSinkRef = useRef<StudioSink | null>(null);
  /** The load generation that has taken over the comic's running streams (once per load). */
  const liveAdoptedRef = useRef(-1);
  // --- live work without polling (fx-sleep) ---
  /** What the last load or refresh said runs on the server (`live`), per read: an attach may follow. */
  const [serverLive, setServerLive] = useState<{ generation: number; live: StudioLive | undefined } | null>(null);
  /** The attach stream this load has open (one at a time). */
  const attachingRef = useRef<string | null>(null);
  /** Attach streams that broke in a row (reset by a clean end, a new load and the person coming back). */
  const attachBreaksRef = useRef(0);
  // --- coming back (RES-1) ---
  /** The first read of this load has not answered yet (a recalled snapshot may be on screen meanwhile). */
  const loadPendingRef = useRef(true);
  /** The quiet line: reconnecting (a catch-up past its grace) or offline (showing what this tab had). */
  const [resumeState, setResumeState] = useState<StudioResumeLine['state']>(null);
  /** "While you were away: …" / "Updated on another device: …", once per catch-up that found something. */
  const [away, setAway] = useState<StudioResumeLine['away']>(null);
  /** This comic's channel to its other tabs (live/tabSync.ts). */
  const tabSyncRef = useRef<TabSync | null>(null);
  /** Aborted when this comic's load effect ends (unmount, another comic): ends every catch-up of it, waits included. */
  const catchUpEndRef = useRef<AbortController | null>(null);
  /** The first read of this comic, when the page hid before it answered: the person's return runs it again. */
  const firstReadAgainRef = useRef<(() => Promise<void>) | null>(null);

  const [tab, setTabState] = useState<BoardTab>('story');
  const [focusedPageId, setFocusedPageId] = useState<string | null>(null);
  const [caps, setCaps] = useState<StudioCaps>(DEFAULT_CAPS);
  const capsRef = useRef(caps);
  capsRef.current = caps;
  /** The server sent caps at least once (else byok falls back to the doc heuristic). */
  const [capsFromServer, setCapsFromServer] = useState(false);
  const { mode, setMode } = useStudioMode(caps);
  const undoApi = useUndo(projectId);
  const undoRef = useRef(undoApi);
  undoRef.current = undoApi;
  const [selection, setSelectionState] = useState<StudioSelection | null>(null);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const [publication, setPublication] = useState<PublicationOwnerView | null>(null);
  const [publicationLoading, setPublicationLoading] = useState(false);
  const publicationRequestedRef = useRef(false);
  const publicationPromiseRef = useRef<Promise<void> | null>(null);
  const [notice, setNotice] = useState<StudioNotice | null>(null);
  const [readerRequest, setReaderRequest] = useState<ReaderRequest | null>(null);
  const manualTabAtRef = useRef(0);
  /** The change each board tab had when it was last on screen (against state.touched: the changed tabs' dots). */
  const [seenTabs, setSeenTabs] = useState<TabRevs>({});
  // The tab every consumer sees: History's tab never shows while caps.history is off (BoardPane always keeps the
  // ACTIVE registered tab in its strip, so the stored value must not leak out), not even for the one render before the
  // effect below moves the stored tab.
  const historyOn = historyEnabled(caps);
  const shownTab: BoardTab = tab === HISTORY_TAB && !historyOn ? initialTabFor(state) : tab;
  const tabRef = useRef(shownTab);
  tabRef.current = shownTab;
  const focusedRef = useRef(focusedPageId);
  focusedRef.current = focusedPageId;
  /** The project whose load has started. A render where it differs is a project switch. */
  const loadedProjectRef = useRef<string | null>(null);
  const switching = loadedProjectRef.current !== projectId;

  /** Dispatch only while this hook instance still shows the same project load. */
  const guarded = useCallback((generation: number) => {
    return (action: Parameters<typeof dispatch>[0]) => {
      if (mountedRef.current && generation === generationRef.current) dispatch(action);
    };
  }, []);

  const abortStreams = useCallback((filter?: (kind: StreamKind) => boolean) => {
    for (const [id, entry] of [...controllersRef.current]) {
      if (filter && !filter(entry.kind)) continue;
      entry.ctrl.abort();
      controllersRef.current.delete(id);
    }
  }, []);

  const say = useCallback((n: Omit<StudioNotice, 'id' | 'at'>): string => {
    noticeSeq = (noticeSeq + 1) % 1e9;
    const id = `notice_${noticeSeq}`;
    setNotice({ ...n, id, at: Date.now() });
    return id;
  }, []);
  const clearNotice = useCallback(() => setNotice(null), []);

  /**
   * Live turns: once this load has its doc, take over the comic's message and action streams that kept running while
   * no studio showed it, and adopt what they did meanwhile (in the same tick as the subscribe, so no event falls
   * between). Once per load; a later refresh after a failed load does it then.
   */
  const adoptLive = useCallback((generation: number, loadedCaps: StudioCaps | null | undefined, loadedDoc: ComicDoc | null | undefined) => {
    const sink = liveSinkRef.current;
    if (!sink || !mountedRef.current || generation !== generationRef.current || liveAdoptedRef.current === generation) return;
    liveAdoptedRef.current = generation;
    const snap = liveSubscribe(liveKeyRef.current, sink);
    if (!snap) return;
    for (const c of snap.controllers) controllersRef.current.set(c.id, { ctrl: c.ctrl, kind: c.kind });
    // The composer waits for the adopted turn's reply, unless the GET already holds it (the stream will deliver that
    // batch as already applied; studioReducer streams_adopt marks the turn answered the same way).
    if (snap.awaitingReply && !replyLandedBeyond(loadedDoc, snap.doc)) messageInFlightRef.current = snap.awaitingReply;
    dispatch({
      type: 'streams_adopt',
      streams: snap.streams,
      drafts: snap.drafts,
      activity: snap.activity,
      presence: snap.presence,
      planPreview: snap.planPreview,
      doc: snap.doc,
      urls: snap.urls,
      pendingMessage: snap.pendingMessage,
      error: snap.error,
      now: Date.now()
    });
    // Notes a BUSY answer put back while the comic was closed: shown held, never sent on their own.
    if (snap.notes.length && liveQueueOn(loadedCaps ?? null)) dispatch({ type: 'queue_restore', notes: snap.notes });
  }, []);

  // ── Load ───────────────────────────────────────────────────────────────────

  useEffect(() => {
    mountedRef.current = true;
    projectRef.current = projectId;
    loadedProjectRef.current = projectId;
    const generation = ++generationRef.current;
    const d = guarded(generation);
    const ctrl = new AbortController();
    abortStreams();
    // Live turns: this comic is on screen. The registry routes its message and action streams to this load's sink;
    // streams it kept running while the comic was closed are adopted once the doc has loaded (adoptLive).
    const liveKey = studioStreamKey(accountId, projectId);
    liveKeyRef.current = liveKey;
    const sink: StudioSink = (action) => {
      if (!mountedRef.current || generation !== generationRef.current) return;
      if (action.type === 'stream_end') controllersRef.current.delete(action.streamId);
      dispatch(action);
    };
    liveSinkRef.current = sink;
    liveClaim(liveKey);
    messageInFlightRef.current = null;
    queueReadyRef.current = null;
    actionsInFlightRef.current.clear();
    tapsRef.current = 0;
    patchQueueRef.current.splice(0).forEach((p) => p.resolve());
    patchInFlightRef.current = false;
    refreshPromiseRef.current = null;
    manualTabAtRef.current = 0;
    setSeenTabs({});
    attachingRef.current = null;
    attachBreaksRef.current = 0;
    setServerLive(null);
    publicationRequestedRef.current = false;
    publicationPromiseRef.current = null;
    setFocusedPageId(null);
    setSelectionState(null);
    setPublication(null);
    setPublicationLoading(false);
    setNotice(null);
    setReaderRequest(null);
    setResumeState(null);
    setAway(null);
    loadPendingRef.current = true;
    const catchUpEnd = new AbortController();
    catchUpEndRef.current = catchUpEnd;
    dispatch({ type: 'load_start' });
    // Coming back (RES-1): the comic as this tab last saw it shows at once, no skeleton, while the read revalidates it
    // (the read always wins). Only for a signed-in account, and only this account's copy of this comic.
    const recalled = accountId ? recallStudio(accountId, projectId) : null;
    if (recalled) {
      // With the links that still work, so its pictures show with it instead of after the read.
      dispatch({ type: 'load_snapshot', doc: recalled.doc, urls: recallLinks(accountId, projectId) });
      if (recalled.tab) {
        setTabState(recalled.tab);
        // Counts as chosen (the first-doc tab pick keeps it), but long ago (the work may still move the board).
        manualTabAtRef.current = 1;
      }
    }
    const stillHere = () => mountedRef.current && generation === generationRef.current;
    let grace: ReturnType<typeof setTimeout> | null = null;

    // A backend waking up (a 502/503/504, or no answer yet) is tried again quietly, bounded; then a real error. Hiding
    // ends the read and its waits (nothing reads for a page nobody sees): the person's return starts this read again.
    const read = (): Promise<void> => {
      // With the comic on screen, a first read that keeps waiting on a waking backend says so, quietly.
      if (grace) clearTimeout(grace);
      grace = recalled ? setTimeout(() => stillHere() && loadPendingRef.current && setResumeState('reconnecting'), RECONNECT_GRACE_MS) : null;
      const firstRead = hideSignal(ctrl.signal);
      return quietRetry(() => transportOf(depsRef.current).loadStudioProject(projectId, { signal: firstRead.signal }), { signal: firstRead.signal })
        .then(({ doc, urls, caps: loadedCaps, live }) => {
          if (loadedCaps && mountedRef.current && generation === generationRef.current) {
            setCaps(loadedCaps);
            setCapsFromServer(true);
            // The account's caps, kept for this page session (My comics' "Make book N" reads them without a request).
            rememberCaps(accountId, loadedCaps);
          }
          d({ type: 'load_success', doc, urls, now: Date.now() });
          adoptLive(generation, loadedCaps, doc);
          if (mountedRef.current && generation === generationRef.current) setServerLive({ generation, live });
          // Live queue: notes this tab saved before a reload come back held ("2 notes were waiting"), never auto-sent.
          if (mountedRef.current && generation === generationRef.current) {
            if (liveQueueOn(loadedCaps ?? null)) {
              const stored = readStoredQueue(projectId);
              if (stored.length) d({ type: 'queue_restore', notes: stored });
            }
            queueReadyRef.current = projectId;
          }
        })
        .catch((err) => {
          if (isAbortError(err)) {
            // The page hid before the comic came: this read waits for the person's return (the coming-back handler).
            if (!ctrl.signal.aborted && stillHere()) firstReadAgainRef.current = read;
            return;
          }
          // The calm words studioApi maps every failure to (never raw error text).
          const mapped = toStudioApiError(err, 'project');
          const { kind, message } = mapped;
          // The comic is gone or no longer this person's (deleted on another device, signed out there, shared away): no
          // copy of it stays on screen or in this tab, and the fatal screen says so.
          const gone = kind === 'not_found' || kind === 'forbidden' || kind === 'auth';
          if (!recalled || gone) {
            if (recalled && accountId) forgetStudio(accountId, projectId);
            if (accountId) forgetLinks(accountId, projectId);
            if (accountId && gone) forgetLastTab(accountId, projectId);
            d({ type: 'load_error', message });
            return;
          }
          // The recalled comic is on screen: offline it stays, quietly; otherwise one calm line with Try again.
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            if (stillHere()) setResumeState('offline');
            d({ type: 'refresh_error' });
            return;
          }
          d({ type: 'refresh_error', message: syncFailureCopy(mapped) });
        })
        .finally(() => {
          if (grace) clearTimeout(grace);
          grace = null;
          firstRead.dispose();
          // Still to come (the page hid before it answered): the return reads it.
          if (!stillHere() || firstReadAgainRef.current === read) return;
          loadPendingRef.current = false;
          setResumeState((cur) => (cur === 'reconnecting' ? null : cur));
        });
    };
    void read();

    return () => {
      if (grace) clearTimeout(grace);
      firstReadAgainRef.current = null;
      ctrl.abort();
      catchUpEnd.abort();
      if (catchUpEndRef.current === catchUpEnd) catchUpEndRef.current = null;
      // Leaving this comic (unmount, or another comic in this studio): its message and action streams keep running,
      // held by the registry for the studio that shows it next; only their controllers leave this one. Patch streams
      // stay here (the unmount effect flushes them).
      for (const [id, entry] of [...controllersRef.current]) if (entry.kind !== 'patch') controllersRef.current.delete(id);
      if (liveSinkRef.current === sink) liveSinkRef.current = null;
      liveDetach(liveKey, sink);
    };
  }, [projectId, accountId, guarded, abortStreams, adoptLive]);

  // Live turns: the registry's copy of the doc follows this studio's server-confirmed one (a refetch that filled a gap),
  // so a studio opening the comic later adopts the newest doc. A reference handed over; no request.
  const liveBase = state.base;
  useEffect(() => {
    if (liveBase) liveSyncMirror(liveKeyRef.current, liveBase);
  }, [liveBase]);

  // The tab the person is on is where this comic opens next time, on another day or in a new tab (live/lastTab.ts). Only a
  // tab they chose in this comic, or that their pages being drawn brought after that: never the one picked by rule below.
  const loadedDocId = state.base?.id;
  useEffect(() => {
    if (accountId && loadedDocId === projectId && manualTabAtRef.current > 0) rememberLastTab(accountId, projectId, shownTab);
  }, [accountId, projectId, loadedDocId, shownTab]);

  // Pick a sensible board tab once the doc first arrives, unless a tab was already chosen for this comic: an AI activity
  // task (ComicStudio openTask, a child whose effect runs first in the same commit) or a tap while it loaded. The tab they
  // left comes first; where something waits for them (an approval, a question, looks to choose), the comic's state decides.
  useEffect(() => {
    if (!loadedDocId || manualTabAtRef.current > 0) return;
    const { base } = stateRef.current;
    const last = accountId && base && !waitsForPerson(base) ? recallLastTab(accountId, loadedDocId) : null;
    if (last && (last === HISTORY_TAB ? historyEnabled(capsRef.current) : STUDIO_TABS.has(last))) {
      // Chosen, but long ago: pages being drawn may still move the board (as after recallStudio).
      manualTabAtRef.current = 1;
      setTabState(last as BoardTab);
      return;
    }
    setTabState(initialTabFor(stateRef.current));
  }, [loadedDocId]);

  // ── Refresh ────────────────────────────────────────────────────────────────

  /**
   * The one catch-up read (RES-1, reliability.md): the person came back, a stream dropped, a revision gap. One at a time
   * (a second caller shares it). Automatic ones never run while the page is hidden (the return reads) or offline (the
   * line says "Offline — showing what you had", and the network coming back is a return), and ask only `since` the
   * revision on screen. A backend waking up is tried again quietly (bounded; hiding ends it); a catch-up still running
   * after RECONNECT_GRACE_MS says "Reconnecting…"; only a read that truly fails shows one calm message (Try again).
   * `full` (Resync, Try again, the fatal screen, a save that may have changed what the server holds) reads the whole
   * comic, as does any read while the mirror may differ at its own revision (StudioState.fullRead, hardRefresh). Hiding
   * or leaving the comic ends any catch-up. `away` (a return) says what changed while the person was away.
   */
  const catchUp = useCallback((opts: { full?: boolean; away?: boolean } = {}): Promise<void> => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;
    if (!opts.full) {
      if (pageAway()) return Promise.resolve();
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (stateRef.current.base && mountedRef.current) setResumeState('offline');
        return Promise.resolve();
      }
    }
    const id = projectRef.current;
    const generation = generationRef.current;
    const d = guarded(generation);
    const live = () => mountedRef.current && generation === generationRef.current;
    const start = stateRef.current;
    const before = start.base;
    // `since` only when the mirror is whole at its revision: a dropped clear, an unknown op or a history rewrite leave it
    // at the server's revision but not the server's doc, and only the whole comic mends that (StudioState.fullRead).
    const whole = !!opts.full || start.hardRefresh || !!start.fullRead;
    const since = !whole && before && before.id === id ? { rev: before.rev, doc: before } : undefined;
    const ownText = start.pendingMessage?.text;
    d({ type: 'refresh_start' });
    // Hiding ends a catch-up (its read and its waits): nothing reads for a page nobody sees, and the next return reads
    // again. Leaving the comic ends it too (catchUpEndRef, aborted by the load effect's cleanup).
    const hide = hideSignal(catchUpEndRef.current?.signal);
    let work: Promise<void> | null = null;
    const grace = setTimeout(() => {
      if (live() && refreshPromiseRef.current === work) setResumeState('reconnecting');
    }, RECONNECT_GRACE_MS);
    work = quietRetry(
      () => transportOf(depsRef.current).loadStudioProject(id, { signal: hide.signal, ...(since ? { since } : {}) }),
      { signal: hide.signal }
    )
      .then(({ doc, urls, caps: loadedCaps, live: serverLive, unchanged }) => {
        if (loadedCaps && live()) {
          setCaps(loadedCaps);
          setCapsFromServer(true);
        }
        d({ type: 'refresh_success', doc, urls, now: Date.now(), ...(serverLive ? { live: serverLive } : {}), ...(unchanged ? { unchanged } : {}) });
        // The first load failed and this is the doc arriving: take over the comic's running streams now.
        adoptLive(generation, loadedCaps, doc);
        if (!live()) return;
        setServerLive({ generation, live: serverLive });
        setResumeState(null);
        if (opts.away && !unchanged) {
          const text = awayLine(before, doc, { ownText });
          if (text) setAway({ id: localId('away'), text });
        }
      })
      .catch((err) => {
        // The page hid mid-catch-up (or the view went): no error; the next return reads again, whole if this read was.
        if (isAbortError(err)) {
          d({ type: 'refresh_error', ...(whole ? { fullRead: true as const } : {}) });
          return;
        }
        const e = toStudioApiError(err, 'project');
        if (typeof navigator !== 'undefined' && navigator.onLine === false && stateRef.current.base) {
          if (live()) setResumeState('offline');
          d({ type: 'refresh_error' });
          return;
        }
        d({ type: 'refresh_error', message: stateRef.current.base ? syncFailureCopy(e) : e.message });
      })
      .finally(() => {
        clearTimeout(grace);
        hide.dispose();
        if (live()) setResumeState((cur) => (cur === 'reconnecting' ? null : cur));
        if (refreshPromiseRef.current === work) refreshPromiseRef.current = null;
      });
    refreshPromiseRef.current = work;
    return work;
  }, [guarded, adoptLive]);

  /** Read the whole comic again (Resync, Try again, the fatal screen), through the same quiet catch-up. */
  const refresh = useCallback((): Promise<void> => catchUp({ full: true }), [catchUp]);

  // ── Streams ────────────────────────────────────────────────────────────────

  const runStream = useCallback(
    async (
      kind: StreamKind,
      request: StreamRequest | StreamAttachRequest,
      opts: { streamId?: string; actionType?: string; languages?: string[]; onEvent?: (event: StudioEvent) => void; pending?: PendingUserMessage } = {}
    ): Promise<StreamOutcome> => {
      // Live turns: a studio that has unmounted starts no Director turn and no action. Its running streams were handed
      // to the registry; a card's next step ("approve, then draw") must not start a paid step after the person left
      // (it would belong to nobody). The sequence stops here, as it did when leaving aborted the step before.
      if (kind !== 'patch' && !mountedRef.current) return { ok: false, aborted: true, retryable: false };
      const generation = generationRef.current;
      const d = guarded(generation);
      const streamId = opts.streamId || localId('stream');
      const ctrl = new AbortController();
      // Live turns: message and action streams go through the registry (it may outlive this studio); patch streams
      // are silent saves and stay here.
      const liveKind: LiveStreamKind | null = kind === 'patch' ? null : kind;
      const liveKey = liveKeyRef.current;
      controllersRef.current.set(streamId, { ctrl, kind });
      const languages = opts.languages?.length ? { languages: opts.languages } : {};
      d({ type: 'stream_start', streamId, kind, ...(opts.actionType ? { actionType: opts.actionType } : {}), ...languages, now: Date.now() });
      if (liveKind) {
        liveBegin(liveKey, {
          streamId,
          kind: liveKind,
          ...(opts.actionType ? { actionType: opts.actionType } : {}),
          ...languages,
          ctrl,
          before: stateRef.current.base,
          // This load's sink; between loads, whichever studio holds the comic (or nobody, and the next one adopts it).
          ...(liveSinkRef.current ? { sink: liveSinkRef.current } : {}),
          ...(opts.pending ? { pending: opts.pending } : {})
        });
      }
      let error: string | undefined;
      let code: string | undefined;
      let retryable = false;
      let reported: string | undefined;
      let reportedCode: string | undefined;
      let refused = false;
      let aborted = false;
      let lost = false;
      let unanswered = false;
      /** It dropped without being anyone's failure (RES-1): no error line, the catch-up reads what became of it. */
      let quietLost = false;
      const sent = request.kind === 'attach' ? request : withTimeZone(withActionHint(request, depsRef.current), capsRef.current);
      try {
        // A backend waking up is tried again quietly, bounded, and only where resending is safe (streamRetryable).
        await quietRetry(() => transportOf(depsRef.current).streamStudio(
          projectRef.current,
          sent,
          (raw) => {
            let event = raw;
            // The server can refuse inside the stream (an `error` event, then close). Its text is
            // shown only when it is calm, human copy (defence in depth over the stream parser).
            if (event.type === 'error') {
              event = { ...event, message: friendlyErrorMessage(event.code, event.message) };
              reported = event.message;
              reportedCode = event.code;
            }
            // A one-tap pick or adoption a rule refused (STY-4): no success for the tap, and no banner (its words are
            // already in the chat or the sheet).
            if (event.type === 'done' && event.refused && !reported) {
              reported = event.refused.message;
              reportedCode = event.refused.code;
              refused = true;
            }
            opts.onEvent?.(event);
            // Other tabs of this comic hear what this tab's streams bring (live/tabSync.ts; never what they sent us).
            if (event.type === 'ops' && typeof event.rev === 'number') tabSyncRef.current?.postBatch(event);
            else if (event.type === 'urls') tabSyncRef.current?.postUrls(event.urls);
            // A live stream's events reach whichever studio shows the comic now (this one, a later one, or none).
            if (liveKind) liveEvent(liveKey, streamId, event);
            else d({ type: 'stream_event', streamId, event, now: Date.now() });
          },
          ctrl.signal
        ), { signal: ctrl.signal, retryable: streamRetryable(kind, request.kind === 'attach') });
      } catch (err) {
        if (isAbortError(err)) aborted = true;
        else {
          const e = toStudioApiError(err, 'project');
          error = e.message;
          code = e.code;
          retryable = e.retryable;
          lost = e.kind === 'connection_lost';
          unanswered = e.kind === 'network' || e.kind === 'server';
          // A dropped connection is normal, never an error to the person (owner decision 25): the server took the
          // request and carries on (a Stop is the only thing that stops a turn), and the catch-up reattaches. A message
          // whose request failed while the browser was waking up waits for that read too ("sending" until it says).
          quietLost = lost || (kind === 'message' && isWakeError(e) && isQuiet());
        }
      } finally {
        controllersRef.current.delete(streamId);
        // An attach that broke is no failure of the person's: no error line, only `lost`, so whichever studio holds it
        // then (this one, or one that adopted it) reads the comic once it is idle and may attach again. A message or
        // action stream that dropped is the same (RES-1).
        const quiet = request.kind === 'attach' || quietLost;
        const shown = quiet ? (error ? { lost: true } : {}) : { ...(error ? { error } : {}), ...(code ? { code } : {}), ...(lost ? { lost } : {}) };
        if (liveKind) liveEnd(liveKey, streamId, { ...shown, aborted });
        else d({ type: 'stream_end', streamId, ...(quiet ? (error ? { lost: true } : {}) : { ...(error ? { error } : {}), ...(code ? { code } : {}) }), aborted, now: Date.now() });
      }
      if (quietLost && !aborted) return { ok: false, aborted: false, retryable: true, lost: true };
      const finalCode = error ? code : reportedCode;
      return {
        ok: !error && !aborted && !reported,
        ...(error || reported ? { error: error || reported } : {}),
        ...(finalCode ? { code: finalCode } : {}),
        aborted,
        retryable: aborted || (error ? retryable : reported ? !reportedCode || RETRYABLE_CODES.has(reportedCode) : false),
        ...(refused && !error ? { refused: true } : {}),
        ...(unanswered ? { unanswered: true } : {})
      };
    },
    [guarded]
  );

  // ── Live work without polling (fx-sleep; live-agent.md §11) ────────────────
  // A load or refresh says what runs on the server (`live`). When something does and this tab holds no message or
  // action stream for the comic (its own, or one adopted from the registry), one attach stream hears it until it
  // settles: pages drawn in another tab or before a reload, a turn from another device, the rest of a turn whose
  // connection dropped. It runs nothing on the server. It is an action stream in the live registry (so leaving the
  // comic hands it over and the next studio adopts it), Stop works on it, and a rev gap behind its `hello` refetches
  // through the resync below (which reads `live` again but opens no second attach). A break leaves the resync to read
  // `live` again; after ATTACH_MAX_BREAKS in a row the studio waits for the person to come back.
  const attach = useCallback((): void => {
    if (!mountedRef.current || attachingRef.current || !stateRef.current.base || attachBreaksRef.current >= ATTACH_MAX_BREAKS) return;
    for (const entry of controllersRef.current.values()) if (entry.kind !== 'patch') return;
    const generation = generationRef.current;
    const streamId = localId('attach');
    attachingRef.current = streamId;
    void runStream('action', STREAM_ATTACH, { streamId, actionType: ATTACH_ACTION }).then((outcome) => {
      if (generation !== generationRef.current) return;
      if (attachingRef.current === streamId) attachingRef.current = null;
      if (outcome.aborted) return;
      // A break (a dropped connection) ends as `lost`: the resync reads the comic once the studio is idle, and that read
      // says whether to attach again (bounded by ATTACH_MAX_BREAKS).
      attachBreaksRef.current = outcome.ok ? 0 : attachBreaksRef.current + 1;
    });
  }, [runStream]);

  useEffect(() => {
    if (!serverLive || serverLive.generation !== generationRef.current || !hasLiveWork(serverLive.live)) return;
    attach();
  }, [serverLive, attach]);

  // ── Patches ────────────────────────────────────────────────────────────────

  const flushPatches = useCallback(async (): Promise<void> => {
    if (patchTimerRef.current) {
      clearTimeout(patchTimerRef.current);
      patchTimerRef.current = null;
    }
    if (patchInFlightRef.current || !patchQueueRef.current.length) return;
    const generation = generationRef.current;
    // Take queued edits in order, up to the server's per-request op limit.
    const batch: QueuedPatch[] = [];
    let count = 0;
    while (patchQueueRef.current.length) {
      const next = patchQueueRef.current[0];
      if (batch.length && count + next.ops.length > MAX_PATCH_OPS) break;
      batch.push(patchQueueRef.current.shift()!);
      count += next.ops.length;
    }
    const ops = batch.flatMap((b) => b.ops);
    const pick = batch.some((b) => b.pick);
    patchInFlightRef.current = true;
    const result = await runStream('patch', { kind: 'action', action: { type: 'patch', ops, ...(pick ? { pick: true as const } : {}) } }, { actionType: 'patch' });
    if (generation !== generationRef.current) {
      // Project switched; the queue was already reset. Still settle these callers' promises.
      batch.forEach((b) => b.resolve());
      return;
    }
    patchInFlightRef.current = false;
    guarded(generation)({
      type: 'patch_settled',
      ids: batch.map((b) => b.id),
      ...(result.error ? { error: `Couldn't save your change. ${result.error}`, ...(result.code ? { code: result.code } : {}) } : {}),
      now: Date.now()
    });
    // An aborted save, or one whose connection dropped after the server took it (RES-1), is unknown: the resync tells.
    const unknown = result.aborted || !!result.lost;
    if (!result.ok && mountedRef.current) {
      // A rejected edit never happened: drop its undo entry. (An unknown save keeps it — a stale entry is skipped when
      // undone.)
      if (!unknown) undoRef.current.forget(batch.filter((b) => b.recorded).map((b) => b.id));
      batch.forEach((b) => b.onFailed?.(result.retryable));
    }
    batch.forEach((b) => b.resolve());
    // Don't fire a resync GET after the component is gone (unmount flushes a final batch).
    if (mountedRef.current && (result.ok ? hasClearIntent(ops) : unknown)) void refresh();
    if (patchQueueRef.current.length) void flushPatches();
  }, [guarded, refresh, runStream]);

  // Unmount: flush pending edits instead of dropping them. A rename (or any blur-commit) followed
  // immediately by Back queues an edit behind the 150 ms debounce; discarding it silently lost the
  // user's change. flushPatches clears the timer and sends the queue now. An in-flight save is left
  // running so it finishes; its completion chains the remaining batch. Dispatches are guarded no-ops
  // once unmounted, so the folded-in state updates are harmless — only the network save matters.
  // The director's turn and running actions are not stopped either (liveturn LT-2): the load
  // effect's cleanup handed them to the registry (live/studioStreams.ts) for the next studio.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (cancelTimerRef.current) clearTimeout(cancelTimerRef.current);
      void flushPatches();
    };
  }, [flushPatches]);

  /**
   * Queue a free content edit: applied optimistically now, saved in order (debounced, ≤ 200 ops per
   * request). `record` puts it on the undo stack with the inverse computed against what the user
   * sees right now; `onFailed` hears about a failed save (undo/redo bookkeeping).
   */
  const enqueuePatch = useCallback(
    (
      ops: DocOp[],
      opts: { record?: { label?: string; coalesce?: string } | null; onFailed?: (retryable: boolean) => void; pick?: boolean } = {}
    ): Promise<void> => {
      const list = (Array.isArray(ops) ? ops : []).filter((op) => op && typeof op === 'object' && typeof op.op === 'string');
      if (!list.length || !stateRef.current.base) return Promise.resolve();
      const chunks: DocOp[][] = [];
      for (let i = 0; i < list.length; i += MAX_PATCH_OPS) chunks.push(list.slice(i, i + MAX_PATCH_OPS));
      const ids = chunks.map(() => localId('patch'));
      const before = viewRef.current ?? stateRef.current.doc;
      const now = Date.now();
      let recorded = false;
      if (opts.record && before) {
        const entry = makeUndoEntry(before, list, { origin: 'user', label: opts.record.label, coalesce: opts.record.coalesce, at: now });
        if (entry) {
          entry.patchIds = ids;
          undoRef.current.record(entry);
          recorded = true;
        }
      }
      // Same-tick follow-up edits must see this one (React applies the dispatch on the next render).
      if (before) viewRef.current = applyOps(before, list, before.updatedAt);
      const settled = chunks.map(
        (chunk, i) =>
          new Promise<void>((resolve) => {
            dispatch({ type: 'patch_local', patch: { id: ids[i], ops: chunk }, now });
            patchQueueRef.current.push({
              id: ids[i],
              ops: chunk,
              resolve,
              ...(recorded ? { recorded: true } : {}),
              ...(opts.onFailed ? { onFailed: opts.onFailed } : {}),
              ...(opts.pick ? { pick: true } : {})
            });
          })
      );
      if (patchTimerRef.current) clearTimeout(patchTimerRef.current);
      patchTimerRef.current = setTimeout(() => void flushPatches(), PATCH_DEBOUNCE_MS);
      const saved = Promise.all(settled).then(() => undefined);
      pendingSavesRef.current.add(saved);
      void saved.then(() => pendingSavesRef.current.delete(saved));
      return saved;
    },
    [flushPatches]
  );

  /**
   * Resolves once every edit queued so far has been sent and settled (saved or refused), sending the queue now instead of
   * after the debounce. Publishing calls it first, so a line typed a moment before Publish goes out with the comic.
   */
  const whenSaved = useCallback(async (): Promise<void> => {
    const pending = [...pendingSavesRef.current];
    if (!pending.length) return;
    void flushPatches();
    await Promise.all(pending);
  }, [flushPatches]);

  /** User content edit (contract §13.1): undoable unless `undo: false`; drags/scrubs coalesce by key. */
  const patch = useCallback(
    (ops: DocOp[], opts: PatchOptions = {}): Promise<void> => {
      // A named edit (a Look, Length or Friends pick, a rename) is one tap; typing in a field (coalesced) is not.
      const pick = !!opts?.label && !opts.coalesce;
      if (pick) tapsRef.current += 1;
      return enqueuePatch(ops, {
        record: opts?.undo === false ? null : { label: opts?.label, coalesce: opts?.coalesce },
        onFailed: opts?.onFailed,
        pick
      });
    },
    [enqueuePatch]
  );

  // ── Undo / redo ────────────────────────────────────────────────────────────

  /**
   * Re-apply an entry's inverse (undo) or forward ops (redo) as a free patch. Entries whose target is
   * gone or that would change nothing are skipped. A failed save puts the entry back when trying again
   * could work, else drops it. `announce` (typed "undo", chat chips) leaves a calm notice either way. `opts.at` is where
   * the step's moment plays on screen (fn-feel: the page being edited, the timeline clip); none plays only the vibration.
   */
  const historyStep = useCallback(
    (dir: 'undo' | 'redo', announce: boolean, opts?: { onNothing?: () => boolean; at?: Element | null }): boolean => {
      const doc = viewRef.current;
      if (!doc || !stateRef.current.base) return false;
      const api = undoRef.current;
      // VIS-3: a pin edit carries the page's whole pin list; its step touches only the pins that edit changed, as the
      // page holds them now (a fix that landed since keeps its pins gone).
      const opsOf = (e: UndoEntry) => (dir === 'undo' ? rebasePinOps(doc, e.inverse, e.forward) : rebasePinOps(doc, e.forward, e.inverse));
      // Only an element: a handler passed straight to onClick hands its event here instead.
      const at = opts?.at instanceof Element ? opts.at : null;
      // An entry whose image is still drawing is not "gone": skipping it would silently drop it and
      // undo an OLDER edit instead. Keep the stack as it is and say why nothing happened.
      const pending = dir === 'undo' ? api.stacks().undo : api.stacks().redo;
      for (let i = pending.length - 1; i >= 0; i -= 1) {
        const ops = opsOf(pending[i]);
        if (waitsOnDrawing(doc, ops)) {
          // Can't go back yet (fn-feel's refuse): a nudge and a tick with the words.
          feel('refuse', at);
          say({ kind: 'info', text: `That image is still drawing — ${dir === 'undo' ? 'undo' : 'redo'} it once the drawing finishes.` });
          return false;
        }
        // The whole comic changed format, and pages were drawn, added or changed after it: all of it goes back or none of
        // it. Said, not skipped: skipping would undo something older instead.
        if (flowOutdated(doc, ops)) {
          api.discard(pending[i].id);
          feel('refuse', at);
          say({ kind: 'info', text: `You changed these pages since, so this can’t be ${dir === 'undo' ? 'undone' : 'redone'} on its own.` });
          return false;
        }
        if (!isNoopOn(doc, ops)) {
          // VIS-2: a server-named pair (a paid take, a fit) switches drawings only while its own drawing is on screen;
          // after a later drawing landed it would throw that one off the page, so it goes, and says why.
          if (pending[i].pair && !renderPairCurrent(doc, pending[i], dir)) {
            api.discard(pending[i].id);
            say({ kind: 'info', text: 'The drawing changed since then, so that step can’t switch it back. Every take is still in Versions.' });
            return false;
          }
          break;
        }
      }
      const usable = (e: UndoEntry) => !isNoopOn(doc, opsOf(e));
      const entry = dir === 'undo' ? api.takeUndo(usable) : api.takeRedo(usable);
      if (!entry) {
        // Comic History: nothing to undo locally, but an earlier saved moment may bring it back (free).
        if (opts?.onNothing?.()) return false;
        // Nothing to take back (fn-feel's refuse): a nudge and a tick, so a step that did nothing is felt.
        feel('refuse', at);
        if (announce) say({ kind: 'info', text: dir === 'undo' ? 'Nothing to undo yet — free edits from this session can be undone here.' : 'Nothing to redo.' });
        return false;
      }
      // fn-feel: undo has its own moment; a redo puts an edit back, which is a save. Either settles where it was asked.
      feel(dir === 'undo' ? 'undo' : 'commit', at);
      let noticeId: string | null = null;
      void enqueuePatch(opsOf(entry), {
        record: null,
        onFailed: (retryable) => {
          if (retryable) undoRef.current.putBack(entry, dir);
          else undoRef.current.discard(entry.id);
          // The change was rolled back: never leave "Undid: …" on screen next to the save error.
          if (noticeId && mountedRef.current) {
            const id = noticeId;
            setNotice((cur) => (cur && cur.id === id ? null : cur));
          }
        }
      });
      // A paid take's Undo always says what it did (the pill and Ctrl+Z too): the new take stays, the spend stays spent.
      if (announce || (dir === 'undo' && entry.note)) {
        noticeId = say(
          dir === 'undo'
            ? { kind: 'undo', text: `Undid: ${entry.label}.${entry.note ? ` ${entry.note}` : ''}`, action: 'redo' }
            : { kind: 'redo', text: `Redid: ${entry.label}.`, action: 'undo' }
        );
      }
      return true;
    },
    [enqueuePatch, say]
  );

  const undo = useCallback((at?: Element | null) => void historyStep('undo', false, { at }), [historyStep]);
  /** VIS-2: this visit's undo entries, oldest first (the Redraw tray's Keep the old drawing reads their inverses). */
  const undoEntries = useCallback(() => undoRef.current.stacks().undo, []);
  /** VIS-2: the directed takes that landed while this studio was open (the Change card speaks only for those). */
  const takesLanded = state.takesLanded;
  const takeLanded = useCallback((path: string) => !!takesLanded?.includes(path), [takesLanded]);
  const redo = useCallback((at?: Element | null) => void historyStep('redo', false, { at }), [historyStep]);

  // ── Comic History seams (versions plan §8, §6.4) ───────────────────────────
  // Only while caps.history is on (COMIC_HISTORY): typed intents are handled locally (free, never sent to the
  // director), and a typed "undo" whose newest change the local stack can't invert offers history_undo_ai.

  /** act(), reachable from send() (defined below). */
  const actRef = useRef<((action: StudioAction) => Promise<unknown>) | null>(null);
  const historyHost = useCallback(
    (): HistoryIntentHost => ({
      caps: capsRef.current,
      doc: viewRef.current,
      act: (action) => (actRef.current ? actRef.current(action) : Promise.resolve(undefined)),
      openHistory: (request) => requestOpenHistory(request),
      say: (text) => void say({ kind: 'info', text })
    }),
    [say]
  );

  /** A typed / chip "undo". With history on: when the newest change is an AI change the stack can't invert, or there is
   *  nothing to undo, the history fallback may offer "Restore what you had just before it (free)". */
  const typedUndo = useCallback((): void => {
    if (!historyEnabled(capsRef.current)) {
      historyStep('undo', true);
      return;
    }
    const top = undoRef.current.stacks().undo.at(-1);
    const aiAt = stateRef.current.aiChangeAt;
    if (aiAt !== undefined && (!top || top.at < aiAt) && historyUndoFallback(historyHost())) return;
    historyStep('undo', true, { onNothing: () => historyUndoFallback(historyHost()) });
  }, [historyStep, historyHost]);

  /** What a typed "undo that" means now: `here`, the last change in this tab (typedUndo); else the Director's newest
   *  reply, which the chat undoes from its receipt or answers for by name (shared/comic/structure/undoLast.ts). */
  const undoMeans = useCallback((): { here: boolean; reply: ReturnType<typeof undoLast> } => {
    const top = undoRef.current.stacks().undo.at(-1);
    const doc = viewRef.current;
    const reply = undoLast(doc);
    if (!top || reply.status === 'nothing') return { here: !!top, reply };
    const landed = stateRef.current.repliesLanded?.find((r) => r.id === reply.messageId);
    const at = landed?.at ?? doc?.conversation.find((m) => m.id === reply.messageId)?.at ?? 0;
    // The reply's own changes are on the stack too: they landed after the message it answers.
    return { here: top.at >= (landed && top.origin === 'director' ? landed.asked : at), reply };
  }, []);

  // An incoming `history_restore` replaced content under the undo stack: its inverses were computed against the old
  // doc and would misapply, so the stack starts over (the restore's own Undo is the before-restore moment).
  const historyRestoreRev = state.historyRestoreRev;
  useEffect(() => {
    if (historyRestoreRev !== undefined) undoRef.current.clear();
  }, [historyRestoreRev]);

  // Director edits (ops.origin === 'director') become undo entries, inverse computed against the
  // exact base each batch applied to; the batches of one reply merge, so "undo" undoes the reply.
  // Skipped on the render of a project switch (load_start clears the inbox).
  // A reply with a batch that could not be undone exactly stops merging: its later batches become
  // their own entries, so "undo" never claims to undo a reply it can only partly undo.
  const brokenRepliesRef = useRef(new Set<string>());
  const undoInbox = state.undoInbox;
  useEffect(() => {
    if (!undoInbox.length || switching) return;
    for (const b of undoInbox) {
      const reply = b.streamId ? `reply:${b.streamId}` : undefined;
      const group = reply && !brokenRepliesRef.current.has(reply) ? reply : undefined;
      // VIS-2: a batch the server named as the person's (a free action they started, a directed take) is its own entry.
      const base = { origin: b.origin ?? ('director' as const), label: b.label, rev: b.rev, at: b.at, ...(b.note ? { note: b.note } : {}) };
      const entry = b.explicit
        ? explicitUndoEntry(b.explicit.forward, b.explicit.inverse, base)
        : makeUndoEntry(b.before, b.ops, { ...base, ...(group && !b.origin ? { group } : {}) });
      if (entry) undoRef.current.record(entry);
      else if (reply && b.ops.some((op) => CLIENT_PATCHABLE_OPS.has(op?.op))) {
        if (brokenRepliesRef.current.size > 200) brokenRepliesRef.current.clear();
        brokenRepliesRef.current.add(reply);
      }
    }
    dispatch({ type: 'undo_inbox_drain', upToRev: undoInbox[undoInbox.length - 1].rev });
  }, [undoInbox, switching]);

  // ── Messages ───────────────────────────────────────────────────────────────

  /**
   * Start a director turn with this message: the pending bubble shows at once and the stream runs. Resolves when the
   * stream ends; send() does not wait for that (it reports 'sent' as soon as the stream has started).
   */
  const startMessage = useCallback(
    (m: OutgoingMessage): Promise<StreamOutcome> => {
      const streamId = localId('stream');
      messageInFlightRef.current = streamId;
      const targets = m.targets && m.targets.length ? m.targets : undefined;
      const pending: PendingUserMessage = {
        id: localId('pending'),
        text: m.text,
        attachments: m.files,
        // Kept so "Try again" re-sends exactly this message (uploads, targets, what it was about).
        ...(m.inbox.length ? { inboxPaths: m.inbox } : {}),
        ...(targets ? { attachmentTargets: targets } : {}),
        ...(m.focus ? { focus: m.focus } : {}),
        ...(m.card ? { card: m.card } : {}),
        ...(m.requeue ? { requeue: m.requeue } : {}),
        ...(m.input ? { input: m.input } : {}),
        ...(m.start ? { start: m.start } : {}),
        ...(m.fixed ? { fixed: m.fixed } : {}),
        ...(m.resume ? { resume: true as const } : {}),
        at: Date.now(),
        status: 'sending',
        streamId
      };
      dispatch({ type: 'message_pending', message: pending });
      const attachments = [...m.files, ...m.inbox.map((inboxPath) => ({ inboxPath }))];
      const generation = generationRef.current;
      const hint = hintFrom(depsRef.current, m.input, m.start, m.fixed);
      const request: StreamRequest & { card?: OptionCardAnswer } = {
        kind: 'message',
        text: m.text,
        ...(attachments.length ? { attachments } : {}),
        ...(targets ? { attachmentTargets: targets } : {}),
        ...(m.focus ? { focus: m.focus } : {}),
        ...(m.card ? { card: m.card } : {}),
        ...(hint ? { hint } : {}),
        ...(m.resume ? { resume: true as const } : {})
      };
      // The bubble travels with the stream: a studio that opens this comic before the server records the message
      // still shows it (or its failure).
      return runStream('message', request, { streamId, pending }).finally(() => {
        // Only this stream's own marker: a later message may already be in flight (see below).
        if (generation === generationRef.current && messageInFlightRef.current === streamId) messageInFlightRef.current = null;
      });
    },
    [runStream]
  );

  /**
   * A queued send the creator asked for past a failed message ("Send anyway", "Send now") takes that failed bubble's
   * place. Its words are never dropped (G20): they go back into the message box, after any draft, and a notice says so.
   */
  const keepFailedWords = useCallback((): void => {
    const failed = stateRef.current.pendingMessage;
    if (!failed || failed.status !== 'failed') return;
    const parts = failed.requeue?.notes.length ? failed.requeue.notes.map((n) => n.text) : [failed.text];
    const words = parts
      .map((t) => withoutQueuePrefix((typeof t === 'string' ? t : '').trim()))
      .filter(Boolean)
      .join('\n\n');
    const photos = (failed.attachments?.length ?? 0) + (failed.inboxPaths?.length ?? 0);
    if (words) composeInStudio({ text: words, append: true, focus: false });
    say({
      kind: 'info',
      text: words
        ? `Your message that didn’t go is back in the message box${photos ? '. Add its photos again to send them' : ''}.`
        : 'The photos from the message that didn’t go weren’t sent. Add them again to send them.'
    });
  }, [say]);

  /** Send one drained batch of queued notes (or the note "Send now" picked); BUSY puts them back at the head. */
  const sendQueued = useCallback(
    (batch: QueuedNote[]): void => {
      if (!batch.length) return;
      const req: DrainRequest = drainRequest(batch);
      keepFailedWords();
      dispatch({ type: 'queue_take', ids: batch.map((n) => n.id) });
      void startMessage({
        text: req.text,
        files: [],
        inbox: req.inboxPaths ?? [],
        ...(req.attachmentTargets ? { targets: req.attachmentTargets } : {}),
        ...(req.focus ? { focus: req.focus } : {}),
        requeue: { notes: batch, at: 'head' }
      });
    },
    [startMessage, keepFailedWords]
  );

  const send = useCallback(
    async (text: string, opts?: MessageSendOptions | PendingAttachment[]): Promise<SendOutcome> => {
      // Overloaded: the legacy (text, PendingAttachment[]) form stays valid.
      const o: MessageSendOptions = Array.isArray(opts) ? { attachments: opts } : opts || {};
      const clean = (typeof text === 'string' ? text : '').trim();
      const files = (o.attachments || []).filter((a) => a && typeof a.dataUrl === 'string' && a.dataUrl);
      const inbox = [...new Set((o.inboxPaths || []).filter((p) => typeof p === 'string' && p))].slice(0, MAX_INBOX_ATTACHMENTS);
      if (!clean && !files.length && !inbox.length) return 'refused';
      tapsRef.current += 1;
      // A typed "undo" is the editor's job: instant, free, never sent to the director (contract §13.1).
      // "Go back", "take that back" too, while the newest change is one this tab made. When the Director's newest reply
      // is newer (or this tab has nothing: a reload), the chat answers, free: it undoes that reply, or names what it did
      // and says why it can't, and an older change here is never undone in its place.
      if (!files.length && !inbox.length && !o.card && UNDO_SAYING_RE.test(clean)) {
        const { here, reply } = undoMeans();
        if (here || (TYPED_UNDO_RE.test(clean) && reply.status === 'nothing')) {
          typedUndo();
          return 'sent';
        }
        // Comic History can put back what a drawing or a rewrite replaced, so it is offered first.
        if (reply.status === 'cannot' && historyEnabled(capsRef.current) && historyUndoFallback(historyHost())) return 'sent';
      }
      // Comic History typed intents ("show history", "undo the last AI change"): handled locally, free.
      if (!files.length && !inbox.length && historyEnabled(capsRef.current)) {
        const intent = matchHistoryIntent(clean);
        if (intent && handleHistoryIntent(intent, historyHost())) return 'sent';
      }
      const s = stateRef.current;
      if (!s.base) return 'refused';
      const targets = Array.isArray(o.attachmentTargets) && o.attachmentTargets.length ? o.attachmentTargets : undefined;
      const focus = o.focus === 'selection' ? focusFromSelection(selectionRef.current) : o.focus;
      const card = o.card && typeof o.card.id === 'string' && o.card.id ? o.card : undefined;
      const input = o.input === 'voice' ? o.input : undefined;
      const start = o.start === 'simple' ? o.start : undefined;
      const fixed = typeof o.fixed === 'number' && Number.isInteger(o.fixed) && o.fixed > 0 ? o.fixed : undefined;
      const message: OutgoingMessage = {
        text: clean,
        files,
        inbox,
        ...(targets ? { targets } : {}),
        ...(focus ? { focus } : {}),
        ...(card ? { card } : {}),
        ...(input ? { input } : {}),
        ...(start ? { start } : {}),
        ...(fixed ? { fixed } : {}),
        ...(o.resume === true ? { resume: true as const } : {})
      };

      if (!liveQueueOn(capsRef.current)) {
        // Queue off: one turn at a time, as before — but say so ('refused'), so the composer keeps the draft, and tell
        // the creator why the words went to the message box instead.
        if (messageInFlightRef.current) {
          say({ kind: 'info', text: BUSY_REFUSED_COPY });
          return 'refused';
        }
        void startMessage(message);
        return 'sent';
      }

      // Queue on (plan §3 A1). Notes already waiting go first: a new message joins them while the turn is locked,
      // while BUSY from another tab holds them, and while they are about to drain (their order is kept). A failed
      // message holds them, so "Try again" (which comes back through here) goes before them.
      const q = queueOf(s);
      const locked = !!messageInFlightRef.current || isTurnLocked(s);
      const offlineNow = offlineRef.current;
      const drainsNext =
        q.notes.length > 0 && (q.express !== null || q.force || q.held === 'elsewhere' || !holdReason(queueHoldInputOf(s, offlineNow)));
      // Offline on a free turn with nothing waiting, the message joins Up next only to wait for the network (ag-queue):
      // online it would have gone at once, so it drains by itself and exactly as typed (`asTyped`, no queue prefix).
      const asTyped = offlineNow && !locked && !q.notes.length;
      // A message that can wait in Up next: no inline files (photos travel as uploaded inbox paths), no card answer.
      const note: QueuedNote | null =
        files.length || card
          ? null
          : {
              id: localId('note'),
              text: clean,
              ...(inbox.length ? { inboxPaths: inbox } : {}),
              ...(targets ? { attachmentTargets: targets } : {}),
              ...(focus ? { focus } : {}),
              ...(asTyped ? { asTyped: true as const } : {}),
              at: Date.now()
            };
      // An options-card answer belongs to the question on screen: on a free turn it goes now, even while notes wait to
      // drain. Only a locked turn refuses it (the server would answer BUSY). Offline, a note waits in Up next for the
      // network (ag-queue) instead of failing; a card answer or inline files go as before (their failure says so), and
      // so does a message that continues a stopped reply (`resume`) or opens a Simple start (`start`): a note keeps only
      // words, photos and focus, so those fail into the Try again bubble, which keeps every option.
      const keepsOptions = o.resume === true || !!start;
      if (locked || (drainsNext && !card) || (offlineNow && note && !keepsOptions)) {
        if (!note) {
          say({ kind: 'info', text: QUEUE_REFUSAL_COPY[card ? 'card' : 'inline'] });
          return 'refused';
        }
        const added = addToQueue(q.notes, note);
        if (!added.added) {
          say({ kind: 'info', text: QUEUE_REFUSAL_COPY[added.reason ?? 'full'] });
          return 'refused';
        }
        dispatch({ type: 'queue_add', note });
        return q.held ? 'held' : 'queued';
      }
      // A Stop hold left on an empty queue ends with the next turn the creator starts.
      if (!q.notes.length && q.held) dispatch({ type: 'queue_clear' });
      // Sent straight away; if another tab or device holds the turn (BUSY) it waits in Up next instead of failing.
      void startMessage({ ...message, ...(note ? { requeue: { notes: [note], at: 'tail' as const } } : {}) });
      return 'sent';
    },
    [startMessage, typedUndo, undoMeans, historyHost, say]
  );

  const retryPendingMessage = useCallback(() => {
    const pending = stateRef.current.pendingMessage;
    if (!pending || pending.status !== 'failed' || messageInFlightRef.current) return;
    dispatch({ type: 'message_dismiss' });
    void send(pending.text, {
      attachments: pending.attachments,
      ...(pending.inboxPaths?.length ? { inboxPaths: pending.inboxPaths } : {}),
      ...(pending.attachmentTargets?.length ? { attachmentTargets: pending.attachmentTargets } : {}),
      ...(pending.focus ? { focus: pending.focus } : {}),
      ...(pending.card ? { card: pending.card } : {}),
      ...(pending.input ? { input: pending.input } : {}),
      ...(pending.start ? { start: pending.start } : {}),
      ...(pending.fixed ? { fixed: pending.fixed } : {}),
      // Try again on a message that was itself continuing a turn still continues it (RES-1).
      ...(pending.resume ? { resume: true as const } : {})
    });
  }, [send]);

  const dismissPendingMessage = useCallback(() => dispatch({ type: 'message_dismiss' }), []);

  // ── Cancel ─────────────────────────────────────────────────────────────────

  const cancel = useCallback(async () => {
    const forSendNow = stopForSendNowRef.current;
    stopForSendNowRef.current = false;
    if (stateRef.current.cancelling) return;
    const generation = generationRef.current;
    const d = guarded(generation);
    d({ type: 'cancel_start' });
    if (cancelTimerRef.current) clearTimeout(cancelTimerRef.current);
    // Live queue: Stop means the notes wait for a tap ("Stopped. 2 notes are waiting"), unless this Stop is "Send now"'s.
    if (liveQueueOn(capsRef.current) && isTurnLocked(stateRef.current) && !forSendNow) d({ type: 'queue_hold', held: 'stopped' });
    // The server stops the director turn in flight and what it queued (renders an earlier turn
    // started keep drawing) — or, with no turn in flight, every queued render. Images already
    // drawing finish (they are paid) and the streams close once they land.
    cancelScopeRef.current = isMessageBusy(stateRef.current) ? 'turn' : 'drawing';
    // The server ends what it stops with an ordinary `done`: the registry settles those streams as stopped.
    liveNoteStop(liveKeyRef.current, cancelScopeRef.current);
    cancelTimerRef.current = setTimeout(() => d({ type: 'cancel_end' }), CANCEL_SAFETY_MS);
    try {
      await transportOf(depsRef.current).cancelStudio(projectRef.current);
      if (!controllersRef.current.size) d({ type: 'cancel_end' });
    } catch (err) {
      // Couldn't reach the server: stop listening locally and resync what really happened.
      abortStreams((kind) => kind !== 'patch');
      d({ type: 'cancel_end' });
      d({ type: 'set_error', message: `Couldn't stop the studio cleanly. ${toStudioApiError(err, 'project').message}` });
      void refresh();
    }
  }, [abortStreams, guarded, refresh]);

  const act = useCallback(
    async (action: StudioAction): Promise<StudioActOutcome> => {
      if (!action || typeof action !== 'object') return skippedOutcome();
      if (action.type === 'patch') {
        tapsRef.current += 1;
        await patch(action.ops);
        return localOutcome;
      }
      if (action.type === 'cancel') {
        tapsRef.current += 1;
        await cancel();
        return localOutcome;
      }
      // Switching to another version is a free, instant, undoable edit (timeline.md §3): the
      // optimistic `render_use` patch replaces the old round-trip action.
      if (action.type === 'restore_render') {
        if (!action.target || typeof action.target !== 'object' || typeof action.path !== 'string' || !action.path) return skippedOutcome();
        await patch([{ op: 'render_use', target: action.target, path: action.path, at: Date.now() }], { label: 'switch versions' });
        return localOutcome;
      }
      if (!stateRef.current.base) return skippedOutcome('The comic is still loading.');
      // A double click must not run (and bill) the same action twice.
      const key = JSON.stringify(action);
      if (actionsInFlightRef.current.has(key)) return skippedOutcome();
      actionsInFlightRef.current.add(key);
      tapsRef.current += 1;
      // The Approve carries the visit's tap count (this tap included) for the comic_simple_taps counter (a count only).
      const sent: StudioAction = action.type === 'approve_work_plan' ? { ...action, taps: Math.min(TAPS_MAX, tapsRef.current) } : action;
      const generation = generationRef.current;
      let gated = false;
      let beforeVersionId: string | undefined;
      try {
        const outcome = await runStream(
          'action',
          { kind: 'action', action: sent },
          {
            actionType: action.type,
            // A translation's languages: the iPhone app's run counts only those editions (live/appRuns.ts).
            ...(action.type === 'translate' && Array.isArray(action.languages) ? { languages: action.languages.filter((l) => typeof l === 'string') } : {}),
            onEvent: (event) => {
              if (opensGate(event)) gated = true;
              const before = doneBeforeVersionId(event);
              if (before) beforeVersionId = before;
            }
          }
        );
        // A dropped connection is not a failure (the server may have done it): the card says so in calm words.
        return { ...outcome, ...(outcome.lost && !outcome.error ? { error: LOST_ACTION_COPY } : {}), gated, ...(beforeVersionId ? { beforeVersionId } : {}) };
      } finally {
        if (generation === generationRef.current) actionsInFlightRef.current.delete(key);
      }
    },
    [cancel, patch, runStream]
  );
  actRef.current = act;

  // ── Resync ─────────────────────────────────────────────────────────────────

  const streamCount = Object.keys(state.streams).length;
  // A resync is due when the comic is stale (a revision gap or a broken stream) and no read is under way. Its read clears
  // what made it due (or, failing, stops the chase), so it is scheduled again only by a new gap, never by its own answer.
  const resyncDue = needsRefresh(state) && !state.refreshing && !state.loading;
  // A gap may be filled by another stream that saw those ops; give it a moment.
  const resyncDelay = state.hardRefresh || streamCount === 0 ? 0 : GAP_GRACE_MS;
  useEffect(() => {
    if (!resyncDue) return undefined;
    const timer = setTimeout(() => {
      const s = stateRef.current;
      // The one catch-up (RES-1): never while hidden (the return reads), quiet while the backend wakes.
      if (needsRefresh(s) && !s.refreshing) void catchUp();
    }, resyncDelay);
    return () => clearTimeout(timer);
  }, [resyncDue, resyncDelay, streamCount, catchUp]);

  const rendering = renderingCount(state.doc);
  // Coming back (RES-1): the resume coordinator (services/resume.ts) hears the page wake once, however many events the
  // browser sends (resume, pageshow, visible, focus, online), and runs this first, in its urgent lane: one catch-up read
  // (the read also says whether work runs, and an attach follows). Offline, the studio shows what it had and says so;
  // the network coming back is a return. Art renewal and the side views wait for this read (their lanes). Nothing reads
  // the comic on a timer (fx-sleep): the container sleeps 15 minutes after the last request.
  useEffect(
    () =>
      onReturn(
        (info) => {
          if (!mountedRef.current) return;
          attachBreaksRef.current = 0;
          if (!info.online) {
            if (stateRef.current.base) setResumeState('offline');
            return;
          }
          setResumeState((cur) => (cur === 'offline' ? null : cur));
          // The first read, which the page hid before it answered, goes again now (queue restore and all).
          const again = firstReadAgainRef.current;
          if (again) {
            firstReadAgainRef.current = null;
            return again();
          }
          // The first read is on its way (and waits out a waking backend by itself).
          if (loadPendingRef.current) return;
          return catchUp({ away: true });
        },
        { lane: 'urgent' }
      ),
    [projectId, accountId, catchUp]
  );

  // Two tabs of this comic stay in step with no network (live/tabSync.ts): what another tab's streams bring applies
  // here with the same revision guard (a gap reads the comic once).
  useEffect(() => {
    const generation = generationRef.current;
    const sync = openTabSync(studioStreamKey(accountId, projectId), {
      onBatch: (batch) => {
        if (!mountedRef.current || generation !== generationRef.current || !stateRef.current.base) return;
        dispatch({ type: 'server_ops', rev: batch.rev, ops: batch.ops, ...(batch.origin ? { origin: batch.origin } : {}), ...(batch.label ? { label: batch.label } : {}), now: Date.now() });
      },
      onUrls: (urls) => {
        if (mountedRef.current && generation === generationRef.current) dispatch({ type: 'urls_merge', urls, now: Date.now() });
      }
    });
    tabSyncRef.current = sync;
    return () => {
      if (tabSyncRef.current === sync) tabSyncRef.current = null;
      sync.close();
    };
  }, [projectId, accountId]);

  // What this tab last saw of the comic (live/studioSnapshot.ts): kept in memory as it changes (a reference), written to
  // this tab's storage only when the page hides, so coming back (even to a page the phone discarded) starts from it.
  const snapshotBase = state.base;
  useEffect(() => {
    if (accountId && snapshotBase && snapshotBase.id === projectId) rememberStudio(accountId, projectId, snapshotBase, tabRef.current);
  }, [accountId, snapshotBase, projectId, shownTab]);
  useEffect(() => (accountId ? onPageHidden(persistStudio) : undefined), [accountId]);
  // Its links too, in memory only (live/pictureLinks.ts).
  const linksNow = state.urls;
  useEffect(() => {
    if (accountId && snapshotBase && snapshotBase.id === projectId) rememberLinks(accountId, projectId, linksNow);
  }, [accountId, projectId, snapshotBase, linksNow]);

  // ── Signed URLs ────────────────────────────────────────────────────────────

  /**
   * Private paths urlFor handed out since each one's last renewal: what is on screen, as far as the studio can tell.
   * A renewal that lands takes a path out; its new URL re-renders every view still showing it, which puts it back. So a
   * path whose view is gone is renewed at most once more, never forever (fx-sleep). One that did not land stays in, so
   * the next look (the person's next input or return) asks for it again.
   */
  const viewedPrivate = useRef(new Set<string>());
  /** Private paths the renewal asked for early (the person is here and they have < PRIVATE_RENEW_EARLY_MS left). */
  const earlyRef = useRef(new Set<string>());
  const wantedRef = useRef(new Set<string>());
  const signingRef = useRef(new Set<string>());
  const signAttemptsRef = useRef(new Map<string, number>());
  /** Paths the server declined to sign (not allow-listed / missing): a variant falls back to its original. */
  const unsignableRef = useRef(new Set<string>());
  /** <img> load failures per path within IMG_ERROR_WINDOW_MS (a broken file vs. an expired link). */
  const loadErrorsRef = useRef(new Map<string, { n: number; first: number }>());
  const signTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Bumped when the signer gives up on a path, so isUnsignable readers render again (no state of its own). */
  const [unsignableSeq, bumpUnsignable] = useReducer((n: number) => n + 1, 0);
  /** Paths whose request for a link failed, waiting for their quiet retry (one timer for all of them). */
  const retryRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; paths: Set<string> }>({ timer: null, paths: new Set() });
  const requestSignRef = useRef<(path: string) => void>(() => undefined);
  /** Files that would not load twice: not asked for again before this moment, whatever renders meanwhile. */
  const coolingRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const flushSigning = useCallback(async () => {
    signTimerRef.current = null;
    const now = Date.now();
    const urls = stateRef.current.urls;
    // requestSign's cap is checked again here: a path queued before the image error that gave up on it (a broken
    // file) must not be signed once more when the debounce fires.
    const early = new Set(earlyRef.current);
    earlyRef.current.clear();
    const paths = [...wantedRef.current].filter(
      (p) =>
        !signingRef.current.has(p) &&
        (signAttemptsRef.current.get(p) || 0) < MAX_SIGN_ATTEMPTS &&
        !urlIsFresh(urls[p], now, p, early.has(p) ? PRIVATE_RENEW_EARLY_MS : undefined)
    );
    wantedRef.current.clear();
    if (!paths.length || !stateRef.current.base) return;
    const generation = generationRef.current;
    paths.forEach((p) => {
      signingRef.current.add(p);
      // An early renewal (the link still has more than the render-time margin) is bounded by usePrivateUrlRenewal's own
      // back-off and starts over when the person comes back: only an ask the link needs now counts toward giving up on
      // it, so a few failed early tries (a tunnel, a deploy) never turn a working link into "Preview unavailable".
      if (!early.has(p) || !urlIsFresh(urls[p], now, p)) signAttemptsRef.current.set(p, (signAttemptsRef.current.get(p) || 0) + 1);
    });
    /** A path was given up on in this round (isUnsignable turns true for it). */
    let gaveUp = false;
    // These paths are being asked for now: a retry still waiting for them has nothing left to do.
    paths.forEach((p) => retryRef.current.paths.delete(p));
    try {
      const signed = await transportOf(depsRef.current).signStudioUrls(projectRef.current, paths);
      if (generation !== generationRef.current) return;
      // Renewed: out of the viewed set until a view shows the new URL (before the merge re-renders them).
      for (const p of Object.keys(signed)) viewedPrivate.current.delete(p);
      guarded(generation)({ type: 'urls_merge', urls: signed, now: Date.now() });
      Object.keys(signed).forEach((p) => signAttemptsRef.current.delete(p));
      paths.forEach((p) => {
        if (signed[p] || unsignableRef.current.has(p)) return;
        unsignableRef.current.add(p);
        gaveUp = true;
      });
    } catch (err) {
      if (generation === generationRef.current && signingAccessDenied(err)) {
        for (const path of paths) {
          if (!isProtectedStudioPath(path)) continue;
          unsignableRef.current.add(path);
          dropLoaded(path);
        }
        if (accountId) forgetLinks(accountId, projectRef.current);
        gaveUp = true;
      } else if (generation === generationRef.current) {
        // Nothing else renders after a failed ask, so the pictures would wait for ever: ask again, quietly, while the
        // tries last. An early renewal is left to usePrivateUrlRenewal (its link still works).
        const again = paths.filter((p) => !early.has(p) && (signAttemptsRef.current.get(p) || 0) < MAX_SIGN_ATTEMPTS);
        again.forEach((p) => retryRef.current.paths.add(p));
        if (again.length) {
          if (retryRef.current.timer) clearTimeout(retryRef.current.timer);
          const tries = Math.max(1, ...again.map((p) => signAttemptsRef.current.get(p) || 1));
          retryRef.current.timer = setTimeout(() => {
            retryRef.current.timer = null;
            const due = [...retryRef.current.paths];
            retryRef.current.paths.clear();
            // Hidden: the person's return looks at every link (usePrivateUrlRenewal) and the next render asks.
            if (mountedRef.current && !pageAway()) due.forEach((p) => requestSignRef.current(p));
            else due.forEach((p) => retryRef.current.paths.add(p));
          }, SIGN_RETRY_MS * 4 ** (tries - 1));
        }
      }
      // The last allowed try failed: that path is given up on now.
      gaveUp ||= generation === generationRef.current && paths.some((p) => (signAttemptsRef.current.get(p) || 0) >= MAX_SIGN_ATTEMPTS);
    } finally {
      paths.forEach((p) => signingRef.current.delete(p));
    }
    // Renew isUnsignable's identity so the panes reading it render again: a failed try dispatches nothing else. After
    // the in-flight marks are gone, so that render reads true.
    if (gaveUp && mountedRef.current) {
      bumpUnsignable();
      pictureLinksChanged();
    }
  }, [guarded, accountId]);

  const requestSign = useCallback(
    (path: string) => {
      if (unsignableRef.current.has(path) || signingRef.current.has(path) || coolingRef.current.has(path) || (signAttemptsRef.current.get(path) || 0) >= MAX_SIGN_ATTEMPTS) return;
      wantedRef.current.add(path);
      const wait = Object.keys(stateRef.current.streams).length ? SIGN_STREAM_WAIT_MS : SIGN_COALESCE_MS;
      if (!signTimerRef.current) signTimerRef.current = setTimeout(() => void flushSigning(), wait);
    },
    [flushSigning]
  );
  requestSignRef.current = requestSign;

  /** Try again, asked for by the person: forget why these files were given up on and ask for them now. */
  const retryPictures = useCallback(
    (paths: string[]) => {
      for (const path of paths) {
        unsignableRef.current.delete(path);
        signAttemptsRef.current.delete(path);
        loadErrorsRef.current.delete(path);
        clearTimeout(coolingRef.current.get(path));
        coolingRef.current.delete(path);
        requestSign(path);
      }
      bumpUnsignable();
      pictureLinksChanged();
    },
    [requestSign]
  );
  // The frames on screen ask the studio about their file (live/pictureLinks.ts), so every picture has the same states.
  useEffect(
    () =>
      providePictureLinks({
        trouble: (path) =>
          unsignableRef.current.has(path)
            ? 'denied'
            : !signingRef.current.has(path) && (signAttemptsRef.current.get(path) || 0) >= MAX_SIGN_ATTEMPTS
              ? 'gave_up'
              : undefined,
        retry: retryPictures
      }),
    [retryPictures]
  );
  // Back at the tab, or back online: files given up on because nothing answered get their tries back.
  useEffect(
    () =>
      onReturn(
        () => {
          const lost = [...retryRef.current.paths];
          for (const [path, tries] of signAttemptsRef.current) if (tries >= MAX_SIGN_ATTEMPTS && !unsignableRef.current.has(path)) lost.push(path);
          retryRef.current.paths.clear();
          if (lost.length) retryPictures(lost);
        },
        { lane: 'soon' }
      ),
    [retryPictures]
  );

  useEffect(
    () => () => {
      if (signTimerRef.current) clearTimeout(signTimerRef.current);
      if (retryRef.current.timer) clearTimeout(retryRef.current.timer);
      coolingRef.current.forEach((t) => clearTimeout(t));
      coolingRef.current.clear();
    },
    []
  );

  // Project switch: forget per-path bookkeeping.
  useEffect(() => {
    wantedRef.current.clear();
    signingRef.current.clear();
    signAttemptsRef.current.clear();
    unsignableRef.current.clear();
    loadErrorsRef.current.clear();
    viewedPrivate.current.clear();
    earlyRef.current.clear();
    if (retryRef.current.timer) clearTimeout(retryRef.current.timer);
    retryRef.current = { timer: null, paths: new Set() };
    coolingRef.current.forEach((t) => clearTimeout(t));
    coolingRef.current.clear();
    pictureLinksChanged();
  }, [projectId, accountId]);
  // A link that arrived any other way (a read of the comic, a stream) ends the count: its next renewal may ask again.
  useEffect(() => {
    const now = Date.now();
    for (const path of [...signAttemptsRef.current.keys()]) if (!unsignableRef.current.has(path) && urlIsFresh(state.urls[path], now, path)) signAttemptsRef.current.delete(path);
  }, [state.urls]);

  /** Path → AssetRef with variants, rebuilt lazily once per doc (for urlFor(pathString, {width})). */
  const variantIndexRef = useRef<{ doc: ComicDoc | null; map: Map<string, AssetRef> }>({ doc: null, map: new Map() });
  const assetWithVariants = useCallback((path: string): AssetRef | undefined => {
    const d = stateRef.current.doc;
    if (!d) return undefined;
    if (variantIndexRef.current.doc !== d) {
      const map = new Map<string, AssetRef>();
      mapAssetRefs(d, (a) => {
        if (a && typeof a.path === 'string' && a.variants?.length) map.set(a.path, a);
        return a;
      });
      variantIndexRef.current = { doc: d, map };
    }
    return variantIndexRef.current.map.get(path);
  }, []);

  const urls = state.urls;
  // Five-minute private art: renewed when the person comes back or acts, and at render time, never on a timer
  // (usePrivateUrlRenewal). Only paths the studio is showing; each leaves the set once its renewal lands (viewedPrivate).
  // The paths asked for go back to the hook: the others stay due, so one scrolled into view is renewed at the next look.
  usePrivateUrlRenewal(urls, (due) => {
    const asked: string[] = [];
    for (const path of due) {
      if (!viewedPrivate.current.has(path)) continue;
      earlyRef.current.add(path);
      requestSign(path);
      asked.push(path);
    }
    return asked;
  }, bumpUnsignable);
  const urlFor = useCallback(
    (asset?: AssetRef | string | null, opts?: { width?: number }): string | undefined => {
      const path = assetPath(asset);
      if (!path) return undefined;
      if (isDirectUrl(path)) return directDisplayUrl(path);
      const now = Date.now();
      const display = (key: string) => {
        const entry = urls[key];
        if (!isProtectedStudioPath(key)) return entry?.url;
        viewedPrivate.current.add(key);
        return entry && entry.expiresAt > now && !unsignableRef.current.has(key) ? entry.url : undefined;
      };
      const width = opts?.width;
      // Side effects are limited to scheduling (refs + a timer) — safe during render.
      if (typeof width === 'number' && Number.isFinite(width) && width > 0) {
        const ref = typeof asset === 'object' && asset?.variants?.length ? asset : assetWithVariants(path);
        const pick = ref ? variantFor(ref, width, devicePixelRatioNow()).path : path;
        if (pick !== path && !unsignableRef.current.has(pick) && (signAttemptsRef.current.get(pick) || 0) < MAX_SIGN_ATTEMPTS) {
          const v = urls[pick];
          if (!urlIsFresh(v, now, pick)) requestSign(pick);
          const variant = display(pick);
          if (variant) return variant;
          // The smaller file is still being signed: show the original if it is already here
          // (never fetch both while waiting).
          return display(path);
        }
      }
      const entry = urls[path];
      if (!urlIsFresh(entry, now, path)) requestSign(path);
      // A stale URL is still returned: the browser has it cached, and the re-signed one
      // replaces it as soon as it arrives.
      return display(path);
    },
    [urls, requestSign, assetWithVariants, unsignableSeq]
  );

  /**
   * The signer gave up on this path (PF-2 #7): the server declined it, MAX_SIGN_ATTEMPTS signing tries failed, or the
   * image kept failing to load — urlFor's test for skipping a variant, except that the last allowed try still in flight
   * is not given up on yet (it may come back signed: the tile keeps its shimmer, never flickers "Preview unavailable").
   * Cards show "Preview unavailable" instead of waiting forever. Refs only: no request. Its identity changes when a
   * path is given up on, so the panes reading it render again.
   */
  const isUnsignable = useCallback(
    (path: string): boolean =>
      unsignableRef.current.has(path) || (!signingRef.current.has(path) && (signAttemptsRef.current.get(path) || 0) >= MAX_SIGN_ATTEMPTS),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the refs are read live; the count only renews the identity
    [unsignableSeq]
  );

  // An <img> anywhere in the studio failed to load one of our URLs: it expired or was
  // revoked — re-sign that path (capture phase: image errors don't bubble).
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onError = (e: Event) => {
      const el = e.target as HTMLImageElement | null;
      if (!el || el.tagName !== 'IMG') return;
      const src = el.currentSrc || el.src;
      if (!src) return;
      const entries = stateRef.current.urls;
      const path = Object.keys(entries).find((p) => entries[p].url === src);
      if (!path) return;
      // A file that keeps failing right after a fresh signature is broken (e.g. a size variant that
      // was never stored), not expired: re-signing it forever would hit /urls in a loop. Bounded.
      const now = Date.now();
      const prev = loadErrorsRef.current.get(path);
      const rec = prev && now - prev.first < IMG_ERROR_WINDOW_MS ? { n: prev.n + 1, first: prev.first } : { n: 1, first: now };
      loadErrorsRef.current.set(path, rec);
      dispatch({ type: 'urls_invalidate', paths: [path] });
      if (rec.n > MAX_SIGN_ATTEMPTS) {
        // Stop re-signing it; urlFor falls back from a broken variant to its original.
        const fresh = !unsignableRef.current.has(path);
        unsignableRef.current.add(path);
        signAttemptsRef.current.set(path, MAX_SIGN_ATTEMPTS);
        if (fresh) {
          dropLoaded(path);
          bumpUnsignable();
          pictureLinksChanged();
        }
        return;
      }
      if (rec.n > 1) {
        // The fresh link failed too: a connection that dropped, or a file that is gone. Give it a moment between tries.
        clearTimeout(coolingRef.current.get(path));
        coolingRef.current.set(
          path,
          setTimeout(() => {
            coolingRef.current.delete(path);
            requestSign(path);
          }, LOAD_RETRY_MS * (rec.n - 1))
        );
        return;
      }
      requestSign(path);
    };
    document.addEventListener('error', onError, true);
    return () => document.removeEventListener('error', onError, true);
  }, [requestSign]);

  // ── Board navigation ───────────────────────────────────────────────────────

  const setTab = useCallback((next: BoardTab) => {
    if (next === HISTORY_TAB && !historyEnabled(capsRef.current)) return; // no History tab while History is off
    manualTabAtRef.current = Date.now();
    setTabState(next);
  }, []);

  // History turned off while its tab was open (a reload's caps): move the stored tab too, so turning History back on
  // later never jumps the board back to it.
  useEffect(() => {
    if (!historyOn && tab === HISTORY_TAB) setTabState(tabRef.current);
  }, [historyOn, tab]);

  const openPage = useCallback((pageId: string | null) => {
    setFocusedPageId(pageId);
    if (pageId) {
      manualTabAtRef.current = Date.now();
      setTabState('pages');
    }
  }, []);

  // The board moves by itself at two moments only: a plan being written and pages being drawn, both on Pages. Never when
  // the person picked a tab (or typed on one) recently, is reading, has a page open, or is writing on the board or in a
  // sheet over it (board/boardWriting.ts). Any other change keeps the page they are on; its own tab gets a dot (below).
  const follow = useCallback((target: BoardTab | null) => {
    if (!target || target === tabRef.current || tabRef.current === 'read' || focusedRef.current) return;
    if (Date.now() - manualTabAtRef.current < MANUAL_TAB_HOLD_MS || boardInUse()) return;
    setTabState(target);
  }, []);
  useEffect(
    () =>
      onBoardTyping(() => {
        manualTabAtRef.current = Date.now();
      }),
    []
  );
  const lastOps = state.lastOps;
  useEffect(() => {
    if (lastOps && !lastOps.echo) follow(followTab(lastOps.ops, tabRef.current));
  }, [lastOps, follow]);

  // A plan being written shows on the Pages tab from its first moment, by the same rule.
  const planId = state.planPreview?.id;
  useEffect(() => {
    if (planId) follow('pages');
  }, [planId, follow]);

  // The dot: a tab the work changed since the person last had it open, in this visit. Pages shows the cover too.
  const touched = state.touched;
  useEffect(() => {
    if (!touched) return;
    setSeenTabs((prev) => {
      const open: BoardTab[] = shownTab === 'pages' ? ['pages', 'cover'] : [shownTab];
      return open.every((t) => prev[t] === touched[t]) ? prev : { ...prev, ...Object.fromEntries(open.map((t) => [t, touched[t]])) };
    });
  }, [touched, shownTab]);
  const changedTabs = useMemo<ReadonlySet<BoardTab>>(() => {
    const revs = Object.entries(touched ?? {}) as [BoardTab, number][];
    return new Set(revs.filter(([t, rev]) => t !== shownTab && !(t === 'cover' && shownTab === 'pages') && rev !== seenTabs[t]).map(([t]) => t));
  }, [touched, seenTabs, shownTab]);

  // A focused page that disappeared from the plan closes.
  const pageIds = state.doc?.pages.map((p) => p.id).join('|');
  useEffect(() => {
    if (focusedPageId && pageIds !== undefined && !pageIds.split('|').includes(focusedPageId)) setFocusedPageId(null);
  }, [focusedPageId, pageIds]);

  // ── v5: selection, next steps, uploads, publication ─────────────────────────

  const setSelection = useCallback((sel: StudioSelection | null) => setSelectionState(sel), []);

  const runClientAction = useCallback(
    (action: ClientAction) => {
      if (!action || typeof action !== 'object') return;
      switch (action.type) {
        case 'open_reader': {
          // "Read from here": a page of this comic, by id (the Read tab finds its place in the book).
          const fromPage = typeof action.pageId === 'string' && action.pageId ? action.pageId : undefined;
          setTab('read');
          // "Read to me": unlock speech inside this tap (iOS Safari only lets a gesture start it), then read aloud.
          if (action.readAloud) unlockSpeech();
          // The Read tab host opens the immersive reader (or Guided View) on a new request.
          setReaderRequest((prev) => ({
            seq: (prev?.seq ?? 0) + 1,
            immersive: !!action.immersive || !!action.readAloud || !!fromPage,
            guided: !!action.guided,
            ...(action.intro ? { intro: true } : {}),
            ...(action.readAloud ? { readAloud: true } : {}),
            // "Read the plan" (dr-storyboard): the Read tab opens the owner's Storyboard reader.
            ...(action.storyboard ? { storyboard: true } : {}),
            // The premiere's Read it (fn-premiere): the cover intro, then the owner's next steps at The End.
            ...(action.premiere ? { premiere: true } : {}),
            // A Studio path's premiere on a comic that premiered before: "Your comic is ready" again (no write).
            ...(action.premiereAgain ? { premiereAgain: true } : {}),
            // The cast Table read (TR-1): the Read tab opens its sheet (cost and Approve live there).
            ...(action.tableRead ? { tableRead: true } : {}),
            ...(fromPage ? { pageId: fromPage } : {})
          }));
          return;
        }
        case 'open_page':
          if (typeof action.pageId === 'string' && action.pageId) openPage(action.pageId);
          return;
        case 'open_tab':
          // Chips come from the model: only a real board tab moves the board (History's only while it is on: setTab).
          if (typeof action.tab === 'string' && (STUDIO_TABS.has(action.tab) || action.tab === HISTORY_TAB)) setTab(action.tab);
          return;
        case 'open_share': {
          // The header's Share button opens its sheet on this event and calls preventDefault to say so (one
          // sheet, the board stays put); with no Share button mounted, the Read tab opens its own Share sheet.
          let handled = false;
          if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            handled = !window.dispatchEvent(new CustomEvent(OPEN_SHARE_EVENT, { cancelable: true }));
          }
          if (!handled) {
            setTab('read');
            setReaderRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, immersive: false, guided: false, share: true }));
          }
          return;
        }
        case 'open_settings': {
          // The mounted shell opens Comic settings (the budget cap focused); the account's API keys live
          // outside the studio, so an unhandled 'keys' request goes to Settings → API keys.
          const section = settingsSectionOf(action.section);
          const handled = requestOpenSettings(section);
          if (!handled && section === 'keys' && typeof window !== 'undefined') window.location.assign(API_KEYS_HREF);
          return;
        }
        case 'open_model_picker': {
          // Chips, the reliability outage card and the status banner dispatch `{ type: 'open_model_picker',
          // suggest: option.modelId }`. The mounted picker host opens with the suggestion highlighted; picking still
          // goes through the change confirm ("consistency can be affected") — nothing here switches a model.
          const suggest = pickerSuggestion((action as { suggest?: unknown }).suggest);
          let handled = false;
          if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            handled = !window.dispatchEvent(new CustomEvent(OPEN_MODEL_PICKER_REQUEST, { cancelable: true, detail: suggest ? { suggest } : {} }));
          }
          // No picker mounted (a reader-only view): say how to get there instead of doing nothing.
          if (!handled) say({ kind: 'info', text: 'The image models open from the studio — go back to the studio to see them.' });
          return;
        }
        case 'undo':
          typedUndo();
          return;
        case 'set_mode':
          setMode(action.mode);
          return;
        case 'new_comic':
          // "Make another" (young and simple, once the comic is done): the shell's own New comic link answers it.
          if (!requestNewComic()) say({ kind: 'info', text: 'Start a new comic from My comics.' });
          return;
        default:
          return;
      }
    },
    [setTab, openPage, typedUndo, setMode, say]
  );

  const runNextStep = useCallback(
    async (step: NextStep): Promise<void> => {
      if (!step || typeof step !== 'object') return;
      if (step.action) {
        await act(step.action);
        return;
      }
      if (step.client) return runClientAction(step.client);
      const text = (typeof step.say === 'string' && step.say.trim() ? step.say : step.label || '').trim();
      // Try again on a reply that stopped part-way continues that turn (RES-1, the server's RESUME line).
      if (text) await send(text, step.resume === true ? { resume: true } : undefined);
    },
    [act, runClientAction, send]
  );

  const uploadRef = useCallback(
    async (file: Blob, target: RefOwner, opts: RefUploadOptions = {}): Promise<RefUploadResult> => {
      const generation = generationRef.current;
      opts.onProgress?.(0);
      const res = await uploadStudioRef(
        projectRef.current,
        file,
        {
          to: target,
          ...(opts.label ? { label: opts.label } : {}),
          ...(opts.name ? { name: opts.name } : {}),
          ...(typeof opts.index === 'number' ? { index: opts.index } : {}),
          ...(opts.hash ? { hash: opts.hash } : {}),
          ...(opts.handmade ? { handmade: opts.handmade } : {})
        },
        { signal: opts.signal, ...(opts.onProgress ? { onProgress: opts.onProgress } : {}) }
      );
      opts.onProgress?.(1);
      if (mountedRef.current && generation === generationRef.current) {
        if (Object.keys(res.urls).length) dispatch({ type: 'urls_merge', urls: res.urls, now: Date.now() });
        // The server committed `ref_add` outside a stream: apply its ops (revision-guarded; a gap
        // refetches), or resync once when it sent none.
        if (typeof res.rev === 'number' && res.ops.length) dispatch({ type: 'server_ops', rev: res.rev, ops: res.ops, origin: 'user', now: Date.now() });
        else if (res.ref) void refresh();
      }
      return {
        ...(res.ref ? { ref: res.ref } : {}),
        ...(res.duplicateOf ? { duplicateOf: res.duplicateOf } : {}),
        ...(res.notice ? { notice: res.notice } : {}),
        ...(res.photoId ? { photoId: res.photoId } : {})
      };
    },
    [refresh]
  );

  /** Owner view of the publication. Concurrent calls share one request; "not published" is null. */
  const refreshPublication = useCallback((): Promise<void> => {
    if (publicationPromiseRef.current) return publicationPromiseRef.current;
    publicationRequestedRef.current = true;
    const generation = generationRef.current;
    const live = () => mountedRef.current && generation === generationRef.current;
    setPublicationLoading(true);
    const work: Promise<void> = getPublication(projectRef.current)
      .then((view) => {
        if (live()) setPublication(view);
      })
      .catch((err) => {
        const e = toStudioApiError(err, 'project');
        // Not published / not available yet ⇒ "no publication", not an error.
        if (e.kind === 'not_available' || e.kind === 'not_found') {
          if (live()) setPublication(null);
          return;
        }
        throw e;
      })
      .finally(() => {
        if (publicationPromiseRef.current === work) publicationPromiseRef.current = null;
        if (live()) setPublicationLoading(false);
      });
    publicationPromiseRef.current = work;
    return work;
  }, []);

  // The doc's publication mirror changed (published, unpublished, link regenerated, edits since):
  // refresh the owner view — only once something has asked for it (no request otherwise).
  const pubMirror = state.doc?.publication;
  const pubKey = useMemo(() => (pubMirror ? JSON.stringify(pubMirror) : ''), [pubMirror]);
  const pubKeyRef = useRef(pubKey);
  useEffect(() => {
    if (pubKeyRef.current === pubKey) return;
    pubKeyRef.current = pubKey;
    if (!publicationRequestedRef.current || switching) return;
    refreshPublication().catch(() => undefined);
  }, [pubKey, switching, refreshPublication]);

  // ── Controller ─────────────────────────────────────────────────────────────

  const doc = state.doc;
  const isRendering = useCallback((target: RenderTarget) => isTargetRendering(doc, target), [doc]);
  const clearError = useCallback(() => dispatch({ type: 'set_error', message: null }), []);

  const spendEntries = doc?.spend.entries;
  const byok = useMemo(() => (capsFromServer ? caps.byok : byokFromDoc(doc)), [capsFromServer, caps.byok, spendEntries]);

  const shownStreams = visibleStreams(state);
  const busy = shownStreams.length > 0;
  const attachOnly = busy && shownStreams.every((s) => s.kind === 'action' && s.actionType === ATTACH_ACTION);
  const messageBusy = isMessageBusy(state);
  // The composer unlocks as soon as the director's reply lands (the reducer marks the message
  // stream `replied`) while that stream stays open for the renders it started: the server accepts
  // the next message then, so the in-flight guard follows the reducer, not the stream's end.
  useEffect(() => {
    if (messageBusy) return;
    messageInFlightRef.current = null;
    // A Stop of the director is done once no turn is awaited: renders an earlier turn started keep
    // drawing on their own stream, so "Stopping…" must not linger over them (nor hide their Stop).
    if (stateRef.current.cancelling && cancelScopeRef.current === 'turn') {
      if (cancelTimerRef.current) clearTimeout(cancelTimerRef.current);
      cancelTimerRef.current = null;
      dispatch({ type: 'cancel_end' });
    }
  }, [messageBusy]);
  const { canUndo, canRedo, undoLabel, redoLabel } = undoApi;

  // ── Live queue: "Up next" (agent-editor plan §3 A1) ────────────────────────
  // Declared after the effect above on purpose: when a reply lands, that effect frees the in-flight marker first and
  // the drain below runs in the same commit.

  const queueOn = liveQueueOn(caps);
  const queueState = queueOf(state);
  const turnLocked = isTurnLocked(state);
  // Asked for with a button (its own stream) or in the chat (the writer's progress says so): either way they are being written.
  const writingPages = isPlanning(state) || !!state.planPreview;
  const queueNotes = queueState.notes;
  // The creator's last message failed before the server took it: the drain must not put a new message in its place.
  const pendingFailed = state.pendingMessage?.status === 'failed';
  // What the Up next block says. While a director turn runs only an event hold (Stop, BUSY, a reload) applies; a
  // question, a gate or a failed message is judged once the turn is free. Offline says so at once, turn or not.
  const queueHold: QueueHold | null =
    !queueOn || !queueNotes.length
      ? null
      : messageBusy && !offline
        ? queueState.held
        : holdReason(queueHoldInputOf(state, offline));
  const hasBase = !!state.base;
  /** "Send now" joins the running turn (steering on and a steer call wired) instead of stopping it. */
  const queueSteers = queueOn && steerOn(caps) && !!(deps.steerStudio ?? DEFAULT_STEER);
  /** Bumped when a steer call answers, so the drain looks again at a note it left out while that call was open. */
  const [steerSettled, bumpSteerSettled] = useReducer((n: number) => n + 1, 0);

  // Drain: the turn is free and nothing holds the queue → the first batch goes as ONE message (D1). "Send anyway"
  // passes a question, a gate or a failed message once (its words go back to the message box); "Send now" (D2, after
  // the Stop) sends its one note whatever holds. Offline nothing goes, Send now included: the device coming back runs
  // this again (`offline` is a dependency), so the notes go then, in order.
  useEffect(() => {
    if (!queueOn || !hasBase || turnLocked || messageInFlightRef.current || switching || offline) return;
    const q = queueOf(stateRef.current);
    if (!q.notes.length) {
      // A Stop pressed with nothing waiting holds only what is typed while it stops: once that turn is over, it ends.
      if (q.held) dispatch({ type: 'queue_clear' });
      return;
    }
    // A note whose steer call is still open waits for its answer: 200 means the server took it into the turn (it leaves
    // Up next); NOT_RUNNING, BUSY or LIMIT put it first (queue_express). Either answer runs this effect again.
    const ready = q.notes.filter((n) => !steeringRef.current.has(n.id));
    if (!ready.length) return;
    const express = q.express ? ready.find((n) => n.id === q.express) : undefined;
    if (express) {
      sendQueued([express]);
      return;
    }
    const hold = holdReason(queueHoldInputOf(stateRef.current, offline));
    if (hold && !(q.force && (hold === 'question' || hold === 'gate' || hold === 'failed'))) return;
    sendQueued(batchesForDrain(ready)[0] ?? []);
  }, [queueOn, hasBase, turnLocked, queueState, state.doc, pendingFailed, switching, sendQueued, steerSettled, offline]);

  // BUSY from another tab or device: try again a few times, spaced out (bounded — never an idle timer), then wait
  // for "Try again".
  const busyRetries = queueState.busyRetries;
  const heldElsewhere = queueOn && queueState.held === 'elsewhere' && queueNotes.length > 0;
  useEffect(() => {
    if (!heldElsewhere || busyRetries < 1 || busyRetries > QUEUE_LIMITS.busyRetries) return;
    const delay = QUEUE_RETRY_MS[Math.min(busyRetries, QUEUE_RETRY_MS.length) - 1];
    const timer = setTimeout(() => dispatch({ type: 'queue_retry' }), delay);
    return () => clearTimeout(timer);
  }, [heldElsewhere, busyRetries]);

  // Saved per project in this tab, so a reload can offer the notes back (never sent on its own).
  useEffect(() => {
    if (!queueOn || queueReadyRef.current !== projectId || switching) return;
    writeStoredQueue(projectId, queueNotes);
  }, [queueOn, queueNotes, projectId, switching]);

  const editQueued = useCallback((id: string, text: string) => dispatch({ type: 'queue_edit', id, text }), []);
  const moveQueued = useCallback((id: string, dir: -1 | 1) => dispatch({ type: 'queue_move', id, dir: dir < 0 ? -1 : 1 }), []);
  const moveQueuedTo = useCallback((id: string, index: number) => dispatch({ type: 'queue_move_to', id, index }), []);
  const removeQueued = useCallback((id: string) => dispatch({ type: 'queue_remove', id }), []);
  /**
   * Undo of a removal (the Up next toast, ag-queue): the note goes back where it was. A Stop or reload hold that ended
   * because the removed note was the last one comes back with it, so an Undo never sends a note the person held.
   */
  const restoreQueued = useCallback(
    (note: QueuedNote, index: number, held?: QueueEventHold | null) => {
      const q = queueOf(stateRef.current);
      if (!note || typeof note.id !== 'string' || q.notes.some((n) => n.id === note.id)) return;
      const added = addToQueue(q.notes, note);
      if (!added.added) {
        say({ kind: 'info', text: QUEUE_REFUSAL_COPY[added.reason ?? 'full'] });
        return;
      }
      dispatch({ type: 'queue_add', note });
      dispatch({ type: 'queue_move_to', id: note.id, index: Math.max(0, Math.floor(index) || 0) });
      if ((held === 'stopped' || held === 'restored') && !q.held) dispatch({ type: 'queue_hold', held });
    },
    [say]
  );
  const clearQueue = useCallback(() => dispatch({ type: 'queue_clear' }), []);
  /** "Send anyway" / "Send" / "Try again": the hold lifts and the queue drains as soon as the turn is free. */
  const releaseQueue = useCallback(() => dispatch({ type: 'queue_release' }), []);

  /**
   * "Send now" on a queued note. The turn is free (the queue is only held): it goes at once. A director turn is running:
   * with steering on (caps.liveAgent.steer and a steer call) the note joins that turn. The steer route's refusals (plan
   * §3 A2) keep the note: NOT_RUNNING (the turn just ended or has not reached the director yet), BUSY (the director
   * already holds STEER_LIMITS.inbox notes) and LIMIT (longer than STEER_LIMITS.noteChars; such a note never tries) put
   * it first in Up next to go as a message when the turn ends, without stopping the director; COOLDOWN says why and
   * keeps it where it is; a note refused for its content keeps it with the reason. NOT_AVAILABLE (steering switched off
   * on the server) and any other failure fall back to D2 with a calm notice. Steering off, or a note with photos (a
   * steer carries text only): Stop the director, then send it (D2). A plan_pages run is never stopped from here: the
   * note goes the moment the plan is in.
   */
  const sendNow = useCallback(
    async (id: string): Promise<SendOutcome> => {
      const s = stateRef.current;
      const note = queueOf(s).notes.find((n) => n.id === id);
      if (!note || !s.base) return 'refused';
      const steer = depsRef.current.steerStudio ?? DEFAULT_STEER;
      // The one rule the button's words read too (messageQueue.sendNowAction): "Add to this" exactly when it steers.
      const action = sendNowAction(note, {
        offline: offlineRef.current,
        locked: !!messageInFlightRef.current || isTurnLocked(s),
        busy: isMessageBusy(s),
        steer: steerOn(capsRef.current) && !!steer
      });
      // Offline nothing can go or join the turn, and a steer that fails must not stop the director (D2): the note goes
      // first, by itself, once the device is back (the drain waits for it). A Stop or reload hold stays on the rest,
      // so only this note goes then (as online, where sendQueued's queue_take keeps it).
      if (action === 'wait_online') {
        dispatch({ type: 'queue_express', id, keepHold: true });
        say({ kind: 'info', text: OFFLINE_GOES_FIRST_COPY });
        return 'queued';
      }
      if (action === 'send') {
        sendQueued([note]);
        return 'sent';
      }
      // Too long to join the step (the server would answer LIMIT): it goes first, as its own message, when it ends.
      if (action === 'next') {
        dispatch({ type: 'queue_express', id });
        say({ kind: 'info', text: STEER_GOES_NEXT_COPY.LIMIT });
        return 'queued';
      }
      if (action === 'steer' && steer) {
        const generation = generationRef.current;
        // Until the call answers, the drain leaves this note out (the turn may end before the answer arrives).
        steeringRef.current.add(id);
        try {
          await steer(projectRef.current, { text: note.text, ...(note.focus ? { focus: note.focus } : {}) });
          if (generation === generationRef.current) dispatch({ type: 'queue_remove', id });
          return 'sent';
        } catch (err) {
          if (generation !== generationRef.current) return 'refused';
          const e = toStudioApiError(err, 'project');
          // Refused for what it says: the words are the problem, so the note stays for the creator to change.
          if (e.kind === 'content_policy' || e.code === 'CONTENT_POLICY') {
            dispatch({ type: 'set_error', message: e.message, ...(e.code ? { code: e.code } : {}) });
            return 'refused';
          }
          // A cooldown: the words are fine but nothing can go yet. The note keeps its place; nothing stops.
          if (e.code === 'COOLDOWN') {
            dispatch({ type: 'set_error', message: e.message, code: e.code });
            return 'refused';
          }
          // NOT_RUNNING (the turn just ended), BUSY (the director already has its notes) or LIMIT (too long for a step):
          // it goes first, as a message, when the turn ends — the director is never stopped for it.
          if (e.code === 'NOT_RUNNING' || e.code === 'BUSY' || e.code === 'LIMIT') {
            dispatch({ type: 'queue_express', id });
            if (e.code !== 'NOT_RUNNING') say({ kind: 'info', text: e.message || STEER_GOES_NEXT_COPY[e.code] });
            return 'queued';
          }
          // Anything else (steering switched off on the server, the network): fall back to D2 — Stop the director, then
          // send it — and say so calmly.
          dispatch({ type: 'queue_express', id });
          const stillWorking = isMessageBusy(stateRef.current);
          say({ kind: 'info', text: stillWorking ? 'Couldn’t add it to this step, so the director stops and it goes next.' : 'Couldn’t add it to this step, so it goes next.' });
          if (stillWorking) {
            stopForSendNowRef.current = true;
            void cancel();
          }
          return 'queued';
        } finally {
          // Answered (after the dispatches above): the drain may take the note again. The bump re-runs it even when
          // the answer changed nothing in Up next (COOLDOWN, a content refusal) and the turn already ended.
          steeringRef.current.delete(id);
          if (mountedRef.current) bumpSteerSettled();
        }
      }
      dispatch({ type: 'queue_express', id });
      if (action === 'stop_then_send') {
        stopForSendNowRef.current = true;
        void cancel();
      }
      return 'queued';
    },
    [sendQueued, cancel, say]
  );

  /** Where the director is working (activity.where), or null: the same object while it lasts. */
  const presence = presenceOf(state);

  const dismissAway = useCallback(() => setAway(null), []);
  const resumeLine = useMemo<StudioResumeLine>(() => ({ state: resumeState, away, dismissAway }), [resumeState, away, dismissAway]);

  return useMemo(
    () => ({
      doc,
      loading: state.loading,
      loadError: state.loadError,
      busy,
      drafts: state.drafts,
      activity: state.activity,
      error: state.error,
      errorCode: state.errorCode,
      clearError,
      urlFor,
      isUnsignable,
      send,
      act,
      patch,
      whenSaved,
      cancel,
      refresh,
      tab: shownTab,
      setTab,
      changedTabs,
      focusedPageId,
      openPage,
      isRendering,
      messageBusy,
      pendingMessage: state.pendingMessage,
      retryPendingMessage,
      dismissPendingMessage,
      cancelling: state.cancelling,
      refreshing: state.refreshing,
      lastSpentUsd: state.lastSpentUsd,
      lastSavedUsd: state.lastSavedUsd,
      byok,
      renderingTotal: rendering,
      writingPages,
      attachOnly,
      caps,
      mode,
      setMode,
      undo,
      redo,
      canUndo,
      undoEntries,
      takeLanded,
      canRedo,
      ...(undoLabel ? { undoLabel } : {}),
      ...(redoLabel ? { redoLabel } : {}),
      notice,
      clearNotice,
      selection,
      setSelection,
      runNextStep,
      runClientAction,
      uploadRef,
      publication,
      publicationLoading,
      refreshPublication,
      readerRequest,
      ...(state.lastHistoryVersion ? { lastHistoryVersion: state.lastHistoryVersion } : {}),
      // Live agent, presence (A4): where the director is editing right now, or null.
      presence,
      // The page plan as it is written (plan_progress), or null.
      planPreview: state.planPreview ?? null,
      // Coming back (RES-1): the quiet line (reconnecting, offline, what changed while away).
      resumeLine,
      // Live queue (plan §3 A1): present only while caps.liveAgent.queue is on (absent = today's behaviour).
      ...(queueOn
        ? {
            queue: queueNotes,
            queueHold,
            queueSendingNow: queueState.express,
            queueRetriesLeft: queueState.busyRetries <= QUEUE_LIMITS.busyRetries,
            queueSteers,
            queueOffline: offline,
            turnLocked,
            editQueued,
            moveQueued,
            moveQueuedTo,
            removeQueued,
            restoreQueued,
            clearQueue,
            releaseQueue,
            sendNow
          }
        : {})
    }),
    [
      doc,
      state.loading,
      state.loadError,
      busy,
      state.drafts,
      state.activity,
      state.error,
      state.errorCode,
      clearError,
      urlFor,
      isUnsignable,
      send,
      act,
      patch,
      whenSaved,
      cancel,
      refresh,
      shownTab,
      setTab,
      changedTabs,
      focusedPageId,
      openPage,
      isRendering,
      messageBusy,
      state.pendingMessage,
      retryPendingMessage,
      dismissPendingMessage,
      state.cancelling,
      state.refreshing,
      state.lastSpentUsd,
      state.lastSavedUsd,
      byok,
      rendering,
      attachOnly,
      caps,
      mode,
      setMode,
      undo,
      redo,
      canUndo,
      undoEntries,
      takeLanded,
      canRedo,
      undoLabel,
      redoLabel,
      notice,
      clearNotice,
      selection,
      setSelection,
      runNextStep,
      runClientAction,
      uploadRef,
      publication,
      publicationLoading,
      refreshPublication,
      readerRequest,
      state.lastHistoryVersion,
      presence,
      state.planPreview,
      resumeLine,
      queueOn,
      queueNotes,
      queueHold,
      queueState.express,
      queueState.busyRetries,
      queueSteers,
      offline,
      turnLocked,
      editQueued,
      moveQueued,
      moveQueuedTo,
      removeQueued,
      restoreQueued,
      clearQueue,
      releaseQueue,
      sendNow
    ]
  );
}
