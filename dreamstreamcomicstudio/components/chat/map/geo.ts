// The arithmetic behind the chat's maps: distances, flight arcs and the screen position of a place. Pure, so the maps
// can be tested without a map, and so nothing here loads Leaflet.

export interface LatLng {
  lat: number;
  lng: number;
}

const RAD = Math.PI / 180;
const EARTH_KM = 6371;

/** A pair that can be put on a map. Data comes from tools and models, so it is checked before it is drawn. */
export const isPlace = (p: { lat?: unknown; lng?: unknown } | null | undefined): p is LatLng =>
  !!p && typeof p.lat === 'number' && typeof p.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 85.06 && Math.abs(p.lng) <= 180;

/** Kilometres between two places in a straight line over the ground. */
export const distanceKm = (a: LatLng, b: LatLng): number => {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
};

export const pathKm = (points: readonly LatLng[]): number => points.slice(1).reduce((sum, p, i) => sum + distanceKm(points[i], p), 0);

/** "650 m", "7.4 km", "6,420 km". */
export const formatKm = (km: number): string => {
  if (!Number.isFinite(km) || km < 0) return 'unknown';
  if (km < 0.995) return `${Math.max(10, Math.round(km * 100) * 10)} m`;
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: km < 9.95 ? 1 : 0 }).format(km)} km`;
};

/** The same longitude, written on the side of the world nearest to `to` (Tokyo is 220 degrees west of Chicago). */
export const nearLng = (lng: number, to: number): number => lng + 360 * Math.round((to - lng) / 360);

/**
 * The shortest way over the globe, which is what an aeroplane flies and what a flat map shows as a curve. The
 * longitudes run on past 180 where the way crosses the date line, so the line is never drawn back around the world.
 */
export const greatCircle = (a: LatLng, b: LatLng, steps = 64): LatLng[] => {
  const at = (p: LatLng): [number, number, number] => [Math.cos(p.lat * RAD) * Math.cos(p.lng * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lng * RAD), Math.sin(p.lat * RAD)];
  const [u, v] = [at(a), at(b)];
  const angle = Math.acos(Math.min(1, Math.max(-1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])));
  const end = { lat: b.lat, lng: nearLng(b.lng, a.lng) };
  // The same place, or its opposite on the globe, has no one shortest way.
  if (angle < 1e-6 || Math.PI - angle < 1e-6) return [{ lat: a.lat, lng: a.lng }, end];
  const out: LatLng[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const [p, q] = [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)];
    const [x, y, z] = [p * u[0] + q * v[0], p * u[1] + q * v[1], p * u[2] + q * v[2]];
    const lng = Math.atan2(y, x) / RAD;
    out.push({ lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lng: nearLng(lng, i ? out[i - 1].lng : a.lng) });
  }
  return out;
};

/** A line as it is travelled: each point on the side of the world nearest to the one before it, so none jumps across the map. */
export const inOnePiece = (points: readonly LatLng[]): readonly LatLng[] => {
  const out: LatLng[] = [];
  for (const p of points) {
    const lng = out.length ? nearLng(p.lng, out[out.length - 1].lng) : p.lng;
    out.push(lng === p.lng ? p : { ...p, lng });
  }
  return out.every((p, i) => p === points[i]) ? points : out;
};

/**
 * A line on the side of the world where its pins are drawn: each pin stands at its place nearest to `middle`. A line whose
 * two ends stand on different sides comes twice, once from each end, as on any map that goes around the world.
 */
export const besidePins = (points: readonly LatLng[], middle: number): (readonly LatLng[])[] => {
  const way = inOnePiece(points);
  if (!way.length) return [];
  const shifts = new Set([way[0], way[way.length - 1]].map((p) => 360 * Math.round((middle - p.lng) / 360)));
  return [...shifts].map((by) => (by ? way.map((p) => ({ lat: p.lat, lng: p.lng + by })) : way));
};

/** The first `t` (0 to 1) of a line, by length on the flat map: how a route is drawn in. */
export const sliceLine = (points: readonly LatLng[], t: number): LatLng[] => {
  if (t >= 1 || points.length < 2) return [...points];
  const leg = (i: number) => Math.hypot(points[i + 1].lat - points[i].lat, points[i + 1].lng - points[i].lng);
  let left = Math.max(0, t) * points.slice(1).reduce((sum, _, i) => sum + leg(i), 0);
  const out = [points[0]];
  for (let i = 0; i < points.length - 1; i += 1) {
    const long = leg(i);
    if (left >= long) {
      out.push(points[i + 1]);
      left -= long;
      continue;
    }
    const k = long ? left / long : 0;
    out.push({ lat: points[i].lat + (points[i + 1].lat - points[i].lat) * k, lng: points[i].lng + (points[i + 1].lng - points[i].lng) * k });
    break;
  }
  return out;
};

/** The middle of a line, by length: where its label goes. */
export const middleOf = (points: readonly LatLng[]): LatLng | null => (points.length ? sliceLine(points, 0.5).at(-1) ?? null : null);

export interface XY {
  x: number;
  y: number;
}

/** Where a place is on the whole flat map at a zoom, in pixels (the web maps' own projection). */
export const toPixels = (p: LatLng, zoom: number): XY => {
  const size = 256 * 2 ** zoom;
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin(p.lat * RAD)));
  return { x: (p.lng / 360 + 0.5) * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
};

export interface Bounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export const boundsOf = (points: readonly LatLng[]): Bounds | null =>
  points.length
    ? {
        south: Math.min(...points.map((p) => p.lat)),
        west: Math.min(...points.map((p) => p.lng)),
        north: Math.max(...points.map((p) => p.lat)),
        east: Math.max(...points.map((p) => p.lng))
      }
    : null;

/** Which way `b` is from `a`: degrees clockwise from north. */
export const bearing = (a: LatLng, b: LatLng): number => {
  const dLng = (nearLng(b.lng, a.lng) - a.lng) * RAD;
  const y = Math.sin(dLng) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(dLng);
  return (Math.atan2(y, x) / RAD + 360) % 360;
};

const WAYS = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west'] as const;
export const compassWord = (degrees: number): string => WAYS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
