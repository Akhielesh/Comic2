// Local days as YYYY-MM-DD strings, and the dates people type. Pure: the caller passes "today".

const pad = (n: number) => String(n).padStart(2, '0');

/** The local day of a moment. */
export const dayOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Noon of that day, so a daylight saving change never moves it. */
export const atNoon = (day: string): Date => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12);
};
export const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  return dayOf(atNoon(v)) === v;
};
export const makeDay = (y: number, m: number, d: number): string | null => {
  const s = `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
  return isDay(s) ? s : null;
};
export const addDays = (day: string, n: number): string => {
  const d = atNoon(day);
  d.setDate(d.getDate() + n);
  return dayOf(d);
};
export const daysBetween = (from: string, to: string): number => Math.round((atNoon(to).getTime() - atNoon(from).getTime()) / 86_400_000);
export const monthOf = (day: string): string => day.slice(0, 7);
export const daysInMonth = (month: string): number => {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};
export const addMonths = (month: string, n: number): string => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1, 12);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
/** The same day n months on; the 31st becomes the last day of a shorter month. */
export const sameDayMonths = (day: string, n: number, anchor = Number(day.slice(8))): string => {
  const month = addMonths(monthOf(day), n);
  return `${month}-${pad(Math.min(anchor, daysInMonth(month)))}`;
};
/** Monday = 0. */
export const weekdayOf = (day: string): number => (atNoon(day).getDay() + 6) % 7;
export const weekStart = (day: string): string => addDays(day, -weekdayOf(day));
export const weekOf = (day: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(weekStart(day), i));

const fmt = (day: string, o: Intl.DateTimeFormatOptions, locale?: string) => new Intl.DateTimeFormat(locale, o).format(atNoon(day));
export const shortDay = (day: string, locale?: string): string => fmt(day, { month: 'short', day: 'numeric' }, locale);
export const weekdayName = (day: string, width: 'short' | 'long' | 'narrow' = 'short', locale?: string): string => fmt(day, { weekday: width }, locale);
export const monthName = (month: string, locale?: string): string => fmt(`${month}-01`, { month: 'long' }, locale);
export const monthYear = (month: string, locale?: string): string => fmt(`${month}-01`, { month: 'long', year: 'numeric' }, locale);

/** "Today", "Tomorrow", "Friday" inside a week, else "Fri, Jan 3" (with the year when it is not this one). */
export const relativeDay = (day: string, today: string, locale?: string): string => {
  const n = daysBetween(today, day);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n > 1 && n < 7) return weekdayName(day, 'long', locale);
  const year = day.slice(0, 4) !== today.slice(0, 4) && Math.abs(daysBetween(today, day)) > 180;
  return fmt(day, { weekday: year ? undefined : 'short', month: 'short', day: 'numeric', year: year ? 'numeric' : undefined }, locale);
};
/** The same inside a sentence: "today", but still "Friday". */
export const dayWords = (day: string, today: string, locale?: string): string => {
  const w = relativeDay(day, today, locale);
  return Math.abs(daysBetween(today, day)) <= 1 ? w.toLowerCase() : w;
};
/** "in 12 days", "today", "3 days ago". */
export const inDays = (day: string, today: string): string => {
  const n = daysBetween(today, day);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
};
/** "9:30 AM" in the person's own clock. */
export const clock = (time: string, locale?: string): string => {
  const [h, m] = time.split(':').map(Number);
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(2026, 0, 1, h, m));
};

// ------------------------------------------------------- dates people type ------

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export const monthIndex = (word: string): number => {
  const w = word.toLowerCase().replace(/\.$/, '');
  if (w.length < 3) return -1;
  if (w === 'sept') return 8;
  return MONTHS.findIndex((m) => m === w || (w.length === 3 && m.startsWith(w)));
};
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const weekdayIndex = (word: string): number => {
  const w = word.toLowerCase().replace(/\.$/, '');
  if (w.length < 3) return -1;
  return WEEKDAYS.findIndex((d) => d === w || (['mon', 'tue', 'tues', 'wed', 'thu', 'thur', 'thurs', 'fri', 'sat', 'sun'].includes(w) && d.startsWith(w)));
};

export interface FoundDate {
  day: string;
  /** Where it sits in the text, so the rest can be used as the title. */
  start: number;
  end: number;
  /** The text carried its own year. */
  hasYear: boolean;
}

export interface DateOptions {
  today: string;
  /** For 03/04: which comes first. Left out, it is the way this device writes dates. */
  order?: 'mdy' | 'dmy';
  /** Without a year: pick the next one ('future', the default), the last one ('past') or the nearest. */
  lean?: 'future' | 'past' | 'near';
  /** The year the document says it is about, for dates written without one. */
  year?: number;
}

const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';

const withYear = (m: number, d: number, o: DateOptions): string | null => {
  if (o.year) return makeDay(o.year, m, d);
  const y = Number(o.today.slice(0, 4));
  const options = [y - 1, y, y + 1].map((yy) => makeDay(yy, m, d)).filter((s): s is string => !!s);
  if (!options.length) return null;
  const near = (list: string[]) => list.sort((a, b) => Math.abs(daysBetween(o.today, a)) - Math.abs(daysBetween(o.today, b)))[0];
  if (o.lean === 'near') return near(options);
  if (o.lean === 'past') return near(options.filter((s) => s <= o.today)) ?? near(options);
  // "Dec 3" typed on Dec 28 means the one just gone only when it is very recent; a plan means the next one.
  return near(options.filter((s) => daysBetween(o.today, s) >= -14)) ?? near(options);
};
const fullYear = (y: string): number => (y.length === 2 ? 2000 + Number(y) : Number(y));

/** Which comes first in 03/04 where this device is set: the 3rd of April in most of the world, March 4 in the US. */
export const deviceOrder = (locale?: string): 'mdy' | 'dmy' => {
  try {
    const parts = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(2027, 2, 4, 12)).map((p) => p.type);
    return parts.indexOf('day') < parts.indexOf('month') ? 'dmy' : 'mdy';
  } catch {
    return 'mdy';
  }
};

/** The first date in a piece of text, in the ways people write one. Null when there is none: never a guess. */
export const findDate = (text: string, o: DateOptions): FoundDate | null => {
  const hits: FoundDate[] = [];
  const add = (m: RegExpExecArray | null, day: string | null, hasYear: boolean) => {
    if (m && day) hits.push({ day, start: m.index, end: m.index + m[0].length, hasYear });
  };
  let m = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text);
  add(m, m && makeDay(+m[1], +m[2], +m[3]), true);
  // The optional weekday in front belongs to the date, so it never ends up in the title.
  const WD = '(?:\\b(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\\.?,?\\s+(?:the\\s+)?)?';
  m = new RegExp(`${WD}\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+(${MON})(?:,?[\\s-]+(\\d{4}|'?\\d{2}(?![:\\d]))\\b)?`, 'i').exec(text);
  if (m) {
    const mon = monthIndex(m[2]) + 1;
    const y = m[3]?.replace("'", '');
    add(m, y ? makeDay(fullYear(y), mon, +m[1]) : withYear(mon, +m[1], o), !!y);
  }
  m = new RegExp(`${WD}\\b(${MON})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)(?:,?\\s+(\\d{4})\\b)?`, 'i').exec(text);
  if (m) {
    const mon = monthIndex(m[1]) + 1;
    add(m, m[3] ? makeDay(+m[3], mon, +m[2]) : withYear(mon, +m[2], o), !!m[3]);
  }
  // The first one that is a date: in "4.50 on 05/12" the price comes before it.
  for (const n of text.matchAll(/\b(\d{1,2})([/.])(\d{1,2})(?:\2(\d{4}|\d{2}))?\b/g)) {
    // "12.50" is money, not the 12th of the 50th; a dotted date needs its year.
    if (n[2] === '.' && !n[4]) continue;
    const a = +n[1];
    const b = +n[3];
    // Dates with dots are written day first everywhere they are used.
    const dmy = a > 12 || (b <= 12 && (n[2] === '.' || (o.order ?? deviceOrder()) === 'dmy'));
    const [mon, d] = dmy ? [b, a] : [a, b];
    const day = n[4] ? makeDay(fullYear(n[4]), mon, d) : withYear(mon, d, o);
    if (!day) continue;
    add(n, day, !!n[4]);
    break;
  }
  m = /\b(today|tonight|tomorrow|yesterday)\b/i.exec(text);
  if (m) {
    const n = { today: 0, tonight: 0, tomorrow: 1, yesterday: -1 }[m[1].toLowerCase() as 'today'];
    add(m, addDays(o.today, n), true);
  }
  m = /\bin\s+(\d{1,3})\s+(day|week)s?\b/i.exec(text);
  if (m) add(m, addDays(o.today, +m[1] * (m[2].toLowerCase() === 'week' ? 7 : 1)), true);
  if (!hits.length) {
    m = /\b(?:(next|last|on|by|this)\s+)?(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\b/i.exec(text);
    if (m) {
      const word = m[0].trim().split(/\s+/).pop() ?? '';
      const wd = weekdayIndex(word);
      if (wd >= 0) {
        const back = m[1]?.toLowerCase() === 'last' || (o.lean === 'past' && m[1]?.toLowerCase() !== 'next');
        const now = weekdayOf(o.today);
        const ahead = (wd - now + 7) % 7;
        const n = back ? -((now - wd + 7) % 7 || (m[1] ? 7 : 0)) : ahead || (m[1]?.toLowerCase() === 'next' ? 7 : 0);
        add(m, addDays(o.today, n), true);
      }
    }
  }
  return hits.sort((a, b) => a.start - b.start || b.end - a.end)[0] ?? null;
};

export interface FoundTime { time: string; start: number; end: number; endTime?: string }

/** The first clock time: "9:30", "9.30pm", "9am", "14:00-16:00", "1430 hrs". */
export const findTime = (text: string): FoundTime | null => {
  const re = /\b(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?:\s*(?:-|to|until)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.))?|\b([01]?\d|2[0-3])[:h]([0-5]\d)(?::[0-5]\d)?(?:\s*(?:-|to|until)\s*([01]?\d|2[0-3])[:h]([0-5]\d))?\b/i;
  const dashed = text.replace(/[\u2013\u2014]/g, '-');
  const m = re.exec(dashed);
  if (!m) return null;
  const to24 = (h: string, min: string | undefined, half: string): string | null => {
    const n = Number(h);
    if (n < 1 || n > 12) return null;
    const pm = /^p/i.test(half);
    return `${pad((n % 12) + (pm ? 12 : 0))}:${min ?? '00'}`;
  };
  const time = m[3] ? to24(m[1], m[2], m[3]) : `${pad(+m[7])}:${m[8]}`;
  if (!time) return null;
  const endTime = m[6] ? to24(m[4], m[5], m[6]) : m[9] ? `${pad(+m[9])}:${m[10]}` : null;
  return { time, start: m.index, end: m.index + m[0].length, ...(endTime ? { endTime } : {}) };
};

/** The text with the found pieces cut out and its edges tidied: what is left is the title. */
export const without = (text: string, spans: ({ start: number; end: number } | null | undefined)[]): string => {
  const cut = spans.filter((s): s is { start: number; end: number } => !!s).sort((a, b) => b.start - a.start);
  let out = text;
  for (const s of cut) out = `${out.slice(0, s.start)} ${out.slice(s.end)}`;
  return out
    .replace(/\s+/g, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/^[\s,;:.|\u2022*\-\u2013\u2014]+|[\s,;:|\-\u2013\u2014]+$/g, '')
    .replace(/\s+(?:on|at|by|due|from|the)$/i, '')
    .replace(/^(?:on|at|by|due)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
};
