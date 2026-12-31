// What can be seen, when, and what spoils it. Plain arithmetic over one night: no library, so the card can ask again for
// every move of a control. The limits are the usual rules of thumb of observers, not a measurement of this very sky, and
// the card says so.
import { alongTrack, bodySpot, HOUR_MS, lifted, siderealAt, type Spot, spotOf, sunSpot, toDate, turn } from './frame.js';
import { magneticLatitude } from './magnetic.js';
import { STARS } from './stars.js';
import type { SkyAurora, SkyBody, SkyCloud, SkyNight, SkyPass, SkyPlace } from './types.js';

export type SiteId = 'city' | 'suburb' | 'country';
/** The faintest star the eye finds overhead on a moonless night. */
export const SITE_LIMIT: Readonly<Record<SiteId, number>> = { city: 3.6, suburb: 4.9, country: 6.3 };
const BEST = 6.5;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** Twilight: how faint a star shows overhead for how far the Sun is down. */
const TWILIGHT: readonly [sun: number, limit: number][] = [[-0.8, -4], [-3, -2], [-6, 0.8], [-9, 3], [-12, 4.8], [-15, 5.9], [-18, BEST]];
const twilight = (sun: number): number => {
  // By day the eye finds Venus only when it knows the very spot.
  if (sun >= -0.8) return -9;
  for (let i = 1; i < TWILIGHT.length; i++) {
    const [[a, x], [b, y]] = [TWILIGHT[i - 1], TWILIGHT[i]];
    if (sun >= b) return x + ((y - x) * (sun - a)) / (b - a);
  }
  return BEST;
};

/** How many steps of brightness the Moon takes from the stars. */
export const moonWash = (lit: number, alt: number): number => (alt <= 0 ? 0 : 2.6 * lit ** 1.4 * clamp(1.6 * Math.sin((alt * Math.PI) / 180), 0, 1));

/** The faintest star that shows overhead. */
export const faintest = (sunAlt: number, moonAlt: number, lit: number, site: SiteId): number => {
  const lost = Math.log10(10 ** (BEST - SITE_LIMIT[site]) + 10 ** moonWash(lit, moonAlt) - 1);
  return Math.min(twilight(sunAlt), BEST - lost);
};

/** What the thick air near the horizon takes from a light. */
export const dimmed = (alt: number): number => {
  const up = Math.max(0.5, alt);
  const air = 1 / (Math.sin((up * Math.PI) / 180) + 0.15 * (up + 3.885) ** -1.253);
  return 0.25 * (air - 1);
};

export const canSee = (mag: number, alt: number, limit: number): boolean => alt > 0.5 && mag + dimmed(alt) <= limit;

export interface Hour {
  at: number;
  sun: number;
  moon: number;
  /** Part of the sky under cloud, 0 to 100. Null when there is no forecast for that hour. */
  cloud: number | null;
  /** 0 to 1: how good the sky itself is, before what is in it. */
  sky: number;
}

/** Between the forecast's own points. Null outside them. */
export const cloudAt = (cloud: SkyCloud | undefined, ms: number): number | null => {
  const p = cloud?.points;
  if (!p?.length || ms < p[0][0] - HOUR_MS || ms > p[p.length - 1][0] + HOUR_MS) return null;
  const i = p.findIndex(([at]) => at >= ms);
  if (i < 0) return p[p.length - 1][1];
  if (i === 0) return p[0][1];
  const [[a, x], [b, y]] = [p[i - 1], p[i]];
  return b === a ? y : x + ((y - x) * (ms - a)) / (b - a);
};

const STEP = HOUR_MS / 4;

/** The stretch the slider runs over: from a little before sunset to a little after sunrise, or the whole day. */
export const spanOf = (night: SkyNight): [number, number] => {
  const a = night.sunset === undefined ? night.from : Math.max(night.from, night.sunset - HOUR_MS / 2);
  const b = night.sunrise === undefined ? night.to : Math.min(night.to, night.sunrise + HOUR_MS / 2);
  return [Math.ceil(a / STEP) * STEP, Math.floor(b / STEP) * STEP];
};

export const hoursOf = (night: SkyNight, place: SkyPlace, cloud?: SkyCloud): Hour[] => {
  const [from, to] = spanOf(night);
  const out: Hour[] = [];
  for (let at = from; at <= to; at += STEP) {
    const sun = sunSpot(night, place, at).alt;
    const moon = bodySpot(night, place, night.moon, at).alt;
    const cover = cloudAt(cloud, at);
    const dark = clamp((faintest(sun, moon, night.moon.lit, 'country') - 1) / (SITE_LIMIT.country - 1), 0, 1);
    out.push({ at, sun, moon, cloud: cover, sky: dark * (1 - (0.92 * (cover ?? 0)) / 100) });
  }
  return out;
};

export interface View {
  /** It can be seen from here on, and why it starts then. */
  from: number;
  starts: 'dusk' | 'rises';
  to: number;
  ends: 'dawn' | 'sets' | 'low' | 'moon';
  /** When it stands highest in that time. */
  best: number;
  spot: Spot;
}

/** The same question is asked by every sentence and every mark, for every move of the hour: each night is gone through once. */
const views = new WeakMap<SkyNight, Map<string, View | null>>();
/** When a body can be seen in a night, from a dark enough place. The longest stretch, if there are two. */
export const viewOf = (night: SkyNight, place: SkyPlace, body: SkyBody, site: SiteId = 'suburb'): View | null => {
  let known = views.get(night);
  if (!known) views.set(night, (known = new Map()));
  const key = `${body.id},${site},${place.lat},${place.lng}`;
  let view = known.get(key);
  if (view === undefined) known.set(key, (view = lookThrough(night, place, body, site)));
  return view;
};
const lookThrough = (night: SkyNight, place: SkyPlace, body: SkyBody, site: SiteId): View | null => {
  const [from, to] = spanOf(night);
  const runs: { a: number; b: number; best: number; alt: number }[] = [];
  let run: (typeof runs)[number] | null = null;
  // Binoculars reach about four steps further than the eye.
  const reach = body.need === 'eye' ? 0 : 4;
  for (let at = from; at <= to; at += STEP / 3) {
    const sun = sunSpot(night, place, at).alt;
    const s = bodySpot(night, place, body, at);
    const moon = body.id === 'moon' ? -1 : bodySpot(night, place, night.moon, at).alt;
    const seen = body.id === 'moon' ? s.alt > 0 && night.moon.lit > 0.01 && sun < -0.8 : canSee(body.mag, s.alt - 1.5, faintest(sun, moon, night.moon.lit, site) + reach) && (!reach || (sun < -12 && s.alt > 12));
    if (!seen) {
      run = null;
      continue;
    }
    if (!run) runs.push((run = { a: at, b: at, best: at, alt: s.alt }));
    run.b = at;
    if (s.alt > run.alt) [run.best, run.alt] = [at, s.alt];
  }
  const long = runs.sort((x, y) => y.b - y.a - (x.b - x.a))[0];
  if (!long || long.b - long.a < STEP / 3) return null;
  const low = (ms: number) => bodySpot(night, place, body, ms).alt < 9;
  const rising = bodySpot(night, place, body, long.a + STEP / 3).alt > bodySpot(night, place, body, long.a).alt;
  const sinking = bodySpot(night, place, body, long.b).alt < bodySpot(night, place, body, long.b - STEP / 3).alt;
  // Too low to be seen a little after it rises and before it sets: the almanac's own times are the ones people know.
  const rises = rising && low(long.a) && long.a > from;
  const sets = sinking && low(long.b) && long.b < to;
  return {
    from: rises ? Math.min(long.a, body.rise ?? long.a) : long.a,
    starts: rises ? 'rises' : 'dusk',
    to: sets ? (body.set !== undefined && body.set > long.b && body.set - long.b < HOUR_MS ? body.set : long.b) : long.b,
    ends: sets ? 'sets' : sunSpot(night, place, long.b).alt > -14 ? 'dawn' : sinking ? 'low' : 'moon',
    best: long.best,
    spot: bodySpot(night, place, body, long.best)
  };
};

export type Spoiler = 'cloud' | 'moon' | 'twilight' | 'sun';
export interface Best {
  /** The best hour begins here. */
  at: number;
  /** The whole stretch that is about as good. */
  from: number;
  to: number;
  sky: number;
  /** What keeps even the best hour from being good. */
  spoiled?: Spoiler;
  cloud: number | null;
}

/** The hour with the best sky, and among equals the one with the most to look at. `since`: in the middle of a night, only what is still to come. */
export const bestOf = (night: SkyNight, place: SkyPlace, hours: readonly Hour[], since?: number): Best | null => {
  const n = Math.round(HOUR_MS / STEP);
  if (hours.length <= n || night.lowest.alt > -4) return null;
  const eye = night.bodies.filter((b) => b.need === 'eye');
  const shower = night.showers.find((s) => s.best);
  const from = shower && toDate(night.lowest.at)(shower.ra, shower.dec);
  const interest = (at: number, h: Hour): number => {
    const planets = eye.filter((b) => canSee(b.mag, bodySpot(night, place, b, at).alt - 4, faintest(h.sun, h.moon, night.moon.lit, 'suburb'))).length;
    const falls = from ? Math.max(0, Math.sin((spotOf(from.ra, from.dec, siderealAt(at, place.lng), place.lat).alt * Math.PI) / 180)) * 4 : 0;
    return planets + falls;
  };
  const windows = hours.slice(0, hours.length - n).map((h, i) => {
    const mine = hours.slice(i, i + n + 1);
    return { i, at: h.at, sky: mine.reduce((s, x) => s + x.sky, 0) / mine.length, fun: interest(h.at + HOUR_MS / 2, hours[i + n / 2]) };
  });
  const left = windows.filter((w) => since === undefined || w.at + HOUR_MS / 2 >= since);
  const open = left.length ? left : windows;
  const top = Math.max(...open.map((w) => w.sky));
  if (top <= 0.02) return null;
  const even = open.filter((w) => w.sky >= top * 0.94);
  // Among equals: the most to see, then the earliest, since most people go out before midnight.
  const pick = even.reduce((a, b) => (b.fun > a.fun + 0.25 ? b : a));
  let [a, b] = [pick.i, pick.i];
  while (windows[a - 1]?.sky >= top * 0.94) a--;
  while (windows[b + 1]?.sky >= top * 0.94) b++;
  const mid = hours[pick.i + n / 2];
  const cover = mid.cloud;
  const spoiled: Spoiler | undefined = cover !== null && cover > 60 ? 'cloud' : mid.sun > -12 ? 'twilight' : moonWash(night.moon.lit, mid.moon) > 1 ? 'moon' : undefined;
  return { at: pick.at, from: windows[a].at, to: windows[b].at + HOUR_MS, sky: pick.sky, ...(spoiled ? { spoiled } : {}), cloud: cover };
};

/** The hours that are dark enough for stars, or the darkest there are. */
export const darkHours = (hours: readonly Hour[]): Hour[] => {
  const dark = hours.filter((h) => h.sun < -12);
  return dark.length ? dark : hours.filter((h) => h.sun < -6);
};
/** The mean cover while it is dark. Null when half of those hours have no forecast. */
export const nightCloud = (hours: readonly Hour[]): number | null => {
  const dark = darkHours(hours);
  const known = dark.flatMap((h) => (h.cloud === null ? [] : [h.cloud]));
  return known.length && known.length * 2 >= dark.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
};

// --- Northern and southern lights ---------------------------------------------------------------------------------

/** The magnetic latitude the edge of the lights comes down to at each step of the storm scale (NOAA's own table). */
const EDGE = [66.5, 64.5, 62.4, 60.4, 58.3, 56.3, 54.2, 52.2, 50.1, 48.1];
/** High lights are seen low over the horizon from some way off. */
const FAR = 4;

/** The step of the storm scale at which the lights show low over the horizon here. Null: too far even in the strongest. */
export const kpNeeded = (lat: number, lng: number): number | null => {
  const m = magneticLatitude(lat, lng);
  if (m === null) return null;
  const at = EDGE.findIndex((edge) => m + FAR >= edge);
  return at < 0 ? null : at;
};

export interface Lights {
  verdict: 'good' | 'chance' | 'unlikely' | 'too_far' | 'not_dark' | 'no_forecast';
  need: number | null;
  /** The most forecast while it is dark, and when. */
  most?: number;
  at?: number;
}
export const lightsOf = (aurora: SkyAurora | undefined, night: SkyNight, place: SkyPlace): Lights => {
  const need = kpNeeded(place.lat, place.lng);
  if (need === null) return { verdict: 'too_far', need };
  const [from, to] = [night.dusk, night.dawn];
  if (from === undefined || to === undefined || night.lowest.alt > -9) return { verdict: 'not_dark', need };
  const span = 3 * HOUR_MS;
  const inside = (aurora?.points ?? []).filter(([at]) => at + span > from && at < to);
  if (!inside.length) return { verdict: 'no_forecast', need };
  const [at, most] = inside.reduce((a, b) => (b[1] > a[1] ? b : a));
  return { verdict: most >= need + 1 || (need === 0 && most >= 1) ? 'good' : most >= need ? 'chance' : 'unlikely', need, most, at: Math.max(at, from) };
};

// --- What is that bright thing? -----------------------------------------------------------------------------------

export interface Light {
  id: string;
  name: string;
  kind: 'planet' | 'moon' | 'star' | 'station';
  mag: number;
  spot: Spot;
  /** How far to the side of where the person looks. */
  off: number;
}

/** Everything a person could point at in one direction at one moment, brightest first. */
export const lightsAt = (night: SkyNight, place: SkyPlace, az: number, ms: number, passes: readonly SkyPass[] = [], within = 40): Light[] => {
  const sun = sunSpot(night, place, ms).alt;
  const limit = Math.min(2.2, faintest(sun, bodySpot(night, place, night.moon, ms).alt, night.moon.lit, 'suburb'));
  const out: Light[] = [];
  const add = (id: string, name: string, kind: Light['kind'], mag: number, spot: Spot) => {
    const off = Math.abs(turn(spot.az, az));
    // Overhead, the way somebody faces says little.
    if (off <= within || spot.alt > 75) out.push({ id, name, kind, mag, spot, off });
  };
  const moon = bodySpot(night, place, night.moon, ms);
  if (moon.alt > 0 && night.moon.lit > 0.01) add('moon', 'the Moon', 'moon', -10, moon);
  for (const b of night.bodies) {
    const s = bodySpot(night, place, b, ms);
    if (b.need === 'eye' && canSee(b.mag, s.alt, limit)) add(b.id, b.name, 'planet', b.mag, s);
  }
  const carry = toDate(ms);
  const sidereal = siderealAt(ms, place.lng);
  for (const [ra, dec, mag, , name] of STARS) {
    if (!name || mag > 2.2) continue;
    const p = carry(ra, dec);
    const s = spotOf(p.ra, p.dec, sidereal, place.lat);
    const alt = lifted(s.alt);
    if (canSee(mag, alt, limit)) add(name, name, 'star', mag, { alt, az: s.az });
  }
  for (const pass of passes) {
    if (ms < pass.path[0].at - 120_000 || ms > pass.path[pass.path.length - 1].at + 120_000) continue;
    const p = pass.path.reduce((a, b) => (Math.abs(b.at - ms) < Math.abs(a.at - ms) ? b : a));
    add('station', 'the International Space Station', 'station', -3, { alt: p.alt, az: p.az });
  }
  return out.sort((a, b) => a.mag + dimmed(a.spot.alt) + a.off / 40 - (b.mag + dimmed(b.spot.alt) + b.off / 40));
};

/** The stars of the table where they stand now, with the ones too faint left out. */
export const starSpots = (ms: number, place: SkyPlace): { i: number; alt: number; az: number }[] => {
  const carry = toDate(ms);
  const sidereal = siderealAt(ms, place.lng);
  return STARS.map(([ra, dec], i) => {
    const p = carry(ra, dec);
    const s = spotOf(p.ra, p.dec, sidereal, place.lat);
    return { i, alt: lifted(s.alt), az: s.az };
  });
};

/** Where a shower's trails come from, above the horizon. */
export const radiantSpot = (ra: number, dec: number, ms: number, place: SkyPlace): Spot => {
  const p = toDate(ms)(ra, dec);
  return spotOf(p.ra, p.dec, siderealAt(ms, place.lng), place.lat);
};

/** The way the lit edge of the Moon points, as a place a little nearer to the Sun. */
export const towardSun = (night: SkyNight, place: SkyPlace, ms: number): Spot => {
  const m = alongTrack(night.moon.track, night.from, ms);
  const s = alongTrack(night.sun, night.from, ms);
  const rad = Math.PI / 180;
  const v = (ra: number, dec: number) => [Math.cos(dec * rad) * Math.cos(ra * rad), Math.cos(dec * rad) * Math.sin(ra * rad), Math.sin(dec * rad)];
  const [a, b] = [v(m.ra, m.dec), v(s.ra, s.dec)];
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const side = b.map((x, i) => x - dot * a[i]);
  const len = Math.hypot(...side) || 1;
  const k = 3 * rad;
  const p = a.map((x, i) => x * Math.cos(k) + (side[i] / len) * Math.sin(k));
  const at = spotOf(Math.atan2(p[1], p[0]) / rad, Math.asin(clamp(p[2], -1, 1)) / rad, siderealAt(ms, place.lng), place.lat);
  return { alt: at.alt - night.moon.parallax * Math.cos(at.alt * rad), az: at.az };
};
