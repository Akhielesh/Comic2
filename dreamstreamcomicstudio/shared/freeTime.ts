// Free time in a calendar — one implementation for the server tool (calendar_find_free_time) and
// the calendar widget's "Free time" overlay, so the AI and the UI never disagree about when the
// person is free.
//
// Time-zone honest: working hours are WALL-CLOCK hours in the calendar's own IANA zone (9:00–18:00
// in New York stays 9–6 across a DST change), computed with Intl only (no tz library).

export interface BusyEvent {
  start?: string | null;
  end?: string | null;
  allDay?: boolean;
  title?: string;
  /** The person's own RSVP; a declined event doesn't block time. */
  responseStatus?: string | null;
  status?: string | null;
}

export interface FreeSlot {
  /** ISO 8601 (UTC). */
  start: string;
  end: string;
  minutes: number;
}

export interface FreeTimeOptions {
  /** IANA zone of the calendar (default: UTC). */
  timeZone?: string;
  /** Window to search (ms epoch). */
  from: number;
  to: number;
  /** Working day, wall clock "HH:MM" (default 09:00–18:00). */
  dayStart?: string;
  dayEnd?: string;
  /** Shortest useful slot (default 30 min). */
  minMinutes?: number;
  /** Skip Saturdays and Sundays (default true). */
  weekdaysOnly?: boolean;
  /** Breathing room kept free around each busy event, in minutes (default 0). */
  bufferMinutes?: number;
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/** Offset (ms) of `tz` from UTC at instant `t`: local wall time − UTC. */
const tzOffsetMs = (t: number, tz: string): number => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).formatToParts(new Date(t));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
    return asUtc - Math.floor(t / 1000) * 1000;
  } catch {
    return 0;
  }
};

/** The UTC instant of wall-clock `y-m-d hh:mm` in `tz` (DST-safe: one correction pass). */
export const zonedToUtc = (y: number, m: number, d: number, hh: number, mm: number, tz: string): number => {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = guess - tzOffsetMs(guess, tz);
  const second = guess - tzOffsetMs(first, tz);
  return second;
};

/** The wall-clock date (and weekday, 0 = Sunday) of instant `t` in `tz`. */
export const zonedDate = (t: number, tz: string): { y: number; m: number; d: number; weekday: number } => {
  const local = new Date(t + tzOffsetMs(t, tz));
  return { y: local.getUTCFullYear(), m: local.getUTCMonth() + 1, d: local.getUTCDate(), weekday: local.getUTCDay() };
};

const parseHm = (hm: string | undefined, fallback: [number, number]): [number, number] => {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hm || '').trim());
  if (!m) return fallback;
  const h = Math.min(23, Number(m[1]));
  const mi = Math.min(59, Number(m[2]));
  return [h, mi];
};

const OUT_OF_OFFICE = /\b(out of office|ooo|vacation|holiday|pto|leave|off work|day off|travel(?:ling|ing)?)\b/i;

/** Busy [start, end) intervals in ms, merged. Declined/cancelled events don't count; all-day ones only when they read as time off. */
export const busyIntervals = (events: BusyEvent[], bufferMinutes = 0, timeZone = 'UTC'): [number, number][] => {
  const pad = Math.max(0, bufferMinutes) * MIN;
  const raw: [number, number][] = [];
  // A date-only value ("2026-12-04", how all-day events come) is midnight in the CALENDAR's zone.
  const at = (v: string): number => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
    return m ? zonedToUtc(Number(m[1]), Number(m[2]), Number(m[3]), 0, 0, timeZone) : Date.parse(v);
  };
  for (const e of events) {
    if (!e?.start) continue;
    if (e.status === 'cancelled' || e.responseStatus === 'declined') continue;
    if (e.allDay && !OUT_OF_OFFICE.test(e.title || '')) continue;
    const s = at(e.start);
    let en = e.end ? at(e.end) : NaN;
    if (!Number.isFinite(s)) continue;
    if (!Number.isFinite(en) || en <= s) en = e.allDay ? s + DAY : s + 30 * MIN;
    raw.push([s - pad, en + pad]);
  }
  raw.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const iv of raw) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else merged.push([iv[0], iv[1]]);
  }
  return merged;
};

/** Free slots inside working hours across [from, to), earliest first. */
export const findFreeSlots = (events: BusyEvent[], opts: FreeTimeOptions): FreeSlot[] => {
  const tz = opts.timeZone || 'UTC';
  const [sh, sm] = parseHm(opts.dayStart, [9, 0]);
  const [eh, em] = parseHm(opts.dayEnd, [18, 0]);
  const minMs = Math.max(5, opts.minMinutes ?? 30) * MIN;
  const weekdaysOnly = opts.weekdaysOnly !== false;
  const busy = busyIntervals(events, opts.bufferMinutes ?? 0, tz);
  // Start from the next quarter hour so a slot never begins in the past.
  const from = Math.ceil(opts.from / (15 * MIN)) * (15 * MIN);
  const to = opts.to;
  const slots: FreeSlot[] = [];
  const seenDays = new Set<string>();
  for (let t = from; t < to + DAY && slots.length < 200; t += DAY / 2) {
    const { y, m, d, weekday } = zonedDate(t, tz);
    const dayKey = `${y}-${m}-${d}`;
    if (seenDays.has(dayKey)) continue;
    seenDays.add(dayKey);
    if (weekdaysOnly && (weekday === 0 || weekday === 6)) continue;
    let cursor = Math.max(zonedToUtc(y, m, d, sh, sm, tz), from);
    const dayEnd = Math.min(zonedToUtc(y, m, d, eh, em, tz), to);
    if (dayEnd - cursor < minMs) continue;
    for (const [bs, be] of busy) {
      if (be <= cursor) continue;
      if (bs >= dayEnd) break;
      if (bs - cursor >= minMs) slots.push({ start: new Date(cursor).toISOString(), end: new Date(bs).toISOString(), minutes: Math.round((bs - cursor) / MIN) });
      cursor = Math.max(cursor, be);
      if (cursor >= dayEnd) break;
    }
    if (dayEnd - cursor >= minMs) slots.push({ start: new Date(cursor).toISOString(), end: new Date(dayEnd).toISOString(), minutes: Math.round((dayEnd - cursor) / MIN) });
  }
  return slots;
};

/**
 * Reconcile slots found earlier against the calendar as it is NOW: subtract every busy interval, so
 * a slot that was just booked (or partly booked) stops being offered. Pieces shorter than
 * `minMinutes` (default 15) are dropped.
 */
export const subtractBusy = (
  slots: { start: string; end: string }[],
  events: BusyEvent[],
  opts: { timeZone?: string; minMinutes?: number } = {}
): FreeSlot[] => {
  const busy = busyIntervals(events, 0, opts.timeZone || 'UTC');
  const minMs = Math.max(5, opts.minMinutes ?? 15) * MIN;
  const out: FreeSlot[] = [];
  const push = (a: number, b: number) => out.push({ start: new Date(a).toISOString(), end: new Date(b).toISOString(), minutes: Math.round((b - a) / MIN) });
  for (const slot of slots) {
    let cursor = Date.parse(slot.start);
    const end = Date.parse(slot.end);
    if (!Number.isFinite(cursor) || !Number.isFinite(end) || end <= cursor) continue;
    for (const [bs, be] of busy) {
      if (be <= cursor) continue;
      if (bs >= end) break;
      if (bs - cursor >= minMs) push(cursor, bs);
      cursor = Math.max(cursor, be);
      if (cursor >= end) break;
    }
    if (end - cursor >= minMs) push(cursor, end);
  }
  return out;
};

/** "Tue, Dec 8 · 2:00 PM – 5:00 PM (3h)" in the calendar's zone. */
export const describeSlot = (slot: FreeSlot, tz?: string, locale = 'en-US'): string => {
  const opt = tz ? { timeZone: tz } : {};
  const s = new Date(slot.start);
  const e = new Date(slot.end);
  try {
    const day = s.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', ...opt });
    const st = s.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', ...opt });
    const et = e.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', ...opt });
    const h = Math.floor(slot.minutes / 60);
    const mi = slot.minutes % 60;
    const len = h && mi ? `${h}h ${mi}m` : h ? `${h}h` : `${mi}m`;
    return `${day} · ${st} – ${et} (${len})`;
  } catch {
    return `${slot.start} – ${slot.end}`;
  }
};
