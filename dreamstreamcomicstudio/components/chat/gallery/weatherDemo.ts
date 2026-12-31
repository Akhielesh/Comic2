// Sample forecasts for the gallery: made up, and said so on the card. The hours start now, so the drawing has a "now", and
// the light, the warmth and the moon follow the real sun of the place.
import type { WeatherArtifact, WeatherDaily, WeatherHourly, WeatherPlace } from '../../../apiTypes';
import { addDays } from '../../../shared/trip/when';
import { sunHeight, sunTimes } from '../../../shared/weather/sky';
import { dayOf, stampAt } from '../../../shared/weather/time';

const HOUR = 3_600_000;
const round = (n: number, digits = 0): number => Math.round(n * 10 ** digits) / 10 ** digits;

interface Scene {
  location: string;
  tz: string;
  lat: number;
  lng: number;
  /** Temperature of the night, and what the sun adds at noon. */
  night: number;
  warms: number;
  /** Chance of rain and mm, by the hour from now. */
  rain?(i: number): [chance: number, mm: number];
  cloud?(i: number): number;
  wind?(i: number): [kph: number, gust: number, from: number];
  humidity?: number;
  snow?: boolean;
  /** The days after tomorrow: highest, lowest, WMO code, chance, mm. */
  days: [max: number, min: number, code: number, chance: number, mm: number][];
  now?: number;
}

export const scene = (s: Scene): WeatherPlace & Pick<WeatherArtifact, 'madeAt' | 'source'> => {
  const now = s.now ?? Date.now();
  const start = Math.floor(now / HOUR) * HOUR;
  const hourly = Array.from({ length: 48 }, (_, i): WeatherHourly => {
    const ms = start + i * HOUR;
    const sun = sunHeight(ms, s.lat, s.lng);
    // The ground keeps its warmth: the hottest hour comes about two hours after the highest sun.
    const warmth = Math.max(0, Math.sin((Math.max(0, sunHeight(ms - 2 * HOUR, s.lat, s.lng)) * Math.PI) / 180));
    const [chance, mm] = s.rain?.(i) ?? [3, 0];
    const cloud = round(s.cloud?.(i) ?? 35);
    const [wind, gust, from] = s.wind?.(i) ?? [11, 21, 230];
    const wet = chance >= 50 || mm > 0.2;
    const tempC = round(s.night + s.warms * warmth - (chance / 100) * 1.4, 1);
    const humidity = Math.min(98, round((s.humidity ?? 62) + (wet ? 22 : 0) - warmth * 14));
    return {
      time: stampAt(ms, s.tz)!,
      tempC,
      code: wet ? (s.snow ? 73 : mm >= 2 ? 63 : 61) : cloud > 80 ? 3 : cloud > 30 ? 2 : cloud > 12 ? 1 : 0,
      precipProb: round(chance),
      rainMm: round(mm, 1),
      isDay: sun > -0.8,
      windKph: round(wind, 1),
      gustKph: round(gust, 1),
      windDir: from,
      humidity,
      dewPointC: round(tempC - (100 - humidity) / 5, 1),
      cloud,
      uv: round(Math.max(0, Math.sin((sun * Math.PI) / 180)) ** 1.3 * 9, 1),
      thunder: 0
    };
  });
  const dates = [...new Set(hourly.map((h) => dayOf(h.time)))].slice(0, 2);
  const daily: WeatherDaily[] = dates.map((date) => {
    const inside = hourly.filter((h) => dayOf(h.time) === date);
    const most = (pick: (h: WeatherHourly) => number) => Math.max(...inside.map(pick));
    const mm = round(inside.reduce((sum, h) => sum + (h.rainMm ?? 0), 0), 1);
    return { date, minC: Math.min(...inside.map((h) => h.tempC)), maxC: most((h) => h.tempC), code: mm > 1 ? (s.snow ? 73 : 61) : 2, description: '', precipProb: most((h) => h.precipProb ?? 0), rainMm: mm, windKph: most((h) => h.windKph ?? 0), gustKph: most((h) => h.gustKph ?? 0), uvMax: most((h) => h.uv ?? 0) };
  });
  s.days.forEach(([maxC, minC, code, precipProb, rainMm]) => {
    const date = addDays(daily[daily.length - 1].date, 1);
    daily.push({ date, maxC, minC, code, description: '', precipProb, rainMm, windKph: 14, gustKph: 28, uvMax: daily[1]?.uvMax });
  });
  const withSun = daily.map((d) => {
    const noon = Date.parse(`${d.date}T12:00:00Z`) - s.lng * 240_000;
    const [rise, set] = [true, false].map((up) => sunTimes(noon - 12 * HOUR, noon + 12 * HOUR, s.lat, s.lng).find((c) => c.up === up)?.at);
    return { ...d, ...(rise ? { sunrise: stampAt(rise, s.tz)! } : {}), ...(set ? { sunset: stampAt(set, s.tz)! } : {}) };
  });
  const head = hourly[0];
  return {
    location: s.location,
    coords: { lat: s.lat, lng: s.lng },
    tz: s.tz,
    current: { tempC: head.tempC, tempF: round(head.tempC * 1.8 + 32), code: head.code, description: '', windKph: head.windKph, windGustKph: head.gustKph, windDir: head.windDir, humidity: head.humidity, dewPointC: head.dewPointC, uvIndex: head.uv, precipProb: head.precipProb, cloudCover: head.cloud, pressureHpa: 1014, isDay: head.isDay! },
    hourly,
    daily: withSun,
    madeAt: new Date(start - HOUR / 3).toISOString(),
    source: { name: 'Sample figures', url: '' }
  };
};

const usual = (high: number, low: number, wet: number): WeatherArtifact['usual'] => ({
  highC: { low: high - 5.5, mid: high, high: high + 5.5 },
  lowC: { low: low - 4.5, mid: low, high: low + 4.5 },
  wet,
  years: '2006 to 2025',
  caution: 'Average for an area about 50 km wide.',
  source: { name: 'sample records', url: '' }
});
const hump = (i: number, at: number, wide: number): number => Math.exp(-(((i - at) / wide) ** 2));

/** A mild day with rain on its way. */
export const lyon = (now?: number): WeatherArtifact => ({
  ...scene({
    location: 'Lyon, France',
    tz: 'Europe/Paris',
    lat: 45.76,
    lng: 4.84,
    night: 9,
    warms: 13,
    now,
    rain: (i) => [Math.min(92, 4 + 88 * hump(i, 9, 4) + 34 * hump(i, 30, 2.5)), round(2.6 * hump(i, 9, 3.2) + (i > 5 && i < 14 ? 0.3 : 0), 1)],
    cloud: (i) => Math.min(100, 22 + 80 * hump(i, 9, 6) + 40 * hump(i, 30, 4)),
    wind: (i) => [12 + 16 * hump(i, 7, 4), 22 + 34 * hump(i, 7, 4), 200 + i * 2],
    days: [[17, 8, 2, 15, 0], [19, 9, 1, 5, 0], [15, 8, 80, 55, 3.4], [13, 6, 61, 75, 9], [16, 5, 2, 20, 0.2]]
  }),
  usual: usual(15, 6, 0.32),
  airQuality: { usAqi: 38, pm25: 8 },
  pollen: { grass: 42, tree: 9, weed: 2, level: 'High' },
  warningsFrom: { name: 'MeteoAlarm', url: 'https://meteoalarm.org/', asked: false }
});

/** Heavy snow and wind, with an official warning and the radar's next hour. */
export const tromso = (now = Date.now()): WeatherArtifact => ({
  ...scene({
    location: 'Tromsø, Norway',
    tz: 'Europe/Oslo',
    lat: 69.65,
    lng: 18.96,
    night: -6,
    warms: 9,
    snow: true,
    now,
    humidity: 82,
    rain: (i) => (i < 15 ? [88 - i, 1.1 + 0.8 * hump(i, 5, 4)] : [18, 0]),
    cloud: (i) => (i < 16 ? 100 : 45),
    wind: (i) => [30 + 24 * hump(i, 6, 5), 52 + 34 * hump(i, 6, 5), 285],
    days: [[-2, -8, 3, 20, 0], [-4, -11, 1, 5, 0], [-3, -9, 73, 70, 6], [0, -5, 71, 60, 3]]
  }),
  usual: usual(-1, -6, 0.61),
  warnings: [
    {
      id: 'sample',
      title: 'Blowing snow',
      severity: 'severe',
      area: 'Coast and fjords of Troms',
      from: new Date(now - 2 * HOUR).toISOString(),
      until: new Date(now + 13 * HOUR).toISOString(),
      text: 'Heavy snow with gusts up to 25 m/s. Very poor visibility on roads, and mountain passes may close at short notice.',
      advice: 'Leave more time, or wait. Take warm clothes, a shovel and food if you must drive.',
      source: { name: 'sample warning', url: '' }
    }
  ],
  warningsFrom: { name: 'MET Norway', url: 'https://www.met.no/en', asked: true },
  nextHour: { steps: Array.from({ length: 19 }, (_, i) => ({ time: new Date(now + i * 300_000).toISOString(), mmPerHour: round(Math.max(0, 2.2 * hump(i, 7, 5) - 0.15), 1) })), source: { name: 'sample radar', url: '' } }
});

/** Three places on one scale. */
export const threeCities = (now?: number): WeatherArtifact => ({
  ...scene({ location: 'Lisbon, Portugal', tz: 'Europe/Lisbon', lat: 38.72, lng: -9.14, night: 13, warms: 9, now, cloud: () => 12, days: [[18, 12, 1, 5, 0], [19, 12, 0, 2, 0], [17, 11, 2, 20, 0], [16, 11, 61, 60, 4], [17, 10, 2, 10, 0]] }),
  others: [
    scene({ location: 'Hamburg, Germany', tz: 'Europe/Berlin', lat: 53.55, lng: 9.99, night: 3, warms: 7, now, cloud: () => 90, rain: (i) => [30 + 50 * hump(i, 7, 4), round(1.6 * hump(i, 7, 3), 1)], days: [[6, 2, 61, 70, 5], [5, 1, 3, 30, 0.4], [4, -1, 3, 20, 0], [3, -2, 71, 55, 2], [4, 0, 3, 25, 0]] }),
    scene({ location: 'Marrakesh, Morocco', tz: 'Africa/Casablanca', lat: 31.63, lng: -8.0, night: 9, warms: 17, now, cloud: () => 4, humidity: 38, days: [[22, 8, 0, 0, 0], [23, 9, 0, 0, 0], [21, 9, 1, 2, 0], [20, 8, 2, 10, 0], [21, 8, 0, 0, 0]] })
  ],
});
