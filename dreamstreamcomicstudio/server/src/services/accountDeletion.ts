// Delete my account, with a 30-day grace (owner decision 29; docs/features/account-deletion.md).
//
// Request: one SQL transaction records it and hides the account's public surface (server/sql/account_deletion.sql),
// then, best effort: running studio work stops (like Stop), the plan stops renewing, one plain email says when it
// becomes permanent and how to cancel, and every session is revoked (requireAuth asks the auth server per request, so
// revoked sessions stop at once). Cancel (Keep my account) restores exactly what the request hid.
//
// Purge: no timer (CLAUDE.md "Keep it sleepable"). accountPurgeOnRequest runs a pass on real traffic at most once an
// hour, after the response is handed on, and once at boot. A pass claims at most PURGE_BATCH due accounts and works
// each in order: storage (bounded per pass), connectors (upstream tokens revoked), rows, then the auth user, which
// cascades the request row away. Every step is idempotent; a crash or a budget stop resumes on a later pass.
//
// Sign-in, session and sign-up code is untouched: this only calls the auth admin API (global sign-out, delete user).

import type { Request, RequestHandler } from 'express';
import { DELETION_GRACE_DAYS, deletionDateLabel, type DeletionDetails, type DeletionState, type DeletionStatus } from '../../../shared/accountDeletion.js';
import { COMICS_ORIGIN } from '../../../services/productHost.js';
import { APP_PUBLIC_URL, COMIC_PRIVATE_BUCKET, STORAGE_BUCKET } from '../config.js';
import { logger } from '../lib/logger.js';
import { stopStudioWorkFor } from '../comic/session.js';
import { disconnectAccountConnector } from '../connectors/disconnect.js';
import { listConnections } from '../connectors/store.js';
import { sendEmail } from './mailer.js';
import { cancelSubscriptionAtPeriodEnd, isStripeConfigured, reactivateSubscription } from './stripe.js';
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
}

export type PurgeStep = 'storage' | 'connectors' | 'rows' | 'auth';
const STEP_ORDER: PurgeStep[] = ['storage', 'connectors', 'rows', 'auth'];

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
  progress(userId: string, patch: { purge_step?: PurgeStep; lease_until?: null; last_error?: string | null }): Promise<void>;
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
  /** The bucket holding publication copies pub/<key>/. */
  publicBucket: string;
  auth: DeletionAuth;
  sendNotice(input: { to: string; userId: string; firstName?: string; purgeDate: string; signInUrl: string; comic: boolean }): Promise<void>;
  stopWork(userId: string): number;
  renewal: { stop(userId: string): Promise<boolean>; resume(userId: string): Promise<void> };
  connectors: { revokeAll(userId: string): Promise<number> };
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

const statusOf = (row: DeletionRow | null): DeletionStatus =>
  row
    ? { available: true, state: row.status, requestedAt: row.requested_at, purgeAfter: row.purge_after }
    : { available: true, state: 'none' };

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
  if (opts.details) status.details = await d.store.details(userId).catch(() => ({ paidPlan: false, nurseries: 0 }));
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

  if (created) {
    try {
      if (await d.renewal.stop(userId)) await d.store.markRenewalStopped(userId);
    } catch (err) {
      logger.warn('account_deletion_renewal_stop_failed', { message: errorMessage(err) });
    }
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

/** Keep my account. No request: nothing to do. Refused (DeletionConflict) once the permanent deletion has begun. */
export async function cancelDeletion(userId: string, d: DeletionDeps = defaultDeps()): Promise<DeletionStatus> {
  const { cancelled, renewalStopped } = await d.store.cancel(userId);
  if (!cancelled) throw new DeletionConflict('The permanent deletion has already begun.');
  if (renewalStopped) {
    try {
      await d.renewal.resume(userId);
    } catch (err) {
      logger.warn('account_deletion_renewal_resume_failed', { message: errorMessage(err) });
    }
  }
  return { available: true, state: 'none' };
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

/** Storage first: the account's lanes in both buckets and its publication copies. True when nothing is left. */
async function purgeStorage(row: DeletionRow, d: DeletionDeps): Promise<boolean> {
  const budget: Budget = { objects: PURGE_OBJECTS_PER_PASS, lists: PURGE_LISTS_PER_PASS };
  for (const key of await d.store.publicationKeys(row.user_id)) {
    if (!ASSET_KEY_RE.test(key)) continue;
    if (!(await drainFolder(d.storage, d.publicBucket, `pub/${key}`, budget))) return false;
  }
  for (const bucket of d.buckets) {
    if (!(await drainFolder(d.storage, bucket, `u/${row.user_id}`, budget))) return false;
  }
  return true;
}

export type PurgeOutcome = 'purged' | 'paused' | 'failed';

/** One account, from wherever an earlier pass stopped. */
export async function purgeAccount(row: DeletionRow, d: DeletionDeps = defaultDeps()): Promise<PurgeOutcome> {
  if (!UUID_RE.test(row.user_id)) return 'failed';
  const done = row.purge_step ? STEP_ORDER.indexOf(row.purge_step) : -1;
  try {
    if (done < STEP_ORDER.indexOf('storage')) {
      if (!(await purgeStorage(row, d))) {
        // Budget spent: give the lease back so the next pass carries on.
        await d.store.progress(row.user_id, { lease_until: null, last_error: null });
        return 'paused';
      }
      await d.store.progress(row.user_id, { purge_step: 'storage' });
    }
    if (done < STEP_ORDER.indexOf('connectors')) {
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
    // The lease stays: this account is tried again once it runs out, not on every pass.
    await d.store.progress(row.user_id, { last_error: errorMessage(err) }).catch(() => undefined);
    logger.warn('account_purge_failed', { message: errorMessage(err) });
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

const ROW_COLUMNS = 'user_id,status,requested_at,purge_after,renewal_stopped,purge_step,attempts';

const asRow = (raw: Record<string, unknown>): DeletionRow => ({
  user_id: String(raw.user_id),
  status: raw.status === 'purging' ? 'purging' : 'scheduled',
  requested_at: String(raw.requested_at),
  purge_after: String(raw.purge_after),
  renewal_stopped: raw.renewal_stopped === true,
  purge_step: STEP_ORDER.includes(raw.purge_step as PurgeStep) ? (raw.purge_step as PurgeStep) : null,
  attempts: typeof raw.attempts === 'number' ? raw.attempts : 0
});

export function supabaseDeletionStore(db: () => Db = getSupabaseAdmin): DeletionStore {
  const read: DeletionStore['read'] = async (userId) => {
    const { data, error } = await db().from('account_deletions').select(ROW_COLUMNS).eq('user_id', userId).maybeSingle();
    if (error) fail(error);
    return data ? asRow(data as Record<string, unknown>) : null;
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
        nurseries: nurseries.error ? 0 : nurseries.count ?? 0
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
        if (isStripeConfigured()) await reactivateSubscription(userId);
      }
    },
    connectors: {
      async revokeAll(userId) {
        const all = await listConnections(userId);
        let revoked = 0;
        for (const conn of all) {
          try {
            if (await disconnectAccountConnector(conn, all)) revoked += 1;
          } catch (err) {
            logger.warn('account_purge_connector_failed', { message: errorMessage(err) });
          }
        }
        return revoked;
      }
    },
    now: () => Date.now()
  };
  return defaults;
}
