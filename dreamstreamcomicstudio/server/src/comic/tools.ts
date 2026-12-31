// Comic Director tools (v4/v5): the only way the director changes the comic.
//
// Each tool validates its arguments defensively, turns them into DocOps (or a job-runner
// action), and returns a SHORT string the model can act on ("Saved MAYA (lead). Cast:
// MAYA, ARJUN."). Tools never throw: bad arguments come back as an "Error: …" sentence
// the model can correct on the next round. Spend tools go through the job runner's gate
// — when the user must approve, the result says so with the estimate. See
// docs/features/comic-studio-v4.md §6.8 and contract §12.2.
//
// v5 guards (all deterministic, $0): a turn whose user never asked to draw only ever QUOTES
// (forced gate); a plan written this turn is never drawn in the same turn; page numbers never
// redraw a drawn, current page (redraw needs the user's own "another take"); "draw everything"
// on a finished book returns `nothing` for $0 with next steps. Every description carries its
// cost class ("FREE — …", "TEXT ≈$0.01 — …", "PAID (quoted) — …").

import { isLookTurn } from '../../../shared/comic/lookGate.js';
import {
  CAST_KINDS,
  POS9,
  castNoun,
  findPage,
  isPageStale,
  isTargetStale,
  newId,
  pageByNumber,
  resolveCharacter,
  specHashFor,
  type AssetRef,
  type Card,
  type CastKind,
  type Character,
  type CharacterLook,
  type ComicDoc,
  type ConflictItem,
  type Gate,
  type Line,
  type LineKind,
  type Msg,
  type NextStep,
  type OptionChoice,
  type Page,
  type Panel,
  type Place,
  type RefAsset,
  type RefOwner,
  type RenderTarget,
  type StyleBible
} from '../../../shared/comic/doc.js';
import { withPlanCounts } from '../../../shared/comic/settle.js';
import { isYouDecide } from '../../../shared/comic/chipPolicy.js';
import { STEER_LIMITS, type ActivityWhere, type StudioFocus } from '../../../shared/comic/events.js';
import { canServeToOwner, type ContentRating } from '../../../shared/comic/safety.js';
import { applyOps, type DocOp, type FixPanelAction, type SpendAction, type StudioAction } from '../../../shared/comic/ops.js';
import { handmadeDrawScope } from '../../../shared/comic/handmade/draw.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import { lineLengthRule } from '../../../shared/comic/languages.js';
import {
  BUBBLE_SHAPES,
  DEFAULT_LETTERING,
  FONT_IDS,
  normalizeColor,
  presetFitsComic,
  presetForComic,
  resolveLetterStyle,
  sanitizeLetterStylePatch,
  type LetterStylePatch
} from '../../../shared/comic/lettering/style.js';
import { estimateJobs, getImageModel, resolveImageJob } from '../../../shared/comic/models.js';
import { deriveLock } from '../../../shared/comic/modelLock.js';
import { overrideFor } from '../../../shared/comic/stepBack.js';
import { REF_LIMITS } from '../../../shared/comic/refs.js';
import { panelBoxesFor } from '../../../shared/comic/pageGeometry.js';
import { layoutForKind } from '../../../shared/comic/composition/audience.js';
import { letterBoxesOn } from '../../../shared/comic/composition/letterBox.js';
import { panelBudgetSentence } from '../../../shared/comic/pagePlanCheck.js';
import { OFF_PANEL_SHOTS, PANEL_LIMITS, panelCountNote } from '../../../shared/comic/panelRules.js';
import { STORY_SHAPES, STORY_SHAPE_IDS } from '../../../shared/comic/storyShape.js';
import { planFlagOn } from './planFlags.js';
import { bookHasCover } from '../../../shared/comic/book.js';
import { coverNeedsDraw, pageTargets as drawablePages } from '../../../shared/comic/plan.js';
import { pictureMarks } from '../../../shared/comic/pictureFreshness.js';
import { sheetRefsChanged } from '../../../shared/comic/refRanking.js';
import { looksWaiting } from '../../../shared/comic/keptLook.js';
import { STYLE_PRESETS, getStylePreset, pageLookPresets } from '../../../shared/comic/stylePresets.js';
import { LIBRARY_IP_BLOCKLIST } from '../../../shared/comic/library.js';
import { AXIS_LABEL, foldAccents, hasRead, STYLE_NAME_RE, TRAIT_AXES, TRAIT_CUSTOM_MAX, traitValue } from '../../../shared/comic/style/traits.js';
import { HELD_TITLES, KIT_KEYS, ORIGINAL_STYLE_KITS, isKitKey, kitTitleIn, withoutKitTitles } from '../../../shared/comic/originalStyles.js';
import { lookProfileOf } from '../../../shared/comic/style/mix.js';
import { logger } from '../lib/logger.js';
import { repeatAskRefusal } from './asked.js';
import { castOpsForUncast, describeUncast, findUncastBeings } from './castScan.js';
import { costFormatterFor, governDollars, type CostFormatter } from './costText.js';
import { clipText, enteredText, storableText } from './sanitize/text.js';
import {
  ASPECT_RATIOS,
  COLOR_MODES,
  COMIC_KINDS,
  CONFIRM_POLICIES,
  LETTERING_MODES,
  LINE_KINDS,
  QUALITY_TIERS,
  billedLlm,
  confirmPolicyFor,
  gateDecision,
  neverAskOffFor,
  imageRouteFor,
  newTextSpendTracker,
  nextStepsFor,
  noticeCard,
  openPlanGate,
  pendingUsdOf,
  planPages,
  priceBookWithin,
  quoteSpendFor,
  recordTextSpend,
  repricePlan,
  sanitizeFormatPatch,
  sanitizeLook,
  sanitizeSettingsPatch,
  spendIsByok,
  estimateSpendAction,
  startAction,
  withPictureMarks,
  type ActionOutcome
} from './jobs.js';
import {
  MAX_TOOLS_PER_TURN,
  ToolArgError,
  defineTool,
  type DirectorTool,
  type ToolCost,
  type ToolGroup
} from './extensions.js';
import { DIALOGUE_ACTS } from '../../../shared/comic/dialogue/types.js';
import { compileDialogue, describeStyle, intentFromArgs, lineRefFromArgs, resolveLineRef, type LineHit, type ResolveContext } from '../../../shared/comic/dialogue/index.js';
import { normalizeLetteringText } from '../../../shared/comic/textLayout.js';
import { addRefs } from './refs/index.js';
import { recentCommitsOf } from './session.js';
import { LINE_TARGET_SCHEMA, balloonAtPosition, blockedLineIds, commitGuarded, lineIdsOfOp, sanitizeLetteringOps, styleArgsToPatch } from './tools/lettering.js';
import { MODEL_ASK_RE } from './tools/models.js';
import { PANEL_FIX_HINT_RE } from '../../../shared/comic/panelFix.js';
import { DESIGN_HINT_RE, LAYOUT_HINT_RE } from '../../../shared/comic/composition/hint.js';
import { EFFECT_HINT_RE } from '../../../shared/comic/assets/effects.js';
import { DIRECT_HINT_RE } from '../../../shared/comic/direct/hint.js';
import { RESHAPE_HINT_RE } from '../../../shared/comic/reshapeHint.js';
import { pictureVisualOf } from '../../../shared/comic/direct/pictures.js';
import { LANGUAGE_HINT_RE, isLanguageAsk } from './tools/languageAsk.js';
import { PRICE_QUESTION_RE, SKIP_REVIEW_RE, detectNamedIp, joinList, layoutAskRefusal, materialGaps, nothingNextSteps } from './replies.js';
import { conflictGuardOn, styleSamplesOn } from '../../../shared/comic/capabilities.js';
import { handSamplesOf, samplesLed, styleSamplesOf } from '../../../shared/comic/style/sampleSet.js';
import { measureInBackground } from './style/measure.js';
import { personWords } from './style/read.js';
import { DEFAULT_LOOKS, DEFAULT_PAGE_LOOKS, MAX_LOOKS, MIN_LOOKS, drawnLooksRedirect, looksInstead, namesLook, styleLooksAsk } from './styleAsk.js';
import { StudioError, type StudioContext } from './types.js';
import { analyzeSource } from './writer.js';
import { offerOpen, remainingSteps } from '../../../shared/comic/workPlan.js';
import { hasStory, offerKindOf, planNeedsFor, planOptsFor } from './workPlan.js';
import { turnVoiceOf, type TurnVoice } from './voice.js';
import { LENGTH_CARD_TITLE } from './bookShapeTurn.js';
import { studioLine } from './voice/lines/index.js';
import { statedPageCount, statedPageRange, youngAsk } from '../../../shared/comic/draftLength.js';
import { asksForPages, asksToTakeOut, onlyAsks, writeAgainOf } from '../../../shared/comic/planAsk.js';
import { isWritten, rewritesBook } from './planReplace.js';
import { collectTurnCard } from './finishing.js';
import { SPEND_ACTION_TYPES, collectAssetPaths, isChoiceAction, OPTION_LIMITS, type ChoiceAction, type OptionVisual } from '../../../shared/comic/doc.js';
import { LETTERING_PRESETS, type LetteringPresetId } from '../../../shared/comic/lettering/style.js';
import { HANDMADE_PRESET_ID } from '../../../shared/comic/stylePresets.js';

export type { DirectorTool, ToolCost } from './extensions.js';

/** One executed tool call this turn (feeds composeTurnReply, P1-DIRECTOR). */
export interface TurnLogEntry {
  tool: string;
  ok: boolean;
  cost: ToolCost;
  result: string;
  ops?: number;
  /** What the call worked on (receipts.ts callTarget): a retry is a later call on the same thing. */
  target?: string;
}

/** Per-turn state shared between the director loop and its tools. */
export interface DirectorTurn {
  /** Cards for the assistant message being written this turn (options, gates, plan, notices). */
  cards: Card[];
  /** How this person is talked to this turn (director.ts turnVoiceOf): ask_user and offer_choices read its limits. */
  voice?: TurnVoice;
  /** offer_choices: the `about` keys already offered this turn (one Picked card per about per turn). */
  offered?: string[];
  /** ask_user ran: the director ends its turn after this round. */
  askedUser: boolean;
  question?: string;
  /** Images attached to the user's message this turn (tools refer to them 1-based). */
  attachments: AssetRef[];
  /** The user's message text this turn (save_source can store it verbatim). */
  userText: string;
  /** The route already saved the user's full paste/attachment to source.script this turn. */
  sourceSaved: boolean;
  /** USD of image spends this turn has already started without approval (per-turn 'big' gate). */
  spentUsd: number;
  /** VIS-5 (tools/direct.ts startAsked): paid steps this turn started as the person's direct ask. Only the first one may
   *  start without Approve; a second waits for it. */
  directAsks?: number;
  /** A spend this turn is waiting on the user's approval — stop starting more. */
  gated: boolean;
  /** Paid writer calls (plan/revise/source analysis) made this turn. */
  paidText: number;
  // ── v5 (contract §12.2) ──
  /** Every executed tool call, in order. */
  log: TurnLogEntry[];
  /** Short facts saved this turn ("kids 2–6", "1 page, 4:5"). */
  captured: string[];
  /** From userText or the tapped option reply (DRAW_RE / REDRAW_RE). */
  drawIntent: 'explicit' | 'redraw' | 'none';
  /** plan_pages/revise_pages ran this turn: drawing it waits for Approve on the plan card, unless SKIP_REVIEW_RE. */
  plannedThisTurn: boolean;
  /** The Director asked for the Book card (propose_work_plan, or drawing the whole comic): the reply ends on it
   *  (workPlan.ts offerForReply), and nothing else is started this turn. */
  bookAsked?: boolean;
  /** Current attachments + carried unassigned images (numbering continues). */
  images: RefAsset[];
  /** What the user is looking at / has selected (balloons, page, panel). */
  focus?: StudioFocus;
  /** Next steps attached to the assistant message. */
  nextSteps: NextStep[];
  /** SAFETY/IP NOTE appended to the user turn (adapt decisions). */
  safetyNote?: string;
  /** effectiveRating() at turn start. */
  rating: ContentRating;
  // ── P1-DIRECTOR bookkeeping (optional; filled by runDirectorTurn) ──
  /** Turn start (ms): render failures recorded after it belong to this turn's runs. */
  startedAt?: number;
  /** Render targets this turn queued (re-read before the reply is committed — honest outcomes). */
  runs?: RenderTarget[];
  /** Error notices background work posted while the turn was running. */
  bgErrors?: string[];
  /** Status of the turn's last spend tool ('nothing' = everything already drawn, $0). */
  outcome?: ActionOutcome['status'];
  /** Trademarked names this turn steers to an original homage (said once). */
  ipNames?: string[];
  // ── live agent (agent-editor plan §3 A2/A3; K3). Optional: absent = the turn predates them ──
  /** doc.rev when the turn started (runDirectorTurn sets it): the creator's commits after it win (conflictGuard.ts). */
  startRev?: number;
  /** Director edits held back because the creator changed the same entity mid-turn; one conflict card after the loop. */
  conflicts?: ConflictItem[];
  /** A Simple start (KID-4, simple-creation.md § Make my comic): the comic's first turn from New comic's Simple start, or
   *  a young or simple voice's first ask. Its plan of work is the Book card ('book'), offered without a draw word. */
  simpleStart?: boolean;
  /** find_images (STY-4, tools/style.ts): the person's own pictures found this turn, numbered from 1. ask_user's
   *  `image` visual and use_image name them by that number; nothing here is ever another member's. */
  foundImages?: FoundImage[];
  /** look_at_pages (dr-eye, tools/look.ts): the drawn pages' previews the Director asked to see; director.ts sends them
   *  as one message right after the round's tool results, then clears them. */
  lookImages?: import('../ai/providers/types.js').MessagePart[];
  /** more_tools: the feature groups the model asked for this turn (buildTurnToolset seats them first from the next round). */
  loadedGroups?: string[];
  // ── Nothing thrown away unasked (comic-studio-v4.md § Writing again) ──
  /** What the writer cost this turn (planned): the reply says it once, at its end. */
  wroteUsd?: number;
  /** Pages rewritten this turn: rewriting the rest too is the whole book, and that is asked first. */
  rewrote?: string[];
  /** The whole plan was written this turn: the person reads it before anything writes it again. */
  wrotePlan?: true;
  /** A new length asked for while pages are written: nothing holds it but the question, so plan_pages reads it here. */
  askedPages?: number;
  /** People and places this turn added (it may take them out again), and the ones it only offered to take out. */
  added?: string[];
  removals?: { op: 'character_remove' | 'place_remove'; id: string; name: string }[];
  /** The card with their one button. */
  removalCard?: string;
}

/** One picture find_images found: its library item id (shared/comic/style/sourceRules.ts), where it lives, its words. */
export interface FoundImage {
  itemId: string;
  path: string;
  from: 'comic' | 'image';
  projectId?: string;
  label: string;
  /** The comic's title, or "Images". */
  where: string;
}

/** Source material shorter than this is stored without a (paid) writer analysis. */
export const ANALYZE_SOURCE_MIN_CHARS = 1500;
/** Paid writer calls (plan/revise/source analysis) allowed in a single director turn. */
export const MAX_PAID_TEXT_PER_TURN = 2;
const MAX_SOURCE_CHARS = 200_000;
const SPOKEN = new Set<LineKind>(['speech', 'thought', 'whisper', 'shout']);
const LOOK_KEYS = ['summary', 'age', 'gender', 'build', 'face', 'hair', 'eyes', 'skin', 'outfit', 'palette', 'props', 'marks', 'species', 'markings'] as const;
const POSITIONS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;
type Position = (typeof POSITIONS)[number];

const latestUserMessage = (doc: ComicDoc): Msg | undefined => [...doc.conversation].reverse().find((m) => m.role === 'user');

export const createDirectorTurn = (init: Partial<DirectorTurn> = {}): DirectorTurn => ({
  cards: [],
  askedUser: false,
  attachments: [],
  userText: '',
  sourceSaved: false,
  spentUsd: 0,
  gated: false,
  paidText: 0,
  log: [],
  captured: [],
  drawIntent: 'none',
  plannedThisTurn: false,
  images: [],
  nextSteps: [],
  rating: 'PG-13',
  ...init
});

/** The images a turn can reference by number: attachments, then carried unassigned images. */
export const turnImages = (turn: DirectorTurn): RefAsset[] => (turn.images.length ? turn.images : (turn.attachments as RefAsset[]));

/** Add next-step chips to the turn (deduped by label, capped). */
export const pushNextSteps = (turn: DirectorTurn, steps: NextStep[] = []) => {
  for (const step of steps) {
    if (!step?.label || turn.nextSteps.some((s) => s.label === step.label)) continue;
    if (turn.nextSteps.length >= DOC_LIMITS.nextSteps) break;
    turn.nextSteps.push(step);
  }
};

// ── Arg helpers ──────────────────────────────────────────────────────────────

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
/** Director-written text as it enters the doc (P2-GATE L5): jsonb-safe (sanitize/text.ts), whitespace collapsed, clipped without splitting a pair. */
const text = (v: unknown, max = 2000): string => (typeof v === 'string' ? clipText(storableText(v).replace(/\s+/g, ' ').trim(), max) : '');
const int = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? Math.round(n) : undefined;
};
const intList = (v: unknown): number[] =>
  (Array.isArray(v) ? v : typeof v === 'number' || typeof v === 'string' ? [v] : []).map(int).filter((n): n is number => n !== undefined);
const strList = (v: unknown, maxItems = 20, max = 300): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).map((x) => text(x, max)).filter(Boolean).slice(0, maxItems);
/** The comic has no title of its own yet. */
const untitledTitle = (title?: string): boolean => !title?.trim() || /^untitled(?: comic)?$/i.test(title.trim());
const upper = (name?: string) => (name || '').trim().toUpperCase() || 'UNNAMED';
const castList = (doc: ComicDoc) => (doc.cast.length ? doc.cast.map((c) => upper(c.name)).join(', ') : '(none)');
const placeList = (doc: ComicDoc) => (doc.places.length ? doc.places.map((p) => upper(p.name)).join(', ') : '(none)');

const argError = (message: string) => new ToolArgError(message);

const schema = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {})
});
const S = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'string', description, ...extra });
const N = (description: string) => ({ type: 'number', description });
const I = (description: string) => ({ type: 'integer', description });
const B = (description: string) => ({ type: 'boolean', description });
const A = (items: Record<string, unknown>, description: string) => ({ type: 'array', items, description });

const LOOK_HINTS: Partial<Record<(typeof LOOK_KEYS)[number], string>> = {
  summary: 'one dense, drawable sentence'
};
/**
 * The look fields (sanitizeLook keeps exactly LOOK_KEYS), each a typed property: some function-calling validators refuse
 * an object schema without properties, and a model fills declared keys most reliably (tools.schema.test.ts). Bare
 * except the few hints that change what gets written: the core sits in every director prompt and
 * golden/scenarios.test.ts caps its median.
 */
const lookSchema = {
  type: 'object',
  description: 'Fill every field the user gave (non-humans: species, markings; marks never drift).',
  properties: Object.fromEntries(LOOK_KEYS.map((k) => [k, LOOK_HINTS[k] ? { type: 'string', description: LOOK_HINTS[k] } : { type: 'string' }]))
};

/** A core tool: the description gets its cost prefix ("FREE — …"), the cost is logged per call. */
const define = (
  name: string,
  cost: ToolCost,
  description: string,
  parameters: Record<string, unknown>,
  run: (args: Record<string, unknown>) => Promise<string> | string
): DirectorTool => defineTool(name, cost, description, parameters, run);

// ── Resolution helpers ───────────────────────────────────────────────────────

const findCharacterArg = (doc: ComicDoc, args: Record<string, unknown>): Character | undefined => {
  const id = text(args.id, 80);
  const name = text(args.name, 80);
  return (id && doc.cast.find((c) => c.id === id)) || (name ? resolveCharacter(doc, name) : undefined);
};

const findPlaceArg = (doc: ComicDoc, args: Record<string, unknown>): Place | undefined => {
  const id = text(args.id, 80);
  const name = text(args.name, 80).toLowerCase();
  return (id && doc.places.find((p) => p.id === id)) || (name ? doc.places.find((p) => p.name.trim().toLowerCase() === name) : undefined);
};

const pagesByNumbers = (doc: ComicDoc, numbers: number[]): Page[] => {
  const missing = numbers.filter((n) => !pageByNumber(doc, n));
  if (missing.length) {
    throw argError(`No page ${missing.join(', ')} — the plan has ${doc.pages.length} page${doc.pages.length === 1 ? '' : 's'}.`);
  }
  return [...new Set(numbers)].map((n) => pageByNumber(doc, n)!).sort((a, b) => a.n - b.n);
};

const attachmentRefs = (turn: DirectorTurn, raw: unknown): RefAsset[] => {
  const numbers = intList(raw);
  if (!numbers.length) return [];
  const images = turnImages(turn);
  const carried = images.length > turn.attachments.length;
  const out: RefAsset[] = [];
  for (const n of numbers) {
    const ref = images[n - 1];
    if (!ref) {
      throw argError(
        images.length
          ? `There are only ${images.length} image(s) ${carried ? 'available (this message and earlier unassigned ones)' : 'attached to this message'} (use 1–${images.length}).`
          : 'No images are attached to this message.'
      );
    }
    if (!out.some((r) => r.path === ref.path)) out.push(ref);
  }
  return out;
};

/** Images the user attached to a cast member/place/style go through the refs package (honest caps). */
async function attachRefs(ctx: StudioContext, owner: RefOwner, refs: RefAsset[]): Promise<string> {
  if (!refs.length) return '';
  const added = await addRefs(ctx, owner, refs.map((r) => ({ ...r, addedBy: r.addedBy ?? 'user' })));
  if (added.ops.length) ctx.session.commit(added.ops, { origin: 'director', label: 'Attach photos' });
  return added.message;
}

const summaryFromLook = (look: Partial<CharacterLook>): string =>
  [
    [look.age, look.gender, look.build].filter(Boolean).join(' '),
    look.hair ? `${look.hair} hair` : '',
    look.outfit,
    look.marks
  ]
    .map((s) => text(s, 200))
    .filter(Boolean)
    .join(', ');

const castKindArg = (v: unknown): CastKind | undefined => (typeof v === 'string' && (CAST_KINDS as readonly string[]).includes(v) ? (v as CastKind) : undefined);
/** 2–12 for a group; 1 / absent = a single being. */
const countArg = (v: unknown): number | undefined => {
  const n = int(v);
  return n !== undefined && n >= 2 ? Math.min(12, n) : undefined;
};

// ── Source analysis ──────────────────────────────────────────────────────────

async function storeAndAnalyzeSource(ctx: StudioContext, turn: DirectorTurn, args: Record<string, unknown>): Promise<string> {
  const doc = ctx.session.doc;
  const stored = (doc.source.script || '').trim();
  let script = typeof args.text === 'string' ? args.text.trim() : '';
  if (!script && args.useMessage === true) script = turn.userText.trim();
  // The route already saved the user's full paste/attachment to source.script this turn; the
  // message text the model can see holds only a short excerpt. Never let that excerpt (via
  // useMessage or an inlined text arg) overwrite the full script — read it back instead.
  if (turn.sourceSaved && stored && script.length < stored.length) script = '';
  const fromStore = !script;
  if (fromStore) script = stored;
  if (!script) throw argError('No source text: pass text, set useMessage:true to save the user’s message, or ask the user to paste their script.');
  // Kept as typed (line breaks, spacing); only what jsonb rejects goes, and the clip never splits a pair (P2-GATE L5).
  script = clipText(storableText(script), MAX_SOURCE_CHARS);
  if (!fromStore) ctx.session.commit([{ op: 'source', patch: { script, updatedAt: Date.now() } }], { origin: 'director', label: 'Save the script' });

  const words = (script.match(/\S+/g) || []).length;
  const analyze = args.analyze === true || (args.analyze !== false && script.length >= ANALYZE_SOURCE_MIN_CHARS);
  if (!analyze) return `Saved the source (${words.toLocaleString('en-US')} words).`;
  guardPaidText(ctx, turn);

  const tracker = newTextSpendTracker();
  let analysis: Awaited<ReturnType<typeof analyzeSource>>;
  try {
    analysis = await analyzeSource({
      doc: ctx.session.doc,
      llm: billedLlm(ctx, { stage: 'plan', operation: 'comic.text.writer', tracker }),
      text: script,
      signal: ctx.session.abort.signal
    });
  } finally {
    recordTextSpend(ctx, tracker, 'plan', 'Read the script');
  }

  const current = ctx.session.doc;
  const ops: DocOp[] = [];
  const briefPatch: Record<string, unknown> = {};
  const filled: string[] = [];
  const b = analysis.brief || {};
  for (const key of ['title', 'logline', 'premise', 'genre', 'tone', 'audience', 'setting'] as const) {
    const value = text(b[key], key === 'premise' ? 4000 : 600);
    if (!value) continue;
    const existing = text(current.brief[key]);
    const isDefaultTitle = key === 'title' && (!existing || /^untitled comic$/i.test(existing));
    if (!existing || isDefaultTitle) {
      briefPatch[key] = value;
      filled.push(key);
    }
  }
  if (Array.isArray(b.themes) && b.themes.length && !current.brief.themes?.length) briefPatch.themes = strList(b.themes, 8, 120);
  if (Object.keys(briefPatch).length) ops.push({ op: 'brief', patch: briefPatch });
  for (const note of strList(b.notes, 12, 400)) ops.push({ op: 'note_add', text: note });

  const castNames: string[] = [];
  for (const c of analysis.cast || []) {
    const name = text(c.name, 80);
    if (!name) continue;
    const existing = resolveCharacter(current, name);
    const look = sanitizeLook(c.look) || {};
    if (existing) {
      const lookFill = Object.fromEntries(
        Object.entries(look).filter(([k, v]) => v && !text((existing.look as unknown as Record<string, unknown>)[k]))
      );
      const patch: Partial<Character> = {};
      if (Object.keys(lookFill).length) patch.look = lookFill as unknown as CharacterLook;
      if (!existing.role && c.role) patch.role = text(c.role, 200);
      if (!existing.personality && c.personality) patch.personality = text(c.personality, 1000);
      if (!existing.voice && c.voice) patch.voice = text(c.voice, 600);
      if (Object.keys(patch).length) ops.push({ op: 'character', id: existing.id, patch });
      castNames.push(`${upper(existing.name)} (${existing.tier})`);
      continue;
    }
    const tier = c.tier === 'lead' || c.tier === 'support' || c.tier === 'extra' ? c.tier : 'support';
    const kind = castKindArg((c as { kind?: unknown }).kind);
    const count = countArg((c as { count?: unknown }).count);
    ops.push({
      op: 'character',
      id: newId('c'),
      patch: {
        name,
        tier,
        ...(kind && kind !== 'person' ? { kind } : {}),
        ...(count ? { count } : {}),
        // sanitizeLook already carries species / markings, cleaned (NUL, C1 controls, split surrogates).
        look: { summary: look.summary || summaryFromLook(look), ...look } as CharacterLook,
        ...(c.role ? { role: text(c.role, 200) } : {}),
        ...(c.personality ? { personality: text(c.personality, 1000) } : {}),
        ...(c.voice ? { voice: text(c.voice, 600) } : {})
      }
    });
    castNames.push(`${upper(name)} (${tier})`);
  }

  const placeNames: string[] = [];
  for (const p of analysis.places || []) {
    const name = text(p.name, 80);
    if (!name) continue;
    const existing = current.places.find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
    const look = text(p.look, 1500);
    if (existing) {
      if (!existing.look && look) ops.push({ op: 'place', id: existing.id, patch: { look } });
    } else {
      ops.push({ op: 'place', id: newId('pl'), patch: { name, look } });
    }
    placeNames.push(upper(name));
  }

  let pagesNote = '';
  if (analysis.suggestedPageCount && current.planStatus === 'none' && analysis.suggestedPageCount !== current.format.pageCount) {
    ops.push({ op: 'format', patch: { pageCount: analysis.suggestedPageCount } });
    pagesNote = `; page count set to ${analysis.suggestedPageCount}`;
  } else if (analysis.suggestedPageCount) {
    pagesNote = `; suggested ${analysis.suggestedPageCount} pages`;
  }
  if (ops.length) ctx.session.commit(ops, { origin: 'director', label: 'Read the script' });

  const after = ctx.session.doc;
  return [
    `Saved and read the source (${words.toLocaleString('en-US')} words).`,
    filled.length ? `Brief: ${filled.map((k) => (k === 'title' ? `title “${after.brief.title}”` : k)).join(', ')}.` : 'Brief already set (kept).',
    castNames.length ? `Cast: ${castNames.slice(0, 12).join(', ')}${castNames.length > 12 ? ` +${castNames.length - 12}` : ''}.` : '',
    placeNames.length ? `Places: ${placeNames.slice(0, 10).join(', ')}.` : '',
    pagesNote ? `Format${pagesNote}.` : '',
    analysis.styleHint ? `Style hint from the text: ${text(analysis.styleHint, 300)}` : ''
  ]
    .filter(Boolean)
    .join(' ');
}

// ── Spend helpers ────────────────────────────────────────────────────────────

type SpendKind = 'pages' | 'cover' | 'sheets' | 'edit' | 'style';

/**
 * The comic has at least one drawn image of any kind, style swatches included. Not a lock test: style swatches
 * never lock the model (models.md §3.1) — set_settings uses hasLockedImage. Kept for callers that ask "anything drawn?".
 */
export const hasComicImage = (doc: ComicDoc): boolean => {
  const drawn = (r?: { status?: string; asset?: unknown; history?: unknown[] }) => !!r && (r.status === 'ready' || !!r.asset || !!r.history?.length);
  return (
    doc.pages.some((p) => drawn(p.render)) ||
    drawn(doc.cover.render) ||
    doc.cast.some((c) => drawn(c.sheet)) ||
    doc.places.some((p) => drawn(p.sheet)) ||
    doc.style.options.some((o) => drawn(o.render))
  );
};

/**
 * The comic's image model is fixed (models.md §3.1): it has a lock (persisted, or derived from a legacy doc's
 * generated assets), or a drawn comic image — sheet, place, page or cover — whose model is unknown. Style
 * swatches never lock.
 */
const hasLockedImage = (doc: ComicDoc): boolean => {
  if (deriveLock(doc)) return true;
  const drawn = (r?: { status?: string; asset?: unknown; history?: unknown[] }) => !!r && (r.status === 'ready' || !!r.asset || !!r.history?.length);
  return doc.pages.some((p) => drawn(p.render)) || drawn(doc.cover.render) || doc.cast.some((c) => drawn(c.sheet)) || doc.places.some((p) => drawn(p.sheet));
};

/** No page of the book has ever been drawn (the first render gates for a review). */
const neverDrawn = (doc: ComicDoc) => doc.pages.every((p) => p.render.status !== 'ready' && !p.render.history.length);

/**
 * Why a director-initiated spend must wait for the user's tap even below the 'big' threshold
 * (contract §12.3 gates): a redraw, an unreviewed plan, the first render, or no draw intent.
 * A redraw always asks. Under "never ask" the plan review and the first drawing still ask (unless the person said to
 * skip review); nothing else does there (jobs.ts gateDecision adds a per-turn ceiling). A governed person's stored
 * 'never' is read as 'big' (jobs.ts confirmPolicyFor): they cannot turn approvals off.
 * Style tests always wait (stylepick SC-0): 'policy' when the user asked for looks (a draw or redraw ask, or an ask
 * to see looks the draw words miss: "show me 6 looks", "egernate 3 styles"), else 'no_intent' — a new comic's empty
 * style included. Only "never ask" starts them at once (the daily house runner relies on it).
 */
export function forcedGateReason(doc: ComicDoc, turn: DirectorTurn, kind: SpendKind, opts: { redraw?: boolean; governed?: boolean } = {}): Gate['reason'] | undefined {
  if (opts.redraw) return 'redraw';
  const never = confirmPolicyFor(doc.settings, !!opts.governed) === 'never';
  if (never && kind !== 'pages') return undefined;
  if (kind === 'style') return turn.drawIntent !== 'none' || styleLooksAsk(turn.userText) ? 'policy' : 'no_intent';
  const skip = SKIP_REVIEW_RE.test(turn.userText);
  // Pages written this turn are never drawn unseen: they wait on their card, a redraw included.
  if (kind === 'pages' && (doc.planStatus === 'draft' || turn.plannedThisTurn) && !skip) return 'plan_review';
  if (kind === 'pages' && doc.settings.reviewFirstRender !== false && neverDrawn(doc) && !skip) return 'first_render';
  if (never) return undefined;
  if (turn.drawIntent === 'none') return 'no_intent';
  return undefined;
}

/** The one case with no plan card: "just draw it". The drawing they asked for then follows their own confirm setting. */
export const planReviewOf = (turn: DirectorTurn): { skipReview?: true } => (SKIP_REVIEW_RE.test(turn.userText) ? { skipReview: true } : {});

/** A plan (or a rewrite) landed this turn. On its plan card it waits for Approve, so nothing else is started this turn. */
export const planned = (turn: DirectorTurn, outcome: Awaited<ReturnType<typeof planPages>>): void => {
  turn.plannedThisTurn = true;
  if (outcome.status !== 'done') return;
  if (outcome.wroteUsd) turn.wroteUsd = (turn.wroteUsd ?? 0) + outcome.wroteUsd;
  pushNextSteps(turn, (outcome.nextSteps ?? []).filter((s) => s.action?.type === 'plan_pages'));
  if (!outcome.gate) return;
  turn.gated = true;
  turn.outcome = 'gated';
};

/** The reply itself says what the writing cost (director.ts), so the model never does. */
const costIsSaid = (outcome: Awaited<ReturnType<typeof planPages>>): string =>
  outcome.status === 'done' && outcome.wroteUsd ? ' What the writing cost is added under your reply: do not say it yourself.' : '';

/** The plan was written in this very reply: nothing asks to write it over before the person has read it. */
export const JUST_WRITTEN = 'Refused: the pages were just written in this reply, and the user reads them first. To change some of them, call revise_pages. Nothing was spent.';

/**
 * planPages answered with its question (written pages would all be written again): its one button waits in this reply.
 * Nothing was written, so no writer run is counted, and nothing else that costs starts beside it. One reply asks it once:
 * the newest question takes the place of an earlier one.
 */
export const askedToReplace = (turn: DirectorTurn, outcome: Awaited<ReturnType<typeof planPages>>): boolean => {
  if (outcome.status !== 'blocked' || !outcome.replace) return false;
  const newest = [...turn.cards].reverse().find((c) => writeAgainOf(c));
  turn.cards = turn.cards.filter((c) => c === newest || !writeAgainOf(c));
  turn.paidText = Math.max(0, turn.paidText - 1);
  turn.gated = true;
  turn.outcome = 'gated';
  return true;
};

/**
 * A free change of this turn gave the book other pages while its plan card is open: the card is priced again, in this
 * reply. Returns what the Director is told ('' when no card changed). Not for "just draw it": that asks for no card.
 */
export const repricedPlan = async (ctx: StudioContext, turn: DirectorTurn, before: ComicDoc): Promise<string> => {
  if (planReviewOf(turn).skipReview) return '';
  // The Book card follows the comic by itself: it moves into this reply, priced for the pages there are now.
  if (offerOpen(ctx.session.doc)) return BOOK_COMES;
  const offer = await repricePlan(ctx, before, { confirmed: false, origin: 'director', ...(ctx.caps ? { caps: ctx.caps } : {}) });
  if (!offer) return '';
  turn.cards = turn.cards.filter((c) => !((c.type === 'gate' || c.type === 'breakdown') && c.gateId === offer.replaced));
  turn.cards.push(...offer.cards);
  pushNextSteps(turn, offer.steps);
  // It waits for Approve, so nothing else is started this turn (as when a plan lands).
  turn.gated = true;
  turn.outcome = 'gated';
  return `The plan card's pages changed, so it was priced again.${offer.note}`;
};

/** Handmade Books: the drawing's own offer (page 1 first, or the rest), which waits for Approve whatever the confirm setting. */
type HandmadeDrawAction = Extract<StudioAction, { type: 'handmade_draw' }>;

/**
 * A director spend that would do part of the running plan of work's own steps (the whole book's pages, every missing
 * sheet, the cover the plan still draws): refused, the plan carries it under its one approval. Named pages and
 * characters stay the Director's (a direct ask states its cost as always).
 */
export const planCarries = (doc: ComicDoc, action: { type: string; pageIds?: string[]; characterIds?: string[]; includeCover?: boolean }): string | null => {
  const plan = doc.workPlan;
  if (plan?.status !== 'running') return null;
  const rest = new Set(remainingSteps(plan).map((s) => s.kind));
  const carried =
    (action.type === 'render_pages' && !action.pageIds?.length && rest.has('pages')) ||
    (action.type === 'render_pages' && action.includeCover === true && rest.has('cover')) ||
    (action.type === 'render_sheets' && !action.characterIds?.length && rest.has('sheets')) ||
    (action.type === 'render_cover' && rest.has('cover'));
  return carried
    ? 'Refused: the plan of work the user approved is running and does this step itself. Tell them it is under way (the stepper shows it; Stop pauses it). Nothing was spent.'
    : null;
};

/** What the Director hears when its reply will end on the Book card. */
const BOOK_COMES = 'The Book card comes with your reply: what will be made, its price and the one Approve. Nothing is drawn until the user approves it. Say what changed or what comes next in one line and stop; never state its price and never call render_pages for it.';

/** The approved run has the comic: it draws its own steps, and nothing is offered beside it. */
const isPlanBusy = (doc: ComicDoc): boolean => doc.workPlan?.status === 'running' || doc.workPlan?.status === 'paused';

/** The rest of a run is offered (its card is up): a bare "draw the cover" or "redraw the pages" that would wait for an
 *  Approve is that card's own work, so the card comes with the reply, never a second Approve beside it. */
const asksRestOfRun = async (ctx: StudioContext, turn: DirectorTurn, action: { type: string }, forceGate?: Gate['reason']): Promise<boolean> => {
  const doc = ctx.session.doc;
  if (doc.handmade || doc.workPlan?.kind !== 'run' || !offerOpen(doc) || (action.type !== 'render_pages' && action.type !== 'render_cover')) return false;
  const draw = action as Extract<SpendAction, { type: 'render_pages' | 'render_cover' }>;
  if (draw.safe || (draw.type === 'render_cover' ? draw.textless : draw.pageIds?.length || draw.force || draw.drawOverfull?.length)) return false;
  // Read from the comic as it is now: this turn may have changed what is left.
  if (!planNeedsFor('run', doc).some((n) => n.kind === (draw.type === 'render_cover' ? 'cover' : 'pages'))) return false;
  return !!gateDecision(doc, await quoteSpendFor(ctx, draw), false, { pendingUsd: pendingUsdOf(ctx.session), priorUsd: turn.spentUsd, forceGate, action: draw, governed: neverAskOffFor(ctx, { caps: ctx.caps }) });
};

/**
 * Drawing the whole comic is the Book card's work, never an approval of its own (simple-creation.md § One offer): a draw
 * of every page left that would wait for an Approve anyway. Pages named one by one, a new take, a tamer one, overfull
 * pages asked for by number and a handmade book keep their own; so does "never ask", which waits for nothing. In a turn
 * that wrote pages, everything that draws waits for that card.
 */
async function drawsWholeBook(ctx: StudioContext, turn: DirectorTurn, action: { type: string }, forceGate?: Gate['reason']): Promise<boolean> {
  const doc = ctx.session.doc;
  // Pages were written in this turn: their Book card is on its way with the reply, so nothing at all is drawn before it.
  if (turn.plannedThisTurn && !planReviewOf(turn).skipReview && !doc.handmade && doc.planStatus === 'draft' && offerKindOf(doc) === 'book' && !isPlanBusy(doc)) return true;
  if (await asksRestOfRun(ctx, turn, action, forceGate)) return true;
  if (action.type !== 'render_pages' || doc.handmade || offerKindOf(doc) !== 'book' || doc.workPlan?.status === 'paused') return false;
  const draw = action as Extract<SpendAction, { type: 'render_pages' }>;
  if (draw.pageIds?.length || draw.force || draw.safe || draw.drawOverfull?.length) return false;
  if (offerOpen(doc)) return true;
  const reason = gateDecision(doc, await quoteSpendFor(ctx, draw), false, { pendingUsd: pendingUsdOf(ctx.session), priorUsd: turn.spentUsd, forceGate, action: draw, governed: neverAskOffFor(ctx, { caps: ctx.caps }) });
  return !!reason;
}

async function spend(
  ctx: StudioContext,
  turn: DirectorTurn,
  action: SpendAction | HandmadeDrawAction | FixPanelAction,
  forceGate?: Gate['reason'],
  /** VIS-5 (tools/direct.ts): the person asked for this one small step in their own words (the server read it from the
   *  turn); it starts at once with its quote, and the balance check, budget and a fresher price still stop it. */
  asked = false
): Promise<string> {
  // One approval per turn: once a spend is waiting on the user, stop starting more so a turn
  // can't slip many individually-small spends past the 'big' threshold while one is unapproved.
  const waiting = ctx.session.doc.gate;
  const planWaits = turn.plannedThisTurn && action.type === 'render_pages' && waiting?.status === 'open' && waiting.action.type === 'render_pages';
  if (turn.gated || planWaits) {
    return 'Refused: a spend from this turn is already waiting for the user to approve it. Tell them the estimate and stop; continue after they approve.';
  }
  // Never beyond the approved plan: its own steps are its to run.
  const carried = planCarries(ctx.session.doc, action);
  if (carried) return carried;
  if (await drawsWholeBook(ctx, turn, action, forceGate)) {
    turn.bookAsked = true;
    turn.gated = true;
    turn.outcome = 'gated';
    return BOOK_COMES;
  }
  // priorUsd lets the 'big' gate weigh this spend against what the turn has already started,
  // not just this one call — so N small edits in a turn still gate once their total is "big".
  const started = await startAction(ctx, action, {
    confirmed: asked && !forceGate,
    priorUsd: turn.spentUsd,
    // One "While it draws" card per turn: the run's own folds into one offer_finishing already put up (collectTurnCard).
    collectCard: (card) => collectTurnCard(turn, card),
    collectNextSteps: (steps) => pushNextSteps(turn, steps),
    ...(forceGate ? { forceGate } : {}),
    ...(ctx.caps ? { caps: ctx.caps } : {}),
    origin: 'director'
  });
  const outcome = started.outcome;
  turn.outcome = outcome.status;
  if (outcome.status === 'started') turn.spentUsd += outcome.estimate.usd;
  else if (outcome.status === 'gated') turn.gated = true;
  else if (outcome.status === 'nothing') pushNextSteps(turn, outcome.nextSteps);
  // Renders continue after the turn; the stream stays open until they settle.
  void ctx.track(started.done);
  return outcome.message;
}

/** The Director's one way to start a spend (one approval per turn, the plan's own steps refused, the turn's running
 *  total for the 'big' gate): feature groups use it too (tools/layout.ts fix_panel). */
export { spend as directorSpend };

/**
 * Cap the paid writer calls (page planning, revisions, source analysis) a single turn can
 * run, and stop once the comic is at its budget cap — text spend otherwise goes through
 * neither the approval gate nor the budget, so an over-eager (or injected) run could spend
 * freely. Throws a ToolArgError the model surfaces to the user.
 */
export function guardPaidText(ctx: StudioContext, turn: DirectorTurn): void {
  if (turn.paidText >= MAX_PAID_TEXT_PER_TURN) {
    throw argError('Already ran the writer twice this turn — show the user the result and ask before planning, revising or re-reading the script again.');
  }
  const budget = ctx.session.doc.settings.budgetUsd;
  if (typeof budget === 'number' && budget > 0 && ctx.session.doc.spend.totalUsd >= budget) {
    throw argError('The comic is at its budget cap — ask the user to raise it in Settings before running the writer again.');
  }
  turn.paidText += 1;
}

/**
 * Whether an image of this kind draws on the user's own key: the route of the model that will draw it,
 * exactly as its gate prices it (an own Gemini key draws Google models even beside the platform
 * OpenRouter key). Keys-level when the route can't be resolved.
 */
const imageQuoteIsByok = (ctx: StudioContext, kind: 'page' | 'cover' | 'sheet'): boolean => {
  const doc = ctx.session.doc;
  try {
    return imageRouteFor(resolveImageJob(kind, doc.settings.quality, doc.settings.imageModelOverride, lockOfDoc(doc)).spec, ctx.keys)?.byok ?? spendIsByok(ctx.keys);
  } catch {
    return spendIsByok(ctx.keys);
  }
};

/** The comic's model lock (persisted, or derived from a legacy doc's drawn art): every quote and slot count follows it
 *  (models.md §3.4 item 1), so the director quotes the model that will really draw. */
const lockOfDoc = (doc: ComicDoc) => doc.imageModel ?? deriveLock(doc);

export const priceOf = (ctx: StudioContext, kind: 'page' | 'cover' | 'sheet', count = 1): number => {
  const doc = ctx.session.doc;
  const lock = lockOfDoc(doc);
  return estimateJobs([{ kind, count }], doc.settings.quality, { override: doc.settings.imageModelOverride, byok: imageQuoteIsByok(ctx, kind), ...(lock ? { lock } : {}) }).usd;
};

/**
 * What bringing these pages (and the cover) up to date costs after a change: the quote of the redraw button that follows
 * it, at this person's prices. The pictures of their characters the change makes wrong are drawn first, inside it.
 */
async function redrawUsd(ctx: StudioContext, before: ComicDoc, after: ComicDoc, pages: readonly Page[], cover: boolean): Promise<number> {
  const marked = applyOps(after, pictureMarks(before, after));
  const prices = await priceBookWithin(ctx);
  const usd = (action: SpendAction) => estimateSpendAction(marked, action, spendIsByok(ctx.keys), prices).usd;
  return (pages.length ? usd({ type: 'render_pages', pageIds: pages.map((p) => p.id) }) : 0) + (cover ? usd({ type: 'render_cover' }) : 0);
}

/** What a change of look says instead of happening when it would make drawn pages or the cover out of date; '' when nothing would. */
async function lookStales(ctx: StudioContext, before: ComicDoc, ops: DocOp[], cost: Pick<CostFormatter, 'approx'>): Promise<string> {
  const after = applyOps(before, ops);
  const stale = before.pages.filter((p) => p.render.status === 'ready' && !isPageStale(before, p) && isPageStale(after, p));
  const pages = stale.length;
  const cover = before.cover.render.status === 'ready' && !isTargetStale(before, { kind: 'cover' }) && isTargetStale(after, { kind: 'cover' });
  if (!pages && !cover) return '';
  const usd = await redrawUsd(ctx, before, after, stale, cover);
  const what = [pages ? `${pages} drawn page${pages === 1 ? '' : 's'}` : '', cover ? 'the cover' : ''].filter(Boolean).join(' and ');
  return `Not changed yet: this makes ${what} out of date (redrawing ${cost.approx(usd)}). Tell the user and ask; call again with confirm:true to apply (their drawings stay as they are until they are drawn again).`;
}

/**
 * The page a set of looks draws: the one asked for (by the tool, else in the person's own words), else page 1 once the
 * pages are written and nothing is drawn, so the look they use is already page 1. Undefined: small samples of the story.
 */
function lookPageFor(doc: ComicDoc, asked: number | undefined, userText: string): Page | undefined {
  if (asked === 0) return undefined;
  const wanted = asked ?? styleLooksAsk(userText)?.page;
  if (wanted !== undefined) {
    const page = pageByNumber(doc, wanted);
    if (page?.panels.length) return page;
    throw argError(
      doc.pages.length
        ? `There is no written page ${wanted} (the comic has ${doc.pages.length}). Use one of its pages, or page 0 for small samples.`
        : 'The pages are not written yet, so no page can be drawn. Say so in one line and offer to write the pages first, or small samples (page 0).'
    );
  }
  const first = pageByNumber(doc, 1);
  return first?.panels.length && !doc.handmade && !doc.pages.some((p) => p.render.asset?.path) ? first : undefined;
}

const pageWord = (pages: Page[]) => (pages.length === 1 ? `Page ${pages[0].n}` : `Pages ${joinList(pages.map((p) => String(p.n)))}`);

/** Free safety net after a plan: recurring animals/props drawn in the panels become text-locked cast. */
function castUncastBeings(ctx: StudioContext): string {
  const beings = findUncastBeings(ctx.session.doc);
  if (!beings.length) return '';
  const ops = castOpsForUncast(ctx.session.doc, beings);
  if (!ops.length) return '';
  ctx.session.commit(ops, { origin: 'director', label: 'Add cast' });
  // Companions (tier support) get a model sheet with the next drawing: say what that costs.
  const companions = ops.flatMap((o) => (o.op === 'character' && o.patch.tier === 'support' && o.patch.name ? [o.patch.name] : []));
  const sheetNote = companions.length
    ? ` ${joinList(companions)} ${companions.length === 1 ? 'gets' : 'get'} a model sheet with the next drawing (${costFormatterFor(ctx).approx(priceOf(ctx, 'sheet', companions.length))}); make ${companions.length === 1 ? 'it' : 'them'} text-only (tier extra) to skip that.`
    : '';
  return ` Also added to the cast so they stay consistent: ${describeUncast(beings)} (free; the user can change or remove them).${sheetNote}`;
}

// ── Lettering helpers for edit_panel_text ────────────────────────────────────
// edit_panel_text still reads a line's `style` when one is sent (older prompts, tests), but no longer advertises it:
// dialogue_edit restyles a line, and the core prompt budget (golden/scenarios.test.ts) pays for typed schemas instead.

/** The compact styleArgs subset → a sanitized LetterStylePatch (undefined when nothing valid). */
export function styleFromArgs(raw: unknown): LetterStylePatch | undefined {
  if (!isObject(raw)) return undefined;
  const out: Record<string, unknown> = {};
  if (typeof raw.font === 'string' && (FONT_IDS as readonly string[]).includes(raw.font.trim().toLowerCase())) out.font = raw.font.trim().toLowerCase();
  const size = raw.size;
  if (size === 'larger' || size === 'bigger') out.sizeScale = 1.25;
  else if (size === 'smaller') out.sizeScale = 0.85;
  else if (typeof size === 'number' || (typeof size === 'string' && /^\d+(\.\d+)?$/.test(size))) out.sizeScale = Number(size);
  if (raw.bold === true) out.weight = 700;
  if (raw.bold === false) out.weight = 400;
  const textColor = normalizeColor(raw.text_color);
  if (textColor) out.textColor = textColor;
  const fill = normalizeColor(raw.fill_color);
  if (fill) out.fill = fill;
  if (typeof raw.shape === 'string' && (BUBBLE_SHAPES as readonly string[]).includes(raw.shape.trim().toLowerCase())) out.shape = raw.shape.trim().toLowerCase();
  return sanitizeLetterStylePatch(out);
}

/**
 * The sheet's photo slots, exactly as compileCharacterSheet counts them: the shared cap, the model's
 * character (else object) slots, and the total minus the style board when one is attached.
 */
const sheetRefSlots = (doc: ComicDoc): number => {
  // The locked model's slots (prompts.ts resolveJob follows the lock too), so the count matches what is attached.
  const { spec } = resolveImageJob('sheet', doc.settings.quality, doc.settings.imageModelOverride, lockOfDoc(doc));
  const board = doc.style.board && canServeToOwner(doc.style.board) ? 1 : 0;
  return Math.max(0, Math.min(REF_LIMITS.sheetAuthorRefs, spec.refs.characters > 0 ? spec.refs.characters : spec.refs.objects, spec.refs.total - board));
};

/** A line's lettering patch from the compact style args, parsed by the lettering engine itself (same words as restyle_balloons). */
const lineStyleFromArgs = (doc: ComicDoc, line: Line, raw: unknown): LetterStylePatch | undefined => {
  if (!isObject(raw) || !Object.keys(raw).length) return undefined;
  const patch = styleArgsToPatch(raw, resolveLetterStyle(doc, line));
  return Object.keys(patch).length ? patch : undefined;
};

/** A 9-grid position inside the line's panel → a pinned balloon (page-normalized, clamped). */
function balloonAt(doc: ComicDoc, page: Page, panel: Panel, lineId: string, position: Position): DocOp {
  const boxes = letterBoxesOn(page, panelBoxesFor(doc, page));
  const box = boxes[panel.n - 1] ?? { x: 0, y: 0, w: 1, h: 1 };
  const existing = page.balloons.find((b) => b.lineId === lineId);
  const w = Math.min(existing?.w ?? 0.28, Math.max(0.12, box.w - 0.04));
  const h = 0.09;
  const m = 0.02;
  const col = position.endsWith('left') ? 0 : position.endsWith('right') ? 1 : 0.5;
  const row = position.startsWith('top') ? 0 : position.startsWith('bottom') ? 1 : 0.5;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const x = clamp(box.x + m + (box.w - w - 2 * m) * col, 0, 1 - w);
  const y = clamp(box.y + m + (box.h - h - 2 * m) * row, 0, 1 - h);
  return { op: 'balloon', pageId: page.id, lineId, patch: { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, w: Math.round(w * 1000) / 1000, pinned: true } };
}

/**
 * The `panel` op that adds `speakers` (those not yet in the panel's cast) to it, or [] — never in an off-panel shot (pov /
 * insert / establishing: a voice there is heard, not drawn). Built after the guard (commitGuarded's `follow`), so only
 * the speakers of lines that really commit join the drawn spec.
 */
const castFollow = (d: ComicDoc, pageId: string, panelId: string, speakers: readonly (string | undefined)[]): DocOp[] => {
  const pn = findPage(d, pageId)?.panels.find((p) => p.id === panelId);
  if (!pn || OFF_PANEL_SHOTS.has(pn.shot)) return [];
  const add = [...new Set(speakers.filter((s): s is string => !!s && !pn.castIds.includes(s)))];
  return add.length ? [{ op: 'panel', pageId, id: panelId, patch: { castIds: [...pn.castIds, ...add] } }] : [];
};

const tooLong = (doc: ComicDoc, lines: Pick<Line, 'text'>[]): number => {
  const rule = lineLengthRule(doc.format.language, doc.format.lettering === 'in_art');
  return lines.filter((l) => (rule.unit === 'chars' ? [...l.text.replace(/\s+/g, '')].length : (l.text.match(/\S+/g) || []).length) > rule.perLine).length;
};


// ── Lines by target, recent pages, presence (agent-editor plan §3 A2, B2, B3) ─────────────────────────────────────

const pageIdOfOp = (op: DocOp): string | undefined => {
  const o = op as unknown as { op: string; pageId?: unknown; id?: unknown };
  if (typeof o.pageId === 'string') return o.pageId;
  return (o.op === 'page' || o.op === 'page_panels') && typeof o.id === 'string' ? o.id : undefined;
};

/**
 * The pages the last two turns changed, newest first (the resolver's third widening step, plan §3 B2 step 4): every
 * commit in the session's recent-commit ring since the user message before the latest one. [] without a ring.
 */
export function recentPageIdsOf(ctx: StudioContext): string[] {
  const commits = recentCommitsOf(ctx.session, 0);
  const live = new Set(ctx.session.doc.pages.map((p) => p.id));
  const out: string[] = [];
  let turns = 0;
  for (let i = commits.length - 1; i >= 0 && out.length < 6; i -= 1) {
    for (const op of commits[i].ops) {
      const id = pageIdOfOp(op);
      if (id && live.has(id) && !out.includes(id)) out.push(id);
    }
    if (commits[i].ops.some((op) => op.op === 'message' && op.msg?.role === 'user') && (turns += 1) >= 2) break;
  }
  return out.slice(0, 6);
}

/** Where the resolver looks for this turn: the creator's selection, page and panel, then the recently touched pages. */
const resolveContextOf = (ctx: StudioContext, turn: DirectorTurn): ResolveContext => {
  const recent = recentPageIdsOf(ctx);
  return {
    ...(turn.focus?.lineIds?.length ? { lineIds: turn.focus.lineIds } : {}),
    ...(turn.focus?.pageId ? { pageId: turn.focus.pageId } : {}),
    ...(typeof turn.focus?.panelN === 'number' ? { panelN: turn.focus.panelN } : {}),
    ...(recent.length ? { recentPageIds: recent } : {})
  };
};

const hasTarget = (raw: unknown): raw is Record<string, unknown> => isObject(raw) && Object.keys(raw).length > 0;
const hitWords = (h: LineHit) => `[${h.lineId}] page ${h.pageN} panel ${h.panelN} "${clipText(h.text, 30)}"`;

/**
 * A LINE_TARGET_SCHEMA target (the call's page / panel numbers narrow it) → the lines it names, resolved like
 * dialogue_edit's (the selection first, fuzzy speakers, quoted words), or a fix-it error naming the candidates.
 */
function linesByTarget(ctx: StudioContext, turn: DirectorTurn, raw: Record<string, unknown>, page?: number, panel?: number): LineHit[] {
  if (raw.selected === true && !turn.focus?.lineIds?.length) {
    throw argError('Nothing is selected on the board right now — name the line (line_ids from read_pages, a speaker or its words).');
  }
  const ref = { ...lineRefFromArgs(raw), ...(page !== undefined ? { page } : {}), ...(panel !== undefined ? { panel } : {}) };
  const res = resolveLineRef(ctx.session.doc, ref, resolveContextOf(ctx, turn));
  if (res.status === 'lines' || res.status === 'confirm') return res.lines;
  if (res.status === 'which') throw argError(`That matches ${res.candidates.length} lines: ${res.candidates.map(hitWords).join('; ')}. Pass line_ids, or use dialogue_edit (it asks the user).`);
  if (res.status === 'tap') throw argError(`That could be any of ${res.count} lines. Pass line_ids from read_pages, or ask which one.`);
  throw argError(res.note);
}

/**
 * Where a director tool call is about to work (presence, plan §3 A2 / A4): its page and the balloons it changes, for the
 * `activity` events' `where` (≤ STEER_LIMITS.whereLines ids, one page). Undefined when the call names no page or line,
 * or on any doubt. Read-only and never throws.
 */
export function activityWhere(ctx: StudioContext, turn: DirectorTurn, name: string, args: Record<string, unknown>): ActivityWhere | undefined {
  try {
    const d = ctx.session.doc;
    const pageOf = (n: unknown) => {
      const k = int(n);
      return k === undefined ? undefined : d.pages.find((p) => p.n === k);
    };
    const target = isObject(args.target) ? args.target : undefined;
    let pageId: string | undefined;
    let lineIds: string[] = [];
    const resolved = (raw: unknown) => {
      const res = resolveLineRef(d, lineRefFromArgs(raw), resolveContextOf(ctx, turn));
      return res.status === 'lines' || res.status === 'confirm' ? res.lines : [];
    };
    switch (name) {
      case 'set_line':
      case 'edit_panel_text': {
        if (hasTarget(target)) {
          const hits = resolved({ ...target, ...(int(args.page) !== undefined ? { page: int(args.page) } : {}), ...(int(args.panel) !== undefined ? { panel: int(args.panel) } : {}) });
          pageId = hits[0]?.pageId;
          lineIds = hits.map((h) => h.lineId);
          break;
        }
        const page = pageOf(args.page);
        const panel = page?.panels.find((p) => p.n === int(args.panel));
        pageId = page?.id;
        if (panel) lineIds = name === 'set_line' ? [panel.lines[(int(args.line) ?? 0) - 1]?.id].filter((id): id is string => !!id) : panel.lines.map((l) => l.id);
        break;
      }
      case 'dialogue_edit': {
        if (args.action === 'add') {
          const ref = lineRefFromArgs(target);
          pageId = (typeof ref.page === 'number' ? pageOf(ref.page)?.id : undefined) ?? turn.focus?.pageId;
          break;
        }
        const hits = resolved(target);
        pageId = hits[0]?.pageId;
        lineIds = hits.map((h) => h.lineId);
        break;
      }
      case 'arrange_balloons':
      case 'restyle_balloons': {
        const page = pageOf(args.page ?? target?.page);
        pageId = page?.id;
        const ids = Array.isArray(target?.line_ids) ? target!.line_ids.filter((x): x is string => typeof x === 'string') : [];
        lineIds = ids.length ? ids : target?.selected === true || (!target && name === 'arrange_balloons') ? turn.focus?.lineIds ?? [] : [];
        if (!pageId && lineIds.length) pageId = d.pages.find((p) => p.panels.some((pn) => pn.lines.some((l) => l.id === lineIds[0])))?.id;
        break;
      }
      case 'edit_page':
        pageId = pageOf(args.page)?.id;
        break;
      default:
        return undefined;
    }
    const onPage = pageId ? new Set(d.pages.find((p) => p.id === pageId)?.panels.flatMap((pn) => pn.lines.map((l) => l.id)) ?? []) : undefined;
    lineIds = [...new Set(lineIds)].filter((id) => !onPage || onPage.has(id)).slice(0, STEER_LIMITS.whereLines);
    if (!pageId && !lineIds.length) return undefined;
    return { ...(pageId ? { pageId } : {}), ...(lineIds.length ? { lineIds } : {}) };
  } catch {
    return undefined;
  }
}

/** Where a balloon sits in its panel, as one of the nine cells (its top-centre), for read_pages. */
const cellIn = (b: { x: number; y: number; w: number }, box: { x: number; y: number; w: number; h: number }): string => {
  const third = (v: number) => Math.max(0, Math.min(2, Math.floor(v * 3)));
  const col = third(box.w > 0 ? (b.x + b.w / 2 - box.x) / box.w : 0.5);
  const row = third(box.h > 0 ? (b.y + 0.02 - box.y) / box.h : 0.5);
  return POS9[row * 3 + col];
};

/** read_pages' facts about one line's balloon: its cell, pinned or locked, where its tail points, its own style. */
function balloonFacts(d: ComicDoc, page: Page, panelIndex: number, line: Line, boxes: { x: number; y: number; w: number; h: number }[]): string {
  const bits: string[] = [];
  const b = page.balloons.find((x) => x.lineId === line.id);
  if (b) {
    const box = boxes[panelIndex] ?? { x: 0, y: 0, w: 1, h: 1 };
    bits.push(cellIn(b, box));
    if (b.locked) bits.push('locked');
    else if (b.pinned) bits.push('pinned');
    if (typeof b.tailX === 'number' && typeof b.tailY === 'number') {
      const panelN = page.panels[panelIndex]?.n;
      const near = (page.render.qc?.heads ?? [])
        .filter((m) => m.panel === panelN && m.characterId)
        .map((m) => {
          const tip = m.mouth ?? m.head;
          return { id: m.characterId!, dist: Math.hypot(tip.x - b.tailX!, tip.y - b.tailY!) };
        })
        .sort((a, z) => a.dist - z.dist)[0];
      const who = near && near.dist <= 0.12 ? d.cast.find((c) => c.id === near.id)?.name : undefined;
      bits.push(`tail → ${who ? upper(who) : 'set by hand'}`);
    }
  }
  if (line.style && Object.keys(line.style).length) bits.push(`own style: ${describeStyle(line.style) || 'custom'}`);
  return bits.length ? ` · ${bits.join(' · ')}` : '';
}

// ── Tool set ─────────────────────────────────────────────────────────────────

/**
 * Plan §4.1/§4.7: a director line edit reports the panel's word budget, measured on the boxes the words are lettered
 * into ("That makes panel 6 about 34 words; it holds about 32."). Free; never blocks the edit (undefined on failure).
 */
const panelBudgetNote = (d: ComicDoc, pageId: string, panelId: string): string | undefined => {
  try {
    const page = findPage(d, pageId);
    const index = page ? page.panels.findIndex((p) => p.id === panelId) : -1;
    return page && index >= 0 ? panelBudgetSentence(d, page, index) : undefined;
  } catch {
    return undefined;
  }
};

/** "in the style of <Name>", "à la <Name>", "inspired by <Name>": a capitalised name after the phrase is someone's look. */
const AFTER_NAME_RE = /\b(?:[Ii]n the style of|[Ii]n the manner of|[Ii]nspired by|[Aa] la)\s+(?:(?:[Tt]he|[Aa]n?)\s+)?([A-Z][\p{L}'’-]*)/gu;
/** Capitalised words after those phrases that name a place, a period or a movement, not a person or a brand. */
const GENERIC_STYLE_WORD_RE =
  /^(?:Japanese|Chinese|Korean|Indian|Persian|Mughal|Arabic|French|Franco|Belgian|Italian|Spanish|Mexican|German|Dutch|Swiss|Nordic|Scandinavian|Celtic|Russian|Soviet|American|British|European|Asian|African|Western|Eastern|Art|Ukiyo|Renaissance|Baroque|Rococo|Victorian|Edwardian|Gothic|Medieval|Golden|Silver|Bronze|Modern|Classic|Classical|Vintage|Retro|Pop|Noir|Manga|Anime|Old|Early|Late|Mid|Bauhaus|Impressionist|Expressionist|Cubist|Futurist|Risograph|Riso|Woodblock|Watercolou?r|Ink|Sunday|Saturday)$/;

/**
 * Whether a style direction names an artist, studio or brand (assets.md §13): never sent to the image model. A Studio
 * Original's title is the one exemption (OWNER-DECISIONS #11; style-from-drawings.md § Studio Originals as looks): it is
 * taken out first, so "in the style of West of the Glass Hills" passes while "…, drawn like <a real artist>" does not.
 * One rule; LAY-5 reuses it.
 */
export const namesArtistOrBrand = (name: string, spec: string): boolean => {
  const text = foldAccents(withoutKitTitles(`${name}. ${spec}`));
  if (LIBRARY_IP_BLOCKLIST.test(text) || STYLE_NAME_RE.test(text) || detectNamedIp(text).length) return true;
  return [...text.matchAll(AFTER_NAME_RE)].some((m) => !GENERIC_STYLE_WORD_RE.test(m[1]));
};

/**
 * Style words that name a Studio Original are its look, not a spec (style-from-drawings.md § Studio Originals as looks):
 * the image model never reads a title, so set_style and propose_styles send the Director to use_image {original}, which
 * adopts the real kit (or, for a book that isn't out yet, says so with the closest published one). With style samples
 * off there is no kit to adopt, so the Director describes the technique instead.
 */
export const kitTitleRedirect = (words: string, samplesOn: boolean): string | undefined => {
  const hit = kitTitleIn(words);
  if (!hit) return undefined;
  if (!samplesOn) return 'Describe the technique in plain words (medium, linework, colour, shading), not a book title, and call again.';
  if (hit.held) {
    const closest = HELD_TITLES[hit.key].closest;
    return `That Studio Original isn't out yet. Call use_image {original:"${hit.key}"}: it says so and offers the closest published look (${ORIGINAL_STYLE_KITS[closest].title}).`;
  }
  return `That names a Studio Original: call use_image {original:"${hit.key}"} to give this comic its real look (free, with Undo), not a written spec.`;
};

export function buildDirectorTools(ctx: StudioContext, turn?: DirectorTurn): DirectorTool[] {
  const state =
    turn ||
    createDirectorTurn({
      attachments: latestUserMessage(ctx.session.doc)?.attachments || [],
      userText: latestUserMessage(ctx.session.doc)?.text || ''
    });
  const doc = () => ctx.session.doc;
  // The director's own gates, judged for this person (a governed person cannot turn approvals off).
  const gateReason = (d: ComicDoc, kind: SpendKind, o: { redraw?: boolean } = {}) => forcedGateReason(d, state, kind, { ...o, governed: neverAskOffFor(ctx) });
  // Every director edit is one undoable step with a short human label (origin 'director', contract §7).
  // New clothes, a look or colours mark the pictures that show the old ones, exactly as a change in the editor does; an
  // upload or an older picture the person chose is left alone (pictureFreshness.ts).
  const commit = (ops: DocOp[], label?: string) => ctx.session.commit(withPictureMarks(ctx.session.doc, ops), { origin: 'director', ...(label ? { label } : {}) });
  const byok = () => spendIsByok(ctx.keys);
  // Your drawings lead (COMIC_STYLE_SAMPLES): off, the director sees today's tools byte for byte.
  const samplesOn = styleSamplesOn(ctx.caps);
  const shapesOn = planFlagOn('shapes', ctx.caps?.admin === true);
  // Prices in the user's terms (governed users: "≈2% of your usage", never dollars).
  const cost = costFormatterFor(ctx);
  /** letterStyle.auto: the preset follows the comic (kids → storybook, manga, webtoon, noir) — free, never over a manual pick. */
  const followLetteringPreset = (): string => {
    const d = doc();
    const ls = d.letterStyle ?? DEFAULT_LETTERING;
    if (!ls.auto || d.format.lettering === 'in_art') return '';
    if (presetFitsComic(ls.presetId, d.format, d.brief)) return '';
    const fit = presetForComic(d.format, d.brief);
    // Guarded (A3): a lettering pick the creator made while the director worked wins over the automatic follow.
    const g = commitGuarded(ctx, state, [{ op: 'letter_style', patch: { presetId: fit, auto: true, keepOverrides: true } }], 'Lettering preset');
    if (!g.allowed.length) return ` ${g.note}`;
    return ` Lettering now uses the ${fit.replace(/_/g, ' ')} preset to fit (free; it was on automatic).`;
  };
  const captured = (fact: string) => {
    if (fact && !state.captured.includes(fact) && state.captured.length < 12) state.captured.push(fact);
  };
  /**
   * The message only asks something, and the story is there: what is saved is told, never written over. `change` is the
   * model saying that they did ask for one, so a request in any words still goes through.
   */
  const askedOnly = (change: unknown): boolean => change !== true && onlyAsks(state.userText) && hasStoryNow();
  const hasStoryNow = () => { const d = doc(); return !!(d.brief.premise || d.brief.logline || d.source.script || d.cast.length || d.pages.length); };
  const ONLY_ASKED = 'The message only asks, so the saved story stays as it is. Answer from the DOC SUMMARY. If they did ask for this change, call again with change:true.';
  const noteDown = (notes: string[]): string => {
    commit(notes.map((n): DocOp => ({ op: 'note_add', text: n })), notes.length === 1 ? 'Note' : 'Notes');
    captured(notes.length === 1 ? 'your note' : 'your notes');
    return `Noted (${doc().brief.notes.length} notes total).`;
  };
  /** Take somebody or somewhere out: at once when the message says so (or this turn made them), else on one free button. */
  const takeOut = (op: 'character_remove' | 'place_remove', it: { id: string; name: string }, rest: () => string): string => {
    const name = upper(it.name);
    if (state.added?.includes(it.id) || asksToTakeOut(state.userText, it.name)) {
      state.removals = state.removals?.filter((r) => r.id !== it.id);
      commit([{ op, id: it.id }], `Remove ${name}`);
      captured(`removed ${it.name}`);
      return `Removed ${name}. ${rest()}`;
    }
    state.removals = [...(state.removals ?? []).filter((r) => r.id !== it.id && offeredOut(r)), { op, id: it.id, name: it.name }];
    offerRemovals();
    return `Not removed: the message doesn't say to take ${name} out, so ${name} is still in the comic. A free button for it is in your reply. Don't say ${name} is gone. ${rest()}`;
  };
  const offeredOut = (r: { id: string }) => doc().cast.some((c) => c.id === r.id) || doc().places.some((p) => p.id === r.id);
  /** The one card with that button, made again with every name offered this turn. */
  const offerRemovals = (): void => {
    const out = state.removals ?? [];
    const d = doc();
    const names = joinList(out.map((r) => r.name));
    const one = out.length === 1;
    const ops = out.map((r): DocOp => ({ op: r.op, id: r.id }));
    // A free button never puts a drawn page out of date: then the card says how to ask, and the person's own words do it.
    const after = applyOps(d, ops, d.updatedAt);
    const drawn = d.pages.filter((p) => p.render.status === 'ready' && !isPageStale(d, p) && isPageStale(after, after.pages.find((q) => q.id === p.id) ?? p));
    const card = drawn.length
      ? noticeCard('info', `${names} ${one ? 'is' : 'are'} on ${drawn.length === 1 ? 'a page that is' : 'pages that are'} already drawn, so nothing was taken out. To do it anyway, write "remove ${names}".`)
      : ({ ...noticeCard('info', `${names} ${one ? 'is' : 'are'} still in your comic.`), fixes: [{ label: `Take ${names} out`, free: true, action: { type: 'patch', ops } }] } as Card);
    state.cards = [...state.cards.filter((c) => c.id !== state.removalCard), card];
    state.removalCard = card.id;
  };
  const dropCharacter = (args: Record<string, unknown>): string => {
    const c = findCharacterArg(doc(), args);
    if (!c) throw argError(`No such character. Cast: ${castList(doc())}.`);
    return takeOut('character_remove', c, () => `Cast: ${castList(doc())}.`);
  };
  const dropPlace = (args: Record<string, unknown>): string => {
    const p = findPlaceArg(doc(), args);
    if (!p) throw argError(`No such place. Places: ${placeList(doc())}.`);
    return takeOut('place_remove', p, () => `Places: ${placeList(doc())}.`);
  };

  return [
    define(
      'update_brief',
      'free',
      'Save story facts the user stated; only changed fields.',
      schema({
        title: { type: 'string' },
        logline: S('One-sentence pitch.'),
        premise: { type: 'string' },
        genre: { type: 'string' },
        tone: { type: 'string' },
        audience: S('e.g. kids 6–9.'),
        setting: { type: 'string' },
        themes: { type: 'array', items: { type: 'string' } },
        notes: A({ type: 'string' }, "Decisions or wishes that fit no other field ('no gore'), one idea each."),
        change: B('They asked to change what is saved.')
      }),
      (args) => {
        const patch: Record<string, unknown> = {};
        for (const key of ['title', 'logline', 'premise', 'genre', 'tone', 'audience', 'setting'] as const) {
          const v = text(args[key], key === 'premise' ? 4000 : key === 'setting' ? 1000 : 600);
          if (v) patch[key] = key === 'title' ? v.slice(0, 200) : v;
        }
        if (args.themes !== undefined) patch.themes = strList(args.themes, 12, 120);
        const notes = strList(args.notes, 12, 500);
        if (!Object.keys(patch).length && !notes.length) throw argError('Pass at least one brief field.');
        const was = doc().brief;
        const wordsOf = (v: unknown): string => (Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : '').trim();
        const saved = (key: string): string => wordsOf(was[key as keyof typeof was]);
        const same = (key: string) => saved(key).toLowerCase() === wordsOf(patch[key]).toLowerCase();
        for (const key of Object.keys(patch)) if (saved(key) && same(key)) delete patch[key];
        const asking = askedOnly(args.change);
        const held = asking ? Object.keys(patch).filter((key) => saved(key) && !(key === 'title' && untitledTitle(was.title))) : [];
        for (const key of held) delete patch[key];
        if (asking && !Object.keys(patch).length) return `Nothing changed. ${ONLY_ASKED}`;
        const noted = notes.length && !asking ? noteDown(notes) : '';
        if (!Object.keys(patch).length) return noted || 'Nothing changed: the brief says that already.';
        // What was there and is not any more: the person hears it from the reply, never finds it out.
        const replacedParts = Object.keys(patch).filter((key) => saved(key) && !(key === 'title' && untitledTitle(was.title)));
        commit([{ op: 'brief', patch }], 'Story details');
        if (typeof patch.title === 'string') captured(`the title “${patch.title}”`);
        if (typeof patch.audience === 'string') captured(`for ${patch.audience}`);
        if (typeof patch.setting === 'string') captured(`set at ${String(patch.setting).slice(0, 60)}`);
        if (typeof patch.genre === 'string') captured(String(patch.genre));
        if (!state.captured.length) captured('the story notes');
        const lettering = patch.audience !== undefined || patch.genre !== undefined || patch.tone !== undefined ? followLetteringPreset() : '';
        const told = replacedParts.length
          ? ` This replaced what was saved: ${replacedParts.map((key) => `${key} "${clipText(saved(key), 90)}" → "${clipText(wordsOf(patch[key]), 90)}"`).join('; ')}. Say in one line what changed.`
          : '';
        // Another story or another setting: what still carries the old one by name is worth a look.
        const d = doc();
        const moved = replacedParts.some((key) => key === 'premise' || key === 'setting' || key === 'logline') || (patch.setting !== undefined && d.places.some((p) => !state.added?.includes(p.id)));
        const old = moved
          ? [patch.title === undefined && !untitledTitle(d.brief.title) ? `the title "${clipText(d.brief.title, 60)}"` : '', d.places.length ? `places: ${placeList(d)}` : '', d.cast.length ? `cast: ${castList(d)}` : ''].filter(Boolean)
          : [];
        const check = old.length ? ` Still from before: ${old.join('; ')}. Rename what no longer fits (newName); take nobody out unless they said so.` : '';
        const kept = held.length ? ` Left as saved: ${held.join(', ')}. ${ONLY_ASKED}` : '';
        return `Brief updated: ${Object.keys(patch).join(', ')}.${told}${check}${kept}${lettering}${noted ? ` ${noted}` : ''}`;
      }
    ),

    define(
      'add_notes',
      'free',
      "Record the user's decisions or wishes that fit no brief field ('no gore', 'ends on a cliffhanger').",
      schema({ notes: A({ type: 'string' }, 'Short notes, one idea each.') }, ['notes']),
      (args) => {
        const notes = strList(args.notes, 12, 500);
        if (!notes.length) throw argError('Pass notes as a list of short strings.');
        if (askedOnly(false)) return `Nothing noted. ${ONLY_ASKED.replace(' If they did ask for this change, call again with change:true.', '')}`;
        return noteDown(notes);
      }
    ),

    define(
      'set_format',
      'free',
      'Set the format. If drawn pages would go out of date, the first call only reports it (confirm:true applies).',
      schema({
        kind: { type: 'string', enum: COMIC_KINDS },
        pageCount: I('1–40.'),
        pageAspect: S('2:3 = a standard comic page.', { enum: ASPECT_RATIOS }),
        panelsPerPage: S(`"auto" = ${PANEL_LIMITS.autoTypical}–4 big panels, the dialogue decides.`, {
          enum: ['auto', ...PANEL_LIMITS.uiChoices.map(String)]
        }),
        readingDirection: S('ltr, or rtl for manga.', { enum: ['ltr', 'rtl'] }),
        lettering: S('overlay (default) = editable balloons.', { enum: LETTERING_MODES }),
        colorMode: { type: 'string', enum: COLOR_MODES },
        language: S('BCP-47 (en, hi, te).'),
        // Story shapes (COMIC_STORY_SHAPES): the genre picks one by itself; this is for a person who asks for another.
        ...(shapesOn ? { storyShape: S('How the next plan is paced. The genre decides; set it only when the user asks.', { enum: STORY_SHAPE_IDS }) } : {}),
        confirm: B('Apply although drawn pages go stale.')
      }),
      async (args) => {
        const raw: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(args)) if (k !== 'confirm' && v !== undefined && v !== null && v !== '') raw[k] = v;
        // The page family is arrange_book's alone (offered only with composed pages on), never a format field said here.
        delete raw.layoutFamily;
        delete raw.layoutVariety;
        delete raw.storyShapeBy;
        delete raw.pageCountBy;
        if (!shapesOn) delete raw.storyShape;
        else if (raw.storyShape !== undefined) raw.storyShapeBy = 'person';
        if (typeof raw.pageCount === 'string') raw.pageCount = int(raw.pageCount);
        if (raw.panelsPerPage !== undefined && raw.panelsPerPage !== 'auto') {
          raw.panelsPerPage = int(raw.panelsPerPage);
          // Plan §4.1 / §4.7: the director offers the Format panel's choices (2–6; the fit check still applies). Old
          // docs and authors' own scripts keep up to PANEL_LIMITS.codeMax; nothing here rewrites them.
          if (!(PANEL_LIMITS.uiChoices as readonly number[]).includes(raw.panelsPerPage as number)) {
            throw argError(`panelsPerPage is "auto" or one of ${PANEL_LIMITS.uiChoices.join(', ')} (bigger panels fit their words better).`);
          }
        }
        // What the person asked for, before the format's own 1–40 bound (a young creator's "100 pages" is said back as 100).
        const askedPages = typeof raw.pageCount === 'number' && Number.isFinite(raw.pageCount) ? Math.round(raw.pageCount) : undefined;
        let patch;
        try {
          patch = sanitizeFormatPatch(raw);
        } catch (err) {
          throw argError(err instanceof StudioError ? err.userMessage : 'Invalid format.');
        }
        if (!Object.keys(patch).length) throw argError('Pass at least one format field.');
        // A young creator who asks for a big book gets YOUNG_ASK_MAX pages (owner decision 5), said in one line.
        const tv = state.voice ?? turnVoiceOf(ctx, doc(), { text: state.userText });
        let clampedLine = '';
        const asked = askedPages ?? patch.pageCount;
        if (patch.pageCount !== undefined && asked !== undefined && tv.young && youngAsk(asked, true) !== asked) {
          patch.pageCount = Math.min(patch.pageCount, youngAsk(asked, true));
          clampedLine = ` Say it in one line: "${studioLine('book_clamped', tv.voice, { asked, pages: `${patch.pageCount} pages` }, tv.seed)}"`;
        }
        const before = doc();
        // Written pages have the length they have. Another one is the whole plan written again, so it is a priced question
        // (planPages asks it) and nothing is set before the new pages are there.
        const written = before.pages.some(isWritten);
        const newLength = written && patch.pageCount !== undefined && patch.pageCount !== before.pages.length ? patch.pageCount : undefined;
        const sameLength = written && patch.pageCount !== undefined && newLength === undefined;
        if (written) delete patch.pageCount;
        // The number is theirs when they said it; a range ("15-20 pages") leaves the plan its room inside it.
        else if (shapesOn && patch.pageCount !== undefined && statedPageCount(state.userText) !== undefined && !statedPageRange(state.userText)) patch.pageCountBy = 'person';
        const looksAsk = newLength === undefined ? null : styleLooksAsk(state.userText);
        if (looksAsk && !asksForPages(state.userText)) throw argError(drawnLooksRedirect(looksAsk));
        const askLength = async (): Promise<string> => {
          if (newLength === undefined) return sameLength ? `The comic has ${before.pages.length} pages already.` : '';
          if (state.wrotePlan) return JUST_WRITTEN;
          state.askedPages = newLength;
          const instructions = state.cards.map(writeAgainOf).find((a) => a)?.instructions;
          const outcome = await planPages(ctx, { pageCount: newLength, askOnly: true, ...(instructions ? { instructions } : {}) }, { collectCard: (c) => state.cards.push(c), origin: 'director' });
          askedToReplace(state, outcome);
          return outcome.message;
        };
        if (!Object.keys(patch).length) return `${await askLength()}${clampedLine}`;
        // Another kind brings its own page layouts, unless the person chose the ones the comic has.
        if (patch.kind) Object.assign(patch, layoutForKind(before, patch.kind, ctx.caps));
        // Tell BEFORE staling paid art (director.md §3.8.4): count drawn pages this change would make out of date.
        const preview: ComicDoc = { ...before, format: { ...before.format, ...patch } };
        const staled = before.pages.filter((p) => p.render.status === 'ready' && !isPageStale(before, p) && isPageStale(preview, p));
        const coverStaled = before.cover.render.status === 'ready' && !isTargetStale(before, { kind: 'cover' }) && isTargetStale(preview, { kind: 'cover' });
        if ((staled.length || coverStaled) && args.confirm !== true) {
          const usd = await redrawUsd(ctx, before, preview, staled, coverStaled);
          const what = [staled.length ? `${staled.length} drawn page${staled.length === 1 ? '' : 's'}` : '', coverStaled ? 'the cover' : ''].filter(Boolean).join(' and ');
          return `Not changed yet: this makes ${what} out of date (redrawing ${cost.approx(usd)}). Tell the user and ask; call again with confirm:true to apply (they can also keep the drawings as they are).`;
        }
        commit([{ op: 'format', patch }], 'Format');
        const f = doc().format;
        logger.info('comic_format_changed', { projectId: ctx.projectId, by: 'director', keys: Object.keys(patch) });
        const length = await askLength();
        if (patch.pageCount !== undefined || patch.pageAspect) captured(`${f.pageCount} page${f.pageCount === 1 ? '' : 's'}, ${f.pageAspect}`);
        else captured('the format');
        const stale = staled.length ? ` ${staled.length} drawn page${staled.length === 1 ? ' is' : 's are'} now out of date (redraw ${cost.approx(await redrawUsd(ctx, before, preview, staled, false))}, or keep them).` : '';
        const lettering = patch.kind !== undefined || patch.lettering !== undefined ? followLetteringPreset() : '';
        // A storybook set above its new-plan maximum: say what new plans will do (PD-2; existing pages untouched).
        const clamp = patch.panelsPerPage !== undefined || patch.kind !== undefined ? panelCountNote(f) : undefined;
        return `Format: ${f.kind}, ${f.pageCount} pages, ${f.pageAspect}, panels ${f.panelsPerPage}, ${f.readingDirection}, ${f.lettering} lettering, ${f.colorMode}, ${f.language}.${patch.storyShape ? ` The next plan is paced as: ${STORY_SHAPES[patch.storyShape].label}.` : ''}${stale}${lettering}${clamp ? ` ${clamp}` : ''}${length ? ` ${length}` : ''}${clampedLine}`;
      }
    ),

    define(
      'save_source',
      'text',
      "Store the user's script/story as the source: text, or useMessage:true for this message; no arguments = read what was already saved. Long material is analyzed (brief, cast, places).",
      schema({
        text: { type: 'string' },
        useMessage: { type: 'boolean' },
        analyze: B('Force or skip the analysis (default: when long).')
      }),
      (args) => storeAndAnalyzeSource(ctx, state, args)
    ),

    define(
      'upsert_character',
      'free',
      'Create/update a cast member: people AND recurring animals, creatures, robots, toys, vehicles, key props (by id or name). attachmentRefs = image numbers of them (all kept).',
      schema(
        {
          id: { type: 'string' },
          name: S('Unnamed beings: a descriptive name ("Ducklings").'),
          newName: { type: 'string' },
          kind: S('Absent = person.', { enum: CAST_KINDS }),
          count: I('2–12 = a group drawn as one identity.'),
          tier: S('lead/support get a model sheet; extra = text only.', { enum: ['lead', 'support', 'extra'] }),
          role: { type: 'string' },
          look: lookSchema,
          personality: { type: 'string' },
          voice: { type: 'string' },
          attachmentRefs: { type: 'array', items: { type: 'integer' } },
          change: B('They asked for this change.')
        },
        ['name']
      ),
      async (args) => {
        const d = doc();
        const existing = findCharacterArg(d, args);
        const name = text(args.name, 80);
        const newName = text(args.newName, 80);
        if (!existing && !name) throw argError('Pass the character name.');
        const finalName = newName || existing?.name || name;
        const clash = d.cast.find((c) => c.id !== existing?.id && c.name.trim().toLowerCase() === finalName.toLowerCase());
        if (clash) throw argError(`There is already a character named ${upper(clash.name)} (id ${clash.id}).`);
        // sanitizeLook covers every look line incl. species / markings (cleaned; never re-read raw).
        const look: Record<string, string> = { ...(sanitizeLook(args.look) || {}) };
        for (const k of Object.keys(look)) if (!look[k]) delete look[k];
        const refs = attachmentRefs(state, args.attachmentRefs);
        if (!refs.length && !state.added?.includes(existing?.id ?? '') && askedOnly(args.change)) return `Nothing changed. ${ONLY_ASKED}`;
        const tier = args.tier === 'lead' || args.tier === 'support' || args.tier === 'extra' ? args.tier : undefined;
        const kind = castKindArg(args.kind);
        const count = args.count === undefined ? undefined : countArg(args.count) ?? 1;
        const patch: Partial<Character> = {};
        if (!existing || newName) patch.name = finalName;
        if (tier) patch.tier = tier;
        if (kind && (existing ? (existing.kind ?? 'person') !== kind : kind !== 'person')) patch.kind = kind;
        if (count !== undefined && (existing ? (existing.count ?? 1) !== count : count > 1)) patch.count = count;
        for (const key of ['role', 'personality', 'voice'] as const) {
          const v = text(args[key], key === 'role' ? 200 : 1000);
          if (v) patch[key] = v;
        }
        let id: string;
        let note = '';
        if (existing) {
          id = existing.id;
          if (Object.keys(look).length) patch.look = look as unknown as CharacterLook;
          if (!Object.keys(patch).length && !refs.length) throw argError(`Nothing to change for ${upper(existing.name)}.`);
          const ops: DocOp[] = Object.keys(patch).length ? [{ op: 'character', id, patch }] : [];
          const before = d;
          if (ops.length) commit(ops, `Cast: ${upper(finalName)}`);
          const target = { kind: 'sheet', id } as const;
          const drawn = existing.sheet.status === 'ready' && !!existing.sheet.asset;
          const marked = drawn && doc().cast.find((c) => c.id === id)?.sheet.status === 'stale';
          if (marked) {
            note = ` ${upper(finalName)}'s picture still shows the old look (a new one ${cost.approx(priceOf(ctx, 'sheet'))}, when the user wants it).`;
          } else if (drawn && specHashFor(before, target) !== specHashFor(doc(), target)) {
            // Their own drawing or upload, an older one they went back to, or one from before the record: never drawn over by itself.
            note = ` ${upper(finalName)}'s picture was kept as it is, so new drawings still follow it. Say so (a new one ${cost.approx(priceOf(ctx, 'sheet'))}, only if the user asks).`;
          }
          // The drawn pages that show them change with it: named, with the one price that draws the picture and the pages.
          const now = doc();
          const behind = now.pages.filter((p) => p.render.status === 'ready' && isPageStale(now, p) && !isPageStale(before, before.pages.find((b) => b.id === p.id) ?? p));
          if (behind.length) {
            // The quote their redraw chip shows and the run bills: the missing picture is drawn first, inside it.
            const usd = estimateSpendAction(now, { type: 'render_pages', pageIds: behind.map((p) => p.id) }, byok(), await priceBookWithin(ctx)).usd;
            note = `${marked ? '' : note} ${behind.length === 1 ? `Page ${behind[0].n} still shows` : `Pages ${behind.map((p) => p.n).join(', ')} still show`} the old look. Say so in one clause, with the one price to bring ${behind.length === 1 ? 'it' : 'them'} up to date (${cost.approx(usd)}${marked ? `, ${upper(finalName)}'s new picture included` : ''}); draw nothing without their yes.`;
          }
        } else {
          const nonHuman = !!kind && kind !== 'person';
          patch.tier = tier || (nonHuman ? 'support' : d.cast.some((c) => c.tier === 'lead') ? 'support' : 'lead');
          patch.look = { ...look, summary: look.summary || summaryFromLook(look) } as CharacterLook;
          id = newId('c');
          commit([{ op: 'character', id, patch }], `Add ${upper(finalName)}`);
          (state.added ??= []).push(id);
        }
        // Every attached photo is kept (honest caps from the refs package) — never a silent slice.
        const refNote = refs.length ? ` ${await attachRefs(ctx, { kind: 'character', id }, refs)}` : '';
        const saved = doc().cast.find((c) => c.id === id);
        if (refs.length && saved) {
          // The compiler's own photo cap (models differ in character slots; a style board takes one).
          const slots = sheetRefSlots(doc());
          if (saved.tier !== 'extra' && saved.sheet.status === 'ready' && sheetRefsChanged(saved, slots)) {
            note += ` The sheet was drawn from older photos — offer a redraw (${cost.approx(priceOf(ctx, 'sheet'))}); do not redraw without asking.`;
          } else if (saved.tier !== 'extra' && !saved.sheet.asset) {
            note += ` No sheet yet — offer to make ${upper(finalName)}'s model sheet from these photos (${cost.approx(priceOf(ctx, 'sheet'))}).`;
          }
        }
        const missing = saved && !saved.look.summary ? ' No look yet — ask for or propose one.' : '';
        const what = saved ? [saved.tier, saved.kind && saved.kind !== 'person' ? saved.kind : '', saved.count && saved.count > 1 ? `×${saved.count}` : ''].filter(Boolean).join(', ') : patch.tier;
        captured(saved ? castNoun(saved) : finalName);
        return `Saved ${upper(finalName)} (${what}).${refNote} Cast: ${castList(doc())}.${note}${missing}`;
      }
    ),

    define(
      'remove_character',
      'free',
      'Remove a character from the cast (and from every panel).',
      schema({ id: { type: 'string' }, name: { type: 'string' } }),
      dropCharacter
    ),

    define(
      'upsert_place',
      'free',
      'Create/update a recurring location (by id or name). attachmentRefs = image numbers of it.',
      schema(
        {
          id: { type: 'string' },
          name: { type: 'string' },
          newName: { type: 'string' },
          look: S('Architecture, props, light, palette.'),
          attachmentRefs: { type: 'array', items: { type: 'integer' } },
          change: B('They asked for this change.')
        },
        ['name']
      ),
      async (args) => {
        const d = doc();
        const existing = findPlaceArg(d, args);
        const name = text(args.name, 80);
        const newName = text(args.newName, 80);
        if (!existing && !name) throw argError('Pass the place name.');
        const finalName = newName || existing?.name || name;
        const look = text(args.look, 1500);
        const refs = attachmentRefs(state, args.attachmentRefs);
        if (!refs.length && !state.added?.includes(existing?.id ?? '') && askedOnly(args.change)) return `Nothing changed. ${ONLY_ASKED}`;
        const patch: Partial<Place> = {};
        if (!existing || newName) patch.name = finalName;
        if (look) patch.look = look;
        if (existing && !Object.keys(patch).length && !refs.length) throw argError(`Nothing to change for ${upper(existing.name)}.`);
        // Another place under the old name: nothing is saved until the name follows, or the comic keeps saying the place that is
        // gone. The same place that only looks different keeps its name by passing it as newName.
        const words = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3);
        const shares = (a: string, b: string) => words(a).some((w) => words(b).includes(w));
        if (existing && !newName && words(look).length > 2 && existing.look.trim() && words(finalName).length > 0 && !shares(finalName, look) && !shares(existing.look, look)) {
          throw argError(
            `${upper(finalName)} is saved as "${clipText(existing.look, 90)}", and this look is nothing like it. If the story moved, call again with newName (the name of the new place). If it is the same place with a new look, call again with newName "${finalName}".`
          );
        }
        const id = existing?.id || newId('pl');
        const ops: DocOp[] = Object.keys(patch).length || !existing ? [{ op: 'place', id, patch }] : [];
        if (ops.length) commit(ops, `${existing ? 'Place' : 'Add place'}: ${upper(finalName)}`);
        if (!existing) (state.added ??= []).push(id);
        const refNote = refs.length ? ` ${await attachRefs(ctx, { kind: 'place', id }, refs)}` : '';
        captured(finalName);
        const misnamed = existing && !newName && look && existing.look.trim() && words(finalName).length > 0 && !shares(finalName, look);
        const rename = misnamed ? ` It is still called ${upper(finalName)}. If it is another place now, call again with newName so the name fits.` : '';
        return `Saved place ${upper(finalName)}.${refNote} Places: ${placeList(doc())}.${rename}`;
      }
    ),

    define(
      'remove_place',
      'free',
      'Remove a location.',
      schema({ id: { type: 'string' }, name: { type: 'string' } }),
      dropPlace
    ),

    define(
      'remove_from_book',
      'free',
      'Remove a character (from the cast and every panel) or a place.',
      schema({ kind: { type: 'string', enum: ['character', 'place'] }, id: { type: 'string' }, name: { type: 'string' } }),
      (args) => {
        // The kind can be left out: a name says which it is.
        const place = args.kind === 'place' || (args.kind !== 'character' && !findCharacterArg(doc(), args) && !!findPlaceArg(doc(), args));
        return place ? dropPlace(args) : dropCharacter(args);
      }
    ),

    define(
      'set_style',
      'free',
      // Your drawings lead (style-from-drawings.md): the two fields exist only with the flag on, so the director's prompt
      // with it off is today's byte for byte.
      `Set the art style: presetId (one of the enum), OR a custom name + spec (medium, linework, color, shading). lock:true locks it. attachmentRefs = style reference images.${samplesOn ? ' drawings:true = their own drawings lead the look (no spec).' : ''}`,
      schema({
        presetId: S('Preset id.', { enum: STYLE_PRESETS.map((p) => p.id) }),
        name: S('Custom style name (2–4 words).'),
        spec: S('Custom style spec: concrete, drawable art direction (35–80 words).'),
        palette: A({ type: 'string' }, 'Palette colors (hex or names).'),
        linework: S('Linework description.'),
        avoid: A({ type: 'string' }, 'Things the art must never do.'),
        lock: B('Lock this style for every render.'),
        confirm: B('Apply although drawn pages go out of date (only after they said yes).'),
        attachmentRefs: A({ type: 'integer' }, 'Image numbers to use as style references.'),
        ...(samplesOn ? { drawings: B('Their drawings lead (attached ones join Style).'), switchFrom: S('Only when they ask to replace the look their drawings lead.', { enum: ['samples'] }) } : {})
      }),
      async (args) => {
        const d = doc();
        const refs = attachmentRefs(state, args.attachmentRefs);
        // Your drawings lead (style-from-drawings.md): the drawings join Style and lead the look, with no style words written.
        if (args.drawings === true && samplesOn) {
          const refNote = refs.length ? ` ${await attachRefs(ctx, { kind: 'style' }, refs)}` : '';
          const now = doc();
          if (!styleSamplesOf(now).length) throw argError('There is no drawing in Look yet: ask them to attach one, then call set_style {drawings:true} with attachmentRefs.');
          const ops: DocOp[] = [{ op: 'style_lead', lead: 'samples', strength: now.style.strength ?? 'exact' }];
          // No style words are written: the drawings are the style. An empty style counts as drafted, so nothing drafts one.
          if (now.style.status === 'empty') ops.unshift({ op: 'style', patch: { status: 'drafted' } });
          const wait = args.confirm === true ? '' : await lookStales(ctx, now, ops, cost);
          if (wait) return `${wait}${refNote}`;
          commit(ops, 'Your drawings lead');
          measureInBackground(ctx);
          const n = styleSamplesOf(doc()).filter((r) => !r.hidden).length;
          captured('drawn in the artist’s own style');
          return `Style: led by their drawings (${n} in Look), exactly like theirs. Pages, sheets, covers and edits are drawn from them; no style words to write.${refNote}`;
        }
        // A look the drawings lead is only replaced when the person asks (switchFrom), and the drawings stay in Style.
        const ledNow = d.style.lead === 'samples';
        if (ledNow && samplesOn && (text(args.presetId) || text(args.spec)) && args.switchFrom !== 'samples') {
          throw argError("Their drawings lead this comic's look. Keep it, or pass switchFrom:\"samples\" only if they asked for a different style.");
        }
        const patch: Partial<Omit<StyleBible, 'options'>> = {};
        const ops: DocOp[] = [];
        const presetId = text(args.presetId, 60);
        let label = '';
        if (presetId) {
          const preset = getStylePreset(presetId);
          if (!preset) throw argError(`Unknown preset. Use one of: ${STYLE_PRESETS.map((p) => p.id).join(', ')}.`);
          // An ask to see drawn looks comes before picking a free preset for the user (stylepick SC-0, R1): refused
          // here, in code, so the precedence costs no prompt space.
          const looksAsk = styleLooksAsk(state.userText);
          if (looksAsk) throw argError(drawnLooksRedirect(looksAsk));
          Object.assign(patch, {
            name: preset.name,
            spec: preset.spec,
            palette: [...preset.palette],
            linework: preset.linework,
            avoid: [...preset.avoid],
            presetId: preset.id
          });
          if (preset.colorMode && preset.colorMode !== d.format.colorMode) ops.push({ op: 'format', patch: { colorMode: preset.colorMode } });
          label = preset.name;
        } else if (text(args.spec)) {
          const spec = text(args.spec, 2000);
          const toKit = kitTitleRedirect(`${text(args.name, 80)}. ${spec}`, samplesOn);
          if (toKit) throw argError(toKit);
          patch.spec = spec;
          patch.name = text(args.name, 80) || 'Custom style';
          patch.presetId = undefined;
          if (args.palette !== undefined) patch.palette = strList(args.palette, 8, 40);
          if (args.linework !== undefined) patch.linework = text(args.linework, 300);
          label = patch.name;
        } else if (text(args.name)) {
          throw argError('A custom style needs a spec (medium, linework, color, shading).');
        }
        if (args.avoid !== undefined) patch.avoid = strList(args.avoid, 12, 120);
        const specChanged = patch.spec !== undefined && patch.spec !== d.style.spec;
        // A new look invalidates the old board (it was drawn in the previous style).
        if (specChanged) patch.board = undefined;
        if (args.lock === true) {
          if (!patch.spec && !d.style.spec) throw argError('There is no style to lock yet — pick a preset or describe one.');
          patch.status = 'locked';
        } else if (patch.spec || refs.length || patch.avoid) {
          patch.status = specChanged || d.style.status === 'empty' ? 'drafted' : d.style.status;
        }
        if (!Object.keys(patch).length && !refs.length) throw argError('Pass presetId, or name + spec, or lock:true.');
        if (Object.keys(patch).length) ops.unshift({ op: 'style', patch });
        // Switching away from the drawings: the words lead again; the drawings are kept in Style (Undo brings them back).
        if (ledNow && (patch.spec !== undefined || patch.presetId !== undefined)) ops.push({ op: 'style_lead', lead: null });
        // Tell BEFORE staling paid art, as set_format does: count the drawn pages this look would make out of date.
        const wait = args.confirm === true ? '' : await lookStales(ctx, d, ops, cost);
        if (wait) return wait;
        // A look they asked for by name, or one that answers the looks drawn for them, is their choice: no chip asks again.
        if (patch.spec !== undefined && (looksWaiting(d) || namesLook(state.userText, label))) patch.chosen = true;
        if (ops.length) commit(ops, 'Style');
        const refNote = refs.length ? ` ${await attachRefs(ctx, { kind: 'style' }, refs)}` : '';
        const s = doc().style;
        const short = !presetId && patch.spec && (patch.spec.match(/\S+/g) || []).length < 15 ? ' The spec is short — a fuller description (medium, linework, color, shading) draws more consistently.' : '';
        captured(`${s.name || label || 'custom'} style`);
        return `Style: ${s.name || label || 'custom'} (${s.status})${refs.length ? `, ${s.refs.length} style reference image(s)` : ''}${ops.some((o) => o.op === 'format') ? `; color mode set to ${doc().format.colorMode}` : ''}.${refNote}${short}`;
      }
    ),

    // What I learned from your drawings (style-from-drawings.md): only while their drawings lead (flag on), so every
    // other comic's tools are today's byte for byte.
    ...(samplesOn && samplesLed(doc(), true) && !doc().handmade
      ? [
          // A Studio Original's look alone (STY-5) has no drawings of theirs to read: its words come with the kit.
          ...(handSamplesOf(doc()).length
            ? [
                define(
                  'read_style',
                  'paid',
                  'Study their drawings once and learn the look in words they can correct (states its price; the same drawings again cost nothing). Only when they ask what you see, or want the pages closer to their style.',
                  schema({}),
                  () => spend(ctx, state, { type: 'read_style' })
                )
              ]
            : []),
          define(
            'edit_style_trait',
            'free',
            'Correct one line of what was learned from their drawings: axis, then choice (an alternative shown), words (their own words, no names of artists, brands or people), or off:true ("not this").',
            schema({
              axis: S('Which line.', { enum: [...TRAIT_AXES] }),
              choice: I('Index of an alternative, or -1 for as drawn.'),
              words: S('Their own words for it.'),
              off: B('true = keep it off the pages; false = back on.')
            }),
            (args) => {
              // The lines the pages follow: the read's, a Studio Original's, or the mix of both (one merged view).
              const raw = doc().style.profile;
              if (!hasRead(raw) && !raw?.original) throw argError('Nothing has been learned from their drawings yet: read_style first (it states its price).');
              const profile = lookProfileOf(raw)!;
              const t = profile.traits.find((x) => x.axis === args.axis);
              if (!t) throw argError(`No such line. Lines: ${profile.traits.map((x) => x.axis).join(', ')}.`);
              const op: Extract<DocOp, { op: 'style_trait' }> = { op: 'style_trait', id: t.id };
              if (typeof args.choice === 'number') {
                if (args.choice === -1) op.choice = null;
                else if (Number.isInteger(args.choice) && args.choice >= 0 && args.choice < t.alts.length) op.choice = args.choice;
                else throw argError(`Pick one of: ${t.alts.map((a, i) => `${i} = ${a}`).join('; ') || 'none (use words)'}.`);
              }
              if (typeof args.words === 'string') {
                const words = personWords(args.words, TRAIT_CUSTOM_MAX);
                if (args.words.trim() && !words) throw argError('Say how it looks in plain words about the drawing (no names of artists, brands or people, no ages).');
                op.custom = words || null;
              }
              if (typeof args.off === 'boolean') op.off = args.off;
              if (op.choice === undefined && op.custom === undefined && op.off === undefined) throw argError('Pass choice, words or off.');
              commit([op], `${AXIS_LABEL[t.axis]}`);
              const now = lookProfileOf(doc().style.profile)?.traits.find((x) => x.id === t.id);
              captured(`${AXIS_LABEL[t.axis].toLowerCase()} corrected`);
              return now?.off ? `${AXIS_LABEL[t.axis]}: kept off the pages (free).` : `${AXIS_LABEL[t.axis]}: ${now ? traitValue(now) : t.value} (free; the next drawings follow it).`;
            }
          )
        ]
      : []),

    define(
      'propose_styles',
      'paid',
      // Kept short: core tools sit in every director prompt (golden/scenarios.test.ts caps the median; the range and
      // the default are said once, on count).
      'Draw N looks of THIS comic; waits for Approve. count alone = your picks; directions/presetIds = looks the user named.',
      schema({
        count: I(`${MIN_LOOKS}–${MAX_LOOKS}, default ${DEFAULT_LOOKS} (${DEFAULT_PAGE_LOOKS} of a page)`),
        page: I('That page in each look; the one they use becomes it. Default 1 once pages are written; 0 = small samples.'),
        directions: { type: 'array', items: { type: 'object', properties: { name: S('2–4 words.'), spec: S('Technique, 35–80 words.') }, required: ['name', 'spec'] } },
        presetIds: { type: 'array', items: { type: 'string' } }
      }),
      (args) => {
        const d = doc();
        const presetIds: string[] = [];
        const unknown: string[] = [];
        for (const raw of strList(args.presetIds, 12, 60)) {
          if (!getStylePreset(raw)) unknown.push(raw.slice(0, 40));
          else if (!presetIds.includes(raw)) presetIds.push(raw);
        }
        if (unknown.length) throw argError(`Unknown preset${unknown.length > 1 ? 's' : ''} ${unknown.join(', ')}. Use ids from: ${STYLE_PRESETS.map((p) => p.id).join(', ')}.`);
        const directions = (Array.isArray(args.directions) ? args.directions : [])
          .filter(isObject)
          .map((x) => ({ name: text(x.name, 60), spec: text(x.spec, 1500) }))
          .filter((x) => x.name && x.spec);
        // An artist, studio or brand is never sent to the image model (assets.md §13; decisions-final #5): the
        // Director's own words reach no screening, so they are checked here before anything is quoted. A Studio
        // Original's title is its real look, adopted for free (never a paid drawn look of words).
        const toKit = directions.map((x) => kitTitleRedirect(`${x.name}. ${x.spec}`, samplesOn)).find(Boolean);
        if (toKit) throw argError(toKit);
        if (directions.some((x) => namesArtistOrBrand(x.name, x.spec))) {
          throw argError('Describe the technique, not the artist, studio or brand (for example "soft watercolour washes, loose ink lines") and call propose_styles again.');
        }
        const page = lookPageFor(d, int(args.page), state.userText);
        const names = [...presetIds.map((id) => getStylePreset(id)!.name), ...directions.map((x) => x.name)].map((n) => n.trim().toLowerCase());
        if (new Set(names).size !== names.length) throw argError('Give each look its own name (two looks share one) and call propose_styles again.');
        const named = presetIds.length + directions.length;
        const notes: string[] = [];
        if (named > MAX_LOOKS) notes.push(`${MAX_LOOKS} looks is the most in one go; drawing the first ${MAX_LOOKS}.`);
        // The number in the person's own words is the number of looks they get, whatever the model passed.
        const said = styleLooksAsk(state.userText);
        const asked = said?.counted ? said.count : int(args.count);
        let count: number | undefined;
        if (!named) {
          count = Math.min(MAX_LOOKS, Math.max(MIN_LOOKS, asked ?? (page ? DEFAULT_PAGE_LOOKS : DEFAULT_LOOKS)));
          if (said?.counted && said.clamped && said.count === MAX_LOOKS) notes.push(`${MAX_LOOKS} looks is the most in one go; they asked for more.`);
          else if (asked !== undefined && asked > MAX_LOOKS) notes.push(`${MAX_LOOKS} looks is the most in one go (asked for ${asked}).`);
          else if (asked !== undefined && asked < MIN_LOOKS) notes.push(`A set is at least ${MIN_LOOKS} looks.`);
        } else if (asked !== undefined && asked !== Math.min(named, MAX_LOOKS)) {
          const n = Math.min(named, MAX_LOOKS);
          notes.push(`count ignored: it draws the ${n} look${n === 1 ? '' : 's'} named.`);
        }
        // A page's looks are named before they are drawn, so the approval shows them and each can be swapped.
        const kept = page && count !== undefined ? pageLookPresets(d, count) : presetIds.slice(0, MAX_LOOKS);
        const keptDirections = directions.slice(0, Math.max(0, MAX_LOOKS - kept.length));
        const action: SpendAction = {
          type: 'render_style_options',
          ...(page ? { pageId: page.id } : {}),
          ...(kept.length ? { presetIds: kept } : {}),
          ...(keptDirections.length ? { directions: keptDirections } : {}),
          ...(count !== undefined && !kept.length ? { count } : {})
        };
        return spend(ctx, state, action, gateReason(d, 'style')).then((out) => (notes.length ? `${out} ${notes.join(' ')}` : out));
      }
    ),

    define(
      'render_character_sheets',
      'paid',
      'Draw model sheets (turnaround + expressions) for lead/support cast missing one, or the named characters/places (force:true redraws).',
      schema({
        names: A({ type: 'string' }, 'Characters or places; omit = every lead/support missing one.'),
        force: B('Redraw an existing sheet (only when the user asked).')
      }),
      (args) => {
        const d = doc();
        const names = strList(args.names, 20, 80);
        const ids: string[] = [];
        const unknown: string[] = [];
        for (const n of names) {
          const c = resolveCharacter(d, n);
          const p = d.places.find((x) => x.name.trim().toLowerCase() === n.toLowerCase());
          if (c) ids.push(c.id);
          else if (p) ids.push(p.id);
          else unknown.push(n);
        }
        if (unknown.length) throw argError(`Unknown: ${unknown.join(', ')}. Cast: ${castList(d)}. Places: ${placeList(d)}.`);
        if (!d.cast.length && !ids.length) throw argError('There is no cast yet — add characters first.');
        const looksAsk = looksInstead(state.userText, 'sheets', [...names, ...d.cast.map((c) => c.name), ...d.places.map((p) => p.name)]);
        if (looksAsk) throw argError(drawnLooksRedirect(looksAsk));
        const force = args.force === true;
        const redraw = force && state.drawIntent === 'redraw';
        return spend(
          ctx,
          state,
          { type: 'render_sheets', ...(ids.length ? { characterIds: ids } : {}), ...(redraw ? { force: true } : {}) },
          gateReason(d, 'sheets', { redraw })
        );
      }
    ),

    define(
      'plan_pages',
      'text',
      'Write the page-by-page script (layout, panels, cast, dialogue). No image spend; drawn pages are kept (out of date). Show it before drawing. Pages already written: this asks the user first, on one priced button.',
      schema({ instructions: S('Extra direction for the writer (pacing, emphasis, what must be different).'), pageCount: I('Another length than the format says.') }),
      async (args) => {
        const d = doc();
        const hasStory = !!(d.brief.premise || d.brief.logline || d.source.script || d.cast.length || d.brief.notes.length);
        if (!hasStory) throw argError('Nothing to plan yet — capture the story (brief, cast or source) first.');
        if (d.workPlan?.status === 'running') {
          return 'Refused: the plan of work the user approved is running; re-planning now would change the pages it draws. Tell them it is under way (Stop pauses it). Nothing was spent.';
        }
        if (state.wrotePlan) return JUST_WRITTEN;
        // Asked for looks, not for pages: written pages are not the answer to that.
        const looksAsk = d.pages.some(isWritten) && !asksForPages(state.userText) ? styleLooksAsk(state.userText) : null;
        if (looksAsk) throw argError(drawnLooksRedirect(looksAsk));
        guardPaidText(ctx, state);
        const pageCount = int(args.pageCount) ?? state.askedPages;
        const outcome = await planPages(ctx, { instructions: text(args.instructions, 4000), ...(pageCount ? { pageCount } : {}) }, { collectCard: (c) => state.cards.push(c), ...planReviewOf(state) });
        // A refused plan (budget cap, drawn pages) is not a plan: nothing for the user to review. Pages that are written
        // already are asked about first: the question's button is in the reply.
        if (outcome.status === 'blocked') {
          askedToReplace(state, outcome);
          return outcome.message;
        }
        planned(state, outcome);
        state.wrotePlan = true;
        const cast = castUncastBeings(ctx);
        return `${outcome.message}${cast} The user reviews the plan before any page is drawn.${costIsSaid(outcome)}`;
      }
    ),

    define(
      'revise_pages',
      'text',
      'Rewrite pages of the plan ("make page 2 a splash"). Drawn pages go out of date, never wiped.',
      schema({ pages: { type: 'array', items: { type: 'integer' } }, instructions: { type: 'string' } }, ['pages', 'instructions']),
      async (args) => {
        const d = doc();
        if (!d.pages.length) throw argError('There is no plan yet — call plan_pages first.');
        const instructions = text(args.instructions, 4000);
        if (!instructions) throw argError('Say what to change.');
        const pages = pagesByNumbers(d, intList(args.pages));
        if (!pages.length) throw argError('Pass the page numbers to rewrite.');
        if (d.workPlan?.status === 'running') {
          return 'Refused: the plan of work the user approved is running; rewriting pages now would change what it draws. Tell them it is under way (Stop pauses it). Nothing was spent.';
        }
        const pageIds = pages.map((p) => p.id);
        if (state.wrotePlan && rewritesBook(d, pageIds, state.rewrote)) return JUST_WRITTEN;
        const looksAsk = asksForPages(state.userText) ? null : looksInstead(state.userText, 'pages');
        if (looksAsk) throw argError(drawnLooksRedirect(looksAsk));
        guardPaidText(ctx, state);
        const outcome = await planPages(ctx, { instructions, pageIds, ...(state.rewrote ? { rewrote: state.rewrote } : {}) }, { collectCard: (c) => state.cards.push(c), ...planReviewOf(state) });
        if (outcome.status === 'blocked') {
          askedToReplace(state, outcome);
          return outcome.message;
        }
        state.rewrote = [...(state.rewrote ?? []), ...pageIds];
        planned(state, outcome);
        return `${outcome.message}${castUncastBeings(ctx)}${costIsSaid(outcome)}`;
      }
    ),

    define(
      'read_pages',
      'free',
      'Read planned pages: panels, cast, each line with its [id] and balloon (spot, pin, tail, style).',
      schema({ pages: { type: 'array', items: { type: 'integer' } } }, ['pages']),
      (args) => {
        const d = doc();
        const pages = pagesByNumbers(d, intList(args.pages).slice(0, 6));
        if (!pages.length) throw argError('Pass page numbers.');
        const name = (id?: string) => upper(d.cast.find((c) => c.id === id)?.name || id);
        // B3: every line carries its id (dialogue_edit / set_line line_ids) and what the creator set on its balloon.
        return pages
          .map((p) => {
            const boxes = panelBoxesFor(d, p);
            return [
              `PAGE ${p.n}: ${p.summary}${p.layout ? ` | Layout: ${p.layout}` : ''}`,
              ...p.panels.map(
                (panel, pi) =>
                  `  Panel ${panel.n} (${panel.size}, ${panel.shot}): ${panel.action}${panel.castIds.length ? ` | Cast: ${panel.castIds.map(name).join(', ')}` : ''}` +
                  panel.lines.map((l, i) => `\n    ${i + 1}. [${l.id}] ${l.kind}${l.speakerId ? ` ${name(l.speakerId)}` : ''}: "${l.text}"${balloonFacts(d, p, pi, l, boxes)}`).join('')
              )
            ].join('\n');
          })
          .join('\n')
          .slice(0, 12_000);
      }
    ),

    define(
      'edit_panel_text',
      'free',
      "Set one panel's lines (exact text; [] = silent); kept lines keep their balloons.",
      schema(
        {
          page: { type: 'integer' },
          panel: { type: 'integer' },
          target: LINE_TARGET_SCHEMA,
          lines: A(
            {
              type: 'object',
              properties: {
                kind: { type: 'string', enum: LINE_KINDS },
                speaker: S('For spoken kinds.'),
                text: S('Exact text.'),
                position: { type: 'string', enum: POSITIONS }
              },
              required: ['kind', 'text']
            },
            'The panel’s lines in reading order (≤ 3 balloons).'
          )
        },
        ['lines']
      ),
      (args) => {
        const d = doc();
        let page: Page | undefined;
        let panel: Panel | undefined;
        if (hasTarget(args.target) && (args.page === undefined || args.panel === undefined)) {
          // The panel of the named line(s): "rewrite the panel where Maya says 'Run'".
          const hits = linesByTarget(ctx, state, args.target, int(args.page), int(args.panel));
          const panels = [...new Set(hits.map((h) => h.panelId))];
          if (panels.length !== 1) throw argError(`Those lines are in ${panels.length} panels — pass page and panel.`);
          page = d.pages.find((p) => p.id === hits[0].pageId);
          panel = page?.panels.find((p) => p.id === panels[0]);
        } else {
          page = pagesByNumbers(d, intList(args.page).slice(0, 1))[0];
          if (!page) throw argError('Pass the page number.');
          panel = page.panels.find((p) => p.n === int(args.panel));
          if (!panel) throw argError(`Page ${page.n} has panels 1–${page.panels.length}.`);
        }
        if (!page || !panel) throw argError('Pass the page and panel numbers.');
        if (!Array.isArray(args.lines)) throw argError('Pass lines as a list (empty for a silent panel).');
        type Wanted = Omit<Line, 'id'> & { position?: Position };
        const wanted: Wanted[] = [];
        const offPanel = new Set<string>();
        for (const raw of args.lines.slice(0, 6)) {
          if (!isObject(raw)) continue;
          const kind = LINE_KINDS.includes(raw.kind as LineKind) ? (raw.kind as LineKind) : 'speech';
          const lineText = typeof raw.text === 'string' ? enteredText(raw.text, 600) : '';
          if (!lineText) continue;
          const line: Wanted = { kind, text: lineText };
          if (SPOKEN.has(kind)) {
            const speaker = resolveCharacter(d, text(raw.speaker, 80));
            if (!speaker) throw argError(`Unknown speaker "${text(raw.speaker, 80)}". Cast: ${castList(d)}.`);
            line.speakerId = speaker.id;
            // A speaker in a pov / insert / establishing shot is a legitimate off-panel voice (heard, not drawn):
            // never pushed into castIds (that would change the drawn spec and ask for them to be drawn).
            if (!panel.castIds.includes(speaker.id) && OFF_PANEL_SHOTS.has(panel.shot)) offPanel.add(speaker.id);
          }
          const style = lineStyleFromArgs(d, { id: '', kind, text: lineText, ...(line.speakerId ? { speakerId: line.speakerId } : {}) } as Line, raw.style);
          if (style) line.style = style;
          if (typeof raw.position === 'string' && (POSITIONS as readonly string[]).includes(raw.position)) line.position = raw.position as Position;
          wanted.push(line);
        }
        // Keep a line's id whenever it is still that line (i18n.md §4.3, plan §3 B3), wherever it moved in the panel:
        // its balloon keeps its pin, translations go stale instead of vanishing, history shows an edit. Strongest match
        // first: the same words, kind and speaker; the same words; the same speaker; the same kind of unspoken line.
        // Ties go to the nearest old position.
        const old = panel.lines;
        const words = (t: string) => normalizeLetteringText(t).toLowerCase().replace(/\s+/g, ' ').trim();
        const reused: (Line | undefined)[] = wanted.map(() => undefined);
        const taken = new Set<string>();
        const claim = (match: (l: Line, w: Wanted) => boolean) =>
          wanted.forEach((w, i) => {
            if (reused[i]) return;
            const best = old
              .map((l, j) => ({ l, j }))
              .filter(({ l }) => !taken.has(l.id) && match(l, w))
              .sort((a, b) => Math.abs(a.j - i) - Math.abs(b.j - i))[0];
            if (best) {
              reused[i] = best.l;
              taken.add(best.l.id);
            }
          });
        const sameVoice = (l: Line, w: Wanted) => l.kind === w.kind && (l.speakerId ?? '') === (w.speakerId ?? '');
        claim((l, w) => words(l.text) === words(w.text) && sameVoice(l, w));
        claim((l, w) => words(l.text) === words(w.text));
        claim((l, w) => !!w.speakerId && l.speakerId === w.speakerId);
        claim((l, w) => !w.speakerId && !l.speakerId && l.kind === w.kind);
        const ops: DocOp[] = old.filter((l) => !taken.has(l.id)).map((l): DocOp => ({ op: 'line', pageId: page!.id, panelId: panel!.id, id: l.id, patch: null }));
        const finalIds: string[] = [];
        const positioned: { id: string; position: Position }[] = [];
        wanted.forEach((w, i) => {
          const prev = reused[i];
          const { position, ...line } = w;
          if (prev) {
            const patch: Partial<Line> = {};
            if (prev.text !== line.text) patch.text = line.text;
            if (prev.kind !== line.kind) patch.kind = line.kind;
            if ((prev.speakerId ?? '') !== (line.speakerId ?? '')) patch.speakerId = line.speakerId;
            if (line.style) patch.style = line.style;
            if (Object.keys(patch).length) ops.push({ op: 'line', pageId: page!.id, panelId: panel!.id, id: prev.id, patch });
            finalIds.push(prev.id);
          } else {
            const id = newId('l');
            ops.push({ op: 'line', pageId: page!.id, panelId: panel!.id, id, patch: { ...line, id }, index: i });
            finalIds.push(id);
          }
          if (position && d.format.lettering === 'overlay') positioned.push({ id: finalIds[i], position });
        });
        // Kept lines that changed places: one line_move each, in reading order, so the panel reads as asked (undoable).
        let order = applyOps(d, ops);
        finalIds.forEach((id, k) => {
          const now = findPage(order, page!.id)?.panels.find((p) => p.id === panel!.id)?.lines ?? [];
          if (now[k]?.id === id || !now.some((l) => l.id === id)) return;
          const op: DocOp = { op: 'line_move', pageId: page!.id, id, toPanelId: panel!.id, index: k };
          ops.push(op);
          order = applyOps(order, [op]);
        });
        // The new speakers join the panel's cast in the guarded commit below (castFollow), from the lines that really
        // commit: a held line never leaves its speaker (and a stale drawn page) behind.
        if (positioned.length) {
          // Placed on the page as it will be after this edit (new lines exist), by the lettering engine:
          // the balloon's real outline stays inside its panel and the safe area. A 9-grid box is the fallback.
          const preview = applyOps(d, [...ops, ...castFollow(d, page.id, panel.id, wanted.map((w) => w.speakerId))]);
          const previewPage = preview.pages.find((p) => p.id === page!.id);
          for (const { id, position } of positioned) {
            const b = previewPage ? balloonAtPosition(preview, previewPage, id, position) : undefined;
            ops.push(
              b
                ? { op: 'balloon', pageId: page.id, lineId: id, patch: { x: b.x, y: b.y, w: b.w, ...(typeof b.tailX === 'number' && typeof b.tailY === 'number' ? { tailX: b.tailX, tailY: b.tailY } : {}), pinned: true } }
                : balloonAt(d, page, panel, id, position)
            );
          }
        }
        // Guarded (A3): a line, balloon or order the creator changed while the director worked stays theirs. The panel's
        // line structure (its new, removed and moved lines) stands or falls as one, a balloon or move waits with its
        // held line, and the cast follows only the lines that commit. The rest applies; the card asks about the held part.
        const pageId = page.id;
        const panelId = panel.id;
        const speakerOf = new Map(finalIds.map((id, i) => [id, wanted[i].speakerId]));
        const lineOpIds = (part: readonly DocOp[]) => new Set(part.flatMap((op) => (op.op === 'line' && op.patch ? [op.id] : [])));
        const plannedLineIds = lineOpIds(ops);
        const g = commitGuarded(ctx, state, ops, `Page ${page.n} panel ${panel.n} text`, {
          unitOf: (op) => ((op.op === 'line' && (op.patch === null || typeof op.index === 'number')) || op.op === 'line_move' ? `structure:${panelId}` : undefined),
          follow: (part, at, held) => {
            const inPart = lineOpIds(part);
            // What commits: every wanted line its op carries, and the kept lines that needed no op; a held item: its own.
            const ids = finalIds.filter((id) => inPart.has(id) || (!held && !plannedLineIds.has(id)));
            return castFollow(at, pageId, panelId, ids.map((id) => speakerOf.get(id)));
          }
        });
        if (ops.length && !g.allowed.length) return g.note;
        // Word the result from what really committed (the conflict note says what waits).
        const after = findPage(g.after, pageId)?.panels.find((p) => p.id === panelId);
        const committed = lineOpIds(g.allowed);
        const landed = (id: string) => committed.has(id) || !plannedLineIds.has(id);
        const nowLines = after?.lines ?? [];
        const kept = reused.filter((l): l is Line => !!l && nowLines.some((x) => x.id === l.id)).length;
        const movedNow = g.allowed.filter((op) => op.op === 'line_move').length;
        const castAdded = g.allowed.some((op) => op.op === 'panel');
        const long = tooLong(d, wanted.filter((_, i) => landed(finalIds[i])));
        captured(`page ${page.n} panel ${panel.n}'s text`);
        const budget = panelBudgetNote(doc(), page.id, panel.id);
        const voices = [...offPanel]
          .filter((id) => finalIds.some((fid, i) => wanted[i].speakerId === id && landed(fid)))
          .map((id) => doc().cast.find((c) => c.id === id)?.name)
          .filter((n): n is string => !!n);
        const result = `Page ${page.n} panel ${panel.n} now has ${nowLines.length} line${nowLines.length === 1 ? '' : 's'}${kept ? ` (${kept} kept in place${movedNow ? `, ${movedNow} moved to the new order` : ''})` : ''}.${castAdded ? ' Added the speaker to the panel.' : ''}${voices.length ? ` ${joinList(voices.map(upper))} ${voices.length === 1 ? 'speaks' : 'speak'} off-panel (heard, not drawn — a ${panel.shot} shot).` : ''}${budget ? ` ${budget}` : ''}${long ? ' Some lines are long for a balloon — consider trimming.' : ''}${page.render.status === 'ready' && d.format.lettering === 'in_art' ? ' The page is lettered in the art, so it is now out of date (redraw is PAID).' : ''}`;
        return g.note ? `${result} ${g.note}` : result;
      }
    ),

    define(
      'set_line',
      'free',
      'Change ONE line in place (kind, speaker, text); its balloon stays. page + panel + line (1-based), or target.',
      schema({
        page: { type: 'integer' },
        panel: { type: 'integer' },
        line: { type: 'integer' },
        target: LINE_TARGET_SCHEMA,
        kind: { type: 'string', enum: LINE_KINDS },
        speaker: { type: 'string' },
        text: S('Exact text.')
      }),
      (args) => {
        const d = doc();
        let page: Page | undefined;
        let panel: Panel | undefined;
        let line: Line | undefined;
        let n: number | undefined;
        if (hasTarget(args.target)) {
          const hits = linesByTarget(ctx, state, args.target, int(args.page), int(args.panel));
          if (hits.length !== 1) throw argError(`set_line changes ONE line and that names ${hits.length}: ${hits.slice(0, 5).map(hitWords).join('; ')}. Use dialogue_edit for several.`);
          page = d.pages.find((p) => p.id === hits[0].pageId);
          panel = page?.panels.find((p) => p.id === hits[0].panelId);
          const index = panel ? panel.lines.findIndex((l) => l.id === hits[0].lineId) : -1;
          if (!page || !panel || index < 0) throw argError('That line is not in the comic any more.');
          line = panel.lines[index];
          n = index + 1;
        } else {
          page = pagesByNumbers(d, intList(args.page).slice(0, 1))[0];
          if (!page) throw argError('Pass the page number (or a target).');
          panel = page.panels.find((p) => p.n === int(args.panel));
          if (!panel) throw argError(`Page ${page.n} has panels 1–${page.panels.length}.`);
          n = int(args.line);
          line = n !== undefined ? panel.lines[n - 1] : undefined;
          if (!line) throw argError(panel.lines.length ? `Page ${page.n} panel ${panel.n} has lines 1–${panel.lines.length}.` : `Page ${page.n} panel ${panel.n} has no lines — use edit_panel_text.`);
        }
        const patch: Partial<Line> = {};
        const kind = LINE_KINDS.includes(args.kind as LineKind) ? (args.kind as LineKind) : undefined;
        const newText = typeof args.text === 'string' ? args.text.trim().slice(0, 600) : '';
        if (kind && kind !== line.kind) patch.kind = kind;
        if (newText && newText !== line.text) patch.text = newText;
        const finalKind = kind ?? line.kind;
        let speakerId = line.speakerId;
        if (text(args.speaker, 80)) {
          const speaker = resolveCharacter(d, text(args.speaker, 80));
          if (!speaker) throw argError(`Unknown speaker "${text(args.speaker, 80)}". Cast: ${castList(d)}.`);
          speakerId = speaker.id;
        }
        if (SPOKEN.has(finalKind)) {
          if (!speakerId) throw argError(`A ${finalKind} line needs a speaker. Cast: ${castList(d)}.`);
          if (speakerId !== line.speakerId) patch.speakerId = speakerId;
        } else if (line.speakerId) {
          patch.speakerId = undefined;
        }
        if (!Object.keys(patch).length) throw argError('Nothing to change on that line.');
        const ops: DocOp[] = [{ op: 'line', pageId: page.id, panelId: panel.id, id: line.id, patch }];
        // Guarded (A3): the creator's own change to this line since the turn began wins; the card asks. A new speaker
        // joins the panel's cast only with the line change that brings them (castFollow; an off-panel voice in a pov /
        // insert / establishing shot never does), so a held change leaves the drawn page as it was.
        const pageId = page.id;
        const panelId = panel.id;
        const lineId = line.id;
        const g = commitGuarded(ctx, state, ops, `Page ${page.n} panel ${panel.n} line ${n}`, {
          follow: (part, at) => castFollow(at, pageId, panelId, part.some((op) => op.op === 'line' && op.id === lineId) ? [patch.speakerId] : [])
        });
        if (!g.allowed.some((op) => op.op === 'line')) return g.note;
        captured(`page ${page.n} panel ${panel.n} line ${n}`);
        const inArt = d.format.lettering === 'in_art' && page.render.status === 'ready';
        // A changed text or kind changes what the panel must hold: report its budget like edit_panel_text (plan §4.1).
        const budget = 'text' in patch || 'kind' in patch ? panelBudgetNote(doc(), page.id, panel.id) : undefined;
        const result = `Updated page ${page.n} panel ${panel.n} line ${n}${patch.kind ? ` (now ${patch.kind})` : ''}.${budget ? ` ${budget}` : ''}${inArt ? ' The page is lettered in the art, so it is now out of date (redraw is PAID).' : ' Free — no redraw needed.'}`;
        return g.note ? `${result} ${g.note}` : result;
      }
    ),

    define(
      'render_pages',
      'paid',
      'Draw undrawn or out-of-date pages (none named = all; "draw everything" adds include_cover). Never redraws a current page unless redraw:true (only when the user asked for another take). $0 when nothing needs it.',
      schema({
        pages: A({ type: 'integer' }, 'Limit to these pages.'),
        redraw: B('New take of current pages.'),
        include_cover: B('Also draw a missing cover.'),
        safe: B('A tamer take.'),
        draw_anyway: A({ type: 'integer' }, 'Overfull pages to draw anyway (only when the user says so).')
      }),
      (args) => {
        const d = doc();
        if (d.planStatus === 'none' || !d.pages.length) {
          return 'Refused: there is no page plan yet. Call plan_pages first and let the user review the plan before drawing.';
        }
        const looksAsk = looksInstead(state.userText, 'pages');
        if (looksAsk) throw argError(drawnLooksRedirect(looksAsk));
        const numbers = intList(args.pages);
        const pages = numbers.length ? pagesByNumbers(d, numbers) : [];
        const ids = pages.map((p) => p.id);
        const anyway = pagesByNumbers(d, intList(args.draw_anyway)).map((p) => p.id);
        const safe = args.safe === true;
        const wantsRedraw = args.redraw === true;
        const redraw = wantsRedraw && state.drawIntent === 'redraw';
        const scope = pages.length ? pages : [...d.pages].sort((a, b) => a.n - b.n);
        const current = scope.filter((p) => p.render.status === 'ready' && !isPageStale(d, p));
        if (wantsRedraw && !redraw && current.length) {
          const first = current[0];
          return `Not redrawn: ${pageWord(current)} ${current.length === 1 ? 'is' : 'are'} already drawn and current, and the user didn't ask for a new take. Offer: read it, ${coverNeedsDraw(d) ? 'make the cover, ' : ''}or a new take of page ${first.n} (${cost.approx(priceOf(ctx, 'page'))}).`;
        }
        // A safer take re-draws only the pages named (flagged ones), never the whole book.
        const saferRedraw = safe && ids.length > 0;
        // Handmade Books (docs/features/handmade-books.md § Draw): the book is drawn page 1 first, on the one approval
        // card that waits whatever the confirm setting (the bench's Draw step and "make the whole comic for me" in one,
        // handmade_draw), never the cover; the rest is offered once page 1 is in. Pages named after that wait on a card of
        // their own (jobs.ts decideSpend). Only a new take of drawn pages (a redraw, a safer take) is the core path.
        if (d.handmade && !redraw && !saferRedraw && (!ids.length || handmadeDrawScope(d) === 'first')) {
          return spend(ctx, state, { type: 'handmade_draw' });
        }
        const targets = drawablePages(d, { ...(ids.length ? { pageIds: ids } : {}), force: redraw || saferRedraw });
        // A handmade book's cover is the child's own drawing: never drawn, whatever the Director asks.
        const coverToo = args.include_cover === true && !d.handmade && coverNeedsDraw(d);
        if (!targets.length && !coverToo) {
          // $0: nothing to draw — say so, show the book, offer next steps (never a redundant redraw).
          state.outcome = 'nothing';
          // SETTLE-CORE #3 (B-10): the book card carries its plan counts from the moment it is posted.
          state.cards.push(withPlanCounts({ type: 'breakdown', id: newId('card'), view: 'status', cover: true, ...(ids.length ? { pageIds: ids } : {}) }, ctx.session.doc));
          pushNextSteps(state, nothingNextSteps(d, byok()));
          const busy = scope.filter((p) => p.render.status === 'queued' || p.render.status === 'rendering');
          if (busy.length) return `Nothing new to start: ${pageWord(busy)} ${busy.length === 1 ? 'is' : 'are'} already drawing. Nothing was spent.`;
          return `Nothing to draw: ${pages.length ? pageWord(current.length ? current : scope) : 'every page'} ${pages.length === 1 ? 'is' : 'are'} already drawn and up to date — nothing was spent.${coverNeedsDraw(d) ? ` The cover isn't drawn yet (${cost.approx(priceOf(ctx, 'cover'))}).` : ''} Offer: read it, add a page, or a new take only if the user asks.`;
        }
        if (!targets.length && coverToo) return spend(ctx, state, { type: 'render_cover', ...(safe ? { safe: true } : {}) }, gateReason(d, 'cover'));
        return spend(
          ctx,
          state,
          {
            type: 'render_pages',
            ...(ids.length ? { pageIds: ids } : {}),
            ...(redraw || saferRedraw ? { force: true } : {}),
            // A handmade book's drawing never queues the cover (its card then says exactly which pages it draws).
            ...(coverToo ? { includeCover: true } : d.handmade ? { includeCover: false } : {}),
            ...(safe ? { safe: true } : {}),
            // "Render all" holds back overfull pages (plan §4.1, PD-1); the user's "draw it anyway" names them.
            ...(!ids.length && anyway.length ? { drawOverfull: anyway } : {})
          },
          gateReason(d, 'pages', { redraw: redraw || (saferRedraw && current.some((p) => targets.includes(p))) })
        );
      }
    ),

    define(
      'edit_page',
      'paid',
      'Change part of a DRAWN page ("make it night"), optionally one panel. Never for text or balloons (free).',
      schema({ page: { type: 'integer' }, instruction: S('What to change, concretely.'), panel: I('Optional.'), safe: B('A tamer take.') }, ['page', 'instruction']),
      (args) => {
        const d = doc();
        const page = pagesByNumbers(d, intList(args.page).slice(0, 1))[0];
        if (!page) throw argError('Pass the page number.');
        if (page.render.status !== 'ready' || !page.render.asset) {
          throw argError(`Page ${page.n} isn't drawn yet — render it first (or revise its script with revise_pages).`);
        }
        const instruction = text(args.instruction, 2000);
        if (!instruction) throw argError('Say what to change.');
        const panelN = int(args.panel);
        if (panelN !== undefined && !page.panels.some((p) => p.n === panelN)) throw argError(`Page ${page.n} has panels 1–${page.panels.length}.`);
        return spend(
          ctx,
          state,
          { type: 'edit_page', pageId: page.id, instruction, ...(panelN !== undefined ? { panelN } : {}), ...(args.safe === true ? { safe: true } : {}) },
          gateReason(d, 'edit')
        );
      }
    ),

    define(
      'render_cover',
      'paid',
      'Draw the cover. Title/tagline edits on a textless cover are FREE. textless:true = one-time re-render with an editable title. A name, a date or an issue line is lettered on top, free (set_cover_words), never part of the picture.',
      schema({
        title: S('Default: the comic title.'),
        tagline: { type: 'string' },
        direction: S('Composition idea.'),
        textless: B('Re-render without painted text.'),
        safe: B('A tamer take.')
      }),
      (args) => {
        const d = doc();
        const cover = d.cover;
        if (!bookHasCover(d)) return 'Not drawn: this book has no cover, their own choice. If they want one now, set_book {noCover:false} brings it back (free); then draw it.';
        const looksAsk = looksInstead(state.userText, 'cover');
        if (looksAsk) throw argError(drawnLooksRedirect(looksAsk));
        const patch: Record<string, string> = {};
        const title = text(args.title, 200);
        const tagline = text(args.tagline, 300);
        const direction = text(args.direction, 1500);
        if (title && title !== cover.title) patch.title = title;
        if (tagline && tagline !== cover.tagline) patch.tagline = tagline;
        if (direction && direction !== cover.direction) patch.direction = direction;
        const overlay = (cover.lettering ?? 'in_art') === 'overlay';
        const drawn = cover.render.status === 'ready' && !!cover.render.asset;
        const textOnly = (!!patch.title || !!patch.tagline) && !patch.direction;
        if (Object.keys(patch).length) commit([{ op: 'cover', patch }], 'Cover text');
        if (drawn && overlay && textOnly && args.textless !== true) {
          captured('the cover title');
          return 'Updated the cover text — free, it is lettered on top of the art (no redraw).';
        }
        const safe = args.safe === true ? { safe: true } : {};
        if (args.textless === true) {
          if (overlay && drawn) return 'The cover is already textless with an editable title — title changes are free.';
          return spend(ctx, state, { type: 'render_cover', textless: true, ...safe }, gateReason(d, 'cover'));
        }
        const current = drawn && !isTargetStale(doc(), { kind: 'cover' });
        if (current && !Object.keys(patch).length && !args.safe && state.drawIntent !== 'redraw') {
          state.outcome = 'nothing';
          return `Nothing to draw: the cover is already drawn and up to date — nothing was spent. A new take (${cost.approx(priceOf(ctx, 'cover'))}) only if the user asks.`;
        }
        const redraw = current && !Object.keys(patch).length && state.drawIntent === 'redraw';
        return spend(ctx, state, { type: 'render_cover', ...safe }, gateReason(d, 'cover', { redraw }));
      }
    ),

    define(
      'set_settings',
      'free',
      'Tighten money settings only: lower tier, more confirmations, a lower "big spend" threshold, a set or lower USD budget. Loosening is the user\'s call (quality chip or Settings).',
      schema({
        quality: { type: 'string', enum: QUALITY_TIERS },
        confirm: S('always; big = only above the threshold; never = only the budget stops spend.', { enum: CONFIRM_POLICIES }),
        bigSpendUsd: N('"Big" spend threshold (USD).'),
        budgetUsd: N('Budget cap (USD); 0 clears it.')
      }),
      (args) => {
        const raw: Record<string, unknown> = {};
        for (const key of ['quality', 'confirm', 'bigSpendUsd', 'budgetUsd'] as const) if (args[key] !== undefined && args[key] !== null && args[key] !== '') raw[key] = args[key];
        for (const key of ['bigSpendUsd', 'budgetUsd'] as const) if (typeof raw[key] === 'string') raw[key] = Number(raw[key]);
        let patch;
        try {
          patch = sanitizeSettingsPatch(raw);
        } catch (err) {
          throw argError(err instanceof StudioError ? err.userMessage : 'Invalid settings.');
        }
        if (!Object.keys(patch).length && !('budgetUsd' in raw)) throw argError('Pass at least one setting.');
        // Money controls can only be TIGHTENED from here. Text the director reads (pasted
        // scripts, attachments, notes) is untrusted, so loosening — a pricier tier, fewer
        // confirmations, a higher threshold, a raised or cleared budget — needs the user's
        // own tap in the Quality chip / Settings sheet.
        const current = doc().settings;
        const clearsBudget = 'budgetUsd' in raw && patch.budgetUsd === undefined;
        const loosened: string[] = [];
        if (patch.quality && QUALITY_TIERS.indexOf(patch.quality) > QUALITY_TIERS.indexOf(current.quality)) loosened.push(`quality → ${patch.quality}`);
        if (patch.confirm && CONFIRM_POLICIES.indexOf(patch.confirm) > CONFIRM_POLICIES.indexOf(current.confirm)) loosened.push(`confirmations → ${patch.confirm}`);
        if (typeof patch.bigSpendUsd === 'number' && patch.bigSpendUsd > current.bigSpendUsd) loosened.push('a higher approval threshold');
        if (clearsBudget && current.budgetUsd !== undefined) loosened.push('removing the budget');
        if (typeof patch.budgetUsd === 'number' && current.budgetUsd !== undefined && patch.budgetUsd > current.budgetUsd) loosened.push('a higher budget');
        if (loosened.length) {
          throw argError(
            `Only the user can change ${loosened.join(', ')} (it raises what can be spent). Tell them to tap the quality chip under the message box or open Settings — one tap — and do not retry this call.`
          );
        }
        // Model lock (decisions-final, owner 2026-10-22 evening; models.md §3.4 #6): no director tool can
        // change the image model. Once the comic has its first comic image (a sheet, place, page or cover —
        // style swatches never lock), the director never changes the quality tier: on a locked comic it only
        // changes the resolution of new pages (light confirm, §3.6 E). Before the lock, a lower tier is allowed
        // only when it keeps the same model (resolution only) — a tier that picks another model (Pro → Standard
        // while Pro is Nano Banana Pro) would change the model the comic locks to.
        if (patch.quality && patch.quality !== current.quality) {
          const lock = deriveLock(doc());
          if (lock) {
            const name = getImageModel(lock.modelId)?.nickname ?? lock.modelId;
            const res = resolveImageJob('page', patch.quality, current.imageModelOverride, lock).resolution;
            throw argError(
              `Locked comic: resolution changes are the user's call. Offer the quality chip. The comic stays on ${name} (locked so every page matches); ${patch.quality} would only draw new pages at ${res}, and the user confirms that in the quality chip. No tool can change the image model — for another model, use model_options and offer the picker chip. Do not retry this call.`
            );
          }
          const tierModels = (tier: typeof current.quality) =>
            (['page', 'cover', 'sheet'] as const).map((kind) => resolveImageJob(kind, tier, overrideFor(current, tier)).spec);
          const before = tierModels(current.quality);
          const after = tierModels(patch.quality);
          const changed = after.findIndex((spec, i) => spec.id !== before[i].id);
          if (hasLockedImage(doc())) {
            // A drawn comic image whose model is unknown: its model is fixed even though no lock names it.
            const from = before[0].nickname;
            const to = after[0].nickname;
            throw argError(
              `Locked comic: its images are drawn on ${from}${from !== to ? ` and ${patch.quality} would switch to ${to}` : ` at ${current.quality} quality`}, which can change how the characters look. Quality changes are the user's call — tell them to tap the quality chip (it shows the consistency warning and the real redraw cost). Do not retry this call.`
            );
          }
          if (changed >= 0) {
            throw argError(
              `${patch.quality} would switch the image model from ${before[changed].nickname} to ${after[changed].nickname}, which can change how the characters look. The image model is the user's call (it locks at the first comic image) — tell them to tap the quality chip; it shows the model and asks first. No tool can change the image model. Do not retry this call.`
            );
          }
        }
        commit([{ op: 'settings', patch: clearsBudget ? { ...patch, budgetUsd: undefined } : patch }], 'Money settings');
        const s = doc().settings;
        captured('your money settings');
        return `Settings: ${s.quality} quality; confirm ${s.confirm}${s.confirm === 'big' ? ` (above ${cost(s.bigSpendUsd)})` : ''}; budget ${s.budgetUsd ? cost(s.budgetUsd) : 'none'}.`;
      }
    ),

    define(
      'ask_user',
      'free',
      // Picked for you is the first resort while it is offered (choicesOffered): decide, apply, show the alternatives.
      `Ask ONE question: 2–5 options, default first.${choicesOffered(doc(), state) ? ' Prefer deciding + offer_choices.' : ''}`,
      schema(
        {
          question: S('Short.'),
          // Bare fields where the name or the tool line says it (2–5 options; allowCustom defaults to true): the room
          // goes to `why`, the must-ask a question answers, which the studio checks against its own reading of the turn.
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: S('≤ 5 words.'),
                description: { type: 'string' },
                recommended: { type: 'boolean' },
                usd: { type: 'number' },
                reply: { type: 'string' },
                visual: visualSchemaFor(doc(), styleSamplesOn(ctx.caps))
              },
              required: ['label']
            }
          },
          allowCustom: { type: 'boolean' },
          multi: B('Pick several.'),
          why: { type: 'string', enum: [...MUST_ASK] }
        },
        ['question', 'options']
      ),
      (args) => {
        const question = text(args.question, 300);
        if (!question) throw argError('Pass the question.');
        const d = doc();
        const tv = state.voice ?? turnVoiceOf(ctx, d, { text: state.userText });
        const plainVoice = tv.voice === 'young' || tv.voice === 'simple';
        // Young and simple are asked nothing before Approve but the three must-ask cases (simple-creation.md § Asks).
        // The must-ask case is the studio's own reading of this turn (never the model's say-so), and the question must
        // be that one (`why` names it): a page count asked on a turn that has a photo to ask about is still refused.
        const mustAskKind = mustAskOf(d, state, conflictGuardOn(ctx.caps));
        const why = (MUST_ASK as readonly string[]).includes(String(args.why)) ? (args.why as MustAsk) : undefined;
        const strict = plainVoice && !approvedYet(d);
        // Balanced and detailed (and young and simple after Approve) may ask anything; their question counts as the
        // must-ask unless `why` names another.
        const asksMust = !!mustAskKind && (why === mustAskKind || (why === undefined && !strict));
        const onlyAsk = mustAskKind && why !== mustAskKind ? ` The one question this turn may ask is ${MUST_ASK_WORDS[mustAskKind]}: ask that, with why "${mustAskKind}".` : '';
        if (strict && !asksMust) throw argError(`${decideYourself(d, state)}${onlyAsk}`);
        // "You decide" hands the choice over: pick, say it in one clause, carry on (never ask it back).
        if (isYouDecide(state.userText) && !asksMust) throw argError(`${decideYourself(d, state)}${onlyAsk}`);
        // Page layouts are decided, never asked (LAY-1, replies.ts layoutAskRefusal).
        const layoutRefusal = asksMust ? undefined : layoutAskRefusal(d, question, state.userText);
        if (layoutRefusal) throw argError(layoutRefusal);
        const seen = new Set<string>();
        const raw = (Array.isArray(args.options) ? args.options : []).map((o) => (typeof o === 'string' ? { label: o } : o)).filter(isObject);
        if (plainVoice) {
          const long = raw.map((o) => text(o.label, 60)).find((l) => l.split(/\s+/).filter(Boolean).length > 3);
          if (long) throw argError(`Keep each label to 3 words or fewer ("${long}").`);
        }
        let recommended = false;
        const choices: OptionChoice[] = raw
          .map((o) => ({ o, label: text(o.label, 60) }))
          .filter(({ label }) => label && !seen.has(label.toLowerCase()) && seen.add(label.toLowerCase()))
          .slice(0, raw.some((o) => isObject(o.visual) && ((o.visual.kind === 'image' && state.foundImages?.length) || o.visual.kind === 'original')) ? maxPictureOptionsOf(tv) : maxOptionsOf(tv))
          .map(({ o, label }) => {
            const choice = choiceOf(d, o, label, cost, turnImages(state), styleSamplesOn(ctx.caps) ? (state.foundImages ?? []) : undefined);
            if (o.recommended === true && !recommended) {
              recommended = true;
              choice.recommended = true;
            }
            return choice;
          });
        if (choices.length < 2) throw argError('Give 2–5 distinct options.');
        if (state.askedUser) throw argError('You already asked a question this turn — end your turn now.');
        // Never the same question twice in one comic (asked.ts), unless their message brings it up.
        const repeat = asksMust ? undefined : repeatAskRefusal(d, question, choices.map((c) => c.label), state.userText);
        if (repeat) throw argError(repeat);
        state.cards.push({
          type: 'options',
          id: newId('card'),
          question,
          choices,
          allowCustom: args.allowCustom !== false,
          ...(args.multi === true ? { multi: true } : {}),
          // A must-ask question says which (the card offers no "You decide": only the creator can answer it).
          ...(asksMust && mustAskKind ? { about: mustAskKind } : {})
        });
        state.askedUser = true;
        state.question = question;
        return 'Asked — the options are on screen. (Your reply in this message is what the user reads; if you wrote none, the studio adds a one-line recap.)';
      }
    ),

    // Picked for you: only while there is something to pick (choicesOffered), so it never takes a seat a feature needs.
    ...(choicesOffered(doc(), state) ? [offerChoicesTool(ctx, state, cost)] : []),

    // Core since wave 2 B-TOOL (plan §3 B3): dialogue never depends on GROUP_HINTS. offer_next is not core: it takes a
    // seat the feature groups leave free (buildTurnToolset), so it never trims a group a sentence needs.
    dialogueEditTool(ctx, state),
    // The Book card: offered only when the turn asks for drawing (or what it costs) while there is work left and no plan
    // is running, so it never takes a seat a lettering or page edit needs. A turn that changes the book needs no tool: the
    // card follows by itself (workPlan.ts offerForReply).
    ...(workPlanOffered(doc(), state) ? [workPlanTool(ctx, state)] : [])
  ];
}

/**
 * The director gets propose_work_plan: the turn asks to draw (or what drawing would cost), or is a Simple start (whose
 * whole point is the Book card), there is something left to make (a finished comic: two or more steps, one is started
 * directly) and no plan of work is running. Without a turn, the doc's half alone.
 */
export const workPlanOffered = (doc: ComicDoc, turn?: Pick<DirectorTurn, 'drawIntent' | 'userText' | 'simpleStart'>): boolean =>
  !doc.handmade &&
  doc.workPlan?.status !== 'running' &&
  (!turn || !!turn.simpleStart || turn.drawIntent !== 'none' || PRICE_QUESTION_RE.test(turn.userText)) &&
  planWorth(doc);

/** There is enough left for one card: any paid step of a comic that is not drawn yet, two or more of one that is. */
const planWorth = (doc: ComicDoc, opts: Parameters<typeof planNeedsFor>[2] = {}): boolean => {
  const kind = offerKindOf(doc);
  return planNeedsFor(kind, doc, opts).filter((n) => n.kind !== 'ready').length >= (kind === 'book' ? 1 : 2);
};

/**
 * propose_work_plan (live-agent.md § Plan of work): FREE. All the work left is offered as ONE card the user approves
 * once; the server then runs every step itself, each off the previous one's completion. The tool only asks for the card:
 * it is priced and put up with the reply, for the book as the whole turn leaves it. Refused while another approval from
 * this turn or an open gate waits; once asked for, nothing else spends this turn (turn.gated).
 */
export function workPlanTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return define(
    'propose_work_plan',
    'free',
    'Bring up the Book card: ALL the work left (writing, characters, pages, cover), its price and one Approve. For "make the whole comic", "draw everything", "what would it cost", a yes to drawing, and a Simple start (kind "book"). It comes with your reply: never state its price, and stop after it.',
    schema({ kind: S('Always "book".', { enum: ['run', 'book'] }) }),
    () => {
      if (turn.gated) return 'Refused: something from this turn already waits for the user’s approval. Stop here.';
      const d = ctx.session.doc;
      if (d.gate?.status === 'open' && !openPlanGate(d)) return 'Refused: an approval card is already open. Ask the user to answer it first.';
      if (!hasStory(d)) throw argError('Nothing to plan yet — capture the story (brief, cast or source) first.');
      if (!planWorth(d, planOptsFor(ctx))) {
        return planNeedsFor(offerKindOf(d), d, planOptsFor(ctx)).some((n) => n.kind !== 'ready')
          ? 'Not offered: One step is left: start it directly (it states its cost), no card needed.'
          : 'Not offered: Nothing is left to do: the comic is drawn and current.';
      }
      turn.bookAsked = true;
      turn.gated = true;
      turn.outcome = 'gated';
      return BOOK_COMES;
    }
  );
}

// ── ask_user v2 and Picked for you (live-agent.md § Asking; simple-creation.md § Asks) ─────────────────────────────

/** The only questions young and simple voices are asked before Approve. */
export const MUST_ASK = ['photo_person', 'contradiction', 'dialogue_target'] as const;
export type MustAsk = (typeof MUST_ASK)[number];
/** Each must-ask in the words a refusal tells the Director. */
const MUST_ASK_WORDS: Readonly<Record<MustAsk, string>> = {
  photo_person: 'who is in their photo',
  contradiction: 'which of the two changes wins',
  dialogue_target: 'which line they mean'
};
/** What ask_user says to a turn that must not ask (young or simple before Approve, or after "you decide"). */
export const decideYourself = (d: ComicDoc, turn?: Pick<DirectorTurn, 'safetyNote' | 'voice' | 'userText'>): string =>
  `Decide this yourself and say what you picked in one clause${choicesOffered(d, turn) ? ', then call offer_choices' : ''}.`;

/** Approve happened: the plan was approved or a page is drawn (young and simple may be asked after that). */
export const approvedYet = (d: ComicDoc): boolean => d.planStatus === 'approved' || d.pages.some((p) => p.render?.status === 'ready' && !!p.render.asset);

const plainVoiceOf = (tv: TurnVoice | undefined): boolean => tv?.voice === 'young' || tv?.voice === 'simple';

/**
 * The director gets offer_choices while the comic's look and shape are still being decided (no plan yet, and a story or
 * an idea to decide for), and on a turn whose idea went past the rating for a voice that is offered ways forward
 * (balanced and detailed). Never on a handmade book (its bench decides those). It costs a tool seat, so it is not
 * offered where it has nothing to offer.
 */
export const choicesOffered = (doc: ComicDoc, turn?: Pick<DirectorTurn, 'safetyNote' | 'voice' | 'userText'>): boolean =>
  !doc.handmade &&
  ((doc.planStatus === 'none' && (hasStoryYet(doc) || IDEA_RE.test(turn?.userText ?? ''))) ||
    (!!turn?.safetyNote && /\bSAFETY NOTE\b/.test(turn.safetyNote) && !plainVoiceOf(turn.voice)));

/** Three words or more: enough to be an idea ("a fox in space"), where "hello" or "hi there" has nothing to pick yet. */
const IDEA_RE = /\S+\s+\S+\s+\S+/;
const hasStoryYet = (d: ComicDoc): boolean => !!(d.brief.premise?.trim() || d.brief.logline?.trim() || d.source.script?.trim() || d.cast.length);

/** How many options a question or a Picked card shows for this voice on this surface (3, or 4 on phones, 5 elsewhere). */
const maxOptionsOf = (tv: TurnVoice): number => Math.max(2, Math.min(5, tv.profile.options || 5));
/** Picture options (find_images' pictures, STY-4): the same caps, but 6 where a question shows 5 (wide screens). */
const maxPictureOptionsOf = (tv: TurnVoice): number => (maxOptionsOf(tv) >= 5 ? 6 : maxOptionsOf(tv));

/**
 * An option's picture, as the model may name it. Before a plan the setup kinds (a style, a page count, a layout, a
 * lettering, a cast member, an attached drawing); once there are pages, a balloon or a spot on a page too. A kind the
 * phase does not offer is still read if sent (optionVisualOf checks every one against the doc).
 */
const visualSchemaFor = (d: ComicDoc, pictures = false) => {
  const schema = d.pages.length
    ? {
        type: 'object',
        properties: {
          // VIS-5: shot|mood|pose|face {id} (a Panel sheet tile's id; a shot may also send `angle`, read by
          // optionVisualOf): "Closer or wider?". No new property (and no description: the kinds say it): the core
          // prompt's size is capped (golden/scenarios.test.ts), and the direct group's rule names the shape.
          kind: { type: 'string', enum: ['balloon', 'spot', 'cast', 'shot', 'mood', 'pose', 'face'] },
          id: { type: 'string' },
          lineId: { type: 'string' },
          page: { type: 'integer' },
          panel: { type: 'integer' },
          cell: { type: 'string' }
        } as Record<string, unknown>
      }
    : {
        type: 'object',
        description: 'preset|lettering|cast {id}; pages|layout {count}; drawing {count: image no.}.',
        properties: {
          kind: { type: 'string', enum: ['preset', 'lettering', 'cast', 'pages', 'layout', 'drawing'] },
          id: { type: 'string' },
          count: { type: 'integer' }
        } as Record<string, unknown>
      };
  if (!pictures) return schema;
  // STY-4 (COMIC_STYLE_SAMPLES on): one of find_images' pictures, adopted by one tap ({kind:'image', n, use?, id?}).
  // STY-5: a Studio Original's look by its key ({kind:'original', key}), adopted the same way.
  const kind = schema.properties.kind as { type: string; enum: string[] };
  return {
    ...schema,
    description: `${'description' in schema ? `${schema.description} ` : ''}image {n: find_images no., use: look|character|place, id: who/where}; original {key}.`,
    properties: {
      ...schema.properties,
      kind: { ...kind, enum: [...kind.enum, 'image', 'original'] },
      n: { type: 'integer' },
      use: { type: 'string', enum: ['look', 'character', 'place'] },
      key: { type: 'string', enum: [...KIT_KEYS] }
    }
  };
};

/**
 * A Studio Original option (STY-5; style-from-drawings.md § Studio Originals as looks): its kit as an `original` visual
 * (the client draws the kit's crops) and the tile's one-tap action, a free library_use of `original:<key>` into the look.
 * Only the nine published books: a held title or an unknown key is no option.
 */
export const originalChoiceOf = (raw: unknown): { visual: OptionVisual; action: ChoiceAction } | undefined => {
  if (!isObject(raw) || raw.kind !== 'original' || !isKitKey(raw.key)) return undefined;
  const action: ChoiceAction = { type: 'library_use', itemId: `original:${raw.key}` };
  return isChoiceAction(action) ? { visual: { kind: 'original', key: raw.key }, action } : undefined;
};

/**
 * A picture option (STY-4): one of find_images' pictures as an `image` visual, and its tile's one-tap action, a free
 * library_use into the look, a character or a place of this comic. Undefined when the number is not one found this
 * turn, or the character or place is not in the comic.
 */
export const pictureChoiceOf = (d: ComicDoc, raw: unknown, found: readonly FoundImage[] | undefined): { visual: OptionVisual; action: ChoiceAction } | undefined => {
  if (!isObject(raw) || raw.kind !== 'image' || !found?.length) return undefined;
  const n = int(raw.n ?? raw.count);
  const hit = n !== undefined ? found[n - 1] : undefined;
  if (!hit) return undefined;
  const use = raw.use === 'character' || raw.use === 'place' ? raw.use : 'look';
  const id = typeof raw.id === 'string' ? raw.id : '';
  let to: RefOwner = { kind: 'style' };
  if (use === 'character') {
    const c = resolveCharacter(d, id);
    if (!c) return undefined;
    to = { kind: 'character', id: c.id };
  } else if (use === 'place') {
    const p = d.places.find((x) => x.id === id || x.name.trim().toLowerCase() === id.trim().toLowerCase());
    if (!p) return undefined;
    to = { kind: 'place', id: p.id };
  }
  const visual: OptionVisual = { kind: 'image', path: hit.path, from: hit.from, ...(hit.projectId ? { projectId: hit.projectId } : {}) };
  const action: ChoiceAction = { type: 'library_use', itemId: hit.itemId, ...(to.kind === 'style' ? {} : { to }) };
  return isChoiceAction(action) ? { visual, action } : undefined;
};

/**
 * The one question a young or simple turn may ask before Approve (and any turn after "you decide"), read by the studio:
 * a real photo of a person no one said who is, a contradiction with what was decided (the conflict guard), or a
 * dialogue change that could mean more than one line.
 */
export const mustAskOf = (d: ComicDoc, turn: Pick<DirectorTurn, 'userText' | 'focus'>, contradictions: boolean): MustAsk | undefined => {
  const gaps = materialGaps(d, turn.userText, { contradictions, ...(turn.focus ? { focus: turn.focus } : {}), voice: 'young' });
  if (gaps.includes('photo_person')) return 'photo_person';
  if (gaps.includes('dialogue_target')) return 'dialogue_target';
  return gaps.some((g) => g.startsWith('contradiction_')) ? 'contradiction' : undefined;
};

/** One option from the model's arguments: label, a consequence line (with the price in the person's terms when it
 *  spends), the reply it sends, and a picture the comic can show (dropped when it can't; the option stays). */
const choiceOf = (d: ComicDoc, o: Record<string, unknown>, label: string, cost: CostFormatter, images: readonly RefAsset[], found?: readonly FoundImage[]): OptionChoice => {
  // A picture of the person's own (STY-4), or a Studio Original's look (STY-5): free, one tap adopts it; never a price.
  const picture = found ? (originalChoiceOf(o.visual) ?? pictureChoiceOf(d, o.visual, found)) : undefined;
  if (picture) {
    const said = (text(o.description, OPTION_LIMITS.consequence) || text(o.consequence, OPTION_LIMITS.consequence)).trim();
    const reply = text(o.reply, 600);
    return { id: newId('opt'), label, ...(said ? { consequence: said } : {}), ...(reply ? { reply } : {}), visual: picture.visual, action: picture.action };
  }
  const usd = typeof o.usd === 'number' && Number.isFinite(o.usd) && o.usd > 0 ? o.usd : undefined;
  // A paid option's price always shows whole: the words give way, so the line fits what a stored card keeps
  // (normalizeOptionsCard clips every consequence to OPTION_LIMITS.consequence on each load).
  const price = usd !== undefined ? cost.approx(usd) : '';
  const room = Math.max(0, OPTION_LIMITS.consequence - (price ? price.length + 3 : 0));
  const said = (text(o.description, room) || text(o.consequence, room)).trim();
  const consequence = [said, price].filter(Boolean).join(' · ').slice(0, OPTION_LIMITS.consequence);
  const reply = text(o.reply, 600);
  const visual = optionVisualOf(d, o.visual, images);
  return {
    id: newId('opt'),
    label,
    ...(consequence ? { consequence } : {}),
    ...(reply ? { reply } : {}),
    ...(visual ? { visual } : {})
  };
};

/** What a Picked card is about, as the model may name it (cast and drawing cards are the studio's own: refs/carried.ts). */
const CHOICE_ABOUTS = ['style', 'pages', 'layout', 'lettering', 'idea'] as const;
type ChoiceAbout = (typeof CHOICE_ABOUTS)[number];

/**
 * A Picked tile's free action and picture, built by the studio from the option's one value for its `about` (a style or
 * lettering preset id, a page or panel count): the model never writes doc ops for a tile. 'spend' when the option
 * carries a price or a paid action (never allowed on a tile); undefined when the value is not one the studio knows.
 */
export const pickedChoiceOf = (about: ChoiceAbout, o: Record<string, unknown>): { action: ChoiceAction; visual: OptionVisual } | 'spend' | undefined => {
  if ((typeof o.usd === 'number' && o.usd > 0) || (isObject(o.action) && typeof o.action.type === 'string' && SPEND_ACTION_TYPES.has(o.action.type))) return 'spend';
  const id = typeof o.id === 'string' ? o.id.trim() : '';
  const count = int(o.count);
  let out: { action: ChoiceAction; visual: OptionVisual } | undefined;
  if (about === 'style' && id && id !== HANDMADE_PRESET_ID && getStylePreset(id)) out = { action: { type: 'use_preset', presetId: id }, visual: { kind: 'preset', presetId: id } };
  else if (about === 'lettering' && id && Object.prototype.hasOwnProperty.call(LETTERING_PRESETS, id)) {
    out = { action: { type: 'patch', ops: [{ op: 'letter_style', patch: { presetId: id as LetteringPresetId } }] }, visual: { kind: 'lettering', presetId: id } };
  } else if (about === 'pages' && count !== undefined && count >= 1 && count <= DOC_LIMITS.pages) {
    out = { action: { type: 'patch', ops: [{ op: 'format', patch: { pageCount: count } }] }, visual: { kind: 'pages', count } };
  } else if (about === 'layout' && count !== undefined && (PANEL_LIMITS.uiChoices as readonly number[]).includes(count)) {
    // The same panel counts the Format panel and set_format offer (bigger panels fit their words better).
    out = { action: { type: 'patch', ops: [{ op: 'format', patch: { panelsPerPage: count } }] }, visual: { kind: 'layout', panels: count } };
  }
  return out && isChoiceAction(out.action) ? out : undefined;
};

const PICKED_TITLES: Readonly<Record<string, string>> = {
  style: 'The look',
  pages: LENGTH_CARD_TITLE,
  layout: 'Panels per page',
  lettering: 'Lettering',
  cast: 'The cast',
  drawing: 'Your drawing',
  idea: 'I took it this way'
};

/**
 * offer_choices (Picked for you): FREE. The Director has decided; it applies the picked option's free action now and
 * posts a non-blocking card of picture tiles, the pick checked. A tap on another tile runs pick_option ($0, no model
 * call). One card per `about` a turn; never sets askedUser (the turn goes on). A tricky idea ("idea") is already in the
 * story: its other ways forward are words a tap says, and young and simple voices never get one (adapt and go).
 */
export function offerChoicesTool(ctx: StudioContext, turn: DirectorTurn, cost: CostFormatter): DirectorTool {
  return define(
    'offer_choices',
    'free',
    'Decided: apply your pick, show 2–4 free alternatives as tiles. Say it in one clause.',
    schema(
      {
        about: S('What.', { enum: [...CHOICE_ABOUTS] }),
        picked: I('1-based (default 1).'),
        options: A(
          {
            type: 'object',
            properties: {
              label: S('≤ 3 words.'),
              description: S('What it means.'),
              id: S('Style or lettering preset.'),
              count: I('Pages or panels.'),
              reply: S('idea: what a tap says.')
            },
            required: ['label']
          },
          '3–5.'
        )
      },
      ['about', 'options']
    ),
    async (args) => {
      const d = ctx.session.doc;
      const about = (CHOICE_ABOUTS as readonly string[]).includes(String(args.about)) ? (args.about as ChoiceAbout) : undefined;
      if (!about) throw argError(`about is one of ${CHOICE_ABOUTS.join(', ')}.`);
      if ((turn.offered || []).includes(about)) throw argError(`You already offered choices about ${about} this turn.`);
      const tv = turn.voice ?? turnVoiceOf(ctx, d, { text: turn.userText });
      // A tricky idea: young and simple never get options for it (adapt and go); for the others the take is already in
      // the story, so the picked tile needs no action and the other ways forward are words a tap says.
      const idea = about === 'idea';
      const adaptAndGo = 'Adapt and go: say what you changed in one playful sentence. No options for this person.';
      if (idea && plainVoiceOf(tv)) throw argError(adaptAndGo);
      const raw = (Array.isArray(args.options) ? args.options : []).filter(isObject);
      if (plainVoiceOf(tv)) {
        // A turn whose idea went past the rating gets one happy line for young and simple, never tiles of any kind.
        if (turn.safetyNote && /\bSAFETY NOTE\b/.test(turn.safetyNote)) throw argError(adaptAndGo);
        const long = raw.map((o) => text(o.label, 60)).find((l) => l.split(/\s+/).filter(Boolean).length > 3);
        if (long) throw argError(`Keep each label to 3 words or fewer ("${long}").`);
      }
      const seen = new Set<string>();
      const pickedAt = Math.max(1, int(args.picked) ?? 1) - 1;
      const rows = raw
        .map((o, i) => ({ o, i, label: text(o.label, 60), made: idea ? undefined : pickedChoiceOf(about, o) }))
        .filter(({ label }) => label && !seen.has(label.toLowerCase()) && seen.add(label.toLowerCase()));
      const pickedRow = rows.find((r) => r.i === pickedAt) ?? rows[0];
      if (!pickedRow) throw argError('Give 3–5 options.');
      if (pickedRow.made === 'spend') throw argError('offer_choices takes free changes only. Paid work waits for the user: ask, or propose it.');
      if (!pickedRow.made && !idea) throw argError(`Option "${pickedRow.label}" needs a known ${about === 'style' || about === 'lettering' ? `${about} preset id` : 'count'}.`);
      // The picked one first in the budget; the others in the model's order. A paid alternative loses its action (a
      // tap then says its words to the Director, who quotes it): a spend never rides a Picked tile.
      const kept = [pickedRow, ...rows.filter((r) => r !== pickedRow)].slice(0, maxOptionsOf(tv)).sort((a, b) => a.i - b.i);
      if (kept.length < 2) throw argError('Give 3–5 distinct options.');
      const choices: OptionChoice[] = kept.map((r) => {
        const choice = choiceOf(d, { ...r.o, usd: undefined, visual: undefined }, r.label, cost, turnImages(turn));
        if (r.made && r.made !== 'spend') {
          choice.action = r.made.action;
          choice.visual = r.made.visual;
        } else if (!choice.reply && r !== pickedRow) choice.reply = r.label;
        return choice;
      });
      const pickedChoice = choices[kept.indexOf(pickedRow)];
      // Apply the pick now (free; the same path a tap takes). An idea's take is already in the story.
      if (pickedChoice.action) {
        let applied: ActionOutcome;
        try {
          applied = (await startAction(ctx, pickedChoice.action as StudioAction, { confirmed: false, origin: 'director', collectCard: (c) => collectTurnCard(turn, c) })).outcome;
        } catch (err) {
          throw argError(`Couldn't apply "${pickedChoice.label}": ${(err as Error)?.message || 'that change is not allowed'}.`);
        }
        if (applied.status !== 'done') throw argError(`Couldn't apply "${pickedChoice.label}": ${applied.message}`);
      }
      turn.offered = [...(turn.offered || []), about];
      turn.cards.push({ type: 'options', id: newId('card'), question: PICKED_TITLES[about], choices, picked: pickedChoice.id, blocking: false, about });
      return `Applied "${pickedChoice.label}"; the other ${choices.length - 1} are free taps on screen. Say what you picked in one clause and carry on (this is not a question).`;
    }
  );
}

/**
 * An ask_user option's picture (plan §3 A3.3), checked against the doc: a crop of one balloon (`{kind:'balloon', lineId}`;
 * its page is looked up), or a page thumbnail with one cell lit (`{kind:'spot', page | pageId, cell, panel?, frame?}`;
 * frame defaults to the panel when one is named). Anything else, or a page or line the comic does not have, is dropped
 * (the option still works without its picture).
 */
export function optionVisualOf(d: ComicDoc, raw: unknown, images: readonly RefAsset[] = []): OptionChoice['visual'] | undefined {
  if (!isObject(raw)) return undefined;
  const id = typeof raw.id === 'string' ? raw.id : '';
  switch (raw.kind) {
    // VIS-5: a direction drawn by the Panel sheet's glyphs, checked against the one vocabulary (direct/pictures.ts).
    case 'shot':
    case 'mood':
    case 'pose':
    case 'face':
      return pictureVisualOf(raw);
    case 'preset': {
      const presetId = id || (typeof raw.presetId === 'string' ? raw.presetId : '');
      return presetId && presetId !== HANDMADE_PRESET_ID && getStylePreset(presetId) ? { kind: 'preset', presetId } : undefined;
    }
    case 'pages': {
      const count = int(raw.count);
      return count !== undefined && count >= 1 && count <= DOC_LIMITS.pages ? { kind: 'pages', count } : undefined;
    }
    case 'layout': {
      const panels = int(raw.panels ?? raw.count);
      if (panels === undefined || panels < 1 || panels > 9) return undefined;
      const layout = typeof raw.layout === 'string' && raw.layout.trim() ? raw.layout.trim().slice(0, 40) : undefined;
      return { kind: 'layout', panels, ...(layout ? { layout } : {}) };
    }
    case 'cast': {
      const c = resolveCharacter(d, id || (typeof raw.characterId === 'string' ? raw.characterId : typeof raw.name === 'string' ? raw.name : ''));
      return c ? { kind: 'cast', characterId: c.id } : undefined;
    }
    case 'lettering': {
      const presetId = id || (typeof raw.presetId === 'string' ? raw.presetId : '');
      return presetId && Object.prototype.hasOwnProperty.call(LETTERING_PRESETS, presetId) ? { kind: 'lettering', presetId } : undefined;
    }
    case 'drawing': {
      // Only this comic's own images: a turn image by number, or a path the comic already holds.
      const n = int(raw.image ?? raw.count);
      const path = n !== undefined ? images[n - 1]?.path : typeof raw.path === 'string' ? raw.path : '';
      if (!path) return undefined;
      const own = images.some((r) => r?.path === path) || collectAssetPaths(d).includes(path);
      return own ? { kind: 'drawing', path } : undefined;
    }
    default:
      break;
  }
  const pageOf = () => (typeof raw.pageId === 'string' ? d.pages.find((p) => p.id === raw.pageId) : d.pages.find((p) => p.n === int(raw.page)));
  if (raw.kind === 'balloon') {
    const lineId = typeof raw.lineId === 'string' ? raw.lineId : typeof raw.line_id === 'string' ? raw.line_id : '';
    const page = d.pages.find((p) => p.panels.some((pn) => pn.lines.some((l) => l.id === lineId)));
    return page && lineId ? { kind: 'balloon', pageId: page.id, lineId } : undefined;
  }
  if (raw.kind === 'spot') {
    const page = pageOf();
    const cell = (POS9 as readonly string[]).includes(String(raw.cell)) ? (raw.cell as (typeof POS9)[number]) : undefined;
    if (!page || !cell) return undefined;
    const panelN = int(raw.panel ?? raw.panelN);
    const panel = panelN !== undefined ? page.panels.find((p) => p.n === panelN) : undefined;
    if (panelN !== undefined && !panel) return undefined;
    const frame = raw.frame === 'page' || (raw.frame !== 'panel' && !panel) ? 'page' : 'panel';
    if (frame === 'panel' && !panel) return undefined;
    return { kind: 'spot', pageId: page.id, cell, frame, ...(frame === 'panel' && panel ? { panelN: panel.n } : {}) };
  }
  return undefined;
}

/** Exposed for tests and the director: the tool names in the order offered. */
export const directorToolNames = (tools: DirectorTool[]) => tools.map((t) => t.spec.function.name);

// ── Live agent and dialogue tools (agent-editor plan §3 A4 and B3; K3 stubs, wave 2 B-TOOL fills them) ───────────────

/** What the wave-0 dialogue_edit stub told the model. Kept for old callers; the tool is built (wave 2 B-TOOL). */
export const DIALOGUE_EDIT_NOT_AVAILABLE =
  "dialogue_edit isn't available yet. Use set_line or edit_panel_text for words, kind and speaker, and arrange_balloons to move a balloon.";
/** What the wave-0 offer_next stub told the model. Kept for old callers; the tool is built (wave 2 B-TOOL). */
export const OFFER_NEXT_NOT_AVAILABLE = "offer_next isn't available yet. Suggest next steps in your reply instead.";

/**
 * LineRef (plan §3 B1) in tool-JSON form. Compact on purpose: dialogue_edit is a core tool, so this sits in every
 * director prompt (golden/scenarios.test.ts caps the median prompt). lineRefFromArgs (shared/comic/dialogue) reads it.
 */
const LINE_REF_SCHEMA = {
  type: 'object',
  description: 'Which line(s); empty = the selection.',
  properties: {
    selected: { type: 'boolean' },
    page: { type: 'integer' },
    panel: { type: 'integer' },
    speaker: { type: 'string' },
    kind: { type: 'string', enum: [...LINE_KINDS] },
    text_contains: { type: 'string' },
    line_ids: { type: 'array', items: { type: 'string' } },
    nth: I('-1 = last.'),
    all: B('all / every / both / these.')
  }
};

/**
 * Placement (plan §3 B1) in tool-JSON form: the keys and values the engine's placementFromArgs reads, typed but bare
 * (the core prompt budget; tools.schema.test.ts: no object without properties).
 */
const PLACEMENT_SCHEMA = {
  type: 'object',
  description: 'One of: a cell, an edge bar, near someone, a nudge.',
  properties: {
    frame: { type: 'string', enum: ['panel', 'page'] },
    cell: { type: 'string', enum: [...POS9] },
    edge: { type: 'string', enum: ['top', 'bottom'] },
    near: { type: 'string' },
    relation: { type: 'string', enum: ['above', 'below', 'left', 'right', 'near', 'between'] },
    and: { type: 'string' },
    nudge: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
    amount: { type: 'string', enum: ['bit', 'lot'] }
  }
};

/**
 * dialogue_edit's look: eight of the words restyle_balloons and set_lettering_style read (LETTERING_STYLE_ARGS_SCHEMA),
 * typed but bare (the core prompt budget). The body parses every key with the lettering engine, so an unknown value comes
 * back as a fix-it message listing the choices.
 */
const DIALOGUE_STYLE_SCHEMA = {
  type: 'object',
  description: 'size: "larger" or 1.2.',
  properties: {
    font: { type: 'string' },
    size: { type: 'string' },
    bold: { type: 'boolean' },
    italic: { type: 'boolean' },
    text_color: { type: 'string' },
    fill_color: { type: 'string' },
    shape: { type: 'string' },
    tail: { type: 'string' }
  }
};

/** Follow-up chips a dialogue run may show: free `say` and `client` chips only (a spend action never rides along). */
const freeChips = (steps: readonly NextStep[]): NextStep[] => steps.filter((s) => !!s?.label && !s.action && (!!s.say || !!s.client));

/**
 * dialogue_edit's `second` (the other line of a swap, a "before it" or a link) in words — its [id] from read_pages, its
 * speaker ("Arjun", "Arjun's line") or words from it — as the engine's LineRef args. A string keeps the core prompt
 * small (golden/scenarios.test.ts) without an object schema; an object (lineRefFromArgs' own keys) passes through.
 */
export function secondLineArgs(d: ComicDoc, raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const said = raw.trim().replace(/^\[(.*)\]$/, '$1').trim();
  if (!said) return undefined;
  if (d.pages.some((p) => p.panels.some((pn) => pn.lines.some((l) => l.id === said)))) return { line_ids: [said] };
  const who = resolveCharacter(d, said.replace(/(?:['’]s)?(?:\s+(?:line|balloon|bubble))?$/i, '').trim());
  if (who) return { speaker: who.name };
  return { text_contains: said.replace(/^["“'‘]+|["”'’]+$/g, '').trim() };
}

/** N in the engine's big-plural confirm, "Yes, change all N of them." (resolve.ts askForResolution), else undefined. */
const confirmCountOf = (say: string): number | undefined => {
  const m = /^yes,\s*change all (\d+) of them\.?$/i.exec(say.trim());
  return m ? Number(m[1]) : undefined;
};

/**
 * The N of the engine's "Yes, change all N of them." when THIS turn answers that confirm card: the card sits on the
 * assistant message right before the creator's message, and the creator tapped that choice (the card records it) or
 * sent its words. Undefined otherwise, so the model's `confirmed` alone never skips "Go ahead?".
 */
export function confirmAnswerOf(ctx: StudioContext, turn: DirectorTurn): number | undefined {
  const conv = ctx.session.doc.conversation ?? [];
  let i = conv.length - 1;
  while (i >= 0 && conv[i].role !== 'assistant') i -= 1;
  const m = i >= 0 ? conv[i] : undefined;
  const norm = (t: string | undefined) => (t ?? '').toLowerCase().replace(/[\s.!]+/g, ' ').trim();
  const said = norm(turn.userText);
  for (const card of m?.cards ?? []) {
    if (card.type !== 'options') continue;
    for (const c of card.choices) {
      const n = confirmCountOf(c.reply ?? '');
      if (n === undefined) continue;
      if (card.answered?.includes(c.id) || (!!said && (said === norm(c.reply) || said === norm(c.label)))) return n;
    }
  }
  return undefined;
}

/**
 * dialogue_edit's `style` args → a style patch for intentFromArgs (relative to the scope's current look), or undefined.
 * An unknown font is carried through, never dropped: the rest converts without it, and the engine asks with the 3
 * nearest fonts (intentFromArgs reads the font name from the args). Any other bad value is a fix-it error.
 */
function dialogueStylePatch(d: ComicDoc, args: Record<string, unknown>): LetterStylePatch | undefined {
  if (!isObject(args.style) || !Object.keys(args.style).length) return undefined;
  const target = isObject(args.target) ? args.target : {};
  const kind = LINE_KINDS.includes(target.kind as LineKind) ? (target.kind as LineKind) : 'speech';
  const current = resolveLetterStyle(d, { id: '_dialogue', kind, text: '' });
  try {
    return styleArgsToPatch(args.style, current);
  } catch (err) {
    if (args.style.font === undefined) throw err;
    const { font: _unknown, ...rest } = args.style;
    return Object.keys(rest).length ? styleArgsToPatch(rest, current) : undefined;
  }
}

/**
 * dialogue_edit (plan §3 B3): one free tool for every dialogue edit. The engine (shared/comic/dialogue) resolves the
 * line deterministically (the selection first, then the view, then the pages touched in the last two turns), compiles
 * the intent to free undoable ops (all or nothing), and the conflict guard keeps every line the creator changed while
 * the director worked (a reorder or swap waits whole; the result says what committed). Several matches ask "Which
 * line?" (a picture of each balloon) and end the turn the way ask_user does; a big plural asks once to confirm, and
 * `confirmed` applies it only when this turn is the creator's yes to that question (confirmAnswerOf).
 */
export function dialogueEditTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return define(
    'dialogue_edit',
    'free',
    'Any dialogue edit: kind (whisper, shout, thought…), words, speaker, place, tail, order, look; add, delete, swap, lock, link. Asks which line.',
    schema(
      {
        action: { type: 'string', enum: [...DIALOGUE_ACTS] },
        target: LINE_REF_SCHEMA,
        second: S('The other line (swap, before, link): its [id], its speaker or words from it.'),
        kind: { type: 'string', enum: [...LINE_KINDS] },
        text: { type: 'string' },
        speaker: S('Or "off_panel".'),
        place: PLACEMENT_SCHEMA,
        tail_to: S('A character, or "mouth".'),
        to_panel: { type: 'integer' },
        index: I('0 = first, -1 = last, any other = 0-based position.'),
        style: DIALOGUE_STYLE_SCHEMA,
        scope: { type: 'string', enum: ['line', 'kind', 'speaker', 'comic'] },
        dir: { type: 'string', enum: ['front', 'back'] },
        confirmed: B('After a yes to "Go ahead?".')
      },
      ['action']
    ),
    (raw) => {
      const d = ctx.session.doc;
      const args = raw.second === undefined ? raw : { ...raw, second: secondLineArgs(d, raw.second) };
      const style = dialogueStylePatch(d, args);
      const m = intentFromArgs(args, style ? { style } : {});
      if ('error' in m) throw argError(m.error);
      const rc = resolveContextOf(ctx, turn);
      let run = compileDialogue(d, [m.intent], { ...rc, confirmed: false });
      // `confirmed` skips "Go ahead?" only when this turn IS the creator's yes to that question for the same count: the
      // model's flag alone never does (a first call with confirmed:true still asks).
      if (args.confirmed === true && run.status === 'ask') {
        const yes = confirmAnswerOf(ctx, turn);
        if (yes !== undefined && run.followUps.some((f) => confirmCountOf(f.say ?? '') === yes)) run = compileDialogue(d, [m.intent], { ...rc, confirmed: true });
      }
      const chips = freeChips(run.followUps);
      if (run.status === 'apply') {
        let ops: DocOp[];
        try {
          // The same server checks every other lettering tool's ops pass (sanitize/lettering.ts).
          ops = sanitizeLetteringOps(d, run.ops, ctx);
        } catch (err) {
          throw argError(err instanceof StudioError ? err.userMessage : 'That dialogue change could not be applied.');
        }
        // A reorder or swap is one move (half of it would scramble the panel); a balloon or move waits with its held line.
        const oneMove = ops.some((op) => op.op === 'line_move');
        const g = commitGuarded(ctx, turn, ops, run.label || 'Dialogue', oneMove ? { unitOf: () => 'dialogue' } : {});
        if (!g.allowed.length) return g.note;
        // Word it from what committed: the engine's sentence only when all of it did.
        const touched = [...new Set(ops.flatMap(lineIdsOfOp))];
        const held = blockedLineIds(g.blocked);
        const done = touched.filter((id) => !held.has(id));
        if (g.blocked.length && touched.length && !done.length) return g.note;
        pushNextSteps(turn, chips);
        if (!turn.captured.includes('the dialogue') && turn.captured.length < 12) turn.captured.push('the dialogue');
        if (!g.blocked.length) return `${run.note || 'Done.'} Free — undoable.`;
        const what = run.label ? `“${run.label}”` : 'the change';
        const part = touched.length ? `Did ${what} for ${done.length} of the ${touched.length} lines` : `Did part of ${what}`;
        return `${part}; the rest waits for the creator. ${g.note} Free — undoable.`;
      }
      if (run.status === 'ask') {
        if (turn.askedUser) throw argError('You already asked a question this turn — end your turn now.');
        const question = text(run.ask?.question || run.note || 'Which line?', 300);
        // The engine's choices (each "Which line?" option shows its balloon), then its say-chips ("Yes, change all N of
        // them.", "I mean Mira.", "Use Bangers", "New shout…") as more choices: as many as this voice is shown (3 for
        // young and simple, 4 on a phone, else 5; "Something else" takes any other line), the rest as chips.
        const max = maxOptionsOf(turn.voice ?? turnVoiceOf(ctx, d, { text: turn.userText }));
        const seen = new Set<string>();
        const fresh = (label: string) => !!label && !seen.has(label.toLowerCase()) && !!seen.add(label.toLowerCase());
        const choices: OptionChoice[] = [];
        for (const o of run.ask?.options ?? []) if (choices.length < max && fresh(o.label)) choices.push(o);
        const rest: NextStep[] = [];
        for (const c of chips) {
          if (c.say && !c.client && choices.length < max && fresh(c.label)) choices.push({ id: newId('opt'), label: clipText(c.label, 60), reply: c.say });
          else if (!seen.has(c.label.toLowerCase())) rest.push(c);
        }
        // "Which line?" is a must-ask (only the creator knows which line they mean), and so is "Go ahead?" for a big
        // plural (only their own yes confirms it, confirmAnswerOf): the card never offers "You decide".
        if (choices.length) turn.cards.push({ type: 'options', id: newId('card'), question, choices, allowCustom: true, about: 'dialogue_target' });
        pushNextSteps(turn, rest);
        turn.askedUser = true;
        turn.question = question;
        const pictures = choices.some((c) => c.visual) ? ' (each shows its balloon)' : '';
        return `Asked: "${question}"${choices.length ? ` with ${choices.length} choice${choices.length === 1 ? '' : 's'}${pictures}` : ''}. Nothing changed yet. End your turn now; the user's answer comes next turn.`;
      }
      pushNextSteps(turn, chips);
      return run.note || 'Nothing to change.';
    }
  );
}

/** A cents amount in words a governed user would read: "40¢", "40 cents", "a few cents". */
const CENTS_RE = /¢|\bcents?\b/i;
/** The words without a parenthetical that carries a cents price ("Redraw it (40¢)" → "Redraw it"). */
const withoutCentsAside = (t: string): string => t.replace(/\s*\([^()]*(?:¢|\bcents?\b)[^()]*\)/gi, '').replace(/\s+/g, ' ').trim();

/** offer_next chips per turn (plan §3 A4: "up to 2"). */
export const OFFER_NEXT_MAX = 2;
/** offer_next's live-status label (it is not core, so TOOL_ACTIVITY does not carry it; buildTurnToolset adds it). */
export const OFFER_NEXT_ACTIVITY = 'Suggesting what next';
const offeredThisTurn = new WeakMap<DirectorTurn, number>();

/** The studio's own step a chip names in words ("Plan the pages", "Draw page 3 to 8" is not one), or null. */
const knownWork = (label: string): 'plan_pages' | 'render_pages' | 'render_cover' | 'render_sheets' | null => {
  const t = label.toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(?:plan|write)(?: out)?(?: all)?(?: the| my| our)? (?:pages|story pages|page plan)$/.test(t)) return 'plan_pages';
  if (/^(?:make|draw|do|create)(?: the| my| our)? cover$/.test(t)) return 'render_cover';
  if (/^draw(?: the| my| our)? (?:characters|cast)$/.test(t)) return 'render_sheets';
  if (/^(?:start drawing|(?:ok |yes )?draw it|(?:draw|make|start|render)(?: all)?(?: of)?(?: the| my| our)?(?: whole| rest of the| other| remaining)? (?:pages|comic|book|everything|rest)(?: now)?)$/.test(t)) return 'render_pages';
  return null;
};

/**
 * offer_next (plan §3 A4): up to 2 free `say` chips that follow what was just asked. A chip only ever SENDS words: it
 * carries no action, so it can never spend (a chip whose words ask for spend meets the normal gate when sent). It does
 * not end the turn. Governed users never read dollars on a chip.
 */
export function offerNextTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return define(
    'offer_next',
    'free',
    'Offer 1–2 tappable replies that follow this turn (they send their words, never buy). Does not end your turn.',
    schema({ chips: A({ type: 'string' }, '1–2 short replies (≤ 40 chars).') }, ['chips']),
    async (args) => {
      const view = costFormatterFor(ctx).view;
      const words = (v: unknown, max: number) => governDollars(text(v, max), view);
      const chips: NextStep[] = (Array.isArray(args.chips) ? args.chips : [])
        .map((c) => (typeof c === 'string' ? { label: c } : c))
        .filter(isObject)
        .map((c): NextStep | null => {
          let label = words(c.label, 40);
          let say = words(c.say, 300) || label;
          if (view.governed) {
            // Governed users never read $ or ¢: dollars became usage words above; a cents price loses its parenthetical
            // ("Redraw it (40¢)" → "Redraw it"), and a chip whose words are still a price is not offered.
            label = withoutCentsAside(label);
            say = withoutCentsAside(say) || label;
            if (CENTS_RE.test(label) || CENTS_RE.test(say)) return null;
          }
          return { label, say };
        })
        .filter((c): c is NextStep => !!c?.label);
      if (!chips.length) throw argError('Pass 1–2 chips: {label, say}.');
      // A chip that names a step the studio has is that step, with its price on it; never words that only lead to a price.
      const d = ctx.session.doc;
      const known = chips.map((c) => knownWork(c.label));
      if (known.some(Boolean)) {
        const onCard = !d.handmade && (offerOpen(d) || !!turn.bookAsked || turn.plannedThisTurn || !!turn.simpleStart);
        const steps = onCard ? [] : nextStepsFor(d, { byok: spendIsByok(ctx.keys), prices: await priceBookWithin(ctx) });
        for (let i = chips.length - 1; i >= 0; i -= 1) {
          if (!known[i]) continue;
          const step = steps.find((s) => s.action?.type === known[i]);
          if (step) chips[i] = step;
          else chips.splice(i, 1);
        }
        if (!chips.length) return `Not offered: ${onCard ? 'the Book card has that button, with its price' : 'there is nothing to do there now'}. Answer now.`;
      }
      const room = OFFER_NEXT_MAX - (offeredThisTurn.get(turn) ?? 0);
      if (room <= 0) throw argError(`You already offered ${OFFER_NEXT_MAX} chips this turn.`);
      const before = turn.nextSteps.length;
      pushNextSteps(turn, chips.slice(0, room));
      const added = turn.nextSteps.slice(before);
      offeredThisTurn.set(turn, (offeredThisTurn.get(turn) ?? 0) + added.length);
      if (!added.length) return 'Those chips are already offered. Keep going, or answer now.';
      return `Offered ${added.map((c) => `"${c.label}"`).join(' and ')} under your reply. Keep going, or answer now.`;
    }
  );
}

// ── Core + feature groups (contract §12.1) ───────────────────────────────────

/** Everything one director turn offers: tools, extra prompt rules, summary lines, activity labels. */
export interface TurnToolset {
  tools: DirectorTool[];
  /** Ids of the feature groups whose tools made it into this turn (core excluded). */
  groups: ToolGroup['id'][];
  /** Rules appended to DIRECTOR_SYSTEM_PROMPT (active groups only). */
  promptRules: string[];
  /** Extra DOC SUMMARY lines (active groups only). */
  summaryLines: string[];
  /** TOOL_ACTIVITY labels contributed by feature groups. */
  activity: Record<string, string>;
  /** Tools the model no longer sees but may still call by name (RETIRED_CORE_TOOLS). */
  aliases: DirectorTool[];
}

/**
 * Core tools folded into another one, so a turn has more seats for what the book needs: add_notes is update_brief's
 * notes, remove_character and remove_place are remove_from_book, set_line is dialogue_edit. Not offered any more; a call
 * by the old name (a turn that was already running, an older conversation) still works.
 */
export const RETIRED_CORE_TOOLS: ReadonlySet<string> = new Set(['add_notes', 'remove_character', 'remove_place', 'set_line']);

/** Times one turn may ask for another group's tools. */
export const MAX_TOOL_LOADS = 2;

/**
 * The groups more_tools can bring, and what each is for in a few words. `can`: this book has a use for it (asked in place
 * of the group's own `when`, which may read the person's words). Not here, on purpose: looking at drawn pages, other
 * comics and pictures, and research, which only the person's own words open.
 */
const LOADABLE_GROUPS: Partial<Record<ToolGroup['id'], { what: string; can(doc: ComicDoc): boolean }>> = {
  layout: { what: 'layouts for the whole book, fixing one drawn panel, page design', can: (d) => !d.handmade && d.pages.length > 0 },
  direct: { what: "one panel's camera, light, pose or face", can: (d) => !d.handmade && d.pages.length > 0 },
  timeline: { what: 'page order, copies, deleted pages, earlier versions', can: (d) => d.pages.length > 0 },
  book: { what: "page numbers, the maker's name, The End, back cover, title page, the words on the cover", can: () => true },
  lettering: { what: 'fonts, balloons and captions', can: (d) => d.pages.length > 0 && d.format.lettering === 'overlay' },
  effects: { what: 'rain, speed lines, sound words', can: (d) => d.pages.some((p) => !!p.render.asset?.path) },
  breakdown: { what: 'showing the pages, prices', can: (d) => d.pages.length > 0 },
  publish: { what: 'sharing and publishing', can: (d) => !!d.publication || d.pages.some((p) => !!p.render.asset?.path) },
  reader: { what: 'how the finished comic reads, chapters', can: (d) => d.pages.length > 0 },
  i18n: { what: 'other languages', can: (d) => d.pages.length > 0 },
  models: { what: 'the image model', can: () => true },
  safety: { what: 'the age rating', can: () => true }
};

/**
 * Lettering words: balloons, their looks, and dialogue itself (agent-editor plan §3 B3, 0a). "move Mira's line to the
 * top left" and "swap the order of these two lines" lost the whole lettering group before `line`, `dialogue`, `said`
 * and the position words were here (spot-check 5).
 */
const LETTERING_WORDS = String.raw`fonts?|lettering|letters|balloons?|bubbles?|captions?|text|bigger|smaller|bold|italics?|colou?rs?|shouts?|whispers?|thoughts?|sfx|sound[- ]effects?|overlap\w*|cover(?:s|ing)? (?:her|his|their|the) faces?|re-?letter\w*|re-?check\w*|tails?|lines?|dialogues?|said|says|speech|speaks?|narrat\w*`;
/**
 * A page is the OBJECT of the sentence ("move the second page to the top", "duplicate the top page", "delete the page at
 * the bottom"): a page action, where top / bottom / corner are about the book, not a balloon. A page named as a frame
 * ("of / on / in / at the page": "put it at the top left of the page", "the caption at the bottom of page 3") is not the
 * object, so those stay lettering. Bounded: one verb, at most 40 characters to `page`, one short lookbehind.
 */
const PAGE_OBJECT = String.raw`\b(?:move|swap|switch|put|drag|delete|remove|insert|add|duplicate|copy|restore|reorder)\b[^.!?\n]{0,40}(?<!\b(?:of|on|in|at)\s(?:the\s|this\s|that\s)?)\bpages?\b`;
const PAGE_OBJECT_RE = new RegExp(PAGE_OBJECT, 'i');
/** Breakdown words that always count; a bare `left` ("top left") is not one of them. */
const BREAKDOWN_WORDS = String.raw`breakdown|plan|cost|price|quote|how much|status|what['’]?s left|pages? left|left to`;
/**
 * A page action ("delete page 4", "restore the previous version of page 2"): the timeline's job. There `page` alone does
 * not make breakdown hot, or its 2 tools sort ahead of the timeline and the cap trims delete_page / move_page on a
 * drawn book (core + breakdown + timeline is the whole budget once a core seat is reserved).
 */
const PAGE_ACTION = String.raw`\b(?:move|swap|switch|put|drag|delete|remove|insert|add|duplicate|copy|restore|reorder)\b[^.!?\n]{0,40}\bpages?\b`;

/**
 * Words that make a feature group relevant to THIS turn. When the per-turn cap must trim,
 * relevant groups are kept first (then by priority), so "make the shouts red" never loses the
 * lettering tools to an unrelated group. Tuned on the golden set (golden/scenarios/*.json) and the dialogue phrases of
 * the agent-editor plan (tools.hints.test.ts). Both hot, lettering (priority 20) is kept before the timeline (30), so
 * the timeline's move / swap never starves a dialogue move; position words (top, bottom, corner) wake lettering only
 * when no page is the object of the sentence (PAGE_OBJECT), so "move the second page to the top" keeps move_page on a
 * drawn book whose timeline group fills the rest of the budget.
 */
export const GROUP_HINTS: Partial<Record<ToolGroup['id'], RegExp>> = {
  lettering: new RegExp(String.raw`\b(?:${LETTERING_WORDS})\b|^(?![\s\S]*${PAGE_OBJECT})[\s\S]*\b(?:top|bottom|corners?)\b`, 'i'),
  timeline: /\b(move|swap|switch|insert|add (?:an?|one|another)(?: [\w-]+){0,2} page|delete|remove (?:page|it)|duplicate|copy|versions?|undo|restore|earlier|previous|original|fit|square|book)\b/i,
  // The parts of the book and the words on its cover (tools/bookWords.ts). "At the end" is a place in the story, and
  // drawing a cover is not about its words.
  book: /\b(?:(?:square|printed|real|whole|finished|proper) books?|(?:back|no) cover|without (?:a|the) cover|title page|to be continued|credits?|page numbers?|number (?:the|my|all(?: the)?) pages|(?:my|our|pen|first) names?|by ?line|sign(?:ed)?(?= (?:it|by|my))|tagline|badge|blurb|issue (?:number|no)|author)\b|(?<!\b(?:at|in|by|to|until|till|near|towards?|from|before) )\bthe end\b|\bcover\b[^.?!\n]{0,30}\b(?:words?|text|names?|dates?|title|says?)\b|\b(?:words?|text|names?|dates?|title)\b[^.?!\n]{0,30}\bcover\b/i,
  // "Undo that", "go back to how it was": undo_last keeps its seat first.
  history: /\b(?:undo|revert|go back|(?:put|take|change) (?:it|that|this) back|(?:how|what) it was)\b/i,
  publish: /\b(publish|share|link|unpublish|public|unlisted|readers?|post it|send (?:it|the link)|whats ?app|instagram)\b/i,
  // Every registry language by either name, translate / edition / glossary / subtitles / mother tongue, or another
  // script: the one list in tools/languageAsk.ts, which the language group and the timeline's stand-down read too.
  i18n: LANGUAGE_HINT_RE,
  refs: /\b(photos?|pictures?|images?|pics?|references?|refs?|selfie)\b/i,
  safety: /\b(rating|pg-?13|pg\b|safe|safety|gore|violent|violence|scary|horror|blood)\b/i,
  library: /\b(presets?|styles?|looks?|library)\b/i,
  reader: /\b(reader|page turn|chapters?|dedication|credits|guided)\b/i,
  // STY-4: the person's own comics or images, another member's comic, or a web link (find_images / use_image). A comic
  // named by its title ("use the dragon from Sky Lanterns") is read case-sensitively by namesAnotherComic beside it;
  // styleTurnRelevant joins the two (the style group is offered only on such a turn, tools/style.ts).
  style: new RegExp(
    String.raw`\b(?:(?:like|from|in|of|as) my\b[^.?!\n]{0,40}?\b(?:comics?|books?|stor(?:y|ies)|images?|pictures?|drawings?|photos?|art(?:work)?)\b` +
      String.raw`|my (?:last|other|old|older|previous|first|earlier) (?:comics?|books?|story)` +
      String.raw`|my (?:comics|books)\b|my\b[^.?!\n]{0,30}?\b(?:images?|pictures?|drawings?)\b|(?:another|other|older|earlier) (?:comics?|books?) of mine` +
      String.raw`|image workspace|images? tab|(?:another|other) (?:member|person|user|creator)|someone(?:'s| else's)|somebody(?:'s| else's))|@[\w.-]{2,}|https?:\/\/|\bwww\.`,
    'i'
  ),
  // A named panel's art ("fix panel 2 on page 3", "the hands in the last panel") or the pages' layouts ("shuffle page 2",
  // "make the pages more cinematic") or the page design ("laid out like Hat Shop", LAY-5): the layout group's own lists,
  // joined (a Studio Original's title alone is read by the group's `when`, originalStyles kitTitleIn).
  layout: new RegExp(`${PANEL_FIX_HINT_RE.source}|${LAYOUT_HINT_RE.source}|${DESIGN_HINT_RE.source}`, 'i'),
  // Effects and sound words ("make it rain on page 3", "speed lines in panel 2", "a BOOM there"): the effects group's own
  // list (shared/comic/assets/effects.ts), which its `when` reads too.
  effects: EFFECT_HINT_RE,
  // VIS-5: a panel's camera, light, pose or face, or "redraw what I changed" (shared/comic/direct/hint.ts).
  direct: DIRECT_HINT_RE,
  // Another format or length for the whole comic (tools/reshape.ts, which its `when` reads too).
  reshape: RESHAPE_HINT_RE,
  // `left` only as "what's left / pages left / left to draw": a bare `left` ("top left") made breakdown hot on balloon moves.
  breakdown: new RegExp(String.raw`\b(?:${BREAKDOWN_WORDS})\b|^(?![\s\S]*${PAGE_ACTION})[\s\S]*\b(?:pages?|panels?)\b`, 'i'),
  // models.md §3.8: a model ask ("just switch it to GPT") also wakes the timeline ("switch"); the models group must stay
  // in the budget so model_options is offered. Only an explicit model ask (MODEL_ASK_RE): the wider MODEL_HINT_RE
  // ("too expensive", "consistent", "sharper") put models ahead of the timeline on page actions and the cap trimmed
  // move/insert/duplicate/delete_page and use_version. A getter: tools/models.ts imports this module, so its hint is
  // read when a turn is built, never while the two modules load.
  get models() {
    return MODEL_ASK_RE;
  }
};

/** A capitalised name after "from" or "like" ("from Sky Lanterns", "like Moon Kite"): case-sensitive on purpose. */
const NAMED_SOURCE_RE = /(?:^|[^\p{L}\p{N}])(?:[Ff]rom|[Ll]ike)\s+(?:the\s+)?(\p{Lu}[\p{L}\p{N}'’-]*(?:\s+\p{Lu}[\p{L}\p{N}'’-]*){0,4})/gu;
/** Capitalised words that name no comic: the book's own parts, pronouns and sentence words. */
const NOT_A_TITLE = new Set(['page', 'pages', 'panel', 'panels', 'chapter', 'cover', 'scene', 'part', 'act', 'step', 'i', 'me', 'my', 'it', 'this', 'that', 'these', 'those', 'here', 'there', 'now', 'then', 'him', 'her', 'them', 'us', 'you', 'we', 'he', 'she', 'they', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);

/**
 * The turn names a comic by its title ("use the dragon from Sky Lanterns", "draw it like Moon Kite"): a capitalised name
 * after "from" or "like" that is not this comic's own title, one of its characters or places, or a preset's name (those
 * are about THIS comic or the Library). Pure; the person's other titles are never read for it (no request per turn).
 */
export const namesAnotherComic = (text: string, doc: Pick<ComicDoc, 'brief' | 'cast' | 'places'>): boolean => {
  if (!text || !/[Ff]rom|[Ll]ike/.test(text)) return false;
  const own = new Set<string>(
    [doc.brief?.title, ...(doc.cast || []).map((c) => c.name), ...(doc.places || []).map((p) => p.name), ...STYLE_PRESETS.map((p) => p.name)]
      .map((n) => (typeof n === 'string' ? n.replace(/\s+/g, ' ').trim().toLowerCase() : ''))
      .filter(Boolean)
  );
  for (const m of text.slice(0, 2000).matchAll(NAMED_SOURCE_RE)) {
    const phrase = m[1]!.replace(/\s+/g, ' ').trim();
    const first = phrase.split(' ')[0]!.replace(/['’]s$/, '').toLowerCase();
    if (NOT_A_TITLE.has(first)) continue;
    const lower = phrase.toLowerCase().replace(/['’]s$/, '');
    // Its own names whole, by first word ("from Mira" for Mira Stone) or cut short ("like Noir" for Noir ink).
    if (own.has(lower) || own.has(first) || [...own].some((n) => n.startsWith(`${lower} `))) continue;
    return true;
  }
  return false;
};

/** The latest Director message still asks with picture options (find_images'): a typed answer ("the second one") adopts. */
const answersPictureQuestion = (doc: Pick<ComicDoc, 'conversation'>): boolean => {
  const conversation = doc.conversation || [];
  for (let i = conversation.length - 1; i >= Math.max(0, conversation.length - 4); i -= 1) {
    const m = conversation[i]!;
    if (m.role !== 'assistant') continue;
    return (m.cards || []).some(
      (c) => c.type === 'options' && !c.answered?.length && (c.choices || []).some((o) => o?.visual?.kind === 'image' || o?.visual?.kind === 'original')
    );
  }
  return false;
};

/**
 * A turn about the person's own pictures elsewhere (STY-4): their other comics or images (GROUP_HINTS.style), a comic
 * named by its title, another member's comic or a web link, or a typed answer to a picture question. The style group
 * (find_images, use_image and the IMAGES rule) is offered only then, so every other turn's tools are exactly today's.
 */
export const styleTurnRelevant = (turn: Pick<DirectorTurn, 'userText'>, doc: Pick<ComicDoc, 'brief' | 'cast' | 'places' | 'conversation'>): boolean => {
  const text = turn.userText || '';
  // A Studio Original named ("like Harbor", "in the style of The Night Garden Atlas"): use_image {original} adopts it.
  return !!GROUP_HINTS.style?.test(text) || namesAnotherComic(text, doc) || answersPictureQuestion(doc) || !!kitTitleIn(text);
};

const groupRelevant = (g: ToolGroup, turn: DirectorTurn, doc: ComicDoc): boolean => {
  const hint = GROUP_HINTS[g.id];
  // "Translate the credits into Hindi" is the language tools' turn, like a page named in one is (tools/timeline.ts).
  if (g.id === 'book' && isLanguageAsk(turn.userText || '')) return false;
  if (g.id === 'style') return styleTurnRelevant(turn, doc);
  // dr-eye: a turn asking how a named (or open) page looks seats the look group first, like any group its words name.
  if (g.id === 'look') return isLookTurn(turn.userText || '', { focusPage: !!turn.focus?.pageId });
  if (g.id === 'refs' && (turn.attachments.length || turn.images.length)) return true;
  // Selected balloons: "swap these two", "move it up a bit" are about them even with no lettering word, but not when a
  // page is the object ("delete page 4" with a balloon still selected is a timeline ask; lettering would trim it).
  if (g.id === 'lettering' && turn.focus?.lineIds?.length && !PAGE_OBJECT_RE.test(turn.userText || '')) return true;
  return !!hint && hint.test(turn.userText || '');
};

/**
 * Core tools that must keep a seat before they join the core list (agent-editor plan §3 B3). While a name here is not in
 * buildDirectorTools yet, buildTurnToolset keeps its slot free under MAX_TOOLS_PER_TURN, so adding it later trims no
 * feature group. Empty since wave 2 B-TOOL: dialogue_edit is a core tool, so dialogue never depends on GROUP_HINTS.
 */
export const RESERVED_CORE_TOOLS: readonly string[] = [];

const groupFailed = (ctx: StudioContext, id: string, stage: string, err: unknown) =>
  logger.warn('comic_tool_group_failed', { projectId: ctx.projectId, group: id, stage, message: (err as Error)?.message });

/**
 * Seats that follow the book, not the words: with pages on the board, changing the panels, laying a page out, directing a
 * panel and undoing are always there ("I hate this page" names none of them), and so are the image model's own facts and
 * prices. structure keeps its one seat even before the groups the words name; the others come right after those. A group
 * whose line and rule hold without a seat (ToolGroup.always) comes last, so it never costs another group its own.
 */
const STATE_SEATS: ReadonlySet<ToolGroup['id']> = new Set(['layout', 'direct', 'history', 'models']);

const seatRank = (g: ToolGroup, ctx: StudioContext, turn: DirectorTurn): number =>
  turn.loadedGroups?.includes(g.id) ? 0 : g.id === 'structure' ? 1 : groupRelevant(g, turn, ctx.session.doc) ? 2 : STATE_SEATS.has(g.id) ? 3 : g.always ? 5 : 4;

/** The name the model gives a group in more_tools: the group's id, but words for the one that is not a word. */
const LOAD_NAMES: Partial<Record<ToolGroup['id'], string>> = { i18n: 'languages', direct: 'camera', timeline: 'pages_and_versions', breakdown: 'prices' };
const loadNameOf = (id: ToolGroup['id']): string => LOAD_NAMES[id] ?? id;

/** more_tools: bring a group that is not seated this turn, for the next round of the same turn. */
export function moreToolsTool(ctx: StudioContext, turn: DirectorTurn, away: readonly ToolGroup[]): DirectorTool {
  const names = away.map((g) => loadNameOf(g.id));
  return define(
    'more_tools',
    'free',
    `Load tools that are not here yet, then use them in the same turn: ${away.map((g) => `${loadNameOf(g.id)} (${LOADABLE_GROUPS[g.id]!.what})`).join('; ')}.`,
    schema({ group: { type: 'string', enum: names }, why: S('What you need them for.') }, ['group']),
    (args) => {
      const wanted = text(args.group, 40).toLowerCase();
      const g = away.find((x) => loadNameOf(x.id) === wanted || x.id === wanted);
      if (!g) throw argError(`Pass a group: ${names.join(', ')}.`);
      const loaded = turn.loadedGroups ?? [];
      if (loaded.includes(g.id)) return 'Those tools are here already.';
      if (loaded.length >= MAX_TOOL_LOADS) throw argError('No more tools this turn. Use the ones you have, or say what you need from them next.');
      turn.loadedGroups = [...loaded, g.id];
      const tools = g.tools(ctx, turn).map((t) => t.spec.function.name);
      if (!tools.length) {
        turn.loadedGroups = loaded;
        return "This comic can't use those yet.";
      }
      const rules = g.promptRules?.(ctx.session.doc, ctx)?.trim();
      return `Loaded ${tools.join(', ')}. Call them now.${rules ? ` ${rules}` : ''}`;
    }
  );
}

/**
 * Merge the core tools with the feature groups that pass their phase gate, in this order: a group more_tools loaded, the
 * structure tool, the groups this turn's words name (GROUP_HINTS), the seats that follow the book (STATE_SEATS), then the
 * rest by priority (lower first; ties keep registration order). Groups are kept or dropped WHOLE so a feature is never
 * half-offered; one that would push the turn past MAX_TOOLS_PER_TURN is skipped (a smaller, lower-priority group may
 * still fit), and more_tools can bring it. Tool names are unique: a feature tool can never shadow a core tool or an
 * earlier group's. A group that throws is skipped and logged: a broken feature never breaks the director turn. Each
 * RESERVED_CORE_TOOLS name the core list does not carry yet keeps one seat free; an explicit `opts.maxTools` is the whole
 * budget (no reservation).
 */
export function buildTurnToolset(
  ctx: StudioContext,
  turn: DirectorTurn,
  groups: readonly ToolGroup[] = [],
  opts: { core?: DirectorTool[]; maxTools?: number } = {}
): TurnToolset {
  const all = opts.core ?? buildDirectorTools(ctx, turn);
  const core = all.filter((t) => !RETIRED_CORE_TOOLS.has(t.spec.function.name));
  const tools = [...core];
  const names = new Set(tools.map((t) => t.spec.function.name));
  const doc = ctx.session.doc;
  const loadable = (g: ToolGroup): boolean => !!LOADABLE_GROUPS[g.id]?.can(doc);
  // more_tools keeps a seat while there is something it could bring.
  const mayLoad = (turn.loadedGroups?.length ?? 0) < MAX_TOOL_LOADS && groups.some(loadable);
  const seats = opts.maxTools ?? MAX_TOOLS_PER_TURN - RESERVED_CORE_TOOLS.filter((name) => !names.has(name)).length;
  const max = opts.maxTools ?? seats - (mayLoad ? 1 : 0);
  // The last seat is offer_next's: only a group the words or the book call for takes it.
  const spare = opts.maxTools === undefined && groups.length && !names.has('offer_next') ? 1 : 0;
  const out: TurnToolset = { tools, groups: [], promptRules: [], summaryLines: [], activity: {}, aliases: all.filter((t) => RETIRED_CORE_TOOLS.has(t.spec.function.name)) };
  const ordered = groups
    .map((g, i) => ({ g, i, rank: seatRank(g, ctx, turn) }))
    .sort((a, b) => a.rank - b.rank || a.g.priority - b.g.priority || a.i - b.i);
  for (const { g, rank } of ordered) {
    if (g.activity) Object.assign(out.activity, g.activity);
    let offered: DirectorTool[];
    try {
      if (!turn.loadedGroups?.includes(g.id) && g.when && !g.when(ctx, turn)) continue;
      offered = (g.tools(ctx, turn) || []).filter((t) => t?.spec?.function?.name && !names.has(t.spec.function.name));
    } catch (err) {
      groupFailed(ctx, g.id, 'tools', err);
      continue;
    }
    if (tools.length + offered.length > max - (rank >= 4 ? spare : 0)) {
      logger.info('comic_tool_group_trimmed', { projectId: ctx.projectId, group: g.id, tools: offered.length, offered: tools.length });
      // The rating rules hold on every turn, with or without a seat for the tools that change the rating.
      if (g.id === 'safety') {
        try {
          const rules = g.promptRules?.(doc, ctx)?.split('\n').filter((l) => !/\b(?:set_content_rating|request_safety_review)\b/.test(l)).join('\n').trim();
          if (rules) out.promptRules.push(rules);
          out.summaryLines.push(...(g.summaryLines?.(doc, turn) ?? []).slice(0, 1));
        } catch (err) {
          groupFailed(ctx, g.id, 'prompt', err);
        }
      } else if (g.always) {
        // The book's parts are the Director's to look after on every turn; more_tools brings the tools themselves.
        try {
          const rules = g.promptRules?.(doc, ctx)?.trim();
          if (rules) out.promptRules.push(rules);
          out.summaryLines.push(...(g.summaryLines?.(doc, turn) ?? []).map((l) => l.trim()).filter(Boolean));
        } catch (err) {
          groupFailed(ctx, g.id, 'prompt', err);
        }
      }
      continue;
    }
    for (const t of offered) {
      names.add(t.spec.function.name);
      tools.push(t);
    }
    out.groups.push(g.id);
    try {
      const rules = g.promptRules?.(doc, ctx)?.trim();
      if (rules) out.promptRules.push(rules);
      for (const line of g.summaryLines?.(doc, turn) || []) if (typeof line === 'string' && line.trim()) out.summaryLines.push(line.trim());
    } catch (err) {
      groupFailed(ctx, g.id, 'prompt', err);
    }
  }
  if (mayLoad && opts.maxTools === undefined) {
    // Seated in part (a group's word-only tools stay out until they are asked for) counts as here: only the loadable
    // groups with no tool this turn are listed.
    const away = groups.filter((g) => loadable(g) && !out.groups.includes(g.id));
    if (away.length) {
      tools.push(moreToolsTool(ctx, turn, away));
      names.add('more_tools');
      out.activity.more_tools = 'Finding the right tool';
      out.promptRules.push(`Not loaded: ${away.map((g) => loadNameOf(g.id)).join(', ')}. Call more_tools to load one before you say you can't do something.`);
    }
  }
  // offer_next takes a seat the groups left free: it never trims a group the turn's words or the book's state
  // need ("delete page 4 and fix the speech bubble" keeps lettering AND the timeline). Only in a group pass: a core-only
  // toolset (golden/scenarios.test.ts measures the core prompt) stays the core.
  if (groups.length && tools.length < seats && !names.has('offer_next')) {
    try {
      tools.push(offerNextTool(ctx, turn));
      names.add('offer_next');
      out.activity.offer_next ??= OFFER_NEXT_ACTIVITY;
    } catch (err) {
      groupFailed(ctx, 'core', 'offer_next', err);
    }
  }
  return out;
}

