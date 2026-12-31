// One night at one place, from the full library (astronomy-engine, MIT). It takes some tens of milliseconds, so in the
// browser it runs in a worker; the server runs it once for the first night. What comes out is small and plain: frame.ts
// turns it into places above the horizon as the slider moves.
import {
  AngleFromSun, Body, type BodyName, Constellation, Equator, EquatorFromVector, GeoVector, Horizon, Illumination, JupiterMoons, MakeTime, MoonPhase, Observer, PairLongitude, RotateVector, RotationAxis,
  Rotation_EQJ_EQD, SearchAltitude, SearchHourAngle, SearchRiseSet, SearchSunLongitude
} from './engine.js';
import { DAY_MS, HOUR_MS } from './frame.js';
import { isOn, SHOWERS, type Shower } from './showers.js';
import type { BodyId, MoonPhaseName, NightKind, PlanetId, SkyBody, SkyDisc, SkyMoon, SkyNight, SkyShowerTonight, SkyTrack } from './types.js';
import { dayThere, momentThere, plusDays } from './when.js';

export interface Where {
  lat: number;
  lng: number;
  tz: string;
}

const PLANETS: readonly { id: PlanetId; name: string; body: BodyName; need: SkyBody['need'] }[] = [
  { id: 'mercury', name: 'Mercury', body: Body.Mercury, need: 'eye' },
  { id: 'venus', name: 'Venus', body: Body.Venus, need: 'eye' },
  { id: 'mars', name: 'Mars', body: Body.Mars, need: 'eye' },
  { id: 'jupiter', name: 'Jupiter', body: Body.Jupiter, need: 'eye' },
  { id: 'saturn', name: 'Saturn', body: Body.Saturn, need: 'eye' },
  { id: 'uranus', name: 'Uranus', body: Body.Uranus, need: 'binoculars' },
  { id: 'neptune', name: 'Neptune', body: Body.Neptune, need: 'telescope' }
];
export const BODY_OF: Readonly<Record<BodyId | 'sun', BodyName>> = { sun: Body.Sun, moon: Body.Moon, ...(Object.fromEntries(PLANETS.map((p) => [p.id, p.body])) as Record<PlanetId, BodyName>) };

const EARTH_KM = 6378.14;
const AU_KM = 149_597_870.7;
const round = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places;

/** Seen from the middle of the Earth, of the date, with the lag of light: what a sidereal clock and spotOf expect. */
export const placeOf = (body: BodyName, ms: number): { ra: number; dec: number; au: number } => {
  const t = MakeTime(new Date(ms));
  const v = RotateVector(Rotation_EQJ_EQD(t), GeoVector(body, t, true));
  const e = EquatorFromVector(v);
  return { ra: e.ra * 15, dec: e.dec, au: e.dist };
};

export const trackOf = (body: BodyName, from: number, to: number, step: number): SkyTrack => {
  const ra: number[] = [];
  const dec: number[] = [];
  for (let at = from; ra.length < 2 || at - step * HOUR_MS < to; at += step * HOUR_MS) {
    const p = placeOf(body, at);
    const last = ra[ra.length - 1];
    let next = p.ra;
    if (last !== undefined) while (next < last - 180) next += 360;
    if (last !== undefined) while (next > last + 180) next -= 360;
    ra.push(round(next, 4));
    dec.push(round(p.dec, 4));
  }
  return { step, ra, dec };
};

/** How far the Moon drops for somebody who sees it on the horizon, in degrees. */
export const moonDrop = (ms: number): number => round((Math.asin(EARTH_KM / (placeOf(Body.Moon, ms).au * AU_KM)) * 180) / Math.PI, 4);

/** Half the width of a planet at its equator, in km (IAU). */
const HALF_KM: Readonly<Partial<Record<BodyId, number>>> = { mercury: 2439.7, venus: 6051.8, mars: 3396.2, jupiter: 71_492, saturn: 60_268 };
const LIGHT_AU_A_DAY = 173.1446326846693;
const MOONS = ['io', 'europa', 'ganymede', 'callisto'] as const;

/** Jupiter's four large moons as they are seen: how far east of its middle, in half widths of its disc. In the order above. */
export const moonsOf = (ms: number): number[] => {
  const t = MakeTime(new Date(ms));
  const to = GeoVector(Body.Jupiter, t, true);
  const axis = RotationAxis(Body.Jupiter, t).north;
  // Straight across the line of sight, along the equator of Jupiter, toward the east.
  const e = [axis.y * to.z - axis.z * to.y, axis.z * to.x - axis.x * to.z, axis.x * to.y - axis.y * to.x];
  const long = Math.hypot(e[0], e[1], e[2]);
  const then = JupiterMoons(t.AddDays(-to.Length() / LIGHT_AU_A_DAY));
  return MOONS.map((m) => ((then[m].x * e[0] + then[m].y * e[1] + then[m].z * e[2]) / long) * (AU_KM / HALF_KM.jupiter!));
};

/** What a small telescope makes of a planet at this moment; the moons of Jupiter for every hour from `from` to `to`. */
export const discOf = (id: BodyId, ms: number, from = ms, to = ms): SkyDisc | undefined => {
  const half = HALF_KM[id];
  if (!half) return undefined;
  const body = BODY_OF[id];
  const seen = Illumination(body, new Date(ms));
  const hours = id === 'jupiter' ? Array.from({ length: Math.ceil((to - from) / HOUR_MS) + 1 }, (_, i) => moonsOf(from + i * HOUR_MS)) : [];
  return {
    size: round(((2 * Math.asin(half / (seen.geo_dist * AU_KM))) * 180 * 3600) / Math.PI, 1),
    lit: round(seen.phase_fraction, 2),
    east: PairLongitude(body, Body.Sun, new Date(ms)) < 180,
    // The library counts the tilt from the south side of the rings.
    ...(id === 'saturn' && seen.ring_tilt !== undefined ? { ring: round(0 - seen.ring_tilt, 1) || 0 } : {}),
    ...(hours.length ? { moons: MOONS.map((m, i) => ({ name: m.charAt(0).toUpperCase() + m.slice(1), east: hours.map((h) => round(h[i], 1)) })) } : {})
  };
};

/** New and full for a day either side of the moment, when nobody can tell the difference; the quarters for half a day. */
export const phaseName = (angle: number): MoonPhaseName => {
  const near = (at: number, by = 6.2) => Math.abs(((angle - at + 540) % 360) - 180) < by;
  if (near(0, 12.2)) return 'new';
  if (near(90)) return 'first_quarter';
  if (near(180, 12.2)) return 'full';
  if (near(270)) return 'last_quarter';
  return angle < 90 ? 'waxing_crescent' : angle < 180 ? 'waxing_gibbous' : angle < 270 ? 'waning_gibbous' : 'waning_crescent';
};

/** When the Sun stands highest on this day of the place's calendar. */
export const solarNoon = (place: Where, day: string): number =>
  SearchHourAngle(Body.Sun, new Observer(place.lat, place.lng, 0), 0, new Date(momentThere(day, '00:00', place.tz))).time.date.getTime();

const sunHeight = (place: Where, ms: number): number => {
  const o = new Observer(place.lat, place.lng, 0);
  const t = MakeTime(new Date(ms));
  const e = Equator(Body.Sun, t, o, true, true);
  return Horizon(t, o, e.ra, e.dec).altitude;
};

/** The day whose evening began the night it is there now: before sunrise that is yesterday. */
export const nightNow = (now: number, place: Where): string => {
  const today = dayThere(now, place.tz);
  return now < solarNoon(place, today) && sunHeight(place, now) < -0.83 ? plusDays(today, -1) : today;
};

/** The peak nearest to a moment. The calendar counts the Sun's longitude for the year 2000, the library for the date. */
export const peakNear = (s: Shower, ms: number): number | null => {
  const from = ms - 183 * DAY_MS;
  const years = (ms - Date.UTC(2000, 0, 1, 12)) / (365.25 * DAY_MS);
  const t = SearchSunLongitude((s.sun + 0.013969 * years) % 360, new Date(from), 370);
  return t ? t.date.getTime() : null;
};

const showersOn = (date: string, middle: number, from: number, to: number): SkyShowerTonight[] =>
  SHOWERS.filter((s) => isOn(s, date))
    .flatMap((s) => {
      const peak = peakNear(s, middle);
      return peak === null ? [] : [{ id: s.id, ra: s.ra, dec: s.dec, peak, best: peak >= from && peak < to }];
    })
    .sort((a, b) => Number(b.best) - Number(a.best) || Math.abs(a.peak - middle) - Math.abs(b.peak - middle));

export const nightOf = (place: Where, date: string): SkyNight => {
  const o = new Observer(place.lat, place.lng, 0);
  const from = solarNoon(place, date);
  const to = SearchHourAngle(Body.Sun, o, 0, new Date(from + 20 * HOUR_MS)).time.date.getTime();
  const middle = SearchHourAngle(Body.Sun, o, 12, new Date(from));
  const deep = Math.min(to - HOUR_MS, middle.time.date.getTime());
  const span = (to - from) / DAY_MS;
  const inside = (t: { date: Date } | null, a = from, b = to): number | undefined => {
    const ms = t?.date.getTime();
    return ms !== undefined && ms >= a && ms <= b ? ms : undefined;
  };
  // Evening before the deepest moment, morning after it. Close to the poles dusk can meet dawn there.
  const slack = 5 * 60_000;
  const down = (alt: number) => inside(SearchAltitude(Body.Sun, o, -1, new Date(from), span, alt), from, deep + slack);
  const up = (alt: number) => inside(SearchAltitude(Body.Sun, o, 1, new Date(deep - slack), span, alt), deep - slack, to);
  const sunset = inside(SearchRiseSet(Body.Sun, o, -1, new Date(from), span), from, deep + slack);
  const sunrise = inside(SearchRiseSet(Body.Sun, o, 1, new Date(deep - slack), span), deep - slack, to);
  const deepest = sunHeight(place, deep);
  const noon = sunHeight(place, from);
  // A Sun that is already below a mark at noon passes it neither way: the whole night lies under it.
  const under = (alt: number): [number | undefined, number | undefined] => (deepest >= alt ? [undefined, undefined] : [noon < alt ? from : down(alt), sunHeight(place, to) < alt ? to : up(alt)]);
  const [dusk, dawn] = under(-6);
  const [darkFrom, darkTo] = under(-18);
  const kind: NightKind = deepest > -0.833 && sunset === undefined && sunrise === undefined ? 'sun_up' : noon < -0.833 && sunset === undefined ? 'sun_down' : darkFrom === undefined ? 'never_dark' : 'dark';

  const j2000 = (body: BodyName) => {
    const e = Equator(body, new Date(deep), o, false, true);
    return Constellation(e.ra, e.dec);
  };
  const common = (id: BodyId, name: string, body: BodyName, need: SkyBody['need'], step: number): SkyBody => ({
    id,
    name,
    mag: round(Illumination(body, new Date(deep)).mag, 1),
    need,
    con: j2000(body).symbol,
    track: trackOf(body, from, to, step),
    ...definite({ rise: inside(SearchRiseSet(body, o, 1, new Date(from), span)), set: inside(SearchRiseSet(body, o, -1, new Date(from), span)) })
  });
  const angle = MoonPhase(new Date(deep));
  const moon: SkyMoon = {
    ...common('moon', 'The Moon', Body.Moon, 'eye', 2),
    id: 'moon',
    lit: round(Illumination(Body.Moon, new Date(deep)).phase_fraction, 3),
    phase: phaseName(angle),
    waxing: angle < 180,
    parallax: moonDrop(deep)
  };
  return {
    date,
    from,
    to,
    kind,
    sun: trackOf(Body.Sun, from, to, 6),
    ...definite({ sunset, sunrise, dusk, dawn, darkFrom, darkTo }),
    lowest: { at: deep, alt: round(deepest, 2) },
    moon,
    bodies: PLANETS.map((p) => ({ ...common(p.id, p.name, p.body, p.need, 6), ...definite({ disc: discOf(p.id, deep, from, to) }) })),
    showers: showersOn(date, deep, from, to)
  };
};

const definite = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** How far a planet stands from the Sun: too close and it is lost in the glare. */
export const fromSun = (id: BodyId, ms: number): number => AngleFromSun(BODY_OF[id], new Date(ms));
