// What a saved copy of a list of places holds. Foursquare and Google show their places in an app and let nobody keep
// them, so the copy has each place's name, its page there (the address holds its id) and our own words about the diet.
// Where it is, its rating, hours, photo, phone and website are looked up again when somebody presses for it. A list
// from OpenStreetMap may be kept as it is. Pure: the store, the board and the card all agree here.

import type { PlaceResult, PlacesResultsArtifact } from '../../apiTypes.js';

const LENDER = /^(?:foursquare|google(?: maps| places)?)$/i;
export const isLentPlace = (p: Partial<PlaceResult> | null | undefined): boolean => typeof p?.source === 'string' && LENDER.test(p.source.trim());

/** What a list says it is near when the search was made around the person: no place anybody could look up again. */
export const HERE = 'your location';

/** The one reason we give that repeats the service: the kind of place it files it under. */
const THEIR_KIND = /^(?:Foursquare|Google) lists it as .*?\.(?:\s+|$)/;

const keptPlace = (p: PlaceResult): PlaceResult => {
  const why = p.matchWhy?.replace(THEIR_KIND, '');
  const bare: PlaceResult = {
    name: p.name,
    source: p.source,
    ...(p.sourceUrl ? { sourceUrl: p.sourceUrl } : {}),
    ...(p.diet ? { diet: p.diet } : {}),
    ...(why ? { matchWhy: why } : {})
  };
  const same = why === p.matchWhy && Object.entries(p).every(([k, v]) => v === undefined || k in bare);
  return same ? p : bare;
};

/** The list as it may be saved. The same object when nothing in it was lent, or when it is no list of places. */
export const keptPlaces = <T>(data: T): T => {
  const d = data as Partial<PlacesResultsArtifact> | null;
  if (!d || typeof d !== 'object' || !Array.isArray(d.results)) return data;
  const results = d.results.map((p) => (isLentPlace(p) ? keptPlace(p) : p));
  if (results.every((p, i) => p === d.results![i])) return data;
  // The middle of the map can be the first of their places.
  const { anchor: _theirs, ...rest } = d;
  return { ...rest, results, lent: 'away' } as T;
};

/** A saved list: what is missing has to be asked for again. */
export const placesAway = (card: { type: string; data: unknown } | undefined): boolean =>
  card?.type === 'places_results' && (card.data as Partial<PlacesResultsArtifact> | null)?.lent === 'away';

/** The steps whose results are those places, as text. */
const PLACE_STEPS = new Set(['find_places', 'maps_lookup']);
export const isPlaceStep = (s: { tool?: unknown } | null | undefined): boolean => typeof s?.tool === 'string' && PLACE_STEPS.has(s.tool);

/** "Found 8 restaurants near Lisbon", without the first places that follow it. */
export const keptStep = <S extends { tool: string; summary?: string }>(step: S): S => {
  const end = isPlaceStep(step) && typeof step.summary === 'string' ? step.summary.indexOf('\n') : -1;
  return end < 0 ? step : { ...step, summary: step.summary!.slice(0, end).replace(/:\s*$/, '').trim() };
};
