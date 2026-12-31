// What stands beside a forecast: official warnings, the rain radar's next hour, and what is usual for the week.
//
// None of it may hold the forecast up: each part has a few seconds, and a part that is late or away is left out and said
// so on the card ("could not be asked" is never "there are none").
//
//  - Warnings: only from the service that is responsible for the country. United States: National Weather Service
//    (api.weather.gov, a work of the US government, public domain). Norway: MET Norway MetAlerts 2.0 (CC BY 4.0).
//    Anywhere else nobody is asked, and the card links the official page.
//  - Next hour: MET Norway Nowcast 2.0 (CC BY 4.0), radar, for Norway, Sweden, Finland and Denmark.
//  - Usual: the climate records behind the trip planner (lib/travel/nasaPower.ts), kept thirty days per place.

import type { WeatherArtifact, WeatherUsual, WeatherWarning } from '../../../../apiTypes.js';
import { isDay, weekOf } from '../../../../shared/trip/when.js';
import { TtlCache } from '../../lib/cache.js';
import { pastWeather } from '../../lib/travel/nasaPower.js';
import { climateOf } from '../trip/jobs/climate.js';
import { fetchJson } from './http.js';
import { metUserAgent } from './metno.js';

/** What each part may take, in all. The forecast itself is already there. */
const MORE_MS = 3_500;
const MOST_BYTES = 1_500_000;
const MOST_WARNINGS = 6;
const LONGEST_TEXT = 1_600;

const text = (v: unknown, most = LONGEST_TEXT): string | undefined => {
  // Forecast offices break their lines at a fixed width; only an empty line is a new paragraph.
  const s = typeof v === 'string' ? v.replace(/\r/g, '').replace(/([^\n])\n(?!\n)/g, '$1 ').replace(/[ \t]+/g, ' ').trim() : '';
  if (!s) return undefined;
  return s.length > most ? `${s.slice(0, most).replace(/\s+\S*$/, '')} …` : s;
};
const moment = (v: unknown): string | undefined => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined);
const SEVERITY: Record<string, WeatherWarning['severity']> = { extreme: 'extreme', severe: 'severe', moderate: 'moderate', minor: 'minor' };
const RANK: WeatherWarning['severity'][] = ['extreme', 'severe', 'moderate', 'minor'];
const point = (n: number): string => String(Math.round(n * 1e4) / 1e4);

/** The heaviest first, then the soonest; one that is over is gone. Pure. */
const inOrder = (warnings: WeatherWarning[], now: number): WeatherWarning[] =>
  warnings
    .filter((w) => !w.until || Date.parse(w.until) > now)
    .sort((a, b) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity) || (a.from ?? '').localeCompare(b.from ?? ''))
    .slice(0, MOST_WARNINGS);

interface Feature {
  id?: unknown;
  properties?: Record<string, unknown>;
  when?: { interval?: unknown[] };
}
const features = (body: unknown): Feature[] => {
  const list = (body as { features?: unknown } | null)?.features;
  // No list at all is an answer nobody understands, and that is not "no warnings".
  if (!Array.isArray(list)) throw new Error('The answer about warnings had no list');
  return list.filter((f): f is Feature => !!f && typeof f === 'object');
};

/** Active alerts of the US National Weather Service (GeoJSON, CAP fields). Pure. */
export const nwsWarnings = (body: unknown, url: string, now = Date.now()): WeatherWarning[] =>
  inOrder(
    features(body).flatMap((f): WeatherWarning[] => {
      const p = f.properties ?? {};
      const title = text(p.event, 120);
      if (!title || p.status !== 'Actual' || p.messageType === 'Cancel') return [];
      const until = moment(p.ends) ?? moment(p.expires);
      const area = text(p.areaDesc, 200);
      const from = moment(p.onset) ?? moment(p.effective);
      const words = text(p.description);
      const advice = text(p.instruction, 800);
      return [
        {
          id: String(p.id ?? f.id ?? `${title}:${from}`),
          title,
          severity: SEVERITY[String(p.severity).toLowerCase()] ?? 'minor',
          source: { name: text(p.senderName, 80) ?? 'US National Weather Service', url },
          ...(area ? { area } : {}),
          ...(from ? { from } : {}),
          ...(until ? { until } : {}),
          ...(words ? { text: words } : {}),
          ...(advice ? { advice } : {})
        }
      ];
    }),
    now
  );

/** Current and coming warnings of MET Norway (MetAlerts 2.0, GeoJSON). Pure. */
export const metAlerts = (body: unknown, now = Date.now()): WeatherWarning[] =>
  inOrder(
    features(body).flatMap((f): WeatherWarning[] => {
      const p = f.properties ?? {};
      const title = text(p.eventAwarenessName, 120) ?? text(p.event, 120);
      if (!title || (p.status !== undefined && p.status !== 'Actual')) return [];
      const [from, until] = [moment(f.when?.interval?.[0]), moment(f.when?.interval?.[1])];
      const area = text(p.area, 200);
      const words = [text(p.description), text(p.consequences, 800)].filter(Boolean).join('\n\n');
      const advice = text(p.instruction, 800);
      const web = typeof p.web === 'string' && /^https:\/\/(?:www\.)?(?:met|yr)\.no\//.test(p.web) ? p.web : 'https://www.met.no/en';
      return [
        {
          id: String(p.id ?? f.id ?? `${title}:${from}`),
          title,
          severity: SEVERITY[String(p.severity).toLowerCase()] ?? 'minor',
          source: { name: 'MET Norway', url: web },
          ...(area ? { area } : {}),
          ...(from ? { from } : {}),
          ...(until ? { until } : {}),
          ...(words ? { text: words } : {}),
          ...(advice ? { advice } : {})
        }
      ];
    }),
    now
  );

/** The members of EUMETNET's MeteoAlarm, where every national service puts its warnings. */
const METEOALARM = new Set('AT BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IL IT LV LT LU MT MD ME NL MK PL PT RO RS SK SI ES SE CH UA GB'.split(' '));
/** Where a person finds the warnings this app cannot read. */
const officialPage = (countryCode: string | undefined): { name: string; url: string } =>
  countryCode && METEOALARM.has(countryCode)
    ? { name: 'MeteoAlarm', url: 'https://meteoalarm.org/' }
    : countryCode === 'CA'
      ? { name: 'Environment Canada', url: 'https://weather.gc.ca/warnings/index_e.html' }
      : { name: 'the World Meteorological Organization', url: 'https://severeweather.wmo.int/' };

const warningCache = new TtlCache<WeatherWarning[]>(5 * 60_000, 200);
type Warned = Pick<WeatherArtifact, 'warnings' | 'warningsFrom'>;
const warningsAt = async (lat: number, lng: number, countryCode: string | undefined): Promise<Warned> => {
  const where = `${point(lat)},${point(lng)}`;
  if (countryCode === 'US') {
    const url = `https://forecast.weather.gov/MapClick.php?lat=${point(lat)}&lon=${point(lng)}`;
    const from = { name: 'US National Weather Service', url, asked: true };
    const warnings = await within(
      warningCache.getOrSet(`us:${where}`, async () =>
        nwsWarnings(await fetchJson(`https://api.weather.gov/alerts/active?point=${where}`, { timeoutMs: 6_000, maxBytes: MOST_BYTES, accept: 'application/geo+json', headers: { 'User-Agent': metUserAgent() } }), url)
      )
    );
    return { warningsFrom: from, ...(warnings ? { warnings } : {}) };
  }
  if (countryCode === 'NO') {
    const warnings = await within(
      warningCache.getOrSet(`no:${where}`, async () =>
        metAlerts(await fetchJson(`https://api.met.no/weatherapi/metalerts/2.0/current.json?lat=${point(lat)}&lon=${point(lng)}&lang=en`, { timeoutMs: 6_000, maxBytes: MOST_BYTES, headers: { 'User-Agent': metUserAgent() } }))
      )
    );
    return { warningsFrom: { name: 'MET Norway', url: 'https://www.met.no/en', asked: true }, ...(warnings ? { warnings } : {}) };
  }
  return { warningsFrom: { ...officialPage(countryCode), asked: false } };
};

type NextHour = NonNullable<WeatherArtifact['nextHour']>;
/** The countries the Nordic radars cover. */
const RADAR = new Set(['NO', 'SE', 'FI', 'DK']);
/** Rain for the next hour and a half in steps of five minutes. Null when the radar does not see the place. Pure. */
export const nowcastOf = (body: unknown, now = Date.now()): NextHour | null => {
  const p = (body as { properties?: { meta?: { radar_coverage?: unknown }; timeseries?: { time?: unknown; data?: { instant?: { details?: Record<string, unknown> } } }[] } } | null)?.properties;
  if (!p || (p.meta?.radar_coverage !== undefined && p.meta.radar_coverage !== 'ok') || !Array.isArray(p.timeseries)) return null;
  const steps = p.timeseries.flatMap((s) => {
    const rate = s?.data?.instant?.details?.precipitation_rate;
    const time = moment(s?.time);
    return time && typeof rate === 'number' && Number.isFinite(rate) && rate >= 0 && Date.parse(time) > now - 5 * 60_000 ? [{ time, mmPerHour: rate }] : [];
  });
  return steps.length >= 6 ? { steps: steps.slice(0, 24), source: { name: 'MET Norway, rain radar', url: 'https://www.met.no/en' } } : null;
};
const nowcastCache = new TtlCache<NextHour | null>(3 * 60_000, 200);
const nextHourAt = (lat: number, lng: number, countryCode: string | undefined): Promise<NextHour | null> =>
  countryCode && RADAR.has(countryCode)
    ? within(
        nowcastCache.getOrSet(`${point(lat)},${point(lng)}`, async () =>
          nowcastOf(await fetchJson(`https://api.met.no/weatherapi/nowcast/2.0/complete?lat=${point(lat)}&lon=${point(lng)}`, { timeoutMs: 6_000, maxBytes: MOST_BYTES, headers: { 'User-Agent': metUserAgent() } }))
        )
      )
    : Promise.resolve(null);

/** The week of `day` in past years at a place. Null when the records do not answer in time: they are there the next time. */
export const usualAt = async (at: { lat: number; lng: number; name: string; elevationM?: number }, day: string): Promise<WeatherUsual | null> => {
  if (!isDay(day)) return null;
  const past = await within(pastWeather(at, new Date().toISOString().slice(0, 10)));
  if (!past) return null;
  const climate = climateOf(past, { key: 'here', name: at.name, lat: at.lat, lng: at.lng, ...(at.elevationM !== undefined ? { elevationM: at.elevationM } : {}) });
  const week = climate.weeks.find((w) => w.week === weekOf(day));
  if (!week) return null;
  const source = past.station ? { name: `weather station ${past.station.name}, Meteostat`, url: `https://meteostat.net/en/station/${encodeURIComponent(past.station.id)}` } : { name: 'NASA POWER', url: 'https://power.larc.nasa.gov/' };
  return { highC: week.highC, lowC: week.lowC, wet: week.wet, years: climate.years, ...(climate.caution ? { caution: climate.caution } : {}), source };
};

/** The value, or null when it fails or takes too long. The work goes on and fills its cache. */
const within = <T>(work: Promise<T>, ms = MORE_MS): Promise<T | null> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    timer.unref?.();
    work.then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
  });

/** Test hook. */
export const __resetWeatherMore = (): void => {
  warningCache.clear();
  nowcastCache.clear();
};

/** The forecast with everything that could be had beside it. Never throws, and never changes the object it is given. */
export const withMore = async (weather: WeatherArtifact, countryCode: string | undefined, day?: string): Promise<WeatherArtifact> => {
  if (!weather.coords) return weather;
  const { lat, lng } = weather.coords;
  const first = weather.daily[0]?.date;
  const [warned, nextHour, usual] = await Promise.all([
    warningsAt(lat, lng, countryCode).catch((): Warned => ({})),
    nextHourAt(lat, lng, countryCode).catch(() => null),
    usualAt({ lat, lng, name: weather.location, ...(weather.elevationM !== undefined ? { elevationM: weather.elevationM } : {}) }, day ?? first ?? '').catch(() => null)
  ]);
  return { ...weather, ...warned, ...(nextHour ? { nextHour } : {}), ...(usual ? { usual } : {}) };
};

/** Only the warnings: for the second and third place on a card. */
export const withWarnings = async (weather: WeatherArtifact, countryCode: string | undefined): Promise<WeatherArtifact> =>
  weather.coords ? { ...weather, ...(await warningsAt(weather.coords.lat, weather.coords.lng, countryCode).catch((): Warned => ({}))) } : weather;
