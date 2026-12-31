// What is missing in a draft before it goes out: nobody to send it to, a gap still to fill in, a file that is named and
// not there, a weekday that is not the weekday of its date. Read from the words alone, in the languages mail is most often
// written in. It never changes a word.
import { anyOf, clip } from './needs';

export interface DraftWords {
  to: string;
  cc?: string;
  subject: string;
  body: string;
}
export interface DraftNote {
  code: 'to' | 'address' | 'subject' | 'gap' | 'file' | 'day';
  say: string;
  /** Where in the body it is, to show it. */
  at?: [number, number];
}

const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]{2,}$/;
/** "Dana <dana@example.org>, lee@example.org" as single addresses, the way they are typed. */
export const addressesOf = (field: string | null | undefined): string[] =>
  (field ?? '').split(/[,;\n]+/).map((part) => (/<([^>]*)>/.exec(part)?.[1] ?? part).trim()).filter(Boolean);
export const isAddress = (address: string): boolean => ADDRESS.test(address);

const FILE_NAME = /[\p{L}\d][\p{L}\d _()-]{0,60}\.(?:pdf|docx?|xlsx?|pptx?|csv|zip|jpe?g|png|heic|mp[34]|pages|numbers|key|odt|ods)\b/iu;
const FILE_WORD = anyOf('attach(?:ed|ing|ments?)|enclosed|anbei|im anhang|angehängt|beigefügt|ci-joint[es]*|(?:en )?pièces? jointes?|adjunt[oa]s?|allegat[oai]|in allegato|em anexo|anex[oa]s?|bijgevoegd|bijlagen?');
// Scripts that do not part their words, or join small words to them.
const FILE_WORD_ANYWHERE = /مرفق|添付|附件|첨부|вложени|прилага|приложен|संलग्न/iu;
/** "Please find Quote oak.pdf": a name with a space in it starts at its last run of capitals. */
const fileName = (found: string): string => {
  const parts = found.trim().split(' ');
  let from = parts.length - 1;
  for (let i = parts.length - 2; i >= 0; i -= 1) if (/^[\p{Lu}\d]/u.test(parts[i])) { from = i; break; }
  while (from > 0 && /^[\p{Lu}\d]/u.test(parts[from - 1]) && from - 1 > 0) from -= 1;
  return parts.slice(from).join(' ');
};
const NOT_THERE = /\b(?:no|without|ohne|sans|sin|senza|sem|zonder)\s+(?:\S+\s+)?$/iu;
const GAP = /\[[^\]\n]{1,40}\]|\{\{[^}\n]{1,40}\}\}|<(?:name|date|time|place|company|amount|link|title)>|\b(?:TBD|XXX+)\b|_{3,}/iu;

let days: Map<string, number> | null = null;
let months: Map<string, number> | null = null;
const names = (): { days: Map<string, number>; months: Map<string, number> } => {
  if (days && months) return { days, months };
  days = new Map();
  months = new Map();
  for (const locale of ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl']) {
    for (const style of ['long', 'short'] as const) {
      const say = new Intl.DateTimeFormat(locale, { weekday: style, month: style, day: 'numeric', timeZone: 'UTC' });
      const part = (t: number, type: string) => say.formatToParts(t).find((p) => p.type === type)?.value.toLocaleLowerCase().replace(/\.$/, '');
      for (let i = 0; i < 12; i += 1) {
        const month = part(Date.UTC(2024, i, 15), 'month');
        if (month && month.length > 2 && !months.has(month)) months.set(month, i);
      }
      // A short weekday is two letters in some languages and a word in others, so only the long names count there.
      if (style === 'short' && locale !== 'en') continue;
      for (let i = 0; i < 7; i += 1) {
        const day = part(Date.UTC(2024, 0, 7 + i), 'weekday');
        if (day && !days.has(day)) days.set(day, i);
      }
    }
  }
  return { days, months };
};

/** The first weekday that does not go with the date beside it. Without a year, the date is the next one to come. */
export const wrongWeekday = (text: string, now: number): { words: string; at: [number, number]; day: number; date: Date } | null => {
  const n = names();
  const list = (m: Map<string, number>) => [...m.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/\./g, '\\.')).join('|');
  const D = `(${list(n.days)})\\.?`;
  const M = `(${list(n.months)})(?!\\p{L})`;
  const Y = '(?:[.,]?\\s+(?:de\\s+)?(20\\d\\d))?';
  const dayFirst = new RegExp(`(?<!\\p{L})${D},?\\s+(?:the\\s+|den\\s+|dem\\s+|le\\s+|el\\s+)?(\\d{1,2})(?:st|nd|rd|th|\\.|º)?\\s+(?:de\\s+|of\\s+)?${M}${Y}`, 'giu');
  const monthFirst = new RegExp(`(?<!\\p{L})${D},?\\s+${M}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)${Y}`, 'giu');
  const base = new Date(now);
  const check = (words: string, index: number, weekday: string, day: number, month: string, year?: string) => {
    const m = n.months.get(month.toLocaleLowerCase())!;
    const today = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
    let date = new Date(Date.UTC(year ? Number(year) : base.getFullYear(), m, day));
    // A date that has just passed is still this year's; one long gone is next year's.
    if (!year && date.getTime() < today - 45 * 86_400_000) date = new Date(Date.UTC(base.getFullYear() + 1, m, day));
    if (date.getUTCMonth() !== m || date.getUTCDay() === n.days.get(weekday.toLocaleLowerCase())) return null;
    return { words, at: [index, index + words.length] as [number, number], day: date.getUTCDay(), date };
  };
  for (const m of text.matchAll(dayFirst)) {
    const wrong = check(m[0], m.index, m[1], Number(m[2]), m[3], m[4]);
    if (wrong) return wrong;
  }
  for (const m of text.matchAll(monthFirst)) {
    const wrong = check(m[0], m.index, m[1], Number(m[3]), m[2], m[4]);
    if (wrong) return wrong;
  }
  return null;
};

/** The person's own words, without the mail quoted under them. */
const own = (body: string): string => {
  const at = body.search(/^>/m);
  return at < 0 ? body : body.slice(0, at);
};

export const checkDraft = (draft: DraftWords, now: number, { reply = false, locale }: { reply?: boolean; locale?: string } = {}): DraftNote[] => {
  const out: DraftNote[] = [];
  const all = [...addressesOf(draft.to), ...addressesOf(draft.cc)];
  const bad = all.find((a) => !isAddress(a));
  if (!addressesOf(draft.to).length && !reply) out.push({ code: 'to', say: 'Nobody is in To yet.' });
  if (bad) out.push({ code: 'address', say: `“${clip(bad, 40)}” is not a whole address.` });
  if (!draft.subject.trim() && !reply) out.push({ code: 'subject', say: 'It has no subject yet.' });
  const body = own(draft.body);
  const gap = GAP.exec(body);
  if (gap) out.push({ code: 'gap', say: `“${gap[0]}” is still to fill in.`, at: [gap.index, gap.index + gap[0].length] });
  const named = FILE_NAME.exec(body);
  const word = FILE_WORD.exec(body) ?? FILE_WORD_ANYWHERE.exec(body);
  if (word && !NOT_THERE.test(body.slice(Math.max(0, word.index - 24), word.index))) {
    const name = named ? fileName(named[0]) : '';
    const start = named ? named.index + named[0].lastIndexOf(name) : word.index;
    out.push({ code: 'file', say: named ? `“${name}” is named, and no file goes along from here. Attach it before you send.` : 'It speaks of a file, and none goes along from here. Attach it before you send.', at: [start, start + (name || word[0]).length] });
  }
  const wrong = wrongWeekday(body, now);
  if (wrong) {
    const say = (o: Intl.DateTimeFormatOptions) => wrong.date.toLocaleDateString(locale, { ...o, timeZone: 'UTC' });
    out.push({ code: 'day', say: `“${wrong.words}”: ${say({ day: 'numeric', month: 'long' })} is a ${say({ weekday: 'long' })}.`, at: wrong.at });
  }
  return out;
};

export const wordCount = (text: string): number => {
  const plain = text.trim();
  if (!plain) return 0;
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) return [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(plain)].filter((s) => s.isWordLike).length;
  return plain.split(/\s+/).length;
};
