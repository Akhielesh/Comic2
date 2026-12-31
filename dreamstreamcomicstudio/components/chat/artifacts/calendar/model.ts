// A calendar as days and minutes: what stands on a day, what comes next, what lies on top of what, when to leave, and
// what is free. Pure, so the card, the draft and their tests read a day the same way. Times are the reader's own.
import type { CalendarEventView } from '../../../../apiTypes';
import { formatClock } from '../../trip/format';

export const MIN = 60_000;

export interface Plan {
  id: string;
  ev: CalendarEventView;
  title: string;
  /** ms. A plan of whole days runs from midnight to midnight here, wherever the calendar is. */
  start: number;
  end: number;
  allDay: boolean;
  /** Turned down: it stands in the calendar and takes no time. */
  no: boolean;
  /** Not answered, or answered with "maybe". */
  open: boolean;
  /** Marked as free in the calendar: a note, not an appointment. */
  free: boolean;
}

const at = (iso: string | null | undefined): number => Date.parse(iso ?? '');
export const startOfDay = (t: number): number => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
/** `n` days on, by the calendar: a day with a clock change is still one day. */
export const addDays = (day: number, n: number): number => {
  const d = new Date(day);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
};
/** A date without a clock ("2026-12-04", or midnight UTC as the calendar sends it) is that date here too. */
const dateOf = (iso: string | null | undefined): number => {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : NaN;
};

export const readPlans = (events: readonly CalendarEventView[] | null | undefined): Plan[] =>
  (events ?? [])
    .flatMap((ev): Plan[] => {
      if (!ev?.id || ev.status === 'cancelled') return [];
      const allDay = Boolean(ev.allDay);
      const start = allDay ? dateOf(ev.start) : at(ev.start);
      if (!Number.isFinite(start)) return [];
      let end = allDay ? dateOf(ev.end) : at(ev.end);
      if (!Number.isFinite(end) || end <= start) end = allDay ? addDays(start, 1) : start + 30 * MIN;
      return [{ id: ev.id, ev, title: ev.title?.trim() || 'Busy', start, end, allDay, no: ev.responseStatus === 'declined', open: ev.responseStatus === 'needsAction' || ev.responseStatus === 'tentative', free: Boolean(ev.free) }];
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);

/** Takes time out of the day. */
export const counts = (p: Plan): boolean => !p.no && !p.free && !p.allDay;

/** The minute of `day` that `t` falls on, held to that day. */
export const minuteOn = (t: number, day: number): number => {
  if (t <= day) return 0;
  if (t >= addDays(day, 1)) return 1440;
  const d = new Date(t);
  return d.getHours() * 60 + d.getMinutes();
};

export interface Bar {
  id: string;
  title: string;
  from: number;
  to: number;
  tone: 'sure' | 'open' | 'no';
  /** The part of it that lies on something else. */
  clash?: [number, number];
  /** Minutes on the way before it. */
  way?: number;
  /** Not in the calendar yet: the card asks about it. */
  fresh?: boolean;
  /** It is on that day, and takes no time out of it. */
  light?: boolean;
}

export const plansOn = (plans: readonly Plan[], day: number): { timed: Plan[]; whole: Plan[] } => {
  const next = addDays(day, 1);
  const on = plans.filter((p) => p.start < next && p.end > day);
  // Something that fills the day from midnight to midnight is a whole day, whatever the calendar calls it.
  const isWhole = (p: Plan) => p.allDay || (p.start <= day && p.end >= next);
  return { timed: on.filter((p) => !isWhole(p)), whole: on.filter(isWhole) };
};

export interface Clash {
  a: Plan;
  b: Plan;
  minutes: number;
}
export const clashesIn = (plans: readonly Plan[]): Clash[] => {
  const busy = plans.filter(counts);
  const out: Clash[] = [];
  for (let i = 0; i < busy.length; i += 1) {
    for (let j = i + 1; j < busy.length && busy[j].start < busy[i].end; j += 1) {
      out.push({ a: busy[i], b: busy[j], minutes: Math.round((Math.min(busy[i].end, busy[j].end) - busy[j].start) / MIN) });
    }
  }
  return out;
};

// ── Places ───────────────────────────────────────────────────────────────────────────────────────────────────────

const VIDEO = /https:\/\/[\w.-]*(?:zoom\.us|teams\.microsoft\.com|teams\.live\.com|meet\.google\.com|webex\.com|whereby\.com|meet\.jit\.si)\/[^\s<>"')]+/i;
const NOWHERE = /^(?:online|remote|phone|telefon|call|video|zoom|teams|meet|google meet|microsoft teams|webex|tbd|tba|home office)\b/i;
/** A room of the house one is in already. */
const ROOM = /^(?:room|raum|salle|sala|zimmer|saal|besprechungsraum|kamer|floor|desk|boardroom|meeting room|conference room|the big room)\b/i;

export const videoOf = (ev: CalendarEventView): string | null => {
  const link = ev.hangoutLink || VIDEO.exec(ev.location ?? '')?.[0] || VIDEO.exec(ev.description ?? '')?.[0];
  return link && /^https:\/\//i.test(link) ? link : null;
};
/** Where one has to be, if it is somewhere. */
export const placeOf = (ev: CalendarEventView): string | null => {
  const place = (ev.location ?? '').trim();
  return !place || /^https?:\/\//i.test(place) || NOWHERE.test(place) ? null : place;
};
/** One place, however it is written. A number and not the address, since it is kept on the device. */
export const wayKey = (place: string): string => {
  let h = 0x811c9dc5;
  for (const c of place.toLocaleLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim()) h = Math.imul(h ^ (c.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return h.toString(36);
};
/** A place one has to travel to: not a room of the house, not a call. */
export const farPlace = (ev: CalendarEventView): string | null => {
  const place = placeOf(ev);
  return place && !ROOM.test(place) ? place : null;
};

export interface Leaving {
  minutes: number;
  /** ms. */
  at: number;
  /** What ends too late to leave in time. */
  late?: { plan: Plan; short: number };
}
/** When to leave for a plan, from the minutes the person said the way takes. */
export const leavingFor = (p: Plan, plans: readonly Plan[], ways: Readonly<Record<string, number>>): Leaving | null => {
  const place = farPlace(p.ev);
  const minutes = place ? ways[wayKey(place)] : undefined;
  if (!place || !minutes || p.allDay) return null;
  const before = plans.filter((q) => q.id !== p.id && counts(q) && q.end <= p.start && p.start - q.end < 12 * 60 * MIN).sort((a, b) => b.end - a.end)[0];
  if (before && farPlace(before.ev) && wayKey(farPlace(before.ev)!) === wayKey(place)) return null;
  const leave = p.start - minutes * MIN;
  const short = before ? Math.round((before.end - leave) / MIN) : 0;
  return { minutes, at: leave, ...(before && short > 0 ? { late: { plan: before, short } } : {}) };
};

export const barsOn = (plans: readonly Plan[], day: number, ways: Readonly<Record<string, number>> = {}): Bar[] => {
  const { timed } = plansOn(plans, day);
  const clashes = clashesIn(timed);
  return timed.map((p) => {
    const on = clashes.find((c) => c.b.id === p.id);
    const way = p.start >= day && !p.no ? leavingFor(p, plans, ways)?.minutes : undefined;
    return {
      id: p.id, title: p.title, from: minuteOn(p.start, day), to: Math.max(minuteOn(p.start, day) + 5, minuteOn(p.end, day)), tone: p.no ? 'no' : p.open ? 'open' : 'sure',
      ...(on ? { clash: [minuteOn(on.b.start, day), minuteOn(Math.min(on.a.end, on.b.end), day)] as [number, number] } : {}),
      ...(way ? { way } : {}),
      ...(p.free ? { light: true } : {})
    };
  });
};

/** The hours to draw: the working day, and whatever sticks out of it. */
export const hoursFor = (bars: readonly Pick<Bar, 'from' | 'to' | 'way'>[], minute: number | null = null, usual: [number, number] = [9 * 60, 18 * 60]): [number, number] => {
  const from = Math.min(usual[0], ...bars.map((b) => b.from - (b.way ?? 0)), minute ?? Infinity);
  const to = Math.max(usual[1], ...bars.map((b) => b.to), minute ?? -Infinity);
  return [Math.max(0, Math.floor(from / 60) * 60), Math.min(1440, Math.ceil(to / 60) * 60)];
};

/** Bars that lie on each other stand in rows of their own. */
export const rowsOf = (bars: readonly Pick<Bar, 'id' | 'from' | 'to'>[], most = 3): Map<string, number> => {
  const ends: number[] = [];
  const out = new Map<string, number>();
  for (const b of [...bars].sort((x, y) => x.from - y.from || y.to - x.to)) {
    let row = ends.findIndex((e) => e <= b.from);
    if (row < 0) row = ends.length < most ? ends.length : ends.indexOf(Math.min(...ends));
    ends[row] = Math.max(ends[row] ?? 0, b.to);
    out.set(b.id, row);
  }
  return out;
};

/** Minutes of the day that are taken, counted once where plans lie on each other. */
export const busyMinutes = (plans: readonly Plan[], day: number): number => {
  let sum = 0;
  let until = 0;
  for (const p of plansOn(plans, day).timed.filter(counts)) {
    const from = Math.max(until, minuteOn(p.start, day));
    const to = minuteOn(p.end, day);
    if (to > from) sum += to - from;
    until = Math.max(until, to);
  }
  return sum;
};

// ── What comes next ──────────────────────────────────────────────────────────────────────────────────────────────

export interface Upcoming {
  running: Plan | null;
  next: Plan | null;
  then: Plan | null;
}
export const upcoming = (plans: readonly Plan[], now: number): Upcoming => {
  const timed = plans.filter((p) => counts(p) && p.end > now);
  const ahead = timed.filter((p) => p.start > now);
  return { running: timed.find((p) => p.start <= now) ?? null, next: ahead[0] ?? null, then: ahead[1] ?? null };
};

/** The longest free stretch of a working day that is worth a word, after `now`. */
export const longestFree = (plans: readonly Plan[], day: number, now: number, from = 9 * 60, to = 18 * 60, least = 60): [number, number] | null => {
  let at = Math.max(from, now > day ? Math.ceil(minuteOn(now, day) / 15) * 15 : 0);
  let best: [number, number] | null = null;
  const take = (a: number, b: number) => {
    if (b - a >= least && (!best || b - a > best[1] - best[0])) best = [a, b];
  };
  for (const p of plansOn(plans, day).timed.filter(counts)) {
    take(at, Math.min(to, minuteOn(p.start, day)));
    at = Math.max(at, minuteOn(p.end, day));
  }
  take(at, to);
  return best;
};

// ── Words ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A name inside a sentence: one that runs the other way must not turn the sentence around. */
export const named = (title: string): string => (/[\u0590-\u08ff\ufb1d-\ufefc]/.test(title) ? `\u2068${title}\u2069` : title);
export const clock = (t: number): string => formatClock(new Date(t).getHours() * 60 + new Date(t).getMinutes());
export const span = (minutes: number): string => {
  const all = Math.max(0, Math.round(minutes));
  const d = Math.floor(all / 1440);
  if (d >= 2) return `${Math.round(all / 1440)} days`;
  const h = Math.floor(all / 60);
  const m = all % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : h === 1 ? '1 hour' : `${h} hours`;
};
const sameYear = (a: number, b: number): boolean => new Date(a).getFullYear() === new Date(b).getFullYear();
const daysBetween = (a: number, b: number): number => Math.round((startOfDay(b) - startOfDay(a)) / 86_400_000);
/** "Today", "Tomorrow", "Friday", "14 January". */
export const dayName = (t: number, now: number, long = false): string => {
  const n = daysBetween(now, t);
  const base = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : null;
  const date = new Date(t).toLocaleDateString(undefined, { ...(n > 1 && n < 7 && !long ? { weekday: 'long' } : { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short' }), ...(sameYear(t, now) || Math.abs(n) < 180 ? {} : { year: 'numeric' }) });
  return base ?? date;
};
/** "today", "tomorrow", "on Friday", as it stands inside a sentence. */
export const onDay = (t: number, now: number): string => {
  const name = dayName(t, now);
  return /^(Today|Tomorrow|Yesterday)$/.test(name) ? name.toLowerCase() : `on ${name}`;
};
export const timesOf = (p: Plan): string => {
  if (p.allDay) {
    const last = addDays(p.end, -1);
    return last > p.start ? `All day, until ${new Date(last).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}` : 'All day';
  }
  const over = startOfDay(p.end) !== startOfDay(p.start) && p.end !== addDays(startOfDay(p.start), 1);
  return `${clock(p.start)} to ${clock(p.end)}${over ? ` on ${new Date(p.end).toLocaleDateString(undefined, { weekday: 'long' })}` : ''}`;
};

const plain = (html: string): string =>
  html
    .replace(/<(?:br|\/p|\/div|\/li)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
export const wordsOf = (ev: CalendarEventView): string => plain(ev.description ?? '');

export interface Paper {
  title: string;
  url: string;
  file: boolean;
}
/** What to have looked at before: the files on the plan and the links in its words. The way into the call is not one. */
export const papersOf = (ev: CalendarEventView): Paper[] => {
  const out: Paper[] = [];
  const add = (title: string, url: string, file: boolean) => {
    if (/^https:\/\//i.test(url) && !out.some((p) => p.url === url) && !VIDEO.test(url)) out.push({ title: title.trim(), url, file });
  };
  for (const f of ev.files ?? []) add(f.title || 'File', f.url, true);
  const html = (ev.description ?? '').replace(/&amp;/g, '&');
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) add(plain(m[2]) || hostOf(m[1]), m[1], false);
  for (const m of plain(html).matchAll(/https:\/\/[^\s<>"')\]]+/gi)) add(hostOf(m[0]), m[0].replace(/[.,;:]+$/, ''), false);
  return out.slice(0, 8);
};
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

export interface Guest {
  name: string;
  email?: string;
  answer: 'yes' | 'maybe' | 'no' | 'none';
  host: boolean;
}
export const guestsOf = (ev: CalendarEventView): Guest[] =>
  (ev.attendees ?? [])
    .filter((a) => !a.self)
    .map((a) => ({
      name: a.name?.trim() || (a.email ?? '').split('@')[0].replace(/[._]+/g, ' ').replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase()) || 'Somebody', email: a.email, host: Boolean(a.organizer),
      answer: a.responseStatus === 'accepted' ? 'yes' : a.responseStatus === 'declined' ? 'no' : a.responseStatus === 'tentative' ? 'maybe' : 'none'
    }));
export const nameList = (names: readonly string[], most = 2): string => {
  if (names.length <= most + 1) return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${names.slice(0, most).join(', ')} and ${names.length - most} more`;
};
/** "invited with Dana", "Dana invites you". */
export const guestWords = (ev: CalendarEventView): string => {
  const guests = guestsOf(ev);
  return guests.length ? `with ${nameList(guests.map((g) => g.name.split(/\s+/)[0]))}` : '';
};
