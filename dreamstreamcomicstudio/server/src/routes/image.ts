import { type NextFunction, Request, Response, Router } from 'express';
import crypto from 'node:crypto';
import { requireGeminiKey, requirePixazoKey, requireOpenRouterKey, requireNvidiaKey, requireIdeogramKey } from '../middleware/keys.js';
import { checkLimits } from '../middleware/limits.js';
import { BILLING_ENABLED, FLUX_MODEL_ID, IDEMPOTENCY_TTL_MS, IMAGE_INCLUDE_DATA_URL_LEGACY, NVIDIA_IMAGE_MODEL, IDEOGRAM_MODEL_ID } from '../config.js';
import { comicImageCapacity } from '../comic/generationCapacity.js';
import { geminiImageModelId, openRouterImageModelId } from '../comic/defaultModel.js';
import { createImageGenerator, modelUnavailableReason } from '../comic/imageClient.js';
import { isRoutePausedError } from '../comic/models/health.js';
import { StudioError } from '../comic/types.js';
import { studioKeysFromRequest } from '../comic/keys.js';
import { reportImageRouteRefusal, selectStandaloneRoute, type WorkspaceImageRoute } from '../services/standaloneImageRoute.js';
import { standaloneSpec, suggestedImageRatio } from '../../../shared/standaloneImage.js';
import { generateGeminiImage } from '../ai/image.js';
import { generateFluxImage } from '../ai/flux.js';
import { generateIdeogramImage } from '../ai/ideogram.js';
import { getProvider, resolveProviderContext } from '../ai/gateway.js';
import type { GenerateImageResult } from '../ai/providers/types.js';
import { resolveStageModel } from '../ai/stageModels.js';
import { persistGeneratedImage } from '../services/imageStorage.js';
import {
  attachBillingToPayload,
  formatLimitErrorResponse,
  hasByokForProvider,
  releaseReservedOperation,
  reserveForOperation,
  settleReservedOperation
} from '../services/usageEnforcer.js';
import {
  assertModelAllowedForTier,
  createFreeNanoBananaLimitError,
  resolvePlanTierForUser,
  toEffectiveTier,
  tryConsumeFreeNanoBananaUsage
} from '../services/modelAccessPolicy.js';
import { getAllowanceStatus, isUsageExemptAdmin, meteringEnabled } from '../services/platformAllowance.js';
import { IMAGE_MODELS, getImageModel, imagePriceUsd, nearestResolution, referencesUsd, thinkingLevelFor } from '../../../shared/comic/models.js';
import type { AspectRatio, Resolution } from '../../../shared/comic/doc.js';
import type { BillingPlanTier, ReservationState } from '../../../shared/types/billing.js';

import { listStandaloneImages, requireImageWorkspace, standaloneModelOf, validateImageWorkspaceRequest } from './standaloneImage.js';

export const imageRouter = Router();
imageRouter.use('/standalone', requireImageWorkspace);
imageRouter.get('/standalone', listStandaloneImages);
imageRouter.get('/standalone/route', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    res.vary('Authorization');
    const { id: model, note } = standaloneModelOf(typeof req.query.model === 'string' ? req.query.model : undefined);
    const route = await selectStandaloneRoute(req.user!.id, studioKeysFromRequest(req), model, !!req.freeOnly);
    // Say it before the person writes a prompt: a model outside their included usage is refused here, not after Generate.
    if (route.payer === 'platform') assertImageModelAllowed(await resolveImageModelAccess(req, { byok: false }), openRouterImageGateId(route.model));
    res.json(note ? { ...route, modelNote: note } : route);
  } catch (err) { next(err); }
});
imageRouter.post('/standalone', validateImageWorkspaceRequest);

type IdempotencyResult = Record<string, unknown>;
type IdempotencyRecord = {
  expiresAt: number;
  requestHash: string;
  response: IdempotencyResult;
  unconfirmed?: boolean;
  evicted?: boolean;
  bytes?: number;
};

const idempotencyResponseCache = new Map<string, IdempotencyRecord>();
// Identical HTTP retries share a queued operation. Only the last still-interested
// client leaving can abandon it before dispatch; accepted work is saved normally.
class ImageClients {
  private count = 0;
  readonly controller = new AbortController();

  watch(res: Response): () => void {
    this.count++;
    let attached = true;
    const leave = () => {
      if (!attached) return;
      attached = false;
      res.off('close', leave);
      if (--this.count === 0) this.controller.abort();
    };
    if (res.destroyed) leave();
    else res.once('close', leave);
    return leave;
  }
}
const idempotencyInFlight = new Map<string, { requestHash: string; promise: Promise<IdempotencyRecord>; clients: ImageClients }>();
let idempotencyOperationCount = 0;
const MAX_IDEMPOTENCY_CACHE_BYTES = 2_000_000;
const MAX_IDEMPOTENCY_RESULT_BYTES = 24 * 1024 * 1024;
let resultBytes = 0;
const MAX_IDEMPOTENCY_CACHE_ENTRIES = 1000; // hard cap so a burst of unique keys can't grow memory unbounded

const forgetImageAction = (key: string) => {
  resultBytes -= idempotencyResponseCache.get(key)?.bytes ?? 0;
  idempotencyResponseCache.delete(key);
};

const cleanupExpiredIdempotencyRecords = (now: number) => {
  for (const [key, record] of idempotencyResponseCache) {
    if (record.expiresAt <= now) forgetImageAction(key);
  }
};

// Prefer the existing private signed result for large renders. If a legacy test
// action generated bytes without saving, keep its identity after evicting the bytes:
// an HTTP retry must never purchase a second render merely because memory is full.
const compactImageAction = (record: IdempotencyRecord): IdempotencyRecord => {
  const { imageId, imageUrl, ...metadata } = record.response;
  if (!imageId || !imageUrl) return { ...record, response: {}, bytes: 0, evicted: true };
  delete metadata.dataUrl;
  const response = { ...metadata, imageId, imageUrl };
  return { ...record, response, bytes: Buffer.byteLength(JSON.stringify(response)) };
};

const rememberImageAction = (key: string, value: IdempotencyRecord) => {
  const { dataUrl, ...rest } = value.response;
  const bytes = Buffer.byteLength(JSON.stringify(rest)) + (typeof dataUrl === 'string' ? Buffer.byteLength(dataUrl) : 0);
  let record: IdempotencyRecord = { ...value, bytes };
  if (bytes > MAX_IDEMPOTENCY_CACHE_BYTES) record = compactImageAction(record);
  if (idempotencyResponseCache.has(key)) forgetImageAction(key);
  while (idempotencyResponseCache.size >= MAX_IDEMPOTENCY_CACHE_ENTRIES) forgetImageAction(idempotencyResponseCache.keys().next().value!);
  for (const [oldKey, old] of idempotencyResponseCache) {
    if (resultBytes + record.bytes! <= MAX_IDEMPOTENCY_RESULT_BYTES) break;
    if (!old.bytes) continue;
    const compact = compactImageAction(old);
    // A very large non-image metadata result can also be evicted safely.
    const kept = compact.bytes! < old.bytes ? compact : { ...old, response: {}, bytes: 0, evicted: true };
    resultBytes += kept.bytes! - old.bytes;
    idempotencyResponseCache.set(oldKey, kept);
  }
  if (record.bytes! > MAX_IDEMPOTENCY_RESULT_BYTES) record = { ...record, response: {}, bytes: 0, evicted: true };
  resultBytes += record.bytes!;
  idempotencyResponseCache.set(key, record);
};

const normalizeIdempotencyKey = (value?: string | null) => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 128);
};

const hashPayload = (payload: unknown) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify(payload ?? null))
    .digest('hex');

const toIdempotencyConflictError = () => {
  const error = new Error('Idempotency key already used with a different payload.') as Error & {
    status?: number;
    publicCode?: string;
  };
  error.status = 409;
  error.publicCode = 'CONFLICT';
  return error;
};

const requireImageClient = (signal: AbortSignal) => {
  if (signal.aborted) throw new StudioError('CANCELLED', 'Image generation was cancelled before it started.', { status: 499 });
};

// A timed-out or broken connection may have reached a paid image provider. Reusing
// that action must not dispatch another image to this provider or a different one.
const uncertainImageDelivery = (error: unknown): boolean => {
  const e = error as { status?: number; statusCode?: number; code?: string; message?: string };
  const status = e?.status ?? e?.statusCode;
  return status === 408 || (typeof status === 'number' && status >= 500) ||
    /timeout|timed out|abort|network|fetch failed|load failed|socket|ECONNRESET|EPIPE|ENETUNREACH|\b50[0234]\b/i.test(String(e?.code ?? '') + ' ' + String(e?.message ?? ''));
};

// Only classify errors raised by the provider call itself. Never infer an unpaid
// refusal from a human message, generated text, a local hold, or an unknown 403.
function confirmedGeminiRefusal(error: unknown): 'invalid' | 'exhausted' | 'model_denied' | undefined {
  if (!(error instanceof Error)) return;
  const status = (error as Error & { status?: number }).status;
  if (status === 401) return 'invalid';
  if (status === 402 || status === 429) return 'exhausted';
  // Google answers 404 before it draws anything when it does not serve this model to this key.
  if (status === 404) return 'model_denied';
  if (status !== 403 || error.message.length > 65_536) return;

  // @google/genai's ApiError serializes the Google error envelope into message.
  try {
    const body = JSON.parse(error.message)?.error;
    if (body?.code !== 403 || !Array.isArray(body.details)) return;
    for (const detail of body.details) {
      if (detail?.['@type'] === 'type.googleapis.com/google.rpc.QuotaFailure' && Array.isArray(detail.violations) && detail.violations.length) return 'exhausted';
      if (detail?.['@type'] !== 'type.googleapis.com/google.rpc.ErrorInfo' || detail.domain !== 'googleapis.com') continue;
      switch (detail.reason) {
        case 'QUOTA_EXCEEDED': case 'RATE_LIMIT_EXCEEDED': case 'DAILY_LIMIT_EXCEEDED': case 'BILLING_DISABLED': return 'exhausted';
        case 'API_KEY_INVALID': case 'API_KEY_EXPIRED': return 'invalid';
        case 'API_KEY_SERVICE_BLOCKED': case 'API_KEY_HTTP_REFERRER_BLOCKED': case 'API_KEY_IP_ADDRESS_BLOCKED': case 'ACCESS_TOKEN_SCOPE_INSUFFICIENT': return 'model_denied';
      }
    }
  } catch { /* Unstructured 403 responses are never eligible for a second transport. */ }
}

class ImageRouteReselect extends Error {
  constructor(readonly route: WorkspaceImageRoute) {
    super('Gemini declined this request before generation. OpenRouter can run the same model.');
  }
}

const changedImageRoute = () => Object.assign(new Error('The available image provider or funding source changed. Check the provider again before generating.'), {
  status: 409, publicCode: 'IMAGE_ROUTE_CHANGED'
});

const unconfirmedImage = () => Object.assign(new Error('Your provider may already have generated this image. Check your saved images before starting a new generation.'), {
  status: 409, publicCode: 'IMAGE_RESULT_UNCONFIRMED'
});

const replayImage = (res: Response, cacheKey: string, requestHash: string): Promise<IdempotencyResult> | undefined => {
  const now = Date.now();
  const cached = idempotencyResponseCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    if (cached.requestHash !== requestHash) {
      throw toIdempotencyConflictError();
    }
    res.setHeader('Idempotency-Replayed', 'true');
    if (cached.unconfirmed) throw unconfirmedImage();
    if (cached.evicted) throw Object.assign(new Error('This image action already completed. Its response data is no longer available.'), {
      status: 410, publicCode: 'IMAGE_RESULT_EXPIRED'
    });
    return Promise.resolve(cached.response);
  }
  if (cached) forgetImageAction(cacheKey);

  const pending = idempotencyInFlight.get(cacheKey);
  if (pending) {
    if (pending.requestHash !== requestHash) throw toIdempotencyConflictError();
    const leave = pending.clients.watch(res);
    res.setHeader('Idempotency-Replayed', 'true');
    return pending.promise.then(r => r.response).catch(err => {
      if (err instanceof StudioError && err.code === 'BUSY') {
        res.setHeader('Retry-After', '10');
        throw Object.assign(err, { publicCode: 'GENERATION_BUSY' });
      }
      throw err;
    }).finally(leave);
  }
};

const withIdempotency = async (
  req: Request,
  res: Response,
  scope: string,
  provider: Parameters<typeof hasByokForProvider>[1],
  operation: (signal: AbortSignal) => Promise<IdempotencyResult>
) => {
  const headerKey = normalizeIdempotencyKey(req.header('Idempotency-Key'));
  const actor = req.user?.id || req.ip || 'anonymous';
  const admitted = async (clients: ImageClients) => {
    // Retained JSON, including inline references, is bounded independently of the task count.
    const length = Number(req.header('Content-Length'));
    const bytes = length > 0 && !req.header('Content-Encoding') ? length : Buffer.byteLength(JSON.stringify(req.body ?? {}));
    try {
      return await comicImageCapacity.run(actor, clients.controller.signal, () => operation(clients.controller.signal), {
        bytes, waitMs: 45_000, ownKey: hasByokForProvider(req, provider)
      });
    } catch (err) {
      if (err instanceof StudioError && err.code === 'BUSY') {
        res.setHeader('Retry-After', '10');
        throw Object.assign(err, { publicCode: 'GENERATION_BUSY' });
      }
      throw err;
    }
  };
  if (!headerKey) {
    const clients = new ImageClients();
    const leave = clients.watch(res);
    try { return await admitted(clients); }
    finally { leave(); }
  }

  const cacheKey = `${scope}:${actor}:${headerKey}`;
  const requestHash = hashPayload(req.body);
  const now = Date.now();

  idempotencyOperationCount += 1;
  if (idempotencyOperationCount % 100 === 0) {
    cleanupExpiredIdempotencyRecords(now);
    idempotencyOperationCount = 0;
  }

  const replay = replayImage(res, cacheKey, requestHash);
  if (replay) return replay;
  const clients = new ImageClients();
  const leave = clients.watch(res);
  const executionPromise = (async () => {
    let response: IdempotencyResult;
    try {
      response = await admitted(clients);
    } catch (err) {
      if (scope === 'image:standalone' && res.locals.imageResultUnconfirmed) {
        rememberImageAction(cacheKey, { requestHash, response: {}, unconfirmed: true, expiresAt: Date.now() + IDEMPOTENCY_TTL_MS });
        throw unconfirmedImage();
      }
      throw err;
    }
    const record: IdempotencyRecord = {
      requestHash,
      response,
      expiresAt: Date.now() + IDEMPOTENCY_TTL_MS
    };
    rememberImageAction(cacheKey, record);
    return record;
  })();

  idempotencyInFlight.set(cacheKey, { requestHash, promise: executionPromise, clients });
  res.setHeader('Idempotency-Replayed', 'false');

  try {
    const resolved = await executionPromise;
    return resolved.response;
  } finally {
    leave();
    idempotencyInFlight.delete(cacheKey);
  }
};

const isMissingServiceRoleKeyError = (error: unknown) => {
  const maybeError = error as { publicCode?: string; status?: number; message?: string; details?: string };
  return (
    maybeError?.publicCode === 'MISSING_SERVICE_ROLE_KEY' ||
    maybeError?.publicCode === 'MISSING_SUPABASE_CONFIG' ||
    (maybeError?.status === 503 &&
      (String(maybeError?.message || '').includes('SUPABASE_SERVICE_ROLE_KEY') ||
        String(maybeError?.details || '').includes('VITE_SUPABASE_URL')))
  );
};

const buildTimings = (apiMs = 0, saveMs = 0) => ({
  apiMs,
  saveMs,
  totalMs: apiMs + saveMs
});

const toBillingLimitError = (details: unknown) => {
  const error = new Error('Token billing limit exceeded.') as Error & {
    status?: number;
    publicCode?: string;
    details?: unknown;
  };
  error.status = 402;
  error.publicCode = 'BILLING_LIMIT_EXCEEDED';
  error.details = details;
  return error;
};

// ── Model access + daily cap on the legacy routes (P1-LIMITS / P2-PLATFORM) ────────────────────
// With Stripe billing ON the plan decides which image models a user may request. With billing OFF
// and usage metering ON (production today) there are no plans to buy: the usage budget is the one
// meter, and the rule matches Comic Studio (comic/access.ts): the user's own key, admins, exempt
// budget rows and `allow_pro` rows may request any model; everyone else (governed testers) gets
// the everyday list. A usage lookup that fails closes to the everyday list. Metering off keeps
// the legacy plan gate.

export type ImageModelAccess =
  | { mode: 'plan'; planTier: BillingPlanTier | string }
  | { mode: 'usage'; pro: boolean };

export interface ImageModelAccessDeps {
  billingEnabled?: boolean;
  meteringEnabled?: boolean;
  planFor?: (userId: string) => Promise<BillingPlanTier | string>;
  isAdmin?: (req: Request) => Promise<boolean>;
  statusFor?: (userId: string) => Promise<{ enabled: boolean; governed: boolean; allowPro: boolean }>;
}

export const resolveImageModelAccess = async (
  req: Request,
  opts: { byok: boolean },
  deps: ImageModelAccessDeps = {}
): Promise<ImageModelAccess> => {
  const userId = req.user?.id;
  const billingOn = deps.billingEnabled ?? BILLING_ENABLED;
  const meteringOn = deps.meteringEnabled ?? meteringEnabled();
  if (billingOn || !meteringOn) {
    return { mode: 'plan', planTier: userId ? await (deps.planFor || resolvePlanTierForUser)(userId) : 'free' };
  }
  if (opts.byok) return { mode: 'usage', pro: true };
  if (!userId) return { mode: 'usage', pro: false };
  try {
    if (await (deps.isAdmin || isUsageExemptAdmin)(req)) return { mode: 'usage', pro: true };
    const status = await (deps.statusFor || getAllowanceStatus)(userId);
    if (!status.enabled) return { mode: 'usage', pro: false };
    return { mode: 'usage', pro: !status.governed || status.allowPro };
  } catch {
    return { mode: 'usage', pro: false };
  }
};

/** The honest refusal for a governed user asking for a model outside the included usage. */
export const IMAGE_MODEL_USAGE_MESSAGE =
  "This image model isn't part of your included usage yet — Nano Banana works great, or add your own Gemini key in Settings → API keys to use it.";
/** The same for a model only OpenRouter serves (GPT Image): a Gemini key would not help. */
export const OPENROUTER_MODEL_USAGE_MESSAGE =
  "This image model isn't part of your included usage yet. Nano Banana is included, or add your own OpenRouter key in Settings to use this one.";
const usageMessageFor = (model: string): string => {
  const spec = getImageModel(model);
  return spec && !spec.routes.gemini ? OPENROUTER_MODEL_USAGE_MESSAGE : IMAGE_MODEL_USAGE_MESSAGE;
};

export const assertImageModelAllowed = (access: ImageModelAccess, requestedModel: string) => {
  if (access.mode === 'plan') {
    return assertModelAllowedForTier({ scope: 'image', planTier: access.planTier, requestedModel });
  }
  try {
    return assertModelAllowedForTier({ scope: 'image', planTier: access.pro ? 'creator' : 'free', requestedModel });
  } catch (err) {
    // No plans while billing is off: say what actually limits the user (no plan-tier wording).
    const original = err as Error & { status?: number; publicCode?: string; details?: Record<string, unknown> };
    const error = new Error(usageMessageFor(requestedModel)) as Error & { status?: number; publicCode?: string; details?: Record<string, unknown> };
    error.status = original.status ?? 403;
    error.publicCode = original.publicCode ?? 'MODEL_NOT_ALLOWED_FOR_PLAN';
    error.details = {
      scope: 'image',
      reason: 'usage_budget',
      requestedModel: original.details?.requestedModel ?? requestedModel,
      allowedModels: original.details?.allowedModels ?? []
    };
    throw error;
  }
};

/**
 * The id an OpenRouter image model is judged by on the access lists. A registry model that also has
 * a direct Gemini route is judged by that Gemini twin, so both routes agree on the same model (the
 * route's default, Nano Banana legacy `google/gemini-2.5-flash-image`, stays included like
 * `gemini-2.5-flash-image` on /gemini). Everything else is judged by its own id.
 */
const openRouterImageGateId = (modelId: string): string =>
  IMAGE_MODELS.find((spec) => spec.routes.openrouter === modelId)?.routes.gemini ?? modelId;

/**
 * OpenRouter's $0 `:free` variant, spelled exactly as OpenRouter publishes it. Deliberately
 * case-sensitive (unlike the pricing helper `hasFreeSuffix`, which also prices `:FREE` at $0): a
 * spelling OpenRouter does not publish is not a variant it is known to serve for free, so it goes
 * through the gate instead of skipping it (fails closed).
 */
const isOpenRouterFreeVariant = (modelId: string): boolean => modelId.endsWith(':free');

/**
 * The model gate for a platform-funded OpenRouter image call (S12): the same rule as /gemini and
 * Comic Studio. The caller's own OpenRouter key is never gated (the platform pays nothing; BYOK
 * never counts), and an OpenRouter `:free` variant costs nothing to anyone. Everything else is
 * checked against the caller's access BEFORE any hold or provider call, on the model that will
 * actually run (after any capability downgrade), so a governed user gets the honest refusal.
 */
const assertOpenRouterImageModelAllowed = async (req: Request, effectiveModel: string): Promise<void> => {
  if (hasByokForProvider(req, 'openrouter')) return;
  if (isOpenRouterFreeVariant(effectiveModel)) return;
  const access = await resolveImageModelAccess(req, { byok: false });
  assertImageModelAllowed(access, openRouterImageGateId(effectiveModel));
};

/**
 * The Ideogram models the platform route can actually run: ai/ideogram.ts maps exactly these ids to
 * an Ideogram model version (any other id silently runs the default version while the hold and the
 * settle are priced at whatever id the caller sent).
 */
const IDEOGRAM_ROUTE_MODELS: ReadonlySet<string> = new Set([IDEOGRAM_MODEL_ID, 'ideogram/ideogram-v2', 'ideogram/ideogram-v2-turbo']);

/** The honest refusal for a governed user asking for Ideogram on the platform key. */
export const IDEOGRAM_MODEL_USAGE_MESSAGE =
  "Ideogram isn't part of your included usage yet — Nano Banana works great, or add your own Ideogram key in Settings → API keys to use it.";

/** The refusal for a model id the Ideogram route does not run (any caller on the platform key). */
export const IDEOGRAM_UNKNOWN_MODEL_MESSAGE = "That model isn't available on Ideogram here — pick Ideogram V2 or V2 Turbo.";

const ideogramModelRefusal = (access: ImageModelAccess, requestedModel: string, message: string) => {
  const error = new Error(message) as Error & { status?: number; publicCode?: string; details?: Record<string, unknown> };
  error.status = 403;
  error.publicCode = 'MODEL_NOT_ALLOWED_FOR_PLAN';
  error.details = {
    scope: 'image',
    ...(access.mode === 'plan' ? { planTier: String(access.planTier || 'free').toLowerCase() } : { reason: 'usage_budget' }),
    requestedModel,
    allowedModels: message === IDEOGRAM_UNKNOWN_MODEL_MESSAGE ? [...IDEOGRAM_ROUTE_MODELS] : []
  };
  return error;
};

/**
 * The model gate for a platform-funded Ideogram call (owner decision, conservative): the caller's
 * own Ideogram key is never gated (the platform pays nothing; BYOK never counts). On the platform
 * key, governed users get the everyday list only — Ideogram is not on it — so they get the honest
 * refusal; admins, exempt and `allow_pro` rows (or a paid plan while the legacy plan gate applies)
 * may run the Ideogram models this route knows, and nothing else. Checked BEFORE any hold or
 * provider call, so a refusal costs nothing.
 */
const assertIdeogramModelAllowed = async (req: Request, modelId: string): Promise<void> => {
  if (hasByokForProvider(req, 'ideogram')) return;
  const access = await resolveImageModelAccess(req, { byok: false });
  const pro = access.mode === 'plan' ? toEffectiveTier(access.planTier) === 'pro' : access.pro;
  if (!pro) {
    throw ideogramModelRefusal(
      access,
      modelId,
      access.mode === 'usage' ? IDEOGRAM_MODEL_USAGE_MESSAGE : 'Selected model is not available for this plan tier.'
    );
  }
  if (!IDEOGRAM_ROUTE_MODELS.has(modelId)) throw ideogramModelRefusal(access, modelId, IDEOGRAM_UNKNOWN_MODEL_MESSAGE);
};

/**
 * The free plan's daily Nano Banana cap only applies where the usage budget is NOT the meter:
 * never on the user's own key (it never counts), never when the budget governed the call or the
 * admin/exempt rule skipped the wallet ("no daily caps" — P1-LIMITS). Users the budget does not
 * cover (no default budget, metering off) keep the plan's wallet limits, cap included.
 */
export const freeDailyCapApplies = (reservation: Pick<ReservationState, 'byokBypass' | 'governed' | 'walletSkipped'>): boolean =>
  !reservation.byokBypass && !reservation.governed && !reservation.walletSkipped;

/**
 * The `usage` block a legacy image response carries. Governed users never see dollars for their
 * usage (P1-LIMITS), so the provider-reported cost is left out of THEIR response (settle still
 * records it); admins, exempt accounts and own-key calls keep the full block.
 */
export const publicImageUsage = <T extends { providerCostUsd?: number }>(
  usage: T,
  reservation: Pick<ReservationState, 'governed'>
): T | Omit<T, 'providerCostUsd'> => {
  if (!reservation.governed) return usage;
  const { providerCostUsd: _cost, ...rest } = usage;
  return rest;
};

// ── Metering around a provider image call ───────────────────────────────────────────────────────
// The provider call IS the spend. When it fails, the hold is released (nothing was spent). Once it
// succeeded the spend is real and is SETTLED — even when storing the image afterwards fails —
// because releasing then would erase real platform spend from the user's usage and the ledger.

/** Release a hold whose provider call produced nothing. Best effort: the original error wins. */
const releaseQuietly = async (operation: string, release: () => Promise<unknown>): Promise<void> => {
  try {
    await release();
  } catch (releaseError) {
    console.error(`[BILLING] release failed (${operation})`, (releaseError as Error)?.message || releaseError);
  }
};

type SettleResult = Awaited<ReturnType<typeof settleReservedOperation>>;

/**
 * Settle a call whose provider spend already happened. Never throws: a failed settle leaves the
 * RESERVED hold in place — it is never released (a release would erase real platform spend from
 * the user's usage), and the user still gets the image they paid for. The stale RESERVED row
 * keeps counting for its 20-minute window (server/sql/user_usage_budgets.sql); the failure is logged
 * with the operation, and the reconciliation sweep (jobs/strandedHolds.ts, `npm run billing:reconcile`)
 * settles the hold at its held cost when it runs.
 */
const settleSpentQuietly = async (operation: string, settle: () => Promise<SettleResult>): Promise<SettleResult | null> => {
  try {
    return await settle();
  } catch (settleError) {
    console.error(`[BILLING] settle failed (${operation})`, (settleError as Error)?.message || settleError);
    return null;
  }
};

/**
 * The registry's price of one image at the size asked for, thinking and the references it is sent included: a hold never
 * starts under it. References add nothing while their price is unpublished, as beside Generate (ImagePrice.tsx). A model
 * the registry does not know keeps the price catalog's figure.
 */
const listFloor = (model: string, resolution: unknown, references?: unknown): { estimateFloorUsd?: number } => {
  const spec = getImageModel(model);
  if (!spec) return {};
  const size: Resolution = resolution === '512' || resolution === '2K' || resolution === '4K' ? resolution : '1K';
  const refs = spec.perRefUsd === undefined || !Array.isArray(references) ? 0 : Math.min(references.length, spec.refs.total);
  return { estimateFloorUsd: Math.round((imagePriceUsd(spec, nearestResolution(spec, size)) + referencesUsd(spec, refs)) * 10_000) / 10_000 };
};

/**
 * GPT Image answers on OpenRouter's Images API only, at a fixed quality and from the providers at or under our price:
 * the comic studio's own client, held to one request (a workspace image is never retried behind the person's back).
 */
const drawOnImagesApi = async (
  req: Request,
  spec: (typeof IMAGE_MODELS)[number],
  want: { prompt: string; referenceImages: unknown; aspect: string; signal: AbortSignal }
): Promise<GenerateImageResult> => {
  const images = (Array.isArray(want.referenceImages) ? want.referenceImages : []).filter((url): url is string => typeof url === 'string');
  const drawn = await createImageGenerator({ openrouter: studioKeysFromRequest(req).openrouter })({
    spec,
    prompt: want.prompt,
    aspect: want.aspect as AspectRatio,
    resolution: nearestResolution(spec, '1K'),
    references: images.map((dataUrl, i) => ({ label: `Reference ${i + 1}`, dataUrl })),
    signal: want.signal,
    singleRequest: true,
    maxUsd: imagePriceUsd(spec, nearestResolution(spec, '1K'))
  });
  return { imageDataUrl: drawn.dataUrl, images: [drawn.dataUrl], model: drawn.model, usage: { costUsd: drawn.costUsd } as GenerateImageResult['usage'] };
};

// Resolve the payer and transport once, before any hold. A retry of an accepted
// action replays even when a provider is down or the member has since changed keys.
imageRouter.post(['/gemini', '/standalone'], async (req, res, next) => {
  if (!res.locals.standaloneImage) return next();
  try {
    const key = normalizeIdempotencyKey(req.header('Idempotency-Key'));
    if (key) {
      const replay = replayImage(res, 'image:standalone:' + req.user!.id + ':' + key, hashPayload(req.body));
      if (replay) return void res.json(await replay);
    }
    const keys = studioKeysFromRequest(req);
    const { expectedProvider, expectedPayer } = req.query;
    let selected: WorkspaceImageRoute;
    if (expectedProvider !== undefined || expectedPayer !== undefined) {
      // The retry can hit a worker without the first worker's refusal cache. Check the
      // exact alternate again and enforce the current personal-first funding policy.
      const payer = keys.gemini?.byok || keys.openrouter?.byok ? 'personal' : 'platform';
      if (expectedProvider !== 'openrouter' || expectedPayer !== payer ||
          !keys.openrouter || keys.openrouter.byok !== (payer === 'personal')) throw changedImageRoute();
      selected = await selectStandaloneRoute(req.user!.id, { openrouter: keys.openrouter }, req.body.model, !!req.freeOnly);
    } else {
      selected = await selectStandaloneRoute(req.user!.id, keys, req.body.model, !!req.freeOnly);
    }
    res.locals.imageRoute = selected;
    if (selected.provider === 'openrouter') {
      const credential = keys.openrouter!;
      // Normalize a personal OpenRouter key pasted in the legacy Gemini field for billing as well.
      req.apiKeys!.openRouterKey = credential.key;
      req.apiKeys!.openRouterByok = credential.byok;
      req.apiKeys!.providerKeys = { ...req.apiKeys!.providerKeys, openrouter: credential };
      return next('route');
    }
    next();
  } catch (err) { next(err); }
}, checkLimits('gemini'), async (req, res, next) => {
  try {
    const apiKey = requireGeminiKey(req, res);
    if (!apiKey) return;
    const {
      prompt,
      aspectRatio,
      resolution,
      referenceImages,
      model,
      projectId,
      storage = 'project',
      cropToRatio
    } = req.body || {};
    const modelId = typeof model === 'string' && model.trim() ? model.trim() : undefined;
    if (!prompt || !aspectRatio || !resolution) {
      return res.status(400).json({ error: { message: 'prompt, aspectRatio, resolution are required' } });
    }
    if (storage !== 'test' && !req.user?.id) {
      return res.status(401).json({ error: { message: 'User not authenticated for image persistence' } });
    }

    const standalone = res.locals.standaloneImage === true;
    const payload = await withIdempotency(req, res, standalone ? 'image:standalone' : 'image:gemini', 'gemini', async (signal) => {
      // A saved setting may still name a model its vendor has shut down: it moves, and the answer says so.
      const { id: effectiveModel, note: movedNote } = geminiImageModelId(modelId);
      const modelNote: string | undefined = res.locals.imageModelNote ?? movedNote;
      const access = await resolveImageModelAccess(req, { byok: hasByokForProvider(req, 'gemini') });
      assertImageModelAllowed(access, effectiveModel);

      requireImageClient(signal);
      const reserve = await reserveForOperation({
        req,
        operation: 'image.gemini.generate',
        ...(standalone ? { resolvedModel: effectiveModel } : {}),
        fallbackModel: effectiveModel,
        provider: 'gemini',
        resolution,
        imageUnits: 1,
        ...listFloor(effectiveModel, resolution, referenceImages),
        projectId: typeof projectId === 'string' ? projectId : undefined,
        comicId: typeof projectId === 'string' ? projectId : undefined,
        stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
        metadata: {
          route: '/api/image/gemini',
          storage
        }
      });

      if ('details' in reserve) {
        throw toBillingLimitError(formatLimitErrorResponse(reserve.details));
      }

      const release = (reason: string) =>
        releaseReservedOperation({
          req,
          operation: 'image.gemini.generate',
          provider: 'gemini',
          model: effectiveModel,
          projectId: typeof projectId === 'string' ? projectId : undefined,
          reason,
          metadata: { route: '/api/image/gemini', storage }
        });
      const releaseHold = (reason: string) => releaseQuietly('image.gemini.generate', () => release(reason));

      if (signal.aborted) {
        await releaseHold('cancelled_before_dispatch');
        requireImageClient(signal);
      }
      // The free plan's daily Nano Banana cap — only where the usage budget isn't the meter.
      if (req.user?.id && freeDailyCapApplies(reserve.reservation)) {
        let freeNanoBananaUsage: Awaited<ReturnType<typeof tryConsumeFreeNanoBananaUsage>>;
        try {
          freeNanoBananaUsage = await tryConsumeFreeNanoBananaUsage({
            userId: req.user.id,
            planTier: access.mode === 'plan' ? access.planTier : await resolvePlanTierForUser(req.user.id),
            modelId: effectiveModel
          });
        } catch (capError) {
          await releaseHold('free_cap_unavailable');
          throw capError;
        }
        if (freeNanoBananaUsage.applied && !freeNanoBananaUsage.allowed) {
          await releaseHold('free_daily_cap_reached');
          throw createFreeNanoBananaLimitError({
            usedCount: freeNanoBananaUsage.usedCount,
            limit: freeNanoBananaUsage.limit,
            resetAt: freeNanoBananaUsage.resetAt
          });
        }
      }

      let generated: Awaited<ReturnType<typeof generateGeminiImage>>;
      try {
        // Gemini accepts a request without an imageConfig. For an open-ended standalone brief,
        // it can compose around the prompt and any input images without an imposed square crop.
        const providerRatio = standalone && aspectRatio === 'auto' ? '' : aspectRatio;
        requireImageClient(signal);
        generated = standalone
          ? await generateGeminiImage(apiKey, prompt, providerRatio, resolution, referenceImages || [], effectiveModel, { singleRequest: true })
          : await generateGeminiImage(apiKey, prompt, providerRatio, resolution, referenceImages || [], effectiveModel);
      } catch (error) {
        const refusal = standalone && confirmedGeminiRefusal(error);
        if (refusal) {
          // A failed release must never be followed by another reservation.
          await release('provider_refused_' + refusal);
          const first: WorkspaceImageRoute = res.locals.imageRoute;
          reportImageRouteRefusal(req.user!.id, first, apiKey, refusal);
          const alternate = await selectStandaloneRoute(req.user!.id, studioKeysFromRequest(req), effectiveModel, !!req.freeOnly);
          if (alternate.provider === 'openrouter' && alternate.payer === first.payer) throw new ImageRouteReselect(alternate);
          throw changedImageRoute();
        }
        if (standalone && uncertainImageDelivery(error)) {
          res.locals.imageResultUnconfirmed = true;
          throw error; // leave a platform hold for the existing reconciliation sweep
        }
        // A rejected request has no generation to settle.
        await releaseHold((error as Error)?.message || 'generation_failed');
        throw error;
      }
      const apiMs = generated.timings?.apiMs || 0;
      // What Google's own token counts come to; the list price of this size when the answer does not say.
      const listUsd = listFloor(effectiveModel, resolution, referenceImages).estimateFloorUsd;
      const spentUsage = { ...generated.usage, ...(generated.usage?.providerCostUsd === undefined && listUsd ? { providerCostUsd: listUsd } : {}) };
      const publicUsage = generated.usage ? { usage: publicImageUsage(generated.usage, reserve.reservation) } : {};
      let responsePayload: Record<string, unknown> = { ...generated, ...publicUsage, ...(modelNote ? { modelNote } : {}) };

      // From here the provider has been paid: the spend is settled, never released.
      const settleSpend = () =>
        settleSpentQuietly('image.gemini.generate', () =>
          settleReservedOperation({
            req,
            operation: 'image.gemini.generate',
            provider: 'gemini',
            model: effectiveModel || generated.model,
            seed: {
              provider: 'gemini',
              model: effectiveModel || generated.model,
              operation: 'image.gemini.generate',
              imageUnits: 1,
              resolution,
              projectId: typeof projectId === 'string' ? projectId : undefined,
              comicId: typeof projectId === 'string' ? projectId : undefined,
              stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
              byok: reserve.reservation.byokBypass
            },
            usage: spentUsage,
            imageUnits: 1,
            metadata: {
              route: '/api/image/gemini',
              storage
            }
          })
        );

      try {
        if (storage !== 'test') {
          const saved = await persistGeneratedImage({
            userId: req.user!.id,
            projectId,
            dataUrl: generated.dataUrl,
            source: 'gemini',
            ...(standalone ? { standalone: true } : {}),
            resolution,
            cropToRatio
          });

          responsePayload = {
            ...responsePayload,
            ...(standalone ? res.locals.imageRoute : {}),
            imageId: saved.imageId,
            imageUrl: saved.imageUrl,
            mimeType: saved.mimeType,
            timings: buildTimings(apiMs, saved.saveMs),
            dataUrl: !standalone && IMAGE_INCLUDE_DATA_URL_LEGACY ? generated.dataUrl : undefined
          };

          if (process.env.NODE_ENV !== 'production') {
            console.info('[METRICS] image_pipeline', {
              provider: 'gemini',
              upload_bytes_original: saved.originalBytes,
              upload_bytes_stored: saved.storedBytes,
              compression_ratio: Number(saved.compressionRatio.toFixed(4)),
              image_save_ms: saved.saveMs
            });
          }
        }
      } catch (persistError) {
        if (standalone) res.locals.imageResultUnconfirmed = true;
        // Storing failed AFTER a successful generation: record the real spend, then surface the error.
        await settleSpend();
        throw persistError;
      }

      // Settle in the background so the generated image returns immediately. The reservation is
      // already recorded; a settle that fails here is logged and leaves the RESERVED hold counting
      // for its 20-minute window (see settleSpentQuietly) — it is never released.
      void settleSpend();
      return attachBillingToPayload(responsePayload, reserve.reservation, null);
    });

    res.json(payload);
  } catch (err) {
    if (isMissingServiceRoleKeyError(err)) {
      const publicCode = (err as { publicCode?: string })?.publicCode || 'MISSING_SERVICE_ROLE_KEY';
      return res.status(503).json({
        error: {
          code: publicCode,
          message: publicCode === 'MISSING_SUPABASE_CONFIG'
            ? 'Server storage persistence is unavailable. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
            : 'Server storage persistence is unavailable. Please set SUPABASE_SERVICE_ROLE_KEY.'
        }
      });
    }
    next(err);
  }
});

imageRouter.post('/flux', checkLimits('pixazo'), async (req, res, next) => {
  try {
    const apiKey = requirePixazoKey(req, res);
    if (!apiKey) return;
    const {
      prompt,
      aspectRatio,
      resolution,
      negativePrompt,
      seed,
      steps,
      projectId,
      storage = 'project',
      cropToRatio
    } = req.body || {};
    if (!prompt || !aspectRatio || !resolution) {
      return res.status(400).json({ error: { message: 'prompt, aspectRatio, resolution are required' } });
    }
    if (storage !== 'test' && !req.user?.id) {
      return res.status(401).json({ error: { message: 'User not authenticated for image persistence' } });
    }

    const payload = await withIdempotency(req, res, 'image:flux', 'pixazo', async (signal) => {
      requireImageClient(signal);
      const reserve = await reserveForOperation({
        req,
        operation: 'image.flux.generate',
        fallbackModel: FLUX_MODEL_ID,
        provider: 'pixazo',
        resolution,
        imageUnits: 1,
        projectId: typeof projectId === 'string' ? projectId : undefined,
        comicId: typeof projectId === 'string' ? projectId : undefined,
        stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
        metadata: {
          route: '/api/image/flux',
          storage
        }
      });

      if ('details' in reserve) {
        throw toBillingLimitError(formatLimitErrorResponse(reserve.details));
      }

      let generated: Awaited<ReturnType<typeof generateFluxImage>>;
      try {
        requireImageClient(signal);
        generated = await generateFluxImage(apiKey, { prompt, aspectRatio, resolution, negativePrompt, seed, steps });
      } catch (error) {
        // Nothing came back from the provider: free the hold.
        await releaseQuietly('image.flux.generate', () =>
          releaseReservedOperation({
            req,
            operation: 'image.flux.generate',
            provider: 'pixazo',
            model: FLUX_MODEL_ID,
            projectId: typeof projectId === 'string' ? projectId : undefined,
            reason: (error as Error)?.message || 'generation_failed',
            metadata: { route: '/api/image/flux', storage }
          })
        );
        throw error;
      }
      const apiMs = generated.timings?.apiMs || 0;
      let responsePayload: Record<string, unknown> = { ...generated };

      // From here the provider has been paid: the spend is settled, never released.
      const settleSpend = () =>
        settleSpentQuietly('image.flux.generate', () =>
          settleReservedOperation({
            req,
            operation: 'image.flux.generate',
            provider: 'pixazo',
            model: generated.model || FLUX_MODEL_ID,
            seed: {
              provider: 'pixazo',
              model: generated.model || FLUX_MODEL_ID,
              operation: 'image.flux.generate',
              imageUnits: 1,
              resolution,
              projectId: typeof projectId === 'string' ? projectId : undefined,
              comicId: typeof projectId === 'string' ? projectId : undefined,
              stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
              byok: reserve.reservation.byokBypass
            },
            usage: (generated as { usage?: { promptTokens?: number; candidatesTokens?: number; totalTokens?: number; estimatedTokens?: number } }).usage,
            imageUnits: 1,
            metadata: {
              route: '/api/image/flux',
              storage
            }
          })
        );

      try {
        if (storage !== 'test') {
          const saved = await persistGeneratedImage({
            userId: req.user!.id,
            projectId,
            dataUrl: generated.dataUrl,
            source: 'flux',
            resolution,
            cropToRatio
          });

          responsePayload = {
            ...generated,
            imageId: saved.imageId,
            imageUrl: saved.imageUrl,
            mimeType: saved.mimeType,
            timings: buildTimings(apiMs, saved.saveMs),
            dataUrl: IMAGE_INCLUDE_DATA_URL_LEGACY ? generated.dataUrl : undefined
          };

          if (process.env.NODE_ENV !== 'production') {
            console.info('[METRICS] image_pipeline', {
              provider: 'flux',
              upload_bytes_original: saved.originalBytes,
              upload_bytes_stored: saved.storedBytes,
              compression_ratio: Number(saved.compressionRatio.toFixed(4)),
              image_save_ms: saved.saveMs
            });
          }
        }
      } catch (persistError) {
        // Storing failed AFTER a successful generation: record the real spend, then surface the error.
        await settleSpend();
        throw persistError;
      }

      const settledBilling = await settleSpend();
      return attachBillingToPayload(responsePayload, reserve.reservation, settledBilling);
    });

    res.json(payload);
  } catch (err) {
    if (isMissingServiceRoleKeyError(err)) {
      const publicCode = (err as { publicCode?: string })?.publicCode || 'MISSING_SERVICE_ROLE_KEY';
      return res.status(503).json({
        error: {
          code: publicCode,
          message: publicCode === 'MISSING_SUPABASE_CONFIG'
            ? 'Server storage persistence is unavailable. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
            : 'Server storage persistence is unavailable. Please set SUPABASE_SERVICE_ROLE_KEY.'
        }
      });
    }
    next(err);
  }
});

// Ideogram image generation (BYOK). Mirrors the Flux route: reserve credits,
// generate, persist, then settle. A BYOK X-Ideogram-Key bypasses platform billing.
imageRouter.post('/ideogram', checkLimits('ideogram'), async (req, res, next) => {
  try {
    const apiKey = requireIdeogramKey(req, res);
    if (!apiKey) return;
    const {
      prompt,
      aspectRatio,
      resolution,
      negativePrompt,
      seed,
      modelId,
      projectId,
      storage = 'project',
      cropToRatio
    } = req.body || {};
    if (!prompt || !aspectRatio || !resolution) {
      return res.status(400).json({ error: { message: 'prompt, aspectRatio, resolution are required' } });
    }
    if (storage !== 'test' && !req.user?.id) {
      return res.status(401).json({ error: { message: 'User not authenticated for image persistence' } });
    }

    const resolvedModel = typeof modelId === 'string' && modelId.trim() ? modelId.trim() : IDEOGRAM_MODEL_ID;

    const payload = await withIdempotency(req, res, 'image:ideogram', 'ideogram', async (signal) => {
      // The model gate runs before any hold or provider call (platform key only).
      await assertIdeogramModelAllowed(req, resolvedModel);

      requireImageClient(signal);
      const reserve = await reserveForOperation({
        req,
        operation: 'image.ideogram.generate',
        fallbackModel: resolvedModel,
        provider: 'ideogram',
        resolution,
        imageUnits: 1,
        projectId: typeof projectId === 'string' ? projectId : undefined,
        comicId: typeof projectId === 'string' ? projectId : undefined,
        stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
        metadata: {
          route: '/api/image/ideogram',
          storage
        }
      });

      if ('details' in reserve) {
        throw toBillingLimitError(formatLimitErrorResponse(reserve.details));
      }

      let generated: Awaited<ReturnType<typeof generateIdeogramImage>>;
      try {
        requireImageClient(signal);
        generated = await generateIdeogramImage(apiKey, { prompt, aspectRatio, resolution, negativePrompt, seed, modelId: resolvedModel });
      } catch (error) {
        // Nothing came back from the provider: free the hold.
        await releaseQuietly('image.ideogram.generate', () =>
          releaseReservedOperation({
            req,
            operation: 'image.ideogram.generate',
            provider: 'ideogram',
            model: resolvedModel,
            projectId: typeof projectId === 'string' ? projectId : undefined,
            reason: (error as Error)?.message || 'generation_failed',
            metadata: { route: '/api/image/ideogram', storage }
          })
        );
        throw error;
      }
      const apiMs = generated.timings?.apiMs || 0;
      let responsePayload: Record<string, unknown> = { ...generated };

      // From here the provider has been paid: the spend is settled, never released.
      const settleSpend = () =>
        settleSpentQuietly('image.ideogram.generate', () =>
          settleReservedOperation({
            req,
            operation: 'image.ideogram.generate',
            provider: 'ideogram',
            model: generated.model || resolvedModel,
            seed: {
              provider: 'ideogram',
              model: generated.model || resolvedModel,
              operation: 'image.ideogram.generate',
              imageUnits: 1,
              resolution,
              projectId: typeof projectId === 'string' ? projectId : undefined,
              comicId: typeof projectId === 'string' ? projectId : undefined,
              stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
              byok: reserve.reservation.byokBypass
            },
            usage: (generated as { usage?: { promptTokens?: number; candidatesTokens?: number; totalTokens?: number; estimatedTokens?: number } }).usage,
            imageUnits: 1,
            metadata: {
              route: '/api/image/ideogram',
              storage
            }
          })
        );

      try {
        if (storage !== 'test') {
          const saved = await persistGeneratedImage({
            userId: req.user!.id,
            projectId,
            dataUrl: generated.dataUrl,
            source: 'ideogram',
            resolution,
            cropToRatio
          });

          responsePayload = {
            ...generated,
            imageId: saved.imageId,
            imageUrl: saved.imageUrl,
            mimeType: saved.mimeType,
            timings: buildTimings(apiMs, saved.saveMs),
            dataUrl: IMAGE_INCLUDE_DATA_URL_LEGACY ? generated.dataUrl : undefined
          };

          if (process.env.NODE_ENV !== 'production') {
            console.info('[METRICS] image_pipeline', {
              provider: 'ideogram',
              upload_bytes_original: saved.originalBytes,
              upload_bytes_stored: saved.storedBytes,
              compression_ratio: Number(saved.compressionRatio.toFixed(4)),
              image_save_ms: saved.saveMs
            });
          }
        }
      } catch (persistError) {
        // Storing failed AFTER a successful generation: record the real spend, then surface the error.
        await settleSpend();
        throw persistError;
      }

      const settledBilling = await settleSpend();
      return attachBillingToPayload(responsePayload, reserve.reservation, settledBilling);
    });

    res.json(payload);
  } catch (err) {
    if (isMissingServiceRoleKeyError(err)) {
      const publicCode = (err as { publicCode?: string })?.publicCode || 'MISSING_SERVICE_ROLE_KEY';
      return res.status(503).json({
        error: {
          code: publicCode,
          message: publicCode === 'MISSING_SUPABASE_CONFIG'
            ? 'Server storage persistence is unavailable. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
            : 'Server storage persistence is unavailable. Please set SUPABASE_SERVICE_ROLE_KEY.'
        }
      });
    }
    next(err);
  }
});

// Unified OpenRouter image generation. Works regardless of the AI_PROVIDER flag
// so the new source can be exercised directly. BYOK (X-OpenRouter-Key) bypasses
// platform billing; otherwise the platform key funds the call, credits are metered and the
// model must be one the caller's access includes (the same gate as /gemini).
imageRouter.post(['/openrouter', '/standalone'], async (req, res, next) => {
  try {
    const apiKey = requireOpenRouterKey(req, res);
    if (!apiKey) return;
    const {
      prompt,
      aspectRatio,
      resolution,
      negativePrompt,
      referenceImages,
      model,
      projectId,
      storage = 'project',
      cropToRatio
    } = req.body || {};
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: { message: 'prompt is required' } });
    }
    if (storage !== 'test' && !req.user?.id) {
      return res.status(401).json({ error: { message: 'User not authenticated for image persistence' } });
    }

    const standalone = res.locals.standaloneImage === true;
    const payload = await withIdempotency(req, res, standalone ? 'image:standalone' : 'image:openrouter', 'openrouter', async (signal) => {
      // Honor the caller's model. When none is sent, use the configured default image
      // model (a capable image model) — NOT a free auto-pick, which would silently
      // swap the user onto an arbitrary (often slow) free model.
      //
      // Under free-only mode, force 'free-only': the stage either resolves to a
      // genuinely-free model or throws NoFreeModelAvailableError (which surfaces as
      // HTTP 402 NO_FREE_MODEL_AVAILABLE so the client can show the Block + explain UX).
      //
      // When free-only is OFF (the user explicitly opted into paid), image Auto is
      // free-FIRST — not 'quality' — so we never silently bill for a paid image model
      // when a free one exists; paid is used only as a last resort.
      const { id: requestedImageModel, note: movedNote } = openRouterImageModelId(typeof model === 'string' ? model.trim() : undefined);
      const modelNote: string | undefined = res.locals.imageModelNote ?? movedNote;
      const costPref = req.freeOnly ? 'free-only' : 'free';
      const selected = standalone ? standaloneSpec(model) : undefined;
      if (standalone && !selected?.routes.openrouter) {
        throw new StudioError('BAD_REQUEST', 'The selected model cannot run on OpenRouter.', { status: 400 });
      }
      const { model: effectiveModel, downgradedFrom, reason: downgradeReason } = selected
        ? { model: selected.routes.openrouter!, downgradedFrom: undefined, reason: undefined }
        : await resolveStageModel('image_generation', requestedImageModel, { costPref });
      if (downgradedFrom) {
        console.warn('[IMAGE] model downgraded', { route: '/api/image/openrouter', downgradedFrom, to: effectiveModel, reason: downgradeReason });
      }
      // Platform-funded calls may only run a model the caller's access includes (refused before any spend).
      await assertOpenRouterImageModelAllowed(req, effectiveModel);
      const effectiveResolution = resolution || '1024x1024';

      requireImageClient(signal);
      const reserve = await reserveForOperation({
        req,
        operation: 'image.openrouter.generate',
        ...(standalone ? { resolvedModel: effectiveModel } : {}),
        fallbackModel: effectiveModel,
        provider: 'openrouter',
        resolution: effectiveResolution,
        imageUnits: 1,
        ...listFloor(effectiveModel, effectiveResolution, referenceImages),
        projectId: typeof projectId === 'string' ? projectId : undefined,
        comicId: typeof projectId === 'string' ? projectId : undefined,
        stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
        metadata: { route: '/api/image/openrouter', storage }
      });

      if ('details' in reserve) {
        throw toBillingLimitError(formatLimitErrorResponse(reserve.details));
      }

      const apiStart = Date.now();
      const promptWithHint = typeof aspectRatio === 'string' && aspectRatio.trim() && aspectRatio !== 'auto'
        ? `${prompt}\n\n(Aspect ratio: ${aspectRatio.trim()})`
        : prompt;
      let generated: GenerateImageResult;
      try {
        requireImageClient(signal);
        generated = selected?.api?.openrouter === 'images' ? await drawOnImagesApi(req, selected, {
          prompt, referenceImages, signal,
          // GPT Image draws to a shape we name: the one the brief asks for, else a square.
          aspect: aspectRatio === 'auto' ? suggestedImageRatio(prompt) ?? '1:1' : aspectRatio
        }) : await getProvider('openrouter').generateImage(
          {
            model: effectiveModel,
            ...(standalone ? {
              retries: 1,
              aspectRatio: aspectRatio === 'auto' ? undefined : aspectRatio,
              imageSize: selected?.resolutions.length ? resolution : undefined,
              thinkingLevel: thinkingLevelFor(selected, 'openrouter')
            } : {}),
            prompt: promptWithHint,
            referenceImages: Array.isArray(referenceImages) ? referenceImages : [],
            negativePrompt: typeof negativePrompt === 'string' ? negativePrompt : undefined
          },
          resolveProviderContext(apiKey)
        );
      } catch (error) {
        // Nothing was sent when our own checks refused the call, whatever status that refusal carries.
        const unsent = isRoutePausedError(error) || modelUnavailableReason(error) !== undefined;
        const billed = Number((error as { spentUsd?: unknown })?.spentUsd) > 0;
        if (standalone && (billed || (!unsent && uncertainImageDelivery(error)))) {
          res.locals.imageResultUnconfirmed = true;
          throw error;
        }
        await releaseQuietly('image.openrouter.generate', () =>
          releaseReservedOperation({
            req,
            operation: 'image.openrouter.generate',
            provider: 'openrouter',
            model: effectiveModel,
            projectId: typeof projectId === 'string' ? projectId : undefined,
            reason: (error as Error)?.message || 'generation_failed',
            metadata: { route: '/api/image/openrouter', storage }
          })
        );
        throw error;
      }
      const apiMs = Date.now() - apiStart;

      const dataUrl = generated.imageDataUrl;
      const mimeType = /^data:(.*?);base64,/.exec(dataUrl)?.[1] || 'image/png';
      const usage = {
        promptTokens: generated.usage.promptTokens,
        candidatesTokens: generated.usage.completionTokens,
        totalTokens: generated.usage.totalTokens,
        providerCostUsd: generated.usage.costUsd
      };

      let responsePayload: Record<string, unknown> = {
        dataUrl,
        mimeType,
        prompt,
        model: generated.model,
        usage: publicImageUsage(usage, reserve.reservation),
        timings: buildTimings(apiMs),
        ...(downgradedFrom ? { modelDowngrade: { from: downgradedFrom, to: effectiveModel, reason: downgradeReason } } : {}),
        ...(modelNote ? { modelNote } : {})
      };

      // From here the provider has been paid: the spend is settled, never released.
      const settleSpend = () =>
        settleSpentQuietly('image.openrouter.generate', () =>
          settleReservedOperation({
            req,
            operation: 'image.openrouter.generate',
            provider: 'openrouter',
            model: generated.model || effectiveModel,
            seed: {
              provider: 'openrouter',
              model: generated.model || effectiveModel,
              operation: 'image.openrouter.generate',
              imageUnits: 1,
              resolution: effectiveResolution,
              projectId: typeof projectId === 'string' ? projectId : undefined,
              comicId: typeof projectId === 'string' ? projectId : undefined,
              stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
              byok: reserve.reservation.byokBypass
            },
            usage,
            imageUnits: 1,
            metadata: { route: '/api/image/openrouter', storage }
          })
        );

      try {
        if (storage !== 'test') {
          const saved = await persistGeneratedImage({
            userId: req.user!.id,
            projectId,
            dataUrl,
            source: 'openrouter',
            ...(standalone ? { standalone: true } : {}),
            resolution: effectiveResolution,
            cropToRatio
          });

          responsePayload = {
            ...responsePayload,
            ...(standalone ? res.locals.imageRoute : {}),
            imageId: saved.imageId,
            imageUrl: saved.imageUrl,
            mimeType: saved.mimeType,
            timings: buildTimings(apiMs, saved.saveMs),
            dataUrl: !standalone && IMAGE_INCLUDE_DATA_URL_LEGACY ? dataUrl : undefined
          };

          if (process.env.NODE_ENV !== 'production') {
            console.info('[METRICS] image_pipeline', {
              provider: 'openrouter',
              upload_bytes_original: saved.originalBytes,
              upload_bytes_stored: saved.storedBytes,
              compression_ratio: Number(saved.compressionRatio.toFixed(4)),
              image_save_ms: saved.saveMs
            });
          }
        }
      } catch (persistError) {
        if (standalone) res.locals.imageResultUnconfirmed = true;
        // Storing failed AFTER a successful generation: record the real spend, then surface the error.
        await settleSpend();
        throw persistError;
      }

      // Settle in the background so the generated image returns immediately. The reservation is
      // already recorded; a settle that fails here is logged and leaves the RESERVED hold counting
      // for its 20-minute window (see settleSpentQuietly) — it is never released.
      void settleSpend();
      return attachBillingToPayload(responsePayload, reserve.reservation, null);
    });

    res.json(payload);
  } catch (err) {
    if (isMissingServiceRoleKeyError(err)) {
      const publicCode = (err as { publicCode?: string })?.publicCode || 'MISSING_SERVICE_ROLE_KEY';
      return res.status(503).json({
        error: {
          code: publicCode,
          message: publicCode === 'MISSING_SUPABASE_CONFIG'
            ? 'Server storage persistence is unavailable. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
            : 'Server storage persistence is unavailable. Please set SUPABASE_SERVICE_ROLE_KEY.'
        }
      });
    }
    next(err);
  }
});

// NVIDIA Build image generation (free tier) via the OpenAI-compatible /images/generations
// endpoint. BYOK (X-Nvidia-Key) bypasses platform billing. NOTE: written against NVIDIA's
// documented OpenAI-compatible image API but not runtime-verified in the sandbox — validate
// end-to-end with a real nvapi- key in a networked environment.
imageRouter.post('/nvidia', async (req, res, next) => {
  try {
    const apiKey = requireNvidiaKey(req, res);
    if (!apiKey) return;
    const {
      prompt,
      aspectRatio,
      resolution,
      negativePrompt,
      referenceImages,
      model,
      projectId,
      storage = 'project',
      cropToRatio
    } = req.body || {};
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: { message: 'prompt is required' } });
    }
    if (storage !== 'test' && !req.user?.id) {
      return res.status(401).json({ error: { message: 'User not authenticated for image persistence' } });
    }

    const payload = await withIdempotency(req, res, 'image:nvidia', 'nvidia', async (signal) => {
      const effectiveModel = typeof model === 'string' && model.trim() ? model.trim() : NVIDIA_IMAGE_MODEL;
      const effectiveResolution = resolution || '1024x1024';

      requireImageClient(signal);
      const reserve = await reserveForOperation({
        req,
        operation: 'image.nvidia.generate',
        fallbackModel: effectiveModel,
        provider: 'nvidia',
        resolution: effectiveResolution,
        imageUnits: 1,
        projectId: typeof projectId === 'string' ? projectId : undefined,
        comicId: typeof projectId === 'string' ? projectId : undefined,
        stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
        metadata: { route: '/api/image/nvidia', storage }
      });
      if ('details' in reserve) {
        throw toBillingLimitError(formatLimitErrorResponse(reserve.details));
      }

      const apiStart = Date.now();
      const promptWithHint = typeof aspectRatio === 'string' && aspectRatio.trim()
        ? `${prompt}\n\n(Aspect ratio: ${aspectRatio.trim()})`
        : prompt;
      let generated: GenerateImageResult;
      try {
        requireImageClient(signal);
        generated = await getProvider('nvidia').generateImage(
          {
            model: effectiveModel,
            prompt: promptWithHint,
            referenceImages: Array.isArray(referenceImages) ? referenceImages : [],
            negativePrompt: typeof negativePrompt === 'string' ? negativePrompt : undefined
          },
          resolveProviderContext(apiKey, 'nvidia')
        );
      } catch (error) {
        // Nothing came back from the provider: free the hold.
        await releaseQuietly('image.nvidia.generate', () =>
          releaseReservedOperation({
            req,
            operation: 'image.nvidia.generate',
            provider: 'nvidia',
            model: effectiveModel,
            projectId: typeof projectId === 'string' ? projectId : undefined,
            reason: (error as Error)?.message || 'generation_failed',
            metadata: { route: '/api/image/nvidia', storage }
          })
        );
        throw error;
      }
      const apiMs = Date.now() - apiStart;

      const dataUrl = generated.imageDataUrl;
      const mimeType = /^data:(.*?);base64,/.exec(dataUrl)?.[1] || 'image/png';
      const usage = {
        promptTokens: generated.usage.promptTokens,
        candidatesTokens: generated.usage.completionTokens,
        totalTokens: generated.usage.totalTokens,
        providerCostUsd: generated.usage.costUsd
      };

      let responsePayload: Record<string, unknown> = {
        dataUrl,
        mimeType,
        prompt,
        model: generated.model,
        usage: publicImageUsage(usage, reserve.reservation),
        timings: buildTimings(apiMs)
      };

      // From here the provider has been paid: the spend is settled, never released.
      const settleSpend = () =>
        settleSpentQuietly('image.nvidia.generate', () =>
          settleReservedOperation({
            req,
            operation: 'image.nvidia.generate',
            provider: 'nvidia',
            model: generated.model || effectiveModel,
            seed: {
              provider: 'nvidia',
              model: generated.model || effectiveModel,
              operation: 'image.nvidia.generate',
              imageUnits: 1,
              resolution: effectiveResolution,
              projectId: typeof projectId === 'string' ? projectId : undefined,
              comicId: typeof projectId === 'string' ? projectId : undefined,
              stage: typeof req.body?.stage === 'string' ? req.body.stage : 'generation',
              byok: reserve.reservation.byokBypass
            },
            usage,
            imageUnits: 1,
            metadata: { route: '/api/image/nvidia', storage }
          })
        );

      try {
        if (storage !== 'test') {
          const saved = await persistGeneratedImage({
            userId: req.user!.id,
            projectId,
            dataUrl,
            source: 'nvidia',
            resolution: effectiveResolution,
            cropToRatio
          });
          responsePayload = {
            ...responsePayload,
            imageId: saved.imageId,
            imageUrl: saved.imageUrl,
            mimeType: saved.mimeType,
            timings: buildTimings(apiMs, saved.saveMs),
            dataUrl: IMAGE_INCLUDE_DATA_URL_LEGACY ? dataUrl : undefined
          };
        }
      } catch (persistError) {
        // Storing failed AFTER a successful generation: record the real spend, then surface the error.
        await settleSpend();
        throw persistError;
      }

      // Settle in the background so the generated image returns immediately. The reservation is
      // already recorded; a settle that fails here is logged and leaves the RESERVED hold counting
      // for its 20-minute window (see settleSpentQuietly) — it is never released.
      void settleSpend();
      return attachBillingToPayload(responsePayload, reserve.reservation, null);
    });

    res.json(payload);
  } catch (err) {
    if (isMissingServiceRoleKeyError(err)) {
      const publicCode = (err as { publicCode?: string })?.publicCode || 'MISSING_SERVICE_ROLE_KEY';
      return res.status(503).json({
        error: {
          code: publicCode,
          message: publicCode === 'MISSING_SUPABASE_CONFIG'
            ? 'Server storage persistence is unavailable. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
            : 'Server storage persistence is unavailable. Please set SUPABASE_SERVICE_ROLE_KEY.'
        }
      });
    }
    next(err);
  }
});

// This structured public suggestion is also returned to a concurrent caller that
// joined the same action. Serialize only the transport, payer and public model.
imageRouter.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (!(err instanceof ImageRouteReselect)) return next(err);
  const { provider, payer, model } = err.route;
  res.status(409).json({ error: { code: 'IMAGE_ROUTE_RESELECT', message: err.message, details: { provider, payer, model }, requestId: req.requestId } });
});
