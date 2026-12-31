// What a mail asks of the person, read from its own words: the subject, the first lines, and the marks the mail server
// puts on it. No outside service sees the mail. It is a sorting, not a promise, so every group shows the words it was
// sorted by, and a card says that they can be wrong.

export type MailNeed = 'answer' | 'pay' | 'wait' | 'read';

export interface MailFacts {
  subject?: string | null;
  snippet?: string | null;
  from?: { name?: string; email?: string } | null;
  date?: string | null;
  category?: string | null;
  /** Sent to a list or by a machine: the mail says so itself. */
  bulk?: boolean;
  /** The newest words in the conversation are the person's own. */
  lastFromMe?: boolean;
  /** The person has already written after this mail. */
  answered?: boolean;
}

export interface MailSort {
  need: MailNeed;
  /** The words it was sorted by: the question, or the sentence with the amount. */
  words?: string;
  /** The amount as the mail writes it. */
  amount?: string;
  /** The day it is due, YYYY-MM-DD. */
  due?: string;
}

const LOCALES = ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl'];
/** Any of these words, whole. `\b` only knows the letters of English: it finds no start in "échéance". */
export const anyOf = (words: string): RegExp => new RegExp(`(?<![\\p{L}\\d])(?:${words})(?![\\p{L}\\d])`, 'iu');
const PAY = anyOf('invoice|amount due|balance due|payment due|bill|due|overdue|pay by|rechnung|fällig|zahlbar|facture|échéance|à payer|factura|vencimiento|vence|fattura|scadenza|fatura|factuur|betalen');
const BILL = anyOf('invoice|bill|rechnung|facture|factura|fattura|fatura|factuur');
const PAID = anyOf('paid|receipt|payment (?:was )?(?:received|confirmed|successful)|for your (?:payment|order|purchase)|refund(?:ed)?|has been charged|paid automatically|collected automatically|autopay|bezahlt|quittung|abgebucht|payé|payée|reçu|pagad[oa]|recibo|pagat[oa]|ricevuta|pag[oa]|betaald');
const ASK = anyOf('(?:could|can|would|will) you|please (?:confirm|reply|respond|review|sign|send|check|choose|pick|call|fill)|let (?:me|us) know|rsvp|waiting (?:for|on) your?|get back to (?:me|us)|need your|können sie|kannst du|bitte (?:um|bestätigen|antworten)|pouvez-vous|peux-tu|merci de|podrías|puedes|podría|por favor|puoi|potresti|può|você pode|pode me|kun je|kunt u|graag');
const ROBOT = /(?:^|[._+-])(?:no-?reply|do-?not-?reply|notifications?|newsletter|news|updates?|mailer|mailer-daemon|marketing|offers|digest)(?:$|[._+-])/i;
const LISTS = new Set(['promotions', 'social', 'forums']);
const AMOUNT = /(?:(?:US|CA|A|NZ|HK|S)?[$€£¥₹]|CHF|R\$)\s?\d[\d.,'’]*|\d[\d.,'’]*\s?(?:€|£|EUR|USD|GBP|CHF|kr\b|SEK|NOK|DKK|zł|PLN)/u;

const clean = (text: string | null | undefined): string => (text ?? '').replace(/[\u200b-\u200f\u2060\ufeff\u034f\u00ad]/g, '').replace(/\s+/g, ' ').trim();

/** Cut at a word, so a line never ends in half of one. */
export const clip = (text: string, most: number): string => {
  if (text.length <= most) return text;
  const cut = text.slice(0, most);
  const at = cut.lastIndexOf(' ');
  return `${cut.slice(0, at > most * 0.5 ? at : most).replace(/[\s,;:.]+$/, '')}…`;
};

let months: Map<string, number> | null = null;
/** The names of the months in the languages mail is most often written in, from the browser's own words. */
const monthNames = (): Map<string, number> => {
  if (months) return months;
  months = new Map();
  for (const locale of LOCALES) {
    for (const style of ['long', 'short'] as const) {
      const say = new Intl.DateTimeFormat(locale, { month: style, day: 'numeric', timeZone: 'UTC' });
      for (let m = 0; m < 12; m += 1) {
        const name = say.formatToParts(Date.UTC(2024, m, 15)).find((p) => p.type === 'month')?.value.toLocaleLowerCase().replace(/\.$/, '');
        if (name && name.length > 2 && !months.has(name)) months.set(name, m);
      }
    }
  }
  return months;
};

/** Sentences, in any script. A full stop inside a number or an address is not the end of one. */
const sentences = (text: string): string[] =>
  clean(text)
    // "28. Dezember" is a day, not the end of a sentence.
    .replace(/(?<!\d)(\d{1,2})\.(?=\s(\p{L}+))/gu, (all, day: string, next: string) => (monthNames().has(next.toLocaleLowerCase()) ? `${day}\u2024` : all))
    .match(/[^.!?。！？؟]+(?:[.!?](?=\S)[^.!?。！？؟]*)*[.!?。！？؟]*/gu)
    ?.map((s) => s.replace(/\u2024/g, '.').trim())
    .filter(Boolean) ?? [];

const GREETING = /^(?:(?:hi|hey|hello|dear|good (?:morning|afternoon|evening)|hallo|liebe[r]?|bonjour|salut|hola|ciao|olá)\b[^,!:\-–—?]{0,40}[,!:\-–—]\s*)/iu;

/** The first question or request in the mail, or null. */
export const askIn = (text: string | null | undefined): string | null => {
  const all = sentences(text ?? '');
  const found = all.find((s) => /[?？؟]$/.test(s)) ?? all.find((s) => ASK.test(s));
  if (!found) return null;
  const plain = found.replace(GREETING, '').trim() || found;
  return clip(plain.charAt(0).toLocaleUpperCase() + plain.slice(1), 140);
};

export const amountIn = (text: string | null | undefined): string | null => clean(text).match(AMOUNT)?.[0].replace(/[.,'’]+$/, '').trim() ?? null;

const iso = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m, d));
  return t.getUTCMonth() === m && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** The first date with a month name or in ISO form. Without a year it is the one nearest to the day the mail was written. Dates in bare numbers are left alone: 03/04 is two different days. */
export const dateIn = (text: string | null | undefined, written: string | null | undefined): string | null => {
  const s = clean(text);
  const full = s.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (full) return iso(Number(full[1]), Number(full[2]) - 1, Number(full[3]));
  const names = [...monthNames().keys()].sort((a, b) => b.length - a.length).join('|');
  const dayFirst = new RegExp(`(?<![\\p{L}\\d])(\\d{1,2})(?:st|nd|rd|th|\\.|º)?\\s+(?:de\\s+|of\\s+)?(${names})\\.?(?!\\p{L})(?:,?\\s+(?:de\\s+)?(20\\d\\d))?`, 'iu');
  const monthFirst = new RegExp(`(?<!\\p{L})(${names})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,?\\s+(20\\d\\d))?`, 'iu');
  const a = s.match(dayFirst);
  const b = s.match(monthFirst);
  const m = a && (!b || a.index! <= b.index!) ? { d: a[1], name: a[2], y: a[3] } : b ? { d: b[2], name: b[1], y: b[3] } : null;
  if (!m) return null;
  const month = monthNames().get(m.name.toLocaleLowerCase())!;
  if (m.y) return iso(Number(m.y), month, Number(m.d));
  const base = written && Number.isFinite(Date.parse(written)) ? new Date(written) : new Date();
  const near = [-1, 0, 1].map((k) => iso(base.getUTCFullYear() + k, month, Number(m.d))).filter((v): v is string => v !== null);
  const day = base.toISOString().slice(0, 10);
  return near.sort((x, y) => Math.abs(daysBetween(day, x)) - Math.abs(daysBetween(day, y)))[0] ?? null;
};

export const isBulk = (mail: MailFacts): boolean => Boolean(mail.bulk) || LISTS.has(mail.category ?? '') || ROBOT.test((mail.from?.email ?? '').split('@')[0]);

export const sortMail = (mail: MailFacts): MailSort => {
  const subject = clean(mail.subject);
  const snippet = clean(mail.snippet);
  const both = `${subject}. ${snippet}`;
  const ask = askIn(snippet) ?? askIn(subject);
  if (mail.answered) return { need: 'read' };
  if (mail.lastFromMe) return ask ? { need: 'wait', words: ask } : { need: 'read' };
  if (mail.category !== 'promotions' && PAY.test(both) && !PAID.test(both)) {
    const amount = amountIn(both);
    const money = sentences(snippet).filter((s) => PAY.test(s) || AMOUNT.test(s));
    const due = dateIn(money.join(' ') || both, mail.date);
    if (amount || (due && BILL.test(both))) {
      return { need: 'pay', ...(money[0] ? { words: clip(money[0], 140) } : {}), ...(amount ? { amount } : {}), ...(due ? { due } : {}) };
    }
  }
  if (isBulk(mail) || mail.category === 'updates') return { need: 'read' };
  return ask ? { need: 'answer', words: ask } : { need: 'read' };
};

/** How a sender is called: their name, or the part of the address before the @. */
export const senderName = (from: { name?: string; email?: string } | null | undefined): string => {
  const name = clean(from?.name).replace(/^["']+|["']+$/g, '').trim();
  if (name && !name.includes('@')) return name;
  return clean(from?.email).split('@')[0] || 'Unknown sender';
};

const andList = (names: readonly string[], others: number): string => {
  const rest = others ? [...names, others === 1 ? '1 other' : `${others} others`] : [...names];
  return rest.length < 2 ? rest.join('') : `${rest.slice(0, -1).join(', ')} and ${rest[rest.length - 1]}`;
};

/** The one sentence a glance at the mail leads with: who wants an answer, never a count of mails. */
export const mailLead = (sorted: readonly { need: MailNeed; name: string }[], box: 'inbox' | 'unread'): string => {
  if (!sorted.length) return box === 'unread' ? 'No unread mail.' : 'No mail here.';
  const people = [...new Set(sorted.filter((m) => m.need === 'answer').map((m) => m.name))];
  const bills = sorted.filter((m) => m.need === 'pay').length;
  if (people.length) {
    const shown = people.length > 3 ? people.slice(0, 2) : people;
    return `${andList(shown, people.length - shown.length)} ${people.length === 1 ? 'is' : 'are'} waiting for your answer.`;
  }
  if (bills) return `Nobody asks for an answer. ${bills === 1 ? 'One bill is' : `${bills} bills are`} waiting.`;
  return 'Nobody asks you for anything.';
};

/** "due in 4 days", from two calendar days. */
export const dueWords = (due: string, today: string): string => {
  const n = daysBetween(today, due);
  if (n === 0) return 'due today';
  if (n === 1) return 'due tomorrow';
  return n > 0 ? `due in ${n} days` : `was due ${n === -1 ? 'yesterday' : `${-n} days ago`}`;
};
