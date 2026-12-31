// Job runner for Comic Studio (v5): direct studio actions, the spend gate, and the image
// render pipeline (contract §12.3).
//
// Every action either edits the doc (patch, pick a style, approve a plan, use a version) or
// SPENDS (style options, sheets, pages, edits, cover). Spend actions are estimated with the
// shared registry first and stop at a Gate when the user's confirm policy, the budget cap or
// a director guard (first render, plan review, redraw, no draw intent) says so — nothing is
// drawn until the gate is approved. A confirmed chip whose quote went stale is re-gated.
// Approved work renders server-side (closing the tab never loses a paid image):
//
//   targets marked queued → [missing sheets] → page 1 alone (continuity anchor) →
//   remaining pages (+ the cover) in parallel (≤3 image calls per project; one at a time
//   once the provider rate-limits this run) → per image: aspect check, pending safety
//   verdict, QC + balloons (pages), URL after the verdict (20 s owner-only fail-open).
//
// Software first: an implicit request never redraws a ready, current target (R1); a version
// made from exactly today's spec is put back for free (R2); an identical job's image is
// copied (R3) or joined while still drawing (R7). Each reuse is a $0 ledger line with the
// amount saved. Each image is billed per call (reserve → settle with the provider-reported
// cost → release on failure); a rate-limited image is re-queued once after the provider's
// Retry-After before it is marked failed. Conversation order follows causality: a director
// turn carries the live progress card and the completion is a NEW message appended after
// the reply, with next steps computed after the run. Nothing is ever left "queued".

import { HANDMADE_COVER_REFUSAL, handmadeCoverLocked } from '../../../shared/comic/handmade/book.js';
import { normalizeCoverBadge, normalizeKicker, RELEASE_LIMITS } from '../../../shared/comic/release/card.js';
import { refuseSetDoc, retitleAfterPatch } from './sets/guard.js';
import { isMastheadPreset } from '../../../shared/comic/lettering/masthead.js';
import { quoteHandmadeRead } from '../../../shared/comic/handmade/readQuote.js';
import { quoteHandmadePlan } from '../../../shared/comic/handmade/planQuote.js';
import { drawWhatWords, handmadeCheckWords, handmadeDrawScope, handmadeDrawTargets, handmadePasses, type DrawScope } from '../../../shared/comic/handmade/draw.js';
import { handmadeCheckReadsCover } from '../../../shared/comic/handmade/measured.js';
import type { HandmadeFit } from '../../../shared/comic/handmade/types.js';
import { finishOnPaper, paperOfDoc } from './handmade/paper.js';
import {
  CAST_KINDS,
  LAYOUT_FAMILY_IDS,
  LAYOUT_VARIETIES,
  archiveOf,
  collectAssetPaths,
  coverCastOf,
  cutFor,
  emptyRender,
  lineSrcOf,
  findCharacter,
  findPage,
  findPlace,
  NOTICE_FIXES_MAX,
  getRender,
  isPageStale,
  isTargetStale,
  mapAssetRefs,
  newId,
  normalizeBalloonShip2,
  normalizeErrorDetail,
  paperlessPaths,
  planInputHashOf as sharedPlanInputHashOf,
  renderTargetKey,
  specHashFor,
  trashOf,
  versionsOf,
  panelUserSetOf,
  type AspectRatio,
  type AssetRef,
  type Balloon,
  type Box,
  type Card,
  type Character,
  type ComicDoc,
  type CoverTitleStyle,
  type ComicKind,
  type ColorMode,
  type ConfirmPolicy,
  type Format,
  type Gate,
  type ImageModelLock,
  type LetteringMode,
  type LineKind,
  type Msg,
  type NextStep,
  type NoticeFix,
  type Page,
  type PanelSize,
  type Place,
  type QcReport,
  type QualityTier,
  type RenderErrorDetail,
  type RenderState,
  type RenderTarget,
  type Resolution,
  type Settings,
  type ShotType,
  type SpendKind,
  type StyleBible,
  type StyleFit,
  type VersionChange,
  type VersionMeta,
  bookName,
  confirmPolicyFor
} from '../../../shared/comic/doc.js';
import { normalizeReaderNote } from '../../../shared/comic/release/extras.js';
import {
  CLIENT_PATCHABLE_OPS,
  PRO_EDIT_OPS_PATCHABLE,
  PRO_PAGE_PATCH_OPS,
  applyOp,
  applyOps,
  clampBalloonPatch,
  isSpendAction,
  layoutFixOps,
  type ApplyFindingAction,
  type DocOp,
  type EnrichPagesAction,
  type FixPanelAction,
  type FlattenPageAction,
  type PanelizePageAction,
  type RebindPanelsAction,
  type SpendAction,
  type StudioAction
} from '../../../shared/comic/ops.js';
import { chosenLookId, isKeptLook, looksWaiting, pageSigOf } from '../../../shared/comic/keptLook.js';
import { changedWhileDrawing, coverOutOfDate, pictureIsCurrent, pictureMarks } from '../../../shared/comic/pictureFreshness.js';
import { checkPagePlan } from '../../../shared/comic/pagePlanCheck.js';
import { reviewablePages } from '../../../shared/comic/bookReview.js';
import { COVER_REF } from '../../../shared/comic/review/card.js';
import type { OutageOption, RunPreflight } from '../../../shared/comic/modelHealth.js';
import type { OpsOrigin } from '../../../shared/comic/events.js';
import { DEFAULT_CAPS, drawGuidesOn, styleSamplesOn, youngCreatorOf, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { samplesLed } from '../../../shared/comic/style/sampleSet.js';
import { bookHasCover } from '../../../shared/comic/book.js';
import { withLeadDrafted, withLookAnswered } from '../../../shared/comic/style/ops.js';
import { readSamplesOf } from '../../../shared/comic/style/traits.js';
import { measureAfter, measureSettled } from './style/measure.js';
import { lookFitOptions, measurePageFit, pilotDecision, qcStyleFrom, styleCheckOn, styleSampleForCheck } from './style/pageCheck.js';
import { driftWords, pilotFor, qcStyleOf, redrawFlagsOf, styleKeepAction, styleNoteOf } from '../../../shared/comic/style/check.js';
import { STYLE_PASS, stylePasses } from '../../../shared/comic/style/thresholds.js';
import { coverStillToDraw, isPlanLive, OFFER_WAIT_WORDS, offerOpen, offerWaits, startsBookWork, stopHeadline } from '../../../shared/comic/workPlan.js';
import { bookDrawingStarted, offerAfterPages, offerKindOf, proposeWorkPlan, refreshOfferedBook } from './workPlan.js';
import { UNASKED_MAX, statedPageCount, statedPageRange, youngAsk } from '../../../shared/comic/draftLength.js';
import { STORY_SHAPE_IDS, pageRangeAround, shapeFor, type PageRange, type StoryShapeId } from '../../../shared/comic/storyShape.js';
import { applyResize, planResize, type Resize } from '../../../shared/comic/reshape.js';
import { hashString } from '../../../shared/comic/hash.js';
// The studio's stage strip reads the same rule for "Publish your changes".
import { publicationBehind } from '../../../shared/comic/stage.js';
import { DEFAULT_LETTERING, mergeNamedStyles, mergeStylePatch, sanitizeLetterStylePatch, type LetterStylePatch } from '../../../shared/comic/lettering/style.js';
import { CONSISTENCY_LIMITS, DOC_LIMITS } from '../../../shared/comic/limits.js';
import { REF_LABELS } from '../../../shared/comic/refs.js';
import { languageSpec } from '../../../shared/comic/languages.js';
import { languageName } from '../../../shared/appLanguage.js';
import {
  LOW_QC_SCORE as PLAN_LOW_QC_SCORE,
  coverNeedsDraw,
  foldExtraRefs,
  styleQcExtraUsd,
  directedQcExtraUsd,
  missingSheetsFor as planMissingSheets,
  pageTargets as planPageTargets,
  quoteRenderPages,
  type AnchorQuoteLine,
  type AnchorRunOptions
} from '../../../shared/comic/plan.js';
import { ANCHORS_ENV, ANCHOR_SHEET_RES, anchorKindsFromFlag, planAnchors } from '../../../shared/comic/anchors.js';
import { partsOf, stancesAsDrawn } from '../../../shared/comic/parts.js';
import { PLATFORM_CEILING, canServeToOwner, effectiveRating, safetyStatusOf, type ContentRating, type SafetyVerdict } from '../../../shared/comic/safety.js';
import { comicImageCapacity, comicTextCapacity } from './generationCapacity.js';
import { blockedPaths, nearestReadyBefore, withoutAssets } from '../../../shared/comic/sendable.js';
import {
  HANDMADE_QC_EXTRA_USD,
  DIRECTED_CHECK_EXTRA_USD,
  IMAGE_MODELS,
  PLATFORM_MARKUP,
  QC_USD_PER_PAGE,
  TIER_PRESETS,
  defaultImageModelId,
  isEverydayImageModel,
  previousEverydayModel,
  aspectFromSize,
  aspectMatches,
  estimateJobs,
  formatUsd,
  getImageModel,
  imagePriceUsd,
  jobUnitUsd,
  nearestAspect,
  nearestResolution,
  referencesUsd,
  resolveImageJob,
  thinkingUsd,
  type AnyImageJobKind,
  type ImageJobKind,
  type ImageModelSpec,
  type ImageRoute,
  type SpendEstimate
} from '../../../shared/comic/models.js';
import { deriveLock, lockOf, lockedSpecId, type PriceBook } from '../../../shared/comic/modelLock.js';
import { FLOOR_TEXT_RATES, planUsd, recheckQuoteUsd, styleDirectionsQuoteUsd, textRatesOf, type TextRates } from '../../../shared/comic/priceBook.js';
import { textOpTag, textRateSource, type TextOpTag } from './models/textRates.js';
import { STYLE_PRESETS, getStylePreset, rankPresets, type RankAudience, type StylePreset } from '../../../shared/comic/stylePresets.js';
import type { ChatMessage } from '../ai/providers/types.js';
import { BILLING_ENABLED } from '../config.js';
import { logger } from '../lib/logger.js';
import { PRO_QUALITY_USAGE_MESSAGE } from './access.js';
import { p5FlagOn, p5FlagsFor, type P5Flags } from './p5Flags.js';
import { withHistoryAction } from './history/recorder.js';
import { gateClosedFor, gateStampOps, withPlanCounts, type GateClosedStatus } from '../../../shared/comic/settle.js';
import { actionHandlerFor } from './actions/index.js';
import { castOpsForUncast, findUncastBeings } from './castScan.js';
import type { OrchestratorContext } from './context.js';
import { costFormatterFor, governCard, governDollars, costViewFor, type CostFormatter } from './costText.js';
import { notAvailableAction, type ActionHandler, type SanitizeCtx } from './extensions.js';
import { creditRefusalOf, fallbackRefusalOf, imageFailureDetail, imageFailureInfo, isReferenceCapError, modelUnavailableReason, pickAlternateRoute, pickImageRoute } from './imageClient.js';
import {
  continuedText,
  creditBudgetFor,
  fitsBudget,
  shortCreditCard,
  shortCreditText,
  stoppedCreditCard,
  stoppedReason,
  textPayerOf,
  UNKNOWN_BUDGET,
  type CreditBudget,
  type RefusedKey,
  type SpendPayer
} from './creditCheck.js';
import { TEXT_RATES_WAIT_MS, createPriceBook, registryPriceBook, type ServerPriceBook } from './models/index.js';
import { isKeyScopedFailure, isOwnSideFailure, isRoutePausedError, narrowBlockedAction, preflightImageRun, UPSTREAM_FAILURE_CODES } from './models/health.js';
import { recordImageCall } from './billing.js';
import { planCheckGate, sanitizeDrawOverfull, type HeldBackPage, type PlanGateResult } from './planCheckGate.js';
import { identityNoticesEnabled, qcNoticeFor } from './qcNotice.js';
import { joinList } from './replies.js';
import { afterDrawingSteps, afterRedrawSteps, carriedRun, costSentence, finishedStory, isSingleRedraw, lookSentence, pointerLine, resultInReply, runMessage, saidRanges, startedLine, uncheckedSentence, type Attention } from './runEnd.js';
import { LAYOUT_REFERENCE_PATH, layoutGuideEnabled, renderLayoutGuide, tryRenderCellsGuide, tryRenderPageLayoutGuide, type LayoutGuideImage } from './panelize/wireframe.js';
// --- Ship 2 (pro plan §5.3, §10 K2b): seams into the packages that own each step (stubs until they land) ---
import { followedOf, type FollowedItem } from '../../../shared/comic/direct/followed.js';
import { compileFixPanel, coversPlan, finishFixPanel, fixPanelJobs, fixPanelMeta, fixPanelProblem, panelFixBounds } from './actions/panelFix.js';
import { lightLandedOps } from '../../../shared/comic/direct/light.js';
import { guidesForPins, pinIdsOn, pinsLandedOps, pinsOf, spotsOf, type Spot } from '../../../shared/comic/direct/pins.js';
import { panelRedrawMeta } from '../../../shared/comic/direct/redrawMeta.js';
import { redrawTray } from '../../../shared/comic/direct/tray.js';
import { inverseOps as inverseOpsOf, PAID_TAKE_UNDO_NOTE } from '../../../shared/comic/undo.js';
import { sanitizePicks } from '../../../shared/comic/direct/vocab.js';
import { targetedPanelIds } from './direct/userSet.js';
import { enrichPagesQuote } from './actions/consistency.js';
import { boardForCheck, boardImage } from './consistency/contactSheet.js';
import { withFindings } from './consistency/findings.js';
import { isProjectPageArt, isTransientArtRead } from './assets.js';
import { referencesUnavailable } from './legacyArtLocation.js';
import { pilotFirst, previousPageFor, runDrawsAnchors, scheduleRun, type RunSchedule } from './consistency/schedule.js';
import { cropForPanel, cropPanelContext, panelContextBox, PANEL_CROP_CONTEXT, pasteRegion, REGION_FEATHER } from './panelize/raster.js';
import { panelEditBounds } from '../../../shared/comic/panelEdit.js';
import { scopePanelCheck } from '../../../shared/comic/panelFix.js';
import { changeCardOf } from '../../../shared/comic/direct/pictures.js';
import { panelizeAfterLetter } from './panelize/server.js';
import { compileCharacterSheet, compileCover, compileEdit, compilePage, compilePlaceSheet, compileStyleOption, effectiveLayout, pageLayoutBoxes, paletteWords, PAGE_REFERENCE_PATH, PANEL_EDIT_REFERENCE_PATH, PANEL_REFERENCE_PATH, POSE_REFERENCE_PREFIX, posesWanted as posesWantedOf, SPOTS_REFERENCE_PATH } from './prompts.js';
import { boxOnCrop, renderPoseGuide } from './direct/poseGuide.js';
import { InflightJobs, findJobHashAsset, findSpecHashVersion, jobHashOf, reusedLabel } from './reuse.js';
import { checkRenderSafety, mergeRenderVerdicts, onRenderVerdict, screenUploadPreview, takePageCheckSlot, takeRenderSafetyFollowups } from './safety/index.js';
import { estimateTextCostUsd, resolveTextRoute } from './textModels.js';
import { breakdownCardFor } from './tools/breakdown.js';
import {
  StudioError,
  type BillingReservation,
  type CompiledImageJob,
  type ImageReference,
  type ImageRequest,
  type ImageResult,
  type LlmClient,
  type LlmResult,
  type PlanningNow,
  type StudioContext,
  type StudioErrorCode,
  type StudioKeys,
  type StudioSessionApi
} from './types.js';
import { analyzePageRender, lastTrustedMarks, placeStoredBalloons } from './vision.js';
import { opSanitizerFor, patchScreens } from './sanitize/index.js';
import { MODEL_LOCKED_CODE, assertSettingsPatchAllowed, modelLockedError, modelName } from './sanitize/models.js';
import { LINE_STYLE_MAX_BYTES, lineStyleIdOf } from './sanitize/lettering.js';
import { clipText, enteredText, storableText } from './sanitize/text.js';
import { sanitizeDirection } from './sanitize/consistency.js';
import { sanitizePagesFlow } from './sanitize/flow.js';
import { sanitizePins } from './sanitize/pins.js';
import { sayLine, voiceFor, youngCreatorFor } from './voice.js';
import { finishingCardsOf } from './finishing.js';
import { plainCopy, VOICE_CHOICES, type Voice } from '../../../shared/comic/voice.js';
import { normalizeNoteQuiet } from '../../../shared/comic/noteQuiet.js';
import { checkReadNothing } from '../../../shared/comic/reviewNotes.js';
import { pageReason } from '../../../shared/comic/pageStep.js';
import { comicDone, DRAW_COVER_AGAIN, pageFault, PICK_A_LOOK, READ_IT, REDRAW_CHANGED, SEE_WHAT_CHANGED, SHARE_IT, UNREAD_CHECK, voiceSteps } from '../../../shared/comic/chipPolicy.js';
import { SEE_YOUR_BOOK } from '../../../shared/comic/replyShape.js';
import type { LineKey } from './voice/lines/index.js';
import { mergeRevisedPages, PLAN_WRITER_PASSES, proposeStyleDirections, REVISION_WRITER_PASSES, WRITER_SOURCE_LIMIT, SINGLE_CALL_PAGES, MAX_PAGES, writePagePlan } from './writer.js';
import { planActivityLabel } from './planLayout.js';
import { planFlagOn } from './planFlags.js';
import { fitPlanToNow, landRewrite, storyChangedLine, storyChanges, wordsList } from './planMerge.js';
import { alreadyReplaced, bringBackLabel, isDrawnPage, isWritten, keptPlanOf, onlyLookPictures, pagesWord, replacedLine, restorePlanOps, rewritesBook, saidYesTo, takenSince, writeAgainWords } from './planReplace.js';
import { planReporter } from './planProgress.js';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience.js';
import { composedLayoutsOn, isComposed } from '../../../shared/comic/composition/family.js';
import { pageDoctor } from '../../../shared/comic/ideas/doctor.js';
import { pageLooksOf } from '../../../shared/comic/pageLooks.js';
import { drawnWithoutPicture, keepLookAsPage, lookDoc, lookOps, lookUndo, restampKeptPage } from './lookPage.js';
import { cellsMode, cellsOn, cellsOf, guideCutOps, withoutCellsPlan, type Cell, type CellsVerdict } from '../../../shared/comic/composition/cells.js';
import { compositionById, homeFamily } from '../../../shared/comic/composition/catalog.js';
import { measureCells } from './panelize/cells.js';

// ── Limits & constants ───────────────────────────────────────────────────────

/** Concurrent image calls per project. */
export const MAX_PARALLEL_IMAGES = 3;
/** QC score under which the user is told a page may need another pass (one number: shared/comic/plan.ts). */
export const LOW_QC_SCORE = PLAN_LOW_QC_SCORE;
/** Attempts per image (the transport already retries 429/5xx once inside an attempt). */
const MAX_IMAGE_ATTEMPTS = 2;
/** Pauses and waits (tests shorten them). */
export const JOB_TIMINGS = {
  retryBackoffMs: 2500,
  saveRetryMs: 1000,
  /** A rate-limited image that still failed waits this long (or the provider's Retry-After) before its one re-queue. */
  rateLimitRequeueMs: 45_000,
  /** Up to this much random jitter on that wait, so parallel failures don't return in the same second. */
  requeueJitterMs: 5_000,
  /** Lower bound on a provider's Retry-After hint for that wait. */
  requeueMinMs: 5_000,
  /** The owner's private view shows an image after this long even without a safety verdict (decisions-final #10). */
  safetyFailOpenMs: 20_000,
  /** A completion waits at most this long for the director's reply to be committed first. */
  turnLockWaitMs: 30_000
};
/** Upper bound on a provider's Retry-After hint for the job-level re-queue. */
const REQUEUE_MAX_MS = 120_000;
/**
 * A rate-limited provider needs real breathing room before the job's second attempt (the
 * transport already waited and retried once): 5× the base pause plus up to one base pause
 * of jitter, so parallel jobs that failed together do not all come back in the same second.
 */
const RATE_LIMIT_BACKOFF_FACTOR = 5;
/** Looks one style run may draw (stylepick: the writer takes 1–6; the tool and the matcher clamp to 2–6). The route
 *  screens at least this many directions (routes/comic.ts MAX_SCREENED_DIRECTIONS; comic.routes.test.ts pins it). */
export const MAX_STYLE_DIRECTIONS = 6;
const MIN_STYLE_COUNT = 2;
const DEFAULT_STYLE_DIRECTIONS = 3;
const MAX_PATCH_OPS = 200;
/**
 * Undoing a removed edition sends one `translation` op per line; an all-translation batch may be
 * this long (DOC_LIMITS.lines-sized editions undo in one tap instead of failing at 200).
 */
const MAX_TRANSLATION_PATCH_OPS = 2000;
/**
 * User reference photos lazily safety-checked before one render (safety.md §3.2; platform-paid,
 * ≈ $0.0012 each, once per photo — the verdict is stored). ≥ the largest model's reference total
 * (models.ts refs.total ≤ 16), so no attached unchecked upload ever skips the check; only an
 * unavailable classifier fails open (decisions-final #10).
 */
const MAX_LAZY_REF_CHECKS = 16;
/** Chips on one message (shared cap). */
const MAX_NEXT_STEPS = DOC_LIMITS.nextSteps;
/** Chips nextStepsFor() offers from doc state alone (a completion may prepend its own). */
const DOC_NEXT_STEPS = 4;

const TEXT_LIMIT = 4_000;
const LONG_TEXT_LIMIT = 200_000;

export const COMIC_KINDS: ComicKind[] = ['comic', 'manga', 'webtoon', 'strip', 'storybook'];
export const ASPECT_RATIOS: AspectRatio[] = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '1:4', '4:1', '1:8', '8:1'];
export const LETTERING_MODES: LetteringMode[] = ['overlay', 'in_art'];
export const COLOR_MODES: ColorMode[] = ['color', 'bw', 'limited'];
export const QUALITY_TIERS: QualityTier[] = ['draft', 'standard', 'pro'];
export const CONFIRM_POLICIES: ConfirmPolicy[] = ['always', 'big', 'never'];
export const PANEL_SIZES: PanelSize[] = ['small', 'medium', 'large', 'wide', 'tall', 'splash'];
export const SHOT_TYPES: ShotType[] = ['establishing', 'wide', 'full', 'medium', 'close_up', 'extreme_close_up', 'over_shoulder', 'insert', 'pov'];
export const LINE_KINDS: LineKind[] = ['speech', 'thought', 'caption', 'sfx', 'whisper', 'shout'];
const SPOKEN_KINDS = new Set<LineKind>(['speech', 'thought', 'whisper', 'shout']);
const CAST_TIERS = ['lead', 'support', 'extra'] as const;
const LOOK_FIELDS = ['summary', 'age', 'gender', 'build', 'face', 'hair', 'eyes', 'skin', 'outfit', 'palette', 'props', 'marks', 'species', 'markings'] as const;

// ── Small helpers ────────────────────────────────────────────────────────────

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
/** One-line text as it enters the doc or a prompt (P2-GATE L5): jsonb-safe (sanitize/text.ts), whitespace collapsed, clipped without splitting a pair. */
const clean = (value: unknown, max = TEXT_LIMIT): string =>
  typeof value === 'string' ? clipText(storableText(value).replace(/\s+/g, ' ').trim(), max) : '';
const round4 = (n: number) => Math.round(n * 10000) / 10000;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isBusy = (render?: RenderState) => render?.status === 'queued' || render?.status === 'rendering';
const badRequest = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });

/** A timer that can be cancelled (no dangling timeouts after a race is decided). */
const delay = (ms: number): { promise: Promise<'timeout'>; cancel: () => void } => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), Math.max(0, ms));
    (timer as { unref?: () => void }).unref?.();
  });
  return { promise, cancel: () => timer && clearTimeout(timer) };
};

/**
 * Run `fn` after any director turn that is still writing its reply, so background work that ends later (a render, a
 * style read the Director started) never lands above the message that started it. Bounded: never waits forever on a
 * lock. Not for work that holds the session's lock itself (a draft, a plan step): it would wait out the bound.
 */
export async function afterDirectorTurn(session: StudioSessionApi, fn: () => void): Promise<void> {
  const s = session as StudioSessionApi & { runExclusive?: <T>(work: () => Promise<T>) => Promise<T>; turnRunning?: boolean };
  if (typeof s.runExclusive !== 'function' || !s.turnRunning) return fn();
  let ran = false;
  const once = () => {
    if (ran) return;
    ran = true;
    fn();
  };
  const timer = delay(JOB_TIMINGS.turnLockWaitMs);
  await Promise.race([s.runExclusive(async () => once()), timer.promise.then(once)]);
  timer.cancel();
}

const asStudioError = (err: unknown, fallback = 'Something went wrong. Please try again.'): StudioError => {
  if (err instanceof StudioError) return err;
  logger.error('comic_job_unexpected_error', { message: (err as Error)?.message, stack: (err as Error)?.stack?.split('\n').slice(0, 4).join(' | ') });
  return new StudioError('INTERNAL', fallback, { status: 500, cause: err });
};

export const noticeCard = (tone: 'info' | 'warn' | 'error' | 'success', text: string): Card => ({
  type: 'notice',
  id: newId('card'),
  tone,
  text
});

/** An assistant message. `nextSteps` also fill the legacy string `suggestions` (old clients). */
const assistantMessage = (text: string, cards?: Card[], steps?: NextStep[] | string[]): Msg => {
  const list = (steps || []).slice(0, MAX_NEXT_STEPS);
  const objects = list.filter((s): s is NextStep => typeof s === 'object' && !!s);
  const labels = list.map((s) => (typeof s === 'string' ? s : s.label)).filter(Boolean);
  return {
    id: newId('msg'),
    role: 'assistant',
    text,
    at: Date.now(),
    ...(cards?.length ? { cards } : {}),
    ...(labels.length ? { suggestions: labels } : {}),
    ...(objects.length ? { nextSteps: objects } : {})
  };
};

/** Commit with an ops origin (undo attribution) and an optional undo label. */
const commitAs = (ctx: StudioContext, ops: DocOp[], origin?: OpsOrigin, label?: string): ComicDoc =>
  ctx.session.commit(ops, { ...(origin ? { origin } : {}), ...(label ? { label } : {}) });

/**
 * What a gate write does to its card's outcome stamp (settled cards, settle.md §5.6 / V.7): 'open' = a new gate (an
 * OPEN gate it replaces is stamped 'replaced'); 'reopen' = the approval is put back because its run never started, so
 * the stamp is cleared (it must never read "Approved"); 'close' = the gate closed, and how. Only the creator's own
 * Approve and "Not now" are `by: 'user'`: a close the studio made never reads as the user's "Not now".
 */
type GateWrite = { kind: 'open' } | { kind: 'reopen' } | { kind: 'close'; status: GateClosedStatus; by: 'user' | 'system' };

/**
 * Every gate write (SETTLE-SRV): the `gate` op and, in the same commit, the `message_patch` that stamps (or clears)
 * `closed` on the gate's card (shared/comic/settle.ts gateStampOps, ≤ about 120 bytes). A gate card the conversation
 * does not show yet (a director turn still collecting its cards) is simply not stamped. session.ts's expiry uses the
 * same stamp helper.
 */
function commitGate(ctx: StudioContext, gate: Gate, origin: OpsOrigin | undefined, write: GateWrite, extra: { ops?: DocOp[]; label?: string } = {}): ComicDoc {
  const doc = ctx.session.doc;
  const at = Date.now();
  const ops: DocOp[] = [{ op: 'gate', gate }, ...(extra.ops ?? [])];
  if (write.kind === 'open') {
    const prev = doc.gate;
    if (prev && prev.id !== gate.id && prev.status === 'open') ops.push(...gateStampOps(doc, prev.id, gateClosedFor(prev, 'replaced', 'system', at)));
  } else {
    ops.push(...gateStampOps(doc, gate.id, write.kind === 'reopen' ? null : gateClosedFor(gate, write.status, write.by, at)));
  }
  return commitAs(ctx, ops, origin, extra.label);
}

/** The live status line. `cost` = the Free / AI / Image badge (an image draw, a writer or vision call, or free software work). */
const activity = (ctx: StudioContext, label: string, cost?: 'free' | 'text' | 'image') => {
  const id = newId('act');
  let words = label;
  ctx.session.emit({ type: 'activity', id, label, phase: 'start', ...(cost ? { cost } : {}) });
  let ended = false;
  const end = (ok: boolean) => {
    if (ended) return;
    ended = true;
    ctx.session.emit({ type: 'activity', id, label: words, phase: 'end', ok, ...(cost ? { cost } : {}) });
  };
  /** The same line with new words ("Writing page 4 of 12"): one step, never a second line. */
  end.say = (next: string) => {
    if (ended || next === words) return;
    words = next;
    ctx.session.emit({ type: 'activity', id, label: next, phase: 'start', ...(cost ? { cost } : {}) });
  };
  return end;
};

/** Prices in this user's terms: governed users (not admin, not their own key) read "≈2% of your usage", never dollars. */
const costOf = (ctx: StudioContext): CostFormatter => costFormatterFor(ctx);

/**
 * The safety net on every message a job commits: a governed user never reads a dollar amount
 * (any template that still says "$0.05" is reworded); notice cards are reworded the same way.
 */
const governMsg = (ctx: StudioContext, msg: Msg): Msg => {
  const view = costViewFor(ctx.caps);
  if (!view.governed) return msg;
  const cards = msg.cards?.map((c) => governCard(c, view));
  return { ...msg, text: governDollars(msg.text, view), ...(cards ? { cards } : {}) };
};

/**
 * Which transport an image model will use with these keys — the image client's OWN choice
 * (pickImageRoute), never a second opinion: the billing reserve is made for this route, so a
 * user's own Gemini key draws AND is billed as their own key (BYOK never touches usage), while
 * the platform key is reserved against usage. Null when no key reaches the model.
 */
export const imageRouteFor = (spec: ImageModelSpec, keys: StudioKeys): { route: ImageRoute; model: string; byok: boolean } | null => {
  try {
    const picked = pickImageRoute(spec, keys);
    return { route: picked.route, model: picked.model, byok: picked.key.byok };
  } catch (err) {
    if (err instanceof StudioError && err.code === 'NO_IMAGE_KEY') return null;
    throw err;
  }
};

/**
 * Whether spend runs on the user's own key at the keys level (OpenRouter preferred, else Gemini) — what
 * caps, the cost view and text quotes follow (text routes are OpenRouter-first). An own Gemini key beside
 * the platform OpenRouter key is NOT byok here: that user's text and OpenRouter-only images still draw on
 * usage. Whether one IMAGE spend runs on their own key is imageRouteFor(spec, keys).byok.
 */
export const spendIsByok = (keys: StudioKeys): boolean =>
  keys.openrouter?.key ? Boolean(keys.openrouter.byok) : Boolean(keys.gemini?.byok);

/** BYOK-ness of an image spend: the key of the route that will draw ITS model (an OpenRouter-only model stays platform spend for an own-Gemini-key user). */
const imageSpendIsByok = (doc: ComicDoc, action: GatedSpend, keys: StudioKeys): boolean =>
  imageRouteFor(modelLabel(doc, describeSpend(doc, action).kind).spec, keys)?.byok ?? spendIsByok(keys);

/**
 * BYOK-ness of a spend action for the key that will run it — what its gate was quoted with, so an approval
 * re-prices like with like: the page re-check is one vision TEXT call (startRecheck prices it on the vision
 * route's key; text routes are OpenRouter-first), everything else is an image drawn on its model's route.
 */
export const spendActionIsByok = (doc: ComicDoc, action: GatedSpend, keys: StudioKeys): boolean =>
  action.type === 'recheck_page'
    ? (resolveTextRoute('vision', keys)?.key.byok ?? spendIsByok(keys))
    : action.type === 'enrich_pages'
      ? spendIsByok(keys) // a writer (text) call: text routes are OpenRouter-first
      : imageSpendIsByok(doc, action, keys);

/** Spend in the same unit as estimates: provider cost, plus platform markup unless BYOK. */
const chargedUsd = (providerUsd: number, byok: boolean) => round4(Math.max(0, providerUsd) * (byok ? 1 : PLATFORM_MARKUP));

const imageOperation: Record<AnyImageJobKind, string> = {
  style_option: 'comic.image.style',
  sheet: 'comic.image.sheet',
  place: 'comic.image.sheet',
  page: 'comic.image.page',
  edit: 'comic.image.edit',
  cover: 'comic.image.cover',
  // Ship 2 (pro plan §4.4): one panel of a page drawn again (fix_panel), billed and observed as its own operation.
  panel: 'comic.image.panel'
};

// ── Image-model lock (models.md §3) ──────────────────────────────────────────

/** models.md §3.4 codes. */
export const MODEL_LOCKED: StudioErrorCode = MODEL_LOCKED_CODE;
export const RUN_ACTIVE: StudioErrorCode = 'RUN_ACTIVE';

// ── Ship 2 actions (pro plan §5.3) ───────────────────────────────────────────
//
// The action shapes live in shared/comic/ops.ts (StudioAction / SpendAction) and doc.ts names them in
// SPEND_ACTION_TYPES / NON_SPEND_ACTION_TYPES, so a client may send them and the action registry lists their handlers.
// Re-exported here for the runner's importers (actions/panelFix.ts, actions/consistency.ts).

export type {
  ApplyFindingAction,
  EnrichPagesAction,
  FixPanelAction,
  FixPanelMode,
  FlattenPageAction,
  PanelizePageAction,
  RebindPanelsAction
} from '../../../shared/comic/ops.js';
export type ProSpendAction = FixPanelAction | EnrichPagesAction;
export type ProPageAction = ProSpendAction | PanelizePageAction | RebindPanelsAction | ApplyFindingAction | FlattenPageAction;
/** Every spend the gate handles: the SpendActions, Ship 2's included. */
export type GatedSpend = SpendAction | ProSpendAction;

export const PRO_SPEND_ACTION_TYPES: ReadonlySet<string> = new Set(['fix_panel', 'enrich_pages']);
export const PRO_FREE_ACTION_TYPES: ReadonlySet<string> = new Set(['panelize_page', 'rebind_panels', 'apply_finding', 'flatten_page']);

export const isProSpendAction = (action: unknown): action is ProSpendAction =>
  !!action && typeof action === 'object' && PRO_SPEND_ACTION_TYPES.has(String((action as { type?: unknown }).type));
/** A spend action of either kind (the gate, approvals and quotes treat them alike). */
export const isGatedSpend = (action: unknown): action is GatedSpend =>
  !!action && typeof action === 'object' && (isSpendAction(action as StudioAction) || isProSpendAction(action));

/** render_pages as the run reads it (followFrames: Ship 2's "Redraw with my layout"). */
type RenderPagesRun = Extract<SpendAction, { type: 'render_pages' }>;
/** edit_page as the run reads it (pasteBack: Ship 2's region paste-back, the default whenever a region is marked). */
type EditPageRun = Extract<SpendAction, { type: 'edit_page' }>;

/**
 * The comic's image-model lock (lockOf) and the registry id a lock names (lockedSpecId): one implementation in
 * shared/comic/modelLock.ts, shared with the quotes (plan.ts) and the Model Lab, re-exported here for the runner's
 * importers.
 */
export { lockOf, lockedSpecId };

/** What a run pins at its start (models.md §3.4 item 4): the tier (resolution), the pre-lock override and the lock. */
export interface RunPin extends Pick<Settings, 'quality' | 'imageModelOverride'> {
  lock?: ImageModelLock;
}

export const runPinOf = (doc: ComicDoc): RunPin => {
  const lock = lockOf(doc);
  return { quality: doc.settings.quality, imageModelOverride: doc.settings.imageModelOverride, ...(lock ? { lock } : {}) };
};

/**
 * models.md §3.4 item 1: every image job resolves through the lock. With a lock the spec is the locked model for
 * EVERY kind (style swatches included) and the tier only picks the resolution; before the lock the tier preset or
 * the override decides (swatches stay on the cheap style model and never lock).
 */
export const resolveJobFor = (pin: RunPin, kind: ImageJobKind) => resolveImageJob(kind, pin.quality, pin.imageModelOverride, pin.lock);

/** The override that makes the shared quote helpers (override-only) price exactly what resolveJobFor draws. */
const quoteOverride = (pin: RunPin): string | undefined => pin.lock?.modelId ?? pin.imageModelOverride;

/** models.md §3.6 H, exact copy. */
export const modelUnavailableText = (model: string, reason: string): string =>
  `${model} isn't available for this comic right now (${reason.replace(/[.\s]+$/, '')}). Nothing was drawn. You can wait, or switch models. Switching can affect consistency.`;

/** Said once when a comic starts on the everyday model before the newest one. */
export const steppedBackText = (newest: string, used: string): string =>
  `${newest} isn't available with this key yet, so this comic is drawn with ${used}. It costs no more.`;

/** The same for a run of style tests in a comic whose pages are drawn with another model: only the tests moved. */
export const swatchSteppedBackText = (newest: string, used: string): string =>
  `${newest} isn't available with this key yet, so the looks are drawn with ${used}. They cost no more, and your comic keeps its own model.`;

/** The chip under G and H: opens the picker (changing still needs the confirm). */
export const SEE_OTHER_MODELS_STEP: NextStep = { label: 'See other models', client: { type: 'open_model_picker' } };

// ── Real prices (models.md §2.3) ─────────────────────────────────────────────

const priceBooks = new WeakMap<StudioContext, Promise<PriceBook>>();

/**
 * The PriceBook for this request (memoised per request context): live OpenRouter list prices and this user's
 * observed costs (createPriceBook: bounded wait, never throws), else the registry's dated price list.
 */
export const priceBookFor = (ctx: StudioContext): Promise<PriceBook> => {
  let book = priceBooks.get(ctx);
  if (!book) {
    const own = ctx.prices;
    book = Promise.resolve()
      .then(() => (own ? own() : createPriceBook({ userId: ctx.userId })))
      .catch((err: unknown) => {
        logger.warn('comic_price_book_unavailable', { message: (err as Error)?.message });
        return registryPriceBook();
      });
    priceBooks.set(ctx, book);
  }
  return book;
};

/** How long a FREE action (pick a style, restore a version, plan) waits for real prices for its chips. */
const CHIP_PRICES_WAIT_MS = 800;

/**
 * The request's PriceBook if it is ready within `ms` (else undefined: the chips quote the registry list, and a tap
 * whose real price outgrew that quote gets a fresh real-price gate). Free actions never stall on a cold catalog.
 */
export const priceBookWithin = async (ctx: StudioContext, ms = CHIP_PRICES_WAIT_MS): Promise<PriceBook | undefined> => {
  const timer = delay(ms);
  try {
    const won = await Promise.race([priceBookFor(ctx), timer.promise]);
    return won === 'timeout' ? undefined : won;
  } finally {
    timer.cancel();
  }
};

/**
 * The request's text rates (planning, style directions, translation) without waiting on the image catalog: they have
 * their own in-memory source (models/textRates.ts, bounded at TEXT_RATES_WAIT_MS) — the very call the price sheet and
 * the translation quote route make — so a gate or a budget check on a cold catalog quotes the rate the button showed,
 * never the floor in its place. A request handed its own book (ctx.prices) reads that book's rates. Never throws.
 */
export const textRatesWithin = async (ctx: StudioContext): Promise<TextRates> => {
  try {
    if (ctx.prices) return textRatesOf(await priceBookFor(ctx));
    return await textRateSource().forUser(ctx.userId, { maxWaitMs: TEXT_RATES_WAIT_MS });
  } catch (err) {
    logger.warn('comic_text_rates_fallback', { message: (err as Error)?.message });
    return FLOOR_TEXT_RATES;
  }
};

/** "your recent real costs" / "OpenRouter's current price" — the basis of a quote above the price list (no dollars). */
const basisPhrase = (prices: PriceBook | undefined, pin: RunPin, kind: ImageJobKind): string | null => {
  const quote = (prices as Partial<ServerPriceBook> | undefined)?.quote;
  if (typeof quote !== 'function') return null;
  try {
    const { spec, resolution } = resolveJobFor(pin, kind);
    const detail = quote(spec.id, resolution, kind).basisDetail;
    if (detail.source === 'observed') return detail.scope === 'platform' ? "DreamStream creators' recent real costs" : 'your recent real costs';
    if (detail.source === 'list') return "OpenRouter's current price";
  } catch {
    /* no phrase */
  }
  return null;
};

// ── Per-project image concurrency ────────────────────────────────────────────

class Semaphore {
  private active = 0;
  private readonly waiters: { resolve: () => void; reject: (err: unknown) => void }[] = [];

  constructor(private readonly size: number) {}

  async acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) throw new StudioError('CANCELLED', 'Cancelled.', { status: 499 });
    if (this.active < this.size) {
      this.active += 1;
      return this.releaser();
    }
    await new Promise<void>((resolve, reject) => {
      const waiter = {
        resolve: () => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        },
        reject
      };
      const onAbort = () => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new StudioError('CANCELLED', 'Cancelled.', { status: 499 }));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiters.push(waiter);
    });
    return this.releaser();
  }

  private releaser(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      if (next) next.resolve();
      else this.active = Math.max(0, this.active - 1);
    };
  }
}

const imageSlots = new WeakMap<StudioSessionApi, Semaphore>();
const slotsFor = (session: StudioSessionApi) => {
  let s = imageSlots.get(session);
  if (!s) {
    s = new Semaphore(MAX_PARALLEL_IMAGES);
    imageSlots.set(session, s);
  }
  return s;
};

/** Identical image jobs drawing right now, per project (R7). */
const inflightJobs = new WeakMap<StudioSessionApi, InflightJobs>();
const inflightFor = (session: StudioSessionApi) => {
  let s = inflightJobs.get(session);
  if (!s) {
    s = new InflightJobs();
    inflightJobs.set(session, s);
  }
  return s;
};

// Spend a run has committed to but not yet landed. The budget gate adds this so two
// back-to-back requests on the single-threaded server each see the other's reservation
// (otherwise concurrent runs each quote against a stale `doc.spend.totalUsd` and overshoot).
const pendingSpend = new WeakMap<StudioSessionApi, number>();
/** Spend reserved by runs still under way on this session (budget checks count it). */
export const pendingUsdOf = (s: StudioSessionApi) => pendingSpend.get(s) || 0;
const addPending = (s: StudioSessionApi, delta: number) => pendingSpend.set(s, Math.max(0, round4(pendingUsdOf(s) + delta)));
/**
 * Hold `usd` as spend under way on this session until the returned release runs (once): the budget gate and the
 * balance check of any other spend count it meanwhile (a handmade read, whose spend lands only when it ends).
 */
export const holdPendingSpend = (s: StudioSessionApi, usd: number): (() => void) => {
  const held = Math.max(0, usd || 0);
  addPending(s, held);
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    addPending(s, -held);
  };
};

/**
 * The writer's spend under way while a Director draft plans (code-server-draft-hold-parallel): what its settled calls
 * cost (the tracker) plus every call still in flight at its upper bound. The writer runs chunks in parallel, so each
 * call holds its own bound and releases only that one; the holds add up instead of the last call overwriting the rest.
 * A call the comic's budget cannot cover (with everything else under way) is refused before it reserves.
 */
export function writerHolds(session: StudioSessionApi, tracker: Pick<TextSpendTracker, 'usd'>): { hold(callUsd: number): () => void; held(): number; close(): void } {
  let inFlight = 0;
  let held = 0;
  // Up to the next 1/10 000 of a dollar, after float noise (0.04 + 0.03 is 0.07, not 0.0701).
  const ceil4 = (n: number) => Math.ceil(Math.round(n * 1e8) / 1e4) / 1e4;
  const sync = () => {
    const next = ceil4(Math.max(0, tracker.usd) + inFlight);
    addPending(session, next - held);
    held = next;
  };
  return {
    hold(callUsd) {
      const call = ceil4(Math.max(0, Number.isFinite(callUsd) ? callUsd : 0));
      const cap = budgetOf(session.doc.settings);
      const next = ceil4(Math.max(0, tracker.usd) + inFlight + call);
      if (cap !== undefined && round4(session.doc.spend.totalUsd + pendingUsdOf(session) - held + next) > cap + 1e-9) {
        throw new StudioError('BUDGET_EXCEEDED', 'The remaining project budget cannot cover the next writer call.', { status: 402 });
      }
      inFlight = round4(inFlight + call);
      sync();
      let open = true;
      return () => {
        if (!open) return;
        open = false;
        inFlight = Math.max(0, round4(inFlight - call));
        sync();
      };
    },
    held: () => held,
    close() {
      if (held) addPending(session, -held);
      held = 0;
      inFlight = 0;
    }
  };
}

// The part of pendingSpend whose billing hold is already made: images on the wire (RenderRun.holdOnWire). The usage
// status a governed request reads already counts those holds (usage_budget_status inflight_usd), so the allowance
// balance check must not set them aside a second time. An own key's reading never includes calls still in flight.
const onWireSpend = new WeakMap<StudioSessionApi, number>();
const addOnWire = (s: StudioSessionApi, delta: number) => onWireSpend.set(s, Math.max(0, round4((onWireSpend.get(s) || 0) + delta)));

/**
 * What the balance check sets aside for what this comic is drawing right now (credit-safety.md §2): the whole held
 * quote for an own key; for DreamStream's allowance, only the part that has no billing hold yet.
 */
export const heldUsdFor = (s: StudioSessionApi, payer: { byok: boolean }): number =>
  payer.byok ? pendingUsdOf(s) : Math.max(0, round4(pendingUsdOf(s) - (onWireSpend.get(s) || 0)));

// ── Billed text calls ────────────────────────────────────────────────────────

export interface TextSpendTracker {
  /** Charged USD (markup applied unless BYOK). */
  usd: number;
  estimated: boolean;
  byok: boolean;
  calls: number;
  model?: string;
}

export const newTextSpendTracker = (): TextSpendTracker => ({ usd: 0, estimated: false, byok: false, calls: 0 });

const textOf = (messages: ChatMessage[]) => {
  let imageChars = 0;
  let chars = 0;
  let images = 0;
  for (const m of messages) {
    if (typeof m.content === 'string') chars += m.content.length;
    else for (const part of m.content || []) {
      if (part.type === 'text') chars += part.text.length;
      else {
        images++;
        imageChars += part.image_url.url.length;
      }
    }
    if (m.tool_calls) chars += JSON.stringify(m.tool_calls).length;
  }
  return { chars, images, bytes: chars * 2 + imageChars };
};

/** Generic per-1M prices when a model is not in the price table (keeps estimates honest, never $0). */
const UNKNOWN_TEXT_PRICE = { input: 1, output: 5 };

/**
 * An LlmClient that reserves/settles platform billing around every call and accumulates
 * the charged cost in `tracker` (estimated from tokens when the provider reports none).
 */
export function billedLlm(
  ctx: StudioContext,
  args: {
    stage: SpendKind;
    operation: string;
    tracker: TextSpendTracker;
    /**
     * A Director draft's writer: `assertActive` throws once the draft moved on; `hold(callUsd)` sets this one call's
     * upper bound aside as spend under way (throws when the budget cannot cover it) and returns its release, which runs
     * once the call settled or failed. Parallel calls each hold their own bound, so the holds add up.
     */
    draft?: { assertActive(): void; hold(callUsd: number): () => void };
    textOp?: TextOpTag;
  }
): LlmClient {
  return {
    complete(req) {
      const size = textOf(req.messages);
      const signal = req.signal ?? ctx.signal;
      const route = resolveTextRoute(req.role, ctx.keys);
      return comicTextCapacity.run(ctx.userId, signal, () => metered(req, size, route, signal), { bytes: size.bytes, ownKey: route?.key.byok });
    }
  };

  async function metered(req: Parameters<LlmClient['complete']>[0], size: ReturnType<typeof textOf>, route: ReturnType<typeof resolveTextRoute>, signal?: AbortSignal) {
      // Cancelled before we even reserved: nothing to bill or release.
      if (signal?.aborted) throw new StudioError('CANCELLED', 'Cancelled.', { status: 499 });
      // Images: the request's own hint (imageTokensFor on its model) when it has one, else the old flat 1100 each.
      const imageTokens = size.images && typeof req.imageTokens === 'number' && Number.isFinite(req.imageTokens) && req.imageTokens > 0 ? Math.ceil(req.imageTokens) : size.images * 1100;
      const approxPrompt = Math.ceil(size.chars / 4) + imageTokens;
      let releaseHold: (() => void) | undefined;
      if (args.draft) {
        args.draft.assertActive();
        const output = req.maxTokens || 2000;
        const unknown = (approxPrompt * UNKNOWN_TEXT_PRICE.input + output * UNKNOWN_TEXT_PRICE.output) / 1_000_000;
        const chain = route?.models?.length ? route.models : [route?.model ?? ''];
        const upper = Math.max(...chain.map(model => estimateTextCostUsd(model, approxPrompt, output) ?? unknown));
        releaseHold = args.draft.hold(upper * (route?.key.byok ? 1 : PLATFORM_MARKUP));
      }
      try {
        return await billedCall(req, size, route, signal, approxPrompt);
      } finally {
        // This call's own hold goes once its spend is in the tracker (or it failed): what it cost now counts instead.
        releaseHold?.();
      }
  }

  async function billedCall(
    req: Parameters<LlmClient['complete']>[0],
    size: ReturnType<typeof textOf>,
    route: ReturnType<typeof resolveTextRoute>,
    signal: AbortSignal | undefined,
    approxPrompt: number
  ) {
      let reservation: BillingReservation | undefined;
      if (route) {
        const reserved = await ctx.billing.reserve({
          operation: args.operation,
          provider: route.route,
          model: route.model,
          // OpenRouter may serve any model of the chain: the hold is priced at the dearest.
          models: route.models,
          stage: args.stage,
          inputTokens: approxPrompt,
          outputTokens: req.maxTokens,
          // A repair round rides the same operation, marked: the observed rate is one pass's cost (models/textRates.ts).
          ...(args.textOp ? { textOp: req.repair ? { ...args.textOp, repair: true as const } : args.textOp } : {})
        });
        if (reserved.ok === false) throw new StudioError('BILLING_DENIED', reserved.message, { status: 402 });
        reservation = reserved.reservation;
        if (args.draft) {
          try {
            args.draft.assertActive();
          } catch (error) {
            await reservation.release('draft_changed_before_dispatch');
            throw error;
          }
        }
        // Cancelled while the reserve was in flight: release it — nothing was dispatched, so
        // billing the usual CANCELLED estimate here would be charging for a call never made.
        // (Nothing is awaited between here and llm.ts's own pre-dispatch abort check.)
        if (signal?.aborted) {
          await reservation.release('cancelled_before_dispatch');
          throw new StudioError('CANCELLED', 'Cancelled.', { status: 499 });
        }
      }
      let result: LlmResult;
      try {
        result = await ctx.llm.complete(req);
      } catch (err) {
        const code = err instanceof StudioError ? err.code : undefined;
        if (code === 'CANCELLED' || code === 'TIMEOUT') {
          // The upstream request is NOT aborted (the provider takes no signal) — it keeps
          // generating on our key after the caller gave up. Releasing here would let a
          // cancel-spam loop burn platform money with nothing ever counted, so bill a
          // conservative estimate (prompt + half the output budget) instead.
          const outputGuess = Math.ceil((req.maxTokens || 2000) / 2);
          const providerGuess =
            (route && estimateTextCostUsd(route.model, approxPrompt, outputGuess)) ??
            (approxPrompt * UNKNOWN_TEXT_PRICE.input + outputGuess * UNKNOWN_TEXT_PRICE.output) / 1_000_000;
          await reservation?.settle({ costUsd: providerGuess, promptTokens: approxPrompt, completionTokens: outputGuess, estimated: true });
          if (route) {
            args.tracker.usd = round4(args.tracker.usd + chargedUsd(providerGuess, route.key.byok));
            args.tracker.byok = route.key.byok;
            args.tracker.estimated = true;
            args.tracker.calls += 1;
            args.tracker.model = route.model;
          }
        } else {
          await reservation?.release(String((err as Error)?.message || 'text_call_failed'));
        }
        throw err;
      }
      await reservation?.settle({ costUsd: result.costUsd, promptTokens: result.promptTokens, completionTokens: result.completionTokens });
      let provider = typeof result.costUsd === 'number' && Number.isFinite(result.costUsd) ? result.costUsd : undefined;
      if (provider === undefined) {
        const promptTokens = result.promptTokens ?? approxPrompt;
        const completionTokens = result.completionTokens ?? Math.ceil(((result.text || '').length + JSON.stringify(result.toolCalls || []).length) / 4);
        provider =
          estimateTextCostUsd(result.model || route?.model || '', promptTokens, completionTokens) ??
          (promptTokens * UNKNOWN_TEXT_PRICE.input + completionTokens * UNKNOWN_TEXT_PRICE.output) / 1_000_000;
        args.tracker.estimated = true;
      }
      args.tracker.usd = round4(args.tracker.usd + chargedUsd(provider, result.byok));
      args.tracker.byok = result.byok;
      args.tracker.calls += 1;
      args.tracker.model = result.model || args.tracker.model;
      return result;
  }
}

/** Commit one spend entry for a text tracker (no-op when nothing was called). */
export const recordTextSpend = (ctx: StudioContext, tracker: TextSpendTracker, kind: SpendKind, label: string): void => {
  if (!tracker.calls) return;
  ctx.session.commit(
    [
      {
        op: 'spend',
        entry: {
          id: newId('sp'),
          at: Date.now(),
          kind,
          label,
          usd: tracker.usd,
          ...(tracker.model ? { model: tracker.model } : {}),
          byok: tracker.byok,
          estimated: tracker.estimated
        }
      }
    ],
    { origin: 'job' }
  );
};

// ── Targets ──────────────────────────────────────────────────────────────────

/** Lead/support characters (and anyone explicitly requested) whose sheet must be drawn. */
const needsSheet = (c: Character) => c.tier !== 'extra' && c.sheet.status !== 'ready' && !isBusy(c.sheet);

/**
 * Pages a render_pages action draws. Without `force` never a ready, current page (R1):
 * only undrawn, failed and out-of-date pages with panels, never busy ones (shared plan.ts).
 */
export const pageTargets = (doc: ComicDoc, action: { pageIds?: string[]; force?: boolean }): Page[] => planPageTargets(doc, action);

/** Lead/support cast appearing on these pages that has no usable sheet yet (shared plan.ts: the chat card quotes the same). */
export const missingSheetsFor = (doc: ComicDoc, pages: Page[]): Character[] => planMissingSheets(doc, pages);

// ── The plan-fit gate ("Render all" holds back overfull pages; plan §4.1, decision PD-1) ──

type RenderPagesAction = Extract<SpendAction, { type: 'render_pages' }>;

/**
 * The gate applies to "Render all" only: render_pages with no explicit pageIds and no force. An explicit page draw
 * or a forced new take is what the user priced and approved for that page, so it passes through unchanged.
 */
export const planGateApplies = (action: Pick<RenderPagesAction, 'pageIds' | 'force'>): boolean => !action.force && !(Array.isArray(action.pageIds) && action.pageIds.length);

/** The plan check for a "Render all" (null when the gate does not apply). Pure; drawOverfull is sanitized here. */
export const renderAllGate = (doc: ComicDoc, action: RenderPagesAction): PlanGateResult | null =>
  planGateApplies(action) ? planCheckGate(doc, pageTargets(doc, action).map((p) => p.id), sanitizeDrawOverfull(action.drawOverfull, doc)) : null;

/** The pages a render_pages action really draws: pageTargets minus the pages the plan-fit gate holds back. */
export const drawTargets = (doc: ComicDoc, action: RenderPagesAction): Page[] => {
  const pages = pageTargets(doc, action);
  const gate = renderAllGate(doc, action);
  if (!gate?.heldBack.length) return pages;
  const keep = new Set(gate.pageIds);
  return pages.filter((p) => keep.has(p.id));
};

/**
 * The free "Use the layout that fits" fix for a held-back page, applied the way the writer's validator applies it
 * (shared ops.layoutFixOps: the blueprint plus panel sizes that agree with it), or null. It is offered only when the
 * page prompt would really draw that blueprint (prompts.ts effectiveLayout rejects a layout whose sizes contradict it
 * and falls back to the old one) AND the page is no longer overfull on it — a fix that lets the gate through while the
 * page is drawn on the old, cramped layout would be a paid surprise. The page is undrawn or out of date already, so
 * nothing goes falsely stale.
 */
export const heldBackLayoutFixOps = (doc: ComicDoc, pageId: string, layout: string | undefined): DocOp[] | null => {
  const page = findPage(doc, pageId);
  if (!page || !layout) return null;
  const ops = layoutFixOps(doc, page, layout);
  if (!ops.length) return null;
  const fitted = ops.reduce(applyOp, doc);
  const fittedPage = findPage(fitted, pageId);
  if (!fittedPage || effectiveLayout(fittedPage, fitted.format) !== fittedPage.layout) return null;
  return checkPagePlan(fitted, fittedPage, { fixLayout: false }).state === 'overfull' ? null : ops;
};

/**
 * Fix chips for held-back pages, free first: "Use the layout that fits" (heldBackLayoutFixOps) and "Draw page N
 * anyway". Beside an open "Render all" gate (`pending`: the action that gate was raised for), "Draw anyway" is that
 * same Render all with the page added to drawOverfull (plan §4.1), re-quoted as a whole — a single-page draw there
 * would retire the gate and silently drop the other pages' approval. Elsewhere (the run started, or nothing else was
 * left to draw) it is that page alone, at its quote.
 */
const heldBackFixes = (doc: ComicDoc, heldBack: HeldBackPage[], byok: boolean, prices?: PriceBook, pending?: RenderPagesAction): NoticeFix[] => {
  const free: NoticeFix[] = [];
  const paid: NoticeFix[] = [];
  for (const h of heldBack.slice(0, 2)) {
    const ops = heldBackLayoutFixOps(doc, h.pageId, h.layoutFix);
    if (ops) {
      free.push({
        label: heldBack.length > 1 ? `Use the layout that fits page ${h.n}` : 'Use the layout that fits',
        free: true,
        action: { type: 'patch', ops }
      });
    }
    if (pending) {
      const anyway: SpendAction = {
        type: 'render_pages',
        drawOverfull: sanitizeDrawOverfull([...(pending.drawOverfull ?? []), h.pageId], doc),
        ...(pending.includeCover ? { includeCover: true } : {}),
        ...(pending.safe ? { safe: true } : {})
      };
      paid.push({ label: `Draw page ${h.n} anyway (with the rest)`, free: false, action: { ...anyway, quotedUsd: quoteOf(doc, anyway, byok, prices) } });
    } else {
      const anyway: SpendAction = { type: 'render_pages', pageIds: [h.pageId] };
      paid.push({ label: `Draw page ${h.n} anyway`, free: false, action: { ...anyway, quotedUsd: quoteOf(doc, anyway, byok, prices) } });
    }
  }
  return [...free, ...paid].slice(0, NOTICE_FIXES_MAX);
};

/** The director's line for held-back pages (a tool result, never shown as is). */
const heldBackNote = (gate: PlanGateResult): string =>
  `Held back (not drawn, not in this price): ${gate.heldBack.map((h) => `page ${h.n}`).join(', ')} — too many words for a panel. ` +
  'The notice offers the free fixes first (a layout that fits, split the page, move a line, make it a caption) or "Draw anyway". Tell the user in one line.';

/**
 * The notice card for held-back pages: the gate's sentence (or each page's own when one) with its fix chips.
 * `pending` = the "Render all" an open gate is waiting on (createGate), so "Draw anyway" extends that gate's run.
 */
const heldBackNotice = (doc: ComicDoc, gate: PlanGateResult, byok: boolean, prices?: PriceBook, pending?: RenderPagesAction): Card | null => {
  if (!gate.heldBack.length || !gate.notice) return null;
  const text = gate.heldBack.length === 1 ? gate.heldBack[0].text : gate.notice;
  const fixes = heldBackFixes(doc, gate.heldBack, byok, prices, pending);
  return { ...noticeCard('info', text), ...(fixes.length ? { fixes } : {}) };
};

export const sheetTargets = (
  doc: ComicDoc,
  action: { characterIds?: string[]; force?: boolean }
): { characters: Character[]; places: Place[] } => {
  const ids = Array.isArray(action.characterIds) && action.characterIds.length ? action.characterIds : null;
  if (!ids) return { characters: doc.cast.filter(needsSheet), places: [] };
  const wanted = (r: RenderState) => !isBusy(r) && (action.force || r.status !== 'ready');
  return {
    characters: doc.cast.filter((c) => ids.includes(c.id) && wanted(c.sheet)),
    places: doc.places.filter((p) => ids.includes(p.id) && wanted(p.sheet))
  };
};

/** Whether a render_pages `includeCover` draws the cover now (forced: any idle cover; else undrawn or out of date). Never in a book without one. */
const coverWanted = (doc: ComicDoc, force?: boolean): boolean => (force ? doc.book?.cover !== 'none' && !isBusy(doc.cover.render) : coverNeedsDraw(doc));

// Count what the runner will actually draw: the named looks (presets first, then sanitized directions; invalid ones
// are dropped), else the asked count (2–6), else 3. Mirrors RenderRun.styleOptions.
const styleDirections = (action: Extract<SpendAction, { type: 'render_style_options' }>) => resolveStyleDirections(action);
/** "This page in 4 looks" draws that page once per look, so it is priced, sized, checked and access-checked as a page. */
const looksKind = (action: Extract<SpendAction, { type: 'render_style_options' }>): ImageJobKind => (action.pageId ? 'page' : 'style_option');
/** The looks the writer is asked for when none are named. */
const styleProposalCount = (action: Extract<SpendAction, { type: 'render_style_options' }>): number =>
  typeof action.count === 'number' && Number.isFinite(action.count)
    ? Math.min(MAX_STYLE_DIRECTIONS, Math.max(MIN_STYLE_COUNT, Math.round(action.count)))
    : DEFAULT_STYLE_DIRECTIONS;
const styleDirectionCount = (action: Extract<SpendAction, { type: 'render_style_options' }>) =>
  styleDirections(action).length || styleProposalCount(action);

/** The page re-check's display name (a vision text call, not an image model). */
export const RECHECK_MODEL_LABEL = 'Page check';

/**
 * Price image jobs on this doc's lock / tier / override with the one quote (shared/comic/models.ts estimateJobs, the
 * same call the client's buttons make): the registry list without a PriceBook, else its unit prices (live list or
 * observed median, never under list; models.md §2.3) + its QC for pages, edits and panels, × PLATFORM_MARKUP unless
 * BYOK. A unit the book cannot price falls back to the registry list.
 */
export const priceImageJobs = (
  doc: ComicDoc,
  jobs: { kind: ImageJobKind; count: number; label?: string }[],
  byok: boolean,
  prices?: PriceBook,
  pin: RunPin = runPinOf(doc),
  /** A directed redraw (a panel redraw that draws the person's picks): its check is the longer one (owner decision 15). */
  directed = false
): SpendEstimate =>
  estimateJobs(jobs, pin.quality, {
    override: pin.imageModelOverride,
    byok,
    ...(pin.lock ? { lock: pin.lock } : {}),
    ...(prices ? { prices } : {}),
    // A handmade book's page check reads the child's cover too, and a samples-led comic's reads the best drawing (one
    // more image either way): every checked image says so (plan.ts styleQcExtraUsd). A directed redraw's check also
    // reads the framing and acting (plan.ts directedQcExtraUsd: the client's panelJobUsd prices the same part).
    ...(directedQcExtraUsd(doc, directed) ? { qcExtraUsd: directedQcExtraUsd(doc, directed) } : {})
  });

/**
 * How a render_pages run treats consistency anchors (pro plan §4.2; B4 FIX note 2a): 'auto' with the
 * COMIC_CONSISTENCY_ANCHORS kinds and the layout guide flag — but only once the run really draws anchors first
 * (consistency/schedule.ts runDrawsAnchors) and unless the action says 'none'. Until then: undefined, today's run.
 */
export const anchorRunFor = (action: Pick<Extract<SpendAction, { type: 'render_pages' }>, 'anchors'>): AnchorRunOptions | undefined =>
  runDrawsAnchors() && action.anchors !== 'none'
    ? { mode: 'auto', kinds: anchorKindsFromFlag(process.env[ANCHORS_ENV]), layoutGuide: layoutGuideEnabled() }
    : undefined;

/** The shared render_pages quote this run is priced and drawn by (held-back pages out; anchors per anchorRunFor). */
const renderPagesQuote = (doc: ComicDoc, action: Extract<SpendAction, { type: 'render_pages' }>, byok: boolean, pin: RunPin = runPinOf(doc)) => {
  // One quote for the chat card, the board and the gate (shared/comic/plan.ts; plan.parity.test.ts). "Render all"
  // leaves held-back (overfull) pages out of the quote exactly as the run leaves them out (planCheckGate).
  const holdBack = planGateApplies(action) ? { holdBack: { drawOverfull: sanitizeDrawOverfull(action.drawOverfull, doc) } } : {};
  const anchors = anchorRunFor(action);
  return quoteRenderPages(doc, {
    pageIds: action.pageIds,
    force: action.force,
    includeCover: action.includeCover,
    byok,
    tier: pin.quality,
    modelOverride: quoteOverride(pin),
    ...holdBack,
    ...(anchors ? { anchors } : {})
  });
};

/**
 * A quote's anchor lines at real prices, by kind (B4 FIX note 2b; plan.anchors.parity.test.ts repriceAnchorLines):
 * 'sheet' as a character sheet job, 'place' / 'prop' as a 'place' job at ANCHOR_SHEET_RES, 'refs' as quoted.
 */
const repriceAnchorLines = (doc: ComicDoc, lines: AnchorQuoteLine[], byok: boolean, prices: PriceBook, pin: RunPin): { label: string; count: number; usd: number }[] => {
  const markup = byok ? 1 : PLATFORM_MARKUP;
  return lines.map((l) => {
    if (l.kind === 'sheet') return priceImageJobs(doc, [{ kind: 'sheet', count: l.count, label: l.label }], byok, prices, pin).lines[0] ?? { label: l.label, count: l.count, usd: 0 };
    if (l.kind === 'refs') return { label: l.label, count: l.count, usd: l.usd };
    return { label: l.label, count: l.count, usd: round4(anchorSheetUnitUsd(pin, prices) * l.count * markup) };
  });
};

/**
 * The model, resolution and list price of one place/prop anchor sheet (B4): a 'place' job at ANCHOR_SHEET_RES (nearest the
 * model supports). The quote prices place and prop lines with it, and RenderRun.anchorJobs draws them exactly so.
 */
export const anchorSheetJobFor = (pin: RunPin) => {
  const { spec } = resolveJobFor(pin, 'place');
  return { kind: 'place' as const, spec, resolution: nearestResolution(spec, ANCHOR_SHEET_RES) };
};
const anchorSheetUnitUsd = (pin: RunPin, prices?: PriceBook): number => {
  const { spec, resolution } = anchorSheetJobFor(pin);
  return jobUnitUsd(spec, resolution, 'place', prices);
};

/** VIS-3: the action fixes pinned spots on its page (ids of pins with words there). */
const pinsAsked = (doc: ComicDoc, action: { pageId: string; pins?: unknown }): boolean => {
  const page = Array.isArray(action.pins) && action.pins.length ? findPage(doc, action.pageId) : undefined;
  return !!page && pinIdsOn(page, action.pins).length > 0;
};

/** The panels a page-wide fix of pins touched (the pins' own panels). */
const spottedPanels = (doc: ComicDoc, job: ImageJob): string[] => {
  const page = job.target.kind === 'page' ? findPage(doc, job.target.id) : undefined;
  if (!page || !job.pins) return [];
  return [...new Set(pinsOf(page).filter((p) => job.pins!.ids.includes(p.id) && !!p.panelId).map((p) => p.panelId!))];
};

/**
 * VIS-4: `<panelId>:<castId>` of every POSE GUIDE a job really sent: a figure rendered from `__pose__:<panelId>:<castId>`
 * (attached as that path plus its key), or the person's own pose drawing (attached as its path).
 */
const posesSentOf = (page: Page, attached: readonly string[]): Set<string> => {
  const out = new Set<string>();
  for (const a of attached) {
    if (!a.startsWith(POSE_REFERENCE_PREFIX)) continue;
    const [panelId, castId] = a.slice(POSE_REFERENCE_PREFIX.length).split(':');
    if (panelId && castId) out.add(`${panelId}:${castId}`);
  }
  const paths = new Set(attached);
  for (const panel of page.panels) {
    for (const [castId, one] of Object.entries(panel.direction?.cast ?? {})) if (one.poseGuide?.guide && paths.has(one.poseGuide.guide)) out.add(`${panel.id}:${castId}`);
  }
  return out;
};

/**
 * VIS-3: the version's record of a pinned fix: how many spots, and how many of the person's doodles went with it and
 * were left out (no room, or not loadable). A panel redraw that also drew the person's picks keeps its 'direct' record
 * and gains the spots.
 */
const pinChangeOf = (pins: NonNullable<ImageJob['pins']>, compiled: CompiledImageJob, existing: VersionChange | undefined, panelIds: string[]): VersionChange => {
  const sent = compiled.references.filter((r) => /^SKETCH GUIDE\b/.test(r.label)).length;
  const dropped = Math.max(0, pins.guides - sent);
  return {
    ...(existing ?? { kind: 'pins' as const, ...(panelIds.length ? { panelIds } : {}) }),
    spots: pins.spots.length,
    ...(pins.guides ? { guidesSent: sent } : {}),
    ...(dropped ? { guidesDropped: dropped } : {}),
    // Guide pictures off (the kill switch, or the account no longer has them): the doodles waited; the Change card says so.
    ...(pins.held ? { guidesHeld: pins.held } : {})
  };
};

/**
 * Estimate for a spend action (counts what would actually be drawn now), on the comic's locked model. Registry
 * prices by default (what chips and the client quote with); with a PriceBook, real prices (gates, budget, run).
 */
export function estimateSpendAction(doc: ComicDoc, action: GatedSpend, byok: boolean, prices?: PriceBook): SpendEstimate {
  const pin = runPinOf(doc);
  // Ship 2 seams (pro plan §5.3): a panel fix prices its 'panel' jobs (actions/panelFix.ts: the locked model one tier
  // down + one check run); adding detail prices its writer pass (actions/consistency.ts). Same functions as their gates.
  // A fix of pinned spots is a directed one too (owner decision 15): its check is the longer one (VIS-3).
  if (action.type === 'fix_panel') return priceImageJobs(doc, fixPanelJobs(doc, action), byok, prices, pin, coversPlan(action) || pinsAsked(doc, action));
  if (action.type === 'edit_page' && pinsAsked(doc, action)) return priceImageJobs(doc, [{ kind: 'edit', count: 1, label: 'page edit' }], byok, prices, pin, true);
  if (action.type === 'enrich_pages') return enrichPagesQuote(doc, action, byok);
  if (action.type === 'render_pages') {
    const q = renderPagesQuote(doc, action, byok, pin);
    if (!prices) return { usd: q.usd, imageCount: q.imageCount, model: q.model, lines: q.lines };
    const priced = priceImageJobs(
      doc,
      [
        { kind: 'page', count: q.pageIds.length, label: 'pages' },
        { kind: 'sheet', count: q.sheetIds.length, label: 'character sheets' },
        { kind: 'cover', count: q.cover ? 1 : 0, label: 'cover' }
      ],
      byok,
      prices,
      pin
    );
    // Anchors (Ship 2, B4): the quote's anchor lines, re-priced by kind — never a fixed slice of `lines` (the base has
    // 0–3 lines). Absent until the run draws anchors (runDrawsAnchors), so today's quote is byte for byte unchanged.
    const anchorLines = q.anchors?.lines.length ? repriceAnchorLines(doc, q.anchors.lines, byok, prices, pin) : [];
    // Your drawings lead: their extra reference images, taken as quoted (the reference allowance; style-from-drawings.md),
    // ride the one "extra references" line with the anchors' (foldExtraRefs, as the client's quote does).
    const sampleLines = [...(q.samples ? [q.samples.line] : []), ...(q.cells ? [q.cells.line] : [])];
    if (!anchorLines.length && !sampleLines.length) return { usd: priced.usd, imageCount: q.imageCount, model: q.model, lines: priced.lines };
    const lines = foldExtraRefs([...priced.lines, ...anchorLines, ...sampleLines]);
    return { usd: round4(lines.reduce((sum, l) => sum + l.usd, 0)), imageCount: q.imageCount, model: q.model, lines };
  }
  if (action.type === 'recheck_page') {
    // TEXT-priced: one vision call re-reads the page (lettering.md §9), at the book's QC figure. No image is drawn. A
    // handmade book's check reads its cover too, and a comic the drawings lead reads the best drawing (letterPage): the
    // quote says so (plan.ts styleQcExtraUsd, the one rule).
    const usd = recheckQuoteUsd(byok, prices, styleQcExtraUsd(doc));
    return { usd, imageCount: 0, model: RECHECK_MODEL_LABEL, lines: [{ label: 'page re-check', count: 1, usd }] };
  }
  const jobs: { kind: ImageJobKind; count: number; label?: string }[] = [];
  switch (action.type) {
    case 'render_style_options':
      jobs.push({ kind: looksKind(action), count: styleDirectionCount(action), label: 'looks' });
      break;
    case 'render_sheets': {
      const { characters, places } = sheetTargets(doc, action);
      jobs.push({ kind: 'sheet', count: characters.length, label: 'character sheets' });
      jobs.push({ kind: 'place', count: places.length, label: 'location sheets' });
      break;
    }
    case 'edit_page':
      jobs.push({ kind: 'edit', count: 1, label: 'page edit' });
      break;
    case 'render_cover':
      jobs.push({ kind: 'cover', count: 1, label: 'cover' });
      break;
    default:
      break;
  }
  const est = priceImageJobs(doc, jobs, byok, prices, pin);
  // When no directions are passed the runner also makes a writer call to propose them; the
  // image-only estimate would understate the quote and the budget gate. Add that text line.
  if (action.type === 'render_style_options' && !styleDirections(action).length) {
    // Writer text spend for proposing style directions (shared with the client's StylePanel quote), at what it
    // really costs (the book's text rates, never under STYLE_DIRECTIONS_USD).
    const usd = styleDirectionsQuoteUsd(byok, prices);
    return { ...est, usd: round4(est.usd + usd), lines: [...est.lines, { label: 'choosing the looks', count: 1, usd }] };
  }
  return est;
}

export const budgetOf = (settings: Settings): number | undefined =>
  typeof settings.budgetUsd === 'number' && Number.isFinite(settings.budgetUsd) && settings.budgetUsd > 0 ? settings.budgetUsd : undefined;

/** Handmade Books: the paper-free sibling of one of a target's versions (current or in its history), if it has one. */
export const paperlessOf = (r: RenderState | undefined, path: string | undefined): string | undefined => {
  if (!r || !path) return undefined;
  if (r.asset?.path === path) return r.paperless;
  return r.history.find((v) => v.path === path)?.paperless;
};

/** No page of the project has ever been drawn (first_render guard). */
const neverDrawn = (doc: ComicDoc): boolean => doc.pages.every((p) => !p.render.asset && !p.render.history.length);

/** The refusal when a governed person asks to turn approvals off. */
export const NEVER_ASK_GOVERNED_TEXT = '“Never ask” isn’t available on DreamStream’s allowance: Comic Studio still asks before big steps.';
/** A young creator never turns asking off (KID-4, owner decision 4's spirit: every paid step waits for Make it!). */
export const NEVER_ASK_YOUNG_TEXT = '“Never ask” is off for young creators: Comic Studio always asks before it draws.';

/** Under "never ask", the most one director turn starts without asking before it asks anyway. */
export const NEVER_ASK_TURN_CEILING_USD = 5;

/** The confirm setting a spend is judged by (shared/comic/doc.ts: Settings reads the same rule). */
export { confirmPolicyFor };

/** Whether this request's person spends DreamStream's allowance (they never see $ and cannot turn approvals off). */
export const governedFor = (ctx: Pick<StudioContext, 'caps'>, opts?: Pick<RunActionOptions, 'caps'>): boolean => costViewFor(opts?.caps ?? ctx.caps).governed;
/**
 * Whether "Never ask" is off for this request's person: DreamStream's allowance (governedFor), or a young creator (always
 * asked before a spend, KID-4). Their stored 'never' reads as 'big' wherever a spend is judged (confirmPolicyFor).
 */
export const neverAskOffFor = (ctx: Pick<StudioContext, 'caps'>, opts?: Pick<RunActionOptions, 'caps'>): boolean =>
  governedFor(ctx, opts) || youngCreatorOf(opts?.caps ?? ctx.caps);

/** A confirmed spend whose fresh estimate outgrew the price on the chip/button (same tolerance as a gate). */
export const quoteIsStale = (quotedUsd: unknown, estimate: SpendEstimate): boolean =>
  typeof quotedUsd === 'number' && Number.isFinite(quotedUsd) && quotedUsd >= 0 && estimate.usd > quotedUsd * 1.15 + 0.01;

/**
 * Whether a spend must wait for the user, and why.
 * - `budget`: it would push the project past its budget cap (even when confirmed, unless the
 *   user approved going over).
 * - Confirmed spends (the user's own click or an approved gate) run.
 * - `forceGate`: a director guard. `redraw` and `policy` always stop (they replace paid work or
 *   honour a stale quote); `first_render` and `plan_review` stop under every confirm setting
 *   ("never ask" still shows the plan and the first drawing; tools.ts forcedGateReason leaves
 *   them out when the person said to skip review); `no_intent` is skipped under 'never'.
 * - render_pages from the director: `first_render` (nothing drawn yet, reviewFirstRender) and
 *   `plan_review` (the plan is still a draft), unless confirm is 'never' (there the director's
 *   forceGate carries them).
 * - else `policy` per the confirm setting; under 'never' once the turn passes
 *   NEVER_ASK_TURN_CEILING_USD. A governed person's stored 'never' is read as 'big' (confirmPolicyFor).
 */
export function gateDecision(
  doc: ComicDoc,
  estimate: SpendEstimate,
  confirmed: boolean,
  opts: {
    budgetApproved?: boolean;
    pendingUsd?: number;
    priorUsd?: number;
    forceGate?: Gate['reason'];
    /** The spend would replace a ready, current image (a director redraw always stops). */
    redraw?: boolean;
    action?: GatedSpend;
    /** "Never ask" is off for the person (neverAskOffFor: DreamStream's allowance, or a young creator). */
    governed?: boolean;
  } = {}
): Gate['reason'] | null {
  const budget = budgetOf(doc.settings);
  if (budget !== undefined && !opts.budgetApproved && round4(doc.spend.totalUsd + (opts.pendingUsd || 0) + estimate.usd) > budget + 1e-9) return 'budget';
  if (confirmed) return null;
  const policy = confirmPolicyFor(doc.settings, !!opts.governed);
  if (opts.forceGate) {
    if (opts.forceGate === 'redraw' || opts.forceGate === 'policy' || opts.forceGate === 'budget') return opts.forceGate;
    if (policy !== 'never' || opts.forceGate === 'first_render' || opts.forceGate === 'plan_review') return opts.forceGate;
  }
  if (opts.redraw) return 'redraw';
  if (opts.action?.type === 'render_pages' && policy !== 'never') {
    if (doc.settings.reviewFirstRender !== false && neverDrawn(doc)) return 'first_render';
    if (doc.planStatus === 'draft') return 'plan_review';
  }
  switch (policy) {
    case 'always':
      return 'policy';
    case 'never':
      // Nothing waits, up to a ceiling on what one director turn starts unasked (a runaway turn still stops).
      return round4((opts.priorUsd || 0) + estimate.usd) > NEVER_ASK_TURN_CEILING_USD ? 'policy' : null;
    case 'big':
    default:
      // 'big' weighs this spend against what the same director turn has already started
      // (priorUsd), so many individually-small spends can't add up past the threshold unseen.
      return round4((opts.priorUsd || 0) + estimate.usd) > (Number.isFinite(doc.settings.bigSpendUsd) ? doc.settings.bigSpendUsd : 0.5) ? 'policy' : null;
  }
}

/**
 * A direct ask that must still wait for Approve: confirm 'always', or this spend with what the same turn already
 * started passes the big-spend line (default $0.50). Under confirm 'never' nothing waits (budgets still apply); a
 * governed person's stored 'never' is read as 'big' (confirmPolicyFor).
 */
export const directAskWaits = (doc: ComicDoc, estimate: SpendEstimate, priorUsd?: number, governed = false): boolean => {
  const policy = confirmPolicyFor(doc.settings, governed);
  if (policy === 'never') return false;
  if (policy === 'always') return true;
  const line = Number.isFinite(doc.settings.bigSpendUsd) ? doc.settings.bigSpendUsd : 0.5;
  return round4((priorUsd || 0) + estimate.usd) > line;
};

// ── Run options & outcomes ───────────────────────────────────────────────────

export interface RunActionOptions {
  /** The user explicitly asked for this spend (a UI click or an approved gate). */
  confirmed: boolean;
  /** Pro-tier spend is not allowed for this user; the message explains why (derived user text). */
  qualityDenied?: string;
  /** Approving a budget gate lets this one action go over the budget. */
  budgetApproved?: boolean;
  /** USD this director turn has already started without approval (for the per-turn 'big' gate). */
  priorUsd?: number;
  /** Director turns: cards (gate, live renders progress, breakdown, notices) go into the director's message. */
  collectCard?: (card: Card) => void;
  /**
   * What this user may do (contract §12.3). Absent ⇒ ctx.caps; when neither is given the
   * quality check falls back to `qualityDenied` (P2-SERVER makes this required once every
   * caller passes it).
   */
  caps?: StudioCaps;
  /** Director turns: next steps for the director's message. */
  collectNextSteps?: (steps: NextStep[]) => void;
  /** Force a gate even below bigSpendUsd (drawIntent 'none', first_render, plan_review, redraw). */
  forceGate?: Gate['reason'];
  /** A re-quote of an approval whose price moved: the old quote, so the new card says the price changed. */
  staleFrom?: number;
  /** Ops origin for session.commit (undo + "saved by software" attribution). Absent ⇒ 'director' when collecting, else none. */
  origin?: OpsOrigin;
  /**
   * When the person confirmed this work, for work that starts later than the confirm: the redraw a model switch chains
   * after its sheets, or a "Wait and retry" the server starts once the model is back (outageWait.ts: the moment the person
   * asked to wait; a tab opened before that change may still re-send one with `confirmedAgoMs`). Every message the action and
   * its run post carries it as Msg.runAt, so they never move the chat past a question asked since (settle.ts movesOn).
   * Absent: a run's messages carry the run's own start; an action's own answer is a plain turn.
   */
  runAt?: number;
  /**
   * The sheets run of a model switch with "redraw everything": the switch starts the pages and cover itself once the
   * sheets are ready (actions/models.ts chainAfterSheets), so this run does not offer them (switchRedrawLeftStep).
   */
  chained?: boolean;
  /**
   * A step of an approved plan of work (workPlan.ts): its messages offer no next steps of their own, since the plan
   * carries on with its next step (safety, outage and credit chips still ride on it).
   */
  planStep?: boolean;
  /**
   * The Stop this work answers to, when it is not the session's abort as the work starts: each step of an approved plan
   * of work runs under the plan's own (workPlan.ts runRow), so a Director turn that ran meanwhile (a note sent while the
   * plan draws) and its Stop never stop the plan's next step. Absent: the session's abort as the work starts.
   */
  signal?: AbortSignal;
}

/** The message as background work confirmed at `opts.runAt` posts it (unchanged without one). */
const stampRunAt = (opts: Pick<RunActionOptions, 'runAt'>, msg: Msg): Msg =>
  typeof opts.runAt === 'number' && Number.isFinite(opts.runAt) ? { ...msg, runAt: opts.runAt } : msg;

export type ActionOutcome =
  /** `gate`: a page plan that is done and waits, quoted, on its own plan card (quotePlan). `wroteUsd`: what the writer
   *  cost just now, for the one line a Director turn says it in. */
  | { status: 'done'; message: string; nextSteps?: NextStep[]; gate?: Gate; wroteUsd?: number }
  | { status: 'started'; message: string; estimate: SpendEstimate }
  | { status: 'gated'; message: string; gate: Gate }
  | {
      status: 'blocked';
      message: string;
      /** The same for the person, where `message` is written for the Director: what a tap shows. */
      say?: string;
      code?: StudioErrorCode;
      /** change_image_model: the server's fresh redraw quote when the confirmed one drifted (nothing was changed). */
      requote?: { usd: number | null; quotedUsd: number; lines: { label: string; count: number; usd: number | null }[] };
      /** plan_pages: the question before written pages are written again (its one button is on the card): how many pages it
       *  would write, how many the comic has, and the price on the button. */
      replace?: { pages: number; from: number; usd: number };
    }
  /** Everything requested is already ready and fresh ($0). */
  | { status: 'nothing'; message: string; nextSteps: NextStep[] };

export interface StartedAction {
  outcome: ActionOutcome;
  /** Settles when the background work (renders, QC) is finished. Never rejects. */
  done: Promise<void>;
  /**
   * A drawing run: whether it stopped on a key with no credit (its one `credit` card tells the whole story, so work
   * chained after it posts nothing more). Read once `done` settles.
   */
  stoppedOnCredit?: () => boolean;
  /**
   * Same hand (STY-3): the run stopped because page 1 missed the drawings in Exactly (its Style check card tells the
   * story; a plan pauses on it, 'style_check'). Read once `done` settles.
   */
  stoppedOnStyle?: () => boolean;
}

const finished = (outcome: ActionOutcome): StartedAction => ({ outcome, done: Promise.resolve() });

/** The caller's origin; a director turn (collecting cards) is 'director'; otherwise none (old callers). */
const originOf = (opts: Pick<RunActionOptions, 'origin' | 'collectCard'>): OpsOrigin | undefined => opts.origin ?? (opts.collectCard ? 'director' : undefined);

/** Deliver conversation cards (and chips): into the director's message when collecting, else as a new assistant message. */
const deliver = (ctx: StudioContext, opts: RunActionOptions, text: string, cards: Card[], steps?: NextStep[] | string[]) => {
  if (opts.collectCard) {
    cards.forEach((c) => opts.collectCard!(c));
    const objects = (steps || []).filter((s): s is NextStep => typeof s === 'object' && !!s);
    if (objects.length) opts.collectNextSteps?.(objects);
    return;
  }
  commitAs(ctx, [{ op: 'message', msg: stampRunAt(opts, governMsg(ctx, assistantMessage(text, cards, steps))) }], 'job');
};

/**
 * Commit `ops` and an assistant message in ONE batch (one rev bump), the message in this user's cost terms. A
 * director turn gets the cards and chips in its own message instead (the ops are committed on their own then).
 */
export const commitWithMessage = (ctx: StudioContext, opts: RunActionOptions, ops: DocOp[], text: string, cards: Card[], steps?: NextStep[], label?: string, closes = false): void => {
  if (opts.collectCard) {
    if (ops.length) commitAs(ctx, ops, originOf(opts), label);
    deliver(ctx, opts, text, cards, steps);
    return;
  }
  // The line that closes a plan (or says why it stopped) goes on in the message its last step wrote, while that is still
  // the newest one: a book approved once is told once, with its pictures and the next step in one place.
  const told = opts.origin === 'job' && !cards.length ? runMessage(ctx.session.doc, opts.runAt) : null;
  const drew = !!told?.cards?.some((c) => c.type === 'renders' && endsDrawing(ctx.session.doc, c.targets));
  const next = dedupeSteps([...(told?.nextSteps ?? []), ...(drew ? afterDrawingSteps(ctx.session.doc, steps ?? []) : (steps ?? []))]);
  // A finished book (`closes`) says so once: what each step drew and cost gives way to the line that says it all.
  const story = !told ? text : closes ? finishedStory(told.text, text) : `${told.text}\n\n${text}`;
  const own = governMsg(ctx, told ? assistantMessage(story, told.cards, next) : assistantMessage(text, cards, steps));
  commitAs(ctx, [...ops, { op: 'message', msg: stampRunAt(opts, told ? { ...own, id: told.id } : own) }], opts.origin ?? 'job', label);
};

/** A run whose reply closes with the drawn book's steps: it drew pages, or the cover that finished the book. */
const endsDrawing = (doc: ComicDoc, targets: readonly RenderTarget[]): boolean =>
  targets.some((t) => t.kind === 'page') || (targets.some((t) => t.kind === 'cover') && comicDone(doc));

/** A render run is under way for this comic: a target is queued or drawing, or a run still holds pending spend. */
export const hasActiveRun = (session: StudioSessionApi): boolean => {
  if (pendingUsdOf(session) > 0) return true;
  const doc = session.doc;
  return (
    doc.pages.some((p) => isBusy(p.render)) ||
    doc.cast.some((c) => isBusy(c.sheet)) ||
    doc.places.some((p) => isBusy(p.sheet)) ||
    isBusy(doc.cover.render) ||
    doc.style.options.some((o) => isBusy(o.render))
  );
};

/** The chip a budget-cap notice carries: opens this comic's settings at the budget cap (ClientAction open_settings). */
export const RAISE_BUDGET_STEP: NextStep = { label: 'Raise the budget', client: { type: 'open_settings', section: 'budget' } };

const blocked = (ctx: StudioContext, opts: RunActionOptions, message: string, tone: 'info' | 'warn' | 'error' = 'warn', steps?: NextStep[] | string[]) => {
  deliver(ctx, opts, message, [noticeCard(tone, message)], steps);
  return finished({ status: 'blocked', message });
};

// ── Public entry points ──────────────────────────────────────────────────────

/** Run an action to completion (renders included). Errors that prevent the action throw StudioError. */
export async function runAction(ctx: StudioContext, action: StudioAction, opts: RunActionOptions): Promise<void> {
  const started = await startAction(ctx, action, opts);
  await started.done;
}

/**
 * Validate, gate and start an action. Doc-only actions complete before this resolves;
 * spend actions resolve once they are gated/blocked or their targets are queued, with
 * `done` settling when the renders finish.
 *
 * Comic History (H2 wave note 1; required before COMIC_HISTORY=1): every commit the action makes, renders it starts in
 * the background included, carries it to the recorder (withHistoryAction: AsyncLocalStorage, no store call of its own),
 * so a UI-started plan_pages is the AI's, fix_panel names its panel and fit_render / relayout_balloons are the editor's.
 */
export async function startAction(ctx: StudioContext, action: StudioAction, opts: RunActionOptions): Promise<StartedAction> {
  return withHistoryAction(action, () => startActionScoped(ctx, action, opts));
}

async function startActionScoped(ctx: StudioContext, action: StudioAction, opts: RunActionOptions): Promise<StartedAction> {
  if (!action || typeof action !== 'object' || typeof (action as { type?: unknown }).type !== 'string') {
    throw badRequest('Unknown action.');
  }
  // PUB-2: a series is never planned, drawn or directed (sets/guard.ts).
  refuseSetDoc(ctx.session.doc);
  // Feature actions (contract §12.1) go through the registry; core types never do. Ship 2 (pro plan §5.3): fix_panel is
  // an image spend on the core pipeline (quote, gate, budget, lock, preflight, reservation); panelize_page,
  // rebind_panels, apply_finding, flatten_page and enrich_pages are registered handlers (enrich_pages through the gate).
  const handler = actionHandlerFor(action.type);
  if (handler) return runFeatureAction(ctx, handler, action, opts);
  if (isSpendAction(action)) return startSpend(ctx, action, opts);
  switch (action.type) {
    case 'approve_gate':
      return approveGate(ctx, action.gateId, opts);
    case 'decline_gate':
      return finished(declineGate(ctx, action.gateId, opts));
    case 'pick_style':
      return finished(pickStyle(ctx, action.optionId, opts, await priceBookWithin(ctx), action.switchFrom));
    case 'plan_pages':
      return finished(
        await planPages(
          ctx,
          {
            instructions: action.instructions,
            ...(action.pageCount !== undefined ? { pageCount: action.pageCount } : {}),
            // Only the question's own button names pages, or says yes to their price.
            ...(action.replaces === true ? { replaces: true as const, quotedUsd: action.quotedUsd, pageIds: action.pageIds, of: action.of } : {})
          },
          opts
        )
      );
    case 'restore_plan':
      return finished(await restorePlan(ctx, action.id, opts));
    case 'approve_plan':
      return finished(approvePlan(ctx, opts));
    case 'patch':
      return finished(applyPatch(ctx, action.ops, opts));
    case 'restore_render':
      return finished(restoreRender(ctx, action.target, action.path, opts, await priceBookWithin(ctx)));
    case 'relayout_balloons':
      return relayoutBalloons(ctx, action.pageId, opts, { useVision: action.useVision === true });
    case 'cancel':
      ctx.session.abort.abort();
      return finished({ status: 'done', message: 'Stopped. Anything already drawing will finish and be kept.' });
    default:
      throw badRequest(`Unknown action "${(action as { type: string }).type}".`);
  }
}

/** The optional pre-quote refusal of a handler (extensions.ts ActionHandler.unavailable); kept as a name for importers. */
export type PreQuoteCheck = Pick<ActionHandler, 'unavailable'>;

/** The refusal a handler gives before any quote, or null when it can run. */
const unavailableMessage = (handler: ActionHandler, ctx: StudioContext, action: StudioAction): string | null => {
  const message = handler.unavailable?.(ctx, action);
  return typeof message === 'string' && message.trim() ? message : null;
};

/** The same calm notice an inert stub gives (a card for the director, a message for a UI tap); `blocked`, NOT_AVAILABLE. */
const refuseUnavailable = (ctx: StudioContext, handler: ActionHandler, action: StudioAction, opts: RunActionOptions, message: string): Promise<StartedAction> =>
  notAvailableAction(action.type, handler.spend, message).run(ctx, action, opts);

/**
 * Run a registered feature action. Spend handlers with an estimate (translate) go through
 * estimate → gateDecision → run exactly like the core spends (a stale chip quote re-gates).
 * A handler that says it can't run (ActionHandler.unavailable) is refused first: no quote, no gate card, no spend.
 */
export async function runFeatureAction(ctx: StudioContext, handler: ActionHandler, action: StudioAction, opts: RunActionOptions): Promise<StartedAction> {
  const refusal = unavailableMessage(handler, ctx, action);
  if (refusal) return refuseUnavailable(ctx, handler, action, opts, refusal);
  // Ship 2's enrich_pages is a spend like translate (quoted, gated, re-gated on a stale quote).
  if (!handler.spend || !handler.estimate || !isGatedSpend(action)) return handler.run(ctx, action, opts);
  const estimate = await handler.estimate(ctx, action as SpendAction);
  const stale = opts.confirmed && quoteIsStale(action.quotedUsd, estimate);
  // A small direct ask (ActionHandler.directAsk) is its own confirmation only within the big-spend line and while the
  // person has not asked to approve every spend; past either it waits for the approval card like any other spend. A
  // step of something already approved (a plan of work's row, a draft's read: opts.planStep) was confirmed there.
  const governed = neverAskOffFor(ctx, opts);
  const asked = opts.confirmed && !stale && !(handler.directAsk && !opts.planStep && directAskWaits(ctx.session.doc, estimate, opts.priorUsd, governed));
  const reason = gateDecision(ctx.session.doc, estimate, asked, {
    budgetApproved: opts.budgetApproved,
    pendingUsd: pendingUsdOf(ctx.session),
    priorUsd: opts.priorUsd,
    forceGate: stale ? 'policy' : opts.forceGate,
    action,
    governed
  });
  if (reason) return createGate(ctx, action, estimate, reason, opts, { staleFrom: stale ? (action.quotedUsd as number) : opts.staleFrom });
  const short = await textCreditShort(ctx, opts, action, estimate);
  if (short) return short;
  return handler.run(ctx, action, opts);
}

/**
 * The balance check before an imageless paid step starts (translate, a page detail pass, the page re-check), on every
 * path that starts one: a direct ask (runFeatureAction, startRecheck) and an approval (approveGate). Text routes are
 * OpenRouter-first, so the payer is that key (or the allowance); what this comic is drawing right now is set aside
 * first. null = go (fits, or unknown).
 */
async function textCreditShort(ctx: StudioContext, opts: RunActionOptions, action: GatedSpend, estimate: SpendEstimate): Promise<StartedAction | null> {
  // A feature that pays on another route names its payer (the Table read records on the Gemini key).
  const handler = actionHandlerFor(action.type);
  const payer = handler?.payer ? handler.payer(ctx) : textPayerOf(ctx.keys);
  if (!payer || !(estimate.usd > 0)) return null;
  const budget = await creditBudgetFor(ctx, payer, { needUsd: estimate.usd, heldUsd: heldUsdFor(ctx.session, payer) });
  if (!budget.known || fitsBudget(budget, estimate.usd)) return null;
  return notEnoughCredit(ctx, opts, action, { plan: describeSpend(ctx.session.doc, action), byok: payer.byok, estimate }, budget);
}

/**
 * The balance check before the writer plans or rewrites pages (Plan the pages, the planning inside "Draft it for me",
 * revise_pages and a written new page): the same payer and set-aside as textCreditShort. A known shortfall writes
 * nothing and posts the one "Not enough credit" card; null = go (fits, or unknown).
 */
export async function planCreditShort(ctx: StudioContext, opts: RunActionOptions, step: { what: string; usd: number }): Promise<ActionOutcome | null> {
  const payer = textPayerOf(ctx.keys);
  if (!payer || !(step.usd > 0)) return null;
  const budget = await creditBudgetFor(ctx, payer, { needUsd: step.usd, heldUsd: heldUsdFor(ctx.session, payer) });
  if (!budget.known || fitsBudget(budget, step.usd)) return null;
  const words = shortCreditText(budget, step, costOf(ctx), undefined, { young: youngCreatorFor(ctx, ctx.session.doc) });
  deliver(ctx, opts, words.text, [shortCreditCard(budget, step)]);
  logger.info('comic_credit_short', { projectId: ctx.projectId, action: 'plan_pages', payer: budget.payer, fits: 0 });
  return { status: 'blocked', message: words.outcome, say: words.text, code: 'BILLING_DENIED' };
}

/**
 * A model switch with "redraw everything" whose pages never started (its sheets run stopped on a key with no credit,
 * actions/models.ts chainAfterSheets): once every drawn sheet and place is ready on the locked model, the run that drew
 * the last of them offers what the switch still owes, priced fresh: "Redraw 3 pages and the cover". Null otherwise
 * (no such switch, sheets still on the old model, or nothing left on it).
 */
export const switchRedrawLeftStep = (doc: ComicDoc, byok: boolean, prices: PriceBook | undefined, cost: CostFormatter): NextStep | null => {
  const lock = lockOf(doc);
  const change = lock?.changes?.[0];
  if (!lock || change?.redraw !== 'all' || lockedSpecId(change.to) !== lockedSpecId(lock.modelId)) return null;
  const modelId = lockedSpecId(lock.modelId);
  const onLock = (r: RenderState) => {
    const model = r.asset?.model ?? r.model;
    return r.status === 'ready' && !!r.asset && !!model && lockedSpecId(model) === modelId;
  };
  const drawn = (r: RenderState) => r.asset?.source === 'generated';
  if (doc.cast.some((c) => drawn(c.sheet) && !onLock(c.sheet)) || doc.places.some((p) => drawn(p.sheet) && !onLock(p.sheet))) return null;
  const pages = doc.pages.filter((p) => drawn(p.render) && !onLock(p.render) && !isBusy(p.render));
  const cover = drawn(doc.cover.render) && !onLock(doc.cover.render) && !isBusy(doc.cover.render);
  if (!pages.length && !cover) return null;
  const action: SpendAction = pages.length
    ? { type: 'render_pages', pageIds: pages.map((p) => p.id), force: true, ...(cover ? { includeCover: true } : {}) }
    : { type: 'render_cover' };
  const usd = estimateSpendAction(doc, action, byok, prices).usd;
  if (!(usd > 0)) return null;
  const what = [pages.length ? (pages.length === 1 ? '1 page' : `${pages.length} pages`) : '', cover ? 'the cover' : ''].filter(Boolean).join(' and ');
  return { label: `Redraw ${what} · ${cost.approx(usd)}`, action: { ...action, quotedUsd: usd }, usd };
};

/** Who is patching, for the feature sanitizers (§12.1 SanitizeCtx). */
export const sanitizeCtxFor = (ctx: StudioContext, opts: Pick<RunActionOptions, 'caps'> = {}): SanitizeCtx => {
  const caps = opts.caps ?? ctx.caps ?? DEFAULT_CAPS;
  return {
    userId: ctx.userId,
    caps,
    rating: ctx.rating ?? effectiveRating(ctx.session.doc, caps.ratingCeiling).rating,
    now: Date.now()
  };
};

// ── Gates ────────────────────────────────────────────────────────────────────

async function approveGate(ctx: StudioContext, gateId: string, opts: RunActionOptions): Promise<StartedAction> {
  // Before anything reads the doc: the gate was quoted with real prices, so it is re-checked with them.
  const prices = await priceBookFor(ctx);
  const gate = ctx.session.doc.gate;
  if (!gate || gate.id !== gateId || gate.status !== 'open') {
    throw new StudioError('BAD_REQUEST', 'That approval is no longer open — ask again to get a fresh estimate.', { status: 409 });
  }
  const gated = gate.action as StudioAction | ProPageAction;
  if (!isGatedSpend(gated)) throw badRequest('That approval has nothing to run.');
  // The pages are being written right now: what this card priced is changing under it, so nothing is drawn from it.
  if ((gated.type === 'render_pages' || gated.type === 'render_cover') && (ctx.session as StudioSessionApi & { planning?: unknown }).planning) {
    const text = `${OFFER_WAIT_WORDS.writing} Nothing was started.`;
    deliver(ctx, opts, text, [noticeCard('info', text)]);
    return finished({ status: 'blocked', message: text, code: 'CONFLICT' });
  }
  const doc = ctx.session.doc;
  const handler = actionHandlerFor(gated.type);
  // An action that can't run is refused before it is re-quoted; its card is left as it was (never flipped to
  // 'approved' and back), and nothing is spent.
  const refusal = handler ? unavailableMessage(handler, ctx, gate.action) : null;
  if (handler && refusal) return refuseUnavailable(ctx, handler, gate.action, opts, refusal);
  const estimate = handler?.estimate ? await handler.estimate(ctx, gated as SpendAction) : estimateSpendAction(doc, gated, spendActionIsByok(doc, gated, ctx.keys), gated.type === 'recheck_page' ? undefined : prices);
  const nickname = handler ? gate.model : gateModelName(doc, gated, estimate);
  const origin = originOf(opts);
  if (!gateStillHolds(gate, estimate, nickname)) {
    // The plan, quality or model changed since the card was shown: never run a bigger
    // or different spend on an old approval — re-quote instead. `forceGate: 'policy'` holds
    // under every confirm setting (under 'big' a cheaper-than-threshold price would otherwise
    // run at once); `staleFrom` makes the new card say the price changed.
    // The card reads "Closed — a newer approval replaced it": the studio re-quotes, the user never said "Not now".
    commitGate(ctx, { ...gate, status: 'declined' }, origin, { kind: 'close', status: 'replaced', by: 'system' });
    const requote: RunActionOptions = { ...opts, confirmed: false, budgetApproved: false, forceGate: 'policy', staleFrom: gate.estimateUsd };
    return handler ? runFeatureAction(ctx, handler, gate.action, requote) : startSpend(ctx, gated, requote);
  }
  // Commit 'approved' first (before startSpend, so a same-kind open gate isn't flipped to
  // 'declined' by startSpend), then put the card back if the spend never started —
  // so it never claims "drawing now" when a busy page / missing key / invalid-now blocked it.
  const ops: DocOp[] = [];
  // Approving the plan review IS approving the plan, and so is approving its first drawing or going over the budget for it.
  const approvesPlan = gate.reason === 'plan_review' || (gated.type === 'render_pages' && (gate.reason === 'first_render' || gate.reason === 'budget'));
  if (approvesPlan && doc.planStatus === 'draft' && doc.pages.length) ops.push({ op: 'plan_status', status: 'approved' });
  // The card is stamped with the quote it was approved at ("Approved · ≈ $0.42 · 6 images").
  commitGate(ctx, { ...gate, status: 'approved' }, origin, { kind: 'close', status: 'approved', by: 'user' }, { ops, label: 'Approve' });
  // Put back: the approval never ran, so its stamp goes too (it would read "Approved").
  const reopen = () => {
    const cur = ctx.session.doc.gate;
    if (cur?.id === gate.id && cur.status === 'approved') commitGate(ctx, { ...cur, status: 'open' }, origin, { kind: 'reopen' });
  };
  // Nothing left to do (the quoted page was deleted, the cover got drawn meanwhile): the gate is
  // closed, never left 'approved' — its card would claim "drawing now" beside "nothing was spent" —
  // and says why ("Nothing left to draw"), not a "Not now" the user never said.
  const close = () => {
    const cur = ctx.session.doc.gate;
    if (cur?.id === gate.id && cur.status === 'approved') {
      commitGate(ctx, { ...cur, status: 'declined', closedReason: 'nothing_to_draw' }, origin, { kind: 'close', status: 'nothing_to_draw', by: 'system' });
    }
  };
  const next = { ...opts, confirmed: true, budgetApproved: gate.reason === 'budget' || opts.budgetApproved };
  try {
    // The approved action names its commits for History (not approve_gate's own scope).
    const started = await withHistoryAction(gate.action, async () => {
      if (!handler) return startSpend(ctx, gated, next);
      // credit-safety.md: an approved feature spend (translate, a page detail pass) is checked against what is left
      // before it starts, exactly like the same spend asked for directly (runFeatureAction); a shortfall reopens the card.
      const short = handler.spend && handler.estimate ? await textCreditShort(ctx, next, gated, estimate) : null;
      return short ?? handler.run(ctx, gate.action, next);
    });
    if (started.outcome.status === 'blocked') reopen();
    else if (started.outcome.status === 'nothing') close();
    return started;
  } catch (err) {
    reopen();
    throw err;
  }
}

function declineGate(ctx: StudioContext, gateId: string, opts: RunActionOptions): ActionOutcome {
  const gate = ctx.session.doc.gate;
  if (!gate || gate.id !== gateId) throw new StudioError('BAD_REQUEST', 'That approval is no longer open.', { status: 409 });
  // decline_gate is only ever the creator's own "Not now" (GateCard, the board, a chip they tap): stamped as theirs.
  if (gate.status === 'open') commitGate(ctx, { ...gate, status: 'declined' }, originOf(opts), { kind: 'close', status: 'declined', by: 'user' });
  return { status: 'done', message: 'Declined — nothing was spent.' };
}

interface SpendPlan {
  /** What will be drawn, for titles and summaries ("6 pages + 2 character sheets"). */
  what: string;
  title: string;
  /** Primary image kind (quality access + model naming). */
  kind: ImageJobKind;
}

/** "page 2" · "pages 1–3" · "pages 1, 3 and 4" · "5 pages". */
const pagesPhrase = (pages: { n: number }[]): string => {
  const ns = [...new Set(pages.map((p) => p.n))].sort((a, b) => a - b);
  if (!ns.length) return 'no pages';
  if (ns.length === 1) return `page ${ns[0]}`;
  const consecutive = ns.every((n, i) => i === 0 || n === ns[i - 1] + 1);
  if (consecutive) return `pages ${ns[0]}–${ns[ns.length - 1]}`;
  if (ns.length <= 4) return `pages ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`;
  return `${ns.length} pages`;
};

/**
 * Language codes as English words from the language registry: "Hindi", "Hindi and Tamil", "Hindi, Tamil and Telugu".
 * A code the registry does not know is left out rather than shown; the same language twice is named once.
 */
export const languageList = (codes: readonly string[]): string => {
  const names = [...new Set(codes.filter((code) => !!languageSpec(code)).map((code) => languageName(code)))];
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
};

const describeSpend = (doc: ComicDoc, action: GatedSpend): SpendPlan => {
  switch (action.type) {
    case 'fix_panel': {
      const page = findPage(doc, action.pageId);
      const n = page?.panels.find((p) => p.id === action.panelId)?.n ?? '?';
      const where = `panel ${n} on page ${page?.n ?? '?'}`;
      const what =
        action.mode === 'redraw' ? `a new drawing of ${where}` : action.mode === 'draw' ? `a drawing for the empty ${where}` : action.mode === 'extend' ? `${where} redrawn to its new shape` : `a fix of ${where}`;
      // Plan §4.4 copy, by mode: "Fix …", "Redraw …", "Draw that panel", "… to its new shape".
      const title =
        action.mode === 'draw' ? `Draw ${where}?` : action.mode === 'extend' ? `Redraw ${where} to its new shape?` : action.mode === 'redraw' ? `Redraw ${where}?` : `Fix ${where}?`;
      return { what, title, kind: 'panel' };
    }
    case 'enrich_pages': {
      const ids = new Set(action.pageIds || []);
      const pages = doc.pages.filter((p) => !ids.size || ids.has(p.id));
      const which = pagesPhrase(pages);
      return { what: `more detail for ${which} (directions, continuity and scenes; your story text stays as it is)`, title: `Add detail to ${which}?`, kind: 'page' };
    }
    case 'render_style_options': {
      // Named looks say their names; a count alone is the writer's picks for this story (stylepick SC-0).
      const named = styleDirections(action);
      const n = styleDirectionCount(action);
      if (action.pageId) {
        // "Page 1 in 4 looks": the page itself, once in each look, so the picture they choose can be the page.
        const where = `page ${findPage(doc, action.pageId)?.n ?? '?'} in ${plural(n, 'look')}`;
        return { what: `${where}${named.length ? `: ${joinList(named.map((d) => d.name))}` : ' picked for your story'}`, title: capitalize(where), kind: 'page' };
      }
      return named.length
        ? { what: `${plural(n, 'look')}: ${joinList(named.map((d) => d.name))}`, title: `Draw ${plural(n, 'look')} of your comic?`, kind: 'style_option' }
        : { what: `${plural(n, 'look')} picked for your story`, title: `Draw ${plural(n, 'look')} picked for your story?`, kind: 'style_option' };
    }
    case 'render_sheets': {
      const { characters, places } = sheetTargets(doc, action);
      const parts = [characters.length ? plural(characters.length, 'character') : '', places.length ? plural(places.length, 'place') : ''].filter(Boolean);
      const what = joinList(parts) || 'the characters';
      return { what, title: `Draw ${what}?`, kind: 'sheet' };
    }
    case 'render_pages': {
      const pages = drawTargets(doc, action);
      const sheets = missingSheetsFor(doc, pages).length;
      const cover = action.includeCover && coverWanted(doc, action.force);
      const pageText = pages.length ? pagesPhrase(pages) : '';
      const what = joinList([pageText, sheets ? `${plural(sheets, 'picture')} of your characters` : '', cover ? 'the cover' : ''].filter(Boolean)) || 'nothing';
      const verb = action.force ? 'Redraw' : 'Draw';
      return { what, title: `${verb} ${joinList([pageText, cover ? 'the cover' : ''].filter(Boolean)) || 'pages'}?`, kind: pages.length ? 'page' : cover ? 'cover' : 'page' };
    }
    case 'edit_page': {
      const page = findPage(doc, action.pageId);
      return { what: `an edit of page ${page?.n ?? '?'}`, title: `Edit page ${page?.n ?? '?'}?`, kind: 'edit' };
    }
    case 'render_cover':
      return action.textless
        ? { what: 'a textless cover (the title becomes editable text)', title: 'Redraw the cover without lettering?', kind: 'cover' }
        : { what: 'the cover', title: 'Draw the cover?', kind: 'cover' };
    case 'translate': {
      // The Approve card names languages in words ("Hindi and Tamil"), never by code: a person approves what they read.
      const names = languageList(action.languages || []);
      return names
        ? { what: `a translation into ${names}`, title: `Translate into ${names}?`, kind: 'page' }
        : { what: 'a translation', title: 'Translate?', kind: 'page' };
    }
    case 'handmade_read': {
      // Handmade Books: what this read reads, in words (photos, never their words), counted from the read's own quote.
      if (action.photoIds?.length === 1) return { what: 'reading one page of your book again', title: 'Read this page again?', kind: 'page' };
      const quote = doc.handmade ? quoteHandmadeRead(doc.handmade, { byok: false, ...(action.photoIds?.length ? { photoIds: action.photoIds } : {}) }) : null;
      const n = (quote?.pageIds.length ?? 0) + (quote?.cover ? 1 : 0);
      if (!n) return { what: "putting your book's pages in order", title: 'Put the pages in order?', kind: 'page' };
      // Some pages are read already: this read is the rest of the book.
      const rest = !!quote && quote.pageIds.length < quote.storyPages && !action.photoIds?.length;
      return rest
        ? { what: `reading the rest of your book (${plural(n, 'photo')})`, title: 'Read the rest of your book?', kind: 'page' }
        : { what: `reading your handmade book (${plural(n, 'photo')})`, title: 'Read your book?', kind: 'page' };
    }
    case 'read_style': {
      // Your drawings lead: the drawings this read looks at, counted (never a word of them).
      const n = readSamplesOf(doc).length;
      return { what: `learning the style from ${n === 1 ? 'your drawing' : `your ${n} drawings`}`, title: n === 1 ? 'Learn the style from your drawing?' : 'Learn the style from your drawings?', kind: 'page' };
    }
    case 'handmade_plan':
      // Handmade Books: the storyboard, in the pages its own quote plans (its words are the book's own, never a sentence
      // of them).
      return { what: `your book's storyboard (${plural(quoteHandmadePlan(doc, { byok: false, ...(action.pages ? { pages: action.pages } : {}) }).pages, 'page')}, every word kept)`, title: 'Make the storyboard?', kind: 'page' };
    case 'recheck_page': {
      const page = findPage(doc, action.pageId);
      // in_art comics have their words painted in: the re-check only renews the page check (QC).
      const after = doc.format.lettering === 'in_art' ? 'its page check is renewed' : 'its balloons are re-laid';
      return { what: `a re-check of page ${page?.n ?? '?'} (the art is read again, then ${after})`, title: `Re-check page ${page?.n ?? '?'}?`, kind: 'page' };
    }
    default:
      return { what: 'images', title: 'Spend?', kind: 'page' };
  }
};

/**
 * The notice when no key can draw: what this spend was for, in its own words ("For page 3, connect …"), and "Your plan
 * is saved." only when the comic has a page plan to keep.
 */
export const noKeyText = (doc: Pick<ComicDoc, 'pages'>, what: string): string =>
  `${doc.pages.length ? 'Your plan is saved. ' : ''}For ${what.trim() || 'this'}, connect a Gemini or OpenRouter key in Settings.`;

const modelLabel = (doc: ComicDoc, kind: ImageJobKind) => {
  const { spec, resolution } = resolveJobFor(runPinOf(doc), kind);
  return { nickname: spec.nickname, resolution, spec };
};

/** Spends priced in text (feature handlers, the page re-check, adding detail): no image model, no resolution on the card.
 *  A panel fix is an image spend on the locked model. */
const isTextSpend = (action: GatedSpend): boolean =>
  action.type !== 'fix_panel' && (!!actionHandlerFor(action.type) || action.type === 'recheck_page' || action.type === 'enrich_pages');

/** The model a gate names (and re-checks on approval): the estimate's for text spends, the registry's image model otherwise. */
const gateModelName = (doc: ComicDoc, action: GatedSpend, estimate: SpendEstimate): string =>
  isTextSpend(action) ? estimate.model : modelLabel(doc, describeSpend(doc, action).kind).nickname;

/**
 * Pin an open-ended spend action to the work it would do right now, so approving its
 * gate later runs exactly what the card quoted — not whatever the plan grew into since.
 */
export const bindSpendAction = (doc: ComicDoc, action: SpendAction): SpendAction => {
  switch (action.type) {
    case 'render_pages': {
      // drawOverfull is moot once pages are named (the gate applies to "Render all" only): never store a client's raw
      // list in doc.gate.
      const { drawOverfull: _anyway, ...rest } = action;
      void _anyway;
      if (action.pageIds?.length) return rest;
      // "Render all" binds to what it really draws (held-back pages left out, drawOverfull pages in).
      return { ...rest, pageIds: drawTargets(doc, action).map((p) => p.id) };
    }
    case 'render_sheets': {
      if (action.characterIds?.length) return action;
      const { characters, places } = sheetTargets(doc, action);
      return { ...action, characterIds: [...characters.map((c) => c.id), ...places.map((p) => p.id)] };
    }
    default:
      return action;
  }
};

/** bindSpendAction for either kind (a Ship 2 spend names its exact work already). */
const bindGated = (doc: ComicDoc, action: GatedSpend): GatedSpend => (isProSpendAction(action) ? action : bindSpendAction(doc, action));

/** A gate's quote is still honest when the work, model and price have not grown. */
const gateStillHolds = (gate: Gate, estimate: SpendEstimate, nickname: string): boolean =>
  estimate.imageCount <= gate.imageCount && estimate.usd <= gate.estimateUsd * 1.15 + 0.01 && nickname === gate.model;

/** The bound action without its chip quote (the gate card is the new quote). */
const withoutQuote = (action: GatedSpend): GatedSpend => {
  if (!('quotedUsd' in action)) return action;
  const copy = { ...action } as GatedSpend & { quotedUsd?: number };
  delete copy.quotedUsd;
  return copy;
};

function createGate(
  ctx: StudioContext,
  rawAction: GatedSpend,
  estimate: SpendEstimate,
  reason: Gate['reason'],
  opts: RunActionOptions,
  extra: { staleFrom?: number; prices?: PriceBook } = {}
): StartedAction {
  const doc = ctx.session.doc;
  const action = withoutQuote(bindGated(doc, rawAction));
  const plan = describeSpend(doc, action);
  const textSpend = isTextSpend(action);
  const { nickname, resolution } = textSpend ? { nickname: estimate.model, resolution: '' } : modelLabel(doc, plan.kind);
  const budget = budgetOf(doc.settings);
  const after = round4(doc.spend.totalUsd + pendingUsdOf(ctx.session) + estimate.usd);
  const cost = costOf(ctx);
  const price = cost.approx(estimate.usd);
  // A governed user never reads dollars: the budget line says what happens, not the sums.
  const overBudget = reason === 'budget' && budget !== undefined
    ? cost.governed
      ? '. That would go over the budget set for this comic.'
      : `. That would bring this comic to ${formatUsd(after)}, over your ${formatUsd(budget)} budget.`
    : '.';
  // models.md §2.3: a quote above the price list says which basis it used (no dollar figure in the phrase).
  const listQuote = textSpend ? null : estimateSpendAction(doc, action, spendActionIsByok(doc, action, ctx.keys));
  const basis = listQuote && estimate.usd > listQuote.usd + 0.0005 ? basisPhrase(extra.prices, runPinOf(doc), plan.kind) : null;
  // The model is the gate's own field: the card names it behind Details, never in the sentence a person approves.
  const summary = `${capitalize(plan.what)} · ${price}${basis ? `, priced from ${basis}` : ''}${overBudget}`;
  const handmadeGate = handmadeGateTitle(doc, action);
  const gate: Gate = {
    id: newId('gate'),
    // A Ship 2 spend rides the gate as its own shape until shared/comic/ops.ts lists it (wave note).
    action: action as unknown as StudioAction,
    title: handmadeGate ?? plan.title,
    summary,
    estimateUsd: estimate.usd,
    imageCount: estimate.imageCount,
    model: nickname,
    createdAt: Date.now(),
    status: 'open',
    reason
  };
  // A plan of work's step never opens a gate of its own: the run stops before it and offers the rest on one fresh plan
  // card priced now (a price that moved), or pauses with Resume and Raise the budget (the budget cap). One thing to
  // approve, never a gate card beside a plan card (workPlan.ts runRow → stopPlan).
  if (opts.planStep) {
    return finished({
      status: 'gated',
      message: `${reason === 'budget' ? 'Over the budget cap' : 'The price moved'}: ${plan.what} did not start; the run stops here and offers the rest.`,
      gate
    });
  }
  const cards: Card[] = [];
  // The user sees what they approve (decisions-final #3): the breakdown of the bound pages above the gate.
  if (action.type === 'render_pages') {
    // The cover tile shows only when the quote includes it (an already drawn, current cover is not re-quoted).
    const cover = !!action.includeCover && coverWanted(doc, action.force);
    cards.push({ type: 'breakdown', id: newId('card'), pageIds: action.pageIds || [], cover, view: 'cost', gateId: gate.id });
  }
  // "Render all" held overfull pages back (they are not in this quote): say so beside the gate, with free fixes first.
  const held = rawAction.type === 'render_pages' ? renderAllGate(doc, rawAction) : null;
  const heldCard = held && rawAction.type === 'render_pages' ? heldBackNotice(doc, held, spendActionIsByok(doc, action, ctx.keys), extra.prices, rawAction) : null;
  if (heldCard) cards.push(heldCard);
  cards.push({ type: 'gate', id: newId('card'), gateId: gate.id });
  // The new gate takes the one gate slot: an open gate it replaces is stamped 'replaced' on its card.
  commitGate(ctx, gate, originOf(opts), { kind: 'open' });
  const onModel = textSpend ? '' : ` on ${nickname}`;
  // In this person's voice (simple-creation.md § Studio lines): a young creator never reads the model's name; the voices
  // off, every gate reads its original wording. The same facts in every variant: what, the price, the model.
  const lineVars = { what: plan.what, price, on: onModel, ...(extra.staleFrom !== undefined ? { was: cost(extra.staleFrom) } : {}) };
  const gateLine = (key: LineKey) => sayLine(ctx, doc, key, lineVars, gate.id);
  const text = (() => {
    switch (reason) {
      case 'budget':
        return gateLine('gate_budget');
      case 'first_render':
        return gateLine('gate_first_render');
      case 'plan_review':
        // A handmade book's drawing after page 1: the storyboard isn't new, the pages still to draw wait for Approve.
        return gateLine(handmadeGate ? 'gate_plan_review_handmade' : 'gate_plan_review');
      case 'redraw':
        return gateLine('gate_redraw');
      case 'no_intent':
        return gateLine('gate_no_intent');
      default:
        // Two amounts that read the same in this person's words ("a little of your usage") are no news to tell.
        return gateLine(extra.staleFrom !== undefined && cost(extra.staleFrom) !== cost(estimate.usd) ? 'gate_stale' : 'gate_ready');
    }
  })();
  const heldText = heldCard && held?.notice ? ` ${held.notice}` : '';
  deliver(ctx, opts, `${text}${heldText}`, cards, reason === 'budget' ? [RAISE_BUDGET_STEP] : undefined);
  const heldNote = heldCard && held ? ` ${heldBackNote(held)}` : '';
  const message = (() => {
    switch (reason) {
      case 'budget':
        return cost.governed
          ? `Over budget: ${plan.what} (${price}) would go over this comic's budget. Waiting for the user to approve or raise the budget.`
          : `Over budget: ${plan.what} (${price}) would take the comic to ${formatUsd(after)} (budget ${formatUsd(budget || 0)}). Waiting for the user to approve or raise the budget.`;
      case 'first_render':
        return `Quoted ${price} for ${plan.what} — the first drawing of this comic waits for the user's approval (the breakdown is shown).`;
      case 'plan_review':
        return `Quoted ${price} for ${plan.what} — the plan is still a draft, so the user reviews it and approves (the breakdown is shown).`;
      case 'redraw':
        return `Quoted ${price} for a new take of ${plan.what} — it is already drawn and current, so the user must approve the redraw.`;
      case 'no_intent':
        return `Quoted ${price} — waiting for the user (they didn't ask to draw).`;
      default:
        return `Waiting for the user to approve ${cost.governed ? price : `~${formatUsd(estimate.usd)}`} (${plan.what}${onModel}).`;
    }
  })();
  return finished({ status: 'gated', message: `${message}${heldNote}`, gate });
}

// ── Spend actions ────────────────────────────────────────────────────────────

const validateSpendAction = (doc: ComicDoc, action: GatedSpend): string | null => {
  switch (action.type) {
    case 'fix_panel': {
      const page = typeof action.pageId === 'string' ? findPage(doc, action.pageId) : undefined;
      if (!page) throw badRequest('That page is no longer in the plan.');
      const panel = typeof action.panelId === 'string' ? page.panels.find((p) => p.id === action.panelId) : undefined;
      if (!panel) throw badRequest('That panel is no longer on the page.');
      if (!['fix', 'redraw', 'draw', 'extend'].includes(action.mode)) throw badRequest('Say how to fix the panel.');
      if (isBusy(page.render)) return `Page ${page.n} is still drawing — fix panel ${panel.n} when it's done.`;
      // actions/panelFix.ts (B8): everything else this fix needs (a drawn, checked page; the cut; the instruction).
      return fixPanelProblem(doc, action);
    }
    case 'render_pages':
      if (!doc.pages.length) return 'There is no page plan yet — plan the pages first, then draw them.';
      // A handmade book's cover is the child's own drawing (or is on its way from a photo marked as the cover): a forced
      // cover redraw is refused (unforced, an adopted cover is never wanted: it has no spec to be out of date against).
      if (action.includeCover && action.force && handmadeCoverLocked(doc)) return `${HANDMADE_COVER_REFUSAL} Redraw the pages on their own.`;
      // Redraw closer to your drawings (STY-3): one page, a new take, and flag ids only (never free text into a prompt).
      if (action.styleNote !== undefined && (!styleNoteOf(action.styleNote) || action.force !== true || !Array.isArray(action.pageIds) || action.pageIds.length !== 1 || action.includeCover === true)) {
        throw badRequest('Redraw closer takes one page and what drifted on it.');
      }
      return null;
    case 'render_style_options':
      // One batch at a time: a second would mix with looks that are still being paid for.
      if (doc.style.options.some((o) => isBusy(o.render))) return 'The looks are still drawing. Choose one when they land, then ask for more if none fits.';
      if (action.pageId !== undefined) {
        const page = typeof action.pageId === 'string' ? findPage(doc, action.pageId) : undefined;
        if (!page) throw badRequest('That page is no longer in the plan.');
        if (!page.panels.length) return `Page ${page.n} has nothing on it yet, so there is nothing to draw in each look. Write the page first.`;
        if (isBusy(page.render)) return `Page ${page.n} is still drawing. Ask to see it in other looks when it's done.`;
      }
      return null;
    case 'render_cover':
      if (handmadeCoverLocked(doc)) return HANDMADE_COVER_REFUSAL;
      if (!bookHasCover(doc)) return 'This book has no cover, as you chose. Put the cover back first, then draw it.';
      if (isBusy(doc.cover.render)) return 'The cover is already drawing.';
      return null;
    case 'edit_page': {
      const page = findPage(doc, action.pageId);
      if (!page) throw badRequest('That page is no longer in the plan.');
      if (isBusy(page.render)) throw new StudioError('BAD_REQUEST', `Page ${page.n} is still drawing — edit it when it's done.`, { status: 409 });
      // An image exists but didn't pass the content check: never "render it first" (it IS drawn) — say why and what works.
      if (page.render.asset?.path && !canServeToOwner(page.render.asset)) {
        return `Page ${page.n}'s current take didn't pass the content check, so it can't be edited — redraw it safer instead (or pick an earlier version in its history).`;
      }
      if (page.render.status !== 'ready' || !page.render.asset?.path) throw badRequest(`Page ${page.n} has no image to edit yet — draw it first.`);
      if (!clean(action.instruction, 2000)) throw badRequest('Say what to change on the page.');
      if ((action.region !== undefined || action.regionShape !== undefined) && !sanitizeBox(action.region)) throw badRequest('Mark a larger area before applying this edit.');
      if (action.panelN !== undefined && action.region === undefined) {
        const bounds = panelEditBounds(page, action.panelN);
        if (bounds.ok === false) return bounds.reason;
      }
      return null;
    }
    default:
      return null;
  }
};

/** Whether this spend would replace a ready, current image (a director redraw always gates). */
const replacesCurrentArt = (doc: ComicDoc, action: GatedSpend): boolean => {
  switch (action.type) {
    case 'render_pages':
      return (
        !!action.force &&
        (pageTargets(doc, action).some((p) => p.render.status === 'ready' && !isPageStale(doc, p)) ||
          (!!action.includeCover && doc.cover.render.status === 'ready' && !coverNeedsDraw(doc)))
      );
    case 'render_sheets':
      return !!action.force && sheetTargets(doc, action).characters.some((c) => c.sheet.status === 'ready' && !isTargetStale(doc, { kind: 'sheet', id: c.id }));
    case 'render_cover':
      return doc.cover.render.status === 'ready' && !!doc.cover.render.asset && !coverNeedsDraw(doc);
    // A panel fix always makes a new version of a drawn page (plan §4.4 "approval only"; §9 the director only proposes):
    // never started unconfirmed under the 'big' policy, however small its price.
    case 'fix_panel':
      return true;
    default:
      return false;
  }
};

/**
 * The quote for a single new take of one page / the cover (chip prices). With the request's PriceBook the chip
 * carries the real price the run is reserved and charged at, so its tap is not re-gated for nothing.
 */
const quoteOf = (doc: ComicDoc, action: SpendAction, byok: boolean, prices?: PriceBook) => estimateSpendAction(doc, action, byok, prices).usd;

/** A spend that would draw nothing: what exists, what's next ($0). */
const nothingToDraw = (
  doc: ComicDoc,
  action: GatedSpend,
  byok: boolean,
  cost: CostFormatter,
  prices?: PriceBook
): { message: string; steps: NextStep[]; breakdown: boolean } => {
  if (action.type === 'render_sheets') {
    return { message: 'Every character picture is drawn already.', steps: nextStepsFor(doc, { byok, prices }), breakdown: false };
  }
  if (action.type !== 'render_pages') return { message: 'There is nothing to draw right now.', steps: nextStepsFor(doc, { byok, prices }), breakdown: false };
  const ids = action.pageIds?.length ? new Set(action.pageIds) : null;
  const asked = doc.pages.filter((p) => !ids || ids.has(p.id)).sort((a, b) => a.n - b.n);
  const busy = asked.filter((p) => isBusy(p.render));
  const empty = asked.filter((p) => !p.panels.length);
  const ready = asked.filter((p) => p.render.status === 'ready' && !isPageStale(doc, p));
  const parts: string[] = [];
  // "Render all" with every remaining page held back (plan-fit gate): say which and why, first.
  const held = renderAllGate(doc, action);
  if (held?.heldBack.length) parts.push(held.heldBack.length === 1 ? held.heldBack[0].text : (held.notice as string));
  // Pages the request named that are no longer in the plan (deleted since the quote): say so by their old number.
  const gone = ids ? [...ids].filter((id) => !doc.pages.some((p) => p.id === id)) : [];
  if (gone.length) {
    const numbers = gone.map((id) => trashOf(doc).find((t) => t.page.id === id)?.fromN).filter((n): n is number => typeof n === 'number');
    const label = numbers.length === gone.length ? capitalize(pagesPhrase(numbers.map((n) => ({ n })))) : gone.length === 1 ? 'The page you approved' : `${gone.length} of the pages you approved`;
    parts.push(`${label} ${gone.length === 1 ? 'is' : 'are'} no longer in the plan.`);
  }
  if (ready.length) {
    parts.push(
      ready.length === doc.pages.length && !ids
        ? `All ${plural(ready.length, 'page')} are drawn already.`
        : `${ready.length === 1 ? `Page ${ready[0].n} is` : `${capitalize(saidRanges(pagesPhrase(ready)))} are`} drawn already.`
    );
    const multi = ready.filter((p) => versionsOf(p.render).length > 1);
    if (multi.length) parts.push(`${multi.length === 1 ? `Page ${multi[0].n} has ${versionsOf(multi[0].render).length} versions` : `${capitalize(pagesPhrase(multi))} have earlier versions`} you can switch between for free.`);
  }
  if (busy.length) parts.push(`${capitalize(pagesPhrase(busy))} ${busy.length === 1 ? 'is' : 'are'} still drawing.`);
  if (empty.length) parts.push(`${capitalize(pagesPhrase(empty))} ${empty.length === 1 ? 'has' : 'have'} no panels yet — write ${empty.length === 1 ? 'it' : 'them'} first.`);
  const cover = doc.cover.render;
  if (cover.status === 'ready') parts.push(coverNeedsDraw(doc) ? 'The comic changed since the cover was drawn.' : 'The cover is drawn too.');
  else if (!isBusy(cover)) parts.push(`The cover isn't drawn yet (${cost.approx(quoteOf(doc, { type: 'render_cover' }, byok, prices))}).`);
  // Reassurance where something was asked and did not happen; "it is drawn already" needs none.
  if (gone.length || held?.heldBack.length || !ready.length) parts.push('Nothing was spent.');
  const steps = nextStepsFor(doc, { byok, prices });
  // "A new take" is the honest paid alternative (a click is a confirmation; the chip carries its quote).
  const first = ready[0];
  if (first) {
    const take: SpendAction = { type: 'render_pages', pageIds: [first.id], force: true };
    const usd = quoteOf(doc, take, byok, prices);
    steps.push({ label: `New take of page ${first.n}`, action: { ...take, quotedUsd: usd }, usd });
  }
  return { message: parts.join(' '), steps: dedupeSteps(steps).slice(0, MAX_NEXT_STEPS), breakdown: true };
};

/**
 * Quality/model access: caps when given (contract §12.3), else the legacy qualityDenied text.
 * While billing is off there is no plan to buy: the denial says what IS included (P1-LIMITS).
 */
const qualityProblem = (ctx: StudioContext, opts: RunActionOptions, spec: ImageModelSpec): string | null => {
  // The user's own key draws this model (e.g. Pro on their Gemini key): plan limits govern the platform
  // key only. An OpenRouter-only override for an own-Gemini-key user still draws on the platform key and
  // stays governed by the caps below.
  if (imageRouteFor(spec, ctx.keys)?.byok) return null;
  const caps = opts.caps ?? ctx.caps;
  const doc = ctx.session.doc;
  if (caps) {
    // A locked comic's model is judged by the model access rule alone (models.md §3.4 item 10): the caller
    // turns this into the honest H notice — never a fallback to another model.
    if (lockOf(doc) && !isEverydayImageModel(spec.id) && !caps.modelOverride) return LOCKED_MODEL_ACCESS_REASON;
    const overridden = !!doc.settings.imageModelOverride && spec.id !== TIER_PRESETS[doc.settings.quality]?.model && !isEverydayImageModel(spec.id);
    if (overridden && !caps.modelOverride) {
      return BILLING_ENABLED
        ? `${spec.nickname} is an advanced model for paid plans or your own key.`
        : `${spec.nickname} isn't part of your included usage yet — add your own Gemini/OpenRouter key in Settings → API keys to use it.`;
    }
    if (!caps.qualityTiers.includes(doc.settings.quality) && !isEverydayImageModel(spec.id)) {
      return BILLING_ENABLED ? `${capitalize(doc.settings.quality)} quality needs a paid plan or your own key.` : PRO_QUALITY_USAGE_MESSAGE;
    }
    return null;
  }
  const qualityDenied = opts.qualityDenied ?? (ctx as OrchestratorContext).qualityDenied;
  // Anything other than the everyday model (Pro, or an advanced override such as
  // GPT Image / FLUX / Seedream) is a paid-plan feature on the platform key.
  return qualityDenied && !isEverydayImageModel(spec.id) ? qualityDenied : null;
};

/** qualityProblem's answer when a LOCKED comic's model is outside this user's plan (models.md §3.9). */
const LOCKED_MODEL_ACCESS_REASON = 'needs a paid plan or your own key';

/**
 * models.md §3.6 H: the locked model can't run for this comic right now (access lost, retired, no transport).
 * Nothing is drawn and nothing falls back to another model; the way out is the picker (and its confirm).
 */
const modelUnavailable = (ctx: StudioContext, opts: RunActionOptions, model: string, reason: string): StartedAction => {
  const text = modelUnavailableText(model, reason);
  deliver(ctx, opts, text, [noticeCard('warn', text)], [SEE_OTHER_MODELS_STEP]);
  return finished({ status: 'blocked', message: text, code: MODEL_LOCKED });
};

type SpendDecision =
  | { kind: 'done'; started: StartedAction }
  | { kind: 'go'; plan: SpendPlan; spec: ImageModelSpec; byok: boolean; estimate: SpendEstimate };

/**
 * Offer the drawing of the whole comic: its Book card (workPlan.ts), with the characters, the pages still to draw and the
 * cover on one Approve. A handmade book is drawn page 1 first instead (offerHandmadeBook: the cover is the child's own,
 * and the rest waits for the Style check), whoever asked for the whole comic.
 */
export async function offerDirectorDraftBook(ctx: StudioContext, assertActive: () => void): Promise<void> {
  if (ctx.session.doc.handmade) {
    await offerHandmadeBook(ctx, handmadeDrawScope(ctx.session.doc), { origin: 'director', assertActive });
    return;
  }
  const last = ctx.session.doc.workPlan;
  await priceBookFor(ctx);
  assertActive();
  // On its way already: nothing to offer twice, and never silence. A paused one gives way to a fresh card (proposeWorkPlan).
  if (last?.status === 'running') return deliver(ctx, { confirmed: false }, 'Your comic is being made. I will tell you when it is done.', []);
  const offer = await proposeWorkPlan(ctx, offerKindOf(ctx.session.doc), { origin: 'director', minSteps: 1, ...(last ? { prior: last.steps } : {}) });
  if (offer.ok !== false || offer.raced) return;
  const text = offer.over ? 'Everything is drawn. Nothing was spent.' : offer.reason;
  deliver(ctx, { confirmed: false }, text, offer.cards ?? [noticeCard('info', text)]);
}

/**
 * The plan card older comics have (a gate for every page still to draw), priced again for the pages the comic has now
 * (repricePlan). New plans are offered on the Book card (workPlan.ts offerAfterPages). A quote only, whatever the confirm
 * setting: nothing here can start a spend. `gate` is set when the card is up; without it the cards say why nothing can be
 * drawn yet (no key, a model that is down). Null: there is nothing to offer.
 */
async function quotePlan(
  ctx: StudioContext,
  opts: RunActionOptions,
  /** The open card this one replaces, and whether that one priced the cover. */
  instead: { gateId: string; includeCover: boolean }
): Promise<{ cards: Card[]; steps: NextStep[]; gate?: Gate } | null> {
  const prices = await priceBookFor(ctx);
  const doc = ctx.session.doc;
  if (doc.handmade || !doc.pages.length || isPlanLive(doc.workPlan)) return null;
  if (doc.gate?.id !== instead.gateId || doc.gate.status !== 'open') return null;
  // A comic that got more pages (or fewer) is quoted for the ones still to draw; its drawn pages are not part of it.
  const { partly, fit, ids: rest } = planDraws(doc);
  if (partly && !rest.length) return null;
  const cards: Card[] = [];
  const steps: NextStep[] = [];
  const held = fit ? heldBackNotice(doc, fit, spendIsByok(ctx.keys), prices) : null;
  const decision = decideSpend(
    ctx,
    { type: 'render_pages', ...(partly ? { pageIds: rest } : {}), ...(instead.includeCover ? { includeCover: true } : {}) },
    { ...opts, confirmed: false, budgetApproved: false, quoteBook: true, collectCard: (c) => cards.push(c), collectNextSteps: (s) => steps.push(...s) },
    prices
  );
  const outcome = decision.kind === 'done' ? decision.started.outcome : null;
  // The page breakdown stays beside the gate in the message (the comic list and older clients read it); the studio shows
  // the two as one card.
  if (outcome?.status === 'gated') {
    // The card holds the only draw button. Beside it: what is free to do first (pick a look, change a page).
    if (held) cards.push(held);
    const free = nextStepsFor(ctx.session.doc, { byok: spendIsByok(ctx.keys), prices }).filter((s) => !s.action || s.action.type === 'patch');
    return { cards: cards.map((c) => (c.type === 'breakdown' ? withPlanCounts({ ...c, view: 'plan' as const }, ctx.session.doc) : c)), steps: [...steps, ...free], gate: outcome.gate };
  }
  return outcome?.status === 'blocked' ? { cards, steps } : null;
}

/** The pages a plan card prices: every page still to draw, without the ones whose words do not fit yet. */
const planDraws = (doc: ComicDoc): { partly: boolean; fit: PlanGateResult | null; ids: string[] } => {
  const partly = doc.pages.some((p) => hasArt(p) || isBusy(p.render));
  if (!partly) return { partly, fit: null, ids: drawTargets(doc, { type: 'render_pages' }).map((p) => p.id) };
  const undrawn = doc.pages.filter((p) => !hasArt(p) && !isBusy(p.render) && p.panels.length).map((p) => p.id);
  const fit = planCheckGate(doc, undrawn);
  return { partly, fit, ids: undrawn.filter((id) => !fit.heldBack.some((h) => h.pageId === id)) };
};

/**
 * The open gate when it is the plan card older comics have: every page still to draw, priced on its own (never one page
 * somebody asked for, or a new take). `before`: the comic its pages were counted in, when they moved since.
 */
export const openPlanGate = (doc: ComicDoc, before: ComicDoc = doc): Gate | null => {
  const gate = doc.gate;
  if (doc.handmade || gate?.status !== 'open' || gate.action.type !== 'render_pages' || gate.action.force || !gate.action.pageIds?.length) return null;
  if (gate.reason !== 'plan_review' && gate.reason !== 'first_render' && gate.reason !== 'budget') return null;
  if (doc.conversation.some((m) => m.cards?.some((c) => c.type === 'breakdown' && c.gateId === gate.id && c.view === 'plan'))) return gate;
  const priced = new Set(gate.action.pageIds);
  const drawnThen = planDraws(before).ids;
  return drawnThen.length > 0 && drawnThen.every((id) => priced.has(id)) ? gate : null;
};

/**
 * The open plan card, priced again after the book under it gained or lost pages without a new plan (a page split, joined,
 * added or deleted, another format): its price and its Approve are for the pages of `before`. A quote only, on a new card
 * that takes the old one's place. Null: no whole-plan card is open, or it already has the right pages.
 */
export async function repricePlan(ctx: StudioContext, before: ComicDoc, opts: RunActionOptions): Promise<{ cards: Card[]; steps: NextStep[]; gate: Gate; replaced: string; note: string } | null> {
  const doc = ctx.session.doc;
  const was = new Set(before.pages.map((p) => p.id));
  if (was.size === doc.pages.length && doc.pages.every((p) => was.has(p.id))) return null;
  // The card of the plan, not of one page somebody asked for.
  const gate = openPlanGate(doc, before);
  if (gate?.action.type !== 'render_pages') return null;
  const priced = new Set(gate.action.pageIds);
  const now = planDraws(doc).ids;
  if (now.length === priced.size && now.every((id) => priced.has(id))) return null;
  const offer = await quotePlan(ctx, opts, { gateId: gate.id, includeCover: gate.action.includeCover === true });
  return offer?.gate ? { ...offer, gate: offer.gate, replaced: gate.id, note: planCardNote(offer.gate) } : null;
}

/** The words of a plan card priced again in a message of its own. */
const repricedText = (pages: string): string => `Your comic has ${pages} now, so here is its new card to approve.`;

/**
 * repricePlan for a change made outside the Director's own tools (a page added, split or deleted by hand, an Undo). The
 * new card takes the old one's place in the newest message, else it comes in one of its own. Never throws, spends nothing.
 */
export async function refreshPlanCard(ctx: StudioContext, before: ComicDoc, opts: Pick<RunActionOptions, 'runAt'> = {}): Promise<void> {
  try {
    const offer = await repricePlan(ctx, before, { confirmed: false, origin: 'job', ...(ctx.caps ? { caps: ctx.caps } : {}) });
    if (!offer) return;
    const doc = ctx.session.doc;
    const pages = plural(doc.pages.length, 'page');
    const msg = governMsg(ctx, assistantMessage(repricedText(pages), offer.cards, offer.steps));
    const last = doc.conversation[doc.conversation.length - 1];
    const old = last?.cards?.some((c) => c.type === 'gate' && c.gateId === offer.replaced) ? last : undefined;
    if (!old) {
      commitAs(ctx, [{ op: 'message', msg: stampRunAt(opts, msg) }], 'job');
      return;
    }
    // The pages held back from the old price are named again beside the new one.
    const heldNote = (c: Card) => c.type === 'notice' && !!c.fixes?.some((f) => f.action?.type === 'render_pages');
    const kept = old.cards!.filter((c) => !((c.type === 'gate' || c.type === 'breakdown') && c.gateId === offer.replaced) && !heldNote(c));
    const ours = old.text === repricedText(plural(before.pages.length, 'page'));
    commitAs(ctx, [{ op: 'message_patch', id: old.id, patch: { ...(ours ? { text: msg.text } : {}), cards: [...kept, ...msg.cards!], ...(msg.nextSteps ? { nextSteps: msg.nextSteps, suggestions: msg.suggestions } : {}) } }], 'job');
  } catch (err) {
    logger.warn('comic_plan_reprice_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
  }
}

/**
 * Handmade Books: the drawing of the book, on ONE approval card (docs/features/handmade-books.md § Draw). One
 * render_pages through decideSpend: page 1 first (`first`, the default while nothing is drawn) or every page still to
 * draw (`rest`), never the cover (the child's own drawing), sheets only for people who appear only in the words (the
 * child's figures are their own sheets, never drawn). It ALWAYS waits for Approve, whatever the confirm setting:
 * `first_render` while nothing is drawn, else `plan_review` (a budget stop stays a budget stop). It spends nothing;
 * page 1 first is remembered in handmade.pilot. Returns what happened in words.
 */
export async function offerHandmadeBook(
  ctx: StudioContext,
  scope: Exclude<DrawScope, 'all'>,
  /** assertActive: a caller's own check once the prices are in (the AI-led draft: still drafting, the storyboard unchanged). */
  { assertActive, ...opts }: Pick<RunActionOptions, 'origin' | 'collectCard' | 'collectNextSteps' | 'caps' | 'runAt'> & { assertActive?: () => void } = {}
): Promise<StartedAction> {
  const prices = await priceBookFor(ctx);
  assertActive?.();
  const doc = ctx.session.doc;
  if (!doc.handmade) throw badRequest('This comic isn’t a handmade book.');
  const pageIds = handmadeDrawTargets(doc, scope);
  if (!pageIds.length) {
    const text = scope === 'rest' ? 'Every page is drawn or drawing already. Nothing was spent.' : 'There is no page left to draw first. Nothing was spent.';
    return finished({ status: 'nothing', message: text, nextSteps: [] });
  }
  // Page 1 first is named before the card is made (the card says "Draw page 1 first?"), and taken back when no card
  // came of it (no key, a model that is down, nothing left to draw): the bench then offers the quote again.
  const before = doc.handmade.pilot;
  if (scope === 'first') ctx.session.commit([{ op: 'handmade_pilot', pageId: pageIds[0] }], { origin: 'job', label: 'Page 1 first' });
  const action: SpendAction = { type: 'render_pages', pageIds, includeCover: false };
  // Never confirmed here, whoever asked: the card's Approve (or a priced button on it) is the confirmation.
  const decision = decideSpend(ctx, action, { ...opts, origin: opts.origin ?? 'user', confirmed: false, budgetApproved: false, handmadeBook: true }, prices);
  const gated = decision.kind === 'done' && decision.started.outcome.status === 'gated';
  if (scope === 'first' && !gated) {
    ctx.session.commit([before ? { op: 'handmade_pilot', pageId: before.pageId, verdict: before.verdict ?? null } : { op: 'handmade_pilot', pageId: null }], { origin: 'job', label: 'Page 1 first' });
  }
  // A forced gate never says 'go'; were it ever to, nothing starts here (a quote is all this asked for).
  return decision.kind === 'done' ? decision.started : finished({ status: 'nothing', message: 'Nothing was spent.', nextSteps: [] });
}

/**
 * After a handmade run that drew page 1 first: the rest is offered on its own approval card (a quote, never a spend),
 * so the Style check's "Looks like the cover" is that card's Approve. Never throws; does nothing for any other run.
 */
const offerRestAfterPilot = async (ctx: StudioContext, action: Extract<SpendAction, { type: 'render_pages' }>): Promise<void> => {
  try {
    const doc = ctx.session.doc;
    const pilot = doc.handmade?.pilot?.pageId;
    if (!pilot || !action.pageIds?.includes(pilot)) return;
    const page = findPage(doc, pilot);
    if (page?.render.status !== 'ready') return;
    // Page 1 drawn again ("Not quite", Redraw): the Style check asks afresh.
    if (action.force && doc.handmade?.pilot?.verdict) ctx.session.commit([{ op: 'handmade_pilot', verdict: null }], { origin: 'job', label: 'Page 1 drawn again' });
    if (ctx.session.doc.gate?.status === 'open') return;
    if (doc.pages.some((p) => isBusy(p.render))) return;
    if (!handmadeDrawTargets(doc, 'rest').length) return;
    await offerHandmadeBook(ctx, 'rest', { origin: 'job' });
  } catch (err) {
    logger.warn('comic_handmade_offer_rest_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
  }
};

/** A spend's estimate at real prices on the key that would draw it (feature handlers quote with it). */
export async function quoteSpendFor(ctx: StudioContext, action: SpendAction): Promise<SpendEstimate> {
  const prices = await priceBookFor(ctx);
  return estimateSpendAction(ctx.session.doc, action, spendActionIsByok(ctx.session.doc, action, ctx.keys), prices);
}

/**
 * The approval card's title for a handmade drawing, saying exactly what its Approve draws: "Draw page 1 first?" or
 * "Draw the other 14 pages?" (the bench heads the card with the whole book: "Draw your comic: 15 pages and 2 character
 * cards"). Null for any other spend.
 */
const handmadeGateTitle = (doc: ComicDoc, action: GatedSpend): string | null => {
  if (!doc.handmade || action.type !== 'render_pages' || action.includeCover !== false || action.force || !action.pageIds?.length) return null;
  const pilot = doc.handmade.pilot?.pageId;
  const drawn = doc.pages.some((p) => !!p.render.asset?.path);
  if (action.pageIds.length === 1) {
    const n = findPage(doc, action.pageIds[0])?.n ?? 1;
    // Page 1 first while nothing is drawn; one page still to draw afterwards is that page ("Draw page 9?").
    return !drawn && action.pageIds[0] === pilot ? `Draw page ${n} first?` : `Draw page ${n}?`;
  }
  return `Draw ${drawn ? 'the other ' : ''}${drawWhatWords(action.pageIds.length, 0)}?`;
};

/** The model and the key a drawing runs on, or the honest answer when it can't (delivered: no key, no access, retired). */
function drawRoute(ctx: StudioContext, opts: RunActionOptions, plan: Pick<SpendPlan, 'what' | 'kind'>): { spec: ImageModelSpec; byok: boolean } | { stop: StartedAction } {
  const doc = ctx.session.doc;
  const lock = lockOf(doc);
  // A comic locked to a model the registry no longer lists: never re-pointed at another one (§3.9).
  if (lock && !getImageModel(lock.modelId)) return { stop: modelUnavailable(ctx, opts, lock.modelId, "it's no longer offered in Comic Studio") };
  const { spec } = modelLabel(doc, plan.kind);
  if (!ctx.keys.openrouter?.key && !ctx.keys.gemini?.key) {
    return { stop: blocked(ctx, opts, noKeyText(doc, plan.what), 'info', [{ label: 'Add an API key', client: { type: 'open_settings', section: 'keys' } }]) };
  }
  const picked = imageRouteFor(spec, ctx.keys);
  if (!picked) {
    const needs = `${spec.routes.openrouter ? 'an OpenRouter' : 'a Gemini'} key`;
    if (lock) return { stop: modelUnavailable(ctx, opts, spec.nickname, `it needs ${needs}`) };
    return { stop: blocked(ctx, opts, `${spec.nickname} needs ${needs}. Add one in Settings → API keys.`, 'error') };
  }
  const denied = qualityProblem(ctx, opts, spec);
  if (denied === LOCKED_MODEL_ACCESS_REASON) return { stop: modelUnavailable(ctx, opts, spec.nickname, denied) };
  if (denied) {
    return {
      stop: blocked(ctx, opts, /\bStandard\b/.test(denied) ? denied : `${denied} Switch to Standard quality to keep going.`, 'warn', [
        { label: 'Switch to Standard quality', action: { type: 'patch', ops: [{ op: 'settings', patch: { quality: 'standard' } }] }, usd: 0 }
      ])
    };
  }
  return { spec, byok: picked.byok };
}

/** Why none of this comic's pages could be drawn right now (no key, no access to its model), as a notice; null when they
 *  can. Commits nothing: the offer of the book asks before it shows a price, and before it takes an Approve. */
export function drawingBlocked(ctx: StudioContext): Extract<Card, { type: 'notice' }> | null {
  const cards: Card[] = [];
  const route = drawRoute(ctx, { confirmed: false, collectCard: (c) => cards.push(c) }, { what: 'drawing your comic', kind: 'page' });
  return 'stop' in route ? (cards.find((c): c is Extract<Card, { type: 'notice' }> => c.type === 'notice') ?? null) : null;
}

/**
 * Everything startSpend decides before money moves, synchronously (validation, the lock, keys, access, the quote,
 * the gate). Terminal answers are delivered here; 'go' commits nothing.
 */
function decideSpend(ctx: StudioContext, action: GatedSpend, opts: RunActionOptions & { quoteBook?: boolean; handmadeBook?: boolean }, prices: PriceBook): SpendDecision {
  const done = (started: StartedAction): SpendDecision => ({ kind: 'done', started });
  const doc = ctx.session.doc;
  const problem = validateSpendAction(doc, action);
  if (problem) return done(blocked(ctx, opts, problem, 'info'));

  const plan = describeSpend(doc, action);
  const route = drawRoute(ctx, opts, plan);
  if ('stop' in route) return done(route.stop);

  // Priced for the key that will draw (the quote, the markup and the reserve agree), at real prices.
  const { spec, byok } = route;
  const estimate = estimateSpendAction(doc, action, byok, prices);
  if (estimate.imageCount <= 0) {
    // Everything requested is ready and current (R1): $0, with what exists and what's next.
    const nothing = nothingToDraw(doc, action, byok, costOf(ctx), prices);
    const held = action.type === 'render_pages' ? renderAllGate(doc, action) : null;
    const heldCard = held ? heldBackNotice(doc, held, byok, prices) : null;
    const cards: Card[] = [
      ...(heldCard ? [heldCard] : []),
      ...(nothing.breakdown
        ? [withPlanCounts({ type: 'breakdown' as const, id: newId('card'), view: 'status' as const, cover: true, ...(action.type === 'render_pages' && action.pageIds?.length ? { pageIds: action.pageIds } : {}) }, doc)]
        : [noticeCard('info', nothing.message)])
    ];
    deliver(ctx, opts, nothing.message, cards, nothing.steps);
    return done(finished({ status: 'nothing', message: nothing.message, nextSteps: nothing.steps }));
  }

  // Staleness is judged on the estimate that is reserved and charged (models.md §2.3: never under-quote; §3.4 7.7
  // tolerance). Server chips carry PriceBook quotes and start directly; a quote on another basis (the client's
  // registry-priced plan cards) that the real price outgrew by more than 15% + $0.01 gets a fresh real-price gate.
  const stale = opts.confirmed && quoteIsStale(action.quotedUsd, estimate);
  const normalReason = gateDecision(doc, estimate, opts.confirmed && !stale, {
    budgetApproved: opts.budgetApproved,
    pendingUsd: pendingUsdOf(ctx.session),
    priorUsd: opts.priorUsd,
    forceGate: stale ? 'policy' : opts.forceGate,
    redraw: !opts.confirmed && replacesCurrentArt(doc, action),
    action,
    governed: neverAskOffFor(ctx, opts)
  });
  // A handmade book's drawing always waits for Approve, whatever the confirm setting (never a small step): its own offer
  // (handmadeBook), and any other drawing of its pages nobody confirmed yet (the director naming pages, or anything that
  // reaches here without the offer). A new take keeps its own gate (force), and a re-quote whose price moved says so.
  const handmadeDraw = opts.handmadeBook || (!opts.confirmed && opts.staleFrom === undefined && !!doc.handmade && action.type === 'render_pages' && !action.force);
  const reason =
    handmadeDraw && normalReason !== 'budget'
      ? neverDrawn(doc)
        ? 'first_render'
        : 'plan_review'
      : opts.quoteBook && normalReason !== 'budget'
        ? 'plan_review'
        : normalReason;
  // A quote of 0 is a tap that asks for the card itself ("See page 1 in 4 looks"): no price moved, so none is named.
  if (reason) return done(createGate(ctx, action, estimate, reason, opts, { staleFrom: stale && action.quotedUsd ? action.quotedUsd : opts.staleFrom, prices }));
  return { kind: 'go', plan, spec, byok, estimate };
}

/** The image kinds a spend action can draw (its run's models, for the preflight). */
const runKinds = (action: GatedSpend): ImageJobKind[] => {
  switch (action.type) {
    case 'fix_panel':
      return ['panel'];
    case 'render_style_options':
      return [looksKind(action)];
    case 'render_sheets':
      return ['sheet', 'place'];
    case 'render_pages':
      return ['page', 'sheet', 'cover'];
    case 'edit_page':
      return ['edit'];
    case 'render_cover':
      return ['cover'];
    default:
      return [];
  }
};

/**
 * The image models a spend would draw with on this comic now (the preflight's models). An outage card's "Wait and
 * retry" (outageWait.ts) is moot once none of them is the model it waits for: the comic moved to another model.
 */
export const spendModelIds = (doc: ComicDoc, action: GatedSpend): string[] => {
  const pin = runPinOf(doc);
  return [...new Set(runKinds(action).map((k) => resolveJobFor(pin, k).spec.id))];
};

/**
 * What a spend costs on this comic now, with this request's prices (the figure a chip would quote), or undefined when it
 * cannot be priced. "Wait and retry" binds it when the blocked action carries no quote of its own, so the retry later
 * re-gates (an Approve card) rather than spend more than the person saw when they asked.
 */
export async function quoteSpendNow(ctx: StudioContext, action: GatedSpend): Promise<number | undefined> {
  try {
    const handler = actionHandlerFor(action.type);
    const doc = ctx.session.doc;
    const estimate = handler?.estimate
      ? await handler.estimate(ctx, action as SpendAction)
      : estimateSpendAction(doc, action, spendActionIsByok(doc, action, ctx.keys), action.type === 'recheck_page' ? undefined : await priceBookFor(ctx));
    return typeof estimate.usd === 'number' && Number.isFinite(estimate.usd) && estimate.usd >= 0 ? round4(estimate.usd) : undefined;
  } catch (err) {
    logger.warn('comic_wait_quote_failed', { projectId: ctx.projectId, action: action.type, message: (err as Error)?.message });
    return undefined;
  }
}

/** reliability.md §2: the money-safe preflight. Our own failure to check never blocks a run (null = go). */
const preflightFor = async (ctx: StudioContext, opts: RunActionOptions, action: GatedSpend, prices: PriceBook): Promise<RunPreflight | null> => {
  const pin = runPinOf(ctx.session.doc);
  const specs = [...new Map(runKinds(action).map((k) => resolveJobFor(pin, k).spec).map((spec) => [spec.id, spec] as const)).values()];
  if (!specs.length) return null;
  try {
    return await preflightImageRun({ specs, keys: ctx.keys, doc: ctx.session.doc, caps: opts.caps ?? ctx.caps ?? DEFAULT_CAPS, prices });
  } catch (err) {
    logger.warn('comic_preflight_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return null;
  }
};

/** A health reason inside a sentence: "Our last 3 calls failed…" → "our last 3 calls failed…" (names stay as they are). */
const lowerLead = (reason: string): string => (/^(Our|Every|Provider|Retrying)\b/.test(reason) ? reason[0].toLowerCase() + reason.slice(1) : reason);

/** "OpenRouter" / "Gemini" for a route. */
const ROUTE_NAMES: Record<ImageRoute, string> = { openrouter: 'OpenRouter', gemini: 'Gemini' };

/**
 * The preflight found the model down on every route this user can reach: start NOTHING (no reservation, no job,
 * no failed tiles, no spend), post ONE calm outage card with real options and a short honest line.
 */
const preflightBlocked = (ctx: StudioContext, opts: RunActionOptions, action: GatedSpend, go: Extract<SpendDecision, { kind: 'go' }>, pre: RunPreflight): StartedAction => {
  const doc = ctx.session.doc;
  const first = pre.blocked?.[0];
  const spec = getImageModel(first?.modelId) ?? go.spec;
  const reason = (first?.reason || `${spec.nickname} isn't being served right now`).replace(/[.\s]+$/, '');
  const card: Card = {
    type: 'model_outage',
    id: newId('card'),
    modelId: spec.id,
    options: pre.options.length ? pre.options : [{ kind: 'wait_and_retry' }],
    blockedAction: bindGated(doc, action) as unknown as StudioAction,
    origin: 'preflight'
  };
  const why = reason.includes(spec.nickname) ? reason : `${spec.nickname} is down right now (${lowerLead(reason)})`;
  const text = `I haven't started ${go.plan.what}: ${why}. Nothing was charged — your comic stays on ${spec.nickname} so every page matches.`;
  deliver(ctx, opts, text, [card]);
  for (const b of pre.blocked || [go.spec].map((s) => ({ modelId: s.id }))) {
    const blockedSpec = getImageModel(b.modelId);
    const route = blockedSpec ? imageRouteFor(blockedSpec, ctx.keys) : null;
    recordImageCall({
      userId: ctx.userId,
      projectId: ctx.projectId,
      modelId: b.modelId,
      ...(route ? { providerModel: route.model, route: route.route, byok: route.byok } : {}),
      kind: go.plan.kind,
      outcome: 'blocked',
      errorCode: 'MODEL_DOWN',
      providerCostUsd: null,
      billedUsd: 0
    });
  }
  logger.warn('comic_preflight_blocked', { projectId: ctx.projectId, action: action.type, models: (pre.blocked || []).map((b) => b.modelId) });
  const options = card.options.map((o) => (o.kind === 'switch_model' ? `switch to ${o.nickname}` : o.kind === 'other_route' ? o.label : o.kind === 'add_key' ? o.label : 'wait and retry automatically')).join(', ');
  return finished({
    status: 'blocked',
    code: 'PROVIDER_ERROR',
    say: text,
    message: `Not started: ${spec.nickname} is down on every route this account can use (${lowerLead(reason)}). Nothing was drawn and nothing was charged; the outage card offers: ${options}. Do not say the drawing is under way.`
  });
};

/**
 * The key an image spend draws on (credit-safety.md): the image client's own pick, or the same-payer route the preflight
 * chose. A route with no key is unknown to the balance check (it never blocks).
 */
const imagePayerOf = (ctx: StudioContext, spec: ImageModelSpec, useRoute?: ImageRoute): SpendPayer | null => {
  const picked = imageRouteFor(spec, ctx.keys);
  if (!picked) return null;
  const route = useRoute && useRoute !== picked.route && ctx.keys[useRoute]?.key && !!ctx.keys[useRoute]?.byok === picked.byok ? useRoute : picked.route;
  return { route, byok: picked.byok };
};

/** The same model on the payer's other route with a key of the same payer (pickAlternateRoute), or null. */
const otherImagePayer = (ctx: StudioContext, spec: ImageModelSpec, payer: SpendPayer): SpendPayer | null => {
  const key = ctx.keys[payer.route];
  const model = spec.routes[payer.route];
  if (!key?.key || !model) return null;
  const alt = pickAlternateRoute(spec, ctx.keys, { route: payer.route, model, key });
  return alt ? { route: alt.route, byok: !!alt.key.byok } : null;
};

/**
 * The balance check of an image spend (credit-safety.md): what the key that will draw has left, after what this comic is
 * drawing right now. When that own key is known to be short and the same model has a route on the person's other key
 * whose balance fits or is unknown (Gemini reports none), the run draws there instead (`useRoute`), as a run that hit
 * the empty key part-way would (release 308's rule): never blocked while another of their keys could pay.
 */
const imageBudgetFor = async (
  ctx: StudioContext,
  spec: ImageModelSpec,
  needUsd: number,
  useRoute?: ImageRoute
): Promise<{ budget: CreditBudget; useRoute?: ImageRoute; movedFrom?: { route: ImageRoute; leftUsd: number; held: boolean } }> => {
  const payer = imagePayerOf(ctx, spec, useRoute);
  if (!payer) return { budget: UNKNOWN_BUDGET, ...(useRoute ? { useRoute } : {}) };
  const budget = await creditBudgetFor(ctx, payer, { needUsd, heldUsd: heldUsdFor(ctx.session, payer) });
  if (!budget.known || budget.payer !== 'own_key' || fitsBudget(budget, needUsd)) return { budget, ...(useRoute ? { useRoute } : {}) };
  const other = otherImagePayer(ctx, spec, payer);
  if (!other?.byok) return { budget, ...(useRoute ? { useRoute } : {}) };
  const otherBudget = await creditBudgetFor(ctx, other, { needUsd, heldUsd: heldUsdFor(ctx.session, other) });
  if (otherBudget.known && !fitsBudget(otherBudget, needUsd)) return { budget, ...(useRoute ? { useRoute } : {}) };
  return { budget: otherBudget, useRoute: other.route, movedFrom: { route: payer.route, leftUsd: budget.leftUsd, held: !!budget.held } };
};

/**
 * What the key that draws this comic's pages (or the allowance) has left, after what this comic is drawing right now:
 * the plan of work's footer and its one balance check at Approve (workPlan.ts). Unknown when nothing reports it.
 */
export const pageBalanceFor = async (ctx: StudioContext, needUsd: number): Promise<CreditBudget> =>
  (await imageBudgetFor(ctx, modelLabel(ctx.session.doc, 'page').spec, needUsd)).budget;

/**
 * "Draw what fits": the leading pages of a render_pages run (with the sheets they need, never the cover) whose fresh
 * quote fits what is left, most pages first. The whole step did not fit, so the biggest smaller run is every page
 * without the cover when the step has one, else one page fewer; null when even one page doesn't fit (or there is no
 * smaller run). A run of the leading n pages never costs less than one of fewer pages, so the most that fit is a binary
 * search: about eight quotes for a 200-page book, not one per page.
 */
export const drawWhatFits = (
  doc: ComicDoc,
  action: Extract<SpendAction, { type: 'render_pages' }>,
  byok: boolean,
  prices: PriceBook | undefined,
  fits: (usd: number) => boolean
): { action: SpendAction; usd: number; pages: number } | null => {
  const targets = drawTargets(doc, action);
  const most = action.includeCover && coverWanted(doc, action.force) ? targets.length : targets.length - 1;
  if (most < 1) return null;
  const { pageIds: _ids, includeCover: _cover, quotedUsd: _quote, drawOverfull, ...rest } = action;
  const quote = (n: number): { action: SpendAction; usd: number; pages: number } => {
    const ids = targets.slice(0, n).map((p) => p.id);
    const overfull = drawOverfull?.filter((id) => ids.includes(id));
    const candidate: SpendAction = { ...rest, type: 'render_pages', pageIds: ids, ...(overfull?.length ? { drawOverfull: overfull } : {}) };
    return { action: candidate, usd: estimateSpendAction(doc, candidate, byok, prices).usd, pages: n };
  };
  let best: { action: SpendAction; usd: number; pages: number } | null = null;
  for (let lo = 1, hi = most; lo <= hi; ) {
    const mid = (lo + hi) >> 1;
    const q = quote(mid);
    if (fits(q.usd)) {
      best = q;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best && best.usd > 0 ? { ...best, action: { ...best.action, quotedUsd: best.usd } } : null;
};

/**
 * The balance check said no (credit-safety.md): nothing starts, ONE "Not enough credit" card says what the step needs,
 * what is left (a governed user reads percentages only) and the ways forward. An approval that was being approved stays
 * open (approveGate reopens a blocked start).
 */
const notEnoughCredit = (
  ctx: StudioContext,
  opts: RunActionOptions,
  action: GatedSpend,
  go: { plan: SpendPlan; byok: boolean; estimate: SpendEstimate },
  budget: Extract<CreditBudget, { known: true }>,
  prices?: PriceBook
): StartedAction => {
  const doc = ctx.session.doc;
  const step = { what: go.plan.what, usd: go.estimate.usd };
  const fits = action.type === 'render_pages' ? drawWhatFits(doc, action, go.byok, prices, (usd) => fitsBudget(budget, usd)) : null;
  const card = shortCreditCard(budget, step, fits ?? undefined);
  const words = shortCreditText(budget, step, costOf(ctx), fits ?? undefined, { young: youngCreatorFor(ctx, doc) });
  deliver(ctx, opts, words.text, [card]);
  logger.info('comic_credit_short', { projectId: ctx.projectId, action: action.type, payer: budget.payer, fits: fits?.pages ?? 0 });
  return finished({ status: 'blocked', message: words.outcome, say: words.text, code: 'BILLING_DENIED' });
};

/**
 * Whether starting `next` makes the open gate's action moot: the same kind of spend and, for pages, one that draws
 * every page the gate would still draw (and the cover when the gate has it). A single-page draw beside a pending
 * "Render all" leaves that gate open: the other pages keep their approval card instead of silently losing it.
 */
export const gateMootedBy = (doc: ComicDoc, gated: StudioAction, next: GatedSpend): boolean => {
  if (gated.type !== next.type) return false;
  if (gated.type !== 'render_pages' || next.type !== 'render_pages') return true;
  const waiting = Array.isArray(gated.pageIds) ? (gated.pageIds.length ? pageTargets(doc, gated) : []) : drawTargets(doc, gated);
  const drawing = new Set(drawTargets(doc, next).map((p) => p.id));
  if (waiting.some((p) => !drawing.has(p.id))) return false;
  if (gated.includeCover && coverWanted(doc, gated.force) && !(next.includeCover && coverWanted(doc, next.force))) return false;
  return true;
};

/** Drawing pages that are being written again right now: the person would pay for the story they just asked to replace. */
const beingRewritten = (ctx: StudioContext, action: GatedSpend, opts: RunActionOptions): boolean => {
  const planning = (ctx.session as StudioSessionApi & { planning?: { pageIds: string[] | 'all' } | null }).planning;
  if (action.type !== 'render_pages' || opts.planStep || !planning) return false;
  return planning.pageIds === 'all' || drawTargets(ctx.session.doc, action).some((p) => (planning.pageIds as string[]).includes(p.id));
};

async function startSpend(ctx: StudioContext, action: GatedSpend, opts: RunActionOptions): Promise<StartedAction> {
  // The page re-check is TEXT-priced (one vision call, no image): its own runner, same gate.
  if (action.type === 'recheck_page') return startRecheck(ctx, action, opts);
  const rewriting = () =>
    beingRewritten(ctx, action, opts)
      ? blocked(ctx, opts, `${OFFER_WAIT_WORDS.writing} Nothing was started.`, 'info')
      : null;
  const early = rewriting();
  if (early) return early;
  const prices = await priceBookFor(ctx);
  const first = decideSpend(ctx, action, opts, prices);
  if (first.kind === 'done') return first.started;
  // reliability.md §2: check before spending — no paid run starts on a model that is down everywhere we can reach.
  const pre = await preflightFor(ctx, opts, action, prices);
  if (pre && !pre.ok) return preflightBlocked(ctx, opts, action, first, pre);
  // credit-safety.md: what the key that will draw (or the allowance) has left, read before the final decision.
  const credit = await imageBudgetFor(ctx, first.spec, first.estimate.usd, pre?.useRoute);
  const budget = credit.budget;
  // The doc may have moved while the health and balance checks ran: decide again, synchronously up to the reservation.
  const go = decideSpend(ctx, action, opts, prices);
  if (go.kind === 'done') return go.started;
  const late = rewriting();
  if (late) return late;
  // A known shortfall starts nothing (no reservation, no job); an unknown balance never blocks.
  if (budget.known && !fitsBudget(budget, go.estimate.usd)) return notEnoughCredit(ctx, opts, action, go, budget, prices);
  const { plan, spec, byok, estimate } = go;
  // One line when the balance check moved the run to the person's other key.
  const moved = credit.movedFrom && credit.useRoute
    ? ` Your ${ROUTE_NAMES[credit.movedFrom.route]} key has ${formatUsd(credit.movedFrom.leftUsd)} left${credit.movedFrom.held ? ' after what’s drawing now' : ''}, so this run draws on your ${ROUTE_NAMES[credit.useRoute]} key (the same model).`
    : '';
  if (credit.movedFrom) logger.info('comic_credit_other_key', { projectId: ctx.projectId, from: credit.movedFrom.route, to: credit.useRoute });
  const doc = ctx.session.doc;

  // Proceeding: retire an open gate this spend makes moot (the same kind of spend covering everything it would draw).
  // The plan card quotes the cover with the pages; every page started some other way answers it (the cover is offered next).
  const open = doc.gate;
  const asked = open?.reason === 'plan_review' && open.action.type === 'render_pages' ? { ...open.action, includeCover: false } : open?.action;
  if (open?.status === 'open' && asked && gateMootedBy(doc, asked, action)) {
    // The Approve on the looks card with a look swapped for another: the same page, count and price, so it IS that approval.
    const swapped = opts.confirmed && action.type === 'render_style_options' && asked.type === 'render_style_options' && !!action.pageId && action.pageId === asked.pageId && styleDirectionCount(action) === styleDirectionCount(asked);
    commitGate(ctx, { ...open, status: swapped ? 'approved' : 'declined' }, 'job', { kind: 'close', status: swapped ? 'approved' : 'superseded', by: swapped ? 'user' : 'system' });
  }

  // "Render all" left overfull pages out of this run and its quote: say so now, with free fixes first.
  const held = action.type === 'render_pages' ? renderAllGate(doc, action) : null;
  const heldCard = held ? heldBackNotice(doc, held, byok, prices) : null;
  if (heldCard) deliver(ctx, opts, (heldCard as Extract<Card, { type: 'notice' }>).text, [heldCard]);

  // Pin the model (the lock), quality and override now so mid-run settings changes can't move this spend off
  // the quoted/authorised price (the latest sheets and pages are still used — see prepare()).
  const pinned = runPinOf(doc);
  const runner = new RenderRun(ctx, estimate, pinned, opts, byok, prices, credit.useRoute, action);
  runner.reserve();
  // Pages or the cover drawn outside the offered book: its card covers only what is left once they are on their way.
  const outside = !opts.planStep && (action.type === 'render_pages' || action.type === 'render_cover' || action.type === 'render_sheets');
  const message = `Started drawing ${plan.what} (${costOf(ctx).approx(estimate.usd)} on ${spec.nickname}).${moved} They appear on the board as they finish; I'll post when they're ready.${heldCard && held ? ` ${heldBackNote(held)}` : ''}`;
  let done: Promise<void>;
  switch (action.type) {
    case 'render_style_options':
      done = runner.styleOptions(action);
      break;
    case 'render_sheets':
      done = runner.sheets(action);
      break;
    case 'render_pages':
      // Handmade Books: page 1 drawn first → the rest is offered on its own card (a quote).
      done = runner.pages(action).then(() => (ctx.session.doc.handmade?.pilot ? offerRestAfterPilot(ctx, action) : undefined));
      break;
    case 'edit_page':
      done = runner.edit(action);
      break;
    case 'render_cover':
      done = runner.cover(action);
      break;
    case 'fix_panel':
      done = runner.panelFix(action);
      break;
    default:
      throw badRequest('Unknown spend action.');
  }
  // Caught before anything else is awaited: a run that fails at once is never an unhandled rejection.
  const settled = done.catch(() => undefined).finally(() => runner.releaseReservation());
  if (outside) await bookDrawingStarted(ctx);
  return {
    outcome: { status: 'started', message, estimate },
    done: settled,
    stoppedOnCredit: () => runner.stoppedOnCredit,
    stoppedOnStyle: () => runner.stoppedOnStyle
  };
}

/**
 * recheck_page (lettering.md §9): the PAID re-read of a drawn page — one vision call (QC, faces,
 * speakers' heads), then the balloons are re-laid around the art. Gated, budgeted and refused for
 * restricted accounts like every spend (the route refuses SpendActions); never runs without a key,
 * on a busy page, on an undrawn page or on art that didn't pass the content check. Honest outcome:
 * the message says what ran and what it cost, read from the ledger, not assumed.
 */
async function startRecheck(ctx: StudioContext, action: Extract<SpendAction, { type: 'recheck_page' }>, opts: RunActionOptions): Promise<StartedAction> {
  const doc = ctx.session.doc;
  const page = typeof action.pageId === 'string' ? findPage(doc, action.pageId) : undefined;
  if (!page) throw badRequest('That page is no longer in the plan.');
  if (isBusy(page.render)) return blocked(ctx, opts, `Page ${page.n} is still being drawn. Check it again once it is done.`, 'info');
  const asset = page.render.status === 'ready' ? page.render.asset : undefined;
  if (!asset?.path) {
    return blocked(ctx, opts, `Page ${page.n} isn't drawn yet, so there is nothing to check. Its balloons are in their planned places, for free.`, 'info');
  }
  if (!canServeToOwner(asset)) {
    return blocked(ctx, opts, `The safety check holds page ${page.n}'s drawing back, so it can't be checked again. Redraw it safer instead.`, 'warn');
  }
  const visionRoute = resolveTextRoute('vision', ctx.keys);
  if (!visionRoute) return blocked(ctx, opts, 'Connect a Gemini or OpenRouter key in Settings → API keys to re-check pages.', 'error');

  // A text spend: priced for the key the vision call runs on (text routes OpenRouter-first).
  const byok = visionRoute.key.byok;
  const estimate = estimateSpendAction(doc, action, byok);
  const stale = opts.confirmed && quoteIsStale(action.quotedUsd, estimate);
  const reason = gateDecision(doc, estimate, opts.confirmed && !stale, {
    budgetApproved: opts.budgetApproved,
    pendingUsd: pendingUsdOf(ctx.session),
    priorUsd: opts.priorUsd,
    forceGate: stale ? 'policy' : opts.forceGate,
    action,
    governed: neverAskOffFor(ctx, opts)
  });
  if (reason) return createGate(ctx, action, estimate, reason, opts, { staleFrom: stale ? (action.quotedUsd as number) : opts.staleFrom });
  const short = await textCreditShort(ctx, opts, action, estimate);
  if (short) return short;
  const open = ctx.session.doc.gate;
  if (open?.status === 'open' && open.action.type === action.type) {
    commitGate(ctx, { ...open, status: 'declined' }, 'job', { kind: 'close', status: 'superseded', by: 'system' });
  }

  const cost = costOf(ctx);
  // What THIS re-check cost, read from its own ledger entry (other runs may spend meanwhile).
  const entriesBefore = new Set(ctx.session.doc.spend.entries.map((e) => e.id));
  addPending(ctx.session, estimate.usd);
  // What the check found wrong with the drawing, apart from anything else it has to say.
  const checks: Card[] = [];
  const notices: Card[] = [];
  let out: LetterResult = { visionRan: false };
  try {
    let dataUrl: string;
    try {
      dataUrl = await ctx.assets.loadDataUrl(asset.path);
    } catch (err) {
      logger.warn('comic_recheck_load_failed', { projectId: ctx.projectId, pageId: page.id, message: (err as Error)?.message });
      return blocked(ctx, opts, `I couldn't open page ${page.n}'s picture to check it, so nothing was spent. Try again in a moment.`, 'error');
    }
    out = await letterPage(ctx, page.id, dataUrl, ctx.session.abort.signal, (card, check) => (check ? checks : notices).push(card), { forceVision: true });
  } finally {
    addPending(ctx.session, -estimate.usd);
  }
  // A stricter verdict than the picture has counts as it does after a drawing run; one a person or a second look gave stands.
  const had = findAsset(ctx.session.doc, asset.path)?.safety;
  const judged = safetyStatusOf(out.safety, ctx.rating ?? effectiveRating(ctx.session.doc, ctx.caps?.ratingCeiling).rating);
  let safety: ReturnType<typeof takeRenderSafetyFollowups> = { notices: [], steps: [] };
  if ((judged === 'blocked' || judged === 'over_rating') && had?.by !== 'admin' && had?.by !== 'second_opinion' && findPage(ctx.session.doc, page.id)?.render.asset?.path === asset.path) {
    await onRenderVerdict(ctx, { kind: 'page', id: page.id }, asset, mergeRenderVerdicts(out.safety, had));
    safety = takeRenderSafetyFollowups(ctx.session);
    notices.push(...safety.notices);
    const back = findPage(ctx.session.doc, page.id)?.render.asset;
    if (back && back.path !== asset.path && canServeToOwner(back)) await ctx.publishUrls([back.path]);
  }
  const spent = round4(
    ctx.session.doc.spend.entries.reduce((sum, e) => (!entriesBefore.has(e.id) && e.kind === 'qc' && e.label === `Check page ${page.n}` ? sum + (e.usd || 0) : sum), 0)
  );
  const qc = findPage(ctx.session.doc, page.id)?.render.qc;
  const faces = qc?.keepOut?.some((k) => k.kind === 'face');
  const overlay = ctx.session.doc.format.lettering !== 'in_art';
  const paid = `(${cost(spent || estimate.usd)})`;
  const current = findPage(ctx.session.doc, page.id);
  // What the check found is said here when no card of its own says it; "nothing to fix" only when no note stands at all.
  const quiet = current && !checks.length && !notices.length ? current : undefined;
  const fault = quiet ? pageFault(ctx.session.doc, quiet) : null;
  const found = fault ? lookSentence([page.n], () => fault) : quiet && handmadePasses(qc?.handmade) === false ? handmadeCheckWords(qc?.handmade).text : '';
  const said = found || (quiet && !pageReason(ctx.session.doc, quiet) ? 'My check noted nothing to fix.' : '');
  const held = judged === 'blocked' && notices.length > 0;
  const message = !out.visionRan
    ? out.visionError?.code === 'BILLING_DENIED'
      ? // Usage left / a spending limit said no: say THAT (its message is already in the user's terms), not "try later".
        `${out.visionError.userMessage.replace(/[.!]?\s*$/, '.')} ${overlay ? `Page ${page.n}'s balloons are in their planned places instead` : `Page ${page.n} is unchanged`}. Nothing was spent.`
      : `I couldn't check page ${page.n} just now${overlay ? ', so its balloons are in their planned places' : ''}. ${spent ? `The try cost ${cost(spent)}.` : 'Nothing was spent.'}`
    : held
      ? `I checked page ${page.n} again ${paid}. ${current?.render.asset && current.render.asset.path !== asset.path ? 'The drawing before this one is back.' : 'The drawing is hidden now.'}`
      : out.unread
        ? // No second card that offers the same check again: it was just made.
          `I checked page ${page.n} again ${paid} and couldn't read the drawing. Have a look at it yourself.`
        : [`I checked page ${page.n} again ${paid}${overlay ? ` and placed its balloons around the drawing${faces ? ', clear of the faces' : ''}` : ''}.`, said].filter(Boolean).join(' ');
  const cards = out.unread || held ? notices : [...notices, ...checks];
  // Priced as the tap will be, from this person's own prices.
  const prices = safety.steps.length ? await priceBookFor(ctx) : undefined;
  const steps = safety.steps.map((s) => {
    const { action } = s;
    if (!action || !isSpendAction(action) || typeof action.quotedUsd === 'number') return s;
    const { usd } = estimateSpendAction(ctx.session.doc, action, spendActionIsByok(ctx.session.doc, action, ctx.keys), prices);
    return { ...s, action: { ...action, quotedUsd: usd }, usd };
  });
  deliver(ctx, opts, message, cards.length ? cards : [noticeCard(!out.visionRan ? 'warn' : out.unread || found ? 'info' : 'success', message)], steps);
  return finished({ status: 'done', message });
}

// ── Render run ───────────────────────────────────────────────────────────────

interface CompileOpts {
  /** Safe take: one notch gentler (safety.md §3.2). */
  safe?: boolean;
  /** Page jobs: attach the PAGE LAYOUT GUIDE as Image 1 (plan §4.2; prepare() sets it while COMIC_LAYOUT_GUIDE is on). */
  layoutGuide?: boolean;
  /** Drawn to the layout (LAY-2): the cells the guide shows (prepare() sets it with layoutGuide on a cells page). */
  cells?: readonly Cell[];
  /**
   * Rating CEILING for the art (the account-age ceiling): the compilers take min(effectiveRating(doc), rating),
   * so a kids comic is never drawn above PG whatever is passed (P1-RENDER).
   */
  rating?: ContentRating;
  /** Ship 2: compile without the `__board__` reference (it could not be made; prepare() recompiles once). */
  board?: false;
  /** P5-TRUTH (COMIC_STORY_FIXES for this user): the compilers' truth fixes. */
  storyFixes?: boolean;
  /** COMIC_STYLE_SAMPLES for this user: a comic its drawings lead is drawn from them (style-from-drawings.md). */
  styleSamples?: boolean;
  /** A route's reference cap that would have cut a drawing: compile again within it (imageClient ReferenceCapError). */
  refCap?: number;
  /** VIS-4: POSE GUIDE images go (compileOpts, COMIC_DRAW_GUIDES); false compiles without them (a figure could not be
   *  drawn; prepare() recompiles once). */
  poseGuides?: boolean;
}

// ── Generated references (pro plan §4.4; prepare() makes them, never stored) ──
// `__panel__` (fix_panel Image 1: the panel's crop; raster.cropForPanel) and `__page__` (fix_panel Image 2: the page's
// current drawing) are named in prompts.ts, which compiles them (compilePanelFix).
export { PAGE_REFERENCE_PATH, PANEL_REFERENCE_PATH };
/** The software reference board (consistency/contactSheet.ts boardImage). */
export const BOARD_REFERENCE_PATH = '__board__';
const GENERATED_REFERENCES: ReadonlySet<string> = new Set([PANEL_REFERENCE_PATH, PAGE_REFERENCE_PATH, BOARD_REFERENCE_PATH]);

/** An item of a scheduled run: it starts once the item named by `after` has landed (none, unknown or a cycle: at once). */
export interface AfterItem {
  id: string;
  after?: string | null;
  /** An optional source of checked artwork. Wait for its verdict, then proceed even if that drawing failed. */
  evidenceAfter?: string | null;
}

/**
 * Run items with a per-item `after` dependency (pro plan §4.2: "inside a chain page k starts when page k−1's image is
 * stored"). `settle: 'done'` lands an item when its run settles; `'stored'` as soon as it calls `landed()` (its image is
 * stored) or its run settles, whichever is first — a failed predecessor (its run recorded the failure and returned)
 * never blocks its chain. A predecessor whose run THREW stops its chain (its dependents never start), as a throw from
 * page 1 always stopped the pages after it; everything already started is waited for before the throw is passed on, so
 * the run never reports done while a page is still drawing. Promises only: no timer, no polling. Unknown or self
 * dependencies, and cycles, start at once.
 */
export async function runAfter<T extends AfterItem>(items: readonly T[], run: (item: T, landed: () => void) => Promise<void>, settle: 'stored' | 'done' = 'done'): Promise<void> {
  const ids = new Set(items.map((i) => i.id));
  const dep = new Map<string, string | null>();
  for (const i of items) dep.set(i.id, i.after && i.after !== i.id && ids.has(i.after) ? i.after : null);
  for (const i of items) {
    const seen = new Set([i.id]);
    for (let at = dep.get(i.id) ?? null; at; at = dep.get(at) ?? null) {
      if (seen.has(at)) {
        dep.set(i.id, null);
        break;
      }
      seen.add(at);
    }
  }
  const evidence = new Map<string, string>();
  for (const item of items) {
    const source = item.evidenceAfter;
    if (!source || !ids.has(source)) continue;
    // Never introduce a cycle with an existing ordering edge (including another optional edge).
    const stack = [source];
    const seen = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const next of [dep.get(id), evidence.get(id)]) if (next) stack.push(next);
    }
    if (!seen.has(item.id)) evidence.set(item.id, source);
  }
  const signal = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
  };
  const signals = new Map(items.map(item => [item.id, { landed: signal(), done: signal() }]));
  const threw = new Set<string>();
  const settled = await Promise.allSettled(
    items.map(async (item) => {
      const before = dep.get(item.id);
      const source = evidence.get(item.id);
      const mine = signals.get(item.id)!;
      try {
        if (before) {
          await signals.get(before)!.landed.promise;
          if (threw.has(before)) {
            threw.add(item.id);
            return;
          }
        }
        if (source) await signals.get(source)!.done.promise;
        await run(item, settle === 'stored' ? mine.landed.resolve : () => undefined);
      } catch (err) {
        threw.add(item.id);
        throw err;
      } finally {
        mine.landed.resolve();
        mine.done.resolve();
      }
    })
  );
  const bad = settled.find((s): s is PromiseRejectedResult => s.status === 'rejected');
  if (bad) throw bad.reason;
}

/** How often a page looks whether its characters' pictures have landed, and when it stops waiting for one that hangs. */
const SHEET_POLL_MS = 200;
const SHEET_WAIT_MS = 10 * 60_000;

interface ImageJob {
  target: RenderTarget;
  kind: ImageJobKind;
  spend: SpendKind;
  /** Spend/ledger label ("Page 3"). */
  label: string;
  /** Live status line ("Drawing page 3"). */
  activityLabel: string;
  /** Compile against the CURRENT doc (so freshly drawn sheets/pages are used). */
  compile: (doc: ComicDoc, opts: CompileOpts) => CompiledImageJob;
  /** Render state before this run touched it (restored on cancel). */
  prev: { status: RenderState['status']; error?: string; hasAsset: boolean; current?: boolean };
  /** Failure keeps the previous status (edits: the existing page is still good). */
  keepStatusOnFailure?: boolean;
  region?: Box;
  regionShape?: 'ellipse';
  /**
   * A page edit that pastes back only its region (pinned spots, a marked area): it draws no panel's plan, so its version
   * keeps the drawing's own record per panel (extraMeta) and stamps no stance as drawn (versionMeta).
   */
  regionOnly?: true;
  /** Single-panel edits keep the existing attempt/lock pipeline, without automatic generation retries. */
  singleRequest?: boolean;
  panelCrop?: Box;
  /** Recheck a scoped edit against the live image immediately before dispatch and paste. */
  assertCurrent?: () => void;
  /** Page id to QC + letter after the image lands. */
  qcPageId?: string;
  /** "This page in 4 looks": the page this look's picture draws (target = the look; kind 'page', so it is that page's job). */
  lookPageId?: string;
  /** Implicit request (draw what is missing or out of date): reuse rules R2/R3/R7 apply. */
  implicit: boolean;
  /** Start with the safe-take compile (explicit "Redraw safer"). */
  safe?: boolean;
  /** Edit instruction / redraw note recorded on the version. */
  note?: string;
  /** Doc view this job compiles and hashes against (textless cover). */
  docFor?: (doc: ComicDoc) => ComicDoc;
  /** Ops committed together with the new asset (textless cover → overlay title). */
  landedOps?: () => DocOp[];
  /** Already re-queued once after a provider rate limit. */
  requeued?: boolean;
  /** Already moved once from the newest everyday model to the one before it (stepBackModel). */
  steppedBack?: boolean;
  /** What failed attempts before a re-queue were charged (carried into the final failure). */
  failedCharged?: number;
  // --- Ship 2 (pro plan §4.4, §10 K2b) ---
  /** The panel a `__panel__` reference crops (fix_panel). */
  panelId?: string;
  /** fix_panel: the panel's verified rectangle the `__panel__` crop is made from (panelEditBounds at the start). */
  panelBox?: Box;
  /** fix_panel: the page check after the save is scoped to this panel (`parent`: the report of the drawing it replaced). */
  panelCheck?: { n: number; parent?: QcReport; picks?: string[] };
  /** Turn the model's image into what is stored (fix_panel: paste into a copy of the page; edit_page: region paste-back). */
  finish?: (input: { drawn: string; base: () => Promise<string>; doc: ComicDoc; aspect: string }) => Promise<string | null>;
  /** The model's image can't be stored as it came: no finished image = the job fails honestly (paid, nothing changed). */
  finishRequired?: boolean;
  /** Preserve untouched pixels after a scoped edit's local composite. */
  losslessSave?: boolean;
  /** Extra VersionMeta for the new version (fix_panel: the copied cuts, parts, parentPath). */
  extraMeta?: (doc: ComicDoc) => Partial<VersionMeta>;
  /** VIS-2: the panels whose light filters this job's landing replaces (a redraw that drew their mood). */
  lightPanelIds?: string[];
  /** VIS-2: a directed take: its landing carries its own free Undo under this label (back to the earlier take). */
  takeUndo?: string;
  /**
   * VIS-3 (Point and say): the pinned spots this job draws — outlined and numbered on the page reference
   * (`__spots__`), cleared with their doodles when it lands, recorded on the version (VersionMeta.change), and its page
   * check also looks for stray guide lines or circles. `guides`: how many doodles were asked to ride along; `held`: how
   * many waited because guide pictures are off for this account.
   */
  pins?: { ids: string[]; spots: Spot[]; guides: number; held?: number };
  /** Page jobs: "Redraw with my layout" — with COMIC_LAYOUT_GUIDE on, the guide is drawn from the page's frames (render_pages.followFrames). */
  followFrames?: boolean;
  /** Called once the image is stored (a scheduled run's `after` dependency with settle 'stored'). */
  onStored?: () => void;
  /** Draw at this resolution (nearest the job's model supports) instead of the kind's: place/prop anchor sheets at
   *  ANCHOR_SHEET_RES, exactly what the render_pages quote priced (anchorSheetJobFor). */
  resolution?: Resolution;
  /** Handmade Books: the style meter's reading of this job's paper-free art (set by the paper finish, read by the page check). */
  handmadeFit?: HandmadeFit;
}

interface JobResult {
  job: ImageJob;
  ok: boolean;
  skipped?: boolean;
  error?: string;
  /** Reused for free (R2/R3/R7): what drawing it would have cost. */
  savedUsd?: number;
  /** Which reuse rule put it there (the completion says it honestly). */
  reuse?: 'R2' | 'R3' | 'R7';
  /** Drawn, but the content check blocked it. */
  blocked?: boolean;
  /** …and the previous version is current again. */
  previousBack?: boolean;
  /** Came back in another shape ("1:1"), requested `want`. */
  aspect?: { got: AspectRatio; want: AspectRatio };
  /** The provider rate-limited it (even if a retry worked). */
  rateLimited?: boolean;
  /** "OpenRouter · 429 · 17:42 UTC" — sanitized, for the completion message. */
  detail?: string;
  /** Drawn on the safe-take retry after the image model's filter declined the first take. */
  saferTake?: boolean;
  /** Failure: the last error as thrown (provider facts for the outage card) and its code. */
  raw?: unknown;
  code?: StudioErrorCode;
  /** Failure: what this target's failed attempts were charged (0 when the provider billed nothing). */
  chargedUsd?: number;
}

/**
 * `reroute`: draw the job again now. Its key was refused for credit and the same model has a same-payer route left, or
 * the newest model is not served for this key yet and the comic stepped back to the everyday model before it.
 */
type DrawOutcome = { kind: 'done' } | { kind: 'requeue'; afterMs: number } | { kind: 'reroute' };

const restoredStatus = (prev: ImageJob['prev']): RenderState['status'] =>
  prev.status === 'queued' || prev.status === 'rendering' ? (prev.hasAsset ? 'ready' : 'none') : prev.status;

/**
 * The look for a doc that never chose a style: the one preset ranker's best fit (shared/comic/stylePresets.ts
 * rankPresets). `audience` is a kids book shape's own (bookShape.ts), for a young creator whose brief does not say it.
 */
export const pickDefaultPreset = (doc: ComicDoc, audience?: RankAudience): StylePreset => getStylePreset(rankPresets(doc, { audience })[0]) || STYLE_PRESETS[0];

export const presetStylePatch = (preset: StylePreset, status: StyleBible['status']): Partial<Omit<StyleBible, 'options'>> => ({
  status,
  name: preset.name,
  spec: preset.spec,
  palette: [...preset.palette],
  linework: preset.linework,
  avoid: [...preset.avoid],
  presetId: preset.id
});

/** Every user reference path (style, cast, places) — the fallback for VersionMeta.refPaths when a compiler reports none. */
const userRefPaths = (doc: ComicDoc): Set<string> =>
  new Set([...doc.style.refs, ...doc.cast.flatMap((c) => c.refs), ...doc.places.flatMap((p) => p.refs)].map((r) => r.path).filter(Boolean));

/**
 * Unchecked user uploads among these paths (safety.md §3.2 lazy check): uploaded refs with no safety
 * verdict, AND model sheets with source 'upload' and no verdict — a sheet brought back by Undo of a
 * character / place removal (restoredRef: its provenance can't be proven, so it comes back as an
 * upload with no verdict). A sheet the runner drew itself keeps source 'generated' and its own check.
 */
const uncheckedRefs = (doc: ComicDoc, paths: string[]): RefAssetLike[] => {
  const wanted = new Set(paths);
  const out: RefAssetLike[] = [];
  const seen = new Set<string>();
  const sheets = [...doc.cast.map((c) => c.sheet?.asset), ...doc.places.map((p) => p.sheet?.asset)];
  for (const r of [...doc.style.refs, ...doc.cast.flatMap((c) => c.refs), ...doc.places.flatMap((p) => p.refs), ...sheets]) {
    if (!r?.path || seen.has(r.path) || !wanted.has(r.path)) continue;
    seen.add(r.path);
    if (r.source !== 'upload' || r.safety) continue;
    out.push(r as RefAssetLike);
  }
  return out;
};
type RefAssetLike = ComicDoc['cast'][number]['refs'][number];

/** Lazy checks in flight per session (two parallel pages sharing a photo check it once). */
const refChecks = new WeakMap<StudioSessionApi, Map<string, Promise<'allow' | 'block' | 'unavailable'>>>();

/** The page a job draws: its target, or the page a look's picture draws. */
const drawnPageId = (job: Pick<ImageJob, 'target' | 'lookPageId'>): string | undefined => job.lookPageId ?? (job.target.kind === 'page' ? job.target.id : undefined);

class RenderRun {
  private readonly session: StudioSessionApi;
  /** Captured at start: only an explicit cancel stops this run (not a closed tab). */
  private readonly signal: AbortSignal;
  private readonly slots: Semaphore;
  private readonly inflight: InflightJobs;
  private readonly results: JobResult[] = [];
  private readonly notices: Card[] = [];
  /** Pages of this run that came out differently from the plan: marked on the result card and named in one sentence. */
  private readonly lookAt = new Set<string>();
  /** Pages of this run whose own check card stays on the message: it says the fault, so the sentence does not say it too. */
  private readonly saidOnCard = new Set<string>();
  /** Pages of this run whose check could not read the drawing: told as that, never as a fault. */
  private readonly unread = new Set<string>();
  /** What the page check raised, per page: one page keeps its card with the fixes, more become marks (finishProgress). */
  private readonly checks: { pageId: string; card: Card }[] = [];
  /** Sentences of the run that belong in its result, not on a card (the look the studio picked). */
  private readonly asides: string[] = [];
  /** Chips this run adds in front of the doc-state next steps (aspect fixes, fresh takes). */
  private readonly extraSteps: NextStep[] = [];
  /** Fit, Redraw and Keep for each page or cover that came back in another shape: chips for one, marks for several. */
  private readonly shapeSteps: NextStep[][] = [];
  private stopReason: string | null = null;
  /** Same hand (STY-3): page 1 of this samples-led run (drawn first and alone; its check may stop the run in Exactly). */
  private pilotPageId: string | null = null;
  /** The run stopped on page 1's miss (StartedAction.stoppedOnStyle; its completion carries the Style check card). */
  private styleStopped = false;
  /**
   * Page 1 missed earlier and this run draws it again (Redraw page 1 closer, or page 1 alone): its check records the new
   * verdict (a pass lets the Style check's Keep going draw the rest; a miss keeps the card asking), never a stop.
   */
  private pilotRejudge = false;
  /**
   * credit-safety.md: routes whose key was refused for credit in this run (imageClient creditRefusalOf). Never called
   * again by this run: every attempt checks it first and every request excludes it from the image client's fallback.
   */
  private readonly refusedRoutes = new Set<ImageRoute>();
  /** Every key refusal of this run, one per route in order (quota or credit), for the stop reason and its one card. */
  private readonly refusals: RefusedKey[] = [];
  /** Who pays for the refused keys (the run's own payer: a continuation never changes it). */
  private refusedByok: boolean | null = null;
  /** The run stopped on a key refusal with no same-payer route left: its completion carries one credit card. */
  private creditStopped = false;
  /** Same-payer continuations already said (one notice per switch). */
  private readonly continued = new Set<string>();
  /** Their notices, posted with the completion unless the run then stopped on credit (its card tells the whole story). */
  private readonly continuedNotes: Card[] = [];
  private spentUsd = 0;
  private savedUsd = 0;
  /** Estimate still held as pending spend (released as images land or the run ends). */
  private reservedLeft = 0;
  /** The part of it whose billing hold is made (images on the wire): heldUsdFor leaves it to the usage status. */
  private onWireUsd = 0;
  private progressId: string | null = null;
  /** What this approval's earlier steps already said in the message this run goes on in (runEnd.ts carriedRun). */
  private carried = '';
  private carriedMarks: Attention[] = [];
  private progressCard: Extract<Card, { type: 'renders' }> | null = null;
  /** The live progress card sits in the director's message; the completion is appended. */
  private hosted = false;
  /**
   * The director's message can still take the card: false once the run awaited anything before
   * its progress card (style directions proposed by the writer) — the reply may be committed by then.
   */
  private hostable = true;
  /** A late director run's own progress message, committed after the director's reply. */
  private progressPosted: Promise<void> | null = null;
  private readonly started = Date.now();
  /** One image at a time after the provider rate-limited this run (incident 2026-10-22). */
  private serial = false;
  private inFlight = 0;
  private turnWaiters: (() => void)[] = [];
  /** Prices in this user's terms (governed users read usage, never dollars). */
  private readonly cost: CostFormatter;
  /** Program 5 flags for this request (P5-TRUTH: story fixes in every compile, scene chains in the run). */
  private readonly p5: P5Flags;

  constructor(
    private readonly ctx: StudioContext,
    private readonly estimate: SpendEstimate,
    private pinned: RunPin,
    private readonly opts: RunActionOptions,
    private readonly byok: boolean,
    /** Real prices (live list + observed; listUsd on every spend entry). */
    private readonly prices?: PriceBook,
    /** The preflight found the primary route down and the same model up on a same-payer route. */
    private readonly preferRoute?: ImageRoute,
    /** The action this run carries out (the mid-run outage card narrows it to what failed). */
    private readonly action?: GatedSpend
  ) {
    this.session = ctx.session;
    this.signal = opts.signal ?? ctx.session.abort.signal;
    this.slots = slotsFor(ctx.session);
    this.inflight = inflightFor(ctx.session);
    this.cost = costOf(ctx);
    this.p5 = p5FlagsFor(ctx.caps?.admin === true);
    this.signal.addEventListener('abort', this.onAbort, { once: true });
  }

  /** Compile options for every compiler: the safe take and the account's rating ceiling (the compiler takes the minimum). */
  private compileOpts(opts: CompileOpts): CompileOpts {
    const rating = this.ctx.caps?.ratingCeiling ?? this.ctx.rating;
    return {
      ...(opts.safe ? { safe: true } : {}),
      ...(rating ? { rating } : {}),
      ...(opts.board === false ? { board: false as const } : {}),
      ...(this.p5.storyFixes ? { storyFixes: true } : {}),
      ...(styleSamplesOn(this.ctx.caps) ? { styleSamples: true } : {}),
      ...(opts.refCap !== undefined ? { refCap: opts.refCap } : {}),
      // VIS-4: pose figures and drawings go as POSE GUIDE images only where COMIC_DRAW_GUIDES is on for this person.
      ...(drawGuidesOn(this.ctx.caps) && opts.poseGuides !== false ? { poseGuides: true } : {})
    };
  }

  /** The everyday model this run's style tests moved to on their own (stepBackModel); the comic's own model is untouched. */
  private swatchModelId?: string;

  /** VIS-4: jobs that sent a POSE GUIDE (their page check also looks for the figure's lines left in the art). */
  private readonly posedJobs = new WeakSet<ImageJob>();

  /** Waiters for a serial turn give up on cancel (removed when the run ends: no listener build-up per session). */
  private readonly onAbort = () => this.wakeTurns();

  /** Hold this run's estimate as pending spend so a concurrent budget check counts it. */
  reserve() {
    this.reservedLeft = this.estimate.usd;
    addPending(this.session, this.reservedLeft);
  }

  /** Give back whatever estimate never landed (run failed, cancelled, or had no jobs). For when every job is settled. */
  releaseReservation() {
    if (this.reservedLeft > 0) addPending(this.session, -this.reservedLeft);
    this.reservedLeft = 0;
    if (this.onWireUsd > 0) addOnWire(this.session, -this.onWireUsd);
    this.onWireUsd = 0;
    this.signal.removeEventListener('abort', this.onAbort);
  }

  /**
   * A job's billing hold, counted as on the wire until it is settled or released (once): the governed balance check
   * then sets aside only the part of this run's quote that has no hold yet (heldUsdFor).
   */
  private holdOnWire(reservation: BillingReservation, usd: number): BillingReservation {
    let held = Math.max(0, round4(usd));
    this.onWireUsd = round4(this.onWireUsd + held);
    addOnWire(this.session, held);
    const done = () => {
      if (!(held > 0)) return;
      const back = Math.min(held, this.onWireUsd);
      this.onWireUsd = round4(this.onWireUsd - back);
      addOnWire(this.session, -back);
      held = 0;
    };
    return {
      settle: (args) => {
        done();
        return reservation.settle(args);
      },
      release: (reason) => {
        done();
        return reservation.release(reason);
      }
    };
  }

  /** Release part of the pending reservation (a reuse that cost nothing). */
  private releaseShare(usd: number) {
    const share = Math.min(Math.max(0, usd), this.reservedLeft);
    if (share > 0) {
      this.reservedLeft = round4(this.reservedLeft - share);
      addPending(this.session, -share);
    }
  }

  /** What one image of this job would cost at the pinned quality (savedUsd, reservation shares, chip quotes). */
  private priceOf(job: Pick<ImageJob, 'kind' | 'resolution'>): number {
    // An anchor sheet at its own resolution is priced as its quote line was (anchorSheetJobFor).
    if (job.resolution) return round4(anchorSheetUnitUsd(this.pinned, this.prices) * (this.byok ? 1 : PLATFORM_MARKUP));
    // The basis the run was reserved at (its PriceBook), so shares and chip quotes agree with the reservation.
    return priceImageJobs(this.session.doc, [{ kind: job.kind, count: 1 }], this.byok, this.prices, this.pinFor(job.kind)).usd;
  }

  private commit(ops: DocOp[], label?: string) {
    return commitAs(this.ctx, ops, 'job', label);
  }

  /**
   * A character picture landing: a page that is a chosen look's picture was drawn before that character had one in this
   * look, and the character was drawn to match it, so it stays current in the same commit (lookPage.ts restampKeptPage).
   */
  private withKeptPages(job: ImageJob, ops: DocOp[]): DocOp[] {
    const before = this.session.doc;
    const kept = job.target.kind === 'sheet' ? before.pages.filter((p) => isKeptLook(before, p)) : [];
    if (!kept.length) return ops;
    const after = applyOps(before, ops);
    // The old picture was marked, or its new drawing failed once already: this one is still the same renewal.
    const renewed = job.target.kind === 'sheet' && (job.prev.status === 'stale' || (job.prev.status === 'failed' && !job.prev.current)) ? [job.target.id] : [];
    return [...ops, ...kept.flatMap((p) => restampKeptPage(before, after, p.id, renewed))];
  }

  /** VIS-3: the pins a fix drew go when it lands, with their doodles (pins.ts pinsLandedOps, read at landing). */
  private pinsLanded(pageId: string, ids: readonly string[]): DocOp[] {
    const page = findPage(this.session.doc, pageId);
    return page ? pinsLandedOps(page, ids) : [];
  }

  /**
   * VIS-2 (docs/features/direct.md § Light filters): a fresh drawing of a page drew every panel's light, and a panel
   * redraw that carried a mood pick drew that panel's, so their free light filters go in the same commit.
   */
  private lightLandedOpsFor(job: ImageJob): DocOp[] {
    if (job.target.kind !== 'page') return [];
    const page = findPage(this.session.doc, job.target.id);
    if (!page) return [];
    if (job.kind === 'page') return lightLandedOps(page);
    return job.lightPanelIds?.length ? lightLandedOps(page, job.lightPanelIds) : [];
  }

  /**
   * VIS-2: a directed take's own Undo: back to the earlier take for free (render_use of the drawing it was made from,
   * with the light filters it replaced and, VIS-3, the pins it drew: their words and doodles wait in the tray again), and
   * Redo brings the new take back. What was spent stays spent; the new take stays in Versions. Null for any other job,
   * or without a drawing to go back to. `pinOps`: the landing's pins op only (a page's doodles are never a client op;
   * pinsLandedOps leaves the landed pins' doodles on the page, so the pins come back pointing at them).
   */
  private takeUndoFor(job: ImageJob, newPath: string, parentPath: string | undefined, lightOps: DocOp[], pinOps: DocOp[] = []): { label: string; undo: { forward: DocOp[]; inverse: DocOp[]; note: string } } | null {
    if (!job.takeUndo || job.target.kind !== 'page' || !parentPath || parentPath === newPath) return null;
    const target = job.target;
    const at = Date.now();
    const landed = [...lightOps, ...pinOps];
    return {
      label: job.takeUndo,
      undo: {
        forward: [{ op: 'render_use', target, path: newPath, at }, ...landed],
        inverse: [...inverseOpsOf(this.session.doc, landed), { op: 'render_use', target, path: parentPath, at }],
        note: PAID_TAKE_UNDO_NOTE
      }
    };
  }

  /** A spend chip always carries its quote (a tap is the confirmation; a stale quote re-gates instead of overspending). */
  private priced(step: NextStep): NextStep {
    const action = step.action;
    if (!action || !isSpendAction(action) || typeof action.quotedUsd === 'number' || actionHandlerFor(action.type)) return step;
    const usd = estimateSpendAction(this.session.doc, action, this.byok, this.prices).usd;
    return { ...step, action: { ...action, quotedUsd: usd }, usd };
  }

  /** A job message in the user's terms (the governed-dollars safety net). */
  /**
   * Every message this run posts says when the run started (Msg.runAt): its outcome, landing after a reply the director
   * wrote while it drew, never moves the chat past that reply's question (settle.ts movesOn). A run the person
   * confirmed earlier (a chained redraw, a "wait and retry") says when they confirmed it (RunActionOptions.runAt).
   */
  private message(msg: Msg): Msg {
    return governMsg(this.ctx, stampRunAt(this.opts, { ...msg, text: this.inVoice(msg.text), runAt: this.started }));
  }

  /** The run's own words in this person's voice: a young creator reads "picture 2 on page 3", never "panel 2". */
  private inVoice(text: string): string {
    return plainCopy(text, voiceFor(this.ctx, this.session.doc));
  }

  /** The Director's own reply once it holds the run's result: still that reply (no run stamp), in the user's terms. */
  private replyWithResult(msg: Msg): Msg {
    return governMsg(this.ctx, msg);
  }

  // ── Action bodies ─────────────────────────────────────────────────────────

  async pages(action: Extract<SpendAction, { type: 'render_pages' }>): Promise<void> {
    const doc = this.session.doc;
    // "Render all" draws only what the plan-fit gate lets through (held-back pages are out of the run and its quote).
    const pages = drawTargets(doc, action);
    const sheets = missingSheetsFor(doc, pages);
    const sheetJobs = sheets.map((c) => this.sheetJob(c, false));
    // Ship 2 (B4/B7): exactly the anchor sheets the quote listed (never its unused or skipped ones). None until the run
    // draws anchors (consistency/schedule.ts runDrawsAnchors).
    const anchorJobs = this.anchorJobs(doc, action, new Set(sheets.map((c) => c.id)));
    const pageJobs = pages.map((p) => this.pageJob(p, action));
    const coverJob = action.includeCover && coverWanted(doc, action.force) ? this.coverJob({ type: 'render_cover', ...(action.safe ? { safe: true } : {}) }, !!action.force) : null;
    const jobs = [...sheetJobs, ...anchorJobs, ...pageJobs, ...(coverJob ? [coverJob] : [])];
    // Pages draw in pairs by default, or in full scene chains when enabled.
    const scheduled = this.p5.runChains ? scheduleRun(doc, pages.map((p) => p.id), { chains: true }) : scheduleRun(doc, pages.map((p) => p.id));
    // Same hand (STY-3): a samples-led run draws page 1 first and alone; its check may stop the rest (Exactly). A page 1
    // that missed earlier, drawn again here (Redraw page 1 closer), is judged again so its Style check can move on.
    const fresh = action.styleNote ? null : pilotFor(doc, styleSamplesOn(this.ctx.caps), pages.map((p) => p.id));
    const missed = doc.style.pilot?.verdict === 'miss' ? doc.style.pilot.pageId : null;
    const again = !fresh && missed && styleCheckOn(this.ctx, doc) && pages.some((p) => p.id === missed) ? missed : null;
    this.pilotPageId = fresh ?? again;
    this.pilotRejudge = !fresh && !!again;
    const schedule = pilotFirst(scheduled, this.pilotPageId);
    const label = `Drawing ${[pages.length ? pagesPhrase(pages) : '', coverJob ? 'the cover' : ''].filter(Boolean).join(' and ') || 'the pages'}`;
    await this.run(jobs, label, async () => {
      this.ensureStyle();
      if (this.session.doc.planStatus === 'draft') this.commit([{ op: 'plan_status', status: 'approved' }]);
      // Sheets (and anchors) first: every page uses them as identity anchors.
      await Promise.all([...sheetJobs, ...anchorJobs].map((j) => this.runJob(j)));
      await this.runScheduled(pageJobs, coverJob, schedule);
    });
  }

  /** The page jobs (and the cover) in the schedule's order: each starts once its `after` page has landed. */
  private async runScheduled(pageJobs: ImageJob[], coverJob: ImageJob | null, schedule: RunSchedule): Promise<void> {
    const pageKey = (pageId: string | null | undefined) => (pageId ? `page:${pageId}` : null);
    const jobsByPage = new Map(pageJobs.map((job) => [(job.target as { id: string }).id, job]));
    const items = [
      ...schedule.order.flatMap((pageId) => {
        const job = jobsByPage.get(pageId);
        return job ? [{ id: renderTargetKey(job.target), after: pageKey(schedule.after[pageId]), evidenceAfter: pageKey(schedule.evidenceAfter?.[pageId]), job }] : [];
      }),
      ...(coverJob ? [{ id: 'cover', after: pageKey(schedule.coverAfter), job: coverJob }] : [])
    ];
    await runAfter(
      items,
      (item, landed) => {
        if (schedule.settle === 'stored') item.job.onStored = landed;
        return this.runJob(item.job);
      },
      schedule.settle
    );
  }

  /**
   * Sheet jobs for the anchor keys a render_pages quote lists ('char:', 'prop:', 'place:'), skipping sheets already
   * queued — each drawn exactly as its quote line priced it: a recurring character as a character sheet job; a place or
   * a prop as a 'place' job at ANCHOR_SHEET_RES (anchorSheetJobFor; the reservation's operation and resolution follow).
   */
  private anchorJobs(doc: ComicDoc, action: Extract<SpendAction, { type: 'render_pages' }>, queued: ReadonlySet<string>): ImageJob[] {
    if (!anchorRunFor(action)) return [];
    const keys = renderPagesQuote(doc, action, this.byok, this.pinned).anchors?.keys ?? [];
    const { kind: anchorKind } = anchorSheetJobFor(this.pinned);
    const out: ImageJob[] = [];
    for (const key of keys) {
      const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
      if ((kind === 'char' || kind === 'prop') && !queued.has(id)) {
        const c = findCharacter(doc, id);
        if (!c || isBusy(c.sheet)) continue;
        out.push(kind === 'prop' ? { ...this.sheetJob(c, false), kind: anchorKind, resolution: ANCHOR_SHEET_RES } : this.sheetJob(c, false));
      } else if (kind === 'place') {
        const p = findPlace(doc, id);
        if (p && !isBusy(p.sheet)) out.push({ ...this.placeJob(p, false), kind: anchorKind, resolution: ANCHOR_SHEET_RES });
      }
    }
    return out;
  }

  async sheets(action: Extract<SpendAction, { type: 'render_sheets' }>): Promise<void> {
    const { characters, places } = sheetTargets(this.session.doc, action);
    const jobs = [...characters.map((c) => this.sheetJob(c, !!action.force)), ...places.map((p) => this.placeJob(p, !!action.force))];
    await this.run(jobs, `Drawing ${describeJobs(jobs)}`, async () => {
      this.ensureStyle();
      await Promise.all(jobs.map((j) => this.runJob(j)));
    });
  }

  async edit(action: Extract<SpendAction, { type: 'edit_page' }>): Promise<void> {
    const page = findPage(this.session.doc, action.pageId)!;
    const job = this.editJob(page, action);
    await this.run([job], `Editing page ${page.n}`, async () => {
      await this.runJob(job);
    });
  }

  async cover(action: Extract<SpendAction, { type: 'render_cover' }>): Promise<void> {
    const doc = this.session.doc;
    // Read from the drawing itself: an earlier cover the person went back to is out of date all the same, so a later one
    // drawn from today's words comes back free before anything is paid for.
    const explicit = doc.cover.render.status === 'ready' && !isTargetStale(doc, { kind: 'cover' });
    const job = this.coverJob(action, explicit);
    await this.run([job], action.textless ? 'Drawing a textless cover' : 'Drawing the cover', async () => {
      this.ensureStyle();
      await this.runJob(job);
    });
  }

  async styleOptions(action: Extract<SpendAction, { type: 'render_style_options' }>): Promise<void> {
    let directions = resolveStyleDirections(action);
    if (!directions.length) {
      const end = activity(this.ctx, 'Choosing looks for your story', 'text');
      try {
        // The writer call is awaited before the progress card exists: too late to ride the reply.
        this.hostable = false;
        const tracker = newTextSpendTracker();
        const count = styleProposalCount(action);
        try {
          const proposed = await proposeStyleDirections({
            doc: this.session.doc,
            llm: billedLlm(this.ctx, { stage: 'style', operation: 'comic.text.writer', tracker, textOp: textOpTag('style_directions', 1) }),
            count,
            signal: this.signal
          });
          // Never more looks than were quoted and approved.
          directions = sanitizeDirections(proposed.options).slice(0, count);
        } finally {
          recordTextSpend(this.ctx, tracker, 'style', 'Choosing the looks');
        }
        end(true);
      } catch (err) {
        end(false);
        const error = asStudioError(err);
        if (error.code === 'CANCELLED') return;
        await this.post(`I couldn't come up with looks: ${error.userMessage}`, [noticeCard('error', error.userMessage)]);
        return;
      }
    }
    if (!directions.length) {
      await this.post("I couldn't come up with looks this time. Pick one under Look instead.", [noticeCard('warn', 'No looks came back.')]);
      return;
    }
    // Another batch committed while we were proposing: one batch draws at a time.
    if (this.session.doc.style.options.some((o) => isBusy(o.render))) {
      await this.post('Another set of looks is already drawing. Choose from those, then ask for more if none fits.', [noticeCard('info', 'Looks are already drawing.')]);
      return;
    }
    const page = action.pageId ? findPage(this.session.doc, action.pageId) : undefined;
    if (action.pageId && !page) {
      await this.post('That page is no longer in the plan, so nothing was drawn.', [noticeCard('info', 'That page is no longer in the plan.')]);
      return;
    }
    const at = Date.now();
    // What this page's panels and lines are now: a look's picture can become the page only while they stay the same.
    const pageSig = page ? pageSigOf(this.session.doc, page) : undefined;
    const looks = directions.map((d) => {
      const colorMode = d.colorMode ?? (page ? this.session.doc.format.colorMode : undefined);
      return { name: d.name, spec: d.spec, ...(page ? { pageId: page.id, pageSig } : {}), ...(colorMode ? { colorMode } : {}) };
    });
    // Per-option retry: every requested direction matches an existing not-ready option, so redraw those in place.
    const existing = this.session.doc.style.options;
    const matched = looks.map((d) => existing.find((o) => o.name === d.name && o.spec === d.spec && (o.pageId ?? '') === (d.pageId ?? '') && o.render.status !== 'ready'));
    const isRetry = matched.every((m): m is NonNullable<typeof m> => !!m) && new Set(matched.map((m) => m!.id)).size === matched.length;
    const options = looks.map((look, i) => ({ id: isRetry ? matched[i]!.id : newId('so'), ...look }));
    // New looks go after the ones that have a picture: those were paid for and stay to compare. Only boards that never
    // drew make room.
    const drawn = existing.filter((o) => !!o.render.asset?.path || !!o.render.history?.length);
    const room: DocOp[] =
      isRetry || drawn.length === existing.length
        ? []
        : [{ op: 'style_options_clear' }, ...drawn.map(({ id, ...o }): DocOp => ({ op: 'style_option', id, patch: o }))];
    // New looks are theirs to choose from, whatever the comic had before; trying a failed one again asks nothing new.
    const open: DocOp[] = isRetry ? [] : [{ op: 'style', patch: { chosen: false } }];
    this.commit([...open, ...room, ...options.map(({ id, ...o }): DocOp => ({ op: 'style_option', id, patch: { ...o, render: { status: 'none', history: [], updatedAt: at } } }))]);
    const jobs = options.map((o): ImageJob => (page ? this.lookPageJob(page, o) : this.sampleLookJob(o)));
    await this.run(jobs, page ? `Drawing page ${page.n} in ${plural(jobs.length, 'look')}` : `Drawing ${plural(jobs.length, 'look')}`, async () => {
      await Promise.all(jobs.map((j) => this.runJob(j)));
    });
  }

  // ── Job builders ──────────────────────────────────────────────────────────

  private prevOf(target: RenderTarget): ImageJob['prev'] {
    const r = getRender(this.session.doc, target);
    // `current`: a character's or place's picture that was right for the comic when the job was made (pictureFreshness.ts).
    return { status: r?.status || 'none', ...(r?.error ? { error: r.error } : {}), hasAsset: !!r?.asset?.path, ...(pictureIsCurrent(this.session.doc, target) ? { current: true } : {}) };
  }

  /** A look as a small sample of the story: one picture, never a page. */
  private sampleLookJob(o: { id: string; name: string }): ImageJob {
    return {
      target: { kind: 'style_option', id: o.id },
      kind: 'style_option',
      spend: 'style',
      label: `Look: ${o.name}`,
      activityLabel: `Drawing “${o.name}”`,
      compile: (doc, opts) => {
        const option = doc.style.options.find((x) => x.id === o.id);
        if (!option) throw badRequest('That look was replaced.');
        return compileStyleOption(doc, option, this.compileOpts(opts));
      },
      prev: { status: 'none', hasAsset: false },
      implicit: true
    };
  }

  /**
   * A look as the page itself: drawn by the page's own compiler from the comic as it would be in that look, at the page's
   * model, size and layout, so the one they choose can be kept as the page. Never the page before it as a reference: that
   * one is in the look the comic has now.
   */
  private lookPageJob(page: Page, o: { id: string; name: string; spec: string; colorMode?: ComicDoc['format']['colorMode'] }): ImageJob {
    return {
      target: { kind: 'style_option', id: o.id },
      kind: 'page',
      spend: 'style',
      lookPageId: page.id,
      label: `Look: ${o.name}`,
      activityLabel: `Drawing page ${page.n} in “${o.name}”`,
      docFor: (doc) => lookDoc(doc, o),
      compile: (doc, opts) => {
        const now = findPage(doc, page.id);
        if (!now) throw badRequest(`Page ${page.n} is no longer in the plan.`);
        return compilePage(doc, now, { ...this.compileOpts(opts), ...(opts.layoutGuide ? { layoutGuide: true } : {}), ...(opts.layoutGuide && opts.cells ? { cells: opts.cells } : {}) });
      },
      prev: { status: 'none', hasAsset: false },
      implicit: true
    };
  }

  private sheetJob(c: Character, force: boolean): ImageJob {
    return {
      target: { kind: 'sheet', id: c.id },
      kind: 'sheet',
      spend: 'sheet',
      label: `Sheet: ${c.name}`,
      activityLabel: `Drawing ${c.name}'s picture`,
      compile: (doc, opts) => {
        const current = findCharacter(doc, c.id);
        if (!current) throw badRequest(`${c.name} is no longer in the cast.`);
        return compileCharacterSheet(doc, current, this.compileOpts(opts));
      },
      prev: this.prevOf({ kind: 'sheet', id: c.id }),
      implicit: !force,
      ...(force ? { note: 'New take' } : {})
    };
  }

  private placeJob(p: Place, force: boolean): ImageJob {
    return {
      target: { kind: 'place', id: p.id },
      kind: 'place',
      spend: 'sheet',
      label: `Location: ${p.name}`,
      activityLabel: `Drawing ${p.name}`,
      compile: (doc, opts) => {
        const current = findPlace(doc, p.id);
        if (!current) throw badRequest(`${p.name} is no longer a location.`);
        return compilePlaceSheet(doc, current, this.compileOpts(opts));
      },
      prev: this.prevOf({ kind: 'place', id: p.id }),
      implicit: !force,
      ...(force ? { note: 'New take' } : {})
    };
  }

  private pageJob(p: Page, action: RenderPagesRun): ImageJob {
    return {
      target: { kind: 'page', id: p.id },
      kind: 'page',
      spend: 'page',
      label: `Page ${p.n}`,
      activityLabel: `Drawing page ${p.n}`,
      compile: (doc, opts) => {
        const page = findPage(doc, p.id);
        if (!page) throw badRequest(`Page ${p.n} is no longer in the plan.`);
        // The nearest eligible image is read after the scheduled predecessor has settled.
        const styleNote = action.styleNote ? styleNoteOf(action.styleNote) : null;
        return compilePage(doc, page, {
          ...this.compileOpts(opts),
          previousPage: previousPageFor(doc, page, { chains: this.p5.runChains }),
          ownsPageArt: path => isProjectPageArt(path, this.ctx.userId, this.ctx.projectId),
          ...(opts.layoutGuide ? { layoutGuide: true } : {}),
          ...(opts.layoutGuide && opts.cells ? { cells: opts.cells } : {}),
          ...(styleNote ? { styleNote } : {})
        });
      },
      prev: this.prevOf({ kind: 'page', id: p.id }),
      qcPageId: p.id,
      implicit: !action.force && !action.safe,
      ...(action.safe ? { safe: true, note: 'Safer take' } : action.force ? { note: 'New take' } : {}),
      ...(action.followFrames === true ? { followFrames: true } : {})
    };
  }

  private coverJob(action: Extract<SpendAction, { type: 'render_cover' }>, explicit: boolean): ImageJob {
    const textless = !!action.textless;
    return {
      target: { kind: 'cover' },
      kind: 'cover',
      spend: 'cover',
      label: 'Cover',
      activityLabel: textless ? 'Drawing a textless cover' : 'Drawing the cover',
      // docFor sets cover.lettering='overlay' too, so the spec hash and the TEXTLESS COVER line agree.
      compile: (doc, opts) => compileCover(doc, {
        ...this.compileOpts(opts),
        ownsPageArt: path => isProjectPageArt(path, this.ctx.userId, this.ctx.projectId),
        ...(textless ? { textless: true } : {})
      }),
      prev: this.prevOf({ kind: 'cover' }),
      implicit: !explicit && !textless && !action.safe,
      ...(action.safe ? { safe: true, note: 'Safer take' } : textless ? { note: 'Textless cover' } : explicit ? { note: 'New take' } : {}),
      ...(textless
        ? {
            docFor: (doc: ComicDoc): ComicDoc => ({ ...doc, cover: { ...doc.cover, lettering: 'overlay' } }),
            landedOps: (): DocOp[] => [{ op: 'cover', patch: { lettering: 'overlay' } }]
          }
        : {})
    };
  }

  /**
   * VIS-3: the pins a fix draws, from the action's ids (only pins with words on this page). The doodles go only where
   * COMIC_DRAW_GUIDES lets this person send them (caps.drawGuides); the pins and their words always go.
   */
  private pinWorkOf(page: Page, raw: unknown): ImageJob['pins'] | undefined {
    const ids = pinIdsOn(page, raw);
    if (!ids.length) return undefined;
    const spots = spotsOf(page, ids);
    const doodles = guidesForPins(page, ids).length;
    const guides = drawGuidesOn(this.ctx.caps) ? doodles : 0;
    const held = doodles - guides;
    logger.info('comic_pins_fix', { projectId: this.ctx.projectId, n: ids.length, guides, held });
    return { ids, spots, guides, ...(held ? { held } : {}) };
  }

  private editJob(p: Page, action: EditPageRun): ImageJob {
    const pins = this.pinWorkOf(p, action.pins);
    const scoped = action.panelN !== undefined && action.region === undefined ? panelEditBounds(p, action.panelN) : undefined;
    if (scoped?.ok === false) throw badRequest(scoped.reason);
    const panelBox = scoped?.ok ? scoped.box : undefined;
    const panelCrop = panelBox ? panelContextBox(panelBox) : undefined;
    const parentPath = p.render.asset?.path;
    const assertCurrent = () => {
      const current = findPage(this.session.doc, p.id);
      const bounds = current && panelEditBounds(current, action.panelN!);
      if (!current || current.render.asset?.path !== parentPath || !bounds?.ok || JSON.stringify(bounds.box) !== JSON.stringify(panelBox)) throw badRequest('The panel changed before this edit could be placed. Choose it again.');
    };
    const region = panelBox ?? sanitizeBox(action.region);
    // A marked edit changes only the selected pixels, unless whole-page output was requested explicitly.
    const pasteBack = region && (panelBox || action.pasteBack !== 'page') ? region : undefined;
    const panelN = Number.isInteger(action.panelN) && p.panels.some((x) => x.n === action.panelN) ? action.panelN : undefined;
    const instruction = clean(action.instruction, 2000);
    return {
      target: { kind: 'page', id: p.id },
      kind: 'edit',
      spend: 'edit',
      label: `Edit page ${p.n}`,
      activityLabel: `Editing page ${p.n}`,
      compile: (doc, opts) => {
        const page = findPage(doc, p.id);
        if (!page) throw badRequest(`Page ${p.n} is no longer in the plan.`);
        if (panelBox) {
          const live = panelEditBounds(page, panelN!);
          if (!live.ok || page.render.asset?.path !== parentPath || JSON.stringify(live.box) !== JSON.stringify(panelBox)) throw badRequest('The panel changed before this edit started. Choose it again; nothing was charged.');
        }
        return compileEdit(doc, page, {
          instruction,
          ...(panelN !== undefined ? { panelN } : {}),
          // VIS-3: pinned spots are numbered on the page instead of the red area box (the area still bounds the paste).
          hasRegion: !!region && !panelBox && !pins,
          ...(panelCrop ? { panelCrop, panelBox } : {}),
          ...(pins ? { spots: true, guides: pins.guides ? guidesForPins(page, pins.ids) : [] } : {}),
          ...this.compileOpts(opts)
        });
      },
      prev: this.prevOf({ kind: 'page', id: p.id }),
      keepStatusOnFailure: true,
      ...(pins ? { pins, landedOps: () => this.pinsLanded(p.id, pins.ids), takeUndo: `spot fix on page ${p.n}` } : {}),
      ...(region ? { region } : {}),
      ...(region && action.regionShape === 'ellipse' ? { regionShape: 'ellipse' as const } : {}),
      ...(panelCrop ? {
        // VIS-4: the panel's box rides along so its POSE GUIDE is drawn where the panel sits on the crop.
        panelCrop, ...(panelBox ? { panelBox } : {}), singleRequest: true, assertCurrent,
        extraMeta: (doc: ComicDoc): Partial<VersionMeta> => {
          const current = findPage(doc, p.id)!;
          const qc = current.render.qc;
          return {
            ...(current.render.cuts ? { cuts: current.render.cuts } : {}),
            // A panel edit cannot certify untouched panels against newly changed script or cast.
            parts: current.render.parts,
            aspect: current.render.aspect,
            ...(qc ? { qc: { score: 0, checkedAt: 0, issues: ['Panel artwork changed; run a page check to review it.'], panelBoxes: qc.panelBoxes, panelShapes: qc.panelShapes, boxesFrom: qc.boxesFrom, drawnBoxes: qc.drawnBoxes, beats: qc.beats, crosses: qc.crosses } } : {})
          };
        }
      } : {
        qcPageId: p.id,
        ...(pasteBack ? { regionOnly: true as const } : {}),
        // Drawn to the layout (LAY-2): a page drawn into its cells keeps its guide cuts through an edit (a marked edit
        // changes only its region; a whole-page edit keeps the page's layout), so it stays shown in its panels.
        // A region edit (pinned spots, a marked area) pastes back only its region: what it was made from is still the
        // drawing's own record, so every panel keeps its entry and a change still waiting in the plan (a panel's camera,
        // its people) stays in the Redraw tray, as a panel fix keeps it (direct/redrawMeta.ts panelRedrawMeta).
        extraMeta: (doc: ComicDoc): Partial<VersionMeta> => {
          const current = findPage(doc, p.id);
          const cuts = current?.render.cuts;
          const kept = cuts?.by === 'guide' && cuts.note !== 'off' ? { cuts } : {};
          if (!pasteBack || !current) return kept;
          const { parts, specHash } = panelRedrawMeta(doc, current, current.render, [], false);
          return { ...kept, parts, ...(specHash ? { specHash } : {}) };
        }
      }),
      implicit: false,
      note: instruction,
      ...(action.safe ? { safe: true } : {}),
      ...(pasteBack
        ? {
            finishRequired: true,
            losslessSave: true,
            finish: async ({ drawn, base, aspect }: { drawn: string; base: () => Promise<string>; aspect: string }) => {
              if (panelCrop) assertCurrent();
              return (await pasteRegion({
                base, drawn, region: pasteBack, feather: panelCrop ? 0 : REGION_FEATHER, ...(panelCrop ? { sourceBox: panelCrop, sourceAspect: aspect } : {}), ...(action.regionShape === 'ellipse' ? { shape: 'ellipse' as const } : {})
              })).dataUrl;
            }
          }
        : {})
    };
  }

  /** fix_panel (pro plan §4.4; B8's hooks in actions/panelFix.ts): one panel drawn again and put into a copy of the page. */
  async panelFix(action: FixPanelAction): Promise<void> {
    const page = findPage(this.session.doc, action.pageId)!;
    const panel = page.panels.find((p) => p.id === action.panelId)!;
    const where = `panel ${panel.n} on page ${page.n}`;
    // The one box rule (actions/panelFix.ts panelFixBounds: shared panelEditBounds, or a redraw to fit's grown cut):
    // the crop, the paste and every recheck use this rectangle.
    const bounds = panelFixBounds(this.session.doc, page, action);
    if (bounds.ok === false) throw badRequest(bounds.reason);
    const panelBox = bounds.box;
    const panelCrop = panelContextBox(panelBox, PANEL_CROP_CONTEXT);
    const parentPath = page.render.asset?.path;
    const unchanged = (doc: ComicDoc): boolean => {
      const p = findPage(doc, page.id);
      const live = p ? panelFixBounds(doc, p, action) : undefined;
      return !!p && p.render.asset?.path === parentPath && !!live?.ok && JSON.stringify(live.box) === JSON.stringify(panelBox);
    };
    const assertCurrent = () => {
      if (!unchanged(this.session.doc)) throw badRequest('The panel changed before this fix could be placed. Choose it again.');
    };
    const region = sanitizeBox(action.region);
    const instruction = clean(action.instruction, 2000);
    const pins = this.pinWorkOf(page, action.pins);
    // VIS-1: a redraw from the Panel sheet names its picks (vocabulary ids only; counts, no words).
    const picks = sanitizePicks(action.picks);
    if (picks.length) logger.info('comic_direct_redraw', { projectId: this.ctx.projectId, picks: picks.join(','), n: picks.length, mode: action.mode });
    const job: ImageJob = {
      target: { kind: 'page', id: page.id },
      kind: 'panel',
      spend: 'edit',
      label: `Panel ${panel.n} on page ${page.n}`,
      activityLabel: action.mode === 'redraw' ? `Drawing ${where} again` : action.mode === 'extend' ? `Redrawing ${where} to fit` : `Fixing ${where}`,
      compile: (doc, opts) => {
        if (!unchanged(doc)) throw badRequest('The panel changed before this fix started. Choose it again; nothing was charged.');
        const live = findPage(doc, page.id);
        return compileFixPanel(doc, action, {
          ...this.compileOpts(opts),
          panelBox,
          panelCrop,
          hasRegion: !!region && !pins,
          ...(pins ? { spots: true, guides: pins.guides && live ? guidesForPins(live, pins.ids) : [] } : {})
        });
      },
      prev: this.prevOf({ kind: 'page', id: page.id }),
      keepStatusOnFailure: true,
      ...(region ? { region } : {}),
      qcPageId: page.id,
      implicit: false,
      ...(instruction ? { note: instruction } : {}),
      ...(action.safe ? { safe: true } : {}),
      panelId: panel.id,
      panelBox,
      panelCrop,
      // A directed redraw's check is the longer one (owner decision 15): it reads what the picks asked for.
      panelCheck: { n: panel.n, ...(page.render.qc ? { parent: page.render.qc } : {}), ...(coversPlan(action) ? { picks } : {}) },
      singleRequest: true,
      losslessSave: true,
      assertCurrent,
      finish: async ({ drawn, base, doc, aspect }) => {
        assertCurrent();
        return finishFixPanel({ doc, action, drawn, base, box: panelBox, context: PANEL_CROP_CONTEXT, aspect });
      },
      finishRequired: true,
      extraMeta: (doc) => fixPanelMeta(doc, action, panelBox),
      // VIS-2: a redraw that drew the person's picks is a directed take: its own free Undo, and a mood pick's light
      // filter goes when it lands.
      ...(coversPlan(action) ? { takeUndo: `redraw of panel ${panel.n} on page ${page.n}` } : pins ? { takeUndo: `spot fix in panel ${panel.n} on page ${page.n}` } : {}),
      ...(coversPlan(action) && picks.some((p) => p.startsWith('mood:')) ? { lightPanelIds: [panel.id] } : {}),
      ...(pins ? { pins, landedOps: () => this.pinsLanded(page.id, pins.ids) } : {})
    };
    await this.run([job], action.mode === 'redraw' ? `Drawing ${where} again` : action.mode === 'extend' ? `Redrawing ${where} to fit` : `Fixing ${where}`, async () => {
      await this.runJob(job);
    });
  }

  // ── Orchestration ─────────────────────────────────────────────────────────

  /**
   * Queue every target, show the progress card, run `body`, then make sure nothing is left
   * queued/rendering and post the real outcome.
   */
  private async run(jobs: ImageJob[], label: string, body: () => Promise<void>): Promise<void> {
    if (!jobs.length) return;
    const at = Date.now();
    this.commit(jobs.map((j): DocOp => ({ op: 'render', target: j.target, patch: { status: 'queued', error: undefined, updatedAt: at } })));
    this.startProgress(jobs, label, at);
    const end = activity(this.ctx, label, 'image');
    try {
      await body();
    } catch (err) {
      const error = asStudioError(err);
      if (error.code !== 'CANCELLED') this.notices.push(noticeCard('error', error.userMessage));
    } finally {
      this.settleLeftovers(jobs);
      end(this.results.some((r) => r.ok) && !this.results.some((r) => !r.ok && !r.skipped));
      try {
        await this.finishProgress(jobs);
      } catch (err) {
        logger.error('comic_render_finish_failed', { projectId: this.ctx.projectId, message: (err as Error)?.message });
      }
    }
  }

  /**
   * Director turns: the live `renders` card goes INTO the director's message (no message is
   * committed now). UI clicks: a progress message right after the click.
   */
  private startProgress(jobs: ImageJob[], label: string, since: number) {
    // `since` lets the card tell a picture this run drew from one it only put back (Stop, reuse, a kept failure).
    this.progressCard = { type: 'renders', id: newId('card'), targets: jobs.map((j) => j.target), label, since };
    if (this.opts.collectCard && this.hostable) {
      this.hosted = true;
      this.opts.collectCard(this.progressCard);
      return;
    }
    // The next step of an approved plan goes on in the message of the step before it, its pages and cover kept in the row.
    const before = this.opts.planStep && !this.opts.collectCard ? carriedRun(this.session.doc, this.opts.runAt, this.progressCard.targets) : null;
    if (before) {
      this.carried = before.text;
      this.carriedMarks = before.attention;
      this.progressCard = {
        ...this.progressCard,
        targets: [...before.targets, ...this.progressCard.targets],
        ...(before.since !== undefined ? { since: Math.min(before.since, since) } : {}),
        ...(before.attention.length ? { attention: before.attention } : {})
      };
    }
    const started = this.message(assistantMessage(this.withCarried(startedLine(label, this.cost.approx(this.estimate.usd))), [this.progressCard]));
    const msg = before ? { ...started, id: before.id } : started;
    this.progressId = msg.id;
    if (this.opts.collectCard) {
      // A director run that started late (after the writer proposed style directions): the card
      // gets its own progress message — below the director's reply, never above it.
      this.progressPosted = this.afterTurn(() => this.commit([{ op: 'message', msg: { ...msg, at: Date.now() } }]));
      return;
    }
    this.commit([{ op: 'message', msg }]);
  }

  private withCarried(text: string): string {
    return [this.carried, text].filter(Boolean).join('\n\n');
  }

  /**
   * Run `fn` after any director turn that is still writing its reply, so a completion can
   * never land above the message that started it. Bounded: never waits forever on a lock.
   */
  private afterTurn(fn: () => void): Promise<void> {
    return afterDirectorTurn(this.session, fn);
  }

  /** Background work always posts its own message, after a running director turn's reply. */
  private async post(text: string, cards: Card[]) {
    await this.afterTurn(() => this.commit([{ op: 'message', msg: this.message(assistantMessage(text, cards, nextStepsFor(this.session.doc, { byok: this.byok, prices: this.prices }))) }]));
  }

  /** Anything still queued/rendering that this run owns goes back to its previous state (or failed). */
  private settleLeftovers(jobs: ImageJob[]) {
    const doc = this.session.doc;
    const ops: DocOp[] = [];
    const at = Date.now();
    for (const job of jobs) {
      // Already settled by this run: any busy state on the target now belongs to another
      // run (e.g. a Retry that queued it). Never write our stale `prev` over it.
      if (this.results.some((r) => r.job === job)) continue;
      const render = getRender(doc, job.target);
      if (!render || !isBusy(render)) continue;
      this.results.push({ job, ok: false, skipped: true });
      ops.push({ op: 'render', target: job.target, patch: { status: restoredStatus(job.prev), error: job.prev.error, updatedAt: at } });
    }
    if (ops.length) this.commit(ops);
  }

  /** The completion sentence(s): the real outcome, in plain words, with money spent and saved. */
  private outcomeText(jobs: ImageJob[]): string {
    const drawn = this.results.filter((r) => r.ok && !r.reuse && !r.blocked);
    const reused = this.results.filter((r) => r.ok && !!r.reuse);
    const blockedR = this.results.filter((r) => r.ok && r.blocked);
    const failedAll = this.results.filter((r) => !r.ok && !r.skipped);
    // reliability.md §2: a provider-side failure is said calmly (§3.6 G) and gets the outage card, never raw error text.
    const upstream = failedAll.filter(isUpstreamResult);
    // §3.6 H: the model itself can't be drawn (no longer served, nothing within the quote): the H notice says why.
    const unavailable = failedAll.filter((r) => !!unavailableReasonOf(r));
    const failed = failedAll.filter((r) => !isUpstreamResult(r) && !unavailableReasonOf(r));
    const skipped = this.results.filter((r) => r.skipped);
    const noun = (list: JobResult[]) => saidRanges(describeJobs(list.map((r) => r.job)));
    const are = (list: JobResult[]) => (isOneThing(list.map((r) => r.job)) ? 'is' : 'are');
    const doc = this.session.doc;
    const parts: string[] = [];
    const total = jobs.length;
    if (drawn.length) {
      const pagesOnly = jobs.every(isPageJob);
      const pagesDrawn = drawn.filter((r) => isPageJob(r.job)).length;
      const all = doc.pages.length > 1 && pagesDrawn === doc.pages.length ? doc.pages.length : 0;
      parts.push(
        pagesOnly && drawn.length < total && total > 1 && !all
          ? `${drawn.length} of ${total} pages ${are(drawn)} drawn: ${noun(drawn)}.`
          : `${capitalize(saidRanges(describeJobs(drawn.map((r) => r.job), all)))} ${are(drawn)} drawn${isSingleRedraw(jobs) ? ' again' : ''}.`
      );
      parts.push(costSentence(this.cost, this.spentUsd));
    } else if (this.spentUsd > 0) {
      parts.push(`No picture could be kept, and the tries were still charged. ${costSentence(this.cost, this.spentUsd)}`);
    }
    parts.push(...this.asides);
    const safer = drawn.filter((r) => r.saferTake);
    if (safer.length) parts.push(`The AI’s filter stopped the first try of ${noun(safer)}, so I drew ${isOneThing(safer.map((r) => r.job)) ? 'it' : 'them'} a little tamer.`);
    const backFree = reused.filter((r) => r.reuse === 'R2');
    const copied = reused.filter((r) => r.reuse !== 'R2');
    if (backFree.length) parts.push(`${capitalize(noun(backFree))} ${are(backFree)} back from an earlier version, so ${isOneThing(backFree.map((r) => r.job)) ? 'it was' : 'they were'} free.`);
    if (copied.length) parts.push(`${capitalize(noun(copied))} ${are(copied)} the same as an earlier drawing, so ${isOneThing(copied.map((r) => r.job)) ? 'it was' : 'they were'} free.`);
    if (blockedR.length) {
      const back = blockedR.every((r) => r.previousBack);
      parts.push(`${capitalize(noun(blockedR))} didn't fit the content rules${back ? ', so the previous version is back' : ' and stays hidden'}. You can try a safer redraw.`);
    }
    // A wrong shape matters on a page or the cover (it is printed and read at that shape); a character picture's doesn't.
    const shapes = this.shapesOff();
    const shapeOf = (r: JobResult) => `${r.aspect!.got} instead of ${r.aspect!.want}`;
    for (const shape of new Set(shapes.map(shapeOf))) parts.push(`${capitalize(noun(shapes.filter((r) => shapeOf(r) === shape)))} came back ${shape}.`);
    if (shapes.length) parts.push(shapes.length === 1 ? 'Fit it for free, keep it, or redraw it.' : 'Open one to fit it for free or redraw it.');
    const shaped = new Set(shapes.map((r) => renderTargetKey(r.job.target)));
    const look = [...this.lookAt].filter((id) => !shaped.has(`page:${id}`)).flatMap((id) => findPage(doc, id) ?? []);
    parts.push(
      lookSentence(look.map((p) => p.n), (n) => {
        const page = look.find((p) => p.n === n);
        return page && !this.saidOnCard.has(page.id) ? pageFault(doc, page) : null;
      })
    );
    parts.push(uncheckedSentence([...this.unread].filter((id) => !this.lookAt.has(id)).flatMap((id) => findPage(doc, id)?.n ?? [])));
    if (failed.length) {
      const first = failed[0];
      const reason = first.error ? first.error.trim().replace(/[.!\s]+$/, '') : '';
      // Several failed: whose reason this is, when that one has a name ("Page 2: …"; one look among looks has none).
      const one = failed.length > 1 ? describeJobs([first.job]) : '';
      const whose = one && !/^\d/.test(one) ? `${capitalize(one)}: ` : '';
      parts.push(`${capitalize(noun(failed))} could not be drawn.${reason ? ` ${whose}${reason}.` : ''}`);
      if (failed.some((r) => r.rateLimited && r.job.requeued)) parts.push('I waited and tried once more.');
    }
    if (unavailable.length) parts.push(`${capitalize(noun(unavailable))} ${isOneThing(unavailable.map((r) => r.job)) ? "wasn't" : "weren't"} drawn.`);
    if (upstream.length) {
      parts.push(this.upstreamText(upstream));
      if (upstream.some((r) => r.rateLimited && r.job.requeued)) parts.push('I waited and tried once more.');
    }
    if (skipped.length) {
      parts.push(
        this.stopReason
          ? `I stopped before ${noun(skipped)}: ${this.stopReason}`
          : this.signal.aborted
            ? `I stopped before ${noun(skipped)}.`
            : `${capitalize(noun(skipped))} did not start.`
      );
    }
    if (!drawn.length && !reused.length && !blockedR.length && !failedAll.length && !skipped.length) parts.push('Nothing was drawn.');
    // The card's failure line has the button; a picture that was kept has none there, so its chip does (finishProgress).
    if (failed.length && !this.stopReason) parts.push('Tap Try again.');
    return parts.filter(Boolean).join(' ');
  }

  /**
   * models.md §3.6 H / §3.9: the provider no longer serves the comic's model (a 404 for it), or the comic is locked to
   * a model its vendor deprecated. Jobs never fall back to another model; the notice offers the picker (and its confirm).
   */
  private modelUnavailableNotice(failed: JobResult[]): Card | null {
    const gone = failed.find((r) => !!unavailableReasonOf(r));
    if (gone) return noticeCard('warn', modelUnavailableText(this.specOf(gone.job).nickname, unavailableReasonOf(gone)!));
    // §3.9 row 1: a legacy comic on a deprecated or now-hidden model keeps drawing on it, with one notice.
    const locked = this.pinned.lock ? getImageModel(this.pinned.lock.modelId) : undefined;
    if (!locked || (locked.lifecycle !== 'deprecated' && locked.pickable)) return null;
    const text = `This comic is drawn with ${locked.nickname}, which is no longer offered for new comics. It keeps working while the provider serves it; you can switch in the model picker (switching can affect consistency).`;
    const said = this.session.doc.conversation.some((m) => m.cards?.some((c) => c.type === 'notice' && c.text === text));
    return said ? null : noticeCard('info', text);
  }

  /** The model a job of this run draws on (the lock, else the tier/override at the run's start). */
  private specOf(job: ImageJob): ImageModelSpec {
    return resolveJobFor(this.pinFor(job.kind), job.kind).spec;
  }

  /**
   * What a job of this kind resolves on: the run's pin, except style tests that stepped back on their own (stepBackModel).
   * They are always drawn with an everyday model, whatever the comic's own is, so their model never belongs in its settings.
   */
  private pinFor(kind: ImageJobKind): RunPin {
    return kind === 'style_option' && this.swatchModelId ? { ...this.pinned, imageModelOverride: this.swatchModelId } : this.pinned;
  }

  /**
   * models.md §3.6 G in plain words: what the picture service did, what wasn't drawn, and that nothing was charged (only
   * when the provider billed nothing for the failed part). The service, the model and the provider's own detail are on
   * the outage card and on the picture's Details (render.errorDetail), never in the sentence.
   */
  private upstreamText(list: JobResult[]): string {
    const charged = round4(list.reduce((sum, r) => sum + (r.chargedUsd || 0), 0));
    const one = isOneThing(list.map((r) => r.job));
    const lead = list.some((r) => r.code === 'RATE_LIMIT')
      ? 'The picture service is very busy right now.'
      : list.every((r) => isRoutePausedError(r.raw))
        ? 'The picture service keeps failing, so I paused it for now.'
        : 'The picture service is having problems right now.';
    return `${lead} ${capitalize(saidRanges(describeJobs(list.map((r) => r.job))))} ${one ? "wasn't" : "weren't"} drawn${charged === 0 ? `, and you weren't charged for ${one ? 'it' : 'them'}` : ''}.`;
  }

  /**
   * reliability.md §2: a run whose targets failed on the provider's side ends with ONE outage card (real options
   * from a fresh preflight — the breaker may be open now; at least "wait and retry"), its re-send narrowed to what
   * failed, what that part cost, and the §3.6 G chips. render.error / errorDetail keep the precise reason.
   */
  private async midRunOutage(upstream: JobResult[]): Promise<{ card: Card; steps: NextStep[] } | null> {
    if (!upstream.length) return null;
    const doc = this.session.doc;
    const spec = this.specOf(upstream[0].job);
    let options: OutageOption[] = [{ kind: 'wait_and_retry' }];
    try {
      const pre = await preflightImageRun({ specs: [spec], keys: this.ctx.keys, doc, caps: this.opts.caps ?? this.ctx.caps ?? DEFAULT_CAPS, ...(this.prices ? { prices: this.prices } : {}) });
      if (!pre.ok && pre.options.length) options = pre.options;
    } catch (err) {
      logger.warn('comic_outage_options_failed', { projectId: this.ctx.projectId, message: (err as Error)?.message });
    }
    // A Ship 2 spend is retried as it was quoted (narrowBlockedAction knows today's actions only).
    const blockedAction = this.action
      ? isProSpendAction(this.action)
        ? (this.action as unknown as StudioAction)
        : narrowBlockedAction(this.action, upstream.map((r) => r.job.target), doc)
      : undefined;
    const chargedUsd = round4(upstream.reduce((sum, r) => sum + (r.chargedUsd || 0), 0));
    const card: Card = {
      type: 'model_outage',
      id: newId('card'),
      modelId: spec.id,
      options,
      ...(blockedAction ? { blockedAction } : {}),
      origin: 'mid_run',
      chargedUsd
    };
    const steps: NextStep[] = [];
    if (blockedAction && isSpendAction(blockedAction)) {
      const waitMs = imageFailureInfo(upstream[0].raw)?.retryAfterMs;
      const seconds = typeof waitMs === 'number' && Number.isFinite(waitMs) && waitMs >= 1000 ? Math.round(waitMs / 1000) : 0;
      const { quotedUsd: _old, ...fresh } = blockedAction as SpendAction & { quotedUsd?: number };
      steps.push(this.priced({ label: `Try again${seconds ? ` in ${seconds}s` : ''}`, action: fresh as SpendAction }));
    }
    steps.push(SEE_OTHER_MODELS_STEP);
    return { card, steps };
  }

  /** The chat's Change card for a directed take this Director run drew (shared/comic/direct/pictures.ts changeCardOf). */
  private directedTakeCard(): Card | undefined {
    const action = this.action;
    if (action?.type !== 'fix_panel' || originOf(this.opts) !== 'director' || !coversPlan(action)) return undefined;
    if (!this.results.some((r) => r.ok && !r.reuse && !r.blocked)) return undefined;
    return changeCardOf(this.session.doc, action.pageId, action.panelId, newId('card'));
  }

  /**
   * "Try again" for a run of one picture: the same drawing, asked again at its price today. After a success only for a
   * drawing made from the plan: an edit asked again would change the picture it just changed.
   */
  private tryAgainStep(after: 'drawn' | 'failed'): NextStep | null {
    const action = this.action;
    if (!action || !isSpendAction(action)) return null;
    if (after === 'drawn' && !(['render_pages', 'render_sheets', 'render_cover'].includes(action.type) || (action.type === 'fix_panel' && action.mode === 'redraw'))) return null;
    const { quotedUsd: _old, ...fresh } = action as SpendAction & { quotedUsd?: number };
    const again = (fresh.type === 'render_pages' || fresh.type === 'render_sheets' ? { ...fresh, force: true } : fresh) as SpendAction;
    const usd = quoteOf(this.session.doc, again, this.byok, this.prices);
    return usd > 0 ? { label: 'Try again', action: { ...again, quotedUsd: usd }, usd } : null;
  }

  /** "Go back" after an edit: the picture as it was before it, free (the edit stays in Versions). */
  private goBackStep(job: ImageJob): NextStep | null {
    const render = getRender(this.session.doc, job.target);
    const before = render?.history?.find((v) => !!v.path && v.path !== render.asset?.path && canServeToOwner(v));
    return before?.path ? { label: 'Go back', action: { type: 'restore_render', target: job.target, path: before.path }, usd: 0 } : null;
  }

  /** A card a page's check raised: what it found wrong waits for the run's end (placeChecks); anything else is its own. */
  private pageNote(pageId: string, card: Card, check?: boolean) {
    if (check && pageId) this.checks.push({ pageId, card });
    else this.notices.push(card);
  }

  /** The run's page checks: more than one page to look at become marks and one sentence; a single one keeps its card. */
  private placeChecks(jobs: ImageJob[]) {
    const hidden = new Set(this.results.filter((r) => r.blocked).map((r) => renderTargetKey(r.job.target)));
    const checks = this.checks.filter((c) => !hidden.has(`page:${c.pageId}`));
    const pages = new Set([...this.lookAt, ...checks.map((c) => c.pageId)]);
    if (jobs.filter((j) => j.target.kind === 'page').length > 1 && pages.size > 1)
      for (const c of checks) {
        // A check that read nothing has no fault to tell, unless another note on the page still stands.
        const page = findPage(this.session.doc, c.pageId);
        const unread = !!page && checkReadNothing(page.render.qc) && !pageFault(this.session.doc, page);
        (unread ? this.unread : this.lookAt).add(c.pageId);
      }
    else
      for (const c of checks) {
        this.notices.push(c.card);
        this.saidOnCard.add(c.pageId);
      }
  }

  /** The pages (and the cover) of this run the person can see that came back in another shape than asked. */
  private shapesOff(): JobResult[] {
    return this.results.filter((r) => r.ok && !r.blocked && !!r.aspect && (r.job.target.kind === 'page' || r.job.target.kind === 'cover'));
  }

  /** The pages of this run the person should look at, for the result card's picture row. */
  private attention(): Attention[] {
    const marks = new Map<string, Attention>();
    for (const pageId of this.lookAt) marks.set(pageId, { pageId, why: 'layout' });
    const shapes = this.shapesOff();
    if (shapes.length > 1) for (const r of shapes) if (r.job.target.kind === 'page') marks.set(r.job.target.id, { pageId: r.job.target.id, why: 'layout' });
    for (const r of this.results) {
      if (r.job.target.kind !== 'page') continue;
      const pageId = r.job.target.id;
      if (r.blocked && !r.previousBack) marks.set(pageId, { pageId, why: 'withheld' });
      else if (!r.ok && !r.skipped) marks.set(pageId, { pageId, why: 'failed' });
    }
    return [...marks.values()];
  }

  /**
   * One story per run (comic-studio-v4.md § One calm reply): what happened, with the chips computed AFTER the run. While
   * the message that started the run is still the newest one it becomes the result, with the new time: the studio's own
   * progress message, or the Director's reply when nothing in the run needs a message of its own (a failure, a notice).
   * Otherwise the result lands below, with its pictures, and the earlier message says so.
   */
  private async finishProgress(jobs: ImageJob[]) {
    // Clothes or a look changed while a character's picture was being drawn: it landed in the old ones, so it needs a new
    // one, and the prices below already have it in.
    const landed = this.results.filter((r) => r.ok && !r.blocked);
    const putBack = this.results.filter((r) => !(r.ok && !r.blocked) && r.job.prev.current);
    const changed = changedWhileDrawing(this.session.doc, landed.map((r) => r.job.target), this.started, putBack.map((r) => r.job.target));
    if (changed.length) this.commit(changed);
    // The pages of this run drawn after that change had no right picture to follow: they go with it, at the one price.
    const without = landed.flatMap((r) => (r.job.kind === 'page' && r.job.target.kind === 'page' && !r.reuse ? drawnWithoutPicture(this.session.doc, r.job.target.id) : []));
    if (without.length) this.commit(without);
    // An offer that stands beside this draw covers what is left now, also when some of it failed or was stopped.
    // Every picture is settled, so what this run still held is free again: the card says what is really there to spend.
    if (!this.opts.planStep) {
      this.releaseReservation();
      await refreshOfferedBook(this.ctx);
    }
    if (!this.progressCard) return;
    const ok = this.results.filter((r) => r.ok);
    const failed = this.results.filter((r) => !r.ok && !r.skipped);
    const skipped = this.results.filter((r) => r.skipped);
    const drewSomething = ok.some((r) => !r.blocked);
    const styleRun = this.progressCard.targets.every((t) => t.kind === 'style_option');
    this.placeChecks(jobs);
    const outcome = this.outcomeText(jobs);
    const text =
      styleRun && ok.length
        ? [
            ok.length === 1 ? 'Here is one look.' : `Here are ${ok.length} looks.`,
            failed.length || skipped.length ? outcome : costSentence(this.cost, this.spentUsd)
          ].filter(Boolean).join(' ')
        : outcome;
    // Render verdicts (P1-SAFETY): a blocked take's "Redraw it safer" / "Check again" chips and an
    // over-the-rating notice ride on THIS summary, so the run stays one message.
    const safety = takeRenderSafetyFollowups(this.session);
    if (safety.notices.length) this.notices.push(...safety.notices);
    const outage = await this.midRunOutage(failed.filter(isUpstreamResult));
    if (outage) this.notices.push(outage.card);
    const unavailable = this.modelUnavailableNotice(failed);
    if (unavailable) this.notices.push(unavailable);
    // credit-safety.md: a run stopped on a key with no credit ends with ONE credit card, and no other paid chip (its
    // "Draw the rest" is the one way to spend again, after a top-up or a key switch).
    const credit = this.creditStopCard();
    // One story per run: the stop card names every key that was refused, so "carried on with your other key" would
    // contradict it (the other key was refused too).
    this.notices.push(...(credit ? [credit] : this.continuedNotes));
    // Same hand (STY-3): page 1 missed the drawings in Exactly: one Style check card, and no other paid chip (its Redraw
    // closer and Keep going are the ways on).
    const styleCard = credit ? null : this.styleCheckCard();
    if (styleCard) this.notices.push(styleCard);
    const redrawLeft = this.action?.type === 'render_sheets' && !this.opts.chained ? switchRedrawLeftStep(this.session.doc, this.byok, this.prices, costOf(this.ctx)) : null;
    // VIS-5: a panel redraw the Director started from the person's words shows its Change card (Before/After, Keep, Back
    // to the earlier take · Free, Try another) in place of the plain picture row.
    const change = this.directedTakeCard();
    const clean = ok.length === jobs.length && !ok.some((r) => r.blocked) && !this.notices.length;
    const own = this.opts.planStep ? [] : nextStepsFor(this.session.doc, { byok: this.byok, prices: this.prices });
    const then = this.opts.planStep
      ? []
      : clean && !change && !this.opts.chained && isSingleRedraw(jobs) && !ok[0].reuse
        ? afterRedrawSteps(this.tryAgainStep('drawn') ?? this.goBackStep(jobs[0]), own)
        : drewSomething && endsDrawing(this.session.doc, jobs.map((j) => j.target))
          ? afterDrawingSteps(this.session.doc, own)
          : own;
    // A picture that was kept when its new take failed has no "didn't draw" line on the card, so the chip offers it.
    const keptOld = jobs.length === 1 && jobs[0].keepStatusOnFailure && failed.length === 1 && !outage && !unavailable ? this.tryAgainStep('failed') : null;
    const steps = dedupeSteps([
      ...(keptOld ? [keptOld] : []),
      ...(outage?.steps ?? []),
      ...(unavailable ? [SEE_OTHER_MODELS_STEP] : []),
      ...safety.steps.map((s) => this.priced(s)),
      ...(redrawLeft ? [redrawLeft] : []),
      ...(this.shapeSteps.length === 1 ? this.shapeSteps[0] : []),
      ...this.extraSteps,
      ...then
    ])
      .filter((step) => (!credit && !styleCard) || !(step.action && isSpendAction(step.action)))
      .slice(0, MAX_NEXT_STEPS);
    const marks = [...this.carriedMarks, ...this.attention()];
    const card: Card = { ...this.progressCard, ...(marks.length ? { attention: marks } : {}) };
    // What the result shows: the looks to pick from, the panel before and after, or the run's pictures.
    const main: Card = styleRun && ok.length ? { type: 'style_choice', id: newId('card') } : (change ?? card);
    const inReply = this.hosted ? async () => {
      let done = false;
      await this.afterTurn(() => {
        const msg = resultInReply(this.session.doc, card.id, { text: this.inVoice(text), card: main, steps, now: Date.now(), notices: this.notices, onlyIfSaid: !clean || styleRun });
        if (!msg) return;
        this.commit([{ op: 'message', msg: this.replyWithResult(msg) }]);
        done = true;
      });
      return done;
    } : null;
    if (!(inReply && (await inReply()))) {
      if (this.progressPosted) await this.progressPosted;
      const land = () => {
        const conversation = this.session.doc.conversation;
        const current = this.progressId ? conversation.find((m) => m.id === this.progressId) : undefined;
        const isLast = !!current && conversation[conversation.length - 1]?.id === this.progressId;
        // A "While it draws" card an earlier version of the studio put on this message stays, its Skip stamp and all.
        const finishing = finishingCardsOf(current);
        if (this.progressId && (isLast || !current)) {
          this.commit([{ op: 'message', msg: { ...this.message(assistantMessage(this.withCarried(text), [main, ...finishing, ...this.notices], steps)), id: this.progressId } }]);
          return;
        }
        // Other messages arrived meanwhile (or the Director's reply hosts the run and something needs saying): the result
        // is a message of its own, with the run's pictures; the card further up settles to its one line.
        const showsRun = main !== card || drewSomething || (failed.length > 0 && !outage && !credit && !unavailable);
        const shown: Card[] = showsRun ? [main === card ? { ...card, id: newId('card') } : main] : [];
        const ops: DocOp[] = [];
        if (current) ops.push({ op: 'message', msg: { ...current, text: this.withCarried(pointerLine(drewSomething)), cards: [card, ...finishing] } });
        this.commit([...ops, { op: 'message', msg: this.message(assistantMessage(text, [...shown, ...this.notices], steps)) }]);
      };
      if (this.hosted) await this.afterTurn(land);
      else land();
    }
    logger.info('comic_render_run_finished', {
      projectId: this.ctx.projectId,
      ok: ok.length,
      failed: failed.length,
      skipped: skipped.length,
      reused: this.results.filter((r) => r.reuse).length,
      serial: this.serial,
      usd: this.spentUsd,
      savedUsd: this.savedUsd,
      ms: Date.now() - this.started
    });
  }

  private ensureStyle() {
    const doc = this.session.doc;
    // Your drawings lead: the look is the drawings', never a default preset.
    if (samplesLed(doc, styleSamplesOn(this.ctx.caps))) return;
    if (clean(doc.style.spec)) return;
    const preset = pickDefaultPreset(doc);
    const patch = presetStylePatch(preset, doc.style.status === 'locked' ? 'locked' : 'drafted');
    // Keep anything the user already said the art must avoid.
    patch.avoid = [...new Set([...(doc.style.avoid || []), ...preset.avoid])];
    this.commit([{ op: 'style', patch }]);
    this.asides.push(`I picked the look “${preset.name}”. You can change it any time.`);
  }

  // ── Serial mode (after a rate limit) ──────────────────────────────────────

  private async takeTurn(): Promise<void> {
    while (this.serial && this.inFlight > 0 && !this.signal.aborted) {
      await new Promise<void>((resolve) => this.turnWaiters.push(resolve));
    }
    this.inFlight += 1;
  }

  private endTurn() {
    this.inFlight = Math.max(0, this.inFlight - 1);
    this.wakeTurns();
  }

  private wakeTurns() {
    const waiters = this.turnWaiters.splice(0);
    waiters.forEach((w) => w());
  }

  private noteRateLimit(job: ImageJob) {
    if (this.serial) return;
    this.serial = true;
    logger.warn('comic_render_run_serial', { projectId: this.ctx.projectId, target: renderTargetKey(job.target) });
  }

  // ── Keys out of credit (credit-safety.md) ───────────────────────────────────

  /**
   * The route a job of this run draws on: the image client's own pick, or, once that key was refused for credit, the
   * same model on the other route with a key of the same payer (pickAlternateRoute: never another model, never
   * another payer). null when every eligible route was refused in this run.
   */
  private routeFor(spec: ImageModelSpec): { route: ImageRoute; model: string; byok: boolean } | null {
    const primary = imageRouteFor(spec, this.ctx.keys);
    if (!primary || !this.refusedRoutes.has(primary.route)) return primary;
    try {
      const alt = pickAlternateRoute(spec, this.ctx.keys, pickImageRoute(spec, this.ctx.keys));
      return alt && !this.refusedRoutes.has(alt.route) ? { route: alt.route, model: alt.model, byok: alt.key.byok } : null;
    } catch {
      return null;
    }
  }

  /** A key of this run was refused for credit (or has no image quota): never called again by this run. */
  private noteRefusal(route: ImageRoute, byok: boolean, noQuota: boolean) {
    this.refusedRoutes.add(route);
    if (this.refusedByok === null) this.refusedByok = byok;
    const known = this.refusals.find((r) => r.route === route);
    if (known) known.noQuota = noQuota;
    else this.refusals.push({ route, noQuota });
  }

  /** The run stopped on a key with no credit (StartedAction.stoppedOnCredit). */
  get stoppedOnCredit(): boolean {
    return this.creditStopped;
  }

  /** The run stopped on page 1's miss (StartedAction.stoppedOnStyle). */
  get stoppedOnStyle(): boolean {
    return this.styleStopped;
  }

  /**
   * Page 1's verdict (decision 7), once its whole job is done: a pass is remembered (later runs skip the pilot); a miss
   * in Exactly with COMIC_STYLE_PAUSE on stops the run (nothing else starts: restored at $0, the run's hold given back at
   * its end) and its completion carries the Style check card; any other miss is the page's drift note, nothing stops.
   * `failedOpen`: the page check came after the fail-open timer, so the fit decides alone.
   */
  private judgePilot(pageId: string, path: string, failedOpen: boolean) {
    const doc = this.session.doc;
    const page = findPage(doc, pageId);
    if (!page || page.render.asset?.path !== path) return;
    const decision = pilotDecision(this.ctx, doc, qcStyleOf(page.render.qc), { failedOpen });
    // Enums and counts only.
    logger.info('comic_style_pilot', { projectId: this.ctx.projectId, decision: decision ?? 'unread', failedOpen, inspired: doc.style.strength === 'inspired' });
    if (!decision) return;
    const key = doc.style.profile?.key;
    const pilot = { pageId, verdict: decision === 'pass' ? ('pass' as const) : ('miss' as const), at: Date.now(), ...(key ? { key } : {}) };
    // Page 1 drawn again after its miss: the new verdict is recorded (a miss stays a miss, whatever would pause), and the
    // card already posted carries on from it. Nothing stops: the run is page 1 alone.
    if (this.pilotRejudge) {
      this.commit([{ op: 'style_pilot', pilot }], 'Page 1 checked again');
      return;
    }
    if (decision === 'note') return;
    this.commit([{ op: 'style_pilot', pilot }], 'Page 1 first');
    if (decision !== 'pause' || this.stopReason) return;
    this.stopReason = STYLE_STOP_REASON;
    this.styleStopped = true;
    // The Style check card tells page 1's story: its own drift note would say it twice.
    for (let i = this.notices.length - 1; i >= 0; i -= 1) if (isStyleDriftNotice(this.notices[i], pageId)) this.notices.splice(i, 1);
  }

  /**
   * The one card of a run page 1 stopped: "Your drawings ↔ Page 1", the rest it held (page ids, the cover) and that
   * rest's price now (Keep going starts it under the run's approval at that price; a moved price opens the Approve).
   */
  private styleCheckCard(): Card | null {
    if (!this.styleStopped || !this.pilotPageId) return null;
    const planId = this.opts.planStep ? this.session.doc.workPlan?.id : undefined;
    const skipped = this.results.filter((r) => r.skipped);
    const rest = skipped.flatMap((r) => (r.job.target.kind === 'page' ? [r.job.target.id] : []));
    const cover = skipped.some((r) => r.job.target.kind === 'cover');
    const force = this.action?.type === 'render_pages' && this.action.force === true;
    const keep = styleKeepAction({ rest, cover, force });
    const restUsd = keep ? estimateSpendAction(this.session.doc, keep, this.byok, this.prices).usd : 0;
    return {
      type: 'style_check',
      id: newId('card'),
      pageId: this.pilotPageId,
      ...(rest.length ? { rest } : {}),
      ...(cover ? { cover: true } : {}),
      ...(force && rest.length ? { force: true } : {}),
      ...(restUsd > 0 ? { restUsd } : {}),
      at: Date.now(),
      ...(planId ? { planId } : {})
    };
  }

  /** No eligible key is left: the rest of the run does not start (its reason ends the completion, its card follows). */
  private stopOnCredit() {
    if (this.stopReason) return;
    const byok = this.refusedByok ?? this.byok;
    this.stopReason = stoppedReason({ byok, refused: this.refusals });
    this.creditStopped = true;
    logger.warn('comic_render_run_credit_stop', { projectId: this.ctx.projectId, routes: this.refusals.map((r) => r.route), byok });
  }

  /** The run moved to the same payer's other key: said once per switch, with the completion. */
  private noteContinued(from: RefusedKey, to: ImageRoute, byok: boolean, model: string) {
    const key = `${from.route}>${to}`;
    if (from.route === to || this.continued.has(key)) return;
    this.continued.add(key);
    this.continuedNotes.push(noticeCard('info', continuedText(from.route, to, byok, model, from.noQuota)));
    logger.info('comic_render_run_continued', { projectId: this.ctx.projectId, from: from.route, to });
  }

  /**
   * The newest everyday model is not known to this key's provider, or the key may not use it yet: draw this comic with
   * the everyday model before it. Only for a comic with nothing drawn (a lock is never re-pointed), only when the comic
   * was on the default and not on the person's own pick, only with a key of the same payer, and never at a higher price
   * than the one approved. The comic keeps that model (its own preference), so its pages match and its quotes are right.
   *
   * Style tests are drawn with an everyday model whatever the comic's own is (models.ts styleOptionModelId). So a test
   * refused in a comic whose pages draw on something else (Pro quality, or a picked Nano Banana Pro) says nothing about
   * that comic's model: only the tests of this run step back, and its settings stay as they are.
   */
  private stepBackModel(job: ImageJob, spec: ImageModelSpec, byok: boolean, raw: unknown): boolean {
    if (!modelUnavailableReason(raw) || this.pinned.lock || lockOf(this.session.doc) || job.singleRequest) return false;
    if (job.steppedBack) return false;
    job.steppedBack = true;
    if (this.specOf(job).id !== spec.id) return true; // a parallel job of this run already stepped back
    if (spec.id !== defaultImageModelId() || getImageModel(this.pinned.imageModelOverride)?.id === spec.id) return false;
    const comicMoves = !this.pinned.imageModelOverride && resolveImageJob('page', this.pinned.quality).spec.id === spec.id;
    if (!comicMoves && job.kind !== 'style_option') return false;
    const back = previousEverydayModel(spec.id);
    const route = back ? this.routeFor(back) : null;
    if (!back || !route || route.byok !== byok) return false;
    const before = this.priceOf(job);
    const was = this.pinned;
    if (comicMoves) this.pinned = { ...was, imageModelOverride: back.id };
    else this.swatchModelId = back.id;
    if (this.priceOf(job) > before) {
      this.pinned = was;
      this.swatchModelId = undefined;
      return false;
    }
    // Only at the qualities that draw on the refused model: Pro stays Pro when the person chooses it (stepBack.ts).
    const tiers = QUALITY_TIERS.filter((t) => resolveImageJob('page', t).spec.id === spec.id);
    if (comicMoves) this.commit([{ op: 'settings', patch: { imageModelOverride: back.id, imageModelStepBack: { model: back.id, tiers } } }]);
    this.continuedNotes.push(noticeCard('info', (comicMoves ? steppedBackText : swatchSteppedBackText)(spec.nickname, back.nickname)));
    logger.warn('comic_image_model_stepped_back', { projectId: this.ctx.projectId, from: spec.id, to: back.id, scope: comicMoves ? 'comic' : 'style_tests' });
    return true;
  }

  /**
   * The one card of a run that stopped on a key with no credit: what was drawn, what was not started (it cost nothing),
   * and "Draw the rest" priced fresh for exactly what did not start (top up first, or switch key).
   */
  private creditStopCard(): Card | null {
    if (!this.creditStopped || !this.refusals.length) return null;
    const skipped = this.results.filter((r) => r.skipped);
    const drawn = this.results.filter((r) => r.ok && !r.reuse && !r.blocked).length;
    const narrowed = this.action && !isProSpendAction(this.action) ? narrowBlockedAction(this.action, skipped.map((r) => r.job.target), this.session.doc) : undefined;
    let rest: { action: StudioAction; usd: number } | undefined;
    if (narrowed && isSpendAction(narrowed)) {
      const { quotedUsd: _old, ...fresh } = narrowed as SpendAction & { quotedUsd?: number };
      const step = this.priced({ label: 'Draw the rest', action: fresh as SpendAction });
      if (step.action && typeof step.usd === 'number' && step.usd > 0) rest = { action: step.action, usd: step.usd };
    }
    return stoppedCreditCard({ byok: this.refusedByok ?? this.byok, refused: this.refusals, drawn, notStarted: skipped.length, ...(rest ? { rest } : {}) });
  }

  // ── One image ─────────────────────────────────────────────────────────────

  private restore(job: ImageJob) {
    const render = getRender(this.session.doc, job.target);
    if (render && isBusy(render)) {
      this.commit([{ op: 'render', target: job.target, patch: { status: restoredStatus(job.prev), error: job.prev.error, updatedAt: Date.now() } }]);
    }
    this.results.push({ job, ok: false, skipped: true });
  }

  /**
   * Mark a job failed. Status, error and the sanitized errorDetail travel in ONE patch (P2-AMEND:
   * a later patch that changes the status or the error without a detail drops it, by design).
   */
  private fail(job: ImageJob, message: string, attempts?: number, extra: Partial<JobResult> = {}, errorDetail?: RenderErrorDetail) {
    const status = job.keepStatusOnFailure ? restoredStatus(job.prev) : 'failed';
    this.commit([
      {
        op: 'render',
        target: job.target,
        patch: { status, error: message, updatedAt: Date.now(), ...(attempts ? { attempts } : {}), ...(errorDetail ? { errorDetail } : {}) }
      }
    ]);
    const result: JobResult = { job, ok: false, error: message, ...extra };
    this.results.push(result);
  }

  /** The people and places a page or the cover is painted from (a character's own picture is painted from none). */
  private paintedFrom(target: RenderTarget): Array<Character | Place> {
    const doc = this.session.doc;
    if (target.kind === 'cover') return coverCastOf(doc);
    const panels = target.kind === 'page' ? (findPage(doc, target.id)?.panels ?? []) : [];
    const cast = new Set(panels.flatMap((x) => x.castIds));
    const places = new Set(panels.map((x) => x.placeId));
    return [...doc.cast.filter((c) => cast.has(c.id)), ...doc.places.filter((p) => places.has(p.id))];
  }

  /**
   * A page or the cover waits for the pictures of its own people and places while another run draws them (a character
   * redrawn from the board, in the middle of a book): started beside them it would be painted from the old ones, or from
   * none, and paid for again. Two runs never wait for each other: a character's picture waits for nothing. Says whose
   * picture it waited for in vain, if any.
   */
  private async sheetsLanded(target: RenderTarget): Promise<string | null> {
    const waited = new Set<string>();
    const until = Date.now() + SHEET_WAIT_MS;
    for (;;) {
      const busy = this.paintedFrom(target).filter((x) => isBusy(x.sheet));
      if (!busy.length || this.stopReason || this.signal.aborted || Date.now() >= until) break;
      busy.forEach((x) => waited.add(x.id));
      await new Promise((r) => setTimeout(r, SHEET_POLL_MS));
    }
    return this.paintedFrom(target).find((x) => waited.has(x.id) && x.sheet?.status !== 'ready' && x.sheet?.status !== 'stale')?.name ?? null;
  }

  private async runJob(job: ImageJob): Promise<void> {
    let release: (() => void) | null = null;
    for (;;) {
      const missing = await this.sheetsLanded(job.target);
      if (this.stopReason || this.signal.aborted) return this.restore(job);
      if (missing) return this.fail(job, `The picture of ${missing} has to be drawn first.`);
      // R2: a version made from exactly today's spec comes back for free (no slot, no money).
      if (job.implicit && (await this.reuseSpecVersion(job))) return;
      await this.takeTurn();
      try {
        release = await this.slots.acquire(this.signal);
      } catch {
        this.endTurn();
        return this.restore(job);
      }
      // The provider rate-limited this run while we waited for a slot: let the others finish first.
      if (this.serial && this.inFlight > 1 && !this.signal.aborted) {
        release();
        release = null;
        this.endTurn();
        continue;
      }
      // One of its people went back to be drawn while it queued here: that picture gets the slot first.
      if (!this.signal.aborted && !this.stopReason && this.paintedFrom(job.target).some((x) => isBusy(x.sheet))) {
        release();
        release = null;
        this.endTurn();
        continue;
      }
      break;
    }
    let outcome: DrawOutcome = { kind: 'done' };
    try {
      if (this.stopReason || this.signal.aborted) return this.restore(job);
      // Queue before reading the full-size reference files or reserving any usage.
      outcome = await comicImageCapacity.run(this.ctx.userId, this.signal, async () => {
        if (this.stopReason || this.signal.aborted) {
          this.restore(job);
          return { kind: 'done' } as const;
        }
        if (!getRender(this.session.doc, job.target)) {
          this.results.push({ job, ok: false, skipped: true });
          return { kind: 'done' } as const;
        }
        return this.draw(job);
      }, { ownKey: imageRouteFor(this.specOf(job), this.ctx.keys)?.byok, waitMs: 30 * 60_000 });
    } catch (err) {
      const error = asStudioError(err);
      if (error.code === 'CANCELLED') this.restore(job);
      else this.fail(job, error.userMessage);
    } finally {
      release?.();
      this.endTurn();
    }
    if (outcome.kind === 'reroute') {
      // The same model on the same payer's other key (release 308's rule, credit-safety.md): at once, never the refused key.
      if (this.signal.aborted || this.stopReason) return this.restore(job);
      return this.runJob(job);
    }
    if (outcome.kind === 'requeue') {
      // Incident follow-up: wait for the provider (Retry-After or 45 s, jittered, abortable), then once more.
      job.requeued = true;
      const seconds = Math.max(1, Math.round(outcome.afterMs / 1000));
      const end = activity(this.ctx, `Waiting for the provider… ${job.label.toLowerCase()} retries in ${seconds} s`);
      await sleep(outcome.afterMs, this.signal);
      end(!this.signal.aborted);
      if (this.signal.aborted || this.stopReason) return this.restore(job);
      return this.runJob(job);
    }
  }

  /** R2 for one job: put back a stored version made from the current spec. True when reused. */
  private async reuseSpecVersion(job: ImageJob): Promise<boolean> {
    const doc = this.session.doc;
    const match = findSpecHashVersion(doc, job.target);
    if (!match) return false;
    // A locked comic is drawn on its model only: a version from another model is never put back silently (§3.1).
    const lock = lockOf(doc);
    if (lock && match.version.model && lockedSpecId(match.version.model) !== lockedSpecId(lock.modelId)) return false;
    const saved = this.priceOf(job);
    const balloonsBefore = job.target.kind === 'page' ? findPage(doc, job.target.id)?.balloons : undefined;
    // Un-busy first (render_use is a no-op on a busy target), then swap in the version.
    this.commit(
      this.withKeptPages(job, [
        { op: 'render', target: job.target, patch: { status: restoredStatus(job.prev), error: undefined, updatedAt: Date.now() } },
        { op: 'render_use', target: job.target, path: match.path, at: Date.now() },
        this.reuseSpend(job, saved, match.version.model)
      ]),
      'Reuse version'
    );
    this.releaseShare(saved);
    this.savedUsd = round4(this.savedUsd + saved);
    this.results.push({ job, ok: true, savedUsd: saved, reuse: 'R2' });
    this.extraStepFreshTake(job);
    void this.ctx.publishUrls([match.path]);
    logger.info('comic_render_reused', { projectId: this.ctx.projectId, rule: 'R2', target: renderTargetKey(job.target), from: match.from, savedUsd: saved });
    // The version brought its own balloon layout back when it had one; otherwise (an archived
    // version, or the lines changed) the balloons are re-laid from its stored QC — free, QC once.
    const page = job.target.kind === 'page' ? findPage(this.session.doc, job.target.id) : undefined;
    if (page && page.balloons === balloonsBefore) {
      try {
        await letterPage(this.ctx, page.id, null, this.signal, (card, check) => this.pageNote(page.id, card, check));
      } catch (err) {
        logger.warn('comic_reuse_relayout_failed', { projectId: this.ctx.projectId, pageId: page.id, message: (err as Error)?.message });
      }
    }
    return true;
  }

  /** A zero-cost ledger line for a reuse (decisions-final #6). */
  private reuseSpend(job: ImageJob, savedUsd: number, model?: string): DocOp {
    return {
      op: 'spend',
      entry: {
        id: newId('sp'),
        at: Date.now(),
        kind: job.spend,
        label: reusedLabel(job.label, savedUsd),
        usd: 0,
        ...(model ? { model } : {}),
        byok: this.byok,
        estimated: false,
        target: renderTargetKey(job.target),
        savedUsd
      }
    };
  }

  /** After a free reuse, the honest paid alternative stays one tap away. */
  private extraStepFreshTake(job: ImageJob) {
    const doc = this.session.doc;
    let action: SpendAction | null = null;
    if (job.target.kind === 'page') action = { type: 'render_pages', pageIds: [job.target.id], force: true };
    else if (job.target.kind === 'cover') action = { type: 'render_cover' };
    else if (job.target.kind === 'sheet') action = { type: 'render_sheets', characterIds: [job.target.id], force: true };
    if (!action) return;
    const usd = quoteOf(doc, action, this.byok, this.prices);
    if (usd <= 0) return;
    this.extraSteps.push({ label: `Fresh take of ${job.label.toLowerCase()}`, action: { ...action, quotedUsd: usd }, usd });
  }

  /**
   * Compile, attach references (an image that is gone is dropped; one that can't be read right now fails the job
   * before anything is reserved), reuse an identical job (R3/R7), bill, draw (safe-take retry once), save, check the
   * shape, record the version.
   */
  private async draw(job: ImageJob): Promise<DrawOutcome> {
    const { ctx } = this;
    this.commit([{ op: 'render', target: job.target, patch: { status: 'rendering', updatedAt: Date.now() } }]);
    const end = activity(ctx, job.activityLabel, 'image');

    let prepared: Awaited<ReturnType<RenderRun['prepare']>>;
    try {
      prepared = await this.prepare(job, { safe: !!job.safe });
    } catch (err) {
      end(false);
      this.fail(job, asStudioError(err).userMessage);
      return { kind: 'done' };
    }

    // R3 / R7: an identical job already drew (or is drawing) this exact image.
    let settleInflight: ((asset: AssetRef | null) => void) | null = null;
    if (job.implicit) {
      const claim = await this.reuseIdenticalJob(job, prepared);
      if (claim === 'reused') {
        end(true);
        return { kind: 'done' };
      }
      settleInflight = claim;
    }
    try {
      const out = await this.drawPrepared(job, prepared, end);
      settleInflight?.(out.asset);
      return out.outcome;
    } catch (err) {
      settleInflight?.(null);
      throw err;
    }
  }

  /**
   * R3 (same job hash anywhere in the doc), then R7 (the same job drawing right now). Returns
   * 'reused', or this job's in-flight registration (claimed synchronously with the check, so
   * two identical parallel jobs can never both pay).
   */
  private async reuseIdenticalJob(
    job: ImageJob,
    prepared: Awaited<ReturnType<RenderRun['prepare']>>
  ): Promise<'reused' | ((asset: AssetRef | null) => void)> {
    let joined = false;
    // Bounded: each round either copies, registers, or waits for a leader to finish. When a
    // leader fails (rate limit, billing, filter), ONE waiting twin takes over as the new leader
    // and the others join it — identical twins never all pay after a failure.
    for (let round = 0; round < 4; round += 1) {
      const found = findJobHashAsset(this.session.doc, prepared.jobHash, job.target);
      if (found) {
        await this.adopt(job, prepared, found.asset, found.meta, found.model, joined ? 'R7' : 'R3');
        return 'reused';
      }
      const joining = this.inflight.get(prepared.jobHash);
      if (!joining) return this.inflight.register(prepared.jobHash);
      joined = true;
      await joining;
      if (this.signal.aborted) break;
      // Landed: its asset (with its jobHash) is in the doc now — the next round copies it.
      // Failed: the next round registers this job as the new leader (or joins whoever did).
    }
    return this.inflight.get(prepared.jobHash) ? () => undefined : this.inflight.register(prepared.jobHash);
  }

  /** Copy an identical job's image into this target for free, then letter it (QC once). */
  private async adopt(
    job: ImageJob,
    prepared: Awaited<ReturnType<RenderRun['prepare']>>,
    asset: AssetRef,
    meta: VersionMeta,
    model: string | undefined,
    rule: 'R3' | 'R7'
  ): Promise<void> {
    const saved = this.priceOf(job);
    // A copied picture in the wrong frame gets the same honest notice and free Fit chip as a fresh one.
    const aspect = this.checkAspect(job, prepared.compiled, asset);
    this.commit(
      this.withKeptPages(job, [
        {
          op: 'render',
          target: job.target,
          patch: {
            status: 'ready',
            asset: { ...asset },
            ...(model ? { model } : {}),
            ...prepared.meta,
            ...(meta.qc ? { qc: meta.qc } : {}),
            // Handmade Books: the copy's paper-free sibling comes with it (edits start from it).
            ...(meta.paperless ? { paperless: meta.paperless } : {}),
            origin: 'reused',
            costUsd: 0,
            attempts: 0,
            error: undefined,
            updatedAt: Date.now()
          }
        },
        this.reuseSpend(job, saved, model),
        // The copy has the same job hash, so the same model: it is this comic's image like a fresh one.
        ...this.lockOps(job, prepared.compiled.spec)
      ]),
      'Reuse drawing'
    );
    if (prepared.samplesNote) this.notices.push(noticeCard('warn', prepared.samplesNote));
    this.releaseShare(saved);
    this.savedUsd = round4(this.savedUsd + saved);
    this.results.push({ job, ok: true, savedUsd: saved, reuse: rule, ...(aspect ? { aspect } : {}) });
    this.extraStepFreshTake(job);
    logger.info('comic_render_reused', { projectId: this.ctx.projectId, rule, target: renderTargetKey(job.target), savedUsd: saved });
    await this.ctx.publishUrls([asset.path]);
    // QC once: the copied image keeps its report; balloons are placed from it for free.
    if (job.qcPageId) await letterPage(this.ctx, job.qcPageId, null, this.signal, (card, check) => this.pageNote(job.qcPageId!, card, check));
  }

  private async drawPrepared(
    job: ImageJob,
    initial: Awaited<ReturnType<RenderRun['prepare']>>,
    end: (ok: boolean) => void
  ): Promise<{ outcome: DrawOutcome; asset: AssetRef | null }> {
    const { ctx, session } = this;
    let prepared = initial;
    let safe = !!job.safe;
    // The lock invariant comes first: a mismatching job makes no reservation and no provider call. Its "Drawing…"
    // activity ends with the failure (the live status line never keeps drawing after the job failed).
    try {
      this.assertLockedModel(job, prepared.compiled.spec);
      job.assertCurrent?.();
    } catch (err) {
      end(false);
      throw err;
    }
    const picked = this.routeFor(prepared.compiled.spec);
    if (!picked) {
      end(false);
      // Every key this model can use was refused for credit in this run: not started, never failed (the run is stopping).
      if (this.refusedRoutes.size) {
        this.stopOnCredit();
        this.restore(job);
        return { outcome: { kind: 'done' }, asset: null };
      }
      this.fail(job, `${prepared.compiled.spec.nickname} needs an OpenRouter or Gemini key. Add one in Settings → API keys.`);
      return { outcome: { kind: 'done' }, asset: null };
    }

    if (this.signal.aborted || this.stopReason) {
      end(false);
      this.restore(job);
      return { outcome: { kind: 'done' }, asset: null };
    }
    const reserved = await ctx.billing.reserve({
      operation: imageOperation[job.kind],
      provider: picked.route,
      model: picked.model,
      stage: job.spend,
      imageUnits: 1,
      resolution: prepared.compiled.resolution,
      ...(prepared.references.length ? { references: prepared.references.length } : {})
    });
    if (reserved.ok === false) {
      end(false);
      // Parallel jobs can be denied together: the first explains, the rest just don't start.
      if (this.stopReason) {
        this.restore(job);
        return { outcome: { kind: 'done' }, asset: null };
      }
      this.stopReason = reserved.message;
      this.notices.push(noticeCard('error', reserved.message));
      this.fail(job, reserved.message);
      return { outcome: { kind: 'done' }, asset: null };
    }
    const reservation = this.holdOnWire(reserved.reservation, this.priceOf(job));
    if (this.signal.aborted || this.stopReason) {
      await reservation.release('cancelled_before_dispatch');
      end(false);
      this.restore(job);
      return { outcome: { kind: 'done' }, asset: null };
    }

    let result: ImageResult | undefined;
    let lastError: StudioError | undefined;
    let lastRaw: unknown;
    let attempts = 0;
    let failedSpend = 0;
    let rateLimited = false;
    let saferTake = false;
    let safeRetried = false;
    // A deadline-abort hits a non-streaming request the provider keeps generating (and
    // billing); it is flagged `abandoned` so we settle an estimate instead of releasing.
    let abandonedUsd = 0;
    // What the failed attempts of this job were charged (the mid-run outage card's chargedUsd).
    let failedCharged = 0;
    // credit-safety.md: this job's key was refused for credit (by its own call or by a parallel job's), or the run was
    // stopped while this job waited to retry. Either way nothing more is sent from here.
    let keyRefused = false;
    let stoppedBeforeRetry = false;
    // A route's reference cap that would cut one of the person's drawings: prepared again within it, once.
    let refCap: number | undefined;
    while (attempts < (job.singleRequest ? 1 : MAX_IMAGE_ATTEMPTS)) {
      if (this.refusedRoutes.has(picked.route)) {
        keyRefused = true;
        break;
      }
      if (attempts > 0 && this.stopReason) {
        stoppedBeforeRetry = true;
        break;
      }
      attempts += 1;
      const startedAt = Date.now();
      try {
        // No abort signal: a call that has started is paid and is always kept. preferRoute: the preflight found
        // the primary route down and the same model on a same-payer route up (reliability.md §2).
        const request: ImageRequest = {
          spec: prepared.compiled.spec,
          resolution: prepared.compiled.resolution,
          aspect: prepared.compiled.aspect,
          prompt: prepared.compiled.prompt,
          references: prepared.references,
          ...(job.singleRequest ? { singleRequest: true } : {}),
          // After a key refusal the run draws on the route routeFor chose and never on a refused one.
          ...(this.refusedRoutes.size ? { preferRoute: picked.route, excludeRoutes: [...this.refusedRoutes] } : this.preferRoute ? { preferRoute: this.preferRoute } : {}),
          // Images-API models pin `provider.only` to endpoints at or under this per-image quote (models.md §2.4 R3.4).
          ...(this.unitQuoteUsd(prepared.compiled, job.kind) !== null ? { maxUsd: this.unitQuoteUsd(prepared.compiled, job.kind)! } : {})
        };
        job.assertCurrent?.();
        result = await ctx.images(request);
        if (safe && safeRetried) saferTake = true;
        break;
      } catch (err) {
        // Nothing was sent: compile again at the route's cap (the drawings kept, a character or place fewer) and send
        // that within the same reservation. Not an attempt.
        if (isReferenceCapError(err) && refCap === undefined) {
          refCap = err.cap;
          attempts -= 1;
          try {
            prepared = await this.prepare(job, { safe, refCap });
          } catch (prepareErr) {
            lastRaw = prepareErr;
            lastError = asStudioError(prepareErr, 'The image could not be drawn. Please try again.');
            break;
          }
          logger.warn('comic_image_reference_cap', { projectId: ctx.projectId, target: renderTargetKey(job.target), cap: refCap });
          continue;
        }
        lastRaw = err;
        lastError = asStudioError(err, 'The image could not be drawn. Please try again.');
        const spentRaw = (err as { spentUsd?: unknown })?.spentUsd;
        const spent = typeof spentRaw === 'number' && Number.isFinite(spentRaw) && spentRaw > 0 ? spentRaw : 0;
        failedSpend += spent;
        const abandoned = !!(err as { abandoned?: boolean })?.abandoned;
        // Our own deadline fired after dispatch: the provider still bills it (registry price, estimated).
        const owedNow = abandoned ? this.unreportedUsd(prepared) : 0;
        abandonedUsd += owedNow;
        // models.md §3.4 item 9: EVERY attempt is recorded — a failed one with what the provider reported (usually $0).
        failedCharged = round4(
          failedCharged +
            this.recordAttempt(job, prepared, picked, {
              ok: false,
              providerUsd: spent + owedNow,
              reported: spent > 0 ? spent : null,
              estimated: abandoned,
              byok: picked.byok,
              error: lastError,
              raw: err,
              latencyMs: Date.now() - startedAt,
              suffix: abandoned ? ' (timed out)' : ' (failed attempt)'
            })
        );
        // A confirmed credit refusal of the key (never a rate limit): no retry, no safe take, never this key again.
        const refusal = creditRefusalOf(err);
        if (refusal) {
          const route = imageFailureInfo(err)?.route ?? picked.route;
          this.noteRefusal(route, picked.byok, refusal === 'no_quota');
          logger.warn('comic_image_key_refused', { projectId: ctx.projectId, target: renderTargetKey(job.target), route, kind: refusal });
          keyRefused = true;
          break;
        }
        // This route was only busy, but the same payer's other key, tried as its fallback, was refused for credit:
        // that key is never called again in this run (the next attempt excludes it), and this job retries here.
        const fallbackRefused = fallbackRefusalOf(err);
        if (fallbackRefused) {
          this.noteRefusal(fallbackRefused.route, picked.byok, fallbackRefused.refusal === 'no_quota');
          logger.warn('comic_image_key_refused', { projectId: ctx.projectId, target: renderTargetKey(job.target), route: fallbackRefused.route, kind: fallbackRefused.refusal, fallback: true });
        }
        if (lastError.code === 'RATE_LIMIT') {
          rateLimited = true;
          this.noteRateLimit(job);
        }
        if (abandoned || job.singleRequest) break; // scoped edits never dispatch a second generation
        if (this.signal.aborted || lastError.code === 'CANCELLED') break;
        // Safe take: the image model's filter declined this take (not billed) — recompile one
        // notch gentler and try once more, within the approved spend (safety.md §3.2).
        if (lastError.code === 'SAFETY_BLOCKED' && !safe && !safeRetried) {
          safeRetried = true;
          safe = true;
          try {
            prepared = await this.prepare(job, { safe: true, ...(refCap !== undefined ? { refCap } : {}) });
          } catch {
            break;
          }
          attempts = Math.min(attempts, MAX_IMAGE_ATTEMPTS - 1);
          logger.warn('comic_image_safe_take', { projectId: ctx.projectId, target: renderTargetKey(job.target) });
          continue;
        }
        if (!lastError.retryable || attempts >= MAX_IMAGE_ATTEMPTS) break;
        logger.warn('comic_image_job_retry', { projectId: ctx.projectId, target: renderTargetKey(job.target), code: lastError.code });
        await sleep(
          lastError.code === 'RATE_LIMIT'
            ? JOB_TIMINGS.retryBackoffMs * RATE_LIMIT_BACKOFF_FACTOR + Math.round(Math.random() * JOB_TIMINGS.retryBackoffMs)
            : JOB_TIMINGS.retryBackoffMs,
          this.signal
        );
        if (this.signal.aborted) break;
      }
    }

    if (!result && (keyRefused || stoppedBeforeRetry)) {
      end(false);
      const owed = round4(failedSpend + abandonedUsd);
      if (owed > 0) await reservation.settle({ costUsd: owed, imageUnits: 0 });
      else await reservation.release(keyRefused ? 'key_refused' : 'run_stopped');
      if (keyRefused && !this.stopReason && !this.signal.aborted) {
        const next = this.routeFor(prepared.compiled.spec);
        if (next) {
          const from = this.refusals[this.refusals.length - 1] ?? { route: picked.route, noQuota: false };
          this.noteContinued(from, next.route, picked.byok, prepared.compiled.spec.nickname);
          return { outcome: { kind: 'reroute' }, asset: null };
        }
        this.stopOnCredit();
      }
      // Not started, never failed: the target goes back to how it was and this job cost nothing more.
      this.restore(job);
      return { outcome: { kind: 'done' }, asset: null };
    }
    if (!result) {
      end(false);
      const owed = round4(failedSpend + abandonedUsd);
      if (owed > 0) await reservation.settle({ costUsd: owed, imageUnits: 0 });
      else await reservation.release(lastError?.code || 'image_failed');
      if (lastError?.code === 'CANCELLED') {
        this.restore(job);
        return { outcome: { kind: 'done' }, asset: null };
      }
      if (owed === 0 && !this.signal.aborted && !this.stopReason && this.stepBackModel(job, prepared.compiled.spec, picked.byok, lastRaw)) {
        return { outcome: { kind: 'reroute' }, asset: null };
      }
      const detail = this.failureDetail(lastRaw);
      logger.warn('comic_image_job_failed', {
        projectId: ctx.projectId,
        target: renderTargetKey(job.target),
        code: lastError?.code,
        detail,
        requeued: !!job.requeued
      });
      // Incident follow-up: a rate-limited image is re-queued once after the provider's
      // Retry-After (or 45 s) before it is marked failed.
      if (lastError?.code === 'RATE_LIMIT' && !job.singleRequest && !job.requeued && !this.signal.aborted && !this.stopReason) {
        job.failedCharged = round4((job.failedCharged || 0) + failedCharged);
        this.commit([{ op: 'render', target: job.target, patch: { status: 'queued', error: undefined, updatedAt: Date.now() } }]);
        return { outcome: { kind: 'requeue', afterMs: this.requeueDelay(lastRaw) }, asset: null };
      }
      const message = lastError?.userMessage || 'The image could not be drawn.';
      this.fail(
        job,
        message,
        attempts,
        { rateLimited, ...(detail ? { detail } : {}), raw: lastRaw, ...(lastError ? { code: lastError.code } : {}), chargedUsd: round4((job.failedCharged || 0) + failedCharged) },
        this.errorDetailOf(lastRaw, lastError, detail)
      );
      return { outcome: { kind: 'done' }, asset: null };
    }

    const { compiled } = prepared;
    const providerUsd = typeof result.costUsd === 'number' && Number.isFinite(result.costUsd) ? result.costUsd : undefined;
    const imageUsd = providerUsd ?? this.unreportedUsd(prepared);
    // Earlier paid-but-failed attempts of this same job are billed alongside the image.
    const settleUsd = failedSpend > 0 ? round4(imageUsd + failedSpend) : providerUsd;
    const success = (suffix: string) =>
      this.recordAttempt(job, prepared, picked, {
        ok: true,
        providerUsd: imageUsd,
        reported: providerUsd ?? null,
        estimated: providerUsd === undefined,
        byok: result!.byok,
        result,
        latencyMs: typeof result!.latencyMs === 'number' ? result!.latencyMs : 0,
        suffix
      });
    // Ship 2 (pro plan §4.4): what is stored can be made from the model's image — a panel fix pasted into a copy of the
    // page (required: a bare panel is never stored as the page), an edit pasted back into its marked region (optional:
    // without it the whole edited image is stored, as today). Paid already, so a failure is billed and said honestly.
    let toStore = result.dataUrl;
    if (job.finish) {
      const finished = await this.finishImage(job, prepared, result.dataUrl);
      if (finished === null) {
        end(false);
        await reservation.settle({ costUsd: settleUsd, imageUnits: 1 });
        success(' (not placed)');
        this.fail(job, `${capitalize(job.label.toLowerCase())} was drawn but couldn't be put into the page. Nothing on the page changed — please try again.`, attempts);
        return { outcome: { kind: 'done' }, asset: null };
      }
      toStore = finished;
    }
    // Handmade Books: the page laid on the child's notebook paper, the paper-free art kept beside it ($0, no model). A
    // finish that fails stores the drawing as it came (on white): paid already, never lost.
    let paperlessArt: string | undefined;
    const paper = job.target.kind === 'page' && (job.kind === 'page' || job.kind === 'edit' || job.kind === 'panel') ? paperOfDoc(prepared.docAtCompile) : null;
    if (paper && job.target.kind === 'page') {
      try {
        const onPaper = await finishOnPaper({ dataUrl: toStore, paper, pageId: job.target.id, ...(prepared.docAtCompile.handmade?.hand ? { hand: prepared.docAtCompile.handmade.hand } : {}), ...(job.losslessSave ? { lossless: true } : {}) });
        toStore = onPaper.page;
        paperlessArt = onPaper.paperless;
        if (onPaper.fit) job.handmadeFit = onPaper.fit;
        if (onPaper.drawnRules) logger.info('comic_handmade_drawn_rules_removed', { projectId: ctx.projectId, rows: onPaper.drawnRules });
      } catch (err) {
        logger.warn('comic_handmade_paper_failed', { projectId: ctx.projectId, target: renderTargetKey(job.target), message: (err as Error)?.message });
      }
    }
    // The paper-free sibling (img lane) is saved alongside, lean (no display sizes: it is only ever read whole, as an
    // edit's base or a reference); a failed save only means edits start from the page.
    const paperlessSave = paperlessArt
      ? this.saveImage(paperlessArt, compiled.spec.id, job.losslessSave, { variants: false }).then(
          (a) => a.path,
          (err) => {
            logger.warn('comic_handmade_paperless_save_failed', { projectId: ctx.projectId, target: renderTargetKey(job.target), message: (err as Error)?.message });
            return undefined;
          }
        )
      : undefined;
    const cellsCut = await this.cellsCutOf(job, prepared.cells, toStore);
    let saved: AssetRef;
    try {
      saved = await this.saveImage(toStore, compiled.spec.id, job.losslessSave);
    } catch (err) {
      // Paid but lost: bill it honestly and say so.
      end(false);
      await reservation.settle({ costUsd: settleUsd, imageUnits: 1 });
      success(' (not saved)');
      logger.error('comic_image_save_failed', { projectId: ctx.projectId, target: renderTargetKey(job.target), message: (err as Error)?.message });
      this.fail(job, "The image was drawn but couldn't be saved. Please retry.", attempts);
      return { outcome: { kind: 'done' }, asset: null };
    }
    const paperless = paperlessSave ? await paperlessSave : undefined;
    await reservation.settle({ costUsd: settleUsd, imageUnits: 1 });
    // Storage and settlement await external work. Recheck immediately before the synchronous render commit,
    // so an Undo or newer take that landed during either await cannot be overwritten by this older edit.
    try {
      job.assertCurrent?.();
    } catch {
      end(false);
      success(' (not placed)');
      this.fail(job, 'The panel was drawn, but the page changed before it could be placed. The newer page is unchanged.', attempts);
      return { outcome: { kind: 'done' }, asset: null };
    }
    const usd = success('');

    // Shape check (free): never an automatic redraw or fit — offer them.
    const aspect = job.panelCrop ? null : this.checkAspect(job, compiled, saved, result.route);
    // The safety verdict is pending until the check lands (the owner sees "Checking…").
    const asset: AssetRef = { ...saved, safety: { pending: true, at: Date.now() } };
    const lightOps = this.lightLandedOpsFor(job);
    // Read once: the commit carries them, and a pinned take's Undo replays their pins op (never a doodle's ref op).
    const landedOps = job.landedOps ? job.landedOps() : [];
    const pinOps = job.pins ? landedOps.filter((op) => op.op === 'page') : [];
    const take = this.takeUndoFor(job, asset.path, prepared.meta.parentPath ?? getRender(prepared.docAtCompile, job.target)?.asset?.path, lightOps, pinOps);
    session.commit(
      this.withKeptPages(job, [
        {
          op: 'render',
          target: job.target,
          patch: {
            status: 'ready',
            asset,
            model: compiled.spec.id,
            costUsd: usd,
            attempts,
            updatedAt: Date.now(),
            error: undefined,
            ...prepared.meta,
            ...(paperless ? { paperless } : {}),
            ...(job.kind === 'edit' || job.kind === 'panel' ? { origin: 'edit' as const } : { origin: 'render' as const }),
            ...(safe && !job.note ? { note: 'Safer take' } : {})
          }
        },
        ...landedOps,
        ...lightOps,
        ...this.cellsLandedOps(job, cellsCut, asset.path),
        ...this.lockOps(job, compiled.spec, picked.model, result.modelVersion)
      ]),
      { origin: 'job', ...(take ? { label: take.label, undo: take.undo } : {}) }
    );
    // A scheduled run's next page may start now (settle 'stored'; B7).
    job.onStored?.();
    if (prepared.samplesNote) this.notices.push(noticeCard('warn', prepared.samplesNote));
    // Shown as drawn, never redrawn by itself: the page is marked on the result, and its own sheet has Keep and Redraw.
    if (cellsCut?.verdict.status === 'off' && job.target.kind === 'page') this.lookAt.add(job.target.id);
    this.results.push({ job, ok: true, ...(aspect ? { aspect } : {}), ...(rateLimited ? { rateLimited } : {}), ...(saferTake ? { saferTake } : {}) });
    if (saferTake) logger.info('comic_image_safe_take_ok', { projectId: ctx.projectId, target: renderTargetKey(job.target) });
    end(true);
    // The image is saved and paid for: nothing after this point may fail the render.
    try {
      const checked = await this.afterSave(job, asset, toStore);
      if (checked.blocked) {
        const r = this.results.find((x) => x.job === job && x.ok);
        if (r) {
          r.blocked = true;
          r.previousBack = checked.previousBack;
        }
      } else if (job.kind === 'page' && job.target.kind === 'page' && job.target.id === this.pilotPageId) {
        // Page 1's check ran in its own job (the rest waits for it): its verdict decides whether the rest starts.
        this.judgePilot(job.target.id, asset.path, checked.failedOpen);
      }
    } catch (err) {
      logger.warn('comic_post_render_failed', { projectId: ctx.projectId, target: renderTargetKey(job.target), message: (err as Error)?.message });
    }
    return { outcome: { kind: 'done' }, asset };
  }

  /**
   * The image to store from the model's (job.finish), or null when a REQUIRED finish could not be made. The base is the
   * drawing the job started from (the version's parentPath, else the target's current asset), loaded only on demand.
   * An optional finish that fails stores the model's image as it came (today's behaviour). Never throws.
   */
  private async finishImage(job: ImageJob, prepared: { docAtCompile: ComicDoc; meta: VersionMeta; compiled: CompiledImageJob }, drawn: string): Promise<string | null> {
    const parent = prepared.meta.parentPath ?? getRender(prepared.docAtCompile, job.target)?.asset?.path;
    const base = async () => {
      if (!parent) throw new StudioError('NOT_FOUND', 'There is no drawing to paste into.', { status: 404 });
      // Handmade Books: paste into the drawing without the paper (the paper is laid under the result again).
      return this.loadPageArt(getRender(prepared.docAtCompile, job.target), parent);
    };
    try {
      const out = await job.finish!({ drawn, base, doc: prepared.docAtCompile, aspect: prepared.compiled.aspect });
      if (typeof out === 'string' && out) return out;
    } catch (err) {
      logger.warn('comic_image_finish_failed', { projectId: this.ctx.projectId, target: renderTargetKey(job.target), kind: job.kind, message: (err as Error)?.message });
    }
    return job.finishRequired ? null : drawn;
  }

  /**
   * RenderState.errorDetail for a failed draw (the Details row): the provider's status code or our
   * StudioError code, the route label and the sanitized one-liner. Never a body, a prompt or a key.
   */
  private errorDetailOf(raw: unknown, error: StudioError | undefined, detail: string | undefined): RenderErrorDetail | undefined {
    const info = imageFailureInfo(raw);
    const code = info && Number.isFinite(info.status) && (info.status as number) > 0 ? String(info.status) : error?.code;
    if (!code) return undefined;
    const provider = info && detail ? detail.split(' · ')[0] : undefined;
    return normalizeErrorDetail({ code, ...(provider ? { provider } : {}), at: Date.now(), text: detail || `${provider ? `${provider} · ` : ''}${code}` });
  }

  /** "OpenRouter · 429 · upstream Google · 17:42 UTC" (sanitized; never a key or a body). */
  private failureDetail(err: unknown): string | undefined {
    const base = imageFailureDetail(err);
    if (!base) return undefined;
    const t = new Date();
    const hh = String(t.getUTCHours()).padStart(2, '0');
    const mm = String(t.getUTCMinutes()).padStart(2, '0');
    return `${base} · ${hh}:${mm} UTC`;
  }

  /** The provider's Retry-After (bounded) or the default wait, plus jitter. */
  private requeueDelay(err: unknown): number {
    const hinted = imageFailureInfo(err)?.retryAfterMs;
    const base =
      typeof hinted === 'number' && Number.isFinite(hinted) && hinted > 0
        ? Math.min(REQUEUE_MAX_MS, Math.max(JOB_TIMINGS.requeueMinMs, hinted))
        : JOB_TIMINGS.rateLimitRequeueMs;
    return Math.max(0, Math.round(base + Math.random() * JOB_TIMINGS.requeueJitterMs));
  }

  /** Log + notice + chips when the image came back in another shape (pages and covers). */
  private checkAspect(job: ImageJob, compiled: CompiledImageJob, asset: AssetRef, route?: ImageRoute): { got: AspectRatio; want: AspectRatio } | null {
    if (aspectMatches(compiled.aspect, asset.w, asset.h)) return null;
    const got = aspectFromSize(asset.w || 0, asset.h || 0);
    const want = compiled.aspect;
    logger.info('comic_aspect_mismatch', { projectId: this.ctx.projectId, target: renderTargetKey(job.target), want, w: asset.w, h: asset.h, route: route ?? 'reused', model: compiled.spec.id });
    if (job.target.kind !== 'page' && job.target.kind !== 'cover') return { got, want };
    const what = job.target.kind === 'cover' ? 'the cover' : job.label.toLowerCase().replace(/^edit /, '');
    const redraw: SpendAction =
      job.target.kind === 'cover' ? { type: 'render_cover' } : { type: 'render_pages', pageIds: [job.target.id], force: true };
    const usd = this.priceOf({ kind: job.target.kind === 'cover' ? 'cover' : 'page' });
    this.shapeSteps.push([
      { label: `Fit to ${want} (Free)`, action: { type: 'fit_render', target: job.target, mode: 'auto' }, usd: 0 },
      { label: `Redraw at ${want}`, action: { ...redraw, quotedUsd: usd }, usd },
      { label: got === '1:1' ? 'Keep square' : `Keep ${got}`, say: `Keep ${what} as it is (${got}).` }
    ]);
    return { got, want };
  }

  /**
   * After the save: QC + balloons (pages) beside the image-only check, the merged safety verdict, then the URL. The URL
   * waits for the verdict, or 20 s at most for the owner's private view (decisions-final #10).
   * Resolves whether the verdict blocked the image and whether a previous version is back.
   */
  private async afterSave(job: ImageJob, asset: AssetRef, dataUrl: string): Promise<{ blocked: boolean; previousBack: boolean; failedOpen: boolean }> {
    const { ctx } = this;
    let verdict: SafetyVerdict | undefined;
    // The page check's notices wait for the merged verdict of both checks: a page either check withholds gets its
    // safety card only.
    const held: { card: Card; check?: boolean }[] = [];
    const startedAt = Date.now();
    let qcMs: number | undefined;
    let checkMs: number | undefined;
    let capped = false;
    const imageCheck = () =>
      checkRenderSafety(ctx, job.target, asset)
        .catch(() => undefined)
        .finally(() => (checkMs = Date.now() - startedAt));
    const work = (async () => {
      if (job.qcPageId) {
        // The image-only check (S14) runs beside the page check rather than only when QC gave no verdict: the page is
        // then stored by:'check' and publishing spends nothing on it (PUB-1). It reads the preview cached at save.
        // Past the per-user hourly cap it is skipped and the page check's verdict stands (a pass stays by:'qc').
        capped = !takePageCheckSlot(ctx);
        const qcPageId = job.qcPageId;
        const [lettered, checked] = await Promise.all([
          (async () => {
            // Same hand (STY-3): the stored art measured against the drawings ($0) before the check that reads it.
            const styleFit = job.handmadeFit ? undefined : await measurePageFit(ctx, ctx.session.doc, dataUrl);
            const fits = job.handmadeFit ? { handmadeFit: job.handmadeFit } : styleFit ? { styleFit } : {};
            return letterPage(ctx, qcPageId, dataUrl, this.signal, (card, check) => held.push({ card, check }), { ...fits, ...(job.panelCheck ? { panel: { ...job.panelCheck, path: asset.path } } : {}), ...(job.pins ? { guided: true } : {}), ...(this.posedJobs.has(job) ? { posed: true } : {}) });
          })().finally(() => (qcMs = Date.now() - startedAt)),
          capped ? undefined : imageCheck()
        ]);
        verdict = mergeRenderVerdicts(lettered.safety, checked);
      } else if (job.lookPageId) {
        // Priced as the page, so checked as the page: the report waits on the look and goes with it when it is chosen.
        const [read, checked] = await Promise.all([this.checkLookPage(job, asset, dataUrl).finally(() => (qcMs = Date.now() - startedAt)), imageCheck()]);
        verdict = mergeRenderVerdicts(read, checked);
      } else {
        verdict = await imageCheck();
      }
      await onRenderVerdict(ctx, job.target, asset, verdict);
    })();
    const timer = delay(JOB_TIMINGS.safetyFailOpenMs);
    const first = await Promise.race([work.then(() => 'verdict' as const, () => 'verdict' as const), timer.promise]);
    timer.cancel();
    let published = false;
    if (first === 'timeout') {
      // Fail open for the OWNER only; publishing re-checks everything.
      logger.warn('comic_safety_fail_open', { projectId: ctx.projectId, target: renderTargetKey(job.target) });
      await ctx.publishUrls([asset.path]);
      published = true;
    }
    try {
      await work;
    } catch (err) {
      logger.warn('comic_render_check_failed', { projectId: ctx.projectId, target: renderTargetKey(job.target), message: (err as Error)?.message });
    }
    // How long the owner waited on each check (no content): shows whether the image check is the long pole.
    logger.info('comic_render_check_timing', {
      projectId: ctx.projectId,
      target: renderTargetKey(job.target),
      ...(qcMs !== undefined ? { qcMs } : {}),
      ...(checkMs !== undefined ? { checkMs } : {}),
      ...(capped ? { capped: true } : {}),
      failedOpen: published
    });
    // Never "Checking…" forever: whatever the check found (or nothing — unchecked) is recorded.
    const still = findAsset(ctx.session.doc, asset.path);
    if (still?.safety?.pending) commitAs(ctx, [{ op: 'asset_meta', path: asset.path, patch: { safety: verdict ?? null } }], 'job');
    const latest = findAsset(ctx.session.doc, asset.path) ?? asset;
    const isBlocked = safetyStatusOf(verdict ?? latest.safety, PLATFORM_CEILING) === 'blocked' || !canServeToOwner(latest);
    if (!isBlocked) held.forEach((h) => this.pageNote(job.qcPageId ?? '', h.card, h.check));
    if (isBlocked) {
      // The previous version (if any) is current again: make sure the owner can see it.
      const current = getRender(ctx.session.doc, job.target)?.asset;
      const previousBack = !!current?.path && current.path !== asset.path && canServeToOwner(current);
      if (previousBack) await ctx.publishUrls([current!.path]);
      return { blocked: true, previousBack, failedOpen: published };
    }
    if (!published) await ctx.publishUrls([asset.path]);
    return { blocked: false, previousBack: false, failedOpen: published };
  }

  /**
   * The page check of a look's picture ("Page 1 in 4 looks"): the same reading a page gets, of the page as it is in that
   * look, stored on the look while it still shows this picture. Nothing is lettered: a look is not on the page yet.
   * Never throws; resolves the check's safety verdict, or undefined when it gave none.
   */
  private async checkLookPage(job: ImageJob, asset: AssetRef, dataUrl: string): Promise<SafetyVerdict | undefined> {
    const { ctx } = this;
    const doc = job.docFor ? job.docFor(ctx.session.doc) : ctx.session.doc;
    const page = findPage(doc, job.lookPageId!);
    if (!page || this.signal.aborted) return undefined;
    const end = activity(ctx, `Checking ${job.label.replace(/^Look: /, '')}`, 'text');
    const tracker = newTextSpendTracker();
    let read = false;
    try {
      const extras = await checkExtras(ctx, doc, page, this.signal);
      const analysis = await analyzePageRender({
        ...extras,
        doc,
        page,
        dataUrl,
        llm: billedLlm(ctx, { stage: 'qc', operation: 'comic.text.vision', tracker }),
        signal: this.signal,
        ...(p5FlagOn('qcV2', ctx.caps?.admin === true) ? { qcV2: { previousMarks: lastTrustedMarks(page) } } : {})
      });
      read = true;
      const now = getRender(ctx.session.doc, job.target);
      if (now?.asset?.path === asset.path && !now.qc) this.commit([{ op: 'render', target: job.target, patch: { qc: findingsFor(ctx, analysis.qc, doc, page) } }]);
      end(true);
      return analysis.safety;
    } catch (err) {
      end(false);
      const error = asStudioError(err);
      if (error.code !== 'CANCELLED') logger.warn('comic_look_check_failed', { projectId: ctx.projectId, target: renderTargetKey(job.target), code: error.code, message: error.message });
      return undefined;
    } finally {
      recordCheckSpend(ctx, tracker, { label: `Check ${job.label.toLowerCase()}`, fallbackUsd: QC_USD_PER_PAGE, ok: read });
    }
  }

  /**
   * models.md §3.4 item 1: the job runs on resolveJobFor(pin, kind). The compilers resolve swatches on the cheap
   * style model whatever the lock says; once a comic is locked its swatches use the locked model at its nearest 1K
   * (§2.1), so the compiled job is re-targeted (same prompt, the locked spec's resolution and nearest aspect).
   */
  private onLockedModel(job: ImageJob, compiled: CompiledImageJob): CompiledImageJob {
    const want = resolveJobFor(this.pinFor(job.kind), job.kind);
    // An anchor sheet draws at the resolution its quote line priced (ImageJob.resolution), locked or not.
    const resolution = job.resolution ? nearestResolution(want.spec, job.resolution) : want.resolution;
    if (compiled.spec.id === want.spec.id && compiled.resolution === resolution) return compiled;
    if (!this.pinned.lock && !job.resolution) return compiled; // unlocked: the compilers' choice IS the tier/override resolution
    return { ...compiled, spec: want.spec, resolution, aspect: nearestAspect(want.spec, compiled.aspect) };
  }

  /**
   * models.md §3.4 item 2: the invariant before ANY provider call. A job whose model is not the comic's lock (the
   * live one: a lock that changed under a running job wins) makes no call, is never billed, and is logged.
   */
  private assertLockedModel(job: ImageJob, spec: ImageModelSpec): void {
    const lock = lockOf(this.session.doc);
    if (!lock || lockedSpecId(lock.modelId) === spec.id) return;
    logger.error('comic_model_lock_violation', { projectId: this.ctx.projectId, target: renderTargetKey(job.target), kind: job.kind, model: spec.id, locked: lock.modelId });
    throw modelLockedError(`This comic is drawn with ${modelName(lock.modelId)}, so ${jobWords(job.label)} wasn't drawn on ${spec.nickname}. Nothing was charged.`);
  }

  /**
   * models.md §3.4 item 3: the op that sets the lock, committed in the SAME batch as the comic's first image (a
   * legacy doc's derived lock is persisted the same way, origin 'migrated'). A look never locks: only the one they
   * choose does, when it becomes the page (lookPage.ts keepLookAsPage).
   */
  private lockOps(job: ImageJob, spec: ImageModelSpec, providerModel?: string, reported?: string): DocOp[] {
    if (job.target.kind === 'style_option') return [];
    const live = this.session.doc;
    if (live.imageModel) return [];
    const derived = deriveLock(live);
    if (derived && lockedSpecId(derived.modelId) !== spec.id) return []; // never re-point a legacy comic (the invariant refuses such jobs)
    const canonical = reported && providerModel && reported !== providerModel && reported.startsWith(providerModel) ? reported : undefined;
    const lock: ImageModelLock = derived
      ? { ...derived, modelId: spec.id, ...(providerModel && !derived.providerModel ? { providerModel } : {}) }
      : { modelId: spec.id, ...(providerModel ? { providerModel } : {}), ...(canonical ? { canonicalSlug: canonical } : {}), lockedAt: Date.now(), origin: 'first_render' };
    return [{ op: 'image_model', lock }];
  }

  /**
   * Drawn to the layout (LAY-2): how a cells page's drawing followed its cells (panelize/cells.ts measureCells; $0,
   * local), or null when it can't be read — the page is then committed as one drawing, as before. Never throws.
   */
  private async cellsCutOf(job: ImageJob, cells: readonly Cell[] | undefined, dataUrl: string): Promise<{ cells: readonly Cell[]; verdict: CellsVerdict } | null> {
    if (!cells?.length || job.target.kind !== 'page') return null;
    const page = findPage(this.session.doc, job.target.id);
    const entry = page?.composition ? compositionById(page.composition.id) : undefined;
    const verdict = await measureCells(dataUrl, cells, { projectId: this.ctx.projectId, pageId: job.target.id, ...(entry ? { family: homeFamily(entry), composition: entry.id } : {}) }).catch(() => null);
    return verdict ? { cells, verdict } : null;
  }

  /**
   * The ops a measured cells drawing lands with, in the render's own commit (one moment, one Undo): the cuts by 'guide'
   * on the new drawing (path-guarded) and, when it followed, the page shown in its cells (composition/cells.ts
   * guideCutOps). Off: the cuts with the note 'off' and the page as drawn — nothing is retried, nothing more is spent.
   */
  private cellsLandedOps(job: ImageJob, cut: { cells: readonly Cell[]; verdict: CellsVerdict } | null, path: string): DocOp[] {
    if (!cut || job.target.kind !== 'page') return [];
    const page = findPage(this.session.doc, job.target.id);
    if (!page) return [];
    const ops = guideCutOps(page, path, cut.cells, cut.verdict, Date.now());
    // A redraw of a page already shown in its cells that now came out off goes back to one picture, as drawn.
    if (cut.verdict.status === 'off' && page.artMode === 'panels') ops.push({ op: 'page_frames', pageId: page.id, artMode: null });
    return ops;
  }

  /** Compile with references we can actually load; recompile without any that are missing or blocked. */
  private async prepare(
    job: ImageJob,
    opts: CompileOpts
  ): Promise<{ compiled: CompiledImageJob; references: ImageReference[]; docAtCompile: ComicDoc; jobHash: string; meta: VersionMeta; samplesNote?: string; cells?: Cell[] }> {
    // While the drawings lead, a measure still running decides which of three or more drawings a page sends (they are
    // picked by their fingerprints): the page waits for it (local, $0, bounded), so it is drawn from the set its spec hash
    // will read once the measure lands, and never reads out of date the moment it is saved.
    if (job.target.kind === 'page' && this.session.doc.style.lead === 'samples') await measureSettled({ session: this.session });
    // Use the live doc (freshly drawn sheets/pages) but pin the model/quality to what was
    // quoted and authorised, so a mid-run settings change can't pick a pricier/gated model.
    const live = this.session.doc;
    // The prompt compilers resolve the model from settings (override-only): on a locked comic they get the locked
    // id as the override, so pages, sheets, places, covers and edits compile for the locked model's own limits.
    const pinnedDoc: ComicDoc = { ...live, settings: { ...live.settings, quality: this.pinned.quality, imageModelOverride: quoteOverride(this.pinFor(job.kind)) } };
    const docAtCompile = job.docFor ? job.docFor(pinnedDoc) : pinnedDoc;
    // Blocked or quarantined images are never sent to a model (safety.md §3.2 reference gate).
    const missing = blockedPaths(docAtCompile);
    // Handmade Books: the paper-free siblings a compile may name instead of a page (VersionMeta.paperless).
    const siblings = paperlessPaths(docAtCompile);
    // Plan §4.2: the PAGE LAYOUT GUIDE (Image 1, one object slot inside the locked model's limits) while
    // COMIC_LAYOUT_GUIDE is on — OFF by default (PD-8). Rendered here, never stored; a guide that cannot be drawn
    // drops the guide (recompiled without it: its lines go and the images renumber), never the page job or its quote.
    // Ship 2: "Redraw with my layout" (render_pages.followFrames) only changes WHERE the guide comes from — the page's
    // frames (every panel has one) instead of the blueprint — and only while COMIC_LAYOUT_GUIDE is on. It never turns the
    // guide on by itself: the guide is what the unapproved A/B part 1 tests (PD-8), and it takes a reference slot.
    const guideFlag = layoutGuideEnabled();
    const framed = guideFlag && job.followFrames && job.target.kind === 'page' ? framedBoxes(findPage(docAtCompile, job.target.id)) : null;
    const classicGuide = job.kind === 'page' && guideFlag;
    // Drawn to the layout (LAY-2; page-compositions.md § Drawn to the layout): a page this person draws into cells sends
    // the cells guide (grey cells on white, no borders) whatever COMIC_LAYOUT_GUIDE says, and its prompt asks for cells.
    // A page with a cells plan drawn any other way (composed pages off for this person, no slot for the
    // guide, a guide that could not be made) compiles from its fallback row sentence (withoutCellsPlan): never a failure.
    const drawnId = drawnPageId(job);
    const cellsPage = job.kind === 'page' && drawnId ? findPage(docAtCompile, drawnId) : undefined;
    // LAY-3: "Redraw page N to fit" (followFrames) on a page drawn into cells draws its cells, which are its frames.
    let cells: Cell[] | null = cellsPage && cellsMode(docAtCompile, cellsPage, this.ctx.caps) ? cellsOf(docAtCompile, cellsPage) : null;
    const rowsDoc = cellsPage ? withoutCellsPlan(docAtCompile, cellsPage.id) : docAtCompile;
    const sourceDoc = () => (cells ? docAtCompile : rowsDoc);
    let guideOn = classicGuide || !!cells;
    let guide: LayoutGuideImage | null = null;
    // Ship 2: a `__board__` reference that could not be made is compiled out (never worth failing a paid job).
    let boardOff = false;
    // VIS-4: a POSE GUIDE that could not be drawn compiles every pose guide out (the pose words still go).
    let posesOff = false;
    // The compilers apply the safe take (SAFE TAKE line + softened actions) and the rating ceiling themselves.
    const compileWith = (doc: ComicDoc) =>
      this.onLockedModel(job, job.compile(doc, { ...opts, ...(guideOn ? { layoutGuide: true } : {}), ...(guideOn && cells ? { cells } : {}), ...(boardOff ? { board: false as const } : {}), ...(posesOff ? { poseGuides: false } : {}) }));
    let regionDataUrl: string | undefined;
    let result: { compiled: CompiledImageJob; references: ImageReference[]; attached: string[] } | null = null;
    let lazyChecked = false;
    // Your drawings lead: how many of the person's drawings this job meant to send, and how many could not be loaded.
    let samplesWanted = -1;
    let samplesLost = 0;
    // VIS-4: how many POSE GUIDEs this job meant to send (the first compile's count; drops are stated on the take).
    let posesWanted = -1;
    for (let pass = 0; pass < 4 && !result; pass += 1) {
      let compiled = compileWith(missing.size ? withoutAssets(sourceDoc(), missing) : sourceDoc());
      if (samplesWanted < 0) samplesWanted = compiled.references.filter((r) => r.sample).length;
      if (posesWanted < 0) posesWanted = (compiled as { posesWanted?: number }).posesWanted ?? 0;
      if (cells && !compiled.references.some((r) => r.path === LAYOUT_REFERENCE_PATH)) {
        // No slot left for the guide (a route's reference cap): the page is drawn from its row sentence instead.
        cells = null;
        guideOn = classicGuide;
        compiled = compileWith(missing.size ? withoutAssets(sourceDoc(), missing) : sourceDoc());
      }
      if (guideOn && !guide && compiled.references.some((r) => r.path === LAYOUT_REFERENCE_PATH)) {
        const pg = drawnId ? findPage(docAtCompile, drawnId) : undefined;
        guide = !pg
          ? null
          : cells
            ? await tryRenderCellsGuide(cells, compiled.aspect, compiled.resolution, { projectId: this.ctx.projectId, pageId: pg.id })
          : framed
            ? await renderLayoutGuide(framed, compiled.aspect, compiled.resolution).catch((err: unknown) => {
                logger.warn('comic_layout_guide_failed', { projectId: this.ctx.projectId, pageId: pg.id, from: 'frames', message: String((err as Error)?.message || err) });
                return null;
              })
            : await tryRenderPageLayoutGuide(docAtCompile, pg, compiled.aspect, compiled.resolution, undefined, { projectId: this.ctx.projectId });
        if (!guide) {
          guideOn = false;
          cells = null;
          compiled = compileWith(missing.size ? withoutAssets(sourceDoc(), missing) : sourceDoc());
        }
      }
      if (!lazyChecked) {
        // safety.md §3.2: an uploaded photo nobody has checked yet (screen unavailable at upload, a
        // legacy import, an Undo re-add) is checked before its first use as a reference; a blocked
        // one is dropped and the job recompiled without it.
        lazyChecked = true;
        const refused = await this.lazyRefCheck(docAtCompile, compiled.references.map((r) => r.path));
        if (refused.length) {
          refused.forEach((path) => missing.add(path));
          continue;
        }
      }
      // One location lookup for this pass's stored references; one that can't be verified stops here, before any reservation.
      await this.ctx.assets.locate?.(compiled.references.map((r) => r.path)).catch((err: unknown) => {
        throw isTransientArtRead(err) ? referencesUnavailable(job.target.kind, err) : err;
      });
      const references: ImageReference[] = [];
      const attached: string[] = [];
      let dropped = false;
      for (const ref of compiled.references) {
        if (ref.path === PANEL_EDIT_REFERENCE_PATH) {
          const page = job.target.kind === 'page' ? findPage(docAtCompile, job.target.id) : undefined;
          if (!job.panelCrop || !page?.render.asset?.path) throw badRequest('The panel image is no longer available.');
          const current = await this.loadPageArt(page.render, page.render.asset.path, { beforeSpend: true }).catch((err: unknown) => {
            throw isTransientArtRead(err) ? referencesUnavailable(job.target.kind, err) : err;
          });
          const dataUrl = await cropPanelContext(current, job.panelCrop);
          references.push({ label: ref.label, dataUrl });
          attached.push(`${PANEL_EDIT_REFERENCE_PATH}:${page.render.asset.path}:${JSON.stringify(job.panelCrop)}`);
          continue;
        }
        if (ref.path === LAYOUT_REFERENCE_PATH) {
          if (!guide) continue; // never reached: the guide is rendered (or dropped) before this loop
          references.push({ label: ref.label, dataUrl: guide.dataUrl });
          attached.push(cells ? `__layout__:cells:${hashString(JSON.stringify(cells))}` : `__layout__:${hashString(JSON.stringify(guide.rects))}`);
          continue;
        }
        // Ship 2 (pro plan §4.4): references the runner makes — the panel's crop, the current page, the reference board.
        if (GENERATED_REFERENCES.has(ref.path)) {
          const made = await this.generatedReference(job, ref.path, docAtCompile);
          if (made) {
            references.push({ label: ref.label, dataUrl: made.dataUrl });
            attached.push(`${ref.path}:${made.key}`);
            continue;
          }
          if (ref.path === BOARD_REFERENCE_PATH && !boardOff) {
            boardOff = true;
            dropped = true;
            break;
          }
          throw new StudioError('NOT_FOUND', `Couldn't prepare ${job.label.toLowerCase()} to draw — nothing was charged. Try again in a moment.`, { status: 404 });
        }
        if (ref.path.startsWith(POSE_REFERENCE_PREFIX)) {
          // VIS-4: the person's pose figure, drawn black on white at their panel's place (the page, or the crop).
          // The doc the prompt was compiled from (a page drawn from its rows reads its row boxes, as its Who lines do).
          const made = await this.poseGuideImage(job, ref.path, sourceDoc(), compiled.aspect, cells).catch((err: unknown) => {
            logger.warn('comic_pose_guide_failed', { projectId: this.ctx.projectId, message: String((err as Error)?.message || err) });
            return null;
          });
          if (made) {
            references.push({ label: ref.label, dataUrl: made.dataUrl });
            attached.push(`${ref.path}:${made.key}`);
            continue;
          }
          posesOff = true;
          dropped = true;
          break;
        }
        if (ref.path === SPOTS_REFERENCE_PATH) {
          if (!job.pins?.spots.length || !this.ctx.assets.outlineSpots) continue;
          // Pinned spots are in page coordinates, numbered on the whole page like `__region__`: Image 1 for an edit, the
          // `__page__` reference for a panel fix (listed after it).
          const pageAt = job.kind === 'panel' ? attached.findIndex((a) => a.startsWith(`${PAGE_REFERENCE_PATH}:`)) : 0;
          const current = pageAt >= 0 ? references[pageAt]?.dataUrl : undefined;
          if (!current) throw new StudioError('NOT_FOUND', "Couldn't load the page to mark the spots.", { status: 404 });
          references.push({ label: ref.label, dataUrl: await this.ctx.assets.outlineSpots(current, job.pins.spots) });
          attached.push(`${SPOTS_REFERENCE_PATH}:${hashString(JSON.stringify(job.pins.spots))}`);
          continue;
        }
        if (ref.path === '__region__') {
          if (!job.region) continue;
          if (!regionDataUrl) {
            // The region is in page coordinates: it is outlined on the whole page — Image 1 for an edit, the `__page__`
            // reference for a panel fix (whose Image 1 is the panel's crop). B5/B8: list `__region__` after `__page__`.
            const pageAt = job.kind === 'panel' ? attached.findIndex((a) => a.startsWith(`${PAGE_REFERENCE_PATH}:`)) : 0;
            const current = pageAt >= 0 ? references[pageAt]?.dataUrl : undefined;
            if (!current) throw new StudioError('NOT_FOUND', "Couldn't load the page to mark the area.", { status: 404 });
            regionDataUrl = job.regionShape
              ? await this.ctx.assets.outlineRegion(current, job.region, job.regionShape)
              : await this.ctx.assets.outlineRegion(current, job.region);
          }
          references.push({ label: ref.label, dataUrl: regionDataUrl });
          attached.push(`__region__:${job.region.x},${job.region.y},${job.region.w},${job.region.h}`);
          continue;
        }
        try {
          references.push({ label: ref.label, dataUrl: await this.ctx.assets.loadDataUrl(ref.path), ...(ref.sample ? { sample: true as const } : {}) });
          attached.push(ref.path);
        } catch (err) {
          // A lookup or download hiccup is never a missing reference: the job stops, nothing spent, rather than draw
          // off-model. Only an image that is gone (NOT_FOUND) or unreadable for good is dropped below.
          if (isTransientArtRead(err)) throw referencesUnavailable(job.target.kind, err);
          // Handmade Books: a paper-free sibling that is gone is dropped alone (withoutAssets): the recompile starts from
          // the page itself, as the edit's base or the reference, and keeps every other image.
          if (job.kind === 'edit' && references.length === 0 && !siblings.has(ref.path)) {
            throw new StudioError('NOT_FOUND', "Couldn't load the current page image to edit. Try redrawing the page.", { status: 404, cause: err });
          }
          logger.warn('comic_reference_missing', { projectId: this.ctx.projectId, path: ref.path, label: ref.label, message: (err as Error)?.message });
          if (ref.sample && !missing.has(ref.path)) samplesLost += 1;
          missing.add(ref.path);
          dropped = true;
        }
      }
      if (!dropped) result = { compiled, references, attached };
    }
    // Still missing after recompiles: give up on references rather than mislabel them (the guide too) — except for a
    // job whose Image 1 IS the thing to change (a panel fix's crop, an edit's page): sent with no images it would pay
    // for a drawing of nothing. It stops here, before any reservation.
    if (!result) {
      if (job.kind === 'panel' || job.kind === 'edit') {
        throw new StudioError('NOT_FOUND', `Couldn't prepare ${job.label.toLowerCase()} to draw — nothing was charged. Try again in a moment.`, { status: 404 });
      }
      guideOn = false;
      cells = null;
      // VIS-4: no POSE GUIDE either (a figure is no stored asset; the pose words still go).
      posesOff = true;
      result = { compiled: compileWith(withoutAssets(rowsDoc, new Set(collectAssetPaths(docAtCompile)))), references: [], attached: [] };
    }
    const { compiled, references, attached } = result;
    let samplesNote: string | undefined;
    if (samplesWanted > 0) {
      const sent = compiled.references.filter((r) => r.sample).length;
      // Every drawing failed to load: stop before anything is reserved, rather than draw in another hand.
      if (!sent || !references.some((r) => r.sample)) throw drawingsUnloaded(job.label);
      // Said once the picture is saved (drawPrepared, adopt): a draw that then fails never claims it was drawn.
      if (samplesLost > 0) samplesNote = drawingsLostLine(job.label, samplesLost, sent);
    }
    const jobHash = jobHashOf({ specId: compiled.spec.id, resolution: compiled.resolution, aspect: compiled.aspect, prompt: compiled.prompt, referencePaths: attached });
    // VIS-4: what went of the pose guides (counts only in the log); a take that carried the person's picks names on its
    // card whose pose picture was left out (VersionChange.posesDropped, apart from the pins' doodles).
    const posesSent = references.filter((r) => /^POSE GUIDE\b/.test(r.label)).length;
    if (posesSent) this.posedJobs.add(job);
    if (posesWanted > 0) logger.info('comic_pose_guides', { projectId: this.ctx.projectId, kind: job.kind, wanted: posesWanted, sent: posesSent });
    const meta = this.versionMeta(job, compiled, docAtCompile, attached, jobHash);
    const posedPage = job.target.kind === 'page' ? findPage(docAtCompile, job.target.id) : undefined;
    const posedPanel = posedPage && job.panelId ? posedPage.panels.find((x) => x.id === job.panelId) : undefined;
    if (posesWanted > 0 && meta.change && posedPage && posedPanel) {
      const sent = posesSentOf(posedPage, attached);
      const dropped = [...new Set(posesWantedOf(docAtCompile, posedPage, [posedPanel]).filter((w) => !sent.has(`${w.panel.id}:${w.castId}`)).map((w) => w.castId))];
      meta.change = { ...meta.change, posesSent, ...(dropped.length ? { posesDropped: dropped } : {}) };
    } else if (!drawGuidesOn(this.ctx.caps) && meta.change && posedPage && posedPanel) {
      // Guide pictures off (the kill switch, or the account lost them): a person shown by their own pose drawing alone
      // has no pose words, so this take carried nothing of their pose. The card names them (a figure's words always go).
      const held = [...new Set(posesWantedOf(docAtCompile, posedPage, [posedPanel]).filter((w) => !w.figure).map((w) => w.castId))];
      if (held.length) meta.change = { ...meta.change, posesHeld: held };
    }
    return {
      compiled,
      references,
      docAtCompile,
      jobHash,
      meta,
      ...(samplesNote ? { samplesNote } : {}),
      ...(cells && guide ? { cells } : {})
    };
  }

  /**
   * A page's drawing to work from: Handmade Books, its paper-free sibling (VersionMeta.paperless); the page itself when
   * it has none, or when the sibling can't be loaded (gone, or still in the safety vault after an appeal). Throws only
   * when the page itself can't be loaded — or, `beforeSpend`, when the sibling's read only hiccuped: nothing is reserved
   * yet, so the job stops (try again) rather than work from the papered page and double its lines. After a paid draw
   * (finishImage) the page itself stays the better base.
   */
  private async loadPageArt(render: RenderState | undefined, path: string, opts: { beforeSpend?: boolean } = {}): Promise<string> {
    const sibling = paperlessOf(render, path);
    if (sibling) {
      try {
        return await this.ctx.assets.loadDataUrl(sibling);
      } catch (err) {
        if (opts.beforeSpend && isTransientArtRead(err)) throw err;
        logger.warn('comic_handmade_paperless_missing', { projectId: this.ctx.projectId, message: (err as Error)?.message });
      }
    }
    return this.ctx.assets.loadDataUrl(path);
  }

  /**
   * VIS-4: the POSE GUIDE for `__pose__:<panelId>:<castId>`: the person's figure at their panel's place on a canvas the
   * shape of the job's picture — the panel's box on the page (the cells on a cells page) for a page job, the panel on
   * its crop for a panel redraw. Null when the figure or the panel is gone (the job recompiles without pose guides).
   */
  private async poseGuideImage(job: ImageJob, path: string, doc: ComicDoc, aspect: AspectRatio, cells: readonly Cell[] | null): Promise<{ dataUrl: string; key: string } | null> {
    const [panelId, castId] = path.slice(POSE_REFERENCE_PREFIX.length).split(':');
    const drawnId = drawnPageId(job);
    const page = drawnId ? findPage(doc, drawnId) : undefined;
    const at = page ? page.panels.findIndex((p) => p.id === panelId) : -1;
    const guide = at >= 0 ? page!.panels[at].direction?.cast?.[castId]?.poseGuide : undefined;
    if (!page || !guide?.j) return null;
    let box: Box | undefined;
    if (job.kind === 'panel' || job.panelCrop) {
      if (!job.panelBox || !job.panelCrop) return null;
      box = boxOnCrop(job.panelBox, job.panelCrop);
    } else {
      box = cells && cells.length === page.panels.length ? cells[at]?.box : pageLayoutBoxes(doc, page)[at];
    }
    if (!box) return null;
    const dataUrl = await renderPoseGuide(guide, aspect, box);
    return dataUrl ? { dataUrl, key: hashString(JSON.stringify([guide.j, guide.facing, box, aspect])) } : null;
  }

  /**
   * A reference prepare() makes for a compiled placeholder (never stored; null = can't be made): `__page__` the page's
   * current drawing, `__panel__` its crop for the job's panel (raster.cropForPanel; the cut + PANEL_CROP_CONTEXT),
   * `__board__` the software reference board (contactSheet.boardImage). `key` identifies it in the job hash.
   */
  private async generatedReference(job: ImageJob, path: string, doc: ComicDoc): Promise<{ dataUrl: string; key: string } | null> {
    const page = job.target.kind === 'page' ? findPage(doc, job.target.id) : undefined;
    if (!page) return null;
    try {
      if (path === BOARD_REFERENCE_PATH) {
        const board = await boardImage(this.ctx, { doc, page, signal: this.signal });
        return board ? { dataUrl: board, key: hashString(board) } : null;
      }
      const asset = page.render.asset;
      if (!asset?.path || !canServeToOwner(asset)) return null;
      // Handmade Books: the drawing without the paper (edits and panel fixes never see the notebook lines).
      const pageUrl = await this.loadPageArt(page.render, asset.path, { beforeSpend: true });
      if (path === PAGE_REFERENCE_PATH) return { dataUrl: pageUrl, key: asset.path };
      // fix_panel: the verified rectangle the job started from (panelEditBounds); else the panel's cut.
      const box = job.panelBox ?? (job.panelId ? cutFor(page, job.panelId)?.box : undefined);
      if (!box) return null;
      const crop = await cropForPanel({ dataUrl: pageUrl, box, context: PANEL_CROP_CONTEXT });
      return crop ? { dataUrl: crop, key: `${asset.path}#${job.panelId}@${box.x},${box.y},${box.w},${box.h}` } : null;
    } catch (err) {
      logger.warn('comic_generated_reference_failed', { projectId: this.ctx.projectId, target: renderTargetKey(job.target), ref: path, message: (err as Error)?.message });
      return null;
    }
  }

  /** The full VersionMeta for this draw (contract §12.3: specHash for every target kind, aspect, lineage). */
  private versionMeta(job: ImageJob, compiled: CompiledImageJob, docAtCompile: ComicDoc, attached: string[], jobHash: string): VersionMeta {
    const base = getRender(docAtCompile, job.target);
    // Edits (and panel fixes) keep the BASE version's spec hash (the script didn't change); renders take today's.
    const derived = job.kind === 'edit' || job.kind === 'panel';
    const specHash = derived ? base?.specHash : specHashFor(docAtCompile, job.target);
    // Continuity by PATH, never by label (a cast member or place named "Previous Page" can't spoof it).
    const page = job.kind === 'page' && job.target.kind === 'page' ? findPage(docAtCompile, job.target.id) : undefined;
    const previousPage = page ? previousPageFor(docAtCompile, page, { chains: this.p5.runChains }) : undefined;
    const previousPath = previousPage?.render.asset?.path;
    // A handmade book's previous page is attached without its paper (VersionMeta.paperless): still that page.
    const previousArt = previousPage?.render.paperless;
    const continuityPath = previousPath && (attached.includes(previousPath) || (!!previousArt && attached.includes(previousArt))) ? previousPath : undefined;
    // The compiler's own list of USER refs, filtered to what was really attached. An empty list is recorded
    // too: "drawn without photos" lets sheetRefsChanged offer a redraw once photos are added.
    const attachedSet = new Set(attached);
    const reported = Array.isArray(compiled.refPaths) ? compiled.refPaths.filter((p) => attachedSet.has(p)) : undefined;
    const userRefs = userRefPaths(docAtCompile);
    const refPaths = reported ?? attached.filter((p) => userRefs.has(p));
    // Ship 2 (pro plan §5.2, I3): what this drawing was made from (parts: per-panel fingerprints), which anchors it
    // really attached, and the job's own extra meta (a panel fix copies its parent's cuts). Never hashed.
    const drawnId = drawnPageId(job);
    const pageNow = drawnId ? findPage(docAtCompile, drawnId) : undefined;
    let parts = pageNow && (job.kind === 'page' || derived) ? partsOf(docAtCompile, pageNow) : undefined;
    // An edit draws on its base drawing: what the page's hash reads beyond its panels (style, layout, in-art lines, the
    // cast's sheets) is still the base's, so a later one-panel redraw never reads it as drawn (VIS-1 direct/redrawMeta).
    if (parts && derived) {
      const { page: _page, sheets: _sheets, ...own } = parts;
      const was = base?.parts;
      parts = { ...own, ...(was?.page ? { page: was.page } : {}), ...(was?.sheets ? { sheets: was.sheets } : {}) };
    }
    const anchorKeys = page ? this.anchorKeysOf(docAtCompile, page, compiled, attachedSet, previousPage) : undefined;
    const extra = job.extraMeta ? job.extraMeta(docAtCompile) : {};
    // VIS-3: a fix of pinned spots says so on its version (the Change card reads it), with its doodles sent and dropped.
    const pinChange = job.pins ? pinChangeOf(job.pins, compiled, extra.change, job.panelId ? [job.panelId] : spottedPanels(docAtCompile, job)) : undefined;
    const meta: VersionMeta = {
      ...(specHash ? { specHash } : {}),
      resolution: compiled.resolution,
      aspect: compiled.aspect,
      jobHash,
      ...(job.note ? { note: job.note.slice(0, 300) } : {}),
      ...(derived && base?.asset?.path ? { parentPath: base.asset.path } : {}),
      ...(continuityPath ? { continuityPath } : {}),
      ...(reported || refPaths.length ? { refPaths } : {}),
      ...(parts ? { parts } : {}),
      ...(anchorKeys ? { anchorKeys } : {}),
      ...extra,
      ...(pinChange ? { change: pinChange } : {})
    };
    // VIS-4: each posed person's stance is recorded as this drawing had it: with their POSE GUIDE, or from their words
    // alone (guide pictures off, or no slot left), so moving the figure without new words is no change for a drawing
    // that never saw it (shared/comic/parts.ts stancesAsDrawn). Only the panels this job drew from today's plan: the
    // whole page for a page or a whole-page edit, the one panel for a directed redraw; none for a region edit (pinned
    // spots, a marked area), which pastes back only its region.
    const drew = !pageNow
      ? []
      : job.kind === 'page' || (job.kind === 'edit' && !job.panelCrop && !job.regionOnly)
        ? pageNow.panels.map((x) => x.id)
        : job.kind === 'panel' && job.panelId && meta.change?.kind === 'direct'
          ? [job.panelId]
          : [];
    if (meta.parts && pageNow && drew.length) meta.parts = stancesAsDrawn(meta.parts, pageNow, drew, posesSentOf(pageNow, attached));
    return meta;
  }

  /**
   * VersionMeta.anchorKeys (B4 FIX note 2d): the plan's anchors (planAnchors with the run's kinds, guide and previous page,
   * the lock passed explicitly) that this job really attached — a reference that could not be loaded is not counted.
   */
  private anchorKeysOf(doc: ComicDoc, page: Page, compiled: CompiledImageJob, attached: ReadonlySet<string>, previousPage: Page | undefined): string[] | undefined {
    try {
      const guide = [...attached].some((a) => a.startsWith('__layout__:'));
      const plan = planAnchors(doc, page, compiled.spec, this.pinned.lock ?? null, {
        kinds: anchorKindsFromFlag(process.env[ANCHORS_ENV]),
        layoutGuide: guide,
        previousPage: previousPage ?? null
      });
      const keys = plan.attached.filter((a) => (a.source === 'guide' ? guide : !!a.path && attached.has(a.path))).map((a) => a.key);
      if (compiled.earlierPage && attached.has(compiled.earlierPage.path)) keys.unshift('prev:' + compiled.earlierPage.id);
      return [...new Set(keys)].slice(0, CONSISTENCY_LIMITS.anchorKeys);
    } catch (err) {
      logger.warn('comic_anchor_keys_failed', { projectId: this.ctx.projectId, pageId: page.id, message: (err as Error)?.message });
      return undefined;
    }
  }

  /** Lazy safety check of unchecked uploads among `paths` (≤ MAX_LAZY_REF_CHECKS, shared per session). Returns the blocked paths. */
  private async lazyRefCheck(doc: ComicDoc, paths: string[]): Promise<string[]> {
    const pending = uncheckedRefs(doc, paths).slice(0, MAX_LAZY_REF_CHECKS);
    if (!pending.length) return [];
    let checks = refChecks.get(this.session);
    if (!checks) {
      checks = new Map();
      refChecks.set(this.session, checks);
    }
    const map = checks;
    const refused: string[] = [];
    await Promise.all(
      pending.map(async (ref) => {
        let check = map.get(ref.path);
        if (!check) {
          check = this.checkRef(ref.path).finally(() => map.delete(ref.path));
          map.set(ref.path, check);
        }
        if ((await check) === 'block') refused.push(ref.path);
      })
    );
    if (refused.length && !this.notices.some((n) => n.type === 'notice' && /reference photo/.test(n.text))) {
      this.notices.push(
        noticeCard('warn', `${refused.length === 1 ? "One of your reference photos didn't" : `${refused.length} of your reference photos didn't`} pass the content check, so ${refused.length === 1 ? 'it was' : 'they were'} left out of this drawing.`)
      );
    }
    return refused;
  }

  /** One platform-paid check of an uploaded photo; the verdict is stored on the ref so it is checked once. */
  private async checkRef(path: string): Promise<'allow' | 'block' | 'unavailable'> {
    try {
      const dataUrl = await this.ctx.assets.previewDataUrl(path, 768);
      const comma = dataUrl.indexOf(',');
      if (!dataUrl.startsWith('data:') || comma < 0) return 'unavailable';
      const res = await screenUploadPreview(this.ctx, Buffer.from(dataUrl.slice(comma + 1), 'base64'), 'upload');
      if (res.verdict && findAsset(this.session.doc, path)) {
        commitAs(this.ctx, [{ op: 'asset_meta', path, patch: { safety: res.verdict } }], 'job');
      }
      if (res.decision === 'block') logger.info('comic_ref_lazy_check_blocked', { projectId: this.ctx.projectId });
      return res.decision;
    } catch (err) {
      // Fail open for the owner's private draw (decisions-final #10): the image model's own filter and
      // the render check still apply; publishing re-checks everything.
      logger.warn('comic_ref_lazy_check_failed', { projectId: this.ctx.projectId, message: (err as Error)?.message });
      return 'unavailable';
    }
  }

  private async saveImage(dataUrl: string, model: string, lossless?: boolean, opts: { variants?: false } = {}): Promise<AssetRef> {
    const args = { userId: this.ctx.userId, projectId: this.ctx.projectId, dataUrl, model, ...(lossless ? { lossless } : {}), ...(opts.variants === false ? { variants: false as const } : {}) };
    try {
      return await this.ctx.assets.saveGenerated(args);
    } catch (err) {
      logger.warn('comic_image_save_retry', { projectId: this.ctx.projectId, message: (err as Error)?.message });
      await sleep(JOB_TIMINGS.saveRetryMs);
      return this.ctx.assets.saveGenerated(args);
    }
  }

  /**
   * models.md §3.4 item 9: one image ATTEMPT, recorded — a SpendEntry with what was requested (res, route, refs),
   * how it ended (outcome) and the list price at the time (listUsd, same unit as usd) that also feeds the running
   * totals (byModel / byTarget / failed, kept by the spend op), plus a fire-and-forget comic_image_calls row.
   * Recording never blocks or fails the job. Returns the charged USD.
   */
  private recordAttempt(
    job: ImageJob,
    prepared: { compiled: CompiledImageJob; references: ImageReference[] },
    picked: { route: ImageRoute; model: string; byok: boolean },
    a: {
      ok: boolean;
      /** Provider cost to bill for this attempt (reported, or the registry price when estimated). */
      providerUsd: number;
      /** What the provider reported (null = nothing reported). */
      reported: number | null;
      estimated: boolean;
      byok: boolean;
      result?: ImageResult;
      error?: StudioError;
      raw?: unknown;
      latencyMs: number;
      suffix: string;
    }
  ): number {
    const { compiled } = prepared;
    // A breaker refusal that cost nothing never reached a provider: not an attempt, only a 'blocked' call row (below).
    // One that carries money an earlier attempt on that route already spent (e.g. a charged text-only answer
    // before the refused retry) is a failed, billed attempt: the ledger settles it, so the comic records it too.
    const refused = !a.ok && isRoutePausedError(a.raw);
    const paused = refused && !(a.providerUsd > 0);
    const usd = chargedUsd(a.providerUsd, a.byok);
    const info = a.ok ? undefined : imageFailureInfo(a.raw);
    const route: ImageRoute = a.result?.route ?? info?.route ?? picked.route;
    const refs = prepared.references.length;
    if (!paused) {
      this.spentUsd = round4(this.spentUsd + usd);
      // Move this amount out of the pending reservation in the same tick it is committed.
      const settled = Math.min(usd, this.reservedLeft);
      if (settled > 0) {
        this.reservedLeft = round4(this.reservedLeft - settled);
        addPending(this.session, -settled);
      }
      const list = this.listUnitUsd(compiled, job.kind, refs);
      this.commit([
        {
          op: 'spend',
          entry: {
            id: newId('sp'),
            at: Date.now(),
            kind: job.spend,
            label: `${job.label}${a.suffix}`,
            usd,
            model: compiled.spec.id,
            byok: a.byok,
            estimated: a.estimated,
            target: renderTargetKey(job.target),
            res: compiled.resolution,
            route,
            outcome: a.ok ? 'ok' : 'failed',
            ...(list !== null ? { listUsd: chargedUsd(list, a.byok) } : {}),
            refs
          }
        }
      ]);
    }
    const status = a.ok ? 200 : info?.status;
    recordImageCall({
      userId: this.ctx.userId,
      projectId: this.ctx.projectId,
      modelId: compiled.spec.id,
      providerModel: a.result?.model || picked.model,
      route,
      ...((a.result?.providerName || info?.providerName) ? { providerName: a.result?.providerName || info?.providerName } : {}),
      kind: job.kind,
      res: compiled.resolution,
      aspect: compiled.aspect,
      refs,
      outcome: paused ? 'blocked' : a.ok ? 'ok' : 'failed',
      ...(typeof status === 'number' && Number.isFinite(status) && status > 0 ? { httpStatus: status } : {}),
      ...(a.ok ? {} : { errorCode: refused ? 'ROUTE_PAUSED' : a.error?.code || 'PROVIDER_ERROR' }),
      providerCostUsd: a.reported,
      billedUsd: paused ? 0 : usd,
      byok: a.byok,
      latencyMs: Math.max(0, Math.round(a.latencyMs)),
      ...(a.result?.modelVersion ? { modelVersion: a.result.modelVersion } : {})
    });
    return paused ? 0 : usd;
  }

  /**
   * The provider price of the picture itself (the PriceBook's unit price with no references, else the registry list):
   * the most an endpoint may charge for its output (imageClient.ts planImagesApi). References are billed as input on top,
   * so counting their allowance here would let a dearer endpoint in.
   */
  private unitQuoteUsd(compiled: CompiledImageJob, kind: ImageJobKind): number | null {
    try {
      const usd = this.prices?.unit(compiled.spec.id, compiled.resolution, kind, 0).usd;
      if (typeof usd === 'number' && Number.isFinite(usd) && usd > 0) return usd;
    } catch {
      /* the registry below */
    }
    const list = compiled.spec.priceUsd[compiled.resolution];
    return typeof list === 'number' && Number.isFinite(list) && list > 0 ? round4(list + thinkingUsd(compiled.spec)) : null;
  }

  /** What a call that reports no cost is taken to cost: the registry price with the references it sent, the figure the ledger settles. */
  private unreportedUsd(prepared: { compiled: CompiledImageJob; references: ImageReference[] }): number {
    const { spec, resolution } = prepared.compiled;
    return round4(imagePriceUsd(spec, resolution) + referencesUsd(spec, prepared.references.length));
  }

  /** The provider's list price for one image of this job right now (live list when the PriceBook has it, else the registry). */
  private listUnitUsd(compiled: CompiledImageJob, kind: ImageJobKind, refs: number): number | null {
    try {
      const book = this.prices as (PriceBook & { quote?: (m: string, r: CompiledImageJob['resolution'], k: ImageJobKind, n?: number) => { list: { usd: number | null }; refsUsd: number; refsUnpriced: boolean } }) | undefined;
      const q = book?.quote?.(compiled.spec.id, compiled.resolution, kind, refs);
      if (q && typeof q.list.usd === 'number' && Number.isFinite(q.list.usd)) return round4(q.list.usd + (q.refsUnpriced ? 0 : q.refsUsd || 0)); // our allowance is not a list price
    } catch {
      /* the registry below */
    }
    const usd = compiled.spec.priceUsd[compiled.resolution];
    return typeof usd === 'number' && Number.isFinite(usd) ? round4(usd + (compiled.spec.perRefUsd ?? 0) * refs) : null;
  }
}

/** The page's frame boxes in reading order when EVERY panel has one (the guide "Redraw with my layout" draws), else null. */
const framedBoxes = (page: Page | undefined): Box[] | null =>
  page && page.panels.length && page.panels.every((p) => !!p.frame?.box) ? page.panels.map((p) => p.frame!.box) : null;

/** The AssetRef with this path anywhere in the doc (current, history, refs…). */
const findAsset = (doc: ComicDoc, path: string): AssetRef | undefined => {
  let found: AssetRef | undefined;
  mapAssetRefs(doc, (a) => {
    if (!found && a?.path === path) found = a;
    return a;
  });
  return found;
};

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * reliability.md §2: did this target fail on the MODEL's serving path (a 429, a 5xx, a timeout, a breaker refusal)
 * rather than on our request, the content or a key? Those end the run with the outage card.
 */
const isUpstreamResult = (r: JobResult): boolean => {
  if (r.ok || r.skipped || r.raw === undefined) return false;
  if (isRoutePausedError(r.raw)) return true;
  return UPSTREAM_FAILURE_CODES.has(String(r.code)) && !isOwnSideFailure(r.raw) && !isKeyScopedFailure(r.raw);
};

/** models.md §3.6 H: the model itself can't be drawn here (no longer served, no endpoint within the quote), else undefined. */
const unavailableReasonOf = (r: JobResult): string | undefined => {
  if (r.ok || r.skipped || r.raw === undefined || isUpstreamResult(r)) return undefined;
  return modelUnavailableReason(r.raw);
};

/** A page of the book. (A look drawn as page 1 has the page's kind, but its target is the look.) */
const isPageJob = (j: ImageJob): boolean => j.kind === 'page' && j.target.kind === 'page';
const isLookJob = (j: ImageJob): boolean => j.target.kind === 'style_option';

/** What these jobs drew, in a sentence: "pages 1–6", "the picture of Maya". `allPages`: they are the whole book's pages. */
const describeJobs = (jobs: ImageJob[], allPages = 0): string => {
  const of = (...kinds: ImageJobKind[]) => jobs.filter((j) => kinds.includes(j.kind) && !isLookJob(j));
  const pages = jobs.filter(isPageJob);
  const looks = jobs.filter(isLookJob);
  const pageNs = pages.map((j) => Number(/(\d+)$/.exec(j.label)?.[1])).filter((n) => Number.isFinite(n)).map((n) => ({ n }));
  const pictures = (list: ImageJob[], one: (name: string) => string, many: string): string =>
    !list.length ? '' : list.length === 1 && jobs.length === 1 ? one(list[0].label.replace(/^[A-Za-z]+:\s*/, '').trim()) : plural(list.length, many);
  const edits = of('edit');
  const panels = of('panel');
  const parts = [
    allPages ? `all ${allPages} pages` : pages.length === 1 ? pages[0].label.toLowerCase() : pages.length ? (pageNs.length === pages.length ? pagesPhrase(pageNs) : plural(pages.length, 'page')) : '',
    edits.length === 1 ? edits[0].label.toLowerCase().replace(/^edit /, '') : edits.length ? plural(edits.length, 'edit') : '',
    panels.length === 1 ? panels[0].label.toLowerCase() : panels.length ? plural(panels.length, 'panel') : '',
    pictures(of('sheet'), (name) => (name ? `the picture of ${name}` : 'the character picture'), 'character picture'),
    pictures(of('place'), (name) => (name ? `the picture of ${name}` : 'the place picture'), 'place picture'),
    looks.length ? plural(looks.length, 'look') : '',
    of('cover').length ? 'the cover' : ''
  ].filter(Boolean);
  if (parts.length <= 1) return parts[0] || 'nothing';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
};
/** One thing reads "is" and "it"; several (and one page with its cover) read "are" and "them". */
const isOneThing = (jobs: readonly ImageJob[]): boolean => jobs.length === 1;

/**
 * A fresh layout over the page's stored balloons (lettering.md §6.6 / §9): pinned and LOCKED
 * balloons never move; a re-laid balloon keeps what the user decided about it — its stacking
 * order (z) and its link to the previous line (linkTo, when that line is still on the page).
 */
export const mergeBalloons = (page: Page, fresh: Balloon[], overlay: boolean): Balloon[] => {
  if (!overlay) return [];
  const lineIds = new Set(page.panels.flatMap((p) => p.lines.map((l) => l.id)));
  const kept = page.balloons.filter((b) => (b.pinned || b.locked) && lineIds.has(b.lineId));
  const keptIds = new Set(kept.map((b) => b.lineId));
  const before = new Map(page.balloons.map((b) => [b.lineId, b]));
  const seen = new Set<string>();
  const out: Balloon[] = [...kept];
  for (const b of fresh) {
    if (!lineIds.has(b.lineId) || keptIds.has(b.lineId) || seen.has(b.lineId)) continue;
    seen.add(b.lineId);
    const prev = before.get(b.lineId);
    const z = typeof prev?.z === 'number' && Number.isFinite(prev.z) ? prev.z : undefined;
    const linkTo = prev?.linkTo && prev.linkTo !== b.lineId && lineIds.has(prev.linkTo) ? prev.linkTo : undefined;
    const { z: _z, linkTo: _l, locked: _k, ...rest } = b;
    out.push({ ...rest, ...(z !== undefined ? { z } : {}), ...(linkTo ? { linkTo } : {}) });
  }
  return out;
};

/** What letterPage found: the safety verdict folded into QC (when the vision pass returned one). */
export interface LetterResult {
  safety?: SafetyVerdict;
  /** A (billed) vision call ran. */
  visionRan: boolean;
  /** It ran and could not read the drawing. */
  unread?: boolean;
  /** Why the vision call didn't run or failed (not on cancel): the paid re-check says so honestly. */
  visionError?: StudioError;
}

/** What a page check cost, in the ledger and in the observed calls (a page's own check, or a look's picture of it). */
const recordCheckSpend = (ctx: StudioContext, tracker: ReturnType<typeof newTextSpendTracker>, check: { label: string; fallbackUsd: number; ok: boolean }): void => {
  if (tracker.calls && !tracker.usd && tracker.estimated) tracker.usd = chargedUsd(check.fallbackUsd, tracker.byok);
  recordTextSpend(ctx, tracker, 'qc', check.label);
  if (!tracker.calls) return;
  // M1-CATALOG's observed QC median reads these rows (kind 'qc', the vision model, no resolution).
  const route = resolveTextRoute('vision', ctx.keys)?.route;
  recordImageCall({
    userId: ctx.userId,
    projectId: ctx.projectId,
    modelId: tracker.model || 'vision',
    ...(route ? { route } : {}),
    kind: 'qc',
    res: null,
    outcome: check.ok ? 'ok' : 'failed',
    // The provider's own figure only when it reported one (the tracker holds the charged amount).
    providerCostUsd: tracker.estimated ? null : round4(tracker.usd / (tracker.byok ? 1 : PLATFORM_MARKUP)),
    billedUsd: tracker.usd,
    byok: tracker.byok
  });
};

/**
 * Run the vision pass on a page image and commit its QC report + balloons. Never throws:
 * without vision (no key, billing denied, provider error, cancelled) balloons are laid out
 * from the panel blueprint. QC once: an asset that already carries a QC report (restored,
 * reused, derived fit) is never re-checked unless `forceVision` — its stored panel boxes
 * place the balloons for free.
 */
export async function letterPage(
  ctx: StudioContext,
  pageId: string,
  dataUrl: string | null,
  signal: AbortSignal,
  /** `check`: what the page check found wrong with the drawing (a run of several pages marks the page instead). */
  onNotice: (card: Card, check?: boolean) => void,
  /**
   * handmadeFit: the style meter's reading of a fresh drawing (Handmade Books; the paper finish made it). styleFit: the
   * free fit of a fresh drawing to the drawings that lead (STY-3, style/pageCheck.ts measurePageFit). panel: one panel
   * was redrawn (fix_panel) as the version at `path` — it is checked although it carries a report (its pending one,
   * shared pendingPanelCheck), the report is scoped to that panel (shared scopePanelCheck) and lands only while `path`
   * is still the page's drawing, the lettering is left exactly as it is and the frames are not detected again (only
   * that panel's pixels changed).
   */
  /** guided (VIS-3): the drawing was a fix of pinned spots (numbered circles, maybe doodles): a directed check that also
   *  looks for stray guide lines, circles or numbers left in the art (owner decision 15: its quote carried it). */
  /** posed (VIS-4): the drawing was made from a POSE GUIDE (a stick figure or the person's pose drawing): the same check
   *  also looks for the figure's lines left in the art (a few prompt words; it never switches to the longer check). */
  opts: { forceVision?: boolean; handmadeFit?: HandmadeFit; styleFit?: StyleFit; panel?: { n: number; parent?: QcReport; path: string; picks?: string[] }; undoLabel?: string; guided?: boolean; posed?: boolean } = {}
): Promise<LetterResult> {
  const doc = ctx.session.doc;
  const page = findPage(doc, pageId);
  if (!page) return { visionRan: false };
  const overlay = doc.format.lettering !== 'in_art';
  // A fixed panel's version carries its pending report (the parent's frames): never a reason to skip its own check.
  const stored = page.render.asset && !opts.panel ? page.render.qc : undefined;
  // Handmade Books: the check reads the child's own drawing beside the page; the meter's fit (fresh, else stored) joins it.
  const handmadeFit = opts.handmadeFit ?? stored?.handmade?.fit;
  // Your drawings lead (STY-3): the best drawing rides the check beside the page; the fit (fresh, else stored) joins it.
  const styleFit = handmadeFit ? undefined : (opts.styleFit ?? stored?.style?.fit);
  let qc: QcReport | undefined;
  let balloons: Balloon[] | undefined;
  let safety: SafetyVerdict | undefined;
  let visionRan = false;
  let unread = false;
  let visionError: StudioError | undefined;
  // A directed redraw (owner decision 15): the panel's redraw drew the person's picks.
  const directed = !!opts.panel?.picks?.length;
  // VIS-3: a pinned fix runs the longer check too (no framing: it carried no picks) and looks for guide marks left behind.
  const guided = opts.guided === true;
  let followed: FollowedItem[] | undefined;
  if (dataUrl && !signal.aborted && (!stored || opts.forceVision)) {
    const end = activity(ctx, `Checking page ${page.n}`, 'text');
    const tracker = newTextSpendTracker();
    // The cover (or the best drawing) went with the check (its fallback charge then says so).
    let coverRead = false;
    try {
      // Ship 2 (B3): the software reference board rides the same check call ({ board } once contactSheet.ts builds it).
      // Only `board` is taken, and before the fixed keys: a helper can never swap the billed LLM, the image or the signal.
      const extras = await checkExtras(ctx, doc, page, signal);
      // P5-QC (COMIC_QC_V2): acting, gaze, sides, inscriptions; an edit with collapsed heads keeps its parent's marks. A
      // directed redraw runs it whatever the flag says, with the panels' framing too (owner decision 15: its quote
      // carried DIRECTED_CHECK_EXTRA_USD), so the Change card can say what was followed.
      const qcV2 =
        p5FlagOn('qcV2', ctx.caps?.admin === true) || directed || guided ? { qcV2: { previousMarks: lastTrustedMarks(page), ...(directed ? { framing: true } : {}) } } : {};
      // Handmade Books: the child's cover (the style board) rides the same call as THE ARTIST'S OWN DRAWING — by the rule
      // the quote used (handmadeCheckReadsCover), and only when the style meter's fit is there to merge its answer with.
      const handmadeCheck = handmadeFit && handmadeCheckReadsCover(doc) ? await handmadeCheckExtras(ctx, doc) : undefined;
      // The same for the drawings that lead: by the quote's rule (styleCheckReadsSample), only with a fit to merge with.
      const styleCheck = !handmadeCheck && styleFit && styleCheckOn(ctx, doc) ? await styleSampleForCheck(ctx, doc) : undefined;
      coverRead = !!handmadeCheck || !!styleCheck;
      const analysis = await analyzePageRender({
        ...extras,
        doc,
        page,
        dataUrl,
        llm: billedLlm(ctx, { stage: 'qc', operation: 'comic.text.vision', tracker }),
        signal,
        ...qcV2,
        ...(guided || opts.posed === true ? { guided: true } : {}),
        ...(handmadeCheck ? { handmade: handmadeCheck } : {}),
        ...(styleCheck ? { style: styleCheck } : {})
      });
      visionRan = true;
      // A directed redraw: what the redrawn panel followed, from the reading of that panel only (followed.ts).
      if (directed && analysis.read && opts.panel) {
        const n = opts.panel.n;
        const panel = page.panels.find((p) => p.n === n);
        const shot = analysis.read.framing.find((f) => f.panel === n)?.shot;
        if (panel) {
          followed = followedOf(doc, panel, opts.panel.picks ?? [], {
            ...(shot ? { shot } : {}),
            acting: analysis.read.acting.filter((a) => a.panel === n).map(({ panel: _p, ...a }) => a)
          });
        }
      }
      // Ship 2 (B3): readings → findings with fix offers and score caps ($0, pure; the stub keeps the report as it is).
      qc = findingsFor(ctx, analysis.qc, doc, page);
      if (handmadeFit) qc = { ...qc, handmade: { fit: handmadeFit, ...(analysis.handmade?.sameHand !== undefined ? { sameHand: analysis.handmade.sameHand } : {}), ...(analysis.handmade?.drift.length ? { drift: analysis.handmade.drift } : {}), ...(analysis.handmade?.cast.length ? { cast: analysis.handmade.cast } : {}) } };
      else if (styleFit) qc = withStyleFinding({ ...qc, style: qcStyleFrom(styleFit, analysis.style) }, doc);
      balloons = analysis.balloons;
      // The safety block rides the QC answer (verdictFromVision); absent ⇒ unchecked, never a pass.
      safety = analysis.safety;
      unread = checkReadNothing(qc);
      // The same drawing was checked before: what that check noted still holds, and the panels it measured place the balloons.
      if (unread && stored) qc = balloons = undefined;
      end(true);
    } catch (err) {
      end(false);
      const error = asStudioError(err);
      if (error.code !== 'CANCELLED') {
        visionError = error;
        logger.warn('comic_page_qc_failed', { projectId: ctx.projectId, pageId, code: error.code, message: error.message });
      }
    } finally {
      recordCheckSpend(ctx, tracker, {
        label: `Check page ${page.n}`,
        fallbackUsd: QC_USD_PER_PAGE + (coverRead ? HANDMADE_QC_EXTRA_USD : 0) + (directed ? DIRECTED_CHECK_EXTRA_USD : 0),
        ok: visionRan
      });
    }
  }
  // Re-read: lines may have been edited while the check ran.
  const current = findPage(ctx.session.doc, pageId);
  if (!current) return { ...(safety ? { safety } : {}), visionRan, ...(visionError ? { visionError } : {}) };
  // The drawing checked here is still the page's and has no report of its own yet (a fixed panel's version: still the
  // page's drawing; its pending report is replaced).
  const unreported = !!current.render.asset && (opts.panel ? current.render.asset.path === opts.panel.path : !current.render.qc);
  // Handmade Books: a fresh drawing whose check could not run still keeps its style meter reading (the bench shows it).
  if (!qc && opts.handmadeFit && dataUrl && unreported) {
    qc = { score: 0.5, issues: [`${UNREAD_CHECK} — balloons were placed from the layout; review them.`], checkedAt: Date.now(), handmade: { fit: opts.handmadeFit } };
  }
  // Your drawings lead: the same, with the free fit alone (the tile still says Same hand or Drifting).
  if (!qc && !opts.handmadeFit && opts.styleFit && dataUrl && unreported) {
    qc = withStyleFinding({ score: 0.5, issues: [`${UNREAD_CHECK} — balloons were placed from the layout; review them.`], checkedAt: Date.now(), style: { fit: opts.styleFit } }, ctx.session.doc);
  }
  // fix_panel: the fresh reading speaks for the redrawn panel only (no reading: the parent's report says so honestly),
  // and only on the version it read (the page moved on: nothing is written).
  if (opts.panel) qc = dataUrl && unreported ? scopePanelCheck(opts.panel.parent, qc, opts.panel.n) : undefined;
  // A shape mismatch is a QC fact too (the board and the timeline show it).
  const r = current.render;
  if (qc && r.asset && r.aspect && !aspectMatches(r.aspect, r.asset.w, r.asset.h)) {
    const note = `Came back ${aspectFromSize(r.asset.w || 0, r.asset.h || 0)} instead of ${r.aspect}.`;
    if (!qc.issues.includes(note)) qc = { ...qc, issues: [...qc.issues, note] };
  }
  // Free placement (no vision this time): the shared engine over the stored QC — measured panel
  // boxes, faces and speakers' heads — or the panel blueprint when the page was never checked.
  if (!balloons) balloons = overlay ? placeStoredBalloons(ctx.session.doc, current, qc ?? (current.render.asset ? current.render.qc : undefined)) : [];
  // A panel fix leaves the lettering exactly as it is (the frames did not move).
  const ops: DocOp[] = opts.panel ? [] : [{ op: 'balloons', pageId, balloons: mergeBalloons(current, balloons, overlay) }];
  // A directed take's check says what it followed (the Change card's line), on the take it read only.
  const change = qc && followed && opts.panel && current.render.change?.panelIds?.length ? { ...current.render.change, followed } : undefined;
  if (qc) ops.unshift({ op: 'render', target: { kind: 'page', id: pageId }, patch: { qc, ...(change ? { change } : {}) } });
  if (ops.length) {
    if (opts.undoLabel) {
      // VIS-2: a free relayout the person started is theirs to undo (the balloons back where they were). A check that
      // ran with it is the server's own report (never client-patchable), so it lands on its own and the balloons keep
      // their exact Undo.
      const report = ops.filter((op) => op.op === 'render');
      const letters = ops.filter((op) => op.op !== 'render');
      if (report.length) commitAs(ctx, report, 'job');
      if (letters.length) ctx.session.commit(letters, { origin: 'user', label: opts.undoLabel, undo: true });
    } else commitAs(ctx, ops, 'job');
  }
  // Ship 2 (B2): a fresh drawing is panelized for free (shadow mode stamps cuts; COMIC_AUTO_PANELIZE may show frames).
  // Never awaited: the page job (and the next page of its chain) never waits on it; tracked so the stream stays open
  // until it lands. It commits only while the page still shows this drawing, and never throws.
  if (dataUrl && current.render.asset?.path && !signal.aborted && !opts.panel) void ctx.track(panelizeFresh(ctx, pageId, current.render.asset.path, dataUrl, qc, signal));
  // Plan §3 C14 / §4.3 (qcNotice.ts): a calm "Check panels" notice for a major structured problem (count, beats,
  // a speaker who may not be drawn) or a low score, with fix chips (free first; paid ones carry their quote). None
  // when the safety check withheld the page — its safety card speaks.
  const latest = findPage(ctx.session.doc, pageId) ?? current;
  const notice = qc
    ? qcNoticeFor(qc, latest, {
        doc: ctx.session.doc,
        quote: (a) => quoteOf(ctx.session.doc, a, spendActionIsByok(ctx.session.doc, a, ctx.keys)),
        identityNotices: identityNoticesEnabled(),
        ...(safety ? { safety } : {}),
        rating: ctx.rating ?? effectiveRating(ctx.session.doc, ctx.caps?.ratingCeiling).rating
      })
    : null;
  if (notice) onNotice({ ...noticeCard(notice.tone, notice.text), ...(notice.fixes.length ? { fixes: notice.fixes } : {}) }, true);
  // Handmade Books: a page that drifted from the cover's hand says so, with a priced redraw the family may ask for.
  // Never an automatic redraw, never a spend here.
  // Its Redraw is priced at the person's PriceBook, the price the bench's Redraw shows and the tap is re-quoted at.
  const drift = qc?.handmade && opts.handmadeFit && handmadePasses(qc.handmade) === false ? handmadeDriftNotice(ctx, latest, qc.handmade, await priceBookFor(ctx)) : null;
  if (drift) onNotice(drift);
  // Your drawings lead (STY-3): a fresh page that drifted says what moved; Exactly adds an ink, priced Redraw closer (a
  // direct ask). Never automatic, never a spend here. Inspired: the words only.
  const styleDrift = qc?.style && opts.styleFit && !opts.handmadeFit ? styleDriftNotice(ctx, latest, qc, await priceBookFor(ctx)) : null;
  if (styleDrift) onNotice(styleDrift);
  return { ...(safety ? { safety } : {}), visionRan, ...(unread ? { unread } : {}), ...(visionError ? { visionError } : {}) };
}

/** The style board and the cast for a handmade book's page check (the board small: one more image). Never throws. */
const handmadeCheckExtras = async (ctx: StudioContext, doc: ComicDoc): Promise<{ board: string; cast: { id: string; name: string }[] } | undefined> => {
  const path = doc.style.board?.path;
  if (!path) return undefined;
  try {
    const board = await ctx.assets.previewDataUrl(path, 768);
    return { board, cast: doc.cast.filter((c) => c.name).map((c) => ({ id: c.id, name: c.name })) };
  } catch (err) {
    logger.warn('comic_handmade_board_load_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return undefined;
  }
};

/**
 * The note a drifted handmade page posts: what drifted, and "Redraw closer to the cover" with its price (a direct ask),
 * quoted at `prices` (the person's PriceBook: the one price the bench and the tap's re-quote use).
 */
export const handmadeDriftNotice = (ctx: StudioContext, page: Page, check: NonNullable<QcReport['handmade']>, prices?: PriceBook): Card | null => {
  if (handmadePasses(check) !== false) return null;
  const words = handmadeCheckWords(check).text;
  const doc = ctx.session.doc;
  const redraw: SpendAction = { type: 'render_pages', pageIds: [page.id], force: true, includeCover: false };
  const usd = quoteOf(doc, redraw, spendActionIsByok(doc, redraw, ctx.keys), prices);
  const text = `Page ${page.n} ${words[0].toLowerCase()}${words.slice(1)} Nothing was redrawn.`;
  return { type: 'notice', id: newId('card'), tone: 'warn', text, fixes: [{ label: 'Redraw closer to the cover', free: false, action: { type: 'handmade_redraw', pageId: page.id, quotedUsd: usd } }] };
};

/** The reason a run stops on page 1's miss (decision 7), after "Stopped before pages 2 to 6: "; the plan's headline says the same. */
export const STYLE_STOP_REASON = `${stopHeadline('style_check').toLowerCase()}. Nothing else started and nothing more was used; the Style check says what drifted.`;

/** "Redraw closer to your drawings" on a drifted page (one render_pages, force, flag ids only), priced at `prices`. */
export const styleRedrawAction = (ctx: StudioContext, page: Page, qc: QcReport | undefined, prices?: PriceBook): Extract<SpendAction, { type: 'render_pages' }> => {
  const doc = ctx.session.doc;
  const redraw: Extract<SpendAction, { type: 'render_pages' }> = { type: 'render_pages', pageIds: [page.id], force: true, includeCover: false, styleNote: redrawFlagsOf(qc) };
  return { ...redraw, quotedUsd: quoteOf(doc, redraw, spendActionIsByok(doc, redraw, ctx.keys), prices) };
};

/**
 * The note a page that drifted from the drawings posts (STY-3): "Page 4 is drifting: …". In Exactly it carries Redraw
 * closer with its price (a direct ask: the tap that states its price); Inspired shows the words only. Null on a pass.
 */
export const styleDriftNotice = (ctx: StudioContext, page: Page, qc: QcReport, prices?: PriceBook): Card | null => {
  const check = qcStyleOf(qc);
  if (stylePasses(check) !== false || !check) return null;
  const doc = ctx.session.doc;
  const sameHandMiss = check.sameHand !== undefined && check.sameHand < STYLE_PASS.sameHand;
  const words = driftWords(check.fit.flags, { sameHandMiss: sameHandMiss || !check.fit.flags.length, ...(check.drift?.[0] ? { note: check.drift[0] } : {}), off: lookFitOptions(doc.style).off });
  const text = `Page ${page.n} is drifting from your drawings: ${words[0].toLowerCase()}${words.slice(1)} Nothing was redrawn.`;
  if (doc.style.strength === 'inspired') return { type: 'notice', id: newId('card'), tone: 'info', text };
  return { type: 'notice', id: newId('card'), tone: 'warn', text, fixes: [{ label: 'Redraw closer to your drawings', free: false, action: styleRedrawAction(ctx, page, qc, prices) }] };
};

/** A page's own drift note (styleDriftNotice), found by its Redraw closer's page. */
const isStyleDriftNotice = (card: Card, pageId: string): boolean => {
  if (card.type !== 'notice' || !card.text.includes('is drifting from your drawings')) return false;
  const fix = card.fixes?.find((f) => f.action?.type === 'render_pages')?.action;
  return fix?.type === 'render_pages' && fix.pageIds?.length === 1 && fix.pageIds[0] === pageId;
};

/**
 * A drifted page's check, as a finding too (findings 'style', minor; the editor's checks list it and the page is not a
 * visual reference for later pages while it stands). A pass adds nothing; a report with its own style finding keeps it.
 */
const withStyleFinding = (qc: QcReport, doc: ComicDoc): QcReport => {
  const check = qcStyleOf(qc);
  if (stylePasses(check) !== false || !check || qc.findings?.some((f) => f.kind === 'style')) return qc;
  const note = driftWords(check.fit.flags, { sameHandMiss: !check.fit.flags.length || (check.sameHand !== undefined && check.sameHand < STYLE_PASS.sameHand), ...(check.drift?.[0] ? { note: check.drift[0] } : {}), off: lookFitOptions(doc.style).off });
  return { ...qc, findings: [...(qc.findings ?? []), { id: newId('fd'), kind: 'style', panel: 0, severity: 'minor', note: `Drifting from your drawings: ${note}`, fix: { kind: 'redraw' } }] };
};

/** The page check's extra argument (contactSheet.boardForCheck's `board`, nothing else); {} when it can't be made. Never throws. */
const checkExtras = async (ctx: StudioContext, doc: ComicDoc, page: Page, signal: AbortSignal): Promise<{ board?: unknown }> => {
  try {
    const extras = await boardForCheck(ctx, { doc, page, signal });
    return extras && typeof extras === 'object' && extras.board !== undefined ? { board: extras.board } : {};
  } catch (err) {
    logger.warn('comic_check_board_failed', { projectId: ctx.projectId, pageId: page.id, message: (err as Error)?.message });
    return {};
  }
};

/** A fresh check's findings (consistency/findings.ts); the report as it came when that fails. Never throws. */
const findingsFor = (ctx: StudioContext, qc: QcReport, doc: ComicDoc, page: Page): QcReport => {
  try {
    return withFindings(qc, { doc, page }) ?? qc;
  } catch (err) {
    logger.warn('comic_findings_failed', { projectId: ctx.projectId, pageId: page.id, message: (err as Error)?.message });
    return qc;
  }
};

/**
 * Panelize a fresh drawing (panelize/server.ts): its ops are committed only while the page still shows that drawing (a
 * redraw that landed meanwhile owns its own cuts). Never throws: a paid render never fails on it.
 */
const panelizeFresh = async (ctx: StudioContext, pageId: string, path: string, dataUrl: string, qc: QcReport | undefined, signal: AbortSignal): Promise<void> => {
  try {
    const ops = await panelizeAfterLetter(ctx, { pageId, path, dataUrl, ...(qc ? { qc } : {}), signal });
    if (!Array.isArray(ops) || !ops.length) return;
    if (findPage(ctx.session.doc, pageId)?.render.asset?.path !== path) return;
    commitAs(ctx, ops, 'job');
  } catch (err) {
    logger.warn('comic_panelize_failed', { projectId: ctx.projectId, pageId, message: (err as Error)?.message });
  }
};

// ── Doc-only actions ─────────────────────────────────────────────────────────

const sanitizeDirections = (raw: unknown): { name: string; spec: string }[] =>
  (Array.isArray(raw) ? raw : [])
    .filter(isObject)
    .map((d) => ({ name: clean(d.name, 60), spec: clean(d.spec, 1500) }))
    .filter((d) => d.name && d.spec)
    .slice(0, MAX_STYLE_DIRECTIONS);

/** A look a run draws: a ready-made one also brings the colours it is drawn in (black and white for some). */
interface LookDirection {
  name: string;
  spec: string;
  colorMode?: ComicDoc['format']['colorMode'];
}

/**
 * A preset drawn as a look: its spec plus its colours and avoid list, so the test (and the style it locks when picked)
 * holds what use_preset would apply. Deterministic, so a failed look's re-send still matches its option.
 */
const presetLookSpec = (preset: StylePreset): string => {
  const colours = paletteWords(preset.palette);
  return [preset.spec, colours ? `Palette: ${colours}.` : '', preset.avoid.length ? `Avoid: ${preset.avoid.join(', ')}.` : ''].filter(Boolean).join(' ');
};

const presetLook = (preset: StylePreset): LookDirection => ({ name: preset.name, spec: presetLookSpec(preset), colorMode: preset.colorMode || 'color' });

/** Known preset ids (deduped) as looks drawn from the preset's own name and spec (server text: never screened). */
const presetDirections = (raw: unknown): LookDirection[] => {
  const seen = new Set<string>();
  const out: LookDirection[] = [];
  for (const id of Array.isArray(raw) ? raw : []) {
    const preset = typeof id === 'string' ? getStylePreset(id.trim()) : undefined;
    if (!preset || seen.has(preset.id)) continue;
    seen.add(preset.id);
    out.push(presetLook(preset));
  }
  return out;
};

/** A look named by its words that is a ready-made one (a failed one tried again) keeps that one's colours. */
const withPresetColours = (d: { name: string; spec: string }): LookDirection => {
  const preset = STYLE_PRESETS.find((p) => p.name === d.name && presetLookSpec(p) === d.spec);
  return preset ? presetLook(preset) : d;
};

/** The looks a style run names: presets first, then directions, at most MAX_STYLE_DIRECTIONS in all. */
const resolveStyleDirections = (action: Extract<SpendAction, { type: 'render_style_options' }>): LookDirection[] =>
  [...presetDirections(action.presetIds), ...sanitizeDirections(action.directions).map(withPresetColours)].slice(0, MAX_STYLE_DIRECTIONS);

const sanitizeBox = (raw: unknown): Box | undefined => {
  if (!isObject(raw)) return undefined;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : Number.NaN);
  const x = n(raw.x);
  const y = n(raw.y);
  let w = n(raw.w);
  let h = n(raw.h);
  if ([x, y, w, h].some(Number.isNaN)) return undefined;
  w = Math.min(w, 1 - x);
  h = Math.min(h, 1 - y);
  if (w < 0.01 || h < 0.01) return undefined;
  return { x: round4(x), y: round4(y), w: round4(w), h: round4(h) };
};

/**
 * Use one of the drawn looks. One commit with its Undo and no message: the card marks the choice and says the rest. A
 * look drawn as a page ("Page 1 in 4 looks") becomes that page, so it is not paid again; when it can't (the page changed
 * since, or would be drawn on another model now), only the look is used and the page is drawn with the book.
 */
function pickStyle(ctx: StudioContext, optionId: string, opts: RunActionOptions, prices?: PriceBook, switchFrom?: 'samples'): ActionOutcome {
  const doc = ctx.session.doc;
  const option = doc.style.options.find((o) => o.id === optionId);
  if (!option) throw badRequest('That look is no longer available.');
  if (isBusy(option.render)) throw new StudioError('BAD_REQUEST', `“${option.name}” is still drawing. Use it when it's done.`, { status: 409 });
  if (option.pageId && option.render.asset?.safety?.pending) throw new StudioError('BAD_REQUEST', `“${option.name}” is still being checked. Use it in a moment.`, { status: 409 });
  // Your drawings lead (style-from-drawings.md): a drawn look replaces them only when the person picked it (the studio's
  // style controls send switchFrom on a tap); the drawings stay in Style and Undo brings the lead back.
  if (samplesLed(doc, styleSamplesOn(ctx.caps)) && switchFrom !== 'samples') {
    const message = `Your drawings lead this comic's look, so “${option.name}” wasn't set. Pick it in Look to draw in it instead (your drawings stay in Look).`;
    return { status: 'blocked', message, code: 'CONFLICT' };
  }
  const picture = option.render.status === 'ready' && option.render.asset && canServeToOwner(option.render.asset) ? option.render.asset : undefined;
  const { spec, resolution } = resolveJobFor(runPinOf(doc), 'page');
  const keep = keepLookAsPage(doc, option, { modelId: spec.id, resolution });
  const page = option.pageId ? findPage(doc, option.pageId) : undefined;
  const steps = () => nextStepsFor(ctx.session.doc, { byok: spendIsByok(ctx.keys), prices });
  if (chosenLookId(doc) === option.id && doc.style.lead !== 'samples' && (!page || !keep.kept || (page.render.asset?.path === keep.path && !isPageStale(doc, page)))) {
    return { status: 'done', message: `The book already uses “${option.name}”.`, nextSteps: steps() };
  }
  // The characters' pictures in the old look need new ones: marked with the look, drawn when the person draws.
  const ops: DocOp[] = withPictureMarks(doc, [...lookOps(doc, option, picture), ...(keep.kept ? keep.ops : [])]);
  const drawnBefore = doc.pages.filter((p) => p.render.status === 'ready' && !isPageStale(doc, p)).map((p) => p.id);
  const byPerson = !opts.collectCard;
  ctx.session.commit(ops, { ...(originOf(opts) ? { origin: originOf(opts) } : {}), label: `look: ${option.name}`, ...(byPerson ? { undo: lookUndo(doc, ops, keep.kept ? keep.pageId : undefined) } : {}) });
  if (keep.kept) void ctx.track(letterKeptPage(ctx, keep.pageId, keep.path));
  const after = ctx.session.doc;
  const old = after.pages.filter((p) => drawnBefore.includes(p.id) && isPageStale(after, p));
  const message = [
    `Your book now uses “${option.name}”.`,
    page ? (keep.kept ? `Page ${page.n} is this picture, and it is not paid again.` : `Page ${page.n} will be drawn with the book.`) : '',
    old.length ? `${capitalize(pagesPhrase(old))} ${old.length === 1 ? 'keeps' : 'keep'} the look ${old.length === 1 ? 'it was' : 'they were'} drawn in until ${old.length === 1 ? 'it is' : 'they are'} drawn again.` : '',
    doc.style.lead === 'samples' ? 'Your drawings are kept in Look.' : ''
  ]
    .filter(Boolean)
    .join(' ');
  const next = steps();
  if (!byPerson) opts.collectNextSteps?.(next);
  return { status: 'done', message, nextSteps: next };
}

/**
 * A look's picture that became a page: its panels are cut and its words lettered from the check it already had ($0; one
 * that was never checked is lettered from the layout). Tracked, never awaited, and it never fails the choice.
 */
async function letterKeptPage(ctx: StudioContext, pageId: string, path: string): Promise<void> {
  try {
    const { signal } = ctx.session.abort;
    const checked = !!findPage(ctx.session.doc, pageId)?.render.qc;
    const dataUrl = await ctx.assets.loadDataUrl(path).catch(() => null);
    const page = findPage(ctx.session.doc, pageId);
    if (!page || page.render.asset?.path !== path) return;
    const cells = dataUrl && cellsMode(ctx.session.doc, page, ctx.caps) ? cellsOf(ctx.session.doc, page) : null;
    const entry = page.composition ? compositionById(page.composition.id) : undefined;
    const verdict = cells?.length && dataUrl ? await measureCells(dataUrl, cells, { projectId: ctx.projectId, pageId, ...(entry ? { family: homeFamily(entry), composition: entry.id } : {}) }).catch(() => null) : null;
    const now = findPage(ctx.session.doc, pageId);
    if (!now || now.render.asset?.path !== path) return;
    if (cells && verdict) {
      const cut = guideCutOps(now, path, cells, verdict, Date.now());
      if (cut.length) commitAs(ctx, cut, 'job');
    }
    // Never a paid reading here: without a stored report the picture is not handed over, only the layout letters it.
    await letterPage(ctx, pageId, checked ? dataUrl : null, signal, () => undefined);
  } catch (err) {
    logger.warn('comic_kept_look_letter_failed', { projectId: ctx.projectId, pageId, message: (err as Error)?.message });
  }
}

function approvePlan(ctx: StudioContext, opts: RunActionOptions): ActionOutcome {
  const doc = ctx.session.doc;
  if (!doc.pages.length) throw badRequest('There is no page plan to approve yet.');
  if (doc.planStatus !== 'approved') commitAs(ctx, [{ op: 'plan_status', status: 'approved' }], originOf(opts), 'Approve plan');
  return { status: 'done', message: 'Plan approved.' };
}

/** A page that has (or had) art: a current image or any history. */
const hasArt = (p: Page) => !!p.render.asset?.path || p.render.history.length > 0;

/** "Writing this cost $0.13.", in this person's cost words; '' when nothing was charged. */
export const writingCostLine = (ctx: Pick<StudioContext, 'caps'>, usd: number): string =>
  usd > 0 ? `Writing this cost ${costFormatterFor(ctx)(usd).replace(/^</, 'less than ')}.` : '';

/**
 * R5: fingerprint of everything the writer reads for a full plan (brief + notes, cast names and
 * looks, places, the source script, the format). Unchanged + no instructions ⇒ the existing
 * plan is returned for free. Canonical (back-compat F1: key order never matters); it lives in
 * shared/comic/doc.ts next to the spec hashes so session.ts can migrate a pre-F1 stamp at load.
 */
export const planInputHashOf = (doc: ComicDoc): string => sharedPlanInputHashOf(doc);

/** The plan's input fingerprint, persisted on the doc by the server-only `plan_input_hash` op (survives a reload). */
const knownPlanHash = (session: StudioSessionApi): string | undefined => session.doc.planInputHash;

/** What a call of planPages asks for. */
export interface PlanPagesArgs {
  instructions?: string;
  /** Only these pages, in place. Absent: the whole plan. */
  pageIds?: string[];
  mode?: 'verbatim';
  pages?: number;
  resize?: { pages: number; after?: number };
  /** Another length for the whole plan: the comic takes it when the pages land, never before. */
  pageCount?: number;
  /** The person tapped the button that said what goes and what it costs (StudioAction plan_pages). */
  replaces?: true;
  quotedUsd?: number;
  of?: string;
  /** Never write: put the question up (or say why it cannot be). */
  askOnly?: true;
  /** Pages already rewritten in the same reply, so two halves are asked about like a whole. */
  rewrote?: readonly string[];
}

type PlanPagesOptions = Pick<RunActionOptions, 'collectCard' | 'collectNextSteps' | 'origin' | 'runAt' | 'planStep' | 'signal'> & {
  /** `landed`: the pages are on the comic, its price card is not up yet (an untitled comic takes its title here). */
  draft?: { assertActive(): void; writerSource?: string; signal?: AbortSignal; written?(plan: { title?: string }): void; landed?(): void };
  /** The person said to skip the review ("just draw it"): no plan card, the drawing they asked for follows their confirm setting. */
  skipReview?: boolean;
};

/**
 * Write (or revise) the page plan with the writer model (writePages below). While the writer works the session says so
 * (StudioSession.planning, in memory), so nothing priced for the old pages is approved meanwhile; a plan of work's own
 * row is that plan's work and says nothing.
 */
export async function planPages(ctx: StudioContext, args: PlanPagesArgs, opts: PlanPagesOptions = {}): Promise<ActionOutcome> {
  const session = ctx.session;
  let mine: PlanningNow | null = null;
  const settle = () => {
    if (mine && session.planning === mine) session.planning = null;
    mine = null;
  };
  try {
    return await writePages(ctx, args, opts, {
      start: (pageIds) => {
        if (!opts.planStep) session.planning = mine = { pageIds, since: Date.now() };
      },
      settle
    });
  } finally {
    settle();
  }
}

/**
 * - Unchanged inputs and no instructions (R5): the existing plan comes back for free.
 * - Nothing drawn yet: a full plan reuses existing page ids by position (harmless, no art).
 * - Pages drawn: art must follow the story beat, not the slot. A full re-plan of the same
 *   page count rewrites every page IN PLACE by id (drawn pages show as out of date); a
 *   different count is refused with "use revise_pages / insert_page / delete_page" BEFORE
 *   any paid call. A page the writer drops that has art goes to the trash, never lost.
 * - Written pages are never all written again unasked: without the person's tap on the button that says what goes and
 *   what it costs, that question comes back and nothing runs (askToReplace). This is the only guard, so no wording, chip,
 *   tool or board button walks round it. The plan that goes is kept, words only (planReplace.ts), and comes back free.
 * - A page somebody drew, or is drawing, while the writer worked keeps its words and its picture.
 * - Afterwards: newly introduced cast is added, recurring uncast beings are cast (castScan),
 *   and the breakdown card shows the plan.
 */
async function writePages(
  ctx: StudioContext,
  args: PlanPagesArgs,
  opts: PlanPagesOptions,
  planning: { start(pageIds: 'all' | string[]): void; settle(): void }
): Promise<ActionOutcome> {
  const signal = opts.draft?.signal ?? opts.signal ?? ctx.session.abort.signal;
  const before = ctx.session.doc;
  // Handmade Books: a book whose words the family confirmed is arranged, never rewritten. A whole plan is the verbatim
  // storyboard (every word in order, each scene a new page); rewriting some of its pages would paraphrase the child.
  if (args.mode === 'verbatim' || before.handmade?.text?.confirmedAt) {
    if (args.pageIds?.length && args.mode !== 'verbatim') {
      const text = "This book keeps the artist's own words, so its pages are arranged from them, never rewritten. Fix a word in Check, move a line between panels, or make the storyboard again.";
      deliver(ctx, { ...opts, confirmed: false } as RunActionOptions, text, [noticeCard('info', text)]);
      return { status: 'blocked', message: `${text} Nothing was spent.`, code: 'CONFLICT' };
    }
    const { planHandmadeBook } = await import('./handmade/planRun.js');
    // A draft's signal (its deadline and a shutdown, as well as Stop) stops the storyboard between and inside its parts.
    return planHandmadeBook(ctx, { ...opts, confirmed: true } as RunActionOptions, { ...(args.pages ? { pages: args.pages } : {}), signal });
  }
  const instructions = clean(args.instructions, 8000);
  let pageIds = Array.isArray(args.pageIds) && args.pageIds.length ? args.pageIds : undefined;
  if (args.replaces && pageIds) {
    // An old button: only the pages that are still there.
    pageIds = before.pages.filter((p) => pageIds!.includes(p.id)).map((p) => p.id);
    if (!pageIds.length) {
      const text = "Those pages aren't in your comic any more, so there is nothing to write again. Nothing was spent.";
      deliver(ctx, { ...opts, confirmed: false } as RunActionOptions, text, [noticeCard('info', text)]);
      return { status: 'blocked', message: text, code: 'CONFLICT' };
    }
  }
  const origin = originOf(opts);
  const runOpts = { ...opts, confirmed: false } as RunActionOptions;
  const byok = spendIsByok(ctx.keys);
  // The planning rate from its own source (never the floor in its place behind a cold image catalog): the budget
  // checks below bound what this pass can really cost.
  const planRates = async () => ({ text: await textRatesWithin(ctx) });
  if (opts.draft) {
    opts.draft.assertActive();
    const maximumQuote = PLAN_WRITER_PASSES * planPagesUsd(before, byok, await planRates());
    const cap = budgetOf(before.settings);
    if (cap !== undefined && before.spend.totalUsd + pendingUsdOf(ctx.session) + maximumQuote > cap + 1e-9) {
      throw new StudioError('BUDGET_EXCEEDED', 'The remaining comic budget is below the planning estimate including the writer’s repairs. Change the scope or budget to start.', { status: 402 });
    }
  }
  // Real prices for the chips (the draw chips start at the price they show): fetched while the writer works.
  void priceBookFor(ctx);
  // Another length asked for here is what the writer reads; the comic takes it when the pages land (no edit before).
  const pageCount = typeof args.pageCount === 'number' && Number.isFinite(args.pageCount) ? youngAsk(Math.min(MAX_PAGES, ctx.caps?.maxPages ?? MAX_PAGES, Math.max(1, Math.round(args.pageCount))), youngCreatorOf(ctx.caps)) : undefined;
  const theirs = planFlagOn('shapes', ctx.caps?.admin === true);
  const sizedOf = (doc: ComicDoc): ComicDoc =>
    pageCount !== undefined && pageCount !== doc.format.pageCount ? { ...doc, format: { ...doc.format, pageCount, ...(theirs ? { pageCountBy: 'person' as const } : {}) } } : doc;
  const sized = sizedOf(before);
  // A tap that said yes to writing them again, or a new length, is never answered with the plan the comic has.
  const asIs = !args.replaces && !args.askOnly && (pageCount === undefined || pageCount === before.pages.length);

  if (asIs && !pageIds && !args.resize && !instructions && before.pages.length && before.planStatus !== 'none' && knownPlanHash(ctx.session) === planInputHashOf(before)) {
    const offer = opts.planStep || opts.skipReview ? null : await offerAfterPages(ctx, runOpts);
    const steps = offer ? offer.steps : nextStepsFor(before, { byok, prices: await priceBookWithin(ctx) });
    const text = `Nothing changed since the plan was written, so here it is again — ${plural(before.pages.length, 'page')}, no writer call (${costOf(ctx).governed ? 'free' : '$0'}).`;
    deliver(ctx, runOpts, text, offer?.gate ? offer.cards : [withPlanCounts(breakdownCardFor(before, { view: 'plan' }), before), ...(offer?.cards ?? [])], steps);
    return { status: 'done', message: `${planHeadline(before)} (unchanged inputs — returned the existing plan, $0)${planCardNote(offer?.gate)}`, nextSteps: steps, ...(offer?.gate ? { gate: offer.gate } : {}) };
  }

  // The budget cap governs the writer like it governs image clicks (a click is the confirmation,
  // the cap still applies): at or past it, nothing is written and nothing is spent.
  const budget = budgetOf(before.settings);
  if (budget !== undefined && round4(before.spend.totalUsd + pendingUsdOf(ctx.session)) >= budget - 1e-9) {
    // A whole plan says what it costs, honestly bounded (one writer pass; up to PLAN_WRITER_PASSES with its repairs).
    const price = pageIds ? '' : ` (planning is ${planPagesQuoteText(sized, costOf(ctx), byok, await planRates())})`;
    const text = `This comic is at its budget cap, so I won’t run the writer — raise the budget in Settings to plan again${price}. Nothing was spent.`;
    deliver(ctx, runOpts, text, [noticeCard('info', text)], [RAISE_BUDGET_STEP, ...nextStepsFor(before, { byok, prices: await priceBookWithin(ctx) })]);
    return { status: 'blocked', message: `The comic is at its budget cap — the writer did not run. Ask the user to raise the budget in Settings${price}. Nothing was spent.`, code: 'BUDGET_EXCEEDED' };
  }

  // A page whose only pictures are looks tried on it is still to be drawn: its pictures stay in Style.
  const drawn = before.pages.filter((p) => isDrawnPage(before, p));
  let rewroteAll = false;
  // Another length for a comic that has pages (Reshape the book): only new pages are written, or the undrawn ones are
  // brought together. What is drawn is locked, by id, before anything is asked of the writer.
  let resize: Exclude<Resize, { kind: 'held' }> | null = null;
  const wantedPages = args.resize?.pages ?? Math.max(1, Math.round(sized.format.pageCount || before.pages.length));
  if (!pageIds && (args.resize || drawn.length) && planFlagOn('length', ctx.caps?.admin === true)) {
    const change = planResize(before, wantedPages, () => newId('pg'), args.resize?.after);
    if (change?.kind === 'held') {
      const text = `The pages that are drawn stay as they are, so this comic can be ${plural(change.least, 'page')} at the shortest. Tell me which drawn pages to take out and they go to Media → Deleted. Nothing was spent.`;
      deliver(ctx, runOpts, text, [noticeCard('info', text)]);
      return { status: 'blocked', message: text, code: 'CONFLICT' };
    }
    resize = change;
    if (resize && args.askOnly) {
      const message = `Not changed yet: some pages are drawn, and those stay as they are. Call reshape_book with pages:${wantedPages} for the new length. Nothing was spent.`;
      return { status: 'blocked', message, code: 'CONFLICT' };
    }
    if (resize?.kind === 'shorter' && !resize.rewrite.length) return dropLoosePages(ctx, runOpts, resize);
    if (resize) pageIds = resize.kind === 'longer' ? resize.fresh.map((p) => p.id) : resize.rewrite;
  }
  if (!pageIds && drawn.length) {
    const wanted = wantedPages;
    if (wanted !== before.pages.length) {
      const message =
        `${drawn.length === 1 ? `Page ${drawn[0].n} is` : `${capitalize(pagesPhrase(drawn))} are`} already drawn, so I won't re-plan the whole book from scratch — ` +
        `the art could land on the wrong story beat. Use revise_pages for the pages to change, insert_page to add a page or delete_page to remove one. Nothing was spent.`;
      const userText = `${drawn.length === 1 ? `Page ${drawn[0].n} is` : 'Some pages are'} already drawn, so I won't re-plan the whole book from scratch (the art could end up on the wrong page). Tell me which pages to change, or add/remove pages in the timeline — nothing was spent.`;
      deliver(ctx, runOpts, userText, [noticeCard('info', userText)], nextStepsFor(before, { byok, prices: await priceBookWithin(ctx) }));
      return { status: 'blocked', message, code: 'CONFLICT' };
    }
    // Same page count: rewrite every page in place, by id (the writer returns the target ids).
    pageIds = before.pages.map((p) => p.id);
    rewroteAll = true;
  }
  const revising = !!pageIds;

  // Writing again (comic-studio-v4.md § Writing again). What goes is the person's to give: one question, one button.
  const longer = resize?.kind === 'longer';
  const goes = !pageIds || rewroteAll ? undefined : resize?.kind === 'shorter' ? [...resize.out, ...resize.rewrite] : [...pageIds, ...(args.rewrote ?? [])];
  const again = !longer && rewritesBook(before, goes);
  if (!opts.planStep && !opts.draft && !longer) {
    const rates = await planRates();
    const now = ctx.session.doc;
    const target = now.pages.filter((p) => !pageIds || rewroteAll || pageIds.includes(p.id));
    if (target.some(isWritten) && (target.some((p) => isBusy(p.render)) || now.workPlan?.status === 'running')) return pagesBeingDrawn(ctx, runOpts, target.filter((p) => isBusy(p.render)));
    if (again || (args.replaces && pageIds)) {
      // The price of what the button does: with nothing drawn, another length is a whole new plan of that many pages.
      const whole = !revising || (!!resize && !drawn.length);
      const usd = round4(whole ? planUsd(wantedPages, byok, rates) : planUsd(pageIds!.length, byok, rates));
      if (args.replaces && alreadyReplaced(now, args.of, Date.now())) {
        const text = "Those pages are written already, so I didn't write them twice. Nothing was spent.";
        deliver(ctx, runOpts, text, [noticeCard('info', text)]);
        return { status: 'blocked', message: text, code: 'CONFLICT' };
      }
      if (args.askOnly || !args.replaces || !saidYesTo(args.quotedUsd, usd)) {
        const inPlace = revising && !rewroteAll && !resize ? pageIds : undefined;
        return askToReplace(ctx, runOpts, now, {
          usd,
          pages: inPlace ? inPlace.length : wantedPages,
          moved: args.replaces === true,
          drawnStay: !!resize && drawn.length > 0,
          action: {
            type: 'plan_pages',
            ...(instructions ? { instructions } : {}),
            ...(inPlace ? { pageIds: inPlace } : wantedPages !== before.pages.length ? { pageCount: wantedPages } : {})
          }
        });
      }
    }
  }
  planning.start(!pageIds || rewroteAll ? 'all' : pageIds);

  // credit-safety.md §2: a direct paid step, so the balance check runs before the writer does. The need is the honest
  // bound the quote gives (PLAN_WRITER_PASSES for a whole plan, REVISION_WRITER_PASSES for chosen pages), for the pages being written.
  const rewriting = revising && !rewroteAll ? before.pages.filter((p) => pageIds!.includes(p.id)) : [];
  const short = await planCreditShort(ctx, runOpts, {
    what: resize?.kind === 'longer' ? `writing ${plural(resize.fresh.length, 'new page')}` : revising && !rewroteAll ? (rewriting.length ? `rewriting ${pagesPhrase(rewriting)}` : 'rewriting pages') : 'the page plan',
    usd: (revising ? REVISION_WRITER_PASSES : PLAN_WRITER_PASSES) * (revising && !rewroteAll ? planUsd(pageIds!.length, byok, await planRates()) : planPagesUsd(sized, byok, await planRates()))
  });
  if (short) return short;

  const tracker = newTextSpendTracker();
  // A whole-book plan (a fresh one, or every page rewritten in place) is one priced operation: what its writer calls
  // cost per page feeds the next "Plan the pages" quote (models/textRates.ts). A rewrite of some pages (revise_pages,
  // a written insert) is not tagged: it sends the whole brief, cast and source for one or two pages, so its cost per
  // page says nothing about a whole plan's. A repair round is marked on its own call (completeStructured) and left out
  // of the rate, since the quote bounds the repairs separately (up to PLAN_WRITER_PASSES times the pass).
  const planOp = !revising || rewroteAll ? textOpTag('plan', rewroteAll ? before.pages.length : Math.max(1, sized.format.pageCount || 1)) : undefined;
  // One line for the whole step; a book the Director lays out says its layouts come with it (free, no line of its own).
  const end = activity(ctx, resize?.kind === 'longer' ? `Writing ${plural(resize.fresh.length, 'new page')}` : planActivityLabel(revising && !rewroteAll, isComposed(ctx.session.doc)), 'text');
  // The story as the writer reads it. What the person changes meanwhile is kept (planMerge.ts).
  const seen = ctx.session.doc;
  const read = resize ? resizedDoc(seen, resize) : sizedOf(seen);
  // Story shapes (COMIC_STORY_SHAPES): a new plan is paced as its story asks, a rewrite as the plan it belongs to.
  const shapesOn = planFlagOn('shapes', ctx.caps?.admin === true);
  const shape = shapesOn ? (revising && !rewroteAll ? read.format.storyShape : shapeFor(read, layoutAudienceOf(read, ctx.caps)).id) : undefined;
  const paced = withStoryShape(read, shape);
  const pageRange = shapesOn && !revising && !opts.planStep ? planPageRange(ctx, read, instructions) : null;
  // Watch the plan: a whole new plan shows its outline and pages on the board as they are written. Previews only.
  const planned = Math.min(MAX_PAGES, Math.max(1, Math.round(read.format.pageCount || 1)));
  const report = revising ? null : planReporter(ctx.session, planned, { outlined: planned > SINGLE_CALL_PAGES, say: end.say });
  // Expose the writer's in-flight allowance to the same budget checks used by image jobs (writerHolds).
  const holds = writerHolds(ctx.session, tracker);
  let result: Awaited<ReturnType<typeof writePagePlan>>;
  try {
    result = await writePagePlan({
      doc: opts.draft?.writerSource
        ? { ...paced, source: { ...paced.source, script: opts.draft.writerSource } }
        : paced,
      ...(pageRange ? { pageRange } : {}),
      llm: billedLlm(ctx, { stage: 'plan', operation: 'comic.text.writer', tracker,
        draft: opts.draft && { assertActive: opts.draft.assertActive, hold: holds.hold },
        ...(planOp ? { textOp: planOp } : {}) }),
      ...(instructions || resize?.kind === 'shorter' ? { instructions: [resize?.kind === 'shorter' ? shorterNote(seen, resize) : '', instructions].filter(Boolean).join('\n') } : {}),
      ...(revising ? { pageIds } : {}),
      ...(resize?.kind === 'longer' ? { newPages: true } : {}),
      // The account-clamped rating: a kids comic (or a young account) is never written above its ceiling.
      rating: ctx.rating ?? effectiveRating(ctx.session.doc, ctx.caps?.ratingCeiling).rating,
      ...(styleSamplesOn(ctx.caps) ? { styleSamples: true } : {}),
      ...(p5FlagOn('storyFixes', ctx.caps?.admin === true) ? { storyFixes: true } : {}),
      // Composition mode (LAY-1): kids get calm layouts.
      ...(layoutAudienceOf(ctx.session.doc, ctx.caps) ? { layoutKids: true } : {}),
      // Drawn to the layout (LAY-2): the menu offers layouts drawn into cells where this book can take the guide.
      ...(cellsOn(ctx.session.doc, ctx.caps) ? { layoutCells: true } : {}),
      // USER-SET (VIS-1): a Director rewrite keeps the person's picks except on the panels its turn names; a plan the
      // person starts themselves keeps every pick.
      userSetTargets: originOf(opts) === 'director' ? [...targetedPanelIds(ctx.session.doc, ctx.session.directing)] : [],
      // Only a caller that takes the writer's title (a Director draft of an untitled comic) asks for one.
      ...(opts.draft?.written ? { title: true } : {}),
      ...(report ? { watch: report } : {}),
      ...(report && planFlagOn('stream', ctx.caps?.admin === true) ? { streamPages: true } : {}),
      signal
    });
    report?.checking();
    opts.draft?.assertActive();
    end(true);
  } catch (err) {
    report?.end(false);
    end(false);
    throw asStudioError(err);
  } finally {
    holds.close();
    recordTextSpend(ctx, tracker, 'plan', revising && !rewroteAll ? 'Revise pages' : 'Page plan');
  }

  opts.draft?.written?.(result);
  // Rewriting undrawn pages of an approved plan keeps the approval only while they cost no more to draw than before.
  const approvedIds = revising && !rewroteAll && ctx.session.doc.planStatus === 'approved' ? pageIds!.filter((id) => { const p = findPage(ctx.session.doc, id); return !!p && !hasArt(p); }) : [];
  const undrawn: SpendAction = { type: 'render_pages', pageIds: approvedIds };
  const drawPrices = approvedIds.length ? await priceBookWithin(ctx) : undefined;
  const drawUsd = () => (approvedIds.length ? estimateSpendAction(ctx.session.doc, undrawn, spendActionIsByok(ctx.session.doc, undrawn, ctx.keys), drawPrices).usd : 0);
  const approvedUsd = drawUsd();
  const doc = ctx.session.doc;
  const changed = storyChanges(seen, doc);
  const inputsHeld = planInputHashOf(seen) === planInputHashOf(doc);
  const fitted = fitPlanToNow(doc, { pages: result.pages, newCast: result.newCast });
  // Read again, right before anything lands: a page somebody drew (or is drawing) meanwhile keeps its words and its picture.
  const taken = takenSince(before, doc);
  const takenPages = doc.pages.filter((p) => taken.has(p.id) && (!pageIds || pageIds.includes(p.id)));
  if (revising && takenPages.length) {
    fitted.pages = fitted.pages.filter((p) => !taken.has(p.id));
    fitted.newCast = fitted.newCast.filter((c) => fitted.pages.some((p) => p.panels.some((x) => x.castIds.includes(c.id) || x.lines.some((l) => l.speakerId === c.id))));
  }
  // Pages the person made while the writer worked are theirs: they follow the plan, never replaced by position. So are
  // the ones drawn meanwhile.
  const madeMeanwhile = revising ? [] : doc.pages.filter((p) => taken.has(p.id) || !read.pages.some((r) => r.id === p.id)).sort((a, b) => a.n - b.n);
  const ops: DocOp[] = [];
  for (const c of fitted.newCast) {
    if (findCharacter(doc, c.id)) continue;
    ops.push({ op: 'character', id: c.id, patch: { ...c, sheet: c.sheet || emptyRender(), refs: c.refs || [] } });
  }
  let pages: Page[];
  // The pages with new words, and what to say when the person changed the panels of one meanwhile.
  let landed: { ids: string[]; note?: string; nothing?: string } = { ids: pageIds ?? [] };
  if (revising) {
    // By id: every returned page lands on the page with the same id (art stays with its beat), and a panel the person
    // moved meanwhile is rewritten where it is now.
    const land = landRewrite(resize ? { ...doc, pages: applyResize(doc.pages, resize) } : doc, fitted.pages, read);
    pages = land.pages;
    landed = land;
    if (takenPages.length) {
      const line = `${pagesWord(takenPages, ['was', 'were'])} being drawn while I was writing, so ${takenPages.length === 1 ? 'it keeps its' : 'they keep their'} words.`;
      landed = land.ids.length ? { ...land, note: [land.note, line].filter(Boolean).join(' ') } : { ids: [], nothing: line };
    }
    // Pages taken out go to Media → Deleted, like any page: their beats are on the pages beside them now.
    if (resize) for (const p of doc.pages) if (!pages.some((k) => k.id === p.id)) ops.push({ op: 'page_delete', id: p.id, deletedAt: Date.now() });
  } else {
    const old = doc.pages.filter((p) => !madeMeanwhile.includes(p)).sort((a, b) => a.n - b.n);
    // A page that keeps its id keeps its picture, so a new page never takes the id of one that has a picture.
    const pictured = new Set(doc.pages.filter((p) => madeMeanwhile.includes(p) || (hasArt(p) && !isDrawnPage(doc, p))).map((p) => p.id));
    const fresh = [...fitted.pages].sort((a, b) => a.n - b.n).map((p) => (pictured.has(p.id) ? { ...p, id: newId('pg') } : p));
    const byId = new Set(old.map((p) => p.id));
    // The writer returned existing ids: map by id; new ids are new pages. Otherwise nothing is drawn (checked above), and
    // page identity by position is harmless.
    const named = fresh.some((p) => byId.has(p.id)) ? fresh : fresh.map((p, i) => (old[i] && !hasArt(old[i]) ? { ...p, id: old[i].id } : p));
    const merged = mergeRevisedPages(old.filter((p) => named.some((f) => f.id === p.id)), named);
    pages = named.map((f) => {
      const m = merged.find((x) => x.id === f.id);
      return m ? { ...m, n: f.n } : f;
    });
    pages = [...pages, ...madeMeanwhile.map((p, i) => ({ ...p, n: pages.length + i + 1 }))];
    // A page with art that the new plan drops goes to the trash (paid art is never silently lost).
    const kept = new Set(pages.map((p) => p.id));
    for (const p of old) if (!kept.has(p.id) && isDrawnPage(doc, p) && !isBusy(p.render)) ops.push({ op: 'page_delete', id: p.id, deletedAt: Date.now() });
  }
  ops.push({ op: 'pages', pages });
  // A (re)written plan is a draft again until the user approves it (a revision of some pages keeps the status).
  // New pages nobody has priced yet wait for the same OK.
  if (!revising || rewroteAll || resize || doc.planStatus === 'none') ops.push({ op: 'plan_status', status: 'draft' });
  if (resize && doc.format.pageCount !== pages.length) ops.push({ op: 'format', patch: { pageCount: pages.length } });
  // The rules this plan was written to go with it (the page checks read them), and its length is the length it has.
  if (!revising || rewroteAll) {
    const settled: Partial<Format> = {
      ...(shape !== doc.format.storyShape && doc.format.storyShape === read.format.storyShape ? { storyShape: shape ?? (null as never) } : {}),
      ...(pageRange && doc.format.pageCount === read.format.pageCount && pages.length !== doc.format.pageCount ? { pageCount: pages.length } : {})
    };
    // The length the comic has is the length it says (a new one asked for here arrives with its pages), unless the person
    // set another one meanwhile.
    if (doc.format.pageCount === seen.format.pageCount) {
      if ((again || pageCount !== undefined) && pages.length !== doc.format.pageCount) settled.pageCount = pages.length;
      if (theirs && pageCount !== undefined && doc.format.pageCountBy !== 'person') settled.pageCountBy = 'person';
    }
    if (Object.keys(settled).length) ops.push({ op: 'format', patch: settled });
  }
  // The plan these pages take the place of is kept, words only, with the people who came with the new one.
  const written = fitted.newCast.filter((c) => !findCharacter(doc, c.id)).map((c) => c.id);
  const keep = (came: readonly string[]): DocOp => {
    const now = ops.filter((o) => o.op === 'character').reduce(applyOp, ctx.session.doc);
    return { op: 'kept_plan', plan: keptPlanOf(doc, { id: keptId, at: keptAt, pages: doc.pages.filter((p) => !madeMeanwhile.includes(p) || taken.has(p.id)), came: now.cast.filter((c) => came.includes(c.id)) }) };
  };
  const keptId = newId('kp');
  const keptAt = Date.now();
  const replaced = again && (!revising || rewroteAll || !landed.nothing);
  if (replaced) ops.push(keep(written));
  commitAs(ctx, ops, origin, resize ? (resize.kind === 'longer' ? 'Add pages' : 'Shorten the comic') : revising && !rewroteAll ? 'Revise pages' : 'Plan pages');
  report?.end(true);

  // Software safety net: recurring animals, toys, vehicles… that the plan uses become cast.
  let castNote = '';
  try {
    const beings = findUncastBeings(ctx.session.doc);
    const castOps = beings.length ? castOpsForUncast(ctx.session.doc, beings) : [];
    if (castOps.length) {
      const had = new Set(ctx.session.doc.cast.map((c) => c.id));
      commitAs(ctx, castOps, origin, 'Add cast');
      if (replaced) commitAs(ctx, [keep([...written, ...ctx.session.doc.cast.filter((c) => !had.has(c.id)).map((c) => c.id)])], 'job');
      const names = beings.map((b) => (b.count && b.count > 1 ? `${b.name} ×${b.count}` : b.name));
      castNote = ` Also added to the cast so they stay consistent: ${names.join(', ')}.`;
    }
  } catch (err) {
    logger.warn('comic_cast_scan_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
  }

  // R5: remember what the writer read (server-only op; a reload keeps it, so an unchanged re-plan stays free). A story
  // changed meanwhile keeps the stamp of the one that was read: planning again then writes, it is never "unchanged".
  commitAs(ctx, [{ op: 'plan_input_hash', hash: planInputHashOf(inputsHeld ? ctx.session.doc : seen) }], 'job');
  opts.draft?.landed?.();
  const dearer = drawUsd() > approvedUsd + 0.005;
  if (dearer) commitAs(ctx, [{ op: 'plan_status', status: 'draft' }], 'job');
  // The pages are on the comic: what they lead to may be approved again.
  planning.settle();
  // One approval: a plan nobody has drawn from is quoted now, and its card is the plan, the price and Approve in one.
  const offer = opts.planStep || opts.skipReview ? null : await offerAfterPages(ctx, runOpts, { assertActive: opts.draft?.assertActive, grown: !!resize });
  const after = ctx.session.doc;
  const headline = planHeadline(after, revising && !rewroteAll ? landed.ids : undefined);
  // Counts stamped at creation (settled cards): a passed plan card reads "Page plan · 12 pages · 38 panels".
  const card: Card = withPlanCounts(breakdownCardFor(after, { view: 'plan', ...(revising && !rewroteAll ? { pageIds: landed.ids } : {}) }), after);
  const drawnNote = drawn.length && revising ? ' Drawn pages that changed keep their old picture until you draw them again.' : '';
  // Plan §4.1: what the free plan-fit pass did (a layout re-chosen so the words fit; the storybook panel clamp),
  // in plain words beside the plan card — never silent.
  const fitNotes = (Array.isArray(result.notes) ? result.notes : []).filter((n): n is string => typeof n === 'string' && !!n.trim()).slice(0, 6);
  const fitNote = fitNotes.length ? ` ${fitNotes.join(' ')}` : '';
  const abbreviatedSource = opts.draft && (opts.draft.writerSource ?? before.source.script ?? '').trim().length > WRITER_SOURCE_LIMIT;
  // A rewrite of chosen pages says it on its own when none of them took it; beside a new length or a whole plan it is a note.
  const nothing = revising && !rewroteAll && !resize ? landed.nothing : undefined;
  const heldNote = landed.note ?? (nothing ? undefined : landed.nothing);
  const movedNote = heldNote ? ` ${heldNote}` : '';
  const sourceNote = abbreviatedSource ? ' Your full source is saved. For this draft the writer used the beginning and end of the script and omitted part of the middle.' : '';
  // In this person's voice (simple-creation.md § Studio lines; the voices off: the original wording).
  const planSeed = card.id;
  const priced = offer?.gate;
  const priceLine = () => sayLine(ctx, after, priced!.reason === 'budget' ? 'gate_budget' : 'plan_next_price', { what: describeSpend(after, priced!.action as GatedSpend).what, price: costOf(ctx).approx(priced!.estimateUsd) }, planSeed);
  const planReview = opts.draft
    ? `${sayLine(ctx, after, 'plan_next_draft', {}, planSeed)}${priced?.reason === 'budget' ? ` ${priceLine()}` : ''}${sourceNote}`
    : priced ? priceLine() : sayLine(ctx, after, opts.planStep ? 'plan_next_step' : 'plan_next', {}, planSeed);
  const planReady = sayLine(ctx, after, 'plan_ready', { pages: plural(after.pages.length, 'page'), cast: result.newCast.length ? `, plus ${plural(result.newCast.length, 'new character')}` : '' }, planSeed);
  // The story moved on while it was written: the edits are kept, and a fresh plan is one priced tap away.
  const behind = !revising || rewroteAll ? changed : [];
  const changedNote = behind.length ? ` ${storyChangedLine(behind)}` : '';
  // What went, how it comes back, and what the writing cost (a plan of work's card has its own total).
  const back = replaced ? after.keptPlan : undefined;
  const replacedNote = back ? ` ${replacedLine(back, after.pages.length)}` : '';
  const heldPages = !revising && takenPages.length ? ` ${pagesWord(takenPages.map((p) => findPage(after, p.id) ?? p), ['was', 'were'])} drawn while I was writing, so ${takenPages.length === 1 ? 'it stays' : 'they stay'} at the end as ${takenPages.length === 1 ? 'it was' : 'they were'}.` : '';
  const costLine = opts.planStep ? '' : writingCostLine(ctx, tracker.usd);
  const costNote = costLine ? ` ${costLine}` : '';
  const text = resize
    ? `${resizedLine(seen, after, resize)}${replacedNote}${movedNote}${priced ? ` ${priceLine()}` : ''}${fitNote}${castNote}${costNote}`
    : nothing
    ? `${nothing}${costNote}`
    : revising && !rewroteAll
    ? `Rewrote ${plural(landed.ids.length, 'page')}.${replacedNote}${movedNote}${dearer ? ` ${landed.ids.length === 1 ? 'It costs' : 'They cost'} more to draw now, so the plan waits for your OK again.` : ''}${priced ? ` ${priceLine()}` : ''}${fitNote}${drawnNote}${castNote}${costNote}`
    : `${planReady}${replacedNote} ${planReview}${movedNote}${heldPages}${fitNote}${drawnNote}${castNote}${costNote}${changedNote}`;
  const prices = await priceBookWithin(ctx);
  const update: NextStep[] = behind.length ? [updatePlanStep(after, planPagesUsd(after, byok, prices))] : [];
  if (back) update.push({ label: bringBackLabel(back, after.pages.length), action: { type: 'restore_plan', id: back.id }, usd: 0 });
  // The one quiet chip beside the offer: page 1 in four looks, with its price, while no look was chosen (it opens its own
  // approval). It takes the seat of "Read the pages" (shared/comic/chipPolicy.ts).
  const looks = offer && !priced ? lookStepFor(after, { byok, prices }) : null;
  const steps = [
    ...update,
    ...(looks?.action ? [looks] : []),
    ...(offer ? offer.steps : opts.draft || opts.planStep ? [] : nextStepsFor(after, { byok, prices }))
  ].slice(0, MAX_NEXT_STEPS);
  if (!priced) opts.draft?.assertActive();
  deliver(ctx, runOpts, text, priced ? offer!.cards : [card, ...(offer?.cards ?? [])], steps);
  const told = behind.length ? ` The user changed ${wordsList(behind)} while it was written; their edits are saved but not in this plan. Say so and offer to update the plan.` : '';
  return { status: 'done', message: `${resize ? `${resizedLine(seen, after, resize)} ` : ''}${nothing ?? headline}${movedNote}${castNote}${fitNotes.length ? ` Plan-fit notes (tell the user): ${fitNotes.join(' ')}` : ''}${told}${planCardNote(priced)}`, nextSteps: steps, ...(priced ? { gate: priced } : {}), ...(tracker.usd > 0 ? { wroteUsd: tracker.usd } : {}) };
}

/** "Update the plan" beside the line that says why: its price is on it, so its tap is the yes. */
const updatePlanStep = (doc: ComicDoc, usd: number): NextStep => ({
  label: 'Update the plan',
  action: { type: 'plan_pages', replaces: true, quotedUsd: round4(usd), of: doc.keptPlan?.id ?? '' },
  usd
});

/** Pages are being drawn: their words stay as they are until that is done. Nothing is written or spent. */
const pagesBeingDrawn = (ctx: StudioContext, opts: RunActionOptions, busy: Page[]): ActionOutcome => {
  const text = busy.length
    ? `${pagesWord(busy, ['is', 'are'])} being drawn right now. When ${busy.length === 1 ? "that's" : "they're"} done, I can write ${busy.length === 1 ? 'it' : 'them'} again. Nothing was spent.`
    : "Your comic is being drawn right now. When it's done, or after Stop, I can write the pages again. Nothing was spent.";
  deliver(ctx, opts, text, [noticeCard('info', text)]);
  return { status: 'blocked', message: text, code: 'CONFLICT' };
};

/**
 * The one question before written pages are all written again: what goes, that it is kept, and one button with the price
 * (NoticeCard words it in this person's cost terms). The button is the yes, in any language. Nothing runs or is spent.
 */
const askToReplace = (
  ctx: StudioContext,
  opts: RunActionOptions,
  doc: ComicDoc,
  ask: { usd: number; pages: number; moved: boolean; drawnStay: boolean; action: Extract<StudioAction, { type: 'plan_pages' }> }
): ActionOutcome => {
  const words = writeAgainWords(doc, ask.pages, { pageIds: ask.action.pageIds, drawnStay: ask.drawnStay });
  const text = `${ask.moved ? 'The price has changed, so I am asking again. ' : ''}${words.text}`;
  const action = { ...ask.action, replaces: true as const, quotedUsd: ask.usd, of: doc.keptPlan?.id ?? '' };
  deliver(ctx, opts, text, [{ ...noticeCard('info', text), fixes: [{ label: words.label, free: false, action }] } as Card]);
  return {
    status: 'blocked',
    code: 'CONFLICT',
    message: `Not written yet: this would write over the pages the user has. The question is in your reply with its one button, "${words.label}" (${costOf(ctx).approx(ask.usd)}). Say in one short line what it would replace and that the old pages are kept, then stop: no price, no second question. Only their tap starts it; a yes in words does not. Nothing was spent.`,
    replace: { pages: ask.pages, from: doc.pages.length, usd: ask.usd }
  };
};

/**
 * "Bring back the 12-page plan": the plan that was replaced and the one the comic has change places. Free, no model
 * (planReplace.ts restorePlanOps says what happens to pictures and people). Never while pages are written or drawn.
 */
async function restorePlan(ctx: StudioContext, id: unknown, opts: RunActionOptions): Promise<ActionOutcome> {
  const doc = ctx.session.doc;
  const kept = doc.keptPlan;
  const refuse = (text: string): ActionOutcome => {
    deliver(ctx, opts, text, [noticeCard('info', text)]);
    return { status: 'blocked', message: text, code: 'CONFLICT' };
  };
  if (!kept || kept.id !== id) return refuse("That plan isn't kept any more. Your pages are as they are.");
  if (ctx.session.planning) return refuse("I'm writing the pages now. You can bring the old plan back when they are done.");
  if (doc.workPlan?.status === 'running' || doc.pages.some((p) => isBusy(p.render))) return refuse('Pages are being drawn right now. You can bring the old plan back when they are done.');
  const back = restorePlanOps(doc, kept, { id: newId('kp'), at: Date.now() });
  commitAs(ctx, back.ops, originOf(opts), 'Bring back the plan');
  const after = ctx.session.doc;
  const offer = await offerAfterPages(ctx, opts, { grown: true });
  const other = back.kept.pageCount;
  const moved = back.toDeleted.length
    ? ` The ${back.toDeleted.length === 1 ? 'picture' : 'pictures'} drawn for the other plan ${back.toDeleted.length === 1 ? 'is' : 'are'} in Media, Deleted.`
    : '';
  const text = `Your ${kept.pageCount}-page plan is back, for free. I kept the other one too, so you can switch again.${moved}`;
  const card: Card = withPlanCounts(breakdownCardFor(after, { view: 'plan' }), after);
  const steps: NextStep[] = [
    { label: other === after.pages.length ? 'Switch to the other plan' : `Switch to the ${other}-page plan`, action: { type: 'restore_plan' as const, id: back.kept.id }, usd: 0 },
    ...(offer ? offer.steps : nextStepsFor(after, { byok: spendIsByok(ctx.keys), prices: await priceBookWithin(ctx) }))
  ].slice(0, MAX_NEXT_STEPS);
  deliver(ctx, opts, text, offer?.gate ? offer.cards : [card, ...(offer?.cards ?? [])], steps);
  return { status: 'done', message: text, nextSteps: steps, ...(offer?.gate ? { gate: offer.gate } : {}) };
}

// ── Reshape the book: another length (docs/features/comic-studio-v4.md § Reshape the book) ──

/** The comic with its new pages in place (or the taken-out ones gone), as the writer reads it. Never committed. */
const resizedDoc = (doc: ComicDoc, change: Exclude<Resize, { kind: 'held' }>): ComicDoc => {
  const pages = applyResize(doc.pages, change);
  return { ...doc, pages, format: { ...doc.format, pageCount: pages.length } };
};

/** What the pages beside the ones taken out have to carry. */
const shorterNote = (doc: ComicDoc, change: Extract<Resize, { kind: 'shorter' }>): string => {
  const beats = doc.pages.filter((p) => change.out.includes(p.id)).map((p) => `"${clean(p.summary || p.panels[0]?.action, 300) ?? ''}"`);
  return `The comic gets shorter: ${beats.length === 1 ? 'this beat has lost its page' : 'these beats have lost their pages'} and must still be told on the pages you rewrite, brought together with theirs: ${beats.join('; ')}. Keep the panel counts inside the rules: join or drop small moments, never the turns of the story.`;
};

/** "Added pages 5 to 8. Pages 1 to 4 are exactly as they were." */
const resizedLine = (was: ComicDoc, now: ComicDoc, change: Exclude<Resize, { kind: 'held' }>): string => {
  const total = `The comic has ${plural(now.pages.length, 'page')} now.`;
  if (change.kind === 'shorter') {
    const out = was.pages.filter((p) => !now.pages.some((k) => k.id === p.id));
    return `${total} ${capitalize(pagesPhrase(out))} ${out.length === 1 ? 'is' : 'are'} in Media → Deleted${change.rewrite.length ? `, and what happened there is told on ${plural(change.rewrite.length, 'rewritten page')}` : ''}. Drawn pages are exactly as they were.`;
  }
  const fresh = now.pages.filter((p) => change.fresh.some((f) => f.id === p.id));
  return `Added ${pagesPhrase(fresh)}. ${total} Every other page is exactly as it was.`;
};

/** Fewer pages with nothing left beside them to rewrite: the pages move to Media → Deleted. Free, with Undo. */
const dropLoosePages = (ctx: StudioContext, opts: RunActionOptions, change: Extract<Resize, { kind: 'shorter' }>): ActionOutcome => {
  const was = ctx.session.doc;
  const pages = applyResize(was.pages, change);
  const gone = was.pages.filter((p) => !pages.some((k) => k.id === p.id));
  commitAs(ctx, [...gone.map((p): DocOp => ({ op: 'page_delete', id: p.id, deletedAt: Date.now() })), { op: 'format', patch: { pageCount: pages.length } }], originOf(opts), 'Shorten the comic');
  const text = `${resizedLine(was, ctx.session.doc, { ...change, rewrite: [] })} Nothing was spent.`;
  deliver(ctx, opts, text, []);
  return { status: 'done', message: text, nextSteps: [] };
};

/** The comic as the writer reads it: its format says the shape this plan is written to (or none: the usual rules). */
const withStoryShape = (doc: ComicDoc, shape: StoryShapeId | undefined): ComicDoc => {
  if (doc.format.storyShape === shape) return doc;
  const { storyShape: _was, ...format } = doc.format;
  return { ...doc, format: shape ? { ...format, storyShape: shape } : format };
};

/**
 * How far this plan's length may land from the page count: not at all when anybody stated it (the Format panel, the
 * brief, these instructions, the chat), nor for a young creator. Never past the length an unasked comic may have.
 */
const planPageRange = (ctx: StudioContext, doc: ComicDoc, instructions?: string): PageRange | null => {
  // A plan they have already seen keeps its length when it is written again: it never creeps.
  if (doc.pages.length || doc.format.pageCountBy === 'person' || youngCreatorOf(ctx.caps)) return null;
  const b = doc.brief;
  // Newest first: the last length anybody said is the one that counts.
  const said = [instructions, ...doc.conversation.filter((m) => m.role === 'user').slice(-20).reverse().map((m) => m.text), doc.directorDraft?.idea, ...[...b.notes].reverse(), b.premise, b.logline];
  const stated = said.find((t) => t && statedPageCount(t) !== undefined);
  const target = Math.max(1, Math.round(doc.format.pageCount || 1));
  if (stated) {
    // "15-20 pages" is room the person gave: the plan may end anywhere in it. One number is that number.
    const range = statedPageRange(stated);
    const most = Math.min(MAX_PAGES, ctx.caps?.maxPages ?? MAX_PAGES);
    return range && target >= range.min && target <= range.max ? { min: range.min, max: Math.min(most, range.max) } : null;
  }
  return pageRangeAround(target, target <= UNASKED_MAX ? UNASKED_MAX : Math.min(MAX_PAGES, ctx.caps?.maxPages ?? MAX_PAGES));
};

/** What the Director is told when its plan is up on the plan card. */
const planCardNote = (gate: Gate | undefined): string =>
  gate ? ' The plan card is in your reply: its pages, the price and one Approve. Say the plan in one line and stop; never call render_pages for it, nothing is drawn until the user approves.' : '';

/** "Planned 6 pages: 1. Maya arrives (4 panels) · 2. …" — the tool result the director reads. */
export const planHeadline = (doc: ComicDoc, onlyIds?: string[]): string => {
  const pages = doc.pages.filter((p) => !onlyIds || onlyIds.includes(p.id));
  const lines = pages.slice(0, 40).map((p) => `${p.n}. ${clean(p.summary, 140) || '(no summary)'} (${plural(p.panels.length, 'panel')})`);
  return `${onlyIds ? 'Revised' : 'Planned'} ${plural(pages.length, 'page')}: ${lines.join(' · ')}`;
};

/**
 * Compatibility action: put a stored version back (`render_use`). The version keeps its own
 * meta, so a version made for another spec or shape stays "out of date" honestly; blocked or
 * quarantined versions are refused.
 */
function restoreRender(ctx: StudioContext, target: RenderTarget, path: string, opts: RunActionOptions, prices?: PriceBook): ActionOutcome {
  const doc = ctx.session.doc;
  if (!isObject(target) || typeof (target as { kind?: unknown }).kind !== 'string') throw badRequest('Unknown render target.');
  const render = getRender(doc, target);
  if (!render) throw badRequest('That image no longer exists.');
  if (isBusy(render)) throw new StudioError('BAD_REQUEST', 'Wait for the current drawing to finish before restoring a version.', { status: 409 });
  if (render.asset?.path === path) return { status: 'done', message: 'That version is already current.' };
  const key = renderTargetKey(target);
  const version: (AssetRef & Partial<VersionMeta>) | undefined =
    render.history.find((a) => a.path === path) ?? archiveOf(doc).find((a) => a.path === path && a.targetKey === key);
  if (!version) throw badRequest("That version isn't in this image's history.");
  if (!canServeToOwner(version)) {
    throw new StudioError('CONTENT_POLICY', "That version didn't pass the content check, so it can't be used.", { status: 422 });
  }
  commitAs(ctx, [{ op: 'render_use', target, path, at: Date.now() }], originOf(opts), 'Use version');
  void ctx.publishUrls([version.path]);
  // Truth about shape and freshness (bug 4:5 → 1:1: a restored square page used to look current).
  if (target.kind !== 'page' && target.kind !== 'cover') return { status: 'done', message: 'Restored that version.' };
  const after = ctx.session.doc;
  const want = after.format.pageAspect;
  const shapeOff = !aspectMatches(want, version.w, version.h);
  const stale = isTargetStale(after, target);
  if (!shapeOff && !stale) return { status: 'done', message: 'Restored that version.' };
  const got = aspectFromSize(version.w || 0, version.h || 0);
  const label = target.kind === 'cover' ? 'the cover' : `page ${findPage(after, target.id)?.n ?? '?'}`;
  const byok = spendIsByok(ctx.keys);
  const steps: NextStep[] = [];
  const notes: string[] = [];
  if (shapeOff) {
    notes.push(`note it's ${got}, your pages are ${want}`);
    const redraw: SpendAction = target.kind === 'cover' ? { type: 'render_cover' } : { type: 'render_pages', pageIds: [target.id], force: true };
    const usd = quoteOf(after, redraw, byok, prices);
    steps.push(
      { label: `Fit to ${want} (Free)`, action: { type: 'fit_render', target, mode: 'auto' }, usd: 0 },
      { label: `Switch book to ${got} (Free)`, action: { type: 'patch', ops: [{ op: 'format', patch: { pageAspect: got } }] }, usd: 0 },
      { label: `Redraw at ${want}`, action: { ...redraw, quotedUsd: usd }, usd }
    );
  }
  if (stale) notes.push(`it was drawn for an earlier version of ${label}, so it no longer matches`);
  const message = `Restored ${label} — ${notes.join('; ')}.`;
  deliver(ctx, opts, message, [], steps);
  return { status: 'done', message, ...(steps.length ? { nextSteps: steps } : {}) };
}

/**
 * Re-lay the balloons on a page — always FREE: the stored QC (measured panel boxes, faces and
 * speakers' heads) or the panel blueprint places them with the shared engine (lettering.md
 * §6.6), no image load, no AI call. Balloons the user placed (pinned) or locked stay put.
 * `useVision` is the legacy alias of the paid re-check: it becomes a `recheck_page` spend that
 * always shows its quote first (never an ungated paid call).
 */
async function relayoutBalloons(ctx: StudioContext, pageId: string, opts: RunActionOptions, flags: { useVision?: boolean } = {}): Promise<StartedAction> {
  const doc = ctx.session.doc;
  const page = typeof pageId === 'string' ? findPage(doc, pageId) : undefined;
  if (!page) throw badRequest('That page is no longer in the plan.');
  if (flags.useVision) return startSpend(ctx, { type: 'recheck_page', pageId: page.id }, { ...opts, confirmed: false, forceGate: 'policy' });
  const end = activity(ctx, `Placing page ${page.n}'s balloons`, 'free');
  try {
    // A low score is already visible on the page's QC report; no extra message.
    await letterPage(ctx, page.id, null, ctx.session.abort.signal, () => undefined, opts?.origin === 'director' ? {} : { undoLabel: `place page ${page.n}'s balloons` });
    end(true);
  } catch (err) {
    end(false);
    throw err;
  }
  const measured = !!(page.render.asset && page.render.qc?.panelBoxes?.length);
  return finished({
    status: 'done',
    message: `Re-laid out the balloons on page ${page.n} (free — no AI call${measured ? ', placed around the art the page check measured' : ', placed from the panel layout'}).`
  });
}

// ── Patch validation ─────────────────────────────────────────────────────────

/** Free text as it enters the doc: no NUL or lone surrogate (jsonb — see sanitize/text.ts), trimmed, clipped without splitting a pair. */
const str = (v: unknown, max = TEXT_LIMIT): string | undefined => (typeof v === 'string' ? enteredText(v, max) : undefined);
const strList = (v: unknown, maxItems = 40, max = 400): string[] | undefined =>
  Array.isArray(v) ? v.map((x) => str(x, max)).filter((x): x is string => !!x).slice(0, maxItems) : undefined;
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined);
const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined;

/** A field sanitizer's "drop this key, keep the rest of the edit" answer (an unknown value is never stored). */
const DROP: unique symbol = Symbol('drop');
/**
 * A field sanitizer's "unset this optional field" answer. Contract R4: the Undo inverse of a FIRST edit sends
 * null for a key that was absent before (a first logline, turn hook, role, kind…). It goes back to absent
 * (undefined: never stored, so spec hashes match the ones before the edit) instead of failing the whole Undo.
 */
const CLEAR: unique symbol = Symbol('clear');
/** An optional field: null clears it (R4); any other value goes through `fn`. Never for a required field. */
const clearable =
  (fn: (v: unknown) => unknown) =>
  (v: unknown): unknown =>
    v === null ? CLEAR : fn(v);

/**
 * PUB-1: a cover patch's design keys. The kicker (≤ 40), badge (≤ 12) and byline (≤ 60) are words drawn over any cover; the title style
 * holds the masthead preset (an id from shared/comic/lettering/masthead.ts), the title block (snapped to a third by the
 * Publish sheet) and the title and tagline styles (sanitized like any lettering style; no Pro face from a client).
 * A handmade book's cover is the child's own and is never altered: these keys are refused on it.
 */
const coverDesignSanitizers = (doc: ComicDoc): Record<string, (v: unknown) => unknown> => {
  const notHandmade = (fn: (v: unknown) => unknown) => (v: unknown) => {
    if (doc.handmade) throw badRequest('A handmade book keeps its cover exactly as drawn.');
    return fn(v);
  };
  return {
    kicker: notHandmade(
      clearable((v) => {
        if (typeof v !== 'string') throw badRequest('Invalid kicker.');
        if (Array.from(v.trim()).length > RELEASE_LIMITS.kickerChars) throw badRequest(`The line above the title can be up to ${RELEASE_LIMITS.kickerChars} characters.`);
        return normalizeKicker(v) ?? CLEAR;
      })
    ),
    badge: notHandmade(
      clearable((v) => {
        if (isObject(v) && typeof v.text === 'string' && Array.from(v.text.trim()).length > RELEASE_LIMITS.badgeChars) throw badRequest(`A badge can be up to ${RELEASE_LIMITS.badgeChars} characters.`);
        const badge = normalizeCoverBadge(v);
        if (!badge) throw badRequest('A badge is a few words, like “No. 2”.');
        return badge;
      })
    ),
    byline: notHandmade(
      clearable((v) => {
        if (typeof v !== 'string') throw badRequest('Invalid byline.');
        return bookName(storableText(v)) ?? CLEAR;
      })
    ),
    titleStyle: notHandmade(
      clearable((v) => {
        if (!isObject(v)) throw badRequest('Invalid cover title style.');
        const out: CoverTitleStyle = {};
        if (v.preset !== undefined) {
          if (!isMastheadPreset(v.preset)) throw badRequest('That title look isn’t one the studio knows.');
          out.preset = v.preset;
        }
        if (v.box !== undefined) {
          const b = v.box;
          const box = isObject(b) ? { x: num(b.x, 0, 0.9), y: num(b.y, 0, 0.95), w: num(b.w, 0.1, 1), h: num(b.h, 0.04, 0.6) } : null;
          if (!box || box.x === undefined || box.y === undefined || box.w === undefined || box.h === undefined) throw badRequest('Invalid title position.');
          out.box = { x: box.x, y: box.y, w: Math.min(box.w, 1 - box.x), h: Math.min(box.h, 1 - box.y) };
        }
        for (const key of ['title', 'tagline'] as const) {
          if (v[key] === undefined) continue;
          const style = sanitizeLetterStylePatch(v[key]);
          if (style) out[key] = style;
        }
        if (v.taglineY !== undefined) {
          const y = num(v.taglineY, 0, 0.95);
          if (y === undefined) throw badRequest('Invalid tagline position.');
          out.taglineY = y;
        }
        return out;
      })
    )
  };
};

/**
 * Copy only the listed keys whose sanitizer accepts the value; throws when a present key is invalid,
 * except a sanitizer that answers DROP (that key is left out and the rest of the edit still applies)
 * or CLEAR (the key is unset).
 */
/** `index` on a line op (contract §5.4): absent, or an integer ≥ 0 — anything else rejects the batch. */
const lineIndex = (v: unknown): number | undefined => {
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw badRequest('Invalid line: index.');
  return v;
};

const jsonBytes = (v: unknown): number => {
  try {
    return JSON.stringify(v ?? null).length;
  } catch {
    return Infinity;
  }
};

/**
 * A line's per-balloon style from a client `line` patch (contract §5.4: sanitizeLetterStylePatch, ≤ 2 KB
 * before and after the merge with the line's current style). Nothing valid in it → the key is dropped. The Pro text
 * keys and ids pass only while PRO_EDIT_OPS_PATCHABLE is on (PE-LETTER's allowPro; collisions B-3).
 */
const lineStylePatch = (v: unknown, current: LetterStylePatch | undefined): LetterStylePatch | typeof DROP | undefined => {
  if (!isObject(v)) return undefined;
  if (jsonBytes(v) > LINE_STYLE_MAX_BYTES) throw badRequest('That balloon style is too large.');
  const style = sanitizeLetterStylePatch(v, { allowPro: PRO_EDIT_OPS_PATCHABLE });
  if (!style) return DROP;
  if (jsonBytes(mergeStylePatch(current, style)) > LINE_STYLE_MAX_BYTES) throw badRequest('That balloon style is too large.');
  return style;
};

const pick = (raw: unknown, spec: Record<string, (v: unknown) => unknown>, what: string): Record<string, unknown> => {
  if (!isObject(raw)) throw badRequest(`Invalid ${what}.`);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.prototype.hasOwnProperty.call(spec, key)) continue;
    const fn = spec[key];
    if (value === undefined) continue;
    const v = fn(value);
    if (v === DROP) continue;
    if (v === CLEAR) {
      out[key] = undefined;
      continue;
    }
    if (v === undefined) throw badRequest(`Invalid ${what}: ${key}.`);
    out[key] = v;
  }
  return out;
};

/** Character.likeness values a client may set (contract §5.4; absent = 'auto'). */
const CAST_LIKENESS: readonly NonNullable<Character['likeness']>[] = ['auto', 'sheet_only', 'sheet_and_photo'];
/** Character.count: 1 = a single being, 2–12 = a group drawn as one identity class ("three ducklings"). */
const CAST_COUNT_MAX = 12;
/** Non-human look lines (doc.ts CharacterLook.species / markings: ≤ 120). */
const LOOK_LINE_FIELDS = new Set<string>(['species', 'markings']);
const LOOK_LINE_MAX = 120;

/**
 * Look text as stored: C0/C1 control characters and lone surrogates removed (Postgres jsonb rejects
 * \u0000 and unpaired surrogates; a clip never splits a pair), trimmed, clipped. ZWJ/ZWNJ and combining
 * marks stay (Telugu, Hindi). `oneLine` (species, markings) also turns tabs/newlines into one space.
 */
const lookText = (v: unknown, max: number, oneLine: boolean): string | undefined => {
  if (typeof v !== 'string') return undefined;
  let s = v
    .replace(/[\u0000-\u0008\u000E-\u001F\u007F-\u009F]/g, '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  s = (oneLine ? s.replace(/\s+/g, ' ') : s.replace(/[\u000B\u000C]/g, ' ')).trim().slice(0, max);
  if (/[\uD800-\uDBFF]$/.test(s)) s = s.slice(0, -1);
  return s.trim();
};

export const sanitizeFormatPatch = (raw: unknown): Partial<Format> =>
  pick(
    raw,
    {
      kind: (v) => oneOf(v, COMIC_KINDS),
      pageCount: (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(40, Math.max(1, Math.round(v))) : undefined),
      pageAspect: (v) => oneOf(v, ASPECT_RATIOS),
      panelsPerPage: (v) => (v === 'auto' ? 'auto' : typeof v === 'number' && Number.isFinite(v) ? Math.min(9, Math.max(1, Math.round(v))) : undefined),
      readingDirection: (v) => oneOf(v, ['ltr', 'rtl'] as const),
      lettering: (v) => oneOf(v, LETTERING_MODES),
      colorMode: (v) => oneOf(v, COLOR_MODES),
      language: (v) => (typeof v === 'string' && /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(v.trim()) ? v.trim() : undefined),
      // Composed pages (page-compositions.md): the family the Director lays pages out in and how much it varies them.
      // null clears them: the Undo of a book's first family (its inverse, undo.ts prevValues).
      layoutFamily: (v) => (v === null ? CLEAR : oneOf(v, LAYOUT_FAMILY_IDS)),
      layoutVariety: (v) => (v === null ? CLEAR : oneOf(v, LAYOUT_VARIETIES)),
      // Story shapes: picked by the person (null = the story decides again). The next plan is paced to it.
      storyShape: (v) => (v === null ? CLEAR : oneOf(v, STORY_SHAPE_IDS)),
      storyShapeBy: (v) => (v === null ? CLEAR : oneOf(v, ['person'] as const)),
      pageCountBy: (v) => (v === null ? CLEAR : oneOf(v, ['person'] as const))
    },
    'format'
  ) as Partial<Format>;

export const sanitizeSettingsPatch = (raw: unknown): Partial<Settings> => {
  const out = pick(
    raw,
    {
      quality: (v) => oneOf(v, QUALITY_TIERS),
      confirm: (v) => oneOf(v, CONFIRM_POLICIES),
      bigSpendUsd: (v) => num(v, 0, 1000),
      budgetUsd: (v) => (v === null ? null : num(v, 0, 100_000)),
      imageModelOverride: (v) =>
        v === null || v === '' ? null : typeof v === 'string' && IMAGE_MODELS.some((m) => m.id === v && m.lifecycle !== 'deprecated') ? v : undefined,
      // The Undo of a picked model puts the studio's own step back in place again (stepBack.ts).
      imageModelStepBack: (v) => {
        if (v === null) return null;
        const back = isObject(v) ? (v as { model?: unknown; tiers?: unknown }) : {};
        const tiers = QUALITY_TIERS.filter((t) => Array.isArray(back.tiers) && back.tiers.includes(t));
        return typeof back.model === 'string' && isEverydayImageModel(back.model) && tiers.length ? { model: back.model, tiers } : undefined;
      },
      reviewFirstRender: (v) => (typeof v === 'boolean' ? v : undefined),
      // How the Director talks in this comic (simple-creation.md); null = Automatic again.
      voice: (v) => (v === null ? null : oneOf(v, VOICE_CHOICES)),
      // The Director's notes (dr-eye): dismissed, snoozed and muted notes; null (an Undo of the first) clears it.
      notes: (v) => (v === null ? null : normalizeNoteQuiet(v) ?? null)
    },
    'settings'
  );
  // null clears an optional setting.
  if (out.budgetUsd === null || out.budgetUsd === 0) out.budgetUsd = undefined;
  if (out.imageModelOverride === null) out.imageModelOverride = undefined;
  // It says whose choice the model beside it was, so it never travels alone.
  if (out.imageModelStepBack === null || !('imageModelOverride' in out)) delete out.imageModelStepBack;
  if (out.voice === null) out.voice = undefined;
  if (out.notes === null) out.notes = undefined;
  return out as Partial<Settings>;
};

/**
 * A client/tool look patch: only LOOK_FIELDS, strings only (anything else is dropped), control characters
 * stripped. summary ≤ 600, species / markings one line ≤ 120, the rest ≤ 300. '' clears a field.
 */
export const sanitizeLook = (raw: unknown): Record<string, string> | undefined => {
  if (!isObject(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const key of LOOK_FIELDS) {
    const line = LOOK_LINE_FIELDS.has(key);
    const v = lookText(raw[key], key === 'summary' ? 600 : line ? LOOK_LINE_MAX : 300, line);
    if (v !== undefined) out[key] = v;
  }
  return out;
};

/**
 * A client `character` look patch: sanitizeLook, plus `null` = "this field was not set" (contract R4: the Undo
 * inverse of a first species / markings / hair … sends null). It clears the key (undefined, never stored, so the
 * page spec hash is the one before the edit) instead of being ignored, which left the field set after Undo.
 * `summary` is always present and never cleared.
 */
const clientLook = (raw: unknown): Record<string, string | undefined> | undefined => {
  const out: Record<string, string | undefined> | undefined = sanitizeLook(raw);
  if (!out || !isObject(raw)) return out;
  for (const key of LOOK_FIELDS) if (key !== 'summary' && raw[key] === null) out[key] = undefined;
  return out;
};

const ARCHIVE_ONLY_KEYS = ['targetKey', 'archivedAt', 'starred', 'balloons'] as const;
const META_KEYS = ['specHash', 'qc', 'costUsd', 'resolution', 'aspect', 'jobHash', 'origin', 'note', 'parentPath', 'continuityPath', 'refPaths', 'paperless'] as const;

/** An asset as a plain reference: version/archive bookkeeping stripped (refs carry no render meta). */
const asPlainRef = (a: AssetRef): AssetRef => {
  const copy = { ...a } as AssetRef & Record<string, unknown>;
  const archived = typeof copy.targetKey === 'string';
  for (const k of ARCHIVE_ONLY_KEYS) delete copy[k];
  for (const k of META_KEYS) delete copy[k];
  // An archive entry's `label` is a display name ("Page 3"), not a RefLabel.
  if (archived) delete copy.label;
  return copy;
};

/**
 * Asset refs a client may set (refs, style board): any image the project already owns —
 * renders, versions, archive, trash, uploads (`collectAssetPaths` scope, so the Media bin's
 * "Use as reference" works) — never a foreign path, never a blocked or quarantined image.
 */
const knownAssets = (doc: ComicDoc) => {
  const known = new Map<string, AssetRef>();
  mapAssetRefs(doc, (a) => {
    if (a?.path && !known.has(a.path) && canServeToOwner(a)) known.set(a.path, asPlainRef(a));
    return a;
  });
  return known;
};

/**
 * A path this project wrote itself (u/<user>/p/<project>/{ref,img}/<id>.<ext>) — never a size
 * variant, a quarantine (q/) or publication (pub/) copy, never another user's or project's.
 * Contract §5.4 restore paths: Undo of character_remove / place_remove re-creates the entity with
 * its photos, which no longer appear in the doc (collectAssetPaths) once it was removed.
 */
export const isOwnProjectAssetPath = (path: unknown, userId: string | undefined, projectId: string | undefined): path is string => {
  if (typeof path !== 'string' || !userId || !projectId || path.length > 512 || path.includes('..')) return false;
  const m = /^u\/([^/]+)\/p\/([^/]+)\/(?:ref|img)\/([A-Za-z0-9_-]{1,80})\.(?:webp|png|jpe?g)$/.exec(path);
  return !!m && m[1] === userId && m[2] === projectId && !/_w\d{2,4}$/.test(m[3]);
};

/**
 * A restored ref rebuilt by the server: client-sent safety/hash/meta are dropped. It is always an
 * UPLOAD — in a ref list and as a sheet render alike: the client's "generated" can't be proven for a
 * path the doc no longer holds (an attachment in img/ would otherwise come back as a trusted sheet) —
 * so the job runner's lazy check (uncheckedRefs walks refs AND sheets) reads it before its first use
 * as a reference (safety.md §3.2).
 */
const restoredRef = (item: unknown, path: string, now: number): AssetRef => {
  const raw = isObject(item) ? item : {};
  const dim = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 20_000 ? Math.round(v) : undefined);
  const w = dim(raw.w);
  const h = dim(raw.h);
  const label = typeof raw.label === 'string' && (REF_LABELS as readonly string[]).includes(raw.label) ? raw.label : undefined;
  const note = clean(raw.note, 140);
  return {
    path,
    source: 'upload',
    at: now,
    ...(w && h ? { w, h } : {}),
    ...(label ? { label } : {}),
    ...(note ? { note } : {})
  } as AssetRef;
};

/**
 * The client's own copy says this image didn't pass the content check (blocked or quarantined): it
 * never comes back through a restore. Trusting that claim can only keep an image OUT, never let one in.
 */
const reportedBlocked = (item: unknown): boolean =>
  isObject(item) && isObject(item.safety) && !canServeToOwner({ safety: item.safety as unknown as SafetyVerdict });

type RestoreScope = { userId?: string; projectId: string; now: number; blocked: Set<string> };

/** An own-project path that may come back: never one the doc knows as blocked or quarantined. */
const restorable = (path: unknown, restore?: RestoreScope): path is string =>
  !!restore && isOwnProjectAssetPath(path, restore.userId, restore.projectId) && !restore.blocked.has(path);

const assetList = (known: Map<string, AssetRef>, restore?: RestoreScope) => (v: unknown): AssetRef[] | undefined => {
  if (!Array.isArray(v) || v.length > 12) return undefined;
  const out: AssetRef[] = [];
  for (const item of v) {
    const path = isObject(item) ? item.path : item;
    const ref = typeof path === 'string' ? known.get(path) : undefined;
    if (ref) {
      out.push(ref);
      continue;
    }
    // Not in the doc any more: only this project's own objects come back (Undo of a removal), rebuilt.
    if (restorable(path, restore)) {
      // A photo the client itself knew as blocked stays out; the rest of the undo still applies.
      if (!reportedBlocked(item)) out.push(restoredRef(item, path, restore.now));
      continue;
    }
    return undefined;
  }
  return out;
};

/** Undo of a removed edition (undo.ts): its `edition` op first, then only that language's lines, titles and balloons. */
const isEditionRestoreBatch = (ops: unknown[]): boolean => {
  const [first, ...rest] = ops;
  if (!isObject(first) || first.op !== 'edition' || first.patch === null || typeof first.lang !== 'string') return false;
  return rest.every((o) => isObject(o) && (o.op === 'translation' || o.op === 'edition_text' || o.op === 'edition_balloon') && o.lang === first.lang);
};

/**
 * Validate a client `patch` action. Only CLIENT_PATCHABLE_OPS are accepted; each op is
 * re-built from known keys with bounded values; anything structurally wrong rejects the
 * whole batch (BAD_REQUEST) so a half-applied edit never happens.
 */
export function sanitizePatchOps(doc: ComicDoc, ops: unknown, sanitizeCtx?: SanitizeCtx): DocOp[] {
  if (!Array.isArray(ops) || !ops.length) throw badRequest('Nothing to change.');
  // Undoing a removed edition sends its `edition` op and then one op per line, title and balloon of that
  // language (an all-translation batch is the same undo from before titles and balloons): longer than any edit.
  const editionRestore = ops.every((o) => isObject(o) && o.op === 'translation') || isEditionRestoreBatch(ops);
  if (ops.length > (editionRestore ? MAX_TRANSLATION_PATCH_OPS : MAX_PATCH_OPS)) throw badRequest('Too many changes at once.');
  const known = knownAssets(doc);
  // Photos of a removed character/place/style come back only from this project's own storage lanes.
  const restore: RestoreScope | undefined = sanitizeCtx?.userId
    ? { userId: sanitizeCtx.userId, projectId: doc.id, now: sanitizeCtx.now ?? Date.now(), blocked: blockedPaths(doc) }
    : undefined;
  const castIds = new Set(doc.cast.map((c) => c.id));
  const placeIds = new Set(doc.places.map((p) => p.id));
  // Characters/places created earlier in the same batch count as existing.
  const out: DocOp[] = [];
  // The doc as the batch builds it, for feature ops that need an earlier op of the same batch: Undo of a
  // removed edition re-creates it and then restores its lines (contract §6), which must find it existing.
  let working = doc;
  // Your drawings lead (style-from-drawings.md): a batch that files drawings to Style and makes them lead in one tap (a
  // Picked card's "Draw like this", the composer's "Use my drawings", the tile's Undo) lets its style_lead see them; any
  // other batch is today's.
  const leadInBatch = ops.some((o) => isObject(o) && o.op === 'style_lead');
  // The saved lettering styles as the batch builds them, for a `line {styleId}` (Pro Edit, C-9): "Save as style…" saves
  // a style and links the line in one batch, and the undo of a delete saves it again before relinking. letter_style
  // itself stays off `working` (PE-SERVER wave note 7: its re-assert compares against the stored look).
  let named = doc.letterStyle?.named;
  // Line ids per panel as the batch moves, creates and deletes them (seeded from the doc on first touch):
  // several `line_move`s into one panel must not push it past DOC_LIMITS.linesPerPanel — the session's
  // limit pass counts `line` creates only.
  const panelLines = new Map<string, Set<string>>();
  const linesIn = (p: Page, panel: Page['panels'][number]): Set<string> => {
    const key = `${p.id}/${panel.id}`;
    let set = panelLines.get(key);
    if (!set) {
      set = new Set(panel.lines.map((l) => l.id));
      panelLines.set(key, set);
    }
    return set;
  };
  for (const raw of ops) {
    if (!isObject(raw) || typeof raw.op !== 'string') throw badRequest('Invalid change.');
    const kind = raw.op as DocOp['op'];
    if (!CLIENT_PATCHABLE_OPS.has(kind)) throw badRequest(`“${kind}” can't be changed directly.`);
    // PUB-2: a series changes only its words and settings (sets/guard.ts), never pages, cast or look.
    refuseSetDoc(doc, kind);
    const id = (v: unknown, what: string) => {
      if (typeof v !== 'string' || !SAFE_ID.test(v)) throw badRequest(`Invalid ${what} id.`);
      return v;
    };
    // Pages and panels as this batch has them by now: a split makes its new page first, then fills it. One the batch has
    // already taken out is still known, so an op left over for it changes nothing instead of failing the save.
    const page = (pageId: unknown) => {
      const p = findPage(working, id(pageId, 'page')) ?? findPage(doc, pageId as string);
      if (!p) throw badRequest('That page is no longer in the plan.');
      return p;
    };
    const panelOf = (p: Page, panelId: unknown) => {
      const wanted = id(panelId, 'panel');
      const panel = p.panels.find((x) => x.id === wanted) ?? findPage(doc, p.id)?.panels.find((x) => x.id === wanted);
      if (!panel) throw badRequest('That panel is no longer on the page.');
      return panel;
    };
    switch (kind) {
      case 'brief': {
        const patch = pick(
          raw.patch,
          {
            title: (v) => str(v, 200),
            logline: clearable((v) => str(v, 600)),
            premise: clearable((v) => str(v, 4000)),
            genre: clearable((v) => str(v, 120)),
            tone: clearable((v) => str(v, 200)),
            audience: clearable((v) => str(v, 200)),
            setting: clearable((v) => str(v, 1000)),
            themes: clearable((v) => strList(v, 12, 120)),
            notes: (v) => strList(v, 40, 500)
          },
          'brief'
        );
        if (patch.title === '') delete patch.title;
        out.push({ op: 'brief', patch });
        break;
      }
      case 'note_add': {
        const text = str(raw.text, 500);
        if (!text) throw badRequest('Invalid note.');
        out.push({ op: 'note_add', text });
        break;
      }
      case 'format': {
        const patch = sanitizeFormatPatch(raw.patch);
        // A book's first page family turns page layouts on for it (page-compositions.md § 11): with them off for the
        // account, only a family change on a book that already has one, or clearing it (an Undo), passes.
        if (patch.layoutFamily && !working.format.layoutFamily && !composedLayoutsOn(sanitizeCtx?.caps)) throw new StudioError('FORBIDDEN', 'Page layouts are not on for this account yet.', { status: 403 });
        // A page count the person sets is the one their plan lands on (Story shapes: an unstated one has some leeway).
        // With pages there already it is an Undo putting the count back, not a choice.
        if (patch.pageCount !== undefined && !working.pages.length && !('pageCountBy' in patch) && planFlagOn('shapes', sanitizeCtx?.caps?.admin === true)) patch.pageCountBy = 'person';
        out.push({ op: 'format', patch });
        break;
      }
      case 'settings': {
        const patch = sanitizeSettingsPatch(raw.patch);
        // models.md §3.4 item 5: imageModelOverride is a pre-lock preference only (409 MODEL_LOCKED after the lock).
        assertSettingsPatchAllowed(doc, patch);
        // People on DreamStream's allowance cannot turn approvals off (Settings never offers it to them).
        if (patch.confirm === 'never' && sanitizeCtx && costViewFor(sanitizeCtx.caps).governed) throw new StudioError('FORBIDDEN', NEVER_ASK_GOVERNED_TEXT, { status: 403 });
        if (patch.confirm === 'never' && sanitizeCtx?.caps?.youngCreator === true) throw new StudioError('FORBIDDEN', NEVER_ASK_YOUNG_TEXT, { status: 403 });
        out.push({ op: 'settings', patch });
        break;
      }
      case 'source': {
        // The script is kept as typed (line breaks, spacing); only what jsonb rejects goes, and the clip never splits a pair.
        const patch = pick(raw.patch, { script: clearable((v) => (typeof v === 'string' ? clipText(storableText(v), LONG_TEXT_LIMIT) : undefined)) }, 'source');
        out.push({ op: 'source', patch: { ...patch, updatedAt: Date.now() } });
        break;
      }
      case 'style': {
        const patch = pick(
          raw.patch,
          {
            status: (v) => oneOf(v, ['empty', 'drafted', 'locked'] as const),
            name: clearable((v) => str(v, 80)),
            spec: clearable((v) => str(v, 2000)),
            palette: clearable((v) => strList(v, 8, 40)),
            linework: clearable((v) => str(v, 300)),
            avoid: clearable((v) => strList(v, 12, 120)),
            presetId: (v) => (v === null ? null : typeof v === 'string' && getStylePreset(v) ? v : undefined),
            chosen: clearable((v) => (typeof v === 'boolean' ? v : DROP)),
            refs: assetList(known, restore),
            board: (v) => (v === null ? null : assetList(known)([v])?.[0])
          },
          'style'
        );
        if (patch.presetId === null) patch.presetId = undefined;
        if (patch.board === null) patch.board = undefined;
        out.push({ op: 'style', patch: patch as Partial<StyleBible> });
        break;
      }
      case 'character': {
        const charId = id(raw.id, 'character');
        const patch = pick(
          raw.patch,
          {
            name: (v) => str(v, 80) || undefined,
            role: clearable((v) => str(v, 200)),
            tier: (v) => oneOf(v, CAST_TIERS),
            look: clientLook,
            personality: clearable((v) => str(v, 1000)),
            voice: clearable((v) => str(v, 600)),
            refs: assetList(known, restore),
            // Cast details (the board's kind / group / likeness pickers, and Undo of character_remove, which
            // re-creates the whole entity). An unknown value is dropped, never stored; the rest of the edit applies.
            // null (the Undo inverse of a first kind / count / likeness) unsets it: person / single / 'auto'.
            kind: clearable((v) => oneOf(v, CAST_KINDS) ?? DROP),
            count: clearable((v) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= CAST_COUNT_MAX ? v : DROP)),
            likeness: clearable((v) => oneOf(v, CAST_LIKENESS) ?? DROP),
            sheet: (v) => restoredSheet(v, known, restore)
          },
          'character'
        );
        if (!castIds.has(charId) && !patch.name) throw badRequest('A new character needs a name.');
        // A sheet comes back only with a re-created character (Undo of a removal), never over a live one.
        if (castIds.has(charId)) delete patch.sheet;
        const created = !castIds.has(charId);
        castIds.add(charId);
        out.push({ op: 'character', id: charId, patch: patch as Partial<Character> });
        // A character this batch creates exists for the feature ops after it ("Who's this?" → a new name, in one patch).
        if (created) working = applyOp(working, { op: 'character', id: charId, patch: patch as Partial<Character> });
        break;
      }
      case 'character_remove':
        out.push({ op: 'character_remove', id: id(raw.id, 'character') });
        break;
      case 'place': {
        const placeId = id(raw.id, 'place');
        const patch = pick(
          raw.patch,
          { name: (v) => str(v, 80) || undefined, look: (v) => str(v, 1500), refs: assetList(known, restore), sheet: (v) => restoredSheet(v, known, restore) },
          'location'
        );
        if (!placeIds.has(placeId) && !patch.name) throw badRequest('A new location needs a name.');
        if (placeIds.has(placeId)) delete patch.sheet;
        placeIds.add(placeId);
        out.push({ op: 'place', id: placeId, patch: patch as Partial<Place> });
        break;
      }
      case 'place_remove':
        out.push({ op: 'place_remove', id: id(raw.id, 'place') });
        break;
      case 'page': {
        const p = page(raw.id);
        const patch = pick(
          raw.patch,
          {
            summary: (v) => str(v, 1000),
            layout: (v) => str(v, 1000),
            turnHook: clearable((v) => str(v, 500)),
            // Reader look: chapter openers ("" or null clears; the safety patch screen reads the text).
            chapterTitle: (v) => (v === null || v === '' ? null : str(v, DOC_LIMITS.chapterTitleChars) || undefined),
            // VIS-3 (Point and say): the page's pins as a whole list; [] or null clears them (sanitize/pins.ts).
            pins: clearable((v) => {
              const pins = sanitizePins(v, p);
              return pins && !pins.length ? CLEAR : pins;
            }),
            // PUB-4: the note for readers under this page (one paragraph, ≤ 280; null or '' clears it). The batch-wide
            // screen reads it and the publish gate checks it again while the Extras notes are on (publishableText).
            readerNote: (v) => (v === null || v === '' ? null : normalizeReaderNote(v) ?? undefined)
          },
          'page'
        );
        out.push({ op: 'page', id: p.id, patch });
        break;
      }
      case 'panel': {
        const p = page(raw.pageId);
        const panel = panelOf(p, raw.id);
        const patch = pick(
          raw.patch,
          {
            size: (v) => oneOf(v, PANEL_SIZES),
            shot: (v) => oneOf(v, SHOT_TYPES),
            angle: clearable((v) => str(v, 200)),
            action: (v) => str(v, 2000),
            castIds: (v) => (Array.isArray(v) && v.length <= 12 && v.every((x) => typeof x === 'string' && castIds.has(x)) ? [...new Set(v as string[])] : undefined),
            placeId: (v) => (v === null || v === '' ? null : typeof v === 'string' && placeIds.has(v) ? v : undefined),
            mood: clearable((v) => str(v, 200)),
            // Ship 2 (pro plan §5.3): the panel's direction (lens, staging, off-panel voices), normalized; text through
            // safeText (softened in safe mode); null — or nothing valid left — clears it (null travels on the wire, so
            // client and server clear it alike). A frame never moves through `panel` (page_frames carries its lettering).
            direction: (v) => (v === null ? null : sanitizeDirection(v, { cast: [...castIds].map((cid) => ({ id: cid }) as Character) }, sanitizeCtx ?? defaultSanitizeCtx(doc), p) ?? null),
            // VIS-1: what the person set by hand in the Panel sheet (only camera / mood / people, only true); null or an
            // empty set clears it. Never hashed, never published (docs/features/direct.md).
            userSet: clearable((v) => panelUserSetOf(v) ?? CLEAR)
          },
          'panel'
        );
        if (patch.placeId === null) patch.placeId = undefined;
        out.push({ op: 'panel', pageId: p.id, id: panel.id, patch });
        break;
      }
      case 'line': {
        const p = page(raw.pageId);
        const panel = panelOf(p, raw.panelId);
        const lineId = id(raw.id, 'line');
        if (raw.patch === null) {
          linesIn(p, panel).delete(lineId);
          out.push({ op: 'line', pageId: p.id, panelId: panel.id, id: lineId, patch: null });
          break;
        }
        linesIn(p, panel).add(lineId);
        const existing = panel.lines.find((l) => l.id === lineId);
        const patch = pick(
          raw.patch,
          {
            kind: (v) => oneOf(v, LINE_KINDS),
            speakerId: (v) => (v === null || v === '' ? null : typeof v === 'string' && castIds.has(v) ? v : undefined),
            // Balloon text as typed (no trim: the editor owns spacing), jsonb-safe, clipped without splitting a pair.
            text: (v) => (typeof v === 'string' ? clipText(storableText(v), 600) : undefined),
            // The line's own lettering style rides a create (⌘D, Undo of a delete) and merges on an update, as in
            // line_style merge mode; null clears it. Dropping it here made every such line lose its look on save.
            style: (v) => (v === null ? null : lineStylePatch(v, existing?.style)),
            // A saved style link (Pro field, C-9; PE-SERVER wave note 3): with PRO_EDIT_OPS_PATCHABLE on, an id naming a
            // saved style (this batch's saves included) or re-asserting the line's own is kept and null unlinks; any
            // other id, and every styleId while the switch is off, is dropped as before (the merge keeps the stored one).
            styleId: (v) => {
              const kept = lineStyleIdOf({ letterStyle: { ...(working.letterStyle ?? DEFAULT_LETTERING), named } }, v, existing?.styleId);
              return kept === undefined ? DROP : kept === null ? CLEAR : kept;
            },
            noTranslate: (v) => (typeof v === 'boolean' ? v : undefined),
            // Handmade Books: the book's words a line letters (a split balloon keeps each half bound); never its text.
            src: (v) => lineSrcOf(v) ?? DROP
          },
          'line'
        );
        if (patch.speakerId === null) patch.speakerId = undefined;
        const kindAfter = (patch.kind as LineKind | undefined) || existing?.kind || 'speech';
        if (!SPOKEN_KINDS.has(kindAfter) && 'speakerId' in patch) patch.speakerId = undefined;
        // Where a NEW line goes (Undo of a delete, a duplicate right after its original); applyOp ignores it on an update.
        const index = lineIndex(raw.index);
        const clean: DocOp = { op: 'line', pageId: p.id, panelId: panel.id, id: lineId, patch, ...(index === undefined ? {} : { index }) };
        out.push(clean);
        // A line this batch creates (Undo of a delete) exists for the feature ops after it: its translations and
        // edition balloons come back in the same batch instead of failing it with "That line no longer exists."
        const stored = findPage(doc, p.id)?.panels.find((x) => x.id === panel.id)?.lines.some((l) => l.id === lineId);
        if (!stored) working = applyOp(working, clean);
        break;
      }
      case 'line_move': {
        // "Move to panel N": the line travels whole (its translations, review state and edition balloons stay),
        // so the only checks are that everything named exists and that the new panel has room.
        const p = page(raw.pageId);
        const lineId = id(raw.id, 'line');
        // Where the line is NOW in this batch (an earlier op may have moved, created or deleted it).
        const from = p.panels.find((x) => linesIn(p, x).has(lineId));
        if (!from) throw badRequest('That line is no longer on the page.');
        const target = panelOf(p, raw.toPanelId);
        if (target.id !== from.id) {
          const into = linesIn(p, target);
          if (into.size >= DOC_LIMITS.linesPerPanel) {
            throw badRequest(`Panel ${target.n} already has ${DOC_LIMITS.linesPerPanel} lines — move the line to another panel.`);
          }
          linesIn(p, from).delete(lineId);
          into.add(lineId);
        }
        const index = lineIndex(raw.index);
        out.push({ op: 'line_move', pageId: p.id, id: lineId, toPanelId: target.id, ...(index === undefined ? {} : { index }) });
        break;
      }
      case 'balloons': {
        const p = page(raw.pageId);
        if (!Array.isArray(raw.balloons) || raw.balloons.length > 80) throw badRequest('Invalid balloons.');
        // Lines as the batch has built them (an undo that re-adds a removed panel restores its balloons right after).
        const lineIds = new Set((findPage(working, p.id) ?? p).panels.flatMap((x) => x.lines.map((l) => l.id)));
        // The array REPLACES the page's balloons, so links are checked against the new array (in order):
        // a link that would close a cycle with an earlier balloon of the same array is dropped.
        const linked = new Map<string, string>();
        const balloons = raw.balloons.map((item) => {
          const balloon = sanitizeBalloon(item, lineIds, { ...p, balloons: [] });
          if (!balloon.linkTo) return balloon;
          const seen = new Set<string>([balloon.lineId]);
          let cycle = false;
          for (let at: string | undefined = balloon.linkTo; at; at = linked.get(at)) {
            if (seen.has(at)) {
              cycle = true;
              break;
            }
            seen.add(at);
          }
          if (cycle) {
            const { linkTo: _drop, ...rest } = balloon;
            return rest;
          }
          linked.set(balloon.lineId, balloon.linkTo);
          return balloon;
        });
        out.push({ op: 'balloons', pageId: p.id, balloons });
        break;
      }
      case 'balloon': {
        const p = page(raw.pageId);
        const lineIds = new Set((findPage(working, p.id) ?? p).panels.flatMap((x) => x.lines.map((l) => l.id)));
        if (typeof raw.lineId !== 'string' || !lineIds.has(raw.lineId)) throw badRequest('That line is no longer on the page.');
        const patch = pick(
          raw.patch,
          {
            x: (v) => num(v, 0, 1),
            y: (v) => num(v, 0, 1),
            w: (v) => num(v, 0.04, 1),
            tailX: (v) => num(v, 0, 1),
            tailY: (v) => num(v, 0, 1),
            pinned: (v) => (typeof v === 'boolean' ? v : undefined),
            // lettering.md §9: stacking order, lock, link to the previous line (null clears).
            z: (v) => (v === null ? null : balloonZ(v)),
            locked: (v) => (typeof v === 'boolean' ? v : undefined),
            linkTo: (v) => (v === null ? null : balloonLink(p, raw.lineId as string, v)),
            // Ship 2: rotation (±EDITOR_LIMITS.balloonRot) and minimum height (0 < minH ≤ minHMax), clamped by the shared
            // clampBalloonPatch; null clears (sent as null so the client's applyOp clears it too). NaN is refused.
            rot: (v) => (v === null ? null : typeof v === 'number' && Number.isFinite(v) ? clampBalloonPatch({ rot: v }).rot : undefined),
            minH: (v) => (v === null ? null : typeof v === 'number' && Number.isFinite(v) && v > 0 ? clampBalloonPatch({ minH: v }).minH : undefined)
          },
          'balloon'
        );
        out.push({ op: 'balloon', pageId: p.id, lineId: raw.lineId, patch: patch as Partial<Balloon> });
        break;
      }
      case 'cover': {
        const patch = pick(
          raw.patch,
          {
            title: clearable((v) => str(v, 200)),
            tagline: clearable((v) => str(v, 300)),
            direction: clearable((v) => str(v, 1500)),
            // PUB-1: the cover's software extras (free; drawn over the art, never part of a spec hash).
            ...coverDesignSanitizers(doc)
          },
          'cover'
        );
        out.push({ op: 'cover', patch });
        break;
      }
      case 'plan_status': {
        const status = oneOf(raw.status, ['none', 'draft', 'approved'] as const);
        if (!status) throw badRequest('Invalid plan status.');
        if (status !== 'none' && !doc.pages.length) throw badRequest('There is no page plan yet.');
        out.push({ op: 'plan_status', status });
        break;
      }
      case 'pages_flow': {
        const clean = sanitizePagesFlow(working, raw, sanitizeCtx, (on, smaller) => sanitizePatchOps(on, smaller, sanitizeCtx));
        out.push(clean);
        working = applyOp(working, clean);
        break;
      }
      default: {
        // v5 feature ops (letter_style, page_*, ref_*, edition*, …): their own sanitizer.
        const sanitizer = opSanitizerFor(kind);
        if (!sanitizer) throw badRequest(`“${kind}” can't be changed directly.`);
        const clean = sanitizer.sanitize(working, raw as unknown as DocOp, sanitizeCtx ?? defaultSanitizeCtx(doc));
        out.push(clean);
        if (clean.op === 'letter_style' && clean.patch && clean.patch.named) named = mergeNamedStyles(named, clean.patch.named);
        if (clean.op === 'edition' && clean.patch !== null) working = applyOp(working, clean);
        else if (leadInBatch && (((clean.op === 'ref_add' || clean.op === 'ref_remove') && clean.owner.kind === 'style') || (clean.op === 'ref_transfer' && clean.to.kind === 'style'))) working = applyOp(working, clean);
        // Ship 2: later ops of the batch see the panels, overlays and scenes it has built (an undo re-adds a panel, then
        // its balloons, translations and clipped overlays; a scene is created, then a page's continuity names it).
        else if (PRO_PAGE_PATCH_OP_SET.has(clean.op) || PAGE_SET_OPS.has(clean.op)) working = applyOp(working, clean);
      }
    }
  }
  let screened = out;
  for (const screen of patchScreens()) screened = screen(doc, screened, sanitizeCtx ?? defaultSanitizeCtx(doc));
  return screened;
}

/** The Ship 2 client ops (pro plan §5.3): applied to the batch's working doc as they are sanitized. */
const PRO_PAGE_PATCH_OP_SET: ReadonlySet<string> = new Set<string>(PRO_PAGE_PATCH_OPS);
/** The ops that make, take out or bring back a page: later ops of the batch write on the pages it leaves. */
const PAGE_SET_OPS: ReadonlySet<string> = new Set<string>(['page_insert', 'page_duplicate', 'page_delete', 'page_restore'] satisfies DocOp['op'][]);

/** Patches validated without a request context (tools, tests): default caps, the doc's own rating. */
const defaultSanitizeCtx = (doc: ComicDoc): SanitizeCtx => ({
  userId: '',
  caps: DEFAULT_CAPS,
  rating: effectiveRating(doc, DEFAULT_CAPS.ratingCeiling).rating,
  now: Date.now()
});

/** Stacking order: an integer −100..100. */
const balloonZ = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-100, Math.min(100, Math.round(v))) : undefined);

/** linkTo: a line on the same page, never itself, never closing a cycle through the page's existing links. */
const balloonLink = (page: Page, lineId: string, v: unknown): string | undefined => {
  if (typeof v !== 'string' || v === lineId) return undefined;
  if (!page.panels.some((panel) => panel.lines.some((l) => l.id === v))) return undefined;
  const links = new Map(page.balloons.filter((b) => b.linkTo).map((b) => [b.lineId, b.linkTo as string]));
  links.set(lineId, v);
  const seen = new Set<string>([lineId]);
  for (let at: string | undefined = v; at; at = links.get(at)) {
    if (seen.has(at)) return undefined;
    seen.add(at);
  }
  return v;
};

const sanitizeBalloon = (raw: unknown, lineIds: Set<string>, page?: Page): Balloon => {
  if (!isObject(raw) || typeof raw.lineId !== 'string' || !lineIds.has(raw.lineId)) throw badRequest('Invalid balloon.');
  const x = num(raw.x, 0, 1);
  const y = num(raw.y, 0, 1);
  const w = num(raw.w, 0.04, 1);
  if (x === undefined || y === undefined || w === undefined) throw badRequest('Invalid balloon position.');
  const tailX = num(raw.tailX, 0, 1);
  const tailY = num(raw.tailY, 0, 1);
  const z = balloonZ(raw.z);
  const linkTo = page && raw.linkTo !== undefined && raw.linkTo !== null ? balloonLink(page, raw.lineId, raw.linkTo) : undefined;
  return {
    lineId: raw.lineId,
    x,
    y,
    w,
    ...(tailX !== undefined ? { tailX } : {}),
    ...(tailY !== undefined ? { tailY } : {}),
    ...(raw.pinned === true || raw.locked === true ? { pinned: true } : {}),
    ...(z !== undefined ? { z } : {}),
    ...(raw.locked === true ? { locked: true } : {}),
    ...(linkTo ? { linkTo } : {}),
    // Ship 2 (wave note K2b-4): the whole-page snapshots K2a's inverses and the editor send keep a balloon's rotation
    // and minimum height (finite; ±EDITOR_LIMITS.balloonRot; 0 < minH ≤ minHMax), rounded as the client rounds them.
    ...balloonShip2Of(raw)
  };
};

/** A balloon snapshot's Ship 2 keys (rot, minH) as stored: finite only, clamped, rounded by normalizeBalloonShip2. */
const balloonShip2Of = (raw: Record<string, unknown>): Pick<Balloon, 'rot' | 'minH'> => {
  const rot = typeof raw.rot === 'number' && Number.isFinite(raw.rot) ? raw.rot : undefined;
  const minH = typeof raw.minH === 'number' && Number.isFinite(raw.minH) && raw.minH > 0 ? raw.minH : undefined;
  if (rot === undefined && minH === undefined) return {};
  const { rot: r, minH: h } = normalizeBalloonShip2({ lineId: '', x: 0, y: 0, w: 0, ...(rot !== undefined ? { rot } : {}), ...(minH !== undefined ? { minH } : {}) });
  return { ...(r !== undefined ? { rot: r } : {}), ...(h !== undefined ? { minH: h } : {}) };
};

/**
 * A sheet render sent back by Undo of character_remove / place_remove: its current image and versions
 * must be images this comic holds (or this project's own objects); everything else is rebuilt. A
 * render that can't be trusted comes back empty ("not drawn") rather than failing the whole undo.
 */
const restoredSheet = (v: unknown, known: Map<string, AssetRef>, restore?: RestoreScope): RenderState | undefined => {
  if (!isObject(v)) return undefined;
  const one = (a: unknown): AssetRef | undefined => {
    const path = isObject(a) ? a.path : undefined;
    if (typeof path !== 'string') return undefined;
    const hit = known.get(path);
    if (hit) return hit;
    return restorable(path, restore) && !reportedBlocked(a) ? restoredRef(a, path, restore!.now) : undefined;
  };
  const asset = one(v.asset);
  const history = (Array.isArray(v.history) ? v.history : []).slice(0, 12).map(one).filter((a): a is AssetRef => !!a);
  const status = v.status === 'ready' && asset ? 'ready' : asset ? 'stale' : 'none';
  const specHash = typeof v.specHash === 'string' && v.specHash.length <= 128 ? v.specHash : undefined;
  return { status, history, ...(asset ? { asset } : {}), ...(specHash && asset ? { specHash } : {}), updatedAt: Date.now() } as RenderState;
};

/**
 * A job's name inside a sentence, from its label: "Maya's picture", "the picture of the Harbour", "the cover", "page 3", "the edit
 * to page 3", "panel 2 on page 3". Used by the "Your drawings lead" lines (style-from-drawings.md).
 */
export const jobWords = (label: string): string => {
  const sheet = /^Sheet: (.+)$/.exec(label);
  if (sheet) return `${sheet[1].trim()}'s picture`;
  const place = /^Location: (.+)$/.exec(label);
  if (place) return `the picture of the ${place[1].trim().replace(/^the\s+/i, '')}`;
  if (label === 'Cover') return 'the cover';
  const edit = /^Edit page (\d+)$/.exec(label);
  if (edit) return `the edit to page ${edit[1]}`;
  return label.charAt(0).toLowerCase() + label.slice(1);
};

/** Every drawing this job meant to send failed to load: it stops before anything is reserved. */
export const drawingsUnloaded = (label: string): StudioError =>
  new StudioError('NOT_FOUND', `Your drawings couldn't be loaded, so ${jobWords(label)} wasn't ${/^Edit page /.test(label) ? 'made' : 'drawn'}. Nothing was charged.`, { status: 404, retryable: true });

/** Some of the drawings could not be sent: the line said once the picture is saved. */
export const drawingsLostLine = (label: string, lost: number, sent: number): string =>
  `Couldn't send ${lost} of your drawings: ${jobWords(label)} was ${/^Edit page /.test(label) ? 'made' : 'drawn'} from the other ${sent}.`;

/**
 * A change with the marks it needs, for one commit: each character's or place's picture that stops matching the comic
 * needs a new one (the next redraw draws it first, inside the price shown before the tap), and one that matches again is
 * current (shared/comic/pictureFreshness.ts).
 */
export const withPictureMarks = (doc: ComicDoc, ops: DocOp[]): DocOp[] => {
  const marks = pictureMarks(doc, applyOps(doc, ops));
  return marks.length ? [...ops, ...marks] : ops;
};

function applyPatch(ctx: StudioContext, ops: unknown, opts: RunActionOptions): ActionOutcome {
  const sanitized = sanitizePatchOps(ctx.session.doc, ops, sanitizeCtxFor(ctx, opts));
  // Your drawings lead: made to lead a look nobody chose yet, the look counts as chosen in the same change (a tile, a
  // nudge or the Style tab, as set_style does).
  // A look set here also answers the looks the chat was asking about, so the Book card stops waiting for one.
  // Clothes, a look or colours changed here mark the pictures that show the old ones, and an Undo clears the mark.
  commitAs(ctx, withPictureMarks(ctx.session.doc, withLookAnswered(ctx.session.doc, withLeadDrafted(ctx.session.doc, sanitized))), originOf(opts));
  // Drawings adopted, added, starred or hidden are measured for free (style/measure.ts), never on a timer.
  measureAfter(ctx, sanitized);
  // PUB-2: a renamed series re-points its issues' private series title (sets/guard.ts).
  retitleAfterPatch(ctx, sanitized);
  return { status: 'done', message: `Saved ${plural(sanitized.length, 'change')}.` };
}

// ── Next steps ───────────────────────────────────────────────────────────────

const dedupeSteps = (steps: NextStep[]): NextStep[] => {
  const seen = new Set<string>();
  return steps.filter((s) => {
    const key = s.label.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * The "Plan the pages" estimate: one writer pass for every page, at what planning really costs per page (the book's
 * text rates: PLAN_USD_PER_PAGE × the observed factor, never under it; about $0.016 a page billed at the constant).
 * The plan check can send a page's count, overfull or quiet-shot problems back for ONE repair round, which is another
 * writer pass (plan §7), and a page count still wrong after it gets one targeted repair (writer.ts completeStructured
 * mustFix), so the honest bound is PLAN_WRITER_PASSES times this; most plans need none. planPagesQuoteText says it in words.
 */
export const planPagesUsd = (doc: ComicDoc, byok: boolean, prices?: Pick<PriceBook, 'text'>): number => planUsd(Math.max(1, doc.format.pageCount || 1), byok, prices);

/** "≈ $0.09 for 6 pages (up to ≈ $0.28 if the writer has to repair the plan)" in the user's cost terms. */
export const planPagesQuoteText = (doc: ComicDoc, cost: Pick<CostFormatter, 'approx'>, byok: boolean, prices?: Pick<PriceBook, 'text'>): string => {
  const pages = Math.max(1, doc.format.pageCount || 1);
  const usd = planPagesUsd(doc, byok, prices);
  return `${cost.approx(usd)} for ${plural(pages, 'page')} (up to ${cost.approx(round4(PLAN_WRITER_PASSES * usd))} if the writer has to repair the plan)`;
};

/** The name of the best idea that needs no drawing, or null (a book that works has none). */
const topIdeaChip = (doc: ComicDoc): string | null => {
  try {
    const opts = { composed: isComposed(doc), kids: layoutAudienceOf(doc), now: Date.now(), newId };
    return pageDoctor(doc, opts).find((i) => i.cost !== 'drawing')?.title ?? null;
  } catch {
    return null;
  }
};

/**
 * The one chip about the look, until the person has chosen one. Before the pages are written it is the free picker. Once
 * they are, and nothing is drawn yet, it is page 1 itself in four looks, with its price: a tap opens the approval (a
 * quote of 0 always asks), where the looks are named and can be swapped. Nothing while looks are drawing or wait for a
 * choice, while the person's drawings lead, or in a handmade book.
 */
export function lookStepFor(doc: ComicDoc, opts: { byok?: boolean; prices?: PriceBook } = {}): NextStep | null {
  const { style } = doc;
  if (doc.handmade || samplesLed(doc, true) || style.chosen || style.status === 'locked') return null;
  if (style.options.some((o) => isBusy(o.render)) || looksWaiting(doc)) return null;
  if (doc.planStatus === 'none' || !doc.pages.length) return style.spec || style.options.length ? null : PICK_A_LOOK;
  const action = pageLooksOf(doc);
  if (!action) return null;
  const { usd } = estimateSpendAction(doc, action, !!opts.byok, opts.prices);
  return { label: `See page 1 in ${plural(action.presetIds.length, 'look')}`, action: { ...action, quotedUsd: 0 }, usd };
}

const NO_NEED = 4;
const scoreOf = (p: Page): number => p.render.qc?.score ?? 1;
/** How much a drawn page needs a new drawing, the least good first: a low check, a serious fault, a change since it was
 *  drawn, a small fault, then none. A note the person set aside does not count. */
const needOf = (doc: ComicDoc, p: Page): number => {
  const fault = pageFault(doc, p);
  if (fault && scoreOf(p) < LOW_QC_SCORE) return 0;
  if (fault?.major) return 1;
  if (isPageStale(doc, p)) return 2;
  return fault ? 3 : NO_NEED;
};
const weakestOf = (doc: ComicDoc, pages: readonly Page[]): Page | undefined =>
  [...pages].sort((a, b) => needOf(doc, a) - needOf(doc, b) || scoreOf(a) - scoreOf(b) || a.n - b.n)[0];

/** The approval that is open already asks to draw (or change) one of these pictures: it is never sold a second time. */
const askedAlready = (doc: ComicDoc, next: SpendAction): boolean => {
  const asked = doc.gate?.status === 'open' ? doc.gate.action : null;
  if (!asked) return false;
  const pagesOf = (a: StudioAction): string[] => (a.type === 'render_pages' ? drawTargets(doc, a).map((p) => p.id) : 'pageId' in a && typeof a.pageId === 'string' ? [a.pageId] : []);
  if (next.type === 'render_cover') return asked.type === 'render_cover' || (asked.type === 'render_pages' && !!asked.includeCover && coverWanted(doc, asked.force));
  const waiting = pagesOf(asked);
  return pagesOf(next).some((id) => waiting.includes(id));
};

/**
 * 2–4 acting chips from doc state (deterministic, $0). They follow the forward motion
 * idea → style → cast → plan → draw → cover → read → share, and they act: a spend chip
 * carries its action and quote (a tap is the confirmation; a stale quote re-gates), at the request's PriceBook
 * when given (real prices, so the tap starts at the price shown) else the registry list,
 * navigation is a client action, everything else is said to the director.
 * - Never "draw all" when every page is drawn and current, and never what an open approval already asks for.
 * - "Make the cover" as soon as page 1 is ready and no page waits to be drawn again; "Draw the cover again" when it shows the old clothes, look or title.
 * - "Compare versions" before "Redraw" when a low-QC page, or one with a serious note, has ≥ 2 versions.
 * - "Share it" after the last page; "Update the published version" when the comic is behind.
 *
 * `about`: the reply is about a fault (a complaint, or the review), and these are the pages (ids) and the cover (COVER_REF)
 * it names; none named is the whole comic. It ends with the way to mend that and its price, then "Read it": one priced
 * step at most, never one for a picture nobody named, and no "Share it".
 */
export function nextStepsFor(doc: ComicDoc, opts: { byok?: boolean; prices?: PriceBook; voice?: Voice; about?: readonly string[] } = {}): NextStep[] {
  const byok = !!opts.byok;
  const prices = opts.prices;
  const out: NextStep[] = [];
  // One offer, one Approve (simple-creation.md § One offer): while the Book card is up, or the run it started is on its
  // way, no chip starts the same work beside it.
  const offered = !doc.handmade && isPlanLive(doc.workPlan) && (doc.workPlan!.status !== 'proposed' || offerOpen(doc));
  const add = (s: NextStep | null) => {
    if (!s || (offered && startsBookWork(s)) || out.some((o) => o.label === s.label)) return;
    if (s.action && isSpendAction(s.action) && askedAlready(doc, s.action as SpendAction)) return;
    out.push(s);
  };
  const say = (label: string): NextStep => ({ label });
  const spend = (label: string, action: SpendAction): NextStep | null => {
    const est = estimateSpendAction(doc, action, byok, prices);
    if (est.imageCount <= 0) return null;
    return { label, action: { ...action, quotedUsd: est.usd }, usd: est.usd };
  };
  const hasIdea = !!(clean(doc.brief.premise) || clean(doc.brief.logline) || clean(doc.source.script) || doc.cast.length);
  if (!hasIdea) return [say('A heist comic set in Mumbai'), say('Paste a script'), say('A cozy fantasy for kids')];

  // The book waits for one yes further up the chat: that is the next step, ahead of any idea about it. While its card
  // waits itself (for a look, an answer, a picture), that is the next step, and it has its own place: no chip beside it.
  if (offered && offerOpen(doc)) {
    if (!offerWaits(doc)) add(SEE_YOUR_BOOK);
    else if (!opts.about) return [];
  }

  const pagesBusy = doc.pages.some((p) => isBusy(p.render));
  const castBusy = doc.cast.some((c) => isBusy(c.sheet));
  // A page an older version marked as changed, or whose redraw failed, still has its picture: it is drawn, as the board
  // counts it, and waits to be drawn again.
  const redrawWaits = (p: Page): boolean => (p.render.status === 'stale' || p.render.status === 'failed') && !!p.render.asset?.path;
  const hasDrawing = (p: Page): boolean => p.render.status === 'ready' || redrawWaits(p);
  const allDrawn = doc.pages.length > 0 && doc.pages.every(hasDrawing);
  const coverOld = coverOutOfDate(doc);
  const undrawn = doc.pages.filter((p) => !hasDrawing(p) && p.panels.length);
  const stale = doc.pages.filter((p) => isPageStale(doc, p) || redrawWaits(p));
  // "Render all" holds overfull pages back (plan §4.1): the chip names what it really draws, at the price it shows.
  const drawable = !pagesBusy && (doc.planStatus === 'draft' || doc.planStatus === 'approved') && (undrawn.length > 0 || stale.length > 0);
  const held = drawable ? renderAllGate(doc, { type: 'render_pages' }) : null;
  const heldBack = held?.heldBack ?? [];
  const drawing = held?.pageIds.length ?? 0;
  const label = (verb: string, plain: string) => (heldBack.length ? `${verb} ${plural(drawing, 'page')} (${pagesPhrase(heldBack)} held back)` : plain);
  // Named for what it draws: "the rest" only when no page of it has a picture yet.
  const drawPages = (): NextStep | null => {
    const onlyNew = !(held?.pageIds ?? []).some((id) => doc.pages.some((p) => p.id === id && hasDrawing(p)));
    const plain = drawing === doc.pages.length ? 'Draw all pages' : onlyNew ? 'Draw the rest' : `Draw ${plural(drawing, 'page')}`;
    return spend(label('Draw', plain), { type: 'render_pages' });
  };
  // Every page is drawn, and some changed since: the one step that brings them up to date. Where a panel can be drawn on
  // its own the board sells that, for less: the chat opens it, and never names the dearer price beside it.
  const panelWaits = (pageIds?: string[]): boolean =>
    redrawTray(doc, { byok, ...(prices ? { prices } : {}), ...(pageIds ? { pageIds } : {}) }).items.some((i) => i.kind === 'panel' && !i.pinsOnly);
  const redrawChanged = (): NextStep | null => {
    if (doc.planStatus === 'none' || undrawn.length || !stale.length) return null;
    if (panelWaits()) return SEE_WHAT_CHANGED;
    const [only, ...more] = held?.pageIds ?? [];
    const one = more.length ? undefined : doc.pages.find((p) => p.id === only);
    // A page that did not change comes along (its last drawing failed, or is held back): then it says how many, as the board does.
    const changed = doc.pages.filter((p) => isPageStale(doc, p) || p.render.status === 'stale');
    const allChanged = drawing === changed.length && changed.every((p) => held?.pageIds.includes(p.id));
    return spend(label('Redraw', one ? `Redraw page ${one.n}` : allChanged ? REDRAW_CHANGED : `Redraw ${plural(drawing, 'page')}`), { type: 'render_pages' });
  };
  const fitWords = (h: HeldBackPage): NextStep => {
    const ops = heldBackLayoutFixOps(doc, h.pageId, h.layoutFix);
    return ops ? { label: `Make the words fit on page ${h.n}`, action: { type: 'patch', ops }, usd: 0 } : say(`Make the words fit on page ${h.n}`);
  };

  if (opts.about) {
    const { about } = opts;
    const drawn = reviewablePages(doc);
    const named = drawn.filter((p) => about.includes(p.id));
    const coverNamed = about.includes(COVER_REF);
    const { render: cover } = doc.cover;
    // While the book gets its first pictures nothing else has a price; under the whole comic, while anything is drawn.
    const wait = about.length ? doc.pages.some((p) => isBusy(p.render) && !p.render.asset) : pagesBusy || castBusy || isBusy(cover);
    const page = weakestOf(doc, about.length ? named : drawn.filter((p) => needOf(doc, p) < NO_NEED));
    // Drawn before the changed pages, a cover that is out of date would be out of date again, and paid for twice.
    const pagesFirst = !about.length || (!page && coverNamed && coverOld);
    const coverFix = (): NextStep | null => {
      if ((about.length && !coverNamed) || doc.handmade || doc.book?.cover === 'none' || !canServeToOwner(cover.asset) || isBusy(cover)) return null;
      if (coverOld) return castBusy || stale.length ? null : spend(DRAW_COVER_AGAIN, { type: 'render_cover' });
      return coverNamed ? spend('Make another cover', { type: 'render_cover' }) : null;
    };
    const changed = pagesFirst ? redrawChanged() : null;
    const redrawPage = (p: Page) => (panelWaits([p.id]) ? SEE_WHAT_CHANGED : spend(`Redraw page ${p.n}`, { type: 'render_pages', pageIds: [p.id], force: true }));
    const fix = wait ? null : changed ?? (page ? redrawPage(page) : coverFix());
    // Its words do not fit: the free way comes before paying for the page as it is.
    const tight = fix && !changed && page ? heldBack.find((h) => h.pageId === page.id) : undefined;
    if (tight) add(fitWords(tight));
    add(fix);
    if (allDrawn) add(READ_IT);
    return out.slice(0, DOC_NEXT_STEPS);
  }

  const look = lookStepFor(doc, { byok, prices });
  if (look && !look.action) add(look);
  if (!doc.cast.length) add(say('Suggest a cast'));
  if (doc.style.status !== 'empty' && !castBusy && doc.cast.some(needsSheet) && doc.planStatus === 'none') add(spend('Draw the characters', { type: 'render_sheets' }));
  if (doc.planStatus === 'none') add({ label: 'Plan the pages', action: { type: 'plan_pages' }, usd: planPagesUsd(doc, byok, prices) });
  if (doc.pages.length && !pagesBusy) {
    if (doc.planStatus === 'draft') {
      add(undrawn.length ? drawPages() : redrawChanged());
      if (look?.action) add(look);
      // The page doctor's best idea by its name (ideas.ts takeIdeaByName does it), never a fixed suggestion.
      const idea = topIdeaChip(doc);
      if (idea) add(say(idea));
    } else if (doc.planStatus === 'approved') {
      add(undrawn.length ? drawPages() : redrawChanged());
      if (look?.action) add(look);
    }
    // Every page left to draw is held back: no draw chip ($0 to draw), so point at the free fix instead.
    if (heldBack.length && !drawing) add(fitWords(heldBack[0]));
  }
  const page1 = doc.pages.find((p) => p.n === 1);
  if (page1?.render.status === 'ready' && !stale.length && !doc.handmade && !coverOld && doc.cover.render.status !== 'ready' && coverStillToDraw(doc)) add(spend('Make the cover', { type: 'render_cover' }));
  // The cover still shows the old clothes, look or title. Only once the pages are right: drawn before the characters'
  // new pictures it would be out of date again, and paid for twice.
  if (coverOld && !castBusy && doc.pages.length && doc.pages.every((p) => p.render.status === 'ready' && !isPageStale(doc, p))) add(spend(DRAW_COVER_AGAIN, { type: 'render_cover' }));
  const inOrder = [...doc.pages].sort((a, b) => a.n - b.n).filter((p) => p.render.status === 'ready');
  // A page to draw again: a low score, else a fault its check called serious (never one the person set aside, a safety
  // note, or a page that is drawn again with the changed ones).
  const serious = (p: Page): boolean => !isPageStale(doc, p) && !!pageFault(doc, p)?.major;
  const weak = inOrder.find((p) => !isPageStale(doc, p) && typeof p.render.qc?.score === 'number' && p.render.qc.score < LOW_QC_SCORE) ?? inOrder.find(serious);
  if (weak) {
    if (versionsOf(weak.render).length >= 2) add({ label: `Compare page ${weak.n} versions`, client: { type: 'open_page', pageId: weak.id } });
    add(spend(`Redraw page ${weak.n}`, { type: 'render_pages', pageIds: [weak.id], force: true }));
  }
  if (allDrawn) {
    add(READ_IT);
    // A picture the safety check holds back is seen by nobody: the way to it comes before sharing.
    const hidden = inOrder.find((p) => !!p.render.asset && !canServeToOwner(p.render.asset));
    const { render: cover } = doc.cover;
    if (hidden) add({ label: `Open page ${hidden.n}`, client: { type: 'open_page', pageId: hidden.id } });
    else if (doc.book?.cover !== 'none' && cover.status === 'ready' && !!cover.asset && !canServeToOwner(cover.asset)) add({ label: 'Open the cover', client: { type: 'open_tab', tab: 'cover' } });
    else if (publicationBehind(doc)) add({ label: 'Update the published version', client: { type: 'open_share' } });
    else if (!doc.publication) add(SHARE_IT);
  }
  // No filler chips ("Make it funnier"): a chip moves the comic on. The voice's chip table (shared/comic/chipPolicy.ts)
  // swaps in the free "Pick a look", holds sheets back until a plan, and ends a finished comic on Read it · Make another.
  return (opts.voice ? voiceSteps(out, opts.voice, doc) : out).slice(0, DOC_NEXT_STEPS);
}

/**
 * Short next-step chips as text (legacy `Msg.suggestions` and the director's reply); the labels of nextStepsFor().
 */
export function suggestNextSteps(doc: ComicDoc, voice?: Voice): string[] {
  return nextStepsFor(doc, voice ? { voice } : {}).map((s) => s.label);
}

export { isSpendAction };
