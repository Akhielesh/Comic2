// The light half of the sky: from a place among the stars to a place above the horizon. No library, so a slider can ask
// it sixty times a second. Formulas are the standard ones (Meeus, Astronomical Algorithms, chapters 12, 13, 16, 21 and
// 40); frame.test.ts holds them to the worked examples there and to the full library.
import type { SkyBody, SkyMoon, SkyNight, SkyTrack } from './types.js';

const RAD = Math.PI / 180;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const wrap360 = (d: number): number => ((d % 360) + 360) % 360;
/** The short way round from b to a, -180 to 180. */
export const turn = (a: number, b: number): number => ((((a - b) % 360) + 540) % 360) - 180;

export interface Spot {
  alt: number;
  /** From north through east. */
  az: number;
}

/** Days since noon on 1 January 2000. */
const days = (ms: number): number => ms / DAY_MS - 10_957.5;

/** The right ascension that stands due south (or north) at this moment and place. */
export const siderealAt = (ms: number, lng: number): number => {
  const d = days(ms);
  const t = d / 36_525;
  return wrap360(280.46061837 + 360.98564736629 * d + 0.000387933 * t * t + lng);
};

/** Where something stands above the horizon, without the bending of light by the air. */
export const spotOf = (ra: number, dec: number, sidereal: number, lat: number): Spot => {
  const h = (sidereal - ra) * RAD;
  const [d, p] = [dec * RAD, lat * RAD];
  const alt = Math.asin(Math.min(1, Math.max(-1, Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h))));
  const az = Math.atan2(-Math.cos(d) * Math.sin(h), Math.sin(d) * Math.cos(p) - Math.cos(d) * Math.cos(h) * Math.sin(p));
  return { alt: alt / RAD, az: wrap360(az / RAD) };
};

/** The way back: what stands in the sky at a place above the horizon. */
export const starsAt = (alt: number, az: number, sidereal: number, lat: number): { ra: number; dec: number } => {
  const [a, z, p] = [alt * RAD, az * RAD, lat * RAD];
  const dec = Math.asin(Math.min(1, Math.max(-1, Math.sin(p) * Math.sin(a) + Math.cos(p) * Math.cos(a) * Math.cos(z))));
  const h = Math.atan2(-Math.cos(a) * Math.sin(z), Math.sin(a) * Math.cos(p) - Math.cos(a) * Math.cos(z) * Math.sin(p));
  return { ra: wrap360(sidereal - h / RAD), dec: dec / RAD };
};

/** The air lifts what is low: half a degree at the horizon, nothing overhead. */
export const lifted = (alt: number): number => {
  if (alt < -1.2) return alt;
  return alt + 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * RAD) / 60;
};

/** Carries a place among the stars from the year 2000 to the date: the axis of the Earth turns slowly. */
export const toDate = (ms: number): ((ra: number, dec: number) => { ra: number; dec: number }) => {
  const t = days(ms) / 36_525;
  const zeta = ((2306.2181 + 0.30188 * t) * t) / 3600;
  const z = ((2306.2181 + 1.09468 * t) * t) / 3600;
  const theta = (((2004.3109 - 0.42665 * t) * t) / 3600) * RAD;
  return (ra, dec) => {
    const [a, d] = [(ra + zeta) * RAD, dec * RAD];
    const x = Math.cos(theta) * Math.cos(d) * Math.cos(a) - Math.sin(theta) * Math.sin(d);
    const y = Math.cos(d) * Math.sin(a);
    const w = Math.sin(theta) * Math.cos(d) * Math.cos(a) + Math.cos(theta) * Math.sin(d);
    return { ra: wrap360(Math.atan2(y, x) / RAD + z), dec: Math.asin(Math.min(1, Math.max(-1, w))) / RAD };
  };
};

/** Between two places of a track, in a straight line. */
export const alongTrack = (track: SkyTrack, from: number, ms: number): { ra: number; dec: number } => {
  const last = track.ra.length - 1;
  const x = Math.min(last, Math.max(0, (ms - from) / (track.step * HOUR_MS)));
  const i = Math.min(Math.max(0, last - 1), Math.floor(x));
  const j = Math.min(last, i + 1);
  return { ra: track.ra[i] + (track.ra[j] - track.ra[i]) * (x - i), dec: track.dec[i] + (track.dec[j] - track.dec[i]) * (x - i) };
};

type At = { lat: number; lng: number };

export const sunSpot = (night: SkyNight, place: At, ms: number): Spot => {
  const p = alongTrack(night.sun, night.from, ms);
  return spotOf(p.ra, p.dec, siderealAt(ms, place.lng), place.lat);
};

const isMoon = (b: SkyBody): b is SkyMoon => b.id === 'moon';

/** Where a planet or the Moon is seen: with the air's bending, and the Moon's drop for somebody on the ground. */
export const bodySpot = (night: SkyNight, place: At, body: SkyBody, ms: number): Spot => {
  const p = alongTrack(body.track, night.from, ms);
  const s = spotOf(p.ra, p.dec, siderealAt(ms, place.lng), place.lat);
  const alt = isMoon(body) ? s.alt - body.parallax * Math.cos(s.alt * RAD) : s.alt;
  return { alt: lifted(alt), az: s.az };
};

/** How far apart two places in the sky are. */
export const apart = (a: Spot, b: Spot): number => {
  const [x, y] = [a.alt * RAD, b.alt * RAD];
  const c = Math.sin(x) * Math.sin(y) + Math.cos(x) * Math.cos(y) * Math.cos((a.az - b.az) * RAD);
  return Math.acos(Math.min(1, Math.max(-1, c))) / RAD;
};

/**
 * A place on a round map of the whole sky: overhead in the middle, the horizon on the rim. `up` is the way that points
 * to the top of the page; held over your head, east is then on the left of north.
 */
export const onDome = (s: Spot, up = 0): { x: number; y: number } => {
  const r = Math.tan(((90 - s.alt) / 2) * RAD);
  const a = (s.az - up) * RAD;
  return { x: -r * Math.sin(a), y: -r * Math.cos(a) };
};
export const offDome = (x: number, y: number, up = 0): Spot => ({ alt: 90 - (2 * Math.atan(Math.hypot(x, y))) / RAD, az: wrap360(Math.atan2(-x, -y) / RAD + up) });

/**
 * A place on the view of somebody who faces one way: the horizon runs along the bottom and `x` grows to the right. Null
 * behind the back. One unit is the width of 90 degrees along the horizon from the middle to the side.
 */
export const inView = (s: Spot, facing: number): { x: number; y: number } | null => {
  const [a, z] = [s.alt * RAD, turn(s.az, facing) * RAD];
  const front = Math.cos(a) * Math.cos(z);
  if (front < -0.35) return null;
  const k = 1 / (1 + front);
  return { x: k * Math.cos(a) * Math.sin(z), y: k * Math.sin(a) };
};
