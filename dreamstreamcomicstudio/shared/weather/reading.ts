// What a forecast means, in words: when it is dry, when it rains, what to take, how it compares with other years. Pure,
// and used on both sides: the card writes it in the reader's units, the server tells it to the model.
//
// Nothing here is guessed. A figure the service left out makes no sentence; a chance under a half is said as a chance.
import type { WeatherDaily, WeatherHourly, WeatherUsual } from '../../apiTypes.js';
import { dayOf, hourOf } from './time.js';

/** How the reader wants figures and hours written. */
export interface Say {
  temp(c: number): string;
  wind(kph: number): string;
  rain(mm: number): string;
  /** A whole hour, 0 to 23: "7 pm". */
  hour(h: number): string;
}

const WET_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]);
export const isWetCode = (code: number): boolean => WET_CODES.has(code);
export const isSnowCode = (code: number): boolean => (code >= 71 && code <= 77) || code === 85 || code === 86;
export const isThunderCode = (code: number): boolean => code >= 95;

const SKY: Record<number, string> = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Freezing fog' };

const FALLING: Record<number, string> = {
  51: 'light drizzle', 53: 'drizzle', 55: 'drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'sleet', 67: 'sleet',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow', 80: 'light showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'rain and thunder', 96: 'thunder and hail', 99: 'thunder and hail'
};
/** The sky of a code in two or three words, as one says it. */
export const skyWords = (code: number, sent?: string): string => {
  const falling = FALLING[code];
  return SKY[code] ?? (sent?.trim() || (falling ? falling[0].toUpperCase() + falling.slice(1) : 'Sky not reported'));
};

/** 2: more likely wet than not. 1: a fair chance. 0: dry. */
export const wetness = (h: Pick<WeatherHourly, 'code' | 'precipProb' | 'rainMm'>): 0 | 1 | 2 => {
  const { precipProb: chance, rainMm: mm } = h;
  if (chance !== undefined) {
    if (chance >= 50) return mm === 0 ? 1 : 2;
    if (mm !== undefined && mm >= 0.5 && chance >= 35) return 2;
    return chance >= 25 ? 1 : 0;
  }
  if (mm !== undefined) return mm >= 0.2 ? 2 : mm > 0 ? 1 : 0;
  return isWetCode(h.code) ? 2 : 0;
};

/** Hours that hang together, `to` not included. One dry hour does not break a wet stretch. */
export interface Spell {
  from: number;
  to: number;
  what: string;
  /** Highest chance in it (%), and all that falls (mm), when the service gave them. */
  chance?: number;
  mm?: number;
}

const group = (hours: readonly WeatherHourly[], least: 1 | 2): Spell[] => {
  const out: Spell[] = [];
  for (let i = 0; i < hours.length; i += 1) {
    if (wetness(hours[i]) < least) continue;
    const last = out[out.length - 1];
    if (last && i - last.to <= 1) last.to = i + 1;
    else out.push({ from: i, to: i + 1, what: '' });
  }
  return out.map((s) => {
    const inside = hours.slice(s.from, s.to);
    const chances = inside.map((h) => h.precipProb).filter((n): n is number => n !== undefined);
    const mms = inside.map((h) => h.rainMm).filter((n): n is number => n !== undefined);
    return { ...s, what: nameOf(inside), ...(chances.length ? { chance: Math.max(...chances) } : {}), ...(mms.length === inside.length ? { mm: mms.reduce((a, b) => a + b, 0) } : {}) };
  });
};

/** What falls over these hours, by the service's own words: thunder counts whenever it is there, otherwise the most common one. */
const nameOf = (hours: readonly WeatherHourly[]): string => {
  const words = hours.filter((h) => isWetCode(h.code)).map((h) => FALLING[h.code]);
  const thunder = words.find((w) => w.includes('thunder'));
  if (thunder) return thunder;
  const count = new Map<string, number>();
  words.forEach((w) => count.set(w, (count.get(w) ?? 0) + 1));
  const top = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (top) return top;
  return hours.every((h) => h.tempC <= 0) ? 'snow' : 'rain';
};

/** The stretches that will more likely be wet than dry, or, when there are none, those with a fair chance. */
export const wetSpells = (hours: readonly WeatherHourly[]): { spells: Spell[]; sure: boolean } => {
  const sure = group(hours, 2);
  return sure.length ? { spells: sure, sure: true } : { spells: group(hours, 1), sure: false };
};

export type Part = 'night' | 'morning' | 'afternoon' | 'evening';
export const partOf = (hour: number): Part => (hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 22 ? 'evening' : 'night');
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The end of the hours, in words that fit how sure one can be that far out. */
const untilAtLeast = (hours: readonly WeatherHourly[]): string => {
  const [first, last] = [hours[0].time, hours[hours.length - 1].time];
  const part = partOf(hourOf(last));
  if (dayOf(first) === dayOf(last)) return part === 'night' ? 'midnight' : `this ${part}`;
  // The small hours belong to the night that began the evening before.
  return part === 'night' ? (hourOf(last) < 5 ? 'after midnight' : 'tomorrow night') : `tomorrow ${part}`;
};

export interface Decision {
  /** What happens: "Dry until about 7 pm, then rain through the night." */
  lead: string;
  /** What to do about it: "Take an umbrella and a jacket for the evening." */
  advice: string | null;
}

const list = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

const rainLead = (hours: readonly WeatherHourly[], say: Say): string => {
  const { spells, sure } = wetSpells(hours);
  const clock = (i: number) => say.hour(hourOf(hours[i].time));
  const nextDay = (i: number) => dayOf(hours[i].time) !== dayOf(hours[0].time);
  /** An hour with its day when it is not today: "7 am tomorrow". The small hours need none: they follow the evening. */
  const about = (i: number) => `${clock(i)}${nextDay(i) && hourOf(hours[i].time) >= 5 ? ' tomorrow' : ''}`;
  const n = hours.length;

  if (!spells.length) {
    const day = hours.filter((h) => h.isDay !== false);
    const sunny = day.length >= 3 && day.filter((h) => h.code <= 1).length >= day.length * 0.6;
    const grey = day.length >= 3 && day.every((h) => h.code >= 3);
    const foggy = hours.slice(0, 6).some((h) => h.code === 45 || h.code === 48);
    return `Dry${sunny ? ' and mostly sunny' : foggy ? ' with some fog' : grey ? ' but grey' : ''} until at least ${untilAtLeast(hours)}.`;
  }
  const s = spells[0];
  if (!sure) {
    const when = s.from === 0 ? `until about ${s.to < n ? about(s.to) : about(n - 1)}` : s.to >= n || s.to - s.from <= 1 ? `from about ${about(s.from)}` : `between about ${about(s.from)} and ${about(s.to)}`;
    const other = spells.length > 1 ? ', and later again' : '';
    return `Probably dry. There is ${s.chance !== undefined ? `a ${Math.round(s.chance)}% chance` : 'some chance'} of ${s.what} ${when}${other}.`;
  }
  const stop = s.to < n ? hourOf(hours[s.to].time) : null;
  const start = hourOf(hours[s.from].time);
  const overnight = (start >= 17 || start < 5) && (stop === null || (stop >= 4 && stop <= 8 && dayOf(hours[Math.min(s.to, n - 1)].time) !== dayOf(hours[s.from].time)) || (start < 5 && stop >= 4 && stop <= 8));
  const long = stop === null && !overnight;
  const then = spells[1] ? `, and ${spells[1].what === s.what ? 'again' : spells[1].what} from about ${about(spells[1].from)}` : '';

  if (s.from === 0) {
    const end = overnight ? 'through the night' : long ? (n >= 20 ? 'for most of the next 24 hours' : 'for the hours ahead') : `until about ${about(s.to)}`;
    return `${cap(s.what)} ${end}${long ? '' : then ? then : ', then dry'}.`;
  }
  const end = overnight ? ' through the night' : long ? '' : s.to - s.from <= 1 ? '' : ` until about ${about(s.to)}`;
  if (s.from === 1) return `${cap(s.what)} within the hour${end ? `,${end}` : ''}${then}.`;
  return `Dry until about ${about(s.from)}, then ${s.what}${end}${then}.`;
};

/** Gusts from here on move bins and break umbrellas (Beaufort 7 and up is 50 km/h). */
export const STRONG_GUST_KPH = 50;
/** The World Health Organization calls 6 and more high: shade in the middle of the day. */
export const HIGH_UV = 6;
/** From 3 on it advises to cover up. */
export const COVER_UV = 3;

/** The unbroken hours around the strongest one that reach a level: [first, one past the last], or null. */
export const hoursOver = (values: readonly (number | undefined)[], level: number): [number, number] | null => {
  let top = -1;
  values.forEach((v, i) => {
    if (v !== undefined && v >= level && (top < 0 || v > (values[top] ?? -Infinity))) top = i;
  });
  if (top < 0) return null;
  let [a, b] = [top, top + 1];
  while (a > 0 && (values[a - 1] ?? -Infinity) >= level) a -= 1;
  while (b < values.length && (values[b] ?? -Infinity) >= level) b += 1;
  return [a, b];
};

const advise = (hours: readonly WeatherHourly[], say: Say): string | null => {
  const today = dayOf(hours[0].time);
  const at = (h: WeatherHourly) => hourOf(h.time);
  const clock = (i: number) => say.hour(at(hours[Math.min(i, hours.length - 1)]));
  const temps = hours.map(feelsOf);
  const hottest = temps.indexOf(Math.max(...temps));
  const gusts = hours.map((h) => h.gustKph);
  const windiest = hoursOver(gusts, STRONG_GUST_KPH);
  const thunder = hours.findIndex((h) => isThunderCode(h.code) || (h.thunder ?? 0) >= 30);

  if (windiest) {
    const top = Math.max(...gusts.filter((g): g is number => g !== undefined));
    if (top >= 75) return `Gusts reach ${say.wind(top)} around ${clock(gusts.indexOf(top))}: tie things down and keep away from trees.`;
  }
  if (thunder >= 0) return thunder === 0 ? 'Thunder is possible now: stay inside while it lasts.' : `Thunder is possible from about ${clock(thunder)}: plan to be inside by then.`;
  if (temps[hottest] >= 32) return `Hot, up to ${say.temp(temps[hottest])} at about ${clock(hottest)}: keep to the shade then.`;

  const { spells, sure } = wetSpells(hours);
  const wetAwake = sure ? spells.flatMap((s) => hours.slice(s.from, s.to)).find((h) => at(h) >= 7 && at(h) < 23) : undefined;
  const snow = wetAwake && spells.some((s) => s.what.includes('snow'));
  // Ice needs water first and frost after it.
  const wetFirst = hours.findIndex((h) => wetness(h) === 2);
  if (wetFirst >= 0 && hours.slice(wetFirst).some((h) => h.tempC <= 0) && hours[wetFirst].tempC > 0) return 'It drops below freezing after the rain: watch for ice.';

  const evening = hours.filter((h) => dayOf(h.time) === today && at(h) >= 18 && at(h) < 24);
  const now = at(hours[0]);
  const dayHigh = Math.max(...hours.filter((h) => dayOf(h.time) === today).map((h) => h.tempC));
  const cool = evening.length && now < 20 ? Math.min(...evening.map(feelsOf)) : null;
  const jacket = cool !== null && cool < 15 && dayHigh - cool >= 5 && dayHigh >= 13;

  const takes: string[] = [];
  if (wetAwake && !snow) takes.push(windiest ? 'a rain jacket, it is too windy for an umbrella' : 'an umbrella');
  if (jacket) takes.push('a jacket');
  if (takes.length) {
    const wetPart = wetAwake ? partOf(at(wetAwake)) : null;
    const wetDay = wetAwake && dayOf(wetAwake.time) !== today;
    // Both are wanted in the evening, or each says its own time.
    if (wetPart && jacket && wetPart === 'evening' && !wetDay && !windiest) return `Take ${list(takes)} for the evening.`;
    if (wetPart) {
      const soon = wetAwake === hours[0] || (!wetDay && wetPart === partOf(now));
      return `Take ${takes[0]}${windiest ? '' : soon ? ' if you go out now' : wetDay ? ` for tomorrow ${wetPart}` : ` for the ${wetPart}`}.`;
    }
    return 'Take a jacket for the evening.';
  }
  if (snow) return 'Wear warm shoes and leave more time for the road.';
  if (windiest) return `Gusts reach ${say.wind(Math.max(...gusts.filter((g): g is number => g !== undefined)))} around ${clock(gusts.indexOf(Math.max(...gusts.map((g) => g ?? -1))))}.`;
  const strong = hoursOver(hours.map((h) => (dayOf(h.time) === today || now >= 17 ? h.uv : undefined)), HIGH_UV);
  if (strong) return `Strong sun from ${clock(strong[0])} to ${clock(strong[1])}: cover up or stay in the shade.`;
  if (Math.max(...temps) <= 0) return `It stays below freezing, ${say.temp(Math.min(...temps))} at the coldest.`;
  if (Math.max(...temps) < 10) return `Cold: ${say.temp(Math.max(...temps))} at best, so wear a warm coat.`;
  return spells.length ? null : 'You do not need an umbrella.';
};

/** The sentence that decides something, from the hours ahead (at most the first 24). Null when there are no hours. */
export const decide = (hours: readonly WeatherHourly[], say: Say): Decision | null => {
  const ahead = hours.slice(0, 24);
  if (!ahead.length || ahead.some((h) => Number.isNaN(hourOf(h.time)))) return null;
  return { lead: rainLead(ahead, say), advice: advise(ahead, say) };
};

/** Which day it is, as one says it: "today", "tomorrow", "Saturday". */
export type NameDay = (day: string) => string;

/** One day of the forecast in a sentence, for a day the person asked about. */
export const decideDay = (d: WeatherDaily, say: Say, name: NameDay): Decision => {
  const range = `${say.temp(d.minC)} to ${say.temp(d.maxC)}`;
  const called = name(d.date);
  const on = /^(?:today|tomorrow)$/.test(called) ? called : `on ${called}`;
  const what = isWetCode(d.code) ? FALLING[d.code] : d.maxC <= 0 ? 'snow' : 'rain';
  const known = d.precipProb !== undefined ? d.precipProb >= 50 : d.rainMm !== undefined ? d.rainMm >= 1 : isWetCode(d.code);
  const amount = d.rainMm !== undefined && d.rainMm > 0 ? say.rain(d.rainMm) : null;
  if (known) {
    const facts = [d.precipProb !== undefined ? `${Math.round(d.precipProb)}%` : null, amount ? `about ${amount}` : null].filter(Boolean).join(', ');
    return { lead: `${cap(what)} ${what.endsWith('showers') ? 'are' : 'is'} likely ${on}${facts ? ` (${facts})` : ''}, ${range}.`, advice: isSnowCode(d.code) ? 'Wear warm shoes and leave more time for the road.' : 'Take an umbrella.' };
  }
  const chance = d.precipProb !== undefined && d.precipProb >= 25 ? Math.round(d.precipProb) : null;
  const sky = isWetCode(d.code) ? null : skyWords(d.code, d.description).toLowerCase();
  return {
    lead: chance !== null ? `Probably dry ${on}, with a ${chance}% chance of ${what}, ${range}.` : `Dry${sky ? ` and ${sky}` : ''} ${on}, ${range}.`,
    advice: (d.gustKph ?? 0) >= STRONG_GUST_KPH ? `Gusts reach ${say.wind(d.gustKph!)}.` : (d.uvMax ?? 0) >= HIGH_UV ? 'The sun is strong in the middle of the day: cover up.' : null
  };
};

/**
 * How warm it feels: the service's own figure, or the wind chill (10 °C and colder) and heat index (27 °C and warmer)
 * of the US National Weather Service. In between the air feels as warm as it is, and nothing is added.
 */
export const feelsOf = (h: { tempC: number; feelsLikeC?: number; windKph?: number; humidity?: number }): number => {
  const { tempC: t, windKph: v, humidity: rh } = h;
  if (h.feelsLikeC !== undefined) return h.feelsLikeC;
  if (t <= 10 && v !== undefined && v > 4.8) return Math.min(t, 13.12 + 0.6215 * t - 11.37 * v ** 0.16 + 0.3965 * t * v ** 0.16);
  if (t >= 27 && rh !== undefined && rh >= 40) {
    const f = t * 1.8 + 32;
    const heat =
      -42.379 + 2.04901523 * f + 10.14333127 * rh - 0.22475541 * f * rh - 0.00683783 * f * f - 0.05481717 * rh * rh + 0.00122874 * f * f * rh + 0.00085282 * f * rh * rh - 0.00000199 * f * f * rh * rh;
    return Math.max(t, (heat - 32) / 1.8);
  }
  return t;
};

/** How the air feels by its dew point: the steps the US National Weather Service uses (55 and 65 °F). */
export const dewWords = (dewC: number, tempC: number): string =>
  tempC < 15 ? (tempC - dewC <= 2 ? 'damp' : 'fresh') : dewC <= 12.8 ? 'dry and pleasant' : dewC < 18.3 ? 'a little sticky' : dewC < 21 ? 'sticky' : 'very muggy';

/** The World Health Organization's names for the UV index. */
export const uvWords = (uv: number): string => (uv < 2.5 ? 'low' : uv < 5.5 ? 'moderate' : uv < 7.5 ? 'high' : uv < 10.5 ? 'very high' : 'extreme');

export const airWords = (usAqi: number): string =>
  usAqi <= 50 ? 'good' : usAqi <= 100 ? 'fair' : usAqi <= 150 ? 'poor for people with asthma or heart trouble' : usAqi <= 200 ? 'unhealthy' : usAqi <= 300 ? 'very unhealthy' : 'dangerous';

export interface Against {
  /** Degrees Celsius above (or below) the middle for the week. */
  gap: number;
  /** Inside the range eight days in ten fall in. */
  inside: boolean;
  /** "warmer", "cooler" or "same". */
  way: 'warmer' | 'cooler' | 'same';
}

/** A day's highest temperature against the same week of past years. */
export const againstUsual = (highC: number, usual: WeatherUsual): Against => {
  const gap = highC - usual.highC.mid;
  return { gap, inside: highC >= usual.highC.low && highC <= usual.highC.high, way: Math.abs(gap) < 1.5 ? 'same' : gap > 0 ? 'warmer' : 'cooler' };
};

/** Days worth naming: the warmest, the coldest, the driest pick. For the model and for a screen reader. */
export const daysInWords = (days: readonly WeatherDaily[], say: Say, name: (day: string) => string): string =>
  days
    .map((d) => `${name(d.date)}: ${say.temp(d.minC)} to ${say.temp(d.maxC)}, ${skyWords(d.code, d.description).toLowerCase()}${d.precipProb !== undefined ? `, rain ${Math.round(d.precipProb)}%` : ''}${d.rainMm ? ` (${say.rain(d.rainMm)})` : ''}`)
    .join('; ');
