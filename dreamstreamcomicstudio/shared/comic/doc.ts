// ComicDoc — the single source of truth for a Comic Studio (v4/v5) project.
//
// The conversational studio is built around ONE structured document that the
// server-side Comic Director keeps up to date as the user talks ("sticking the
// idea"). Every image the studio renders is COMPILED from this document — the
// chat transcript is never the source of truth. The client mirrors the doc and
// applies the same DocOps the server emits (shared/comic/ops.ts), so both sides
// stay in lockstep without re-sending the whole document.
//
// Rules for this file (contract §0):
//  - Dependency-free (shared by the Node server and the Vite client).
//  - Every field added later must be OPTIONAL or defaulted in normalizeDoc(), so
//    stored documents keep loading (R1). Every new top-level field is assigned
//    explicitly in normalizeDoc with its OLD-doc default (R3).
//  - pageSpecHash output for existing docs never changes (R2).
//  - Images are referenced by storage path (AssetRef.path), never inlined as base64.
//  - New optional top-level fields are read only through accessors (R9).

import type { LetteringPresetId, LetteringStyle, LetterStylePatch } from './lettering/style.js';
import type { AssessedRating, ContentRating, SafetyCategory, SafetyStatus, SafetyVerdict } from './safety.js';
import type { PublishRequest, PublicationMirror } from './publication.js';
import type { StudioMode } from './capabilities.js';
import { isVoiceChoice, type VoiceChoice } from './voice.js';
import { normalizeNoteQuiet, noteKeyOf, type NoteQuiet } from './noteQuiet.js';
import { BASE_LETTERING_PRESET_IDS, DEFAULT_LETTERING, sanitizeLetteringStyle, sanitizeLetterStylePatch } from './lettering/style.js';
import { normalizeI18n } from './i18n.js';
import { isPublicationMirror } from './publication.js';
import { hashString, stableStringify } from './hash.js';
import { STORY_SHAPE_IDS, type StoryShapeId } from './storyShape.js';
import { pageContextHash } from './continuity.js';
import { drawnLookOf } from './style/drawnLook.js';
import { designFrameStyle } from './composition/designs.js';
import { COMPOSE_LIMITS, CONSISTENCY_LIMITS, DOC_LIMITS, EDITOR_LIMITS, FX_LIMITS, MOTION_LIMITS, PRO_PAGE_LIMITS } from './limits.js';
import { normalizeOutageOption, type OutageOption } from './modelHealth.js';
import { normalizeComicResearch, type ComicResearchResults } from './research.js';
import { normalizeCreditCard, type CreditCard } from './credit.js';
import { normalizeReceipt, type Receipt } from './receiptDoc.js';
import { normalizeIdeasCard, normalizeStructureCard, normalizeVariationsCard, type IdeasCard, type StructureChangeCard, type VariationsCard } from './structure/card.js';
import { normalizeReviewCard, type ReviewCard } from './review/card.js';
// --- history (versions plan §3.3; H0): type-only, so doc.ts stays the dependency root ---
import type { HistoryCard } from './history/types.js';
// --- Pro Edit (master plan §2.3; PE-0): the dependency-free shape modules (no registry, no catalogue, no generator code
//     reaches doc.ts, so every bundle that loads a comic stays as small as before) ---
import { FX_GEN_RE, FX_PARAM_KEY_RE, type FxParamValue, type LayerFx } from './fx/types.js';
import { normalizeAssetLibRef } from './assets/index.js';
import { handmadeAssets, normalizeHandmade } from './handmade/book.js';
import type { HandmadeBook } from './handmade/types.js';
import { normalizeCoverBadge, normalizeCoverSource, normalizeKicker, normalizeRelease, type CoverBadge, type CoverSource, type ReleaseState } from './release/card.js';
import { isMastheadPreset, type MastheadPresetId } from './lettering/masthead.js';
import {
  normalizeMemberOf,
  normalizePreviously,
  normalizeSet,
  type ComicSet,
  type PreviouslyPlate,
  type PublicSeries,
  type NextIssueCard,
  type PublicSeriesPointer,
  type SeriesPointer
} from './release/set.js';
import type { ReleaseLookCard } from './release/look.js';
import type { CollectionCard } from './release/collection.js';
import { normalizeReaderNote, type PublicExtras } from './release/extras.js';
import { normalizePublishedCastAudio, normalizeTableRead, tableReadPaths, type PublishedCastAudio, type TableReadState } from './tableReadState.js';
import type { AssetLibRef } from './assets/types.js';
import {
  CAMERA_MOVE_IDS,
  MOTION_ANCHORS,
  MOTION_CLIP_ID_RE,
  MOTION_ROLES,
  MOTION_TARGET_KINDS,
  MOTION_WORD_RE,
  type CameraMove,
  type EaseId,
  type MotionAt,
  type MotionClip,
  type MotionKey,
  type MotionParamValue,
  type MotionPresetId,
  type MotionTarget,
  type PageMotion
} from './motion/types.js';
export type { AssetLibRef } from './assets/types.js';
export type { FxParamValue, LayerFx } from './fx/types.js';
export type {
  CameraMove,
  CameraMoveId,
  EaseId,
  MotionAnchor,
  MotionAt,
  MotionClip,
  MotionClipPatch,
  MotionKey,
  MotionParamValue,
  MotionPresetId,
  MotionRole,
  MotionTarget,
  MotionTargetKind,
  PageMotion,
  PageMotionPatch
} from './motion/types.js';
export { hashString, stableStringify } from './hash.js';
export { MAX_RENDER_HISTORY, MAX_SPEND_ENTRIES, MAX_CONVERSATION, MAX_ARCHIVE, MAX_TRASH } from './limits.js';

export const COMIC_DOC_VERSION = 1;

/** Page/frame aspect ratios the studio understands (superset; each model supports a subset). */
export type AspectRatio =
  | '1:1' | '2:3' | '3:2' | '3:4' | '4:3' | '4:5' | '5:4'
  | '9:16' | '16:9' | '21:9' | '1:4' | '4:1' | '1:8' | '8:1';

export type Resolution = '512' | '1K' | '2K' | '4K';

export type ComicKind = 'comic' | 'manga' | 'webtoon' | 'strip' | 'storybook';
export type QualityTier = 'draft' | 'standard' | 'pro';
/** overlay = clean art + vector balloons we letter (editable, exact text). in_art = the model letters the page. */
export type LetteringMode = 'overlay' | 'in_art';
/** always = confirm every spend; big = confirm above settings.bigSpendUsd; never = only the budget cap stops it. */
export type ConfirmPolicy = 'always' | 'big' | 'never';
/**
 * The confirm setting a spend is judged by. People on DreamStream's allowance (governed) and young creators cannot turn
 * approvals off (`neverOff`): Settings never offers them "Never ask" and the server refuses the patch; a comic that
 * still stores 'never' (set before that, before its owner moved onto the allowance, or before the account was a young
 * creator's) is read as 'big'.
 */
export const confirmPolicyFor = (settings: { confirm: ConfirmPolicy }, neverOff: boolean): ConfirmPolicy =>
  neverOff && settings.confirm === 'never' ? 'big' : settings.confirm;
export type ColorMode = 'color' | 'bw' | 'limited';

// ── Assets, references, versions ─────────────────────────────────────────────

export type AssetSource = 'upload' | 'generated' | 'derived' | 'library';
export interface AssetVariant { path: string; w: number; h: number }

/** A stored image (Supabase storage path). */
export interface AssetRef {
  path: string;
  w?: number;
  h?: number;
  source: AssetSource;
  /** Image model that produced it (generated only). */
  model?: string;
  at: number;
  /** SERVER-ONLY. WebP downscales made at save time: widths 480 and 1080, only those narrower than the
   *  original, ascending. Keys are `path`, so the GC (`$.**.path`) protects them. Never set by a client. */
  variants?: AssetVariant[];
  /** SERVER-ONLY. Content-safety verdict for THIS image; travels with versions, copies, archive and trash. */
  safety?: SafetyVerdict;
  /** source 'library': platform library id ("style.noir-ink") or a My-library item id. */
  libraryId?: string;
  /** source 'derived': path of the image it was made from (informational; NOT GC-protecting). */
  derivedFrom?: string;
}

export type RefLabel =
  | 'face' | 'front' | 'three_quarter' | 'side' | 'back' | 'full_body' | 'outfit' | 'expression' | 'pose' | 'detail'
  | 'wide' | 'exterior' | 'interior' | 'lighting'
  | 'linework' | 'color' | 'texture' | 'mood' | 'composition'
  | 'other';
export type CastKind = 'person' | 'animal' | 'creature' | 'robot' | 'toy' | 'vehicle' | 'object';
export type RefSubject = CastKind | 'place' | 'artwork' | 'other';
export interface RefQuality { blurry?: true; dark?: true; lowRes?: true; multiSubject?: true }

/** Every CastKind (validation lists). */
export const CAST_KINDS: readonly CastKind[] = ['person', 'animal', 'creature', 'robot', 'toy', 'vehicle', 'object'];

/** A user reference image. Order in the owning array = priority; index 0 = the "main" ref (no separate flag). */
export interface RefAsset extends AssetRef {
  label?: RefLabel;
  /** ≤ 140 chars, user/director ("her festival outfit"); sent to the image model in the legend. */
  note?: string;
  /** SERVER-ONLY ≤ 160 chars (vision piggyback on the upload safety check). */
  caption?: string;
  /** SERVER-ONLY (vision piggyback); drives ranking. */
  subject?: RefSubject;
  /** SERVER-ONLY. sha256(original bytes) first 16 hex (client-computed, server re-checked) — exact-dup hint. */
  hash?: string;
  /** SERVER-ONLY. 64-bit dHash (16 hex) of the stored image — near-dup + denylist. */
  dhash?: string;
  /** SERVER-ONLY. Free sharp heuristics at upload. */
  quality?: RefQuality;
  /** Sanitized original filename, ≤ 80. */
  name?: string;
  /** SERVER-ONLY. Pre-crop image (kept for "Reset crop"; GC-protected via `path`). */
  original?: { path: string; w?: number; h?: number };
  /** SERVER-ONLY. Crop box applied to `original` (normalized). */
  crop?: Box;
  /**
   * SERVER-ONLY. The upload check's verdict (safety/check.ts `photo`): true for a real photograph, false for a drawing
   * or other artwork; absent when the check did not say (older refs). A drawing is never met with "Who is in this photo?".
   */
  photo?: boolean;
  addedBy?: 'user' | 'director' | 'import' | 'library';
  /** Style refs only (style-from-drawings.md): how a sample is sent when the drawings lead. 'sample' (absent) = the
   *  artist's own drawing, copied exactly under Exactly like mine; 'inspiration' = medium, palette and finish only. */
  role?: 'sample' | 'inspiration';
  /** Style refs only: the starred sample, sent first (one per comic). */
  best?: true;
  /** Style refs only: kept in Style, never sent. */
  hidden?: true;
  /** SERVER-ONLY ($0, server/src/comic/style/measure.ts): the sample's measured fingerprint. */
  fp?: StyleFingerprint;
  /** SERVER-ONLY. Where a sample came from (never reaches a publication snapshot). */
  provenance?: RefProvenance;
  /** Server-written: a figure from the drawings used exactly as drawn (adopt_figure). The crop's own record. */
  figure?: RefFigure;
}

/**
 * The record a figure's crop carries (adopt_figure): which of the read's figures it was cut from (its sample is the
 * ref's derivedFrom), so the Look card knows which figure of a drawing became whom, and what Undo puts back.
 */
export interface RefFigure {
  /** The read's box, [x0, y0, x1, y1] per mille of the drawing (StyleFigure.box). */
  box: [number, number, number, number];
  /** What the character was before this adoption (adopt_figure_undo puts it back; absent once used). */
  undo?: FigureUndo;
}

export interface FigureUndo {
  /** The adoption made the character ("Someone new"): Undo takes the character away. */
  isNew?: true;
  /** The sheet's picture before (it waits in the sheet's history); absent: there was none. */
  sheet?: string;
  /** The sheet's state before, when it had no picture. */
  sheetStatus?: RenderStatus;
  /** The character's artSource before (absent: none). */
  artSource?: 'artwork';
  /** The drawings an earlier adoption gave the character, which this one replaced, where they sat. */
  refs?: { ref: RefAsset; index: number }[];
}

/**
 * Where a reference came from (SERVER-ONLY; never in a publication snapshot). STY-1 files the person's own uploads;
 * STY-4 adds a picture adopted from one of their comics ('comic': that comic's id, and its title as it was then when it
 * is another comic; none for this comic's own page or sheet) or from their Image workspace ('image'). `item` is the
 * library item id it was adopted as (shared/comic/style/sourceRules.ts itemIdOf): the same picture adopted again is
 * already there, and the Look card says "From: <title>" only when there is a title.
 */
export type RefProvenance =
  | { kind: 'upload' }
  | { kind: 'comic'; projectId: string; title?: string; item?: string }
  | { kind: 'image'; item?: string }
  /** STY-5: a crop of a published Studio Original (shared/comic/originalStyles.ts; `item` is `original:<key>`). */
  | { kind: 'original'; key: string; title: string; item?: string }
  /** STY-5: a preset look's sample art (`item` is `preset:<id>`). */
  | { kind: 'preset'; presetId: string; item?: string };

/** Who owns a reference list. Defined here (not ops.ts) so doc.ts card types can use it without a cycle. */
export type RefOwner =
  | { kind: 'character'; id: string }
  | { kind: 'place'; id: string }
  | { kind: 'style' }
  | { kind: 'inbox' }
  /** The photos of a handmade book (doc.handmade.photos[].ref). */
  | { kind: 'handmade' }
  /** VIS-3: a page's guides (Page.guides): the person's doodles for a pin. Added only through the refs route. */
  | { kind: 'page'; id: string };

// ── Point and say (VIS-3; docs/features/direct.md § Point and say) ───────────
// Owner-only and never hashed: the publication snapshot copies page fields one by one, so neither ever publishes.

/** One numbered spot the person pointed at on a drawn page, with what should change there. */
export interface PagePin {
  id: string;
  /** Centre on the page's drawing, 0..1. */
  x: number;
  y: number;
  /** Radius as a fraction of the page's longer side (absent: PIN_LIMITS.defaultR). */
  r?: number;
  /** What should change here (≤ PIN_LIMITS.text, one line). */
  text: string;
  /** The panel under the pin when it was dropped. */
  panelId?: string;
  /** The path of this pin's doodle (a GuideRef on the same page). */
  guide?: string;
  /** The words came from the mic (the composer read them back). */
  heard?: true;
  /**
   * The drawing it was placed on (the page's asset path then). An edit of that drawing (a panel fix, a page edit) keeps
   * the pin pointing at it; a fresh drawing, another take or an earlier version leaves it on an earlier drawing, out of
   * the tray until it is moved or kept here (pinOnDrawing). Absent: placed before this was recorded (taken as current).
   */
  on?: string;
  at: number;
}
/** A guide picture on a page (the person's own drawing, uploaded through the content screen): `guide` says what it
 *  shows — an object to draw at a pin ('object', VIS-3) or a pose ('pose', VIS-4). */
export type GuideRef = RefAsset & {
  panelId?: string;
  guide: 'pose' | 'object';
  /** VIS-4: a pose guide's person (the panel direction's poseGuide points back at it). */
  castId?: string;
};
/** The caps of pins and guides (one source for the client, the sanitizer and the refs route). */
export const PIN_LIMITS = {
  perPage: 3,
  text: 140,
  guidesPerPage: 4,
  guidesPerPanel: 2,
  /** Radius bounds (a fraction of the page's longer side) and the default a tap drops. */
  minR: 0.025,
  maxR: 0.3,
  defaultR: 0.06
} as const;

export type VersionOrigin = 'render' | 'edit' | 'derived' | 'adopted' | 'upload' | 'reused' | 'variation';

/** What a render was made from. On RenderState for the current asset; on RenderVersion in history. */
export interface VersionMeta {
  specHash?: string; // pageSpecHash / sheetSpecHash / placeSpecHash / coverSpecHash at render time
  qc?: QcReport;
  costUsd?: number;
  resolution?: Resolution;
  aspect?: AspectRatio; // the aspect REQUESTED from the model
  jobHash?: string; // exact job fingerprint (reuse dedup)
  origin?: VersionOrigin;
  note?: string; // edit instruction / redraw note
  parentPath?: string; // edits: the version it was made from
  continuityPath?: string; // previous-page reference actually attached
  refPaths?: string[]; // user ref paths actually attached ("drawn from older photos" hint)
  // ── Ship 2 (K2a; pro plan §5.2, I3): they describe THIS raster, so a new asset clears them and history keeps them.
  //    Never hashed. ──
  /** Where each drawn panel sits on this raster (page renders; panelization). */
  cuts?: PanelCuts;
  /** Staleness fingerprints of what this raster was drawn from (parts.ts partsOf). */
  parts?: VersionParts;
  /** The consistency anchors attached to the call that drew it (≤ CONSISTENCY_LIMITS.anchorKeys). */
  anchorKeys?: string[];
  /**
   * Handmade Books: the drawing without the notebook paper (an img lane path). The page is this art laid on the child's
   * measured paper (server/src/comic/handmade/paper.ts); edits and panel fixes start from it, so the lines never double.
   * GC-protected with its version.
   */
  paperless?: string;
  /**
   * VIS-2: a directed take (a panel redraw that drew the person's Panel sheet picks): the panels it drew and the
   * vocabulary pick ids it carried. Server-written, never hashed; the Change card and the take's Undo read it.
   */
  change?: VersionChange;
}
/** VersionMeta.change (VIS-2; docs/features/direct.md § The Change card). */
export interface VersionChange {
  /** 'direct': a panel redraw that drew the person's picks; 'pins' (VIS-3): a fix of the spots they pinned. */
  kind: 'direct' | 'pins';
  panelIds?: string[];
  picks?: string[];
  /** VIS-3: how many pinned spots the take fixed. */
  spots?: number;
  /** VIS-3: the person's doodles sent with it, and those left out for want of room (said on the Change card). */
  guidesSent?: number;
  guidesDropped?: number;
  /** The person's doodles that waited because guide pictures are off for the account (COMIC_DRAW_GUIDES): words only. */
  guidesHeld?: number;
  /**
   * VIS-4: the POSE GUIDEs a directed redraw sent, and the people (cast ids) whose pose figure or drawing was left out
   * (no slot, or it could not be drawn): those poses went in words alone (said on the Change card by name).
   */
  posesSent?: number;
  posesDropped?: string[];
  /**
   * The people (cast ids) shown by their own pose drawing only, whose drawing waited because guide pictures are off for
   * the account: the redraw carried nothing of their pose (a drawing has no pose words; the figure's words always go).
   */
  posesHeld?: string[];
  /**
   * What the drawing followed, per checkable pick (owner decision 15): written by the take's own page check (the v2
   * check a directed redraw always runs), absent until it lands or when it could not read the panel.
   */
  followed?: { pick: string; words: string; result: 'yes' | 'close' | 'missed' }[];
}
/** Every VersionMeta key (asset replacement clears exactly these). */
export const VERSION_META_KEYS: readonly (keyof VersionMeta)[] = [
  'specHash', 'qc', 'costUsd', 'resolution', 'aspect', 'jobHash', 'origin', 'note', 'parentPath', 'continuityPath', 'refPaths',
  // --- Ship 2 (K2a) ---
  'cuts', 'parts', 'anchorKeys',
  // --- Handmade Books ---
  'paperless',
  // --- VIS-2 ---
  'change'
];

export type RenderStatus = 'none' | 'queued' | 'rendering' | 'ready' | 'failed' | 'stale';

/** Normalized box on an image (0..1, origin top-left). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface KeepOut { panel: number; box: Box; kind: 'face' | 'hands' | 'action' | 'text' | 'other' }
export interface SpeakerMark { panel: number; characterId?: string; head: { x: number; y: number }; mouth?: { x: number; y: number } }

export interface QcReport {
  /** 0..1 — overall confidence the render matches its spec. */
  score: number;
  issues: string[];
  /** Creator decisions on the issue-list form of this exact image and check. Original observations remain intact. */
  legacyReview?: { path: string; checkedAt: number; notes: { index: number; text: string }[] };
  /** Panel rectangles in reading order (page renders). */
  panelBoxes?: Box[];
  /** Per drawn panel: a measured rectangular frame, another shape, or unknown. Missing on older checks. */
  panelShapes?: ('rect' | 'other' | 'unknown')[];
  /** Text the vision pass read off the image (in_art lettering verification / stray text). */
  textFound?: string[];
  checkedAt: number;
  model?: string;
  /** Regions balloons must not cover (from the per-render vision pass; ≤ 4 per panel). */
  keepOut?: KeepOut[];
  /** Where each speaking character's head/mouth is (tail aiming). */
  heads?: SpeakerMark[];
  // ── Ship 1 panel checks (plan §5.1; vision.ts). All optional and never hashed; a report without them is an
  //    older check and means "not measured", never "fine". publicQc copies only geometry: panelBoxes and the
  //    keepOut/heads boxes the lettering places around (no issue text, score, model or time). ──
  /** Per DRAWN panel in reading order: the script panel number whose moment it shows (0 = none). Stored only
   *  when answered for every drawn panel. A permutation is reported, never applied. */
  beats?: number[];
  /** Drawn panel numbers (1-based, reading order) whose art breaks over their border; [] = none do. */
  crosses?: number[];
  /** The panel rectangles the check measured, in reading order — kept even when their count differs from the
   *  plan (panelBoxes then holds the estimate). */
  drawnBoxes?: Box[];
  /** Speakers with lines in a panel whom the check reads as not drawn there (off-panel voices never). */
  missingSpeakers?: QcMissingSpeaker[];
  /** Where panelBoxes came from: measured by the check, or estimated from the layout blueprint. */
  boxesFrom?: 'vision' | 'estimate';
  // ── Ship 2 (K2a; pro plan §5.2): the check v2 (B3). A report without them is an older check ("not checked yet"). ──
  /** 2 = the check read the reference board (identity, continuity, style). */
  checkV?: 2;
  /** What the check found, with free/paid fix offers (≤ CONSISTENCY_LIMITS.findings). */
  findings?: ConsistencyFinding[];
  /**
   * Handmade Books: the drawing beside the child's own. `fit` is the free style meter on the paper-free art
   * (fingerprint.ts styleMeter); the rest is the page check reading the board as "the artist's own drawing": how sure
   * it is the same hand (0..1), at most 3 concrete drifts, and whether each named figure matches its drawing.
   */
  handmade?: QcHandmade;
  /**
   * Your drawings lead (style-from-drawings.md § Same hand): the page against the person's drawings. `fit` is the free
   * measure of the stored art against the drawings' bands (style/styleFit.ts); the rest is the page check reading the
   * best drawing beside it: how sure it is the same hand (0..1), at most 3 concrete drifts, and whether the page borrowed
   * another artist's look. Older handmade reports are read through style/check.ts qcStyleOf.
   */
  style?: QcStyle;
}

/** What the free style measure can find off on a page (style/styleFit.ts). Flag ids only: words come from driftWords. */
export type StyleFlag = 'too_polished' | 'thin_lines' | 'thick_lines' | 'shading' | 'off_palette' | 'too_detailed' | 'texture_lost' | 'wrong_colour_mode';
export const STYLE_FLAGS: readonly StyleFlag[] = ['too_polished', 'thin_lines', 'thick_lines', 'shading', 'off_palette', 'too_detailed', 'texture_lost', 'wrong_colour_mode'];

/** A page's measured fit to the drawings: 0..1 (under 0.7 with any flag) and what drifted. */
export interface StyleFit {
  score: number;
  flags: StyleFlag[];
}

/** QcReport.style (style/check.ts reads it in words). */
export interface QcStyle {
  fit: StyleFit;
  sameHand?: number;
  drift?: string[];
  borrowed?: boolean;
}

/** QcReport.handmade (shared/comic/handmade/draw.ts reads it in words). */
export interface QcHandmade {
  fit: import('./handmade/types.js').HandmadeFit;
  sameHand?: number;
  drift?: string[];
  cast?: { characterId: string; matches: boolean; note?: string }[];
}

/** A speaker the page check reads as not drawn in a panel (QcReport.missingSpeakers). */
export interface QcMissingSpeaker {
  /** Script panel number (1-based). */
  panel: number;
  castId: string;
}

export interface RenderVersion extends AssetRef, VersionMeta {
  /** Page targets: the balloon layout that belonged to this image (≤ MAX_BALLOON_SNAPSHOT). */
  balloons?: Balloon[];
  /** Starred versions are never evicted from the archive. */
  starred?: boolean;
  /** COVER ONLY: how the comic showed this picture when another took its place (coverPicture.ts). */
  shown?: CoverShown;
}

/**
 * What goes with a cover's picture, exactly as the comic had it: whether its title is painted in or laid over it (absent:
 * the comic never said, which reads as painted in), its reader description, and that the person had kept it on purpose.
 */
export interface CoverShown {
  lettering?: 'in_art' | 'overlay';
  alt?: string;
  kept?: true;
}

/**
 * Sanitized provider facts of a failed render (P2-AMEND, from P1-JOBS / wm-plan). `text` is one line such as
 * 'OpenRouter · 429 · upstream Google · 17:42 UTC' — never a response body, a prompt or a key.
 * Set together with RenderState.error; cleared whenever `error` is cleared (applyOp enforces it).
 */
export interface RenderErrorDetail {
  /** Short machine code: an HTTP status ('429') or a StudioErrorCode. ≤ 40 chars. */
  code: string;
  /** Provider / route label ('OpenRouter', 'Gemini'). ≤ 60 chars. */
  provider?: string;
  /** When it failed (epoch ms). */
  at: number;
  /** One sanitized line for the Details row. ≤ 160 chars. */
  text: string;
}
export const ERROR_DETAIL_LIMITS = { code: 40, provider: 60, text: 160 } as const;

/** One clipped line: control characters and runs of whitespace become one space; trimmed AFTER the clip, so a
 *  second pass is a no-op (idempotent even when the clip lands on a space). */
const oneLine = (s: string, max: number): string =>
  s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

/** A valid RenderErrorDetail (one line per string, clipped to ERROR_DETAIL_LIMITS) or undefined. Idempotent. */
export const normalizeErrorDetail = (value: unknown): RenderErrorDetail | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.code !== 'string' || typeof v.text !== 'string') return undefined;
  if (typeof v.at !== 'number' || !Number.isFinite(v.at)) return undefined;
  const code = oneLine(v.code, ERROR_DETAIL_LIMITS.code);
  const text = oneLine(v.text, ERROR_DETAIL_LIMITS.text);
  if (!code || !text) return undefined;
  const out: RenderErrorDetail = { code, at: v.at, text };
  const provider = typeof v.provider === 'string' ? oneLine(v.provider, ERROR_DETAIL_LIMITS.provider) : '';
  if (provider) out.provider = provider;
  return out;
};

export interface RenderState extends VersionMeta {
  status: RenderStatus;
  asset?: AssetRef;
  /** Previous versions, newest first (cap MAX_RENDER_HISTORY; overflow moves to doc.archive). */
  history: RenderVersion[];
  model?: string;
  error?: string;
  /** Provider facts behind `error` (only while `error` is set). Dropped from public snapshots. */
  errorDetail?: RenderErrorDetail;
  attempts?: number;
  updatedAt?: number;
  /** PUBLIC SNAPSHOT ONLY: art withheld from readers. Never set on a live doc. */
  withheld?: 'safety';
  /** COVER ONLY: the person put this earlier cover back although it does not show what the comic says now
   *  (pictureFreshness.ts keptOnPurpose). It is theirs: never called out of date. A new drawing clears it. */
  kept?: true;
}

/** A version pushed out of a target's history — still restorable and GC-protected. Lean: no qc/balloons. */
export interface ArchivedVersion extends AssetRef {
  targetKey: string; // renderTargetKey(): 'page:pg_x' | 'cover' | 'sheet:c_x' | 'place:pl_x' | 'style_option:so_x'
  label: string; // "Page 3", "Cover", "MAYA sheet", "Deleted page 4"
  archivedAt: number;
  specHash?: string;
  costUsd?: number;
  origin?: VersionOrigin;
  aspect?: AspectRatio;
  starred?: boolean;
  /** Edits: the version it was made from (kept from VersionMeta so fit_render's once-per-original check survives archiving). */
  parentPath?: string;
  /** Handmade Books: its drawing without the paper (kept so a restored version still edits from it). */
  paperless?: string;
  /** COVER ONLY: as RenderVersion.shown. */
  shown?: CoverShown;
}

/** A deleted page, restorable (Undo / Media → Deleted). */
export interface TrashedPage { page: Page; fromN: number; deletedAt: number }

// ── Story ────────────────────────────────────────────────────────────────────

export interface Brief {
  title: string;
  logline?: string;
  premise?: string;
  genre?: string;
  tone?: string;
  audience?: string;
  setting?: string;
  themes?: string[];
  /** Free-form decisions/ideas the user has stated that don't fit a field ("no gore", "ends on a cliffhanger"). */
  notes: string[];
}

export interface Format {
  kind: ComicKind;
  pageCount: number;
  pageAspect: AspectRatio;
  /** 'auto' lets the writer vary density per page (3–6). */
  panelsPerPage: 'auto' | number;
  readingDirection: 'ltr' | 'rtl';
  lettering: LetteringMode;
  colorMode: ColorMode;
  /** BCP-47 language for dialogue (default 'en'). The SOURCE language of every translation. */
  language: string;
  /** Composed pages (docs/features/page-compositions.md): the family the Director lays pages out in. Absent on older
   *  comics (today's row layouts, untouched). Normalized, never hashed. */
  layoutFamily?: LayoutFamilyId;
  /** How much the Director varies the pages: one family (steady), its family plus Classic (varied), any family (bold). */
  layoutVariety?: LayoutVariety;
  /** Story shapes (storyShape.ts): how the page plan is paced. Written by the plan that used it; 'person' = they picked
   *  it, and it stays. Absent on comics planned before shapes. Never part of a drawing's hash. */
  storyShape?: StoryShapeId;
  storyShapeBy?: 'person';
  /** The person set pageCount themselves: a plan lands on exactly that many pages. */
  pageCountBy?: 'person';
}

// ── Composed pages (LAY-1; docs/features/page-compositions.md) ──────────────────────────────────────────────────

/** The page's moment: what the Director lays it out for. */
export const LAYOUT_BEATS = ['open', 'establish', 'talk', 'build', 'action', 'reveal', 'quiet', 'montage', 'turn', 'climax', 'close'] as const;
export type LayoutBeat = (typeof LAYOUT_BEATS)[number];
/** The nine composition families (shared/comic/composition/catalog.ts). */
export const LAYOUT_FAMILY_IDS = ['classic', 'editorial', 'manga', 'cinematic', 'action', 'quiet', 'picturebook', 'webtoon', 'strip'] as const;
export type LayoutFamilyId = (typeof LAYOUT_FAMILY_IDS)[number];
export const LAYOUT_VARIETIES = ['steady', 'varied', 'bold'] as const;
export type LayoutVariety = (typeof LAYOUT_VARIETIES)[number];

/** A composition's free parameters (bounded; COMPOSE_LIMITS): the split between tiers, mirror, the star picture. */
export interface CompositionParams {
  /** 0.3–0.7: where the main split sits (a tier's share of the page). */
  split?: number;
  mirror?: true;
  /** 1-based panel that is the star (the hero slot). */
  hero?: number;
  /** LAY-3 Breathing room: the extra white between pictures (page units, 0–COMPOSE_LIMITS.spaceMax). */
  space?: number;
}

/** LAY-3: the composition id of a page laid out by hand (no catalog entry; its frames are its layout). */
export const CUSTOM_COMPOSITION = 'custom';

/** A composed cell's shape (LAY-2): a convex polygon in its frame's units (x0,y0,x1,y1,…; 3–8 points), or an ellipse. */
export type CellShape = { kind: 'poly'; pts: number[] } | { kind: 'ellipse' };
/** How a cell meets the page: a straight edge (the default), a slanted cut, an open (borderless, fading) edge or a bleed. */
export type CellEdge = 'straight' | 'slant' | 'open' | 'bleed';
export const CELL_EDGES: readonly CellEdge[] = ['straight', 'slant', 'open', 'bleed'];
/** An offset drop shadow under every framed picture of the page (page units; COMPOSE_LIMITS.shadowMax). */
export interface CellShadow {
  dx: number;
  dy: number;
  /** #rrggbb */
  color: string;
}

/**
 * A page's composition: a catalog id, who chose it (the Director or the person) and the beat it serves. Its "why" line
 * is written from the catalog and the beat (composition/why.ts), never stored. Absent on older pages. Not hashed: the
 * page's layout sentence and panel sizes (which are) carry the drawing. LAY-2: a cells composition also stores its
 * shapes, edges and shadow keyed by panel id (page level, so a `page_frames` from an older tab never strips them).
 * Zones are LAY-4's and are not written yet.
 */
export interface PageComposition {
  id: string;
  v: 1;
  by: 'director' | 'person';
  beat?: LayoutBeat;
  params?: CompositionParams;
  shapes?: Record<string, CellShape>;
  edges?: Record<string, CellEdge>;
  shadow?: CellShadow;
  /** Chosen where drawing into cells is off: the page is drawn from its row sentence, so no layout guide is sent or
   *  quoted for it, now or once cells come on (laying the page out again there drops this). */
  plain?: true;
}

// ── LAY-4 page designs: a plate drawn around each page (paper, margins, running head, page number, words under the
// art). Ids and enums only; the catalog is shared/comic/composition/designs.ts. Never part of any spec hash. ──
/** The Studio Originals' captured designs (LAY-5): ids equal the publishable Original keys, never a held book's. */
export type OriginalDesignId = 'orchard' | 'fox' | 'table-nine' | 'harbor' | 'margin' | 'parrots' | 'glass-hills' | 'night-atlas' | 'hat-shop';
export const ORIGINAL_DESIGN_IDS: readonly OriginalDesignId[] = ['orchard', 'fox', 'table-nine', 'harbor', 'margin', 'parrots', 'glass-hills', 'night-atlas', 'hat-shop'];
export type PageDesignId = 'studio' | 'classic' | 'picturebook' | 'editorial' | 'story_under' | 'manga_margin' | 'poster' | OriginalDesignId;
export const PAGE_DESIGN_IDS: readonly PageDesignId[] = ['studio', 'classic', 'picturebook', 'editorial', 'story_under', 'manga_margin', 'poster', ...ORIGINAL_DESIGN_IDS];
export type PaperId = 'white' | 'cream' | 'newsprint' | 'mist' | 'kraft';
export const PAPER_IDS: readonly PaperId[] = ['white', 'cream', 'newsprint', 'mist', 'kraft'];
/** Where the words go: in balloons (today), or into a band under the art (story text, captions, name-tagged lines). */
export type DesignWords = 'balloons' | 'tagged_strips' | 'prose_under' | 'captions_under';
export const DESIGN_WORDS: readonly DesignWords[] = ['balloons', 'tagged_strips', 'prose_under', 'captions_under'];
export type DesignType = 'comic' | 'book' | 'editorial' | 'handwritten';
export const DESIGN_TYPES: readonly DesignType[] = ['comic', 'book', 'editorial', 'handwritten'];
export type DesignFrames = 'clean' | 'brush' | 'rough' | 'none' | 'soft' | 'shadow';
export const DESIGN_FRAMES: readonly DesignFrames[] = ['clean', 'brush', 'rough', 'none', 'soft', 'shadow'];
export type DesignFolio = 'outer' | 'center' | 'none';
export const DESIGN_FOLIOS: readonly DesignFolio[] = ['outer', 'center', 'none'];
export type DesignHead = 'title' | 'title_chapter' | 'none';
export const DESIGN_HEADS: readonly DesignHead[] = ['title', 'title_chapter', 'none'];

/** A comic's page design: a catalog id and the person's tweaks (each absent = the design's own). */
export interface PageDesign {
  id: PageDesignId;
  paper?: PaperId;
  grain?: boolean;
  words?: DesignWords;
  type?: DesignType;
  frames?: DesignFrames;
  folio?: DesignFolio;
  head?: DesignHead;
  /** The balloon lettering look the comic had before a design's Type first changed it: picking Classic puts it back
   *  (a base look id only; never published). */
  letteringBefore?: LetteringPresetId;
}

/** Raw material the user supplied (a pasted script, story, or notes). */
export interface Source {
  script?: string;
  updatedAt?: number;
}

export interface StyleOption {
  id: string;
  name: string;
  /** Prompt-ready description of the look (medium, linework, color, shading, influences). */
  spec: string;
  render: RenderState;
  /** "This page in 4 looks": the page this picture draws. Absent = a small sample that can never become a page. */
  pageId?: string;
  /** What that page's panels and lines were when it was drawn (no look, no character pictures): keptLook.ts pageSigOf. */
  pageSig?: string;
  /** The colour mode it is drawn in: a ready-made look's own, or a page look's as drawn. Absent = the comic's. */
  colorMode?: Format['colorMode'];
}

/** The page plan a newer one replaced: words only, no pictures. One is kept, so it can be brought back for free. */
export interface KeptPlan {
  id: string;
  at: number;
  pageCount: number;
  storyShape?: string;
  planInputHash?: string;
  /** People who came with the plan that took this one's place: they leave again when this one comes back, unless
   *  somebody changed them, drew them or gave them pictures since. */
  castAdded: string[];
  /** People as they were, words only (≤ 24): the ones in `castAdded` as they came, to tell whether anybody changed them;
   *  the others left when this plan was put away and come back with it. */
  cast?: Character[];
  /** ≤ DOC_LIMITS.pages, every render empty. */
  pages: Page[];
}

export interface StyleBible {
  status: 'empty' | 'drafted' | 'locked';
  name?: string;
  spec?: string;
  palette?: string[];
  linework?: string;
  /** Things the art must never do ("no photorealism", "no gore"). */
  avoid?: string[];
  presetId?: string;
  /** true = the person chose this look themselves (no chip asks them to pick one); false = new looks were drawn for them
   *  and they have not chosen yet; absent = nobody said (older comics, a look the Director picked). Never hashed. */
  chosen?: boolean;
  /** User-supplied style reference images. */
  refs: RefAsset[];
  /** The locked style board — the canonical visual anchor for every render. */
  board?: AssetRef;
  options: StyleOption[];
  /** SERVER-ONLY (Handmade Books). The pages sit on the artist's own ruled notebook paper (doc.handmade.paper): the art
   *  is drawn on white and the paper laid under it. Set with the handmade look; a style patch that picks another preset
   *  clears it (ops.ts). */
  paperGround?: 'ruled';
  /** The person's drawings lead (style-from-drawings.md; COMIC_STYLE_SAMPLES): every page, sheet, cover and edit is
   *  drawn from up to 3 of `refs`, never replaced by a preset, a board or the default look. Absent = today. */
  lead?: 'samples';
  /** With `lead`: 'exact' (absent) = Exactly like mine; 'inspired' = Inspired by them (medium, palette, finish only). */
  strength?: 'exact' | 'inspired';
  /** SERVER-ONLY. What the free measure found across the samples (style/measure.ts), and what the paid read learned
   *  (style/readRun.ts; the person's trait edits arrive as style_trait / style_look). */
  profile?: StyleProfile;
  /** The Look card's Lines, Colour and Detail steps (and shading, texture), each an integer -2..2 (0 or absent: as
   *  drawn). Shared with Hands On's controls. Absent = today. */
  tune?: StyleTune;
  /** SERVER-ONLY. Page 1 first (style/check.ts): how the first page of a run drawn from the drawings measured against them,
   *  and what the person chose after a miss. Keyed on the profile it was judged against (a new set judges again). */
  pilot?: StylePilot;
}

/** The page-1 check of a samples-led run: passed, missed (the run paused in Exactly), or kept by the person. */
export interface StylePilot {
  pageId: string;
  verdict: 'pass' | 'miss' | 'kept';
  at: number;
  /** The profile key it was judged against. */
  key?: string;
}

/** A figure the read found in a drawing (a person or a creature), for "Characters in your drawings". */
export interface StyleFigure {
  /** The sample's path (one of style.refs). */
  sample: string;
  /** [x0, y0, x1, y1] per mille of the drawing. */
  box: [number, number, number, number];
  kind: 'person' | 'animal' | 'creature';
}

/** The measured steps the person nudged ("thinner", "brighter", "simpler"): each an integer -2..2. */
export interface StyleTune {
  lines?: number;
  colour?: number;
  shading?: number;
  detail?: number;
  texture?: number;
}

/** What a trait row is about (shared/comic/style/traits.ts holds the words). */
export type TraitAxis = 'lines' | 'colour' | 'fill' | 'shapes' | 'faces' | 'bodies' | 'texture' | 'space' | 'backgrounds' | 'borders' | 'detail';

/** One thing the read learned ("Lines: thick black marker, a bit wobbly"), with the person's correction. */
export interface StyleTrait {
  id: string;
  axis: TraitAxis;
  /** As drawn, in plain words (≤ 60 characters; never a name, an age or a brand). */
  value: string;
  /** 1-3 alternatives the read offered (≤ 40 characters each). */
  alts: string[];
  /** The alternative the person picked (an index into alts); absent: as drawn. */
  choice?: number;
  /** "Say it your way" (≤ 90 characters). */
  custom?: string;
  /** "Not this": struck, and kept off the pages. */
  off?: true;
  /** Where the read saw it: a sample path and a box in thousandths of its width and height. */
  evidence?: { sample: string; box: [number, number, number, number] };
  /** The read's confidence, 0..1. */
  conf: number;
  /** STY-5: a Studio Original's look wrote it ('original'); absent: the person's drawings. */
  from?: 'samples' | 'original';
}

/** STY-5: which source a trait axis follows when the person's drawings and a Studio Original's look both lead. */
export type TraitSource = 'samples' | 'original';

/**
 * STY-5: a Studio Original's look on this comic (SERVER-WRITTEN with the profile, from the kit in
 * shared/comic/originalStyles.ts; style/mix.ts lookProfileOf merges it with the drawings' read). The person's choice,
 * custom words and "Not this" on its traits are kept across re-measures; `mix` is their per-axis source choice.
 */
export interface StyleOriginalLook {
  key: string;
  title: string;
  medium: StyleReadMedium;
  finish: StyleReadFinish;
  colour: 'full' | 'limited' | 'bw';
  summary: string;
  never: string[];
  palette: string[];
  centre: Record<StyleMeasure, number>;
  /** The crops' fingerprints (bands per source when mixed). */
  fps?: StyleFingerprint[];
  traits: StyleTrait[];
  /** Per-axis sources the person chose (absent axes follow style/mix.ts MIX_DEFAULT). */
  mix?: Partial<Record<TraitAxis, TraitSource>>;
  /** "Mix them" answered (the Look card stops offering it). */
  mixedAt?: number;
}

/** A sample's measured hand (shared/comic/style/fingerprint.ts measureStyle; each measure 0..1). */
export interface StyleFingerprint {
  strokeW: number;
  strokeVar: number;
  lineDark: number;
  textureHf: number;
  shadingLf: number;
  edgeDensity: number;
  detail: number;
  chroma: number;
  satMean: number;
  whiteSpace: number;
  screentone: number;
  palette: string[];
}

/** The numeric measures of a StyleFingerprint. */
export type StyleMeasure = Exclude<keyof StyleFingerprint, 'palette'>;
/** Each measure's tolerance band across the samples (fingerprint.ts bandsOf): [low, high]. */
export type FingerprintBands = Record<StyleMeasure, [number, number]>;

/** How far the profile got: measured for free; being read; read (for this set); the read failed (not charged when the
 *  provider failed); stale (read for another set: the drawings changed since). */
export type StyleProfileStatus = 'measured' | 'reading' | 'read' | 'failed' | 'stale';
/** The medium the read names (shared/comic/style/samplesSpec.ts SampleMedium). */
export type StyleReadMedium = 'marker_crayon' | 'ink_pen' | 'pencil' | 'watercolour' | 'paint' | 'digital_flat' | 'digital_painted' | 'screentone' | 'mixed';
export type StyleReadFinish = 'naive' | 'sketchy' | 'clean' | 'painterly';

/** SERVER-ONLY. The samples' profile, measured for free (STY-1); the paid read (STY-2) adds to it. */
export interface StyleProfile {
  v: 1;
  /** The measured set (sorted sample hashes or paths): unchanged, nothing is measured again. */
  key: string;
  /** STY-1's profiles are all 'measured'; read the card's state through traits.ts profileStatus (it also says 'stale'). */
  status: StyleProfileStatus;
  /** While 'reading': when the read's lease runs out (a restart marks an expired read failed; nothing is re-run). */
  leaseUntil?: number;
  // ── The read (style/readRun.ts). Kept over a re-measure: the same set again reads 'read' at no cost. ──
  /** The set the read is of (a profile key): equal to `key` → read; else stale. */
  readKey?: string;
  /** The drawings that set held (hand sample paths): some of them only (one style picked, a drawing left out) is still read. */
  readPaths?: string[];
  readAt?: number;
  /** The reading model's id (shown to nobody; the card says "a reading model"). */
  readModel?: string;
  medium?: StyleReadMedium;
  finish?: StyleReadFinish;
  colour?: 'full' | 'limited' | 'bw';
  /** ≤ 8. */
  traits?: StyleTrait[];
  /** What the drawings never do (≤ 8, short): kept off the pages. */
  never?: string[];
  /** One line (≤ 80 characters). */
  summary?: string;
  /** Two styles or more in the set: sample paths per style (the card asks which should lead). */
  groups?: string[][];
  /** Looks like published third-party art: inspired only (owner decision 10). */
  published?: true;
  /** Samples the read saw as a photo or writing, not a drawing (the card offers to leave them out). */
  notDrawings?: string[];
  /** The figures the read found (≤ 6): the Look card offers each as a character "used exactly as drawn". */
  figures?: StyleFigure[];
  /** The Look's name as the person edited it (≤ 40). */
  name?: string;
  /** "Looks right" (or "Mix them"). */
  confirmedAt?: number;
  at: number;
  /** The sample paths measured, in set order. */
  samples: string[];
  bands: FingerprintBands;
  /** The samples' mean measures (what the words are written from). */
  centre: Record<StyleMeasure, number>;
  /** ≤ 8 measured colours. */
  palette: string[];
  /** STY-5: a Studio Original's look adopted on this comic (kept apart from the read; style/mix.ts merges them). */
  original?: StyleOriginalLook;
}

export interface CharacterLook {
  /** One dense visual sentence an artist could draw from. */
  summary: string;
  age?: string;
  gender?: string;
  build?: string;
  face?: string;
  hair?: string;
  eyes?: string;
  skin?: string;
  outfit?: string;
  palette?: string;
  props?: string;
  /** Distinguishing marks that must never drift (scar over left eye, red scarf). */
  marks?: string;
  /** Non-humans: what they are ("mallard duckling", "LEGO-style minifigure"). ≤ 120. */
  species?: string;
  /** Non-humans: coat/feather/paint markings that must never drift. ≤ 120. */
  markings?: string;
}

export type CastTier = 'lead' | 'support' | 'extra';

export interface Character {
  id: string;
  name: string;
  role?: string;
  /** lead/support get a model sheet; extras are text-locked only. */
  tier: CastTier;
  look: CharacterLook;
  personality?: string;
  /** How they talk — feeds dialogue writing. */
  voice?: string;
  /** User-supplied reference images (photos, drawings). */
  refs: RefAsset[];
  /** Model sheet (turnaround + expressions) — the identity anchor in every page render. */
  sheet: RenderState;
  /** Absent = 'person'. Non-humans are first-class cast (data-insights). */
  kind?: CastKind;
  /** 2–12 = a group drawn as one identity class ("three ducklings"). Absent/1 = single. */
  count?: number;
  /** Pages: 'auto' (default) = sheet + main photo for photo-based leads when spare character slots exist. */
  likeness?: 'auto' | 'sheet_only' | 'sheet_and_photo';
  /** SERVER-ONLY (Handmade Books). The sheet is the artist's own drawing of this character, adopted as it is (never
   *  generated), so no sheet is ever drawn or quoted for them. */
  artSource?: 'artwork';
}

export interface Place {
  id: string;
  name: string;
  look: string;
  refs: RefAsset[];
  sheet: RenderState;
}

export type ShotType =
  | 'establishing' | 'wide' | 'full' | 'medium' | 'close_up'
  | 'extreme_close_up' | 'over_shoulder' | 'insert' | 'pov';

export type PanelSize = 'small' | 'medium' | 'large' | 'wide' | 'tall' | 'splash';

export type LineKind = 'speech' | 'thought' | 'caption' | 'sfx' | 'whisper' | 'shout';

export interface Line {
  id: string;
  kind: LineKind;
  /** Character id for speech/thought/whisper/shout; omitted for captions/sfx. */
  speakerId?: string;
  text: string;
  /** Overlay lettering overrides for this line (Pro inspector / restyle_balloons). Never hashed. */
  style?: LetterStylePatch;
  /** Rendering language when it differs from format.language (set by localizeDoc on fallback lines,
   *  or by the author for a deliberately foreign line). Never hashed. */
  lang?: string;
  /** Never translate this line (spell, made-up word, song). Never hashed. */
  noTranslate?: boolean;
  /** Handmade Books: the words of the child's book this line letters, as a token range [from, to) of the source book
   *  (shared/comic/handmade/source.ts): fixing a word in Check re-fills it, and the storyboard's badge counts every
   *  word against it. Never hashed (overlay lettering is never drawn). */
  src?: LineSrc;
  /** A named lettering style this line uses (agent-editor plan §3 C7; LINKED: editing the style restyles every line
   *  using it): a key of `letterStyle.named`. Optional; never part of a spec hash (pageSpecHash, planInputHash: a style
   *  reference changes no drawn art). The publication fingerprint does count it once set (a restyle is a change since
   *  publishing), appended only when present so old comics keep their fingerprint. */
  styleId?: string;
}

/** Where a lettered line's words come from in a handmade book's source (global token range). */
export interface LineSrc {
  segmentId: string;
  from: number;
  to: number;
}

/** A well-formed LineSrc, or undefined. */
export const lineSrcOf = (v: unknown): LineSrc | undefined => {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1_000_000;
  if (typeof o.segmentId !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(o.segmentId) || !ok(o.from) || !ok(o.to) || o.to <= o.from) return undefined;
  return { segmentId: o.segmentId, from: o.from, to: o.to };
};

export interface Panel {
  id: string;
  /** 1-based reading order within the page. */
  n: number;
  size: PanelSize;
  shot: ShotType;
  angle?: string;
  /** What is visibly happening in the frame — drawn, not narrated. */
  action: string;
  /** Characters visible in the panel (ids). Anyone not listed must not appear. */
  castIds: string[];
  placeId?: string;
  mood?: string;
  lines: Line[];
  // ── Ship 2 (K2a; pro plan §5.2). Never hashed. ──
  /** The panel as an object on the page (panels mode). Moves only through `page_frames`, so its lettering follows. */
  frame?: PanelFrame;
  /** Per-panel art direction (lens, light, staging…). */
  direction?: PanelDirection;
  /**
   * VIS-1 (docs/features/direct.md): what the person chose for this panel in the Panel sheet (the camera, the light,
   * who is in it and how they act). The Director and the writer keep these fields unless a turn names the panel
   * (server/src/comic/direct/userSet.ts). Never hashed, not in parts, never published.
   */
  userSet?: PanelUserSet;
}

/** The parts of a panel the person set by hand (VIS-1). Only `true` is stored; an empty set is no set. */
export interface PanelUserSet {
  camera?: true;
  mood?: true;
  people?: true;
}

export const PANEL_USER_SET_KEYS = ['camera', 'mood', 'people'] as const;

/** A well-formed PanelUserSet (only its three keys, only `true`), or undefined when nothing is set. */
export const panelUserSetOf = (raw: unknown): PanelUserSet | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const out: PanelUserSet = {};
  for (const k of PANEL_USER_SET_KEYS) if (o[k] === true) out[k] = true;
  return Object.keys(out).length ? out : undefined;
};

/** A lettered balloon placed on a page (overlay lettering). Coordinates are page-normalized 0..1. */
export interface Balloon {
  lineId: string;
  x: number;
  y: number;
  /** Width as a fraction of page width. */
  w: number;
  tailX?: number;
  tailY?: number;
  /** User moved it — never auto-relayout over it. */
  pinned?: boolean;
  /** Stacking order (higher draws later). Absent = reading order. Integer −100..100. */
  z?: number;
  /** Never moved by auto-layout or dragged; implies pinned. */
  locked?: boolean;
  /** Linked balloon: draw a connector neck to the balloon of this lineId (same panel, no cycles).
   *  Direction (P2-AMEND): `linkTo` points to the PREVIOUS line in reading order — a chain l1←l2←l3
   *  is drawn as one group; unlinking a balloon clears the links at both of its ends. */
  linkTo?: string;
  // ── Ship 2 (K2a; pro plan §5.2). Shared across languages. ──
  /** Rotation in degrees (body and text together; the tail tip stays put), ±EDITOR_LIMITS.balloonRot. */
  rot?: number;
  /** Minimum height (page fraction, ≤ EDITOR_LIMITS.minHMax): the height handle. */
  minH?: number;
}

export interface Page {
  /** Written for readers and reviewed at publication. The private planning summary stays separate. */
  readerAlt?: string;
  id: string;
  /** 1-based page number. */
  n: number;
  summary: string;
  /** Blueprint of the panel arrangement ("Row 1: one wide panel. Row 2: two equal panels."). */
  layout: string;
  /** What makes the reader turn the page (last panel's hook). */
  turnHook?: string;
  panels: Panel[];
  render: RenderState;
  balloons: Balloon[];
  /** Starts a chapter here (reader scrubber marks, End-card TOC). ≤ 60 chars. Not hashed. */
  chapterTitle?: string;
  /**
   * PUB-4: the creator's note for readers under this page ("Behind the pages", ≤ 280, one paragraph). Published only while
   * the Extras notes are on (release/extras.ts); readers switch it on themselves. Not hashed.
   */
  readerNote?: string;
  // ── Ship 2 (K2a; pro plan §5.2). Optional and never hashed: a page without them renders exactly as before. ──
  /** 'panels' = the page is shown as its panel frames (read through artModeOf, which falls back to 'page'). */
  artMode?: 'panels';
  /** Gutters, margins and borders of the frames; a missing field is its DEFAULT_FRAME_STYLE value (read: frameStyleOf). */
  frameStyle?: Partial<FrameStyle>;
  /** Overlays: stickers, images and shapes (≤ EDITOR_LIMITS.layersPerPage). */
  layers?: PageLayer[];
  /** What changes from this page on (outfits, props, where people are). */
  continuity?: PageContinuity;
  // ── Pro Edit (master plan §2.3; PE-0). Optional and never hashed: animating never marks the art out of date. ──
  /** The page's animation: clips (≤ MOTION_LIMITS.clipsPerPage), a camera move per panel, a hold. Only the `motion` and
   *  `page_motion` ops change it (the generic `page` op strips it). A clip whose target is gone is inert. */
  motion?: PageMotion;
  /** Composed pages (LAY-1): the composition the page is laid out in (layout and sizes agree with it). */
  composition?: PageComposition;
  // ── Point and say (VIS-3). Owner-only, never hashed, never published or exported. ──
  /** Spots the person pinned with what to change (≤ PIN_LIMITS.perPage). */
  pins?: PagePin[];
  /** The person's doodles for those pins (≤ PIN_LIMITS.guidesPerPage, ≤ guidesPerPanel a panel). */
  guides?: GuideRef[];
}

// ── Ship 2 (K2a; pro plan §5.2): panels as objects, consistency, staleness parts ─────────────────────────────
//
// Every field is optional and NEVER hashed (I1): pageSpecHash, sheetSpecHash, placeSpecHash and coverSpecHash read
// explicit tuples that none of these enter. normalizeDoc drops malformed values, clamps ranges and is idempotent; a
// doc without them normalizes deep-equal to what it did before.

/** How a page shows its art: as drawn ('page'), or cut into editable panel frames ('panels'). */
export type ArtMode = 'page' | 'panels';

/** Frame look for a panels-mode page. Page fractions (gutter, margin, border, radius) and '#RRGGBB' colours. */
export interface FrameStyle {
  gutter: number;
  margin: number;
  border: number;
  color: string;
  bg: string;
  radius: number;
}
export const DEFAULT_FRAME_STYLE: FrameStyle = { gutter: 0.02, margin: 0.02, border: 0.004, color: '#111111', bg: '#ffffff', radius: 0 };

/** Zoom 1..EDITOR_LIMITS.fitZoomMax and pan −1..1 of the picture inside its frame. */
export interface PanelFrameFit {
  s: number;
  x: number;
  y: number;
}
/** Another picture in this frame: an earlier take or an image (box = its crop, normalized on that image). */
export interface PanelFrameSource {
  path: string;
  box?: Box;
}
export interface PanelFrameBorder {
  none?: true;
  w?: number;
  color?: string;
  // ── Pro Edit (master plan §2.3; PE-0): a procedural border look and its seed. Absent = 'clean' (today's line). ──
  style?: PanelBorderStyle;
  /** int32 seed of the rough / brush / wavy / jagged look. */
  seed?: number;
}
/** How a panel's border is drawn (procedural; 'clean' is today's straight line). */
export type PanelBorderStyle = 'clean' | 'rough' | 'brush' | 'double' | 'dashed' | 'wavy' | 'jagged' | 'film' | 'bleed';
export const PANEL_BORDER_STYLES: readonly PanelBorderStyle[] = ['clean', 'rough', 'brush', 'double', 'dashed', 'wavy', 'jagged', 'film', 'bleed'];
export interface PanelFrame {
  /** Page-normalized at the BOOK aspect (format.pageAspect); shortest side EDITOR_LIMITS.frameMin. */
  box: Box;
  /** Absent = the picture covers the frame, centred. */
  fit?: PanelFrameFit;
  /** Absent = this panel's cut of the page's current drawing. */
  src?: PanelFrameSource;
  border?: PanelFrameBorder;
  z?: number;
  locked?: true;
}

/** One drawn panel found on a raster (image-normalized box). */
export interface PanelCut {
  /** The script panel it shows (set by matching or by the user). */
  panelId?: string;
  /** Drawn panel number on the raster, 1-based reading order. */
  drawn: number;
  box: Box;
  /** 0..1 detection confidence. */
  conf: number;
  /** The script panel number whose moment it shows (QC beats). */
  shows?: number;
  /** The art breaks over this panel's border. */
  crosses?: true;
}
export type PanelCutsStatus = 'ok' | 'unsure' | 'mismatch';
/** 'guide' (LAY-2): measured against the cells a composed page was drawn into (server panelize/cells.ts measureCells). */
export type PanelCutsBy = 'detect' | 'vision' | 'both' | 'user' | 'estimate' | 'guide';
export interface PanelCuts {
  status: PanelCutsStatus;
  by: PanelCutsBy;
  at: number;
  /** ≤ EDITOR_LIMITS.maxCuts. */
  cuts: PanelCut[];
  /** By 'guide': 'loose' (composed with slack: a panel is cropped tight) or 'off' (the page didn't follow its layout and
   *  is shown as drawn); absent = followed. */
  note?: string;
}

export type LayerShapeType = 'rect' | 'ellipse' | 'line';
export interface PageLayerShape {
  type: LayerShapeType;
  fill?: string;
  stroke?: string;
  strokeW?: number;
  radius?: number;
}
/** The overlay kinds this build draws (Pro Edit adds 'effect'; master plan §2.3). */
export type PageLayerKind = 'image' | 'shape' | 'effect';
export const PAGE_LAYER_KINDS: readonly PageLayerKind[] = ['image', 'shape', 'effect'];
/**
 * A kind written by a newer build (rollback passthrough, master plan §2.3 graft 1). Such a layer is kept exactly as
 * written by normalizeDoc (valid id and box, ≤ FX_LIMITS.opaqueLayerBytes) but is never drawn, never in the editor's
 * scene, never published and never client-writable: read layers through knownLayersOf, test with isKnownLayerKind.
 */
export type OpaqueLayerKind = string & { readonly __opaqueLayerKind?: never };
/** How an overlay mixes with what is under it (SVG mix-blend-mode; canvas globalCompositeOperation). */
export type LayerBlend = 'multiply' | 'screen' | 'overlay';
export const LAYER_BLENDS: readonly LayerBlend[] = ['multiply', 'screen', 'overlay'];
/**
 * An overlay's picture: a storage path (an upload or our own art) or, for a sticker, a bundled library asset (exactly one
 * of the two). `crop` is normalized on the picture.
 */
export interface PageLayerSource {
  path?: string;
  lib?: AssetLibRef;
  crop?: Box;
}
/** An overlay on a page: an image (sticker, prop, photo), a shape or a procedural effect. Page-normalized at the book aspect. */
export interface PageLayer {
  /** 'ly_…' (unique on its page). */
  id: string;
  kind: PageLayerKind | OpaqueLayerKind;
  name?: string;
  box: Box;
  /** Degrees, ±EDITOR_LIMITS.layerRot. */
  rot?: number;
  z?: number;
  /** Keep inside this panel (its frame); the overlay follows the frame. */
  clip?: string;
  opacity?: number;
  flip?: 'h' | 'v';
  locked?: true;
  /** false = guide only: shown in the editor, never printed, exported or published. */
  print?: false;
  /** kind 'image': its picture (a path, or a library sticker). */
  src?: PageLayerSource;
  /** kind 'shape'. */
  shape?: PageLayerShape;
  // ── Pro Edit (master plan §2.3; PE-0). Not client-writable until PE-SERVER's sanitizer accepts them. ──
  /** kind 'effect': the generator, its version, seed and parameters (≤ FX_LIMITS.fxBytes). */
  fx?: LayerFx;
  /** Any kind: how it mixes with what is under it. Absent = normal. */
  blend?: LayerBlend;
}

/** A scene: where and when a run of pages happens (doc.scenes). */
export interface Scene {
  id: string;
  name: string;
  placeId?: string;
  time?: string;
  weather?: string;
  light?: string;
  palette?: string;
}
/** What changes for one character from a page on (null = back to their default). */
export interface CastStateChange {
  outfit?: string | null;
  holding?: string[] | null;
  marks?: string[] | null;
  where?: string | null;
}
export interface PageContinuity {
  sceneId?: string;
  /** castId → the change (null = clears every change carried for them). ≤ CONSISTENCY_LIMITS.castChanges. */
  cast?: Record<string, CastStateChange | null>;
  /** prop name → its state (null = gone). ≤ CONSISTENCY_LIMITS.propChanges. */
  props?: Record<string, string | null>;
  /** ≤ CONSISTENCY_LIMITS.notes. */
  notes?: string[];
  by?: 'writer' | 'user' | 'fix';
}

/** Editors may compare this version before replacing part of a page's continuity ledger. */
export const continuityEditVersion = (page: Pick<Page, 'continuity'>): string => hashString(stableStringify(page.continuity ?? null));

export type DirectionLens = 'wide' | 'normal' | 'long' | 'macro';
export interface PanelCastDirection {
  expression?: string;
  pose?: string;
  gaze?: string;
  holding?: string[];
  pos?: 'left' | 'center' | 'right';
  depth?: 'fg' | 'mid' | 'bg';
  /** VIS-4: how this person stands, shown rather than said (the pose figure, or the person's own pose drawing). */
  poseGuide?: PoseGuide;
}

/** Which way a posed figure turns, as the reader sees it. */
export type PoseFacing = 'front' | 'left' | 'right' | 'back';
export const POSE_FACINGS: readonly PoseFacing[] = ['front', 'left', 'right', 'back'];
/** The pose figure's joints (13), each an (x, y) pair. */
export const POSE_JOINT_COUNT = 13;

/**
 * A pose shown rather than said (VIS-4; docs/features/direct.md § Show it with a drawing). Either the pose figure —
 * `j`, 13 joints as (x, y) ints 0..1000 in the figure's square (centred in the panel, side = the panel's shorter side;
 * shared/comic/direct/pose/skeleton.ts) and `facing` — or the person's own pose drawing or figurine picture: `guide`,
 * the path of a GuideRef ('pose') on the same page. One source per person per panel: a drawing replaces the figure.
 * Inside `direction`, so it counts in parts 'd' (shared/comic/parts.ts reads it as the person's stance).
 */
export interface PoseGuide {
  v: 1;
  j?: number[];
  facing?: PoseFacing;
  guide?: string;
}

/** A well-formed PoseGuide (the drawing wins over the figure), or undefined. Pure. */
export const normalizePoseGuide = (raw: unknown): PoseGuide | undefined => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  if (typeof v.guide === 'string' && v.guide && v.guide.length <= 512) return { v: 1, guide: v.guide };
  const j = v.j;
  if (!Array.isArray(j) || j.length !== POSE_JOINT_COUNT * 2 || !j.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 1000)) return undefined;
  const facing = typeof v.facing === 'string' && (POSE_FACINGS as readonly string[]).includes(v.facing) ? (v.facing as PoseFacing) : 'front';
  return { v: 1, j: [...(j as number[])], facing };
};
export interface PanelDirection {
  lens?: DirectionLens;
  composition?: string;
  light?: string;
  palette?: string;
  focus?: string;
  /** ≤ CONSISTENCY_LIMITS.directionBackground details. */
  background?: string[];
  cast?: Record<string, PanelCastDirection>;
  /** Cast heard but not drawn in this panel. */
  offPanel?: string[];
  by?: 'writer' | 'user' | 'derived';
}

export type ConsistencyFindingKind = 'identity' | 'beat' | 'missing' | 'extra' | 'continuity' | 'style';
export type FixOffer =
  | { kind: 'rebind'; order: number[] }
  | { kind: 'off_panel' }
  | { kind: 'drop_cast' }
  | { kind: 'accept_state'; patch: PageContinuity }
  | { kind: 'panel_fix'; panelN: number; instruction: string }
  | { kind: 'redraw' };
export interface ConsistencyFinding {
  id: string;
  kind: ConsistencyFindingKind;
  /** Script panel number (1-based; 0 = the whole page). */
  panel: number;
  characterId?: string;
  severity: 'minor' | 'major';
  note: string;
  fix?: FixOffer;
  /** "Looks fine" for this version. */
  dismissed?: true;
}

/** Six-hex fingerprints of one panel's parts: cast, action, place, shot, mood, direction. */
export interface PanelParts {
  c: string;
  a: string;
  p: string;
  s: string;
  m: string;
  d?: string;
  /** VIS-4: how each posed person stands (castId → fingerprint of their pose words and pose guide); only for a panel
   *  with a pose figure or drawing, whose `d` then leaves those out (parts.ts). */
  o?: Record<string, string>;
}
/** What a page version was drawn from, part by part (one record per page version; parts.ts partsOf). */
export interface VersionParts {
  /** Prompt context on newly rendered pages; absent on legacy versions. */
  context?: string;
  panels?: Record<string, PanelParts>;
  cont?: string;
  places?: Record<string, string>;
  props?: Record<string, string>;
  /**
   * VIS-1: everything the page's spec hash reads beyond its panels' own parts (panel order, layout, in-art lines, style,
   * format and the drawn look: pageFrameOf), so a one-panel redraw makes the page current only when none of it moved.
   * Absent on versions drawn before it was recorded (they keep their hash through a panel redraw).
   */
  page?: string;
  /** VIS-1: per cast member on the page, the sheet the page was drawn with (a sheet drawn again is a page change). */
  sheets?: Record<string, string>;
}

/** Book-wide consistency settings (doc.consistency). */
export interface ConsistencySettings {
  /** Reference images per page call (default CONSISTENCY_LIMITS.maxRefsDefault; the lock's model caps it). */
  maxRefs?: number;
  /** The page whose drawing is the style key for the others. */
  styleKeyPageId?: string;
  /** Anchor keys the user unticked (≤ PRO_PAGE_LIMITS.skipItems). */
  skip?: string[];
}

export interface CoverTitleStyle {
  title?: LetterStylePatch;
  tagline?: LetterStylePatch;
  /** Title block, page-normalized. Default { x: 0.06, y: 0.04, w: 0.88, h: 0.2 }. */
  box?: Box;
  /** Tagline top (0..1). Default: just under the title block. */
  taglineY?: number;
  /** PUB-1: the masthead look (lettering/masthead.ts). Absent = Classic, the title every cover had before. */
  preset?: MastheadPresetId;
}
export const DEFAULT_COVER_TITLE_BOX: Box = { x: 0.06, y: 0.04, w: 0.88, h: 0.2 };

export interface Cover {
  /** Author-supplied public visual description of the cover illustration. */
  readerAlt?: string;
  title?: string;
  tagline?: string;
  direction?: string;
  render: RenderState;
  /** 'in_art' (ABSENT = in_art) = title painted by the image model — the default for new AND old covers
   *  (decisions-final #2). 'overlay' = textless art + software title (free edits, per-language titles).
   *  Once a painted cover exists, overlay is reached only via the one-time quoted `render_cover {textless:true}`;
   *  before the first cover render the author may pick it for free (a `cover` patch). */
  lettering?: LetteringMode;
  titleStyle?: CoverTitleStyle;
  // ── PUB-1 (release/card.ts): software extras, drawn over any cover (CoverTitleLayer); never in a spec hash ──
  /** The small line above the title (≤ 40). */
  kicker?: string;
  /** "No. 2", "Vol. 1" on a disc in a corner (≤ 12). */
  badge?: CoverBadge;
  /** Where a cover cut from the book came from ("From a picture in the book"). Private: never in a snapshot. */
  source?: CoverSource;
  /** Who made it and when, one line as the person wants it printed ("Maya · March 2027", ≤ 60). Drawn in type like the
   *  kicker, over any cover; never in a drawing prompt or a spec hash. Not in a shared copy of a child's comic. */
  byline?: string;
}

/** The parts of a book that can look after themselves (BookSettings.auto). */
export const BOOK_AUTO_PARTS = ['titlePage', 'endPage', 'backCover'] as const;
export type BookAutoPart = (typeof BOOK_AUTO_PARTS)[number];
/** From this many pages a new comic gets The End with credits and a back cover by itself. */
export const BOOK_PARTS_MIN_PAGES = 4;

/** Deterministic book furniture — laid out by software, never billed. */
export interface BookSettings {
  titlePage: boolean;
  /** "The End" + credits page. */
  endPage: boolean;
  backCover: 'none' | 'auto';
  /** Back-cover blurb (default: brief.logline). ≤ 600. */
  blurb?: string;
  /** Author-written credit lines (≤ 8 × 120). Software never inserts the owner's name unless
   *  the publication's showCreator is on (then only the public username). */
  credits?: string[];
  /** Spreads: page 1 is a right-hand page. */
  firstPageRight: boolean;
  /** Exports letterbox every sheet to format.pageAspect. */
  uniformTrim: boolean;
  /**
   * fn-premiere: the "Meet the cast" page after the title page (up to six cast members, each a crop of their ready
   * sheet with a role word; drawn by software, never billed). Stored only when on; absent = off.
   */
  castPage?: boolean;
  /**
   * fn-premiere: when "Your comic is ready" first played for this comic (epoch ms). Set once, on any device, so the
   * premiere plays once per comic; Replay in the Read tab never writes it. Absent on every older comic.
   */
  premieredAt?: number;
  /**
   * PUB-2: the "Previously…" plate after the title page of a series issue: on, with its text (≤ 300; issue N-1's blurb
   * or logline when the issue was started). Stored only when set; absent on every other comic.
   */
  previously?: PreviouslyPlate;
  /**
   * The parts still on automatic. Present, even empty, marks a comic made since books start with all their parts: its
   * title page and back cover show in the readers too. Written once, when a comic is made; a part the person switches
   * leaves the list and is theirs. bookOf() works the listed parts out from the comic each time it is read, so a new
   * page count or kind needs no write. Absent on every older comic, which then stays exactly as it was.
   */
  auto?: BookAutoPart[];
  /** Page numbers: true = on, false = off everywhere, absent = the page design decides (as before). */
  pageNumbers?: boolean;
  /** The maker's name as the person gave it (≤ 60). Never filled from the account. */
  author?: string;
  /** What the last page says. Absent = "The End". */
  closing?: 'to_be_continued';
  /** The person said this comic has no cover. Absent = a cover is wanted. */
  cover?: 'none';
}
export const DEFAULT_BOOK: BookSettings = { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true };

/**
 * How a reader turns the page: 'flip' (the new page swings in from the spine; the default), 'paper' (the drag-to-fold
 * paper turn), 'slide' or 'fade'. Order is the order every picker lists them in.
 */
export const PAGE_TURN_STYLES = ['flip', 'paper', 'slide', 'fade'] as const;
export type PageTurnStyle = (typeof PAGE_TURN_STYLES)[number];
/** How the published comic presents (creator's choice; viewers override locally). Guided View is never default. */
export interface ReaderSettings {
  turn: PageTurnStyle;
  /**
   * The creator picked `turn` themselves (the board's Page turn picker or the director). Without it, `turn: 'paper'` is
   * how every comic stores "no choice" (DEFAULT_READER, and what every comic saved before the flip came back holds), and
   * it reads as the flip (creatorTurnOf). Only ever `true` when present.
   */
  turnChosen?: true;
  /** Guided View shows the whole page before zooming into panels. */
  guidedOverview: boolean;
  paperTexture: boolean;
  ambient: boolean;
  credits?: string; // End-card line, ≤ 140
  dedication?: string; // inside-cover line, ≤ 140
  /** Pro Edit (master plan §2.5; PE-0): whether readers play the creator's motion. Absent = the reader's default
   *  (COMIC_READER_MOTION); the viewer's own toggle, Calm motion and prefers-reduced-motion always win. */
  motion?: 'on' | 'off';
  /**
   * Read to me (fn-readaloud): the reader opens with the Read to me bar ready (Play waits for a tap; nothing speaks by
   * itself). Absent = the book's kind decides (storybooks on, everything else off: readAloudOf). Every reader can always
   * choose Read to me from its controls whatever this says.
   */
  readAloud?: boolean;
  /**
   * "Readers hear the cast" (TR-1 item 7): Read to me in shared links and the public reader plays the cast's Table read
   * recording of the edition being read instead of the reader's device voice. Off unless true (owner-only, off by
   * default); copied into the publication only when it is published (only published comics, at the rating the publish
   * gate verified, ever serve audio).
   */
  castAudio?: true;
}
/**
 * A comic's reader settings before the creator changes any. `turn: 'paper'` without `turnChosen` is "no choice", which
 * reads as the flip (creatorTurnOf): stored docs and their hashes stay byte-for-byte what they were, and every one of
 * them flips.
 */
export const DEFAULT_READER: ReaderSettings = { turn: 'paper', guidedOverview: true, paperTexture: true, ambient: true };
/** The page-turn style of a comic whose creator never chose one. */
export const DEFAULT_TURN: PageTurnStyle = 'flip';

const TURN_STYLE_SET: ReadonlySet<string> = new Set(PAGE_TURN_STYLES);
/** A stored or sent page-turn style, or undefined when it is not one of the four. */
export const pageTurnStyleOf = (v: unknown): PageTurnStyle | undefined => (typeof v === 'string' && TURN_STYLE_SET.has(v) ? (v as PageTurnStyle) : undefined);

/**
 * The page-turn style the creator chose. A comic with no reader settings, or one that stored the old default 'paper'
 * without `turnChosen`, flips; 'slide' and 'fade' (only ever stored by a choice), 'flip' and a chosen 'paper' keep theirs.
 */
export const creatorTurnOf = (reader?: Partial<ReaderSettings> | null): PageTurnStyle => {
  const turn = pageTurnStyleOf(reader?.turn);
  if (!turn || (turn === 'paper' && reader?.turnChosen !== true)) return DEFAULT_TURN;
  return turn;
};

// ── Translations, safety ─────────────────────────────────────────────────────

/** 'stale', 'missing', 'stale_edited' are DERIVED (i18n.ts translationStatus), never stored. */
export type TranslationStatus = 'machine' | 'reviewed' | 'edited';
export interface TextTranslation {
  text: string;
  /** machine = unreviewed model output; reviewed = passed the automated linguist review; edited = author wrote it. */
  status: TranslationStatus;
  /** lineSourceHash()/textSourceHash() of the source when translated. Mismatch ⇒ stale. */
  sourceHash: string;
  /** Linguist gloss of THIS translation, written in the SOURCE language. */
  gloss?: string;
  /** Open linguist finding; cleared by edit / accept / re-translate. */
  issue?: { severity: 'minor' | 'major'; note: string; suggestion?: string };
  model?: string;
  at: number;
}
export interface BalloonGeometryOverride {
  x?: number; y?: number; w?: number; tailX?: number; tailY?: number;
  /** Multiplier on the kind's font size for this language (pinned auto-fit), 0.7–1.3. */
  fontScale?: number;
  pinned?: boolean;
}
export type TranslationRegister = 'everyday' | 'formal' | 'code_mixed';
export type EditionTextField = 'cover.title' | 'cover.tagline' | 'brief.title' | 'brief.logline';
/**
 * Why the last attempt at a line (or title) did not produce a translation (STU-T0). SERVER-WRITTEN, never published
 * (publicI18n builds new objects without it). It counts only while `sourceHash` equals the line's current source hash,
 * and not under the author's own current words; a server write of that line's translation removes it (the author's
 * edit does not, so undoing the edit keeps it). No model name, no text.
 *   unsafe   the content check refused every wording the translator gave
 *   timeout  the translator call ran out of time
 *   provider the provider failed (or, on a line that has a machine translation, its review call failed)
 *   empty    the translator answered nothing for it
 */
export interface TranslationFailure {
  reason: 'unsafe' | 'timeout' | 'provider' | 'empty';
  sourceHash: string;
  /** Attempts that failed this way in a row, 1..9 (9 = nine or more). */
  attempts: number;
  at: number;
}
export interface LanguageEdition {
  /** BCP-47 tag from LANGUAGES (languages.ts); never the source language. */
  lang: string;
  /** lineId → translation. */
  lines: Record<string, TextTranslation>;
  cover?: { title?: TextTranslation; tagline?: TextTranslation };
  brief?: { title?: TextTranslation; logline?: TextTranslation };
  /** lineId → geometry override for this language only (style stays on Line.style). */
  balloons: Record<string, BalloonGeometryOverride>;
  register: TranslationRegister;
  /** Line id (or EditionTextField such as 'cover.title') → why its last translation attempt failed. Absent = none
   *  (old docs never have it). ≤ TRANSLATION_FAILURES_MAX entries; never published. */
  failures?: Record<string, TranslationFailure>;
}
export interface GlossaryTerm {
  id: string;
  term: string; // source-language form
  kind: 'character' | 'place' | 'title' | 'term';
  refId?: string; // Character/Place id when seeded from cast/places
  policy: 'transliterate' | 'translate' | 'keep';
  forms: Record<string, string>; // lang → target form
  note?: string;
}
/** format.language is the SOURCE language and never appears in editions.
 *  A language is publishable when editionReadiness(...).publishable (translated + reviewed, overlay lettering). */
export interface I18nState {
  editions: Record<string, LanguageEdition>;
  glossary: GlossaryTerm[];
}

export interface SafetyBlocker {
  target: RenderTarget | { kind: 'text'; lang?: string };
  status: Exclude<SafetyStatus, 'pass'>;
  categories: SafetyCategory[];
  note?: string;
}
export interface DocSafety {
  /** Last check over every publishable word (title, logline, cover text, cast names, dialogue, published translations). */
  text?: { hash: string; assessed?: AssessedRating; categories: SafetyCategory[]; at: number; model?: string };
  /** Last publish gate result. */
  publish?: { ok: boolean; rating: ContentRating; rev: number; at: number; blockers: SafetyBlocker[] };
  /** Screening of the source script (no excerpts, neutral locators only). */
  source?: { hash: string; assessed?: AssessedRating; categories: SafetyCategory[]; adaptNotes: string[]; at: number };
  /** Trademark names already explained to the user (no repeated IP notes). */
  ipNoted?: string[];
}

// ── Settings, spend, gate ────────────────────────────────────────────────────

// ── Image model lock (models.md §3) ──────────────────────────────────────────

export type RedrawScope = 'none' | 'pages_cover' | 'all';
export interface ImageModelChange { from: string; to: string; at: number; redraw: RedrawScope; quotedUsd: number }
/**
 * SERVER-ONLY. The image model this comic is drawn with. Set at the first comic image (sheet, place, page,
 * cover or edit — style swatches never lock); changed only by the `change_image_model` action after the
 * user's confirm. Absent = nothing drawn yet, or a legacy doc not yet migrated (modelLock.ts deriveLock).
 * normalizeDoc keeps a well-formed lock even when the registry no longer lists its id: a comic is never
 * silently re-pointed at another model.
 */
export interface ImageModelLock {
  /** Registry id, e.g. 'nano-banana-2.1' (kept even if the registry hides it). */
  modelId: string;
  /** Request id at lock time, e.g. 'google/gemini-nano-banana-2.1'. */
  providerModel?: string;
  /** Audit only, e.g. 'google/gemini-nano-banana-2.1-20261006'. */
  canonicalSlug?: string;
  lockedAt: number;
  origin: 'first_render' | 'migrated' | 'user_change';
  /** Newest first, cap DOC_LIMITS.modelChanges. */
  changes?: ImageModelChange[];
}
export const LOCK_ORIGINS: readonly ImageModelLock['origin'][] = ['first_render', 'migrated', 'user_change'];
export const REDRAW_SCOPES: readonly RedrawScope[] = ['none', 'pages_cover', 'all'];
/** Longest model / provider id a lock stores (registry ids and OpenRouter slugs are far shorter). */
export const LOCK_ID_MAX = 120;

export interface Settings {
  quality: QualityTier;
  confirm: ConfirmPolicy;
  /** Spend at or below this auto-runs under the 'big' policy. */
  bigSpendUsd: number;
  /** Hard cap for the whole project; nothing auto-spends past it. */
  budgetUsd?: number;
  /** Advanced: force a specific registry image model id. PRE-LOCK preference only: ignored once
   *  doc.imageModel exists (the server rejects changes with MODEL_LOCKED; models.md §3.4 item 5). */
  imageModelOverride?: string;
  /** The studio stepped back to `model` because the key is not served the newest everyday one (jobs.ts stepBackModel). It
   *  is the override at these qualities only, and ends when the person picks a model (stepBack.ts). */
  imageModelStepBack?: { model: string; tiers: QualityTier[] };
  /** The rating the author chose; clamped at use by effectiveRating() (audience + account ceilings). */
  rating?: ContentRating;
  /** Gate the first page render of a project (director-initiated spends only). Director may only tighten. */
  reviewFirstRender?: boolean;
  /**
   * How the Director talks in this comic (simple-creation.md): set only by an explicit choice (the ⋯ menu, "talk
   * simpler", Settings); absent = Automatic. Balanced and Detailed win over a young creator's voice; Simple stays young.
   */
  voice?: VoiceChoice;
  /**
   * The Director's notes (dr-eye, shared/comic/noteQuiet.ts): review notes set aside, NOTICED lines snoozed ("Not
   * now", until what they are about changes) and muted ("Don't mention again"). Absent on every older comic.
   */
  notes?: NoteQuiet;
}

export type SpendKind = 'chat' | 'plan' | 'style' | 'sheet' | 'page' | 'edit' | 'cover' | 'qc' | 'translate' | 'read' | 'style_read' | 'table_read';
// Safety checks are platform-paid (decisions-final #10): they never create a SpendEntry.

export interface SpendEntry {
  id: string;
  at: number;
  kind: SpendKind;
  label: string;
  usd: number;
  model?: string;
  /** Paid by the user's own key (not billed by DreamStream) — still tracked so the user sees real cost. */
  byok: boolean;
  /** True when the provider didn't report a cost and this is the registry estimate. */
  estimated: boolean;
  /** renderTargetKey of the image this paid for (per-clip cost badges survive reorders). */
  target?: string;
  /** Honest "saved by software" amount: a reuse of an identical render, or a FREE step the user picked
   *  over a quoted PAID one in the same message (amount = that quote). usd is 0 for such entries. */
  savedUsd?: number;
  // ── models.md §3.3: what the attempt actually requested (image calls; absent on legacy entries) ──
  /** Resolution actually requested. */
  res?: Resolution;
  route?: 'openrouter' | 'gemini';
  /** Absent = 'ok' (legacy). A failed attempt is recorded with the cost the provider reported (usually 0). */
  outcome?: 'ok' | 'failed';
  /** List price at the time (observed-vs-list in Insights). */
  listUsd?: number;
  /** Reference images sent. */
  refs?: number;
}

/** Per-model running total (images = successful image calls; failed = attempts with outcome 'failed'). */
export interface SpendModelTotal { usd: number; images: number; failed: number }

export interface Spend {
  totalUsd: number;
  byKind: Partial<Record<SpendKind, number>>;
  /** Most recent first, capped. */
  entries: SpendEntry[];
  /** Running total of SpendEntry.savedUsd. */
  savedUsd?: number;
  // ── models.md §3.3 running totals: exact, NOT subject to the MAX_SPEND_ENTRIES cap. Kept by the `spend` op
  //    from the moment the doc's entry history is complete (modelInsights.ts rebuilds older docs from entries). ──
  byModel?: Record<string, SpendModelTotal>;
  /** renderTargetKey → usd. */
  byTarget?: Record<string, number>;
  failed?: { count: number; usd: number };
}

/** A spend the studio is waiting on the user to approve. */
export interface Gate {
  id: string;
  /** The action to run on approval (always a spend action, see ops.ts StudioAction). */
  action: import('./ops.js').StudioAction;
  title: string;
  summary: string;
  estimateUsd: number;
  imageCount: number;
  model: string;
  createdAt: number;
  status: 'open' | 'approved' | 'declined';
  /** Why it stopped: policy=confirm setting, budget=would exceed the budget cap, first_render / plan_review /
   *  redraw / no_intent = director-initiated spends the user must confirm. */
  reason: 'policy' | 'budget' | 'first_render' | 'plan_review' | 'redraw' | 'no_intent';
  /** Why a 'declined' gate closed when the user did NOT decline it: approved, but its target was gone
   *  (a deleted page, a cover drawn meanwhile) — the card reads "Nothing left to draw — nothing was spent.". */
  closedReason?: 'nothing_to_draw';
}

// ── Conversation ─────────────────────────────────────────────────────────────

/** Board tabs. 'history' (Comic History, versions plan §8) is a registered tab shown only while caps.history is on. */
export type StudioTab = 'story' | 'cast' | 'style' | 'pages' | 'cover' | 'media' | 'languages' | 'read' | 'history';

/** Client-only actions (never sent to the server). */
export type ClientAction =
  /** `intro`: the immersive reader opens on its cover intro (a handmade book, the moment it is drawn). `readAloud`
   *  ("Read to me", fn-readaloud): it opens reading aloud in this device's voices (free; no voice, it just opens). */
  // storyboard: "Read the plan" (dr-storyboard), the owner's Storyboard mode: planned pages read before they are drawn.
  // premiere (fn-premiere): "Your comic is ready" → Read it: the cover intro once more, then the owner's next steps on
  // the End card. Only the premiere layer sends it (never the server).
  // tableRead (TR-1): open the Read tab's Table read sheet (the cast, the cost and Approve); the Director's chip sends it.
  // premiereAgain (a Studio path's premiere on a comic that premiered before): "Your comic is ready" once more (the Read
  // tab's Replay premiere, nothing written). Only the studio's own path sends it (never the server).
  // pageId: open at this page ("Read from here"); a client that does not know it opens where the person left off.
  | { type: 'open_reader'; immersive?: boolean; guided?: boolean; intro?: boolean; readAloud?: boolean; storyboard?: boolean; premiere?: boolean; premiereAgain?: boolean; tableRead?: boolean; pageId?: string }
  | { type: 'open_page'; pageId: string }
  /** `review` (STU-T0; Languages only): also open that language's translation review, filtered to what needs a look
   *  and scrolled to `lineId`. An older client ignores it and just opens the tab. */
  | { type: 'open_tab'; tab: StudioTab; review?: { lang: string; lineId?: string } }
  | { type: 'open_share' }
  /** Bring the comic's one offer (the Book card) into view: "See your book". */
  | { type: 'show_book' }
  | { type: 'undo' }
  | { type: 'set_mode'; mode: StudioMode }
  /** Open the image-model picker (models.md §3.8), optionally pre-highlighting a registry id. */
  | { type: 'open_model_picker'; suggest?: string }
  /** Open Settings at a section: 'budget' = this comic's budget cap (the "Raise the budget" chip on a
   *  budget-cap notice), 'keys' = the account's Settings → API keys. */
  | { type: 'open_settings'; section?: 'budget' | 'keys' }
  /** "Make another": leave this comic for a new one (the studio shell starts it; nothing is spent). */
  | { type: 'new_comic' };

/** A tappable chip. Exactly ONE of say | action | client (validated by normalizeDoc + server). */
export interface NextStep {
  label: string;
  /** Text sent to the director as the user's message (default: label when nothing else is set). */
  say?: string;
  /** Runs directly (no LLM). Spend actions carry quotedUsd so a stale chip re-quotes instead of overspending. */
  action?: import('./ops.js').StudioAction;
  client?: ClientAction;
  /** Price badge; 0 renders as "Free". */
  usd?: number;
  /**
   * With `say`: the message continues the Director turn that stopped part-way on these words (RES-1, dr-resume item 1;
   * the failed reply's Try again). The client sends it as `resume: true`; the director adds its RESUME line.
   */
  resume?: true;
}

/** The nine cells of a panel or a page (agent-editor plan §3 B1 `Pos9`; the director's balloon positions). */
export const POS9 = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;
export type Pos9 = (typeof POS9)[number];

export type OptionVisual =
  | { kind: 'layout'; panels: number; layout?: string }
  | { kind: 'pages'; count: number }
  | { kind: 'preset'; presetId: string }
  | { kind: 'cast'; characterId: string }
  | { kind: 'lettering'; presetId: string }
  // --- live agent (agent-editor plan §3 A3.3; K3): a "Which line?" / "Where?" option shows a picture ---
  /** A crop of this balloon from its page. */
  | { kind: 'balloon'; pageId: string; lineId: string }
  /** A page thumbnail with one cell highlighted: of panel `panelN` (frame 'panel') or of the whole page (frame 'page'). */
  | { kind: 'spot'; pageId: string; panelN?: number; cell: Pos9; frame: 'panel' | 'page' }
  /** A crop of one of this comic's own images (a child's drawing); the server checks the path belongs to the comic. */
  | { kind: 'drawing'; path: string }
  /** A picture the person already has (STY-4): from another of their comics (`projectId` names it, so the studio signs
   *  it there), their Image workspace, or this comic's uploads. The server checked it is theirs when it made the card. */
  | { kind: 'image'; path: string; from: OptionImageFrom; projectId?: string }
  /** A published Studio Original's look (STY-5; shared/comic/originalStyles.ts): its picture and title; a tap adopts it
   *  for free (library_use original:<key>). */
  | { kind: 'original'; key: string }
  // --- VIS-5 (docs/features/direct.md § The Director in pictures): a direction drawn by the Panel sheet's own glyphs,
  //     ids from shared/comic/direct/vocab.ts only (direct/pictures.ts pictureVisualOf checks them). "Closer or wider?" ---
  | { kind: 'shot'; shot: ShotType; angle?: import('./direct/vocab.js').AngleId }
  | { kind: 'mood'; mood: import('./direct/vocab.js').MoodId }
  | { kind: 'pose'; pose: import('./direct/vocab.js').PoseId }
  | { kind: 'face'; face: import('./direct/vocab.js').FaceId };

/** Where an 'image' option's picture lives. A Studio Original's look is its own visual ('original'), a preset's is 'preset'. */
export type OptionImageFrom = 'comic' | 'image' | 'upload';
export const OPTION_IMAGE_FROM: readonly OptionImageFrom[] = ['comic', 'image', 'upload'];

/** The doc ops a Picked-for-you choice may carry (free edits only: the format, settings, a cast member the card made or
 *  takes away again, the lettering, and filing a drawing as the look or on a character). */
// style_lead: a drawings card's tile makes the drawings lead the look (style-from-drawings.md; the sanitizer checks the flag).
export const CHOICE_PATCH_OPS: ReadonlySet<string> = new Set(['format', 'settings', 'character', 'character_remove', 'letter_style', 'ref_add', 'ref_remove', 'style_lead']);

/** What tapping a Picked-for-you choice does (pick_option): a style preset, or a small free patch. Never a spend.
 *  'library_use' (STY-4): a picture the person already has, adopted for free into the look, a character or a place
 *  (an asking card's picture tile runs it with one tap). */
export type ChoiceAction =
  | { type: 'use_preset'; presetId: string }
  | { type: 'patch'; ops: import('./ops.js').DocOp[] }
  | { type: 'library_use'; itemId: string; to?: RefOwner; role?: 'sample' | 'inspiration' };

export const OPTION_LIMITS = { consequence: 80, about: 24 } as const;

export interface OptionChoice {
  id: string;
  label: string;
  description?: string;
  /** What picking it means, in one short line ("Six pages: about a 3-minute read"). A paid option's price is said here
   *  by the server, in the person's cost terms, with no colour beside it. */
  consequence?: string;
  /** The Director's own pick, shown as the word "Recommended" (never a colour). At most one per card. */
  recommended?: true;
  /** Message sent on the user's behalf when picked (defaults to label). */
  reply?: string;
  visual?: OptionVisual;
  /** Picked for you: the free change a tap applies at once (pick_option), with no model call. */
  action?: ChoiceAction;
}

/** One fix chip on a notice card (plan §5.1). Free fixes come first; a paid fix's action carries its quote. */
export interface NoticeFix {
  label: string;
  free: boolean;
  action: import('./ops.js').StudioAction;
}

// --- live agent (agent-editor plan §3 A3; K3): the creator's edit and the director's collided ---

/**
 * Bounds of a stored conflict card (A3: at most 50 stored ops, size-capped). The per-item, item, text and label caps are
 * K3 choices for the lead to confirm. An op list is never cut: an item whose ops do not fit is kept with `proposed: []`
 * and `tooBig`, and collisions past `items` are counted in `more`, so nothing the director held back vanishes unseen.
 */
export const CONFLICT_LIMITS = { items: 10, opsPerItem: 20, ops: 50, textChars: 300, labelChars: 120 } as const;
/** Where two edits collided: ids for "Show me" (opens the page with that balloon selected) and the card's words. */
export interface ConflictWhere {
  pageId?: string;
  panelId?: string;
  lineId?: string;
  /** "page 2 · panel 1 · line 2". */
  label: string;
}
/**
 * One collision (D3: the creator's edit always wins). `mine` is the creator's current version, `theirs` what the director
 * would have written; `proposed` are the director's held-back ops, re-sanitized against the CURRENT doc when the creator
 * picks theirs (resolve_conflict) and committed with origin 'director', so they are undoable.
 */
export interface ConflictItem {
  id: string;
  where: ConflictWhere;
  mine: string;
  theirs: string;
  proposed: import('./ops.js').DocOp[];
  /**
   * The held-back edit could not be stored whole (over CONFLICT_LIMITS, or unreadable): `proposed` is [] and "Use the
   * director's" refuses it in plain words ("That change is too big to apply from here; Show me opens it"), never a
   * partial edit.
   */
  tooBig?: true;
  /** Set once the creator answered (the card then shows the outcome, its buttons gone). */
  resolved?: 'mine' | 'theirs';
}
/** "We both changed page 2 · panel 1." Yours vs the director's, side by side: [Keep mine] [Use the director's] [Show me]. */
export interface ConflictCard {
  type: 'conflict';
  id: string;
  items: ConflictItem[];
  /** Collisions past CONFLICT_LIMITS.items, not on the card: the card says how many more it left alone ("…and 3 more"). */
  more?: number;
}

/** How long a "Wait and retry" waits for its model (the same bound the server keeps for a confirm time). */
export const OUTAGE_WAIT_MAX_MS = 24 * 60 * 60_000;
export const OUTAGE_WAIT_STATES = ['waiting', 'started', 'refused', 'expired', 'stopped'] as const;
export type OutageWaitState = (typeof OUTAGE_WAIT_STATES)[number];
const OUTAGE_WAIT_NOTE_MAX = 200;

/**
 * A `model_outage` card's "Wait and retry" (dr-resume; reliability.md § Outages). `waiting` until the next request for
 * the comic (open, a message, a paid or approving action) finds the model back: then `started` (the blocked action ran
 * once through the normal spend path) or `refused` (a stale price, a budget, a balance or the model moved: its own
 * message says why). `expired` after OUTAGE_WAIT_MAX_MS; `stopped` by "Don't retry".
 */
export interface OutageWait {
  state: OutageWaitState;
  /** When the person asked to wait: the run's messages carry it as Msg.runAt (they never pass a card asked since). */
  runAt: number;
  /** The price bound when they asked (the retry re-gates above it, like any chip quote). */
  quotedUsd?: number;
  /** When it settled (any state but waiting). */
  at?: number;
  /** refused: one short sentence (never an amount). */
  note?: string;
}

/** A well-formed OutageWait, or undefined (a malformed one is dropped; its card stays). */
export const normalizeOutageWait = (value: unknown): OutageWait | undefined => {
  if (!isObject(value) || !(OUTAGE_WAIT_STATES as readonly unknown[]).includes(value.state)) return undefined;
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  if (!finite(value.runAt)) return undefined;
  const out: OutageWait = { state: value.state as OutageWaitState, runAt: value.runAt };
  if (finite(value.quotedUsd)) out.quotedUsd = value.quotedUsd;
  if (finite(value.at)) out.at = value.at;
  if (typeof value.note === 'string' && value.note.trim()) out.note = value.note.trim().slice(0, OUTAGE_WAIT_NOTE_MAX);
  return out;
};

/** The chat's offer to draft the whole comic (Card `draft_offer`). */
export interface DraftOfferCard {
  type: 'draft_offer';
  id: string;
  idea: string;
  answer?: 'draft' | 'not_now';
}

/**
 * "While it draws" (fn-premiere; docs/features/settled-cards.md): the finishing touches offered once while the book's
 * pages draw (title ideas, title page, The End, back cover, Meet the cast, the inside-cover line, the page turn). Every
 * pick on it is a free doc patch with Undo; nothing on it spends. `titles`: the Director's title ideas, cleaned by
 * shared/comic/finish.ts titleIdeas (at most 3, at most 60 characters each); `blurb`: its suggested back-cover blurb
 * (at most DOC_LIMITS.bookBlurbChars); `skipped`: stamped by the server when the creator taps Skip.
 */
/**
 * Why a picture can't be used as a source (STY-4, shared/comic/style/sourceRules.ts decideSource). One plain sentence
 * per code (SOURCE_WORDS); the medium, never the maker.
 */
export type SourceCode = 'other_member' | 'held_original' | 'over_rating' | 'blocked' | 'photo_as_style' | 'too_small' | 'writing' | 'web_link';
export const SOURCE_CODES: readonly SourceCode[] = ['other_member', 'held_original', 'over_rating', 'blocked', 'photo_as_style', 'too_small', 'writing', 'web_link'];
/** The one step a refusal offers instead of looks: the photo on a character, a closer snap, a handmade book. */
export type SourceOffer = 'likeness' | 'snap' | 'handmade';
export const SOURCE_OFFERS: readonly SourceOffer[] = ['likeness', 'snap', 'handmade'];
/** How many closest looks a refusal shows (2-3; other_member always 3 when there are 3). */
export const SOURCE_NOTE_LOOKS = 3;

/**
 * "Can't use that one" (STY-4 BlockedImageNote): the code's one sentence (the client says it from the code, with the
 * comic's rating limit for over_rating), then the closest allowed looks as pictures (`looks`: preset ids, and STY-5's
 * `original:<key>` for a Studio Original's look; a tap applies the look for free), or the one offer. `itemId`: the picture it was about, for "Use it for a character". Never a spend.
 */
export interface SourceNoteCard {
  type: 'source_note';
  id: string;
  code: SourceCode;
  looks?: string[];
  offer?: SourceOffer;
  /** over_rating: the comic's limit when the note was made. */
  limit?: ContentRating;
  itemId?: string;
}

/** A stored source_note card, or undefined when malformed (dropped): unknown looks, offers and limits are left off. */
export const normalizeSourceNoteCard = (v: unknown): SourceNoteCard | undefined => {
  if (!isObject(v) || v.type !== 'source_note' || typeof v.id !== 'string' || !v.id || v.id.length > 80 || !SOURCE_CODES.includes(v.code as SourceCode)) return undefined;
  const card: SourceNoteCard = { type: 'source_note', id: v.id, code: v.code as SourceCode };
  const looks = Array.isArray(v.looks) ? [...new Set(v.looks.filter((l): l is string => typeof l === 'string' && !!l && l.length <= 60))].slice(0, SOURCE_NOTE_LOOKS) : [];
  if (looks.length) card.looks = looks;
  if (SOURCE_OFFERS.includes(v.offer as SourceOffer)) card.offer = v.offer as SourceOffer;
  if (v.limit === 'G' || v.limit === 'PG' || v.limit === 'PG-13') card.limit = v.limit;
  if (typeof v.itemId === 'string' && v.itemId && v.itemId.length <= 600) card.itemId = v.itemId;
  return card;
};

export interface FinishingCard {
  type: 'finishing';
  id: string;
  titles?: string[];
  blurb?: string;
  skipped?: true;
}

// ── Plan of work (docs/features/live-agent.md § Plan of work; shared/comic/workPlan.ts derives and runs it) ──

/** What a plan covers. 'run' is the comic's own steps (plan, sheets, pages, cover, ready); 'book' is a Simple start's
 *  picture book (KID-4: write the story, character pictures, pages, cover), offered on the Book card. */
export type WorkPlanKind = 'run' | 'book';
export const WORK_PLAN_KINDS: readonly WorkPlanKind[] = ['run', 'book'];
/** 'read': learn the style from the person's drawings (style-from-drawings.md), always the first row. */
export type WorkStepKind = 'read' | 'plan' | 'sheets' | 'pages' | 'cover' | 'ready';
export const WORK_STEP_KINDS: readonly WorkStepKind[] = ['read', 'plan', 'sheets', 'pages', 'cover', 'ready'];
export type WorkStepStatus = 'todo' | 'running' | 'done' | 'failed';
/** 'declined': Not now on the offer, or ended before its last step (its card reads "ended"); nothing more runs. */
export type WorkPlanStatus = 'proposed' | 'running' | 'paused' | 'done' | 'declined' | 'replaced';
/** Why a run stopped before its last step (workPlan.ts nextStep, and the run's own outcomes). */
export type WorkPlanStopReason = 'grew' | 'price' | 'credit' | 'budget' | 'checkpoint' | 'stopped' | 'failed' | 'style_check';

/** One row of a plan of work. `usd` is its charged quote when proposed (0 = Free); `maxUsd` its honest upper bound
 *  when that is higher (the writer's repair passes); `checkpoint` stops the run before this step; `spentUsd` what the
 *  ledger recorded while the row ran (the run's ceiling counts it). */
export interface WorkStep {
  id: string;
  kind: WorkStepKind;
  label: string;
  count?: number;
  usd: number;
  maxUsd?: number;
  checkpoint?: boolean;
  status: WorkStepStatus;
  spentUsd?: number;
  /** How many more items than `count` its at-most covers (a book's character pictures: one more friend the story
   *  brings in never stops the run). Absent: none. */
  room?: number;
}

/**
 * The comic's plan of work (one at a time). Proposed by the Director (propose_work_plan), approved once on its card,
 * then run step by step by the server. `approvedUsd` is the total the person approved, `ceiling` the most the run may
 * spend (the at-most total × 1.15 + $0.01), `approvedAt` when they approved: every message the run posts carries it as
 * Msg.runAt. `left` is the balance the card showed when it was proposed (a share for a governed person, never dollars).
 */
export interface WorkPlan {
  id: string;
  kind: WorkPlanKind;
  status: WorkPlanStatus;
  steps: WorkStep[];
  createdAt: number;
  cardId?: string;
  approvedUsd?: number;
  ceiling?: number;
  approvedAt?: number;
  stop?: { reason: WorkPlanStopReason; stepId?: string; at: number };
  left?: { pct?: number; usd?: number };
  /** A book offer the payer cannot cover (KID-4): `fits` is the shorter book length that would, when one does. */
  short?: { fits?: number };
  /** The offer moved into this reply because its price changed: what it cost before (charged dollars) and why (`n`: the
   *  pages or characters it has now). The card says it once, in the reply that moved it; a change made on the card itself
   *  drops it. Absent on an offer whose price did not move. */
  was?: WorkPlanWas;
}
export type WorkPlanWasReason = 'pages' | 'characters' | 'look' | 'price';
export interface WorkPlanWas {
  usd: number;
  reason: WorkPlanWasReason;
  n?: number;
}
const WORK_PLAN_WAS: readonly WorkPlanWasReason[] = ['pages', 'characters', 'look', 'price'];

/** The card that offers a plan of work. `steps` is the plan as offered (an old card still reads its rows); the live
 *  card follows doc.workPlan while it is this plan. `closed` is stamped (message_patch) once the plan stops being the
 *  comic's current one: replaced by a fresh card, declined (Not now on the offer), ended (End plan on a paused run, or
 *  an offer with nothing left to do), or done. */
export interface WorkPlanCard {
  type: 'work_plan';
  id: string;
  planId: string;
  kind: WorkPlanKind;
  steps: WorkStep[];
  closed?: WorkPlanCardClosed;
}
export type WorkPlanCardClosed = 'replaced' | 'declined' | 'ended' | 'done';
const WORK_PLAN_CARD_CLOSED: readonly WorkPlanCardClosed[] = ['replaced', 'declined', 'ended', 'done'];

/** Interactive cards that live inside the conversation. Every card renders LIVE doc state. */
export type Card =
  | {
      type: 'options';
      id: string;
      question: string;
      choices: OptionChoice[];
      multi?: boolean;
      allowCustom?: boolean;
      answered?: string[];
      /** Picked for you: the choice applied now (the check and the word "Picked"). */
      picked?: string;
      /** false: a Picked-for-you card. It never holds the chat (no open question, chips stay) and stays tappable until
       *  the conversation moves on or a newer card about the same thing replaces it. */
      blocking?: false;
      /** What the card decides ("style", "pages", "drawing"): one Picked card per `about` stays live. */
      about?: string;
    }
  | { type: 'style_choice'; id: string }
  | { type: 'cast'; id: string; characterIds: string[] }
  | { type: 'plan'; id: string }
  | { type: 'gate'; id: string; gateId: string }
  /** `since` (ms): when the run queued its targets (server clock). A picture stored before it was not drawn by this run
   *  (a stopped redraw put the earlier one back, or an earlier take was reused). Absent on cards made before it existed. */
  /** `attention`: pages of this run the person should look at (marked in the picture row; a tap opens the page). */
  | { type: 'renders'; id: string; targets: RenderTarget[]; label: string; since?: number; attention?: { pageId: string; why: 'layout' | 'failed' | 'withheld' }[] }
  /** `fixes` (plan §5.1): chips under the notice, free first; a paid one carries `quotedUsd` on its action and goes
   *  through the existing spend gate. */
  | { type: 'notice'; id: string; tone: 'info' | 'warn' | 'error' | 'success'; text: string; fixes?: NoticeFix[] }
  | { type: 'recap'; id: string }
  | { type: 'research'; id: string; query: string; results: ComicResearchResults }
  | { type: 'breakdown'; id: string; pageIds?: string[]; cover?: boolean; view?: 'plan' | 'status' | 'cost'; gateId?: string }
  | { type: 'versions'; id: string; target: RenderTarget }
  | { type: 'style_presets'; id: string; presetIds: string[]; note?: string; picked?: string }
  | { type: 'refs'; id: string; owner: RefOwner; paths: string[] }
  | {
      type: 'publish'; id: string; mode: 'publish' | 'update' | 'unpublish' | 'regenerate';
      request?: PublishRequest; status: 'pending' | 'running' | 'done' | 'declined' | 'failed';
      result?: { url?: string; error?: string; blockers?: SafetyBlocker[] };
    }
  | { type: 'share'; id: string }
  | { type: 'translation'; id: string; languages: string[] }
  /** "Draft the whole comic for you?" (comic-studio-v4.md, Draft it for me): a bare "you decide" in chat asks first and
   *  never starts the writer. `idea` is what the draft would plan from (the brief and the story said in chat, never the
   *  delegating words; at most 8,000 characters). `answer` is stamped by the server once the creator chose. */
  | DraftOfferCard
  /** Handmade Books: the verbatim storyboard landed. `pages` and `words` as planned; `arranged` 'simply' when the
   *  deterministic adapter laid it out (the model's plan could not keep every word); `tags` / `spelling` the word
   *  choices it was planned with when not the defaults (a later change asks for a re-plan). */
  | { type: 'handmade_plan'; id: string; pages: number; words: number; arranged?: 'simply'; tags?: 'drop'; spelling?: 'tidy' }
  /** reliability.md: a provider outage became a calm card with real options; `blockedAction` is the spend
   *  the preflight refused (re-sent once by "wait and retry" when the model is ok again). normalizeOutageCard
   *  keeps it only when its `type` is a known StudioAction type; the server validates the whole action when the
   *  client re-sends it, exactly as it does for every action it receives. */
  | {
      type: 'model_outage';
      id: string;
      modelId: string;
      options: OutageOption[];
      blockedAction?: import('./ops.js').StudioAction;
      /** Where the card came from: the preflight (nothing ran, nothing was charged) or a run that failed part-way. */
      origin?: 'preflight' | 'mid_run';
      /** Mid-run: what the failed part cost (finite, ≥ 0). The card says "you weren't charged" only when it is 0
       *  (or for a preflight card); a card without an origin makes no money claim. */
      chargedUsd?: number;
      /** "Wait and retry" (dr-resume; reliability.md § Outages): the person's wait, kept on the card so every tab,
       *  device and reload read the same state. Stamped by the server only (`outage_wait`, and the try on the next
       *  request for the comic); absent = never asked. */
      wait?: OutageWait;
    }
  // --- history (versions plan §3.3): ids only; renders by fetching from the owner API ---
  | HistoryCard
  // --- live agent (agent-editor plan §3 A3; K3) ---
  | ConflictCard
  // --- money safety (credit-safety.md): a run stopped on an empty key, or a paid step that would not fit ---
  | CreditCard
  // --- plan of work: one Approve, then the Director carries the run ---
  | WorkPlanCard
  // --- the finish line (fn-premiere): "While it draws", free finishing touches ---
  | FinishingCard
  // --- your drawings lead (STY-2): what the read learned; renders the live doc.style.profile ---
  | { type: 'look'; id: string }
  // --- use what's already yours (STY-4): a picture a rule keeps out, with one sentence and the closest looks ---
  | SourceNoteCard
  // --- same hand on every page (STY-3): page 1 missed the drawings in Exactly; the run waits on the person ---
  | StyleCheckCard
  // Composed pages (LAY-1): what a layout tool changed, before and after, with Undo while the pages are unchanged.
  | LayoutChangeCard
  // Releases (PUB-1): the Director's design_release change to the cover look and the link card, with Undo.
  | ReleaseLookCard
  // Series (PUB-2): the Director's start_next_issue / add_to_series card, one free tap.
  | NextIssueCard
  // Collections (PUB-3): the Director's make_collection card (stories, wrapper, masthead ideas), one free tap.
  | CollectionCard
  // VIS-5: a directed take the Director started landed (Before/After, Keep, Back to the earlier take, Try another).
  | ChangeCard
  // Structure by conversation (structure/card.ts): a structure change with its pages before and after, three ways to
  // lay out a page, and what the Director would change.
  | StructureChangeCard
  | VariationsCard
  | IdeasCard
  // "What is wrong with my comic?" (review/card.ts): the studio's own checks as note keys; the words are read live.
  | ReviewCard;

/**
 * "Panel 2 on page 3 redrawn" in the chat (VIS-5; docs/features/direct.md § The Director in pictures): a panel redraw the
 * Director started from the person's words, drawn from their picks (VersionMeta.change). `path` is the take it speaks
 * for and `parentPath` the drawing it replaced; the card shows Before/After only while the page still shows `path`.
 * Ids and paths only: the card never stores a price (the take's own costUsd is read from the page).
 */
export interface ChangeCard {
  type: 'change';
  id: string;
  pageId: string;
  panelIds: string[];
  path: string;
  parentPath: string;
}

/** A stored change card, or undefined when malformed (dropped). */
export const normalizeChangeCard = (v: unknown): ChangeCard | undefined => {
  if (!isObject(v) || v.type !== 'change' || typeof v.id !== 'string' || !v.id || v.id.length > 80) return undefined;
  const str = (x: unknown, max: number): string => (typeof x === 'string' && x && x.length <= max ? x : '');
  const pageId = str(v.pageId, 120);
  const path = str(v.path, 600);
  const parentPath = str(v.parentPath, 600);
  const panelIds = Array.isArray(v.panelIds) ? [...new Set(v.panelIds.filter((id): id is string => typeof id === 'string' && !!id && id.length <= 120))].slice(0, 9) : [];
  if (!pageId || !path || !parentPath || !panelIds.length) return undefined;
  return { type: 'change', id: v.id, pageId, panelIds, path, parentPath };
};

/** One page's layout as a layout change left it (numbers, catalog ids and the page's own row sentence). */
export interface LayoutSnapshot {
  layout: string;
  sizes: PanelSize[];
  composition?: PageComposition;
  /**
   * LAY-2: each panel's frame box (null: no frame), only when some panel had one (a cells layout's planned frames, a
   * page shown in its frames). The card's Undo puts them back with the sentence, so a page is never left with one
   * layout's frames under another layout's name.
   */
  frames?: (Box | null)[];
  /** Each panel's place in the drawing order (null: none of its own), only when some panel had one. */
  z?: (number | null)[];
}

/** The layout tools' card (set_page_layout, shuffle_layout, arrange_book, set_page_design): before/after mini pages and one Undo. */
export interface LayoutChangeCard {
  type: 'layout_change';
  id: string;
  changes: { pageId: string; n: number; before: LayoutSnapshot; after: LayoutSnapshot }[];
  /** arrange_book: the family and variety the book changed to (and from). */
  family?: { before?: LayoutFamilyId; after: LayoutFamilyId; variety?: LayoutVariety; beforeVariety?: LayoutVariety };
  /**
   * set_page_design (LAY-5): the comic's page design before and after (null: Classic, the pages as drawn), and the
   * balloon lettering look the pick changed with it (its Type's pairing), so the card's Undo puts both back.
   */
  design?: { before: PageDesign | null; after: PageDesign | null; letterBefore?: LetteringPresetId; letterAfter?: LetteringPresetId };
}

/**
 * "Your drawings ↔ Page 1": posted when page 1 of a run missed the drawings in Exactly and the rest paused. `rest`: the
 * pages of the run that never started (Keep going draws them under the same approval), `cover` whether the cover was
 * in it, `restUsd` what they were quoted at when the run stopped (a price past it opens the normal Approve).
 */
export interface StyleCheckCard {
  type: 'style_check';
  id: string;
  pageId: string;
  rest?: string[];
  cover?: boolean;
  /** The run was a new take of pages already drawn (render_pages force): Keep going draws the rest the same way. */
  force?: boolean;
  restUsd?: number;
  /** When the run stopped: a page of the rest drawn after it is not drawn again by Keep going. */
  at?: number;
  /** The plan of work the run was a row of: Keep going is that plan's Resume, and nothing once the plan ended. */
  planId?: string;
}

/** StudioAction type names (ops.ts defines the union and re-exports these). Spend actions may be gated. */
export const SPEND_ACTION_TYPES: ReadonlySet<string> = new Set([
  'render_style_options', 'render_sheets', 'render_pages', 'edit_page', 'render_cover', 'translate', 'recheck_page',
  // --- Ship 2 (pro plan §5.3): a one-panel fix and a page detail pass ---
  'fix_panel', 'enrich_pages',
  // --- Handmade Books: reading the book's words, and its storyboard (small text steps); one page drawn again ---
  'handmade_read', 'handmade_plan', 'handmade_redraw',
  // --- Your drawings lead: the style read (a small text step) ---
  'read_style',
  // --- Table read: the cast records the script (only after Approve), and lines done again (a small direct ask) ---
  'table_read', 'table_read_redo'
]);
/** Moved from routes/comic.ts:47 (single source for client + server). */
export const NON_SPEND_ACTION_TYPES: ReadonlySet<string> = new Set([
  'approve_gate', 'decline_gate', 'pick_style', 'plan_pages', 'restore_plan', 'offer_book', 'approve_plan', 'patch', 'restore_render',
  'relayout_balloons', 'cancel', 'start_director_draft', 'take_over_director_draft', 'decline_draft_offer',
  // --- dr-eye: the NOTICED line's Not now / Don't mention again (free) ---
  'note_quiet',
  'fit_render', 'show_breakdown', 'use_preset', 'ref_crop',
  'publish', 'update_publication', 'unpublish', 'regenerate_link', 'decline_publish',
  'safety_recheck', 'swap_source_language', 'accept_translation_issue',
  'library_save', 'library_use', 'import_classic_cast',
  'change_image_model',
  // --- Ship 2 (pro plan §5.3): free editor actions ---
  'panelize_page', 'rebind_panels', 'apply_finding', 'flatten_page',
  // --- history (versions plan §3.3): every history path is free ---
  'history_save', 'history_restore', 'history_undo_ai', 'history_forget_photo', 'history_alternative',
  // --- live agent (agent-editor plan §3 A3; K3): answering a conflict card is free ---
  'resolve_conflict',
  // --- Handmade Books: cleaning a photo, adopting the child's cover and taking composer photos into the book are free ---
  'handmade_flatten', 'handmade_cover', 'handmade_take_inbox',
  // --- Handmade Books: the family's words become the source (the platform pays the text check) ---
  'handmade_confirm',
  // --- Handmade Books: the cast, the board and the look from the child's own drawings (software only) ---
  'handmade_build',
  // --- Handmade Books: offering the drawing (a quote that always waits for Approve; it spends nothing itself) ---
  'handmade_draw',
  // --- Handmade Books: the cover with the artist's name hidden, and removing the photos of the book (software only) ---
  'handmade_mask', 'handmade_forget_photos',
  // --- plan of work: approving or declining its card, and resuming a paused run (each paid step inside still goes
  //     through the spend gate, its balance check and its budget) ---
  'approve_work_plan', 'decline_work_plan', 'resume_work_plan',
  // --- Picked for you: another tile on a Picked card (its free action, no model call) ---
  'pick_option',
  // --- the finish line: Skip on the "While it draws" card (stamps it; changes nothing else) ---
  'skip_finishing',
  // --- "Not now" on the Director's question (closes it; changes nothing else, no Director turn) ---
  'close_question',
  // --- same hand: a figure from the drawings used exactly as drawn (software only), and Keep going after page 1's
  //     check (the rest of the run goes on under its approval; every paid step still meets its balance check) ---
  'adopt_figure', 'adopt_figure_undo', 'style_keep',
  // --- releases (PUB-1): a cover cut from a picture in the book, and its Undo (software only) ---
  'cover_from_page', 'cover_from_page_undo',
  // --- Table read: picking another voice for someone in the cast (free; the lines it reads become changed), and Stop on
  //     the sheet (stops only the recording) ---
  'table_read_voice', 'table_read_stop',
  // --- outages (dr-resume): "Wait and retry" and "Don't retry" on an outage card (free: it only stamps the wait; the
  //     blocked action later runs through the normal spend path with its quote, budget and balance check) ---
  'outage_wait'
]);

export type RenderTarget =
  | { kind: 'page'; id: string }
  | { kind: 'cover' }
  | { kind: 'sheet'; id: string }
  | { kind: 'place'; id: string }
  | { kind: 'style_option'; id: string };

export interface Msg {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: number;
  attachments?: RefAsset[];
  cards?: Card[];
  /** The rest of a director reply, behind More (simple-creation.md § More): `text` is what shows (2-3 sentences, every
   *  price, failure and safety change among them), `text + ' ' + more` the whole reply. Absent: nothing folded. */
  more?: string;
  /** Suggested next prompts shown as chips under the latest assistant message (old clients). */
  suggestions?: string[];
  /** Acting chips (≤ DOC_LIMITS.nextSteps). `suggestions: string[]` stays for old clients. */
  nextSteps?: NextStep[];
  /** A user note sent while the director was working ("Added while the director was working"; agent-editor plan §3 A2). */
  steered?: true;
  /**
   * Posted by background work (a render run, a translation, a publish, the request's closing notice), which started at
   * this time. Such a message does not move the chat past a card posted after the work started unless it asks something
   * itself (shared/comic/settle.ts movesOn): a render that finishes never closes a question asked while it drew.
   */
  runAt?: number;
  /**
   * The work receipt of a Director reply (shared/comic/receiptDoc.ts, docs/features/work-receipts.md): what the turn
   * changed, each change with its own Undo, the drawings it started and the steps it took. Absent on older messages and
   * on replies that changed nothing.
   */
  receipt?: Receipt;
  /**
   * Questions on this reply the person closed without answering (questions.ts), by card id: "Not now", or something else
   * they did on the comic after it was asked. Absent on older messages, where the chat itself says when a question is over.
   */
  closedAsks?: Record<string, { how: 'not_now' | 'acted'; at: number }>;
  /**
   * The key of the studio note this Director reply brought up (dr-eye, shared/comic/noticed.ts: its NOTICED line), with
   * its "Not now" chips or without them (a reply that also asks something carries none): the Director does not bring
   * it up again for a few messages. Absent on every other message.
   */
  noticed?: string;
}

export const DIRECTOR_DRAFT_IDEA_LIMIT = 200_000;
export interface DirectorDraft {
  status: 'ready' | 'planning' | 'review' | 'interrupted' | 'hands_on';
  idea: string;
  pageId?: string;
  startedAt?: number;
  /**
   * While planning: the server process that runs it (a per-process boot id, session.ts PROCESS_BOOT_ID). A process that
   * loads a planning draft owned by another boot knows nothing runs it here and interrupts it at once; a draft without
   * one (claimed before owners existed) keeps the 15-minute lease.
   */
  ownerBoot?: string;
  /**
   * The idea came from the conversation (the chat's draft offer, comic-studio-v4.md): it is the writer's input, never the
   * comic's source script, also when the draft is resumed after Stop, its deadline or a restart.
   */
  fromChat?: true;
}
/** Longest DirectorDraft.ownerBoot normalizeDoc keeps (a UUID is 36). */
export const DIRECTOR_DRAFT_OWNER_MAX = 64;

/** Longest LastTurn.text normalizeDoc keeps, and the most LastTurn.done lines (each at most LAST_TURN_LINE_MAX). */
export const LAST_TURN_TEXT_MAX = 8000;
export const LAST_TURN_DONE_MAX = 8;
export const LAST_TURN_LINE_MAX = 160;

/**
 * The Director turn under way, or the last one that stopped part-way (RES-1, dr-resume item 1). Private: never in a
 * public snapshot, never shown. Set with the person's message ('running'), cleared with a reply that went through or a
 * Stop, and 'failed' when the turn could not finish (a model failure, a crash, the studio restarting mid-turn): the
 * failed reply's Try again then continues it (the RESUME line of the DOC SUMMARY) instead of starting over.
 */
export interface LastTurn {
  status: 'running' | 'failed';
  /** The person's words the turn answers (Try again sends the same words). */
  text: string;
  /** The id of the person's message. */
  msgId: string;
  /** When the turn started. */
  at: number;
  /** What it had already done when it stopped ("Planned the pages", "page 2 queued"), at most LAST_TURN_DONE_MAX. */
  done?: string[];
  /** It queued a drawing before it stopped: its Try again never starts another take of anything. */
  drew?: true;
}

/** A well-formed LastTurn, or undefined (a malformed one is dropped, never guessed). */
export const normalizeLastTurn = (raw: unknown): LastTurn | undefined => {
  if (!isObject(raw)) return undefined;
  const status = raw.status === 'running' || raw.status === 'failed' ? raw.status : undefined;
  const text = typeof raw.text === 'string' ? raw.text.slice(0, LAST_TURN_TEXT_MAX) : '';
  const msgId = typeof raw.msgId === 'string' && raw.msgId.length <= 80 ? raw.msgId : '';
  if (!status || !text.trim() || !msgId || typeof raw.at !== 'number' || !Number.isFinite(raw.at)) return undefined;
  const done = Array.isArray(raw.done)
    ? raw.done.filter((d): d is string => typeof d === 'string' && !!d.trim()).map((d) => d.trim().slice(0, LAST_TURN_LINE_MAX)).slice(0, LAST_TURN_DONE_MAX)
    : [];
  return { status, text, msgId, at: raw.at, ...(done.length ? { done } : {}), ...(raw.drew === true ? { drew: true as const } : {}) };
};

export interface ComicDoc {
  /** Private owner-selected drafting intent. Older projects start in hands-on mode. */
  directorDraft?: DirectorDraft;
  /** The Director turn under way or the last one that stopped part-way (RES-1). Private; absent on older comics. */
  lastTurn?: LastTurn;
  /** The comic's plan of work (proposed, running, paused or finished). Private; absent on older comics. */
  workPlan?: WorkPlan;
  v: number;
  id: string;
  createdAt: number;
  updatedAt: number;
  /** Monotonic revision, bumped by the server on every committed op batch. */
  rev: number;
  brief: Brief;
  format: Format;
  source: Source;
  style: StyleBible;
  cast: Character[];
  places: Place[];
  pages: Page[];
  cover: Cover;
  /** 'draft' = pages planned but not approved; 'approved' = user OK'd the page plan. */
  planStatus: 'none' | 'draft' | 'approved';
  settings: Settings;
  spend: Spend;
  gate: Gate | null;
  conversation: Msg[];
  /** Compressed memory of older conversation turns that scrolled out of the director's window. */
  memory?: string;
  /** Always filled by normalizeDoc; read via letterStyleOf(). */
  letterStyle?: LetteringStyle;
  /** LAY-4: the page design drawn around every page (absent = Classic: the page as drawn, exactly as before). */
  pageDesign?: PageDesign;
  book?: BookSettings;
  reader?: ReaderSettings;
  /** Newest first, cap MAX_ARCHIVE (oldest unstarred + unreferenced evicted). */
  archive?: ArchivedVersion[];
  /** Newest first, cap MAX_TRASH. */
  trash?: TrashedPage[];
  /** Uploaded but not yet assigned/sent (composer drafts). Pruned after 24 h by the server. */
  refInbox?: RefAsset[];
  i18n?: I18nState;
  /** Server-only. */
  safety?: DocSafety;
  /** Server-only mirror of comic_publications (absent = private). */
  publication?: PublicationMirror;
  /** Writer input fingerprint (free re-plan when unchanged). */
  planInputHash?: string;
  /** SERVER-ONLY. The plan before this one, kept once ("Bring back the 12-page plan"). Never in a public copy. */
  keptPlan?: KeptPlan;
  /** SERVER-ONLY. The locked image model (models.md §3); read through imageModelOf(). Never in public snapshots. */
  imageModel?: ImageModelLock;
  // ── Ship 2 (K2a; pro plan §5.2). Never part of any spec hash; History keeps them in the book section. ──
  /** ≤ CONSISTENCY_LIMITS.scenes. Read through scenesOf(). */
  scenes?: Scene[];
  /** Read through consistencyOf(). */
  consistency?: ConsistencySettings;
  /** A photographed handmade book (handmade/types.ts). Private: never in a public snapshot, never rewound by History.
   *  Absent on every other comic. */
  handmade?: HandmadeBook;
  /** PUB-1: how the comic is released (the link card's design). Owner-only; the server draws the card from it. */
  release?: ReleaseState;
  /**
   * PUB-2/PUB-3: a series' or a collection's membership (server-written; its pages stay []) and a collection's design (the
   * `collection` op). Absent on every comic.
   */
  set?: ComicSet;
  /**
   * PUB-2/PUB-3: the sets this comic belongs to (server-written; at most one series and eight collections). Private: an
   * issue's snapshot gets a public pointer to its series; a collection's stories carry none.
   */
  memberOf?: SeriesPointer[];
  /** PUB-2, PUBLIC SNAPSHOTS ONLY: a series page's issue cards (sets/publish.ts). Never on a live doc. */
  series?: PublicSeries;
  /** PUB-2, PUBLIC SNAPSHOTS ONLY: an issue's link to its series page (sets/refresh.ts). Never on a live doc. */
  issueOf?: PublicSeriesPointer;
  /** PUB-4, PUBLIC SNAPSHOTS ONLY: the published Extras section (pub/ copies; release/extras.ts). Never on a live doc. */
  extras?: PublicExtras;
  /** Table read (owner decision 23; tableRead.ts): the cast's voices and each edition's recorded lines. Owner-only: never
   *  in a public snapshot, never rewound by History. Absent until the owner swaps a voice or approves a recording. */
  tableRead?: TableReadState;
  /**
   * "Readers hear the cast" (TR-1 item 7): a publication's copies of the cast's recordings, per published edition. Only
   * ever in a public snapshot (the publish builds it when the owner turned it on, `reader.castAudio`); a live doc never
   * holds it.
   */
  castAudio?: PublishedCastAudio;
}

export const emptyRender = (): RenderState => ({ status: 'none', history: [] });

export const DEFAULT_FORMAT: Format = {
  kind: 'comic',
  pageCount: 6,
  pageAspect: '2:3',
  panelsPerPage: 'auto',
  readingDirection: 'ltr',
  lettering: 'overlay',
  colorMode: 'color',
  language: 'en'
};

export const DEFAULT_SETTINGS: Settings = {
  quality: 'standard',
  confirm: 'big',
  bigSpendUsd: 0.5,
  reviewFirstRender: true
};

export const createEmptyDoc = (id: string, title = 'Untitled comic', now = Date.now()): ComicDoc => ({
  v: COMIC_DOC_VERSION,
  id,
  createdAt: now,
  updatedAt: now,
  rev: 0,
  brief: { title, notes: [] },
  format: { ...DEFAULT_FORMAT },
  source: {},
  style: { status: 'empty', refs: [], options: [] },
  cast: [],
  places: [],
  pages: [],
  cover: { render: emptyRender() },
  planStatus: 'none',
  settings: { ...DEFAULT_SETTINGS },
  spend: { totalUsd: 0, byKind: {}, entries: [] },
  gate: null,
  conversation: [],
  letterStyle: { presetId: 'classic', auto: true }, // NEW docs: director may auto-pick a preset
  book: { ...DEFAULT_BOOK },
  reader: { ...DEFAULT_READER },
  archive: [],
  trash: [],
  refInbox: [],
  i18n: { editions: {}, glossary: [] }
});

// ── Normalization ────────────────────────────────────────────────────────────

const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const asRender = (value: unknown): RenderState => {
  const r = (value && typeof value === 'object' ? value : {}) as Partial<RenderState>;
  const out: RenderState = { ...r, status: r.status || 'none', history: asArray<RenderVersion>(r.history) };
  if (out.errorDetail !== undefined) {
    const detail = normalizeErrorDetail(out.errorDetail);
    if (detail) out.errorDetail = detail;
    else delete out.errorDetail;
  }
  return normalizeRenderShip2(out); // Ship 2 meta (cuts, parts, anchorKeys, findings): only when present
};

/** Every RefLabel (local copy: doc.ts may not import refs.ts — §2 cycle rule). */
const REF_LABEL_SET: ReadonlySet<string> = new Set<RefLabel>([
  'face', 'front', 'three_quarter', 'side', 'back', 'full_body', 'outfit', 'expression', 'pose', 'detail',
  'wide', 'exterior', 'interior', 'lighting',
  'linework', 'color', 'texture', 'mood', 'composition',
  'other'
]);

export const normalizeRefs = (value: unknown): RefAsset[] => {
  const seen = new Set<string>();
  return asArray<RefAsset>(value)
    .filter((r) => isObject(r) && typeof r.path === 'string' && !!r.path && !seen.has(r.path) && !!seen.add(r.path))
    .map((r) => {
      const ref: RefAsset = { ...r, source: r.source || 'upload' };
      if (ref.label !== undefined && !REF_LABEL_SET.has(ref.label)) delete ref.label;
      if (ref.note !== undefined) {
        if (typeof ref.note === 'string') ref.note = ref.note.slice(0, DOC_LIMITS.refNoteChars);
        else delete ref.note;
      }
      return ref;
    });
};

// ── Ship 2 normalizers (K2a; pro plan §5.2) ─────────────────────────────────
//
// Each drops what is malformed, clamps ranges, rounds geometry to 4 decimals and is idempotent. They run only on keys
// that are present, so a doc without Ship 2 data normalizes exactly as before (old docs deep-equal). applyOp runs the
// same functions on op payloads, so a value an op writes is already normal and a reload never changes it.

/** Ids the server accepts for new entities (ops.ts SAFE_ID_RE; local copy: doc.ts may not import ops.ts). */
const SHIP2_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** Overlay ids: 'ly_…'. */
export const LAYER_ID_RE = /^ly_[A-Za-z0-9_-]{1,61}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const HEX6_RE = /^[0-9a-f]{6}$/;
/** Object keys a record built from stored data never takes (prototype pollution). */
const UNSAFE_RECORD_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const safeId = (v: unknown): string | undefined => (typeof v === 'string' && SHIP2_ID_RE.test(v) && !UNSAFE_RECORD_KEYS.has(v) ? v : undefined);
const safeKey = (k: string, max: number): boolean => !!k && k.length <= max && !UNSAFE_RECORD_KEYS.has(k) && k === k.trim();
const textIn = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = oneLine(v, max);
  return s || undefined;
};
const intIn = (v: unknown, lo: number, hi: number): number | undefined => (finite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : undefined);
const rangeIn = (v: unknown, lo: number, hi: number): number | undefined => (finite(v) ? r4(Math.min(hi, Math.max(lo, v))) : undefined);
/** Load rule (Pro Edit, see normalizeMotionKey): a finite number as stored (4 decimals), and text as stored. */
const finiteR4 = (v: unknown): number | undefined => (finite(v) ? r4(v) : undefined);
const storedText = (v: unknown): string | undefined => (typeof v === 'string' && v.length ? v : undefined);
const hexColor = (v: unknown): string | undefined => (typeof v === 'string' && HEX_COLOR_RE.test(v) ? v : undefined);
const isHex6 = (v: unknown): v is string => typeof v === 'string' && HEX6_RE.test(v);
const textList = (v: unknown, maxItems: number, maxChars: number): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out: string[] = [];
  for (const item of v) {
    const t = textIn(item, maxChars);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= maxItems) break;
  }
  return out;
};
const oneOfList = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined);

/**
 * A box inside the unit square: finite, positive, each side at least `minSide`, moved inside [0, 1], 4 decimals.
 * Undefined when malformed (NaN, zero or negative size). Idempotent.
 */
export const normalizeUnitBox = (raw: unknown, minSide: number): Box | undefined => {
  if (!isObject(raw)) return undefined;
  const { x, y, w, h } = raw;
  if (!finite(x) || !finite(y) || !finite(w) || !finite(h) || w <= 0 || h <= 0) return undefined;
  const bw = r4(Math.min(1, Math.max(minSide, w)));
  const bh = r4(Math.min(1, Math.max(minSide, h)));
  return { x: r4(Math.min(1 - bw, Math.max(0, x))), y: r4(Math.min(1 - bh, Math.max(0, y))), w: bw, h: bh };
};

/**
 * A page's frame style as stored: the valid fields given (ranges clamped, '#RRGGBB' colours), or undefined when none is
 * valid. A missing field means its DEFAULT_FRAME_STYLE value — frameStyleOf fills them on read.
 */
export const normalizeFrameStyle = (raw: unknown): Partial<FrameStyle> | undefined => {
  if (!isObject(raw)) return undefined;
  const L = PRO_PAGE_LIMITS;
  const out: Partial<FrameStyle> = {};
  const gutter = rangeIn(raw.gutter, 0, L.frameGutterMax);
  if (gutter !== undefined) out.gutter = gutter;
  const margin = rangeIn(raw.margin, 0, L.frameMarginMax);
  if (margin !== undefined) out.margin = margin;
  const border = rangeIn(raw.border, 0, L.frameBorderMax);
  if (border !== undefined) out.border = border;
  const color = hexColor(raw.color);
  if (color) out.color = color;
  const bg = hexColor(raw.bg);
  if (bg) out.bg = bg;
  const radius = rangeIn(raw.radius, 0, L.frameRadiusMax);
  if (radius !== undefined) out.radius = radius;
  return Object.keys(out).length ? out : undefined;
};

/** A well-formed PanelFrame (box clamped to the page, shortest side EDITOR_LIMITS.frameMin), or undefined. */
export const normalizePanelFrame = (raw: unknown): PanelFrame | undefined => {
  if (!isObject(raw)) return undefined;
  const box = normalizeUnitBox(raw.box, EDITOR_LIMITS.frameMin);
  if (!box) return undefined;
  const out: PanelFrame = { box };
  if (isObject(raw.fit)) {
    const s = rangeIn(raw.fit.s, 1, EDITOR_LIMITS.fitZoomMax);
    const x = rangeIn(raw.fit.x, -1, 1);
    const y = rangeIn(raw.fit.y, -1, 1);
    if (s !== undefined && x !== undefined && y !== undefined) out.fit = { s, x, y };
  }
  if (isObject(raw.src) && typeof raw.src.path === 'string' && raw.src.path) {
    const src: PanelFrameSource = { path: raw.src.path };
    const crop = normalizeUnitBox(raw.src.box, PRO_PAGE_LIMITS.boxMin);
    if (crop) src.box = crop;
    out.src = src;
  }
  if (isObject(raw.border)) {
    const border: PanelFrameBorder = {};
    if (raw.border.none === true) border.none = true;
    const w = rangeIn(raw.border.w, 0, PRO_PAGE_LIMITS.frameBorderMax);
    if (w !== undefined) border.w = w;
    const color = hexColor(raw.border.color);
    if (color) border.color = color;
    // Pro Edit (PE-0): a procedural border look and its seed, kept when valid (absent = 'clean', today's line).
    const style = oneOfList(raw.border.style, PANEL_BORDER_STYLES);
    if (style) border.style = style;
    const seed = int32(raw.border.seed);
    if (seed !== undefined) border.seed = seed;
    if (Object.keys(border).length) out.border = border;
  }
  const z = intIn(raw.z, -PRO_PAGE_LIMITS.zMax, PRO_PAGE_LIMITS.zMax);
  if (z !== undefined) out.z = z;
  if (raw.locked === true) out.locked = true;
  return out;
};

const CUT_STATUSES: readonly PanelCutsStatus[] = ['ok', 'unsure', 'mismatch'];
const CUT_BY: readonly PanelCutsBy[] = ['detect', 'vision', 'both', 'user', 'estimate', 'guide'];

/** A well-formed PanelCut (image-normalized box), or undefined. */
export const normalizePanelCut = (raw: unknown): PanelCut | undefined => {
  if (!isObject(raw)) return undefined;
  const drawn = intIn(raw.drawn, 1, 99);
  const box = normalizeUnitBox(raw.box, PRO_PAGE_LIMITS.boxMin);
  const conf = rangeIn(raw.conf, 0, 1);
  if (!drawn || !box || conf === undefined) return undefined;
  const out: PanelCut = { drawn, box, conf };
  const panelId = safeId(raw.panelId);
  if (panelId) out.panelId = panelId;
  const shows = intIn(raw.shows, 0, 99);
  if (shows !== undefined) out.shows = shows;
  if (raw.crosses === true) out.crosses = true;
  return out;
};

/** Well-formed PanelCuts (≤ EDITOR_LIMITS.maxCuts cuts; malformed cuts dropped), or undefined. */
export const normalizePanelCuts = (raw: unknown): PanelCuts | undefined => {
  if (!isObject(raw) || !Array.isArray(raw.cuts) || !finite(raw.at)) return undefined;
  const status = oneOfList(raw.status, CUT_STATUSES);
  const by = oneOfList(raw.by, CUT_BY);
  if (!status || !by) return undefined;
  const cuts = raw.cuts.map(normalizePanelCut).filter((c): c is PanelCut => !!c).slice(0, EDITOR_LIMITS.maxCuts);
  const out: PanelCuts = { status, by, at: raw.at, cuts };
  const note = textIn(raw.note, PRO_PAGE_LIMITS.cutNoteChars);
  if (note) out.note = note;
  return out;
};

const LAYER_SHAPES: readonly LayerShapeType[] = ['rect', 'ellipse', 'line'];

/** An int32 (seeds), or undefined. */
const int32 = (v: unknown): number | undefined => (finite(v) && Number.isInteger(v) && v >= -2147483648 && v <= 2147483647 ? v : undefined);

/** The overlay kinds this build draws. A stored layer of any other kind is opaque (see OpaqueLayerKind). */
export const isKnownLayerKind = (kind: unknown): kind is PageLayerKind => typeof kind === 'string' && (PAGE_LAYER_KINDS as readonly string[]).includes(kind);
/** A stored layer of a kind this build does not draw (kept as written; never drawn, listed, published or patched). */
export const isOpaqueLayer = (layer: Pick<PageLayer, 'kind'> | null | undefined): boolean => !!layer && !isKnownLayerKind(layer.kind);
/** The page's overlays this build draws, in stored order (opaque layers left out). Renderers and the editor read this. */
export const knownLayersOf = (page: Pick<Page, 'layers'>): PageLayer[] => (page.layers ?? []).filter((l) => !isOpaqueLayer(l));

/** A stored effect, structurally valid (generator id, integer version ≥ 1, int32 seed, plain parameters as stored,
 *  ≤ FX_LIMITS.fxBytes in all; the per-parameter write bounds are the sanitizer's), or undefined. Whether `gen@v` is registered and the parameters fit its schema is
 *  the server sanitizer's check; an unregistered generator draws nothing (inert), so a newer build's effect is kept. */
export const normalizeLayerFx = (raw: unknown): LayerFx | undefined => {
  if (!isObject(raw) || typeof raw.gen !== 'string' || !FX_GEN_RE.test(raw.gen)) return undefined;
  const v = finite(raw.v) && Number.isInteger(raw.v) && raw.v >= 1 && raw.v <= 9999 ? raw.v : undefined;
  const seed = int32(raw.seed);
  if (v === undefined || seed === undefined) return undefined;
  const params: Record<string, FxParamValue> = {};
  if (raw.params !== undefined) {
    if (!isObject(raw.params)) return undefined;
    // Load rule (see normalizeMotionKey): any number of plain parameters, text as stored; fxBytes bounds the effect.
    for (const [key, value] of Object.entries(raw.params)) {
      if (!FX_PARAM_KEY_RE.test(key) || UNSAFE_RECORD_KEYS.has(key)) continue;
      if (finite(value)) params[key] = r4(value);
      else if (typeof value === 'boolean') params[key] = value;
      else {
        const text = storedText(value);
        if (text) params[key] = text;
      }
    }
  }
  const fx: LayerFx = { gen: raw.gen, v, seed, params };
  return JSON.stringify(fx).length <= FX_LIMITS.fxBytes ? fx : undefined;
};

/** A well-formed PageLayer of a kind this build draws (an image needs exactly one of `src.path` / `src.lib`, a shape
 *  `shape`, an effect `fx`), or undefined. Strict: the `layer` op and the server sanitizer use it, so a layer of an
 *  unknown kind can never be written or patched; normalizePageLayers keeps such stored layers as opaque. */
export const normalizePageLayer = (raw: unknown): PageLayer | undefined => {
  if (!isObject(raw) || typeof raw.id !== 'string' || !LAYER_ID_RE.test(raw.id)) return undefined;
  const kind = oneOfList(raw.kind, PAGE_LAYER_KINDS);
  const box = normalizeUnitBox(raw.box, PRO_PAGE_LIMITS.boxMin);
  if (!kind || !box) return undefined;
  const out: PageLayer = { id: raw.id, kind, box };
  if (kind === 'image') {
    if (!isObject(raw.src)) return undefined;
    const hasPath = typeof raw.src.path === 'string' && !!raw.src.path;
    const lib = raw.src.lib === undefined ? undefined : normalizeAssetLibRef(raw.src.lib);
    // Exactly one picture: a storage path or a library sticker (Pro Edit, PE-0).
    if (hasPath === !!lib || (raw.src.lib !== undefined && !lib)) return undefined;
    const src: PageLayerSource = hasPath ? { path: raw.src.path as string } : { lib };
    const crop = normalizeUnitBox(raw.src.crop, PRO_PAGE_LIMITS.boxMin);
    if (crop) src.crop = crop;
    out.src = src;
  } else if (kind === 'shape') {
    const type = isObject(raw.shape) ? oneOfList(raw.shape.type, LAYER_SHAPES) : undefined;
    if (!type || !isObject(raw.shape)) return undefined;
    const shape: PageLayerShape = { type };
    const fill = hexColor(raw.shape.fill);
    if (fill) shape.fill = fill;
    const stroke = hexColor(raw.shape.stroke);
    if (stroke) shape.stroke = stroke;
    const strokeW = rangeIn(raw.shape.strokeW, 0, PRO_PAGE_LIMITS.layerStrokeMax);
    if (strokeW !== undefined) shape.strokeW = strokeW;
    const radius = rangeIn(raw.shape.radius, 0, PRO_PAGE_LIMITS.layerRadiusMax);
    if (radius !== undefined) shape.radius = radius;
    out.shape = shape;
  } else {
    const fx = normalizeLayerFx(raw.fx);
    if (!fx) return undefined;
    out.fx = fx;
  }
  const name = textIn(raw.name, PRO_PAGE_LIMITS.layerNameChars);
  if (name) out.name = name;
  if (finite(raw.rot)) out.rot = r2(Math.min(EDITOR_LIMITS.layerRot, Math.max(-EDITOR_LIMITS.layerRot, raw.rot)));
  const z = intIn(raw.z, -PRO_PAGE_LIMITS.zMax, PRO_PAGE_LIMITS.zMax);
  if (z !== undefined) out.z = z;
  const clip = safeId(raw.clip);
  if (clip) out.clip = clip;
  const opacity = rangeIn(raw.opacity, 0, 1);
  if (opacity !== undefined) out.opacity = opacity;
  const flip = oneOfList(raw.flip, ['h', 'v'] as const);
  if (flip) out.flip = flip;
  if (raw.locked === true) out.locked = true;
  if (raw.print === false) out.print = false;
  const blend = oneOfList(raw.blend, LAYER_BLENDS);
  if (blend) out.blend = blend;
  return out;
};

/** Stored kind names a newer build may use (lower-case words). */
const OPAQUE_KIND_RE = /^[a-z][a-z0-9_-]{0,31}$/;

/**
 * A stored layer of a kind this build does not know, kept exactly as written (master plan §2.3 graft 1: the server
 * hydrates through normalizeDoc and writes the whole doc back, so a rolled-back build would otherwise strip a newer
 * build's layers for good). It needs a valid 'ly_…' id, a word for a kind, a valid box (normalized like any overlay's)
 * and ≤ FX_LIMITS.opaqueLayerBytes as JSON; unsafe keys are dropped at every depth. Undefined otherwise. Idempotent.
 */
export const normalizeOpaqueLayer = (raw: unknown): PageLayer | undefined => {
  if (!isObject(raw) || typeof raw.id !== 'string' || !LAYER_ID_RE.test(raw.id)) return undefined;
  if (typeof raw.kind !== 'string' || !OPAQUE_KIND_RE.test(raw.kind) || isKnownLayerKind(raw.kind)) return undefined;
  const box = normalizeUnitBox(raw.box, PRO_PAGE_LIMITS.boxMin);
  if (!box) return undefined;
  let text: string;
  try {
    text = JSON.stringify(raw);
  } catch {
    return undefined;
  }
  if (text.length > FX_LIMITS.opaqueLayerBytes) return undefined;
  const clone = JSON.parse(text, (k, v) => (UNSAFE_RECORD_KEYS.has(k) ? undefined : v)) as Record<string, unknown>;
  return { ...clone, id: raw.id, kind: raw.kind, box } as PageLayer;
};

/** A page's overlays: malformed and duplicate ids dropped, layers of an unknown kind kept as opaque, ≤
 *  EDITOR_LIMITS.layersPerPage. Undefined when none. */
export const normalizePageLayers = (raw: unknown): PageLayer[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: PageLayer[] = [];
  for (const item of raw) {
    const layer = normalizePageLayer(item) ?? normalizeOpaqueLayer(item);
    if (!layer || seen.has(layer.id)) continue;
    seen.add(layer.id);
    out.push(layer);
    if (out.length >= EDITOR_LIMITS.layersPerPage) break;
  }
  return out.length ? out : undefined;
};

// ── Pro Edit motion (master plan §2.3, §2.5; PE-0) ────────────────────────────
//
// Structural only, so a newer build's motion survives a rollback: preset, ease and camera-move ids are kept when they
// are well-formed words (MOTION_WORD_RE), whether or not this build plays them (an unknown one is inert). The server
// sanitizer checks them against the registry, the byte budgets and the flash rule. Ranges and counts are clamped here.

const MOTION_PARAM_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,23}$/;
const motionWord = (v: unknown): string | undefined => (typeof v === 'string' && MOTION_WORD_RE.test(v) ? v : undefined);

const normalizeMotionTarget = (raw: unknown): MotionTarget | undefined => {
  if (!isObject(raw)) return undefined;
  const k = oneOfList(raw.k, MOTION_TARGET_KINDS);
  if (!k) return undefined;
  const id = k === 'layer' ? (typeof raw.id === 'string' && LAYER_ID_RE.test(raw.id) ? raw.id : undefined) : safeId(raw.id);
  return id ? { k, id } : undefined;
};

// LOAD RULE (Pro Edit, rollback): the load normalizers below keep structure, the plan's own bounds (§2.3, §2.5: 48 clips,
// 12 keys, at −2000..10000 ms, dur 100..4000 ms, repeat 0..20, one camera move per panel) and the byte budgets
// (MOTION_LIMITS.pageBytes, FX_LIMITS.fxBytes, FX_LIMITS.opaqueLayerBytes). Every other number is kept as stored when finite
// (sign checks only) and text as stored: the write bounds this package invented (MOTION_LIMITS key ranges, holdMaxMs,
// paramsPerClip, paramTextChars; FX_LIMITS paramsPerFx, paramTextChars) are the PE-SERVER sanitizer's and the players',
// so S2 can widen one without a rollback truncating what it stored.

const normalizeMotionKey = (raw: unknown): MotionKey | undefined => {
  if (!isObject(raw)) return undefined;
  const t = rangeIn(raw.t, 0, 1); // a fraction of the clip's duration (structural)
  if (t === undefined) return undefined;
  const out: MotionKey = { t };
  const x = finiteR4(raw.x);
  if (x !== undefined) out.x = x;
  const y = finiteR4(raw.y);
  if (y !== undefined) out.y = y;
  const s = rangeIn(raw.s, 0, Number.MAX_SAFE_INTEGER); // a scale is never negative
  if (s !== undefined) out.s = s;
  const r = finiteR4(raw.r);
  if (r !== undefined) out.r = r;
  const o = rangeIn(raw.o, 0, 1); // opacity (structural)
  if (o !== undefined) out.o = o;
  return out;
};

/** One stored clip made valid ('mc_…' id, target, role, a preset word, a clamped start), or undefined. Idempotent. */
export const normalizeMotionClip = (raw: unknown): MotionClip | undefined => {
  if (!isObject(raw) || typeof raw.id !== 'string' || !MOTION_CLIP_ID_RE.test(raw.id)) return undefined;
  const target = normalizeMotionTarget(raw.target);
  const role = oneOfList(raw.role, MOTION_ROLES);
  const preset = motionWord(raw.preset);
  if (!target || !role || !preset || !isObject(raw.at)) return undefined;
  const anchor = oneOfList(raw.at.anchor, MOTION_ANCHORS);
  if (!anchor) return undefined;
  const at: MotionAt = { anchor, ms: intIn(raw.at.ms, MOTION_LIMITS.atMsMin, MOTION_LIMITS.atMsMax) ?? 0 };
  const atPanel = safeId(raw.at.panelId);
  if (atPanel) at.panelId = atPanel;
  const out: MotionClip = { id: raw.id, target, role, preset: preset as MotionPresetId, at };
  const dur = intIn(raw.dur, MOTION_LIMITS.durMin, MOTION_LIMITS.durMax);
  if (dur !== undefined) out.dur = dur;
  const ease = motionWord(raw.ease);
  if (ease) out.ease = ease as EaseId;
  if (isObject(raw.params)) {
    // Load rule: any number of plain parameters, text as stored (pageBytes bounds the page's motion).
    const params: Record<string, MotionParamValue> = {};
    for (const [key, value] of Object.entries(raw.params)) {
      if (!MOTION_PARAM_KEY_RE.test(key) || UNSAFE_RECORD_KEYS.has(key)) continue;
      if (finite(value)) params[key] = r4(value);
      else if (typeof value === 'boolean') params[key] = value;
      else {
        const text = storedText(value);
        if (text) params[key] = text;
      }
    }
    if (Object.keys(params).length) out.params = params;
  }
  const repeat = intIn(raw.repeat, 0, MOTION_LIMITS.repeatMax);
  if (repeat !== undefined && repeat > 0) out.repeat = repeat;
  if (Array.isArray(raw.keys)) {
    const keys = raw.keys
      .map(normalizeMotionKey)
      .filter((k): k is MotionKey => !!k)
      .slice(0, MOTION_LIMITS.keysPerClip)
      .map((k, i) => ({ k, i }))
      .sort((a, b) => a.k.t - b.k.t || a.i - b.i)
      .map(({ k }) => k);
    if (keys.length) out.keys = keys;
  }
  return out;
};

/** Camera moves made valid: one per panel (the first wins), a move word, ≤ MOTION_LIMITS.cameraMoves. */
export const normalizeCameraMoves = (raw: unknown): CameraMove[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const out: CameraMove[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isObject(item)) continue;
    const panelId = safeId(item.panelId);
    const move = motionWord(item.move);
    if (!panelId || !move || seen.has(panelId)) continue;
    seen.add(panelId);
    out.push({ panelId, move: move as CameraMove['move'] });
    if (out.length >= MOTION_LIMITS.cameraMoves) break;
  }
  return out.length ? out : undefined;
};

/**
 * A page's motion made valid: clips (malformed and duplicate ids dropped, ≤ MOTION_LIMITS.clipsPerPage), camera moves,
 * a clamped hold. Undefined when nothing is left (no clips, no camera, no hold), so `motion: {clips: []}` is absent.
 * Dangling targets are kept here; normalizeDoc prunes a clip only when its target is gone from the whole doc.
 */
export const normalizePageMotion = (raw: unknown): PageMotion | undefined => {
  if (!isObject(raw)) return undefined;
  const clips: MotionClip[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw.clips) ? raw.clips : []) {
    const clip = normalizeMotionClip(item);
    if (!clip || seen.has(clip.id)) continue;
    seen.add(clip.id);
    clips.push(clip);
    if (clips.length >= MOTION_LIMITS.clipsPerPage) break;
  }
  const camera = normalizeCameraMoves(raw.camera);
  const hold = intIn(raw.hold, 0, Number.MAX_SAFE_INTEGER); // load rule: holdMaxMs is a write bound
  if (!clips.length && !camera && hold === undefined) return undefined;
  const out: PageMotion = { clips };
  if (camera) out.camera = camera;
  if (hold !== undefined) out.hold = hold;
  // The plan's per-page budget: clips past it (from the end) are dropped. A conforming writer never stores more.
  while (out.clips.length && JSON.stringify(out).length > MOTION_LIMITS.pageBytes) out.clips.pop();
  return out;
};

/** Every camera move id in the plan's set (the motion engine plays these; a stored unknown word is inert). */
export const isKnownCameraMove = (move: unknown): boolean => typeof move === 'string' && (CAMERA_MOVE_IDS as readonly string[]).includes(move);

/** Ids a clip or camera move can target anywhere in the doc (live and trashed pages): lines, panels, overlay layers. */
const motionTargetIds = (doc: Pick<ComicDoc, 'pages' | 'trash'>): Record<MotionTarget['k'], Set<string>> => {
  const out = { line: new Set<string>(), panel: new Set<string>(), layer: new Set<string>() };
  const add = (p: Page) => {
    for (const panel of p.panels || []) {
      out.panel.add(panel.id);
      for (const l of panel.lines || []) out.line.add(l.id);
    }
    for (const l of p.layers || []) out.layer.add(l.id);
  };
  doc.pages.forEach(add);
  (doc.trash || []).forEach((t) => add(t.page));
  return out;
};

/** A page with its motion pruned of clips and camera moves whose target is absent from the WHOLE doc (`ids`). Same page
 *  object when nothing is pruned. */
const prunedMotionPage = (page: Page, ids: Record<MotionTarget['k'], Set<string>>): Page => {
  const m = page.motion;
  if (!m) return page;
  const clips = m.clips.filter((c) => ids[c.target.k].has(c.target.id));
  const camera = m.camera?.filter((c) => ids.panel.has(c.panelId));
  if (clips.length === m.clips.length && (camera?.length ?? 0) === (m.camera?.length ?? 0)) return page;
  const next: PageMotion = { clips };
  if (camera?.length) next.camera = camera;
  if (m.hold !== undefined) next.hold = m.hold;
  const out: Page = { ...page };
  const motion = normalizePageMotion(next);
  if (motion) out.motion = motion;
  else delete out.motion;
  return out;
};

/**
 * Dangling motion (master plan §2.3): a clip whose target is gone is skipped by every player, so undoing a delete brings
 * its animation back. Only a target absent from the whole doc, trash included, is pruned here (load time). Same doc
 * when no page has motion or nothing dangles. KNOWN LIMIT (docs/features/pro-edit.md §7): ops do not prune, so once S2
 * writes motion a reload can differ from the live doc (History I5, a client refetch); S2 integration settles it.
 */
export const pruneDanglingMotion = <T extends Pick<ComicDoc, 'pages' | 'trash'>>(doc: T): T => {
  const hasMotion = doc.pages.some((p) => p.motion) || (doc.trash || []).some((t) => t.page.motion);
  if (!hasMotion) return doc;
  const ids = motionTargetIds(doc);
  const pages = doc.pages.map((p) => prunedMotionPage(p, ids));
  const trash = doc.trash?.map((t) => {
    const page = prunedMotionPage(t.page, ids);
    return page === t.page ? t : { ...t, page };
  });
  const pagesChanged = pages.some((p, i) => p !== doc.pages[i]);
  const trashChanged = !!trash && trash.some((t, i) => t !== doc.trash![i]);
  if (!pagesChanged && !trashChanged) return doc;
  const out = { ...doc };
  if (pagesChanged) out.pages = pages;
  if (trashChanged) out.trash = trash;
  return out;
};

const normalizeCastStateChange = (raw: unknown): CastStateChange | null | undefined => {
  if (raw === null) return null;
  if (!isObject(raw)) return undefined;
  const L = PRO_PAGE_LIMITS;
  const out: CastStateChange = {};
  for (const k of ['outfit', 'where'] as const) {
    if (raw[k] === null) out[k] = null;
    else {
      const t = textIn(raw[k], L.continuityTextChars);
      if (t) out[k] = t;
    }
  }
  for (const k of ['holding', 'marks'] as const) {
    if (raw[k] === null) out[k] = null;
    else {
      const list = textList(raw[k], L.continuityListItems, L.continuityTextChars);
      if (list) out[k] = list;
    }
  }
  return Object.keys(out).length ? out : undefined;
};

const CONTINUITY_BY = ['writer', 'user', 'fix'] as const;

/** A well-formed PageContinuity (caps from CONSISTENCY_LIMITS), or undefined when nothing valid is left. */
export const normalizePageContinuity = (raw: unknown): PageContinuity | undefined => {
  if (!isObject(raw)) return undefined;
  const L = PRO_PAGE_LIMITS;
  const out: PageContinuity = {};
  const sceneId = safeId(raw.sceneId);
  if (sceneId) out.sceneId = sceneId;
  if (isObject(raw.cast)) {
    const cast: Record<string, CastStateChange | null> = {};
    let n = 0;
    for (const [id, value] of Object.entries(raw.cast)) {
      if (n >= CONSISTENCY_LIMITS.castChanges) break;
      if (!safeId(id)) continue;
      const change = normalizeCastStateChange(value);
      if (change === undefined) continue;
      cast[id] = change;
      n += 1;
    }
    if (n) out.cast = cast;
  }
  if (isObject(raw.props)) {
    const props: Record<string, string | null> = {};
    let n = 0;
    for (const [name, value] of Object.entries(raw.props)) {
      if (n >= CONSISTENCY_LIMITS.propChanges) break;
      if (!safeKey(name, L.sceneNameChars)) continue;
      if (value === null) props[name] = null;
      else {
        const t = textIn(value, L.continuityTextChars);
        if (!t) continue;
        props[name] = t;
      }
      n += 1;
    }
    if (n) out.props = props;
  }
  const notes = textList(raw.notes, CONSISTENCY_LIMITS.notes, L.continuityNoteChars);
  if (notes && notes.length) out.notes = notes;
  const by = oneOfList(raw.by, CONTINUITY_BY);
  if (by) out.by = by;
  return Object.keys(out).length ? out : undefined;
};

const LENSES: readonly DirectionLens[] = ['wide', 'normal', 'long', 'macro'];

/** A well-formed PanelDirection, or undefined when nothing valid is left. */
export const normalizePanelDirection = (raw: unknown): PanelDirection | undefined => {
  if (!isObject(raw)) return undefined;
  const L = PRO_PAGE_LIMITS;
  const out: PanelDirection = {};
  const lens = oneOfList(raw.lens, LENSES);
  if (lens) out.lens = lens;
  for (const k of ['composition', 'light', 'palette', 'focus'] as const) {
    const t = textIn(raw[k], L.directionTextChars);
    if (t) out[k] = t;
  }
  const background = textList(raw.background, CONSISTENCY_LIMITS.directionBackground, L.sceneTextChars);
  if (background && background.length) out.background = background;
  if (isObject(raw.cast)) {
    const cast: Record<string, PanelCastDirection> = {};
    let n = 0;
    for (const [id, value] of Object.entries(raw.cast)) {
      if (n >= CONSISTENCY_LIMITS.castChanges) break;
      if (!safeId(id) || !isObject(value)) continue;
      const one: PanelCastDirection = {};
      for (const k of ['expression', 'pose', 'gaze'] as const) {
        const t = textIn(value[k], L.directionCastTextChars);
        if (t) one[k] = t;
      }
      const holding = textList(value.holding, L.directionListItems, L.directionCastTextChars);
      if (holding && holding.length) one.holding = holding;
      const pos = oneOfList(value.pos, ['left', 'center', 'right'] as const);
      if (pos) one.pos = pos;
      const depth = oneOfList(value.depth, ['fg', 'mid', 'bg'] as const);
      if (depth) one.depth = depth;
      // VIS-4: only when present (a direction without one normalizes as before).
      if (value.poseGuide !== undefined) {
        const poseGuide = normalizePoseGuide(value.poseGuide);
        if (poseGuide) one.poseGuide = poseGuide;
      }
      if (!Object.keys(one).length) continue;
      cast[id] = one;
      n += 1;
    }
    if (n) out.cast = cast;
  }
  if (Array.isArray(raw.offPanel)) {
    const offPanel = [...new Set(raw.offPanel.map(safeId).filter((id): id is string => !!id))].slice(0, CONSISTENCY_LIMITS.castChanges);
    if (offPanel.length) out.offPanel = offPanel;
  }
  const by = oneOfList(raw.by, ['writer', 'user', 'derived'] as const);
  if (by) out.by = by;
  return Object.keys(out).length ? out : undefined;
};

const FINDING_KINDS: readonly ConsistencyFindingKind[] = ['identity', 'beat', 'missing', 'extra', 'continuity', 'style'];

/** A well-formed FixOffer, or undefined. */
export const normalizeFixOffer = (raw: unknown): FixOffer | undefined => {
  if (!isObject(raw)) return undefined;
  switch (raw.kind) {
    case 'rebind': {
      if (!Array.isArray(raw.order) || !raw.order.length || raw.order.length > DOC_LIMITS.panelsPerPage) return undefined;
      const order = raw.order.map((n) => intIn(n, 1, 99));
      return order.every((n): n is number => n !== undefined) ? { kind: 'rebind', order } : undefined;
    }
    case 'off_panel':
    case 'drop_cast':
    case 'redraw':
      return { kind: raw.kind };
    case 'accept_state': {
      const patch = normalizePageContinuity(raw.patch);
      return patch ? { kind: 'accept_state', patch } : undefined;
    }
    case 'panel_fix': {
      const panelN = intIn(raw.panelN, 1, 99);
      const instruction = textIn(raw.instruction, PRO_PAGE_LIMITS.fixInstructionChars);
      return panelN && instruction ? { kind: 'panel_fix', panelN, instruction } : undefined;
    }
    default:
      return undefined;
  }
};

/** A well-formed ConsistencyFinding, or undefined. */
export const normalizeConsistencyFinding = (raw: unknown): ConsistencyFinding | undefined => {
  if (!isObject(raw)) return undefined;
  const id = safeId(raw.id);
  const kind = oneOfList(raw.kind, FINDING_KINDS);
  const panel = intIn(raw.panel, 0, 99);
  const severity = oneOfList(raw.severity, ['minor', 'major'] as const);
  const note = textIn(raw.note, PRO_PAGE_LIMITS.findingNoteChars);
  if (!id || !kind || panel === undefined || !severity || !note) return undefined;
  const out: ConsistencyFinding = { id, kind, panel, severity, note };
  const characterId = safeId(raw.characterId);
  if (characterId) out.characterId = characterId;
  const fix = normalizeFixOffer(raw.fix);
  if (fix) out.fix = fix;
  if (raw.dismissed === true) out.dismissed = true;
  return out;
};

/** A report's findings: malformed and duplicate ids dropped, ≤ CONSISTENCY_LIMITS.findings ([] is kept: checked, none). */
export const normalizeConsistencyFindings = (raw: unknown): ConsistencyFinding[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: ConsistencyFinding[] = [];
  for (const item of raw) {
    const f = normalizeConsistencyFinding(item);
    if (!f || seen.has(f.id)) continue;
    seen.add(f.id);
    out.push(f);
    if (out.length >= CONSISTENCY_LIMITS.findings) break;
  }
  return out;
};

/** Well-formed VersionParts (six-hex fingerprints; ≤ CONSISTENCY_LIMITS.partsKeys keys in all), or undefined. */
export const normalizeVersionParts = (raw: unknown): VersionParts | undefined => {
  if (!isObject(raw)) return undefined;
  let budget: number = CONSISTENCY_LIMITS.partsKeys;
  const out: VersionParts = {};
  if (isObject(raw.panels)) {
    const panels: Record<string, PanelParts> = {};
    for (const [id, v] of Object.entries(raw.panels)) {
      if (budget <= 0) break;
      if (!safeId(id) || !isObject(v) || ![v.c, v.a, v.p, v.s, v.m].every(isHex6)) continue;
      const o = isObject(v.o) ? Object.fromEntries(Object.entries(v.o).filter(([k, h]) => !!safeId(k) && isHex6(h)).slice(0, CONSISTENCY_LIMITS.castChanges)) : undefined;
      panels[id] = { c: v.c as string, a: v.a as string, p: v.p as string, s: v.s as string, m: v.m as string, ...(isHex6(v.d) ? { d: v.d } : {}), ...(o && Object.keys(o).length ? { o: o as Record<string, string> } : {}) };
      budget -= 1;
    }
    if (Object.keys(panels).length) out.panels = panels;
  }
  if (isHex6(raw.cont)) out.cont = raw.cont;
  if (isHex6(raw.context)) out.context = raw.context;
  if (isHex6(raw.page)) out.page = raw.page;
  // The order parts.ts writes them in: panels, the cast's sheets, places, props (one budget).
  for (const k of ['sheets', 'places', 'props'] as const) {
    const src = raw[k];
    if (!isObject(src)) continue;
    const rec: Record<string, string> = {};
    for (const [key, v] of Object.entries(src)) {
      if (budget <= 0) break;
      const ok = k === 'props' ? safeKey(key, PRO_PAGE_LIMITS.sceneNameChars) : !!safeId(key);
      if (!ok || !isHex6(v)) continue;
      rec[key] = v;
      budget -= 1;
    }
    if (Object.keys(rec).length) out[k] = rec;
  }
  return Object.keys(out).length ? out : undefined;
};

/** Anchor keys of a version: strings, unique, ≤ CONSISTENCY_LIMITS.anchorKeys ([] kept: drawn with none). */
export const normalizeAnchorKeys = (raw: unknown): string[] | undefined => textList(raw, CONSISTENCY_LIMITS.anchorKeys, PRO_PAGE_LIMITS.anchorKeyChars);

/** A well-formed Scene, or undefined. */
export const normalizeScene = (raw: unknown): Scene | undefined => {
  if (!isObject(raw)) return undefined;
  const id = safeId(raw.id);
  const name = textIn(raw.name, PRO_PAGE_LIMITS.sceneNameChars);
  if (!id || !name) return undefined;
  const out: Scene = { id, name };
  const placeId = safeId(raw.placeId);
  if (placeId) out.placeId = placeId;
  for (const k of ['time', 'weather', 'light', 'palette'] as const) {
    const t = textIn(raw[k], PRO_PAGE_LIMITS.sceneTextChars);
    if (t) out[k] = t;
  }
  return out;
};

/** The book's scenes (unique ids, ≤ CONSISTENCY_LIMITS.scenes), or undefined when none. */
export const normalizeScenes = (raw: unknown): Scene[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: Scene[] = [];
  for (const item of raw) {
    const s = normalizeScene(item);
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
    if (out.length >= CONSISTENCY_LIMITS.scenes) break;
  }
  return out.length ? out : undefined;
};

/** Well-formed consistency settings, or undefined when nothing valid is left. */
export const normalizeConsistencySettings = (raw: unknown): ConsistencySettings | undefined => {
  if (!isObject(raw)) return undefined;
  const out: ConsistencySettings = {};
  const maxRefs = intIn(raw.maxRefs, 1, PRO_PAGE_LIMITS.maxRefsMax);
  if (maxRefs !== undefined) out.maxRefs = maxRefs;
  const styleKeyPageId = safeId(raw.styleKeyPageId);
  if (styleKeyPageId) out.styleKeyPageId = styleKeyPageId;
  const skip = textList(raw.skip, PRO_PAGE_LIMITS.skipItems, PRO_PAGE_LIMITS.anchorKeyChars);
  if (skip && skip.length) out.skip = skip;
  return Object.keys(out).length ? out : undefined;
};

/** A balloon with its Ship 2 keys made valid (rot ±EDITOR_LIMITS.balloonRot, 0 < minH ≤ minHMax). Same object when it has none. */
export const normalizeBalloonShip2 = (b: Balloon): Balloon => {
  if (!isObject(b) || (!('rot' in b) && !('minH' in b))) return b;
  const out: Balloon = { ...b };
  if ('rot' in b) {
    if (finite(b.rot)) out.rot = r2(Math.min(EDITOR_LIMITS.balloonRot, Math.max(-EDITOR_LIMITS.balloonRot, b.rot)));
    else delete out.rot;
  }
  if ('minH' in b) {
    if (finite(b.minH) && b.minH > 0) out.minH = r4(Math.min(EDITOR_LIMITS.minHMax, b.minH));
    else delete out.minH;
  }
  return out;
};

const hasShip2Meta = (v: unknown): boolean =>
  isObject(v) &&
  ('cuts' in v || 'parts' in v || 'anchorKeys' in v || 'paperless' in v || (isObject(v.qc) && ('findings' in v.qc || 'checkV' in v.qc || 'legacyReview' in v.qc || 'handmade' in v.qc || 'style' in v.qc)));

/** Normalize the Ship 2 VersionMeta keys of a render or version IN PLACE (the caller passes a fresh copy). */
const normalizeShip2Meta = <T extends VersionMeta>(m: T): T => {
  if (m.cuts !== undefined) {
    const cuts = normalizePanelCuts(m.cuts);
    if (cuts) m.cuts = cuts;
    else delete m.cuts;
  }
  if (m.parts !== undefined) {
    const parts = normalizeVersionParts(m.parts);
    if (parts) m.parts = parts;
    else delete m.parts;
  }
  if (m.anchorKeys !== undefined) {
    const keys = normalizeAnchorKeys(m.anchorKeys);
    if (keys) m.anchorKeys = keys;
    else delete m.anchorKeys;
  }
  if (m.paperless !== undefined && !(typeof m.paperless === 'string' && m.paperless && m.paperless.length <= 512)) delete m.paperless;
  if (isObject(m.qc) && ('findings' in m.qc || 'checkV' in m.qc || 'legacyReview' in m.qc || 'handmade' in m.qc || 'style' in m.qc)) {
    const qc: QcReport = { ...m.qc };
    if ('handmade' in qc) {
      const handmade = normalizeQcHandmade(qc.handmade);
      if (handmade) qc.handmade = handmade;
      else delete qc.handmade;
    }
    if ('style' in qc) {
      const style = normalizeQcStyle(qc.style);
      if (style) qc.style = style;
      else delete qc.style;
    }
    if ('findings' in qc) {
      const findings = normalizeConsistencyFindings(qc.findings);
      if (findings) qc.findings = findings;
      else delete qc.findings;
    }
    if ('legacyReview' in qc) {
      const review = qc.legacyReview;
      const notes = Array.isArray(review?.notes) ? review.notes.filter(n => Number.isInteger(n?.index) && n.index >= 0 &&
        n.index < 32 && typeof n.text === 'string' && n.text.length <= 1200 && qc.issues?.[n.index] === n.text).slice(0, 32) : [];
      if (notes.length && typeof review?.path === 'string' && review.path.length <= 512 && review.checkedAt === qc.checkedAt) {
        qc.legacyReview = { path: review.path, checkedAt: review.checkedAt, notes: notes.map(({ index, text }) => ({ index, text })) };
      } else delete qc.legacyReview;
    }
    if ('checkV' in qc && qc.checkV !== 2) delete qc.checkV;
    m.qc = qc;
  }
  return m;
};

/** QcReport.handmade made valid (a fit is required; the check's readings are optional and bounded). */
export const normalizeQcHandmade = (raw: unknown): QcHandmade | undefined => {
  if (!isObject(raw) || !isObject(raw.fit) || !finite(raw.fit.score)) return undefined;
  const unit = (v: unknown) => Math.round(Math.max(0, Math.min(1, v as number)) * 1000) / 1000;
  const FLAGS = ['too_polished', 'thin_lines', 'shading', 'off_palette', 'too_detailed'];
  const flags = Array.isArray(raw.fit.flags) ? [...new Set(raw.fit.flags.filter((f): f is import('./handmade/types.js').HandmadeFitFlag => typeof f === 'string' && FLAGS.includes(f)))] : [];
  const out: QcHandmade = { fit: { score: unit(raw.fit.score), flags } };
  if (finite(raw.sameHand)) out.sameHand = unit(raw.sameHand);
  if (Array.isArray(raw.drift)) {
    const drift = raw.drift.filter((d): d is string => typeof d === 'string' && !!d.trim()).map((d) => d.trim().slice(0, 160)).slice(0, 3);
    if (drift.length) out.drift = drift;
  }
  if (Array.isArray(raw.cast)) {
    const cast = raw.cast
      .filter((c): c is Record<string, unknown> => isObject(c) && typeof c.characterId === 'string' && !!c.characterId && c.characterId.length <= 64 && typeof c.matches === 'boolean')
      .slice(0, 12)
      .map((c) => ({ characterId: c.characterId as string, matches: c.matches as boolean, ...(typeof c.note === 'string' && c.note.trim() ? { note: c.note.trim().slice(0, 160) } : {}) }));
    if (cast.length) out.cast = cast;
  }
  return out;
};

/** QcReport.style made valid (a fit is required; the check's readings are optional and bounded; flag ids only). */
export const normalizeQcStyle = (raw: unknown): QcStyle | undefined => {
  if (!isObject(raw) || !isObject(raw.fit) || !finite(raw.fit.score)) return undefined;
  const unit = (v: unknown) => Math.round(Math.max(0, Math.min(1, v as number)) * 1000) / 1000;
  const flags = Array.isArray(raw.fit.flags) ? [...new Set(raw.fit.flags.filter((f): f is StyleFlag => typeof f === 'string' && (STYLE_FLAGS as readonly string[]).includes(f)))] : [];
  const out: QcStyle = { fit: { score: unit(raw.fit.score), flags } };
  if (finite(raw.sameHand)) out.sameHand = unit(raw.sameHand);
  if (Array.isArray(raw.drift)) {
    const drift = raw.drift.filter((d): d is string => typeof d === 'string' && !!d.trim()).map((d) => d.trim().slice(0, 160)).slice(0, 3);
    if (drift.length) out.drift = drift;
  }
  if (raw.borrowed === true) out.borrowed = true;
  return out;
};

/** A render's Ship 2 meta (current and history versions) made valid. Same history array when no version has any. */
const normalizeRenderShip2 = (r: RenderState): RenderState => {
  if (hasShip2Meta(r)) normalizeShip2Meta(r);
  if (r.history.some(hasShip2Meta)) r.history = r.history.map((v) => (hasShip2Meta(v) ? normalizeShip2Meta({ ...v }) : v));
  return r;
};

/** A panel's Ship 2 keys made valid (the panel is a fresh copy). */
const normalizePanelShip2 = (panel: Panel): Panel => {
  if (panel.frame !== undefined) {
    const frame = normalizePanelFrame(panel.frame);
    if (frame) panel.frame = frame;
    else delete panel.frame;
  }
  if (panel.direction !== undefined) {
    const direction = normalizePanelDirection(panel.direction);
    if (direction) panel.direction = direction;
    else delete panel.direction;
  }
  // VIS-1: only when present (an older panel stays exactly as it was).
  if (panel.userSet !== undefined) {
    const userSet = panelUserSetOf(panel.userSet);
    if (userSet) panel.userSet = userSet;
    else delete panel.userSet;
  }
  return panel;
};

/** A page's Ship 2 keys made valid (the page is a fresh copy). */
const PIN_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
/** One line, no control characters, ≤ PIN_LIMITS.text (shared by the client, normalize and the sanitizer). */
export const pinText = (v: unknown): string =>
  typeof v === 'string'
    ? v
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, PIN_LIMITS.text)
        .trim()
    : '';
/**
 * A page's pins as stored: well-formed ones only (an id, a centre on the page, the radius in bounds, the words on one
 * line), at most PIN_LIMITS.perPage, each id once; a panel that is gone is forgotten (the pin stays where it was).
 * Undefined when none is left. Pure and idempotent.
 */
export const normalizePagePins = (raw: unknown, panelIds?: readonly string[]): PagePin[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const out: PagePin[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (!isObject(v) || typeof v.id !== 'string' || !PIN_ID_RE.test(v.id) || seen.has(v.id)) continue;
    if (typeof v.x !== 'number' || typeof v.y !== 'number' || !Number.isFinite(v.x) || !Number.isFinite(v.y)) continue;
    const pin: PagePin = { id: v.id, x: clamp01(v.x), y: clamp01(v.y), text: pinText(v.text), at: typeof v.at === 'number' && Number.isFinite(v.at) ? v.at : 0 };
    if (typeof v.r === 'number' && Number.isFinite(v.r)) pin.r = Math.min(PIN_LIMITS.maxR, Math.max(PIN_LIMITS.minR, v.r));
    if (typeof v.panelId === 'string' && v.panelId && (!panelIds || panelIds.includes(v.panelId))) pin.panelId = v.panelId;
    if (typeof v.guide === 'string' && v.guide) pin.guide = v.guide;
    if (v.heard === true) pin.heard = true;
    if (typeof v.on === 'string' && v.on && v.on.length <= 512) pin.on = v.on;
    seen.add(v.id);
    out.push(pin);
    if (out.length >= PIN_LIMITS.perPage) break;
  }
  return out.length ? out : undefined;
};

const normalizePageShip2 = (page: Page): Page => {
  if (page.artMode !== undefined && page.artMode !== 'panels') delete page.artMode;
  if (page.frameStyle !== undefined) {
    const style = normalizeFrameStyle(page.frameStyle);
    if (style) page.frameStyle = style;
    else delete page.frameStyle;
  }
  if (page.layers !== undefined) {
    const layers = normalizePageLayers(page.layers);
    if (layers) page.layers = layers;
    else delete page.layers;
  }
  if (page.continuity !== undefined) {
    const continuity = normalizePageContinuity(page.continuity);
    if (continuity) page.continuity = continuity;
    else delete page.continuity;
  }
  // Pro Edit (PE-0): motion, only when present (old pages unchanged).
  if (page.motion !== undefined) {
    const motion = normalizePageMotion(page.motion);
    if (motion) page.motion = motion;
    else delete page.motion;
  }
  if (page.balloons.some((b) => isObject(b) && ('rot' in b || 'minH' in b))) page.balloons = page.balloons.map(normalizeBalloonShip2);
  // Point and say (VIS-3): only when present (old pages unchanged).
  if (page.pins !== undefined) {
    const pins = normalizePagePins(page.pins, page.panels.map((p) => p.id));
    if (pins) page.pins = pins;
    else delete page.pins;
  }
  if (page.guides !== undefined) {
    const guides = asArray<GuideRef>(page.guides).filter((g) => isObject(g) && typeof g.path === 'string' && !!g.path && (g.guide === 'pose' || g.guide === 'object'));
    if (guides.length) page.guides = guides.slice(0, PIN_LIMITS.guidesPerPage);
    else delete page.guides;
  }
  // Composed pages (LAY-1): only when present (old pages unchanged).
  if (page.composition !== undefined) {
    const composition = normalizePageComposition(page.composition, page.panels.length, page.panels.map((p) => p.id));
    if (composition) page.composition = composition;
    else delete page.composition;
  }
  return page;
};

/** A catalog id's shape (the catalog itself is checked where ids arrive: the sanitizer, the tools, the draft). */
const COMPOSITION_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

const SHAPE_KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const round4n = (v: number) => Math.round(v * 10000) / 10000;

/** A convex polygon (3–COMPOSE_LIMITS.polyPoints points in 0..1), or undefined. Points keep their order. */
const normalizeCellShape = (raw: unknown): CellShape | undefined => {
  if (!isObject(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (r.kind === 'ellipse') return { kind: 'ellipse' };
  if (r.kind !== 'poly' || !Array.isArray(r.pts)) return undefined;
  const pts = r.pts;
  if (pts.length % 2 !== 0 || pts.length < 6 || pts.length > 2 * COMPOSE_LIMITS.polyPoints) return undefined;
  if (!pts.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)) return undefined;
  const xy = (pts as number[]).map(round4n);
  // Convex: every turn has the same sign (collinear turns allowed), and the polygon has area.
  const n = xy.length / 2;
  let sign = 0;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = [xy[2 * i], xy[2 * i + 1]];
    const [bx, by] = [xy[(2 * i + 2) % xy.length], xy[(2 * i + 3) % xy.length]];
    const [cx, cy] = [xy[(2 * i + 4) % xy.length], xy[(2 * i + 5) % xy.length]];
    const turn = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    area += ax * by - bx * ay;
    if (Math.abs(turn) < 1e-9) continue;
    const s = Math.sign(turn);
    if (sign && s !== sign) return undefined;
    sign = s;
  }
  if (Math.abs(area) / 2 < 0.05) return undefined;
  return { kind: 'poly', pts: xy };
};

/** Per-panel values kept only for this page's panels (in panel order), or any safe key when the ids are not known. */
const perPanel = <T>(raw: unknown, panelIds: readonly string[] | undefined, read: (v: unknown) => T | undefined): Record<string, T> | undefined => {
  if (!isObject(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const keys = panelIds ? panelIds.filter((id) => Object.prototype.hasOwnProperty.call(src, id)) : Object.keys(src).filter((k) => SHAPE_KEY_RE.test(k));
  const out: Record<string, T> = {};
  for (const k of keys.slice(0, EDITOR_LIMITS.maxCuts)) {
    const v = read(src[k]);
    if (v !== undefined) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
};

/**
 * A page's composition kept or dropped whole: a well-formed id, v 1, by director or person; a known beat; params
 * clamped (split 0.3–0.7, hero a panel of this page, mirror only true). LAY-2 shapes / edges / shadow
 * kept per panel id (convex polygons, known edge words, a clamped #rrggbb shadow). Idempotent; unknown keys go.
 */
export const normalizePageComposition = (raw: unknown, panels: number, panelIds?: readonly string[]): PageComposition | undefined => {
  if (!isObject(raw)) return undefined;
  const { id, by, beat, params, shapes, edges, shadow, plain } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || !COMPOSITION_ID_RE.test(id) || (by !== 'director' && by !== 'person')) return undefined;
  const out: PageComposition = { id, v: 1, by };
  if (isOneOf(LAYOUT_BEATS, beat)) out.beat = beat;
  if (isObject(params)) {
    const p = params as Record<string, unknown>;
    const next: CompositionParams = {};
    if (typeof p.split === 'number' && Number.isFinite(p.split)) next.split = Math.round(Math.min(0.7, Math.max(0.3, p.split)) * 100) / 100;
    if (p.mirror === true) next.mirror = true;
    if (typeof p.hero === 'number' && Number.isInteger(p.hero) && p.hero >= 1 && p.hero <= Math.max(1, panels)) next.hero = p.hero;
    if (typeof p.space === 'number' && Number.isFinite(p.space) && p.space > 0) next.space = Math.round(Math.min(COMPOSE_LIMITS.spaceMax, p.space) * 1000) / 1000;
    if (Object.keys(next).length) out.params = next;
  }
  // LAY-2: a cells composition's shapes, edges and shadow (numbers, known words and panel ids only).
  const shaped = perPanel(shapes, panelIds, normalizeCellShape);
  if (shaped) out.shapes = shaped;
  const edged = perPanel(edges, panelIds, (v) => (isOneOf(CELL_EDGES, v) && v !== 'straight' ? v : undefined));
  if (edged) out.edges = edged;
  if (isObject(shadow)) {
    const sh = shadow as Record<string, unknown>;
    const lim = COMPOSE_LIMITS.shadowMax;
    const okN = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    if (okN(sh.dx) && okN(sh.dy) && typeof sh.color === 'string' && HEX_COLOR_RE.test(sh.color) && (sh.dx !== 0 || sh.dy !== 0)) {
      out.shadow = { dx: round4n(Math.max(-lim, Math.min(lim, sh.dx))), dy: round4n(Math.max(-lim, Math.min(lim, sh.dy))), color: sh.color.toLowerCase() };
    }
  }
  if (plain === true) out.plain = true;
  return out;
};

/**
 * LAY-4: a page design kept only as catalog ids and known words (a stored design is never free text; unknown keys
 * go). An unknown id drops the whole design (the page is then shown as drawn). Idempotent.
 */
export const normalizePageDesign = (raw: unknown): PageDesign | undefined => {
  if (!isObject(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  if (!isOneOf(PAGE_DESIGN_IDS, r.id)) return undefined;
  const out: PageDesign = { id: r.id };
  if (isOneOf(PAPER_IDS, r.paper)) out.paper = r.paper;
  if (typeof r.grain === 'boolean') out.grain = r.grain;
  if (isOneOf(DESIGN_WORDS, r.words)) out.words = r.words;
  if (isOneOf(DESIGN_TYPES, r.type)) out.type = r.type;
  if (isOneOf(DESIGN_FRAMES, r.frames)) out.frames = r.frames;
  if (isOneOf(DESIGN_FOLIOS, r.folio)) out.folio = r.folio;
  if (isOneOf(DESIGN_HEADS, r.head)) out.head = r.head;
  if (isOneOf(BASE_LETTERING_PRESET_IDS, r.letteringBefore)) out.letteringBefore = r.letteringBefore;
  return out;
};

/** The format's layout family and variety kept only when known (absent stays absent: older comics are unchanged). */
const normalizeFormatLayout = (format: Format): Format => {
  const shaped = format.storyShape !== undefined || format.storyShapeBy !== undefined || format.pageCountBy !== undefined;
  if (format.layoutFamily === undefined && format.layoutVariety === undefined && !shaped) return format;
  const next: Format = { ...format };
  if (!isOneOf(STORY_SHAPE_IDS, next.storyShape)) delete next.storyShape;
  if (next.storyShapeBy !== 'person' || !next.storyShape) delete next.storyShapeBy;
  if (next.pageCountBy !== 'person') delete next.pageCountBy;
  if (!isOneOf(LAYOUT_FAMILY_IDS, next.layoutFamily)) delete next.layoutFamily;
  if (!isOneOf(LAYOUT_VARIETIES, next.layoutVariety)) delete next.layoutVariety;
  return next;
};

const normalizeLine = (l: Line): Line => {
  if (l.style === undefined && l.lang === undefined && l.noTranslate === undefined && l.styleId === undefined && l.src === undefined) return l; // identity
  const next: Line = { ...l }; // key order kept
  // Load: a newer build's Pro lettering is kept (structurally checked) so a rollback never strips it; resolveLetterStyle
  // draws only what this build knows. Client patches go through the same sanitizer WITHOUT the option.
  const style = sanitizeLetterStylePatch(l.style, { keepStoredPro: true });
  if (style) next.style = style;
  else delete next.style;
  if (typeof l.lang !== 'string' || !l.lang) delete next.lang;
  if (l.noTranslate !== true) delete next.noTranslate;
  // A named style reference (agent-editor plan §3 C7): a short id; whether it names a saved style is the sanitizer's check.
  if (typeof l.styleId !== 'string' || !l.styleId || l.styleId.length > 64) delete next.styleId;
  if (l.src !== undefined) {
    const src = lineSrcOf(l.src);
    if (src) next.src = src;
    else delete next.src;
  }
  return next;
};

/** Extracted from the existing pages mapper + v5 fields. */
export const normalizePage = (p: Page, i: number): Page => {
  const page: Page = {
    ...p,
    n: typeof p.n === 'number' ? p.n : i + 1,
    summary: p.summary || '',
    layout: p.layout || '',
    panels: asArray<Panel>(p.panels).map((panel, j) =>
      normalizePanelShip2({
        ...panel,
        n: typeof panel.n === 'number' ? panel.n : j + 1,
        size: panel.size || 'medium',
        shot: panel.shot || 'medium',
        action: panel.action || '',
        castIds: asArray<string>(panel.castIds),
        lines: asArray<Line>(panel.lines).map(normalizeLine)
      })
    ),
    render: asRender(p.render),
    balloons: asArray<Balloon>(p.balloons)
  };
  if (typeof page.chapterTitle === 'string' && page.chapterTitle.trim()) {
    page.chapterTitle = page.chapterTitle.trim().slice(0, DOC_LIMITS.chapterTitleChars);
  } else delete page.chapterTitle;
  // PUB-4: absent stays absent (older pages deep-equal); a note is one clean paragraph of ≤ 280 characters.
  if (page.readerNote !== undefined) {
    const note = normalizeReaderNote(page.readerNote);
    if (note) page.readerNote = note;
    else delete page.readerNote;
  }
  return normalizePageShip2(page); // Ship 2 (frames, layers, continuity, balloon rot/minH): only when present
};

/** Stable sort by (n, original index) then n = i+1. Idempotent; repairs gaps/duplicates; n is never hashed. */
export const renumberPages = (pages: Page[]): Page[] =>
  pages
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.n - b.p.n || a.i - b.i)
    .map(({ p }, i) => (p.n === i + 1 ? p : { ...p, n: i + 1 }));

/** The Director-draft actions and a plan of work's Approve / Not now: only their own controls send them (the draft
 *  control, the draft_offer card, the work_plan card), never a chip or a fix the director wrote. */
const DRAFT_CARD_ACTION_TYPES: ReadonlySet<string> = new Set([
  'start_director_draft', 'take_over_director_draft', 'decline_draft_offer', 'approve_work_plan', 'decline_work_plan',
  // The "While it draws" card's own Skip, and a question's own "Not now".
  'skip_finishing', 'close_question'
]);

/** Exactly ONE (or none) of say | action | client, and a non-empty label. */
export const isValidNextStep = (s: unknown): s is NextStep =>
  isObject(s) &&
  typeof s.label === 'string' &&
  !!s.label.trim() &&
  !(isObject(s.action) && typeof s.action.type === 'string' && DRAFT_CARD_ACTION_TYPES.has(s.action.type)) &&
  [s.say !== undefined, s.action !== undefined, s.client !== undefined].filter(Boolean).length <= 1;

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const lockId = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() && v.length <= LOCK_ID_MAX ? v : undefined);

/** A well-formed ImageModelChange or undefined (quotedUsd clamped at 0; a negative quote is not a quote). */
export const normalizeImageModelChange = (value: unknown): ImageModelChange | undefined => {
  if (!isObject(value)) return undefined;
  const from = lockId(value.from);
  const to = lockId(value.to);
  if (!from || !to || !isFiniteNum(value.at)) return undefined;
  if (!REDRAW_SCOPES.includes(value.redraw as RedrawScope)) return undefined;
  const quotedUsd = isFiniteNum(value.quotedUsd) ? Math.max(0, value.quotedUsd) : 0;
  return { from, to, at: value.at, redraw: value.redraw as RedrawScope, quotedUsd };
};

/**
 * A well-formed ImageModelLock or undefined. Keeps the lock even when the registry no longer lists its
 * id (a comic is never re-pointed on read); drops malformed changes and keeps the newest
 * DOC_LIMITS.modelChanges. Idempotent; null optional fields (the wire turns undefined into null) are dropped.
 */
export const normalizeImageModelLock = (value: unknown): ImageModelLock | undefined => {
  if (!isObject(value)) return undefined;
  const modelId = lockId(value.modelId);
  if (!modelId || !isFiniteNum(value.lockedAt)) return undefined;
  if (!LOCK_ORIGINS.includes(value.origin as ImageModelLock['origin'])) return undefined;
  const out: ImageModelLock = { modelId, lockedAt: value.lockedAt, origin: value.origin as ImageModelLock['origin'] };
  const providerModel = lockId(value.providerModel);
  if (providerModel) out.providerModel = providerModel;
  const canonicalSlug = lockId(value.canonicalSlug);
  if (canonicalSlug) out.canonicalSlug = canonicalSlug;
  if (Array.isArray(value.changes)) {
    const changes = value.changes.map(normalizeImageModelChange).filter((c): c is ImageModelChange => !!c).slice(0, DOC_LIMITS.modelChanges);
    if (changes.length) out.changes = changes;
  }
  return out;
};

/** A StudioAction type name the server knows (spend or not). */
const isStudioActionType = (type: unknown): type is string => typeof type === 'string' && !DRAFT_CARD_ACTION_TYPES.has(type) && (SPEND_ACTION_TYPES.has(type) || NON_SPEND_ACTION_TYPES.has(type));

/**
 * A well-formed `model_outage` card (malformed options dropped; no valid option → undefined). A `blockedAction`
 * whose `type` is not a StudioAction type is dropped (the card stays): the client re-sends it as the "wait and
 * retry" action, and the server validates the full action on receipt like every other action. `origin` and
 * `chargedUsd` are kept only when valid (an invalid one is dropped, so the card makes no money claim).
 */
export const normalizeOutageCard = (value: unknown): Extract<Card, { type: 'model_outage' }> | undefined => {
  if (!isObject(value) || value.type !== 'model_outage') return undefined;
  if (typeof value.id !== 'string' || !value.id || typeof value.modelId !== 'string' || !value.modelId) return undefined;
  const options = (Array.isArray(value.options) ? value.options : []).map(normalizeOutageOption).filter((o): o is OutageOption => !!o);
  if (!options.length) return undefined;
  const out: Extract<Card, { type: 'model_outage' }> = { type: 'model_outage', id: value.id, modelId: value.modelId, options };
  if (isObject(value.blockedAction) && isStudioActionType(value.blockedAction.type)) out.blockedAction = value.blockedAction as never;
  if (value.origin === 'preflight' || value.origin === 'mid_run') out.origin = value.origin;
  if (typeof value.chargedUsd === 'number' && Number.isFinite(value.chargedUsd) && value.chargedUsd >= 0) out.chargedUsd = value.chargedUsd;
  // A wait needs something to re-send: without a blockedAction it is dropped (an older or broken card stays as it was).
  const wait = out.blockedAction ? normalizeOutageWait(value.wait) : undefined;
  if (wait) out.wait = wait;
  return out;
};

/** At most this many fix chips on one notice card (free first). */
export const NOTICE_FIXES_MAX = 4;
const NOTICE_FIX_LABEL_MAX = 80;

const isNoticeFix = (f: unknown): f is NoticeFix =>
  isObject(f) &&
  typeof f.label === 'string' &&
  !!f.label.trim() &&
  f.label.length <= NOTICE_FIX_LABEL_MAX &&
  typeof f.free === 'boolean' &&
  isObject(f.action) &&
  isStudioActionType(f.action.type);

/**
 * A notice card's fix chips, validated: entries without a label, a free flag or an action of a known StudioAction
 * type are dropped, at most NOTICE_FIXES_MAX are kept, and none at all drops the key. Returns the SAME card when it
 * is already well-formed (the server validates the full action again when a chip is tapped, like every action).
 */
export const normalizeNoticeCard = (card: Extract<Card, { type: 'notice' }>): Extract<Card, { type: 'notice' }> => {
  if (card.fixes === undefined) return card;
  const fixes = Array.isArray(card.fixes) ? card.fixes.filter(isNoticeFix).slice(0, NOTICE_FIXES_MAX) : [];
  if (Array.isArray(card.fixes) && fixes.length === card.fixes.length) return card;
  const out = { ...card };
  if (fixes.length) out.fixes = fixes;
  else delete out.fixes;
  return out;
};

const clipStr = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const optId = (v: unknown): string | undefined => (typeof v === 'string' && v && v.length <= 80 ? v : undefined);
const isOpLike = (op: unknown): op is import('./ops.js').DocOp => isObject(op) && typeof op.op === 'string';

/**
 * A stored conflict card, well-formed (agent-editor plan §3 A3): items with an id, a where-label and both versions; at most
 * CONFLICT_LIMITS ops (each an object naming its op — the server re-sanitizes them against the live doc on resolve).
 * An item's op list is kept WHOLE or not at all: one that is over the per-item cap or the card's remaining budget, or
 * holds anything that is not an op, becomes `proposed: []` + `tooBig`, so "Use the director's" can never apply half an
 * edit. Items past CONFLICT_LIMITS.items add to `more`. Undefined when nothing usable is left; the SAME object when
 * already clean (old docs stay identical).
 */
export const normalizeConflictCard = (value: unknown): ConflictCard | undefined => {
  if (!isObject(value) || value.type !== 'conflict' || typeof value.id !== 'string' || !value.id) return undefined;
  if (!Array.isArray(value.items)) return undefined;
  let budget: number = CONFLICT_LIMITS.ops;
  const items: ConflictItem[] = [];
  for (const raw of value.items.slice(0, CONFLICT_LIMITS.items)) {
    if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id || !isObject(raw.where) || typeof raw.where.label !== 'string') continue;
    const where: ConflictWhere = { label: clipStr(raw.where.label, CONFLICT_LIMITS.labelChars) };
    for (const key of ['pageId', 'panelId', 'lineId'] as const) {
      const id = optId(raw.where[key]);
      if (id) where[key] = id;
    }
    const list: unknown[] = Array.isArray(raw.proposed) ? raw.proposed : [];
    const whole = raw.tooBig !== true && list.length <= Math.min(CONFLICT_LIMITS.opsPerItem, budget) && list.every(isOpLike);
    const item: ConflictItem = {
      id: raw.id,
      where,
      mine: clipStr(raw.mine, CONFLICT_LIMITS.textChars),
      theirs: clipStr(raw.theirs, CONFLICT_LIMITS.textChars),
      proposed: whole ? (list as import('./ops.js').DocOp[]) : []
    };
    if (whole) budget -= list.length;
    else item.tooBig = true;
    if (raw.resolved === 'mine' || raw.resolved === 'theirs') item.resolved = raw.resolved;
    items.push(item);
  }
  if (!items.length) return undefined;
  const stored = typeof value.more === 'number' && Number.isInteger(value.more) && value.more > 0 ? value.more : 0;
  const more = stored + Math.max(0, value.items.length - CONFLICT_LIMITS.items);
  const next: ConflictCard = { type: 'conflict', id: value.id, items };
  if (more) next.more = more;
  return stableStringify(next) === stableStringify(value) ? (value as unknown as ConflictCard) : next;
};

// ── Plan of work: stored shapes ─────────────────────────────────────────────

/** A plan of work holds at most this many steps; a label at most this many characters. */
export const WORK_PLAN_LIMITS = { steps: 12, labelChars: 80, idChars: 64 } as const;
const WORK_STEP_STATUSES: readonly WorkStepStatus[] = ['todo', 'running', 'done', 'failed'];
const WORK_PLAN_STATUSES: readonly WorkPlanStatus[] = ['proposed', 'running', 'paused', 'done', 'declined', 'replaced'];
const WORK_PLAN_STOPS: readonly WorkPlanStopReason[] = ['grew', 'price', 'credit', 'budget', 'checkpoint', 'stopped', 'failed', 'style_check'];
const workId = (v: unknown): string | undefined => (typeof v === 'string' && v && v.length <= WORK_PLAN_LIMITS.idChars ? v : undefined);
const workUsd = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

/** The most extra items a row's at-most may cover. */
export const WORK_STEP_ROOM_MAX = 2;

/** One stored step, or undefined when it is malformed. */
const normalizeWorkStep = (v: unknown): WorkStep | undefined => {
  if (!isObject(v)) return undefined;
  const id = workId(v.id);
  const usd = workUsd(v.usd);
  if (!id || usd === undefined || !WORK_STEP_KINDS.includes(v.kind as WorkStepKind)) return undefined;
  if (typeof v.label !== 'string' || !v.label.trim()) return undefined;
  const step: WorkStep = {
    id,
    kind: v.kind as WorkStepKind,
    label: v.label.trim().slice(0, WORK_PLAN_LIMITS.labelChars),
    usd,
    status: WORK_STEP_STATUSES.includes(v.status as WorkStepStatus) ? (v.status as WorkStepStatus) : 'todo'
  };
  if (typeof v.count === 'number' && Number.isInteger(v.count) && v.count >= 0) step.count = v.count;
  const max = workUsd(v.maxUsd);
  if (max !== undefined && max > usd) step.maxUsd = max;
  if (v.checkpoint === true) step.checkpoint = true;
  const spent = workUsd(v.spentUsd);
  if (spent !== undefined) step.spentUsd = spent;
  if (typeof v.room === 'number' && Number.isInteger(v.room) && v.room >= 1 && v.room <= WORK_STEP_ROOM_MAX) step.room = v.room;
  return step;
};

const normalizeWorkSteps = (v: unknown): WorkStep[] | undefined => {
  if (!Array.isArray(v) || !v.length || v.length > WORK_PLAN_LIMITS.steps) return undefined;
  const steps = v.map(normalizeWorkStep);
  if (steps.some((s) => !s)) return undefined;
  const ids = new Set(steps.map((s) => s!.id));
  return ids.size === steps.length ? (steps as WorkStep[]) : undefined;
};

/** A stored plan of work, or undefined when it is malformed (it is dropped, never repaired by guessing). */
export const normalizeWorkPlan = (v: unknown): WorkPlan | undefined => {
  if (!isObject(v)) return undefined;
  const id = workId(v.id);
  const steps = normalizeWorkSteps(v.steps);
  if (!id || !steps || !WORK_PLAN_KINDS.includes(v.kind as WorkPlanKind) || !WORK_PLAN_STATUSES.includes(v.status as WorkPlanStatus)) return undefined;
  if (typeof v.createdAt !== 'number' || !Number.isFinite(v.createdAt)) return undefined;
  const plan: WorkPlan = { id, kind: v.kind as WorkPlanKind, status: v.status as WorkPlanStatus, steps, createdAt: v.createdAt };
  const cardId = workId(v.cardId);
  if (cardId) plan.cardId = cardId;
  const approved = workUsd(v.approvedUsd);
  if (approved !== undefined) plan.approvedUsd = approved;
  const ceiling = workUsd(v.ceiling);
  if (ceiling !== undefined) plan.ceiling = ceiling;
  if (typeof v.approvedAt === 'number' && Number.isFinite(v.approvedAt)) plan.approvedAt = v.approvedAt;
  if (isObject(v.stop) && WORK_PLAN_STOPS.includes(v.stop.reason as WorkPlanStopReason) && typeof v.stop.at === 'number' && Number.isFinite(v.stop.at)) {
    const stepId = workId(v.stop.stepId);
    plan.stop = { reason: v.stop.reason as WorkPlanStopReason, at: v.stop.at, ...(stepId ? { stepId } : {}) };
  }
  if (isObject(v.left)) {
    const pct = typeof v.left.pct === 'number' && Number.isFinite(v.left.pct) ? Math.max(0, Math.min(100, v.left.pct)) : undefined;
    const usd = workUsd(v.left.usd);
    if (pct !== undefined) plan.left = { pct };
    else if (usd !== undefined) plan.left = { usd };
  }
  if (isObject(v.short)) {
    const fits = v.short.fits;
    plan.short = typeof fits === 'number' && Number.isInteger(fits) && fits >= 1 && fits <= DOC_LIMITS.pages ? { fits } : {};
  }
  if (isObject(v.was)) {
    // Words only: a value this version does not know is dropped, and the offer stays as it is.
    const usd = workUsd(v.was.usd);
    const n = v.was.n;
    if (usd !== undefined && WORK_PLAN_WAS.includes(v.was.reason as WorkPlanWasReason)) {
      plan.was = { usd, reason: v.was.reason as WorkPlanWasReason, ...(typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 999 ? { n } : {}) };
    }
  }
  return plan;
};

/** A stored work_plan card, or undefined when it is malformed (the card is dropped). */
export const normalizeWorkPlanCard = (v: unknown): WorkPlanCard | undefined => {
  if (!isObject(v) || v.type !== 'work_plan') return undefined;
  const id = workId(v.id);
  const planId = workId(v.planId);
  const steps = normalizeWorkSteps(v.steps);
  if (!id || !planId || !steps || !WORK_PLAN_KINDS.includes(v.kind as WorkPlanKind)) return undefined;
  const card: WorkPlanCard = { type: 'work_plan', id, planId, kind: v.kind as WorkPlanKind, steps };
  if (WORK_PLAN_CARD_CLOSED.includes(v.closed as WorkPlanCardClosed)) card.closed = v.closed as WorkPlanCardClosed;
  return card;
};

/** The owners a picture may be adopted into (library_use): the look, a character or a place. */
export const isAdoptOwner = (v: unknown): v is RefOwner =>
  isObject(v) && (v.kind === 'style' || ((v.kind === 'character' || v.kind === 'place') && typeof v.id === 'string' && !!v.id && v.id.length <= 80));

/** A choice action a Picked card may carry: use_preset, a patch of CHOICE_PATCH_OPS only, or a free library_use. Never a spend. */
export const isChoiceAction = (v: unknown): v is ChoiceAction => {
  if (!isObject(v) || typeof v.type !== 'string' || SPEND_ACTION_TYPES.has(v.type)) return false;
  if (v.type === 'use_preset') return typeof v.presetId === 'string' && !!v.presetId.trim();
  if (v.type === 'library_use') {
    return typeof v.itemId === 'string' && !!v.itemId && v.itemId.length <= 600 && (v.to === undefined || isAdoptOwner(v.to)) && (v.role === undefined || v.role === 'sample' || v.role === 'inspiration');
  }
  if (v.type !== 'patch' || !Array.isArray(v.ops) || !v.ops.length || v.ops.length > 24) return false;
  return v.ops.every((op) => isObject(op) && typeof op.op === 'string' && CHOICE_PATCH_OPS.has(op.op));
};

const OPTION_V2_KEYS = ['action', 'consequence', 'recommended'] as const;

/** An 'original' option picture (STY-5): a Studio Original's look by its kit key (the client shows nothing for a key
 *  it has no kit for). */
export const isOriginalVisual = (v: unknown): v is Extract<OptionVisual, { kind: 'original' }> =>
  isObject(v) && v.kind === 'original' && typeof v.key === 'string' && /^[a-z][a-z-]{1,30}$/.test(v.key);

/** An 'image' option picture with a path, a known source, and (from another comic) that comic's id. */
export const isImageVisual = (v: unknown): v is Extract<OptionVisual, { kind: 'image' }> =>
  isObject(v) && v.kind === 'image' && typeof v.path === 'string' && !!v.path && v.path.length <= 400 && OPTION_IMAGE_FROM.includes(v.from as OptionImageFrom) &&
  (v.from !== 'comic' || (typeof v.projectId === 'string' && !!v.projectId && v.projectId.length <= 80));

/**
 * An options card with the KID-2 fields checked: a choice's action is dropped unless it is a free ChoiceAction (a spend
 * injected into a stored card never survives a read), a consequence is one trimmed line, only the first `recommended`
 * stays, `blocking` is only ever false, `picked` names one of its choices. Returns the SAME card when nothing changed.
 */
export const normalizeOptionsCard = (card: Extract<Card, { type: 'options' }>): Extract<Card, { type: 'options' }> => {
  const raw = card as unknown as Record<string, unknown>;
  const choices = Array.isArray(card.choices) ? card.choices : [];
  const touched = raw.blocking !== undefined || raw.picked !== undefined || raw.about !== undefined || choices.some((c) => isObject(c) && (OPTION_V2_KEYS.some((k) => (c as unknown as Record<string, unknown>)[k] !== undefined) || (isObject(c.visual) && (c.visual.kind === 'image' || c.visual.kind === 'original'))));
  if (!touched) return card;
  let recommended = false;
  const nextChoices = choices.map((c) => {
    if (!isObject(c)) return c;
    const out: OptionChoice = { ...c };
    if (out.action !== undefined && !isChoiceAction(out.action)) delete out.action;
    if (out.consequence !== undefined) {
      const line = typeof out.consequence === 'string' ? out.consequence.replace(/\s+/g, ' ').trim().slice(0, OPTION_LIMITS.consequence) : '';
      if (line) out.consequence = line;
      else delete out.consequence;
    }
    if (out.recommended !== undefined) {
      if ((out.recommended as unknown) === true && !recommended) recommended = true;
      else delete out.recommended;
    }
    if (out.visual && (out.visual as { kind?: unknown }).kind === 'drawing' && !(typeof (out.visual as { path?: unknown }).path === 'string' && (out.visual as { path: string }).path)) delete out.visual;
    if (out.visual && (out.visual as { kind?: unknown }).kind === 'image' && !isImageVisual(out.visual)) delete out.visual;
    if (out.visual && (out.visual as { kind?: unknown }).kind === 'original' && !isOriginalVisual(out.visual)) delete out.visual;
    return out;
  });
  const next: Extract<Card, { type: 'options' }> = { ...card, choices: nextChoices };
  if (next.blocking !== undefined && (next.blocking as unknown) !== false) delete next.blocking;
  if (next.picked !== undefined && !(typeof next.picked === 'string' && nextChoices.some((c) => isObject(c) && c.id === next.picked))) delete next.picked;
  if (next.about !== undefined) {
    const about = typeof next.about === 'string' ? next.about.trim().toLowerCase().slice(0, OPTION_LIMITS.about) : '';
    if (about) next.about = about;
    else delete next.about;
  }
  return stableStringify(next) === stableStringify(card) ? card : next;
};

/** A "While it draws" card keeps only its own fields: up to three title ideas (strings, ≤ 60 characters), a blurb
 *  within the back cover's limit, and the Skip stamp. Malformed (no id): dropped. */
const normalizeFinishingCard = (card: Record<string, unknown>): FinishingCard | null => {
  if (typeof card.id !== 'string' || !card.id) return null;
  const titles = (Array.isArray(card.titles) ? card.titles : [])
    .filter((t): t is string => typeof t === 'string')
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter((t) => t && t.length <= 60)
    .slice(0, 3);
  const blurb = typeof card.blurb === 'string' ? card.blurb.trim().slice(0, DOC_LIMITS.bookBlurbChars) : '';
  return {
    type: 'finishing',
    id: card.id,
    ...(titles.length ? { titles } : {}),
    ...(blurb ? { blurb } : {}),
    ...(card.skipped === true ? { skipped: true as const } : {})
  };
};

/** Cards of a message: `model_outage` cards are validated (dropped when malformed), notice fix chips are validated and
 *  conflict, credit, research and work_plan cards are validated; every other card is kept
 *  exactly as stored (their renderers read live doc state). Returns the SAME array when nothing changed. */
const normalizeCards = (cards: unknown): Card[] | undefined => {
  if (!Array.isArray(cards)) return undefined;
  let changed = false;
  const out: Card[] = [];
  for (const card of cards as Card[]) {
    if (isObject(card) && card.type === 'model_outage') {
      const next = normalizeOutageCard(card);
      if (!next) {
        changed = true;
        continue;
      }
      out.push(next);
      if (JSON.stringify(next) !== JSON.stringify(card)) changed = true;
    } else if (isObject(card) && card.type === 'notice' && (card as { fixes?: unknown }).fixes !== undefined) {
      const next = normalizeNoticeCard(card);
      if (next !== card) changed = true;
      out.push(next);
    } else if (isObject(card) && (card as { type?: unknown }).type === 'conflict') {
      const next = normalizeConflictCard(card);
      if ((next as unknown) !== card) changed = true;
      if (next) out.push(next);
    } else if (isObject(card) && (card as { type?: unknown }).type === 'credit') {
      const next = normalizeCreditCard(card);
      if (!next) {
        changed = true;
        continue;
      }
      if (stableStringify(next) !== stableStringify(card)) changed = true;
      out.push(next);
    } else if (isObject(card) && (card as { type?: unknown }).type === 'work_plan') {
      const next = normalizeWorkPlanCard(card);
      if (!next) {
        changed = true;
        continue;
      }
      if (stableStringify(next) !== stableStringify(card)) changed = true;
      out.push(next);
    } else if (isObject(card) && (card as { type?: unknown }).type === 'source_note') {
      const next = normalizeSourceNoteCard(card);
      if (!next) {
        changed = true;
        continue;
      }
      if (stableStringify(next) !== stableStringify(card)) changed = true;
      out.push(next);
    } else if (isObject(card) && (card as { type?: unknown }).type === 'change') {
      const next = normalizeChangeCard(card);
      if (!next) {
        changed = true;
        continue;
      }
      if (stableStringify(next) !== stableStringify(card)) changed = true;
      out.push(next);
    } else if (isObject(card) && ['structure_change', 'variations', 'ideas', 'review'].includes((card as { type: string }).type)) {
      const next = normalizeStructureCard(card) ?? normalizeVariationsCard(card) ?? normalizeIdeasCard(card) ?? normalizeReviewCard(card);
      if (!next) {
        changed = true;
        continue;
      }
      if (stableStringify(next) !== stableStringify(card)) changed = true;
      out.push(next);
    } else if (isObject(card) && (card as { type?: unknown }).type === 'finishing') {
      const next = normalizeFinishingCard(card as Record<string, unknown>);
      if (!next) {
        changed = true;
        continue;
      }
      if (stableStringify(next) !== stableStringify(card)) changed = true;
      out.push(next);
    } else if (isObject(card) && card.type === 'options') {
      const next = normalizeOptionsCard(card);
      if (next !== card) changed = true;
      out.push(next);
    } else if (isObject(card) && card.type === 'research') {
      const results = normalizeComicResearch(card.results);
      if (typeof card.id !== 'string' || !card.id || typeof card.query !== 'string' || !card.query.trim() || !results) {
        changed = true;
        continue;
      }
      const next: Card = { type: 'research', id: card.id, query: card.query.trim().slice(0, 120), results };
      if (stableStringify(next) !== stableStringify(card)) changed = true;
      out.push(next);
    } else out.push(card);
  }
  return changed ? out : (cards as Card[]);
};

const normalizeMsg = (m: Msg): Msg => {
  const msg: Msg = { ...m };
  if (m.attachments !== undefined) msg.attachments = normalizeRefs(m.attachments);
  if (m.cards !== undefined) {
    const cards = normalizeCards(m.cards);
    if (cards === undefined) delete msg.cards;
    else if (cards !== m.cards) msg.cards = cards;
  }
  if (m.nextSteps !== undefined) {
    const steps = asArray<NextStep>(m.nextSteps).filter(isValidNextStep).slice(0, DOC_LIMITS.nextSteps);
    if (steps.length) msg.nextSteps = steps;
    else delete msg.nextSteps;
  }
  if (m.more !== undefined && (typeof m.more !== 'string' || !m.more.trim())) delete msg.more;
  if (m.receipt !== undefined) {
    const receipt = normalizeReceipt(m.receipt);
    if (receipt) msg.receipt = receipt;
    else delete msg.receipt;
  }
  if (m.noticed !== undefined && !noteKeyOf(m.noticed)) delete msg.noticed;
  return msg;
};

/** The §3.3 running totals of a stored spend, kept only when well-formed and non-empty (legacy docs stay as is). */
const normalizeSpendTotals = (spend: Partial<Spend>): Pick<Spend, 'byModel' | 'byTarget' | 'failed'> => {
  const out: Pick<Spend, 'byModel' | 'byTarget' | 'failed'> = {};
  if (isObject(spend.byModel)) {
    const byModel: Record<string, SpendModelTotal> = {};
    for (const [id, t] of Object.entries(spend.byModel)) {
      if (!id || !isObject(t) || !isFiniteNum(t.usd) || !isFiniteNum(t.images) || !isFiniteNum(t.failed)) continue;
      byModel[id] = { usd: t.usd, images: t.images, failed: t.failed };
    }
    if (Object.keys(byModel).length) out.byModel = byModel;
  }
  if (isObject(spend.byTarget)) {
    const byTarget: Record<string, number> = {};
    for (const [key, usd] of Object.entries(spend.byTarget)) if (key && isFiniteNum(usd)) byTarget[key] = usd;
    if (Object.keys(byTarget).length) out.byTarget = byTarget;
  }
  if (isObject(spend.failed) && isFiniteNum(spend.failed.count) && spend.failed.count > 0 && isFiniteNum(spend.failed.usd)) {
    out.failed = { count: spend.failed.count, usd: spend.failed.usd };
  }
  return out;
};

/** Validate book settings (also used by the `book` op). */
export const pickBook = (raw: unknown): BookSettings => {
  const b = isObject(raw) ? raw : {};
  return {
    titlePage: typeof b.titlePage === 'boolean' ? b.titlePage : DEFAULT_BOOK.titlePage,
    endPage: typeof b.endPage === 'boolean' ? b.endPage : DEFAULT_BOOK.endPage,
    backCover: b.backCover === 'auto' ? 'auto' : 'none',
    ...(typeof b.blurb === 'string' ? { blurb: b.blurb.slice(0, DOC_LIMITS.bookBlurbChars) } : {}),
    ...(Array.isArray(b.credits)
      ? {
          credits: b.credits
            .filter((c): c is string => typeof c === 'string')
            .slice(0, DOC_LIMITS.bookCredits)
            .map((c) => c.slice(0, DOC_LIMITS.bookCreditChars))
        }
      : {}),
    firstPageRight: typeof b.firstPageRight === 'boolean' ? b.firstPageRight : DEFAULT_BOOK.firstPageRight,
    uniformTrim: typeof b.uniformTrim === 'boolean' ? b.uniformTrim : DEFAULT_BOOK.uniformTrim,
    // Kept only when on / set, so a comic that never used them stores (and hashes) exactly what it did before.
    ...(b.castPage === true ? { castPage: true } : {}),
    ...(typeof b.premieredAt === 'number' && Number.isFinite(b.premieredAt) && b.premieredAt > 0 ? { premieredAt: Math.round(b.premieredAt) } : {}),
    ...(normalizePreviously(b.previously) ? { previously: normalizePreviously(b.previously)! } : {}),
    // Books that start with all their parts: each key only when set, so an older comic stores (and hashes) what it did.
    ...(Array.isArray(b.auto) ? { auto: BOOK_AUTO_PARTS.filter((k) => (b.auto as unknown[]).includes(k)) } : {}),
    ...(typeof b.pageNumbers === 'boolean' ? { pageNumbers: b.pageNumbers } : {}),
    ...(bookName(b.author) ? { author: bookName(b.author)! } : {}),
    ...(b.closing === 'to_be_continued' ? { closing: 'to_be_continued' as const } : {}),
    ...(b.cover === 'none' ? { cover: 'none' as const } : {})
  };
};

/** One line of a name or a byline: spaces tidied, ≤ BOOK_NAME_MAX. Nothing left = undefined. */
export const BOOK_NAME_MAX = 60;
export const bookName = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return undefined;
  const line = [...raw.replace(/\s+/g, ' ').trim()].slice(0, BOOK_NAME_MAX).join('').trim();
  return line || undefined;
};

/** How many people a kept plan remembers. */
export const KEPT_PLAN_CAST_MAX = 24;

/** The plan kept behind the one the comic has: well formed or dropped. Pictures never travel in it. */
export const normalizeKeptPlan = (raw: unknown): KeptPlan | undefined => {
  if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id) return undefined;
  const pages = asArray<Page>(raw.pages)
    .slice(0, DOC_LIMITS.pages)
    .map((p, i) => ({ ...normalizePage(p, i), render: emptyRender() }));
  if (!pages.length) return undefined;
  const cast = asArray<Character>(raw.cast)
    .filter((c) => isObject(c) && typeof c.id === 'string' && !!c.id && typeof c.name === 'string')
    .slice(0, KEPT_PLAN_CAST_MAX)
    .map((c) => ({ ...c, tier: c.tier || 'support', look: Object.assign({ summary: '' }, c.look || {}), refs: [], sheet: emptyRender() }));
  return {
    id: raw.id,
    at: typeof raw.at === 'number' && Number.isFinite(raw.at) ? raw.at : 0,
    pageCount: pages.length,
    ...(typeof raw.storyShape === 'string' && raw.storyShape ? { storyShape: raw.storyShape } : {}),
    ...(typeof raw.planInputHash === 'string' && raw.planInputHash ? { planInputHash: raw.planInputHash } : {}),
    castAdded: asArray<string>(raw.castAdded).filter((id) => typeof id === 'string').slice(0, KEPT_PLAN_CAST_MAX),
    ...(cast.length ? { cast } : {}),
    pages
  };
};

/** Validate reader settings (also used by the `reader` op). */
export const pickReader = (raw: unknown): ReaderSettings => {
  const r = isObject(raw) ? raw : {};
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, DOC_LIMITS.readerTextChars) : undefined);
  const out: ReaderSettings = {
    // Stored styles are kept as stored; anything else is "no choice" (DEFAULT_READER's 'paper'), which reads as the flip.
    turn: pageTurnStyleOf(r.turn) ?? DEFAULT_READER.turn,
    guidedOverview: typeof r.guidedOverview === 'boolean' ? r.guidedOverview : DEFAULT_READER.guidedOverview,
    paperTexture: typeof r.paperTexture === 'boolean' ? r.paperTexture : DEFAULT_READER.paperTexture,
    ambient: typeof r.ambient === 'boolean' ? r.ambient : DEFAULT_READER.ambient
  };
  if (r.turnChosen === true) out.turnChosen = true;
  const credits = text(r.credits);
  if (credits) out.credits = credits;
  const dedication = text(r.dedication);
  if (dedication) out.dedication = dedication;
  // Pro Edit (PE-0): the creator's reader-motion choice, kept only when 'on' or 'off' (absent stays absent).
  if (r.motion === 'on' || r.motion === 'off') out.motion = r.motion;
  // Read to me (fn-readaloud): kept only as a boolean (absent stays absent: the book's kind decides, readAloudOf).
  if (typeof r.readAloud === 'boolean') out.readAloud = r.readAloud;
  // Readers hear the cast (TR-1): kept only when on (absent stays absent, so older comics hash as before).
  if (r.castAudio === true) out.castAudio = true;
  return out;
};

const CONTENT_RATING_SET: ReadonlySet<string> = new Set(['G', 'PG', 'PG-13']);

/**
 * Fill defaults on a stored/partial document so every consumer can rely on the full
 * shape. Idempotent and non-destructive (unknown extra keys are preserved).
 */
export const normalizeDoc = (input: Partial<ComicDoc> & { id: string }): ComicDoc => {
  const base = createEmptyDoc(input.id, input.brief?.title || 'Untitled comic', input.createdAt || Date.now());
  const doc = { ...base, ...input } as ComicDoc;
  const draft = input.directorDraft;
  if (draft && ['ready', 'planning', 'review', 'interrupted', 'hands_on'].includes(draft.status) &&
      typeof draft.idea === 'string' && draft.idea.trim() && draft.idea.length <= DIRECTOR_DRAFT_IDEA_LIMIT) {
    doc.directorDraft = { status: draft.status, idea: draft.idea,
      ...(typeof draft.pageId === 'string' ? { pageId: draft.pageId } : {}),
      ...(typeof draft.startedAt === 'number' && Number.isFinite(draft.startedAt) ? { startedAt: draft.startedAt } : {}),
      ...(typeof draft.ownerBoot === 'string' && draft.ownerBoot && draft.ownerBoot.length <= DIRECTOR_DRAFT_OWNER_MAX ? { ownerBoot: draft.ownerBoot } : {}),
      ...(draft.fromChat === true ? { fromChat: true as const } : {}) };
  } else {
    delete doc.directorDraft;
  }
  // The last Director turn (RES-1): absent stays absent; a malformed one is dropped.
  const lastTurn = input.lastTurn === undefined ? undefined : normalizeLastTurn(input.lastTurn);
  if (lastTurn) doc.lastTurn = lastTurn;
  else delete doc.lastTurn;
  // Plan of work: absent stays absent (older comics); a malformed one is dropped, never guessed.
  const workPlan = input.workPlan === undefined ? undefined : normalizeWorkPlan(input.workPlan);
  if (workPlan) doc.workPlan = workPlan;
  else delete doc.workPlan;
  doc.v = COMIC_DOC_VERSION;
  doc.rev = typeof input.rev === 'number' ? input.rev : 0;
  doc.brief = { ...base.brief, ...(input.brief || {}), notes: asArray<string>(input.brief?.notes) };
  doc.format = normalizeFormatLayout({ ...DEFAULT_FORMAT, ...(input.format || {}) });
  doc.source = { ...(input.source || {}) };
  const style = (input.style || {}) as Partial<StyleBible>;
  doc.style = {
    ...base.style,
    ...style,
    refs: normalizeRefs(style.refs),
    options: asArray<StyleOption>(style.options).map((o) => ({ ...o, render: asRender(o.render) }))
  };
  // kind/count/species/markings: untouched (no back-fill → no hash churn)
  doc.cast = asArray<Character>(input.cast).map((c) => ({
    ...c,
    tier: c.tier || 'support',
    // Object.assign, not a spread literal: same keys and order (no hash churn), and no TS2783 under the
    // Workers' strict typecheck (Character.look always carries `summary`, so the spread would overwrite it).
    look: Object.assign({ summary: '' }, c.look || {}),
    refs: normalizeRefs(c.refs),
    sheet: asRender(c.sheet)
  }));
  doc.places = asArray<Place>(input.places).map((p) => ({
    ...p,
    look: p.look || '',
    refs: normalizeRefs(p.refs),
    sheet: asRender(p.sheet)
  }));
  doc.pages = renumberPages(asArray<Page>(input.pages).map(normalizePage));
  doc.cover = normalizeCoverExtras({ ...(input.cover || {}), render: asRender(input.cover?.render) }); // lettering ABSENT stays absent (= in_art)
  doc.planStatus = input.planStatus || (doc.pages.length ? 'draft' : 'none');
  doc.settings = { ...DEFAULT_SETTINGS, ...(input.settings || {}) }; // old docs get reviewFirstRender: true (intended)
  if (doc.settings.rating !== undefined && !CONTENT_RATING_SET.has(doc.settings.rating)) delete doc.settings.rating;
  if (doc.settings.voice !== undefined && !isVoiceChoice(doc.settings.voice)) delete doc.settings.voice;
  if (doc.settings.notes !== undefined) {
    const notes = normalizeNoteQuiet(doc.settings.notes);
    if (notes) doc.settings.notes = notes;
    else delete doc.settings.notes;
  }
  const spend = (input.spend || {}) as Partial<Spend>;
  doc.spend = {
    totalUsd: typeof spend.totalUsd === 'number' ? spend.totalUsd : 0,
    byKind: { ...(spend.byKind || {}) },
    entries: asArray<SpendEntry>(spend.entries),
    ...(Number.isFinite(spend.savedUsd) && (spend.savedUsd as number) > 0 ? { savedUsd: spend.savedUsd } : {}),
    ...normalizeSpendTotals(spend)
  };
  doc.gate = input.gate || null;
  doc.conversation = asArray<Msg>(input.conversation).map(normalizeMsg);
  // ── v5 additions: explicit assignment (R3) ──
  // missing/invalid → { presetId: 'classic' } (NO auto). Load: Pro keys and `named` a newer build stored are kept.
  doc.letterStyle = sanitizeLetteringStyle(input.letterStyle, { keepStoredPro: true });
  // LAY-4: kept only when well formed (absent stays absent: older comics are unchanged).
  const pageDesign = normalizePageDesign(input.pageDesign);
  if (pageDesign) doc.pageDesign = pageDesign;
  else delete doc.pageDesign;
  doc.book = pickBook(input.book); // storybook plates default is applied only on create / set_format
  doc.reader = pickReader(input.reader);
  doc.archive = asArray<ArchivedVersion>(input.archive).filter(
    (a) => isObject(a) && typeof a.path === 'string' && typeof a.targetKey === 'string'
  ); // never sliced here
  doc.trash = asArray<TrashedPage>(input.trash)
    .filter((t) => isObject(t) && isObject(t.page) && typeof (t.page as Page).id === 'string')
    .map((t) => ({
      page: normalizePage(t.page, 0),
      fromN: typeof t.fromN === 'number' ? t.fromN : 1,
      deletedAt: typeof t.deletedAt === 'number' ? t.deletedAt : 0
    }));
  doc.refInbox = normalizeRefs(input.refInbox);
  doc.i18n = normalizeI18n(input.i18n, doc.format.language);
  if (!isObject(input.safety)) delete doc.safety;
  if (!isPublicationMirror(input.publication)) delete doc.publication;
  if (typeof input.planInputHash !== 'string') delete doc.planInputHash;
  const keptPlan = input.keptPlan === undefined ? undefined : normalizeKeptPlan(input.keptPlan);
  if (keptPlan) doc.keptPlan = keptPlan;
  else delete doc.keptPlan;
  const lock = normalizeImageModelLock(input.imageModel);
  if (lock) doc.imageModel = lock;
  else delete doc.imageModel; // legacy docs: no key at all (deriveLock reads them; the next image commit persists)
  // --- Ship 2 (K2a): absent stays absent (old docs deep-equal); malformed or empty is dropped ---
  if (input.scenes !== undefined) {
    const scenes = normalizeScenes(input.scenes);
    if (scenes) doc.scenes = scenes;
    else delete doc.scenes;
  }
  if (input.consistency !== undefined) {
    const consistency = normalizeConsistencySettings(input.consistency);
    if (consistency) doc.consistency = consistency;
    else delete doc.consistency;
  }
  // --- Handmade Books: absent stays absent; a malformed book is dropped ---
  if (input.handmade !== undefined) {
    const book = normalizeHandmade(input.handmade);
    if (book) doc.handmade = book;
    else delete doc.handmade;
  }
  // --- PUB-1: the release design; absent stays absent, malformed is dropped ---
  if (input.release !== undefined) {
    const release = normalizeRelease(input.release);
    if (release) doc.release = release;
    else delete doc.release;
  }
  // --- PUB-2: series membership; absent stays absent, malformed is dropped ---
  if (input.set !== undefined) {
    const set = normalizeSet(input.set);
    if (set) doc.set = set;
    else delete doc.set;
  }
  if (input.memberOf !== undefined) {
    const memberOf = normalizeMemberOf(input.memberOf);
    if (memberOf) doc.memberOf = memberOf;
    else delete doc.memberOf;
  }
  // --- Table read: absent stays absent; a malformed state is dropped, never guessed ---
  if (input.tableRead !== undefined) {
    const tableRead = normalizeTableRead(input.tableRead);
    if (tableRead) doc.tableRead = tableRead;
    else delete doc.tableRead;
  }
  // --- Readers hear the cast (a publication snapshot's copies only): absent stays absent; malformed is dropped ---
  if (input.castAudio !== undefined) {
    const castAudio = normalizePublishedCastAudio(input.castAudio);
    if (castAudio) doc.castAudio = castAudio;
    else delete doc.castAudio;
  }
  // --- Pro Edit (PE-0): a clip whose target is gone from the whole doc (trash included) is pruned; no motion, no work ---
  return pruneDanglingMotion(doc);
};

/**
 * PUB-1's cover extras, cleaned where present (kicker, badge, source, the masthead preset); a cover without them is
 * returned as it is, so older covers normalize byte-identical.
 */
export const normalizeCoverExtras = (cover: Cover): Cover => {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(cover, k);
  const preset = cover.titleStyle && typeof cover.titleStyle === 'object' && has('titleStyle') && 'preset' in cover.titleStyle;
  if (!has('kicker') && !has('badge') && !has('source') && !has('byline') && !preset) return cover;
  const out: Cover = { ...cover };
  const byline = bookName(cover.byline);
  if (byline) out.byline = byline;
  else delete out.byline;
  const kicker = normalizeKicker(cover.kicker);
  if (kicker) out.kicker = kicker;
  else delete out.kicker;
  const badge = normalizeCoverBadge(cover.badge);
  if (badge) out.badge = badge;
  else delete out.badge;
  const source = normalizeCoverSource(cover.source);
  if (source) out.source = source;
  else delete out.source;
  if (preset && out.titleStyle) {
    const ts = { ...out.titleStyle };
    if (!isMastheadPreset(ts.preset)) delete ts.preset;
    out.titleStyle = ts;
  }
  return out;
};

// ── Accessors (R9) ───────────────────────────────────────────────────────────

export const letterStyleOf = (doc: ComicDoc): LetteringStyle => doc.letterStyle ?? DEFAULT_LETTERING;
/** The book settings as stored: the only base for a write (ops, undo). To show or use them, read bookOf. */
export const storedBookOf = (doc: Pick<ComicDoc, 'book'>): BookSettings => doc.book ?? DEFAULT_BOOK;
const resolvedBooks = new WeakMap<ComicDoc, BookSettings>();
/**
 * What the comic's book has now. The parts on automatic follow the comic: The End with its credits and the back cover
 * from BOOK_PARTS_MIN_PAGES pages, a title page for a storybook, none of them for a webtoon, a strip or a handmade
 * book. Never save this result (storedBookOf is what a write starts from).
 */
export const bookOf = (doc: ComicDoc): BookSettings => {
  const book = storedBookOf(doc);
  if (!book.auto?.length) return book;
  const known = resolvedBooks.get(doc);
  if (known) return known;
  const kind = doc.format?.kind;
  const pages = doc.pages?.length || doc.format?.pageCount || 0;
  const whole = kind !== 'webtoon' && kind !== 'strip' && !doc.handmade && pages >= BOOK_PARTS_MIN_PAGES;
  const out: BookSettings = {
    ...book,
    ...(book.auto.includes('titlePage') ? { titlePage: whole && kind === 'storybook' } : {}),
    ...(book.auto.includes('endPage') ? { endPage: whole } : {}),
    ...(book.auto.includes('backCover') ? { backCover: whole ? ('auto' as const) : ('none' as const) } : {})
  };
  resolvedBooks.set(doc, out);
  return out;
};
/** A comic made since books start with all their parts (BookSettings.auto): its title page and back cover show in the
 *  readers. In an older comic those switches keep the meaning they had: the timeline, PDF, ZIP and print. */
export const readerShowsParts = (doc: Pick<ComicDoc, 'book'>): boolean => doc.book?.auto !== undefined;
export const readerOf = (doc: ComicDoc): ReaderSettings => doc.reader ?? DEFAULT_READER;
/**
 * Whether the reader opens with Read to me ready (fn-readaloud): the creator's choice when they made one, else on for
 * storybooks (read-aloud books) and off for everything else. Older comics with no choice follow their kind.
 */
export const readAloudOf = (doc: Pick<ComicDoc, 'reader' | 'format'>): boolean =>
  typeof doc.reader?.readAloud === 'boolean' ? doc.reader.readAloud : doc.format?.kind === 'storybook';
export const archiveOf = (doc: ComicDoc): ArchivedVersion[] => doc.archive ?? [];
export const trashOf = (doc: ComicDoc): TrashedPage[] => doc.trash ?? [];
export const refInboxOf = (doc: ComicDoc): RefAsset[] => doc.refInbox ?? [];
export const safetyOf = (doc: ComicDoc): DocSafety => doc.safety ?? {};
/** The persisted lock only (undefined until the first comic image, or on a legacy doc: see modelLock.ts). */
export const imageModelOf = (doc: ComicDoc): ImageModelLock | undefined => doc.imageModel;
// i18nOf lives in i18n.ts (re-exported by index.ts).

// --- Ship 2 (K2a; pro plan §5.2) ---
export const scenesOf = (doc: Pick<ComicDoc, 'scenes'>): Scene[] => doc.scenes ?? [];
export const consistencyOf = (doc: Pick<ComicDoc, 'consistency'>): ConsistencySettings => doc.consistency ?? {};
/**
 * The page's full frame style: its own stored frame style (each missing field is its DEFAULT_FRAME_STYLE value); else,
 * with the comic passed, its page design's frame look (LAY-4: border, corners, paper; gutter and margin stay the
 * defaults, so no stored frame moves); else DEFAULT_FRAME_STYLE. Without a design this is exactly as before.
 */
export const frameStyleOf = (page: Pick<Page, 'frameStyle'>, doc?: Pick<ComicDoc, 'pageDesign' | 'handmade' | 'format' | 'style'>): FrameStyle =>
  page.frameStyle ? { ...DEFAULT_FRAME_STYLE, ...page.frameStyle } : designFrameStyle(doc) ?? DEFAULT_FRAME_STYLE;
/** Every stored overlay of the page, opaque ones included (ids, caps, paths). To draw or list them use knownLayersOf. */
export const layersOf = (page: Pick<Page, 'layers'>): PageLayer[] => page.layers ?? [];
/** The page's motion clips (Pro Edit; empty when it has none). */
export const motionClipsOf = (page: Pick<Page, 'motion'>): MotionClip[] => page.motion?.clips ?? [];

const usableBox = (b: unknown): b is Box =>
  isObject(b) && finite(b.x) && finite(b.y) && finite(b.w) && finite(b.h) && b.w > 0 && b.h > 0 && b.x >= -1e-9 && b.y >= -1e-9 && b.x + b.w <= 1 + 1e-6 && b.y + b.h <= 1 + 1e-6;

/** The page shape the panel helpers read (artMode is optional: a page without it is shown as drawn). */
export type PanelPageShape = Pick<Page, 'panels' | 'render'> & Partial<Pick<Page, 'artMode' | 'id'>>;

/**
 * The cut of the page's CURRENT drawing that shows this panel: the cut naming its id, else — when no cut names any
 * panel — the cut at the panel's index. Undefined when the drawing has no cuts (a new drawing clears them, I3).
 */
export const cutFor = (page: Pick<Page, 'panels' | 'render'>, panel: Pick<Panel, 'id'> | string): PanelCut | undefined => {
  const cuts = page?.render?.cuts?.cuts;
  if (!Array.isArray(cuts) || !cuts.length) return undefined;
  const id = typeof panel === 'string' ? panel : panel?.id;
  const named = cuts.find((c) => isObject(c) && c.panelId === id && usableBox(c.box));
  if (named) return named;
  if (cuts.some((c) => isObject(c) && c.panelId)) return undefined;
  const index = (page.panels || []).findIndex((p) => p.id === id);
  const at = index >= 0 ? cuts[index] : undefined;
  return at && usableBox(at.box) ? at : undefined;
};

/**
 * How the page is shown (I2): 'panels' only when the page opted in (artMode 'panels'), every panel has a usable frame,
 * and the frames that show the page's own drawing can be cut from it — the drawing exists, it carries cuts, and at
 * least one of those panels has its cut (a panel without one is an empty frame). Anything missing or inconsistent
 * (a redraw cleared the cuts, a frame is broken, no panels) falls back to 'page': the drawing as drawn, never a crash
 * or a blank page.
 */
export const artModeOf = (page: PanelPageShape | null | undefined): ArtMode => {
  if (!page || page.artMode !== 'panels') return 'page';
  const panels = Array.isArray(page.panels) ? page.panels : [];
  if (!panels.length || !panels.every((p) => isObject(p) && isObject(p.frame) && usableBox(p.frame.box))) return 'page';
  const raster = panels.filter((p) => !(isObject(p.frame!.src) && typeof p.frame!.src.path === 'string' && p.frame!.src.path));
  if (!raster.length) return 'panels';
  const cuts = page.render?.cuts;
  if (!page.render?.asset?.path || !cuts || !Array.isArray(cuts.cuts) || !cuts.cuts.length) return 'page';
  return raster.some((p) => !!cutFor(page, p)) ? 'panels' : 'page';
};

/**
 * Storage paths a page's panel objects show besides its drawing: frame sources (another take, an image) and image
 * overlays. `printOnly` leaves out guide-only overlays (print: false), which readers and exports never draw.
 */
export const pageSourcePaths = (page: Pick<Page, 'panels' | 'layers'>, opts: { printOnly?: boolean } = {}): string[] => {
  const out: string[] = [];
  const add = (path: unknown) => {
    if (typeof path === 'string' && path && !out.includes(path)) out.push(path);
  };
  for (const panel of page?.panels || []) add(panel?.frame?.src?.path);
  for (const layer of page?.layers || []) if (!(opts.printOnly && layer?.print === false)) add(layer?.src?.path);
  return out;
};

/** Every frame-source and overlay path of the doc mapped by fn (live and trashed pages). Returns the SAME doc when
 *  fn changed nothing. The companion of mapAssetRefs for server path rewrites: these are plain paths, not AssetRefs. */
export const mapPanelSourcePaths = (doc: ComicDoc, fn: (path: string) => string): ComicDoc => {
  let changed = false;
  const mapPage = (page: Page): Page => {
    let panels = page.panels;
    page.panels.forEach((panel, i) => {
      const path = panel.frame?.src?.path;
      if (!path) return;
      const next = fn(path);
      if (next === path) return;
      if (panels === page.panels) panels = page.panels.slice();
      panels[i] = { ...panel, frame: { ...panel.frame!, src: { ...panel.frame!.src!, path: next } } };
    });
    let layers = page.layers;
    page.layers?.forEach((layer, i) => {
      const path = layer.src?.path;
      if (!path) return;
      const next = fn(path);
      if (next === path) return;
      if (layers === page.layers) layers = page.layers!.slice();
      layers![i] = { ...layer, src: { ...layer.src!, path: next } };
    });
    if (panels === page.panels && layers === page.layers) return page;
    changed = true;
    return { ...page, panels, ...(layers ? { layers } : {}) };
  };
  const pages = doc.pages.map(mapPage);
  const trash = doc.trash?.map((t) => {
    const page = mapPage(t.page);
    return page === t.page ? t : { ...t, page };
  });
  if (!changed) return doc;
  const out: ComicDoc = { ...doc, pages: pages.some((p, i) => p !== doc.pages[i]) ? pages : doc.pages };
  if (doc.trash !== undefined) out.trash = trash && trash.some((t, i) => t !== doc.trash![i]) ? trash : doc.trash;
  return out;
};

/**
 * Removes every frame source and image overlay whose path `drop` names (live and trashed pages): the frame loses its
 * `src` (it shows its cut of the page's drawing again) and the overlay goes whole, so no dangling path is left. For
 * the server's image filters — a History restore leaving out blocked, deleted, q/ or forgotten images, and forgetting
 * a reference photo (V-4) — where mapPanelSourcePaths can only rewrite. Returns the SAME doc when nothing is dropped.
 */
export const dropPanelSourcePaths = (doc: ComicDoc, drop: (path: string) => boolean): ComicDoc => {
  let changed = false;
  const dropPage = (page: Page): Page => {
    let panels = page.panels;
    page.panels.forEach((panel, i) => {
      const path = panel.frame?.src?.path;
      if (!path || !drop(path)) return;
      if (panels === page.panels) panels = page.panels.slice();
      const frame = { ...panel.frame! };
      delete frame.src;
      panels[i] = { ...panel, frame };
    });
    const layers = page.layers?.filter((layer) => !(layer.src?.path && drop(layer.src.path)));
    const layersChanged = !!page.layers && layers!.length !== page.layers.length;
    if (panels === page.panels && !layersChanged) return page;
    changed = true;
    const out: Page = { ...page, panels };
    if (layersChanged) {
      if (layers!.length) out.layers = layers;
      else delete out.layers;
    }
    return out;
  };
  const pages = doc.pages.map(dropPage);
  const trash = doc.trash?.map((t) => {
    const page = dropPage(t.page);
    return page === t.page ? t : { ...t, page };
  });
  if (!changed) return doc;
  const out: ComicDoc = { ...doc, pages: pages.some((p, i) => p !== doc.pages[i]) ? pages : doc.pages };
  if (doc.trash !== undefined) out.trash = trash && trash.some((t, i) => t !== doc.trash![i]) ? trash : doc.trash;
  return out;
};

// ── Cast helpers ─────────────────────────────────────────────────────────────

export const castKindOf = (c: Character): CastKind => c.kind ?? 'person';
/** Derived label (no new tier): recurring non-human with a sheet. */
export const isCompanion = (c: Character): boolean => castKindOf(c) !== 'person' && c.tier !== 'extra';

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** "three Ducklings" / "Frog" (English number words 2–12, digits otherwise). */
export const castNoun = (c: Character): string => {
  const name = (c.name || '').trim() || 'Unnamed';
  const count = typeof c.count === 'number' && Number.isFinite(c.count) ? Math.floor(c.count) : 1;
  if (count <= 1) return name;
  return `${count <= 12 ? NUMBER_WORDS[count] : String(count)} ${name}`;
};

// ── Lookups ──────────────────────────────────────────────────────────────────

export const findCharacter = (doc: ComicDoc, id?: string) => (id ? doc.cast.find((c) => c.id === id) : undefined);
export const findPlace = (doc: ComicDoc, id?: string) => (id ? doc.places.find((p) => p.id === id) : undefined);
export const findPage = (doc: ComicDoc, id?: string) => (id ? doc.pages.find((p) => p.id === id) : undefined);
export const pageByNumber = (doc: ComicDoc, n: number) => doc.pages.find((p) => p.n === n);

/** Case-insensitive character lookup by name (or id), for tool calls that name characters. */
export const resolveCharacter = (doc: ComicDoc, nameOrId?: string): Character | undefined => {
  if (!nameOrId) return undefined;
  const key = nameOrId.trim().toLowerCase();
  return doc.cast.find((c) => c.id === nameOrId || c.name.trim().toLowerCase() === key);
};

/** The render state a target points at (undefined when the target no longer exists). */
export const getRender = (doc: ComicDoc, target: RenderTarget): RenderState | undefined => {
  switch (target.kind) {
    case 'page':
      return findPage(doc, target.id)?.render;
    case 'cover':
      return doc.cover.render;
    case 'sheet':
      return findCharacter(doc, target.id)?.sheet;
    case 'place':
      return findPlace(doc, target.id)?.sheet;
    case 'style_option':
      return doc.style.options.find((o) => o.id === target.id)?.render;
    default:
      return undefined;
  }
};

export const renderTargetKey = (target: RenderTarget): string =>
  target.kind === 'cover' ? 'cover' : `${target.kind}:${target.id}`;

/** Inverse of renderTargetKey. */
export const parseTargetKey = (key: string): RenderTarget | null => {
  if (key === 'cover') return { kind: 'cover' };
  const m = /^(page|sheet|place|style_option):(.+)$/.exec(typeof key === 'string' ? key : '');
  if (!m) return null;
  return { kind: m[1] as 'page' | 'sheet' | 'place' | 'style_option', id: m[2] };
};

/** "Page 3" | "Cover" | "MAYA sheet" | "DOCKS" | "Style option". */
export const targetLabel = (doc: ComicDoc, target: RenderTarget): string => {
  switch (target.kind) {
    case 'page': {
      const p = findPage(doc, target.id);
      return p ? `Page ${p.n}` : 'Page';
    }
    case 'cover':
      return 'Cover';
    case 'sheet': {
      const c = findCharacter(doc, target.id);
      return c ? `${c.name.toUpperCase()} sheet` : 'Character sheet';
    }
    case 'place': {
      const p = findPlace(doc, target.id);
      return p ? p.name.toUpperCase() : 'Place';
    }
    default:
      return 'Look';
  }
};

const metaOfRender = (r: RenderState): VersionMeta => {
  const out: Record<string, unknown> = {};
  for (const k of VERSION_META_KEYS) if (r[k] !== undefined && r[k] !== null) out[k] = r[k];
  return out as VersionMeta;
};

/** Current asset as a version (with RenderState meta) first, then history. */
export const versionsOf = (r: RenderState): RenderVersion[] => {
  const current = currentVersion(r);
  return current ? [current, ...r.history] : [...r.history];
};
export const currentVersion = (r: RenderState): RenderVersion | undefined =>
  r.asset ? { ...r.asset, ...metaOfRender(r) } : undefined;

/** Smallest variant with w ≥ minW, else the asset itself. */
export const thumbOf = (asset: AssetRef | undefined, minW = 320): { path: string; w?: number; h?: number } | undefined => {
  if (!asset) return undefined;
  const v = (asset.variants || []).filter((x) => x && x.w >= minW).sort((a, b) => a.w - b.w)[0];
  return v ? { path: v.path, w: v.w, h: v.h } : { path: asset.path, w: asset.w, h: asset.h };
};
/** Variant for a display box: smallest with w ≥ cssWidth × min(dpr, 2), else the original. */
export const variantFor = (asset: AssetRef, cssWidth: number, dpr = 1): { path: string; w?: number; h?: number } => {
  const need = Math.max(0, cssWidth) * Math.min(Math.max(dpr || 1, 1), 2);
  const v = (asset.variants || []).filter((x) => x && x.w >= need).sort((a, b) => a.w - b.w)[0];
  return v ? { path: v.path, w: v.w, h: v.h } : { path: asset.path, w: asset.w, h: asset.h };
};

// ── Asset traversal ──────────────────────────────────────────────────────────

/** Every AssetRef in the doc mapped by fn (used by asset_meta and server path rewrites).
 *  Visits: style.refs, style.board, style.options[].render, cast[].refs/sheet, places[].refs/sheet,
 *  pages[].render, cover.render, archive[], trash[].page.render, refInbox[], conversation[].attachments.
 *  RenderState = asset + history[]. Returns the SAME doc object when fn changed nothing. */
export const mapAssetRefs = (doc: ComicDoc, fn: (a: AssetRef) => AssetRef): ComicDoc => {
  let changed = false;
  const one = <T extends AssetRef>(a: T | undefined): T | undefined => {
    if (!a) return a;
    const next = fn(a) as T;
    if (next !== a) changed = true;
    return next;
  };
  const list = <T extends AssetRef>(arr: T[] | undefined): T[] | undefined => {
    if (!arr) return arr;
    let local = false;
    const out = arr.map((a) => {
      const n = one(a)!;
      if (n !== a) local = true;
      return n;
    });
    return local ? out : arr;
  };
  const render = (r: RenderState): RenderState => {
    const asset = one(r.asset);
    const history = list(r.history)!;
    return asset !== r.asset || history !== r.history ? { ...r, asset, history } : r;
  };
  const styleRefs = list(doc.style.refs)!;
  const board = one(doc.style.board);
  const options = doc.style.options.map((o) => {
    const r = render(o.render);
    return r === o.render ? o : { ...o, render: r };
  });
  const optionsChanged = options.some((o, i) => o !== doc.style.options[i]);
  const cast = doc.cast.map((c) => {
    const refs = list(c.refs)!;
    const sheet = render(c.sheet);
    return refs === c.refs && sheet === c.sheet ? c : { ...c, refs, sheet };
  });
  const places = doc.places.map((p) => {
    const refs = list(p.refs)!;
    const sheet = render(p.sheet);
    return refs === p.refs && sheet === p.sheet ? p : { ...p, refs, sheet };
  });
  const pages = doc.pages.map((p) => {
    const r = render(p.render);
    return r === p.render ? p : { ...p, render: r };
  });
  const coverRender = render(doc.cover.render);
  const archive = list(doc.archive);
  const trash = doc.trash?.map((t) => {
    const r = render(t.page.render);
    return r === t.page.render ? t : { ...t, page: { ...t.page, render: r } };
  });
  const refInbox = list(doc.refInbox);
  const handmadePhotos = doc.handmade?.photos.map((p) => {
    const ref = one(p.ref);
    const flat = one(p.flat);
    const publicFlat = one(p.publicFlat);
    if (ref === p.ref && flat === p.flat && publicFlat === p.publicFlat) return p;
    return { ...p, ...(ref ? { ref } : {}), ...(flat ? { flat } : {}), ...(publicFlat ? { publicFlat } : {}) };
  });
  // The masked copy of a child's cover whose photo left the book (handmade/publicCover.ts).
  const sharePublicFlat = one(doc.handmade?.share?.publicFlat);
  const conversation = doc.conversation.map((m) => {
    const attachments = list(m.attachments);
    return attachments === m.attachments ? m : { ...m, attachments };
  });
  if (!changed) return doc;
  const out: ComicDoc = {
    ...doc,
    style: styleRefs !== doc.style.refs || board !== doc.style.board || optionsChanged
      ? { ...doc.style, refs: styleRefs, ...(doc.style.board || board ? { board } : {}), options: optionsChanged ? options : doc.style.options }
      : doc.style,
    cast: cast.some((c, i) => c !== doc.cast[i]) ? cast : doc.cast,
    places: places.some((p, i) => p !== doc.places[i]) ? places : doc.places,
    pages: pages.some((p, i) => p !== doc.pages[i]) ? pages : doc.pages,
    cover: coverRender === doc.cover.render ? doc.cover : { ...doc.cover, render: coverRender },
    conversation: conversation.some((m, i) => m !== doc.conversation[i]) ? conversation : doc.conversation
  };
  if (doc.archive !== undefined) out.archive = archive;
  if (doc.trash !== undefined) out.trash = trash && trash.some((t, i) => t !== doc.trash![i]) ? trash : doc.trash;
  if (doc.refInbox !== undefined) out.refInbox = refInbox;
  if (doc.handmade && handmadePhotos && handmadePhotos.some((p, i) => p !== doc.handmade!.photos[i])) out.handmade = { ...doc.handmade, photos: handmadePhotos };
  if (out.handmade && sharePublicFlat && sharePublicFlat !== doc.handmade?.share?.publicFlat) out.handmade = { ...out.handmade, share: { ...out.handmade.share, publicFlat: sharePublicFlat } };
  return out;
};

/**
 * Handmade Books: each version that has a paper-free sibling (VersionMeta.paperless), as [the version's path, the
 * sibling's path], wherever the version is (a current render, its history, the archive, a deleted page).
 */
const paperlessPairs = (doc: ComicDoc): [string, string][] => {
  const out: [string, string][] = [];
  const addRender = (r?: RenderState) => {
    if (!r) return;
    if (r.asset?.path && r.paperless) out.push([r.asset.path, r.paperless]);
    r.history.forEach((v) => v.paperless && out.push([v.path, v.paperless]));
  };
  doc.style.options.forEach((o) => addRender(o.render));
  doc.cast.forEach((c) => addRender(c.sheet));
  doc.places.forEach((p) => addRender(p.sheet));
  doc.pages.forEach((p) => addRender(p.render));
  addRender(doc.cover.render);
  trashOf(doc).forEach((t) => addRender(t.page.render));
  archiveOf(doc).forEach((a) => a.paperless && out.push([a.path, a.paperless]));
  return out;
};

/**
 * Handmade Books: every paper-free sibling the doc keeps. Server-only working copies (edits and references start from
 * them): never signed for a client, never taken as a reference photo. GC still keeps them (collectAssetPaths).
 */
export const paperlessPaths = (doc: ComicDoc): Set<string> => new Set(paperlessPairs(doc).map(([, sibling]) => sibling));

/** Handmade Books: the paper-free sibling of the version stored at `path` (the same drawing without the paper), if any. */
export const paperlessSiblingOf = (doc: ComicDoc, path: string): string | undefined => paperlessPairs(doc).find(([p]) => p === path)?.[1];

/** Every storage path the doc references (GC protection, /urls allow-list, export). Ship 2: frame sources and
 *  overlay images too (on live and trashed pages) — the server sanitizer admits only this comic's own server art there. */
export const collectAssetPaths = (doc: ComicDoc): string[] => {
  const out = new Set<string>();
  const add = (a?: AssetRef | RefAsset) => {
    if (!a?.path) return;
    out.add(a.path);
    a.variants?.forEach((v) => v?.path && out.add(v.path));
    const original = (a as RefAsset).original;
    if (original?.path) out.add(original.path);
  };
  const addRender = (r?: RenderState) => {
    if (!r) return;
    add(r.asset);
    r.history.forEach(add);
    // Handmade Books: each version's drawing without the paper (edits start from it).
    if (r.asset && r.paperless) out.add(r.paperless);
    r.history.forEach((v) => v.paperless && out.add(v.paperless));
  };
  doc.style.refs.forEach(add);
  add(doc.style.board);
  doc.style.options.forEach((o) => addRender(o.render));
  doc.cast.forEach((c) => {
    c.refs.forEach(add);
    addRender(c.sheet);
  });
  doc.places.forEach((p) => {
    p.refs.forEach(add);
    addRender(p.sheet);
  });
  doc.pages.forEach((p) => addRender(p.render));
  addRender(doc.cover.render);
  doc.conversation.forEach((m) => m.attachments?.forEach(add));
  archiveOf(doc).forEach((a) => {
    add(a);
    if (a.paperless) out.add(a.paperless);
  });
  trashOf(doc).forEach((t) => addRender(t.page.render));
  refInboxOf(doc).forEach(add);
  // Handmade Books: the originals, their flats and the cover's public flat.
  handmadeAssets(doc.handmade).forEach(add);
  // Ship 2 (K2a): frame sources and image overlays are GC-protected on live and trashed pages (guide-only ones too).
  doc.pages.forEach((p) => pageSourcePaths(p).forEach((path) => out.add(path)));
  trashOf(doc).forEach((t) => pageSourcePaths(t.page).forEach((path) => out.add(path)));
  // Table read: every recorded line (the owner's reader signs them through /urls; GC keeps them).
  tableReadPaths(doc).forEach((path) => out.add(path));
  return [...out];
};

/** What GET /projects/:id signs eagerly: current assets (+variants) of pages, cover, sheets, places,
 *  style options, style.board, every ref (+original), refInbox, conversation attachments, and (Ship 2) the frame
 *  sources and overlays of live pages.
 *  NOT history/archive/trash (signed lazily through POST /projects/:id/urls). */
export const displayAssetPaths = (doc: ComicDoc): string[] => {
  const out = new Set<string>();
  const add = (a?: AssetRef | RefAsset) => {
    if (!a?.path) return;
    out.add(a.path);
    a.variants?.forEach((v) => v?.path && out.add(v.path));
    const original = (a as RefAsset).original;
    if (original?.path) out.add(original.path);
  };
  doc.style.refs.forEach(add);
  add(doc.style.board);
  doc.style.options.forEach((o) => add(o.render.asset));
  doc.cast.forEach((c) => {
    c.refs.forEach(add);
    add(c.sheet.asset);
  });
  doc.places.forEach((p) => {
    p.refs.forEach(add);
    add(p.sheet.asset);
  });
  doc.pages.forEach((p) => add(p.render.asset));
  add(doc.cover.render.asset);
  refInboxOf(doc).forEach(add);
  doc.conversation.forEach((m) => m.attachments?.forEach(add));
  // Handmade Books: the bench shows every photo and its flat.
  handmadeAssets(doc.handmade).forEach(add);
  // Ship 2 (K2a): what a live page's frames and overlays show (the editor draws guide-only overlays too).
  doc.pages.forEach((p) => pageSourcePaths(p).forEach((path) => out.add(path)));
  return [...out];
};

// ── Spec hashes (R2: invariance for pageSpecHash) ────────────────────────────
//
// Back-compat F1 (plan §5.1): every spec hash serialises its tuple with stableStringify (object keys sorted
// at every depth, array order kept), so the hash never depends on key order. The TUPLES are unchanged — no
// field was added or removed — so nothing new is hashed (I1). Postgres jsonb reorders object keys on save,
// and the earlier JSON.stringify hashes made drawn pages read "Out of date" after a reload. Renders stamped
// before F1 carry that legacy serialisation: session.ts recoveryOps accepts them once per load (legacySpecHashFor
// over a few key-order variants) and re-stamps the canonical hash; a genuine edit matches no variant and stays
// stale, honestly.

/** Keys that never affect drawn art. Lines without them keep object identity → identical JSON. */
const hashableLine = (l: Line): Line => {
  if (l.style === undefined && l.lang === undefined && l.noTranslate === undefined && l.styleId === undefined && l.src === undefined) return l;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { style: _s, lang: _l, noTranslate: _n, styleId: _id, src: _src, ...rest } = l; // insertion order of the rest is preserved
  return rest as Line;
};

/** CharacterLook keys in the order the writer and the director tools build a look (legacy acceptance). */
export const CHARACTER_LOOK_KEYS = [
  'summary', 'age', 'gender', 'build', 'face', 'hair', 'eyes', 'skin', 'outfit', 'palette', 'props', 'marks', 'species', 'markings'
] as const satisfies readonly (keyof CharacterLook)[];

const pageSpecTuple = (doc: ComicDoc, page: Page): unknown[] => {
  const castIds = new Set(page.panels.flatMap((p) => p.castIds));
  const cast = doc.cast
    .filter((c) => castIds.has(c.id))
    .map((c) =>
      c.count && c.count > 1
        ? [c.id, c.look, c.sheet.asset?.path || '', c.count] // groups only; absent/1 ⇒ old tuple
        : [c.id, c.look, c.sheet.asset?.path || '']
    )
    .sort();
  const lettering = doc.format.lettering === 'in_art' ? page.panels.map((p) => p.lines.map(hashableLine)) : [];
  const tuple: unknown[] = [
    page.layout,
    page.panels.map((p) => [p.size, p.shot, p.angle, p.action, p.castIds, p.placeId, p.mood]),
    lettering,
    cast,
    doc.style.spec,
    doc.style.board?.path,
    doc.format.pageAspect,
    doc.format.colorMode,
    doc.format.lettering
  ];
  // Your drawings lead (style-from-drawings.md § When a page goes out of date): a page drawn before they led (or in the
  // other strength) reads out of date, never redrawn unasked; so does one drawn in another look: the pictures sent (the
  // one shared picker), the Library looks in Style and a digest of the look's words (style/drawnLook.ts). Nothing that
  // measuring or a page save writes is read. Not led ⇒ the old tuple, so no comic's hash moves until its drawings lead.
  if (doc.style.lead === 'samples') tuple.push(['samples', doc.style.strength ?? 'exact'], ...drawnLookOf(doc));
  return tuple;
};

/**
 * Fingerprint of everything a page render depends on. When it changes after a
 * render, the page is shown as "stale" (out of date with its script) — never
 * silently re-rendered. Key-order independent (F1).
 */
export const pageSpecHash = (doc: ComicDoc, page: Page): string => hashString(stableStringify(pageSpecTuple(doc, page)));

/**
 * What pageSpecTuple reads beyond the panels' own parts (VIS-1; shared/comic/direct/redrawMeta.ts): `rest` is the panel
 * order, the layout, the in-art lines, the style, the format and the drawn look; `sheets` is, per cast member on the
 * page, the path of the sheet it is drawn from. The panels' fields and the cast's looks are left out: parts.ts records
 * those per panel. Never hashed into the spec hash itself (parts.ts fingerprints it into VersionParts.page / .sheets).
 */
export const pageFrameOf = (doc: ComicDoc, page: Page): { rest: unknown[]; sheets: Record<string, string> } => {
  const tuple = pageSpecTuple(doc, page);
  const onPage = new Set(page.panels.flatMap((p) => p.castIds));
  const sheets: Record<string, string> = {};
  for (const c of doc.cast) if (onPage.has(c.id)) sheets[c.id] = c.sheet.asset?.path || '';
  // [0] layout · [1] panels (parts) · [2] in-art lines · [3] cast (looks in parts, sheets above) · [4…] style and format.
  return { rest: [page.panels.map((p) => p.id), tuple[0], tuple[2], ...tuple.slice(4)], sheets };
};

/** Pages whose current render no longer matches their spec. */
export const isPageStale = (doc: ComicDoc, page: Page): boolean =>
  page.render.status === 'ready' && (
    (!!page.render.specHash && page.render.specHash !== pageSpecHash(doc, page)) ||
    (!!page.render.parts?.context && page.render.parts.context !== pageContextHash(doc, page))
  );

/** Leads (else supports) + companions ranked by panel appearances; if none, extras by appearances. ≤ 6.
 *  prompts.ts takes .slice(0, spec.refs.characters); the hash uses this list. */
export const coverCastOf = (doc: ComicDoc): Character[] => {
  const appearances = new Map<string, number>();
  for (const page of doc.pages) for (const panel of page.panels) for (const id of panel.castIds) appearances.set(id, (appearances.get(id) || 0) + 1);
  const rank = (list: Character[]) =>
    list
      .map((c, i) => ({ c, i, n: appearances.get(c.id) || 0 }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .map((x) => x.c);
  const leads = doc.cast.filter((c) => c.tier === 'lead');
  const primary = leads.length ? leads : doc.cast.filter((c) => c.tier === 'support');
  const chosen = new Set(primary.map((c) => c.id));
  const picked = doc.cast.filter((c) => chosen.has(c.id) || isCompanion(c));
  const list = picked.length ? rank(picked) : rank(doc.cast.filter((c) => c.tier === 'extra' && (appearances.get(c.id) || 0) > 0));
  return list.slice(0, 6);
};

const sheetSpecTuple = (doc: ComicDoc, c: Character): unknown[] => ['sheet/1', c.look, castKindOf(c), c.count ?? 1, doc.style.spec, doc.style.board?.path, doc.format.colorMode];
const placeSpecTuple = (doc: ComicDoc, p: Place): unknown[] => ['place/1', p.look, doc.style.spec, doc.style.board?.path, doc.format.colorMode];
const coverSpecTuple = (doc: ComicDoc, people: Character[] = coverCastOf(doc)): unknown[] => {
  const lettering = doc.cover.lettering ?? 'in_art';
  return [
    'cover/1',
    lettering,
    lettering === 'in_art' ? [doc.cover.title ?? doc.brief.title, doc.cover.tagline ?? ''] : [], // overlay titles are software
    doc.cover.direction ?? '',
    people.map((c) => [c.id, c.look, c.sheet.asset?.path || '', c.count ?? 1]),
    doc.style.spec,
    doc.style.board?.path,
    doc.format.pageAspect,
    doc.format.colorMode
  ];
};

export const sheetSpecHash = (doc: ComicDoc, c: Character): string => hashString(stableStringify(sheetSpecTuple(doc, c)));
export const placeSpecHash = (doc: ComicDoc, p: Place): string => hashString(stableStringify(placeSpecTuple(doc, p)));
/** With `people`: the same cover with its people in that order (pictureFreshness.ts reads an order the pages no longer give). */
export const coverSpecHash = (doc: ComicDoc, people?: Character[]): string => hashString(stableStringify(coverSpecTuple(doc, people)));

/** The spec tuple of a target (style_option and missing targets → undefined). */
const specTupleFor = (doc: ComicDoc, target: RenderTarget): unknown[] | undefined => {
  switch (target.kind) {
    case 'page': {
      const page = findPage(doc, target.id);
      return page ? pageSpecTuple(doc, page) : undefined;
    }
    case 'cover':
      return coverSpecTuple(doc);
    case 'sheet': {
      const c = findCharacter(doc, target.id);
      return c ? sheetSpecTuple(doc, c) : undefined;
    }
    case 'place': {
      const p = findPlace(doc, target.id);
      return p ? placeSpecTuple(doc, p) : undefined;
    }
    default:
      return undefined;
  }
};

/**
 * Back-compat F1: the hash a render stamped BEFORE F1 would carry for this doc — the same tuple through
 * JSON.stringify, so it follows the doc's own object key order. Only the load-time legacy acceptance
 * (session.ts recoveryOps) reads it, over key-order variants of the doc; staleness never does.
 */
export const legacySpecHashFor = (doc: ComicDoc, target: RenderTarget): string | undefined => {
  const tuple = specTupleFor(doc, target);
  return tuple ? hashString(JSON.stringify(tuple)) : undefined;
};

const planInputTuple = (doc: ComicDoc): unknown[] => [
  'plan/1',
  doc.brief,
  doc.cast.map((c) => [c.id, c.name, c.tier, c.look, c.kind ?? 'person', c.count ?? 1, c.role ?? '', c.personality ?? '', c.voice ?? '']),
  doc.places.map((p) => [p.id, p.name, p.look]),
  hashString(doc.source.script || ''),
  doc.format
];

/**
 * R5: fingerprint of the story the writer plans from (brief + notes, cast names and looks, places, the source
 * script, the format). Unchanged + no instructions ⇒ the existing plan is returned for free. The art style is read
 * too (the writer stages shots for it) but is not part of it, so stamped plans keep their free re-plan: a plan
 * re-staged for a new look is asked for with words ("plan again for the new style").
 * Key-order independent (F1), so a save and reload never turns a free re-plan into a billed one.
 */
export const planInputHashOf = (doc: ComicDoc): string => hashString(stableStringify(planInputTuple(doc)));

/** Back-compat F1: planInputHashOf as it was stamped before F1 (JSON.stringify; the doc's own key order). */
export const legacyPlanInputHashOf = (doc: ComicDoc): string => hashString(JSON.stringify(planInputTuple(doc)));

/** The current spec hash of a target (style_option and missing targets → undefined). */
export const specHashFor = (doc: ComicDoc, target: RenderTarget): string | undefined => {
  switch (target.kind) {
    case 'page': {
      const page = findPage(doc, target.id);
      return page ? pageSpecHash(doc, page) : undefined;
    }
    case 'cover':
      return coverSpecHash(doc);
    case 'sheet': {
      const c = findCharacter(doc, target.id);
      return c ? sheetSpecHash(doc, c) : undefined;
    }
    case 'place': {
      const p = findPlace(doc, target.id);
      return p ? placeSpecHash(doc, p) : undefined;
    }
    default:
      return undefined;
  }
};

/** ready && render.specHash && render.specHash !== specHashFor(...). Pages: identical to isPageStale. */
export const isTargetStale = (doc: ComicDoc, target: RenderTarget): boolean => {
  const r = getRender(doc, target);
  if (!r || r.status !== 'ready' || !r.specHash) return false;
  const want = specHashFor(doc, target);
  return want !== undefined && r.specHash !== want;
};

export const totalPanels = (doc: ComicDoc) => doc.pages.reduce((n, p) => n + p.panels.length, 0);

let idCounter = 0;
/** Short unique id (prefix_random). Safe on server and client. Never called inside applyOp (R5). */
export const newId = (prefix: string): string => {
  idCounter = (idCounter + 1) % 1679616;
  // Typed locally: workers-types (the api-proxy Worker's strict typecheck) has no `globalThis.crypto`.
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const rand = typeof c !== 'undefined' && 'randomUUID' in c ? c.randomUUID!().replace(/-/g, '').slice(0, 10) : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${rand}${idCounter.toString(36)}`;
};
