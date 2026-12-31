// Studio stream protocol (Server-Sent Events) — server → client.
//
// One POST /api/comic/projects/:id/stream request carries either a user message
// (→ the Comic Director runs) or a direct StudioAction (→ the job runs). The response
// is an SSE stream of StudioEvents that stays open until the turn AND every render
// it started have settled, so the canvas fills in live. Heartbeat comments
// (": keep-alive") every 15s keep proxies from dropping it.

import type { DocOp, StudioAction } from './ops.js';
import type { Box, CastKind, RefOwner, ShotType } from './doc.js';
import { isVoiceChoice, type Surface, type VoiceChoice } from './voice.js';
// --- history (versions plan §3.3; H0) ---
import type { VersionRow } from './history/types.js';

/** Who caused an ops batch (the client undo stack takes 'director' batches). */
export type OpsOrigin = 'user' | 'director' | 'job';
/** What the user is looking at / has selected when they send a message. */
export interface StudioFocus {
  pageId?: string;
  /** Selected balloons (≤ 80). */
  lineIds?: string[];
  panelN?: number;
  surface?: 'board' | 'page_editor' | 'reader' | 'timeline';
  // --- Ship 2 (K2a; pro plan §4.5): what the editor has selected on `pageId`. Ids only; the server keeps the ones on
  //     that page (≤ DOC_LIMITS.panelsPerPage panels, ≤ EDITOR_LIMITS.layersPerPage overlays). ---
  /** Selected panels (frames). */
  panelIds?: string[];
  /** Selected overlays ('ly_…'). */
  layerIds?: string[];
}
// --- live agent (agent-editor plan §3 A2; K3 contract) ---
/** Where the director is working right now (presence): the page editor outlines "Director is editing this balloon". */
export interface ActivityWhere {
  pageId?: string;
  /** Balloons the running tool is changing (≤ STEER_LIMITS.whereLines). */
  lineIds?: string[];
}
/**
 * POST /api/comic/projects/:id/steer body (plan §3 A2): a note for the RUNNING director turn. Screened like a chat message,
 * committed as a user message marked `steered`, and read by the director before its next model call. No turn running →
 * error code NOT_RUNNING and the client queues the note instead.
 */
export interface SteerRequest {
  text: string;
  focus?: StudioFocus;
}
/** The steer route's success body: the id of the user message it committed. */
export interface SteerResponse {
  ok: true;
  msgId: string;
}
/** Steering bounds (plan §3 A2): inbox size, extra director rounds a late note may add, presence ids per event, and the
 *  longest note (characters; a longer one goes to Up next as an ordinary message, server LONG_MESSAGE_CHARS). */
export const STEER_LIMITS = { inbox: 3, extraRounds: 2, whereLines: 20, noteChars: 6000 } as const;

// --- the per-message hint (docs/features/live-agent.md § The hint; simple-creation.md) ---

/** How the person typed or spoke this message. 'voice' = the words came from dictation. */
export type HintInput = 'touch' | 'pen' | 'mouse' | 'voice';
export const HINT_INPUTS: readonly HintInput[] = ['touch', 'pen', 'mouse', 'voice'];
/** What the person was looking at: the chat, the board, one page ('page:<id>') or the reader. */
export type HintViewing = 'chat' | 'board' | 'reader' | `page:${string}`;
/** The most typing help a message may carry (KID-5 fills it: words it fixed while typing). */
export const HINT_FIXED_MAX = 200;
/**
 * What the sender's screen is like right now. It shapes how the Director talks this turn (lengths by screen, the read-
 * back after dictation, "this page") and is never stored past the turn, never logged, never sent with a user agent.
 * `voice` is the account preference (Preferences, "How the Director talks"); absent = Automatic.
 */
export interface StudioHint {
  surface: Surface;
  input: HintInput;
  viewing: HintViewing;
  voice?: VoiceChoice;
  fixed?: number;
  /** The comic's first message came from New comic's Simple start (KID-4): the Director sets up a simple book, free,
   *  and offers it on the Book card. */
  start?: 'simple';
}

const PAGE_VIEW_RE = /^page:([A-Za-z0-9_-]{1,64})$/;

/** A well-formed hint, else undefined (junk is dropped, never a 400: a hint only shapes words). Optional fields that do
 *  not read are dropped on their own. */
export const normalizeStudioHint = (raw: unknown): StudioHint | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  const surface = v.surface === 'phone' || v.surface === 'tablet' || v.surface === 'desktop' ? v.surface : undefined;
  const input = typeof v.input === 'string' && (HINT_INPUTS as readonly string[]).includes(v.input) ? (v.input as HintInput) : undefined;
  const viewing =
    v.viewing === 'chat' || v.viewing === 'board' || v.viewing === 'reader'
      ? v.viewing
      : typeof v.viewing === 'string' && PAGE_VIEW_RE.test(v.viewing)
        ? (v.viewing as HintViewing)
        : undefined;
  if (!surface || !input || !viewing) return undefined;
  const hint: StudioHint = { surface, input, viewing };
  if (isVoiceChoice(v.voice)) hint.voice = v.voice;
  if (typeof v.fixed === 'number' && Number.isInteger(v.fixed) && v.fixed >= 0 && v.fixed <= HINT_FIXED_MAX) hint.fixed = v.fixed;
  if (v.start === 'simple') hint.start = 'simple';
  return hint;
};

/** The page a hint says the person is looking at ('page:<id>'), else undefined. */
export const hintPageId = (hint: StudioHint | null | undefined): string | undefined => {
  const m = typeof hint?.viewing === 'string' ? PAGE_VIEW_RE.exec(hint.viewing) : null;
  return m ? m[1] : undefined;
};

/** Optional quick-assign of one image attachment. */
export type AttachmentTarget = RefOwner | { kind: 'new_character'; name: string; castKind?: CastKind } | null;

/**
 * VIS-2: an ops batch the person can undo although the server committed it: a free action they started (use_preset,
 * relayout_balloons, fit_render) or a directed paid take landing. `label` names the Undo; `forward`/`inverse`, when
 * given, are the exact client-patchable ops to replay (a fit or a take: render_use pairs), else the client inverts the
 * batch's client-patchable ops itself. `note` is the notice's second sentence ("what was spent stays spent").
 * Sent only when the undo is exact (shared/comic/undo.ts undoOfCommit).
 */
export interface OpsUndo {
  label: string;
  forward?: DocOp[];
  inverse?: DocOp[];
  note?: string;
}

export type StudioEvent =
  /**
   * First event: the doc revision the server started from. Client refetches if it is behind. `drafts` (an attach only,
   * fx-sleep): each reply the director is writing right now, as streamed so far (msgId → text), so a tab that joins
   * mid-reply shows it from its first word; the `delta`s that follow append to it.
   */
  | { type: 'hello'; rev: number; turnId: string; drafts?: Record<string, string> }
  /** Committed doc changes. `rev` is the revision AFTER applying them. origin: who caused it; label: undo text. */
  | { type: 'ops'; rev: number; ops: DocOp[]; origin?: OpsOrigin; label?: string; undo?: OpsUndo }
  /** Streaming assistant text for message `msgId` (append). */
  | { type: 'delta'; msgId: string; text: string }
  /** Agent / job activity for the live status line ("Drawing page 3…"). cost: tiny badge on the status line. source:
   *  'director' on a Director turn's own tool steps (the reply's one live line shows only those); absent on jobs. */
  | { type: 'activity'; id: string; label: string; phase: 'start' | 'end'; ok?: boolean; cost?: 'free' | 'text' | 'image'; where?: ActivityWhere; source?: 'director' }
  /** Signed, short-lived URLs for storage paths referenced by the doc. */
  | { type: 'urls'; urls: Record<string, string> }
  /** `code` is one of STREAM_ERROR_CODES (additive strings; clients must tolerate unknown codes). */
  | { type: 'error'; message: string; code?: string }
  /** `beforeVersionId` (Comic History): a `history_restore` stream names the moment saved just before the restore
   *  (versions plan §6.1 step 8), or the reused latest moment when none was written, so the toast's Undo needs no
   *  lookup. Optional and additive: every other stream, and an older server, simply omits it. `live` (an attach only,
   *  fx-sleep): the attach stopped on its backstop while this work still runs, so the tab attaches again. `refused`
   *  (STY-4): a one-tap pick or picture adoption a rule refused; its words are already in the chat (a note card) or
   *  the sheet, so the tap reports no success and no error banner shows. An older server omits it. */
  | {
      type: 'done';
      rev: number;
      spentUsd: number;
      savedUsd?: number;
      beforeVersionId?: string;
      live?: StudioLive;
      refused?: { message: string; code?: string };
    }
  // --- history: a moment was saved, so an open History panel updates live (the client also resyncs) ---
  | { type: 'history'; version: VersionRow }
  // --- the page plan as it is written (additive: a client that does not know it ignores it) ---
  | ({ type: 'plan_progress' } & PlanProgress);

// --- the page plan as it is written (docs/features/comic-studio-v4.md § Watch the plan) ---

/** One panel of a page still being planned: where it sits, its shot, and how much is said in it. */
export interface PlanPreviewPanel {
  n: number;
  box: Box;
  shot: ShotType;
  speech: number;
  captions: number;
  sfx: number;
}

/**
 * A page as the writer has just finished it. A preview only: it is never committed, has no id, and cannot be edited or
 * drawn. The plan itself lands whole, in one `ops` event.
 */
export interface PlanPreviewPage {
  n: number;
  summary: string;
  panels: PlanPreviewPanel[];
}

export type PlanProgressPhase = 'outline' | 'pages' | 'checking' | 'done' | 'failed';
export const PLAN_PROGRESS_PHASES: readonly PlanProgressPhase[] = ['outline', 'pages', 'checking', 'done', 'failed'];

/** How far a page plan has got. `pages` holds the pages finished since the last event (all of them on an attach). */
export interface PlanProgress {
  /** One plan, one id. */
  id: string;
  phase: PlanProgressPhase;
  /** Pages the plan will have, and pages written so far. */
  total: number;
  done: number;
  /** One sentence per page, once the story is paced (long books write this first). */
  outline?: { n: number; summary: string }[];
  pages?: PlanPreviewPage[];
}

/** What a plan_progress event may carry (a longer book is cut, never refused). */
export const PLAN_PROGRESS_LIMITS = { pages: 40, panels: 12, summaryChars: 400 } as const;

/** "Writing page 4 of 12": the one line the status, the board and the Director's dock say while a plan is written. */
export const planProgressLabel = (p: Pick<PlanProgress, 'phase' | 'done' | 'total'>): string => {
  if (p.phase === 'outline') return `Pacing the story over ${p.total} pages`;
  if (p.phase === 'checking' || p.done >= p.total) return 'Checking that every page fits its words';
  return p.total === 1 ? 'Writing the page' : `Writing page ${p.done + 1} of ${p.total}`;
};

const previewText = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, PLAN_PROGRESS_LIMITS.summaryChars) : '');
const wholeIn = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined;
const PREVIEW_SHOTS: ReadonlySet<string> = new Set<ShotType>(['establishing', 'wide', 'full', 'medium', 'close_up', 'extreme_close_up', 'over_shoulder', 'insert', 'pov']);

const previewPanelOf = (raw: unknown): PlanPreviewPanel | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const v = raw as Record<string, unknown>;
  const n = wholeIn(v.n, 1, 99);
  const b = v.box && typeof v.box === 'object' ? (v.box as Record<string, unknown>) : undefined;
  const at = (k: 'x' | 'y' | 'w' | 'h') => (typeof b?.[k] === 'number' && Number.isFinite(b[k]) ? Math.min(1, Math.max(0, b[k] as number)) : undefined);
  const [x, y, w, h] = [at('x'), at('y'), at('w'), at('h')];
  if (!n || x === undefined || y === undefined || !w || !h) return undefined;
  return {
    n,
    box: { x, y, w, h },
    shot: typeof v.shot === 'string' && PREVIEW_SHOTS.has(v.shot) ? (v.shot as ShotType) : 'medium',
    speech: wholeIn(v.speech, 0, 99) ?? 0,
    captions: wholeIn(v.captions, 0, 99) ?? 0,
    sfx: wholeIn(v.sfx, 0, 99) ?? 0
  };
};

/** A well-formed plan_progress payload, else undefined. Pages and rows that do not read are dropped on their own. */
export const planProgressOf = (raw: unknown): PlanProgress | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  const total = wholeIn(v.total, 1, 200);
  const phase = (PLAN_PROGRESS_PHASES as readonly unknown[]).includes(v.phase) ? (v.phase as PlanProgressPhase) : undefined;
  if (typeof v.id !== 'string' || !v.id || !phase || !total) return undefined;
  const rows = (list: unknown) => (Array.isArray(list) ? list : []).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object').slice(0, PLAN_PROGRESS_LIMITS.pages);
  const outline = rows(v.outline).flatMap((r) => {
    const n = wholeIn(r.n, 1, total);
    return n ? [{ n, summary: previewText(r.summary) }] : [];
  });
  const pages = rows(v.pages).flatMap((r) => {
    const n = wholeIn(r.n, 1, total);
    const panels = (Array.isArray(r.panels) ? r.panels : []).slice(0, PLAN_PROGRESS_LIMITS.panels).flatMap((p) => previewPanelOf(p) ?? []);
    return n && panels.length ? [{ n, summary: previewText(r.summary), panels }] : [];
  });
  return {
    id: v.id,
    phase,
    total,
    done: Math.min(total, wholeIn(v.done, 0, 200) ?? 0),
    ...(outline.length ? { outline } : {}),
    ...(pages.length ? { pages } : {})
  };
};

export type StreamRequest =
  | {
      kind: 'message';
      text: string;
      /** Legacy data-URL items (old tabs) OR inbox paths already uploaded via POST /refs (new composer). */
      attachments?: ({ name: string; mimeType: string; dataUrl: string } | { inboxPath: string })[];
      /** Optional quick-assign per IMAGE attachment, aligned by order. */
      attachmentTargets?: AttachmentTarget[];
      focus?: StudioFocus;
      /** The sender's IANA time zone (history: "this morning", "yesterday"); validated with Intl (normalizeTimeZone). */
      tz?: string;
      /** The sender's screen, input and view (normalizeStudioHint); this turn only. */
      hint?: StudioHint;
      /**
       * Try again on a reply that stopped part-way (RES-1, dr-resume item 1): when the comic's `lastTurn` failed on the
       * same words, the Director continues it (its RESUME line) instead of starting over. Ignored otherwise.
       */
      resume?: true;
    }
  | {
      kind: 'action';
      action: StudioAction;
      tz?: string;
      /** The sender's screen and voice preference, so the studio's own lines for this action speak the same way. */
      hint?: StudioHint;
      /**
       * How long ago (ms) the person confirmed this action, when it is sent later than that: a "wait and retry" the
       * client re-sends once the model is back. A duration, so a device clock that is off changes nothing. The server
       * stamps the action's messages with that moment (Msg.runAt), so they never close a question asked since.
       */
      confirmedAgoMs?: number;
    };

// --- live work without polling (fx-sleep; live-agent.md §11) ---

/**
 * What is running on a comic on the server right now (GET /projects/:id `live`): a director turn (or a plan / draft
 * holding the turn lock), and how many jobs (renders, translations) are in flight. Housekeeping the person did not
 * start (the size-variant backfill) never counts.
 */
export interface StudioLive {
  turn: boolean;
  jobs: number;
  /** The pages are being written right now: nothing priced for the old ones may be approved (absent = no). */
  planning?: true;
}

/**
 * The POST /stream body that only listens: the server subscribes this stream to the comic's running work, runs nothing
 * of its own, and ends it with `done` once the turn and every job have settled (at once when nothing runs). A tab with
 * no stream of its own opens one when `live` says work is running, so pages drawn elsewhere arrive by stream.
 */
export interface StreamAttachRequest {
  kind: 'attach';
}

export const STREAM_ATTACH: StreamAttachRequest = Object.freeze({ kind: 'attach' as const });

export const isStreamAttachRequest = (body: unknown): body is StreamAttachRequest =>
  !!body && typeof body === 'object' && !Array.isArray(body) && (body as { kind?: unknown }).kind === 'attach';

/** `live` from a project response, or undefined when absent or malformed (an older server sends none). */
export const liveWorkOf = (v: unknown): StudioLive | undefined => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const { turn, jobs, planning } = v as { turn?: unknown; jobs?: unknown; planning?: unknown };
  if (typeof turn !== 'boolean' || typeof jobs !== 'number' || !Number.isFinite(jobs) || jobs < 0) return undefined;
  return { turn, jobs: Math.min(Math.floor(jobs), 10_000), ...(planning === true ? { planning: true as const } : {}) };
};

/** Something is running on the comic (a turn or at least one job). */
export const hasLiveWork = (live: StudioLive | null | undefined): boolean => !!live && (live.turn || live.jobs > 0);

/** The most replies an attach's `hello.drafts` carries (one director turn runs at a time, so one in practice). */
export const HELLO_DRAFTS_MAX = 4;

/** `drafts` from an attach's `hello`: string texts by message id, empty ones dropped; undefined when there are none. */
export const helloDraftsOf = (v: unknown): Record<string, string> | undefined => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  let n = 0;
  for (const [msgId, text] of Object.entries(v as Record<string, unknown>)) {
    if (n >= HELLO_DRAFTS_MAX) break;
    if (!msgId || typeof text !== 'string' || !text) continue;
    out[msgId] = text;
    n += 1;
  }
  return n ? out : undefined;
};

/** The longest wait a re-sent action may say it was confirmed before (longer is ignored: the action is a fresh turn). */
export const MAX_CONFIRMED_AGO_MS = 24 * 60 * 60 * 1000;

/** A valid `confirmedAgoMs` (a whole positive number of ms up to MAX_CONFIRMED_AGO_MS), else undefined. */
export const confirmedAgoOf = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_CONFIRMED_AGO_MS ? Math.floor(v) : undefined;

/**
 * Known `error` event codes (contract §7). FORBIDDEN (P2-AMEND, from P1-ROUTES) = a restricted account was refused
 * a spend, approve_gate, upload, publish, update_publication or regenerate_link; BUSY = another turn holds the
 * project; COOLDOWN = a short safety break; NOT_RUNNING (agent-editor plan §3 A2) = a steer arrived with no director
 * turn running (the client queues the note). The list is additive: never switch on it exhaustively.
 */
export const STREAM_ERROR_CODES = [
  'CONTENT_POLICY',
  'COOLDOWN',
  'BUSY',
  'FORBIDDEN',
  'LIMIT',
  'NOT_READY',
  'CONFLICT',
  'NOT_AVAILABLE',
  'NOT_RUNNING'
] as const;
export type StreamErrorCode = (typeof STREAM_ERROR_CODES)[number];
export const isStreamErrorCode = (code: unknown): code is StreamErrorCode =>
  typeof code === 'string' && (STREAM_ERROR_CODES as readonly string[]).includes(code);

export const STREAM_EVENT_NAMES: ReadonlyArray<StudioEvent['type']> = [
  'hello',
  'ops',
  'delta',
  'activity',
  'urls',
  'error',
  'done',
  // --- history ---
  'history',
  // --- the page plan as it is written ---
  'plan_progress'
];

// --- history: the request time zone ---

/** Longest IANA zone name accepted ("America/Argentina/ComodRivadavia" is 32). */
export const TIME_ZONE_MAX_CHARS = 64;

/**
 * The canonical IANA time zone for `raw`, or undefined when Intl does not know it (or it is not a plain zone name).
 * Pure; never throws. The runtime's own spelling comes back (ICU may answer 'Asia/Calcutta' for 'Asia/Kolkata').
 */
export const normalizeTimeZone = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return undefined;
  const tz = raw.trim();
  if (!tz || tz.length > TIME_ZONE_MAX_CHARS || !/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(tz)) return undefined;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

/**
 * Serialize an event for the wire. DocOps clear fields by setting them to `undefined`
 * (e.g. `render.error` after a successful retry); plain JSON.stringify would DROP those
 * keys and the client's mirror would keep the stale value. Encoding them as `null`
 * makes the clear survive transport — applyOps treats null like "unset".
 */
export const encodeStudioEvent = (event: StudioEvent): string =>
  JSON.stringify(event, (_key, value) => (value === undefined ? null : value));
