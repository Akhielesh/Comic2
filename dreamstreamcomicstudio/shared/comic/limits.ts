// Every content cap of a Comic Studio project, in one place.
// The server enforces them (session.ts / patch sanitizers); the client pre-checks for honest UI.

import { MAX_IMAGE_ATTACHMENTS } from '../attachmentLimits.js';

export const MAX_RENDER_HISTORY = 8; // unchanged (doc.ts re-exports)
export const MAX_SPEND_ENTRIES = 200; // unchanged
export const MAX_CONVERSATION = 160; // unchanged
export const MAX_ARCHIVE = 300; // decisions-final #8 (per project)
export const MAX_TRASH = 20;
export const MAX_BALLOON_SNAPSHOT = 40; // RenderVersion.balloons length cap

/** Every content cap. The server enforces (session.ts/sanitizers); the client pre-checks for honest UI. */
export const DOC_LIMITS = {
  pages: 40, // decisions-final #7; StudioCaps.maxPages may only lower it
  cast: 40,
  places: 30,
  panelsPerPage: 9,
  linesPerPanel: 8,
  refsPerCharacter: 12, // was session.ts refsPerEntity (places now 8)
  refsPerPlace: 8,
  refsStyle: 8,
  refInbox: 24,
  refsProject: 150, // style + cast + places + inbox + handmade photos (conversation attachments excluded)
  handmadePhotos: 24, // photos of one handmade book (the cover and its pages); no TTL
  imagesPerMessage: MAX_IMAGE_ATTACHMENTS,
  textFilesPerMessage: 6,
  nextSteps: 6,
  editions: 19,
  glossaryTerms: 200,
  lineIdsPerOp: 80,
  reorderIds: 200,
  lineStyleBytes: 2048, // JSON size of one Line.style
  translationChars: 600,
  refNoteChars: 140,
  refNameChars: 80,
  chapterTitleChars: 60,
  readerTextChars: 140, // ReaderSettings.credits / dedication
  bookBlurbChars: 600,
  bookCredits: 8,
  bookCreditChars: 120,
  translateLineIds: 200, // SpendAction 'translate' lineIds (per-line re-translate)
  modelChanges: 20, // ImageModelLock.changes kept (newest first; models.md §3.3)
  docBytesWarn: 2_000_000, // session logs comic_doc_bytes above this
  docBytesMax: 6_000_000 // session refuses commits that would exceed this (409 LIMIT)
} as const;
export type DocLimitKey = keyof typeof DOC_LIMITS;

// --- history (versions plan §3.3; decisions V-1): one constant each, so a change is a one-line edit ---

/** "Try another version": lines per comic including "Original" (V-1: inside one comic, at most 5). */
export const MAX_ALTERNATIVES = 5;

/** Comic History caps (retention §4.4, moments §4.3, abuse §12). */
export const HISTORY_LIMITS = {
  /** Automatic (unpinned) rows kept per comic; thinning beyond it posts a notice. */
  unpinnedRows: 300,
  /** Named versions per comic (kept forever). */
  namedRows: 100,
  alternatives: MAX_ALTERNATIVES,
  /** Per-comic budget of kept `bytes_new`; above it the oldest unpinned rows are thinned, with a notice. */
  bytesPerComic: 25_000_000,
  changesPerRow: 60,
  thumbsPerRow: 8,
  /** Quiet editing: a user-only `edits` row after this many minutes, commits or pages touched. */
  quietEditMinutes: 10,
  quietEditCommits: 25,
  quietEditPages: 3,
  /** The first commit after this long a gap captures the state before it. */
  gapMinutes: 30,
  /** Consecutive AI commits at most this far apart (no user commit between) are one run. */
  aiRunGapMinutes: 10,
  /** A before-restore row is kept at least this long. */
  beforeRestoreDays: 30,
  /** Named saves that write a new row, per hour per comic (automatic captures are never throttled). */
  savesPerHour: 30,
  /** Name / note / label lengths (comic_versions checks). */
  nameChars: 80,
  noteChars: 280,
  labelChars: 160
} as const;
export type HistoryLimitKey = keyof typeof HISTORY_LIMITS;

// --- Ship 2 (K2a; pro plan §5.5): one constant each, so a change is a one-line edit ---

/** The editor's caps (pro plan §5.5). Boxes are page fractions; rotations are degrees. */
export const EDITOR_LIMITS = {
  /** Overlays (image or shape layers) per page. */
  layersPerPage: 24,
  /** Extra image sources a page's frames may show besides its own drawing (another take, an uploaded image). */
  sourcesPerPage: 2,
  /** Shortest side of a panel frame. */
  frameMin: 0.04,
  /** Largest crop zoom inside a frame (fit.s is 1..fitZoomMax). */
  fitZoomMax: 4,
  /** Panel cuts kept per drawing. */
  maxCuts: 12,
  /** Balloon rotation, ± degrees. */
  balloonRot: 45,
  /** Overlay rotation, ± degrees. */
  layerRot: 180,
  /** Tallest a balloon's minimum height may be (page fraction). */
  minHMax: 0.6,
  /** Unsent edits kept on the device (C3). */
  outboxOpsMax: 2000,
  outboxDays: 7,
  undoPersistMax: 100,
  /** Detection confidence at or above which a cut is trusted. */
  detectConfOk: 0.85,
  /** A panel enlarged past this reads soft; past upscaleBad it reads blurry. */
  upscaleSoft: 1.5,
  upscaleBad: 2.0
} as const;
export type EditorLimitKey = keyof typeof EDITOR_LIMITS;

/** Consistency caps (pro plan §5.5). */
export const CONSISTENCY_LIMITS = {
  scenes: 60,
  /** Characters whose state a page's continuity changes. */
  castChanges: 12,
  propChanges: 8,
  notes: 3,
  directionBackground: 4,
  findings: 16,
  /** Keys a VersionParts record holds (panels + the cast's sheets + places + props). */
  partsKeys: 80,
  anchorKeys: 16,
  /** Place sheets one page attaches, then prop sheets (pro plan §4.2: "≤ 2 place sheets → ≤ 2 prop sheets");
   *  anchors.ts ANCHOR_CAPS.placesPerPage / propsPerPage read them. */
  placeAnchors: 2,
  propAnchors: 2,
  maxRefsDefault: 9,
  promptChars: 9000,
  recurringPages: 2,
  recurringPanels: 3
} as const;
export type ConsistencyLimitKey = keyof typeof CONSISTENCY_LIMITS;

/** Ranges and text lengths of the Ship 2 fields (pro plan §5.2). The normalizers and the server sanitizers share them. */
export const PRO_PAGE_LIMITS = {
  frameGutterMax: 0.06,
  frameMarginMax: 0.08,
  frameBorderMax: 0.02,
  frameRadiusMax: 0.04,
  /** Smallest side of an overlay, a source crop or a cut box. */
  boxMin: 0.01,
  /** Stacking order range for frames and overlays. */
  zMax: 100,
  layerNameChars: 60,
  layerStrokeMax: 0.05,
  layerRadiusMax: 0.5,
  cutNoteChars: 160,
  sceneNameChars: 60,
  sceneTextChars: 120,
  continuityTextChars: 120,
  continuityListItems: 6,
  continuityNoteChars: 160,
  directionTextChars: 160,
  directionCastTextChars: 80,
  directionListItems: 6,
  findingNoteChars: 160,
  fixInstructionChars: 400,
  anchorKeyChars: 80,
  /** consistency.skip entries (anchor keys the user unticked). */
  skipItems: 60,
  /** consistency.maxRefs ceiling: at least the largest reference count any registered model takes (models.ts
   *  IMAGE_MODELS refs.total; a contract test holds it). The comic's model lock caps the real call. */
  maxRefsMax: 16
} as const;

// --- Pro Edit (master plan §2.3, §2.5; PE-0): one constant each, so a change is a one-line edit.
//     LOAD vs WRITE: the doc.ts load normalizers apply only the plan's own bounds (marked "plan") and the byte budgets, so
//     a rollback never truncates what a newer build stored. The bounds marked "WRITE, LEAD TO CONFIRM" were invented by
//     PE-0 (the plan names none): only the PE-SERVER sanitizer and the players apply them, and S2 may change them freely. ---

/** Page motion (`Page.motion`, the `motion` / `page_motion` ops). Times are milliseconds. */
export const MOTION_LIMITS = {
  /** Clips per page (plan §2.3). */
  clipsPerPage: 48,
  /** Keyframes per clip (plan §2.5). */
  keysPerClip: 12,
  /** Camera moves per page: at most one per panel (structural). */
  cameraMoves: DOC_LIMITS.panelsPerPage,
  /** A clip's offset from its anchor (reveal, panel or page) (plan §2.5). */
  atMsMin: -2000,
  atMsMax: 10000,
  /** A clip's duration (plan §2.5). */
  durMin: 100,
  durMax: 4000,
  /** Extra plays (plan §2.5). */
  repeatMax: 20,
  /** WRITE, LEAD TO CONFIRM: how long a page holds after its last beat. */
  holdMaxMs: 10000,
  /** WRITE, LEAD TO CONFIRM: preset parameters per clip, and the length of a text value. */
  paramsPerClip: 8,
  paramTextChars: 32,
  /** WRITE, LEAD TO CONFIRM: keyframe channels: offset x/y in page fractions ±keyOffsetMax, scale 0..keyScaleMax, rotation
   *  ±keyRotateMax degrees (t and opacity are 0..1 by definition). */
  keyOffsetMax: 1,
  keyScaleMax: 8,
  keyRotateMax: 720,
  /** JSON size of one page's motion (plan; the load normalizer drops clips past it), and of every page's motion together
   *  (plan; server sanitizer). */
  pageBytes: 16_384,
  docBytes: 262_144,
  /** Flash, flicker and blink at most this often (plan; WCAG 2.3.1; server sanitizer and the motion engine). */
  flashHzMax: 3
} as const;
export type MotionLimitKey = keyof typeof MOTION_LIMITS;

/** Procedural effects (`PageLayer.fx`) and the layer passthrough rule. */
export const FX_LIMITS = {
  /** JSON size of one layer's `fx` (plan §2.3: "At most 1 KB"). */
  fxBytes: 1024,
  /** WRITE, LEAD TO CONFIRM: parameters per effect, and the length of a text value (each generator's schema decides). */
  paramsPerFx: 16,
  paramTextChars: 32,
  /** Segments one generator may draw (PE-FX; S3 tones may draw up to tonePrimitivesMax). */
  segmentsMax: 400,
  tonePrimitivesMax: 3000,
  /** JSON size of a layer of a kind this build does not know, kept as written (opaque passthrough; plan §2.3: 2 KB). */
  opaqueLayerBytes: 2048,
  /** WRITE (fn-effects): effect overlays one page may hold (a new one past it is refused; stored pages are kept). */
  effectsPerPage: 12
} as const;
export type FxLimitKey = keyof typeof FX_LIMITS;

/** Pro text styling (lettering/style.ts PRO_STYLE_KEYS) and named styles. */
export const PRO_LETTER_LIMITS = {
  /** Stacked outline strokes on one line's text (§2.3; the load normalizer keeps at most this many too). */
  strokes: 3,
  /** WRITE bounds, LEAD TO CONFIRM (not in the plan): stroke width and glow size in em, warp −max..max. Only the client
   *  sanitizer (PE-LETTER / PE-SERVER) and the drawing apply them; the load normalizer keeps any finite stored value. */
  strokeWMax: 0.3,
  glowSizeMax: 0.5,
  warpAmountMax: 1,
  /** `letterStyle.named` (§2.3): at most this many saved styles, names of at most this many characters. */
  namedStyles: 32,
  namedNameChars: 40
} as const;
export type ProLetterLimitKey = keyof typeof PRO_LETTER_LIMITS;

/** Composed pages (LAY-1; docs/features/page-compositions.md): the catalog's bounds and the rules the Director keeps. */
export const COMPOSE_LIMITS = {
  /** Owner decision 14: two pages differ when the arrangement differs or any frame edge moves at least this much. */
  signatureEdge: 0.08,
  /** A rare composition (a splash, a montage burst) at most once in this many pages (the splash rule, generalized). */
  rareEvery: 4,
  /** The writer's MENU of composition ids per plan. */
  menuIds: 10,
  /** A page_composition restore carries the page's own sentence back (the `page` op's layout bound). */
  restoreLayoutChars: 1000,
  /** Kids books stay at or below this energy (1 calm … 5 explosive). */
  kidsEnergy: 3,
  /** The Layout sheet: big cards for kids. */
  kidsCards: 3,
  /** A composition's split between tiers. */
  splitMin: 0.3,
  splitMax: 0.7,
  // ── Drawn to the layout (LAY-2) ──
  /** A shaped cell's polygon: convex, 3 to this many points (frame units). */
  polyPoints: 8,
  /** A composition's offset shadow: |dx|, |dy| at most this (page units). */
  shadowMax: 0.02,
  /** The cells guide keeps at least this much white paper between neighbouring cells (and around an inset). */
  guideGapMin: 0.015,
  /** The cells guide grows each frame by this factor about its centre, so a drawing that drifts a little never shows
   *  white inside the cut. */
  fitSlack: 1.08,
  /** The prompt keeps faces at least this far inside a cell's edges (a share of the cell). */
  faceInset: 0.08,
  /** measureCells: a page scoring at least this followed its layout (composed). */
  cellsOk: 0.85,
  /** measureCells: at least this is composed with slack ("cropped tight"); below it, the page is shown as drawn. */
  cellsLoose: 0.6,
  /** measureCells: the drawing may sit this far off its cells (a share of the page) and still be found. */
  cellsShift: 0.03,
  // ── Shape it by hand (LAY-3) ──
  /** A slanted line between pictures rises at most this much across its length (page units). */
  slantMax: 0.12,
  /** Breathing room: at most this much extra white between pictures (page units). */
  spaceMax: 0.03
} as const;
