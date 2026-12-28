// Which mail to look at first, decided on the device from what the inbox read already returns. Every row says why.

export interface RankableMail {
  id: string;
  threadId?: string | null;
  subject?: string | null;
  from?: { name?: string | null; email?: string | null } | null;
  snippet?: string | null;
  date?: string | null;
  unread?: boolean;
  starred?: boolean;
  important?: boolean;
  category?: string | null;
}
export interface MailSnooze { id: string; until: string }
export interface RankedMail<M extends RankableMail> { mail: M; score: number; reason: string }

const MACHINE = /(?:^|[._+-])(?:no-?reply|do-?not-?reply|donotreply|notifications?|newsletter|news|marketing|mailer|bounce|updates?|info|promo(?:tions)?|offers?|digest|alerts?|automated)(?:[._+-]|@|$)/i;
const BULK = /\b(?:unsubscribe|view (?:this email )?in (?:your )?browser|\d{1,2}% off|sale ends|limited time|last chance|free shipping|newsletter|webinar|deals?)\b/i;
const ASKS = /\b(?:can you|could you|would you|are you able|let me know|please (?:confirm|review|send|sign|reply|respond|advise)|what do you think|do you have|need your|waiting (?:on|for) you|rsvp|your thoughts)\b/i;
const TIMED = /\b(?:by (?:today|tonight|tomorrow|eod|end of (?:day|week)|mon|tue|wed|thu|fri|sat|sun)\w*|due (?:today|tomorrow|on|by|in)|deadline|urgent|asap|expires? (?:today|tomorrow|soon|in|on)|overdue|final (?:notice|reminder)|last day|action (?:required|needed)|time[- ]sensitive)\b/i;
const MONEY = /\b(?:invoice|payment (?:due|failed|declined)|past due|bill is (?:ready|due)|could not (?:charge|process)|card (?:was )?declined|refund)\b/i;
const SAFETY = /\b(?:security alert|new sign-?in|suspicious|password (?:was )?changed|unusual activity|verify it was you)\b/i;
const CODE = /\b(?:verification code|one[- ]time (?:code|passcode|password)|security code|login code|\bOTP\b)\b/i;
const TRAVEL = /\b(?:flight (?:change|cancel\w*|delay\w*)|gate change|boarding pass|check[- ]?in (?:is )?(?:now )?open|booking (?:cancelled|canceled|changed))\b/i;
const MEETING = /\b(?:invitation:|updated invitation|cancell?ed event|reschedul\w+|calendar invite)\b/i;

const HOUR = 3_600_000;
/** Newest message of each conversation, best first, with the reason that put it there. */
export const rankMail = <M extends RankableMail>(mails: readonly M[], o: { now: Date; me?: readonly string[]; snoozed?: readonly MailSnooze[]; hidden?: ReadonlySet<string>; limit?: number }): RankedMail<M>[] => {
  const now = o.now.getTime();
  const mine = new Set((o.me ?? []).map((e) => e.toLowerCase()));
  const asleep = new Set((o.snoozed ?? []).filter((s) => Date.parse(s.until) > now).map((s) => s.id));
  // The same person writing more than once in what we have is someone the reader talks to.
  const from = new Map<string, Set<string>>();
  for (const m of mails) {
    const e = m.from?.email?.toLowerCase();
    if (e) from.set(e, (from.get(e) ?? new Set()).add(m.threadId ?? m.id));
  }
  const byThread = new Map<string, M>();
  for (const m of mails) {
    const key = m.threadId || m.id;
    const was = byThread.get(key);
    if (!was || Date.parse(m.date ?? '') > Date.parse(was.date ?? '')) byThread.set(key, m);
  }
  const out: RankedMail<M>[] = [];
  for (const mail of byThread.values()) {
    if (asleep.has(mail.id) || o.hidden?.has(mail.id)) continue;
    const email = mail.from?.email?.toLowerCase() ?? '';
    // The person wrote last: nothing is waiting on them.
    if (mine.has(email)) continue;
    const text = `${mail.subject ?? ''}\n${mail.snippet ?? ''}`;
    const age = Number.isNaN(Date.parse(mail.date ?? '')) ? 999 : Math.max(0, (now - Date.parse(mail.date!)) / HOUR);
    const person = !!email && !MACHINE.test(email) && !BULK.test(text) && !/promotions|social|forums|updates/i.test(mail.category ?? '');
    if (CODE.test(text) && age > 1) continue; // an old sign-in code is noise
    const why: [number, string][] = [];
    if (SAFETY.test(text)) why.push([46, 'Account security']);
    if (TRAVEL.test(text)) why.push([44, 'A change to your travel']);
    if (MONEY.test(text) && !BULK.test(text)) why.push([38, 'A bill or a payment']);
    if (TIMED.test(text) && !BULK.test(text)) why.push([36, 'Has a deadline']);
    if (person && (ASKS.test(text) || /\?/.test(mail.subject ?? '') || /\?\s*$/.test(mail.snippet ?? ''))) why.push([34, 'Asks you something']);
    if (mail.starred) why.push([32, 'You starred it']);
    if (MEETING.test(text)) why.push([22, 'About a meeting']);
    if (CODE.test(text)) why.push([20, 'A sign-in code']);
    if (person && (from.get(email)?.size ?? 0) > 1) why.push([16, `${mail.from?.name?.split(/\s+/)[0] || 'They'} wrote more than once`]);
    if (mail.important) why.push([14, 'Gmail marked it important']);
    if (person) why.push([12, 'From a person']);
    if (!why.length && mail.unread) why.push([2, 'New']);
    if (!why.length) continue;
    why.sort((a, b) => b[0] - a[0]);
    let score = why.reduce((s, [n], i) => s + n / (i + 1), 0);
    if (mail.unread) score += 14;
    else score *= 0.55;
    if (BULK.test(text)) score *= 0.25;
    score *= age < 6 ? 1.15 : age < 24 ? 1 : age < 72 ? 0.8 : age < 168 ? 0.55 : 0.3;
    if (score >= 12) out.push({ mail, score, reason: why[0][1] });
  }
  return out.sort((a, b) => b.score - a.score || (b.mail.date ?? '').localeCompare(a.mail.date ?? '')).slice(0, o.limit ?? 12);
};
