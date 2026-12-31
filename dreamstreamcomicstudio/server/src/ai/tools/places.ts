// Local / places search — the "find restaurants near me" experience, keyless.
//
// Pipeline: resolve an anchor (the user's location, or a named place via Nominatim) → ask OpenStreetMap
// (lib/travel/overpass.ts) for nearby points of interest matching the requested category → compute distance from the
// anchor → enrich the top results with a photo pulled from each place's website (OpenGraph). Returns a
// PlacesResultsArtifact the client renders as a rich local card + map.
//
// Open data (OSM) gives name, distance, category, cuisine, hours, website, phone, diet tags and map pins, but no
// ratings or reviews. With a diet, places tagged for it come first and every row says what the tag was. Hotels come
// with guest ratings and what guests liked and disliked when a hotel service is connected (lib/travel/liteapi.ts).

import type { PlacePoint, PlaceResult, PlacesResultsArtifact } from '../../../../apiTypes.js';
import type { TripDiet } from '../../../../shared/trip/types.js';
import { dietFilters, matchRank, mustConfirm, osmDiet } from '../../lib/travel/diet.js';
import { hotelDetail, hotelsNear, LITEAPI_PAGE, liteapiReady, type LiteDetail } from '../../lib/travel/liteapi.js';
import { foodQuery, osmPlaces, osmUrl, parseOsm, type OsmPlace } from '../../lib/travel/overpass.js';
import { locate } from './geocode.js';
import { unfurlUrl } from './unfurl.js';

const DEFAULT_RADIUS_M = 2500;
/** Wider radius for proper-name searches — a specific place is worth a drive. */
const NAME_RADIUS_M = 12_000;
const MAX_RESULTS = 12;
const PHOTO_ENRICH_COUNT = 5;
/** Hotels whose guest reviews are read: each is one more request. */
const REVIEWED_HOTELS = 5;
/** The whole search, a little under the turn's own limit for it (toolDeadline.ts). */
export const PLACES_BUDGET_MS = 19_000;
const GEOCODE_MS = 10_000;
const PHOTOS_MS = 3_000;

export interface Anchor { lat: number; lng: number; label: string }

const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.asin(Math.sqrt(h)) * 100) / 100;
};

/** A kind of place: what it is called on the card, the whole words that ask for it, and its tags on the map. */
interface Kind { label: string; asks: RegExp; clauses: string[] }
const kind = (label: string, words: string, ...clauses: string[]): Kind => ({ label, asks: new RegExp(`\\b(?:${words})\\b`, 'g'), clauses });
const KINDS: Kind[] = [
  kind('coffee shops', 'coffee|espresso|cafes?', '["amenity"="cafe"]'),
  kind('bars & pubs', '(?<!(?:sushi|juice|snack|salad|nail|brow|oxygen|milk) )bars?|pubs?|drinks?|cocktails?|taverns?|beer', '["amenity"~"^(bar|pub|biergarten)$"]'),
  kind('nightclubs', 'night ?clubs?|clubbing', '["amenity"="nightclub"]'),
  kind('fast food', 'fast food|burgers?|mcdonald\'?s?|take ?aways?|take[- ]?outs?', '["amenity"="fast_food"]'),
  kind('bakeries', 'baker(?:y|ies)|patisseries?', '["shop"~"^(bakery|pastry)$"]'),
  kind('places to stay', 'hotels?|motels?|hostels?|guest ?houses?|stay|staying|lodgings?|accommodations?|bed and breakfasts?|b&bs?', '["tourism"~"^(hotel|motel|hostel|guest_house)$"]'),
  kind('pharmacies', 'pharmac(?:y|ies)|drug ?stores?|chemists?', '["amenity"="pharmacy"]'),
  kind('vets', 'vets?|veterinar(?:y|ians?)|animal hospitals?', '["amenity"="veterinary"]'),
  kind('dentists', 'dentists?', '["amenity"="dentist"]'),
  kind('doctors & clinics', 'doctors?|clinics?|urgent care', '["amenity"~"^(doctors|clinic)$"]'),
  kind('hospitals', 'hospitals?|emergency(?: rooms?)?', '["amenity"="hospital"]'),
  kind('ATMs', 'atms?|cash ?(?:machines?|points?)', '["amenity"="atm"]'),
  kind('banks', '(?<!(?:food|blood|river|power) )banks?', '["amenity"="bank"]'),
  kind('fuel & charging', 'gas(?: stations?)?|petrol(?: stations?)?|fuel|(?:ev )?charg(?:ing|ers?)(?: stations?| points?)?', '["amenity"~"^(fuel|charging_station)$"]'),
  kind('parking', 'parking(?: lots?| garages?| spaces?| spots?)?|car ?parks?|park (?:my|the|a|our) car', '["amenity"="parking"]["access"!~"^(private|no|customers|permit)$"]'),
  kind('groceries', 'super ?markets?|grocer(?:y|ies)(?: stores?| shops?)?|convenience stores?', '["shop"~"^(supermarket|convenience|greengrocer)$"]'),
  kind('bookshops', 'book ?(?:shops?|stores?)', '["shop"="books"]'),
  kind('libraries', 'librar(?:y|ies)', '["amenity"="library"]'),
  kind('hairdressers & barbers', 'barbers?(?: ?shops?)?|hair ?dressers?|hair ?(?:cuts?|salons?)', '["shop"="hairdresser"]'),
  kind('laundries', 'laundr(?:y|ies)|laundromats?|dry clean(?:ers?|ing)', '["shop"~"^(laundry|dry_cleaning)$"]'),
  kind('gyms', 'gyms?|fitness|workouts?', '["leisure"="fitness_centre"]', '["amenity"="gym"]'),
  kind('swimming pools', '(?:swimming )?pools?(?! (?:halls?|tables?))|swimming|swim|lidos?', '["leisure"="swimming_pool"]["name"]["access"!~"^(private|no)$"]', '["leisure"="sports_centre"]["sport"~"swimming"]', '["leisure"="water_park"]'),
  kind('playgrounds', 'play ?grounds?', '["leisure"="playground"]'),
  kind('dog parks', 'dog parks?', '["leisure"="dog_park"]'),
  kind('theme parks', '(?:theme|amusement|water) parks?', '["tourism"="theme_park"]', '["leisure"="water_park"]'),
  kind('parks', '(?<!(?:car|national|skate|trailer|business|dog|theme|amusement|water) )parks?', '["leisure"="park"]'),
  kind('beaches', 'beach(?:es)?', '["natural"="beach"]'),
  kind('cinemas', 'cinemas?|movie theat(?:er|re)s?|movies?', '["amenity"="cinema"]'),
  kind('theatres', '(?<!movie )theat(?:er|re)s?|playhouses?|opera houses?|concert halls?', '["amenity"~"^(theatre|concert_hall)$"]'),
  kind('museums & galleries', 'museums?|(?:art )?galler(?:y|ies)', '["tourism"~"^(museum|gallery)$"]'),
  kind('zoos & aquariums', 'zoos?|aquariums?', '["tourism"~"^(zoo|aquarium)$"]'),
  kind('attractions', 'attractions?|sights?|sightseeing|things to do|tourists?|viewpoints?|landmarks?', '["tourism"~"^(attraction|viewpoint|artwork)$"]'),
  kind('spas & saunas', 'spas?|massages?|saunas?', '["leisure"~"^(spa|sauna)$"]', '["shop"="massage"]', '["amenity"~"^(spa|public_bath)$"]'),
  kind('toilets', 'toilets?|rest ?rooms?|bathrooms?|washrooms?|loos?|wcs?', '["amenity"="toilets"]["access"!~"^(private|no)$"]'),
  kind('drinking water', 'drinking water|water (?:fountains?|taps?)|drinking fountains?', '["amenity"="drinking_water"]'),
  kind('post offices', 'post offices?', '["amenity"="post_office"]'),
  kind('police stations', 'police(?: stations?)?', '["amenity"="police"]'),
  kind('train stations', '(?:train|railway|metro|subway) stations?', '["railway"="station"]'),
  // Last: "burger restaurant" is about burgers, "hotel breakfast" about hotels.
  kind('restaurants', 'restaurants?|food|dinner|lunch|breakfast|brunch|eat|eating|diners?|dining|supper', '["amenity"="restaurant"]')
];
const EATING = KINDS[KINDS.length - 1];

/** The kind the words end on, since English puts it last: a "hotel bar" is a bar, a "public library" a library. */
const kindIn = (words: string): Kind | undefined => {
  let best: { kind: Kind; end: number } | undefined;
  for (const k of KINDS) {
    for (const m of words.matchAll(k.asks)) {
      const end = m.index + m[0].length;
      if (!best || (k !== EATING && (end > best.end || best.kind === EATING))) best = { kind: k, end };
    }
  }
  return best?.kind;
};

// Map a free-text query/category to OpenStreetMap tag filters (Overpass clauses).
// Returns the Overpass filter body + a human label for what we searched. `matched`
// distinguishes a recognized category from the restaurants fallback: unmatched
// queries are usually a PLACE NAME ("mezeh", "trader joe's") and get a name search.
export const osmFilters = (query: string): { clauses: string[]; label: string; matched: boolean } => {
  const q = query.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}&' -]+/gu, ' ').replace(/\s+/g, ' ').trim();
  // "a cafe near the library" is about cafes.
  const head = q.split(/\b(?:with|near|next to|close to|by the|around|within|that|which|inside|for my|where i can)\b/)[0].trim();
  const found = (head && kindIn(head)) || kindIn(q);
  return { clauses: (found ?? EATING).clauses, label: (found ?? EATING).label, matched: !!found };
};

// ---------------------------------------------------------- name-aware search ----
//
// "mezeh" should find Mezeh Mediterranean Grill — not every restaurant within
// 2.5 km. A query that doesn't hit a category keyword is treated as a proper-name
// (or cuisine) search: a case-insensitive OSM name/brand/cuisine match in a wider
// radius, ranked exact → prefix → contains. When nothing carries the name, nothing
// is shown: other places are not what was asked for.

/** True when the query looks like a specific place name rather than a category. */
export const isNameQuery = (query: string): boolean => {
  const q = query.trim().toLowerCase();
  return !!q && !osmFilters(q).matched;
};

/** The term to name-match on: the query minus generic filler words. */
export const nameSearchTerm = (query: string): string =>
  query
    .toLowerCase()
    .replace(/\b(restaurants?|food|places?|near\s+me|nearby|around|best|good|the)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim() || query.trim();

const escapeOverpassRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&');

/** Overpass clauses matching a place by name, brand or cuisine (case-insensitive).
 *  A bare `["name"~…,i]` regex forces a scan of EVERY element in the radius
 *  (40s+ over a metro area); pairing it with an indexed POI tag (amenity/shop/…)
 *  keeps the same matches at interactive speed (~6s measured). */
export const nameClauses = (term: string): string[] => {
  const re = escapeOverpassRegex(term);
  const nameMatch = `["name"~"${re}",i]`;
  return [
    `["amenity"]${nameMatch}`,
    `["shop"]${nameMatch}`,
    `["tourism"]${nameMatch}`,
    `["leisure"]${nameMatch}`,
    `["craft"]${nameMatch}`,
    `["office"]${nameMatch}`,
    `["brand"~"${re}",i]`,
    `["cuisine"~"${re.replace(/ /g, '_')}",i]`
  ];
};

/** Stable re-rank: exact name match → starts-with → contains → rest. */
export const rankByNameMatch = <T extends { name: string }>(items: T[], term: string): T[] => {
  const q = term.trim().toLowerCase();
  if (!q) return items;
  const score = (name: string): number => {
    const n = name.toLowerCase();
    return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3;
  };
  return [...items].sort((a, b) => score(a.name) - score(b.name));
};

export const geocodeAnchor = async (place: string, signal?: AbortSignal, ms = GEOCODE_MS): Promise<Anchor | null> => {
  const at = await locate(place, signal, ms);
  // Nobody could be asked: that says nothing about the place, so it is never "not found".
  if (at.status === 'down') throw new Error(`The place look-up did not answer (${at.reason})`);
  return at.status === 'found' ? { lat: at.spot.lat, lng: at.spot.lng, label: at.spot.label } : null;
};

/** About 100 metres: enough for a search, and it says no more than that about where somebody is. */
const at = (a: Anchor): string => `${a.lat.toFixed(3)},${a.lng.toFixed(3)}`;

/** The map answers in its own order, not by distance: what is close by is printed first, so a full street never hides it. */
const NEARBY_M = 600;
const buildOverpassQuery = (clauses: string[], anchor: Anchor, radius: number): string => {
  const within = (r: number) => clauses.map((c) => `nwr${c}(around:${r},${at(anchor)});`).join('');
  // A name is rare: one look over the whole area finds all of them.
  if (radius > DEFAULT_RADIUS_M) return `[out:json][timeout:25];(${within(radius)});out center ${MAX_RESULTS * 6};`;
  return `[out:json][timeout:25];(${within(NEARBY_M)})->.near;.near out center 150;((${within(radius)});-.near;);out center ${MAX_RESULTS * 6};`;
};

const addressOf = (tags: Record<string, string>): string | undefined => {
  const parts = [
    [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
    tags['addr:city'],
    tags['addr:postcode']
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : undefined;
};

// Map places as ranked results (pure + testable): nearest first, or with a diet the surest match first and places
// that say no left out. `limit` matters for the combined name+category query: capping at MAX_RESULTS before
// partitioning would let close-by category fill crowd out the actual name matches a few km away.
export const placeResults = (places: OsmPlace[], anchor: Anchor, limit = MAX_RESULTS, diets: TripDiet[] = [], dietNote = ''): PlaceResult[] => {
  const out: (PlaceResult & { lead: boolean })[] = [];
  const seen = new Set<string>();
  // Nearest first, so of a chain the branch that is kept is the one close by.
  const byDistance = places.map((p) => ({ ...p, km: haversineKm(anchor, p) })).sort((a, b) => a.km - b.km);
  const confirm = diets.length > 0 && mustConfirm(diets, dietNote) ? ' Confirm with the kitchen: map tags are written by volunteers.' : '';
  for (const { tags, name, unnamed, lat, lng, type, id, km } of byDistance) {
    // Two cash machines without a name are two places.
    const key = unnamed ? `${type}/${id}` : name.toLowerCase();
    if (seen.has(key)) continue;
    const answer = osmDiet(tags, diets);
    if (!answer) continue;
    seen.add(key);
    out.push({
      name,
      category: (tags.amenity || tags.tourism || tags.shop || tags.leisure || tags.natural || tags.railway)?.replace(/_/g, ' '),
      cuisine: tags.cuisine ? tags.cuisine.replace(/_/g, ' ').replace(/;/g, ', ') : undefined,
      lat,
      lng,
      distanceKm: km,
      address: addressOf(tags),
      openingHours: tags.opening_hours,
      website: tags.website || tags['contact:website'] || undefined,
      phone: tags.phone || tags['contact:phone'] || undefined,
      mapUrl: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`,
      source: 'OpenStreetMap',
      ...(id !== undefined ? { sourceUrl: osmUrl({ type, id }) } : {}),
      ...(diets.length ? { diet: answer.match, matchWhy: answer.why ? (confirm ? `${answer.why.replace(/\.$/, '')}.${confirm}` : answer.why) : `The map does not say what this kitchen can cook: ask.${confirm}` } : {}),
      lead: answer.lead
    });
  }
  const rank = (p: PlaceResult & { lead: boolean }): number => (p.diet ? matchRank(p.diet) * 2 + (p.lead ? 0 : 1) : 0);
  out.sort((a, b) => rank(a) - rank(b) || (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9));
  return out.slice(0, limit).map(({ lead: _lead, ...p }) => p);
};

/** The same, straight from an Overpass answer. */
export const parseOverpass = (json: any, anchor: Anchor, limit = MAX_RESULTS): PlaceResult[] =>
  Array.isArray(json?.elements) ? placeResults(parseOsm(json), anchor, limit) : [];

// Best-effort: pull an OpenGraph image from the top results' websites so the card
// can show real photos even without a paid places provider. A photo that takes longer than `ms`
// is left out: the list never waits for it.
export const enrichPhotos = async (places: PlaceResult[], ms: number): Promise<void> => {
  const targets = places.filter((p) => p.website).slice(0, PHOTO_ENRICH_COUNT);
  if (!targets.length || ms <= 0) return;
  let late = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const photos = Promise.all(
    targets.map(async (p) => {
      try {
        const meta = await unfurlUrl(p.website!);
        if (meta.image && !late) p.image = meta.image;
      } catch {
        /* photo is optional */
      }
    })
  );
  await Promise.race([photos, new Promise((resolve) => { timer = setTimeout(resolve, ms); })]);
  clearTimeout(timer);
  late = true;
};

export interface FindPlacesArgs {
  query: string;
  /** A named place to search around; falls back to the user's location. */
  near?: string;
  /** User location from context, used for "near me" + distances. */
  userLocation?: { lat: number; lng: number };
  /** Food rules. Places that can keep them come first, each with the tag that says so. */
  diet?: TripDiet[];
  /** Their own words about it: an allergy adds "confirm with the kitchen", with or without a rule we have a name for. */
  dietNote?: string;
}

/** Things people eat at: the categories a diet means something for. */
const FOOD_LABELS = new Set(['restaurants', 'coffee shops', 'bars & pubs', 'fast food']);
export const isFoodQuery = (query: string): boolean => FOOD_LABELS.has(osmFilters(query).label);
export const isStayQuery = (query: string): boolean => osmFilters(query).label === 'places to stay';

/** With a diet every kind of kitchen counts for "restaurants"; a cafe or a bar stays what was asked for. */
const fitsLabel = (p: OsmPlace, label: string): boolean =>
  label === 'coffee shops' ? p.tags.amenity === 'cafe' : label === 'bars & pubs' ? /^(bar|pub)$/.test(p.tags.amenity ?? '') : label === 'fast food' ? p.tags.amenity === 'fast_food' : true;

const anchorFor = async (args: FindPlacesArgs, ms: number, signal?: AbortSignal): Promise<Anchor> => {
  const near = args.near?.trim();
  if (near) {
    const named = await geocodeAnchor(near, signal, ms);
    if (named) return named;
    // Never quietly somewhere else: results around the person would read as results around the place they named.
    throw new Error(`Couldn't find a place called "${near.slice(0, 80)}"`);
  }
  if (args.userLocation) return { ...args.userLocation, label: 'your location' };
  throw new Error('I need a location — tell me a place (e.g. "near the Eiffel Tower") or enable location.');
};

export const findPlaces = async (
  args: FindPlacesArgs,
  signal?: AbortSignal,
  /** Less when another source was asked first. */
  budgetMs = PLACES_BUDGET_MS
): Promise<PlacesResultsArtifact> => {
  const until = Date.now() + budgetMs;
  // The map gets twice the time the address look-up may take.
  const anchor = await anchorFor(args, Math.max(1_000, Math.min(GEOCODE_MS, budgetMs / 3)), signal);

  const rawQuery = (args.query || '').trim();
  const { clauses, label } = osmFilters(rawQuery);
  const nameSearch = isNameQuery(rawQuery);
  const term = nameSearchTerm(rawQuery);
  const diets = isFoodQuery(rawQuery) ? (args.diet ?? []) : [];

  // One round-trip: a name ("mezeh") is looked for by name, brand and cuisine over a wide area; a diet asks for the
  // tagged kitchens in walking distance first.
  const query = nameSearch
    ? buildOverpassQuery(nameClauses(term), anchor, NAME_RADIUS_M)
    : diets.length
      ? foodQuery(anchor, dietFilters(diets), { fitM: DEFAULT_RADIUS_M, restM: 1_000, rest: 40 })
      : buildOverpassQuery(clauses, anchor, DEFAULT_RADIUS_M);
  let places: OsmPlace[];
  try {
    places = await osmPlaces(query, { signal, waitMs: Math.max(1_000, until - Date.now() - 500) });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Error('The map servers did not answer. This says nothing about what is there.');
  }
  const wanted = diets.length && !nameSearch ? places.filter((p) => fitsLabel(p, label)) : places;
  const all = placeResults(wanted, anchor, MAX_RESULTS * 6, diets, args.dietNote);

  // A name shows only what carries it (ranked exact → prefix → contains): never random restaurants in its place.
  let results = all;
  let usedLabel = diets.length ? `${diets.join(', ')} ${label}` : label;
  if (nameSearch) {
    const t = term.toLowerCase();
    const matches = (p: PlaceResult) =>
      p.name.toLowerCase().includes(t) || (p.cuisine ?? '').toLowerCase().includes(t);
    results = rankByNameMatch(all.filter(matches), term);
    usedLabel = rawQuery;
  }
  results = results.slice(0, MAX_RESULTS);
  await enrichPhotos(results, Math.min(PHOTOS_MS, until - Date.now()));

  return {
    query: usedLabel,
    near: anchor.label,
    anchor: { lat: anchor.lat, lng: anchor.lng },
    results
  };
};

const said = (h: LiteDetail, side: 'liked' | 'complaint'): PlacePoint[] => {
  const summary = (side === 'liked' ? h.pros : h.cons).slice(0, 2).map((text) => ({ text, source: 'LiteAPI, summary of guest reviews', url: LITEAPI_PAGE }));
  const quote = h.quotes.find((q) => q.side === side);
  return [...summary, ...(quote ? [{ text: `“${quote.text}”`, source: quote.source ? `Guest on ${quote.source}` : 'Guest review', url: LITEAPI_PAGE }] : [])];
};

/**
 * Hotels with guest ratings, and for the first few what guests liked and complained about. Null when no hotel service
 * is connected or it has nothing here: the map answers then.
 */
export const findHotels = async (args: FindPlacesArgs, signal?: AbortSignal, budgetMs = 9_000): Promise<PlacesResultsArtifact | null> => {
  if (!liteapiReady()) return null;
  const until = Date.now() + budgetMs;
  const anchor = await anchorFor(args, budgetMs / 3, signal);
  const list = (await hotelsNear(anchor, 3_000, 40, { signal, waitMs: Math.max(1_000, (until - Date.now()) * 0.6) })) ?? [];
  // Many good reviews beat one perfect one.
  const worth = (h: (typeof list)[number]) => (h.rating ?? 0) * Math.log10(10 + (h.reviews ?? 0));
  const top = list.filter((h) => h.lat !== undefined && h.lng !== undefined).sort((a, b) => worth(b) - worth(a)).slice(0, MAX_RESULTS);
  if (!top.length) return null;
  const details = await Promise.all(top.slice(0, REVIEWED_HOTELS).map((h) => hotelDetail(h.id, { signal, waitMs: Math.max(500, until - Date.now()) }).catch(() => null)));
  return {
    query: 'places to stay',
    near: anchor.label,
    anchor: { lat: anchor.lat, lng: anchor.lng },
    results: top.flatMap((h, i): PlaceResult[] => {
      const d = details[i];
      if (d?.closed) return [];
      return [
        {
          name: h.name,
          category: h.stars ? `${h.stars} star hotel` : 'hotel',
          lat: h.lat!,
          lng: h.lng!,
          distanceKm: haversineKm(anchor, { lat: h.lat!, lng: h.lng! }),
          address: h.address,
          website: d?.website,
          image: h.photo,
          // The service rates out of 10; every place here is shown out of 5.
          ...(h.rating !== undefined ? { rating: Math.round((h.rating / 2) * 10) / 10, ratingScale: 5 } : {}),
          reviewCount: h.reviews,
          mapUrl: `https://www.google.com/maps/dir/?api=1&destination=${h.lat},${h.lng}`,
          source: 'LiteAPI',
          sourceUrl: LITEAPI_PAGE,
          ...(d ? { pros: said(d, 'liked'), cons: said(d, 'complaint') } : {})
        }
      ];
    })
  };
};
