import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetPlaces, countryCodeOf, countryName, currencyOfCountry, findPlaces as findNow, hoursBetween, placeAt, takeApart } from './place.js';

// Shapes: Nominatim /search with format=jsonv2, addressdetails=1 and extratags=1 (nominatim.org/release-docs/latest/api/Output),
// Open-Meteo /v1/search (open-meteo.com/en/docs/geocoding-api) and Wikidata wbgetclaims (wikidata.org/w/api.php?action=help).
interface Row {
  name: string;
  cc: string;
  lat: number;
  lng: number;
  importance?: number;
  type?: string;
  rank?: number;
  category?: string;
  kind?: string;
  around?: Record<string, string>;
  tags?: Record<string, string>;
  across?: number;
}
const osm = (r: Row) => ({
  place_id: 1, licence: 'Data © OpenStreetMap contributors, ODbL 1.0. http://osm.org/copyright', osm_type: 'relation', osm_id: 1, lat: String(r.lat), lon: String(r.lng),
  category: r.category ?? 'boundary', type: r.kind ?? 'administrative', place_rank: r.rank ?? 16, importance: r.importance ?? 0.6, addresstype: r.type ?? 'city', name: r.name,
  display_name: r.name, address: { ...(r.around ?? {}), country_code: r.cc }, extratags: r.tags ?? null,
  boundingbox: [r.lat - (r.across ?? 0.1), r.lat + (r.across ?? 0.1), r.lng - (r.across ?? 0.1), r.lng + (r.across ?? 0.1)].map(String)
});
const CUSCO = osm({ name: 'Cusco', cc: 'pe', lat: -13.517, lng: -71.978, importance: 0.6, around: { city: 'Cusco', state: 'Cusco', country: 'Peru' }, tags: { ele: '3399', wikidata: 'Q5582862' } });
const CUSCO_REGION = osm({ name: 'Cusco', cc: 'pe', lat: -12.9, lng: -72.2, importance: 0.62, type: 'state', rank: 8, across: 2, around: { state: 'Cusco', country: 'Peru' } });
const MACHU = osm({ name: 'Machu Picchu', cc: 'pe', lat: -13.163, lng: -72.545, category: 'historic', kind: 'archaeological_site', type: 'historic', rank: 30, importance: 0.65 });

let asked: URL[];
let answers: Record<string, unknown>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  __resetPlaces();
  __resetProviderUsage();
  asked = [];
  answers = {};
  vi.useFakeTimers();
  // With a key the backup is there; the tests of a server without one take it away.
  vi.stubEnv('OPEN_METEO_API_KEY', 'test-key');
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    asked.push(url);
    const key = url.searchParams.get('q') ?? url.searchParams.get('name') ?? url.searchParams.get('entity') ?? '';
    const answer = answers[`${url.hostname.split('.')[0]}:${key}`];
    if (answer === 'down') return json({ error: 'busy' }, 503);
    return json(answer ?? (url.hostname.startsWith('nominatim') ? [] : {}));
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
/** The waiting line runs on the test's own clock. */
const findPlaces = async (texts: string[]) => {
  const found = findNow(texts);
  await vi.advanceTimersByTimeAsync(20_000);
  return found;
};
const one = async (text: string) => (await findPlaces([text]))[0][0];

describe('findPlaces', () => {
  it('gives the town its country, clock, money, height and airport', async () => {
    answers['nominatim:Cusco, Peru'] = [CUSCO_REGION, CUSCO];
    expect((await one('Cusco, Peru')).place).toEqual({
      key: 'cusco', name: 'Cusco', country: 'Peru', countryCode: 'PE', lat: -13.517, lng: -71.978, tz: 'America/Lima', currency: 'PEN', elevationM: 3399,
      airport: { iata: 'CUZ', name: 'Alejandro Velasco Astete International Airport', km: 5, lat: -13.536, lng: -71.939 }
    });
    const [url] = asked;
    expect(url.origin + url.pathname).toBe('https://nominatim.openstreetmap.org/search');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ format: 'jsonv2', addressdetails: '1', 'accept-language': 'en', countrycodes: 'pe' });
  });

  it('asks once a second at most, and never twice for the same words', async () => {
    const times: number[] = [];
    answers = { 'nominatim:Cusco, Peru': [CUSCO], 'nominatim:Machu Picchu, Peru': [MACHU], 'nominatim:Lima, Peru': [osm({ name: 'Lima', cc: 'pe', lat: -12.05, lng: -77.04, tags: { ele: '161' } })] };
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (u: string) => {
      if (String(u).includes('nominatim')) times.push(Date.now());
      return real(u);
    });
    await findPlaces(['Cusco, Peru', 'Machu Picchu, Peru', 'Lima, Peru', 'Cusco, Peru']);
    await findPlaces(['Lima, Peru']);
    expect(times).toHaveLength(3);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(1_000);
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(1_000);
  });

  it('takes a joined name apart and keeps the country', async () => {
    answers = { 'nominatim:Cusco, Peru': [CUSCO], 'nominatim:Machu Picchu, Peru': [MACHU] };
    const [parts] = await findPlaces(['Cusco & Machu Picchu, Peru']);
    expect(parts.map((p) => p.place?.name)).toEqual(['Cusco', 'Machu Picchu']);
    expect(takeApart('Interlaken/Grindelwald, Switzerland')).toEqual(['Interlaken, Switzerland', 'Grindelwald, Switzerland']);
    expect(takeApart('Aguas Calientes (Machu Picchu Pueblo), Peru')).toEqual(['Aguas Calientes, Peru']);
    expect(takeApart('Sandwich, England')).toEqual([]);
  });

  it('says which town of a common name it took, unless one is far better known or they wrote where', async () => {
    const field = (state: string, lat: number, lng: number, importance: number) => osm({ name: 'Springfield', cc: 'us', lat, lng, importance, around: { state, country: 'United States' }, tags: { ele: '200' } });
    const three = [field('Missouri', 37.21, -93.29, 0.55), field('Illinois', 39.8, -89.64, 0.56), field('Massachusetts', 42.1, -72.59, 0.54), field('Vermont', 43.3, -72.48, 0.3)];
    answers = { 'nominatim:Springfield': three, 'nominatim:Springfield, Missouri': three };
    expect((await one('Springfield')).namesakes).toEqual({ here: 'Missouri, United States', others: ['Illinois', 'Massachusetts'] });
    expect((await one('Springfield, Missouri')).namesakes).toBeUndefined();
    // The country alone does not settle it: stops are always written with theirs.
    answers['nominatim:Springfield, United States'] = three;
    expect((await one('Springfield, United States')).namesakes).toEqual({ here: 'Missouri, United States', others: ['Illinois', 'Massachusetts'] });
    answers['nominatim:Springfield, Missouri, USA'] = three;
    expect((await one('Springfield, Missouri, USA')).namesakes).toBeUndefined();
    answers['nominatim:Cordoba'] = [osm({ name: 'Cordoba', cc: 'ar', lat: -31.4, lng: -64.18, importance: 0.65, around: { state: 'Cordoba', country: 'Argentina' }, tags: { ele: '400' } }), osm({ name: 'Cordoba', cc: 'es', lat: 37.88, lng: -4.78, importance: 0.62, around: { state: 'Andalusia', country: 'Spain' } })];
    expect((await one('Cordoba')).namesakes).toEqual({ here: 'Cordoba, Argentina', others: ['Andalusia, Spain'] });
    answers['nominatim:Cusco'] = [CUSCO, CUSCO_REGION];
    expect((await one('Cusco')).namesakes).toBeUndefined();
  });

  it('keeps a joined name that is one place', async () => {
    answers['nominatim:Brighton and Hove, England'] = [osm({ name: 'Brighton and Hove', cc: 'gb', lat: 50.84, lng: -0.13, tags: { ele: '10' } })];
    expect((await findPlaces(['Brighton and Hove, England']))[0].map((p) => p.place?.name)).toEqual(['Brighton and Hove']);
  });

  it('refuses a place in another country than the one written', async () => {
    const abroad = osm({ name: 'Valencia', cc: 've', lat: 10.16, lng: -68, around: { country: 'Venezuela' } });
    answers = { 'nominatim:Valencia de Abajo, Spain': [abroad], 'nominatim:Valencia, Spain': [abroad] };
    expect(await one('Valencia de Abajo, Spain')).toEqual({ text: 'Valencia de Abajo, Spain', why: 'unknown' });
    // The list of cities knows the one they mean.
    expect((await one('Valencia, Spain')).place).toMatchObject({ countryCode: 'ES' });
  });

  it('reads a state as a state: Atlanta, Georgia is not in the Caucasus', async () => {
    answers['nominatim:Atlanta, Georgia'] = [osm({ name: 'Atlanta', cc: 'us', lat: 33.75, lng: -84.39, around: { state: 'Georgia', country: 'United States' }, tags: { ele: '320' } })];
    answers['nominatim:Tbilisi, Georgia'] = [osm({ name: 'Tbilisi', cc: 'ge', lat: 41.69, lng: 44.8, around: { country: 'Georgia' }, tags: { ele: '451' } })];
    expect((await one('Atlanta, Georgia')).place).toMatchObject({ countryCode: 'US', currency: 'USD', tz: 'America/New_York' });
    expect((await one('Tbilisi, Georgia')).place).toMatchObject({ countryCode: 'GE', currency: 'GEL' });
    expect(asked[0].searchParams.has('countrycodes')).toBe(false);
  });

  it('refuses a whole country or a large region, but not a small one', async () => {
    answers['nominatim:Japan'] = [osm({ name: 'Japan', cc: 'jp', lat: 36, lng: 138, type: 'country', rank: 4, across: 10, importance: 0.9 })];
    answers['nominatim:Tuscany, Italy'] = [
      osm({ name: 'Tuscany', cc: 'it', lat: 43.4, lng: 11.1, type: 'state', rank: 8, across: 1.2, importance: 0.75 }),
      osm({ name: 'Toscana', cc: 'it', lat: 45, lng: 9, type: 'hamlet', rank: 20, importance: 0.1 })
    ];
    answers['nominatim:Monaco'] = [osm({ name: 'Monaco', cc: 'mc', lat: 43.73, lng: 7.42, type: 'country', rank: 4, across: 0.03, tags: { ele: '7' } })];
    expect((await one('Japan')).why).toBe('wide');
    expect((await one('Tuscany, Italy')).why).toBe('wide');
    expect((await one('Monaco')).place).toMatchObject({ countryCode: 'MC', currency: 'EUR' });
  });

  it('gives a territory its own money', async () => {
    answers['nominatim:Hong Kong'] = [osm({ name: 'Hong Kong', cc: 'cn', lat: 22.28, lng: 114.16, type: 'state', rank: 8, across: 0.3, around: { country: 'China', 'ISO3166-2-lvl3': 'CN-HK' }, tags: { ele: '7' } })];
    expect((await one('Hong Kong')).place).toMatchObject({ country: 'Hong Kong', countryCode: 'HK', currency: 'HKD', tz: 'Asia/Hong_Kong' });
  });

  it('lets the other stops decide between two towns of one name, but not against a famous one', async () => {
    const jose = [osm({ name: 'San Jose', cc: 'us', lat: 37.34, lng: -121.89, importance: 0.7 }), osm({ name: 'San José', cc: 'cr', lat: 9.93, lng: -84.08, importance: 0.62, tags: { ele: '1161' } })];
    const rome = [osm({ name: 'Rome', cc: 'it', lat: 41.89, lng: 12.48, importance: 0.88, tags: { ele: '21' } }), osm({ name: 'Rome', cc: 'fr', lat: 46, lng: 4, importance: 0.1, type: 'hamlet', rank: 20 })];
    answers = {
      'nominatim:San Jose': jose, 'nominatim:Rome': rome, 'nominatim:Monteverde, Costa Rica': [osm({ name: 'Monteverde', cc: 'cr', lat: 10.3, lng: -84.8, tags: { ele: '1330' } })],
      'nominatim:Paris, France': [osm({ name: 'Paris', cc: 'fr', lat: 48.86, lng: 2.35, importance: 0.9, tags: { ele: '35' } })]
    };
    expect((await findPlaces(['San Jose', 'Monteverde, Costa Rica']))[0][0].place).toMatchObject({ name: 'San José', countryCode: 'CR' });
    expect((await findPlaces(['Rome', 'Paris, France']))[0][0].place).toMatchObject({ countryCode: 'IT' });
  });

  it('turns to the backup, which must agree on the country', async () => {
    answers['nominatim:Cusco, Peru'] = 'down';
    answers['nominatim:Fairfax, VA'] = 'down';
    answers['customer-geocoding-api:Cusco'] = { results: [{ id: 3941584, name: 'Cusco', latitude: -13.52264, longitude: -71.96734, elevation: 3312, feature_code: 'PPLA', country_code: 'PE', admin1: 'Cusco', timezone: 'America/Lima', population: 312140, country: 'Peru' }] };
    answers['customer-geocoding-api:Fairfax'] = {
      results: [
        { name: 'Fairfax', latitude: 37.98, longitude: -122.59, feature_code: 'PPL', country_code: 'US', admin1: 'California', population: 7_600, country: 'United States' },
        { name: 'Fairfax', latitude: 38.846, longitude: -77.306, feature_code: 'PPLA2', country_code: 'US', admin1: 'Virginia', population: 24_000, country: 'United States' }
      ]
    };
    const [[cusco], [fairfax]] = await findPlaces(['Cusco, Peru', 'Fairfax, VA']);
    expect(cusco.place).toMatchObject({ countryCode: 'PE', elevationM: 3312, tz: 'America/Lima' });
    expect(fairfax.place).toMatchObject({ lat: 38.846, countryCode: 'US' });
  });

  it('without a key asks no backup, places the cities of our own list all the same, and says of the rest that it could not look', async () => {
    vi.stubEnv('OPEN_METEO_API_KEY', '');
    answers = { 'nominatim:Lima, Peru': 'down', 'nominatim:Pisac, Peru': 'down' };
    expect((await one('Lima, Peru')).place).toMatchObject({ name: 'Lima', countryCode: 'PE' });
    expect((await one('Pisac, Peru')).why).toBe('offline');
    expect((await one('Xyzzyville, Peru')).why).toBe('unknown');
    expect(asked.map((u) => u.hostname).filter((h) => /open-meteo/.test(h))).toEqual([]);
  });

  const portland = (state: string, lat: number, lng: number, population: number) => ({ name: 'Portland', latitude: lat, longitude: lng, feature_code: 'PPL', country_code: 'US', admin1: state, population, country: 'United States' });
  const OREGON = portland('Oregon', 45.52, -122.68, 650_000);
  const MAINE = portland('Maine', 43.66, -70.26, 68_000);

  it('holds the backup to the state that was written, and never settles for the larger town of the name', async () => {
    // Salem in New Hampshire is in no list of ours, so only the map and its backup can say where it is.
    const salem = (state: string, lat: number, lng: number, population: number) => ({ ...portland(state, lat, lng, population), name: 'Salem' });
    answers = {
      'nominatim:Portland, Maine, USA': 'down', 'customer-geocoding-api:Portland': { results: [OREGON, MAINE] },
      'nominatim:Salem, New Hampshire, USA': 'down', 'customer-geocoding-api:Salem': { results: [salem('Oregon', 44.94, -123.04, 175_000), salem('Massachusetts', 42.52, -70.9, 43_000)] }
    };
    expect((await one('Portland, Maine, USA')).place).toMatchObject({ name: 'Portland', region: 'Maine', countryCode: 'US' });
    expect(Math.round((await one('Portland, Maine, USA')).place!.lat)).toBe(44);
    // None of its answers is the one they wrote: that is "could not check", not another Salem.
    expect(await one('Salem, New Hampshire, USA')).toEqual({ text: 'Salem, New Hampshire, USA', why: 'offline' });
  });

  it('says so when the backup could not check all that was written', async () => {
    answers = { 'nominatim:Cambridge, Waterloo Region, Canada': 'down', 'customer-geocoding-api:Cambridge': { results: [{ name: 'Cambridge', latitude: 43.36, longitude: -80.31, feature_code: 'PPL', country_code: 'CA', admin1: 'Ontario', population: 120_000, country: 'Canada' }] } };
    expect(await one('Cambridge, Waterloo Region, Canada')).toMatchObject({ unsure: 'Ontario, Canada', place: { name: 'Cambridge', region: 'Ontario' } });
  });

  it('keeps the state beside the town where the country alone does not say which one it is', async () => {
    const town = (state: string, lat: number, lng: number) => osm({ name: 'Portland', cc: 'us', lat, lng, around: { state, country: 'United States' }, tags: { ele: '20' } });
    answers = { 'nominatim:Portland, Maine': [town('Maine', 43.66, -70.26)], 'nominatim:Portland, Oregon': [town('Oregon', 45.52, -122.68)], 'nominatim:Cusco, Peru': [CUSCO] };
    expect((await one('Portland, Maine')).place).toMatchObject({ name: 'Portland', region: 'Maine', country: 'United States' });
    expect((await one('Portland, Oregon')).place).toMatchObject({ name: 'Portland', region: 'Oregon' });
    expect((await one('Cusco, Peru')).place).not.toHaveProperty('region');
  });

  it('a home written as an address or a postcode is the town it is in, never the door', async () => {
    const around = { house_number: '12', road: 'Main Street', city: 'Fairfax', county: 'Fairfax County', state: 'Virginia', postcode: '22030', country: 'United States' };
    const door = osm({ name: '', cc: 'us', lat: 38.846224, lng: -77.306373, type: 'house', kind: 'house', category: 'place', rank: 30, importance: 0.0001, around, tags: { ele: '100' } });
    const code = osm({ name: '22030', cc: 'us', lat: 38.846224, lng: -77.306373, type: 'postcode', kind: 'postcode', category: 'place', rank: 21, importance: 0.12, around, tags: { ele: '100' } });
    answers = { 'nominatim:12 Main Street, Fairfax, VA, USA': [door], 'nominatim:22030, USA': [code], 'nominatim:Xyzzy, Peru': [osm({ name: 'Xyzzy', cc: 'pe', lat: -12.123456, lng: -77.01, type: 'road', kind: 'residential', category: 'highway', rank: 26, importance: 0.05, around: { road: 'Xyzzy', city: 'Lima', country: 'Peru' } })] };
    for (const text of ['12 Main Street, Fairfax, VA, USA', '22030, USA']) {
      const { place } = await one(text);
      expect(place, text).toMatchObject({ name: 'Fairfax', region: 'Virginia', lat: 38.85, lng: -77.31 });
      expect(JSON.stringify(place), text).not.toMatch(/Main Street|22030/);
    }
    // A street that shares the name of what they wrote is not the place they mean.
    expect((await one('Xyzzy, Peru')).why).toBe('unknown');
  });

  it('tells "not found" from "could not ask"', async () => {
    expect((await one('Xyzzyville, Peru')).why).toBe('unknown');
    answers = { 'nominatim:Pisac, Peru': 'down', 'customer-geocoding-api:Pisac': 'down' };
    expect((await one('Pisac, Peru')).why).toBe('offline');
  });

  it('knows a listed city when no map answers, and does not wait long for one that is slow', async () => {
    answers = { 'nominatim:Lima, Peru': 'down', 'customer-geocoding-api:Lima': 'down' };
    expect((await one('Lima, Peru')).place).toMatchObject({ name: 'Lima', countryCode: 'PE', airport: { iata: 'LIM' } });
    __resetPlaces();
    __resetProviderUsage();
    answers = { 'customer-geocoding-api:Quito': { results: [{ name: 'Quito', latitude: -0.23, longitude: -78.52, elevation: 2854, feature_code: 'PPLC', country_code: 'EC', population: 1_399_814, country: 'Ecuador' }] } };
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (u: string, init?: RequestInit) => (String(u).includes('nominatim') ? new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(init.signal!.reason))) : real(u)));
    const began = Date.now();
    let at = 0;
    const found = findNow(['Quito, Ecuador']).then((r) => ((at = Date.now()), r));
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await found)[0][0].place).toMatchObject({ name: 'Quito', elevationM: 2854, tz: 'America/Guayaquil' });
    expect(at - began).toBeLessThanOrEqual(3_700);
  });

  it('asks first for the places only the map knows, and does not queue for cities it can place itself', async () => {
    answers = { 'nominatim:Machu Picchu, Peru': [MACHU] };
    const began = Date.now();
    let at = 0;
    const found = findNow(['Lima, Peru', 'Quito, Ecuador', 'La Paz, Bolivia', 'Bogota, Colombia', 'Machu Picchu, Peru']).then((r) => ((at = Date.now()), r));
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await found).map((g) => g[0].place?.name)).toEqual(['Lima', 'Quito', 'La Paz', 'Bogotá', 'Machu Picchu']);
    expect(asked.find((u) => u.hostname.startsWith('nominatim'))?.searchParams.get('q')).toBe('Machu Picchu, Peru');
    expect(at - began).toBeLessThanOrEqual(3_700);
  });

  it('takes the country in any language, and shows a name in another script as the map writes it', async () => {
    answers = {
      'nominatim:京都, 日本': [osm({ name: 'Kyoto', cc: 'jp', lat: 35.01, lng: 135.77, tags: { ele: '56' } })],
      'nominatim:Florencia, Italia': [osm({ name: 'Florence', cc: 'it', lat: 43.77, lng: 11.26, tags: { ele: '50' } })]
    };
    expect((await one('京都, 日本')).place).toMatchObject({ name: 'Kyoto', key: 'kyoto', countryCode: 'JP' });
    expect((await one('Florencia, Italia')).place).toMatchObject({ countryCode: 'IT' });
    expect(asked.filter((u) => u.hostname.startsWith('nominatim')).map((u) => u.searchParams.get('countrycodes'))).toEqual(['jp', 'it']);
  });

  it('asks Wikidata for a height the map does not have, and goes on without one', async () => {
    answers = {
      'nominatim:Puno, Peru': [osm({ name: 'Puno', cc: 'pe', lat: -15.84, lng: -70.02, tags: { wikidata: 'Q205112' } })],
      'nominatim:Denver, Colorado': [osm({ name: 'Denver', cc: 'us', lat: 39.74, lng: -104.98, around: { state: 'Colorado' }, tags: { wikidata: 'Q16554' } })],
      'www:Q205112': { claims: { P2044: [{ rank: 'normal', mainsnak: { snaktype: 'value', datavalue: { value: { amount: '+3827', unit: 'http://www.wikidata.org/entity/Q11573' }, type: 'quantity' } } }] } },
      'www:Q16554': 'down'
    };
    const [[puno], [denver]] = await findPlaces(['Puno, Peru', 'Denver, Colorado']);
    expect(puno.place?.elevationM).toBe(3827);
    expect(denver.place).toBeDefined();
    expect(denver.place?.elevationM).toBeUndefined();
  });
});

describe('countries', () => {
  it('reads the ways people write a country', () => {
    expect(['USA', 'the Netherlands', 'Turkey', 'Türkiye', 'England', "Côte d'Ivoire", 'South Korea', 'Bosnia and Herzegovina', 'Vietnam', 'UAE'].map(countryCodeOf)).toEqual(['US', 'NL', 'TR', 'TR', 'GB', 'CI', 'KR', 'BA', 'VN', 'AE']);
    expect(countryCodeOf('Virginia')).toBeNull();
    expect(countryName('pe')).toBe('Peru');
    expect(countryName('zz-')).toBeUndefined();
  });
  it('knows only real currencies', () => {
    const real = new Set(Intl.supportedValuesOf('currency'));
    for (const cc of ['PE', 'US', 'JP', 'HR', 'BG', 'IN', 'CH', 'GB', 'VN', 'MA']) expect(real.has(currencyOfCountry(cc)!)).toBe(true);
    expect([currencyOfCountry('HR'), currencyOfCountry('BG'), currencyOfCountry('LI'), currencyOfCountry('AQ')]).toEqual(['EUR', 'EUR', 'CHF', undefined]);
  });
});

describe('hoursBetween', () => {
  it('follows the clock changes of both places', () => {
    expect(hoursBetween('America/New_York', 'Europe/London', '2027-01-15')).toBe(5);
    expect(hoursBetween('America/New_York', 'Europe/London', '2027-03-20')).toBe(4);
    expect(hoursBetween('America/New_York', 'Asia/Kolkata', '2027-01-15')).toBe(10.5);
    expect(hoursBetween(undefined, 'Asia/Kolkata', '2027-01-15')).toBeNull();
    expect(hoursBetween('Nowhere/None', 'Asia/Kolkata', '2027-01-15')).toBeNull();
  });
  it('is quiet about a point without a zone', () => {
    expect(placeAt({ name: 'Home', lat: 38.9, lng: -77.3, countryCode: 'us', key: 'home' })).toMatchObject({ key: 'home', currency: 'USD', airport: { iata: 'IAD' } });
  });
});
