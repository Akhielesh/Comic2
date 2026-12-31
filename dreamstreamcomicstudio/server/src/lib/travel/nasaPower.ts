// What the weather was like at a place in past years, as a range for every week of the year.
//
// 1. NASA POWER: a daily record for anywhere in the world, worked out by a weather model on a grid of about 50 km.
//    One request gives 20 years. In flat country it is close; in mountains it speaks for the average height of its
//    square, which can be a thousand metres away from the town.
// 2. Meteostat: what a real weather station measured, where one is near. It steps in when NASA does not answer, and
//    when the height of NASA's square does not fit the place.
//
// Every figure is counted from the days themselves. Nothing is filled in: a week with too few days is left out.

import { gunzipSync } from 'node:zlib';
import type { ClimateWeek, TripSpread } from '../../../../shared/trip/types.js';
import { readBodyCapped } from '../../ai/tools/cappedBody.js';
import { fetchJson, fetchTextCapped } from '../../ai/tools/http.js';
import { STATION_ROWS } from '../../data/weatherStations.js';
import { TtlCache } from '../cache.js';
import { withProviderMeter } from '../providerUsage.js';
import { TRAVEL_USER_AGENT } from './post.js';

export interface PastDay {
  /** YYYY-MM-DD */
  date: string;
  highC?: number;
  lowC?: number;
  rainMm?: number;
}

export interface PastWeather {
  from: 'power' | 'station';
  weeks: ClimateWeek[];
  firstYear: number;
  lastYear: number;
  /** The height the figures speak for: the average of the square, or the station. Metres. */
  heightM: number;
  station?: { id: string; name: string; km: number };
}

const DAY_MS = 86_400_000;
const KEEP_MS = 30 * DAY_MS;
const POWER_YEARS = 20;
const STATION_YEARS = 15;
/** Years with most of their days that a station must have. */
const GOOD_YEARS = 10;

// ---------------------------------------------------------- weeks from days ------

/** The value a share `p` of the list stays under, between the two nearest days. The list must be in order. */
export const percentile = (sorted: number[], p: number): number => {
  const at = (sorted.length - 1) * p;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
};

const round1 = (n: number): number => Math.round(n * 10) / 10;

const spread = (values: number[]): TripSpread => {
  const sorted = [...values].sort((a, b) => a - b);
  return { low: round1(percentile(sorted, 0.1)), mid: round1(percentile(sorted, 0.5)), high: round1(percentile(sorted, 0.9)) };
};

/** Figures no place on earth reaches are errors in the record (its own mark for a missing value is -999). */
const sane = (v: number | undefined, low: number, high: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high;

/** Days around a week that count for it, on both sides: 13 days a year make a steadier range than 7. */
const AROUND = 3;
/** Half a dozen years of the 13 days. With fewer, the range says more about those years than about the place. */
const MIN_DAYS = 80;

/**
 * The 52 weeks of the year, each from its own days plus three on either side, over all years. Week 0 starts on
 * 1 January and week 51 holds the last days of December, leap years included, as weekOf in shared/trip/when.ts reads
 * them. The days around New Year come from the neighbouring year.
 */
export const weeksFrom = (days: PastDay[]): ClimateWeek[] => {
  const byDay = new Map<number, PastDay>();
  const years = new Set<number>();
  for (const d of days) {
    const at = Date.parse(`${d.date}T00:00:00Z`);
    if (Number.isNaN(at)) continue;
    byDay.set(at / DAY_MS, d);
    years.add(Number(d.date.slice(0, 4)));
  }
  const out: ClimateWeek[] = [];
  for (let week = 0; week < 52; week += 1) {
    const highs: number[] = [];
    const lows: number[] = [];
    const rain: number[] = [];
    for (const year of years) {
      const first = Date.UTC(year, 0, 1) / DAY_MS;
      const length = Date.UTC(year + 1, 0, 1) / DAY_MS - first;
      const last = week === 51 ? length - 1 : week * 7 + 6;
      for (let d = first + week * 7 - AROUND; d <= first + last + AROUND; d += 1) {
        const day = byDay.get(d);
        if (!day) continue;
        if (sane(day.highC, -90, 60)) highs.push(day.highC);
        if (sane(day.lowC, -90, 60)) lows.push(day.lowC);
        if (sane(day.rainMm, 0, 2_000)) rain.push(day.rainMm);
      }
    }
    if (Math.min(highs.length, lows.length, rain.length) < MIN_DAYS) continue;
    out.push({
      week,
      highC: spread(highs),
      lowC: spread(lows),
      wet: Math.round((rain.filter((mm) => mm >= 1).length / rain.length) * 100) / 100,
      rainMm: round1(rain.reduce((a, b) => a + b, 0) / rain.length)
    });
  }
  return out;
};

// ----------------------------------------------------------------- height ------

/** Metres of difference that are worth a correction: about 2 degrees. */
export const HEIGHT_GAP_M = 300;

/**
 * The weeks moved to another height by the standard 6.5 °C for each 1,000 m. Rain stays as it is.
 *
 * Why correct instead of only warning: in steep country the square is often 1,000 m or more off the town, so the raw
 * figure is wrong by 6 degrees or more, far beyond the error of the rate itself. NASA's own notes and the research
 * for this feature both use this rate. It fits highs better than nights, which valleys can make colder, so the board
 * says that the figures were moved, and shows both heights.
 */
export const movedToHeight = (weeks: ClimateWeek[], fromM: number, toM: number): ClimateWeek[] => {
  const by = (-6.5 * (toM - fromM)) / 1_000;
  const move = (s: TripSpread): TripSpread => ({ low: round1(s.low + by), mid: round1(s.mid + by), high: round1(s.high + by) });
  return weeks.map((w) => ({ ...w, highC: move(w.highC), lowC: move(w.lowC) }));
};

// ------------------------------------------------------------- NASA POWER ------

interface PowerBody {
  geometry?: { coordinates?: unknown[] };
  properties?: { parameter?: Record<string, Record<string, number>> };
  header?: { fill_value?: number; sources?: unknown };
  parameters?: Record<string, { units?: string }>;
}

export interface PowerRecord {
  days: PastDay[];
  heightM: number;
  sources: string[];
}

/** The answer of the daily service as days. Throws when it is not in degrees Celsius and millimetres. */
export const readPower = (body: unknown): PowerRecord => {
  const b = (body ?? {}) as PowerBody;
  const heightM = Number(b.geometry?.coordinates?.[2]);
  const { T2M_MAX: highs, T2M_MIN: lows, PRECTOTCORR: rain } = b.properties?.parameter ?? {};
  if (!highs || !lows || !rain || !Number.isFinite(heightM)) throw new Error('NASA POWER sent no daily record');
  const unit = (name: string) => b.parameters?.[name]?.units;
  if (unit('T2M_MAX') !== 'C' || unit('T2M_MIN') !== 'C' || unit('PRECTOTCORR') !== 'mm/day') throw new Error('NASA POWER sent other units');
  const missing = b.header?.fill_value ?? -999;
  const given = (v: number | undefined): number | undefined => (typeof v === 'number' && v !== missing && v > -900 ? v : undefined);
  const days = Object.keys(highs)
    .filter((k) => /^\d{8}$/.test(k))
    .map((k) => ({ date: `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6)}`, highC: given(highs[k]), lowC: given(lows[k]), rainMm: given(rain[k]) }));
  return { days, heightM, sources: Array.isArray(b.header?.sources) ? b.header.sources.map(String) : [] };
};

/**
 * The last full year of the record. The newest months come from another, faster model, and in October 2026 every
 * answer that touched them had rain 24 times too high. So a year counts once it has been over for four months.
 */
export const lastRecordYear = (today: string): number => Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) >= 5 ? 1 : 2);

const POWER = 'https://power.larc.nasa.gov/api/temporal';
/** Few places on earth get more than this in an average day, so a higher figure is checked. */
const MUCH_RAIN_MM = 8;

/**
 * Throws when the rain cannot be right. The known fault comes with the fast model's name in the sources; then, or when
 * the rain is very high, the long-term average NASA publishes for the same point decides.
 */
const checkRain = async (record: PowerRecord, lat: number, lng: number): Promise<void> => {
  const rain = record.days.map((d) => d.rainMm).filter((v): v is number => v !== undefined);
  const mean = rain.reduce((a, b) => a + b, 0) / Math.max(1, rain.length);
  const fast = record.sources.some((s) => /GEOS-?IT/i.test(s));
  if (!fast && mean <= MUCH_RAIN_MM) return;
  const url = `${POWER}/climatology/point?parameters=PRECTOTCORR&community=AG&longitude=${lng}&latitude=${lat}&format=JSON`;
  const normal = await fetchJson<PowerBody>(url, { timeoutMs: 5_000, maxBytes: 200_000 }).then(
    (b) => Number(b?.properties?.parameter?.PRECTOTCORR?.ANN),
    () => NaN
  );
  const known = Number.isFinite(normal) && normal >= 0;
  if (known ? mean > normal * 2 + 0.2 || mean < normal / 2 - 0.2 : fast) throw new Error('NASA POWER sent rain that does not match its own average');
};

// NASA asks for no more than five requests at a time.
const MOST_AT_ONCE = 4;
let running = 0;
const waiting: (() => void)[] = [];
const inTurn = async <T>(run: () => Promise<T>): Promise<T> => {
  if (running >= MOST_AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  else running += 1;
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
};

const cache = new TtlCache<PastWeather>(KEEP_MS, 400);
/** Test hook. */
export const __resetPastWeather = (): void => cache.clear();

/** Past weather for the grid square of a point. Shared by everybody who asks about the same tenth of a degree. */
export const powerWeather = (lat: number, lng: number, today: string): Promise<PastWeather> => {
  const la = round1(lat);
  const lo = round1(lng);
  const lastYear = lastRecordYear(today);
  const firstYear = lastYear - POWER_YEARS + 1;
  return cache.getOrSet(`power:${la}:${lo}:${lastYear}`, () =>
    inTurn(async () => {
      const url =
        `${POWER}/daily/point?parameters=T2M_MAX,T2M_MIN,PRECTOTCORR&community=AG&longitude=${lo}&latitude=${la}` +
        `&start=${firstYear}0101&end=${lastYear}1231&format=JSON&time-standard=LST`;
      // 7,300 days of three figures are about 400 KB.
      const { text, truncated } = await fetchTextCapped(url, { maxBytes: 2_000_000, timeoutMs: 10_000, accept: 'application/json', contentTypes: /json/i });
      if (truncated) throw new Error('NASA POWER sent more than expected');
      const record = readPower(JSON.parse(text));
      await checkRain(record, la, lo);
      const weeks = weeksFrom(record.days);
      if (weeks.length < 52) throw new Error('NASA POWER has too few days for this place');
      return { from: 'power', weeks, firstYear, lastYear, heightM: Math.round(record.heightM) };
    })
  );
};

// -------------------------------------------------------------- Meteostat ------

export interface Station {
  id: string;
  name: string;
  lat: number;
  lng: number;
  heightM: number;
  km: number;
}

const NEAR_KM = 50;

const kmBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
};

let stations: Omit<Station, 'km'>[] | null = null;

/** Stations with a long record within 50 km, nearest first, and at most 300 m higher or lower when the height is known. */
export const stationsNear = (lat: number, lng: number, heightM?: number): Station[] => {
  stations ??= STATION_ROWS.split('\n').map((row) => {
    const [id, la, lo, up, name] = row.split('|');
    return { id, name, lat: Number(la), lng: Number(lo), heightM: Number(up) };
  });
  return stations
    .filter((s) => Math.abs(s.lat - lat) < 0.5 && (heightM === undefined || Math.abs(s.heightM - heightM) <= HEIGHT_GAP_M))
    .map((s) => ({ ...s, km: Math.round(kmBetween({ lat, lng }, s)) }))
    .filter((s) => s.km <= NEAR_KM)
    .sort((a, b) => a.km - b.km);
};

/**
 * One station's file for one year as days. Columns are found by name, because the publisher adds some without notice.
 * The day is in `time`, or in the three columns year, month and day. Where nobody measured, the file holds a
 * forecast from that time and says so beside the figure: those are not used.
 */
export const readStationYear = (csv: string): PastDay[] => {
  const [head, ...rows] = csv.trim().split(/\r?\n/);
  const at = new Map(head.split(',').map((name, i) => [name.trim(), i]));
  const cell = (row: string[], name: string): string => row[at.get(name) ?? -1] ?? '';
  const value = (row: string[], name: string): number | undefined => {
    const v = cell(row, name).trim();
    if (!v || /forecast|mosmix/i.test(cell(row, `${name}_source`))) return undefined;
    return Number.isFinite(Number(v)) ? Number(v) : undefined;
  };
  const two = (s: string) => s.trim().padStart(2, '0');
  return rows.flatMap((line) => {
    const row = line.split(',');
    const date = at.has('time') ? cell(row, 'time').slice(0, 10) : `${cell(row, 'year')}-${two(cell(row, 'month'))}-${two(cell(row, 'day'))}`;
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? [{ date, highC: value(row, 'tmax'), lowC: value(row, 'tmin'), rainMm: value(row, 'prcp') }] : [];
  });
};

/** The gzip file behind an address as text, or null when there is none (404). http.ts reads text only, hence this. */
const gzipText = (url: string): Promise<string | null> =>
  withProviderMeter(url, async () => {
    const res = await fetch(url, { headers: { 'User-Agent': TRAVEL_USER_AGENT }, redirect: 'error', signal: AbortSignal.timeout(6_000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Meteostat returned ${res.status}`);
    const { bytes, truncated } = await readBodyCapped(res, 500_000);
    if (truncated) throw new Error('Meteostat sent more than expected');
    // A server that names the encoding has it undone on the way: then the text is already plain.
    const plain = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes, { maxOutputLength: 3_000_000 }) : Buffer.from(bytes);
    return plain.toString('utf8');
  });

/** Past weather measured at one station. Throws when it has too few days. */
export const stationWeather = (station: Station, today: string): Promise<PastWeather> => {
  const lastYear = lastRecordYear(today);
  const firstYear = lastYear - STATION_YEARS + 1;
  return cache
    .getOrSet(`station:${station.id}:${lastYear}`, async () => {
      const years = Array.from({ length: STATION_YEARS }, (_, i) => lastYear - i);
      const days: PastDay[] = [];
      const next = async (): Promise<void> => {
        for (let year = years.shift(); year !== undefined; year = years.shift()) {
          const csv = await gzipText(`https://data.meteostat.net/daily/${year}/${station.id}.csv.gz`);
          if (csv) days.push(...readStationYear(csv));
        }
      };
      await Promise.all(Array.from({ length: 5 }, next));
      const weeks = weeksFrom(days);
      const perYear = new Map<number, number>();
      for (const d of days) if (d.highC !== undefined) perYear.set(Number(d.date.slice(0, 4)), (perYear.get(Number(d.date.slice(0, 4))) ?? 0) + 1);
      const good = [...perYear].filter(([, n]) => n >= 200).map(([y]) => y);
      if (weeks.length < 52 || good.length < GOOD_YEARS) throw new Error('This station has too few days');
      return {
        from: 'station',
        weeks,
        firstYear: Math.min(...perYear.keys()),
        lastYear: Math.max(...perYear.keys()),
        heightM: station.heightM,
        station: { id: station.id, name: station.name, km: station.km }
      };
    })
    // Two places can share a station: the distance is this place's own.
    .then((w) => ({ ...w, station: { id: station.id, name: station.name, km: station.km } }));
};

const fromStation = async (lat: number, lng: number, heightM: number | undefined, today: string): Promise<PastWeather | null> => {
  for (const s of stationsNear(lat, lng, heightM).slice(0, 2)) {
    const found = await stationWeather(s, today).catch(() => null);
    if (found) return found;
  }
  return null;
};

/** Past weather for a place, from whichever source fits it best. Null when neither has it. */
export const pastWeather = async (place: { lat: number; lng: number; elevationM?: number }, today: string): Promise<PastWeather | null> => {
  const power = await powerWeather(place.lat, place.lng, today).catch(() => null);
  if (power && (place.elevationM === undefined || Math.abs(power.heightM - place.elevationM) <= HEIGHT_GAP_M)) return power;
  // NASA's square is at another height: a thermometer in the same valley is better than a corrected average.
  return (await fromStation(place.lat, place.lng, place.elevationM, today)) ?? power;
};
