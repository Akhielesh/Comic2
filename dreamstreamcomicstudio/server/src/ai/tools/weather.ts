// Weather provider chain — commercial-compliance aware.
//
// MET Norway (free, global, commercial use allowed, CC BY 4.0 attribution) is the default source. Open-Meteo's free
// hosts are for non-commercial use only, so it is asked ONLY with a paid customer key (OPEN_METEO_API_KEY) or a
// self-hosted instance (OPEN_METEO_BASE_URL), and then first: it is richer (feels like, visibility, air quality, pollen).
// When nobody answers, the last reading of that place is shown with its own time.
//
// Places come from the shared look-up (geocode.ts). A figure the service left out stays out: it is never zero.

import type {
  WeatherArtifact,
  WeatherDaily,
  WeatherHourly,
  WeatherAirQuality,
  WeatherPollen
} from '../../../../apiTypes.js';
import { FORECAST_HOURS, getMetNoWeather, given, metUserAgent, withSun } from './metno.js';
import { fetchJson as getJson } from './http.js';
import { locate, type Spot } from './geocode.js';
import { TtlCache, orStopped } from '../../lib/cache.js';

const OM_BASE = (): string => (process.env.OPEN_METEO_BASE_URL || '').replace(/\/$/, '');
const OM_KEY = (): string => process.env.OPEN_METEO_API_KEY || '';
/** Open-Meteo is commercially usable only with a paid key or a self-hosted instance. */
export const openMeteoConfigured = (): boolean => Boolean(OM_BASE() || OM_KEY());

const omUrl = (path: 'forecast' | 'air-quality', params: URLSearchParams): string => {
  if (OM_KEY()) params.set('apikey', OM_KEY());
  const base = OM_BASE();
  if (base) return `${base}/v1/${path}?${params}`; // self-hosted (forecast only, typically)
  const host = path === 'air-quality' ? 'air-quality-api.open-meteo.com' : 'api.open-meteo.com';
  const sub = OM_KEY() ? `customer-${host}` : host;
  return `https://${sub}/v1/${path}?${params}`;
};

// WMO weather interpretation codes → human descriptions.
const WMO: Record<number, string> = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Depositing rime fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Dense drizzle',
  56: 'Light freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain',
  66: 'Light freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light showers', 81: 'Showers', 82: 'Violent showers',
  85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with heavy hail'
};

export const describeWeatherCode = (code: number): string => WMO[code] || 'Unknown';

// US AQI → human band (EPA breakpoints).
export const aqiCategory = (usAqi?: number): string | undefined => {
  if (typeof usAqi !== 'number') return undefined;
  if (usAqi <= 50) return 'Good';
  if (usAqi <= 100) return 'Moderate';
  if (usAqi <= 150) return 'Unhealthy (sensitive)';
  if (usAqi <= 200) return 'Unhealthy';
  if (usAqi <= 300) return 'Very unhealthy';
  return 'Hazardous';
};

// Aggregate pollen grains/m³ → an overall band (CAMS-style thresholds).
export const pollenLevel = (max?: number): string | undefined => {
  if (typeof max !== 'number') return undefined;
  if (max <= 0) return 'None';
  if (max < 20) return 'Low';
  if (max < 100) return 'Moderate';
  if (max < 300) return 'High';
  return 'Very high';
};

const fetchJson = <T>(url: string, signal?: AbortSignal): Promise<T> => getJson<T>(url, { signal, timeoutMs: 8_000, headers: { 'User-Agent': metUserAgent() } });

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/**
 * The next two days of hours, from the one it is now. Open-Meteo writes local times without an offset, so "now" is moved
 * to the place's clock. What falls is given for the hour before a time, so an hour takes it from the time it ends at. Pure.
 */
export const sliceHourly = (hourly: any, offsetSeconds: number, now = Date.now()): WeatherHourly[] => {
  const times: string[] = hourly?.time || [];
  const from = now + offsetSeconds * 1000 - 3_600_000;
  const out: WeatherHourly[] = [];
  times.forEach((time, i) => {
    const tempC = num(hourly.temperature_2m?.[i]);
    const code = num(hourly.weather_code?.[i]);
    if (out.length >= FORECAST_HOURS || tempC === undefined || code === undefined || Date.parse(`${time}Z`) <= from) return;
    const at = (key: string, hour = i) => num(hourly[key]?.[hour]);
    out.push({
      time,
      tempC,
      code,
      precipProb: at('precipitation_probability', i + 1),
      isDay: hourly.is_day ? Number(hourly.is_day[i]) === 1 : undefined,
      ...given({
        rainMm: at('precipitation', i + 1),
        feelsLikeC: at('apparent_temperature'),
        windKph: at('wind_speed_10m'),
        gustKph: at('wind_gusts_10m'),
        windDir: at('wind_direction_10m'),
        humidity: at('relative_humidity_2m'),
        dewPointC: at('dew_point_2m'),
        cloud: at('cloud_cover'),
        uv: at('uv_index')
      })
    });
  });
  return out;
};

const largest = (...values: (number | undefined)[]): number | undefined => {
  const known = values.filter((v): v is number => v !== undefined);
  return known.length ? Math.max(...known) : undefined;
};
/** Pollen in the hour of `now` (local, as the service writes it). Outside Europe there is none: then nothing is said, never "None". Pure. */
export const pollenOf = (h: Record<string, unknown[] | undefined> | undefined, now?: unknown): WeatherPollen | undefined => {
  const hour = typeof now === 'string' ? Math.max(0, (h?.time ?? []).findIndex((t) => typeof t === 'string' && t.slice(0, 13) === now.slice(0, 13))) : 0;
  const at = (key: string) => num(h?.[key]?.[hour]);
  const grass = at('grass_pollen');
  const tree = largest(at('birch_pollen'), at('alder_pollen'), at('olive_pollen'));
  const weed = largest(at('ragweed_pollen'), at('mugwort_pollen'));
  const level = pollenLevel(largest(grass, tree, weed));
  if (!level) return undefined;
  return { ...(grass !== undefined ? { grass } : {}), ...(tree !== undefined ? { tree } : {}), ...(weed !== undefined ? { weed } : {}), level };
};

// Best-effort air quality + pollen (Open-Meteo CAMS). Never throws — returns
// undefined on any failure.
const fetchAirQuality = async (
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<{ airQuality?: WeatherAirQuality; pollen?: WeatherPollen }> => {
  try {
    const params = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lng),
      current: 'us_aqi,european_aqi,pm2_5',
      hourly: 'grass_pollen,birch_pollen,alder_pollen,ragweed_pollen,mugwort_pollen,olive_pollen',
      forecast_days: '1',
      timezone: 'auto'
    });
    const data = await fetchJson<any>(omUrl('air-quality', params), signal);
    const cur = data.current || {};
    const usAqi = num(cur.us_aqi);
    const airQuality: WeatherAirQuality = {
      usAqi,
      euAqi: num(cur.european_aqi),
      pm25: num(cur.pm2_5),
      category: aqiCategory(usAqi)
    };
    const pollen = pollenOf(data.hourly, cur.time);
    const hasAir = airQuality.usAqi !== undefined || airQuality.euAqi !== undefined || airQuality.pm25 !== undefined;
    return { airQuality: hasAir ? airQuality : undefined, pollen };
  } catch {
    return {};
  }
};

// Open-Meteo forecast → WeatherArtifact (only when configured).
const getOpenMeteoWeather = async (hit: Spot, signal?: AbortSignal): Promise<WeatherArtifact> => {
  const params = new URLSearchParams({
    latitude: String(hit.lat),
    longitude: String(hit.lng),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day,precipitation_probability,uv_index,surface_pressure,dew_point_2m,visibility,cloud_cover',
    hourly: 'temperature_2m,weather_code,precipitation_probability,is_day,precipitation,apparent_temperature,wind_speed_10m,wind_gusts_10m,wind_direction_10m,relative_humidity_2m,dew_point_2m,cloud_cover,uv_index',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,precipitation_probability_max,sunrise,sunset,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max',
    forecast_days: '7',
    timezone: 'auto'
  });
  const fc = await fetchJson<any>(omUrl('forecast', params), signal);

  const c = fc.current || {};
  const tempC = num(c.temperature_2m);
  const code = num(c.weather_code);
  if (tempC === undefined || code === undefined) throw new Error('The forecast had no temperature for now');
  const daily: WeatherDaily[] = (fc.daily?.time || []).flatMap((date: string, i: number): WeatherDaily[] => {
    const [minC, maxC, day] = [num(fc.daily.temperature_2m_min?.[i]), num(fc.daily.temperature_2m_max?.[i]), num(fc.daily.weather_code?.[i])];
    if (minC === undefined || maxC === undefined || day === undefined) return [];
    return [
      {
        date,
        minC,
        maxC,
        code: day,
        description: describeWeatherCode(day),
        uvMax: num(fc.daily.uv_index_max?.[i]),
        precipProb: num(fc.daily.precipitation_probability_max?.[i]),
        sunrise: typeof fc.daily.sunrise?.[i] === 'string' ? fc.daily.sunrise[i] : undefined,
        sunset: typeof fc.daily.sunset?.[i] === 'string' ? fc.daily.sunset[i] : undefined,
        ...given({ rainMm: num(fc.daily.precipitation_sum?.[i]), windKph: num(fc.daily.wind_speed_10m_max?.[i]), gustKph: num(fc.daily.wind_gusts_10m_max?.[i]) })
      }
    ];
  });

  return {
    location: hit.label,
    coords: { lat: hit.lat, lng: hit.lng },
    ...(hit.tz ? { tz: hit.tz } : {}),
    current: {
      tempC,
      tempF: Math.round((tempC * 9) / 5 + 32),
      feelsLikeC: num(c.apparent_temperature),
      code,
      description: describeWeatherCode(code),
      windKph: num(c.wind_speed_10m),
      windDir: num(c.wind_direction_10m),
      windGustKph: num(c.wind_gusts_10m),
      humidity: num(c.relative_humidity_2m),
      uvIndex: num(c.uv_index),
      precipProb: num(c.precipitation_probability),
      pressureHpa: num(c.surface_pressure),
      dewPointC: num(c.dew_point_2m),
      visibilityKm: typeof c.visibility === 'number' ? Math.round(c.visibility / 100) / 10 : undefined,
      cloudCover: num(c.cloud_cover),
      isDay: Number(c.is_day ?? 1) === 1
    },
    hourly: sliceHourly(fc.hourly, num(fc.utc_offset_seconds) ?? 0),
    daily: withSun(daily, hit.lat, hit.lng, hit.tz)
  };
};

export interface WeatherSource {
  provider: 'metno' | 'open-meteo';
  /** Visible-credit line (CC BY 4.0 requires attribution for both providers). */
  attribution: string;
  url: string;
}

const SOURCES: Record<WeatherSource['provider'], WeatherSource> = {
  metno: { provider: 'metno', attribution: 'Weather data by MET Norway (CC BY 4.0)', url: 'https://www.met.no/en' },
  'open-meteo': { provider: 'open-meteo', attribution: 'Weather data by Open-Meteo.com (CC BY 4.0)', url: 'https://open-meteo.com' }
};

/** The service's name for the line under the card. */
const CREDIT: Record<WeatherSource['provider'], string> = { metno: 'MET Norway', 'open-meteo': 'Open-Meteo' };

export interface Reading {
  weather: WeatherArtifact;
  source: WeatherSource;
  /** Who gives official warnings, and where the rain radar reaches, depend on the country. */
  countryCode?: string;
  /** Credit for the position, when it came from the list of cities. */
  place?: { url: string; title: string };
}

// Forecasts barely change minute-to-minute: a 10-minute cache per place collapses
// repeated agent/widget calls into one upstream fetch (quota + latency win). A reading
// stays at hand for three hours, for when the service does not answer.
const KEEP_MS = 3 * 3_600_000;
const weatherCache = new TtlCache<Reading>(10 * 60_000, 200, KEEP_MS);
/** Test hook. */
export const __resetWeather = (): void => weatherCache.clear();

/**
 * The weather at a place. Throws "Couldn't find a place called …" for a place that is not on the map, "The place look-up
 * did not answer …" when that could not be asked, and the service's own failure when nobody has a forecast.
 */
export const getWeatherDetailed = async (place: string, signal?: AbortSignal): Promise<Reading> => {
  const key = place.trim().toLowerCase();
  // Shared work, detached from the first caller's stop: one person's cancel can't reject everyone awaiting the same place.
  try {
    return await orStopped(weatherCache.getOrSet(key, () => getWeatherUncached(place)), signal);
  } catch (err) {
    if (signal?.aborted || /^Couldn't find/.test((err as Error)?.message || '')) throw err;
    const last = weatherCache.getStale(key, KEEP_MS);
    if (!last) throw err;
    return { ...last.value, weather: { ...last.value.weather, readAt: new Date(last.at).toISOString() } };
  }
};

const getWeatherUncached = async (place: string): Promise<Reading> => {
  const at = await locate(place);
  if (at.status === 'none') throw new Error(`Couldn't find a place called "${place}".`);
  if (at.status === 'down') throw new Error(`The place look-up did not answer (${at.reason})`);
  const { spot } = at;

  const chain: WeatherSource['provider'][] = openMeteoConfigured() ? ['open-meteo', 'metno'] : ['metno'];
  let problem: unknown;
  for (const provider of chain) {
    try {
      const weather = provider === 'metno' ? await getMetNoWeather(spot.lat, spot.lng, spot.label, describeWeatherCode, undefined, spot.tz) : await getOpenMeteoWeather(spot);
      if (openMeteoConfigured()) Object.assign(weather, await fetchAirQuality(spot.lat, spot.lng));
      weather.source = { name: CREDIT[provider], url: SOURCES[provider].url };
      return { weather, source: SOURCES[provider], ...(spot.countryCode ? { countryCode: spot.countryCode } : {}), ...(at.source.url.includes('geonames') ? { place: at.source } : {}) };
    } catch (err) {
      problem ??= err;
    }
  }
  throw problem;
};

export const getWeather = async (place: string, signal?: AbortSignal): Promise<WeatherArtifact> =>
  (await getWeatherDetailed(place, signal)).weather;
