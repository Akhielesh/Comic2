// Clocks for the Trip Board: what time it is in a zone, how far apart two places are on a given day, when the sun is up
// there, and which hours suit a call home. The zone rules come from Intl, so a clock change in the middle of a trip is
// counted from the day it happens, and "6 hours ahead" always means on the dates of the trip, not today.
import type { TripBrief, TripPlace, TripWhen } from '../../../shared/trip/types';
import { addDays, dayOfYear, daylightHours, daysBetween } from '../../../shared/trip/when';
import { formatDay } from './format';

const DAY = 1440;
const wrap = (minutes: number): number => ((minutes % DAY) + DAY) % DAY;

// ---------------------------------------------------------------- zones ------

const zones = new Map<string, Intl.DateTimeFormat | null>();
const zoneFormat = (tz: string): Intl.DateTimeFormat | null => {
  if (!zones.has(tz)) {
    try {
      zones.set(tz, new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
    } catch {
      zones.set(tz, null);
    }
  }
  return zones.get(tz) ?? null;
};

export interface ZoneTime {
  /** YYYY-MM-DD there. */
  day: string;
  /** Minutes from midnight there. */
  minutes: number;
}

/** The day and time at an instant in a zone. Null for a zone nobody knows. */
export const zoneTime = (tz: string | undefined, at: number): ZoneTime | null => {
  const f = tz ? zoneFormat(tz) : null;
  if (!f) return null;
  const part = Object.fromEntries(f.formatToParts(at).map((p) => [p.type, p.value]));
  return { day: `${part.year}-${part.month}-${part.day}`, minutes: Number(part.hour) * 60 + Number(part.minute) };
};

/** Minutes a zone is ahead of UTC at an instant. */
const offsetAt = (tz: string | undefined, at: number): number | null => {
  const there = zoneTime(tz, at);
  return there && Math.round(Date.parse(`${there.day}T00:00:00Z`) / 60_000 + there.minutes - Math.floor(at / 60_000));
};

/** The instant of midday in a zone on a day. */
const middayIn = (tz: string, day: string): number | null => {
  const noon = Date.parse(`${day}T12:00:00Z`);
  const first = offsetAt(tz, noon);
  return first === null ? null : noon - first * 60_000;
};

/** Minutes a zone is ahead of UTC at midday on a day there. */
export const offsetOn = (tz: string | undefined, day: string): number | null => {
  const at = tz ? middayIn(tz, day) : null;
  return at === null ? null : offsetAt(tz, at);
};

/** Minutes `there` is ahead of `home` at midday there. Null when either zone is not known. */
export const gapOn = (home: string | undefined, there: string | undefined, day: string): number | null => {
  const at = there ? middayIn(there, day) : null;
  if (at === null) return null;
  const [a, b] = [offsetAt(home, at), offsetAt(there, at)];
  return a === null || b === null ? null : b - a;
};

export interface GapRun {
  /** The first day this difference holds. */
  from: string;
  minutes: number;
}

/** The difference over a stay, with a new entry on the day a clock change moves it. */
export const gapsOver = (home: string | undefined, there: string | undefined, when: TripWhen): GapRun[] => {
  const out: GapRun[] = [];
  for (let i = 0; i <= when.nights; i += 1) {
    const day = addDays(when.start, i);
    const minutes = gapOn(home, there, day);
    if (minutes === null) return [];
    if (out[out.length - 1]?.minutes !== minutes) out.push({ from: day, minutes });
  }
  return out;
};

/** "6 hours", "5 hours 30 minutes", "1 hour". */
export const hoursInWords = (minutes: number): string => {
  const all = Math.abs(Math.round(minutes));
  const h = Math.floor(all / 60);
  const m = all % 60;
  return [h ? `${h} hour${h === 1 ? '' : 's'}` : '', m ? `${m} minutes` : ''].filter(Boolean).join(' ') || 'no time';
};

const gapWords = (minutes: number, home: string): string => (minutes === 0 ? `Same time as ${home}` : `${hoursInWords(minutes)} ${minutes > 0 ? 'ahead of' : 'behind'} ${home}`);

/** The difference on the chosen dates, and the day it changes when the clocks move during the trip. */
export const gapSentence = (runs: readonly GapRun[], home: string): string => {
  if (!runs.length) return '';
  const [first, ...rest] = runs;
  if (!rest.length) return gapWords(first.minutes, home);
  const later = rest.map((r) => `${r.minutes === 0 ? 'the same time' : `${hoursInWords(r.minutes)} ${r.minutes > 0 ? 'ahead' : 'behind'}`} from ${formatDay(r.from)}`);
  return `${gapWords(first.minutes, home)}, then ${later.join(', then ')}, when the clocks change`;
};

// --------------------------------------------------------------- places ------

export interface ZonePlaces {
  tz: string;
  /** "Lisbon and Porto" when they share a clock. */
  name: string;
  /** The place the sun is worked out for. */
  place: TripPlace;
  home: boolean;
}

const listOf = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** Home, then every clock of the trip once, however many stops share it. Places without a known zone are left out. */
export const zonesOf = (brief: Pick<TripBrief, 'origin' | 'stops'>): ZonePlaces[] => {
  const known = (p: TripPlace | undefined): p is TripPlace & { tz: string } => !!p?.tz && zoneFormat(p.tz) !== null;
  const out: ZonePlaces[] = [];
  if (known(brief.origin)) out.push({ tz: brief.origin.tz, name: brief.origin.name, place: brief.origin, home: true });
  const away = new Map<string, TripPlace[]>();
  for (const s of brief.stops) if (known(s)) away.set(s.tz, [...(away.get(s.tz) ?? []), s]);
  for (const [tz, places] of away) out.push({ tz, name: listOf([...new Set(places.map((p) => p.name))]), place: places[0], home: false });
  return out;
};

// ------------------------------------------------------------------ sun ------

export interface SunDay {
  /** Minutes from midnight on that clock. `rise` can be below 0 and `set` above 1440 near the poles. */
  rise: number;
  set: number;
  /** The sun does not set, or does not rise. */
  always?: 'up' | 'down';
}

/** Sunrise and sunset on a clock, from the place, the date and the zone. Good to a few minutes. */
export const sunOn = (place: Pick<TripPlace, 'lat' | 'lng' | 'tz'>, day: string): SunDay | null => {
  const offset = offsetOn(place.tz, day);
  if (offset === null || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return null;
  const hours = daylightHours(place.lat, day);
  // The equation of time: how far the sun runs ahead of or behind a clock on this day of the year.
  const b = (2 * Math.PI * (dayOfYear(day) - 81)) / 364;
  const ahead = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const noon = 720 - 4 * place.lng - ahead + offset;
  return { rise: Math.round(noon - hours * 30), set: Math.round(noon + hours * 30), ...(hours >= 24 ? { always: 'up' as const } : hours <= 0 ? { always: 'down' as const } : {}) };
};

// --------------------------------------------------------------- calling ------

/** The hours most people are up and do not mind a call. Said next to the strip. */
export const AWAKE = { from: 8 * 60, to: 22 * 60 } as const;

export interface CallWindow {
  /** Minutes from midnight at the stop. */
  from: number;
  to: number;
}

/** The hours when it is between 8 in the morning and 10 at night at both ends, on the stop's clock. */
export const callWindows = (gap: number): CallWindow[] => {
  const out: CallWindow[] = [];
  for (const shift of [-DAY, 0, DAY]) {
    const from = Math.max(AWAKE.from, AWAKE.from + gap + shift);
    const to = Math.min(AWAKE.to, AWAKE.to + gap + shift);
    if (to - from >= 30) out.push({ from, to });
  }
  return out;
};

/** The time at home when it is `minutes` at the stop. */
export const homeTime = (minutes: number, gap: number): number => wrap(minutes - gap);

// ------------------------------------------------------------- countdown ------

export interface Countdown {
  state: 'before' | 'during' | 'after';
  /** Days until they leave; on the trip, which day of it; after it, days since they came home. */
  days: number;
}

/** Counted in whole days on the clock where the trip starts, since no departure time is known. */
export const countdownTo = (when: TripWhen, today: string): Countdown => {
  const until = daysBetween(today, when.start);
  if (until > 0) return { state: 'before', days: until };
  if (-until <= when.nights) return { state: 'during', days: 1 - until };
  return { state: 'after', days: -until - when.nights };
};
