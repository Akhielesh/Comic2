// Comic Studio API — the conversational studio (v4 doc, v5 contract §14.1).
//
// Mounted at /api/comic (after requireAuth/attachAccountKeys) and /api/comic/public
// (before requireAuth, optionalAuth). Every /projects/:id route is owner-scoped: the user
// id comes from the verified JWT (req.user), never from the body, and a project the user
// does not own answers the same 404 as one that does not exist. One POST
// /projects/:id/stream request carries a user message (→ cooldown → safety screen → free
// intent router → Comic Director turn) or a direct action (→ job runner) and streams
// StudioEvents as SSE until the turn and every render it started have settled.
//
// Every refusal that happens before anything is persisted (401, 400, 404, BUSY, COOLDOWN,
// restricted, a blocked message) is logged as one structured `comic_stream_refused` line
// (codes and ids only — never user text, file names or secrets), so "it still fails"
// reports can be checked against the server log.

import { rememberComicDefaults, savedComicDefaults, type CreatorPrefDeps } from '../comic/creatorPrefs.js';
import { handmadeStartOps } from '../../../shared/comic/handmade/start.js';
import { quoteHandmadePlan } from '../../../shared/comic/handmade/planQuote.js';
import { storyboardBlock } from '../../../shared/comic/handmade/planBlock.js';
import { HANDMADE_DRAFT_WAIT } from '../../../shared/comic/handmade/step.js';
import { resumableTurn } from '../comic/resumeTurn.js';
import { blockedAssetPaths, servablePaths } from '../comic/ownerAssetVisibility.js';
export { blockedAssetPaths, servablePaths } from '../comic/ownerAssetVisibility.js';
import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { DEFAULT_CAPS, sanitizeStudioUsage, steerOn, withHistoryCaps, type StudioCaps, type StudioUsage } from '../../../shared/comic/capabilities.js';
import {
  BOOK_AUTO_PARTS,
  CAST_KINDS,
  collectAssetPaths,
  createEmptyDoc,
  DIRECTOR_DRAFT_IDEA_LIMIT,
  displayAssetPaths,
  LAYER_ID_RE,
  newId,
  pageSourcePaths,
  paperlessPaths,
  type AssetRef,
  type CastKind,
  type CastTier,
  type ComicDoc,
  type ComicKind,
  type Msg,
  type RefAsset,
  type RenderState
} from '../../../shared/comic/doc.js';
import {
  STEER_LIMITS,
  confirmedAgoOf,
  encodeStudioEvent,
  isStreamAttachRequest,
  normalizeTimeZone,
  normalizeStudioHint,
  type AttachmentTarget,
  type SteerRequest,
  type SteerResponse,
  type StreamRequest,
  type StudioEvent,
  type StudioFocus
} from '../../../shared/comic/events.js';
import { editionProgress, i18nOf, localizeDoc } from '../../../shared/comic/i18n.js';
import { languageSpec, sameLanguage } from '../../../shared/comic/languages.js';
import { DOC_LIMITS, EDITOR_LIMITS } from '../../../shared/comic/limits.js';
import { IMAGE_MODELS, TIER_PRESETS, resolveImageJob } from '../../../shared/comic/models.js';
import { applyOps, isSpendAction, NON_SPEND_ACTION_TYPES, SAFE_ID_RE, SPEND_ACTION_TYPES, type DocOp, type StudioAction } from '../../../shared/comic/ops.js';
import type { PublicComicPayload } from '../../../shared/comic/publication.js';
import { REF_LIMITS } from '../../../shared/comic/refs.js';
import { effectiveRating, type ContentRating } from '../../../shared/comic/safety.js';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience.js';
import { composedLayoutsOn, composedPagesOn, defaultLayoutFormat } from '../../../shared/comic/composition/family.js';
import { defaultDesignFor } from '../../../shared/comic/composition/designs.js';
import { STYLE_PRESETS } from '../../../shared/comic/stylePresets.js';
import { logger } from '../lib/logger.js';
import { simpleDelegationOf } from '../comic/simpleStart.js';
import { offerOpen } from '../../../shared/comic/workPlan.js';
import { answerWithBook, refreshOfferedBook } from '../comic/workPlan.js';
import { asksForReview } from '../../../shared/comic/reviewAsk.js';
import { answerWithReview } from '../comic/review.js';
import { bookChangeAbout, logPickedChange, pickedWhileBookOffered } from '../comic/counters.js';
import { getAllowanceStatus } from '../services/platformAllowance.js';
import { consumeAllowanceNotices } from '../services/usageEnforcer.js';
import { checkQualityAccess, forgetFirstComic, studioCapsFor, type StudioCapsDeps } from '../comic/access.js';
import { searchComicResearch } from '../comic/research.js';
import { translateComicLineWithSarvam } from '../comic/i18n/sarvam.js';
import { createSupabaseAssetStore, isOwnedAssetPath } from '../comic/assets.js';
import { createStudioContext, signAssetPaths, type OrchestratorContext, type StudioContextDeps } from '../comic/context.js';
import { notAvailableError } from '../comic/extensions.js';
import { costFormatterFor, governCard, governDollars, standardPageProviderUsd } from '../comic/costText.js';
import { ADAPT_SOURCE_IDEA, FROM_SCRATCH_IDEA, acceptsDraftOffer, delegatedIdea, delegatesComic, draftPageCount, draftShapeOf, runDirectorDraft } from '../comic/directorDraft.js';
import { draftStyleRead } from '../comic/style/readRun.js';
import { adoptOriginal } from '../comic/style/adopt.js';
import { ORIGINAL_STYLE_KITS, isKitKey, type PublishableOriginalKey } from '../../../shared/comic/originalStyles.js';
import { findDraftOffer, pendingDraftOffer, stampDraftOffer } from '../comic/actions/draftOffer.js';
import { recordOptionAnswer, runDirectorTurn, type OptionAnswerRef } from '../comic/director.js';
import { settledCardsOn } from '../../../shared/comic/settle.js';
import { actionMovesOn } from '../../../shared/comic/questions.js';
import { askedNow, closeAsked } from '../comic/actions/questions.js';
import { canFastPath, dialogueFastIntent, parseIntent, routeIntent } from '../comic/intents.js';
import { ASPECT_RATIOS, budgetOf, directAskWaits, neverAskOffFor, offerDirectorDraftBook, pendingUsdOf, planPagesQuoteText, planPagesUsd, priceBookWithin, refreshPlanCard, runAction, spendIsByok, startAction, suggestNextSteps, textRatesWithin } from '../comic/jobs.js';
import { PLAN_WRITER_PASSES } from '../comic/writer.js';
import { resolveTextRoute } from '../comic/textModels.js';
import { studioKeysFromRequest } from '../comic/keys.js';
import { loadPublicByProjectId } from '../comic/publication/index.js';
import { applyAttachmentTargets, takeInbox } from '../comic/refs/index.js';
import {
  cooldownFor,
  requireActiveUser,
  respondBlocked,
  screenTurnInput,
  type ScreenResult
} from '../comic/safety/index.js';
import { HIDDEN_MESSAGE_TEXT, crisisLineIn } from '../comic/safety/contentPolicy.js';
import { turnReceipt, watchTurnCommits } from '../comic/receipts.js';
import { composeTurnReply } from '../comic/replies.js';
import { closingSteps } from '../comic/closingSteps.js';
import { sayLine, turnRating, turnVoiceOf } from '../comic/voice.js';
import { hasWaitingOutage, tryOutageWaits, waitingCards } from '../comic/outageWait.js';
import { answersLastOffer } from '../../../shared/comic/voiceDoc.js';
import { simpleOn, styleSamplesOn } from '../../../shared/comic/capabilities.js';
import { withLeadDrafted } from '../../../shared/comic/style/ops.js';
import {
  LONG_MESSAGE_CHARS,
  draftBaseRevOf,
  getStudioSession,
  DIRECTOR_DRAFT_LEASE_MS,
  listRenderTargets,
  peekStudioSession,
  scheduleVariantBackfill,
  type SteerNote,
  type SteerRefusal,
  type StopScope,
  type StudioSession
} from '../comic/session.js';
import { streamLiveWork } from '../comic/liveAttach.js';
import { createSupabaseDocStore, sanitizePublicDoc } from '../comic/store.js';
import { ANALYZE_SOURCE_MIN_CHARS, buildTurnToolset, createDirectorTurn } from '../comic/tools.js';
import { toolGroups } from '../comic/tools/index.js';
import { StudioError, type AssetStore, type DocStore, type StudioKeys } from '../comic/types.js';
import { refuseSetDoc } from '../comic/sets/guard.js';
import { withTableReadKey } from '../comic/tableRead/run.js';
// --- history (versions plan §3.3, §11; H0 seams). Only through the owner history route modules, never the history
//     engine modules directly: this file also holds the public reader router (§12). ---
import { historyActionOff, historyRoutesEnabled, rememberTurnTimeZone } from './comicHistory.js';
import { legacyVersionImport, notifyImported, parseFromVersionId } from './comicLegacyHistory.js';

// ── Limits ───────────────────────────────────────────────────────────────────

export const MAX_MESSAGE_CHARS = 60_000;
/** Legacy data-URL items per message (old tabs; images + text files). */
export const MAX_ATTACHMENTS = 6;
/** `{inboxPath}` items per message (new composer, uploaded via POST /refs). */
export const MAX_INBOX_ATTACHMENTS = REF_LIMITS.perMessageImages;
/** Images per message, whichever way they arrive. */
export const MAX_MESSAGE_IMAGES = REF_LIMITS.perMessageImages;
/** A 10 MB file is ~13.4M base64 characters plus its data: header. */
export const MAX_ATTACHMENT_DATA_URL_CHARS = Math.ceil((10 * 1024 * 1024 * 4) / 3) + 256;
const MAX_TEXT_FILE_CHARS = 200_000;
const MAX_URL_PATHS = 500;
const MAX_PATH_CHARS = 512;
const HEARTBEAT_MS = 15_000;
const PROJECT_ID = /^[A-Za-z0-9-]{1,64}$/;
/** Ids minted by newId() and every other doc id (pages, lines, cast). */
const DOC_ID = /^[A-Za-z0-9_-]{1,64}$/;
const TEXT_MIME = /^(text\/|application\/(json|x-fountain|rtf))/i;
const TEXT_EXT = /\.(txt|md|markdown|fountain|fdx|json|csv|rtf)$/i;
const COMIC_KINDS: readonly ComicKind[] = ['comic', 'manga', 'webtoon', 'strip', 'storybook'];
const FOCUS_SURFACES: ReadonlyArray<NonNullable<StudioFocus['surface']>> = ['board', 'page_editor', 'reader', 'timeline'];

/** Every action a client may send (single source: shared/comic/ops.ts). */
export const STREAM_ACTION_TYPES: ReadonlySet<string> = new Set([...SPEND_ACTION_TYPES, ...NON_SPEND_ACTION_TYPES]);
/**
 * One-tap actions whose refusal the closing `done` reports (`refused`): a pick on a card, adopting a picture (STY-4), a
 * quick fix on a panel (fix_panel: the balance check, a missing key, a page that can't be fixed), drawing pages (the same
 * checks: a change made for that drawing is put back) and the Table read's Approve and "Do these lines again" (TR-1: no
 * voice key, the kill switch, a story not settled, not enough credit), so the tap's own line (the sheet, the flags strip)
 * says why instead of waiting on a recording that never starts.
 */
const REFUSAL_REPORTED: ReadonlySet<string> = new Set(['library_use', 'pick_option', 'fix_panel', 'render_pages', 'table_read', 'table_read_redo']);

// ── User-facing copy ─────────────────────────────────────────────────────────

export const BUSY_MESSAGE = "I'm still working on your last message — wait for it to finish, or press stop.";
/**
 * POST /steer (agent-editor plan §3 A2). Every refusal keeps the note. With steering off (NOT_AVAILABLE) the client
 * stops the director and sends the note (D2); on the other refusals it queues the note in Up next. NOT_RUNNING also
 * answers while a message is being prepared or screened, or before the director's first model call, so its copy never
 * claims the director is idle.
 */
export const STEER_OFF_MESSAGE = "Adding a note while the director works isn't on — Send now stops the director and sends your note.";
export const STEER_NOT_RUNNING_MESSAGE = "The director can't take a note right now — yours goes as a new message as soon as it's free.";
export const STEER_FULL_MESSAGE = `The director already has ${STEER_LIMITS.inbox} notes in hand — yours stays in Up next and goes when it finishes.`;
export const STEER_LONG_MESSAGE = "That note is long, so it goes as its own message once the director finishes (long scripts are saved as the source).";
export const STEER_BLOCKED_MESSAGE = "That note doesn't fit DreamStream's content rules, so it wasn't added. Try different wording — bold action and spooky moments are fine.";
/**
 * The longest note steering takes mid-turn: the pasted-script threshold (LONG_MESSAGE_CHARS, one number in session.ts),
 * so a note sent again as a message is never taken for a pasted script. Longer text goes as a message (saved as the source).
 */
export const MAX_STEER_CHARS = LONG_MESSAGE_CHARS;
export { HIDDEN_MESSAGE_TEXT };
export const RESTRICTED_SPEND_MESSAGE =
  'Your account is limited right now, so new drawing and translation are paused. You can still read and edit your comic for free.';
const RESTRICTED_UPLOAD_MESSAGE = 'Your account is limited right now, so image uploads are paused. You can still read and edit your comic for free.';
const RESTRICTED_PUBLISH_MESSAGE = 'Your account is limited right now, so publishing is paused. You can still read and edit your comic.';
const PUBLIC_NOT_FOUND = { error: { message: "This comic isn't available.", code: 'NOT_FOUND' } } as const;

export const cooldownMessage = (until: number, now = Date.now()): string => {
  const minutes = Math.max(1, Math.ceil((until - now) / 60_000));
  return `Let's take a short break — you can pick the story back up in ${minutes} min. Reading and editing your pages still work.`;
};

// ── Stop, scoped to what it says it stops ────────────────────────────────────

/**
 * Which abort controllers a Stop reaches, per session. A queued render (and a translation run)
 * captures the session's abort controller when its run starts, so every message request swaps in
 * a fresh controller for its turn: work an EARLIER request queued keeps the earlier controller.
 * - While a director turn is in flight (from its request's start, upload included, to the end of
 *   the turn), Stop is "Stop the director": it stops that turn and whatever the turn queued, and
 *   leaves the drawing an earlier request started alone (the composer unlocks once a reply lands,
 *   so a turn and an earlier turn's renders overlap).
 * - With no turn in flight, Stop is "Stop drawing": every queued render of the session stops
 *   (images already drawing finish and are kept).
 */
// The scope lives on the session (StopScope in comic/session.ts), so deleting an account reaches every controller a
// Stop could (stopStudioWorkFor).
const stopScopeOf = (session: StudioSession): StopScope => session.stopScope;

/**
 * Register one stream request with its session's Stop scope; a message that will run (`turn`) gets
 * its own controller. `endTurn` when the director turn is over (its renders stay reachable by
 * "Stop drawing"), `close` when the request ends; both are idempotent.
 */
function openStopScope(session: StudioSession, turn: boolean): { endTurn(): void; close(): void } {
  const scope = stopScopeOf(session);
  scope.open += 1;
  let mine: AbortController | null = null;
  if (turn) {
    const prior = session.abort;
    if (!prior.signal.aborted) scope.earlier.add(prior);
    mine = session.resetAbort();
    scope.turns.add(mine);
  }
  let closed = false;
  const endTurn = () => {
    if (mine) scope.turns.delete(mine);
    mine = null;
  };
  return {
    endTurn,
    close() {
      endTurn();
      if (closed) return;
      closed = true;
      scope.open = Math.max(0, scope.open - 1);
      if (!scope.open) scope.earlier.clear();
    }
  };
}

/** POST /projects/:id/cancel (and a `cancel` action): stop the director turn in flight, or else all drawing. */
function stopSessionWork(session: StudioSession): 'turn' | 'drawing' {
  const scope = stopScopeOf(session);
  if (scope.turns.size) {
    for (const c of scope.turns) c.abort();
    return 'turn';
  }
  for (const c of scope.earlier) c.abort();
  scope.earlier.clear();
  session.abort.abort();
  return 'drawing';
}

/**
 * The usage notices (30/70/90% of an allowance) this request's spends raised, drained and committed as one assistant
 * message carrying `runAt` (Msg.runAt: when the work was asked for, so it never moves the chat past a question asked
 * since). Never an empty bubble (G7): no text, no message.
 */
function commitAllowanceNotices(req: Request, session: StudioSession, runAt: number): void {
  const notices = consumeAllowanceNotices(req);
  if (!notices.length) return;
  const text = notices.map((n) => String(n.message || '').trim()).filter(Boolean).join(' ');
  if (text) session.commit([{ op: 'message', msg: { id: newId('msg'), role: 'assistant', text, at: Date.now(), runAt } }]);
}

// ── Dependencies ─────────────────────────────────────────────────────────────

/** The safety seams the routes call (P1-SAFETY). Injectable for tests. */
export interface RouteSafetyDeps {
  cooldownFor: typeof cooldownFor;
  screenTurnInput: typeof screenTurnInput;
  respondBlocked: typeof respondBlocked;
}

export interface ComicRouterDeps {
  /** dr-chatlink: the creator-preferences store (tests pass fakes); default: user_memories. */
  creatorPrefs?: CreatorPrefDeps;
  store?: DocStore;
  assets?: AssetStore;
  /** Per-request overrides for the context (keys, llm, images, billing). */
  contextDeps?: (req: Request) => StudioContextDeps;
  qualityAccess?: typeof checkQualityAccess;
  /** Caps lookups (plan, admin, account ceiling); tests inject fakes so nothing hits the network. */
  capsDeps?: StudioCapsDeps;
  /** Moderation gate on writes (default: the safety seam's requireActiveUser()). */
  requireActive?: RequestHandler;
  safety?: Partial<RouteSafetyDeps>;
  /** Free intent router (default: intents.routeIntent; no model call). */
  routeIntent?: typeof routeIntent;
  draftExecutor?: typeof runDirectorDraft;
  heartbeatMs?: number;
  /**
   * The user's usage snapshot for caps.usage (percentages only — never dollars). Default: the cached
   * usage status (platformAllowance), skipped when tests inject capsDeps; undefined = unknown.
   */
  usageFor?: (userId: string, caps: StudioCaps) => Promise<StudioUsage | undefined>;
  /** Phase-2 structural free edits without a model call (COMIC_FAST_INTENTS). Default: env flag, off. */
  fastIntents?: boolean;
  /** Session-load size-variant backfill (default on; tests switch it off). */
  backfillVariants?: boolean;
}

/** COMIC_FAST_INTENTS=true: "swap pages 2 and 3", "make the shouts red"… run their one free tool directly. */
const FAST_INTENTS_ENV = /^(1|true|on|yes)$/i.test(String(process.env.COMIC_FAST_INTENTS || ''));

/** caps.usage from the cached usage status (P1-LIMITS): governed share facts only, no dollars. */
const defaultUsageFor = async (userId: string, caps: StudioCaps): Promise<StudioUsage | undefined> => {
  if (!userId || caps.admin || caps.byok) return undefined;
  const status = await getAllowanceStatus(userId, { isAdmin: caps.admin });
  // Positively ungoverned (metering off, exempt row): prices in dollars, like the client's costDisplay.
  if (status.governed === false) return { governed: false, pctLeft: 100, exhausted: false, pctPerStandardPage: null };
  // The status couldn't be read: unknown (a governed user still never sees dollars).
  if (!status.enabled) return undefined;
  const pctPerStandardPage = status.governed && status.capUsd > 0 ? Math.round((standardPageProviderUsd() / status.capUsd) * 100 * 100) / 100 : null;
  return sanitizeStudioUsage({ governed: status.governed, pctLeft: status.pctLeft, exhausted: status.exhausted, pctPerStandardPage });
};

const lazy = <T>(make: () => T) => {
  let value: T | undefined;
  return () => (value ??= make());
};

const httpError = (res: Response, err: unknown, next: NextFunction) => {
  if (err instanceof StudioError) {
    res.status(err.status || 500).json({ error: { message: err.userMessage, code: err.code } });
    return;
  }
  next(err);
};

const handle =
  (fn: (req: Request, res: Response) => Promise<unknown>, onRefusal?: (req: Request, err: StudioError) => void) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch((err) => {
      if (onRefusal && err instanceof StudioError) {
        try {
          onRefusal(req, err);
        } catch {
          /* logging never changes the answer */
        }
      }
      httpError(res, err, next);
    });
  };

const requireUser = (req: Request): string => {
  const id = req.user?.id;
  if (!id) throw new StudioError('FORBIDDEN', 'Sign in to use the comic studio.', { status: 401 });
  return id;
};

const projectIdParam = (req: Request): string => {
  const id = String(req.params.id || '');
  if (!PROJECT_ID.test(id)) throw new StudioError('NOT_FOUND', "This comic doesn't exist or you don't have access to it.", { status: 404 });
  return id;
};

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** A project id safe to put in a log line (never echo arbitrary input). */
const loggableId = (raw: unknown): string => {
  const id = String(raw ?? '');
  return PROJECT_ID.test(id) ? id : 'invalid';
};

/**
 * Moderation state set by requireActiveUser() (P1-SAFETY): suspended accounts never get
 * here (403); `restricted` may read and edit but not spend, upload or publish.
 */
export const moderationOf = (res: Response): 'active' | 'restricted' =>
  (res.locals as Record<string, unknown>)?.moderationStatus === 'restricted' ? 'restricted' : 'active';

type RefusalStage = 'pre_stream' | 'stream';
interface RefusalLog {
  code: string;
  status?: number;
  kind?: 'message' | 'action';
  action?: string;
  [key: string]: unknown;
}

/** One structured line per refused request (ids and codes only). */
const logRefusal = (req: Request, stage: RefusalStage, fields: RefusalLog) => {
  logger.info('comic_stream_refused', {
    requestId: req.requestId,
    projectId: loggableId(req.params?.id),
    userId: req.user?.id || null,
    stage,
    ...fields
  });
};

/**
 * One structured line per refused non-stream studio request (create, open, sign, cancel):
 * the route PATTERN (never the raw URL), ids and codes only.
 */
const logRequestRefused = (req: Request, fields: { code: string; status?: number; [key: string]: unknown }) => {
  logger.info('comic_request_refused', {
    requestId: req.requestId,
    method: req.method,
    route: typeof req.route?.path === 'string' ? req.route.path : undefined,
    projectId: req.params?.id === undefined ? undefined : loggableId(req.params.id),
    userId: req.user?.id || null,
    ...fields
  });
};

/** kind/action of a raw body for logging (only validated, known names). */
const bodyShape = (body: unknown): Pick<RefusalLog, 'kind' | 'action'> => {
  if (!isObject(body)) return {};
  if (body.kind === 'message') return { kind: 'message' };
  if (body.kind === 'action') {
    const type = isObject(body.action) ? body.action.type : undefined;
    return { kind: 'action', ...(typeof type === 'string' && STREAM_ACTION_TYPES.has(type) && !historyActionOff(type) ? { action: type } : {}) };
  }
  return {};
};

// ── Asset visibility for the owner ───────────────────────────────────────────

/** What the reader shows: current page and cover art (+ variants). Never history/refs/sheets. */
const readerAssetPaths = (doc: ComicDoc): string[] => {
  const out = new Set<string>();
  const add = (render?: RenderState) => {
    const a = render?.asset;
    if (!a?.path) return;
    out.add(a.path);
    a.variants?.forEach((v) => v?.path && out.add(v.path));
  };
  doc.pages.forEach((p) => {
    add(p.render);
    // Ship 2: what a page's frames and PRINTED overlays show (another take, an image); guide-only overlays stay out.
    for (const path of pageSourcePaths(p, { printOnly: true })) out.add(path);
  });
  add(doc.cover?.render);
  return [...out];
};

// ── Stream request validation ────────────────────────────────────────────────

type LegacyAttachment = { name: string; mimeType: string; dataUrl: string };
type InboxAttachment = { inboxPath: string };
type MessageRequest = Extract<StreamRequest, { kind: 'message' }>;

const isInboxItem = (a: LegacyAttachment | InboxAttachment): a is InboxAttachment => 'inboxPath' in a;

const mimeOfDataUrl = (dataUrl: string) => (/^data:([^;,]+)/i.exec(dataUrl)?.[1] || '').toLowerCase();

/** Focus is a hint: keep the valid parts, drop the rest (never fails a message). */
export function parseFocus(raw: unknown): StudioFocus | undefined {
  if (!isObject(raw)) return undefined;
  const out: StudioFocus = {};
  if (typeof raw.pageId === 'string' && DOC_ID.test(raw.pageId)) out.pageId = raw.pageId;
  if (Array.isArray(raw.lineIds)) {
    const ids = [...new Set(raw.lineIds.filter((id): id is string => typeof id === 'string' && DOC_ID.test(id)))].slice(0, DOC_LIMITS.lineIdsPerOp);
    if (ids.length) out.lineIds = ids;
  }
  if (typeof raw.panelN === 'number' && Number.isInteger(raw.panelN) && raw.panelN >= 1 && raw.panelN <= DOC_LIMITS.panelsPerPage) out.panelN = raw.panelN;
  if (typeof raw.surface === 'string' && (FOCUS_SURFACES as readonly string[]).includes(raw.surface)) out.surface = raw.surface as StudioFocus['surface'];
  // Ship 2: the editor's selected panels and overlays on focus.pageId (ids only; without a page they mean nothing).
  if (out.pageId && Array.isArray(raw.panelIds)) {
    const ids = [...new Set(raw.panelIds.filter((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id)))].slice(0, DOC_LIMITS.panelsPerPage);
    if (ids.length) out.panelIds = ids;
  }
  if (out.pageId && Array.isArray(raw.layerIds)) {
    const ids = [...new Set(raw.layerIds.filter((id): id is string => typeof id === 'string' && LAYER_ID_RE.test(id)))].slice(0, EDITOR_LIMITS.layersPerPage);
    if (ids.length) out.layerIds = ids;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * POST /steer body → SteerRequest (agent-editor plan §3 A2): trimmed text, 1 to MAX_STEER_CHARS characters (a longer
 * note answers LIMIT: it goes as its own message, where a pasted script is saved as the source), and the same focus
 * rules as a message. Throws a 400 for anything else.
 */
export function parseSteerRequest(body: unknown): SteerRequest {
  const bad = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });
  if (!isObject(body)) throw bad('Type a note to add.');
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw bad('Type a note to add.');
  if (text.length > MAX_STEER_CHARS) throw new StudioError('LIMIT', STEER_LONG_MESSAGE, { status: 409 });
  const focus = parseFocus(body.focus);
  return { text, ...(focus ? { focus } : {}) };
}

/** The 409 body for a steer the inbox can't take: no director turn is reading it (NOT_RUNNING) or it is full (BUSY). */
export const steerRefusalBody = (why: SteerRefusal) => ({
  error: { message: why === 'NOT_RUNNING' ? STEER_NOT_RUNNING_MESSAGE : STEER_FULL_MESSAGE, code: why }
});

/** One quick-assign target (null = leave it to the director). Throws on a malformed entry. */
const parseTarget = (raw: unknown, bad: (m: string) => StudioError): AttachmentTarget => {
  if (raw === null || raw === undefined) return null;
  const fail = () => bad('A photo assignment could not be read — pick who it is again.');
  if (!isObject(raw)) throw fail();
  switch (raw.kind) {
    case 'character':
    case 'place':
      if (typeof raw.id !== 'string' || !DOC_ID.test(raw.id)) throw fail();
      return { kind: raw.kind, id: raw.id };
    case 'style':
      return { kind: 'style' };
    case 'inbox':
      return null;
    case 'new_character': {
      const name = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, REF_LIMITS.nameChars) : '';
      if (!name) throw fail();
      const castKind = typeof raw.castKind === 'string' && (CAST_KINDS as readonly string[]).includes(raw.castKind) ? (raw.castKind as CastKind) : undefined;
      return { kind: 'new_character', name, ...(castKind ? { castKind } : {}) };
    }
    default:
      throw fail();
  }
};

/** Choice ids one option-card answer may name (cards carry a handful of choices). */
const MAX_ANSWER_CHOICES = 24;

/**
 * The option card a message answers (`card` on a message request; additive — OptionsCard names
 * the card and its picked choice ids, or `custom` for a typed answer). A hint like focus: the
 * valid parts are kept and anything malformed is dropped, never failing the message; the card
 * and its choices are checked against the doc when the answer is recorded (recordOptionAnswer).
 */
export function parseOptionAnswer(raw: unknown): OptionAnswerRef | undefined {
  if (!isObject(raw) || typeof raw.id !== 'string' || !DOC_ID.test(raw.id)) return undefined;
  const choiceIds = Array.isArray(raw.choiceIds)
    ? [...new Set(raw.choiceIds.filter((c): c is string => typeof c === 'string' && DOC_ID.test(c)))].slice(0, MAX_ANSWER_CHOICES)
    : [];
  const custom = typeof raw.custom === 'string' ? raw.custom.replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE_CHARS) : '';
  if (!choiceIds.length && !custom) return undefined;
  // `reopened`: the person opened a question again that the chat had moved past (shared/comic/questions.ts).
  return { id: raw.id, ...(choiceIds.length ? { choiceIds } : {}), ...(custom ? { custom } : {}), ...(raw.reopened === true ? { reopened: true as const } : {}) };
}

function draftIdea(value: unknown): string {
  const idea = typeof value === 'string' ? value.trim() : '';
  if (!idea || idea.length > DIRECTOR_DRAFT_IDEA_LIMIT || idea.includes('\u0000')) {
    throw new StudioError('BAD_REQUEST', 'Enter an idea or a script of up to 200,000 characters.', { status: 400 });
  }
  return idea;
}

/** A hands-on comic (the creator chose Switch to hands-on) takes a draft only when the creator confirms the switch. */
export const HANDS_ON_DRAFT_MESSAGE = 'This comic is hands-on. Open Drafting mode and choose Draft page plan to hand it back to the Director.';

/**
 * Why a Director draft cannot start on this comic now, in plain words, or null when it can. One rule for the claim
 * (ensureDraftCanStart) and the chat's offer (offerDirectorDraft, which answers with these words and no offer); the
 * draft_offer card reads the same states on the client (DraftOfferCard draftOfferBlock).
 */
export function draftStartBlock(doc: ComicDoc): string | null {
  const status = doc.directorDraft?.status;
  if (status === 'planning') return 'The Director is already drafting this comic. The plan appears here when it’s ready.';
  if (doc.gate?.status === 'open') return 'Your drawing estimate is open. Approve or decline it before starting a new draft.';
  if (doc.pages.length) return 'This comic has a page plan. Review it on the board, or ask me for a specific change.';
  // Every page deleted after a plan: a whole new draft would overwrite that plan's choices, so it is not offered.
  if (status === 'review') return 'The saved draft no longer has pages. Open Drafting mode and choose Switch to hands-on to start again.';
  if (doc.planStatus !== 'none') return 'This comic’s page plan has no pages left. Add a page on the board, or ask me to plan the pages again.';
  if (listRenderTargets(doc).some(({ render }) => render.status === 'queued' || render.status === 'rendering')) {
    return 'Something is still drawing. Ask again once it finishes.';
  }
  // Handmade Books: a draft of a book arranges its confirmed words (runDirectorDraft: the verbatim storyboard). Until they
  // are confirmed and unchanged since, a draft would write a new story over the child's words, so none is offered or
  // claimed (the storyboard's own rule, planBlock.ts storyboardBlock, decides: the offer card and "Needs you" read it too).
  if (doc.handmade && storyboardBlock(doc.handmade)) return HANDMADE_DRAFT_WAIT;
  return null;
}

function ensureDraftCanStart(doc: ComicDoc, expectedRev: number, confirmSwitch = false): void {
  if (doc.rev !== expectedRev) throw new StudioError('CONFLICT', 'This comic changed. Reopen it before starting a draft.', { status: 409 });
  if (doc.directorDraft?.status === 'hands_on' && !confirmSwitch) throw new StudioError('CONFLICT', HANDS_ON_DRAFT_MESSAGE, { status: 409 });
  const blocked = draftStartBlock(doc);
  if (blocked) throw new StudioError('CONFLICT', blocked, { status: 409 });
}

/**
 * What planning a Director draft of `idea` is quoted at, for the book it will plan (a stated length or a look line can
 * change the page count), at the live text rates; and whether the comic's budget cap refuses it. The cap check is the
 * one planPages makes before a draft's writer (spend so far, held spend, and the quote twice over: one pass and its one
 * repair), made free and early: the chat never offers a draft the cap refuses, and a tap on an older offer is refused
 * before the claim, so its card stays unanswered and no draft reads paused.
 */
async function draftPlanQuote(ctx: OrchestratorContext, session: StudioSession, idea: string) {
  // Handmade Books: the draft is the book's verbatim storyboard (its own length, its own words), so it is quoted and
  // capped exactly as the storyboard is (handmade/planRun.ts planGuarded: the quote against the budget), never as a writer
  // plan of the idea.
  if (session.doc.handmade) {
    const quote = quoteHandmadePlan(session.doc, { byok: resolveTextRoute('writer', ctx.keys)?.key.byok ?? spendIsByok(ctx.keys) });
    const cap = budgetOf(session.doc.settings);
    const overBudget = cap !== undefined && round4(session.doc.spend.totalUsd + pendingUsdOf(session) + quote.estimate.usd) > cap + 1e-9;
    const cost = costFormatterFor(ctx);
    return { pages: quote.pages, overBudget, cost, price: `${cost.approx(quote.estimate.usd)} for ${quote.pages === 1 ? '1 page' : `${quote.pages} pages`}`, handmade: true as const, estimate: quote.estimate };
  }
  // A kids book quotes its own length (KID-3): the same shape the draft will take.
  const pages = draftPageCount(session.doc, idea, ctx.caps?.maxPages ?? DOC_LIMITS.pages, draftShapeOf(ctx, session.doc, idea));
  const byok = spendIsByok(ctx.keys);
  const prices = { text: await textRatesWithin(ctx) };
  const doc = { ...session.doc, format: { ...session.doc.format, pageCount: pages } };
  const cap = budgetOf(doc.settings);
  // The same bound the draft's claim checks (runAction's plan_pages): the pass, its repair round and the targeted
  // page-count repair. An offer the claim would refuse for budget is never made.
  // Drawings that lead are studied first (style-from-drawings.md § What I learned): the read's own price joins the quote.
  const read = draftStyleRead(ctx, session.doc);
  const readUsd = read?.usd ?? 0;
  const overBudget = cap !== undefined && doc.spend.totalUsd + pendingUsdOf(session) + readUsd + PLAN_WRITER_PASSES * planPagesUsd(doc, byok, prices) > cap + 1e-9;
  const cost = costFormatterFor(ctx);
  const readText = read ? `, plus ${cost.approx(readUsd)} to study your drawings first` : '';
  return { pages, overBudget, cost, price: `${planPagesQuoteText(doc, cost, byok, prices)}${readText}`, handmade: false as const };
}

/** The plain words for a draft the comic's budget cap refuses (the price in this person's terms). A handmade book's length
 *  comes from its words, so it is never asked for fewer pages. */
const draftOverBudgetText = (price: string, handmade = false): string =>
  handmade
    ? `The storyboard can use ${price}, more than this comic’s budget has left. Raise the budget in Settings to make it. Nothing was spent.`
    : `Planning this draft can use ${price}, more than this comic’s budget has left. Raise the budget in Settings, or ask for fewer pages, to draft it. Nothing was spent.`;

/** Validate the body of POST /stream. Throws BAD_REQUEST with a user-safe message. */
export function parseStreamRequest(body: unknown): StreamRequest {
  const bad = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });
  if (!isObject(body)) throw bad('Send a message or an action.');
  if (body.kind === 'message') {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (text.length > MAX_MESSAGE_CHARS) throw bad(`That message is too long (max ${MAX_MESSAGE_CHARS.toLocaleString('en-US')} characters). Attach long scripts as a .txt file.`);
    const raw = body.attachments === undefined || body.attachments === null ? [] : body.attachments;
    if (!Array.isArray(raw)) throw bad('Attachments must be a list.');
    if (raw.length > MAX_ATTACHMENTS + MAX_INBOX_ATTACHMENTS) throw bad(`Send up to ${MAX_MESSAGE_IMAGES} images per message.`);
    const attachments: (LegacyAttachment | InboxAttachment)[] = [];
    const inboxSeen = new Set<string>();
    let textFiles = 0;
    let inlineChars = 0;
    let images = 0;
    for (const a of raw) {
      if (isObject(a) && typeof a.inboxPath === 'string') {
        const path = a.inboxPath.trim();
        if (!path || path.length > MAX_PATH_CHARS || /[\u0000-\u001f]/.test(path)) throw bad('An attachment could not be read.');
        if (inboxSeen.has(path)) continue;
        inboxSeen.add(path);
        images += 1;
        attachments.push({ inboxPath: path });
        continue;
      }
      if (!isObject(a) || typeof a.dataUrl !== 'string' || !a.dataUrl.startsWith('data:')) throw bad('An attachment could not be read.');
      if (a.dataUrl.length > MAX_ATTACHMENT_DATA_URL_CHARS) throw bad('Each attachment must be 10 MB or smaller.');
      inlineChars += a.dataUrl.length;
      if (inlineChars > 9_000_000) throw bad('The attachments exceed the inline message size. Upload the photos to the comic first.');
      const mimeType = (typeof a.mimeType === 'string' ? a.mimeType : '').slice(0, 120).toLowerCase();
      if ((mimeType || mimeOfDataUrl(a.dataUrl)).startsWith('image/')) images += 1;
      else textFiles += 1;
      attachments.push({ name: (typeof a.name === 'string' ? a.name : 'attachment').slice(0, 200), mimeType, dataUrl: a.dataUrl });
    }
    if (textFiles > MAX_ATTACHMENTS) throw bad(`Attach at most ${MAX_ATTACHMENTS} files per message.`);
    if (inboxSeen.size > MAX_INBOX_ATTACHMENTS || images > MAX_MESSAGE_IMAGES) throw bad(`Send up to ${MAX_MESSAGE_IMAGES} images per message.`);
    let attachmentTargets: AttachmentTarget[] | undefined;
    if (body.attachmentTargets !== undefined && body.attachmentTargets !== null) {
      if (!Array.isArray(body.attachmentTargets) || body.attachmentTargets.length > MAX_MESSAGE_IMAGES) throw bad('A photo assignment could not be read — pick who it is again.');
      attachmentTargets = body.attachmentTargets.map((t) => parseTarget(t, bad));
      if (!attachmentTargets.some(Boolean)) attachmentTargets = undefined;
    }
    const focus = parseFocus(body.focus);
    if (!text && !attachments.length) throw bad('Type a message or attach something.');
    // The sender's time zone (history's "this morning"): a hint — kept when Intl knows it, else dropped, never a 400.
    const tz = normalizeTimeZone(body.tz);
    // How the person sees the studio (simple-creation.md § Hint): kept when well formed, else dropped, never a 400.
    const hint = normalizeStudioHint(body.hint);
    return {
      kind: 'message',
      text,
      ...(attachments.length ? { attachments } : {}),
      ...(attachmentTargets ? { attachmentTargets } : {}),
      ...(focus ? { focus } : {}),
      ...(tz ? { tz } : {}),
      ...(hint ? { hint } : {}),
      // Try again on a reply that stopped part-way (RES-1): honoured only when the comic's last turn failed on these
      // same words (resumableTurn); anything else is an ordinary message.
      ...(body.resume === true ? { resume: true as const } : {})
    };
  }
  if (body.kind === 'action') {
    const action = body.action;
    if (!isObject(action) || typeof action.type !== 'string') throw bad('Unknown action.');
    // History actions exist only while Comic History is on; off, they are as unknown as before it shipped.
    if (!STREAM_ACTION_TYPES.has(action.type) || historyActionOff(action.type)) throw bad(`Unknown action "${action.type.slice(0, 40)}".`);
    if (action.type === 'start_director_draft') {
      if (typeof action.expectedRev !== 'number' || !Number.isSafeInteger(action.expectedRev) || action.expectedRev < 0) {
        throw bad('Reopen this comic before starting a director draft.');
      }
      const offerId = typeof action.offerId === 'string' && DOC_ID.test(action.offerId) ? action.offerId : undefined;
      return { kind: 'action', action: { type: action.type, idea: draftIdea(action.idea), expectedRev: action.expectedRev,
        ...(offerId ? { offerId } : {}), ...(action.confirmSwitch === true ? { confirmSwitch: true as const } : {}) } };
    }
    const tz = normalizeTimeZone(body.tz);
    // A re-sent action's confirm moment: a hint, kept when valid, else dropped (never a 400).
    const confirmedAgoMs = confirmedAgoOf(body.confirmedAgoMs);
    const hint = normalizeStudioHint(body.hint);
    return { kind: 'action', action: action as unknown as StudioAction, ...(tz ? { tz } : {}), ...(confirmedAgoMs ? { confirmedAgoMs } : {}), ...(hint ? { hint } : {}) };
  }
  throw bad('Send a message or an action.');
}

const decodeTextDataUrl = (dataUrl: string): string => {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new StudioError('BAD_REQUEST', 'A text attachment could not be read.', { status: 400 });
  const header = dataUrl.slice(5, comma);
  const payload = dataUrl.slice(comma + 1);
  let text: string;
  try {
    text = /;base64$/i.test(header) ? Buffer.from(payload, 'base64').toString('utf8') : decodeURIComponent(payload);
  } catch {
    throw new StudioError('BAD_REQUEST', 'A text attachment could not be read.', { status: 400 });
  }
  return text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').slice(0, MAX_TEXT_FILE_CHARS);
};

/** A legacy image data URL → bytes + mime (base64 only; images are never URL-encoded). */
const decodeImageDataUrl = (dataUrl: string, declared: string): { buffer: Buffer; mime: string } => {
  const m = /^data:([^;,]+)((?:;[^;,]*)*);base64,/i.exec(dataUrl);
  if (!m) throw new StudioError('BAD_REQUEST', 'An image attachment could not be read — attach it again.', { status: 400 });
  const buffer = Buffer.from(dataUrl.slice(m[0].length), 'base64');
  if (!buffer.byteLength) throw new StudioError('BAD_REQUEST', 'An image attachment could not be read — attach it again.', { status: 400 });
  return { buffer, mime: (m[1] || declared).toLowerCase() };
};

/** Does this message carry image bytes (legacy data URLs) that would be stored now? */
const hasLegacyImageUpload = (req: MessageRequest): boolean =>
  (req.attachments || []).some((a) => !isInboxItem(a) && (a.mimeType || mimeOfDataUrl(a.dataUrl)).startsWith('image/'));

interface PreparedMessage {
  text: string;
  /** Image attachments in the order the user sent them (inbox items + stored legacy images). */
  attachments: RefAsset[];
  /** Ops to commit with the turn (a long text/script becomes the source script). */
  ops: DocOp[];
  /** Inbox items consumed by this message: path → ref_remove op. */
  inboxOps: Map<string, DocOp>;
  /** Quick-assign targets aligned with `attachments` (applied after the safety screen). */
  targets?: AttachmentTarget[];
  focus?: StudioFocus;
  /** The long text saved as the source script, for the safety screen. */
  sourceText?: string;
  /** The option card this message answers, when the client names it (parseOptionAnswer). */
  answer?: OptionAnswerRef;
  /** Try again on a reply that stopped part-way (RES-1): the Director continues that turn when it matches. */
  resume?: true;
}

/**
 * Images: `{inboxPath}` items are taken from this project's inbox (a path that is not
 * there is a 400 — clients can never smuggle other paths); legacy data URLs are encoded
 * and stored in the PRIVATE ref lane (saveRef). Plain-text files are inlined when short or
 * saved as the source script when long. Everything that can fail validation is checked
 * before the first byte is stored, so a bad request persists nothing.
 */
async function prepareMessage(req: MessageRequest, ctx: OrchestratorContext): Promise<PreparedMessage> {
  let text = req.text;
  const ops: DocOp[] = [];
  const notes: string[] = [];
  let sourceText: string | undefined;
  // A pasted script lives in source.script, not in the conversation: the doc keeps up to
  // 160 messages, and storing 60k-char pastes in each would bloat every save and session.
  // LONG_MESSAGE_CHARS (session.ts) is also the steer note cap: a resent note is never a pasted script.
  if (text.length > LONG_MESSAGE_CHARS) {
    const words = (text.match(/\S+/g) || []).length;
    ops.push({ op: 'source', patch: { script: text, updatedAt: Date.now() } });
    sourceText = text;
    text = `${text.slice(0, 400).trimEnd()}…\n\n[Pasted ${words.toLocaleString('en-US')} words — saved as the source script. Call save_source (no text) to read it.]`;
  }
  const items = req.attachments || [];

  // 1. Validate everything (no storage yet).
  const inboxPaths = items.filter(isInboxItem).map((a) => a.inboxPath);
  const taken = inboxPaths.length ? await takeInbox(ctx, inboxPaths) : { attachments: [] as RefAsset[], ops: [] as DocOp[] };
  const fromInbox = new Map(taken.attachments.map((r) => [r.path, r]));
  const inboxOps = new Map<string, DocOp>();
  for (const op of taken.ops) if (op.op === 'ref_remove') inboxOps.set(op.path, op);
  type Planned = { kind: 'inbox'; ref: RefAsset } | { kind: 'image'; buffer: Buffer; mime: string } | { kind: 'text'; name: string; content: string };
  const planned: Planned[] = [];
  for (const a of items) {
    if (isInboxItem(a)) {
      const ref = fromInbox.get(a.inboxPath);
      if (ref) planned.push({ kind: 'inbox', ref });
      continue;
    }
    const mime = a.mimeType || mimeOfDataUrl(a.dataUrl);
    if (mime.startsWith('image/')) {
      planned.push({ kind: 'image', ...decodeImageDataUrl(a.dataUrl, mime) });
      continue;
    }
    if (TEXT_MIME.test(mime) || TEXT_EXT.test(a.name)) {
      planned.push({ kind: 'text', name: a.name, content: decodeTextDataUrl(a.dataUrl).trim() });
      continue;
    }
    throw new StudioError('BAD_REQUEST', `“${a.name}” isn't supported — attach images or plain-text files (.txt, .md).`, { status: 400 });
  }
  const encoded = await Promise.all(
    planned.map((p) => (p.kind === 'image' ? ctx.assets.encodeUploadBuffer(p.buffer, p.mime) : Promise.resolve(null)))
  );

  // 2. Store legacy images privately and assemble the attachments in the user's order.
  const attachments: RefAsset[] = [];
  for (let i = 0; i < planned.length; i += 1) {
    const p = planned[i];
    if (p.kind === 'inbox') attachments.push(p.ref);
    else if (p.kind === 'image') {
      const ref = await ctx.assets.saveRef({ userId: ctx.userId, projectId: ctx.projectId, encoded: encoded[i]! });
      // Free: the dHash (near-duplicate detection) and the quality flags (blur/dark) that ref ranking reads.
      const measured = await ctx.assets.measureRef(encoded[i]!.buffer).catch((err) => {
        logger.warn('comic_legacy_ref_measure_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
        return null;
      });
      attachments.push(measured ? { ...ref, ...(measured.dhash ? { dhash: measured.dhash } : {}), ...(measured.quality ? { quality: measured.quality } : {}) } : ref);
    }
    else if (p.content) {
      if (p.content.length >= ANALYZE_SOURCE_MIN_CHARS) {
        const words = (p.content.match(/\S+/g) || []).length;
        ops.push({ op: 'source', patch: { script: p.content, updatedAt: Date.now() } });
        sourceText = p.content;
        notes.push(`[Attached “${p.name}” — ${words.toLocaleString('en-US')} words, saved as the source script. Call save_source (no text) to read it.]`);
      } else {
        notes.push(`[Attached “${p.name}”]\n${p.content}`);
      }
    }
  }
  if (notes.length) text = [text, ...notes].filter(Boolean).join('\n\n');
  return {
    text,
    attachments,
    ops,
    inboxOps,
    ...(req.attachmentTargets ? { targets: req.attachmentTargets } : {}),
    ...(req.focus ? { focus: req.focus } : {}),
    ...(sourceText ? { sourceText } : {}),
    ...(req.resume ? { resume: true as const } : {})
  };
}

/** Requests that spend or upload (refused during a safety cooldown). Reading and free edits stay allowed. */
export const isCostlyRequest = (request: StreamRequest): boolean => {
  if (request.kind === 'message') return true;
  const action = request.action;
  if (isSpendAction(action)) return true;
  if (action.type === 'approve_gate' || action.type === 'plan_pages' || action.type === 'start_director_draft') return true;
  // A plan of work's Approve and Resume start its paid steps (live-agent.md § Plan of work).
  if (action.type === 'approve_work_plan' || action.type === 'resume_work_plan') return true;
  return action.type === 'relayout_balloons' && !!action.useVision;
};

/** Why a restricted account may not run this request, or null when it may (read/edit). */
export const restrictedRefusal = (request: StreamRequest): string | null => {
  if (request.kind === 'message') return hasLegacyImageUpload(request) ? RESTRICTED_UPLOAD_MESSAGE : null;
  const action = request.action;
  if (isSpendAction(action) || action.type === 'approve_gate' || action.type === 'start_director_draft') return RESTRICTED_SPEND_MESSAGE;
  if (action.type === 'approve_work_plan' || action.type === 'resume_work_plan') return RESTRICTED_SPEND_MESSAGE;
  // The legacy paid re-check alias (it becomes a recheck_page spend) is a spend too.
  if (action.type === 'relayout_balloons' && action.useVision) return RESTRICTED_SPEND_MESSAGE;
  // regenerate_link re-publishes under a new slug (POST /publication/regenerate is refused too).
  if (action.type === 'publish' || action.type === 'update_publication' || action.type === 'regenerate_link') return RESTRICTED_PUBLISH_MESSAGE;
  return null;
};

/** The screen is fail-open for the owner's private turn (decisions-final #10); a crash is logged, never silent. */
const ALLOW: ScreenResult = { decision: 'allow', categories: [], strike: 0, blockedAttachmentPaths: [] };

// ── Free text inside actions (S15) ──────────────────────────────────────────

/** jobs.ts `clean`: whitespace collapsed, trimmed, bounded — exactly what the job hands its prompt. */
const flatText = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** jobs.ts bounds for user text in actions (edit instruction, plan instructions, style directions). */
const ACTION_TEXT_LIMITS = { instruction: 2000, instructions: 8000, directionName: 60, directionSpec: 1500 } as const;
/**
 * Style directions screened per request. jobs.ts draws the first MAX_STYLE_DIRECTIONS (6) valid ones; every valid
 * entry up to this (larger) bound is screened, so padding can never slip one past the screen. comic.routes.test.ts
 * fails if the job limit ever rises above this bound.
 */
const MAX_SCREENED_DIRECTIONS = 8;

/**
 * The user-authored free text an action would hand to a writer or image prompt — with the same bounds
 * and validity rules the job uses — or '' when it carries none. Style directions that repeat an option
 * the doc already holds (server-written text: the writer's, or an earlier screened request) are skipped,
 * so a retry is never screened (or struck) for our own words. Pure.
 */
export function actionInputText(doc: ComicDoc, action: StudioAction): string {
  if (!isObject(action)) return '';
  const a = action as Record<string, unknown>;
  if (action.type === 'start_director_draft') return action.idea;
  if (a.type === 'edit_page' || a.type === 'fix_panel') return flatText(a.instruction, ACTION_TEXT_LIMITS.instruction);
  if (a.type === 'plan_pages') return flatText(a.instructions, ACTION_TEXT_LIMITS.instructions);
  if (a.type === 'render_style_options') {
    const known = new Set(
      (doc?.style?.options || []).map((o) => `${flatText(o?.name, ACTION_TEXT_LIMITS.directionName)}\u0000${flatText(o?.spec, ACTION_TEXT_LIMITS.directionSpec)}`)
    );
    return (Array.isArray(a.directions) ? a.directions : [])
      .filter(isObject)
      .map((d) => ({ name: flatText(d.name, ACTION_TEXT_LIMITS.directionName), spec: flatText(d.spec, ACTION_TEXT_LIMITS.directionSpec) }))
      .filter((d) => d.name && d.spec)
      .slice(0, MAX_SCREENED_DIRECTIONS)
      .filter((d) => !known.has(`${d.name}\u0000${d.spec}`))
      .map((d) => `${d.name}: ${d.spec}`)
      .join('\n\n');
  }
  return '';
}

export const ACTION_BLOCKED_MESSAGE = "That change doesn't fit DreamStream's content rules — nothing was drawn or spent. Try different wording.";

// ── Legacy import ────────────────────────────────────────────────────────────

const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Owned storage paths from a legacy entity (its main image + references). */
const legacyRefs = (entity: Record<string, unknown>, userId: string, max = 3): AssetRef[] => {
  const paths = [entity.imageId, ...(Array.isArray(entity.referenceImageIds) ? entity.referenceImageIds : [])]
    .filter((p): p is string => typeof p === 'string' && !!p && isOwnedAssetPath(p, userId));
  return [...new Set(paths)].slice(0, max).map((path) => ({ path, source: 'upload' as const, at: Date.now() }));
};

/**
 * Map a classic (pre-v4) project's state onto doc ops: script, title, characters (look
 * from the structured details), locations, style prompt and aspect. Pure.
 */
export function legacyImportOps(
  legacy: { name: string; state: Record<string, unknown> },
  userId: string
): { ops: DocOp[]; summary: { title: string; words: number; cast: string[]; places: number; style: boolean } } {
  const state = legacy.state || {};
  const ops: DocOp[] = [];
  const title = str(legacy.name, 200) || str(state.title, 200) || 'Untitled comic';
  const brief: Record<string, unknown> = { title };
  const overview = str(state.overview, 4000);
  if (overview) brief[overview.length <= 300 ? 'logline' : 'premise'] = overview;
  ops.push({ op: 'brief', patch: brief });

  const script = typeof state.script === 'string' ? state.script.trim().slice(0, 200_000) : '';
  if (script) ops.push({ op: 'source', patch: { script, updatedAt: Date.now() } });

  const creativeDirection = str(state.creativeDirection, 2000);
  if (creativeDirection) ops.push({ op: 'note_add', text: `Original creative direction: ${creativeDirection}` });
  const continuity = str(state.continuitySummary, 2000);
  if (continuity) ops.push({ op: 'note_add', text: `Continuity from the classic edition: ${continuity}` });

  const cast: string[] = [];
  const characters = Array.isArray(state.characters) ? state.characters.filter(isObject) : [];
  characters.slice(0, 24).forEach((c, i) => {
    const name = str(c.name, 80);
    if (!name) return;
    const s = isObject(c.structured) ? c.structured : {};
    const description = str(c.description, 600);
    const traits = str(s.physicalTraits, 400);
    const summary = [description, traits && !description.toLowerCase().includes(traits.toLowerCase()) ? traits : ''].filter(Boolean).join('. ').slice(0, 600);
    const marks = [str(s.distinguishingFeatures, 300), str(s.mustKeep, 200)].filter(Boolean).join('; ');
    const tier: CastTier = c.castTier === 'lead' || c.castTier === 'support' || c.castTier === 'extra' ? c.castTier : i === 0 ? 'lead' : 'support';
    const look = {
      summary,
      ...(str(s.ageBand, 80) ? { age: str(s.ageBand, 80) } : {}),
      ...(str(s.genderPresentation, 80) ? { gender: str(s.genderPresentation, 80) } : {}),
      ...(str(s.outfit, 300) ? { outfit: str(s.outfit, 300) } : {}),
      ...(str(s.colorPalette, 200) ? { palette: str(s.colorPalette, 200) } : {}),
      ...(marks ? { marks } : {})
    };
    const personality = str(s.personality, 1000) || str(c.bio, 1000);
    ops.push({
      op: 'character',
      id: newId('c'),
      patch: {
        name,
        tier,
        look,
        refs: legacyRefs(c, userId),
        ...(str(s.role, 200) ? { role: str(s.role, 200) } : {}),
        ...(personality ? { personality } : {})
      }
    });
    cast.push(name.toUpperCase());
  });

  const locations = Array.isArray(state.locations) ? state.locations.filter(isObject) : [];
  let places = 0;
  for (const l of locations.slice(0, 16)) {
    const name = str(l.name, 80);
    if (!name) continue;
    const s = isObject(l.structured) ? l.structured : {};
    const look = [str(l.description, 800), str(s.landmarks, 200), str(s.lighting, 160), str(s.eraMood, 160), str(s.palette, 160)].filter(Boolean).join('. ').slice(0, 1500);
    ops.push({ op: 'place', id: newId('pl'), patch: { name, look, refs: legacyRefs(l, userId, 2) } });
    places += 1;
  }

  const stylePrompt = str(state.stylePrompt, 2000);
  const styleRefs = typeof state.styleImageId === 'string' && isOwnedAssetPath(state.styleImageId, userId)
    ? [{ path: state.styleImageId, source: 'upload' as const, at: Date.now() }]
    : [];
  if (stylePrompt || styleRefs.length) {
    ops.push({
      op: 'style',
      patch: {
        status: stylePrompt ? 'drafted' : 'empty',
        ...(stylePrompt ? { spec: stylePrompt, name: str(state.styleCategory, 80) || 'Imported style' } : {}),
        refs: styleRefs
      }
    });
  }
  const aspect = typeof state.styleAspectRatio === 'string' ? state.styleAspectRatio : '';
  const pageModel = resolveImageJob('page', 'standard').spec;
  const aspectIsSupported = (ASPECT_RATIOS as string[]).includes(aspect) && pageModel.aspects.includes(aspect as never);
  // Classic initializes approvedPageCount even before a creator confirms the plan. A page count explicitly
  // chosen in Layout takes precedence; otherwise only carry a confirmed count the new studio can honor.
  const plan = isObject(state.storyPlanning) ? state.storyPlanning : {};
  const pageCount = [state.pageCount, plan.approved === true ? plan.approvedPageCount : undefined]
    .find((value): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= DOC_LIMITS.pages);
  if (aspectIsSupported || pageCount !== undefined) {
    ops.push({ op: 'format', patch: { ...(aspectIsSupported ? { pageAspect: aspect as never } : {}), ...(pageCount !== undefined ? { pageCount } : {}) } });
  }
  return { ops, summary: { title, words: (script.match(/\S+/g) || []).length, cast, places, style: !!stylePrompt } };
}

/** Re-encodes at once (sharp work is also slot-limited inside the asset store). */
const IMPORT_REF_CONCURRENCY = 3;
/** Users with a classic import running in this process (one at a time each; see POST /projects). */
const importingUsers = new Set<string>();
/** Total time the import may spend re-encoding classic photos; anything not done by then is dropped. */
export const IMPORT_REF_BUDGET_MS = 20_000;
const IMPORTABLE_MIME = /^image\/(png|jpe?g|webp|gif|avif)$/i;

/**
 * Classic photos live in client-writable storage (the legacy <uid>/<file> lane, u/<uid>/tmp/…, or
 * another project's lane), so their bytes can be swapped, or be animated, after any check. Bring each
 * one over through the server upload pipeline instead — magic bytes, pixel limits, first frame only,
 * EXIF-upright static WebP — into THIS comic's private ref lane (no client storage policies), and point
 * the ops at the new copy (S6). Each unique path is re-encoded once and shared; a photo that can't be
 * read or re-encoded in time is dropped, never failing the import. Returns the rewritten ops, the new
 * private copies and how many photos were kept/dropped (counts only are logged — never paths or names).
 */
export async function rehomeLegacyRefs(
  ops: DocOp[],
  args: { userId: string; projectId: string; assets: AssetStore; budgetMs?: number; now?: () => number }
): Promise<{ ops: DocOp[]; kept: number; dropped: number; stored: string[] }> {
  const listOf = (op: DocOp): AssetRef[] | null => {
    if (op.op !== 'character' && op.op !== 'place' && op.op !== 'style') return null;
    const refs = (op.patch as { refs?: unknown } | undefined)?.refs;
    return Array.isArray(refs) ? (refs as AssetRef[]) : null;
  };
  const paths = [...new Set(ops.flatMap((op) => (listOf(op) || []).map((r) => r?.path).filter((p): p is string => typeof p === 'string' && !!p)))];
  if (!paths.length) return { ops, kept: 0, dropped: 0, stored: [] };

  const now = args.now || (() => Date.now());
  const deadline = now() + (args.budgetMs ?? IMPORT_REF_BUDGET_MS);
  const moved = new Map<string, RefAsset>();
  // Every object a saved copy wrote: the original and its size variants (saveRef may write _w480/_w1080).
  const objectsOf = (r: RefAsset): string[] => [
    r.path,
    ...(Array.isArray(r.variants) ? r.variants.map((v) => v?.path).filter((p): p is string => typeof p === 'string' && !!p) : [])
  ];
  let expired = false;
  const rehome = async (path: string): Promise<void> => {
    // Only the caller's own objects are ever read with the server key (legacyRefs filters too).
    if (!isOwnedAssetPath(path, args.userId)) return;
    try {
      const { mime, buffer } = decodeImageDataUrl(await args.assets.loadDataUrl(path), 'image/png');
      // The declared type is only storage metadata; the encoder sniffs the real bytes either way.
      const encoded = await args.assets.encodeUploadBuffer(buffer, IMPORTABLE_MIME.test(mime) ? mime : 'image/png');
      const saved = await args.assets.saveRef({ userId: args.userId, projectId: args.projectId, encoded });
      if (expired) {
        // Finished after the import moved on: nothing will point at it (its variants neither).
        void args.assets.remove(objectsOf(saved)).catch(() => undefined);
        return;
      }
      moved.set(path, { ...saved, source: 'upload', at: saved.at || now() });
    } catch {
      /* unreadable, too small, not an image, storage down: dropped (counted below) */
    }
  };
  const queue = paths.slice();
  const worker = async () => {
    while (queue.length && !expired && now() < deadline) await rehome(queue.shift()!);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(Array.from({ length: Math.min(IMPORT_REF_CONCURRENCY, paths.length) }, worker)),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, Math.max(0, deadline - now()));
      timer.unref?.();
    })
  ]);
  if (timer) clearTimeout(timer);
  expired = true;

  const rewritten = ops.map((op) => {
    const refs = listOf(op);
    if (!refs) return op;
    const next: RefAsset[] = [];
    for (const r of refs) {
      const copy = typeof r?.path === 'string' ? moved.get(r.path) : undefined;
      if (copy && !next.some((n) => n.path === copy.path)) next.push({ ...copy });
    }
    return { ...op, patch: { ...((op as { patch?: object }).patch || {}), refs: next } } as DocOp;
  });
  return { ops: rewritten, kept: moved.size, dropped: paths.length - moved.size, stored: [...moved.values()].flatMap(objectsOf) };
}

const importWelcome = (summary: ReturnType<typeof legacyImportOps>['summary'], doc: ComicDoc, droppedPhotos = 0): Msg => {
  const parts: string[] = [];
  if (summary.words) parts.push(`the script (${summary.words.toLocaleString('en-US')} words)`);
  if (summary.cast.length) {
    const names = summary.cast.slice(0, 4).join(', ') + (summary.cast.length > 4 ? ` +${summary.cast.length - 4}` : '');
    parts.push(`${summary.cast.length} character${summary.cast.length === 1 ? '' : 's'} (${names})`);
  }
  if (summary.places) parts.push(`${summary.places} location${summary.places === 1 ? '' : 's'}`);
  if (summary.style) parts.push('your style');
  const what = parts.length ? parts.join(', ').replace(/, ([^,]*)$/, ' and $1') : 'the title';
  const dropped =
    droppedPhotos > 0
      ? `${droppedPhotos} reference photo${droppedPhotos === 1 ? '' : 's'} couldn’t be brought over — you can add ${droppedPhotos === 1 ? 'it' : 'them'} again in Media. `
      : '';
  return {
    id: newId('msg'),
    role: 'assistant',
    text:
      `I brought “${summary.title}” into the new studio: ${what}. The new studio draws each page as one image with your characters on model. ` +
      dropped +
      (summary.words ? 'Want me to read the script and plan the pages, or change anything first?' : 'Tell me what the comic is about and I’ll plan it with you.'),
    at: Date.now(),
    suggestions: summary.words ? ['Read the script and plan the pages', ...suggestNextSteps(doc).slice(0, 2)] : suggestNextSteps(doc)
  };
};


// ── Reader languages ─────────────────────────────────────────────────────────

export interface ReaderLanguage {
  code: string;
  endonym: string;
  english: string;
  complete: boolean;
  isSource: boolean;
}

const languageEntry = (doc: ComicDoc, code: string, isSource: boolean): ReaderLanguage => {
  const spec = languageSpec(code);
  let complete = true;
  if (!isSource) {
    const p = editionProgress(doc, code);
    complete = p.missing + p.stale + p.staleEdited === 0;
  }
  return { code, endonym: spec?.endonym || code, english: spec?.english || code, complete, isSource };
};

/** The languages a reader can switch between: the source first, then the editions present in `doc`. */
export const readerLanguages = (doc: ComicDoc, allow?: readonly string[]): ReaderLanguage[] => {
  const source = doc.format.language;
  const editions = Object.keys(i18nOf(doc).editions).filter((code) => !sameLanguage(code, source) && (!allow || allow.includes(code)));
  return [languageEntry(doc, source, true), ...editions.map((code) => languageEntry(doc, code, false))];
};

/** `?lang=` as a known edition of this doc (the source language ⇒ undefined: nothing to localize). */
const pickLang = (raw: unknown, languages: ReaderLanguage[]): string | undefined => {
  if (typeof raw !== 'string' || !raw || raw.length > 20) return undefined;
  const hit = languages.find((l) => !l.isSource && sameLanguage(l.code, raw));
  return hit?.code;
};

/** Owner preview: art the owner may not be served is withheld (placeholder), never signed. */
const withholdBlocked = (doc: ComicDoc, blocked: Set<string>): ComicDoc => {
  if (!blocked.size) return doc;
  const strip = (render: RenderState): RenderState => {
    if (!render?.asset?.path || !blocked.has(render.asset.path)) return render;
    const { asset: _asset, ...rest } = render;
    return { ...rest, withheld: 'safety' };
  };
  return { ...doc, pages: doc.pages.map((p) => ({ ...p, render: strip(p.render) })), cover: { ...doc.cover, render: strip(doc.cover.render) } };
};

// ── Routers ──────────────────────────────────────────────────────────────────

export function createComicRouter(deps: ComicRouterDeps = {}): Router {
  const router = Router();
  const store = lazy(() => deps.store || createSupabaseDocStore());
  const assets = lazy(() => deps.assets || createSupabaseAssetStore());
  const heartbeatMs = deps.heartbeatMs ?? HEARTBEAT_MS;
  const moderationGate = deps.requireActive ?? requireActiveUser();
  /**
   * The moderation gate, plus one structured line when it answers the request itself
   * (suspended → 403) so the refusal leaves a trace like every other one.
   */
  const requireActive: RequestHandler = (req, res, next) => {
    let passed = false;
    const streamRoute = req.params?.id !== undefined;
    res.once('finish', () => {
      if (passed || res.statusCode < 400) return;
      const fields = { code: res.statusCode === 403 ? 'FORBIDDEN' : 'MODERATION', status: res.statusCode, reason: 'moderation' };
      if (streamRoute) logRefusal(req, 'pre_stream', { ...fields, ...bodyShape(req.body) });
      else logRequestRefused(req, fields);
    });
    moderationGate(req, res, (err?: unknown) => {
      passed = true;
      next(err as Parameters<NextFunction>[0]);
    });
  };
  /** Owner-route handler: a StudioError refusal (401/400/404/…) leaves one structured log line. */
  const owned = (fn: (req: Request, res: Response) => Promise<unknown>) =>
    handle(fn, (req, err) => {
      if (err.code !== 'CANCELLED') logRequestRefused(req, { code: err.code, status: err.status });
    });
  const safety: RouteSafetyDeps = {
    cooldownFor: deps.safety?.cooldownFor ?? cooldownFor,
    screenTurnInput: deps.safety?.screenTurnInput ?? screenTurnInput,
    respondBlocked: deps.safety?.respondBlocked ?? respondBlocked
  };
  const intentFor = deps.routeIntent ?? routeIntent;

  const sessionFor = async (req: Request): Promise<StudioSession> => getStudioSession(projectIdParam(req), requireUser(req), store());

  router.post('/projects/:id/research', requireActive, owned(async (req, res) => {
    await sessionFor(req);
    const query = typeof req.body?.query === 'string' ? req.body.query.replace(/\s+/g, ' ').trim() : '';
    if (query.length < 2 || query.length > 120) throw new StudioError('BAD_REQUEST', 'Enter a place or topic between 2 and 120 characters.', { status: 400 });
    try {
      res.json(await searchComicResearch(query));
    } catch {
      throw new StudioError('NOT_AVAILABLE', 'Research is temporarily unavailable. Try again in a moment.', { status: 503 });
    }
  }));

  router.post('/projects/:id/sarvam-line', requireActive, owned(async (req, res) => {
    const session = await sessionFor(req);
    const key = req.apiKeys?.sarvamByok ? req.apiKeys.sarvamKey : null;
    if (!key) throw new StudioError('FORBIDDEN', 'Connect a Sarvam AI key in Settings first.', { status: 403 });
    const lang = typeof req.body?.lang === 'string' ? languageSpec(req.body.lang)?.code : undefined;
    const lineId = typeof req.body?.lineId === 'string' ? req.body.lineId : '';
    const line = session.doc.pages.flatMap((page) => page.panels.flatMap((panel) => panel.lines)).find((item) => item.id === lineId);
    if (!lang || !i18nOf(session.doc).editions[lang] || !line?.text.trim() || line.noTranslate) {
      throw new StudioError('BAD_REQUEST', 'Pick a translatable dialogue line in an existing edition.', { status: 400 });
    }
    if (res.locals.moderationStatus === 'restricted') throw new StudioError('FORBIDDEN', 'Translation providers are unavailable for this account.', { status: 403 });
    const controller = new AbortController();
    const disconnect = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', disconnect);
    try {
      const text = await translateComicLineWithSarvam(key, line.text, line.lang || session.doc.format.language, lang, controller.signal);
      if (!controller.signal.aborted) res.set('Cache-Control', 'private, no-store').json({ text });
    } finally {
      res.off('close', disconnect);
    }
  }));

  const keysFor = (req: Request) => {
    const contextDeps = deps.contextDeps?.(req) || {};
    const keys = contextDeps.keys || studioKeysFromRequest(req);
    return { contextDeps, keys, byok: spendIsByok(keys) };
  };

  const usageFor = deps.usageFor ?? (deps.capsDeps ? undefined : defaultUsageFor);
  /**
   * Plan, key, role, ceiling and the server flags: everything but the usage read. `projectId` is the comic asking (by
   * default the route's own :id, every studio route's comic; the create route names the one it makes): the first-comic
   * coach's cap is about that comic (access.ts firstComicFor).
   */
  const baseCapsFor = async (req: Request, byok: boolean, projectId?: string): Promise<StudioCaps> => {
    let caps: StudioCaps;
    const comic = projectId ?? (typeof req.params?.id === 'string' && req.params.id ? req.params.id : undefined);
    try {
      caps = await studioCapsFor(req, { byok, ...(comic ? { projectId: comic } : {}) }, deps.capsDeps);
    } catch (err) {
      // studioCapsFor never throws by design; this is the belt to its braces.
      logger.warn('comic_caps_failed', { userId: req.user?.id, message: (err as Error)?.message });
      caps = { ...DEFAULT_CAPS, byok };
    }
    // Comic History (server env COMIC_HISTORY): off adds nothing to the caps.
    return withHistoryCaps(caps, historyRoutesEnabled());
  };
  /**
   * Usage left (percentages only): the header meter and every price the server words for this user. And whether a voice
   * key can record a Table read for this person (caps.tableReadKey; it follows the usage view: the platform's key serves
   * DreamStream's allowance), so the sheet says why in one line instead of offering Approve.
   */
  const withUsage = async (req: Request, caps: StudioCaps, keys: StudioKeys): Promise<StudioCaps> => {
    const usage = usageFor && req.user?.id ? await usageFor(req.user.id, caps).catch(() => undefined) : undefined;
    return withTableReadKey(usage ? { ...caps, usage } : caps, keys);
  };
  const capsFor = async (req: Request, keys: StudioKeys): Promise<StudioCaps> => withUsage(req, await baseCapsFor(req, spendIsByok(keys)), keys);
  const fastIntents = deps.fastIntents ?? FAST_INTENTS_ENV;
  const backfill = deps.backfillVariants ?? true;

  /** Sign what the studio shows right away: displayAssetPaths, minus anything blocked. */
  const signDisplay = (doc: ComicDoc, userId: string) => signAssetPaths(assets(), servablePaths(doc, displayAssetPaths(doc)), { projectId: doc.id, userId, via: 'display' });

  router.get('/models', (_req, res) => {
    res.json({ models: IMAGE_MODELS, tiers: TIER_PRESETS, presets: STYLE_PRESETS });
  });

  // The signed-in person's own caps before any comic is open (KID-4: New comic opens in Simple for a young creator,
  // owner decision 1). Read-only, behind the router's auth like every studio route; the caps are computed from the
  // caller's own request only (never another account's), and never cached by a shared cache.
  router.get('/caps', owned(async (req, res) => {
    requireUser(req);
    const caps = await capsFor(req, keysFor(req).keys);
    res.set('Cache-Control', 'private, no-store');
    res.json({ caps });
  }));

  // dr-chatlink: "Remember for my next comics" (Comic settings) and New comic's "Starts with" line. Free; never for a
  // young creator; the rows are built here from the owner's doc (server/src/comic/creatorPrefs.ts).
  router.post('/projects/:id/remember-defaults', requireActive, owned(async (req, res) => {
    const session = await sessionFor(req);
    const caps = await capsFor(req, keysFor(req).keys);
    const out = await rememberComicDefaults({ userId: requireUser(req), doc: session.doc, caps }, deps.creatorPrefs);
    res.set('Cache-Control', 'private, no-store').json(out);
  }));

  router.get('/preferences', owned(async (req, res) => {
    const userId = requireUser(req);
    const caps = await capsFor(req, keysFor(req).keys);
    res.set('Cache-Control', 'private, no-store').json({ items: await savedComicDefaults({ userId, caps }, deps.creatorPrefs) });
  }));

  router.post(
    '/projects',
    requireActive,
    owned(async (req, res) => {
      const userId = requireUser(req);
      const body = isObject(req.body) ? req.body : {};
      const idea = body.directorIdea === undefined ? undefined : draftIdea(body.directorIdea);
      if (idea && body.importFromProjectId) throw new StudioError('BAD_REQUEST', 'Import the existing comic before choosing a draft.', { status: 400 });
      if (body.creationId !== undefined && (!idea || typeof body.creationId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.creationId))) {
        throw new StudioError('BAD_REQUEST', 'Invalid creation request. Open the new comic form again.', { status: 400 });
      }
      const creationId = typeof body.creationId === 'string' ? body.creationId.toLowerCase() : undefined;
      const projectId = creationId ?? randomUUID();
      let doc = createEmptyDoc(projectId, str(body.title, 200) || 'Untitled comic');
      if (idea) doc.directorDraft = { status: 'ready', idea };
      /** Private copies made for an import: removed again if the comic is never created. */
      let importedPaths: string[] = [];
      const importFrom = typeof body.importFromProjectId === 'string' ? body.importFromProjectId.trim() : '';
      // "Open in the new studio" from one classic snapshot kept on the server (history H6; only while it is on).
      const fromVersionId = importFrom && historyRoutesEnabled() ? parseFromVersionId(body.fromVersionId) : undefined;
      if (importFrom) {
        if (!PROJECT_ID.test(importFrom)) throw new StudioError('NOT_FOUND', "That project doesn't exist or you don't have access to it.", { status: 404 });
        // A snapshot id that is present but malformed never falls back to the live classic state: the creator asked
        // for snapshot X, so anything else is the same 404 as a missing snapshot (null/absent = the live state).
        if (historyRoutesEnabled() && body.fromVersionId !== undefined && body.fromVersionId !== null && !fromVersionId) {
          throw new StudioError('NOT_FOUND', "That project doesn't exist or you don't have access to it.", { status: 404 });
        }
        // One classic import per user at a time: each can re-encode up to ~105 photos through the
        // process-wide image slots, so parallel imports must never multiply that work (the UI already
        // sends one at a time; this holds for forged or multi-tab requests too).
        if (importingUsers.has(userId)) {
          throw new StudioError('CONFLICT', 'Another story is still being brought into the new studio — try again in a moment.', { status: 409 });
        }
        importingUsers.add(userId);
        try {
          const legacy = fromVersionId ? await legacyVersionImport(userId, importFrom, fromVersionId) : await store().loadLegacyState(importFrom, userId);
          if (!legacy) throw new StudioError('NOT_FOUND', "That project doesn't exist or you don't have access to it.", { status: 404 });
          if (legacy.state?.studioVersion === 4) throw new StudioError('BAD_REQUEST', 'That comic is already in the new studio.', { status: 400 });
          const { ops: mapped, summary } = legacyImportOps(legacy, userId);
          // Classic photos are client-writable objects: re-encode each into this comic's private ref lane (S6).
          const rehomed = await rehomeLegacyRefs(mapped, { userId, projectId, assets: assets() });
          if (rehomed.kept || rehomed.dropped) logger.info('comic_import_refs', { projectId, kept: rehomed.kept, dropped: rehomed.dropped });
          const ops = rehomed.ops;
          importedPaths = rehomed.stored;
          if (str(body.title, 200)) ops.push({ op: 'brief', patch: { title: str(body.title, 200) } });
          doc = applyOps(doc, ops);
          doc = applyOps(doc, [{ op: 'message', msg: importWelcome({ ...summary, title: doc.brief.title }, doc, rehomed.dropped) }]);
        } finally {
          importingUsers.delete(userId);
        }
      }
      // "From a handmade book" (New comic's third start): a private, 3:4, overlay-lettered kids comic collecting photos.
      if (body.start !== undefined) {
        if (body.start !== 'handmade' || idea || importFrom) throw new StudioError('BAD_REQUEST', 'Invalid creation request. Open the new comic form again.', { status: 400 });
        doc = applyOps(doc, handmadeStartOps(doc));
      }
      const kind = typeof body.kind === 'string' && (COMIC_KINDS as readonly string[]).includes(body.kind) ? (body.kind as ComicKind) : undefined;
      if (kind) {
        const kindOps: DocOp[] = [{ op: 'format', patch: { kind } }];
        // An imported storybook starts with its free title and "The End" plates (timeline §2: create only). A new one
        // gets them with every other part of its book, below.
        if (kind === 'storybook' && importFrom) kindOps.push({ op: 'book', patch: { titlePage: true, endPage: true } });
        doc = applyOps(doc, kindOps);
      }
      const { byok, contextDeps, keys } = keysFor(req);
      // A comic is being made: the person's cached comic ids (the first-comic coach) are out of date from here on, so
      // this read and the next count again (and this comic is the one asking, so a second comic never reads as a first).
      forgetFirstComic(userId);
      /** This person's caps, read once for the whole request: the doc's start waits only for the base caps, and the
       *  usage read runs beside the store write. */
      const baseP = baseCapsFor(req, byok, projectId);
      const capsP = baseP.then((base) => withUsage(req, base, keys));
      // Page compositions (LAY-1; page-compositions.md): where page layouts are on for this person, a new comic gets its
      // layout family by kind and audience, so the Director lays out each page for its moment. Off, it stays Classic
      // exactly as before. An import or a handmade book keeps its own rows (no family).
      if (!importFrom && body.start === undefined) {
        // A new comic starts as a whole book: The End with its credits, a back cover, page numbers (and a title page for
        // a storybook). The parts stay automatic (`auto`): bookOf works them out from the kind and the page count each
        // time, so a two-page strip gets none and nothing is written again when either changes. The plain values beside
        // the list are what an older running copy, which does not know it, reads. This is the only place that marks a
        // comic: an older one, an import and a handmade book stay exactly as they were.
        doc = applyOps(doc, [{ op: 'book', patch: { titlePage: kind === 'storybook', endPage: true, backCover: 'auto', pageNumbers: true, auto: [...BOOK_AUTO_PARTS] } }]);
        const base = await baseP;
        if (composedLayoutsOn(base)) {
          const kids = layoutAudienceOf(doc, base);
          doc = applyOps(doc, [{ op: 'format', patch: defaultLayoutFormat(doc.format.kind, kids) }]);
          // LAY-4 (page-compositions.md § Page designs): a new comic's pages get a plate (paper, margins, page
          // numbers): Picture book for storybooks and young voices, Studio otherwise. Existing comics stay Classic.
          const design = composedPagesOn(base) ? defaultDesignFor(doc, { composed: true, kids }) : undefined;
          if (design) doc = applyOps(doc, [{ op: 'page_design', design }]);
        }
      }
      // New comic with drawings (style-from-drawings.md § What I learned): the drawings added next lead the look, so
      // nothing picks a preset over them. Only with COMIC_STYLE_SAMPLES on for this person; otherwise ignored.
      if (body.styleLead === true && !importFrom && body.start === undefined && styleSamplesOn(await baseP)) {
        doc = applyOps(doc, withLeadDrafted(doc, [{ op: 'style_lead', lead: 'samples' }]));
      }
      // "Start a comic like this" (STY-5; style-from-drawings.md § Studio Originals as looks): one of the nine published
      // Studio Originals by its kit key, adopted once the comic exists (below). A held book or an unknown key is a bad
      // request (the Library only offers the nine).
      let styleSource: PublishableOriginalKey | undefined;
      if (body.styleSource !== undefined) {
        const src = isObject(body.styleSource) ? body.styleSource : {};
        if (src.kind !== 'original' || !isKitKey(src.key) || importFrom || body.start !== undefined || Object.keys(src).length !== 2) {
          throw new StudioError('BAD_REQUEST', 'Invalid creation request. Open the new comic form again.', { status: 400 });
        }
        styleSource = src.key;
      }
      /** False when an idempotent retry found the comic already made (nothing is adopted twice). */
      let fresh = true;
      const created = store()
        .create({ projectId, userId, doc })
        .catch(async (err: unknown) => {
          if (creationId && err instanceof StudioError && err.status === 409) {
            const previous = await store().load(creationId, userId);
            if (previous?.directorDraft?.idea === idea) {
              doc = previous;
              fresh = false;
              return;
            }
          }
          if (importedPaths.length) void assets().remove(importedPaths).catch(() => undefined);
          throw err;
        });
      const [caps] = await Promise.all([capsP, created]);
      // The new row exists now: the next read (the studio's load right after) counts it.
      forgetFirstComic(userId);
      // The comic exists: its look is adopted now, free and with Undo, before the first message. A refusal (a comic
      // whose limit is below the book's) or a failure never blocks creation; the answer says what happened.
      let lookOutcome: { ok: true; title: string } | { ok: false; words: string } | undefined;
      if (styleSource && fresh && styleSamplesOn(caps)) {
        try {
          const session = await getStudioSession(projectId, userId, store());
          const lookCtx = createStudioContext({
            req,
            session,
            signalFrom: new AbortController().signal,
            deps: { ...contextDeps, keys, assets: contextDeps.assets || assets() },
            caps,
            rating: effectiveRating(session.doc, caps.ratingCeiling).rating
          });
          const result = await adoptOriginal(lookCtx, styleSource, `original:${styleSource}`, 'user');
          doc = session.doc;
          lookOutcome = result.ok === true ? { ok: true, title: result.title ?? ORIGINAL_STYLE_KITS[styleSource].title } : { ok: false, words: result.words };
        } catch (err) {
          logger.warn('comic_create_look_failed', { projectId, key: styleSource, message: (err as Error)?.message });
          lookOutcome = { ok: false, words: "That Studio Original's look couldn't be added. Try Use this look again." };
        }
      }
      // Comic History: the new comic's "Brought into the new studio" moment links its classic project (H6). Never throws.
      if (importFrom) notifyImported({ projectId, userId, doc, fromProjectId: importFrom, ...(fromVersionId ? { fromVersionId } : {}) });
      logger.info('comic_project_created', { projectId, imported: !!importFrom, ...(kind ? { kind } : {}), ...(doc.handmade ? { start: 'handmade' } : {}) });
      res.set('Cache-Control', 'private, no-store');
      res.status(201).json({ projectId, doc, urls: await signDisplay(doc, userId), caps, ...(lookOutcome ? { look: lookOutcome } : {}) });
    })
  );

  /**
   * A "Wait and retry" tried on opening the comic (dr-resume): only for an account that may spend now (the same moderation
   * gate a stream request passes: not suspended or restricted) and is not in a safety cooldown. Resolves with the caps it
   * read, for the answer to reuse; never throws (a failed check leaves the wait waiting).
   */
  async function tryWaitsOnOpen(req: Request, session: StudioSession): Promise<StudioCaps | undefined> {
    try {
      const status = await new Promise<'active' | 'restricted' | 'suspended'>((resolve) => {
        // The gate answers a suspended account itself; anything else goes on with res.locals.moderationStatus set.
        const probe = { locals: {} as Record<string, unknown>, status: () => ({ json: () => resolve('suspended') }) } as unknown as Response;
        moderationGate(req, probe, () => resolve(moderationOf(probe)));
      });
      if (status !== 'active') return undefined;
      const userId = requireUser(req);
      const cooldown = await safety.cooldownFor(userId).catch(() => null);
      if (cooldown && cooldown.until > Date.now()) return undefined;
      // A Stop pressed with no turn running ("Stop drawing") leaves the session's controller aborted until the next stream
      // request resets it (streamRequest). A run started here would capture it and stop before it draws, so it gets a
      // fresh one first, as a stream request does. While a stream request is open, a Stop since its start was meant for
      // this session's work now: the wait is left for a later request.
      if (session.abort.signal.aborted) {
        if (stopScopeOf(session).open) return undefined;
        session.resetAbort();
      }
      const { contextDeps, keys } = keysFor(req);
      const caps = await capsFor(req, keys);
      const ctx = createStudioContext({
        req,
        session,
        deps: { ...contextDeps, keys, assets: contextDeps.assets || assets() },
        caps,
        rating: turnRating(effectiveRating(session.doc, caps.ratingCeiling).rating, session.doc)
      });
      // Its messages carry the moment the person asked (Msg.runAt); the closing notice below does too.
      const runAt = waitingCards(session.doc)[0]?.wait?.runAt ?? Date.now();
      // The run captures the session's controller, so this request stays in the Stop scope until it settles, as a stream
      // request does (StopScope): a message turn sent meanwhile swaps in its own controller and keeps this one among the
      // earlier ones after its own request ends, so Stop and stopping the account still reach the run.
      const stops = openStopScope(session, false);
      let started = 0;
      try {
        started = await tryOutageWaits(ctx, { caps });
      } catch (err) {
        stops.close();
        throw err;
      }
      // The run's usage notices (30/70/90% of an allowance) land on this request, which has answered long before the run
      // settles: once it has, they close it as one message, as they close a stream request (commitAllowanceNotices).
      void ctx
        .settled()
        .then(() => {
          if (started > 0) commitAllowanceNotices(req, session, runAt);
        })
        .catch((err: unknown) => {
          logger.warn('comic_wait_notice_failed', { requestId: req.requestId, projectId: session.projectId, message: (err as Error)?.message });
        })
        .finally(() => stops.close());
      return caps;
    } catch (err) {
      logger.warn('comic_wait_open_failed', { requestId: req.requestId, projectId: session.projectId, message: (err as Error)?.message });
      return undefined;
    }
  }

  router.get('/projects/:id/revision', owned(async (req, res) => {
    const session = await sessionFor(req);
    res.set('Cache-Control', 'private, no-store').json({ rev: session.doc.rev });
  }));

  router.get(
    '/projects/:id',
    owned(async (req, res) => {
      const session = await sessionFor(req);
      // A studio catching up after the person came back (RES-1) asks `since` the revision it shows: when nothing moved,
      // the answer is one small line (no doc, no signing) with what runs now and the caps (a key added or an allowance
      // used while away still shows), so a return that finds nothing new costs almost nothing. Any other revision (newer,
      // or older after a restart) gets the whole comic as always.
      const since = typeof req.query.since === 'string' && /^\d{1,12}$/.test(req.query.since) ? Number(req.query.since) : undefined;
      const { keys } = keysFor(req);
      // Opening the comic is a natural request for it (dr-resume; reliability.md § Outages): a "Wait and retry" waiting
      // on it is tried now, after one health read, before the answer is built, so a wait that started reads as a newer
      // revision (the whole comic) with its run in `live`, and the tab attaches to it.
      const opened = hasWaitingOutage(session.doc) ? await tryWaitsOnOpen(req, session) : undefined;
      if (since !== undefined && since === session.doc.rev) {
        const caps = opened ?? (await capsFor(req, keys));
        res.set('Cache-Control', 'private, no-store');
        res.json({ unchanged: true, rev: session.doc.rev, caps, live: session.live });
        return;
      }
      const [caps, urls] = await Promise.all([opened ?? capsFor(req, keys), signDisplay(session.doc, session.userId)]);
      // Older images get their 480w/1080w variants in the background (≤ 40, one at a time; once per session).
      if (backfill) {
        void scheduleVariantBackfill(session, assets(), {
          onUrls: async (paths) => {
            const signed = await signAssetPaths(assets(), servablePaths(session.doc, paths), { projectId: session.projectId, userId: session.userId, via: 'variants' });
            if (Object.keys(signed).length) session.emit({ type: 'urls', urls: signed });
          }
        });
      }
      res.set('Cache-Control', 'private, no-store');
      // What runs on it now: a tab with no stream of its own attaches while this says so (fx-sleep, liveAttach.ts).
      res.json({ doc: session.doc, urls, caps, live: session.live });
    })
  );

  router.post(
    '/projects/:id/cancel',
    owned(async (req, res) => {
      const session = await sessionFor(req);
      const stopped = stopSessionWork(session);
      logger.info('comic_stop', { requestId: req.requestId, projectId: session.projectId, stopped });
      res.json({ ok: true });
    })
  );

  /**
   * POST /projects/:id/steer (agent-editor plan §3 A2; COMIC_STEER, D2): a note for the director turn that is running.
   * The note is screened like a chat message (a block answers CONTENT_POLICY and keeps nothing), then queued on the
   * session's inbox, which the director reads before its next model call, and committed as a user message marked
   * `steered`. Refusals change nothing and keep the note for the client: NOT_AVAILABLE (steering is off, whatever the
   * body), NOT_RUNNING (no director turn is reading), BUSY (STEER_LIMITS.inbox notes already wait or are being
   * screened), LIMIT (a long note goes as a message), COOLDOWN. Free: no model call of its own beyond the capped safety
   * classifier, at most STEER_LIMITS.inbox screens at once per session; no spend path.
   */
  router.post(
    '/projects/:id/steer',
    requireActive,
    owned(async (req, res) => {
      const userId = requireUser(req);
      const session = await sessionFor(req);
      const { contextDeps, keys, byok } = keysFor(req);
      const caps = await capsFor(req, keys);
      // Steering off answers NOT_AVAILABLE whatever the body, so the client always takes the D2 path (Stop, then send).
      if (!steerOn(caps)) throw notAvailableError(STEER_OFF_MESSAGE);
      const steer = parseSteerRequest(req.body);
      /** NOT_RUNNING / BUSY: the same {error} body and refusal log line as a StudioError, with the stream's codes. */
      const refuse = (why: SteerRefusal) => {
        logRequestRefused(req, { code: why, status: 409 });
        res.status(409).json(steerRefusalBody(why));
      };
      // The cheap refusals first, and an inbox seat held through the (async) cooldown lookup and screen: a note nobody
      // will read is never screened, and however many steers arrive at once, at most STEER_LIMITS.inbox are screened.
      const seat = session.holdSteerSeat();
      if (!seat) return refuse(session.steerRefusal() ?? 'NOT_RUNNING');
      let screened: ScreenResult;
      try {
        const cooldown = await safety.cooldownFor(userId).catch((err) => {
          logger.warn('comic_cooldown_lookup_failed', { userId, message: (err as Error)?.message });
          return null;
        });
        if (cooldown && cooldown.until > Date.now()) throw new StudioError('COOLDOWN', cooldownMessage(cooldown.until), { status: 429 });
        const rating = turnRating(effectiveRating(session.doc, caps.ratingCeiling).rating, session.doc);
        const ctx = createStudioContext({
          req,
          session,
          // Its own signal: a Stop of the running turn never fails this screen; the push below answers instead.
          signalFrom: new AbortController().signal,
          deps: { ...contextDeps, keys, assets: contextDeps.assets || assets() },
          caps,
          rating
        });
        try {
          screened = await safety.screenTurnInput(ctx, { text: steer.text, attachments: [], rating });
        } catch (err) {
          // The same fail-open rule as the owner's chat message (decisions-final #10): logged, never silent.
          logger.warn('comic_screen_failed_open', { requestId: req.requestId, projectId: session.projectId, kind: 'steer', message: (err as Error)?.message });
          screened = ALLOW;
        }
      } finally {
        seat();
      }
      if (screened.decision === 'block') {
        const crisis = crisisLineIn(screened.note);
        throw new StudioError('CONTENT_POLICY', `${STEER_BLOCKED_MESSAGE}${crisis}`, { status: 422 });
      }
      // The turn may have ended (or the inbox filled) while the screen ran. The push decides: a note is committed only
      // once the running turn holds it, and push and commit are one synchronous step (a message commit without an
      // origin never refuses), so a committed note is always one the turn will read or answer for.
      const at = Date.now();
      const msg: Msg = { id: newId('msg'), role: 'user', text: steer.text, at, steered: true };
      const note: SteerNote = {
        msgId: msg.id,
        text: steer.text,
        at,
        ...(steer.focus ? { focus: steer.focus } : {}),
        ...(screened.note ? { safetyNote: screened.note } : {})
      };
      if (!session.pushSteer(note)) return refuse(session.steerRefusal() ?? 'NOT_RUNNING');
      session.commit([{ op: 'message', msg }]);
      logger.info('comic_steer', { requestId: req.requestId, projectId: session.projectId, chars: steer.text.length, decision: screened.decision });
      const out: SteerResponse = { ok: true, msgId: msg.id };
      res.set('Cache-Control', 'private, no-store');
      res.json(out);
    })
  );

  router.post(
    '/projects/:id/urls',
    owned(async (req, res) => {
      const session = await sessionFor(req);
      const raw = isObject(req.body) && Array.isArray(req.body.paths) ? req.body.paths : null;
      if (!raw) throw new StudioError('BAD_REQUEST', 'Send the paths to sign.', { status: 400 });
      // Allow-list: every path the doc references (history, archive and trash included), minus
      // anything with a blocked verdict and a handmade page's paper-free sibling (a server-only working
      // copy). Foreign paths are silently absent from the answer.
      const serverOnly = paperlessPaths(session.doc);
      const allowed = new Set(servablePaths(session.doc, collectAssetPaths(session.doc)).filter((p) => !serverOnly.has(p)));
      const paths = [...new Set(raw.slice(0, MAX_URL_PATHS * 4).filter((p): p is string => typeof p === 'string' && allowed.has(p)))].slice(0, MAX_URL_PATHS);
      res.set('Cache-Control', 'private, no-store');
      res.json({ urls: await signAssetPaths(assets(), paths, { projectId: session.projectId, userId: session.userId, via: 'urls' }) });
    })
  );

  /** `{kind:'attach'}`: hear the comic's running work until it settles; runs nothing (liveAttach.ts). */
  const attach = owned(async (req, res) => streamLiveWork(await sessionFor(req), res, { heartbeatMs }));
  router.post('/projects/:id/stream', requireActive, (req, res, next) => {
    if (isStreamAttachRequest(req.body)) return attach(req, res, next);
    void stream(req, res).catch((err) => {
      if (res.headersSent) {
        logger.error('comic_stream_unhandled', { requestId: req.requestId, projectId: loggableId(req.params.id), message: (err as Error)?.message });
        if (!res.writableEnded) res.end();
        return;
      }
      if (err instanceof StudioError) logRefusal(req, 'pre_stream', { code: err.code, status: err.status, ...bodyShape(req.body) });
      httpError(res, err, next);
    });
  });

  /** One stream request. Whatever happens in it, a turn it reserved is released when it ends (G19: never stuck BUSY). */
  async function stream(req: Request, res: Response) {
    const turn: { release: () => void } = { release: () => undefined };
    try {
      await streamRequest(req, res, turn);
    } finally {
      turn.release();
    }
  }

  async function streamRequest(req: Request, res: Response, turn: { release: () => void }) {
    const userId = requireUser(req);
    const request = parseStreamRequest(req.body);
    // An action confirmed earlier and sent now: its messages say when (Msg.runAt), on this clock. No current client sends
    // it (the server keeps "Wait and retry" itself: comic/outageWait.ts); it is kept so a tab opened before that change,
    // whose page-memory retry re-sends the blocked action with `confirmedAgoMs`, still posts it as confirmed back then.
    const confirmedAt = request.kind === 'action' && request.confirmedAgoMs ? Date.now() - request.confirmedAgoMs : undefined;
    const session = await sessionFor(req);
    // PUB-2: a series page has no Director turn, draft or action (sets/guard.ts).
    refuseSetDoc(session.doc);
    const shape: Pick<RefusalLog, 'kind' | 'action'> =
      request.kind === 'message' ? { kind: 'message' } : { kind: 'action', action: request.action.type };
    const restricted = moderationOf(res) === 'restricted';

    // A Stop from an earlier turn no longer applies to this request: clear it BEFORE any
    // upload, so a Stop pressed from now on — during the upload or during the turn — cancels
    // THIS request instead of being undone later. The turn signal is per request so a Stop that
    // lands mid-upload is honored once the stream opens (below). A message that will run gets
    // its own Stop scope (openStopScope, below): Stop during its turn leaves earlier drawing alone.
    // A dropped connection is NOT a Stop: a phone's network blip or an app switch closes the
    // socket, but the user still wants their answer. The turn finishes and commits its reply
    // (bounded by the director's tool rounds and the model timeout), the client's resync picks
    // it up, and only the writes to the dead socket are skipped (`send` checks the socket).
    if (session.abort.signal.aborted) session.resetAbort();
    const turnAbort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) logger.info('comic_stream_client_gone', { requestId: req.requestId, projectId: session.projectId, ...shape });
    });

    // Refusals that persist nothing: busy → cooldown → restricted account.
    let refusal: { code: string; message: string } | null = null;
    // The BUSY check and the turn reservation are one synchronous step (G19): a second message that arrives while this
    // one awaits its cooldown lookup, caps or upload is BUSY, instead of passing the check and waiting unseen on the
    // turn lock. The reservation is released once this message's turn is over, or on any refusal or failure before.
    const startsDraft = request.kind === 'action' && request.action.type === 'start_director_draft';
    if (request.kind === 'action' && request.action.type === 'start_director_draft') {
      ensureDraftCanStart(session.doc, draftBaseRevOf(session, request.action.expectedRev), request.action.confirmSwitch === true);
    }
    if (request.kind === 'message' || startsDraft) {
      const reservation = session.reserveTurn();
      if (reservation) turn.release = reservation;
      else refusal = { code: 'BUSY', message: BUSY_MESSAGE };
    }
    const releaseTurn = () => turn.release();
    // From here to the end of the request (every path closes it): a message that will run is a
    // director turn in flight for Stop, under its own controller (see StopScope).
    const stops = openStopScope(session, (request.kind === 'message' || startsDraft) && !refusal);
    const sessionSignal = session.abort.signal;
    if (!refusal && isCostlyRequest(request)) {
      const cooldown = await safety.cooldownFor(userId).catch((err) => {
        logger.warn('comic_cooldown_lookup_failed', { userId, message: (err as Error)?.message });
        return null;
      });
      if (cooldown && cooldown.until > Date.now()) refusal = { code: 'COOLDOWN', message: cooldownMessage(cooldown.until) };
    }
    if (!refusal && restricted) {
      const message = restrictedRefusal(request);
      if (message) refusal = { code: 'FORBIDDEN', message };
    }
    // A refused message never runs: its reservation goes now, so the next message is not BUSY behind a refusal.
    if (refusal) releaseTurn();

    let ctx: OrchestratorContext | null = null;
    let prepared: PreparedMessage | null = null;
    if (!refusal) {
      try {
        const { contextDeps, keys, byok } = keysFor(req);
        const [caps, access] = await Promise.all([
          capsFor(req, keys),
          (deps.qualityAccess || checkQualityAccess)(req, 'pro', byok).catch(() => ({ ok: true as const }))
        ]);
        // A stated young age in this comic ("I'm 8") lowers the turn's rating to PG (owner decision #2): recomputed every
        // turn from the conversation and this message, never stored, and it never raises a rating.
        const rating: ContentRating = turnRating(effectiveRating(session.doc, caps.ratingCeiling).rating, session.doc, request.kind === 'message' ? request.text : '');
        ctx = createStudioContext({
          req,
          session,
          signalFrom: turnAbort.signal,
          deps: { ...contextDeps, keys, assets: contextDeps.assets || assets() },
          caps,
          rating,
          ...(access.ok === false ? { qualityDenied: access.message } : {}),
          ...(restricted ? { spendBlocked: RESTRICTED_SPEND_MESSAGE } : {})
        });
        // History's director tools resolve "this morning" in the sender's zone (turnTimeZone of the history hooks).
        rememberTurnTimeZone(ctx, request.tz);
        // How the person sees the studio, for this turn only (simple-creation.md § Hint): never stored, never logged.
        if (request.hint) ctx.hint = request.hint;
        // Attachments are validated (and legacy images stored) before the stream opens, so a
        // bad file or a stale inbox path is a plain 400 with nothing persisted.
        if (request.kind === 'message') {
          prepared = await prepareMessage(request, ctx);
          const answer = parseOptionAnswer(isObject(req.body) ? req.body.card : undefined);
          if (answer) prepared.answer = answer;
        }
      } catch (err) {
        stops.close();
        releaseTurn();
        throw err;
      }
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    const send = (event: StudioEvent) => {
      if (res.writableEnded || res.destroyed) return;
      try {
        res.write(`event: ${event.type}\ndata: ${encodeStudioEvent(event)}\n\n`);
      } catch {
        /* socket already closed */
      }
    };
    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) return;
      try {
        res.write(': keep-alive\n\n');
      } catch {
        /* socket already closed */
      }
    }, heartbeatMs);
    heartbeat.unref?.();

    send({ type: 'hello', rev: session.doc.rev, turnId: newId('turn') });
    const unsubscribe = session.subscribe(send);

    // The director loop and the queued renders stop only when the user presses Stop (closing the
    // tab stops nothing, see above). A Stop that landed during the upload already aborted
    // turnAbort's source signal above, so honor it now instead of resetting it; otherwise listen
    // for a Stop during the turn.
    const onSessionAbort = () => turnAbort.abort();
    if (sessionSignal.aborted) turnAbort.abort();
    else sessionSignal.addEventListener('abort', onSessionAbort, { once: true });

    const startDoc = session.doc;
    const startSpend = session.doc.spend.totalUsd;
    const startEntries = new Set(session.doc.spend.entries.map((e) => e.id));
    // The closing allowance notice says when this request started (Msg.runAt): it lands after the reply and never moves
    // the chat past a question that reply asked.
    const requestAt = confirmedAt ?? Date.now();
    // Until this request's last commit (the closing notice below): an attach that watches it ends only after that.
    const tail = session.retain('request');
    // A refused one-tap action (REFUSAL_REPORTED): carried on the closing `done`.
    let refused: { message: string; code?: string } | undefined;
    try {
      if (refusal || !ctx) {
        logRefusal(req, 'stream', { code: refusal?.code || 'INTERNAL', ...shape });
        send({ type: 'error', message: refusal?.message || 'Something went wrong. Please try again.', code: refusal?.code || 'INTERNAL' });
        return;
      }
      const turnCtx = ctx;
      // A request that does work (a message, a paid or approving action) is a natural request for the comic (dr-resume;
      // reliability.md § Outages): a "Wait and retry" waiting on it is tried first, after one health read; its run is this
      // request's like any it starts. A quick free edit never waits on one. Two are tried AFTER their own action starts
      // (in `run`, below): arming a wait (a model already back starts it now), and answering an approval (a retry that
      // re-gates would otherwise take that approval's slot first, and the person's Approve would find it closed).
      const triesAfter =
        request.kind === 'action' &&
        ((request.action.type === 'outage_wait' && request.action.stop !== true) || request.action.type === 'approve_gate' || request.action.type === 'approve_work_plan');
      const triesWaits = !triesAfter && isCostlyRequest(request) && hasWaitingOutage(session.doc);
      if (triesWaits) {
        await tryOutageWaits(turnCtx, { ...(turnCtx.caps ? { caps: turnCtx.caps } : {}), ...(request.kind === 'action' ? { asked: request.action } : {}) });
      }
      /** The waits tried after this request's own action (`triesAfter`); `asked` = the work it started, if any. */
      const tryWaitsAfter = async (asked?: StudioAction): Promise<void> => {
        if (!hasWaitingOutage(session.doc)) return;
        // Arming is free, so a safety cooldown did not refuse it (an approval's was refused above); the spend would be.
        if (!isCostlyRequest(request)) {
          const cooling = await safety.cooldownFor(userId).catch(() => null);
          if (cooling && cooling.until > Date.now()) return;
        }
        await tryOutageWaits(turnCtx, { ...(turnCtx.caps ? { caps: turnCtx.caps } : {}), ...(asked ? { asked } : {}) });
      };
      try {
        if (request.kind === 'message') {
          try {
            await session.runExclusive(() => runMessage(req, turnCtx, prepared!, shape, session));
          } finally {
            // The turn is over (its reply is in): from now on Stop is "Stop drawing" for its renders, and the
            // next message may run (the turn lock is free; the reservation goes with it).
            releaseTurn();
            stops.endTurn();
          }
        } else {
          let action = request.action;
          let screenNote: string | undefined;
          // Free text a user typed into an action (edit instruction, plan notes, style directions) goes
          // through the SAME screen as a chat message — prefilter, capped classifier, strikes, cooldown,
          // restriction — before anything is gated, queued or spent (S15). Director-issued actions come
          // from already-screened messages and never pass through here.
          const inputText = actionInputText(session.doc, action);
          if (inputText) {
            let screened: ScreenResult;
            try {
              screened = await safety.screenTurnInput(turnCtx, {
                text: inputText,
                attachments: [],
                rating: turnCtx.rating ?? effectiveRating(session.doc, turnCtx.caps?.ratingCeiling).rating
              });
            } catch (err) {
              if (err instanceof StudioError && err.code === 'CANCELLED') throw err;
              logger.warn('comic_screen_failed_open', { requestId: req.requestId, projectId: session.projectId, action: action.type, message: (err as Error)?.message });
              screened = ALLOW;
            }
            if (screened.decision === 'block') {
              logRefusal(req, 'stream', { code: 'CONTENT_POLICY', status: 422, ...shape, categories: screened.categories, strike: screened.strike });
              const crisis = crisisLineIn(screened.note);
              throw new StudioError('CONTENT_POLICY', `${ACTION_BLOCKED_MESSAGE}${crisis}`, { status: 422 });
            }
            screenNote = screened.note;
            // An adapt verdict draws the edit (or the panel fix) as the safer take (softened wording + the safe-take line).
            if (screened.decision === 'adapt' && (action.type === 'edit_page' || action.type === 'fix_panel')) action = { ...action, safe: true };
          }
          // Doing anything else on the comic ends a question they were being asked (shared/comic/questions.ts).
          const asked = actionMovesOn(action) ? askedNow(session) : undefined;
          if (action.type === 'start_director_draft') {
            const { idea, expectedRev, offerId, confirmSwitch } = action;
            await session.runExclusive(() => startDelegatedDraft(turnCtx, session, idea, expectedRev, screenNote, () => turnAbort.abort(), { offerId, confirmSwitch: confirmSwitch === true }));
          } else if (action.type === 'take_over_director_draft') {
            const draft = session.doc.directorDraft;
            if (draft && draft.status !== 'hands_on') {
              // Planning here: stop it. Planning nowhere here (a restart or a deploy ended its process): taking over spends
              // nothing, so it goes ahead at once. A draining process stops its own draft as its shutdown begins
              // (drainStudioSessions), so it writes no plan after that.
              if (draft.status === 'planning' && session.directorDraftRunning) stopSessionWork(session);
              const { ownerBoot: _owner, ...kept } = draft;
              session.commit([{ op: 'director_draft', draft: { ...kept, status: 'hands_on' } }], { origin: 'user' });
              closeAsked(session, asked);
            }
          } else {
            const runnable = action;
            // A `cancel` action is the same Stop as POST /cancel (scoped; see StopScope).
            if (runnable.type === 'cancel') stopSessionWork(session);
            // The work an Approve answers, read before it runs: a wait for that same work stops (it is running now).
            const approving = runnable.type === 'approve_gate' && session.doc.gate?.id === runnable.gateId ? (session.doc.gate.action as StudioAction) : undefined;
            // A click on a spend button IS the confirmation; the budget cap still applies.
            const run = async () => {
              const started = await startAction(turnCtx, runnable, {
                confirmed: isSpendAction(runnable) || runnable.type === 'approve_gate',
                ...(turnCtx.caps ? { caps: turnCtx.caps } : {}),
                // A UI click: its edits undo as the user's own (contract §7 ops origin).
                origin: 'user',
                ...(confirmedAt !== undefined ? { runAt: confirmedAt } : {})
              });
              // A one-tap pick, adoption or quick fix a rule refused (STY-4, fix_panel): the closing `done` says so, so
              // the tap reports no success (no Undo toast). Its words are already in the chat or the sheet; never an
              // error banner.
              const outcome = started.outcome;
              if (outcome.status !== 'blocked') closeAsked(session, asked);
              if (REFUSAL_REPORTED.has(runnable.type) && outcome.status === 'blocked') {
                refused = { message: outcome.say ?? outcome.message, ...(outcome.code ? { code: outcome.code } : {}) };
              }
              // Its own action has started (or settled): now this request tries the waits it held back (`triesAfter`).
              // An approval that re-gated or was refused is open again, so a wait keeps waiting behind it.
              if (triesAfter) await tryWaitsAfter(approving && outcome.status === 'started' ? approving : undefined);
              await started.done;
            };
            if (runnable.type === 'plan_pages') await session.runExclusive(run);
            // Tracked: a render started from the board or an Approve card is live work (`live.jobs`) a reload attaches to.
            else await turnCtx.track(run());
            // A free change (a Look, Length or Characters pick, a page moved, an Undo) prices an offered Book card again
            // where it is, so its total and its button's quote follow the pick (KID-4). Nothing when no book is offered.
            if (!isSpendAction(runnable) && runnable.type !== 'approve_work_plan' && runnable.type !== 'cancel') {
              // A pick while a Book card is offered (KID-5 counter): Look, Length or Friends, by its ops' kinds. Only a save
              // that carries a named one-tap edit (`pick`): typing in a field, a drag or an Undo is no pick.
              const offered = session.doc.workPlan;
              if (pickedWhileBookOffered(runnable, offered)) logPickedChange(bookChangeAbout(runnable.ops));
              await refreshOfferedBook(turnCtx);
            }
          }
        }
      } catch (err) {
        const error = err instanceof StudioError ? err : null;
        if (!error) logger.error('comic_stream_failed', { requestId: req.requestId, projectId: session.projectId, message: (err as Error)?.message });
        else if (error.code !== 'CANCELLED') logger.info('comic_stream_error', { requestId: req.requestId, projectId: session.projectId, userId, code: error.code, status: error.status, ...shape });
        if (error?.code !== 'CANCELLED') {
          // Every error event carries a code (the client tailors its copy: COOLDOWN, CONTENT_POLICY, LIMIT…).
          send({ type: 'error', message: error?.userMessage || 'Something went wrong. Please try again.', code: error?.code ?? 'INTERNAL' });
        }
        // Whatever landed before it broke counts: the offered Book card says what the comic is now.
        await refreshOfferedBook(turnCtx);
      }
      // Pages added, split, joined or taken away while the plan's price card is open: the card is priced again (free).
      await refreshPlanCard(turnCtx, startDoc, { runAt: requestAt });
      // Keep the stream open until every render this request started has settled.
      await turnCtx.settled();
      commitAllowanceNotices(req, session, requestAt);
    } finally {
      tail();
      sessionSignal.removeEventListener('abort', onSessionAbort);
      stops.close();
      await session.flush();
      // What software saved this request (free reuse instead of a paid redraw): the "Saved by software" toast.
      const savedUsd = round4(session.doc.spend.entries.reduce((sum, e) => (startEntries.has(e.id) ? sum : sum + (e.savedUsd || 0)), 0));
      send({
        type: 'done',
        rev: session.doc.rev,
        spentUsd: round4(Math.max(0, session.doc.spend.totalUsd - startSpend)),
        ...(savedUsd > 0 ? { savedUsd } : {}),
        ...(refused ? { refused } : {})
      });
      unsubscribe();
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    }
  }

  /**
   * One user message, under the session lock: safety screen → (blocked: deterministic reply,
   * no model call) → quick-assign → free intent router (no model call) → director.
   */
  async function startDelegatedDraft(
    turnCtx: OrchestratorContext, session: StudioSession, idea: string, expectedRev: number, screenNote: string | undefined, abort: () => void,
    opts: { offerId?: string; confirmSwitch?: boolean } = {}
  ) {
    ensureDraftCanStart(session.doc, draftBaseRevOf(session, expectedRev), opts.confirmSwitch === true);
    if (turnCtx.signal.aborted) return;
    // The idea came from the chat when it accepts the chat's offer (a card still in the conversation, answered on another
    // device or not), or resumes a chat-born draft unchanged (the Drafting mode sheet after Stop, the deadline or a
    // restart). A chat idea is the writer's input, never the source script.
    const offer = opts.offerId ? findDraftOffer(session, opts.offerId) : undefined;
    // Started some other way (the Drafting mode sheet) while the chat's offer still waits: this start answers it too, so
    // the offer is never an open question while the draft plans. Its idea counts as the chat's only when it is unchanged.
    const pending = offer ? undefined : pendingDraftOffer(session);
    const answers = offer ?? pending;
    const stored = session.doc.directorDraft;
    const fromChat = !!offer || (!!pending && pending.card.idea.trim() === idea.trim()) || (stored?.fromChat === true && stored.idea.trim() === idea.trim());
    const origin = fromChat ? { fromChat: true as const } : {};
    // The budget cap, before anything is claimed or stamped (free): a refused tap leaves the offer open and no draft paused.
    const quote = await draftPlanQuote(turnCtx, session, idea);
    if (quote.overBudget) {
      logger.info('comic_draft_over_budget', { projectId: turnCtx.projectId, pages: quote.pages, offer: !!offer });
      throw new StudioError('BUDGET_EXCEEDED', governDollars(draftOverBudgetText(quote.price, quote.handmade), quote.cost.view), { status: 402 });
    }
    if (turnCtx.signal.aborted) return;
    // Handmade Books: this draft IS the book's storyboard, the same paid step as the Book bench's Make the storyboard
    // (handmade_plan, a small direct ask). It waits for Approve exactly when that button does (confirm 'always', or past
    // the big-spend line): the tap opens the storyboard's own approval card (runFeatureAction decides it, as for the
    // bench) and claims no draft. The offer stays open; its card reads "Answer the open approval first" meanwhile.
    if (quote.handmade && directAskWaits(session.doc, quote.estimate, undefined, neverAskOffFor(turnCtx))) {
      logger.info('comic_draft_storyboard_gated', { projectId: turnCtx.projectId, pages: quote.pages, offer: !!offer });
      await runAction(turnCtx, { type: 'handmade_plan', quotedUsd: quote.estimate.usd }, { confirmed: true, origin: 'user', ...(turnCtx.caps ? { caps: turnCtx.caps } : {}) });
      return;
    }
    await session.claimDirectorDraft(expectedRev, idea, { fromChat });
    // Running here, in memory: the sweeper and Take over tell this live draft from one a restart left behind. Shutdown
    // stops it through the same abort as the deadline (drainStudioSessions), so a draining process writes no plan.
    const release = session.holdDirectorDraft(abort);
    // The deadline aborts the turn, and with it the writer's signal (runDirectorDraft): queued writer calls leave at once.
    const deadline = setTimeout(abort, DIRECTOR_DRAFT_LEASE_MS - 60_000);
    deadline.unref?.();
    try {
      if (answers) stampDraftOffer(session, answers.card.id, 'draft');
      if (turnCtx.signal.aborted) throw new StudioError('CANCELLED', 'Draft stopped.');
      const result = await (deps.draftExecutor ?? runDirectorDraft)(turnCtx, idea, screenNote, fromChat ? { fromChat: true } : {});
      if (session.doc.directorDraft?.status === 'planning') {
        session.commit([{ op: 'director_draft', draft: { idea, status: turnCtx.signal.aborted ? 'interrupted' : 'review',
          ...(result.pageId ? { pageId: result.pageId } : {}), ...origin } }], { origin: 'job' });
      }
    } catch (err) {
      if (session.doc.directorDraft?.status === 'planning') {
        session.commit([{ op: 'director_draft', draft: { idea, status: 'interrupted', ...origin } }], { origin: 'job' });
      }
      throw err;
    } finally {
      clearTimeout(deadline);
      release();
    }
  }

  /**
   * A "you decide" with no pages yet: one free, deterministic exchange (no model call) that OFFERS the whole draft. The
   * reply states the planning price in this person's terms (a share of their usage when governed, never $) and carries a
   * draft_offer card; only the creator's tap on it starts the writer (start_director_draft through the normal path).
   * When a draft cannot start (draftStartBlock), the reply says why in plain words and offers nothing. `again`: the
   * creator typed a yes to the offer above; the reply points at the button and carries a fresh card (the old one is
   * passed), still free.
   */
  async function offerDirectorDraft(ctx: OrchestratorContext, session: StudioSession, text: string, idea: string, opts: { again?: boolean } = {}) {
    const at = Date.now();
    const said = { op: 'message' as const, msg: { id: newId('msg'), role: 'user' as const, text, at } };
    const blocked = draftStartBlock(session.doc);
    if (blocked) {
      session.commit([said, { op: 'message', msg: { id: newId('msg'), role: 'assistant', text: blocked, at: at + 1 } }]);
      logger.info('comic_draft_offer_blocked', { projectId: ctx.projectId });
      return;
    }
    const hasScript = !!session.doc.source.script?.trim();
    const offerIdea = idea.trim() || (hasScript ? ADAPT_SOURCE_IDEA : FROM_SCRATCH_IDEA);
    const fromScratch = offerIdea === FROM_SCRATCH_IDEA;
    // Quoted for the book the draft will plan; a draft the budget cap refuses is not offered (the reply says why).
    const { pages: planned, overBudget, cost, price, handmade } = await draftPlanQuote(ctx, session, offerIdea);
    if (overBudget) {
      session.commit([said, { op: 'message', msg: { id: newId('msg'), role: 'assistant', text: governDollars(draftOverBudgetText(price, handmade), cost.view), at: at + 1 } }]);
      logger.info('comic_draft_offer_over_budget', { projectId: ctx.projectId, pages: planned });
      return;
    }
    const handsOn = session.doc.directorDraft?.status === 'hands_on';
    // Handmade Books: the draft is the book's storyboard, every word kept in order (the cast and look are the child's).
    const button = handsOn ? 'Switch and draft' : handmade ? 'Make the storyboard' : 'Draft the whole comic';
    const ask = handsOn
      ? handmade
        ? 'You’re making this book hands-on. Want to hand it to the Director and have its storyboard made for you?'
        : 'You’re drafting this comic hands-on. Want to hand it to the Director and have the whole comic drafted for you?'
      : handmade
        ? 'Make the storyboard from your book?'
        : fromScratch
          ? 'Draft a whole comic for you from scratch?'
          : 'Draft the whole comic for you?';
    const reply = handmade
      ? opts.again
        ? `Tap ${button} below to start. Nothing is made until you do. The storyboard uses ${price}.`
        : `${ask} I’ll lay out every word of the book, in order, on its pages, then show you the drawing estimate before anything is drawn. The storyboard uses ${price}. Tap ${button} to start.`
      : opts.again
        ? `Tap ${button} below to start. Nothing is planned until you do. Planning uses ${price}.`
        : `${ask} I’ll choose the cast, the look and every page, then show you the plan and the drawing estimate before anything is drawn. Planning uses ${price}. Tap ${button} to start.`;
    session.commit([
      said,
      { op: 'message', msg: { id: newId('msg'), role: 'assistant', text: governDollars(reply, cost.view), at: at + 1, cards: [{ type: 'draft_offer', id: newId('card'), idea: offerIdea }] } }
    ]);
    logger.info('comic_draft_offered', { projectId: ctx.projectId, handsOn, fromScratch, again: opts.again === true, pages: planned });
  }

  async function runMessage(req: Request, ctx: OrchestratorContext, prepared: PreparedMessage, shape: Pick<RefusalLog, 'kind' | 'action'>, session: StudioSession) {
    const rating = ctx.rating ?? effectiveRating(session.doc, ctx.caps?.ratingCeiling).rating;
    let screened: ScreenResult;
    try {
      screened = await safety.screenTurnInput(ctx, {
        text: prepared.text,
        attachments: prepared.attachments,
        rating,
        ...(prepared.sourceText ? { sourceText: prepared.sourceText } : {})
      });
    } catch (err) {
      if (err instanceof StudioError && (err.code === 'CANCELLED' || err.code === 'BAD_REQUEST')) throw err;
      logger.warn('comic_screen_failed_open', { requestId: req.requestId, projectId: ctx.projectId, message: (err as Error)?.message });
      screened = ALLOW;
    }
    const blockedPaths = new Set(screened.blockedAttachmentPaths || []);
    const inboxRemovals = (keep: (path: string) => boolean) => [...prepared.inboxOps.entries()].filter(([path]) => keep(path)).map(([, op]) => op);

    if (screened.decision === 'block') {
      // Nothing of the message is kept: hidden text, no attachments, no source script. Blocked
      // inbox images leave the inbox (the safety module holds them); the rest stay to resend.
      const userMsgId = newId('msg');
      session.commit([
        ...inboxRemovals((path) => blockedPaths.has(path)),
        { op: 'message', msg: { id: userMsgId, role: 'user', text: HIDDEN_MESSAGE_TEXT, at: Date.now() } }
      ]);
      logRefusal(req, 'stream', { code: 'CONTENT_POLICY', status: 422, ...shape, categories: screened.categories, strike: screened.strike });
      await safety.respondBlocked(ctx, { userMsgId }, screened);
      return;
    }

    // A tapped option is recorded on its card before the message is routed, so the free paths
    // (intent router, fast intents) record it as well as the director (DIR-8).
    try {
      recordOptionAnswer(session, prepared.text, prepared.answer, { settled: settledCardsOn(ctx.caps?.admin) });
    } catch (err) {
      logger.warn('comic_answer_record_failed', { requestId: req.requestId, projectId: ctx.projectId, message: (err as Error)?.message });
    }

    const attachments = prepared.attachments.filter((a) => !blockedPaths.has(a.path));
    const ops: DocOp[] = [...inboxRemovals(() => true), ...prepared.ops];
    let text = prepared.text;
    if (prepared.targets?.length) {
      // targets[i] belongs to the i-th image as sent; a blocked image is never assigned.
      const aligned = prepared.attachments.map((a, i) => (blockedPaths.has(a.path) ? null : prepared.targets![i] ?? null));
      const assigned = await applyAttachmentTargets(ctx, prepared.attachments, aligned);
      ops.push(...assigned.ops);
      if (assigned.note) text = [text, `[Photos assigned: ${assigned.note}]`].filter(Boolean).join('\n\n');
    }
    if (blockedPaths.size) text = [text, `[${blockedPaths.size === 1 ? 'One image was' : `${blockedPaths.size} images were`} removed — it didn't fit the content rules.]`].filter(Boolean).join('\n\n');
    if (ops.length) session.commit(ops);

    // A delegated creative choice never spends from free text: with no pages the studio offers the whole draft (a card the
    // creator presses), and with pages it offers the drawing (the Book card). With the voices on, "make me a comic" on a new
    // comic is a Simple start instead (KID-4): the Director sets the book up, free, and the Book card is the offer (its
    // button is the one Approve). A Book card that is up already comes back under the message.
    // Try again on a turn that stopped part-way (RES-1) goes straight back to the Director, who continues it: never a
    // free route, a draft offer or a fast edit in its place (they would start over, or answer something else).
    const resuming = prepared.resume === true && !!resumableTurn(session.doc, prepared.text);
    const delegated = !resuming && !prepared.focus && !prepared.answer && !attachments.length && delegatesComic(prepared.text);
    let simpleAsk = false;
    try {
      simpleAsk = delegated && simpleDelegationOf(ctx, session.doc, text);
    } catch (err) {
      logger.warn('comic_simple_delegation_failed', { requestId: req.requestId, projectId: ctx.projectId, message: (err as Error)?.message });
    }
    if (delegated && !simpleAsk) {
      if (ctx.spendBlocked) throw new StudioError('FORBIDDEN', ctx.spendBlocked, { status: 403 });
      const idea = delegatedIdea(session.doc, text);
      if (session.doc.gate?.status === 'open') {
        session.commit([{ op: 'message', msg: { id: newId('msg'), role: 'user', text, at: Date.now() } }]);
        session.commit([{ op: 'message', msg: { id: newId('msg'), role: 'assistant', text: sayLine(ctx, session.doc, 'estimate_ready', {}, session.doc.gate.id), at: Date.now(), cards: [{ type: 'gate', id: newId('card'), gateId: session.doc.gate.id }] } }]);
      } else if (!session.doc.pages.length && (offerOpen(session.doc) || session.doc.workPlan?.status === 'paused' || session.doc.workPlan?.status === 'running')) {
        session.commit([{ op: 'message', msg: { id: newId('msg'), role: 'user', text, at: Date.now() } }]);
        await offerDirectorDraftBook(ctx, () => {
          if (ctx.signal.aborted) throw new StudioError('CANCELLED', 'Stopped.');
        });
      } else if (!session.doc.pages.length) {
        await offerDirectorDraft(ctx, session, text, idea);
      } else {
        session.commit([{ op: 'message', msg: { id: newId('msg'), role: 'user', text, at: Date.now() } }]);
        // A hands-on comic stays hands-on: the estimate is an approval of its own.
        if (session.doc.directorDraft?.status !== 'hands_on') session.commit([{ op: 'director_draft', draft: { status: 'review', idea: idea || text } }], { origin: 'director' });
        await offerDirectorDraftBook(ctx, () => {
          if (ctx.signal.aborted || session.doc.gate?.status === 'open') throw new StudioError('CONFLICT', 'Open the current plan to continue.');
        });
      }
      return;
    }

    // A typed yes to the offer just above ("yes please", "go ahead"): only the offer's button starts the writer, so instead
    // of a paid Director reply (which cannot start a draft) the studio points at the button again, free, with a fresh card.
    if (!resuming && !simpleAsk && !prepared.focus && !prepared.answer && !attachments.length && acceptsDraftOffer(prepared.text)) {
      const offered = pendingDraftOffer(session);
      if (offered) {
        if (ctx.spendBlocked) throw new StudioError('FORBIDDEN', ctx.spendBlocked, { status: 403 });
        await offerDirectorDraft(ctx, session, text, offered.card.idea, { again: true });
        return;
      }
    }

    // "Review my comic", "any problems with my comic?": the studio's own checks are the answer, free and at once, also with
    // a page open beside the chat, a drawing running or an approval waiting (nothing but the two messages is added). Its fix
    // says its price; only the tap on it spends.
    if (!resuming && !simpleAsk && !prepared.answer && !attachments.length && screened.decision === 'allow' && !screened.note && text && asksForReview(text)) {
      if (answerWithReview(ctx, text, { byok: spendIsByok(ctx.keys), prices: await priceBookWithin(ctx) })) {
        logger.info('comic_intent_routed', { requestId: req.requestId, projectId: ctx.projectId, kind: 'review' });
        return;
      }
    }

    // "How much will it cost?", "approve", "draw everything": the Book card is the answer, free and at once. Typed words
    // never spend; its button does.
    if (!resuming && !simpleAsk && !prepared.focus && !prepared.answer && !attachments.length && screened.decision === 'allow' && !screened.note && text) {
      if (await answerWithBook(ctx, text)) {
        logger.info('comic_intent_routed', { requestId: req.requestId, projectId: ctx.projectId, kind: 'book_card' });
        return;
      }
    }

    // Free, read-only answers ("show me the pages", "what's left?") — no model call, $0.
    // Skipped when the screen left a note for the director (adapt / IP steering).
    if (!resuming && !simpleAsk && !attachments.length && screened.decision === 'allow' && !screened.note && text) {
      const cost = costFormatterFor(ctx);
      let routed: ReturnType<typeof routeIntent> = null;
      try {
        // "talk simpler" and friends (voiceIntent) only with the voices on; a young creator stays young.
        const voiceNow = turnVoiceOf(ctx, session.doc, { text });
        const byok = spendIsByok(ctx.keys);
        const asked: Parameters<typeof routeIntent>[2] = {
          byok,
          cost,
          voice: {
            on: simpleOn(ctx.caps),
            young: voiceNow.voice === 'young' || ctx.caps?.youngCreator === true,
            seed: newId('line'),
            // A tapped option or chip ("Keep it simple", "More detail") answers its question: never a voice change.
            answering: !!prepared.answer || answersLastOffer(session.doc, text)
          }
        };
        routed = intentFor(session.doc, text, asked);
        if (routed?.kind === 'show_pages' || routed?.kind === 'nothing_to_draw') {
          // About the pages: once more at this person's own prices, and it ends with the comic's own next step, as every
          // other reply does. Never a price beside the Book card, its run, or an approval that already asks.
          const prices = await priceBookWithin(ctx);
          routed = intentFor(session.doc, text, prices ? { ...asked, prices } : asked);
          if (routed) routed = { ...routed, nextSteps: closingSteps({ after: session.doc, shown: session.doc, cards: routed.cards, voice: voiceNow.voice, byok, ...(prices ? { prices } : {}) }) };
        }
      } catch (err) {
        logger.warn('comic_intent_failed', { requestId: req.requestId, projectId: ctx.projectId, message: (err as Error)?.message });
      }
      // A routed answer must say something (never an empty bubble); otherwise the director answers.
      if (routed && typeof routed.reply === 'string' && routed.reply.trim()) {
        const at = Date.now();
        const user: Msg = { id: newId('msg'), role: 'user', text, at };
        const reply: Msg = {
          id: newId('msg'),
          role: 'assistant',
          text: governDollars(routed.reply, cost.view),
          at: at + 1,
          ...(routed.cards.length ? { cards: routed.cards } : {}),
          ...(routed.nextSteps.length ? { nextSteps: routed.nextSteps } : {})
        };
        session.commit([
          { op: 'message', msg: user },
          ...(routed.ops || []),
          { op: 'message', msg: reply }
        ]);
        logger.info('comic_intent_routed', { requestId: req.requestId, projectId: ctx.projectId, kind: routed.kind });
        return;
      }
      // B-TOOL (COMIC_DIALOGUE_FAST → caps.dialogueFast, off by default): one clear dialogue edit is applied by the
      // deterministic engine, free and with no model call. The turn reserved at the BUSY check is held until this
      // message ends, and the edit is compiled from the live doc and committed in one synchronous step (keep it free
      // of awaits), so no other edit can land in between: that is why it needs no conflict guard (intents.ts).
      const fast = dialogueFastIntent(ctx, text, prepared.focus);
      if (fast) {
        const at = Date.now();
        session.commit([
          { op: 'message', msg: { id: newId('msg'), role: 'user', text, at } },
          { op: 'message', msg: { id: newId('msg'), role: 'assistant', text: governDollars(fast.reply, costFormatterFor(ctx).view), at: at + 1, nextSteps: fast.nextSteps } }
        ]);
        logger.info('comic_dialogue_fast', { requestId: req.requestId, projectId: ctx.projectId, ops: fast.ops });
        return;
      }
      // Phase 2 (COMIC_FAST_INTENTS): an unambiguous structural edit runs its one FREE tool, no model call.
      if (fastIntents && (await runFastIntent(req, ctx, text))) return;
    }

    await runDirectorTurn(ctx, {
      text,
      attachments,
      sourceSaved: prepared.ops.some((o) => o.op === 'source'),
      ...(prepared.focus ? { focus: prepared.focus } : {}),
      ...(screened.note ? { safetyNote: screened.note } : {}),
      optionAnswerHandled: true,
      ...(simpleAsk ? { simpleStart: true } : {}),
      ...(resuming ? { resume: true } : {})
    });
  }

  /**
   * "swap pages 2 and 3", "make the shouts red", "delete page 4"… (intents.parseIntent, confidence ≥ 0.95,
   * no open gate): the matching free tool from this turn's toolset runs directly, the reply is composed by
   * software (composeTurnReply) and carries an Undo chip. Any doubt — no such tool, a tool error, a paid
   * tool — returns false BEFORE anything is committed, and the director answers instead.
   */
  async function runFastIntent(req: Request, ctx: OrchestratorContext, text: string): Promise<boolean> {
    const session = ctx.session;
    const before = session.doc;
    const parsed = parseIntent(text, before);
    if (!canFastPath(parsed, { enabled: true, attachments: 0, gateOpen: before.gate?.status === 'open' })) return false;
    const rating = ctx.rating ?? turnRating(effectiveRating(before, ctx.caps?.ratingCeiling).rating, before, text);
    const turn = createDirectorTurn({ userText: text, rating, startedAt: Date.now(), runs: [], bgErrors: [] });
    const tool = buildTurnToolset(ctx, turn, toolGroups()).tools.find((t) => t.spec.function.name === parsed.tool);
    if (!tool || tool.cost !== 'free') return false;
    let output: string;
    let committed = 0;
    const changes = watchTurnCommits(session);
    const unsubscribe = session.subscribe((e) => {
      if (e.type === 'ops') committed += e.ops.length;
    });
    try {
      output = await changes.during(() => tool.execute(parsed.args));
    } catch (err) {
      logger.warn('comic_fast_intent_failed', { requestId: req.requestId, projectId: ctx.projectId, tool: parsed.tool, message: (err as Error)?.message });
      return false;
    } finally {
      unsubscribe();
      changes.stop();
    }
    const ok = !/^(Error|Refused)\b/.test(output);
    if (!ok && !committed) return false; // the director explains it better
    turn.log.push({ tool: parsed.tool, ok, cost: tool.cost, result: output.slice(0, 400), ops: committed });
    const after = session.doc;
    const at = Date.now();
    const view = costFormatterFor(ctx).view;
    const tv = turnVoiceOf(ctx, after, { text, seed: newId('line') });
    const replyText = governDollars(
      composeTurnReply({ before, after, turn, userText: text, receipt: turnReceipt(changes, { doc: after, steps: [], voice: tv.voice, projectId: ctx.projectId }), voice: tv.voice, seed: tv.seed, words: tv.voice === 'young' || tv.voice === 'simple' ? tv.profile.actWords : undefined }),
      view
    );
    const steps = [...(committed ? [{ label: 'Undo', client: { type: 'undo' as const } }] : []), ...turn.nextSteps].slice(0, DOC_LIMITS.nextSteps);
    session.commit([
      { op: 'message', msg: { id: newId('msg'), role: 'user', text, at } },
      {
        op: 'message',
        msg: {
          id: newId('msg'),
          role: 'assistant',
          text: replyText,
          at: at + 1,
          ...(turn.cards.length ? { cards: turn.cards.map((c) => governCard(c, view)) } : {}),
          ...(steps.length ? { nextSteps: steps } : {})
        }
      }
    ]);
    logger.info('comic_fast_intent', { requestId: req.requestId, projectId: ctx.projectId, tool: parsed.tool, ops: committed });
    return true;
  }

  return router;
}

// ── Public reader ────────────────────────────────────────────────────────────

export interface ComicPublicRouterDeps {
  store?: DocStore;
  assets?: AssetStore;
  /** Live + PUBLIC publication snapshot by project id (P1-PUBLISH); never unlisted. */
  loadPublicByProjectId?: (projectId: string) => Promise<PublicComicPayload | null>;
}

/**
 * GET /api/comic/public/:id (legacy `?view=read&id=` links).
 * - The owner (verified JWT) previews the live doc, sanitized, `private, no-store`; `?lang`
 *   localizes it (drafts included — it is their own comic).
 * - Everyone else gets ONLY a live + public publication snapshot (`loadPublicByProjectId`),
 *   plus `publication.slug` so old clients can replaceState to `/c/<slug>`. Unlisted,
 *   private, unpublished, suspended, unknown and malformed ids all answer the same 404 body,
 *   after the same lookups, so the status and timing reveal nothing.
 */
export function createComicPublicRouter(deps: ComicPublicRouterDeps = {}): Router {
  const router = Router();
  const store = lazy(() => deps.store || createSupabaseDocStore());
  const assets = lazy(() => deps.assets || createSupabaseAssetStore());
  const loadPublic = deps.loadPublicByProjectId ?? loadPublicByProjectId;

  const notFound = (res: Response) => {
    res.status(404).set('Cache-Control', 'no-store').json(PUBLIC_NOT_FOUND);
  };

  router.get(
    '/:id',
    handle(async (req, res) => {
      res.vary('Authorization');
      const raw = String(req.params.id || '');
      const id = PROJECT_ID.test(raw) ? raw : '';
      const viewer = req.user?.id;

      // Owner check first for every signed-in viewer (same lookups whether or not the project exists).
      let own: ComicDoc | null = null;
      if (viewer && id) {
        const live = peekStudioSession(id);
        own =
          live && live.userId === viewer && !live.isGone
            ? live.doc
            : await store()
                .load(id, viewer)
                .catch((err) => {
                  logger.warn('comic_public_owner_lookup_failed', { projectId: id, message: (err as Error)?.message });
                  return null;
                });
      }

      if (own) {
        const languages = readerLanguages(own);
        const lang = pickLang(req.query.lang, languages);
        const blocked = blockedAssetPaths(own);
        const clean = withholdBlocked(sanitizePublicDoc(lang ? localizeDoc(own, lang) : own), blocked);
        const urls = await signAssetPaths(assets(), readerAssetPaths(clean).filter((p) => !blocked.has(p)), { projectId: id, userId: viewer!, via: 'owner_preview' });
        res.set('Cache-Control', 'private, no-store');
        res.json({ doc: clean, urls, languages, preview: true, ...(lang ? { lang } : {}) });
        return;
      }

      const payload = id
        ? await loadPublic(id).catch((err) => {
            logger.warn('comic_public_load_failed', { projectId: id, message: (err as Error)?.message });
            return null;
          })
        : null;
      if (!payload || payload.publication?.visibility !== 'public') {
        notFound(res);
        return;
      }
      const languages = readerLanguages(payload.doc, payload.publication.languages);
      const lang = pickLang(req.query.lang, languages);
      // no-store like the edge /s/:slug read: an unpublish or a made-private comic must stop
      // being served at once (a browser cache would keep it for the max-age).
      res.set('Cache-Control', 'no-store');
      res.json({
        doc: lang ? localizeDoc(payload.doc, lang) : payload.doc,
        urls: payload.urls,
        publication: payload.publication,
        languages,
        ...(lang ? { lang } : {})
      });
    })
  );

  return router;
}

/** Authenticated studio API (mount at /api/comic after requireAuth). */
export const comicRouter = createComicRouter();
/** Public reader API (mount at /api/comic/public before requireAuth, with optionalAuth). */
export const comicPublicRouter = createComicPublicRouter();
