// A day out in words: when to leave, what does not fit, what the sky does. The times come from shared/trip/dayLine.ts.
import type { ItineraryArtifact, ItineraryDay, ItineraryStop, ItineraryStopKind } from '../../../../apiTypes';
import { addDays, dayPart } from '../../../../shared/clocks/trip';
import { soundsOutdoors } from '../../../../shared/board/summarize';
import type { Clash, Moment, Slot } from '../../../../shared/trip/dayLine';
import type { OpenSpan } from '../../../../shared/trip/openingHours';
import { iconForWords, type IconName } from '../../../icons';
import { formatClock } from '../../trip/format';
import { degreeRange, type TempUnit } from '../../trip/temperature';

/** Words of a right to left script inside a left to right sentence keep to themselves, or the figures around them change places. */
export const apart = (words: string): string => (/[\u0590-\u08ff]/.test(words) ? `\u2068${words}\u2069` : words);
/** A minute of the day as the reader writes it. */
export const clock = (minute: number): string => apart(formatClock(minute));

const KIND_ICON: Record<ItineraryStopKind, IconName> = {
  flight: 'plane', transit: 'metro', train: 'train', bus: 'bus', car: 'car', ferry: 'ferry', walk: 'walk', hotel: 'bed', food: 'restaurant', sight: 'camera', activity: 'ticket', shopping: 'bag', other: 'pin'
};
/** What it is, by its name when that says more than its kind: a temple is not just a sight. */
export const stopIcon = (s: ItineraryStop): IconName => {
  const kind = s.transport?.mode ?? s.kind;
  if (kind && kind !== 'sight' && kind !== 'activity' && kind !== 'other') return KIND_ICON[kind];
  return iconForWords(s.name) ?? KIND_ICON[kind ?? 'other'];
};
/** A place somebody stands in the open, as far as its name says. */
export const outside = (s: ItineraryStop): boolean => !s.transport && (s.kind === 'walk' || ((s.kind === undefined || s.kind === 'sight' || s.kind === 'activity') && soundsOutdoors(s.name)));

export const minutesWords = (min: number): string => {
  const m = Math.max(0, Math.round(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};
export const spanWords = (o: OpenSpan): string => (o.from === 0 && o.to >= 1440 ? 'all day' : `${clock(o.from)} to ${o.to === 1440 ? 'midnight' : clock(o.to)}`);
export const wayWords = (s: ItineraryStop): string => (s.way ? `${minutesWords(s.way.minutes)} ${s.way.mode === 'walk' ? 'on foot' : s.way.mode === 'bike' ? 'by bike' : 'by car'}` : '');

/** The day a card's day falls on. */
export const dateOf = (data: ItineraryArtifact, i: number): string | undefined => dayPart(data.days[i]?.date) ?? (dayPart(data.startDate) ? addDays(dayPart(data.startDate)!, i) : undefined);
export const dateWords = (iso: string, long = true): string => apart(new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', weekday: long ? 'long' : 'short', day: 'numeric', ...(long ? { month: 'long' } : {}) }));
/** "Day 1 — Classic east side" as "Classic east side": the day is said by its date. */
export const labelOf = (day: ItineraryDay): string => (day.label ?? '').replace(/^\s*(?:day|tag|jour|día|dia|giorno)\s*\d+\s*(?:[—–:.,-]\s*)?/i, '').trim();

/** The date and the minute of the day where the plan is. */
export const nowThere = (now: number, tz?: string): { date: string; minute: number } => {
  const read = (timeZone?: string) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map((p) => [p.type, p.value]));
  let p: Record<string, string>;
  try {
    p = read(tz);
  } catch {
    p = read();
  }
  return { date: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
};
/** The day to open the card on: today's, else the next one, else the first. */
export const dayToShow = (data: ItineraryArtifact, today: string): number => {
  const days = data.days.map((_, i) => dateOf(data, i));
  const here = days.indexOf(today);
  if (here >= 0) return here;
  return Math.max(0, days.findIndex((d) => d !== undefined && d > today));
};

/** What is wrong with a stop, as a sentence of its own. */
export const clashSentence = (c: Clash, s: ItineraryStop, before?: ItineraryStop, holiday?: string): string => {
  switch (c.kind) {
    case 'late': return `${s.transport ? 'You reach' : 'You get to'} ${s.name} ${minutesWords(c.minutes)} late, and its time is fixed.`;
    case 'tight': return c.way ? `${s.name} is ${minutesWords(c.minutes)} too soon: the way there takes ${minutesWords(c.way)}.` : `${s.name} starts ${minutesWords(c.minutes)} before ${before?.name ?? 'the stop before'} ends.`;
    case 'closed': return `${s.name} is closed ${holiday ? `on ${holiday}` : 'that day'}.`;
    case 'opens': return `${s.name} opens at ${clock(c.at)}, after you get there.`;
    case 'shuts': return `${s.name} closes at ${clock(c.at)}, ${minutesWords(c.minutes)} before you plan to leave.`;
    case 'shut': return `${s.name} closes at ${clock(c.at)}, before you get there.`;
  }
};
/** The same beside the stop itself. */
export const clashNote = (c: Clash): string => {
  switch (c.kind) {
    case 'late': return `${minutesWords(c.minutes)} late for a fixed time`;
    case 'tight': return `${minutesWords(c.minutes)} too little to get here`;
    case 'closed': return 'Closed that day';
    case 'opens': return `Opens at ${clock(c.at)}`;
    case 'shuts': return `Closes at ${clock(c.at)}, ${minutesWords(c.minutes)} too soon`;
    case 'shut': return `Closed by then, it shuts at ${clock(c.at)}`;
  }
};
export interface Problem { i: number; words: string }
export const problemsOf = (stops: readonly ItineraryStop[], slots: readonly Slot[], holiday?: string): Problem[] =>
  slots.flatMap((slot) => slot.clashes.map((c) => ({ i: slot.i, words: clashSentence(c, stops[slot.i], stops[slot.i - 1], holiday) })));

/** The sentence on top: when to leave and where to, today; when it starts and ends, on any other day. */
export const leadOf = (stops: readonly ItineraryStop[], slots: readonly Slot[], minute: number | null, at: Moment): string => {
  const first = slots.find((s) => s.at !== null);
  if (!first) return stops.length === 1 ? `One stop: ${stops[0].name}. No time was given.` : `${stops.length} stops, from ${stops[0].name} to ${stops[stops.length - 1].name}. No times were given.`;
  if (minute !== null && at.state !== 'unknown') {
    if (at.state === 'over') return 'This day is over.';
    const next = at.next === null ? null : stops[at.next];
    const then = at.next === null ? null : slots[at.next];
    if (!next || !then) {
      const here = slots[at.here!];
      return `The last stop: ${stops[here.i].name}${here.until !== null ? `, until ${clock(here.until)}` : ''}.`;
    }
    const by = then.at! - (next.way?.minutes ?? 0);
    const way = wayWords(next);
    if (at.here === null || !next.way) return next.transport ? `Next: ${next.name}, leaves at ${clock(then.at!)}, in ${minutesWords(then.at! - minute)}.` : `Next: ${next.name} at ${clock(then.at!)}, in ${minutesWords(then.at! - minute)}.`;
    if (minute >= by) return `Time to go to ${next.name}: ${way}, planned for ${clock(then.at!)}.`;
    return `Leave by ${clock(by)}, in ${minutesWords(by - minute)}, for ${next.name}: ${way}.`;
  }
  const last = [...slots].reverse().find((s) => s.at !== null)!;
  const end = last.until ?? last.at!;
  if (last.i === first.i) return `${stops[first.i].name} at ${clock(first.at!)}.`;
  return `Starts at ${clock(first.at!)} ${stops[first.i].transport ? 'with' : 'at'} ${stops[first.i].name}${last.until !== null ? ` and ends at ${clock(end)} at ${stops[last.i].name}` : `, last stop ${stops[last.i].name} at ${clock(end)}`}.`;
};

/** What running late does, once it is chosen. */
export const lateWords = (before: readonly Slot[], after: readonly Slot[], stops: readonly ItineraryStop[]): string => {
  const moved = after.filter((s, i) => s.at !== null && before[i].at !== null && s.at > before[i].at!);
  const missed = after.filter((s) => s.clashes.some((c) => c.kind === 'late'));
  const tail = missed.length ? ` ${missed.map((s) => stops[s.i].name).join(' and ')} will not wait.` : '';
  if (!moved.length) return missed.length ? tail.trim() : 'The free time in between takes it up. Nothing moves.';
  const last = moved[moved.length - 1];
  return `${moved.length === 1 ? 'One stop moves' : `${moved.length} stops move`}: ${moved.length === 1 ? '' : 'the last one, '}${stops[last.i].name}${moved.length === 1 ? '' : ','} to ${clock(last.at!)}.${tail}`;
};

const LIKELY = 50;
export interface DayWeather {
  range: string | null;
  sky: string | null;
  /** Hours with a chance of rain of half or more. */
  rain: OpenSpan[];
  /** The chance over the whole day, when there are no hours to say it by. */
  chance?: number;
  sunset?: number;
  hours: { from: number; chance: number }[];
}
export const weatherOf = (data: ItineraryArtifact, date: string | undefined, unit: TempUnit): DayWeather | null => {
  const day = date ? data.weather?.daily?.find((d) => d.date === date) : undefined;
  if (!day) return null;
  const hours = (data.weather?.hourly ?? []).filter((h) => h.time.startsWith(date!) && h.precipProb !== undefined).map((h) => ({ from: Number(h.time.slice(11, 13)) * 60, chance: h.precipProb! }));
  const rain: OpenSpan[] = [];
  for (const h of hours) {
    if (h.chance < LIKELY) continue;
    const last = rain[rain.length - 1];
    if (last && last.to === h.from) last.to = h.from + 60;
    else rain.push({ from: h.from, to: h.from + 60 });
  }
  const sunset = day.sunset && /T\d{2}:\d{2}/.test(day.sunset) ? Number(day.sunset.slice(11, 13)) * 60 + Number(day.sunset.slice(14, 16)) : undefined;
  return {
    range: day.minC !== undefined && day.maxC !== undefined ? degreeRange(day.minC, day.maxC, unit) : null,
    sky: day.description?.trim() || null, rain, hours,
    ...(!hours.length && day.precipProb !== undefined ? { chance: day.precipProb } : {}), ...(sunset !== undefined ? { sunset } : {})
  };
};
export const rainWords = (w: DayWeather): string | null =>
  w.rain.length ? `rain likely ${w.rain.map(spanWords).join(' and ')}` : w.chance !== undefined && w.chance >= LIKELY ? `rain likely (${w.chance}%)` : w.hours.length ? 'rain unlikely' : null;
export const weatherWords = (w: DayWeather): string => [w.range, w.sky?.toLowerCase(), rainWords(w)].filter(Boolean).join(', ');
/** Stops in the open while rain is likely. */
export const wetStops = (stops: readonly ItineraryStop[], slots: readonly Slot[], w: DayWeather | null): number[] =>
  !w ? [] : slots.filter((s) => s.at !== null && outside(stops[s.i]) && w.rain.some((r) => s.at! < r.to && (s.until ?? s.at! + 30) > r.from)).map((s) => s.i);

/** Hours at the ends of the drawing: a little room around the day, and now when it is near. */
export const rangeOf = (slots: readonly Slot[], minute: number | null): [number, number] => {
  const times = slots.flatMap((s) => (s.at === null ? [] : [s.at, s.until ?? s.at + 30]));
  if (!times.length) return [540, 1080];
  let [from, to] = [Math.min(...times), Math.max(...times)];
  if (minute !== null && minute > from - 120 && minute < to + 120) [from, to] = [Math.min(from, minute), Math.max(to, minute)];
  return [Math.floor(from / 60) * 60, Math.ceil(Math.max(to, from + 120) / 60) * 60];
};

/** The day as plain words, for somebody else. */
export const dayAsText = (title: string, when: string, stops: readonly ItineraryStop[], slots: readonly Slot[]): string =>
  [[title, when].filter(Boolean).join(', '), ...stops.map((s, i) => [slots[i].at === null ? '' : clock(slots[i].at!), s.name, s.address].filter(Boolean).join('  '))].join('\n');
