// OpenStreetMap's place search (Nominatim): one door for the whole server, so a trip, a weather card and a map that
// name the same town ask once. The pace, one request a second for everybody (its usage policy), is kept by
// lib/hostPace.ts where every request passes; the answers are kept here for a day.
// Place data: OpenStreetMap contributors (ODbL).

import { fetchJson } from '../../ai/tools/http.js';
import { TtlCache } from '../cache.js';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const DAY_MS = 86_400_000;
/** "No such place" is asked again sooner: somebody may have added it, or the service had a bad hour. */
const NONE_MS = 3_600_000;

/** One row of its answer (format=jsonv2, addressdetails=1, extratags=1), with the parts nobody here reads left out. */
export interface OsmPlace {
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  addresstype?: string;
  place_rank?: number;
  importance?: number;
  name?: string;
  display_name?: string;
  address?: Record<string, string>;
  extratags?: { ele?: string; wikidata?: string; opening_hours?: string; website?: string } | null;
  boundingbox?: string[];
}

const slim = (row: OsmPlace): OsmPlace => {
  const { lat, lon, category, type, addresstype, place_rank, importance, name, display_name, address, boundingbox } = row ?? {};
  const { ele, wikidata, opening_hours, website } = row?.extratags ?? {};
  return { lat, lon, category, type, addresstype, place_rank, importance, name, display_name, address, boundingbox, extratags: { ele, wikidata, opening_hours, website } };
};

const answers = new TtlCache<OsmPlace[]>(DAY_MS, 1_000);
const keyOf = (text: string, country: string): string => `${country}|${text.normalize('NFC').toLowerCase().replace(/\s*,\s*/g, ',').replace(/\s+/g, ' ').trim()}`;

/**
 * What the map knows under these words, best first (up to ten). An empty list means there is no such place; when
 * nobody could be asked it throws. `country`: only places filed under that code. `timeoutMs` covers the wait in the
 * queue too, so a full queue fails at once and the caller can turn to another source.
 */
export const searchOsm = async (text: string, opts: { country?: string | null; timeoutMs: number }): Promise<OsmPlace[]> => {
  const country = opts.country?.toLowerCase() ?? '';
  const key = keyOf(text, country);
  const found = await answers.getOrSet(key, async () => {
    const params = new URLSearchParams({ q: text, format: 'jsonv2', addressdetails: '1', extratags: '1', 'accept-language': 'en', limit: '10' });
    if (country) params.set('countrycodes', country);
    const rows = await fetchJson<unknown>(`${NOMINATIM}?${params}`, { timeoutMs: opts.timeoutMs, maxBytes: 2_000_000 });
    if (!Array.isArray(rows)) throw new Error('The map service answered in another shape');
    return (rows as OsmPlace[]).map(slim);
  });
  if (!found.length) answers.set(key, found, NONE_MS);
  return found;
};

/** Test hook. */
export const __resetOsmSearch = (): void => answers.clear();
