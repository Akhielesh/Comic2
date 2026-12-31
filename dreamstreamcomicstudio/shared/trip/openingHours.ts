// Published opening hours in the OpenStreetMap form ("Tu-Su 12:00-22:00; PH off"), read for one day.
//
// Only the simple forms are read: days, times, "off", "24/7" and a holiday rule. Months, seasons, sunrise and "by
// appointment" give null. A wrong "open" sends a person across a city, so nothing is guessed.

/** Minutes from midnight. `to` may pass 1440: open until after midnight. */
export interface OpenSpan {
  from: number;
  to: number;
}
export interface OpenWeek {
  /** Monday first. An empty list is a closed day. */
  days: OpenSpan[][];
  /** What the source says for public holidays; absent when it says nothing. */
  holiday?: OpenSpan[];
}

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)';
const RULE = new RegExp(`^(${DAY}(?:-${DAY})?(?:\\s*,\\s*${DAY}(?:-${DAY})?)*)?[\\s:]*(.*)$`);
const NEXT_RULE = new RegExp(`(\\d|off|closed)\\s*,\\s*(?=${DAY})`, 'g');
const TIME = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/;

const daysOf = (text: string): { days: number[]; holiday: boolean } | null => {
  const days: number[] = [];
  let holiday = false;
  for (const part of text.split(',').map((p) => p.trim())) {
    if (part === 'PH') {
      holiday = true;
      continue;
    }
    const [a, b] = part.split('-');
    const from = DAYS.indexOf(a);
    const to = b === undefined ? from : DAYS.indexOf(b);
    if (from < 0 || to < 0) return null;
    // "Sa-Mo" runs over the end of the week.
    for (let i = from; ; i = (i + 1) % 7) {
      days.push(i);
      if (i === to) break;
    }
  }
  return { days, holiday };
};

const spansOf = (text: string): OpenSpan[] | null => {
  if (/^(?:off|closed)$/i.test(text)) return [];
  if (text === '24/7') return [{ from: 0, to: 1440 }];
  const out: OpenSpan[] = [];
  for (const part of text.split(',').map((p) => p.trim())) {
    const m = TIME.exec(part);
    if (!m) return null;
    const [h1, m1, h2, m2] = m.slice(1).map(Number);
    if (h1 > 24 || h2 > 48 || m1 > 59 || m2 > 59) return null;
    const from = h1 * 60 + m1;
    const to = h2 * 60 + m2;
    out.push({ from, to: to <= from ? to + 1440 : to });
  }
  return out.length ? out.sort((a, b) => a.from - b.from) : null;
};

const LONG_DAY = /\b(?:(mo)n(?:days?)?|(tu)e(?:s(?:days?)?)?|(we)d(?:nesdays?)?|(th)u(?:r(?:s(?:days?)?)?)?|(fr)i(?:days?)?|(sa)t(?:urdays?)?|(su)n(?:days?)?)\b\.?/gi;
/** "M" beside a dash, a comma or a time is a day; the "M" of "9AM" and "10:00 M" is not. */
const LETTER_DAY = /(?<![\w:])([MWF])(?=\s*[-,]|\s+(?:\d|off\b|closed\b))|(?<=(?:Mo|Tu|We|Th|Fr|Sa|Su|M|W|F)\s*[-,]\s*)([MWF])\b/g;
const HALF_CLOCK = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b\.?/gi;
/** "1:00-5:00PM", "8:30-11:30AM": one half for two times, and nobody can say for certain what the first one means. */
const HALF_SAID = /(?<![\d:])\d{1,2}(?::\d{2})?\s*-\s*\d{1,2}(?::\d{2})?\s*[ap]\.?m\b|(?<![a-z])[ap]\.?m\b\.?\s*-\s*\d{1,2}(?::\d{2})?(?!\s*[ap]\.?m\b)(?![\d:])/i;
/** "5:00-midnight": in the morning or in the evening. */
const TO_MIDNIGHT = /(?<![\d:])[1-9](?::\d{2})?\s*-\s*midnight\b/i;
/** "9:00-5:00" is nine to five by a clock of twelve hours, and nothing in it says so. */
const HALF_MISSING = /(?<![\d:])(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})(?![\d:])(?!\s*[ap]\.?m\b)/gi;
const inDoubt = (text: string): boolean => {
  if (HALF_SAID.test(text) || TO_MIDNIGHT.test(text)) return true;
  const plain = middayAsTime(text);
  // One half said anywhere: then the times without one are by the same clock of twelve hours.
  const halves = new RegExp(HALF_CLOCK.source, 'i').test(plain);
  let before: { ends: number; short: boolean; at: number } | null = null;
  return [...plain.matchAll(HALF_MISSING)].some((m) => {
    const [h1, m1, h2, m2] = m.slice(1);
    const [from, to] = [Number(h1) * 60 + Number(m1), Number(h2) * 60 + Number(m2)];
    // A map writes "10:00-02:00" with two figures and means the night.
    const short = h1.length === 1 || h2.length === 1;
    const twelve = from >= 60 && to >= 60 && Number(h1) <= 12 && Number(h2) <= 12;
    // "9:00-12:00, 1:00-5:00": nobody opens again before they have closed.
    const again = before && /^\s*(?:,|&|and)\s*$/i.test(plain.slice(before.at, m.index)) && from < before.ends;
    const doubt = twelve && ((short && (to <= from || halves)) || (!!again && (short || before!.short)));
    before = { ends: to, short, at: m.index + m[0].length };
    return doubt;
  });
};
const middayAsTime = (text: string): string => text.replace(/\bnoon\b/gi, '12:00').replace(/-\s*midnight\b/gi, '-24:00');
/**
 * The same form out of what travel guides write: "Daily 10:00-16:00", "M-F 9AM-5PM", "10:00-18:00 daily". Only words that
 * mean one thing are changed; what is left over is still refused below.
 */
const inMapForm = (text: string): string =>
  middayAsTime(text)
    .replace(HALF_CLOCK, (all, h: string, m: string | undefined, half: string) => (Number(h) < 1 || Number(h) > 12 ? all : `${String((Number(h) % 12) + (/p/i.test(half) ? 12 : 0)).padStart(2, '0')}:${m ?? '00'}`))
    .replace(LONG_DAY, (all) => all[0].toUpperCase() + all[1].toLowerCase())
    .replace(LETTER_DAY, (all) => ({ M: 'Mo', W: 'We', F: 'Fr' })[all] ?? all)
    .replace(/^(?:daily|every day)\b:?/i, 'Mo-Su').replace(/^([\d:,\s-]+?|24 hours),?\s+(?:daily|every day)$/i, 'Mo-Su $1')
    .replace(/\b(?:24 hours|24h)$/i, '24/7');

/** The week a published text describes, or null when it says more than days and times. */
export const readOpenWeek = (raw: string | undefined): OpenWeek | null => {
  const words = raw?.trim().replace(/\.$/, '').replace(/[–—]/g, '-') ?? '';
  if (inDoubt(words)) return null;
  const text = inMapForm(words);
  if (!text) return null;
  // "Mo-Fr 09:00-17:00, Sa 10:00-14:00": a comma before a day starts another rule, as a semicolon does.
  const rules = text.replace(NEXT_RULE, '$1;').split(';').map((r) => r.trim()).filter(Boolean);
  const week: OpenWeek = { days: DAYS.map(() => []) };
  let said = false;
  for (const rule of rules) {
    const m = RULE.exec(rule);
    const spans = m && spansOf(m[2].trim());
    const on = m && (m[1] ? daysOf(m[1]) : { days: DAYS.map((_, i) => i), holiday: false });
    if (!spans || !on) return null;
    // A later rule replaces an earlier one for its days.
    for (const d of on.days) week.days[d] = spans;
    if (on.holiday) week.holiday = spans;
    said ||= on.days.length > 0;
  }
  return said ? week : null;
};

export interface OpenDay {
  spans: OpenSpan[];
  /** A public holiday the source says nothing about: the weekday's hours may not hold. */
  unsure?: true;
}
/** One day (YYYY-MM-DD) of a week that was read. */
export const openInWeek = (week: OpenWeek, date: string, holiday = false): OpenDay => {
  if (holiday && week.holiday) return { spans: week.holiday };
  const spans = week.days[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7];
  return holiday ? { spans, unsure: true } : { spans };
};
/** When it is open on a day (YYYY-MM-DD), or null when the text cannot be read or no day is known. */
export const openOn = (raw: string | undefined, date: string | undefined, holiday = false): OpenDay | null => {
  const week = readOpenWeek(raw);
  return week && date && !Number.isNaN(Date.parse(`${date}T12:00:00Z`)) ? openInWeek(week, date, holiday) : null;
};
