// What a weather card draws, worked out from the data it was given and the time it is now. Pure.
//
// A card stays in a chat for days. Hours that have passed drop out, "now" is taken from the forecast's own hour once the
// reading is old, and a forecast that has run out says so: nothing on the card pretends to be current.
import type { WeatherArtifact, WeatherDaily, WeatherHourly, WeatherPlace } from '../../../../apiTypes';
import { feelsOf, type Say } from '../../../../shared/weather/reading';
import { sunHeight, sunTimes } from '../../../../shared/weather/sky';
import { dayOf, isMoment, momentOf, stampAt } from '../../../../shared/weather/time';
import { formatClock, formatRain, formatTemp, formatWind, unitsOf, type WeatherUnits } from '../../../../shared/weather/units';
import { hourOf } from '../../../../shared/weather/time';

export const HOUR_MS = 3_600_000;

export interface Hour extends WeatherHourly {
  /** The moment it starts. Null when neither the zone nor the place is known. */
  ms: number | null;
  feels: number;
  /** Degrees of the sun above the horizon when it starts. */
  sun: number;
}

export type Now = WeatherArtifact['current'] & { /** Taken from the forecast's own hour, because the reading is older than that. */ forecast?: true };

export interface Forecast {
  location: string;
  tz?: string;
  coords?: { lat: number; lng: number };
  /** From the hour it is now. All of them when the forecast has run out. */
  hours: Hour[];
  /** How far into the first hour it is, 0 to 1. Null when that is not known or the forecast has run out. */
  past: number | null;
  /** The last hour is behind us. */
  over: boolean;
  now: Now;
  today: string;
  days: WeatherDaily[];
}

/** Height of the sun without a position: day and night as the service marks them, and by the clock where it does not. */
const roughSun = (h: WeatherHourly, daily: readonly WeatherDaily[]): number => {
  const clock = hourOf(h.time);
  const day = daily.find((d) => d.date === dayOf(h.time));
  const [rise, set] = [day?.sunrise, day?.sunset].map((s) => (s ? Number(s.slice(11, 13)) + Number(s.slice(14, 16)) / 60 : NaN));
  if (Number.isFinite(rise) && Number.isFinite(set)) return 45 * Math.sin((Math.PI * (clock - rise)) / Math.max(1, set - rise));
  return h.isDay === undefined ? 45 * Math.sin((Math.PI * (clock - 6)) / 12) : h.isDay ? 25 : -25;
};

/** The clock of the place, whatever the hour was written as. */
const placeStamp = (time: string, tz: string | undefined): string => {
  if (!isMoment(time)) return time;
  const ms = Date.parse(time);
  // Cards saved before the zone was kept: the reader's own clock, as they were drawn then.
  return stampAt(ms, tz) ?? stampAt(ms, Intl.DateTimeFormat().resolvedOptions().timeZone) ?? time;
};

export const readForecast = (data: WeatherPlace, nowMs: number): Forecast => {
  const { tz, coords } = data;
  // Cards kept from before hold a day as a full time ("2026-05-01T00:00:00Z"): only its date counts here.
  const daily = (data.daily ?? []).map((d) => (d.date?.length > 10 ? { ...d, date: dayOf(d.date) } : d));
  let before = -Infinity;
  const all = (data.hourly ?? []).flatMap((h): Hour[] => {
    if (!Number.isFinite(h?.tempC)) return [];
    const time = placeStamp(h.time, tz);
    if (Number.isNaN(hourOf(time))) return [];
    let ms = momentOf(h.time, tz, coords?.lng);
    // Clocks go back: the same hour twice is two hours.
    if (ms !== null) {
      if (ms <= before) ms = before + HOUR_MS;
      before = ms;
    }
    return [{ ...h, time, ms, feels: feelsOf(h), sun: ms !== null && coords ? sunHeight(ms, coords.lat, coords.lng) : roughSun({ ...h, time }, daily) }];
  });
  const first = all.findIndex((h) => h.ms === null || h.ms + HOUR_MS > nowMs);
  const over = all.length > 0 && first < 0;
  const hours = over ? all : all.slice(Math.max(0, first));
  const head = hours[0];
  const past = !over && head && head.ms !== null ? Math.max(0, Math.min(1, (nowMs - head.ms) / HOUR_MS)) : null;
  // The reading holds for its own hour. After that the forecast knows better than an old measurement.
  const now: Now =
    !over && first > 0 && head
      ? { tempC: head.tempC, tempF: Math.round(head.tempC * 1.8 + 32), code: head.code, description: '', isDay: head.sun > -0.8, windKph: head.windKph, windGustKph: head.gustKph, windDir: head.windDir, humidity: head.humidity, dewPointC: head.dewPointC, cloudCover: head.cloud, uvIndex: head.uv, precipProb: head.precipProb, feelsLikeC: head.feelsLikeC, forecast: true }
      : data.current;
  const today = head ? dayOf(head.time) : (stampAt(nowMs, tz)?.slice(0, 10) ?? daily[0]?.date ?? '');
  const ahead = daily.filter((d) => Number.isFinite(d.minC) && Number.isFinite(d.maxC) && (over || d.date >= today));
  return { location: data.location, tz, coords, hours, past, over, now, today, days: ahead.length ? ahead : daily.filter((d) => Number.isFinite(d.minC) && Number.isFinite(d.maxC)) };
};

/** The mark of the sun crossing the horizon, in hours from the start of the drawing. */
export interface SunMark {
  at: number;
  up: boolean;
  /** The clock there: "07:42" as a stamp. */
  stamp: string;
}

/** Every sunrise and sunset inside the hours drawn. */
export const sunMarks = (f: Pick<Forecast, 'hours' | 'coords' | 'tz' | 'days'>, count: number): SunMark[] => {
  const [a, b] = [f.hours[0], f.hours[Math.min(count, f.hours.length) - 1]];
  if (!a || !b || a === b) return [];
  if (f.coords && a.ms !== null && b.ms !== null) {
    const from = a.ms;
    return sunTimes(from, b.ms, f.coords.lat, f.coords.lng).map((c) => ({ at: (c.at - from) / HOUR_MS, up: c.up, stamp: stampAt(c.at, f.tz) ?? '' })).filter((m) => m.stamp);
  }
  // Without a position: the times the service sent, on the clock of the hours.
  const base = Date.parse(`${a.time.slice(0, 16)}Z`);
  return f.days
    .flatMap((d) => [{ s: d.sunrise, up: true }, { s: d.sunset, up: false }])
    .flatMap(({ s, up }) => {
      const at = s && !isMoment(s) ? (Date.parse(`${s.slice(0, 16)}Z`) - base) / HOUR_MS : NaN;
      return at >= 0 && at <= count - 1 ? [{ at, up, stamp: s! }] : [];
    })
    .sort((x, y) => x.at - y.at);
};

// ------------------------------------------------------------- words in the reader's units ------

export interface Reader extends Say {
  units: WeatherUnits;
  /** "7:42 pm" from "2026-12-30T19:42". */
  clock(stamp: string): string;
  /** "today", "tomorrow", "Saturday"; with the date from a week on. */
  day(day: string, today: string): string;
  /** "Sat". */
  short(day: string): string;
}

const noon = (day: string): number => Date.parse(`${day}T12:00:00Z`);
const formatDate = (day: string, options: Intl.DateTimeFormatOptions): string => {
  const ms = noon(day);
  return Number.isNaN(ms) ? day : new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(ms);
};

export const readerOf = (temp: 'C' | 'F', locale: string | undefined = typeof navigator === 'undefined' ? undefined : navigator.language): Reader => {
  const units = { ...unitsOf(locale), temp };
  return {
    units,
    temp: (c) => formatTemp(c, temp),
    wind: (k) => formatWind(k, units.wind),
    rain: (m) => formatRain(m, units.rain),
    hour: (h) => formatClock(h, 0, units.hour12),
    clock: (stamp) => formatClock(Number(stamp.slice(11, 13)), Number(stamp.slice(14, 16)), units.hour12),
    day: (day, today) => {
      const ahead = Math.round((noon(day) - noon(today)) / (24 * HOUR_MS));
      if (ahead === 0) return 'today';
      if (ahead === 1) return 'tomorrow';
      return formatDate(day, ahead > 1 && ahead < 7 ? { weekday: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
    },
    short: (day) => formatDate(day, { weekday: 'short' })
  };
};

/** The lowest and highest temperature of what is drawn, with a little air. */
export const span = (values: readonly number[]): [number, number] => {
  const known = values.filter((v) => Number.isFinite(v));
  if (!known.length) return [0, 1];
  const [lo, hi] = [Math.min(...known), Math.max(...known)];
  // A day that hardly changes must not look like a mountain: never less than eight degrees from foot to top.
  const air = Math.max(1, (8 - (hi - lo)) / 2);
  return [lo - air, hi + air];
};

/** What one hour says when it is read. Under about ninety letters. */
export const hourWords = (h: Hour, r: Reader): string => {
  const facts = [r.temp(h.tempC)];
  if (Math.abs(h.feels - h.tempC) >= 2) facts.push(`feels like ${r.temp(h.feels)}`);
  if (h.precipProb !== undefined) facts.push(`rain ${Math.round(h.precipProb)}%${h.rainMm ? `, ${r.rain(h.rainMm)}` : ''}`);
  else if (h.rainMm !== undefined) facts.push(h.rainMm > 0 ? r.rain(h.rainMm) : 'no rain');
  if (h.gustKph !== undefined && h.gustKph >= 30) facts.push(`gusts ${r.wind(h.gustKph)}`);
  else if (h.windKph !== undefined) facts.push(`wind ${r.wind(h.windKph)}`);
  return `${r.hour(hourOf(h.time))}: ${facts.join(', ')}`;
};

export const dayWords = (d: WeatherDaily, r: Reader, today: string): string => {
  const name = r.day(d.date, today);
  const facts = [`${r.temp(d.minC)} to ${r.temp(d.maxC)}`];
  if (d.precipProb !== undefined) facts.push(`rain ${Math.round(d.precipProb)}%${d.rainMm ? `, ${r.rain(d.rainMm)}` : ''}`);
  else if (d.rainMm !== undefined) facts.push(d.rainMm > 0 ? r.rain(d.rainMm) : 'no rain');
  if (d.gustKph !== undefined && d.gustKph >= 30) facts.push(`gusts ${r.wind(d.gustKph)}`);
  if (d.uvMax !== undefined && d.uvMax >= 3) facts.push(`UV ${Math.round(d.uvMax)}`);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}: ${facts.join(', ')}`;
};
