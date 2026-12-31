// OpenStreetMap through Overpass: real places with their coordinates, diet tags, opening hours and websites. No key.
//
// Which server, and why in this order:
//  1. OVERPASS_URL, when it is set: a paid provider or a server of our own, or several with commas between them. The
//     right answer once traffic grows, and the way to have a second server.
//  2. overpass.private.coffee: no rate limit; its operators ask to hear from large projects first.
// A server is told roughly where somebody is or is going, so no other public one is added here without the owner's word.
// overpass-api.de is left out on purpose: its policy does not allow commercial apps.
// Data is under the ODbL: show "(c) OpenStreetMap contributors" and link to the place. Answers are kept for a day.

import { envKey } from '../../ai/tools/http.js';
import { TtlCache } from '../cache.js';
import { postText, waitFor } from './post.js';

const PUBLIC_SERVER = 'https://overpass.private.coffee/api/interpreter';
/** The next server is asked when the one before has said nothing for this long. The first answer wins. */
export const OVERPASS_HEDGE_MS = 5_000;
const TOTAL_MS = 16_000;
const DAY_MS = 24 * 60 * 60_000;

export const OSM_CREDIT = 'OpenStreetMap contributors, ODbL';

export interface OsmPlace {
  type: 'node' | 'way' | 'relation';
  id: number;
  /** As people write it on the map; the English name when the map's own is in another script. */
  name: string;
  /** Every name it is known by. */
  names: string[];
  lat: number;
  lng: number;
  tags: Record<string, string>;
  /** The map has no name for it: `name` says what it is. */
  unnamed?: true;
}

export const osmUrl = (p: Pick<OsmPlace, 'type' | 'id'>): string => `https://www.openstreetmap.org/${p.type}/${p.id}`;

/** The tags worth keeping: a famous place carries its name in a hundred languages. */
const KEPT_TAG = /^(?:[^:]+|name:en|(?:addr|contact|diet):[\w-]+)$/;

/** Things that seldom have a name and are looked for all the same. Anything else without a name is left out. */
const NAMELESS: Record<string, string> = {
  'amenity=atm': 'Cash machine', 'amenity=toilets': 'Toilets', 'amenity=parking': 'Parking', 'amenity=drinking_water': 'Drinking water', 'amenity=charging_station': 'Charging station',
  'amenity=fuel': 'Fuel station', 'amenity=post_office': 'Post office', 'leisure=playground': 'Playground', 'leisure=dog_park': 'Dog park', 'leisure=park': 'Park', 'natural=beach': 'Beach'
};
const nameless = (tags: Record<string, string>): string | undefined => {
  const what = ['amenity', 'leisure', 'natural'].map((k) => NAMELESS[`${k}=${tags[k]}`]).find(Boolean);
  const by = tags.operator || tags.brand;
  return what && (by ? `${what}, ${by}` : what);
};

/** Turn an answer into places. Throws when the server gave up half way, so "none" never means "did not finish". */
export const parseOsm = (json: unknown): OsmPlace[] => {
  const body = json as { elements?: unknown; remark?: unknown } | null;
  if (!body || !Array.isArray(body.elements)) throw new Error('The map server sent something else than places');
  if (typeof body.remark === 'string' && /error|timed out|out of memory/i.test(body.remark)) throw new Error('The map server did not finish the search');
  const out: OsmPlace[] = [];
  const seen = new Set<string>();
  for (const el of body.elements as Record<string, any>[]) {
    const raw = (el?.tags ?? {}) as Record<string, string>;
    const names = [raw.name, raw['name:en'], raw.int_name, raw.alt_name, raw.brand].flatMap((n) => (typeof n === 'string' ? n.split(';') : [])).map((n) => n.trim()).filter(Boolean);
    const lat = Number(el?.lat ?? el?.center?.lat);
    const lng = Number(el?.lon ?? el?.center?.lon);
    const key = `${el?.type}/${el?.id}`;
    const plain = raw.name ? undefined : nameless(raw);
    if ((!raw.name && !plain) || !Number.isFinite(lat) || !Number.isFinite(lng) || (el.id !== undefined && seen.has(key))) continue;
    seen.add(key);
    const latin = plain ?? (/\p{Script=Latin}/u.test(raw.name) ? raw.name : names.find((n) => /\p{Script=Latin}/u.test(n)) ?? raw.name);
    out.push({
      type: el.type,
      id: el.id,
      name: latin.trim(),
      names: [...new Set(names)],
      lat,
      lng,
      ...(plain ? { unnamed: true as const } : {}),
      tags: Object.fromEntries(Object.entries(raw).filter(([k, v]) => KEPT_TAG.test(k) && typeof v === 'string' && v.length <= 300))
    });
  }
  return out;
};

/** Ask the servers in order, each new one joining when the last is slow or fails. */
const ask = (query: string): Promise<OsmPlace[]> =>
  new Promise((resolve, reject) => {
    const own = (envKey('OVERPASS_URL') ?? '').split(',').map((u) => u.trim()).filter((u) => /^https?:\/\//.test(u));
    const servers = [...new Set([...own, PUBLIC_SERVER])];
    const until = Date.now() + TOTAL_MS;
    const stop = new AbortController();
    let next = 0;
    let open = 0;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (fn: () => void) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      fn();
      stop.abort();
    };
    const start = () => {
      clearTimeout(timer);
      if (over || next >= servers.length) return;
      const url = servers[next++];
      open += 1;
      if (next < servers.length) timer = setTimeout(start, OVERPASS_HEDGE_MS);
      postText(url, {
        body: `data=${encodeURIComponent(query)}`,
        contentType: 'application/x-www-form-urlencoded',
        timeoutMs: Math.max(1_000, until - Date.now()),
        signal: stop.signal,
        provider: 'overpass'
      })
        .then((text) => parseOsm(JSON.parse(text)))
        .then(
          (places) => finish(() => resolve(places)),
          (err: Error) => {
            open -= 1;
            if (next < servers.length) start();
            else if (!open) finish(() => reject(err));
          }
        );
    };
    start();
  });

const kept = new TtlCache<OsmPlace[]>(DAY_MS, 150);
/** Test helper. */
export const __resetOverpass = (): void => kept.clear();

/** Run one query (Overpass QL). Two people asking for the same area share one request. Throws when no server answered. */
export const osmPlaces = (query: string, opts: { signal?: AbortSignal; waitMs?: number } = {}): Promise<OsmPlace[]> =>
  waitFor(kept.getOrSet(query, () => ask(query)), opts.waitMs ?? TOTAL_MS, opts.signal);

// ------------------------------------------------------------- queries ------

/** About 100 metres: enough for a walk, and it says no more than that about where somebody stands. */
const at = (n: number): string => (Math.round(n * 1000) / 1000).toFixed(3);
export const aroundOf = (radius: number, p: { lat: number; lng: number }): string => `(around:${Math.round(radius)},${at(p.lat)},${at(p.lng)})`;

export const FOOD_FILTER = '["amenity"~"^(restaurant|cafe|fast_food|food_court|pub|bar|ice_cream)$"]["name"]';
export const LODGING_FILTER = '["tourism"~"^(hotel|hostel|guest_house|motel|apartment|chalet|camp_site)$"]["name"]';

const HEAD = '[out:json][timeout:20];';

/**
 * Places to eat, the ones that fit first. `fits` are filters any of which makes a place worth a look
 * (`["diet:vegan"~"^(only|yes|limited)$"]`). Everything comes in one request; `out` prints in this order.
 */
export const foodQuery = (p: { lat: number; lng: number }, fits: string[], opts: { fitM?: number; restM?: number; rest?: number } = {}): string => {
  const wide = aroundOf(opts.fitM ?? 2_000, p);
  const near = aroundOf(opts.restM ?? 1_200, p);
  const rest = opts.rest ?? 80;
  if (!fits.length) return `${HEAD}nwr${FOOD_FILTER}${near};out center ${rest};`;
  return (
    `${HEAD}nwr${FOOD_FILTER}${wide}->.food;` +
    `(${fits.map((f) => `nwr.food${f};`).join('')})->.fit;.fit out center 150;` +
    `(nwr.food${near};-.fit;)->.rest;.rest out center ${rest};`
  );
};

/** A name as a pattern that also finds it written with or without accents, in its order, with words in between. */
export const namePattern = (words: string[]): string =>
  words
    .map((w) => {
      const bare = w.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      // Another script has no plain spelling to loosen: look for the word as it is.
      return /[^a-z0-9]/.test(bare) ? w.normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '.') : bare.replace(/[aeiouyncs]/g, '.{1,2}');
    })
    .join('.*');

/** Look places up by name: `names` are the telling words of each, already without "hotel" or "the". */
export const namedQuery = (p: { lat: number; lng: number }, filter: string, names: string[][], radius: number): string | null => {
  const patterns = [...new Set(names.filter((n) => n.length).map((n) => namePattern(n.slice(0, 3))))].slice(0, 16);
  if (!patterns.length) return null;
  const re = `(${patterns.join('|')})`;
  const where = aroundOf(radius, p);
  return `${HEAD}nwr${filter}${where}->.all;(nwr.all["name"~"${re}",i];nwr.all["name:en"~"${re}",i];);out center 80;`;
};
