// Per-request wiring for Comic Studio (v4).
//
// A StudioContext bundles everything the director, tools and job runner need for one
// request: the session (doc + events), the user's provider keys, the text/image
// transports, asset storage, billing hooks, the abort signal and two helpers —
// publishUrls() (sign new storage paths and stream them) and track() (register
// background work so the SSE response stays open until it settles).
//
// v5 (contract §12.1, §12.5): the context also carries the request's StudioCaps and
// effective rating, a spend lock for restricted accounts (no image or translation spend
// can even reserve), and signs private paths (reference photos) with a 300 s TTL.
// W-M: it also carries the request's PriceBook (`prices`, memoised per request).
//
// Every dependency is injectable so routes and tests can swap in fakes.

import type { Request } from 'express';
import type { StudioCaps } from '../../../shared/comic/capabilities.js';
import type { PriceBook } from '../../../shared/comic/modelLock.js';
import type { ContentRating } from '../../../shared/comic/safety.js';
import { logger } from '../lib/logger.js';
import { servablePaths } from './ownerAssetVisibility.js';
import { createSupabaseAssetStore, pathOwner } from './assets.js';
import { createBillingHooks } from './billing.js';
import { defaultCreditPort } from './creditCheck.js';
import { createImageGenerator } from './imageClient.js';
import { studioKeysFromRequest } from './keys.js';
import { createLlmClient } from './llm.js';
import { createPriceBook } from './models/index.js';
import { creatorPreferencesForTurn } from '../services/userMemory.js';
import { creatorPreferencesBlock } from '../../../shared/comic/creatorPrefs.js';
import { SIGNED_TTL_SEC, isPrivatePath, isQuarantinePath, isPrivateDraftPath } from './storagePaths.js';
import type {
  AssetStore,
  BillingHooks,
  CreditPort,
  ImageGenerator,
  LlmClient,
  StudioContext,
  StudioKeys,
  StudioSessionApi
} from './types.js';

/**
 * The orchestrator's view of a context: the agreed StudioContext plus request-scoped
 * facts the route resolved up front.
 */
export interface OrchestratorContext extends StudioContext {
  /**
   * Set when the user may not spend on the Pro tier (no paid plan, platform key). Spend
   * actions on Pro then stop with this message instead of rendering.
   */
  qualityDenied?: string;
  /** Set when this account may not start paid work (moderation `restricted`); the user-facing reason. */
  spendBlocked?: string;
  /** Resolves when every tracked piece of work has settled (including work added meanwhile). */
  settled(): Promise<void>;
}

export interface StudioContextDeps {
  keys?: StudioKeys;
  llm?: LlmClient;
  images?: ImageGenerator;
  assets?: AssetStore;
  billing?: BillingHooks;
  /** The request's PriceBook (tests pass registry prices); default: createPriceBook for this user, once per request. */
  prices?: () => Promise<PriceBook>;
  /** The owner's own-key balance for the check before spending; default: the saved reading, refreshed when stale. */
  credit?: CreditPort;
  /** dr-chatlink: the Director's CREATOR PREFERENCES block; default: this user's saved comic defaults (fail-open). */
  creatorPrefs?: () => Promise<string | null>;
}

/**
 * Sign storage paths for display, routed per lane: private paths (reference photos,
 * quarantine) get the short private TTL, everything else the public TTL. A failure in one
 * lane never drops the other's URLs. Never throws.
 */
export async function signAssetPaths(assets: AssetStore, paths: string[], scope: { userId: string; projectId: string; via?: string }): Promise<Record<string, string>> {
  const unique = [...new Set((paths || []).filter((p): p is string => typeof p === 'string' && !!p))];
  if (!unique.length) return {};
  const priv = unique.filter((path) => {
    if (!isPrivatePath(path) || isQuarantinePath(path)) return false;
    const owner = pathOwner(path);
    if (!owner || owner.userId !== scope.userId) return false;
    if (owner.projectId) return owner.projectId === scope.projectId;
    // Without a database project ID the Director uses the owner's temporary lane.
    return isPrivateDraftPath(path) && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(scope.projectId);
  });
  const pub = unique.filter((p) => !isPrivatePath(p));
  const sign = async (group: string[], ttlSec?: number): Promise<Record<string, string>> => {
    if (!group.length) return {};
    try {
      return (await assets.signUrls(group, { scope: { userId: scope.userId, projectId: scope.projectId }, ...(ttlSec ? { ttlSec } : {}) })) || {};
    } catch (err) {
      logger.warn('comic_sign_urls_failed', { projectId: scope.projectId, via: scope.via, count: group.length, private: !!ttlSec, message: (err as Error)?.message });
      return {};
    }
  };
  const [a, b] = await Promise.all([sign(pub), sign(priv, SIGNED_TTL_SEC.private)]);
  return { ...a, ...b };
}

/** Image units / translation are paid work; chat, planning and QC text stay available. */
const isPaidReserve = (args: Parameters<BillingHooks['reserve']>[0]): boolean => (args.imageUnits ?? 0) > 0 || args.stage === 'translate' || args.stage === 'table_read';

/** Billing hooks that refuse paid work up front (restricted accounts) and pass text through. */
export const spendLockedBilling = (inner: BillingHooks, message: string): BillingHooks => ({
  async reserve(args) {
    if (isPaidReserve(args)) return { ok: false, code: 'BILLING_DENIED', message };
    return inner.reserve(args);
  }
});

let sharedAssetStore: AssetStore | null = null;
/** One Supabase asset store per process (it owns the data-URL and signed-URL caches). */
export const defaultAssetStore = (): AssetStore => {
  if (!sharedAssetStore) sharedAssetStore = createSupabaseAssetStore();
  return sharedAssetStore;
};

export function createStudioContext(args: {
  req: Request;
  session: StudioSessionApi;
  /** Signal for this request's turn (defaults to the session's abort signal). */
  signalFrom?: AbortSignal;
  deps?: StudioContextDeps;
  qualityDenied?: string;
  /** What this user may do (resolveStudioCaps); absent ⇒ consumers use DEFAULT_CAPS. */
  caps?: StudioCaps;
  /** effectiveRating() for this request (account ceiling applied). */
  rating?: ContentRating;
  /** Restricted account: paid work is refused with this message (text work still runs). */
  spendBlocked?: string;
}): OrchestratorContext {
  const { req, session } = args;
  const deps = args.deps || {};
  const keys = deps.keys || studioKeysFromRequest(req);
  const assets = deps.assets || defaultAssetStore();
  const billing = deps.billing || createBillingHooks(req, session.projectId);
  const pending = new Set<Promise<unknown>>();
  const retain = (session as { retain?: () => () => void }).retain?.bind(session) as (() => () => void) | undefined;
  // One PriceBook per request (models.md §2.3): every quote, gate and reservation in this turn reads the same prices.
  // createPriceBook never throws (bounded wait, registry fallback); nothing is fetched until a quote asks.
  let book: Promise<PriceBook> | undefined;
  const prices = deps.prices || (() => (book ??= createPriceBook({ userId: session.userId })));

  const ctx: OrchestratorContext = {
    session,
    userId: session.userId,
    projectId: session.projectId,
    keys,
    llm: deps.llm || createLlmClient(keys),
    images: deps.images || createImageGenerator(keys),
    assets,
    billing: args.spendBlocked ? spendLockedBilling(billing, args.spendBlocked) : billing,
    signal: args.signalFrom || session.abort.signal,
    prices,
    credit: deps.credit || defaultCreditPort,
    creatorPrefs: deps.creatorPrefs || (async () => creatorPreferencesBlock(await creatorPreferencesForTurn(session.userId))),
    ...(args.qualityDenied ? { qualityDenied: args.qualityDenied } : {}),
    ...(args.spendBlocked ? { spendBlocked: args.spendBlocked } : {}),
    ...(args.caps ? { caps: args.caps } : {}),
    ...(args.rating ? { rating: args.rating } : {}),

    async publishUrls(paths: string[]) {
      // The asset is saved either way; on a signing failure the client re-signs on its next load.
      const urls = await signAssetPaths(assets, servablePaths(session.doc, paths), { projectId: session.projectId, userId: session.userId, via: 'publish' });
      if (Object.keys(urls).length) session.emit({ type: 'urls', urls });
    },

    track<T>(work: Promise<T>): Promise<T> {
      const release = retain?.();
      const entry = work.then(
        () => undefined,
        () => undefined
      );
      pending.add(entry);
      void entry.finally(() => {
        pending.delete(entry);
        release?.();
      });
      return work;
    },

    async settled() {
      while (pending.size) await Promise.all([...pending]);
    }
  };
  return ctx;
}
