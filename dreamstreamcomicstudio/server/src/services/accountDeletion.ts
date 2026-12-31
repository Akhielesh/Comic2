// Delete my account, with a 30-day grace (owner decision 29; docs/features/account-deletion.md).
//
// Request: one SQL transaction records it and hides the account's public surface (server/sql/account_deletion.sql),
// then, best effort: running studio work stops (like Stop), the plan stops renewing, one plain email says when it
// becomes permanent and how to cancel, and every session is revoked (requireAuth asks the auth server per request, so
// revoked sessions stop at once). The email and the plan are owed until they are done (`notice_due`, `renewal_due`): the
// hourly pass tries again. Cancel (Keep my account) restores exactly what the request hid.
//
// Purge: no timer (CLAUDE.md "Keep it sleepable"). accountPurgeOnRequest runs a pass on real traffic at most once an
// hour, after the response is handed on, and once at boot. A pass claims at most PURGE_BATCH due accounts and works
// each in order: billing (every subscription that could still charge ends at once), storage (bounded per pass),
// connectors (Sign in with Apple's authorization and every connector's upstream token revoked), rows, then the auth
// user, which cascades the request row away. Every step is idempotent and every pass does them all: until the auth user
// is gone something new can point at the account (a follow, a chat another tab saves), and one such row left behind
// would refuse the last step for good. A failure waits out a longer lease each time.
//
// Sign-in, session and sign-up code is untouched: this only calls the auth admin API (global sign-out, delete user).

import type { Request, RequestHandler } from 'express';
import { DELETION_GRACE_DAYS, deletionDateLabel, type DeletionDetails, type DeletionState, type DeletionStatus } from '../../../shared/accountDeletion.js';
import { COMICS_ORIGIN } from '../../../services/productHost.js';
import { APP_PUBLIC_URL, COMIC_PRIVATE_BUCKET, STORAGE_BUCKET } from '../config.js';
import { againAfterDeadlock } from '../lib/deadlock.js';
import { logger } from '../lib/logger.js';
import { LIBRARY_BUCKET } from '../library/limits.js';
import { stopStudioWorkFor } from '../comic/session.js';
import { protectedEditionKeys, type EditionKeys } from '../comic/originals/protectedKeys.js';
import { disconnectAccountConnector } from '../connectors/disconnect.js';
import { listConnections } from '../connectors/store.js';
import { revokeAppleSignIn, type AppleRevocation } from './appleLoginAccounts.js';
import { sendEmail } from './mailer.js';
import { cancelSubscriptionAtPeriodEnd, cancelSubscriptionsForDeletedAccount, isMissingStripeResource, isStripeConfigured, resumeSubscriptionIfLive } from './stripe.js';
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
  /** The email that names the day has not been sent yet. */
  notice_due: boolean;
  /** Stopping the plan's renewal has not succeeded yet (or found nothing to stop). */
  renewal_due: boolean;
  /** Listed classic comics the request made private; a cancel leaves them so (they are never made public again). */
  kept_private: number;
}

export type PurgeStep = 'billing' | 'storage' | 'connectors' | 'rows' | 'auth';
const STEPS: PurgeStep[] = ['billing', 'storage', 'connectors', 'rows', 'auth'];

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
  /**
   * Write down what a request no longer owes, and whether its plan's renewal was stopped for it. Only on this very
   * request while it is still scheduled: false when it was kept meanwhile (or asked again), or its purge has begun.
   */
  settle(request: Pick<DeletionRow, 'user_id' | 'requested_at'>, done: { notice?: true; renewal?: true; renewalStopped?: boolean }): Promise<boolean>;
  /**
   * Scheduled requests from before `askedBefore` that still owe their email or their plan's stop, the one tried longest
   * ago first (every `settle` counts as a try), so one that keeps failing never stands in the way of the others.
   */
  owing(limit: number, askedBefore: string): Promise<DeletionRow[]>;
  claim(limit: number, leaseSeconds: number): Promise<DeletionRow[]>;
  progress(userId: string, patch: { purge_step?: PurgeStep; lease_until?: string | null; last_error?: string | null; attempts?: number }): Promise<void>;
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
  /** Throws when it was not sent and could be later. */
  sendNotice(input: { to: string; userId: string; firstName?: string; purgeDate: string; signInUrl: string; comic: boolean; keptPrivate: number }): Promise<void>;
  stopWork(userId: string): number;
  renewal: {
    /** A paid plan would renew. False also for one the person had stopped: Keep my account must not turn that back on. */
    renews(userId: string): Promise<boolean>;
    /** Stop the renewing plan at its period end (the request). False when Stripe knows no such subscription. */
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
/** Storage list calls one pass makes for one account, besides one for each of its folders. */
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
/** Requests one pass finishes what they still owe for. */
export const OWING_BATCH = 5;
/** The email is tried again for this long after the request; the plan's stop until the account goes. */
export const NOTICE_RETRY_MS = 3 * 24 * 60 * 60_000;
/** A request this young is still being finished by the call that made it. */
const FINISHING_MS = 10 * 60_000;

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
  // A read that fails is an error, never "nothing to tell": the sheet waits for these lines before Delete is offered,
  // because one of them (classic comics) can't be undone by keeping the account.
  if (opts.details) status.details = await d.store.details(userId);
  return status;
}

const signInUrlFor = (comic: boolean): string => (comic ? `${COMICS_ORIGIN}/` : `${APP_PUBLIC_URL}/`);

/**
 * The request's plan stops renewing. "Stopped for this request" is written down before Stripe is asked, so Keep my
 * account turns the renewal back on also when Stripe's answer or this process was lost in between. False when the
 * account was kept meanwhile: a stop that still went through is taken back here, because the Keep came too early to.
 */
async function stopRenewal(row: DeletionRow, d: DeletionDeps): Promise<boolean> {
  const renews = await d.renewal.renews(row.user_id);
  if (renews && !(await d.store.settle(row, { renewalStopped: true }))) return false;
  const stopped = renews && (await d.renewal.stop(row.user_id));
  if (await d.store.settle(row, { renewal: true, ...(renews && !stopped ? { renewalStopped: false } : {}) })) return true;
  if (stopped) {
    const now = await d.store.read(row.user_id);
    // Asked again meanwhile: the stop is that request's now. Kept: nobody else would turn the renewal back on.
    if (now?.status === 'scheduled') await d.store.settle(now, { renewal: true, renewalStopped: true });
    else if (!now) await d.renewal.resume(row.user_id);
  }
  return false;
}

/**
 * What a request still owes the person: the plan stops renewing, and one email names the day. Each is settled once it is
 * done, so it happens once; a failure is logged and stays owed.
 */
async function finishRequest(row: DeletionRow, email: string | undefined, d: DeletionDeps): Promise<void> {
  if (row.status !== 'scheduled') return;
  if (row.renewal_due) {
    try {
      if (!(await stopRenewal(row, d))) return;
    } catch (err) {
      logger.warn('account_deletion_renewal_stop_failed', { message: errorMessage(err) });
    }
  }
  if (row.notice_due) {
    try {
      const account = await d.auth.account(row.user_id).catch((err) => {
        if (email) return null;
        throw err;
      });
      const to = email || account?.email;
      if (to && d.now() - Date.parse(row.requested_at) < NOTICE_RETRY_MS) {
        // Still so? Somebody who has just kept the account must not read that it will be deleted.
        const now = await d.store.read(row.user_id);
        if (now?.status !== 'scheduled' || now.requested_at !== row.requested_at || !now.notice_due) return;
        await d.sendNotice({
          to,
          userId: row.user_id,
          firstName: account?.firstName,
          purgeDate: deletionDateLabel(row.purge_after),
          signInUrl: signInUrlFor(!!account?.comic),
          comic: !!account?.comic,
          keptPrivate: row.kept_private
        });
      }
      await d.store.settle(row, { notice: true });
    } catch (err) {
      logger.warn('account_deletion_notice_failed', { message: errorMessage(err) });
    }
  }
}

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

  // A second request right after the first leaves the rest to that one, or both would send the email. Was that one cut
  // off, the hourly pass finishes it.
  if (created || d.now() - Date.parse(row.requested_at) >= FINISHING_MS) await finishRequest(row, input.email, d);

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
 * and the answer says so (`planEnded`), so the person is told instead of being promised it is back. When it can't be
 * resumed now, the answer says that too (`planEnding`): nothing would try again, and the plan would end by itself.
 */
export async function cancelDeletion(userId: string, d: DeletionDeps = defaultDeps()): Promise<DeletionStatus> {
  const { cancelled, renewalStopped } = await d.store.cancel(userId);
  if (!cancelled) throw new DeletionConflict('The permanent deletion has already begun.');
  const status: DeletionStatus = { available: true, state: 'none' };
  if (renewalStopped) {
    try {
      if ((await d.renewal.resume(userId)) === 'ended') status.planEnded = true;
    } catch (err) {
      status.planEnding = true;
      logger.warn('account_deletion_renewal_resume_failed', { message: errorMessage(err) });
    }
  }
  return status;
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
 * Every folder that holds the account's files: its publication copies, its lane u/<id>/ in every bucket, the classic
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
  const publications = await drainablePublicationKeys(row, d);
  const folders = accountFolders(row, d, publications.keys);
  // Every pass looks into every folder again, the ones already empty too, so those looks are not taken from the budget:
  // an account with very many published comics would never get past them.
  const budget: Budget = { objects: PURGE_OBJECTS_PER_PASS, lists: PURGE_LISTS_PER_PASS + folders.length };
  for (const { bucket, folder } of folders) {
    if (!(await drainFolder(d.storage, bucket, folder, budget))) return false;
  }
  if (publications.waiting) throw new Error('Publication folders wait: the Studio Originals could not be read');
  return true;
}

export type PurgeOutcome = 'purged' | 'paused' | 'failed';

/**
 * One account, every step in order. `purge_step` only says how far a pass came: a later pass does all of them again, so
 * nothing that arrived between two passes stays behind or refuses the last step.
 */
export async function purgeAccount(row: DeletionRow, d: DeletionDeps = defaultDeps()): Promise<PurgeOutcome> {
  if (!UUID_RE.test(row.user_id)) return 'failed';
  try {
    // First, while the account's subscription rows still link it to Stripe: nothing charges once the purge begins.
    // Not best effort: a failure fails the pass, and the account is tried again later.
    const ended = await d.renewal.cancelAll(row.user_id);
    if (ended) logger.info('account_purge_subscriptions_ended', { count: ended });
    await d.store.progress(row.user_id, { purge_step: 'billing' });
    if (!(await purgeStorage(row, d))) {
      // Budget spent: give the lease back so the next pass carries on. It is no failed try, so it doesn't count as one.
      await d.store.progress(row.user_id, { lease_until: null, last_error: null, attempts: Math.max(0, row.attempts - 1) });
      return 'paused';
    }
    await d.store.progress(row.user_id, { purge_step: 'storage' });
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
    await d.store.purgeRows(row.user_id);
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

/** One pass over the due accounts, then over the requests that still owe an email or a plan's stop. */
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
  const askedBefore = new Date(d.now() - FINISHING_MS).toISOString();
  for (const row of await d.store.owing(OWING_BATCH, askedBefore)) {
    // Noted before the try, so that a request which fails every time goes to the back of the line.
    if (await d.store.settle(row, {})) await finishRequest(row, undefined, d);
  }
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

const ROW_COLUMNS = 'user_id,status,requested_at,purge_after,renewal_stopped,purge_step,attempts,notice_due,renewal_due,classic:hidden->classic';

/** A row as the table read (`classic`) or the request and the claim (the whole `hidden`) answer it. */
const asRow = (raw: Record<string, unknown>): DeletionRow => {
  const classic = raw.classic ?? (raw.hidden as { classic?: unknown } | null | undefined)?.classic;
  return {
    user_id: String(raw.user_id),
    status: raw.status === 'purging' ? 'purging' : 'scheduled',
    requested_at: String(raw.requested_at),
    purge_after: String(raw.purge_after),
    renewal_stopped: raw.renewal_stopped === true,
    purge_step: STEPS.includes(raw.purge_step as PurgeStep) ? (raw.purge_step as PurgeStep) : null,
    attempts: typeof raw.attempts === 'number' ? raw.attempts : 0,
    notice_due: raw.notice_due === true,
    renewal_due: raw.renewal_due === true,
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
  /** Listed classic comics (no comic_docs row): a cancel can't list them again. Throws when it can't tell. */
  const classicPublicCount = async (userId: string): Promise<number> => {
    const listed = await db().from('projects').select('id').eq('user_id', userId).eq('is_public', true).limit(CLASSIC_COUNT_MAX);
    if (listed.error) throw new Error(`Listed comics could not be read: ${listed.error.message}`);
    if (!listed.data?.length) return 0;
    const ids = (listed.data as { id: unknown }[]).map((r) => String(r.id));
    const studio = await db().from('comic_docs').select('project_id').in('project_id', ids);
    if (studio.error) throw new Error(`Comic Studio comics could not be read: ${studio.error.message}`);
    const studioIds = new Set(((studio.data as { project_id: unknown }[] | null) || []).map((r) => String(r.project_id)));
    return ids.filter((id) => !studioIds.has(id)).length;
  };
  return {
    read,
    async request(userId, days) {
      const { data, error } = await againAfterDeadlock(() => db().rpc('account_deletion_request', { p_user: userId, p_days: days }));
      if (error) fail(error);
      // The answer carries the row: a second read that failed would tell the person that nothing happened.
      const first = (Array.isArray(data) ? data[0] : data) as { deletion?: Record<string, unknown>; created?: unknown } | undefined;
      if (!first?.deletion) throw new Error('The deletion request was not recorded.');
      return { row: asRow(first.deletion), created: first.created === true };
    },
    async cancel(userId) {
      const { data, error } = await againAfterDeadlock(() => db().rpc('account_deletion_cancel', { p_user: userId }));
      if (error) fail(error);
      const first = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
      return { cancelled: first?.cancelled === true, renewalStopped: first?.renewal_stopped === true };
    },
    async settle(request, done) {
      const patch = {
        ...(done.notice ? { notice_due: false } : {}),
        ...(done.renewal ? { renewal_due: false } : {}),
        ...(done.renewalStopped === undefined ? {} : { renewal_stopped: done.renewalStopped }),
        updated_at: new Date().toISOString()
      };
      const { data, error } = await db().from('account_deletions').update(patch)
        .eq('user_id', request.user_id).eq('requested_at', request.requested_at).eq('status', 'scheduled').select('user_id');
      if (error) fail(error);
      return Array.isArray(data) && data.length > 0;
    },
    async owing(limit, askedBefore) {
      const { data, error } = await db().from('account_deletions').select(ROW_COLUMNS)
        .eq('status', 'scheduled').lt('requested_at', askedBefore).or('notice_due.is.true,renewal_due.is.true')
        .order('updated_at', { ascending: true }).limit(limit);
      if (error) fail(error);
      return ((data as Record<string, unknown>[] | null) || []).map(asRow);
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
      if (plan.error) throw new Error(`The plan could not be read: ${plan.error.message}`);
      const nurseries = await db().from('monitor_nurseries').select('id', { count: 'exact', head: true }).eq('owner_id', userId);
      if (nurseries.error && !isMissing(nurseries.error)) throw new Error(`Nurseries could not be read: ${nurseries.error.message}`);
      const p = plan.data as Record<string, unknown> | null;
      return {
        paidPlan: !!p && renews(p),
        nurseries: nurseries.count ?? 0,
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
      // A bucket whose SQL was never applied holds nothing of anybody's.
      if (error && /bucket not found/i.test(error.message)) return [];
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
      if (error && (error as { status?: number }).status !== 404) throw new Error(error.message);
      if (!data.user) return null;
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
  // The library's books and documents have a bucket of their own (server/sql/chat_library_files.sql).
  const buckets = [...new Set([STORAGE_BUCKET, COMIC_PRIVATE_BUCKET, LIBRARY_BUCKET].filter(Boolean))];
  defaults = {
    store: supabaseDeletionStore(),
    storage: supabaseDeletionStorage(),
    buckets,
    publicBucket: STORAGE_BUCKET,
    privateBucket: COMIC_PRIVATE_BUCKET,
    auth: supabaseDeletionAuth(),
    async sendNotice({ to, userId, firstName, purgeDate, signInUrl, comic, keptPrivate }) {
      const res = await sendEmail({
        to,
        template: 'account-deletion',
        params: { firstName, purgeDate, signInUrl, ...(keptPrivate ? { keptPrivate: String(keptPrivate) } : {}) },
        userId,
        track: false,
        ...(comic ? { brand: 'comic-studio' as const } : {})
      });
      // Held back for now (too many at once) is worth another try; a server without mail, or an address that must not
      // be written to, is not.
      if (!res.ok && (!res.skipped || res.skipped === 'rate_limited')) throw new Error(res.error || res.skipped || 'send failed');
    },
    stopWork: stopStudioWorkFor,
    renewal: {
      async renews(userId) {
        if (!isStripeConfigured()) return false;
        const { data, error } = await getSupabaseAdmin().from('user_plan_subscriptions')
          .select('plan_tier,stripe_subscription_id,stripe_status,cancel_at_period_end').eq('user_id', userId).maybeSingle();
        if (error) throw new Error(`The plan could not be read: ${error.message}`);
        return !!data && renews(data as Record<string, unknown>);
      },
      async stop(userId) {
        try {
          await cancelSubscriptionAtPeriodEnd(userId);
          return true;
        } catch (err) {
          // Made with other keys, or deleted at Stripe: nothing there could renew, now or on a later try.
          if (isMissingStripeResource(err)) return false;
          throw err;
        }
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
