// Place names to map markers, through the shared look-up (geocode.ts).

import type { MapMarker } from '../../../../apiTypes.js';
import { locate, __resetGeocode as reset } from './geocode.js';

/** Test hook. */
export const __resetGeocode = reset;

/** More places than this would keep a person waiting: the map service takes one a second. */
export const MAX_MAP_PLACES = 8;
/** All together, waiting for their turn included: under the turn's own limit for a tool. */
const LOOKUP_MS = 10_500;

export interface PlacedMarkers {
  /** In the order asked. */
  markers: MapMarker[];
  /** The map service answered: there is no such place. */
  missing: string[];
  /** Nobody could be asked about these, so nothing is known. */
  unasked: string[];
  /** Past the first eight. */
  tooMany: string[];
  /** Why `unasked`, in a few safe words. */
  reason?: string;
}

/** Where each place is. Never throws, except for the caller's own stop. */
export const placeMarkers = async (places: string[], signal?: AbortSignal): Promise<PlacedMarkers> => {
  const asked = places.slice(0, MAX_MAP_PLACES);
  const out: PlacedMarkers = { markers: [], missing: [], unasked: [], tooMany: places.slice(MAX_MAP_PLACES) };
  const answers = await Promise.all(asked.map((place) => locate(place, signal, LOOKUP_MS)));
  answers.forEach((at, i) => {
    const place = asked[i];
    if (at.status === 'found') {
      const { lat, lng, full, label } = at.spot;
      out.markers.push({ lat, lng, label: place, description: full ?? (label === place ? undefined : label) });
    } else if (at.status === 'none') out.missing.push(place);
    else {
      out.unasked.push(place);
      out.reason ??= at.reason;
    }
  });
  return out;
};
