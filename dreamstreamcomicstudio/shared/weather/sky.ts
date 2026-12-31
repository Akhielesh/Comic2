// Where the sun and the moon stand, worked out here: no service to ask, so it always answers.
//
// Sun: NOAA's solar equations, as in server/src/lib/geo/sun.ts. Moon: the low-precision series of the Astronomical
// Almanac (good to about 0.3 degrees, a few minutes of rising and setting on a flat horizon).

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const sin = (d: number) => Math.sin(d * RAD);
const cos = (d: number) => Math.cos(d * RAD);
const turn = (d: number) => ((d % 360) + 360) % 360;

interface Seen {
  /** Right ascension and declination, degrees. */
  ra: number;
  dec: number;
  /** Along the ecliptic, degrees. */
  long: number;
}

const daysSince2000 = (ms: number): number => ms / DAY_MS + 2440587.5 - 2451545;
const TILT = 23.4393;
const toEquator = (long: number, lat: number): Seen => ({
  long: turn(long),
  ra: turn(Math.atan2(sin(long) * cos(TILT) - Math.tan(lat * RAD) * sin(TILT), cos(long)) / RAD),
  dec: Math.asin(sin(lat) * cos(TILT) + cos(lat) * sin(TILT) * sin(long)) / RAD
});

const sunSeen = (ms: number): Seen => {
  const n = daysSince2000(ms);
  const anomaly = 357.528 + 0.9856003 * n;
  return toEquator(280.46 + 0.9856474 * n + 1.915 * sin(anomaly) + 0.02 * sin(2 * anomaly), 0);
};

const moonSeen = (ms: number): Seen & { lat: number; parallax: number } => {
  const t = daysSince2000(ms) / 36525;
  const long =
    218.32 + 481267.881 * t + 6.29 * sin(135 + 477198.87 * t) - 1.27 * sin(259.3 - 413335.36 * t) + 0.66 * sin(235.7 + 890534.22 * t) +
    0.21 * sin(269.9 + 954397.74 * t) - 0.19 * sin(357.5 + 35999.05 * t) - 0.11 * sin(186.5 + 966404.03 * t);
  const lat = 5.13 * sin(93.3 + 483202.02 * t) + 0.28 * sin(228.2 + 960400.89 * t) - 0.28 * sin(318.3 + 6003.15 * t) - 0.17 * sin(217.6 - 407332.21 * t);
  const parallax = 0.9508 + 0.0518 * cos(135 + 477198.87 * t) + 0.0095 * cos(259.3 - 413335.36 * t) + 0.0078 * cos(235.7 + 890534.22 * t) + 0.0028 * cos(269.9 + 954397.74 * t);
  return { ...toEquator(long, lat), lat, parallax };
};

const heightOf = (seen: Seen, ms: number, lat: number, lng: number): number => {
  const sidereal = 280.46061837 + 360.98564736629 * daysSince2000(ms) + lng;
  return Math.asin(sin(lat) * sin(seen.dec) + cos(lat) * cos(seen.dec) * cos(sidereal - seen.ra)) / RAD;
};

/** Degrees above the horizon (below: negative), without the bending of light. */
export const sunHeight = (ms: number, lat: number, lng: number): number => heightOf(sunSeen(ms), ms, lat, lng);
/** The same for the moon, seen from the ground and not from the middle of the earth. */
export const moonHeight = (ms: number, lat: number, lng: number): number => {
  const seen = moonSeen(ms);
  const h = heightOf(seen, ms, lat, lng);
  return h - seen.parallax * cos(h);
};

export interface MoonNow {
  /** Share of the disc that is lit, 0 to 1. */
  lit: number;
  /** It grows from new to full, then shrinks. */
  growing: boolean;
  /** Degrees ahead of the sun: 0 new, 90 first quarter, 180 full, 270 last quarter. */
  age: number;
  name: string;
}

const PHASES = ['New moon', 'Young crescent', 'First quarter', 'Almost full', 'Full moon', 'Just past full', 'Last quarter', 'Old crescent'];
export const moonAt = (ms: number): MoonNow => {
  const moon = moonSeen(ms);
  const age = turn(moon.long - sunSeen(ms).long);
  const lit = (1 - cos(age) * cos(moon.lat)) / 2;
  // The four named moments hold for about a day each side (12 degrees a day).
  const near = [0, 90, 180, 270, 360].findIndex((a) => Math.abs(age - a) <= 9);
  const name = near >= 0 ? PHASES[(near % 4) * 2] : PHASES[Math.floor(age / 90) * 2 + 1];
  return { lit, growing: age < 180, age, name };
};

/** The next time the moon is at this age (0 new, 180 full), to about a quarter of an hour. */
export const nextMoon = (from: number, age: 0 | 180): number => {
  const behind = (ms: number) => ((moonAt(ms).age - age + 540) % 360) - 180;
  let at = from;
  // Whole steps first: the age passes the mark where it goes from behind to ahead.
  for (let i = 0; i < 32 * 4; i += 1) {
    const next = at + DAY_MS / 4;
    if (behind(at) < 0 && behind(next) >= 0 && behind(next) - behind(at) < 90) {
      let [a, b] = [at, next];
      while (b - a > 15 * 60_000) {
        const mid = (a + b) / 2;
        if (behind(mid) < 0) a = mid;
        else b = mid;
      }
      return b;
    }
    at = next;
  }
  return at;
};

/** When a height is crossed between two moments, to the minute, in order. */
const crossings = (height: (ms: number) => number, from: number, to: number, step: number): { at: number; up: boolean }[] => {
  const out: { at: number; up: boolean }[] = [];
  let before = height(from);
  for (let at = from + step; at <= to; at += step) {
    const now = height(at);
    if (before < 0 !== now < 0) {
      let [a, b] = [at - step, at];
      while (b - a > 60_000) {
        const mid = (a + b) / 2;
        if (height(mid) < 0 === before < 0) a = mid;
        else b = mid;
      }
      out.push({ at: Math.round(b / 60_000) * 60_000, up: now >= 0 });
    }
    before = now;
  }
  return out;
};

/** The moon's upper edge on a flat horizon: rising and setting between two moments. */
export const moonTimes = (from: number, to: number, lat: number, lng: number): { rise?: number; set?: number } => {
  const found = crossings((ms) => moonHeight(ms, lat, lng) + 0.83, from, to, 10 * 60_000);
  const rise = found.find((c) => c.up)?.at;
  const set = found.find((c) => !c.up)?.at;
  return { ...(rise !== undefined ? { rise } : {}), ...(set !== undefined ? { set } : {}) };
};

/** When the sun passes a height between two moments: -0.833 its rising and setting, -6 lamps on, -12 dark, 6 end of the low light. */
export const sunTimes = (from: number, to: number, lat: number, lng: number, height = -0.833): { at: number; up: boolean }[] =>
  crossings((ms) => sunHeight(ms, lat, lng) - height, from, to, 10 * 60_000);
