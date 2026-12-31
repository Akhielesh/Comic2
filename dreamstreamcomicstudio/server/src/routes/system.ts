import { Router, type NextFunction, type Response } from 'express';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getMissingRequiredEnvVars, STRICT_ENV_VALIDATION } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { checkSupabaseReachability, getSupabaseAdmin, getSupabaseCapabilityStatus, supabase } from '../services/supabase.js';
import { collectAssetPaths } from '../../../shared/comic/doc.js';
import { blockedAssetPaths } from '../comic/ownerAssetVisibility.js';
import { sanitizeImagePath } from '../../../shared/comic/imagePaths.js';
import { WORLD_EXTRACTION_CONTRACT_VERSION } from '../../../shared/contracts/worldExtraction.js';
import { capabilityReport } from '../ai/capabilities.js';
import { readToolHealth, dependencyInfo, rateLimitSummary } from '../services/systemDashboard.js';
import { projectHasComicDoc, createSupabaseDocStore } from '../comic/store.js';
import { legacyArtScope, migratedArtPaths } from '../comic/legacyArtLocation.js';
import { PRIVATE_BUCKET, PUBLIC_BUCKET, bucketForPath, isPrivateDraftPath, isPrivatePath, isPublicationPath, isQuarantinePath, SIGNED_TTL_SEC } from '../comic/storagePaths.js';
import { createPublicReaderPathCache, loadPublicProjectStates, loadPublicReaderPaths, showsIn, shownPathsOf } from './publicReaderPaths.js';
import { BUILD_INFO } from '../buildInfo.js';

export const systemRouter = Router();
const SIGNED_URL_TTL_SECONDS = 60 * 30;
/** Private lanes (reference photos) sign for 5 minutes at most (contract §12.5). */
const PRIVATE_SIGNED_URL_TTL_SECONDS = SIGNED_TTL_SEC.private;
type SignedTransform = { width?: number; height?: number; quality?: number; format?: 'origin' };

const resolveAppVersion = () => {
  if (process.env.APP_VERSION?.trim()) return process.env.APP_VERSION.trim();
  try {
    const packageJsonPath = path.resolve(process.cwd(), 'package.json');
    const parsed = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version?: string };
    return parsed.version?.trim() || '0.0.0';
  } catch {
    return '0.0.0';
  }
};

const APP_VERSION = resolveAppVersion();
const { gitSha: GIT_SHA, buildTimestamp: BUILD_TIMESTAMP } = BUILD_INFO;

const parsePositiveInt = (value: unknown, min: number, max: number): number | undefined => {
  const normalized = typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
  if (!normalized || !normalized.trim()) return undefined;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return undefined;
  const intValue = Math.floor(parsed);
  if (intValue < min || intValue > max) return undefined;
  return intValue;
};

const parseImageTransform = (query: Record<string, unknown>): SignedTransform | undefined => {
  const width = parsePositiveInt(query.w, 16, 4096);
  const height = parsePositiveInt(query.h, 16, 4096);
  const quality = parsePositiveInt(query.q, 10, 100);
  const formatRaw = typeof query.f === 'string' ? query.f.trim().toLowerCase() : Array.isArray(query.f) ? String(query.f[0]).trim().toLowerCase() : '';
  const format: SignedTransform['format'] = formatRaw === 'origin' ? 'origin' : undefined;

  if (!width && !height && !quality && !format) return undefined;
  return {
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    ...(quality ? { quality } : {}),
    ...(format ? { format } : {})
  };
};

const extractBearerToken = (authorizationHeader: unknown): string | null => {
  if (typeof authorizationHeader !== 'string') return null;
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
};

const resolveRequesterId = async (authorizationHeader: unknown): Promise<string | null> => {
  const token = extractBearerToken(authorizationHeader);
  if (!token) return null;
  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return null;
    return data.user.id;
  } catch {
    return null;
  }
};

/**
 * Any project-scoped storage path: `u/<owner>/p/<projectId>/<rest>`. `kind` is `ref` for
 * reference uploads (`.../ref/...`, often personal photos) and `asset` for everything else
 * (generated art, `img/...`).
 */
const parseProjectScopedPath = (imagePath: string): { ownerId: string; projectId: string; kind: 'ref' | 'asset' } | null => {
  const match = imagePath.match(/^u\/([0-9a-f-]{36})\/p\/([0-9a-f-]{36})\/(.+)$/i);
  if (!match) return null;
  const rest = match[3];
  return { ownerId: match[1], projectId: match[2], kind: /^ref\//i.test(rest) ? 'ref' : 'asset' };
};

const parseTempPath = (imagePath: string): { ownerId: string } | null => {
  const match = imagePath.match(/^u\/([0-9a-f-]{36})\/tmp\/.+$/i);
  if (!match) return null;
  return { ownerId: match[1] };
};

const parseLegacyOwnerPath = (imagePath: string): { ownerId: string } | null => {
  if (imagePath.startsWith('u/')) return null;
  const match = imagePath.match(/^([0-9a-f-]{36})\/[^/]+$/i);
  if (!match) return null;
  return { ownerId: match[1] };
};

const buildLegacyFallbackPath = (imagePath: string): string | null => {
  const legacy = parseLegacyOwnerPath(imagePath);
  if (!legacy) return null;
  const parts = imagePath.split('/');
  const filename = parts[1];
  if (!filename) return null;
  return `u/${legacy.ownerId}/tmp/${filename}`;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const readStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
};

const projectStateReferencesImagePath = (state: unknown, imagePath: string): boolean => {
  if (!isRecord(state)) return false;
  // A Comic Studio v4 row's mirrored listing state never authorizes a storage path: v4
  // readers get opaque published URLs from the public comic endpoint instead.
  if (state.studioVersion === 4) return false;

  if (typeof state.coverImageId === 'string' && state.coverImageId === imagePath) return true;
  if (typeof state.coverTemplateImageId === 'string' && state.coverTemplateImageId === imagePath) return true;

  const matchPanel = (panel: unknown) => {
    if (!isRecord(panel)) return false;
    if (typeof panel.imageId === 'string' && panel.imageId === imagePath) return true;
    const history = readStringArray(panel.imageIdHistory);
    return history.includes(imagePath);
  };

  const matchEntity = (entity: unknown) => {
    if (!isRecord(entity)) return false;
    if (typeof entity.imageId === 'string' && entity.imageId === imagePath) return true;
    const refs = readStringArray(entity.referenceImageIds);
    return refs.includes(imagePath);
  };

  const matchStyle = (variant: unknown) => {
    if (!isRecord(variant)) return false;
    return typeof variant.imageId === 'string' && variant.imageId === imagePath;
  };

  if (Array.isArray(state.panels) && state.panels.some(matchPanel)) return true;
  if (Array.isArray(state.characters) && state.characters.some(matchEntity)) return true;
  if (Array.isArray(state.items) && state.items.some(matchEntity)) return true;
  if (Array.isArray(state.locations) && state.locations.some(matchEntity)) return true;
  if (Array.isArray(state.styleVariants) && state.styleVariants.some(matchStyle)) return true;

  if (isRecord(state.imageTags) && Object.prototype.hasOwnProperty.call(state.imageTags, imagePath)) {
    return true;
  }

  return false;
};

const isReferencedByPublicStates = (
  states: Awaited<ReturnType<typeof loadPublicProjectStates>>,
  ownerId: string,
  imagePath: string
): boolean => {
  // A force-private (moderated) project is not public, whatever is_public says: the project-scoped rule below
  // already treats it so. Checked live, so an unpublish or a takedown stops a signed-in reader at once; it also
  // grants everything a signed-out reader is signed (the client's extension forms and tmp-lane twins of shown art),
  // which the exact-id match below misses.
  return (
    states.some((state) => projectStateReferencesImagePath(state, imagePath)) ||
    showsIn(shownPathsOf(states, ownerId), ownerId, imagePath)
  );
};

/**
 * What the proxy signs for a signed-out reader on legacy and tmp-lane paths: only the art a public classic comic shows
 * to anyone (the reader's cover, panels and Page Studio pages, a card's style preview), checked against a short
 * per-owner cache (see publicReaderPaths.ts).
 */
export const publicReaderPathCache = createPublicReaderPathCache((ownerId) => loadPublicReaderPaths(getSupabaseAdmin(), ownerId));

/** publicReaderPathCache.shows, failing closed: when the owner's projects cannot be read, the path is not shown. */
const publiclyShown = async (ownerId: string, imagePath: string): Promise<boolean> => {
  try {
    return await publicReaderPathCache.shows(ownerId, imagePath);
  } catch (error) {
    console.warn('[image-url] public comic lookup failed; refusing', error instanceof Error ? error.message : error);
    return false;
  }
};

type AccessCheckResult =
  | { allowed: true }
  | { allowed: false; status: number; message: string };

const denied = (requesterId: string | null): AccessCheckResult =>
  requesterId
    ? { allowed: false, status: 403, message: 'Image access denied.' }
    : { allowed: false, status: 401, message: 'Authentication required for this image.' };

type ProjectAccessRow = { user_id: string; is_public: boolean; is_forced_private: boolean; isStudioV4: boolean };

/** Visibility facts for one project (service role). Tolerates databases without the moderation columns. */
const loadProjectAccessRow = async (supabaseAdmin: SupabaseClient, projectId: string): Promise<ProjectAccessRow | null> => {
  let row: { user_id?: string; is_public?: boolean | null; is_forced_private?: boolean | null } | null = null;
  const first = await supabaseAdmin
    .from('projects')
    .select('id, user_id, is_public, is_forced_private')
    .eq('id', projectId)
    .maybeSingle();
  if (first.error) {
    if (String((first.error as { code?: string }).code || '') !== '42703') throw first.error;
    const fallback = await supabaseAdmin.from('projects').select('id, user_id, is_public').eq('id', projectId).maybeSingle();
    if (fallback.error) throw fallback.error;
    row = fallback.data as typeof row;
  } else {
    row = first.data as typeof row;
  }
  if (!row) return null;
  return {
    user_id: String(row.user_id || ''),
    is_public: row.is_public === true,
    is_forced_private: row.is_forced_private === true,
    isStudioV4: await projectHasComicDoc(supabaseAdmin, projectId)
  };
};

/**
 * What the access rules below read. One request makes one of these, so a batch asks for each project, document and
 * owner once, however many of its images it signs. Never kept between requests: visibility is always checked live.
 */
type AccessLookups = {
  projectRow: (projectId: string) => Promise<ProjectAccessRow | null>;
  /** The storage paths of a comic its owner may be shown (none when the comic is not theirs). */
  ownerPaths: (projectId: string, requesterId: string) => Promise<{ has: (path: string) => boolean }>;
  publicReference: (ownerId: string, imagePath: string) => Promise<boolean>;
};

const createAccessLookups = (supabaseAdmin: SupabaseClient): AccessLookups => {
  const once = <T>(load: (...keys: string[]) => Promise<T>) => {
    const kept = new Map<string, Promise<T>>();
    return (...keys: string[]): Promise<T> => {
      const key = keys.join('|');
      const found = kept.get(key);
      if (found) return found;
      const started = load(...keys);
      kept.set(key, started);
      return started;
    };
  };
  const states = once((ownerId) => loadPublicProjectStates(supabaseAdmin, ownerId));
  return {
    projectRow: once((projectId) => loadProjectAccessRow(supabaseAdmin, projectId)),
    ownerPaths: once(async (projectId, requesterId) => {
      const doc = await createSupabaseDocStore({ admin: () => supabaseAdmin }).load(projectId, requesterId);
      const held = new Set(doc ? collectAssetPaths(doc) : []);
      const blocked = doc ? blockedAssetPaths(doc) : new Set<string>();
      return { has: (path: string) => held.has(path) && !blocked.has(path) };
    }),
    publicReference: async (ownerId, imagePath) => isReferencedByPublicStates(await states(ownerId), ownerId, imagePath)
  };
};

/**
 * Who may get a signed URL for a storage path. The requester id comes only from the
 * verified bearer token (resolveRequesterId), never from the query.
 *
 * Bucket lanes first (storagePaths.ts): quarantine `q/…` is never signed here; private
 * `…/ref/…` paths are owner-only and sign from the private bucket for 5 minutes; opaque `pub/`
 * publication copies and versioned `library/v<n>/` objects are public.
 *
 * Project-scoped paths (`u/<owner>/p/<pid>/...`):
 *  - the path owner always may;
 *  - `.../ref/...` (reference uploads) are owner-only for every project;
 *  - Comic Studio v4 projects (a comic_docs row exists) are owner-only for every path —
 *    drafts, history and sheets all live here; published readers get opaque URLs from the
 *    public comic endpoint instead;
 *  - classic projects keep the public rule: readable while public (and not force-private).
 */
const canAccessImagePath = async (
  supabaseAdmin: SupabaseClient,
  imagePath: string,
  requesterId: string | null,
  migrated = false,
  lookups: AccessLookups = createAccessLookups(supabaseAdmin)
): Promise<AccessCheckResult> => {
  // Quarantine (q/…) is never served here — not even to its owner. Moderators reach it only
  // through the audited moderation route.
  if (isQuarantinePath(imagePath)) return denied(requesterId);
  // Private lanes (…/ref/… reference photos, wherever the project id is a UUID or not) are
  // owner-only, decided by the path's own namespace — no project, share or public flag can
  // widen them.
  if (isPrivateDraftPath(imagePath) || migrated) {
    const owner = parseProjectScopedPath(imagePath);
    if (!owner || !requesterId || requesterId !== owner.ownerId) return denied(requesterId);
    const shown = await lookups.ownerPaths(owner.projectId, requesterId);
    return shown.has(imagePath) ? { allowed: true } : denied(requesterId);
  }
  if (isPrivatePath(imagePath)) {
    return requesterId && imagePath.startsWith(`u/${requesterId}/`) ? { allowed: true } : denied(requesterId);
  }
  // Opaque publication copies (pub/<22-char key>/…) and versioned platform-library objects
  // (library/v<n>/…) are public by design: no user or project id inside.
  if (isPublicationPath(imagePath) || /^library\/v\d+\//.test(imagePath)) return { allowed: true };

  const projectScoped = parseProjectScopedPath(imagePath);
  if (projectScoped) {
    if (requesterId && requesterId === projectScoped.ownerId) return { allowed: true };
    if (projectScoped.kind === 'ref') return denied(requesterId);

    const project = await lookups.projectRow(projectScoped.projectId);
    if (!project) return { allowed: false, status: 404, message: 'Image not found.' };
    // The path's namespace must belong to the project's owner, or a public project id could
    // be paired with someone else's files.
    if (project.user_id !== projectScoped.ownerId) return denied(requesterId);
    if (project.isStudioV4) return denied(requesterId);
    if (project.is_public && !project.is_forced_private) return { allowed: true };
    return denied(requesterId);
  }

  const tempScoped = parseTempPath(imagePath);
  if (tempScoped) {
    if (requesterId && requesterId === tempScoped.ownerId) return { allowed: true };
    // A tmp/ image can still be referenced by a published (public) project. Without this, panel images that fell
    // back to the tmp lane 401/403 for everyone but the owner. The proxy signs a signed-out reader only what the
    // public comic shows (cover, panels, pages, a card's style preview: never reference uploads or old renders); a
    // signed-in one that too and, as before, anything the public project references (except a force-private
    // project's), checked live.
    if (!requesterId) {
      if (await publiclyShown(tempScoped.ownerId, imagePath)) return { allowed: true };
      return { allowed: false, status: 401, message: 'Authentication required for this image.' };
    }
    if (await lookups.publicReference(tempScoped.ownerId, imagePath)) {
      return { allowed: true };
    }
    return { allowed: false, status: 403, message: 'Image access denied.' };
  }

  const legacyScoped = parseLegacyOwnerPath(imagePath);
  if (legacyScoped) {
    if (requesterId && requesterId === legacyScoped.ownerId) {
      return { allowed: true };
    }
    if (!requesterId) {
      // Reading is free without an account: the proxy signs a signed-out reader the art a public classic comic shows
      // (cover, panels, pages, a card's style preview). Without this, every older comic stalled for signed-out readers.
      if (await publiclyShown(legacyScoped.ownerId, imagePath)) return { allowed: true };
      return { allowed: false, status: 401, message: 'Authentication required for this image.' };
    }
    const referencedByPublicProject = await lookups.publicReference(legacyScoped.ownerId, imagePath);
    if (referencedByPublicProject) {
      return { allowed: true };
    }
    return { allowed: false, status: 403, message: 'Image access denied.' };
  }

  if (!requesterId) {
    return { allowed: false, status: 401, message: 'Authentication required for this image.' };
  }

  if (imagePath.startsWith(`u/${requesterId}/`)) return { allowed: true };

  const { data: asset, error: assetError } = await supabaseAdmin
    .from('image_assets')
    .select('user_id, project_id')
    .eq('path', imagePath)
    .maybeSingle();

  if (assetError) {
    const code = String((assetError as { code?: string }).code || '').toUpperCase();
    if (code === '42P01') {
      return { allowed: false, status: 403, message: 'Image access denied.' };
    }
    throw assetError;
  }
  if (!asset) return { allowed: false, status: 404, message: 'Image not found.' };
  if (asset.user_id === requesterId) return { allowed: true };

  if (asset.project_id) {
    const project = await lookups.projectRow(String(asset.project_id));
    if (project?.user_id === requesterId) return { allowed: true };
    if (project && !project.isStudioV4 && project.is_public && !project.is_forced_private) return { allowed: true };
  }

  return { allowed: false, status: 403, message: 'Image access denied.' };
};

systemRouter.get('/status', (_req, res) => {
  const capabilities = getSupabaseCapabilityStatus();
  res.json({
    status: 'ok',
    ...capabilities
  });
});

// Capability report for the admin dashboard: which providers/tools are OK,
// degraded, or unavailable (from real config), plus recent runtime capability
// gaps. Admin-only — it reveals which keys are configured (booleans, not values).
systemRouter.get('/capabilities', requireAuth, requireAdmin, (_req, res) => {
  res.json(capabilityReport());
});

// Consolidated admin dashboard: capabilities + live tool-API health + documented
// dependency limits (with live-metric connection status) + rate limits + version.
systemRouter.get('/dashboard', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const report = capabilityReport();
    const toolHealth = await readToolHealth();
    res.json({
      generatedAt: new Date().toISOString(),
      version: { appVersion: APP_VERSION, gitSha: GIT_SHA, buildTimestamp: BUILD_TIMESTAMP },
      capabilities: report.capabilities,
      recentNotices: report.recentNotices,
      toolHealth,
      dependencies: dependencyInfo(),
      rateLimits: rateLimitSummary()
    });
  } catch (err) {
    next(err);
  }
});

systemRouter.get('/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    appVersion: APP_VERSION,
    gitSha: GIT_SHA,
    buildTimestamp: BUILD_TIMESTAMP,
    worldExtractionContractVersion: WORLD_EXTRACTION_CONTRACT_VERSION
  });
});

systemRouter.get('/ready', async (_req, res) => {
  const missingEnvVars = getMissingRequiredEnvVars();
  const supabase = await checkSupabaseReachability();
  const ready = missingEnvVars.length === 0 && supabase.reachable;

  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready',
    strictEnvValidation: STRICT_ENV_VALIDATION,
    checks: {
      env: {
        ok: missingEnvVars.length === 0,
        missing: missingEnvVars
      },
      supabase: {
        ok: supabase.reachable,
        latencyMs: supabase.latencyMs,
        ...(supabase.error ? { error: supabase.error } : {}),
        ...(supabase.warning ? { warning: supabase.warning } : {})
      }
    }
  });
});

/** The image routes' failures, in words a reader can act on. */
const answerImageFault = (error: unknown, res: Response, next: NextFunction) => {
  const maybeError = error as { publicCode?: string; status?: number; message?: string };
  if (maybeError?.publicCode === 'STORAGE_TIMEOUT') {
    return res.status(504).json({
      error: { code: 'STORAGE_TIMEOUT', message: 'The image is taking too long to load right now. Please try again.' }
    });
  }
  if (maybeError?.publicCode === 'MISSING_SUPABASE_CONFIG') {
    return res.status(503).json({
      error: {
        code: maybeError.publicCode,
        message: 'Server storage is unavailable. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.'
      }
    });
  }
  if (maybeError?.publicCode === 'MISSING_SERVICE_ROLE_KEY') {
    return res.status(503).json({
      error: {
        code: maybeError.publicCode,
        message: 'Server storage is unavailable. Missing SUPABASE_SERVICE_ROLE_KEY.'
      }
    });
  }
  return next(error);
};

/** Storage calls stop here: a stalled one would hold the connection until the gateway answers with an opaque 504. */
const SIGN_TIMEOUT_MS = 12_000;

type StorageFault = { status?: number; statusCode?: number | string; message?: string; publicCode?: string };
type SignOutcome =
  | { url: string; path: string; expiresIn: number; privateGrant: boolean }
  | { missing: true; fault?: StorageFault };

const isServerFault = (fault: StorageFault | null | undefined): boolean => Number(fault?.status ?? fault?.statusCode) >= 500;

/**
 * Signs one path the requester may have. Each path signs from the bucket that holds it, private lanes for 5 minutes
 * only; a legacy path whose object is gone signs its tmp-lane twin instead.
 */
const signAllowedPath = async (
  supabaseAdmin: SupabaseClient,
  imagePath: string,
  opts: { requesterId: string | null; migrated: boolean; transform?: SignedTransform }
): Promise<SignOutcome> => {
  const privateImage = (path: string) => (path === imagePath && opts.migrated) || isPrivatePath(path);
  const shortGrant = (path: string) => privateImage(path) || (opts.requesterId !== null && legacyArtScope(path)?.owner === opts.requesterId);
  const ttlFor = (path: string) => (shortGrant(path) ? PRIVATE_SIGNED_URL_TTL_SECONDS : SIGNED_URL_TTL_SECONDS);
  const sign = async (path: string): Promise<{ url?: string; fault?: StorageFault }> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { data, error } = await Promise.race([
        supabaseAdmin.storage.from(privateImage(path) ? PRIVATE_BUCKET : bucketForPath(path)).createSignedUrl(path, ttlFor(path), opts.transform ? { transform: opts.transform } : undefined),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Object.assign(new Error('Storage sign timed out'), { status: 504, publicCode: 'STORAGE_TIMEOUT' })), SIGN_TIMEOUT_MS);
        })
      ]);
      return error || !data?.signedUrl ? { fault: error ?? undefined } : { url: data.signedUrl };
    } catch (error) {
      return { fault: error as StorageFault };
    } finally {
      clearTimeout(timer);
    }
  };

  let signedPath = imagePath;
  let result = await sign(signedPath);
  if (!result.url) {
    const twin = buildLegacyFallbackPath(imagePath);
    if (!twin || privateImage(imagePath) || isPrivatePath(twin)) return { missing: true, fault: result.fault };
    signedPath = twin;
    result = await sign(signedPath);
    if (!result.url) return { missing: true, fault: result.fault };
  }
  return { url: result.url!, path: signedPath, expiresIn: ttlFor(signedPath), privateGrant: shortGrant(signedPath) };
};

systemRouter.get('/image-url', async (req, res, next) => {
  try {
    const imagePath = sanitizeImagePath(req.query.path);
    if (!imagePath) {
      return res.status(400).json({ error: { message: 'Query parameter "path" is required.' } });
    }

    const requesterId = await resolveRequesterId(req.headers.authorization);
    const supabaseAdmin = getSupabaseAdmin();
    const lookups = createAccessLookups(supabaseAdmin);
    const access = await canAccessImagePath(supabaseAdmin, imagePath, requesterId, false, lookups);
    if (!access.allowed) {
      const denied = access as Exclude<AccessCheckResult, { allowed: true }>;
      return res.status(denied.status).json({ error: { message: denied.message } });
    }

    const migrated = (await migratedArtPaths(() => supabaseAdmin, [imagePath])).has(imagePath);
    if (migrated) {
      if (PRIVATE_BUCKET === PUBLIC_BUCKET) return res.status(503).json({ error: { message: 'Private artwork storage is unavailable.' } });
      const checked = await canAccessImagePath(supabaseAdmin, imagePath, requesterId, true, lookups);
      if (!checked.allowed) {
        const denied = checked as Exclude<AccessCheckResult, { allowed: true }>;
        return res.status(denied.status).json({ error: { message: denied.message } });
      }
    }

    const signed = await signAllowedPath(supabaseAdmin, imagePath, { requesterId, migrated, transform: parseImageTransform(req.query as Record<string, unknown>) });
    if ('missing' in signed) {
      // A 4xx from storage means the object can't be signed (missing/inaccessible): report 404, not the raw 400
      // Supabase returns. Only true server-side failures surface as such.
      if (isServerFault(signed.fault)) throw signed.fault;
      return res.status(404).json({ error: { message: 'Image not found.' } });
    }

    if (signed.privateGrant) res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ url: signed.url, path: signed.path, expiresIn: signed.expiresIn });
  } catch (error) {
    return answerImageFault(error, res, next);
  }
});

/** One request signs at most this many images (a library page of covers, a comic's panels). */
const IMAGE_BATCH_MAX = 100;
/** Checks and signatures running at once for one batch: a comic's document can be large, and the container is small. */
const IMAGE_BATCH_PARALLEL = 8;

type BatchItem = { path: string | null; transform?: SignedTransform };
type BatchResult = { path: string; url: string; expiresIn: number } | { path: string; error: 'not_found' | 'forbidden' | 'unavailable' };

const inParallel = async <T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> => {
  const out = new Array<R>(items.length);
  let at = 0;
  const worker = async () => {
    while (at < items.length) {
      const index = at++;
      out[index] = await run(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
};

const parseBatchItem = (value: unknown): BatchItem => {
  if (!isRecord(value)) return { path: null };
  const asQuery = (v: unknown) => (typeof v === 'number' ? String(v) : v);
  return {
    path: sanitizeImagePath(value.path) || null,
    transform: parseImageTransform({ w: asQuery(value.width), h: asQuery(value.height), q: asQuery(value.quality), f: value.format })
  };
};

/**
 * GET /image-url for many images in one request, with exactly its access rules: the requester is resolved once, and
 * each project's facts are read once. The answers come back in the order asked. One image that is missing, refused or
 * briefly unavailable never fails the others.
 */
systemRouter.post('/image-urls', async (req, res, next) => {
  try {
    const items: unknown = isRecord(req.body) ? req.body.items : undefined;
    if (!Array.isArray(items) || items.length < 1 || items.length > IMAGE_BATCH_MAX) {
      return res.status(400).json({ error: { message: `Send between 1 and ${IMAGE_BATCH_MAX} images.` } });
    }
    const asked = items.map(parseBatchItem);
    const requesterId = await resolveRequesterId(req.headers.authorization);
    const supabaseAdmin = getSupabaseAdmin();
    const lookups = createAccessLookups(supabaseAdmin);

    const paths = [...new Set(asked.flatMap((item) => (item.path ? [item.path] : [])))];
    const refusals = new Map<string, 'not_found' | 'forbidden' | 'unavailable'>();
    const check = async (path: string, migrated: boolean) => {
      try {
        const access = await canAccessImagePath(supabaseAdmin, path, requesterId, migrated, lookups);
        if (!access.allowed) refusals.set(path, (access as Exclude<AccessCheckResult, { allowed: true }>).status === 404 ? 'not_found' : 'forbidden');
      } catch (error) {
        console.warn('[image-urls] access check failed', error instanceof Error ? error.message : error);
        refusals.set(path, 'unavailable');
      }
    };
    await inParallel(paths, IMAGE_BATCH_PARALLEL, (path) => check(path, false));

    const allowed = paths.filter((path) => !refusals.has(path));
    let migrated = new Set<string>();
    try {
      migrated = await migratedArtPaths(() => supabaseAdmin, allowed);
    } catch {
      // Where this art lives could not be verified: those images wait, the rest are signed.
      for (const path of allowed) if (legacyArtScope(path)) refusals.set(path, 'unavailable');
    }
    await inParallel([...migrated], IMAGE_BATCH_PARALLEL, async (path) => {
      if (PRIVATE_BUCKET === PUBLIC_BUCKET) refusals.set(path, 'unavailable');
      else await check(path, true);
    });

    const results = await inParallel(asked, IMAGE_BATCH_PARALLEL, async (item): Promise<BatchResult> => {
      const path = item.path;
      if (!path) return { path: '', error: 'not_found' };
      const refusal = refusals.get(path);
      if (refusal) return { path, error: refusal };
      const signed = await signAllowedPath(supabaseAdmin, path, { requesterId, migrated: migrated.has(path), transform: item.transform });
      if ('missing' in signed) {
        // A fault with no status never reached storage: worth asking again, unlike an object that is not there.
        const unreached = !!signed.fault && signed.fault.status === undefined && signed.fault.statusCode === undefined;
        return { path, error: unreached || isServerFault(signed.fault) ? 'unavailable' : 'not_found' };
      }
      return { path, url: signed.url, expiresIn: signed.expiresIn };
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ results });
  } catch (error) {
    return answerImageFault(error, res, next);
  }
});

systemRouter.get('/diagnostics', requireAuth, requireAdmin, (_req, res) => {
  const geminiKeyPresent = !!process.env.GEMINI_API_KEY;
  const pixazoKeyPresent = !!(process.env.PIXAZO_API_KEY || process.env.PIXAZO_SUBSCRIPTION_KEY || process.env.FLUX_API_KEY);
  const capabilities = getSupabaseCapabilityStatus();

  res.json({
    status: 'ok',
    geminiKeyPresent,
    pixazoKeyPresent,
    ...capabilities
  });
});
