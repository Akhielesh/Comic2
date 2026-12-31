// Sunrise, sunset and the light around them, worked out here: no service to ask, so it always answers.
//
// NOAA's solar equations (gml.noaa.gov/grad/solcalc/solareqns.PDF and its spreadsheet), good to about a minute between
// 72 degrees north and south; near the poles and over hills the real moment differs by more.

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
/** The sun's upper edge on the horizon, bent light included. */
const RISE_ANGLE = 90.833;
/** Civil twilight: enough light to be outside without a lamp. */
const TWILIGHT_ANGLE = 96;
/** Low, warm light: the sun up to 6 degrees above the horizon. */
const GOLDEN_ANGLE = 84;

export interface SunDay {
  /** Moments in ms since 1970. A missing pair: the sun does not cross that line on this day. */
  dawn?: number;
  sunrise?: number;
  noon: number;
  sunset?: number;
  dusk?: number;
  /** Evening light starts. */
  goldenFrom?: number;
  /** 0 to 24 hours of sun, in minutes. */
  dayMinutes: number;
  /** The sun stays up, or stays down, all day. */
  all?: 'day' | 'night';
}

/** The sun's declination in degrees and the equation of time in minutes at a moment. */
const sunAt = (ms: number): { declination: number; equation: number } => {
  const t = (ms / DAY_MS + 2440587.5 - 2451545) / 36525;
  const meanLong = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const anomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const orbit = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const centre =
    Math.sin(anomaly * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * anomaly * RAD) * (0.019993 - 0.000101 * t) + Math.sin(3 * anomaly * RAD) * 0.000289;
  const seen = meanLong + centre - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * t) * RAD);
  const tilt = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos((125.04 - 1934.136 * t) * RAD);
  const y = Math.tan((tilt / 2) * RAD) ** 2;
  return {
    declination: Math.asin(Math.sin(tilt * RAD) * Math.sin(seen * RAD)) / RAD,
    equation:
      (4 *
        (y * Math.sin(2 * meanLong * RAD) - 2 * orbit * Math.sin(anomaly * RAD) + 4 * orbit * y * Math.sin(anomaly * RAD) * Math.cos(2 * meanLong * RAD) -
          0.5 * y * y * Math.sin(4 * meanLong * RAD) - 1.25 * orbit * orbit * Math.sin(2 * anomaly * RAD))) /
      RAD
  };
};

/** Half of the time the sun spends above an angle, in minutes. NaN when it never crosses it. */
const halfArc = (lat: number, declination: number, angle: number): number =>
  4 * (Math.acos(Math.cos(angle * RAD) / (Math.cos(lat * RAD) * Math.cos(declination * RAD)) - Math.tan(lat * RAD) * Math.tan(declination * RAD)) / RAD);

/** Noon by the sun on that day of the calendar. Some islands keep the date of the other side of the date line (Samoa, Tonga). */
const middayOf = (lng: number, day: string, tz: string | undefined): number => {
  const utcNoon = Date.parse(`${day}T12:00:00Z`);
  const bySun = utcNoon - lng * 4 * 60_000;
  const there = localStamp(utcNoon, tz);
  if (!there) return bySun;
  const byClock = utcNoon - (Date.parse(`${there}:00Z`) - utcNoon);
  return bySun + Math.round((byClock - bySun) / DAY_MS) * DAY_MS;
};

/** The sun over one calendar day (YYYY-MM-DD, by the clock of that place) at a position. `tz` is the place's time zone. Pure. */
export const sunDay = (lat: number, lng: number, day: string, tz?: string): SunDay => {
  // Close enough to read the sun's own position at.
  const midday = middayOf(lng, day, tz);
  const noon = midday - sunAt(midday).equation * 60_000;
  const { declination } = sunAt(noon);
  const cross = (angle: number, side: -1 | 1): number | undefined => {
    const first = halfArc(lat, declination, angle);
    if (Number.isNaN(first)) return undefined;
    // Once more with the sun where it is at that moment.
    const again = sunAt(noon + side * first * 60_000);
    const half = halfArc(lat, again.declination, angle);
    return Number.isNaN(half) ? undefined : midday - again.equation * 60_000 + side * half * 60_000;
  };
  const sunrise = cross(RISE_ANGLE, -1);
  const sunset = cross(RISE_ANGLE, 1);
  const up = sunrise === undefined || sunset === undefined;
  const height = 90 - Math.abs(lat - declination);
  const pairs = { dawn: cross(TWILIGHT_ANGLE, -1), dusk: cross(TWILIGHT_ANGLE, 1), goldenFrom: up ? undefined : cross(GOLDEN_ANGLE, 1) };
  return {
    noon,
    ...(up ? { all: height > 0 ? ('day' as const) : ('night' as const), dayMinutes: height > 0 ? 1440 : 0 } : { sunrise, sunset, dayMinutes: Math.round((sunset - sunrise) / 60_000) }),
    ...(pairs.dawn !== undefined ? { dawn: pairs.dawn } : {}),
    ...(pairs.dusk !== undefined ? { dusk: pairs.dusk } : {}),
    ...(pairs.goldenFrom !== undefined ? { goldenFrom: pairs.goldenFrom } : {})
  };
};

/** "2026-06-21T05:14": the clock at a place, without its offset. Undefined for an unknown zone. */
export const localStamp = (ms: number, tz: string | undefined): string | undefined => {
  if (!tz) return undefined;
  try {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(ms).map((x) => [x.type, x.value])
    );
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  } catch {
    return undefined;
  }
};
