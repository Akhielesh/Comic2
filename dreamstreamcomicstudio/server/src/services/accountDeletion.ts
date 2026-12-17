// Delete my account, with a 30-day grace (owner decision 29; docs/features/account-deletion.md).
//
// Request: one SQL transaction records it and hides the account's public surface (server/sql/account_deletion.sql),
// then, best effort: running studio work stops (like Stop), the plan stops renewing, one plain email says when it
// becomes permanent and how to cancel, and every session is revoked (requireAuth asks the auth server per request, so
// revoked sessions stop at once). Cancel (Keep my account) restores exactly what the request hid.
//
// Purge: no timer (CLAUDE.md "Keep it sleepable"). accountPurgeOnRequest runs a pass on real traffic at most once an
// hour, after the response is handed on, and once at boot. A pass claims at most PURGE_BATCH due accounts and works
// each in order: billing (every subscription that could still charge ends at once), storage (bounded per pass),
// connectors (Sign in with Apple's authorization and every connector's upstream token revoked), rows, then the auth
// user, which cascades the request row away. Every step is idempotent; a crash or a budget stop resumes on a later
// pass, and a failure waits out a longer lease each time.
//
// Sign-in, session and sign-up code is untouched: this only calls the auth admin API (global sign-out, delete user).

import type { Request, RequestHandler } from 'express';
import { DELETION_GRACE_DAYS, deletionDateLabel, type DeletionDetails, type DeletionState, type DeletionStatus } from '../../../shared/accountDeletion.js';
import { COMICS_ORIGIN } from '../../../services/productHost.js';
import { APP_PUBLIC_URL, COMIC_PRIVATE_BUCKET, STORAGE_BUCKET } from '../config.js';
import { logger } from '../lib/logger.js';
import { stopStudioWorkFor } from '../comic/session.js';
import { protectedEditionKeys, type EditionKeys } from '../comic/originals/protectedKeys.js';
import { disconnectAccountConnector } from '../connectors/disconnect.js';
import { listConnections } from '../connectors/store.js';
import { revokeAppleSignIn, type AppleRevocation } from './appleLoginAccounts.js';
import { sendEmail } from './mailer.js';
import { cancelSubscriptionAtPeriodEnd, cancelSubscriptionsForDeletedAccount, isStripeConfigured, resumeSubscriptionIfLive } from './stripe.js';
import { getSupabaseAdmin, getSupabaseCapabilityStatus } from './supabase.js';

// ── Ports ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface DeletionRow {
  user_id: string;
  status: Exclude<DeletionState, 'none'>;
  requested_at: string;
  purge_after: string;
  renewal_stopped: boolean;
  purge_step: PurgeStep | null;
  attempts: number;
  /** Listed classic comics the request made private; a cancel leaves them so (they are never made public again). */
  kept_private: number;
}

export type PurgeStep = 'billing' | 'storage' | 'connectors' | 'rows' | 'auth';
const STEP_ORDER: PurgeStep[] = ['billing', 'storage', 'connectors', 'rows', 'auth'];

/** The SQL file isn't applied here (42P01 / PostgREST's schema-cache misses): the feature stays hidden. */
export class DeletionUnavailable extends Error {
  constructor() {
    super('Account deletion is not set up on this server yet.');
  }
}

export class DeletionConflict extends Error {}

export interface DeletionStore {
  read(userId: string): Promise<DeletionRow | null>;
  request(userId: string, days: number): Promise<{ row: DeletionRow; created: boolean }>;
  cancel(userId: string): Promise<{ cancelled: boolean; renewalStopped: boolean }>;
  markRenewalStopped(userId: string): Promise<void>;
  claim(limit: number, leaseSeconds: number): Promise<DeletionRow[]>;
  progress(userId: string, patch: { purge_step?: PurgeStep; lease_until?: string | null; last_error?: string | null }): Promise<void>;
  purgeRows(userId: string): Promise<number>;
  forget(userId: string): Promise<void>;
  publicationKeys(userId: string): Promise<string[]>;
  details(userId: string): Promise<DeletionDetails>;
}

export interface StorageItem {
  name: string;
  /** null for a folder (Supabase lists folders as entries without an id). */
  id: string | null;
}

export interface DeletionStorage {
  list(bucket: string, folder: string, limit: number): Promise<StorageItem[]>;
  remove(bucket: string, paths: string[]): Promise<void>;
}

export interface DeletionAccount {
  email?: string;
  firstName?: string;
  /** Signed up through Comic Studio: the email speaks as Comic Studio and links there. */
  comic: boolean;
}

export interface DeletionAuth {
  signOutEverywhere(jwt: string): Promise<void>;
  /** 'gone' when the auth server no longer knows the account (an earlier pass deleted it). */
  deleteUser(userId: string): Promise<'deleted' | 'gone'>;
  account(userId: string): Promise<DeletionAccount | null>;
}

export interface DeletionDeps {
  store: DeletionStore;
  storage: DeletionStorage;
  /** Buckets holding the account's lane u/<id>/ (the public art bucket and the private one). */
  buckets: string[];
  /**
   * The public art bucket: publication copies pub/<key>/, and the classic lane <id>/ the browser writes (uploads and
   * avatars, services/db.ts clientUploadPath; its storage policies allow only a first folder equal to the uid).
   */
  publicBucket: string;
  /** The private bucket: images held for a safety review, q/<id>/ (comic/storagePaths.ts). */
  privateBucket: string;
  auth: DeletionAuth;
  sendNotice(input: { to: string; userId: string; firstName?: string; purgeDate: string; signInUrl: string; comic: boolean }): Promise<void>;
  stopWork(userId: string): number;
  renewal: {
    /** Stop a renewing plan at its period end (the request). True when one was stopped. */
    stop(userId: string): Promise<boolean>;
    /** Keep my account: resume it. 'ended' when the subscription ended meanwhile (its period ran out). */
    resume(userId: string): Promise<'resumed' | 'ended'>;
    /** The purge: end every subscription that could still charge, at once. Throws so the step is retried. */
    cancelAll(userId: string): Promise<number>;
  };
  connectors: { revokeAll(userId: string): Promise<number> };
  /**
   * Sign in with Apple: revoke the account's Apple authorization (appleLoginAccounts.ts revokeAppleSignIn). Apple
   * requires it when an account is deleted, and its token rows go with the auth user, so it runs before that.
   */
  apple: { revoke(userId: string): Promise<AppleRevocation> };
  /**
   * The Studio Originals' asset keys (originals/protectedKeys.ts): their pub/ folders are never drained, and no pub/
   * folder is while this answers null.
   */
  editionKeys(): Promise<EditionKeys | null>;
  now(): number;
}

// ── Limits ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Accounts one pass works on. */
export const PURGE_BATCH = 2;
/** How long a claimed account belongs to the pass that claimed it. */
export const PURGE_LEASE_SECONDS = 15 * 60;
/** Storage objects one pass removes for one account; the rest waits for the next pass. */
export const PURGE_OBJECTS_PER_PASS = 1000;
/** Storage list calls one pass makes for one account. */
export const PURGE_LISTS_PER_PASS = 200;
/** Objects one list call returns. */
const LIST_PAGE = 100;
/** Real traffic starts a pass at most this often. */
export const PURGE_WAKE_MIN_MS = 60 * 60_000;
/** After a failed pass an account waits this long, doubled per attempt, before it is tried again… */
const PURGE_RETRY_BASE_MS = 60 * 60_000;
/** … never longer than a day. */
const PURGE_RETRY_MAX_MS = 24 * 60 * 60_000;
/** A purge that has failed this many times is reported once (an error log), and keeps being retried daily. */
export const PURGE_STUCK_ATTEMPTS = 6;

/** How long a failed account waits before its next try: 1 h, 2 h, 4 h … capped at a day. */
export const purgeRetryDelayMs = (attempts: number): number =>
  Math.min(PURGE_RETRY_MAX_MS, PURGE_RETRY_BASE_MS * 2 ** Math.max(0, Math.min(10, attempts - 1)));
/** A missing table is looked for again after this long (the SQL may be applied meanwhile). */
const UNAVAILABLE_RECHECK_MS = 5 * 60_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ASSET_KEY_RE = /^[A-Za-z0-9]{22}$/;

// ── Availability ─────────────────────────────────────────────────────────────────────────────────────────────────────

let availableUntil = 0;
let knownAvailable = false;

const noteAvailability = (ok: boolean, now: number) => {
  knownAvailable = ok;
  availableUntil = ok ? Number.POSITIVE_INFINITY : now + UNAVAILABLE_RECHECK_MS;
};

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err)).slice(0, 280);

// ── Status, request, cancel ──────────────────────────────────────────────────────────────────────────────────────────

const statusOf = (row: DeletionRow | null): DeletionStatus => {
  if (!row) return { available: true, state: 'none' };
  const status: DeletionStatus = { available: true, state: row.status, requestedAt: row.requested_at, purgeAfter: row.purge_after };
  if (row.status === 'scheduled' && row.kept_private > 0) status.keptPrivate = row.kept_private;
  return status;
};

export async function deletionStatus(userId: string, opts: { details?: boolean } = {}, d: DeletionDeps = defaultDeps()): Promise<DeletionStatus> {
  const now = d.now();
  if (!knownAvailable && now < availableUntil) return { available: false, state: 'none' };
  let row: DeletionRow | null;
  try {
    row = await d.store.read(userId);
  } catch (err) {
    if (err instanceof DeletionUnavailable) {
      noteAvailability(false, now);
      return { available: false, state: 'none' };
    }
    throw err;
  }
  noteAvailability(true, now);
  const status = statusOf(row);
  if (opts.details) status.details = await d.store.details(userId).catch(() => ({ paidPlan: false, nurseries: 0, classicPublic: 0 }));
  return status;
}

const signInUrlFor = (comic: boolean): string => (comic ? `${COMICS_ORIGIN}/` : `${APP_PUBLIC_URL}/`);

/**
 * Ask for the account to be deleted. Idempotent: a second request returns the first (no second email). Everything
 * after the recorded request is best effort and never undoes it: a failure there is logged, never shown as "not
 * deleted" (the request stands and the hiding already happened in the same transaction).
 */
export async function requestDeletion(
  input: { userId: string; email?: string; jwt?: string },
  d: DeletionDeps = defaultDeps()
): Promise<DeletionStatus> {
  const { userId } = input;
  let result: { row: DeletionRow; created: boolean };
  try {
    result = await d.store.request(userId, DELETION_GRACE_DAYS);
  } catch (err) {
    if (err instanceof DeletionUnavailable) noteAvailability(false, d.now());
    throw err;
  }
  noteAvailability(true, d.now());
  const { row, created } = result;

  // Stop what is running now: a picture already drawing finishes and is kept, nothing new starts or is charged.
  try {
    const stopped = d.stopWork(userId);
    if (stopped) logger.info('account_deletion_work_stopped', { comics: stopped });
  } catch (err) {
    logger.warn('account_deletion_stop_failed', { message: errorMessage(err) });
  }

  // The plan stops renewing. A repeat request tries again while it hasn't (a Stripe error the first time); the purge
  // ends any subscription still live either way, so nothing charges after the account is gone.
  if (created || (row.status === 'scheduled' && !row.renewal_stopped)) {
    try {
      if (await d.renewal.stop(userId)) await d.store.markRenewalStopped(userId);
    } catch (err) {
      logger.warn('account_deletion_renewal_stop_failed', { message: errorMessage(err) });
    }
  }

  if (created) {
    try {
      const account = await d.auth.account(userId).catch(() => null);
      const to = input.email || account?.email;
      if (to) {
        await d.sendNotice({
          to,
          userId,
          firstName: account?.firstName,
          purgeDate: deletionDateLabel(row.purge_after),
          signInUrl: signInUrlFor(!!account?.comic),
          comic: !!account?.comic
        });
      }
    } catch (err) {
      logger.warn('account_deletion_notice_failed', { message: errorMessage(err) });
    }
  }

  // Last: every session ends, this one included (the app signs out locally on the answer).
  if (input.jwt) {
    try {
      await d.auth.signOutEverywhere(input.jwt);
    } catch (err) {
      logger.warn('account_deletion_signout_failed', { message: errorMessage(err) });
    }
  }
  return statusOf(row);
}

/**
 * Keep my account. No request: nothing to do. Refused (DeletionConflict) once the permanent deletion has begun. When
 * the request had stopped the plan's renewal, it is resumed; a plan whose period ran out during the 30 days has ended,
 * and the answer says so (`planEnded`), so the person is told instead of being promised it is back.
 */
export async function cancelDeletion(userId: string, d: DeletionDeps = defaultDeps()): Promise<DeletionStatus> {
  const { cancelled, renewalStopped } = await d.store.cancel(userId);
  if (!cancelled) throw new DeletionConflict('The permanent deletion has already begun.');
  let planEnded = false;
  if (renewalStopped) {
    try {
      planEnded = (await d.renewal.resume(userId)) === 'ended';
    } catch (err) {
      logger.warn('account_deletion_renewal_resume_failed', { message: errorMessage(err) });
    }
  }
  return planEnded ? { available: true, state: 'none', planEnded: true } : { available: true, state: 'none' };
}

// ── Purge ────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Budget {
  objects: number;
  lists: number;
}

/** Remove everything under `folder` (recursively). False when the budget ran out first. */
export async function drainFolder(storage: DeletionStorage, bucket: string, folder: string, budget: Budget): Promise<boolean> {
  for (;;) {
    if (budget.lists <= 0) return false;
    budget.lists -= 1;
    const items = await storage.list(bucket, folder, LIST_PAGE);
    if (!items.length) return true;
    const files = items.filter((i) => i.id !== null && i.name).map((i) => `${folder}/${i.name}`);
    const dirs = items.filter((i) => i.id === null && i.name && !i.name.includes('/')).map((i) => `${folder}/${i.name}`);
    if (files.length) {
      const take = files.slice(0, Math.max(0, budget.objects));
      if (!take.length) return false;
      await storage.remove(bucket, take);
      budget.objects -= take.length;
      if (take.length < files.length) return false;
    }
    for (const dir of dirs) {
      if (!(await drainFolder(storage, bucket, dir, budget))) return false;
    }
    if (!files.length && !dirs.length) return true;
  }
}

/**
 * Every folder that holds the account's files: its publication copies, its lane u/<id>/ in both buckets, the classic
 * lane <id>/ the browser writes in the public bucket (uploads and the avatar), and the images held for a safety review
 * q/<id>/ in the private one (nothing could ever sweep those once the account's image records are gone).
 */
const accountFolders = (row: DeletionRow, d: DeletionDeps, keys: string[]): { bucket: string; folder: string }[] => [
  ...keys.filter((key) => ASSET_KEY_RE.test(key)).map((key) => ({ bucket: d.publicBucket, folder: `pub/${key}` })),
  ...d.buckets.map((bucket) => ({ bucket, folder: `u/${row.user_id}` })),
  { bucket: d.publicBucket, folder: row.user_id },
  { bucket: d.privateBucket, folder: `q/${row.user_id}` }
];

/**
 * The account's publication keys whose pub/ folders may go. A Studio Original's folder is never the account's and is
 * left out; when the editions can't be read, every pub/ folder waits for a later pass (`waiting`, which fails the
 * pass once the other folders are drained).
 */
async function drainablePublicationKeys(row: DeletionRow, d: DeletionDeps): Promise<{ keys: string[]; waiting: boolean }> {
  const keys = (await d.store.publicationKeys(row.user_id)).filter((key) => ASSET_KEY_RE.test(key));
  if (!keys.length) return { keys, waiting: false };
  const editions = await d.editionKeys().catch(() => null);
  if (!editions) {
    logger.warn('account_purge_publications_waiting', { folders: keys.length });
    return { keys: [], waiting: true };
  }
  const own = keys.filter((key) => !editions.has(key));
  if (own.length < keys.length) logger.warn('account_purge_edition_kept', { folders: keys.length - own.length });
  return { keys: own, waiting: false };
}

/**
 * Storage: every folder of the account (accountFolders), within one pass's budget. True when nothing is left, false
 * when the budget ran out. When everything else is drained but the publication folders are held back because the
 * Studio Originals couldn't be read, it throws: the pass fails, records the error and backs off like any failed pass.
 */
async function purgeStorage(row: DeletionRow, d: DeletionDeps): Promise<boolean> {
  const budget: Budget = { objects: PURGE_OBJECTS_PER_PASS, lists: PURGE_LISTS_PER_PASS };
  const publications = await drainablePublicationKeys(row, d);
  for (const { bucket, folder } of accountFolders(row, d, publications.keys)) {
    if (!(await drainFolder(d.storage, bucket, folder, budget))) return false;
  }
  if (publications.waiting) throw new Error('Publication folders wait: the Studio Originals could not be read');
  return true;
}

export type PurgeOutcome = 'purged' | 'paused' | 'failed';

/** One account, from wherever an earlier pass stopped. */
export async function purgeAccount(row: DeletionRow, d: DeletionDeps = defaultDeps()): Promise<PurgeOutcome> {
  if (!UUID_RE.test(row.user_id)) return 'failed';
  const done = row.purge_step ? STEP_ORDER.indexOf(row.purge_step) : -1;
  try {
    if (done < STEP_ORDER.indexOf('billing')) {
      // First, while the account's subscription rows still link it to Stripe: nothing charges once the purge begins.
      // Not best effort: a failure fails the pass, and the account is tried again later.
      const ended = await d.renewal.cancelAll(row.user_id);
      if (ended) logger.info('account_purge_subscriptions_ended', { count: ended });
      await d.store.progress(row.user_id, { purge_step: 'billing' });
    }
    if (done < STEP_ORDER.indexOf('storage')) {
      if (!(await purgeStorage(row, d))) {
        // Budget spent: give the lease back so the next pass carries on.
        await d.store.progress(row.user_id, { lease_until: null, last_error: null });
        return 'paused';
      }
      await d.store.progress(row.user_id, { purge_step: 'storage' });
    }
    if (done < STEP_ORDER.indexOf('connectors')) {
      // Sign in with Apple first. Only a passing failure (Apple, the network or the database) fails the pass, so the
      // next one tries again; nothing to revoke, or a token that can never be revoked from here (the Apple keys or the
      // secure store's key changed), lets the account go in its 30 days (AppleRevocation).
      if ((await d.apple.revoke(row.user_id)) === 'failed') throw new Error('Sign in with Apple could not be revoked yet');
      try {
        await d.connectors.revokeAll(row.user_id);
      } catch (err) {
        // Revoking at the provider is a courtesy; the stored tokens go with the rows either way.
        logger.warn('account_purge_connectors_failed', { message: errorMessage(err) });
      }
      await d.store.progress(row.user_id, { purge_step: 'connectors' });
    }
    if (done < STEP_ORDER.indexOf('rows')) {
      await d.store.purgeRows(row.user_id);
    }
    // The auth user last: its deletion cascades every remaining row, this request's included.
    const gone = await d.auth.deleteUser(row.user_id);
    if (gone === 'gone') await d.store.forget(row.user_id);
    logger.info('account_purged', { attempts: row.attempts });
    return 'purged';
  } catch (err) {
    // A longer lease each time (1 h, 2 h, 4 h … a day): this account waits it out, and the claim takes accounts with
    // fewer attempts first, so one that keeps failing never holds the pass's slots.
    const leaseUntil = new Date(d.now() + purgeRetryDelayMs(row.attempts)).toISOString();
    await d.store.progress(row.user_id, { last_error: errorMessage(err), lease_until: leaseUntil }).catch(() => undefined);
    logger.warn('account_purge_failed', { message: errorMessage(err), attempts: row.attempts });
    if (row.attempts === PURGE_STUCK_ATTEMPTS) logger.error('account_purge_stuck', { attempts: row.attempts, message: errorMessage(err) });
    return 'failed';
  }
}

/** One pass over the due accounts. */
export async function runDuePurges(d: DeletionDeps = defaultDeps()): Promise<PurgeOutcome[]> {
  let rows: DeletionRow[];
  try {
    rows = await d.store.claim(PURGE_BATCH, PURGE_LEASE_SECONDS);
  } catch (err) {
    if (err instanceof DeletionUnavailable) {
      noteAvailability(false, d.now());
      return [];
    }
    throw err;
  }
  const out: PurgeOutcome[] = [];
  for (const row of rows) out.push(await purgeAccount(row, d));
  return out;
}

// ── The trigger: real traffic, never a timer ─────────────────────────────────────────────────────────────────────────

let running: Promise<void> | undefined;
let nextWake = 0;

export const wakeAccountPurge = (d?: DeletionDeps): void => {
  if (running) return;
  if (!d && !getSupabaseCapabilityStatus().storagePersistenceEnabled) return;
  running = runDuePurges(d)
    .then(() => undefined)
    .catch((err) => logger.warn('account_purge_pass_failed', { message: errorMessage(err) }))
    .finally(() => {
      running = undefined;
    });
};

/** The container's idle probe is the edge asking whether it may sleep, not a person: no side effects. */
const isIdleProbe = (req: Request): boolean => req.method === 'HEAD' && req.get('X-Studio-Idle-Probe') === '1';

/** On real requests, at most once an hour, after the request is handed on (it never waits for the pass). */
export const accountPurgeOnRequest: RequestHandler = (req, _res, next) => {
  next();
  if (isIdleProbe(req)) return;
  const now = Date.now();
  if (now < nextWake) return;
  nextWake = now + PURGE_WAKE_MIN_MS;
  wakeAccountPurge();
};

/** On boot (a container waking from sleep): one pass. No interval follows. */
export const startAccountPurge = (): void => wakeAccountPurge();

/** Test hooks. */
export const __resetAccountDeletionForTests = (): void => {
  running = undefined;
  nextWake = 0;
  availableUntil = 0;
  knownAvailable = false;
};
export const __accountPurgeForTests = (): Promise<void> | undefined => running;

// ── The real adapters ────────────────────────────────────────────────────────────────────────────────────────────────

type Db = ReturnType<typeof getSupabaseAdmin>;

const pgCode = (err: unknown): string => String((err as { code?: unknown } | null)?.code ?? '');
const isMissing = (err: unknown): boolean => ['42P01', 'PGRST205', 'PGRST202', '42883'].includes(pgCode(err));
const fail = (err: unknown): never => {
  if (isMissing(err)) throw new DeletionUnavailable();
  throw err instanceof Error ? err : new Error(String((err as { message?: unknown } | null)?.message ?? err));
};

const ROW_COLUMNS = 'user_id,status,requested_at,purge_after,renewal_stopped,purge_step,attempts,classic:hidden->classic';

/** A row as the table read (`classic`) or the claim (the whole `hidden`) answers it. */
const asRow = (raw: Record<string, unknown>): DeletionRow => {
  const classic = raw.classic ?? (raw.hidden as { classic?: unknown } | null | undefined)?.classic;
  return {
    user_id: String(raw.user_id),
    status: raw.status === 'purging' ? 'purging' : 'scheduled',
    requested_at: String(raw.requested_at),
    purge_after: String(raw.purge_after),
    renewal_stopped: raw.renewal_stopped === true,
    purge_step: STEP_ORDER.includes(raw.purge_step as PurgeStep) ? (raw.purge_step as PurgeStep) : null,
    attempts: typeof raw.attempts === 'number' ? raw.attempts : 0,
    kept_private: Array.isArray(classic) ? classic.length : 0
  };
};

/** Public projects counted for the sheet's classic-comic line (more is never needed for one sentence). */
const CLASSIC_COUNT_MAX = 200;

export function supabaseDeletionStore(db: () => Db = getSupabaseAdmin): DeletionStore {
  const read: DeletionStore['read'] = async (userId) => {
    const { data, error } = await db().from('account_deletions').select(ROW_COLUMNS).eq('user_id', userId).maybeSingle();
    if (error) fail(error);
    return data ? asRow(data as Record<string, unknown>) : null;
  };
  /** Listed classic comics (no comic_docs row): a cancel can't list them again. 0 when it can't tell. */
  const classicPublicCount = async (userId: string): Promise<number> => {
    const listed = await db().from('projects').select('id').eq('user_id', userId).eq('is_public', true).limit(CLASSIC_COUNT_MAX);
    if (listed.error || !listed.data?.length) return 0;
    const ids = (listed.data as { id: unknown }[]).map((r) => String(r.id));
    const studio = await db().from('comic_docs').select('project_id').in('project_id', ids);
    if (studio.error) return 0;
    const studioIds = new Set(((studio.data as { project_id: unknown }[] | null) || []).map((r) => String(r.project_id)));
    return ids.filter((id) => !studioIds.has(id)).length;
  };
  return {
    read,
    async request(userId, days) {
      const { data, error } = await db().rpc('account_deletion_request', { p_user: userId, p_days: days });
      if (error) fail(error);
      const first = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
      const row = await read(userId);
      if (!row) throw new Error('The deletion request was not recorded.');
      return { row, created: first?.created === true };
    },
    async cancel(userId) {
      const { data, error } = await db().rpc('account_deletion_cancel', { p_user: userId });
      if (error) fail(error);
      const first = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
      return { cancelled: first?.cancelled === true, renewalStopped: first?.renewal_stopped === true };
    },
    async markRenewalStopped(userId) {
      const { error } = await db().from('account_deletions').update({ renewal_stopped: true, updated_at: new Date().toISOString() }).eq('user_id', userId);
      if (error) fail(error);
    },
    async claim(limit, leaseSeconds) {
      const { data, error } = await db().rpc('account_deletion_claim', { p_limit: limit, p_lease_seconds: leaseSeconds });
      if (error) fail(error);
      return ((data as Record<string, unknown>[] | null) || []).map(asRow);
    },
    async progress(userId, patch) {
      const { error } = await db().from('account_deletions').update({ ...patch, updated_at: new Date().toISOString() }).eq('user_id', userId);
      if (error) fail(error);
    },
    async purgeRows(userId) {
      const { data, error } = await db().rpc('account_deletion_purge_rows', { p_user: userId });
      if (error) fail(error);
      return typeof data === 'number' ? data : 0;
    },
    async forget(userId) {
      const { error } = await db().from('account_deletions').delete().eq('user_id', userId);
      if (error) fail(error);
    },
    async publicationKeys(userId) {
      const { data, error } = await db().from('comic_publications').select('asset_key').eq('user_id', userId).not('asset_key', 'is', null);
      if (error) {
        if (isMissing(error)) return [];
        fail(error);
      }
      return ((data as { asset_key: unknown }[] | null) || []).map((r) => String(r.asset_key));
    },
    async details(userId) {
      const plan = await db().from('user_plan_subscriptions')
        .select('plan_tier,stripe_subscription_id,stripe_status,cancel_at_period_end').eq('user_id', userId).maybeSingle();
      const nurseries = await db().from('monitor_nurseries').select('id', { count: 'exact', head: true }).eq('owner_id', userId);
      const p = plan.error ? null : (plan.data as Record<string, unknown> | null);
      return {
        paidPlan: !!p && renews(p),
        nurseries: nurseries.error ? 0 : nurseries.count ?? 0,
        classicPublic: await classicPublicCount(userId)
      };
    }
  };
}

/** A paid Stripe subscription that will renew. */
const renews = (p: Record<string, unknown>): boolean =>
  typeof p.stripe_subscription_id === 'string' && !!p.stripe_subscription_id &&
  p.plan_tier !== 'free' && p.cancel_at_period_end !== true &&
  ['active', 'trialing', 'past_due'].includes(String(p.stripe_status ?? ''));

export function supabaseDeletionStorage(db: () => Db = getSupabaseAdmin): DeletionStorage {
  return {
    async list(bucket, folder, limit) {
      const { data, error } = await db().storage.from(bucket).list(folder, { limit, offset: 0, sortBy: { column: 'name', order: 'asc' } });
      if (error) throw new Error(`Storage list failed: ${error.message}`);
      return (data || []).map((f) => ({ name: String(f.name), id: f.id ?? null }));
    },
    async remove(bucket, paths) {
      const { error } = await db().storage.from(bucket).remove(paths);
      if (error) throw new Error(`Storage remove failed: ${error.message}`);
    }
  };
}

export function supabaseDeletionAuth(db: () => Db = getSupabaseAdmin): DeletionAuth {
  return {
    async signOutEverywhere(jwt) {
      const { error } = await db().auth.admin.signOut(jwt, 'global');
      if (error) throw new Error(error.message);
    },
    async deleteUser(userId) {
      const { error } = await db().auth.admin.deleteUser(userId);
      if (!error) return 'deleted';
      const status = (error as { status?: number }).status;
      if (status === 404 || /not.?found/i.test(error.message)) return 'gone';
      throw new Error(error.message);
    },
    async account(userId) {
      const { data, error } = await db().auth.admin.getUserById(userId);
      if (error || !data.user) return null;
      const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
      const first = typeof meta.first_name === 'string' ? meta.first_name.slice(0, 100) : undefined;
      return { email: data.user.email || undefined, firstName: first, comic: meta.signup_source === 'comic_studio' };
    }
  };
}

/**
 * The purge's connector step: disconnect each of the account's connections (stored credentials deleted, the provider's
 * grant revoked). A Google grant can back several connectors; disconnectAccountConnector revokes it only with the
 * last connection on it, so the list it compares against shrinks as each one goes (as routes/connectorsDrive.ts does).
 */
export async function revokeAccountConnectors(
  userId: string,
  io: { list: typeof listConnections; disconnect: typeof disconnectAccountConnector } = { list: listConnections, disconnect: disconnectAccountConnector }
): Promise<number> {
  let remaining = await io.list(userId);
  let revoked = 0;
  for (const conn of [...remaining]) {
    try {
      if (await io.disconnect(conn, remaining)) revoked += 1;
    } catch (err) {
      logger.warn('account_purge_connector_failed', { message: errorMessage(err) });
    }
    remaining = remaining.filter((other) => other.id !== conn.id);
  }
  return revoked;
}

let defaults: DeletionDeps | null = null;

/** The production wiring, built once on first use. */
export function defaultDeps(): DeletionDeps {
  if (defaults) return defaults;
  const buckets = [...new Set([STORAGE_BUCKET, COMIC_PRIVATE_BUCKET].filter(Boolean))];
  defaults = {
    store: supabaseDeletionStore(),
    storage: supabaseDeletionStorage(),
    buckets,
    publicBucket: STORAGE_BUCKET,
    privateBucket: COMIC_PRIVATE_BUCKET,
    auth: supabaseDeletionAuth(),
    async sendNotice({ to, userId, firstName, purgeDate, signInUrl, comic }) {
      const res = await sendEmail({
        to,
        template: 'account-deletion',
        params: { firstName, purgeDate, signInUrl },
        userId,
        track: false,
        ...(comic ? { brand: 'comic-studio' as const } : {})
      });
      if (!res.ok && !res.skipped) throw new Error(res.error || 'send failed');
    },
    stopWork: stopStudioWorkFor,
    renewal: {
      async stop(userId) {
        if (!isStripeConfigured()) return false;
        const { data } = await getSupabaseAdmin().from('user_plan_subscriptions')
          .select('plan_tier,stripe_subscription_id,stripe_status,cancel_at_period_end').eq('user_id', userId).maybeSingle();
        if (!data || !renews(data as Record<string, unknown>)) return false;
        await cancelSubscriptionAtPeriodEnd(userId);
        return true;
      },
      async resume(userId) {
        return isStripeConfigured() ? resumeSubscriptionIfLive(userId) : 'resumed';
      },
      async cancelAll(userId) {
        return isStripeConfigured() ? cancelSubscriptionsForDeletedAccount(userId) : 0;
      }
    },
    connectors: { revokeAll: (userId) => revokeAccountConnectors(userId) },
    apple: { revoke: revokeAppleSignIn },
    editionKeys: () => protectedEditionKeys(),
    now: () => Date.now()
  };
  return defaults;
}
