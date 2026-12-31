// A flight's times worked out: planned and expected at both ends, what is left, the dark part of the way, the gap to a
// next flight. Times are moments only when the airport's zone is known; without one, the clock is shown as the source
// wrote it and nothing is calculated from it.
import type { FlightEndpointStatus, FlightPhase, FlightStatusArtifact } from '../../../../apiTypes';
import { momentOf, stampAt } from '../../../../shared/weather/time';
import { sunHeight } from '../../../../shared/weather/sky';
import { greatCircle } from '../../map/geo';
import { clockText, spanText } from '../liveWords';

export const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const spanWords = (ms: number): string => spanText(Math.round(ms / MINUTE) * MINUTE).replace(/ 00 s$/, '');

export interface End {
  p: FlightEndpointStatus;
  /** Moments; null when the zone or the time is not known. */
  planned: number | null;
  expected: number | null;
  /** It has happened, as the source reports it. */
  done: boolean;
  /** Minutes behind plan; negative is early. Null when nothing newer than the plan is known. */
  late: number | null;
}

const ms = (iso: string | undefined, tz: string | undefined): number | null => {
  const at = iso && tz ? momentOf(iso, tz) : null;
  return at !== null && Number.isFinite(at) ? at : null;
};

export const endOf = (p: FlightEndpointStatus, delayMin?: number): End => {
  const planned = ms(p.scheduled, p.tz);
  const said = ms(p.actual, p.tz) ?? ms(p.estimated, p.tz);
  const delay = p.delayMin ?? delayMin;
  // Some records give a delay and leave the expected time at the plan.
  const expected = !p.actual && planned !== null && delay && (said === null || said === planned) ? planned + delay * MINUTE : (said ?? planned);
  const late = said !== null && planned !== null ? Math.round((expected! - planned) / MINUTE) : (delay ?? null);
  return { p, planned, expected, done: Boolean(p.actual), late };
};

/** The clock at the airport. Without a zone, as the source wrote it. */
export const clockAt = (at: number | null, raw: string | undefined, tz: string | undefined): string => {
  if (at !== null) return clockText(new Date(at).toISOString(), tz);
  const m = /T(\d{2}:\d{2})/.exec(raw ?? '');
  return m ? clockText(`2000-01-01T${m[1]}:00`) : (raw ?? '');
};
export const expectedClock = (e: End): string => clockAt(e.expected, e.p.actual ?? e.p.estimated ?? e.p.scheduled, e.p.tz);
export const plannedClock = (e: End): string => clockAt(e.planned, e.p.scheduled, e.p.tz);
/** Days between the two calendars: a landing at 13:18 may be the next day. */
export const daysOn = (from: End, to: End): number => {
  const [a, b] = [from, to].map((e) => (e.expected === null ? null : stampAt(e.expected, e.p.tz)));
  return a && b ? Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / (24 * HOUR)) : 0;
};
const dayOfEnd = (at: number, tz: string | undefined): string => stampAt(at, tz)?.slice(0, 10) ?? '';
/** The day on the calendar there, in a few words: "today", "tomorrow", "Fri, Oct 16". */
export const dayThere = (at: number, tz: string | undefined, now: number): string => {
  const [day, today] = [dayOfEnd(at, tz), dayOfEnd(now, tz)];
  const gap = Math.round((Date.parse(day) - Date.parse(today)) / (24 * HOUR));
  if (!Number.isFinite(gap)) return '';
  if (gap === 0) return 'today';
  if (gap === 1) return 'tomorrow';
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
};
/** The clocks here and there show the same. */
export const sameClock = (at: number, tz: string | undefined): boolean => stampAt(at, tz) === stampAt(at, Intl.DateTimeFormat().resolvedOptions().timeZone);
/** "13 min late", "4 min early", "on time"; nothing when only the plan is known. */
export const lateWords = (e: End): string | null => (e.late === null ? null : e.late >= 1 ? `${spanWords(e.late * MINUTE)} late` : e.late <= -1 ? `${spanWords(-e.late * MINUTE)} early` : 'on time');

export const cityOf = (p: FlightEndpointStatus | undefined): string => p?.city || p?.code || 'an unknown airport';

/** 0 to 1 along the way: where it reported itself, else by the times now. Null when neither is known. */
export const shareOf = (d: FlightStatusArtifact, dep: End, arr: End, now: number): number | null => {
  if (d.status === 'landed') return 1;
  if (d.status !== 'active') return d.status === 'scheduled' ? 0 : null;
  const byTimes = dep.expected !== null && arr.expected !== null && arr.expected > dep.expected ? (now - dep.expected) / (arr.expected - dep.expected) : null;
  const said = typeof d.progressPct === 'number' && Number.isFinite(d.progressPct) ? d.progressPct / 100 : null;
  const share = d.progressFrom === 'position' ? said : (byTimes ?? said);
  // Still in the air: never quite there.
  return share === null ? null : Math.max(0, Math.min(0.985, share));
};

/** The parts of the way that are dark outside, 0 to 1 each: the sun more than 6 degrees under the horizon there and then. */
export const darkParts = (dep: End, arr: End): { from: number; to: number }[] | null => {
  const [a, b] = [dep.p, arr.p];
  if (a.lat === undefined || a.lng === undefined || b.lat === undefined || b.lng === undefined || dep.expected === null || arr.expected === null || arr.expected <= dep.expected) return null;
  const steps = 96;
  const way = greatCircle({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }, steps);
  const out: { from: number; to: number }[] = [];
  way.forEach((p, i) => {
    const f = i / (way.length - 1);
    if (sunHeight(dep.expected! + f * (arr.expected! - dep.expected!), p.lat, p.lng) > -6) return;
    const last = out[out.length - 1];
    if (last && f - last.to < 1.5 / steps) last.to = f;
    else out.push({ from: f, to: f });
  });
  return out.filter((s) => s.to > s.from);
};
export const darkWords = (parts: readonly { from: number; to: number }[], length: number): string => {
  const share = parts.reduce((n, s) => n + s.to - s.from, 0);
  if (share < 0.03) return 'Light outside the whole time';
  if (share > 0.97) return 'Dark outside the whole time';
  const hours = (share * length) / HOUR;
  return `Dark outside for about ${hours < 1 ? `${Math.max(10, Math.round((hours * 60) / 10) * 10)} min` : `${Math.round(hours * 2) / 2} h`}`;
};

const OVERDUE = 20 * MINUTE;
/** What is going on, in one sentence. */
export const flightSentence = (d: FlightStatusArtifact, dep: End, arr: End, now: number): string => {
  const phase: FlightPhase = d.status ?? 'unknown';
  const gate = [dep.p.terminal && `terminal ${dep.p.terminal}`, dep.p.gate && `gate ${dep.p.gate}`].filter(Boolean).join(', ');
  const late = (e: End) => (lateWords(e) ? `, ${lateWords(e)}` : '');
  const leaves = expectedClock(dep);
  const lands = expectedClock(arr);
  switch (phase) {
    case 'cancelled':
      return `This flight is cancelled.${plannedClock(dep) ? ` It was planned for ${plannedClock(dep)} from ${cityOf(dep.p)}.` : ''}`;
    case 'diverted':
      return `This flight is not going to ${cityOf(arr.p)} as planned. The source does not say where it lands.`;
    case 'landed':
      return `Landed in ${cityOf(arr.p)}${lands ? ` at ${lands}` : ''}${late(arr)}.${arr.p.belt ? ` Bags are on belt ${arr.p.belt}.` : ''}`;
    case 'active':
      if (arr.expected !== null && now - arr.expected > OVERDUE) return `It should have landed at ${lands}. The source has not reported the landing.`;
      return `In the air.${lands ? ` It lands in ${cityOf(arr.p)} at ${lands}${late(arr)}${arr.expected !== null && arr.expected > now ? `, in ${spanWords(arr.expected - now)}` : ''}.` : ''}`;
    case 'scheduled':
      if (dep.expected !== null && now - dep.expected > OVERDUE) return `It should have left at ${leaves}. The source has not reported that it did.`;
      return `Leaves ${cityOf(dep.p)}${leaves ? ` at ${leaves}` : ''}${late(dep)}${gate ? `, from ${gate}` : ''}.`;
    default:
      return `The source does not say how this flight is doing.${plannedClock(dep) ? ` It is planned for ${plannedClock(dep)} from ${cityOf(dep.p)}.` : ''}`;
  }
};

/** When to set out: so many minutes on the way, and so early there. */
export const setOut = (at: number, travel: number, early: number): number => at - (travel + early) * MINUTE;

export interface Gap {
  next: number;
  /** Minutes between the expected landing and the next flight; negative when it leaves first. */
  minutes: number;
  /** The same with the planned landing. */
  planned: number;
}
/** The next flight at a clock of the arrival airport: the first time that clock comes after the planned landing. */
export const gapTo = (clock: string, arr: End): Gap | null => {
  if (!/^\d{2}:\d{2}$/.test(clock) || arr.expected === null) return null;
  const from = arr.planned ?? arr.expected;
  const day = stampAt(from, arr.p.tz)?.slice(0, 10);
  if (!day) return null;
  const on = (d: string) => momentOf(`${d}T${clock}`, arr.p.tz);
  let next = on(day);
  if (next !== null && next <= from) next = on(new Date(Date.parse(`${day}T12:00:00Z`) + 24 * HOUR).toISOString().slice(0, 10));
  return next === null ? null : { next, minutes: Math.round((next - arr.expected) / MINUTE), planned: Math.round((next - from) / MINUTE) };
};
export const gapWords = (g: Gap): string => {
  if (g.minutes <= 0) return `It leaves ${g.minutes === 0 ? 'as' : `${spanWords(-g.minutes * MINUTE)} before`} you land. Ask the airline for a later one now.`;
  const less = g.planned - g.minutes;
  return `${spanWords(g.minutes * MINUTE)} between landing and your next flight${less > 0 ? `, ${spanWords(less * MINUTE)} less than planned` : less < 0 ? `, ${spanWords(-less * MINUTE)} more than planned` : ''}.`;
};

/** A few lines for somebody else, with the airport's own clock. */
export const shareWords = (name: string, d: FlightStatusArtifact, dep: End, arr: End, now: number): string => {
  const lands = expectedClock(arr);
  const where = [arr.p.terminal && `terminal ${arr.p.terminal}`, arr.p.belt && `baggage belt ${arr.p.belt}`].filter(Boolean).join(', ');
  const route = `${name} from ${cityOf(dep.p)} to ${cityOf(arr.p)}`;
  if (d.status === 'cancelled') return `${route} is cancelled.`;
  if (d.status === 'diverted' || !lands) return `${route}: ${flightSentence(d, dep, arr, now)}`;
  return `${route} ${d.status === 'landed' ? 'landed' : 'lands'} at ${lands} local time${lateWords(arr) ? ` (${lateWords(arr)})` : ''}${where ? `, ${where}` : ''}.`;
};
