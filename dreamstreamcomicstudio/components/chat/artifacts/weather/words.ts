// The sentences of the glance. Each says one thing that helps to decide, from the figures on the card. Pure.
import type { WeatherArtifact } from '../../../../apiTypes';
import { againstUsual, decide, decideDay, wetSpells, type Decision } from '../../../../shared/weather/reading';
import { bestHours, type PlanAnswer } from '../../../../shared/weather/plans';
import { dayOf, hourOf } from '../../../../shared/weather/time';
import type { Forecast, Reader } from './model';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const list = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** "2 pm to 7 pm", with the day when it is not today. */
export const windowWords = (f: Forecast, w: { from: number; to: number }, r: Reader, after?: { from: number }): string => {
  const [a, b] = [f.hours[w.from], f.hours[w.to]];
  const day = dayOf(a.time);
  const end = b ? r.hour(hourOf(b.time)) : r.hour((hourOf(f.hours[w.to - 1].time) + 1) % 24);
  const start = w.from === 0 && f.past !== null ? 'now' : r.hour(hourOf(a.time));
  // The day is said once: "tomorrow, 6 am to 11 am and 6 pm to 7 pm".
  const known = day === f.today ? !after || dayOf(f.hours[after.from].time) === day : after && dayOf(f.hours[after.from].time) === day;
  return `${known ? '' : `${r.day(day, f.today)}, `}${start} to ${end}`;
};

const SUBJECT: Record<string, string> = { temp: 'the temperature', humidity: 'humidity', cloud: 'cloud', uv: 'the strength of the sun', wind: 'wind', rain: 'rain' };

export const planLead = (f: Forecast, answer: PlanAnswer, r: Reader): Decision => {
  const { plan, windows, unknown, nearest } = answer;
  const limits = unknown.length ? `The forecast does not say anything about ${list(unknown.map((l) => SUBJECT[l.id] ?? 'the light'))}.` : null;
  if (windows.length) return { lead: `Good for ${plan.goal}: ${list(windows.slice(0, 2).map((w, i) => windowWords(f, w, r, windows[i - 1])))}.`, advice: limits };
  if (nearest) {
    const h = f.hours[nearest.at];
    return { lead: `No hour is quite right for ${plan.goal}. ${cap(dayOf(h.time) === f.today ? '' : `${r.day(dayOf(h.time), f.today)} `)}${dayOf(h.time) === f.today ? 'About' : 'about'} ${r.hour(hourOf(h.time))} comes nearest: ${list(nearest.fails.map((l) => l.miss))}.`, advice: limits };
  }
  return { lead: `The forecast cannot say which hours suit ${plan.goal}.`, advice: null };
};

export const planFor = (f: Forecast, plan: WeatherArtifact['plan'], most = 25): PlanAnswer | null => (plan && f.hours.length ? bestHours(plan, f.hours.slice(0, most), f.coords) : null);

/** The sentence at the top of the glance, by what the person asked. */
export const glanceWords = (data: WeatherArtifact, f: Forecast, r: Reader): Decision | null => {
  const { focus, usual } = data;
  if (focus && focus > f.today) {
    const day = f.days.find((d) => d.date === focus);
    if (day) return decideDay(day, r, (d) => r.day(d, f.today));
    const last = f.days[f.days.length - 1];
    const usually = usual ? `Usually ${r.temp(usual.highC.low)} to ${r.temp(usual.highC.high)} by day in that week, with rain on ${Math.round(usual.wet * 7) || 'fewer than one'} ${Math.round(usual.wet * 7) === 1 ? 'day' : 'days'} in seven.` : null;
    return { lead: `${last ? `The forecast ends on ${r.day(last.date, f.today)}, before ${r.day(focus, f.today)}.` : 'There is no forecast for that day yet.'}`, advice: usually };
  }
  if (f.over) return null;
  const plan = planFor(f, data.plan);
  if (plan) return planLead(f, plan, r);
  return decide(f.hours, r);
};

/** "About 4° warmer than usual for this week." Null when there is nothing to compare with. */
export const usualWords = (data: WeatherArtifact, f: Forecast, r: Reader): string | null => {
  const { usual } = data;
  // Late in the day the first day's high is what is left of it: tomorrow says more about the week.
  const day = f.days.find((d) => d.date === (data.focus ?? '')) ?? (f.hours[0] && hourOf(f.hours[0].time) >= 13 ? f.days[1] : f.days[0]) ?? f.days[0];
  if (!usual || !day) return null;
  const { way, gap, inside } = againstUsual(day.maxC, usual);
  const name = r.day(day.date, f.today);
  if (way === 'same') return `${cap(name)} is about as warm as usual for this week of the year.`;
  const degrees = Math.max(1, Math.round(Math.abs(r.units.temp === 'F' ? gap * 1.8 : gap)));
  return `${cap(name)} is ${degrees}° ${way} than usual for this week of the year${inside ? '' : ', which is rare'}.`;
};

/** Several places in a sentence: the warmest and the coldest now, then where it will rain. */
export const placesWords = (places: readonly Forecast[], r: Reader): string => {
  const short = (f: Forecast) => f.location.split(',')[0];
  const named = [...places].sort((a, b) => b.now.tempC - a.now.tempC);
  const [warm, cold] = [named[0], named[named.length - 1]];
  const same = Math.round(warm.now.tempC) === Math.round(cold.now.tempC);
  const known = places.filter((f) => f.hours.length > 0 && !f.over);
  const wet = known.filter((f) => {
    const { spells, sure } = wetSpells(f.hours.slice(0, 24));
    return sure && spells.length > 0;
  });
  const rain = known.length < places.length ? '' : wet.length === 0 ? ` It stays dry in ${places.length === 2 ? 'both' : 'all of them'} for the next hours.` : wet.length === places.length ? ` Rain is likely in ${places.length === 2 ? 'both' : 'all of them'}.` : ` Rain is likely in ${list(wet.map(short))}${wet.length < 3 ? `, not in ${list(places.filter((f) => !wet.includes(f)).map(short))}` : ''}.`;
  return `${same ? `It is ${r.temp(warm.now.tempC)} in ${places.length === 2 ? 'both places' : 'all of them'}.` : `${short(warm)} is the warmest at ${r.temp(warm.now.tempC)}, ${short(cold)} the coldest at ${r.temp(cold.now.tempC)}.`}${rain}`;
};

/** The radar's next hour in a sentence: when it starts, when it stops, how hard it comes. */
export const nextHourWords = (steps: readonly { time: string; mmPerHour: number }[], snow: boolean, now: number): string | null => {
  const ahead = steps.map((s) => ({ in: Math.max(0, Math.round((Date.parse(s.time) - now) / 60_000)), mm: s.mmPerHour })).filter((s) => Number.isFinite(s.in));
  if (ahead.length < 3) return null;
  const WET = 0.1;
  const what = snow ? 'snow' : 'rain';
  const last = ahead[ahead.length - 1].in;
  const top = Math.max(...ahead.map((s) => s.mm));
  if (top < WET) return `No ${what} on the radar for the next ${last} minutes.`;
  // The steps forecasters use for light, steady and heavy rain.
  const hard = top < 2.5 ? 'light' : top < 7.6 ? 'steady' : 'heavy';
  const start = ahead.findIndex((s) => s.mm >= WET);
  const stop = ahead.findIndex((s, i) => i > start && ahead.slice(i, i + 2).every((x) => x.mm < WET));
  const about = (m: number) => `about ${Math.max(5, Math.round(m / 5) * 5)} minutes`;
  if (ahead[start].in <= 5) return stop < 0 ? `${cap(hard)} ${what} now, and it goes on for at least ${last} minutes.` : `${cap(hard)} ${what} now, over in ${about(ahead[stop].in)}.`;
  return `${cap(hard)} ${what} starts in ${about(ahead[start].in)}${stop < 0 ? '' : ` and stops in ${about(ahead[stop].in)}`}.`;
};

/** "9 h 14 min". */
export const lengthWords = (ms: number): string => {
  const min = Math.round(ms / 60_000);
  return `${Math.floor(min / 60)} h ${min % 60} min`;
};
