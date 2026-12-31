// @vitest-environment node
// find_places: who is asked first, and what the person is told when the first choice could not answer. The map answers
// in the Overpass shape (wiki.openstreetmap.org/wiki/Overpass_API), Foursquare in its 2025-06-17 one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => {
  process.env.FOURSQUARE_API_KEY = 'fsq-test-key';
  return {};
});
void env;
vi.mock('./unfurl.js', () => ({ unfurlUrl: async () => ({}) }));
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetLiteapi } from '../../lib/travel/liteapi.js';
import { __resetOverpass } from '../../lib/travel/overpass.js';
import { __resetFoursquare } from './foursquare.js';
import { placeLine, searchPlaces } from './placeSearch.js';

const here = { lat: -13.517, lng: -71.979 };
const map = {
  elements: [
    { type: 'node', id: 1, lat: -13.517, lon: -71.978, tags: { amenity: 'restaurant', name: 'Corner Grill' } },
    { type: 'node', id: 2, lat: -13.512, lon: -71.972, tags: { amenity: 'restaurant', name: 'Green Point', 'diet:vegan': 'only' } },
    { type: 'node', id: 3, lat: -13.518, lon: -71.978, tags: { amenity: 'restaurant', name: 'Meat Only', 'diet:vegan': 'no' } },
    { type: 'node', id: 4, lat: -13.518, lon: -71.976, tags: { amenity: 'cafe', name: 'Halal Corner', 'diet:halal': 'yes' } }
  ]
};
const fsq = { results: [{ fsq_place_id: '4b5a', name: 'Four Table', latitude: -13.51, longitude: -71.97, categories: [{ name: 'Restaurant' }] }] };

let asked: string[];
let fsqAnswer: () => Response;
let mapAnswer: () => Response;
beforeEach(() => {
  [__resetFoursquare, __resetProviderUsage, __resetOverpass, __resetLiteapi].forEach((reset) => reset());
  asked = [];
  fsqAnswer = () => new Response(JSON.stringify(fsq));
  mapAnswer = () => new Response(JSON.stringify(map));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (u: string) => {
    const url = new URL(u);
    asked.push(url.host);
    if (url.host.includes('nominatim')) return new Response('[]');
    if (url.host.includes('foursquare')) return fsqAnswer();
    if (url.host.includes('liteapi')) {
      return new Response(
        JSON.stringify(
          url.pathname.endsWith('/hotels')
            ? { data: [{ id: 'lp1', name: 'Sample Patio Hotel', latitude: -13.51, longitude: -71.97, rating: 8.6, reviewCount: 812, stars: 3 }] }
            : url.pathname.endsWith('/hotel')
              ? { data: { id: 'lp1', name: 'Sample Patio Hotel', sentiment_analysis: { pros: ['Friendly staff'], cons: ['Weak shower pressure'] } } }
              : { data: [] }
        )
      );
    }
    return mapAnswer();
  });
});
afterEach(() => {
  delete process.env.LITEAPI_API_KEY;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('who answers', () => {
  it('Foursquare, when its key works', async () => {
    const { data, notice } = await searchPlaces({ query: 'restaurants', userLocation: here });
    expect(data.results.map((p) => p.name)).toEqual(['Four Table']);
    expect(notice).toBeUndefined();
  });

  it('a dead key: the map answers, and the notice says to replace the key', async () => {
    fsqAnswer = () => new Response(JSON.stringify({ message: 'Invalid request token.' }), { status: 401 });
    const { data, notice } = await searchPlaces({ query: 'restaurants', userLocation: here });
    expect(data.results.map((p) => p.source)).toContain('OpenStreetMap');
    expect(notice).toMatchObject({ level: 'warn', message: 'Foursquare refused the key, so these are OpenStreetMap results, which have no guest ratings.' });
    expect(notice?.fix).toContain('FOURSQUARE_API_KEY');
  });

  it('a busy service is not called a dead key', async () => {
    fsqAnswer = () => new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 });
    const { notice } = await searchPlaces({ query: 'restaurants', userLocation: here });
    expect(notice?.message).toContain('busy');
    expect(notice?.fix).toBeUndefined();
  });

  it('with a diet the map is asked first: the surest kitchen leads, and one that says no is left out', async () => {
    const { data } = await searchPlaces({ query: 'vegan food', userLocation: here, diet: ['vegan'] });
    expect(asked).toEqual(['overpass.private.coffee']);
    expect(data.results[0]).toMatchObject({ name: 'Green Point', diet: 'all', matchWhy: 'OpenStreetMap: diet:vegan=only', sourceUrl: 'https://www.openstreetmap.org/node/2' });
    expect(data.results.map((p) => p.name)).not.toContain('Meat Only');
    expect(data.results.find((p) => p.name === 'Corner Grill')).toMatchObject({ diet: 'ask' });
    expect(placeLine(data.results[0], 0)).toContain('whole kitchen fits (OpenStreetMap: diet:vegan=only)');
  });

  it('halal: confirm with the kitchen, always', async () => {
    const { data } = await searchPlaces({ query: 'restaurants', userLocation: here, diet: ['halal'] });
    expect(data.results[0]).toMatchObject({ name: 'Halal Corner', diet: 'marked' });
    expect(data.results[0].matchWhy).toBe('OpenStreetMap: diet:halal=yes. Confirm with the kitchen: map tags are written by volunteers.');
  });

  it('an allergy in their own words: every place says to confirm, whoever answered', async () => {
    const { data } = await searchPlaces({ query: 'restaurants', userLocation: here, dietNote: 'severe shellfish allergy' });
    expect(data.results[0]).toMatchObject({ name: 'Four Table', source: 'Foursquare', diet: 'ask' });
    expect(data.results[0].matchWhy).toContain('Confirm with the kitchen before you order.');
    // Not about food: nothing to confirm.
    const banks = await searchPlaces({ query: 'banks', userLocation: here, dietNote: 'severe shellfish allergy' });
    expect(banks.data.results[0].matchWhy).toBeUndefined();
  });

  it('a rule in their own words is kept like any other, and what no source knows is asked about', async () => {
    // No word "allergy" in it, and still a rule: the map is asked, and nobody is called safe.
    const nuts = await searchPlaces({ query: 'restaurants', userLocation: here, dietNote: "my daughter can't have nuts" });
    expect(asked).toEqual(['overpass.private.coffee']);
    expect(nuts.data.results.length).toBeGreaterThan(0);
    for (const p of nuts.data.results) expect(p).toMatchObject({ diet: 'ask', matchWhy: expect.stringMatching(/confirm with the kitchen/i) });
    // A whole vegan kitchen says nothing about sesame.
    const both = await searchPlaces({ query: 'restaurants', userLocation: here, diet: ['vegan'], dietNote: 'vegan, no sesame' });
    expect(both.data.results[0]).toMatchObject({ name: 'Green Point', diet: 'ask' });
    expect(both.data.results[0].matchWhy).toBe('OpenStreetMap: diet:vegan=only. Nothing here speaks of "no sesame". Confirm with the kitchen before you order.');
    // Words that hold no rule change nothing.
    const none = await searchPlaces({ query: 'restaurants', userLocation: here, dietNote: 'no known allergies' });
    expect(none.data.results[0].matchWhy).toBeUndefined();
  });

  it('a place that is not found is never replaced by where the person is', async () => {
    fsqAnswer = () => new Response('{}', { status: 400 });
    await expect(searchPlaces({ query: 'coffee', near: 'Qwxyz Square', userLocation: here })).rejects.toThrow('Couldn\'t find a place called "Qwxyz Square"');
    // "Me" is where they are.
    asked = [];
    expect((await searchPlaces({ query: 'restaurants', near: 'near me', userLocation: here })).data.near).toBe('your location');
    expect(asked.some((h) => h.includes('nominatim'))).toBe(false);
  });

  it('a name nobody has gives no other places in its stead', async () => {
    fsqAnswer = () => new Response(JSON.stringify({ results: [] }));
    const { data } = await searchPlaces({ query: 'mezeh', userLocation: here });
    expect(data).toMatchObject({ query: 'mezeh', results: [] });
  });

  it('the map is down: Foursquare answers for a diet, and says it knows little about it', async () => {
    mapAnswer = () => new Response('', { status: 504 });
    const { data, notice } = await searchPlaces({ query: 'restaurants', userLocation: here, diet: ['vegan'] });
    expect(data.results[0]).toMatchObject({ name: 'Four Table', diet: 'ask' });
    expect(notice?.message).toContain('The map servers did not answer');
  });

  it('nobody answers: an error that does not pretend the town is empty', async () => {
    mapAnswer = () => new Response('', { status: 504 });
    fsqAnswer = () => new Response('', { status: 500 });
    await expect(searchPlaces({ query: 'restaurants', userLocation: here })).rejects.toThrow('says nothing about what is there');
  });

  it('hotels come with what guests like and dislike when a hotel service is connected', async () => {
    process.env.LITEAPI_API_KEY = 'prod_abc';
    const { data } = await searchPlaces({ query: 'hotels', userLocation: here });
    expect(data.results[0]).toMatchObject({ name: 'Sample Patio Hotel', rating: 4.3, ratingScale: 5, reviewCount: 812, source: 'LiteAPI' });
    expect(data.results[0].cons?.[0]).toMatchObject({ text: 'Weak shower pressure' });
    expect(placeLine(data.results[0], 0)).toContain('complaints: Weak shower pressure');
    expect(asked.some((h) => h.includes('foursquare'))).toBe(false);
  });
});
