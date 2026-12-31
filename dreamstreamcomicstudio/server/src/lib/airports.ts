// Airports with scheduled flights: by code, and the ones people would use for a place. No network: the list is
// part of the server (scripts/airports.mjs, from OurAirports, public domain).

import { AIRPORT_ROWS } from '../data/airports.js';

export interface Airport {
  iata: string;
  name: string;
  city: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  lat: number;
  lng: number;
  size: 'large' | 'medium' | 'small';
}

const SIZES = { L: 'large', M: 'medium', S: 'small' } as const;

let list: Airport[] | null = null;
let byCode: Map<string, Airport> | null = null;

/** Read on first use, so a server that never plans a trip does not hold the list twice. */
const airports = (): Airport[] => {
  list ??= AIRPORT_ROWS.split('\n').map((row) => {
    const [iata, name, city, country, lat, lng, size] = row.split('|');
    return { iata, name, city, country, lat: Number(lat), lng: Number(lng), size: SIZES[size as keyof typeof SIZES] ?? 'small' };
  });
  return list;
};

export const airportByCode = (code: string): Airport | null => {
  byCode ??= new Map(airports().map((a) => [a.iata, a]));
  return byCode.get(code.trim().toUpperCase()) ?? null;
};

/** Straight line over the ground, in kilometres. */
export const kmBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** People go further for an airport with more flights: a smaller one counts as this many kilometres further away. */
const EXTRA_KM = { large: 0, medium: 60, small: 150 } as const;
/**
 * The second airport of a city whose main one is a little further out: close by, but mostly for short or domestic
 * flights, so a trip abroad would find no fare from it. Only the order depends on this; each is still offered.
 */
const SECOND = new Set('MDW LGA DCA DAL HOU BUR OAK SFB ORY LIN CIA SAW AEP CGH SDU GMP ITM UKB TSA SHA DMK HLP SZB THR'.split(' '));
const SECOND_KM = 60;
/** The same for an airport across a border. */
const BORDER_KM = 100;
const NEAR_KM = 300;
/** Islands and empty country: look this far when there is nothing near. */
const FAR_KM = 800;

/** The airports for a place, best first. `km` is the straight line, not the road. */
export const nearestAirports = (lat: number, lng: number, opts: { country?: string; max?: number } = {}): (Airport & { km: number })[] => {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  const country = opts.country?.toUpperCase();
  const within = (limit: number) =>
    airports()
      // One degree of latitude is 111 km: skips most of the world before the trigonometry.
      .filter((a) => Math.abs(a.lat - lat) * 111 <= limit)
      .map((a) => ({ ...a, km: kmBetween({ lat, lng }, a) }))
      .filter((a) => a.km <= limit);
  let near = within(NEAR_KM);
  if (!near.length) near = within(FAR_KM);
  const cost = (a: Airport & { km: number }) => a.km + EXTRA_KM[a.size] + (SECOND.has(a.iata) ? SECOND_KM : 0) + (country && a.country !== country ? BORDER_KM : 0);
  return near
    .sort((a, b) => cost(a) - cost(b))
    .slice(0, Math.max(1, opts.max ?? 3))
    .map((a) => ({ ...a, km: Math.round(a.km) }));
};
