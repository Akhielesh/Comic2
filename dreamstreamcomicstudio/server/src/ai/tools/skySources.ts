// What the sky card cannot work out itself: storms around the Earth and the space station's orbit. Cloud comes from the
// weather service the app already uses (metno.ts). Fields are found by name and checked; a shape nobody documented is a
// failure, never an empty answer. Every answer is shared by everybody for as long as its source keeps it.
//
//   - NOAA Space Weather Prediction Center: the storm scale (Kp) for three days, and the model of where the lights are
//     now. United States government data, free to use.
//   - CelesTrak: the station's orbit, as the numbers of the OMM standard. It asks for at most one download of a file per
//     update (every two hours). Its terms for commercial use are not spelled out, so SKY_STATION=off turns it off.

import { eciToEcf, ecfToLookAngles, gstime, json2satrec, propagate, shadowFraction, sunPos } from 'satellite.js';
import { HOUR_MS, siderealAt, spotOf } from '../../../../shared/sky/frame.js';
import type { SkyPass, SkyPassPoint } from '../../../../shared/sky/types.js';
import { TtlCache } from '../../lib/cache.js';
import { fetchJson, HttpBodyError } from './http.js';

const KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json';
const OVATION_URL = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json';
const STATION_URL = 'https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=JSON';

export const KP_PAGE = 'https://www.swpc.noaa.gov/products/planetary-k-index';
export const LIGHTS_PAGE = 'https://www.swpc.noaa.gov/products/aurora-30-minute-forecast';
export const STATION_PAGE = 'https://celestrak.org/';

const SOURCE_MS = 7_000;
const DAY_MS = 24 * HOUR_MS;

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** A figure, also when it is written as text. */
const figure = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
/** These services write UTC without saying so. */
const moment = (v: unknown): number | undefined => {
  if (typeof v !== 'string') return undefined;
  const ms = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(v) ? v : `${v.trim().replace(' ', 'T')}Z`);
  return Number.isNaN(ms) ? undefined : ms;
};

// ------------------------------------------------------------------ the storm scale ---

/** Rows of { time_tag, kp }. Until 2026 they were lists under a first row of names; both are read. Null: neither. */
export const readKp = (raw: unknown): [at: number, kp: number][] | null => {
  if (!Array.isArray(raw) || !raw.length) return null;
  const names = Array.isArray(raw[0]) ? raw[0].map((n) => String(n).toLowerCase()) : null;
  const rows = names ? raw.slice(1).map((r) => (Array.isArray(r) ? Object.fromEntries(names.map((n, i) => [n, r[i]])) : null)) : raw;
  const out = rows.flatMap((r): [number, number][] => {
    if (!isRec(r)) return [];
    const at = moment(r.time_tag);
    const kp = figure(r.kp ?? r.Kp ?? r.kp_index);
    return at === undefined || kp === undefined || kp < 0 || kp > 9 ? [] : [[at, Math.round(kp * 100) / 100]];
  });
  return out.length ? out.sort((a, b) => a[0] - b[0]) : null;
};

const kpCache = new TtlCache<{ points: [number, number][]; readAt: number }>(30 * 60_000, 2, 3 * HOUR_MS);
export const getKp = (): Promise<{ points: [number, number][]; readAt: number }> =>
  kpCache.getOrSet('kp', async () => {
    const points = readKp(await fetchJson(KP_URL, { timeoutMs: SOURCE_MS, maxBytes: 200_000 }));
    if (!points) throw new HttpBodyError('services.swpc.noaa.gov sent something else than the storm scale');
    return { points, readAt: Date.now() };
  });

// ------------------------------------------------------------------ where the lights are now ---

/** One figure (0 to 100) for every whole degree, small enough to keep: 360 by 181 bytes. */
export interface LightsMap {
  at: number;
  cells: Uint8Array;
}
export const readLights = (raw: unknown): LightsMap | null => {
  if (!isRec(raw) || !Array.isArray(raw.coordinates)) return null;
  const at = moment(raw['Forecast Time'] ?? raw['Observation Time']);
  if (at === undefined) return null;
  const cells = new Uint8Array(360 * 181);
  let read = 0;
  for (const row of raw.coordinates) {
    if (!Array.isArray(row)) continue;
    const [lng, lat, chance] = [figure(row[0]), figure(row[1]), figure(row[2])];
    if (lng === undefined || lat === undefined || chance === undefined || Math.abs(lat) > 90) continue;
    cells[(Math.round(lat) + 90) * 360 + (((Math.round(lng) % 360) + 360) % 360)] = Math.min(100, Math.max(0, Math.round(chance)));
    read++;
  }
  // The whole map is some 65,000 rows. A small part of one would read as "no lights" everywhere else.
  return read >= 30_000 ? { at, cells } : null;
};
export const lightsOver = (map: LightsMap, lat: number, lng: number): number => map.cells[(Math.round(Math.min(90, Math.max(-90, lat))) + 90) * 360 + (((Math.round(lng) % 360) + 360) % 360)];

const lightsCache = new TtlCache<LightsMap>(15 * 60_000, 1);
export const getLights = (): Promise<LightsMap> =>
  lightsCache.getOrSet('now', async () => {
    const map = readLights(await fetchJson(OVATION_URL, { timeoutMs: SOURCE_MS, maxBytes: 2_500_000 }));
    if (!map) throw new HttpBodyError('services.swpc.noaa.gov sent something else than the map of the lights');
    return map;
  });

// ------------------------------------------------------------------ the space station ---

type Orbit = Parameters<typeof json2satrec>[0];
const ELEMENTS = ['MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT'] as const;

/** The one record of the station, with every figure the sums need. Null when one of them is missing. */
export const readOrbit = (raw: unknown): { orbit: Orbit; at: number } | null => {
  const rows = Array.isArray(raw) ? raw : [raw];
  const row = rows.find((r): r is Record<string, unknown> => isRec(r) && figure(r.NORAD_CAT_ID) === 25544);
  const at = moment(row?.EPOCH);
  if (!row || at === undefined) return null;
  const numbers = Object.fromEntries(ELEMENTS.map((k) => [k, figure(row[k])]));
  if (ELEMENTS.some((k) => numbers[k] === undefined)) return null;
  // The station goes round some fifteen and a half times a day, 51.6 degrees either side of the equator.
  if (Math.abs(numbers.MEAN_MOTION! - 15.5) > 0.6 || Math.abs(numbers.INCLINATION! - 51.64) > 1) return null;
  const orbit = { OBJECT_NAME: 'ISS (ZARYA)', OBJECT_ID: '1998-067A', EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', NORAD_CAT_ID: 25544, ELEMENT_SET_NO: figure(row.ELEMENT_SET_NO) ?? 999, REV_AT_EPOCH: figure(row.REV_AT_EPOCH) ?? 0, ...numbers, EPOCH: new Date(at).toISOString().replace('Z', '') };
  return { orbit: orbit as unknown as Orbit, at };
};

export const stationIsOff = (): boolean => /^(off|0|false|no)$/i.test(process.env.SKY_STATION ?? '');
const ORBIT_MS = 8 * HOUR_MS;
const orbitCache = new TtlCache<{ orbit: Orbit; at: number; readAt: number }>(ORBIT_MS, 1, 3 * DAY_MS);
/** The orbit, or the last one read when the source does not answer: it is good for days. */
export const getOrbit = async (): Promise<{ orbit: Orbit; at: number; readAt: number }> => {
  try {
    return await orbitCache.getOrSet('iss', async () => {
      const read = readOrbit(await fetchJson(STATION_URL, { timeoutMs: SOURCE_MS, maxBytes: 100_000, retry: false }));
      if (!read) throw new HttpBodyError('celestrak.org sent something else than an orbit');
      return { ...read, readAt: Date.now() };
    });
  } catch (err) {
    const last = orbitCache.getStale('iss');
    if (last) return last.value;
    throw err;
  }
};
/** The station is lifted now and then, so crossings are only told this long after the orbit was measured. */
export const ORBIT_GOOD_MS = 5 * DAY_MS;

const RAD = Math.PI / 180;
/** Crossings a person can see: the station is lit, the sky below is dark, and it climbs well clear of the houses. */
export const passesOf = (orbit: Orbit, place: { lat: number; lng: number }, from: number, to: number): SkyPass[] => {
  const sat = json2satrec(orbit);
  const observer = { latitude: place.lat * RAD, longitude: place.lng * RAD, height: 0 };
  const julian = (ms: number) => ms / DAY_MS + 2_440_587.5;
  const sunHeight = (ms: number): number => {
    const s = sunPos(julian(ms));
    return spotOf(s.rtasc / RAD, s.decl / RAD, siderealAt(ms, place.lng), place.lat).alt;
  };
  const look = (ms: number): (SkyPassPoint & { lit: boolean }) | null => {
    const at = new Date(ms);
    const eci = propagate(sat, at)?.position;
    if (!eci || typeof eci === 'boolean') return null;
    const seen = ecfToLookAngles(observer, eciToEcf(eci, gstime(at)));
    return { at: ms, alt: seen.elevation / RAD, az: (((seen.azimuth / RAD) % 360) + 360) % 360, lit: shadowFraction(sunPos(julian(ms)).rsun, eci) < 0.5 };
  };
  const out: SkyPass[] = [];
  const COARSE = 60_000;
  const FINE = 10_000;
  for (let ms = from; ms < to; ms += COARSE) {
    const s = look(ms);
    if (!s) return out;
    if (s.alt < 5) continue;
    // Walk back to where it came up, then through the whole crossing.
    let a = ms - COARSE;
    while ((look(a)?.alt ?? -1) > 5) a -= FINE;
    const path: SkyPassPoint[] = [];
    let fades = false;
    let end = a;
    for (let t = a; ; t += FINE) {
      const p = look(t);
      if (!p || (t > ms && p.alt < 5)) {
        end = t;
        break;
      }
      const shows = p.alt >= 10 && p.lit;
      if (shows) path.push({ at: t, alt: Math.round(p.alt * 10) / 10, az: Math.round(p.az * 10) / 10 });
      if (path.length && !shows && p.alt >= 10 && !fades) fades = true;
    }
    ms = end + COARSE;
    if (path.length < 4) continue;
    const top = path.reduce((x, y) => (y.alt > x.alt ? y : x));
    if (top.alt < 18 || sunHeight(top.at) > -6 || top.at < from || top.at > to) continue;
    const every = Math.max(1, Math.ceil(path.length / 14));
    out.push({ path: path.filter((p, i) => i % every === 0 || i === path.length - 1 || p === top), top, ...(fades ? { fades: true as const } : {}) });
  }
  return out;
};

/** Tests only. */
export const __resetSkySources = (): void => {
  kpCache.clear();
  lightsCache.clear();
  orbitCache.clear();
};
