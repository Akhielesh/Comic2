// Google Routes: public transport between two points, with operator, line, time and (when Google knows every part)
// the fare, and the drive without traffic. Needs GOOGLE_MAPS_API_KEY; without it nothing is asked.
//
// Google's terms shape this file. Answers live only in a short memory cache. They are credited to Google Maps. They
// may not be drawn on another company's map, so no coordinates leave this file. Transit is not offered inside Japan,
// and only from today to about 100 days ahead: later dates are read for the same weekday inside that window, and
// `exact: false` says so.

import { envKey } from '../../ai/tools/http.js';
import { addDays, daysBetween } from '../../../../shared/trip/when.js';
import type { TripMode } from '../../../../shared/trip/types.js';
import { kmBetween } from '../airports.js';
import { TtlCache } from '../cache.js';
import { withProviderMeter } from '../providerUsage.js';
import { MAX_OFF_KM, type RoadPoint, type RoadTime } from './osrm.js';
import { jsonCapped, TRAVEL_USER_AGENT } from './post.js';

const URL_ROUTES = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const TIMEOUT_MS = 6_000;
export const GOOGLE_CREDIT = 'Google Maps';

export const hasGoogleRoutes = (): boolean => !!envKey('GOOGLE_MAPS_API_KEY');
/** The service has no public transport inside Japan, so asking there only looks like "no trains". */
export const transitCovered = (fromCountry?: string, toCountry?: string): boolean => !(fromCountry?.toUpperCase() === 'JP' && toCountry?.toUpperCase() === 'JP');

// ----------------------------------------------------------------- when ------

/** Google holds timetables for 100 days; two are kept back for time zones. */
const WINDOW_DAYS = 98;

/** The day to read a timetable for: the day itself, or the nearest same weekday inside the window. */
export const scheduleDay = (day: string, today: string): { day: string; exact: boolean } => {
  const ahead = daysBetween(today, day);
  if (ahead >= 0 && ahead <= WINDOW_DAYS) return { day, exact: true };
  const weeks = ahead > 0 ? -Math.ceil((ahead - WINDOW_DAYS) / 7) : Math.ceil(-ahead / 7);
  return { day: addDays(day, weeks * 7), exact: false };
};

/** The moment a clock shows `hour` (and `minute`) on `day` in a time zone. Without a zone, the sun's time at that longitude. */
export const localMoment = (day: string, hour: number, tz: string | undefined, lng: number, minute = 0): Date => {
  const asUtc = Date.parse(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`);
  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(asUtc));
      const n = (type: string) => Number(parts.find((p) => p.type === type)?.value);
      const shown = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'));
      return new Date(asUtc - (shown - asUtc));
    } catch {
      // An unknown zone name: fall through.
    }
  }
  return new Date(asUtc - Math.round(lng / 15) * 3_600_000);
};

/** "2027-05-15T23:40" on the clocks of a place, for a moment the service gives in UTC. Undefined without a zone. */
export const localClock = (moment: string | undefined, tz: string | undefined): string | undefined => {
  if (!moment || !tz || Number.isNaN(Date.parse(moment))) return undefined;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(moment));
    const n = (type: string) => parts.find((p) => p.type === type)?.value;
    return `${n('year')}-${n('month')}-${n('day')}T${n('hour')}:${n('minute')}`;
  } catch {
    return undefined;
  }
};

// --------------------------------------------------------------- shapes ------

export interface TransitRide {
  mode: TripMode;
  minutes: number;
  /** "Metro Silver Line". */
  line?: string;
  agency?: string;
  agencyUrl?: string;
  from?: string;
  to?: string;
  everyMinutes?: number;
}
export interface TransitRoute {
  /** From setting out to arriving, walks and waits included. */
  minutes: number;
  km?: number;
  /** The moment the first ride leaves, in UTC. */
  leaves?: string;
  rides: TransitRide[];
  fare?: { amount: number; currency: string };
}

/** google.maps.routing.v2.TransitVehicle.TransitVehicleType. Cable cars and lifts have no word of their own here. */
const VEHICLE: Record<string, TripMode> = {
  BUS: 'bus', INTERCITY_BUS: 'bus', TROLLEYBUS: 'bus', SHARE_TAXI: 'shuttle', FERRY: 'ferry',
  SUBWAY: 'metro', METRO_RAIL: 'metro', MONORAIL: 'metro', TRAM: 'metro',
  COMMUTER_TRAIN: 'train', HEAVY_RAIL: 'train', HIGH_SPEED_TRAIN: 'train', LONG_DISTANCE_TRAIN: 'train', RAIL: 'train'
};

const seconds = (v: unknown): number | null => {
  const m = typeof v === 'string' ? /^(\d+(?:\.\d+)?)s$/.exec(v) : null;
  return m ? Number(m[1]) : null;
};
const words = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, 80) : undefined);
const https = (v: unknown): string | undefined => {
  try {
    const u = new URL(String(v));
    return u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
};

/** google.type.Money: whole units as text, the rest in billionths. */
export const moneyOf = (m: { currencyCode?: string; units?: string | number; nanos?: number } | undefined): TransitRoute['fare'] => {
  if (!m || !/^[A-Z]{3}$/.test(m.currencyCode ?? '')) return undefined;
  const amount = Math.round((Number(m.units ?? 0) + Number(m.nanos ?? 0) / 1e9) * 100) / 100;
  return Number.isFinite(amount) && amount > 0 ? { amount, currency: m.currencyCode! } : undefined;
};

export const parseTransit = (json: any): TransitRoute[] => {
  const out: TransitRoute[] = [];
  for (const r of Array.isArray(json?.routes) ? json.routes : []) {
    const total = seconds(r?.duration);
    const steps: any[] = (Array.isArray(r?.legs) ? r.legs : []).flatMap((l: any) => (Array.isArray(l?.steps) ? l.steps : []));
    const taken = steps.filter((s) => s?.travelMode === 'TRANSIT' && s.transitDetails);
    // No ride at all is a walk, and a ride of an unknown kind cannot be named honestly.
    if (!total || !taken.length || taken.some((s) => !VEHICLE[s.transitDetails.transitLine?.vehicle?.type])) continue;
    const rides = taken.map((s): TransitRide => {
      const d = s.transitDetails;
      const line = d.transitLine ?? {};
      const agency = line.agencies?.[0];
      const every = seconds(d.headway);
      const name = words(line.nameShort) ?? words(line.name);
      return {
        mode: VEHICLE[line.vehicle.type],
        minutes: Math.max(1, Math.round((seconds(s.staticDuration) ?? 0) / 60)),
        ...(name ? { line: name } : {}),
        ...(words(agency?.name) ? { agency: words(agency.name) } : {}),
        ...(https(agency?.uri) ? { agencyUrl: https(agency.uri) } : {}),
        ...(words(d.stopDetails?.departureStop?.name) ? { from: words(d.stopDetails.departureStop.name) } : {}),
        ...(words(d.stopDetails?.arrivalStop?.name) ? { to: words(d.stopDetails.arrivalStop.name) } : {}),
        ...(every ? { everyMinutes: Math.round(every / 60) } : {})
      };
    });
    const fare = moneyOf(r.travelAdvisory?.transitFare);
    const leaves = taken[0].transitDetails.stopDetails?.departureTime;
    out.push({
      minutes: Math.max(1, Math.round(total / 60)),
      ...(typeof r.distanceMeters === 'number' ? { km: Math.round(r.distanceMeters / 100) / 10 } : {}),
      ...(typeof leaves === 'string' && !Number.isNaN(Date.parse(leaves)) ? { leaves } : {}),
      rides,
      ...(fare ? { fare } : {})
    });
  }
  return out;
};

const offBy = (asked: RoadPoint, got: any): number =>
  typeof got?.latLng?.latitude === 'number' && typeof got.latLng.longitude === 'number' ? kmBetween(asked, { lat: got.latLng.latitude, lng: got.latLng.longitude }) : Infinity;

/** The drive, unless its road ends far from the place that was asked for. */
export const parseDrive = (json: any, from: RoadPoint, to: RoadPoint): RoadTime | null => {
  const r = json?.routes?.[0];
  const total = seconds(r?.duration);
  if (!total || typeof r.distanceMeters !== 'number') return null;
  const legs = Array.isArray(r.legs) ? r.legs : [];
  const offKm = Math.max(offBy(from, legs[0]?.startLocation), offBy(to, legs[legs.length - 1]?.endLocation));
  if (!(offKm <= MAX_OFF_KM)) return null;
  return { minutes: Math.max(1, Math.round(total / 60)), km: Math.round(r.distanceMeters / 100) / 10, offKm: Math.round(offKm * 10) / 10 };
};

// ------------------------------------------------------------------ ask ------

/** Google allows no store of these answers; this only spares asking twice while one trip is being made or remade. */
const cache = new TtlCache<{ transit?: TransitRoute[]; drive?: RoadTime | null }>(10 * 60_000, 300);
const wayPoint = (p: RoadPoint) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });

const ask = async (key: string, body: Record<string, unknown>, mask: string): Promise<unknown> =>
  withProviderMeter(URL_ROUTES, async () => {
    const res = await fetch(URL_ROUTES, {
      method: 'POST',
      redirect: 'error',
      headers: { 'User-Agent': TRAVEL_USER_AGENT, 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': mask },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`routes.googleapis.com returned ${res.status}`);
    }
    return jsonCapped(res, 'routes.googleapis.com');
  });

/** Two points within a street of each other share an answer: a digit changed far behind the comma asks nobody again. */
const spot = (p: RoadPoint): string => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;

const TRANSIT_MASK = [
  'routes.duration', 'routes.distanceMeters', 'routes.travelAdvisory.transitFare', 'routes.legs.steps.travelMode',
  'routes.legs.steps.staticDuration', 'routes.legs.steps.transitDetails'
].join(',');

/** Public transport leaving at a moment. Null: could not be asked. An empty list: Google knows no way. */
export const googleTransit = async (from: RoadPoint, to: RoadPoint, leave: Date): Promise<TransitRoute[] | null> => {
  const key = envKey('GOOGLE_MAPS_API_KEY');
  if (!key) return null;
  const departureTime = leave.toISOString();
  try {
    const got = await cache.getOrSet(`transit|${spot(from)}|${spot(to)}|${departureTime}`, async () => ({
      transit: parseTransit(
        await ask(key, { origin: wayPoint(from), destination: wayPoint(to), travelMode: 'TRANSIT', departureTime, computeAlternativeRoutes: true, languageCode: 'en' }, TRANSIT_MASK)
      )
    }));
    return got.transit ?? null;
  } catch {
    return null;
  }
};

/** The drive without traffic. Null when it could not be asked or no road gets close to both ends. */
export const googleDrive = async (from: RoadPoint, to: RoadPoint): Promise<RoadTime | null> => {
  const key = envKey('GOOGLE_MAPS_API_KEY');
  if (!key) return null;
  try {
    const got = await cache.getOrSet(`drive|${spot(from)}|${spot(to)}`, async () => ({
      drive: parseDrive(
        await ask(
          key,
          { origin: wayPoint(from), destination: wayPoint(to), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE', languageCode: 'en' },
          'routes.duration,routes.distanceMeters,routes.legs.startLocation,routes.legs.endLocation'
        ),
        from,
        to
      )
    }));
    return got.drive ?? null;
  } catch {
    return null;
  }
};

/** Test hook. */
export const __resetGoogleRoutes = (): void => cache.clear();
