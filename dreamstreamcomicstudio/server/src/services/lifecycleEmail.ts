import { COMICS_ORIGIN } from '../../../services/productHost.js';
// Durable interest and onboarding email. The trigger writes the job in the same transaction as the
// registration/verification. No provider call is on the browser's response deadline.
import { APP_PUBLIC_URL, EMAIL_PUBLIC_BASE_URL, NEWSLETTER_CONFIRM_TTL_HOURS } from '../config.js';
import type { Request, RequestHandler } from 'express';
import { getSupabaseAdmin, getSupabaseCapabilityStatus } from './supabase.js';
import { mailerConfigured, sendAccessRequested, sendNewsletterConfirm, sendNewsletterWelcome, sendWelcome, type SendResult } from './mailer.js';
import { isSuppressed } from './emailStore.js';

interface Job {
  id: string;
  template: 'welcome' | 'access-requested' | 'newsletter-confirm' | 'newsletter-welcome';
  signup_id: string | null;
  account_id: string | null;
  created_at: string;
  lease_id: string;
  attempts: number;
}
type Db = ReturnType<typeof getSupabaseAdmin>;
const DAY = 86_400_000;
const MAX_ATTEMPTS = 8;
const BATCH = 10;

const deliver = async (db: Db, job: Job): Promise<SendResult | null> => {
  if (Date.parse(job.created_at) < Date.now() - DAY || job.attempts > MAX_ATTEMPTS) return null;
  if (job.attempts > 1) {
    // A process can die after transport accepted the message but before the queue acknowledged it.
    const logged = await db.from('email_log').select('id').eq('request_id', job.id)
      .eq('template', job.template).eq('status', 'sent').limit(1).maybeSingle();
    if (logged.error) throw logged.error;
    if (logged.data) return { ok: true };
  }
  const meta = { requestId: job.id };
  if (job.template === 'welcome') {
    const setting = await db.from('email_lifecycle_settings').select('account_welcome_enabled').eq('id', true).single();
    if (setting.error) throw setting.error;
    if (!setting.data?.account_welcome_enabled || !job.account_id) return null;
    const account = await db.auth.admin.getUserById(job.account_id);
    if (account.error) throw account.error;
    const user = account.data.user;
    if (!user?.email_confirmed_at || !user.email) return null;
    const comic = user.user_metadata?.signup_source === 'comic_studio';
    const firstName = typeof user.user_metadata?.first_name === 'string' ? user.user_metadata.first_name.slice(0, 100) : undefined;
    return sendWelcome(user.email, firstName, comic ? COMICS_ORIGIN : APP_PUBLIC_URL, { ...meta, userId: user.id, ...(comic ? { brand: 'comic-studio' as const } : {}) });
  }

  if (process.env.INTEREST_EMAILS !== 'on' || !job.signup_id) return null;
  const { data: signup, error } = await db.from('waitlist_signups')
    .select('kind,email,confirmed,confirm_token,confirm_sent_at,unsubscribed_at,metadata').eq('id', job.signup_id).maybeSingle();
  if (error) throw error;
  if (!signup || signup.unsubscribed_at) return null;
  const receiptMeta = signup.metadata?.emailBrand === 'comic-studio' ? { ...meta, brand: 'comic-studio' as const } : meta;
  const name = signup.metadata?.answers?.firstName;
  const firstName = typeof name === 'string' ? name : undefined;
  if (job.template === 'access-requested') {
    return signup.kind === 'access' ? sendAccessRequested(signup.email, firstName, receiptMeta) : null;
  }
  if (signup.kind !== 'updates') return null;
  if (job.template === 'newsletter-welcome') return signup.confirmed ? sendNewsletterWelcome(signup.email, firstName, receiptMeta) : null;
  if (signup.confirmed || !signup.confirm_token || !signup.confirm_sent_at || await isSuppressed(signup.email)) return null;
  if (NEWSLETTER_CONFIRM_TTL_HOURS > 0 &&
    Date.parse(signup.confirm_sent_at) < Date.now() - NEWSLETTER_CONFIRM_TTL_HOURS * 3_600_000) return null;
  const link = new URL('/api/newsletter/confirm', EMAIL_PUBLIC_BASE_URL || APP_PUBLIC_URL);
  link.searchParams.set('e', signup.email);
  link.searchParams.set('t', signup.confirm_token);
  return sendNewsletterConfirm(signup.email, link.toString(), firstName, receiptMeta);
};

export const processLifecycleEmail = async (db: Db, job: Job): Promise<void> => {
  let result: SendResult | null;
  try {
    result = await deliver(db, job);
  } catch {
    result = { ok: false, error: 'delivery temporarily unavailable' };
  }
  const state = result === null || result.skipped === 'suppressed' ? 'skipped' : result.ok ? 'sent' :
    job.attempts >= MAX_ATTEMPTS ? 'failed' : 'queued';
  const retryMs = Math.min(3_600_000, 60_000 * 2 ** Math.min(job.attempts - 1, 6));
  const { error } = await db.from('email_lifecycle_jobs').update({
    state, lease_id: null, lease_until: null,
    ...(state === 'queued' ? { available_at: new Date(Date.now() + retryMs).toISOString() } : {})
  }).eq('id', job.id).eq('lease_id', job.lease_id);
  if (error) throw error;
};

/** A real request wakes the queue at most this often: one claim RPC, only while people are using the app. */
export const REQUEST_WAKE_MIN_MS = 60_000;
/**
 * After a pass fails (queue SQL missing, service role revoked, a database blip), requests leave the queue alone this
 * long. Shorter than the database wake's five-minute cadence (email_lifecycle_wake.sql), so each wake GET after a
 * failure still runs a real pass: the tick holds only after three wakes that truly tried and changed nothing.
 */
export const REQUEST_WAKE_FAILURE_PAUSE_MS = 4 * 60_000;

let running: Promise<void> | undefined;
let nextRequestWake = 0;

const claim = async (db: Db): Promise<Job | undefined> => {
  const { data, error } = await db.rpc('claim_lifecycle_email');
  if (error) throw error;
  return Array.isArray(data) ? data[0] as Job | undefined : undefined;
};

// A dormant mailer (EMAIL_WORKER_URL or EMAIL_HMAC_SECRET missing) can send nothing, and it may be a process that
// should not touch this queue at all: a dev server on the shared project, or a deploy briefly missing a secret while
// the real runner is fine. So it never claims (a claim burns an attempt and leases the job away from that runner) and
// leaves every job inside its one-day lifetime queued. It only closes, with a direct update, jobs that deliver()
// would drop anyway: queued, or abandoned under an expired lease, and older than a day. A fresh job a dormant API
// cannot send stops waking the container through the wake tick, which holds after three wakes that changed nothing.
const closeExpiredWhileDormant = async (db: Db): Promise<void> => {
  const expired = new Date(Date.now() - DAY).toISOString();
  const now = new Date().toISOString();
  const skip = { state: 'skipped', lease_id: null, lease_until: null };
  const queued = await db.from('email_lifecycle_jobs').update(skip)
    .eq('state', 'queued').lt('created_at', expired).select('id');
  if (queued.error) throw queued.error;
  const abandoned = await db.from('email_lifecycle_jobs').update(skip)
    .eq('state', 'sending').lt('lease_until', now).lt('created_at', expired).select('id');
  if (abandoned.error) throw abandoned.error;
  const closed = (queued.data?.length ?? 0) + (abandoned.data?.length ?? 0);
  if (closed) console.warn(`[email] mailer DORMANT: closed ${closed} expired lifecycle message(s) as skipped (see docs/email/SETUP.md)`);
};

/**
 * One pass over the due lifecycle jobs: up to ten deliveries, or, with a dormant mailer, closing only the jobs past
 * their one-day lifetime. A pass already running absorbs the call. Nothing calls this on a timer (CLAUDE.md "Keep it sleepable"): boot, the
 * newsletter routes, and real requests through lifecycleEmailOnRequest do.
 */
export const wakeLifecycleEmail = (): void => {
  if (running || !getSupabaseCapabilityStatus().storagePersistenceEnabled) return;
  const dormant = !mailerConfigured();
  running = (async () => {
    const db = getSupabaseAdmin();
    if (dormant) return closeExpiredWhileDormant(db);
    for (let count = 0; count < BATCH; count++) {
      const job = await claim(db);
      if (!job) return;
      await processLifecycleEmail(db, job);
    }
  })().catch(() => {
    nextRequestWake = Math.max(nextRequestWake, Date.now() + REQUEST_WAKE_FAILURE_PAUSE_MS);
    console.warn('[email] lifecycle queue unavailable; check service role and email_lifecycle.sql');
  }).finally(() => { running = undefined; });
};

/** The container's idle probe is the edge asking whether it may sleep, not a person: it stays free of side effects. */
const isIdleProbe = (req: Request): boolean => req.method === 'HEAD' && req.get('X-Studio-Idle-Probe') === '1';

/**
 * Drains the queue on real traffic instead of a timer: signup, the verification landing, newsletter pages and the
 * database's optional wake GET all arrive as requests. At most one pass per REQUEST_WAKE_MIN_MS; it never delays the
 * request (the pass runs after next()).
 */
export const lifecycleEmailOnRequest: RequestHandler = (req, _res, next) => {
  next();
  if (isIdleProbe(req)) return;
  const now = Date.now();
  if (now < nextRequestWake) return;
  nextRequestWake = now + REQUEST_WAKE_MIN_MS;
  wakeLifecycleEmail();
};

/** On boot: recover work a previous process left, e.g. when the container wakes from sleep. No interval follows. */
export const startLifecycleEmail = (): void => {
  wakeLifecycleEmail();
};

/** Test hook: forget the request throttle and any pass in flight. */
export const __resetLifecycleWakeForTests = (): void => {
  nextRequestWake = 0;
  running = undefined;
};

/** Test hook: the pass in flight, if any. */
export const __lifecycleWakeForTests = (): Promise<void> | undefined => running;
