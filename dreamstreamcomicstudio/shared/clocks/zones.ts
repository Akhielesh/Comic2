// Several clocks at once: who is up, who is at work, when that is true for everybody, which hour is fairest when it never
// is, and when a clock change moves the difference. The zone rules come from Intl, so a change in the middle of next week
// is already counted. The hours people sleep and work are an assumption: the card writes them down.
import type { WorldClockZone } from '../../apiTypes.js';
import { dayOf, hourOf, minuteOf, offsetAt, stampAt } from '../weather/time.js';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** Everything is worked out in quarters of an hour: some zones are 30 or 45 minutes off the others. */
export const STEP = 15 * MINUTE;

export const WAKE = { from: 8, to: 22 } as const;
export const WORK = { from: 9, to: 17 } as const;

export type Doing = 'work' | 'awake' | 'asleep';

/** Places where the weekend is Friday and Saturday. */
const FRIDAY_WEEKEND = new Set(
  ['Riyadh', 'Kuwait', 'Qatar', 'Bahrain', 'Baghdad', 'Amman', 'Damascus', 'Aden', 'Muscat', 'Dhaka', 'Jerusalem', 'Tel_Aviv', 'Hebron', 'Gaza'].map((c) => `Asia/${c}`).concat(['Africa/Cairo', 'Africa/Tripoli', 'Africa/Algiers', 'Africa/Khartoum'])
);
/** Days nobody is expected at work, Sunday is 0. */
export const weekendOf = (tz: string): readonly number[] => (FRIDAY_WEEKEND.has(tz) ? [5, 6] : [6, 0]);
export const weekdayOf = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay();

export const knownZone = (tz: string | undefined): tz is string => typeof tz === 'string' && tz !== '' && offsetAt(0, tz) !== null;

export interface There {
  /** "2026-05-14T14:20" on the clock there. */
  stamp: string;
  day: string;
  /** Minutes since midnight. */
  minutes: number;
}
export const thereAt = (ms: number, tz: string): There => {
  const stamp = stampAt(ms, tz) ?? '';
  return { stamp, day: dayOf(stamp), minutes: hourOf(stamp) * 60 + minuteOf(stamp) };
};

const within = (minutes: number, from: number, to: number): boolean => (from <= to ? minutes >= from * 60 && minutes < to * 60 : minutes >= from * 60 || minutes < to * 60);
const hoursOf = (z: WorldClockZone) => ({ wake: [z.wakeStart ?? WAKE.from, z.wakeEnd ?? WAKE.to] as const, work: [z.workStart ?? WORK.from, z.workEnd ?? WORK.to] as const });

/** What people there most likely do at a moment. */
export const doingAt = (z: WorldClockZone, ms: number): Doing => {
  const { day, minutes } = thereAt(ms, z.tz);
  const { wake, work } = hoursOf(z);
  if (!weekendOf(z.tz).includes(weekdayOf(day)) && within(minutes, ...work)) return 'work';
  return within(minutes, ...wake) ? 'awake' : 'asleep';
};

/** The least good thing anyone is doing: a meeting is as good as its worst hour. */
const RANK: Record<Doing, number> = { work: 2, awake: 1, asleep: 0 };
export const worstAt = (zones: readonly WorldClockZone[], ms: number): Doing =>
  zones.reduce<Doing>((worst, z) => {
    const d = doingAt(z, ms);
    return RANK[d] < RANK[worst] ? d : worst;
  }, 'work');

export interface Span {
  from: number;
  to: number;
}

/** Every stretch between two moments in which all of them are at least awake (or at work). */
export const spansWhen = (zones: readonly WorldClockZone[], from: number, to: number, level: 'work' | 'awake'): Span[] => {
  const out: Span[] = [];
  for (let ms = Math.floor(from / STEP) * STEP; ms < to; ms += STEP) {
    if (RANK[worstAt(zones, ms)] < RANK[level]) continue;
    const last = out[out.length - 1];
    if (last && last.to === ms) last.to = ms + STEP;
    else out.push({ from: ms, to: ms + STEP });
  }
  return out;
};

/** What one place does over a stretch of time, in as few pieces as possible. */
export const bandsOf = (z: WorldClockZone, from: number, to: number): (Span & { doing: Doing })[] => {
  const out: (Span & { doing: Doing })[] = [];
  for (let ms = from; ms < to; ms += STEP) {
    const doing = doingAt(z, ms);
    const last = out[out.length - 1];
    if (last && last.doing === doing) last.to = ms + STEP;
    else out.push({ from: ms, to: ms + STEP, doing });
  }
  return out;
};

/** How bad an hour is for one place: nothing at work, a little in the evening, more on a day off, much in the night. */
const cost = (z: WorldClockZone, ms: number): number => {
  const doing = doingAt(z, ms);
  if (doing === 'work') return 0;
  const { minutes, day } = thereAt(ms, z.tz);
  const { wake, work } = hoursOf(z);
  const apart = (at: number) => Math.min(Math.abs(minutes - at * 60), 1440 - Math.abs(minutes - at * 60)) / 60;
  const off = weekendOf(z.tz).includes(weekdayOf(day)) ? 3 : 0;
  return doing === 'awake' ? 1 + off + 0.3 * Math.min(apart(work[0]), apart(work[1])) : 10 + off + 4 * Math.min(apart(wake[0]), apart(wake[1]));
};

export interface Pick {
  /** When it starts. */
  at: number;
  /** What everybody is at least doing over the whole of it. */
  worst: Doing;
}

/**
 * The best starts for a meeting of `minutes`, one a day, the best first and earlier before later. A day without a good
 * hour still has a least bad one: it is given, with what is wrong with it.
 */
export const bestStarts = (zones: readonly WorldClockZone[], from: number, days: number, minutes: number): Pick[] => {
  const start = Math.ceil(from / (2 * STEP)) * 2 * STEP;
  const home = zones[0]?.tz;
  if (!home) return [];
  const byDay = new Map<string, Pick & { cost: number }>();
  for (let at = start; at < from + days * DAY; at += 2 * STEP) {
    const steps = Array.from({ length: Math.max(1, Math.ceil((minutes * MINUTE) / STEP)) }, (_, i) => at + i * STEP);
    const each = zones.map((z) => Math.max(...steps.map((ms) => cost(z, ms))));
    // Fair before cheap: the worst hour anyone gets counts most.
    const total = Math.max(...each) * 10 + each.reduce((a, b) => a + b, 0);
    const day = thereAt(at, home).day;
    const best = byDay.get(day);
    if (!best || total < best.cost - 1e-9) byDay.set(day, { at, cost: total, worst: steps.reduce<Doing>((w, ms) => { const d = worstAt(zones, ms); return RANK[d] < RANK[w] ? d : w; }, 'work') });
  }
  return [...byDay.values()].sort((a, b) => a.cost - b.cost || a.at - b.at).map(({ at, worst }) => ({ at, worst }));
};

export interface ClockChange {
  /** The moment the clock jumps. */
  at: number;
  /** Minutes it jumps: 60 forward, -60 back. */
  by: number;
}
/** The next clock change of a zone, if there is one in the days ahead. */
export const nextChange = (tz: string, from: number, days = 366): ClockChange | null => {
  const before = offsetAt(from, tz);
  if (before === null) return null;
  for (let d = 1; d <= days; d += 1) {
    const after = offsetAt(from + d * DAY, tz);
    if (after === null || after === before) continue;
    let [lo, hi] = [from + (d - 1) * DAY, from + d * DAY];
    while (hi - lo > MINUTE) {
      const mid = Math.floor((lo + hi) / 2 / MINUTE) * MINUTE;
      if (mid <= lo) break;
      if (offsetAt(mid, tz) === before) lo = mid;
      else hi = mid;
    }
    return { at: hi, by: after - before };
  }
  return null;
};

/** Minutes `there` is ahead of `here` at a moment. */
export const gapAt = (here: string, there: string, ms: number): number => (offsetAt(ms, there) ?? 0) - (offsetAt(ms, here) ?? 0);

// ------------------------------------------------------------------ words ------

export interface ClockSay {
  /** "14:20" or "2:20 pm" from "2026-05-14T14:20". */
  clock(stamp: string): string;
  /** "today", "tomorrow", "Saturday", "Sun 25 Oct". */
  day(day: string, today: string): string;
}

export const listed = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The place in a sentence: "Washington DC" out of "Home: Washington DC, United States". */
export const shortLabel = (label: string): string => {
  const parts = label.split(/\s*(?::|\s[\u2013\u2014-])\s+/).filter(Boolean);
  const name = parts.length > 1 && /^(?:home|you|me|office|work|destination)$/i.test(parts[0]) ? parts[1] : parts[0] ?? label;
  return name.split(',')[0].trim() || label;
};

/** The row that stands for the reader. Sentences then say "you", not a place called You. */
export const YOU = 'You';
/** "in Tokyo", "for you". */
export const inPlace = (label: string): string => (label === YOU ? 'for you' : `in ${shortLabel(label)}`);
const isAt = (label: string): string => (label === YOU ? 'you are' : `${shortLabel(label)} is`);
const than = (label: string): string => (label === YOU ? 'you' : shortLabel(label));

/** "5 hours", "5 and a half hours", "45 minutes", "1 hour". */
export const lengthWords = (minutes: number): string => {
  const all = Math.abs(Math.round(minutes));
  const [h, m] = [Math.floor(all / 60), all % 60];
  if (!h) return `${m} minutes`;
  if (m === 30) return h === 1 ? 'an hour and a half' : `${h} and a half hours`;
  return `${h} hour${h === 1 ? '' : 's'}${m ? ` ${m} minutes` : ''}`;
};
/** "5 hours behind London", "the same time as London". */
export const gapWords = (minutes: number, other: string): string => (minutes === 0 ? `the same time as ${other}` : `${lengthWords(minutes)} ${minutes > 0 ? 'ahead of' : 'behind'} ${other}`);

/** "today 15:00 to 17:00" on the clock of a zone. */
export const spanWords = (s: Span, tz: string, now: number, say: ClockSay): string => {
  const [a, b, t] = [thereAt(s.from, tz), thereAt(s.to, tz), thereAt(now, tz)];
  return `${say.day(a.day, t.day)} ${say.clock(a.stamp)} to ${say.clock(b.stamp)}`;
};

/** Who is up now, and the next time it suits everyone. */
export const awakeWords = (zones: readonly WorldClockZone[], now: number, say: ClockSay): string => {
  const home = zones[0];
  if (!home) return '';
  const names = zones.map((z) => shortLabel(z.label));
  const doing = zones.map((z) => doingAt(z, now));
  const asleep = names.filter((_, i) => doing[i] === 'asleep');
  const all = zones.length === 2 ? 'both' : 'everyone';
  if (!asleep.length) {
    const level = doing.every((d) => d === 'work') ? 'work' : 'awake';
    const span = spansWhen(zones, now, now + 2 * DAY, level)[0];
    const until = span && span.to - now < DAY ? `, until ${say.clock(thereAt(span.to, home.tz).stamp)} in ${names[0]}` : '';
    const verb = zones.length === 2 ? 'are' : 'is';
    if (level === 'work') return `${cap(all)} ${verb} at work now${until}.`;
    const work = spansWhen(zones, now, now + 7 * DAY, 'work').find((s) => s.to - s.from >= 30 * MINUTE);
    return `${cap(all)} ${verb} awake now${until}.${work ? ` The next working hours they share are ${spanWords(work, home.tz, now, say)} in ${names[0]}.` : ` Their working hours never meet.`}`;
  }
  const sleeping = asleep.length === zones.length ? 'It is night everywhere here.' : `It is night in ${listed(asleep)}.`;
  const next = spansWhen(zones, now, now + 7 * DAY, 'awake').find((s) => s.to - s.from >= 30 * MINUTE);
  if (next) return `${sleeping} ${cap(all)} ${zones.length === 2 ? 'are' : 'is'} awake ${spanWords(next, home.tz, now, say)} in ${names[0]}.`;
  const fair = bestStarts(zones, now, 2, 60)[0];
  const outside = fair ? names.filter((_, i) => doingAt(zones[i], fair.at) === 'asleep') : [];
  return `${sleeping} There is no hour when ${all === 'both' ? 'both are' : 'everyone is'} awake.${fair ? ` The fairest is ${say.day(thereAt(fair.at, home.tz).day, thereAt(now, home.tz).day)} ${say.clock(thereAt(fair.at, home.tz).stamp)} in ${names[0]}${outside.length ? `, late or early in ${listed(outside)}` : ''}.` : ''}`;
};

/** Clock changes ahead in words, with what they do to the difference. One sentence for places that change together. */
export const changeWords = (zones: readonly WorldClockZone[], now: number, days: number, date: (ms: number, tz: string) => string): { at: number; what: string; words: string }[] => {
  const groups: { at: number; by: number; who: number[] }[] = [];
  zones.forEach((z, i) => {
    const c = nextChange(z.tz, now, days);
    if (!c) return;
    const same = groups.find((g) => g.by === c.by && Math.abs(g.at - c.at) < 12 * HOUR);
    if (same) same.who.push(i);
    else groups.push({ at: c.at, by: c.by, who: [i] });
  });
  const home = zones[0];
  return groups
    .sort((a, b) => a.at - b.at)
    .map((g) => {
      const [names, you] = [g.who.filter((i) => zones[i].label !== YOU).map((i) => shortLabel(zones[i].label)), g.who.some((i) => zones[i].label === YOU)];
      const where = [names.length ? `in ${listed(names)}` : '', you ? 'where you are' : ''].filter(Boolean).join(' and ');
      const what = `Clocks go ${g.by > 0 ? 'forward' : 'back'} ${Math.abs(g.by) === 60 ? 'an hour' : lengthWords(g.by)} ${where} on ${date(g.at, zones[g.who[0]].tz)}.`;
      const moved = zones
        .slice(1)
        .map((z) => ({ z, before: gapAt(home.tz, z.tz, g.at - HOUR), after: gapAt(home.tz, z.tz, g.at + 12 * HOUR) }))
        .filter((x) => x.before !== x.after);
      const effect = moved.slice(0, 2).map((x) => `${isAt(x.z.label)} ${gapWords(x.after, than(home.label))}`);
      return { at: g.at, what, words: `${what}${effect.length ? ` From then ${listed(effect)}${moved.length === 1 && moved[0].before !== 0 ? `, not ${lengthWords(moved[0].before)}` : ''}.` : ''}` };
    });
};
