// Weather via MET Norway Locationforecast 2.0 — free, global, and licensed for
// commercial use (NLOD/CC BY 4.0, attribution required). This is the PRIMARY
// weather source for the commercial product: Open-Meteo is asked only with a paid
// key or a self-hosted instance (see weather.ts).
//
// TOS requirements honored here (https://api.met.no/doc/TermsOfService):
//   - identifying User-Agent with contact info (override via MET_USER_AGENT)
//   - coordinates truncated to max 4 decimals
//   - attribution: callers surface "Weather data by MET Norway" (weather.ts).

import type { WeatherArtifact, WeatherDaily, WeatherHourly } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { localStamp, sunDay } from '../../lib/geo/sun.js';
import { fetchJson } from './http.js';

const MET_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';

export const metUserAgent = (): string =>
  process.env.MET_USER_AGENT || 'DreamStreamComicStudio/1.0 (+https://dreamstreamstudio.ai; support@dreamstreamstudio.ai)';

// MET symbol_code (suffix stripped) → nearest WMO interpretation code, so the
// existing WeatherCard icon/description pipeline works unchanged.
const SYMBOL_TO_WMO: Record<string, number> = {
  clearsky: 0, fair: 1, partlycloudy: 2, cloudy: 3, fog: 45,
  lightrain: 61, rain: 63, heavyrain: 65,
  lightrainshowers: 80, rainshowers: 81, heavyrainshowers: 82,
  lightsleet: 66, sleet: 66, heavysleet: 67,
  lightsleetshowers: 66, sleetshowers: 66, heavysleetshowers: 67,
  lightsnow: 71, snow: 73, heavysnow: 75,
  lightsnowshowers: 85, snowshowers: 85, heavysnowshowers: 86
};

/** Map a MET Norway symbol_code (e.g. "lightrainshowers_day") to a WMO code. */
export const metnoSymbolToWmo = (symbolCode: string): number => {
  const base = symbolCode.split('_')[0].toLowerCase();
  if (base.includes('thunder')) return 95;
  if (SYMBOL_TO_WMO[base] !== undefined) return SYMBOL_TO_WMO[base];
  // Unknown compound (new codes appear occasionally) — coarse keyword fallback.
  if (base.includes('snow')) return 73;
  if (base.includes('sleet')) return 66;
  if (base.includes('rain')) return 63;
  if (base.includes('cloud')) return 3;
  return 1;
};

/** Day/night from the symbol suffix, else a longitude-based local-hour estimate. */
export const metnoIsDay = (symbolCode: string | undefined, isoTime: string, lon: number): boolean => {
  if (symbolCode?.endsWith('_day')) return true;
  if (symbolCode?.endsWith('_night')) return false;
  const utcHour = new Date(isoTime).getUTCHours() + new Date(isoTime).getUTCMinutes() / 60;
  const localHour = (utcHour + lon / 15 + 24) % 24;
  return localHour >= 6 && localHour < 18;
};

interface MetEntry {
  time: string;
  data?: {
    instant?: { details?: Record<string, number> };
    next_1_hours?: { summary?: { symbol_code?: string }; details?: Record<string, number> };
    next_6_hours?: { summary?: { symbol_code?: string }; details?: Record<string, number> };
    next_12_hours?: { summary?: { symbol_code?: string }; details?: Record<string, number> };
  };
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const kph = (ms?: number): number | undefined => (ms === undefined ? undefined : Math.round(ms * 3.6 * 10) / 10);

/** How many hours a weather card carries: two days, for "tomorrow" and for the best hours. */
export const FORECAST_HOURS = 48;
/** Only the figures the service gave: a missing one stays out of the card. */
export const given = <T extends object>(figures: T): Partial<T> => Object.fromEntries(Object.entries(figures).filter(([, v]) => v !== undefined)) as Partial<T>;

const entrySymbol = (e: MetEntry): string | undefined =>
  e.data?.next_1_hours?.summary?.symbol_code || e.data?.next_6_hours?.summary?.symbol_code || e.data?.next_12_hours?.summary?.symbol_code;

const entryPrecipProb = (e: MetEntry): number | undefined =>
  num(e.data?.next_1_hours?.details?.probability_of_precipitation) ??
  num(e.data?.next_6_hours?.details?.probability_of_precipitation);

/** The raw forecast series of one point, and when it was made. Throws when there is none. */
const fetchSeries = async (lat: number, lng: number, signal?: AbortSignal): Promise<{ series: MetEntry[]; madeAt?: string; elevationM?: number }> => {
  // TOS: max 4 decimals — also makes responses cacheable on their side.
  const la = Math.round(lat * 1e4) / 1e4;
  const lo = Math.round(lng * 1e4) / 1e4;
  const data = await fetchJson<{ geometry?: { coordinates?: unknown[] }; properties?: { meta?: { updated_at?: unknown }; timeseries?: MetEntry[] } }>(`${MET_URL}?lat=${la}&lon=${lo}`, { signal, timeoutMs: 8_000, headers: { 'User-Agent': metUserAgent() } });
  const series = data?.properties?.timeseries || [];
  if (!series.length) throw new Error('MET Norway returned no forecast data');
  const made = data?.properties?.meta?.updated_at;
  const height = num(data?.geometry?.coordinates?.[2]);
  return { series, ...(height !== undefined ? { elevationM: Math.round(height) } : {}), ...(typeof made === 'string' && !Number.isNaN(Date.parse(made)) ? { madeAt: made } : {}) };
};

/** One whole day of the forecast, by the clock of the place. */
export interface MetnoDay {
  date: string;
  highC: number;
  lowC: number;
  /** Percent. Left out when the service gave none for part of the day: missing is not dry. */
  rainChance?: number;
  /** WMO code of the weather nearest to early afternoon. */
  code?: number;
}

/** The place's own date and hour at a moment: by its time zone, or by the sun when the zone is unknown. */
const localClock = (lng: number, tz?: string): ((ms: number) => { date: string; hour: number }) => {
  let fmt: Intl.DateTimeFormat | null = null;
  try {
    if (tz) fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' });
  } catch {
    fmt = null;
  }
  return (ms) => {
    if (!fmt) {
      const d = new Date(ms + Math.round(lng / 15) * 3_600_000);
      return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
    }
    const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
  };
};

/** The next days for the card, today's remaining hours first, each by the clock of the place (its zone, or the sun). */
export const aggregateMetnoDaily = (series: MetEntry[], describe: (code: number) => string, lng = 0, tz?: string): WeatherDaily[] => {
  const clock = localClock(lng, tz);
  const byDate = new Map<string, { e: MetEntry; hour: number; six: boolean }[]>();
  series.forEach((e, i) => {
    const at = Date.parse(e.time);
    if (Number.isNaN(at)) return;
    const next = series[i + 1] ? Date.parse(series[i + 1].time) : NaN;
    const six = !(e.data?.next_1_hours && next - at === 3_600_000) && !!e.data?.next_6_hours;
    // A block of six hours belongs to the day its middle falls in.
    const { date, hour } = clock(six ? at + 3 * 3_600_000 : at);
    byDate.set(date, [...(byDate.get(date) ?? []), { e, hour, six }]);
  });
  const days: WeatherDaily[] = [];
  for (const [date, entries] of byDate) {
    const temps = entries
      .flatMap(({ e, six }) => {
        const block = six ? e.data?.next_6_hours?.details : undefined;
        return [num(e.data?.instant?.details?.air_temperature), num(block?.air_temperature_max), num(block?.air_temperature_min)];
      })
      .filter((t): t is number => t !== undefined);
    // Representative symbol: the entry closest to early afternoon that carries a summary.
    const midday = entries.filter(({ e }) => entrySymbol(e)).sort((x, y) => Math.abs(x.hour - 13) - Math.abs(y.hour - 13))[0];
    if (!temps.length || !midday) continue;
    const code = metnoSymbolToWmo(entrySymbol(midday.e)!);
    const probs = entries.map(({ e }) => entryPrecipProb(e)).filter((p): p is number => p !== undefined);
    const most = (key: string): number | undefined => {
      const known = entries.map(({ e }) => num(e.data?.instant?.details?.[key])).filter((v): v is number => v !== undefined);
      return known.length ? Math.max(...known) : undefined;
    };
    const uvMax = most('ultraviolet_index_clear_sky');
    const [wind, gust] = [kph(most('wind_speed')), kph(most('wind_speed_of_gust'))];
    // Every part of the day must have its amount: a sum with a hole in it would say less rain than there is.
    const amounts = entries.map(({ e, six }) => num((six ? e.data?.next_6_hours : e.data?.next_1_hours)?.details?.precipitation_amount));
    const rain = amounts.every((a) => a !== undefined) ? amounts.reduce((a, b) => a! + b!, 0) : undefined;
    days.push({
      date,
      minC: Math.min(...temps),
      maxC: Math.max(...temps),
      code,
      description: describe(code),
      precipProb: probs.length ? Math.round(Math.max(...probs)) : undefined,
      uvMax,
      ...(rain !== undefined ? { rainMm: Math.round(rain * 10) / 10 } : {}),
      ...(wind !== undefined ? { windKph: wind } : {}),
      ...(gust !== undefined ? { gustKph: gust } : {})
    });
    if (days.length >= 7) break;
  }
  return days;
};

/** Hours a day must have in the series. Six-hour blocks do not start at every place's midnight, so a few may be missing. */
const WHOLE_DAY_HOURS = 21;

/**
 * The days the series covers from morning to night. It is hourly for two or three days and then in blocks of six
 * hours; a block belongs to the day its middle falls in. Its own highest and lowest temperature count too: the
 * figure at the start of the block misses the afternoon.
 */
export const wholeMetnoDays = (series: MetEntry[], lng: number, tz?: string): MetnoDay[] => {
  const clock = localClock(lng, tz);
  interface Day { hours: number; temps: number[]; chances: (number | undefined)[]; symbols: { off: number; code: string }[] }
  const days = new Map<string, Day>();
  series.forEach((e, i) => {
    const at = Date.parse(e.time);
    const next = series[i + 1] ? Date.parse(series[i + 1].time) : NaN;
    const hours = e.data?.next_1_hours && next - at === 3_600_000 ? 1 : e.data?.next_6_hours ? 6 : 0;
    if (Number.isNaN(at) || !hours) return;
    const mid = clock(at + hours * 1_800_000);
    const day = days.get(mid.date) ?? { hours: 0, temps: [], chances: [], symbols: [] };
    days.set(mid.date, day);
    day.hours += hours;
    const six = e.data?.next_6_hours?.details;
    const block = hours === 6 ? [num(six?.air_temperature_max), num(six?.air_temperature_min)] : [];
    day.temps.push(...[num(e.data?.instant?.details?.air_temperature), ...block].filter((t): t is number => t !== undefined));
    day.chances.push(num(hours === 1 ? e.data?.next_1_hours?.details?.probability_of_precipitation : six?.probability_of_precipitation) ?? num(six?.probability_of_precipitation));
    const code = entrySymbol(e);
    if (code) day.symbols.push({ off: Math.abs(mid.hour - 13), code });
  });
  return [...days]
    .filter(([, d]) => d.hours >= WHOLE_DAY_HOURS && d.temps.length > 0)
    .map(([date, d]) => {
      const chances = d.chances.filter((c): c is number => c !== undefined);
      const symbol = d.symbols.sort((a, b) => a.off - b.off)[0];
      return {
        date,
        highC: Math.max(...d.temps),
        lowC: Math.min(...d.temps),
        // The chance of rain some time in the day is at least that of its wettest part.
        ...(chances.length === d.chances.length ? { rainChance: Math.round(Math.max(...chances)) } : {}),
        ...(symbol ? { code: metnoSymbolToWmo(symbol.code) } : {})
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
};

const dayCache = new TtlCache<MetnoDay[]>(30 * 60_000, 300);
/** Test hook. */
export const __resetMetnoDays = (): void => dayCache.clear();

/** The next whole days at a place (about nine), without the temperature strip and the current weather. */
export const getMetnoDays = (lat: number, lng: number, tz?: string): Promise<MetnoDay[]> =>
  dayCache.getOrSet(`${lat.toFixed(2)}:${lng.toFixed(2)}:${tz ?? ''}`, async () => wholeMetnoDays((await fetchSeries(lat, lng)).series, lng, tz));

/** A clock time at the place, as the card prints it: "2026-12-30T15:00", no offset. */
const placeTime = (iso: string, lng: number, tz?: string): string => {
  const ms = Date.parse(iso);
  return localStamp(ms, tz) ?? new Date(ms + Math.round(lng / 15) * 3_600_000).toISOString().slice(0, 16);
};

/** The same few points serve everybody near them for as long as the service keeps a forecast. */
const cloudCache = new TtlCache<{ points: [at: number, cover: number][]; readAt: number }>(30 * 60_000, 300);
/** Tests only. */
export const __resetMetnoCloud = (): void => cloudCache.clear();

/** The part of the sky under cloud (0 to 100) for the whole forecast: by the hour for two days, then every six hours. */
export const getMetnoCloud = (lat: number, lng: number): Promise<{ points: [at: number, cover: number][]; readAt: number }> =>
  cloudCache.getOrSet(`${lat.toFixed(2)},${lng.toFixed(2)}`, async () => {
    const { series } = await fetchSeries(Number(lat.toFixed(2)), Number(lng.toFixed(2)));
    const points = series.flatMap((e): [number, number][] => {
      const at = Date.parse(e.time);
      const cover = num(e.data?.instant?.details?.cloud_area_fraction);
      return Number.isNaN(at) || cover === undefined ? [] : [[at, Math.round(Math.min(100, Math.max(0, cover)))]];
    });
    if (!points.length) throw new Error('MET Norway returned no cloud data');
    return { points, readAt: Date.now() };
  });

/** Sunrise and sunset by the clock of the place: worked out, because the forecast has none. */
export const withSun = (days: WeatherDaily[], lat: number, lng: number, tz?: string): WeatherDaily[] =>
  tz
    ? days.map((d) => {
        const sun = sunDay(lat, lng, d.date, tz);
        return sun.sunrise === undefined || sun.sunset === undefined ? d : { ...d, sunrise: d.sunrise ?? localStamp(sun.sunrise, tz), sunset: d.sunset ?? localStamp(sun.sunset, tz) };
      })
    : days;

/** Fetch a full WeatherArtifact from MET Norway for already-geocoded coordinates. */
export const getMetNoWeather = async (
  lat: number,
  lng: number,
  label: string,
  describe: (code: number) => string,
  signal?: AbortSignal,
  tz?: string
): Promise<WeatherArtifact> => {
  const lo = Math.round(lng * 1e4) / 1e4;
  const { series, madeAt, elevationM } = await fetchSeries(lat, lng, signal);

  // The first entry with a temperature is "now": a missing figure is never shown as zero degrees.
  const nowEntry = series.slice(0, 3).find((e) => num(e.data?.instant?.details?.air_temperature) !== undefined);
  if (!nowEntry) throw new Error('MET Norway returned no temperature for now');
  const d = nowEntry.data?.instant?.details || {};
  const symbol = entrySymbol(nowEntry);
  const code = symbol ? metnoSymbolToWmo(symbol) : 3;
  const tempC = num(d.air_temperature)!;
  const wind = kph(num(d.wind_speed));

  const hourly: WeatherHourly[] = series
    .filter((e) => e.data?.next_1_hours && entrySymbol(e) && num(e.data.instant?.details?.air_temperature) !== undefined)
    .slice(0, FORECAST_HOURS)
    .map((e) => {
      const sym = entrySymbol(e)!;
      const now = e.data?.instant?.details ?? {};
      const hour = e.data?.next_1_hours?.details ?? {};
      return {
        time: placeTime(e.time, lng, tz),
        tempC: num(e.data?.instant?.details?.air_temperature)!,
        code: metnoSymbolToWmo(sym),
        precipProb: entryPrecipProb(e),
        isDay: metnoIsDay(sym, e.time, lo),
        ...given({
          rainMm: num(hour.precipitation_amount),
          thunder: num(hour.probability_of_thunder),
          windKph: kph(num(now.wind_speed)),
          gustKph: kph(num(now.wind_speed_of_gust)),
          windDir: num(now.wind_from_direction),
          humidity: num(now.relative_humidity),
          dewPointC: num(now.dew_point_temperature),
          cloud: num(now.cloud_area_fraction),
          uv: num(now.ultraviolet_index_clear_sky)
        })
      };
    });

  return {
    location: label,
    coords: { lat, lng },
    ...(tz ? { tz } : {}),
    ...(madeAt ? { madeAt } : {}),
    ...(elevationM !== undefined ? { elevationM } : {}),
    current: {
      tempC,
      tempF: Math.round((tempC * 9) / 5 + 32),
      feelsLikeC: undefined, // MET exposes no apparent temperature
      code,
      description: symbol ? describe(code) : 'Sky not reported',
      ...(wind !== undefined ? { windKph: wind } : {}),
      windDir: num(d.wind_from_direction),
      windGustKph: kph(num(d.wind_speed_of_gust)),
      humidity: num(d.relative_humidity),
      uvIndex: num(d.ultraviolet_index_clear_sky),
      precipProb: entryPrecipProb(nowEntry),
      pressureHpa: num(d.air_pressure_at_sea_level),
      dewPointC: num(d.dew_point_temperature),
      cloudCover: num(d.cloud_area_fraction),
      isDay: metnoIsDay(symbol, nowEntry.time, lo)
    },
    hourly,
    daily: withSun(aggregateMetnoDaily(series, describe, lng, tz), lat, lng, tz)
  };
};
