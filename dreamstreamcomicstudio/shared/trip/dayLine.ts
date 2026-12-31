// One day out as a line of time: when each stop starts, when to leave for the next one, and what does not fit. The
// server and the card read the same line, so an answer and its card never disagree.
//
// Every figure comes from what was given: times and lengths from the plan, ways from the map, hours as published. A
// stop with no time takes the end of the one before it plus the way, and is marked as worked out. A stop with no length
// has none here either.

import { openOn, type OpenDay } from './openingHours.js';

export interface LineStop {
  name: string;
  kind?: string;
  time?: string;
  durationMin?: number;
  booked?: boolean;
  hours?: string;
  way?: { minutes: number };
  transport?: { depart?: string; arrive?: string };
}

export type Clash =
  /** Booked, or it leaves by itself, and you get there later. */
  | { kind: 'late'; minutes: number }
  /** The stop before ends too late for the way here. */
  | { kind: 'tight'; minutes: number; way: number }
  | { kind: 'closed' }
  /** You are there before it opens, or between two openings. */
  | { kind: 'opens'; at: number }
  /** It shuts while you are there. */
  | { kind: 'shuts'; at: number; minutes: number }
  /** It is shut by the time you are there. */
  | { kind: 'shut'; at: number };

/** All times in minutes from midnight of the day; past 1440 is after midnight. */
export interface Slot {
  i: number;
  at: number | null;
  /** The time in the plan, before anybody ran late. */
  planned: number | null;
  /** When they are really there: later than `at` when a fixed time is missed. */
  there: number | null;
  /** The plan gives the time; otherwise it follows from the stop before. */
  given: boolean;
  /** When this stop ends, if its length is known. */
  until: number | null;
  /** When to leave here for the next stop. */
  leave: number | null;
  /** It does not wait: booked, or a departure. */
  fixed: boolean;
  open: OpenDay | null;
  clashes: Clash[];
}

/** "14:05", "2:05 PM", "9 am" as minutes from midnight. */
export const readClock = (text: string | undefined): number | null => {
  const m = /^\s*(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*$/i.exec(text ?? '');
  if (!m || (!m[2] && !m[3])) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3]) h = (h % 12) + (/^p/i.test(m[3]) ? 12 : 0);
  return h > 23 || min > 59 ? null : h * 60 + min;
};

/** Where somebody runs late: they leave stop `from` this many minutes later than planned; -1 is the start of the day. */
export interface Late {
  from: number;
  minutes: number;
}

const HALF_DAY = 720;
const lasting = (min: number | undefined): number | null => (typeof min === 'number' && min > 0 ? min : null);

export const dayLine = (stops: readonly LineStop[], opts: { date?: string; holiday?: boolean; late?: Late } = {}): Slot[] => {
  // The plan as it was written.
  const plan: { at: number | null; given: boolean; until: number | null; leave: number | null; fixed: boolean }[] = [];
  let last = -1;
  stops.forEach((s, i) => {
    let at = readClock(s.transport?.depart ?? s.time) ?? readClock(s.time);
    const given = at !== null;
    // "00:30" after "22:00" is the same night.
    if (at !== null && last - at > HALF_DAY) at += 1440;
    const before = plan[i - 1];
    if (at === null && before && before.until !== null) at = before.until + (s.way?.minutes ?? 0);
    let until = at !== null && lasting(s.durationMin) !== null ? at + lasting(s.durationMin)! : null;
    const arrives = readClock(s.transport?.arrive);
    if (at !== null && arrives !== null) until = arrives >= at % 1440 ? arrives + Math.floor(at / 1440) * 1440 : arrives + (Math.floor(at / 1440) + 1) * 1440;
    if (at !== null) last = at;
    plan.push({ at, given, until, leave: null, fixed: s.booked === true || !!readClock(s.transport?.depart) });
  });
  plan.forEach((p, i) => {
    const next = stops[i + 1];
    const then = plan[i + 1]?.at ?? null;
    if (next && then !== null) p.leave = then - (next.way?.minutes ?? 0);
  });

  const late = opts.late && opts.late.minutes > 0 ? opts.late : null;
  let free: number | null = null; // when the stop before is over, with the delay in it
  return stops.map((s, i): Slot => {
    const p = plan[i];
    const clashes: Clash[] = [];
    const way = s.way?.minutes ?? 0;
    const earliest: number | null = late && late.from === -1 && i === 0 && p.at !== null ? p.at + late.minutes : free === null ? null : free + way;
    let at = p.at;
    let there = p.at; // when they are really there
    if (p.at !== null && earliest !== null && earliest > p.at) {
      there = earliest;
      const minutes = Math.round(earliest - p.at);
      const moved = late !== null && i > late.from;
      if (p.fixed && moved) clashes.push({ kind: 'late', minutes });
      else if (moved) at = earliest;
      else clashes.push({ kind: 'tight', minutes, way });
    }
    const stay = p.at === null ? null : p.until !== null ? p.until - p.at : null;
    const until = there === null || stay === null ? null : s.transport?.depart ? p.until : there + stay;

    const open = openOn(s.hours, opts.date, opts.holiday);
    if (open && !s.transport) {
      if (!open.spans.length) clashes.push({ kind: 'closed' });
      else if (there !== null) {
        const t = there;
        const now = open.spans.find((o) => t >= o.from && t < o.to);
        const next = open.spans.find((o) => t < o.from);
        if (now) {
          if (until !== null && until > now.to) clashes.push({ kind: 'shuts', at: now.to, minutes: Math.round(until - now.to) });
        } else if (next) clashes.push({ kind: 'opens', at: next.from });
        else clashes.push({ kind: 'shut', at: open.spans[open.spans.length - 1].to });
      }
    }

    // What the next stop has to wait for. With no length given, the plan's own time to leave stands in for the end.
    const over = until ?? (p.leave !== null && p.at !== null && there !== null && late ? p.leave + (there - p.at) : null);
    free = late && i === late.from ? (p.until ?? p.leave ?? p.at ?? 0) + late.minutes : late && i < late.from ? p.until : over;
    return { i, at, planned: p.at, there, given: p.given, until, leave: null, fixed: p.fixed, open, clashes };
  }).map((slot, i, all) => {
    const next = all[i + 1];
    return next && next.at !== null ? { ...slot, leave: next.at - (stops[i + 1].way?.minutes ?? 0) } : slot;
  });
};

export interface Moment {
  state: 'before' | 'during' | 'over' | 'unknown';
  /** The stop somebody is at. */
  here: number | null;
  next: number | null;
}
/** Where in the day a minute lies. */
export const momentAt = (slots: readonly Slot[], minute: number): Moment => {
  const timed = slots.filter((s) => s.at !== null);
  if (!timed.length) return { state: 'unknown', here: null, next: null };
  const next = timed.find((s) => s.at! > minute);
  const here = [...timed].reverse().find((s) => s.at! <= minute);
  if (!here) return { state: 'before', here: null, next: next?.i ?? null };
  if (next) return { state: 'during', here: here.i, next: next.i };
  // With no length given, the last stop is taken to last two hours before the day is called over.
  return minute >= (here.until ?? here.at! + 120) ? { state: 'over', here: null, next: null } : { state: 'during', here: here.i, next: null };
};
