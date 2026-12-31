// Delete my account (owner decision 29; docs/features/account-deletion.md). Shared by the server (the routes, the
// confirmation email's date) and the web app (Settings, the sheet, the welcome-back screen), and the contract the iOS
// app follows (docs/ios/README.md § 2): one grace length, one confirmation word, one status shape, one date, one set
// of words. Nothing here touches sign-in or sessions.

/** Days between asking and the permanent deletion. Signing back in inside them lets the person keep the account. */
export const DELETION_GRACE_DAYS = 30;

/**
 * The word the person types to confirm. Matched without regard to case or surrounding spaces, and in any width: a
 * Japanese, Chinese or Korean keyboard in full-width mode types ＤＥＬＥＴＥ, which NFKC folds to DELETE.
 */
export const DELETION_CONFIRM_WORD = 'DELETE';

export const isDeletionConfirmed = (typed: unknown): boolean =>
  typeof typed === 'string' && typed.normalize('NFKC').trim().toUpperCase() === DELETION_CONFIRM_WORD;

/** none: nothing asked. scheduled: inside the grace (can be kept). purging: the permanent deletion is under way. */
export type DeletionState = 'none' | 'scheduled' | 'purging';

export interface DeletionDetails {
  /** A paid plan renews today: the sheet says its renewal stops. */
  paidPlan: boolean;
  /** Stream Studio nurseries the person owns: they close for everyone in them. */
  nurseries: number;
  /**
   * Classic comics (made before Comic Studio) anyone with the link can read today. Deleting makes them private, and
   * Keep my account can't list them again (classic comics are never made public again), so the sheet says so first.
   */
  classicPublic: number;
}

/** GET /api/account/deletion. `available` is false until the server's SQL is applied (the row stays hidden). */
export interface DeletionStatus {
  available: boolean;
  state: DeletionState;
  requestedAt?: string;
  /** When the permanent deletion becomes due (ISO). */
  purgeAfter?: string;
  /** Scheduled only: classic comics the request made private, which Keep my account leaves private. */
  keptPrivate?: number;
  /** Keep my account's answer only: the plan's period ran out during the 30 days, so it ended (it is not back). */
  planEnded?: true;
  /** Keep my account's answer only: the plan's renewal could not be turned back on, so it still ends by itself. */
  planEnding?: true;
  details?: DeletionDetails;
}

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

const isIso = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));

/** A status read defensively (an older server, a proxy page): null when it isn't one. */
export function parseDeletionStatus(raw: unknown): DeletionStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.available !== 'boolean') return null;
  const state: DeletionState = v.state === 'scheduled' || v.state === 'purging' ? v.state : 'none';
  const out: DeletionStatus = { available: v.available, state };
  if (state !== 'none') {
    if (!isIso(v.purgeAfter)) return { available: v.available, state: 'none' };
    out.purgeAfter = v.purgeAfter;
    if (isIso(v.requestedAt)) out.requestedAt = v.requestedAt;
    if (state === 'scheduled' && count(v.keptPrivate)) out.keptPrivate = count(v.keptPrivate);
  } else if (v.planEnded === true) {
    out.planEnded = true;
  } else if (v.planEnding === true) {
    out.planEnding = true;
  }
  const d = v.details as Record<string, unknown> | undefined;
  if (d && typeof d === 'object') {
    out.details = { paidPlan: d.paidPlan === true, nurseries: count(d.nurseries), classicPublic: count(d.classicPublic) };
  }
  return out;
}

/**
 * The day the deletion becomes permanent, as words ("January 9, 2027"). Always the UTC day, so the email, Settings,
 * the welcome-back screen and the iOS app all name the same date wherever the person is.
 */
export function deletionDateLabel(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'in 30 days';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(t));
}

/**
 * When the purge becomes due, counted from the request: 30 days, and never before noon UTC of that day. The person is
 * told the day by name ("sign back in before January 30"), and west of UTC the day before is still going on until then.
 * account_deletion_request (server/sql/account_deletion.sql) has the same rule and is the one that counts.
 */
export const purgeAfterFor = (requestedAtMs: number): string => {
  const due = requestedAtMs + DELETION_GRACE_DAYS * 86_400_000;
  return new Date(Math.max(due, Math.floor(due / 86_400_000) * 86_400_000 + 12 * 3_600_000)).toISOString();
};

export interface DeletionCopy {
  title: string;
  /** Young creators only: the first thing they read. */
  askFirst?: string;
  goesLead: string;
  goes: string[];
  /** Lines that apply to this account only (a plan that renews, a nursery it owns). */
  also: string[];
  kept: string;
  atOnce: string;
  grace: string;
  confirmLabel: string;
  confirm: string;
  keep: string;
}

/**
 * What only this browser holds goes at the request, and Keep my account has no copy to bring it back from. Apart from the
 * words below, because the iPhone app says those too and keeps none of this.
 */
export const deletionInBrowser = (young: boolean): string =>
  young
    ? 'Some things are only saved in this browser, like your lists, game scores and medicines. They go now and can’t come back, even if you keep your account.'
    : 'Things saved only in this browser go now and can’t come back, even if you keep your account: medicines, spending and holdings you entered, your own lists, game scores and files you never added to your account.';

/**
 * The sheet's words. Everyone hears the same truth: young creators in shorter words, with "ask a grown-up" first.
 * No amounts and no prices anywhere (governed people never see money; nobody needs a number to decide this).
 */
export function deletionCopy(opts: { young: boolean; purgeDate: string; details?: DeletionDetails }): DeletionCopy {
  const { young, purgeDate, details } = opts;
  const also: string[] = [];
  if (details?.paidPlan) {
    also.push(young ? 'Your plan stops. Nobody is charged for it again.' : 'Your plan stops renewing today. You won’t be charged again.');
  }
  if (details?.nurseries) {
    also.push(details.nurseries === 1
      ? 'The Stream Studio nursery you own closes for everyone in it.'
      : `The ${details.nurseries} Stream Studio nurseries you own close for everyone in them.`);
  }
  const classic = details?.classicPublic ?? 0;
  if (classic) {
    if (young) {
      also.push(classic === 1
        ? 'Your old comic that anyone could read stays private, even if you keep your account.'
        : `Your ${classic} old comics that anyone could read stay private, even if you keep your account.`);
    } else {
      also.push(classic === 1
        ? 'Your classic comic that anyone with the link can read becomes private for good, even if you keep your account.'
        : `Your ${classic} classic comics that anyone with the link can read become private for good, even if you keep your account.`);
    }
  }
  if (young) {
    return {
      title: 'Delete your account?',
      askFirst: 'Ask a grown-up before you do this.',
      goesLead: 'This takes away:',
      goes: [
        'All your comics, drawings and photos',
        'Your chats with the Director',
        'Links you shared, and your comics in the Library',
        'What’s left of your allowance'
      ],
      also,
      kept: 'We only keep what the law asks us to keep. It never has your comics or your words in it.',
      atOnce: 'You’ll be signed out, and your shared comics are hidden straight away.',
      grace: `Changed your mind? Sign back in before ${purgeDate} and choose Keep my account. After that, everything is gone for good.`,
      confirmLabel: `Type ${DELETION_CONFIRM_WORD} to confirm`,
      confirm: 'Delete my account',
      keep: 'Keep my account'
    };
  }
  return {
    title: 'Delete your account?',
    goesLead: 'Deleting your account removes everything in it, in every studio:',
    goes: [
      'Every comic, drawing, photo and upload',
      'Your chats and the Director’s history',
      'Your share links and your comics in the Library',
      'Your usage history and whatever is left of your allowance or credit'
    ],
    also,
    kept: 'We keep only what the law or payments require: receipts held by our payment processor, safety records that no longer name you, and your address if you unsubscribed from our emails, so we never write to it again. None of it holds your comics or anything you wrote.',
    atOnce: 'You’ll be signed out everywhere, and your public comics and share links stop working right away.',
    grace: `To cancel, sign back in within ${DELETION_GRACE_DAYS} days and choose Keep my account. On ${purgeDate} the account is deleted for good and can’t be brought back.`,
    confirmLabel: `Type ${DELETION_CONFIRM_WORD} to confirm`,
    confirm: 'Delete my account',
    keep: 'Keep my account'
  };
}

/**
 * The welcome-back screen after signing in during the grace. It promises only what Keep my account restores: the
 * comics, share links and Library listings (a classic comic it made private stays so, and says so; a plan that ended
 * meanwhile is told after the Keep, keepAccountCopy).
 */
export function welcomeBackCopy(purgeDate: string, state: DeletionState, opts: { keptPrivate?: number } = {}): { title: string; body: string } {
  if (state === 'purging') {
    return {
      title: 'Your account is being deleted',
      body: `The ${DELETION_GRACE_DAYS} days have passed and the permanent deletion has begun, so it can’t be stopped now.`
    };
  }
  const kept = opts.keptPrivate ?? 0;
  const classic = !kept
    ? ''
    : kept === 1
      ? ' Your classic comic that anyone with the link could read stays private.'
      : ` Your ${kept} classic comics that anyone with the link could read stay private.`;
  return {
    title: `Your account is set to be deleted on ${purgeDate}`,
    body: `Keep it and your comics, share links and Library listings come back as they were.${classic} Or continue, and it’s deleted for good on that day.`
  };
}

/** The toast after Keep my account. A plan that ended or still ends is said plainly, with no amounts. */
export function keepAccountCopy(status: Pick<DeletionStatus, 'planEnded' | 'planEnding'>): { title: string; message: string } {
  return {
    title: 'Your account is staying',
    message: status.planEnded
      ? 'Your comics, share links and Library listings are back as they were. Your plan ended while your account was set to be deleted; you can choose a plan again any time.'
      : status.planEnding
        ? 'Your comics, share links and Library listings are back as they were. Your plan is still set to end: turn its renewal back on in Settings › Billing.'
        : 'Your comics, share links and Library listings are back as they were.'
  };
}
