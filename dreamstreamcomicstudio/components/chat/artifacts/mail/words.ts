// What the mail cards say about people and days.
import type { EmailMessage } from '../../../../apiTypes';
import { senderName, sortMail, type MailNeed, type MailSort } from '../../../../shared/mail/needs';

export interface SortedMail {
  mail: EmailMessage;
  sort: MailSort;
  /** Who it is from, or for a mail of the person's own who it went to. */
  who: string;
}

const firstOf = (to: string | null | undefined): string => {
  const one = (to ?? '').match(/"?([^"<,]*)"?\s*(?:<([^>]+)>)?/);
  return senderName({ name: one?.[1]?.trim(), email: one?.[2] ?? one?.[1]?.trim() });
};

export const sortedMail = (mail: EmailMessage): SortedMail => ({ mail, sort: sortMail(mail), who: mail.lastFromMe ? firstOf(mail.to) : senderName(mail.from) });

const RANK: Record<MailNeed, number> = { answer: 0, pay: 1, wait: 2, read: 3 };
/** Who has waited longest comes first; a bill by its day; what is only to read, newest first. */
export const inOrder = (a: SortedMail, b: SortedMail): number => {
  if (a.sort.need !== b.sort.need) return RANK[a.sort.need] - RANK[b.sort.need];
  if (a.sort.need === 'read') return (b.mail.date ?? '').localeCompare(a.mail.date ?? '');
  if (a.sort.need === 'pay') return (a.sort.due ?? '9').localeCompare(b.sort.due ?? '9');
  return (a.mail.date ?? '9').localeCompare(b.mail.date ?? '9');
};

const localDay = (t: number): string => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const today = (now: number): string => localDay(now);

/** The time today, the weekday this week, the date before that. */
export const whenCame = (iso: string | null | undefined, now: number): string => {
  const t = Date.parse(iso ?? '');
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  if (localDay(t) === localDay(now)) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (localDay(t) === localDay(now - 86_400_000)) return 'Yesterday';
  if (now - t < 6 * 86_400_000 && t < now) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) });
};

/** How long ago, for something that waits: "20 min", "5 hours", "3 days". */
export const howLong = (iso: string | null | undefined, now: number): string => {
  const min = Math.round((now - Date.parse(iso ?? '')) / 60_000);
  if (!Number.isFinite(min) || min < 0) return '';
  if (min < 60) return `${Math.max(1, min)} min`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? '1 hour' : `${h} hours`;
  const d = Math.round(h / 24);
  return d === 1 ? '1 day' : `${d} days`;
};

export const fullWhen = (iso: string | null | undefined): string => {
  const t = Date.parse(iso ?? '');
  return Number.isFinite(t) ? new Date(t).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : '';
};

/** A day in words. The year only when it is another one. */
export const dayWords = (day: string, now: number): string => {
  const d = new Date(`${day}T12:00:00`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) });
};

/**
 * The name to use in a request to the chat. A sender writes their own name into a mail, and what is sent to the chat
 * counts as the person's words, so only letters of a name go along, never an address or a subject.
 */
export const nameToAsk = (who: string): string => who.replace(/[^\p{L}\p{M}\s.'-]/gu, ' ').trim().split(/\s+/).slice(0, 3).join(' ').slice(0, 40) || 'the sender';

export const size = (n?: number | null): string => {
  if (!n || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  return n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;
};
