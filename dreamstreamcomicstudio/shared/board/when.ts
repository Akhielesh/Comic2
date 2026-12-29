// Days and times in the words a person would use. A plain day (YYYY-MM-DD) and a time with no zone mean that
// calendar day wherever the person is; only a time with a zone is moved to theirs.

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
const DAY_MS = 86_400_000;

const pad = (n: number) => String(n).padStart(2, '0');

const localDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The calendar day of a date or time, or null when it is not one. */
export const dayOf = (at: string | Date | null | undefined): string | null => {
  if (!at) return null;
  if (at instanceof Date) return Number.isNaN(at.getTime()) ? null : localDay(at);
  const s = at.trim();
  if (DAY_RE.test(s) || LOCAL_TIME_RE.test(s)) {
    const day = s.slice(0, 10);
    return Number.isNaN(Date.parse(`${day}T00:00:00Z`)) ? null : day;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : localDay(d);
};

/** Whole days from `from` to `to` (negative when `to` is earlier). Both are calendar days. */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The instant of a date or time, for ordering. A plain day is its local midnight. */
export const instantOf = (at: string): number => {
  const s = at.trim();
  return new Date(DAY_RE.test(s) ? `${s}T00:00:00` : s.replace(' ', 'T')).getTime();
};

export const hasTime = (at: string): boolean => !DAY_RE.test(at.trim());

const asUtc = (day: string) => new Date(`${day}T00:00:00Z`);
const weekday = (day: string) => asUtc(day).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
const dayMonth = (day: string, withYear: boolean) =>
  asUtc(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC', ...(withYear ? { year: 'numeric' } : {}) });

/** "30 December", for words that are kept and read later. */
export const sayDate = (day: string): string => dayMonth(day, false);

/** "today", "tomorrow", "Friday", "14 March". */
export const sayDay = (day: string, today: string): string => {
  const n = daysBetween(today, day);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  if (n > 1 && n < 7) return weekday(day);
  if (n < -1 && n > -7) return `last ${weekday(day)}`;
  return dayMonth(day, Math.abs(n) > 300);
};

/** sayDay with "on" where a sentence needs it: "on Friday", "tomorrow", "on 14 March". */
export const onDay = (day: string, today: string): string => {
  const word = sayDay(day, today);
  return /^(today|tomorrow|yesterday|last )/.test(word) ? word : `on ${word}`;
};

/** "in 12 days", "tomorrow", "today". */
export const sayIn = (day: string, today: string): string => {
  const n = daysBetween(today, day);
  if (n > 1) return `in ${n} days`;
  return n < -1 ? `${-n} days ago` : sayDay(day, today);
};

/** The moment of an earlier visit, to compare with: "earlier today", "yesterday", "Tuesday", "3 March". */
export const saySince = (at: string, now: Date): string => {
  const day = dayOf(at);
  const today = dayOf(now)!;
  if (!day) return 'your last visit';
  const n = daysBetween(day, today);
  if (n <= 0) return 'earlier today';
  if (n === 1) return 'yesterday';
  return n < 7 ? weekday(day) : dayMonth(day, n > 300);
};

/** "2:05 PM" or "14:05", as the person's own clock shows it. Empty for a plain day. */
export const sayTime = (at: string): string => {
  if (!hasTime(at)) return '';
  const d = new Date(instantOf(at));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:uary|ruary|ch|il|e|y|ust|t|tember|ober|ember)?\\b\\.?';

const realDay = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m, d));
  return t.getUTCMonth() === m && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

/**
 * The days a board's name states: "Lisbon, 14 to 20 March", "Tokyo Mar 28 - Apr 4", "Porto 2027-05-02". The year is the
 * one written, else the next time that day comes round (a trip that ended in the last two months still counts as this one).
 * Null when the words hold no day.
 */
export const daysInText = (text: string, now: Date): { start: string; end?: string } | null => {
  const iso = [...text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)].map((m) => m[0]);
  if (iso.length) return { start: iso[0], ...(iso[1] && iso[1] >= iso[0] ? { end: iso[1] } : {}) };
  const t = text.toLowerCase();
  const sep = '\\s*(?:-|–|to|until|through)\\s*';
  const num = '(\\d{1,2})(?:st|nd|rd|th)?';
  const forms: [RegExp, (m: RegExpMatchArray) => [number, number, number?, number?]][] = [
    [new RegExp(`\\b${num}\\s+${MONTH}${sep}${num}\\s+${MONTH}`), (m) => [+m[1], MONTHS.indexOf(m[2]), +m[3], MONTHS.indexOf(m[4])]],
    [new RegExp(`\\b${MONTH}\\s+${num}${sep}${MONTH}\\s+${num}`), (m) => [+m[2], MONTHS.indexOf(m[1]), +m[4], MONTHS.indexOf(m[3])]],
    [new RegExp(`\\b${num}${sep}${num}\\s+${MONTH}`), (m) => [+m[1], MONTHS.indexOf(m[3]), +m[2], MONTHS.indexOf(m[3])]],
    [new RegExp(`\\b${MONTH}\\s+${num}${sep}${num}\\b`), (m) => [+m[2], MONTHS.indexOf(m[1]), +m[3], MONTHS.indexOf(m[1])]],
    [new RegExp(`\\b${num}\\s+${MONTH}`), (m) => [+m[1], MONTHS.indexOf(m[2])]],
    [new RegExp(`\\b${MONTH}\\s+${num}\\b`), (m) => [+m[2], MONTHS.indexOf(m[1])]]
  ];
  const today = dayOf(now)!;
  const written = t.match(/\b(20\d{2})\b/);
  for (const [re, read] of forms) {
    const m = t.match(re);
    if (!m) continue;
    const [d1, m1, d2, m2] = read(m);
    let year = written ? +written[1] : now.getFullYear();
    let start = realDay(year, m1, d1);
    if (!start) return null;
    if (!written && daysBetween(today, start) < -60) start = realDay(++year, m1, d1);
    if (!start) return null;
    if (d2 === undefined || m2 === undefined) return { start };
    const end = realDay(m2 < m1 ? year + 1 : year, m2, d2);
    return { start, ...(end && end >= start ? { end } : {}) };
  }
  return null;
};
