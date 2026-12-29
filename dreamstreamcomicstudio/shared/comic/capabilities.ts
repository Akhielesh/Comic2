// What a user may do in the studio (contract §3.3). Single source: server access.ts and the client read it.
// Mode (Easy/Pro) is a VIEW; `proEditor` is the only permission behind the Pro editor.

import type { AnchorKinds } from './anchors.js';
import type { QualityTier } from './doc.js';
import type { ContentRating } from './safety.js';
import { DOC_LIMITS, MAX_ALTERNATIVES } from './limits.js';

export type StudioMode = 'easy' | 'pro';
export type PlanClass = 'free' | 'paid' | 'admin';
/** Single source; server/src/comic/access.ts and services/modelAccessPolicy.ts import it. */
export const PAID_PLAN_IDS = ['creator', 'pro', 'studio', 'custom', 'admin'] as const;
/** decisions-final #1: the Pro editor is free for everyone now. Flip to false → paid plans + admins only. */
export const PRO_EDITOR_FOR_ALL = true;

export interface StudioCaps {
  plan: PlanClass;
  /** Spend runs on the user's own key (labels show no markup). */
  byok: boolean;
  /** Quality tiers that will run for this user. */
  qualityTiers: QualityTier[];
  /** Advanced image-model picker allowed. */
  modelOverride: boolean;
  /** format.pageCount ceiling (≤ DOC_LIMITS.pages). */
  maxPages: number;
  /** UI density default when the user never picked a mode. */
  defaultMode: StudioMode;
  /** Pro lettering inspector + Pro board controls. Mode is a VIEW; this is the only permission. */
  proEditor: boolean;
  /** Reserved paid extra (custom font upload, saved lettering kits). false for everyone this iteration. */
  customFonts: boolean;
  /** Account-age ceiling computed server-side from profile_private.dob; the DOB never leaves the server. */
  ratingCeiling: ContentRating;
  /** UI hint for admin-only consoles (server re-checks requireAdmin). */
  admin: boolean;
  /** Optional usage snapshot (P2-AMEND, from P1-LIMITS). Never dollars: governed users see "usage left" only.
   *  Absent = unknown; UsageSlot fetches /api/usage/allowance itself, so nothing depends on it. */
  usage?: StudioUsage;
  // --- history (versions plan §3.3; H0). Optional: absent = off, so caps without them are unchanged on the wire ---
  /** Comic History is on (server env COMIC_HISTORY=1, set after the client ships). Read via historyEnabled(). */
  history?: boolean;
  /** "Try another version" lines per comic (default MAX_ALTERNATIVES; the decisions-final #1 pattern). */
  maxAlternatives?: number;
  // --- consistency anchors (pro plan §4.8; B4) ---
  /** The anchor kinds the server's runs use: anchorKindsFromFlag(COMIC_CONSISTENCY_ANCHORS), filled by access.ts
   *  studioCapsFor. Unset env = ANCHOR_KINDS_OFF (every kind off). The client passes it to summarizeBook's
   *  `consistency` option and quoteRenderPages' `anchors`, so its quotes use the server's kinds. Absent = every kind off. */
  anchorKinds?: AnchorKinds;
  // --- live agent, dialogue and the Pro editor v2 (agent-editor plan §5; K3). Optional: absent = off (an older server) ---
  /** The live agent's parts: the visible message queue (A1), server steering (A2/A4), the conflict guard and card (A3).
   *  Filled by access.ts from COMIC_LIVE_QUEUE / COMIC_STEER / COMIC_CONFLICT_GUARD (stages off | admins | all). */
  liveAgent?: LiveAgentCaps;
  /** Clear dialogue edits answered with no model call (B3 fast path; COMIC_DIALOGUE_FAST). */
  dialogueFast?: boolean;
  /** The Pro editor v2: docked inspector, numeric fields, Layers, rotation, named styles (C-*; COMIC_PRO_EDITOR_V2). */
  proEditorV2?: boolean;
  // --- Pro Edit (master plan §2.10; PE-0). Optional: absent = off (an older server). Filled by access.ts. ---
  /** The Easy Animate row, the Animate timeline, motion in the editor and "Export this page as video" (COMIC_PRO_MOTION). */
  proMotion?: boolean;
  /** The Stickers tab (COMIC_PRO_STICKERS; after the licence gate and the credits block). */
  proStickers?: boolean;
  /** Readers play the creator's motion (COMIC_READER_MOTION; stages off | all only: readers are not signed in). */
  readerMotion?: boolean;
  // --- the Director's voice (simple-creation.md; KID-1). Optional: absent = off (an older server) ---
  /** The simple and young voices, the per-comic voice choice and More (COMIC_SIMPLE, off | admins | all). */
  simple?: boolean;
  /**
   * An under-13 account: the account-age ceiling lookup succeeded AND it said PG. A failed lookup (PG by default) and a
   * missing birth date never set it. Caps only: never in the doc, the logs or a snapshot.
   */
  youngCreator?: true;
  // --- Your drawings lead (style-from-drawings.md; STY-1). Optional: absent = off (an older server) ---
  /** A comic's own drawings can lead its look (COMIC_STYLE_SAMPLES, off | admins | all). */
  styleSamples?: boolean;
  /** Table read (TR-1): the cast records the script after Approve (COMIC_TABLE_READ, off | admins | all). Absent = off. */
  tableRead?: boolean;
  /**
   * Table read: whether a voice key can record for this person (server/src/comic/tableRead/run.ts tableReadKeyOf: the
   * platform's Gemini key for DreamStream's allowance, an own-key person's own Gemini key). false: the sheet says why in
   * one line and offers nothing paid. Absent: unknown (an older server); the server still refuses without a key.
   */
  tableReadKey?: boolean;
  /** Table read: the voice model the server records with when it is not the price book's default (COMIC_TTS_MODEL), so
   *  the sheet quotes the same rates the server charges. */
  tableReadModel?: string;
  /**
   * A preset look's preview joins the comic as an inspiration sample ("Use this look" in Style; STY-5,
   * COMIC_LIBRARY_PRESET_BOARD, off | admins | all). Absent = off: presets apply their words only, as before.
   */
  presetBoard?: boolean;
  /** Page 1 that missed the drawings in Exactly pauses the run (COMIC_STYLE_PAUSE, off | admins | all; off: a note, the
   *  run goes on). Absent = off. */
  stylePause?: boolean;
  // --- Composed pages (page-compositions.md; LAY-2). Optional: absent = off (an older server) ---
  /** Composed pages: the Director's and the Layout sheet's compositions, drawn into borderless cells
   *  (COMIC_COMPOSED_PAGES, off | admins | all). */
  composedPages?: boolean;
  /** Page layouts chosen for each page's moment, drawn from plain rows as ever: no guide picture, no extra cost
   *  (COMIC_COMPOSED_LAYOUTS, off | admins | all). composedPages adds drawing into cells. */
  composedLayouts?: boolean;
  // --- Point and say (direct.md § Point and say; VIS-3). Optional: absent = off (an older server) ---
  /** Doodles and pose pictures go to the drawing as guide images (COMIC_DRAW_GUIDES, off | admins | all). Off, pins,
   *  their words and numbered spots still work for everyone; only "Draw it" and the guide pictures wait. */
  drawGuides?: boolean;
  // --- Scheduled releases (publishing-releases.md § Out on Friday; PUB-5). Optional: absent = off ---
  /**
   * The release column is there (server/sql/comic_release_schedule.sql applied; a server-side probe, access.ts), so a
   * publish may carry a release time: the When step, the Release row, teasers and Coming soon show only with it.
   */
  releaseScheduling?: boolean;
  // --- The first-comic coach (first-comic-coach.md; fn-coach). Optional: absent = off (an older server) ---
  /**
   * This person has at most one comic (server/src/comic/access.ts, one small read of their own projects, cached), so
   * the studio shows the first-comic coach and the Director's VOICE carries its three first-comic lines. Only ever
   * `true`; a failed or unavailable lookup never sets it. Behind COMIC_COACH (off | admins | all).
   */
  firstComic?: true;
}

/** agent-editor plan §3 Track A, one switch per part (each its own flag stage). */
export interface LiveAgentCaps {
  queue: boolean;
  steer: boolean;
  conflicts: boolean;
}

/** "Usage left" for the header meter and quotes (percentages only — no USD ever reaches a governed user). */
export interface StudioUsage {
  /** The account runs on the platform allowance (not BYOK, not admin). */
  governed: boolean;
  /** 0..100. */
  pctLeft: number;
  exhausted: boolean;
  /** Share of the allowance one Standard page costs (0..100), or null when unknown. */
  pctPerStandardPage: number | null;
}

/** A well-formed StudioUsage (numbers clamped to 0..100) or undefined. */
export function sanitizeStudioUsage(value: unknown): StudioUsage | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.governed !== 'boolean' || typeof v.pctLeft !== 'number' || !Number.isFinite(v.pctLeft)) return undefined;
  const pct = (n: number) => Math.min(100, Math.max(0, n));
  const per = typeof v.pctPerStandardPage === 'number' && Number.isFinite(v.pctPerStandardPage) ? pct(v.pctPerStandardPage) : null;
  return { governed: v.governed, pctLeft: pct(v.pctLeft), exhausted: v.exhausted === true, pctPerStandardPage: per };
}

export const DEFAULT_CAPS: StudioCaps = {
  plan: 'free', byok: false, qualityTiers: ['draft', 'standard'], modelOverride: false,
  maxPages: DOC_LIMITS.pages, defaultMode: 'easy', proEditor: PRO_EDITOR_FOR_ALL,
  customFonts: false, ratingCeiling: 'PG-13', admin: false
};

export function resolveStudioCaps(i: {
  planId?: string | null; byok: boolean; isAdmin: boolean; ratingCeiling?: ContentRating;
}): StudioCaps {
  const plan = (i.planId || 'free').toLowerCase();
  const paid = i.isAdmin || (PAID_PLAN_IDS as readonly string[]).includes(plan);
  const anyKey = paid || i.byok;
  return {
    ...DEFAULT_CAPS,
    plan: i.isAdmin ? 'admin' : paid ? 'paid' : 'free',
    byok: i.byok,
    qualityTiers: anyKey ? ['draft', 'standard', 'pro'] : ['draft', 'standard'],
    modelOverride: anyKey,
    defaultMode: paid ? 'pro' : 'easy',
    proEditor: PRO_EDITOR_FOR_ALL || paid,
    ratingCeiling: i.ratingCeiling ?? 'PG-13',
    admin: i.isAdmin
  };
}

// --- history (versions plan §3.3; H0) ---

/** The server env flag that turns Comic History on ('1' / 'true'). Unset = off: nothing observable changes. */
export const HISTORY_ENV = 'COMIC_HISTORY';
export const historyFlagOn = (value: unknown): boolean => value === '1' || value === 'true';
/** History is on for these caps (absent = off). */
export const historyEnabled = (caps: Pick<StudioCaps, 'history'> | null | undefined): boolean => caps?.history === true;
/** "Try another version" lines allowed (always ≥ 1, never above MAX_ALTERNATIVES unless raised there). */
export const maxAlternativesOf = (caps: Pick<StudioCaps, 'maxAlternatives'> | null | undefined): number => {
  const n = caps?.maxAlternatives;
  return typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.floor(n) : MAX_ALTERNATIVES;
};
/** Caps with history turned on when `on` (and the SAME object when off, so nothing changes on the wire). */
export const withHistoryCaps = (caps: StudioCaps, on: boolean): StudioCaps =>
  on ? { ...caps, history: true, maxAlternatives: maxAlternativesOf(caps) } : caps;

// --- live agent, dialogue and the Pro editor v2 (agent-editor plan §5; owner decision D9; K3) ---

/** Who a feature flag admits (the shared/platform/flags.ts stage pattern, with 'all' for everyone). */
export type FlagStage = 'off' | 'admins' | 'all';

/** The server env var behind each studio flag. The client never reads env: it reads the caps access.ts fills. */
export const LIVE_FLAG_ENV = {
  queue: 'COMIC_LIVE_QUEUE',
  steer: 'COMIC_STEER',
  conflicts: 'COMIC_CONFLICT_GUARD',
  dialogueFast: 'COMIC_DIALOGUE_FAST',
  proEditorV2: 'COMIC_PRO_EDITOR_V2'
} as const;
export type LiveFlag = keyof typeof LIVE_FLAG_ENV;

/** Stage when the env var is unset or unreadable (plan §5, D9): the queue, the conflict guard and the Pro editor v2 start
 *  with admins; steering (D2) and the dialogue fast path (D4) start off. */
export const LIVE_FLAG_DEFAULTS: Readonly<Record<LiveFlag, FlagStage>> = {
  queue: 'admins',
  steer: 'off',
  conflicts: 'admins',
  dialogueFast: 'off',
  proEditorV2: 'admins'
};

/**
 * One env value → a stage. 'off' | 'admins' | 'all' (case and spaces ignored); 'everyone' = 'all'; a bare switch
 * ('on', 'true', '1', 'yes') turns a flag on for ADMINS only (D4: "admins when on"; everyone needs an explicit 'all');
 * 'false' / '0' / 'no' = off; unset or anything else → `fallback`. Pure; never throws.
 */
export const parseFlagStage = (value: unknown, fallback: FlagStage): FlagStage => {
  if (typeof value !== 'string') return fallback;
  const v = value.trim().toLowerCase();
  if (v === 'off' || v === 'false' || v === '0' || v === 'no') return 'off';
  if (v === 'admins' || v === 'admin' || v === 'on' || v === 'true' || v === '1' || v === 'yes') return 'admins';
  if (v === 'all' || v === 'everyone') return 'all';
  return fallback;
};

/** Whether a stage admits this user (admin status decides 'admins'). */
export const stageAllows = (stage: FlagStage, isAdmin: boolean): boolean => stage === 'all' || (stage === 'admins' && isAdmin);

/** The live-agent, dialogue and Pro editor v2 caps for one user, from the server env (access.ts studioCapsFor). */
export const liveCapsFromEnv = (
  env: Readonly<Record<string, string | undefined>>,
  isAdmin: boolean
): Required<Pick<StudioCaps, 'liveAgent' | 'dialogueFast' | 'proEditorV2'>> => {
  const on = (flag: LiveFlag) => stageAllows(parseFlagStage(env[LIVE_FLAG_ENV[flag]], LIVE_FLAG_DEFAULTS[flag]), isAdmin);
  return {
    liveAgent: { queue: on('queue'), steer: on('steer'), conflicts: on('conflicts') },
    dialogueFast: on('dialogueFast'),
    proEditorV2: on('proEditorV2')
  };
};

type LiveCapsView = Pick<StudioCaps, 'liveAgent' | 'dialogueFast' | 'proEditorV2'> | null | undefined;
/** Readers (absent = off, so DEFAULT_CAPS and an older server leave every new behaviour off). */
export const liveQueueOn = (caps: LiveCapsView): boolean => caps?.liveAgent?.queue === true;
export const steerOn = (caps: LiveCapsView): boolean => caps?.liveAgent?.steer === true;
export const conflictGuardOn = (caps: LiveCapsView): boolean => caps?.liveAgent?.conflicts === true;
export const dialogueFastOn = (caps: LiveCapsView): boolean => caps?.dialogueFast === true;
export const proEditorV2On = (caps: LiveCapsView): boolean => caps?.proEditorV2 === true;

// --- Pro Edit (master plan §2.10; PE-0): the motion, stickers and reader-motion flags ---

/** The server env var behind each Pro Edit flag (read by access.ts; the client reads caps only). */
export const PRO_FLAG_ENV = {
  proMotion: 'COMIC_PRO_MOTION',
  proStickers: 'COMIC_PRO_STICKERS',
  readerMotion: 'COMIC_READER_MOTION'
} as const;
export type ProFlag = keyof typeof PRO_FLAG_ENV;

/** Every Pro Edit flag starts off (§2.10): motion goes to admins after S3, stickers after D6 and the licence gate,
 *  reader motion to everyone once the reduced-motion and Calm checks pass on the public reader. */
export const PRO_FLAG_DEFAULTS: Readonly<Record<ProFlag, FlagStage>> = {
  proMotion: 'off',
  proStickers: 'off',
  readerMotion: 'off'
};

/** The COMIC_READER_MOTION values that turn reader motion on for everyone (case and spaces ignored). */
const READER_MOTION_ON: ReadonlySet<string> = new Set(['on', 'true', '1', 'all', 'everyone']);

/**
 * COMIC_READER_MOTION's stage: 'off' | 'all' only. A bare switch ('on', 'true', '1') or 'all' / 'everyone' turns it on
 * for EVERYONE: unlike the other flags there is no admins-only reading of a bare 'on', since that would leave a
 * switched-on flag silently off. 'admins' stays OFF for readers: the public reader serves signed-out readers, whose
 * admin status cannot be checked, so an admins stage cannot be honoured there, and it must never widen to everyone.
 * Unset, 'off' and any other value are off (PRO_FLAG_DEFAULTS.readerMotion is 'off').
 */
export const readerMotionStage = (value: unknown): 'off' | 'all' =>
  typeof value === 'string' && READER_MOTION_ON.has(value.trim().toLowerCase()) ? 'all' : 'off';

/** The Pro Edit caps for one user, from the server env (access.ts studioCapsFor). The W0 stage pattern: off | admins |
 *  all for motion and stickers (a bare switch = admins only), off | all for reader motion (a bare switch = everyone;
 *  readerMotionStage). */
export const proCapsFromEnv = (
  env: Readonly<Record<string, string | undefined>>,
  isAdmin: boolean
): Required<Pick<StudioCaps, 'proMotion' | 'proStickers' | 'readerMotion'>> => {
  const on = (flag: Exclude<ProFlag, 'readerMotion'>) => stageAllows(parseFlagStage(env[PRO_FLAG_ENV[flag]], PRO_FLAG_DEFAULTS[flag]), isAdmin);
  return {
    proMotion: on('proMotion'),
    proStickers: on('proStickers'),
    readerMotion: readerMotionStage(env[PRO_FLAG_ENV.readerMotion]) === 'all'
  };
};

type ProCapsView = Pick<StudioCaps, 'proMotion' | 'proStickers' | 'readerMotion'> | null | undefined;
/** Readers (absent = off, so DEFAULT_CAPS and an older server leave every Pro Edit behaviour off). */
export const proMotionOn = (caps: ProCapsView): boolean => caps?.proMotion === true;
export const proStickersOn = (caps: ProCapsView): boolean => caps?.proStickers === true;
export const readerMotionOn = (caps: ProCapsView): boolean => caps?.readerMotion === true;

// --- the Director's voice (simple-creation.md; KID-1) ---

/** The server env var behind the simple and young voices (the kill switch; shipped as 'all'). */
export const SIMPLE_ENV = 'COMIC_SIMPLE';
/** Unset = everyone (owner decision #22: on for all from merge, kept as a kill switch). */
export const SIMPLE_FLAG_DEFAULT: FlagStage = 'all';

/** caps.simple for one user, from the server env (access.ts studioCapsFor). */
export const simpleCapsFromEnv = (env: Readonly<Record<string, string | undefined>>, isAdmin: boolean): Required<Pick<StudioCaps, 'simple'>> => ({
  simple: stageAllows(parseFlagStage(env[SIMPLE_ENV], SIMPLE_FLAG_DEFAULT), isAdmin)
});

/** The voices are on for these caps (absent = off: an older server talks as it always did). */
export const simpleOn = (caps: Pick<StudioCaps, 'simple'> | null | undefined): boolean => caps?.simple === true;
/** An under-13 account (absent = not known to be one). */
export const youngCreatorOf = (caps: Pick<StudioCaps, 'youngCreator'> | null | undefined): boolean => caps?.youngCreator === true;

// --- Your drawings lead (style-from-drawings.md; STY-1) ---

/** The server env var behind "Your drawings lead" (the kill switch; shipped as 'all'). */
export const STYLE_SAMPLES_ENV = 'COMIC_STYLE_SAMPLES';
/** Unset = everyone (owner decision #22: on for all from merge, kept as a kill switch). */
export const STYLE_SAMPLES_FLAG_DEFAULT: FlagStage = 'all';

/** caps.styleSamples for one user, from the server env (access.ts studioCapsFor). */
export const styleSamplesCapsFromEnv = (env: Readonly<Record<string, string | undefined>>, isAdmin: boolean): Required<Pick<StudioCaps, 'styleSamples'>> => ({
  styleSamples: stageAllows(parseFlagStage(env[STYLE_SAMPLES_ENV], STYLE_SAMPLES_FLAG_DEFAULT), isAdmin)
});

/** Drawings can lead for these caps (absent = off: an older server compiles as it always did). */
export const styleSamplesOn = (caps: Pick<StudioCaps, 'styleSamples'> | null | undefined): boolean => caps?.styleSamples === true;

// --- A preset look's preview as a sample (style-from-drawings.md § Studio Originals as looks; STY-5) ---

/** The server env var behind a preset's preview joining the comic as an inspiration sample. */
export const PRESET_BOARD_ENV = 'COMIC_LIBRARY_PRESET_BOARD';
/** Unset = off (the code default); production names `admins` in api-proxy/wrangler.jsonc (owner decision #22). */
export const PRESET_BOARD_FLAG_DEFAULT: FlagStage = 'off';

/** caps.presetBoard for one user, from the server env (access.ts studioCapsFor). A bare 'true' admits admins only. */
export const presetBoardCapsFromEnv = (env: Readonly<Record<string, string | undefined>>, isAdmin: boolean): Required<Pick<StudioCaps, 'presetBoard'>> => ({
  presetBoard: stageAllows(parseFlagStage(env[PRESET_BOARD_ENV], PRESET_BOARD_FLAG_DEFAULT), isAdmin)
});

/** A preset's preview may join as a sample for these caps (absent = off). */
export const presetBoardOn = (caps: Pick<StudioCaps, 'presetBoard'> | null | undefined): boolean => caps?.presetBoard === true;

// --- Same hand on every page (style-from-drawings.md § Same hand; STY-3) ---

/** The kill switch of the page-1 pause (owner decision 7): off turns the pause into a note and the run goes on. */
export const STYLE_PAUSE_ENV = 'COMIC_STYLE_PAUSE';
/** Unset = everyone (the pause is on by default). */
export const STYLE_PAUSE_FLAG_DEFAULT: FlagStage = 'all';

/** caps.stylePause for one user, from the server env (access.ts studioCapsFor). */
export const stylePauseCapsFromEnv = (env: Readonly<Record<string, string | undefined>>, isAdmin: boolean): Required<Pick<StudioCaps, 'stylePause'>> => ({
  stylePause: stageAllows(parseFlagStage(env[STYLE_PAUSE_ENV], STYLE_PAUSE_FLAG_DEFAULT), isAdmin)
});

/** A page-1 miss pauses the run for these caps (absent = off: a note only). */
export const stylePauseOn = (caps: Pick<StudioCaps, 'stylePause'> | null | undefined): boolean => caps?.stylePause === true;

// --- Table read (docs/features/table-read.md; TR-1) ---

/** The kill switch of the cast Table read (owner decision 23). Nothing ever spends without Approve either way. */
export const TABLE_READ_ENV = 'COMIC_TABLE_READ';
/** Unset = everyone. */
export const TABLE_READ_FLAG_DEFAULT: FlagStage = 'all';

/** The voice model a table read records with (unset or malformed: the price book's default, TTS_MODEL_DEFAULT). */
export const TTS_MODEL_ENV = 'COMIC_TTS_MODEL';
const TTS_MODEL_RE = /^[a-z0-9][a-z0-9.-]{2,80}$/i;

/** The voice model the server env names, when it names a well-formed one ("google/" is dropped); else undefined. */
export const ttsModelFromEnv = (env: Readonly<Record<string, string | undefined>>): string | undefined => {
  const m = (env[TTS_MODEL_ENV] || '').trim().replace(/^google\//, '');
  return TTS_MODEL_RE.test(m) ? m : undefined;
};

/** A voice model id the client may quote with (caps.tableReadModel as it arrives over the wire). */
export const isTtsModelId = (v: unknown): v is string => typeof v === 'string' && TTS_MODEL_RE.test(v);

/** caps.tableRead (and the voice model when the env names one) for one user, from the server env (access.ts studioCapsFor). */
export const tableReadCapsFromEnv = (env: Readonly<Record<string, string | undefined>>, isAdmin: boolean): Pick<StudioCaps, 'tableRead' | 'tableReadModel'> => {
  const tableRead = stageAllows(parseFlagStage(env[TABLE_READ_ENV], TABLE_READ_FLAG_DEFAULT), isAdmin);
  const model = tableRead ? ttsModelFromEnv(env) : undefined;
  return { tableRead, ...(model ? { tableReadModel: model } : {}) };
};

/** The cast Table read is offered for these caps (absent = off: an older server; the device's Read to me stays). */
export const tableReadOn = (caps: Pick<StudioCaps, 'tableRead'> | null | undefined): boolean => caps?.tableRead === true;

// --- Composed pages (page-compositions.md § Drawn to the layout; LAY-2) ---

/** The server env var behind composed pages (compositions, drawing into cells, re-crops). */
export const COMPOSED_PAGES_ENV = 'COMIC_COMPOSED_PAGES';
/** Unset = admins, exactly LAY-1's admin-only gate; production names `admins` in api-proxy/wrangler.jsonc and moves to
 *  `all` after the owner's eval. */
export const COMPOSED_PAGES_FLAG_DEFAULT: FlagStage = 'admins';

/** caps.composedPages for one user, from the server env (access.ts studioCapsFor). */
export const composedPagesCapsFromEnv = (env: Readonly<Record<string, string | undefined>>, isAdmin: boolean): Required<Pick<StudioCaps, 'composedPages'>> => ({
  composedPages: stageAllows(parseFlagStage(env[COMPOSED_PAGES_ENV], COMPOSED_PAGES_FLAG_DEFAULT), isAdmin)
});

/** The server env var behind page layouts for everyone: the family, the Director's choice, the Layout sheet and Shuffle. */
export const COMPOSED_LAYOUTS_ENV = 'COMIC_COMPOSED_LAYOUTS';
/** Unset = all: choosing among layouts the plain drawing path already draws is free. `off` is the kill switch. */
export const COMPOSED_LAYOUTS_FLAG_DEFAULT: FlagStage = 'all';

/** caps.composedLayouts for one user, from the server env (access.ts studioCapsFor). */
export const composedLayoutsCapsFromEnv = (env: Readonly<Record<string, string | undefined>>, isAdmin: boolean): Required<Pick<StudioCaps, 'composedLayouts'>> => ({
  composedLayouts: stageAllows(parseFlagStage(env[COMPOSED_LAYOUTS_ENV], COMPOSED_LAYOUTS_FLAG_DEFAULT), isAdmin)
});

// --- Guide pictures (direct.md § Point and say; VIS-3, VIS-4) ---

/** The server env var behind guide pictures: the person's doodles (VIS-3) and pose guides (VIS-4) sent to the drawing. */
export const DRAW_GUIDES_ENV = 'COMIC_DRAW_GUIDES';
/** Unset = admins (owner decision 22): production names `admins` in api-proxy/wrangler.jsonc and moves to `all` after the
 *  owner's directEval (pose match ≥ 70%, stray guide lines on ≤ 2% of pages). */
export const DRAW_GUIDES_FLAG_DEFAULT: FlagStage = 'admins';

/** caps.drawGuides for one user, from the server env (access.ts studioCapsFor). */
export const drawGuidesCapsFromEnv = (env: Readonly<Record<string, string | undefined>>, isAdmin: boolean): Required<Pick<StudioCaps, 'drawGuides'>> => ({
  drawGuides: stageAllows(parseFlagStage(env[DRAW_GUIDES_ENV], DRAW_GUIDES_FLAG_DEFAULT), isAdmin)
});

/** Guide pictures are on for these caps (absent = off). */
export const drawGuidesOn = (caps: Pick<StudioCaps, 'drawGuides'> | null | undefined): boolean => caps?.drawGuides === true;

// --- The first-comic coach (docs/features/first-comic-coach.md; fn-coach) ---

/** The kill switch of the first-comic coach (the trail line, the one-time tips and the Director's first-comic lines). */
export const COACH_ENV = 'COMIC_COACH';
/** Unset = everyone. */
export const COACH_FLAG_DEFAULT: FlagStage = 'all';

/** Whether the coach may run for this user at all (access.ts studioCapsFor reads the project count only when it may). */
export const coachAllowedFromEnv = (env: Readonly<Record<string, string | undefined>>, isAdmin: boolean): boolean =>
  stageAllows(parseFlagStage(env[COACH_ENV], COACH_FLAG_DEFAULT), isAdmin);

/** A first comic for these caps (absent = not one, or an older server). */
export const firstComicOf = (caps: Pick<StudioCaps, 'firstComic'> | null | undefined): boolean => caps?.firstComic === true;
