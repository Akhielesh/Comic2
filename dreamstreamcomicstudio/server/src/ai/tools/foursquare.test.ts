// @vitest-environment node
// Shapes: docs.foursquare.com, GET /places/search, version 2025-06-17. The error texts are the ones the service sends
// for an old key and for an account without credits.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  // config.ts reads it at import time.
  process.env.FOURSQUARE_API_KEY = 'fsq-test-key';
});
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetFoursquare, faultWords, findPlacesFoursquare, FoursquareError, fsqPhotoUrl, normalizeRating, parseFoursquare } from './foursquare.js';

describe('normalizeRating', () => {
  it('scales a 0–10 rating down to 0–5', () => {
    expect(normalizeRating(9)).toBe(4.5);
    expect(normalizeRating(8.4)).toBe(4.2);
  });
  it('a low score stays low: 4.6 of 10 is not 4.6 of 5', () => {
    expect(normalizeRating(4.6)).toBe(2.3);
    expect(normalizeRating(0)).toBeUndefined();
    expect(normalizeRating(11)).toBeUndefined();
  });
  it('returns undefined for missing/invalid', () => {
    expect(normalizeRating(undefined)).toBeUndefined();
    expect(normalizeRating('x')).toBeUndefined();
  });
});

describe('fsqPhotoUrl', () => {
  it('builds a sized URL from prefix/suffix', () => {
    expect(fsqPhotoUrl({ prefix: 'https://fastly.4sqi.net/img/general/', suffix: '/abc.jpg' }))
      .toBe('https://fastly.4sqi.net/img/general/400x400/abc.jpg');
  });
  it('passes through a string and rejects junk', () => {
    expect(fsqPhotoUrl('https://x/y.jpg')).toBe('https://x/y.jpg');
    expect(fsqPhotoUrl({})).toBeUndefined();
    expect(fsqPhotoUrl(null)).toBeUndefined();
  });
});

describe('parseFoursquare', () => {
  it('parses the current API shape (top-level lat/lng, rating/price/photos)', () => {
    const json = {
      results: [
        {
          name: 'Trattoria Bella',
          latitude: 40.7128,
          longitude: -74.006,
          distance: 320,
          categories: [{ name: 'Italian Restaurant' }],
          location: { formatted_address: '12 Mulberry St, New York' },
          tel: '+1 212 555 0100',
          website: 'https://bella.example',
          hours: { display: 'Open until 11 PM' },
          rating: 9.2,
          price: 2,
          photos: [{ prefix: 'https://p/', suffix: '/1.jpg' }]
        }
      ]
    };
    const places = parseFoursquare(json);
    expect(places).toHaveLength(1);
    const p = places[0];
    expect(p.name).toBe('Trattoria Bella');
    expect(p.lat).toBe(40.7128);
    expect(p.distanceKm).toBe(0.32);
    expect(p.category).toBe('Italian Restaurant');
    expect(p.address).toContain('Mulberry');
    expect(p.rating).toBe(4.6);
    expect(p.price).toBe(2);
    expect(p.image).toBe('https://p/400x400/1.jpg');
    expect(p.mapUrl).toContain('google.com/maps');
  });

  it('drops entries without a name or coordinates, and handles empty input', () => {
    expect(parseFoursquare({ results: [{ name: 'No Coords' }, { latitude: 1, longitude: 1 }] })).toEqual([]);
    expect(parseFoursquare({})).toEqual([]);
  });
});

describe('the request', () => {
  let asked: URL[];
  let answer: (url: URL) => Response;
  const ok = () => new Response(JSON.stringify({ results: [{ fsq_place_id: '4b5a', name: 'Green Point', latitude: -13.51, longitude: -71.97, categories: [{ name: 'Vegan and Vegetarian Restaurant' }] }] }));
  const no = (status: number, message: string) => new Response(JSON.stringify({ message }), { status });
  const find = (query = 'dinner', extra = {}) => findPlacesFoursquare({ query, near: 'Cusco', label: 'restaurants', ...extra });

  beforeEach(() => {
    asked = [];
    answer = ok;
    __resetFoursquare();
    __resetProviderUsage();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(new URL(url));
      return answer(asked[asked.length - 1]);
    });
  });
  afterEach(() => {
    delete process.env.FOURSQUARE_PREMIUM;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks for free fields only, and sends no radius with a place name', async () => {
    const out = await find();
    const q = asked[0].searchParams;
    expect(q.get('fields')).toBe('fsq_place_id,name,latitude,longitude,location,categories,distance,tel,website');
    expect(q.get('near')).toBe('Cusco');
    expect(q.has('radius')).toBe(false);
    expect(out.results[0]).toMatchObject({ name: 'Green Point', source: 'Foursquare', sourceUrl: 'https://foursquare.com/v/4b5a' });
  });

  it('sends a radius with coordinates, rounded to about 100 metres', async () => {
    await findPlacesFoursquare({ query: 'dinner', userLocation: { lat: -13.516789, lng: -71.978812 }, label: 'restaurants' });
    expect(asked[0].searchParams.get('ll')).toBe('-13.517,-71.979');
    expect(asked[0].searchParams.get('radius')).toBe('2500');
  });

  it('paid fields refused: asked once more without them, and not again that day', async () => {
    process.env.FOURSQUARE_PREMIUM = 'on';
    answer = (url) => (url.searchParams.get('fields')!.includes('rating') ? no(429, 'No API credits remaining') : ok());
    expect((await find()).results).toHaveLength(1);
    expect(asked).toHaveLength(2);
    await find('lunch');
    expect(asked).toHaveLength(3);
    expect(asked[2].searchParams.get('fields')).not.toContain('rating');
  });

  it('tells a dead key, spent credits and a busy service apart', async () => {
    answer = () => no(401, 'Invalid request token.');
    await expect(find()).rejects.toMatchObject({ fault: 'key', status: 401, message: 'Foursquare answered 401: Invalid request token.' });
    __resetFoursquare();
    answer = () => no(429, 'No API credits remaining');
    await expect(find()).rejects.toMatchObject({ fault: 'credits' });
    __resetFoursquare();
    answer = () => no(429, 'Too many requests');
    await expect(find()).rejects.toMatchObject({ fault: 'busy' });
    answer = () => new Response('<html>oops</html>', { status: 502 });
    await expect(find()).rejects.toMatchObject({ fault: 'down', message: 'Foursquare answered 502' });
  });

  it('a dead key is asked once a day, a busy service again at once', async () => {
    answer = () => no(401, 'Invalid request token.');
    await find().catch(() => undefined);
    await expect(find('lunch')).rejects.toBeInstanceOf(FoursquareError);
    expect(asked).toHaveLength(1);
    __resetFoursquare();
    answer = () => no(429, 'Too many requests');
    await find().catch(() => undefined);
    await find('lunch').catch(() => undefined);
    expect(asked).toHaveLength(3);
  });

  it('the same search twice costs one call', async () => {
    await find();
    await find();
    expect(asked).toHaveLength(1);
  });

  it('never repeats a key from an error', () => {
    expect(faultWords('{"message":"Bad token fsq-test-key given"}')).toBe('Bad token [key] given');
    expect(faultWords('{"message":"Bearer ABCDEFGHIJKLMNOPQRSTUVWXYZ012345 expired"}')).toBe('[key] expired');
  });

  it('a diet is searched for in words, and only a category that names it counts', async () => {
    const out = await find('dinner', { diet: ['vegetarian'] });
    expect(asked[0].searchParams.get('query')).toBe('vegetarian dinner');
    expect(out.results[0]).toMatchObject({ diet: 'marked', matchWhy: 'Foursquare lists it as Vegan and Vegetarian Restaurant.' });
    const eggs = await find('dinner', { diet: ['eggless'] });
    expect(eggs.results[0].diet).toBe('ask');
  });
});
