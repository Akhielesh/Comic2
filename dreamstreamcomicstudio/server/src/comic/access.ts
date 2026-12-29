// What a user may do in Comic Studio (contract §3.3): plan, own key, admin and the
// account-age rating ceiling, resolved once per request into StudioCaps.
//
// Draft and Standard run on the everyday model and are open to everyone; every image and text
// call is metered against the user's usage budget by billing.ts (METERING_ENABLED, independent
// of Stripe). Pro quality and the advanced model picker cost ~2.6x per page:
//   - with Stripe billing ON they need a paid plan (a plan-lookup failure fails OPEN — a ledger
//     hiccup must never lock a paying user out of the tier they pay for);
//   - with billing OFF (production today) there are no plans, so they are for admins, the user's
//     own key (they pay the provider), exempt budget rows and rows with `allow_pro` only — a
//     governed user keeps the Easy AND Pro editors (decisions-final #1) but renders on
//     Draft/Standard. A failed budget lookup fails CLOSED to Draft/Standard (the cheap default).
// The admin lookup fails CLOSED (admin is only a UI hint; admin routes re-check requireAdmin).
// The account ceiling fails to PG: a lookup hiccup must never lift a young account's ceiling.

import type { Request } from 'express';
import type { QualityTier } from '../../../shared/comic/doc.js';
import { ANCHORS_ENV, anchorKindsFromFlag } from '../../../shared/comic/anchors.js';
import { PAID_PLAN_IDS, coachAllowedFromEnv, composedLayoutsCapsFromEnv, composedPagesCapsFromEnv, drawGuidesCapsFromEnv, liveCapsFromEnv, presetBoardCapsFromEnv, proCapsFromEnv, resolveStudioCaps, simpleCapsFromEnv, styleSamplesCapsFromEnv, stylePauseCapsFromEnv, tableReadCapsFromEnv, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { isContentRating, type ContentRating } from '../../../shared/comic/safety.js';
import { BILLING_ENABLED } from '../config.js';
import { TtlCache } from '../lib/cache.js';
import { logger } from '../lib/logger.js';
import { getBillingSummary } from '../services/billingLedger.js';
import { getAllowanceStatus, meteringEnabled } from '../services/platformAllowance.js';
import { getUserRoles, isBootstrapAdminEmail } from '../services/rbac.js';
import { getSupabaseAdmin, getSupabaseCapabilityStatus } from '../services/supabase.js';
import { accountCeilingFor } from './safety/index.js';

export const PRO_QUALITY_DENIED_MESSAGE =
  'Pro quality uses Nano Banana Pro and needs a paid plan or your own Gemini/OpenRouter key.';

/** Billing off + usage budget: Pro isn't part of the included usage (no plan to buy yet). */
export const PRO_QUALITY_USAGE_MESSAGE =
  "Pro quality uses Nano Banana Pro, which isn't part of your included usage yet — Standard looks great, or add your own Gemini/OpenRouter key in Settings → API keys for Pro.";

/** Plans that include Pro quality (single source: shared/comic/capabilities.ts PAID_PLAN_IDS). */
export const PAID_PLAN_TIERS: ReadonlySet<string> = new Set<string>(PAID_PLAN_IDS);

/** Ceiling used when the account-age lookup fails (never lifts a young account's ceiling). */
export const CEILING_ON_LOOKUP_FAILURE: ContentRating = 'PG';

/** userId → plan id, briefly cached (a render burst checks access once per page). */
const planCache = new TtlCache<string>(60_000, 2000);
/** userId → admin role, briefly cached (roles change rarely; admin routes re-check). */
const adminCache = new TtlCache<boolean>(60_000, 2000);

/**
 * userId → the ids of up to FIRST_COMIC_MAX + 1 of their comics (the first-comic coach), briefly cached: every turn reads
 * the caps. The ids, not a yes/no: whether a comic is someone's first depends on which comic is asking.
 */
const firstComicCache = new TtlCache<readonly string[] | null>(60_000, 2000);

/**
 * Forget a person's cached comic ids (the create route calls it before and after it makes a comic), so the next caps
 * read counts the comic just made: a second comic is never read as a first from a count taken before it existed.
 */
export const forgetFirstComic = (userId: string | null | undefined): void => {
  if (userId) firstComicCache.delete(userId);
};

/** Test hook. */
export const __resetAccessCacheForTests = (): void => {
  planCache.clear();
  adminCache.clear();
  firstComicCache.clear();
};

export interface UsageBudgetFlags {
  /** The usage budget limits this user (non-admin, not exempt). */
  governed: boolean;
  /** Budget row flag: Pro quality + model picker while billing is off. */
  allowPro: boolean;
}

export interface QualityAccessDeps {
  planFor?: (userId: string) => Promise<string>;
  billingEnabled?: boolean;
  /** Override METERING_ENABLED (tests). */
  meteringEnabled?: boolean;
  /** Usage-budget flags (default: the cached usage status; throws when unavailable). */
  budgetFlagsFor?: (userId: string) => Promise<UsageBudgetFlags>;
  /** Admin role lookup (default: bootstrap admin emails + user_roles, cached 60 s). */
  isAdminFor?: (req: Request) => Promise<boolean>;
}

const defaultBudgetFlagsFor = async (userId: string): Promise<UsageBudgetFlags> => {
  const status = await getAllowanceStatus(userId);
  if (!status.enabled) throw new Error('usage status unavailable');
  return { governed: status.governed, allowPro: status.allowPro };
};

/** May a non-BYOK user render Pro while billing is off? Admin, exempt or `allow_pro` only; lookups fail closed. */
const proAllowedWithoutBilling = async (req: Request, deps: QualityAccessDeps, isAdmin?: boolean): Promise<boolean> => {
  if (!(deps.meteringEnabled ?? meteringEnabled())) return true; // nothing is metered: legacy open gate
  const userId = req?.user?.id;
  if (!userId) return false;
  const admin =
    isAdmin ??
    (await (deps.isAdminFor || defaultIsAdminFor)(req).catch((err) => {
      logger.warn('comic_caps_admin_lookup_failed', { userId, message: (err as Error)?.message });
      return false;
    }));
  if (admin) return true;
  try {
    const flags = await (deps.budgetFlagsFor || defaultBudgetFlagsFor)(userId);
    return !flags.governed || flags.allowPro;
  } catch (err) {
    logger.warn('comic_caps_budget_lookup_failed', { userId, message: (err as Error)?.message });
    return false;
  }
};

const defaultPlanFor = async (userId: string): Promise<string> => String((await getBillingSummary(userId)).plan.id || 'free');

const isPaidPlan = (plan: string | null | undefined): boolean => PAID_PLAN_TIERS.has(String(plan || '').trim().toLowerCase());

/** Legacy Pro-tier check (kept for `ctx.qualityDenied`; caps are the source of truth). */
export async function checkQualityAccess(
  req: Request,
  tier: QualityTier,
  byok: boolean,
  deps: QualityAccessDeps = {}
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (tier !== 'pro') return { ok: true };
  if (byok) return { ok: true };
  // Without billing there are no plans to gate on: the usage budget decides.
  if (!(deps.billingEnabled ?? BILLING_ENABLED)) {
    return (await proAllowedWithoutBilling(req, deps)) ? { ok: true } : { ok: false, message: PRO_QUALITY_USAGE_MESSAGE };
  }

  const userId = req?.user?.id;
  if (!userId) return { ok: false, message: PRO_QUALITY_DENIED_MESSAGE };

  let plan: string;
  try {
    plan = await planCache.getOrSet(userId, () => (deps.planFor || defaultPlanFor)(userId));
  } catch (err) {
    logger.warn('comic_quality_access_lookup_failed', { userId, message: (err as Error)?.message });
    return { ok: true };
  }
  return isPaidPlan(plan) ? { ok: true } : { ok: false, message: PRO_QUALITY_DENIED_MESSAGE };
}

// ── StudioCaps ───────────────────────────────────────────────────────────────

export interface StudioCapsDeps extends QualityAccessDeps {
  /** Account-age ceiling (default: the safety seam, profile_private.dob, 10-min LRU there). */
  accountCeilingFor?: (userId: string) => Promise<ContentRating>;
  /**
   * PUB-5: whether the release column is there (default: the publication store's probe, cached; no service key = no).
   * caps.releaseScheduling is set only when it says yes.
   */
  releaseColumnReady?: () => Promise<boolean>;
  /**
   * fn-coach: the ids of this person's comics, up to 2 (default: one small read of their own `projects` rows, limit 2;
   * no service key = unknown, null). caps.firstComic is set only when none of them is another comic than the one asking.
   */
  comicIdsFor?: (userId: string) => Promise<readonly string[] | null>;
  /** Server env (default process.env): COMIC_CONSISTENCY_ANCHORS sets caps.anchorKinds; COMIC_LIVE_QUEUE, COMIC_STEER,
   *  COMIC_CONFLICT_GUARD, COMIC_DIALOGUE_FAST and COMIC_PRO_EDITOR_V2 set the live-agent / dialogue / Pro editor v2 caps;
   *  COMIC_PRO_MOTION, COMIC_PRO_STICKERS and COMIC_READER_MOTION set the Pro Edit caps (all off when unset). */
  env?: Readonly<Record<string, string | undefined>>;
}

const defaultIsAdminFor = async (req: Request): Promise<boolean> => {
  if (req.accessProfile) return !!req.accessProfile.isAdmin;
  const userId = req.user?.id;
  if (!userId) return false;
  if (isBootstrapAdminEmail(req.user?.email)) return true;
  return adminCache.getOrSet(userId, async () => (await getUserRoles(userId)).includes('admin'));
};

/**
 * Resolve what this request's user may do (contract §3.3). Never throws: every lookup has a
 * documented failure mode (plan → fail open for tiers, admin → false, ceiling → PG).
 *
 * The caps also carry the consistency-anchor kinds the server's runs use (pro plan §4.8): one env
 * read, anchorKindsFromFlag(COMIC_CONSISTENCY_ANCHORS). Unset = ANCHOR_KINDS_OFF, every kind off.
 *
 * And the agent-editor flags (plan §5, owner decision D9): each env var is a stage, off | admins | all, and the admin
 * lookup above decides 'admins' (it fails closed, so a lookup hiccup never opens an admins-only feature). Unset =
 * LIVE_FLAG_DEFAULTS: the queue, the conflict guard and the Pro editor v2 for admins; steering and the dialogue fast
 * path off. Production sets the queue, steering and the conflict guard to `all` in api-proxy/wrangler.jsonc (ag-queue):
 * every creator, admin or not, gets them, and going back is that env line. The client reads these caps only, never env.
 *
 * And the Pro Edit flags (master plan §2.10): COMIC_PRO_MOTION and COMIC_PRO_STICKERS are stages like the above;
 * COMIC_READER_MOTION is off | all. Unset = PRO_FLAG_DEFAULTS, every one off, so nothing a user sees changes.
 *
 * And the Director's voice (simple-creation.md): COMIC_SIMPLE is a stage like the above (unset = all, the kill switch);
 * `youngCreator` is set only when the account-age lookup succeeded and said PG (an under-13 account). A failed lookup
 * (PG by default) never sets it, nor does a missing birth date (PG-13).
 */
export async function studioCapsFor(req: Request, opts: { byok: boolean; projectId?: string }, deps: StudioCapsDeps = {}): Promise<StudioCaps> {
  const env = deps.env ?? process.env;
  const [caps, releaseReady, firstComic] = await Promise.all([accessCapsFor(req, opts, deps), releaseSchedulingReady(deps), firstComicFor(req, deps, env, opts.projectId)]);
  return {
    ...caps,
    anchorKinds: anchorKindsFromFlag(env[ANCHORS_ENV]),
    ...liveCapsFromEnv(env, caps.admin),
    ...proCapsFromEnv(env, caps.admin),
    ...simpleCapsFromEnv(env, caps.admin),
    // COMIC_STYLE_SAMPLES: a comic's own drawings can lead its look (style-from-drawings.md).
    ...styleSamplesCapsFromEnv(env, caps.admin),
    // COMIC_LIBRARY_PRESET_BOARD: a preset look's preview joins as an inspiration sample (STY-5).
    ...presetBoardCapsFromEnv(env, caps.admin),
    // COMIC_STYLE_PAUSE: page 1 that misses the drawings in Exactly pauses the run (STY-3; off: a note).
    ...stylePauseCapsFromEnv(env, caps.admin),
    // COMIC_COMPOSED_PAGES: compositions and drawing into their cells (LAY-2; page-compositions.md).
    ...composedPagesCapsFromEnv(env, caps.admin),
    // COMIC_COMPOSED_LAYOUTS: the free layouts drawn from plain rows (page-compositions.md § Who gets them).
    ...composedLayoutsCapsFromEnv(env, caps.admin),
    // COMIC_TABLE_READ: the cast Table read, recorded only after Approve (TR-1; table-read.md).
    ...tableReadCapsFromEnv(env, caps.admin),
    // COMIC_DRAW_GUIDES: the person's doodles go to the drawing as guide images (VIS-3; direct.md § Point and say).
    ...drawGuidesCapsFromEnv(env, caps.admin),
    // PUB-5: scheduled releases, once the release column is there (comic_release_schedule.sql; publishing-releases.md).
    ...(releaseReady ? { releaseScheduling: true } : {}),
    // fn-coach: the first-comic coach, for a person with at most one comic (first-comic-coach.md).
    ...(firstComic && coachAllowedFromEnv(env, caps.admin) ? { firstComic: true as const } : {})
  };
}

/** A first comic is the person's only one: at most this many comics, the one being made among them. */
export const FIRST_COMIC_MAX = 1;

/**
 * fn-coach: whether the comic asking (`projectId`: the one open, or the one being created) is this person's first: they
 * have no comic but it (classic and studio comics alike: every comic has its `projects` row). Without a comic (GET /caps,
 * before New comic) it means they have none yet. Counting the others, never "at most one", keeps a second comic's caps
 * right however the read and the new row race, and whatever the cache holds from before it existed. Read once a minute
 * per person at most (the caps are read on every turn; the create route forgets it, forgetFirstComic). Never throws: an
 * unknown answer (no service key, a lookup error) is "not a first comic", so nothing new shows. The kill switch skips the
 * read entirely, and so does a request without a signed-in user.
 */
async function firstComicFor(req: Request, deps: StudioCapsDeps, env: Readonly<Record<string, string | undefined>>, projectId?: string): Promise<boolean> {
  const userId = req?.user?.id;
  // 'all' or 'admins': the read can only matter when the stage admits someone (admins are re-checked by the caller).
  if (!userId || parseFlagOff(env)) return false;
  try {
    const ids = await firstComicCache.getOrSet(userId, () => (deps.comicIdsFor ?? defaultComicIdsFor)(userId));
    return !!ids && ids.every((id) => id === projectId);
  } catch (err) {
    logger.warn('comic_caps_first_comic_lookup_failed', { userId, message: (err as Error)?.message });
    return false;
  }
}

/** COMIC_COACH says off for everyone. */
const parseFlagOff = (env: Readonly<Record<string, string | undefined>>): boolean => !coachAllowedFromEnv(env, true);

/**
 * The ids of the owner's own comics, up to 2 (one indexed read; the rows are never read beyond their ids). Without a
 * comic store (no service key: local and test runs) the answer is unknown (null), which reads as "not a first comic",
 * quietly.
 */
const defaultComicIdsFor = async (userId: string): Promise<readonly string[] | null> => {
  if (!getSupabaseCapabilityStatus().storagePersistenceEnabled) return null;
  const { data, error } = await getSupabaseAdmin().from('projects').select('id').eq('user_id', userId).limit(FIRST_COMIC_MAX + 1);
  if (error) throw new Error(error.message || 'projects read failed');
  return Array.isArray(data) ? data.map((row: { id?: unknown }) => String(row?.id ?? '')).filter(Boolean) : [];
};

/**
 * PUB-5: the release column probe (publication/store.ts releaseColumnProbe, cached), skipped without a service key.
 * Never throws: anything unexpected is "not ready", so scheduling stays hidden and refused.
 */
async function releaseSchedulingReady(deps: StudioCapsDeps): Promise<boolean> {
  try {
    if (deps.releaseColumnReady) return await deps.releaseColumnReady();
    if (!getSupabaseCapabilityStatus().storagePersistenceEnabled) return false;
    const { releaseColumnProbe } = await import('./publication/store.js');
    return await releaseColumnProbe(getSupabaseAdmin);
  } catch {
    return false;
  }
}

/** Plan, key, admin and ceiling (studioCapsFor without the server flags). */
async function accessCapsFor(req: Request, opts: { byok: boolean }, deps: StudioCapsDeps): Promise<StudioCaps> {
  const userId = req?.user?.id;
  const billingOn = deps.billingEnabled ?? BILLING_ENABLED;

  const planP: Promise<{ planId: string | null; failed: boolean }> =
    !userId || !billingOn
      ? Promise.resolve({ planId: null, failed: false })
      : planCache
          .getOrSet(userId, () => (deps.planFor || defaultPlanFor)(userId))
          .then((planId) => ({ planId, failed: false }))
          .catch((err) => {
            logger.warn('comic_caps_plan_lookup_failed', { userId, message: (err as Error)?.message });
            return { planId: null, failed: true };
          });
  const adminP: Promise<boolean> = !userId
    ? Promise.resolve(false)
    : (deps.isAdminFor || defaultIsAdminFor)(req).catch((err) => {
        logger.warn('comic_caps_admin_lookup_failed', { userId, message: (err as Error)?.message });
        return false;
      });
  // `looked`: the lookup itself answered (a failure's PG is a safe default, not a young account).
  const ceilingP: Promise<{ rating: ContentRating; looked: boolean }> = !userId
    ? Promise.resolve({ rating: CEILING_ON_LOOKUP_FAILURE, looked: false })
    : (deps.accountCeilingFor || accountCeilingFor)(userId)
        .then((r) => (isContentRating(r) ? { rating: r, looked: true } : { rating: CEILING_ON_LOOKUP_FAILURE, looked: false }))
        .catch((err) => {
          logger.warn('comic_caps_ceiling_lookup_failed', { userId, message: (err as Error)?.message });
          return { rating: CEILING_ON_LOOKUP_FAILURE, looked: false };
        });

  const [plan, isAdmin, ceiling] = await Promise.all([planP, adminP, ceilingP]);
  const ratingCeiling = ceiling.rating;
  const resolved = resolveStudioCaps({ planId: plan.planId, byok: !!opts.byok, isAdmin, ratingCeiling });
  // An under-13 account (simple-creation.md): only a lookup that answered PG. The flag rides on the caps the client
  // reads; it is never written to the doc, a log line or a snapshot.
  const caps: StudioCaps = ceiling.looked && ratingCeiling === 'PG' ? { ...resolved, youngCreator: true } : resolved;
  const full: StudioCaps = { ...caps, qualityTiers: ['draft', 'standard', 'pro'], modelOverride: true };
  // Billing on but the plan lookup failed: fail open for the tier, like checkQualityAccess.
  if (billingOn) return plan.failed ? full : caps;
  // Billing off: no plans to gate on. Admins and own-key users already have Pro from
  // resolveStudioCaps; everyone else is on the usage budget (Draft/Standard unless the budget
  // row is exempt or allows Pro). billing.ts meters every call either way.
  if (isAdmin || opts.byok) return full;
  if (!userId) return caps;
  return (await proAllowedWithoutBilling(req, deps, isAdmin)) ? full : caps;
}

/** The legacy `qualityDenied` text derived from caps (kept for old call sites). */
export const qualityDeniedFromCaps = (caps: StudioCaps): string | undefined =>
  caps.qualityTiers.includes('pro') ? undefined : PRO_QUALITY_DENIED_MESSAGE;
