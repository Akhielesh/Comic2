// Scheduled releases (PUB-5; docs/features/publishing-releases.md § Out on Friday): the time a comic, an issue or a
// magazine comes out, in the words every surface uses, the zone maths behind the When chips, the .ics a reader adds to a
// calendar, and a series' rhythm. Pure: no network, no timers; every function takes `now` and the IANA zone it means.
//
// The time itself is an instant (epoch ms). Wall times ("Friday 6:00 pm in Europe/London") become instants through
// zonedEpoch, which is DST-safe: a wall time that a spring-forward skips moves forward by the gap, and one that a
// fall-back repeats takes the first of the two. Words are English chrome (owner decision 24) and are built from the wall
// parts here, never from a locale's formatter, so they read the same on every device and on the server.

/** How far ahead a release may be set: at least five minutes, at most sixty days (the SQL check allows 61). */
export const RELEASE_LIMITS = {
  minLeadMs: 5 * 60_000,
  maxLeadMs: 60 * 86_400_000
} as const;

/** The hour a day chip (and a Director ask without a time) releases at: 9 am. Tonight is 7 pm. */
export const DAY_HOUR = 9;
export const TONIGHT_HOUR = 19;

const MIN_PLAUSIBLE = Date.UTC(2020, 0, 1);
const MAX_PLAUSIBLE = Date.UTC(2100, 0, 1);

/** A stored release time, read: a finite epoch-ms number in a plausible range, else undefined. */
export const readReleaseAt = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= MIN_PLAUSIBLE && v <= MAX_PLAUSIBLE ? Math.round(v) : undefined;

/** True while a release time is still ahead (a teaser, not the comic). */
export const isUnreleased = (releaseAt: unknown, now: number): boolean => {
  const at = readReleaseAt(releaseAt);
  return at !== undefined && at > now;
};

/** Why a release time can't be used (or null when it can): in five minutes at the soonest, sixty days at the latest. */
export function checkReleaseAt(at: unknown, now: number): string | null {
  if (typeof at !== 'number' || !Number.isFinite(at)) return 'Pick a day and time to release it.';
  if (at < now + RELEASE_LIMITS.minLeadMs) return 'Pick a time at least five minutes from now, or release it now.';
  if (at > now + RELEASE_LIMITS.maxLeadMs) return 'Pick a time within the next 60 days.';
  return null;
}

// ── Zones ────────────────────────────────────────────────────────────────────

/** A wall-clock time in some zone (month 1..12; weekday 0 = Sunday). */
export interface Wall {
  y: number;
  m: number;
  d: number;
  h: number;
  min: number;
}

/** The zone as given when the runtime knows it, else 'UTC'. */
export const safeZone = (tz: unknown): string => {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
    return tz;
  } catch {
    return 'UTC';
  }
};

const fmtCache = new Map<string, Intl.DateTimeFormat>();
const wallFormat = (tz: string): Intl.DateTimeFormat => {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    fmtCache.set(tz, f);
  }
  return f;
};

/** The wall time of an instant in a zone. */
export function wallOf(at: number, tz: string): Wall & { s: number } {
  const parts = wallFormat(safeZone(tz)).formatToParts(new Date(at));
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const h = n('hour');
  return { y: n('year'), m: n('month'), d: n('day'), h: h === 24 ? 0 : h, min: n('minute'), s: n('second') };
}

/** The zone's offset from UTC at an instant (ms; Europe/London in summer: +3 600 000). */
export function offsetAt(at: number, tz: string): number {
  const w = wallOf(at, tz);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s) - Math.floor(at / 1000) * 1000;
}

const sameWall = (a: Wall, b: Wall) => a.y === b.y && a.m === b.m && a.d === b.d && a.h === b.h && a.min === b.min;

/**
 * The instant a wall time means in a zone. A wall time a spring-forward skips (02:30 in London on the last Sunday of
 * March) moves forward by the gap (03:30 BST); one a fall-back repeats (01:30 on the last Sunday of October) is the
 * first of the two (BST).
 */
export function zonedEpoch(w: Wall, tz: string): number {
  const zone = safeZone(tz);
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.h, w.min);
  const offsets = [...new Set([offsetAt(guess - 43_200_000, zone), offsetAt(guess + 43_200_000, zone), offsetAt(guess, zone)])];
  const valid = offsets.map((o) => guess - o).filter((t) => sameWall(wallOf(t, zone), w));
  if (valid.length) return Math.min(...valid);
  return guess - Math.min(...offsets);
}

/** The wall date `days` after `w`'s date (calendar days, any month length), keeping its time. */
export const addDays = (w: Wall, days: number): Wall => {
  const t = new Date(Date.UTC(w.y, w.m - 1, w.d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: w.h, min: w.min };
};
/** 0 = Sunday … 6 = Saturday, for a wall date. */
export const weekdayOf = (w: Pick<Wall, 'y' | 'm' | 'd'>): number => new Date(Date.UTC(w.y, w.m - 1, w.d)).getUTCDay();

// ── Words (English chrome) ───────────────────────────────────────────────────

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "6:00 pm", "9:30 am", "12:00 pm" (noon). */
export const timeWords = (w: Pick<Wall, 'h' | 'min'>): string => `${w.h % 12 || 12}:${String(w.min).padStart(2, '0')} ${w.h < 12 ? 'am' : 'pm'}`;
/** "Fri 5 Dec". */
export const dayShort = (w: Pick<Wall, 'y' | 'm' | 'd'>): string => `${WEEKDAYS_SHORT[weekdayOf(w)]} ${w.d} ${MONTHS_SHORT[w.m - 1]}`;
/** "Friday 5 December". */
export const dayLong = (w: Pick<Wall, 'y' | 'm' | 'd'>): string => `${WEEKDAYS[weekdayOf(w)]} ${w.d} ${MONTHS[w.m - 1]}`;

/** The zone's short name at an instant ("GMT", "PST", "GMT+5:30"); the UTC offset when the runtime has no name. */
export function zoneAbbr(at: number, tz: string): string {
  const zone = safeZone(tz);
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' }).formatToParts(new Date(at)).find((p) => p.type === 'timeZoneName')?.value;
    if (name) return name.replace(/\s+/g, ' ').trim();
  } catch {
    /* the offset below */
  }
  const off = Math.round(offsetAt(at, zone) / 60_000);
  const sign = off < 0 ? '-' : '+';
  const a = Math.abs(off);
  return off === 0 ? 'UTC' : `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
}

/** A zone as people say it: "Europe/London" → "London", "America/Argentina/Buenos_Aires" → "Buenos Aires". */
export const zonePlace = (tz: string): string => {
  const zone = safeZone(tz);
  if (zone === 'UTC') return 'UTC';
  return (zone.split('/').pop() || zone).replace(/_/g, ' ');
};

/** This device's IANA zone (UTC when it can't say): what the person's own times are read in. */
export const deviceZone = (): string => {
  try {
    return safeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return 'UTC';
  }
};

/** The Publish sheet's line under the chips: "Your time · Europe/London". */
export const zoneLine = (tz: string): string => `Your time · ${safeZone(tz)}`;

/** The footer button: "Schedule · Fri 5 Dec, 6:00 pm". */
export const scheduleButton = (at: number, tz: string): string => {
  const w = wallOf(at, tz);
  return `Schedule · ${dayShort(w)}, ${timeWords(w)}`;
};

/** The status words of a scheduled link: "Scheduled · Fri 5:00 pm" this week, "Scheduled · Fri 5 Dec, 5:00 pm" later. */
export const scheduledLine = (at: number, tz: string, now: number): string => {
  const w = wallOf(at, tz);
  const soon = at - now < 6.5 * 86_400_000;
  return `Scheduled · ${soon ? WEEKDAYS_SHORT[weekdayOf(w)] : `${dayShort(w)},`} ${timeWords(w)}`;
};

/** "Scheduled · Fri 5 Dec, 6:00 pm", always with the date (the published moment's heading). */
export const scheduledFull = (at: number, tz: string): string => {
  const w = wallOf(at, tz);
  return `Scheduled · ${dayShort(w)}, ${timeWords(w)}`;
};

/** The teaser page's line, in the reader's own zone: "Out Friday 5 December, 6:00 pm". */
export const outLine = (at: number, tz: string): string => {
  const w = wallOf(at, tz);
  return `Out ${dayLong(w)}, ${timeWords(w)}`;
};

/** "Out Fri 5 Dec" (the End card's next issue, the Coming soon shelf). */
export const outShort = (at: number, tz: string): string => `Out ${dayShort(wallOf(at, tz))}`;

/** "Arrives Fri 28 Nov" (a series page's upcoming issue). */
export const arrivesShort = (at: number, tz: string): string => `Arrives ${dayShort(wallOf(at, tz))}`;

/** The link-preview teaser card: "Out Fri 5 Dec · 6:00 pm GMT", in the owner's zone with its name. */
export const teaserLine = (at: number, tz: string): string => {
  const w = wallOf(at, tz);
  return `Out ${dayShort(w)} · ${timeWords(w)} ${zoneAbbr(at, tz)}`;
};

/** What a screen reader hears: "Friday 5 December at 6:00 pm, London time". */
export const spokenWhen = (at: number, tz: string): string => {
  const w = wallOf(at, tz);
  return `${dayLong(w)} at ${timeWords(w)}, ${zonePlace(tz)} time`;
};

/** "in 3 days", "in 5 hours", "in 12 minutes", "any moment now" (the teaser's countdown words). */
export const untilWords = (at: number, now: number): string => {
  const ms = at - now;
  if (ms <= 60_000) return 'any moment now';
  const mins = Math.round(ms / 60_000);
  if (mins < 60) return `in ${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(ms / 3_600_000);
  if (hours < 36) return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.round(ms / 86_400_000);
  return `in ${days} ${days === 1 ? 'day' : 'days'}`;
};

// ── A series' rhythm (suggests only) ─────────────────────────────────────────

export type RhythmEvery = 'week' | 'fortnight' | 'month';
export const RHYTHM_EVERY: readonly RhythmEvery[] = ['week', 'fortnight', 'month'];
/** How often a series comes out (a suggestion for the When chips and Release one a week; nothing runs on it). */
export interface SetRhythm {
  every: RhythmEvery;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  /** 0..23, in `tz`. */
  hour: number;
  /** The zone the hour is in (the person's when they set it). */
  tz?: string;
}

/** A stored rhythm, cleaned; null when malformed. */
export function normalizeRhythm(raw: unknown): SetRhythm | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!(RHYTHM_EVERY as readonly unknown[]).includes(r.every)) return null;
  if (typeof r.weekday !== 'number' || !Number.isInteger(r.weekday) || r.weekday < 0 || r.weekday > 6) return null;
  if (typeof r.hour !== 'number' || !Number.isInteger(r.hour) || r.hour < 0 || r.hour > 23) return null;
  const tz = typeof r.tz === 'string' && safeZone(r.tz) === r.tz ? r.tz : undefined;
  return { every: r.every as RhythmEvery, weekday: r.weekday, hour: r.hour, ...(tz ? { tz } : {}) };
}

/** "Weekly on Friday at 6:00 pm", "Every 2 weeks on Friday at 6:00 pm", "Monthly, the first Friday at 6:00 pm". */
export const rhythmWords = (r: SetRhythm): string => {
  const at = timeWords({ h: r.hour, min: 0 });
  const day = WEEKDAYS[r.weekday];
  return r.every === 'month' ? `Monthly, the first ${day} at ${at}` : `${r.every === 'week' ? 'Weekly' : 'Every 2 weeks'} on ${day} at ${at}`;
};

/** The first `weekday` of a month (1-based day). */
const firstWeekdayOf = (y: number, m: number, weekday: number): number => 1 + ((weekday - weekdayOf({ y, m, d: 1 }) + 7) % 7);

/** The next time a rhythm would release, at least five minutes ahead. */
export function nextRhythmSlot(r: SetRhythm, now: number, fallbackTz: string): number {
  const tz = safeZone(r.tz ?? fallbackTz);
  const today = wallOf(now, tz);
  const earliest = now + RELEASE_LIMITS.minLeadMs;
  if (r.every === 'month') {
    for (let k = 0; k < 3; k += 1) {
      const y = today.y + Math.floor((today.m - 1 + k) / 12);
      const m = ((today.m - 1 + k) % 12) + 1;
      const at = zonedEpoch({ y, m, d: firstWeekdayOf(y, m, r.weekday), h: r.hour, min: 0 }, tz);
      if (at >= earliest) return at;
    }
  }
  for (let k = 0; k < 8; k += 1) {
    const w = addDays({ ...today, h: r.hour, min: 0 }, k);
    if (weekdayOf(w) !== r.weekday) continue;
    const at = zonedEpoch(w, tz);
    if (at >= earliest) return at;
  }
  return zonedEpoch(addDays({ ...today, h: r.hour, min: 0 }, 7), tz);
}

/**
 * Release one a week: `count` release times, the first at the rhythm's next slot (or tomorrow at 9 am without one), then
 * one step apart (a week; two for a fortnightly series; the first weekday of each next month for a monthly one), each in
 * the zone's own wall time so a clock change never moves the hour. Times past the sixty-day limit are left out.
 */
export function rhythmSlots(r: SetRhythm | null, count: number, now: number, tz: string): number[] {
  const zone = safeZone(r?.tz ?? tz);
  const first = r ? nextRhythmSlot(r, now, zone) : zonedEpoch({ ...addDays(wallOf(now, zone), 1), h: DAY_HOUR, min: 0 }, zone);
  const out: number[] = [];
  let w: Wall = wallOf(first, zone);
  for (let i = 0; i < count; i += 1) {
    const at = i === 0 ? first : zonedEpoch(w, zone);
    if (checkReleaseAt(at, now)) break;
    out.push(at);
    if (r?.every === 'month') {
      const y = w.y + (w.m === 12 ? 1 : 0);
      const m = w.m === 12 ? 1 : w.m + 1;
      w = { y, m, d: firstWeekdayOf(y, m, r.weekday), h: w.h, min: w.min };
    } else w = addDays(w, r?.every === 'fortnight' ? 14 : 7);
  }
  return out;
}

// ── The When chips ───────────────────────────────────────────────────────────

export interface WhenChip {
  id: string;
  /** The chip's first line ("Tonight", "Sat", "Fri"). */
  label: string;
  /** Its second line ("7 pm", "6 Dec", "your usual day"). */
  sub?: string;
  /** null = Now. */
  at: number | null;
  /** What a screen reader hears. */
  spoken: string;
}

/**
 * The When chips: Now, the series' usual day (when it has a rhythm), Tonight 7 pm, Tomorrow 9 am, then the next days by
 * name and date (9 am), each at least five minutes ahead. Kids get Now and the day chips only (no Tonight, no times).
 */
export function releaseChips(now: number, tz: string, opts: { kids?: boolean; rhythm?: SetRhythm | null } = {}): WhenChip[] {
  const zone = safeZone(tz);
  const ok = (at: number) => !checkReleaseAt(at, now);
  const today = wallOf(now, zone);
  const chips: WhenChip[] = [{ id: 'now', label: 'Now', at: null, spoken: 'Release now' }];
  if (opts.rhythm) {
    const at = nextRhythmSlot(opts.rhythm, now, zone);
    const w = wallOf(at, zone);
    if (ok(at)) chips.push({ id: 'usual', label: WEEKDAYS_SHORT[weekdayOf(w)], sub: 'your usual day', at, spoken: `${spokenWhen(at, zone)}, your usual day` });
  }
  if (!opts.kids) {
    const at = zonedEpoch({ ...today, h: TONIGHT_HOUR, min: 0 }, zone);
    if (ok(at)) chips.push({ id: 'tonight', label: 'Tonight', sub: '7 pm', at, spoken: `Tonight at 7:00 pm, ${zonePlace(zone)} time` });
  }
  for (let k = 1; k <= 7; k += 1) {
    const w = { ...addDays(today, k), h: DAY_HOUR, min: 0 };
    const at = zonedEpoch(w, zone);
    if (!ok(at) || chips.some((c) => c.at === at)) continue;
    chips.push(
      k === 1
        ? { id: 'tomorrow', label: 'Tomorrow', sub: opts.kids ? WEEKDAYS_SHORT[weekdayOf(w)] : '9 am', at, spoken: spokenWhen(at, zone) }
        : { id: `day-${k}`, label: WEEKDAYS_SHORT[weekdayOf(w)], sub: `${w.d} ${MONTHS_SHORT[w.m - 1]}`, at, spoken: spokenWhen(at, zone) }
    );
  }
  return chips;
}

/** One day of the When step's small month preview; null cells pad the first and last week. */
export interface MonthCell {
  y: number;
  m: number;
  d: number;
}

/**
 * The month an instant falls in (in `tz`), as weeks of seven days starting on Sunday, with its title ("December 2026"):
 * the small calendar the When step shows from 768 px, marking today, the chosen day and the series' usual day.
 */
export function monthGrid(at: number, tz: string): { title: string; weeks: (MonthCell | null)[][] } {
  const w = wallOf(at, tz);
  const lead = weekdayOf({ y: w.y, m: w.m, d: 1 });
  const days = new Date(Date.UTC(w.y, w.m, 0)).getUTCDate();
  const cells: (MonthCell | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => ({ y: w.y, m: w.m, d: i + 1 }))];
  while (cells.length % 7) cells.push(null);
  const weeks: (MonthCell | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { title: `${MONTHS[w.m - 1]} ${w.y}`, weeks };
}

/** True when two wall dates are the same day. */
export const sameDay = (a: Pick<Wall, 'y' | 'm' | 'd'>, b: Pick<Wall, 'y' | 'm' | 'd'>): boolean => a.y === b.y && a.m === b.m && a.d === b.d;

/** The wall date and time of an instant as the native pickers want them ("2026-12-05", "18:00"). */
export const pickerValues = (at: number, tz: string): { date: string; time: string } => {
  const w = wallOf(at, tz);
  return { date: `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`, time: `${String(w.h).padStart(2, '0')}:${String(w.min).padStart(2, '0')}` };
};

/** The instant two native picker values mean in a zone, or null when they don't read as a date and time. */
export function fromPickers(date: string, time: string, tz: string): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  const t = /^(\d{2}):(\d{2})$/.exec(time || '');
  if (!d || !t) return null;
  const w: Wall = { y: Number(d[1]), m: Number(d[2]), d: Number(d[3]), h: Number(t[1]), min: Number(t[2]) };
  if (w.m < 1 || w.m > 12 || w.d < 1 || w.d > 31 || w.h > 23 || w.min > 59) return null;
  return zonedEpoch(w, tz);
}

// ── The Director's ask ───────────────────────────────────────────────────────

const PART_HOURS: Record<string, number> = { morning: 9, noon: 12, midday: 12, afternoon: 14, evening: 18, tonight: 19, night: 19 };

/**
 * A release time the Director reads off a plain ask ("sunday 09:00", "sunday morning", "tomorrow 6pm", "tonight",
 * "2026-12-14 18:30"), in the person's zone. A weekday is the next one (today's only when its time is still ahead); a
 * day without a time is 9 am (tonight 7 pm). Returns the instant, or the reason in words.
 */
export function resolveReleaseAsk(raw: unknown, now: number, tz: string): { at: number } | { error: string } {
  const text = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/\s+/g, ' ') : '';
  if (!text || text.length > 40) return { error: 'Say the day and time, like "sunday 09:00" or "tomorrow 6pm".' };
  const zone = safeZone(tz);
  const today = wallOf(now, zone);
  const m = /^(today|tonight|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d{4}-\d{2}-\d{2})(?:\s+(?:at\s+)?(.+))?$/.exec(text);
  if (!m) return { error: 'Say the day as today, tomorrow, a weekday or a date (2026-12-14).' };
  const [, day, timeRaw] = m;
  let h = day === 'tonight' ? TONIGHT_HOUR : DAY_HOUR;
  let min = 0;
  if (timeRaw) {
    const hm = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(timeRaw.trim());
    if (hm) {
      h = Number(hm[1]);
      min = hm[2] ? Number(hm[2]) : 0;
      if (hm[3]) {
        if (h < 1 || h > 12) return { error: 'That time doesn’t read right.' };
        h = (h % 12) + (hm[3] === 'pm' ? 12 : 0);
      }
      if (h > 23 || min > 59) return { error: 'That time doesn’t read right.' };
    } else if (PART_HOURS[timeRaw.trim()] !== undefined) h = PART_HOURS[timeRaw.trim()];
    else return { error: 'Say the time like 09:00, 6pm or morning.' };
  }
  let at: number;
  if (/^\d{4}-/.test(day)) {
    const [y, mo, d] = day.split('-').map(Number);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return { error: 'That date doesn’t read right.' };
    at = zonedEpoch({ y, m: mo, d, h, min }, zone);
  } else if (day === 'today' || day === 'tonight') at = zonedEpoch({ ...today, h, min }, zone);
  else if (day === 'tomorrow') at = zonedEpoch({ ...addDays(today, 1), h, min }, zone);
  else {
    const want = (WEEKDAYS as readonly string[]).map((x) => x.toLowerCase()).indexOf(day);
    let k = (want - weekdayOf(today) + 7) % 7;
    at = zonedEpoch({ ...addDays(today, k), h, min }, zone);
    if (at < now + RELEASE_LIMITS.minLeadMs) {
      k += 7;
      at = zonedEpoch({ ...addDays(today, k), h, min }, zone);
    }
  }
  const why = checkReleaseAt(at, now);
  return why ? { error: why } : { at };
}

// ── A calendar file, made on the device ──────────────────────────────────────

const icsStamp = (t: number): string => new Date(Math.floor(t / 1000) * 1000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
/** RFC 5545 §3.3.11 TEXT: backslash, semicolon, comma and line breaks escaped. */
export const icsText = (s: string): string =>
  String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');

/** RFC 5545 §3.1: lines longer than 75 octets fold (CRLF and one space), never inside a character. */
export function foldIcsLine(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of Array.from(line)) {
    const n = enc.encode(ch).length;
    const limit = out.length ? 74 : 75;
    if (bytes + n > limit) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/**
 * A one-event calendar file for a release (RFC 5545): every time in UTC (no zone tables needed), CRLF line ends, text
 * escaped and long lines folded. Made on the reader's device; nothing is sent anywhere.
 */
export function icsFor(e: { uid: string; title: string; url: string; at: number; now: number; minutes?: number; description?: string }): string {
  const end = e.at + Math.max(5, Math.min(240, e.minutes ?? 30)) * 60_000;
  const uid = `${String(e.uid).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64) || 'release'}@dreamstreamstudio.ai`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DreamStream Studio//Comic Studio//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${icsStamp(e.now)}`,
    `DTSTART:${icsStamp(e.at)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsText(`Out now: ${e.title}`)}`,
    `DESCRIPTION:${icsText(e.description ?? `Read it: ${e.url}`)}`,
    `URL:${e.url.replace(/[\r\n]/g, '')}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(e.title)}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ];
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

/** A calendar file's name: "moon-pirates-release.ics". */
export const icsFileName = (title: string): string =>
  `${
    String(title || 'release')
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase()
      .slice(0, 48) || 'release'
  }-release.ics`;

// ── Readers' lists ───────────────────────────────────────────────────────────

/** Members out by `now` (a set page's list as readers read it; the rest are coming). */
export const releasedMembers = <T extends { releaseAt?: number }>(members: readonly T[], now: number): T[] => members.filter((m) => !isUnreleased(m.releaseAt, now));
