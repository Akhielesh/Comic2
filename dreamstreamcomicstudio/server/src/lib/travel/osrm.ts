// Road times from OSRM, the open routing engine on OpenStreetMap data: driving, cycling and walking.
//
// The default server is run by volunteers (FOSSGIS) and asks for at most one request a second, so everything here
// goes through one queue, and many pairs are asked in one table request. OSRM_BASE_URL points it at a server of our
// own, which has no such limit. Times are without traffic. Credit: OpenStreetMap contributors (ODbL).

import { fetchJson, HttpStatusError } from '../../ai/tools/http.js';
import { kmBetween } from '../airports.js';
import { TtlCache } from '../cache.js';
import { TRAVEL_MAX_BYTES } from './post.js';

export type RoadMode = 'drive' | 'walk' | 'bike';
export interface RoadPoint {
  lat: number;
  lng: number;
}

export const OSRM_CREDIT = 'OpenStreetMap contributors, ODbL';
const PUBLIC_BASE = 'https://routing.openstreetmap.de';
const osrmBase = (): string => process.env.OSRM_BASE_URL?.replace(/\/$/, '') || PUBLIC_BASE;

/** The server picks the profile from this first part of the path; the word after /v1/ is always "driving". */
const PROFILE: Record<RoadMode, string> = { drive: 'routed-car', bike: 'routed-bike', walk: 'routed-foot' };
const at = (p: RoadPoint): string => `${p.lng},${p.lat}`;
export const osrmUrl = (service: 'route' | 'table', mode: RoadMode, points: RoadPoint[], query: string): string =>
  `${osrmBase()}/${PROFILE[mode]}/${service}/v1/driving/${points.map(at).join(';')}?${query}`;

// ---------------------------------------------------------------- queue ------

const GAP_MS = 1_000;
/** Waiting longer than this helps nobody: the caller goes on without a road time. */
const MAX_WAIT_MS = 8_000;
let nextFree = 0;

const turn = async (signal?: AbortSignal): Promise<void> => {
  if (osrmBase() !== PUBLIC_BASE) return;
  const now = Date.now();
  const mine = Math.max(now, nextFree);
  if (mine - now > MAX_WAIT_MS) throw new Error('The routing service is busy');
  nextFree = mine + GAP_MS;
  if (mine === now) return;
  await new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error('Stopped'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, mine - now);
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });
};

/** One request to the routing server, in its turn. Metered as `osrm`. */
export const osrmJson = async <T = unknown>(url: string, opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<T> => {
  await turn(opts.signal);
  return fetchJson<T>(url, { signal: opts.signal, timeoutMs: opts.timeoutMs ?? 9_000, maxBytes: TRAVEL_MAX_BYTES });
};

// ---------------------------------------------------------------- pairs ------

export interface RoadTime {
  minutes: number;
  km: number;
  /** How far the nearest road is from each end. A large figure means the road does not go there. */
  offKm: number;
}

/** Further than this from the place, a route ends somewhere else (no road reaches Machu Picchu). */
export const MAX_OFF_KM = 5;

interface Waypoint {
  location?: [number, number];
}
interface RouteAnswer {
  code?: string;
  routes?: { distance?: number; duration?: number }[];
  waypoints?: Waypoint[];
}
interface TableAnswer {
  code?: string;
  durations?: (number | null)[][];
  distances?: (number | null)[][];
  sources?: Waypoint[];
  destinations?: Waypoint[];
}

const offBy = (asked: RoadPoint, got: Waypoint | undefined): number =>
  got?.location && got.location.length === 2 ? kmBetween(asked, { lat: Number(got.location[1]), lng: Number(got.location[0]) }) : Infinity;

const roadTime = (seconds: unknown, metres: unknown, offKm: number): RoadTime | null => {
  if (typeof seconds !== 'number' || typeof metres !== 'number' || !(seconds >= 0) || !(metres >= 0)) return null;
  // Not a number here means the server did not say where it started: do not trust the time.
  if (!(offKm <= MAX_OFF_KM)) return null;
  return { minutes: Math.max(1, Math.round(seconds / 60)), km: Math.round(metres / 100) / 10, offKm: Math.round(offKm * 10) / 10 };
};

export const parseRoute = (json: RouteAnswer, from: RoadPoint, to: RoadPoint): RoadTime | null => {
  const best = json?.code === 'Ok' ? json.routes?.[0] : undefined;
  if (!best) return null;
  return roadTime(best.duration, best.distance, Math.max(offBy(from, json.waypoints?.[0]), offBy(to, json.waypoints?.[json.waypoints.length - 1])));
};

export const parseTable = (json: TableAnswer, points: RoadPoint[], from: number, to: number): RoadTime | null =>
  json?.code === 'Ok'
    ? roadTime(json.durations?.[from]?.[to], json.distances?.[from]?.[to], Math.max(offBy(points[from], json.sources?.[from]), offBy(points[to], json.destinations?.[to])))
    : null;

/** Roads change slowly, and the licence allows keeping this. */
const cache = new TtlCache<RoadTime | null>(24 * 3_600_000, 2_000);
const pairKey = (mode: RoadMode, from: RoadPoint, to: RoadPoint): string => [mode, ...[from, to].map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`)].join('|');

const oneRoute = async (mode: RoadMode, from: RoadPoint, to: RoadPoint, signal?: AbortSignal): Promise<RoadTime | null> =>
  parseRoute(await osrmJson<RouteAnswer>(osrmUrl('route', mode, [from, to], 'overview=false&steps=false&alternatives=false'), { signal, timeoutMs: 6_000 }), from, to);

/**
 * Time and distance for several pairs, in the same order. Null: no road, or not known. Two pairs are asked one by
 * one; more go in one table request, and if the server refuses that, the first three are still asked one by one.
 */
export const roadTimes = async (mode: RoadMode, pairs: [RoadPoint, RoadPoint][], signal?: AbortSignal): Promise<(RoadTime | null)[]> => {
  const out = pairs.map(([a, b]) => cache.get(pairKey(mode, a, b)));
  const open = pairs.map((pair, i) => ({ pair, i })).filter(({ i }) => out[i] === undefined);
  const keep = (i: number, found: RoadTime | null) => {
    out[i] = found;
    cache.set(pairKey(mode, ...pairs[i]), found);
  };
  const singly = (some: typeof open) =>
    Promise.all(
      some.map(async ({ pair: [a, b], i }) => {
        try {
          keep(i, await oneRoute(mode, a, b, signal));
        } catch (err) {
          // "NoRoute" and "NoSegment" come as a 400: that is an answer. Anything else could not be asked, so the pair
          // stays unknown and is not remembered.
          if (err instanceof HttpStatusError && /No(?:Route|Segment)/.test(err.detail)) keep(i, null);
        }
      })
    );
  if (open.length > 2) {
    const points: RoadPoint[] = [];
    const spot = (p: RoadPoint): number => {
      const known = points.findIndex((q) => q.lat === p.lat && q.lng === p.lng);
      return known >= 0 ? known : points.push(p) - 1;
    };
    const where = open.map(({ pair, i }) => ({ i, from: spot(pair[0]), to: spot(pair[1]) }));
    try {
      const table = await osrmJson<TableAnswer>(osrmUrl('table', mode, points, 'annotations=duration,distance'), { signal, timeoutMs: 6_000 });
      if (table?.code !== 'Ok' || !table.distances) throw new Error('No table');
      for (const { i, from, to } of where) keep(i, parseTable(table, points, from, to));
    } catch {
      if (!signal?.aborted) await singly(open.slice(0, 3));
    }
  } else if (open.length) await singly(open);
  return out.map((t) => t ?? null);
};

// ---------------------------------------------------------------- lines ------

/** A road as [lat, lng] pairs, thinned out for a small map. */
export type RoadLine = [number, number][];

interface LineAnswer extends RouteAnswer {
  routes?: { distance?: number; duration?: number; geometry?: { coordinates?: unknown } }[];
}

/** The most points one line keeps: enough for every bend a map of a town shows. */
export const MAX_LINE_POINTS = 40;
/** The server is asked for at most this many places in one line. */
export const MAX_LINE_STOPS = 40;

/** Away from the straight line between two points, in degrees of latitude. Small enough an area to be flat. */
const awayFrom = ([lat, lng]: [number, number], [aLat, aLng]: [number, number], [bLat, bLng]: [number, number]): number => {
  const k = Math.cos((lat * Math.PI) / 180);
  const [x, y, dx, dy] = [(lng - aLng) * k, lat - aLat, (bLng - aLng) * k, bLat - aLat];
  const t = Math.max(0, Math.min(1, dx || dy ? (x * dx + y * dy) / (dx * dx + dy * dy) : 0));
  return Math.hypot(x - t * dx, y - t * dy);
};

/** The points that matter most, `max` at the most, always with both ends. */
export const thinLine = (line: RoadLine, max = MAX_LINE_POINTS): RoadLine => {
  if (line.length <= max) return line;
  const keep = new Set([0, line.length - 1]);
  // The point furthest from the line so far is the next one worth keeping.
  const widest = (from: number, to: number): { at: number; off: number; from: number; to: number } => {
    let [at, off] = [-1, -1];
    for (let i = from + 1; i < to; i += 1) {
      const d = awayFrom(line[i], line[from], line[to]);
      if (d > off) [at, off] = [i, d];
    }
    return { at, off, from, to };
  };
  const open = [widest(0, line.length - 1)];
  while (keep.size < max && open.length) {
    const i = open.reduce((best, x, n) => (x.off > open[best].off ? n : best), 0);
    const [part] = open.splice(i, 1);
    if (part.at < 0) continue;
    keep.add(part.at);
    open.push(widest(part.from, part.at), widest(part.at, part.to));
  }
  return line.filter((_, i) => keep.has(i));
};

/** The nearest point of the line to a place counts as the place itself up to here. */
const ON_LINE_KM = 0.05;

/**
 * One road line through several places, cut at each of them. The server gives one line for the whole way and says where
 * on the road each place landed: those points are in the line, in the same order. A part that cannot be told is null.
 */
export const cutLine = (json: LineAnswer, points: RoadPoint[]): (RoadLine | null)[] => {
  const parts = points.slice(1).map((): RoadLine | null => null);
  const raw = json?.code === 'Ok' ? json.routes?.[0]?.geometry?.coordinates : undefined;
  if (!Array.isArray(raw)) return parts;
  const line = raw.flatMap((c): RoadLine =>
    Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180 ? [[Math.round(c[1] * 1e5) / 1e5, Math.round(c[0] * 1e5) / 1e5]] : []
  );
  let from = 0;
  const cuts = points.map((_, i): number => {
    const spot = json.waypoints?.[i]?.location;
    if (!spot || from < 0) return -1;
    let best = -1;
    let off = Infinity;
    for (let n = i === points.length - 1 ? line.length - 1 : from; n < line.length; n += 1) {
      const d = kmBetween({ lat: line[n][0], lng: line[n][1] }, { lat: Number(spot[1]), lng: Number(spot[0]) });
      if (d < off - 1e-4) [best, off] = [n, d];
      // The way may come past here again later: the first time it is reached is this stop.
      if (off <= 0.002) break;
    }
    if (off > ON_LINE_KM) return -1;
    from = best;
    return best;
  });
  return parts.map((_, i) => (cuts[i] >= 0 && cuts[i + 1] > cuts[i] ? thinLine(line.slice(cuts[i], cuts[i + 1] + 1)) : null));
};

const lines = new TtlCache<RoadLine | null>(24 * 3_600_000, 600);

/** The road between each two places that follow each other, as one request. Null: not known, and nothing is drawn. */
export const roadLines = async (mode: RoadMode, points: RoadPoint[], signal?: AbortSignal): Promise<(RoadLine | null)[]> => {
  const way = points.slice(0, MAX_LINE_STOPS);
  const none = points.slice(1).map((): RoadLine | null => null);
  if (way.length < 2) return none;
  const keys = way.slice(1).map((p, i) => pairKey(mode, way[i], p));
  const known = keys.map((k) => lines.get(k));
  if (known.every((l) => l !== undefined)) return none.map((_, i) => known[i] ?? null);
  try {
    const json = await osrmJson<LineAnswer>(osrmUrl('route', mode, way, 'overview=simplified&geometries=geojson&steps=false&alternatives=false&continue_straight=false'), { signal, timeoutMs: 6_000 });
    const parts = cutLine(json, way);
    parts.forEach((l, i) => lines.set(keys[i], l));
    return none.map((_, i) => parts[i] ?? null);
  } catch {
    // A line is an extra: without it the map draws a dashed one and says so.
    return none.map((_, i) => known[i] ?? null);
  }
};

/** Test hook. */
export const __resetOsrm = (): void => {
  cache.clear();
  lines.clear();
  nextFree = 0;
};
