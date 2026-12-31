// What one source shows, in plain words (docs/features/credit-safety.md § 5): how much is left, of what, what was used,
// when it was read, and the one sentence that explains a missing or doubtful figure. One shape for every row of the
// list, whether it is DreamStream usage, a key on this device or a key saved to the account.
//
// A governed person's DreamStream usage is only ever a percentage here; money is shown for the person's own keys.

import { formatUsd } from '../shared/comic/models';
import type { AccountProviderUsageRow } from '../shared/accountProviderUsage';
import { spendableUsd, type BalanceReset } from '../shared/providerBalances';
import { providerShortLabel } from '../shared/providers';
import { readingAge } from './keyBalance';
import { reportsBalance, type SourceCredential, type SourceReading } from './sourceBalances';
import { answersLeft, countedUsd, leftNowUsd, lowBalance } from './spendLedger';
import { formatPctLeft, resetsLabel, type AllowanceStatus } from './usageAllowance';

export interface SourceView {
  /** "$12.40", "82%", "¥88.20", "No limit"; null when there is no honest figure. */
  left: string | null;
  /** What the figure is about, after it: "left". '' when it stands alone. */
  leftWord: string;
  /** Said in place of the figure when there is none: "Balance not shared", "Turned off". */
  instead: string | null;
  /** The figure for the small chip by the model: `left`, or what was used today when nothing is shared about the rest. */
  short: string | null;
  /** Counted here since the last reading, or worked out: not the provider's own figure yet. */
  about: boolean;
  /** The limit, in words ('' when the bar says it all), and how much of it is left (0 to 1). */
  limit: { text: string; share: number } | null;
  /** "$0.42 used today", "$3.10 used on this key", "38% used". */
  used: string | null;
  /** "Read 5 min ago". */
  read: string | null;
  /** The sentence the figure needs, or the reason there is none. */
  note: string | null;
  /** Something the person has to put right: the note says what. */
  trouble: boolean;
  /** More facts for the opened row. */
  facts: string[];
}

const NOTHING: SourceView = {
  left: null, leftWord: 'left', instead: null, short: null, about: false, limit: null, used: null, read: null, note: null, trouble: false, facts: []
};

/** A plan with this share left, or less, is worth a line. */
const LOW_PLAN_PCT = 5;

/** Amounts of a cent or less are real for a single answer: they keep the digits that say so. */
export const smallUsd = (usd: number): string =>
  usd <= 0 || usd >= 0.01 ? formatUsd(usd) : usd < 0.0001 ? '<$0.0001' : `$${usd.toFixed(4).replace(/0+$/, '')}`;
const money = (amount: number, currency: 'USD' | 'CNY'): string =>
  currency === 'USD' ? formatUsd(Math.max(0, amount)) : `¥${Math.max(0, amount).toFixed(2)}`;
const utcDay = (at: number): string => new Date(at).toISOString().slice(0, 10);
const RESET_WORD: Record<BalanceReset, string> = { daily: 'daily ', weekly: 'weekly ', monthly: 'monthly ' };
const share = (part: number, whole: number): number => (whole > 0 ? Math.max(0, Math.min(1, part / whole)) : 0);
const plural = (n: number, word: string): string => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

/** "This month here: 42 requests, about $1.20." from this app's own records, or null when it has none. */
export function measuredHere(row: AccountProviderUsageRow | undefined, where: 'own' | 'platform' = 'own'): string | null {
  const requests = where === 'own' ? row?.byokRequests : row?.platformRequests;
  if (!row || !requests) return null;
  if (where === 'platform') return `This month here: ${plural(requests, 'request')}.`;
  const reported = row.reportedByokUsd ?? 0;
  const estimated = row.estimatedByokUsd ?? 0;
  const known = reported + estimated > 0 ? `, ${estimated > 0 || row.unpricedByokRequests ? 'about ' : ''}${smallUsd(reported + estimated)}` : '';
  return `This month here: ${plural(requests, 'request')}${known}.`;
}

export interface KeyFacts {
  credential: SourceCredential;
  reading: SourceReading;
  /** This app's own record of the provider this month. */
  measured?: AccountProviderUsageRow;
  signedIn: boolean;
  online: boolean;
  now?: number;
}

/** What one key shows. */
export function keyView({ credential, reading, measured, signedIn, online, now = Date.now() }: KeyFacts): SourceView {
  const name = providerShortLabel(credential.provider);
  const own = credential.where !== 'platform';
  const here = own ? measuredHere(measured) : null;
  if (credential.off) return { ...NOTHING, instead: 'Turned off', note: `${name} is turned off in Settings, so this key is not used.`, trouble: true };
  if (reading.refused || credential.invalid) {
    return {
      ...NOTHING, instead: 'Refused', trouble: true, facts: here ? [here] : [],
      note: own ? `${name} no longer accepts this key. Replace it in Settings.` : `${name} no longer accepts DreamStream’s key.`
    };
  }
  if (!reportsBalance(credential.provider)) {
    return { ...NOTHING, instead: 'Balance not shared', used: here?.replace(/\.$/, '') ?? null, note: `${name} doesn’t share a balance with other apps. Its own page shows it.` };
  }
  const { report } = reading;
  if (!signedIn) return { ...NOTHING, instead: 'Signed out', note: 'Sign in to see what is left on this key.' };
  if (!report) {
    const note = !online
      ? 'You’re offline. This is read when you’re back.'
      : reading.state === 'checking' || reading.state === 'idle'
        ? null
        : reading.state === 'missing'
          ? own ? 'The saved copy of this key could not be read. Add it again in Settings.' : `DreamStream has no ${name} key.`
          : `${name} didn’t answer. Check again in a moment.`;
    return { ...NOTHING, instead: note ? (online ? 'Not read' : 'Offline') : null, note, facts: here ? [here] : [] };
  }

  const counted = countedUsd(reading.counted);
  const quota = report.keyQuotaUsd;
  const usd = leftNowUsd(report, reading.counted);
  const windows = [...(report.planQuotas ?? [])].sort((a, b) => a.remainingPercent - b.remainingPercent);
  const cny = report.accountBalances?.find((b) => b.currency === 'CNY');
  const left = usd !== null ? money(usd, 'USD') : cny ? money(cny.remaining, 'CNY') : windows.length ? formatPctLeft(windows[0].remainingPercent) : null;

  const today = typeof quota?.usedToday === 'number' && utcDay(report.checkedAt) === utcDay(now) ? quota.usedToday + counted : null;
  const total = typeof quota?.usage === 'number' && quota.usage + counted > 0 ? quota.usage + counted : null;
  const used = today !== null ? `${smallUsd(today)} used today` : total !== null ? `${smallUsd(total)} used on this key` : null;

  const limit = usd !== null && typeof quota?.limit === 'number' && quota.limit > 0
    ? { text: `of a ${formatUsd(quota.limit)} ${quota.resets ? RESET_WORD[quota.resets] : ''}limit`, share: share(usd, quota.limit) }
    : windows.length
      ? { text: `of the ${windows[0].label.replace(/\s*\(resets.*$/, '').toLowerCase()}`, share: windows[0].remainingPercent / 100 }
      : null;

  const facts: string[] = [];
  const answers = answersLeft(usd, reading.costs);
  if (answers !== null && answers > 0) facts.push(`About ${plural(Math.min(answers, 9999), 'more answer')} like the last ones.`);
  if (today !== null && total !== null && total > today) facts.push(`${smallUsd(total)} used on this key in all.`);
  const credits = report.accountBalances?.find((b) => b.currency === 'USD');
  if (credits && typeof quota?.remaining === 'number') facts.push(`Your ${name} account has ${money(credits.remaining, 'USD')} in all.`);
  for (const w of windows.slice(1)) facts.push(`${w.label}: ${formatPctLeft(w.remainingPercent)} left.`);
  if (here) facts.push(here);

  const estimated = reading.counted.some((c) => c.estimated);
  const note = !online
    ? 'You’re offline. This is the last reading.'
    : reading.state === 'unavailable'
      ? `${name} didn’t answer just now. This is the last reading.`
      : counted > 0
        ? `${estimated ? 'About ' : ''}${smallUsd(counted)} counted here since that reading, until ${name} confirms it.`
        : reading.unsure
          ? 'The last answer may not be in this figure yet. It is being checked.'
          : left === null
            ? `${name} shares what is left only for a key with a limit. Set one there to see it here.`
            : null;

  return {
    left, leftWord: 'left', instead: left ? null : 'No limit set',
    short: left ?? (today !== null ? `${smallUsd(today)} today` : null),
    about: counted > 0 || reading.unsure,
    limit, used, read: `Read ${readingAge(report.checkedAt, now)}`, note, trouble: false, facts
  };
}

/** The line above the message box when what answers this chat is about to run out, or has; null while there is enough. */
export interface LowNotice {
  kind: 'low' | 'out';
  text: string;
}

export function lowNotice(credential: SourceCredential, reading: SourceReading): LowNotice | null {
  const { report } = reading;
  if (credential.off || !report || reading.refused) return null;
  const name = providerShortLabel(credential.provider);
  const own = credential.where !== 'platform';
  const which = own ? `your ${name} key` : `DreamStream’s ${name} key`;
  const next = own
    ? 'After that, paid answers on it stop until you add funds or choose another source.'
    : 'After that, chats move to free models until funds are added.';
  const out = (): LowNotice => ({
    kind: 'out',
    text: own
      ? `Nothing is left on ${which}. Paid answers on it stop until you add funds or choose another source.`
      : `Nothing is left on ${which}. Chats move to free models until funds are added.`
  });
  const usd = leftNowUsd(report, reading.counted);
  if (usd !== null) {
    const low = lowBalance(usd, reading.costs, spendableUsd(report));
    if (!low) return null;
    if (low.kind === 'out') return out();
    const about = reading.counted.length || reading.unsure ? 'About ' : '';
    if (low.answers === null) return { kind: 'low', text: `${about}${smallUsd(low.leftUsd)} left on ${which}. ${next}` };
    return low.answers === 0
      ? { kind: 'low', text: `${about}${smallUsd(low.leftUsd)} left on ${which}, less than the last answers cost. ${next}` }
      : { kind: 'low', text: `Enough for about ${plural(low.answers, 'more answer')} like the last ones on ${which}. ${next}` };
  }
  const window = [...(report.planQuotas ?? [])].sort((a, b) => a.remainingPercent - b.remainingPercent)[0];
  if (window && window.remainingPercent <= LOW_PLAN_PCT) {
    return window.remainingPercent <= 0
      ? out()
      : { kind: 'low', text: `${formatPctLeft(window.remainingPercent)} of the plan is left on ${which}. After that, answers on it stop until the plan starts over or you choose another source.` };
  }
  return null;
}

/** What DreamStream usage shows: a percentage, never money. null while it cannot be read. */
export function dreamstreamView(status: AllowanceStatus | null): SourceView | null {
  if (!status || !status.enabled) return null;
  if (!status.governed) return { ...NOTHING, left: 'No limit', leftWord: '', note: 'Your account has no usage limit.' };
  const left = status.exhausted ? '0%' : formatPctLeft(status.pctLeft);
  const reset = resetsLabel(status.resetsAt);
  return {
    ...NOTHING,
    left,
    short: left,
    limit: { text: '', share: status.exhausted ? 0 : share(status.pctLeft, 100) },
    used: status.exhausted ? 'All of it used' : `${Math.min(99, 100 - Math.floor(status.pctLeft))}% used${reset ? `, starts over ${reset}` : ''}`,
    note: status.exhausted ? (reset ? `Used up for now. It comes back ${reset}.` : 'Used up. Please ask us for a top-up.') : null,
    trouble: status.exhausted,
    facts: status.exhausted ? [] : [
      ...(status.friendlyUnits ? [`${status.friendlyUnits.label.charAt(0).toUpperCase()}${status.friendlyUnits.label.slice(1)}.`] : []),
      'Shared by every studio. Your own keys never use it.'
    ]
  };
}
