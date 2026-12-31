// @vitest-environment node
// The whole specialist with a pretend web: search results, pages, the map and the model that copies are all fixtures.
// The map answers in the Overpass shape (wiki.openstreetmap.org/wiki/Overpass_API), the hotel service in LiteAPI's
// v3.0 one (docs.liteapi.travel). Places, prices and guests are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyTripBoard, type TripBrief, type TripPlace } from '../../../../../shared/trip/types.js';
import { __resetProviderUsage } from '../../../lib/providerUsage.js';
import { __resetLiteapi } from '../../../lib/travel/liteapi.js';
import { __resetOverpass } from '../../../lib/travel/overpass.js';
import { __resetSerpapi } from '../../../lib/travel/serpapi.js';
import { __resetWikimedia } from '../../../lib/travel/wikimedia.js';
import { __resetGuides } from '../../../lib/travel/wikivoyage.js';
import { checkBoard, sourceKeysIn } from '../check.js';
import type { TripEnv, TripPatch } from '../contract.js';
import { createTripEnvs } from '../env.js';
import { monthOfPrice, needsOf, nightsAt, staysJob } from './stays.js';

const cusco: TripPlace = { key: 'cusco', name: 'Cusco', country: 'Peru', countryCode: 'PE', lat: -13.517, lng: -71.979, currency: 'PEN', elevationM: 3_399 };
const lima: TripPlace = { key: 'lima', name: 'Lima', country: 'Peru', countryCode: 'PE', lat: -12.046, lng: -77.043, currency: 'PEN' };
const brief = (over: Partial<TripBrief> = {}): TripBrief => ({
  title: 'Cusco', stops: [cusco], windowFrom: '2027-05-01', windowTo: '2027-07-31', nights: 4, adults: 2, diet: ['eggless'], pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [], ...over
});
const when = { start: '2027-05-10', nights: 4 };

const PAGES: Record<string, { title: string; text: string }> = {
  'https://guide.example/cusco-hotels': {
    title: 'The 12 best hotels in Cusco',
    text: `1. Sample Patio Hotel
In San Blas. Double rooms from US$95 a night. Guests rate it 8.7/10 (1,204 reviews). They serve a vegan breakfast on request. The courtyard is quiet, but the hot water is slow in the morning. There is oxygen at the front desk.
2. Ghost Lodge
Rooms from US$60 a night. The garden is lovely.
3. Twin House
Beds are good.`
  },
  'https://www.tripadvisor.com/Hotel_Review-ghost': { title: 'Ghost Lodge, Cusco', text: 'Ghost Lodge has thin walls and a noisy bar next door.' },
  'https://prices.example/cusco': { title: 'Average hotel price in Cusco by month', text: 'What a hotel room in Cusco costs per night: May US$80, June US$120, July US$130. A flight in August costs US$700.' }
};
const search = async (q: string) => {
  const urls = /by month/.test(q) ? ['https://prices.example/cusco'] : /Ghost/.test(q) ? ['https://www.tripadvisor.com/Hotel_Review-ghost'] : /^best/.test(q) && /Cusco/.test(q) ? ['https://guide.example/cusco-hotels'] : [];
  return { results: urls.map((url) => ({ url, title: PAGES[url].title, snippet: '' })), provider: 'test', status: urls.length ? 'ok' : 'empty' } as never;
};
/** Copies what is asked for off the page it is shown, and slips in what a careless reader would. */
const ask = async (_system: string, user: string): Promise<string> => {
  const items: object[] = [];
  if (user.includes('costs a night on average')) {
    items.push(
      { page: 1, month: 'May', words: 'US$80', quote: 'What a hotel room in Cusco costs per night: May US$80, June US$120' },
      { page: 1, month: 'June', words: 'US$120', quote: 'May US$80, June US$120, July US$130' },
      { page: 1, month: 'August', words: 'US$700', quote: 'A flight in August costs US$700.' },
      { page: 1, month: 'July', words: 'US$120', quote: 'June US$120, July US$130' }
    );
  } else if (user.includes('Ghost Lodge has thin walls')) {
    items.push({ page: 1, place: 'Ghost Lodge', kind: 'complaint', words: 'thin walls and a noisy bar next door', quote: 'Ghost Lodge has thin walls and a noisy bar next door.' });
  } else if (user.includes('Sample Patio Hotel')) {
    items.push(
      { page: 1, place: 'Sample Patio Hotel', kind: 'price', words: 'US$95 a night', quote: 'Double rooms from US$95 a night.' },
      { page: 1, place: 'Sample Patio Hotel', kind: 'rating', words: '8.7/10', quote: 'Guests rate it 8.7/10 (1,204 reviews).' },
      { page: 1, place: 'Sample Patio Hotel', kind: 'area', words: 'San Blas', quote: 'In San Blas. Double rooms' },
      { page: 1, place: 'Sample Patio Hotel', kind: 'liked', words: 'The courtyard is quiet', quote: 'The courtyard is quiet, but the hot water is slow in the morning.' },
      { page: 1, place: 'Sample Patio Hotel', kind: 'complaint', words: 'the hot water is slow in the morning', quote: 'The courtyard is quiet, but the hot water is slow in the morning.' },
      // The neighbour's price, and one that is nowhere on the page.
      { page: 1, place: 'Twin House', kind: 'price', words: 'US$60 a night', quote: 'Rooms from US$60 a night.' },
      { page: 1, place: 'Twin House', kind: 'price', words: 'US$20 a night', quote: 'Twin House from US$20 a night.' },
      { page: 1, place: 'Twin House', kind: 'liked', words: 'Beds are good', quote: 'Beds are good.' },
      { page: 1, place: 'Ghost Lodge', kind: 'price', words: 'US$60 a night', quote: 'Rooms from US$60 a night.' },
      { page: 1, place: 'Ghost Lodge', kind: 'liked', words: 'The garden is lovely', quote: 'The garden is lovely.' }
    );
  }
  return JSON.stringify({ items });
};

const map = {
  elements: [
    { type: 'way', id: 7, center: { lat: -13.514, lon: -71.973 }, tags: { tourism: 'hotel', name: 'Sample Patio', stars: '3', website: 'https://patio.example/' } },
    { type: 'node', id: 8, lat: -13.52, lon: -71.98, tags: { tourism: 'guest_house', name: 'Twin House' } },
    { type: 'node', id: 9, lat: -13.55, lon: -71.9, tags: { tourism: 'hostel', name: 'Twin House' } }
  ]
};
let mapAnswer: () => Response;
let guideText = '';
let hosts: string[];
let service: (url: URL) => unknown;
let bodies: { occupancies: unknown }[];
const envFor = (b: TripBrief, find: typeof search = search): { env: TripEnv; searches(): number } => {
  const envs = createTripEnvs({ brief: b, when, today: '2026-12-30', ask, signal: new AbortController().signal, search: find as never, readPage: (async (url: string) => PAGES[url]?.text ?? null) as never });
  return { env: envs.envFor('st', new AbortController().signal), searches: envs.searches };
};

/** The board's own gate: what it drops, and how many sources the section takes. */
const checked = (b: TripBrief, env: TripEnv, patch: TripPatch) => {
  const sources = env.book.only(sourceKeysIn(patch));
  const { dropped } = checkBoard({ ...emptyTripBoard(b, { tripId: 't', runId: 'r', asOf: '2026-12-30T00:00:00Z' }), ...patch, sources });
  return { dropped, sources: sources.length };
};

beforeEach(() => {
  [__resetProviderUsage, __resetOverpass, __resetLiteapi, __resetSerpapi, __resetGuides, __resetWikimedia].forEach((reset) => reset());
  hosts = [];
  bodies = [];
  guideText = '';
  service = () => ({});
  mapAnswer = () => new Response(JSON.stringify(map));
  vi.stubGlobal('fetch', async (u: string, init?: RequestInit) => {
    const url = new URL(u);
    hosts.push(url.host);
    if (url.pathname.endsWith('/hotels/rates')) bodies.push(JSON.parse(String(init?.body)));
    if (/liteapi|serpapi/.test(url.host)) return new Response(JSON.stringify(service(url)));
    if (/overpass|mail\.ru/.test(url.host)) return mapAnswer();
    if (/wikivoyage/.test(url.host) && guideText) {
      const [title, ...rest] = (url.searchParams.get('titles') ?? '').split('|');
      const page = { pageid: 1, ns: 0, title, coordinates: [{ lat: -13.517, lon: -71.979 }], revisions: [{ timestamp: '2026-10-01T00:00:00Z', slots: { main: { contentmodel: 'wikitext', content: guideText } } }] };
      return new Response(JSON.stringify({ query: { pages: [page, ...rest.map((t) => ({ title: t, missing: true }))] } }), { headers: { 'content-type': 'application/json' } });
    }
    throw new Error(`nobody at ${url.host}`);
  });
});
afterEach(() => {
  delete process.env.LITEAPI_API_KEY;
  delete process.env.SERPAPI_API_KEY;
  vi.unstubAllGlobals();
});

describe('places to stay, from pages and the map', () => {
  it('keeps real hotels with their own figures, both sides, and where they stand', async () => {
    const { env, searches } = envFor(brief());
    const { patch, state, note } = await staysJob.run(env);
    const [patio, ...rest] = patch.stays!;
    expect(patio).toMatchObject({
      name: 'Sample Patio Hotel', placeKey: 'cusco', area: 'San Blas', kind: '3 star hotel', lat: -13.514, lng: -71.973,
      price: { low: 95, currency: 'USD', per: 'night', basis: 'reported', covers: 'a double room, taxes not stated' },
      rating: { value: 8.7, outOf: 10, count: 1204, platform: 'guide.example' }
    });
    expect(patio.note).toBeUndefined();
    expect(patio.pros[0].text).toBe('The courtyard is quiet');
    expect(patio.cons[0].text).toBe('The hot water is slow in the morning');
    // Why it suits them, in the page's words: no eggs, and a town at 3,400 metres.
    expect(patio.fits!.map((f) => f.text)).toEqual(['They serve a vegan breakfast on request.', 'There is oxygen at the front desk.']);
    expect(patio.links.map((l) => l.provider)).toEqual(['patio.example', 'Booking.com', 'Google Maps', 'OpenStreetMap']);
    expect(patio.links[1].template).toContain('checkin={depart}&checkout={return}');

    // The price of the hotel above was given to Twin House, and one was made up: neither is shown.
    const twin = rest.find((s) => s.name === 'Twin House')!;
    expect(twin.price).toBeUndefined();
    expect(twin.lat).toBeUndefined();
    expect(twin.note).toContain('several places with this name');
    const ghost = rest.find((s) => s.name === 'Ghost Lodge')!;
    expect(ghost.note).toContain('not found on the map');
    // The second look found what is wrong with it.
    expect(ghost.cons[0].text).toBe('Thin walls and a noisy bar next door');

    expect(state).toBe('ready');
    expect(note).toContain('1 of 3 found on the map');
    expect(searches()).toBeLessThanOrEqual(4);
    const src = [...patch.stays!.flatMap((s) => [...s.src, ...s.pros.flatMap((p) => p.src), ...s.cons.flatMap((p) => p.src), ...(s.price?.src ?? [])])];
    expect(src.length).toBeGreaterThan(0);
    for (const k of src) expect(env.book.get(k)?.url).toMatch(/^https:/);
    // Nothing is dropped at the gate, and four facts off one page are one source.
    expect(checked(brief(), env, patch)).toEqual({ dropped: [], sources: 6 });
    expect(patch.stays![0].price!.src).toEqual(patch.stays![0].rating!.src);
    expect(env.book.get(patch.stays![0].price!.src[0])!.snippet).toContain('Double rooms from US$95 a night.');
  });

  it('gives a month its price only when the words tie them together', async () => {
    const { patch } = await staysJob.run(envFor(brief()).env);
    expect(patch.monthPrices!.map((p) => [p.month, p.low, p.currency, p.what])).toEqual([['05', 80, 'USD', 'stay'], ['06', 120, 'USD', 'stay']]);
    expect(patch.monthPrices![0].covers).toContain('Cusco');
    expect(patch.gaps!.map((g) => g.key)).toEqual(['gap-stays-prices']);
  });

  it('the map does not answer: the hotels stay, and say so', async () => {
    mapAnswer = () => new Response('', { status: 504 });
    const { patch } = await staysJob.run(envFor(brief()).env);
    expect(patch.stays!.length).toBe(3);
    expect(patch.stays!.every((s) => s.note?.startsWith('The map did not answer'))).toBe(true);
  });

  it('nobody could be asked is not the same as nothing there', async () => {
    const down = (async () => ({ results: [], provider: 'none', status: 'error' })) as never;
    const none = (async () => ({ results: [], provider: 'test', status: 'ok' })) as never;
    const a = await staysJob.run(envFor(brief(), down).env);
    expect(a).toMatchObject({ state: 'none', note: 'Places to stay could not be checked just now.' });
    expect(a.patch.gaps![0].text).toContain('could not be checked');
    expect(a.patch.gaps![0].links[0].provider).toBe('Booking.com');
    const b = await staysJob.run(envFor(brief(), none).env);
    expect(b.patch.gaps![0].text).toContain('No page that could be read');
  });

  it('several stops: each has its own list, and a gap opens on the days of that stop', async () => {
    const two = brief({ stops: [{ ...cusco, nights: 3 }, { ...lima, nights: 1 }] });
    const { patch, state } = await staysJob.run(envFor(two).env);
    expect(new Set(patch.stays!.map((s) => s.placeKey))).toEqual(new Set(['cusco']));
    expect(state).toBe('partial');
    const gap = patch.gaps!.find((g) => g.key === 'gap-stays-lima')!;
    expect(gap.links[0].template).toContain('checkin={day3}&checkout={day4}');
  });

  it('everything hangs: it still ends in its own time, with what it has', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')))));
      const from = Date.now();
      let took = 0;
      const run = staysJob.run(envFor(brief(), (() => new Promise(() => undefined)) as never).env).then((r) => ((took = Date.now() - from), r));
      for (let i = 0; i < 40 && !took; i += 1) await vi.advanceTimersByTimeAsync(1_000);
      expect(took).toBeLessThan(staysJob.ms);
      expect((await run).state).toBe('none');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('places to stay, from a hotel service', () => {
  const answers = (url: URL): unknown =>
    url.pathname.endsWith('/rates')
      ? {
          data: ['a', 'b', 'c'].map((id, i) => ({ hotelId: id, roomTypes: [{ rates: [{ name: 'Double', boardName: 'Breakfast Included', retailRate: { suggestedSellingPrice: [{ amount: 400 + i * 40, currency: 'USD' }] } }] }] })),
          hotels: ['a', 'b', 'c'].map((id, i) => ({ id, name: `Live ${id.toUpperCase()} Hotel`, rating: 9 - i, reviewCount: 500, latitude: -13.51, longitude: -71.97, main_photo: 'https://img.example/1.jpg' }))
        }
      : url.pathname.endsWith('/reviews')
        ? { data: [{ pros: 'Tea is free and the beds are warm.', cons: '', source: 'Booking.com', date: '2026-10-02' }] }
        : { data: { id: 'a', name: 'Live A Hotel', hotelFacilities: ['Oxygen on request'], sentiment_analysis: { pros: ['Warm rooms'], cons: ['Small lift'] } } };

  it('says what is paid at the hotel on top of the price', async () => {
    process.env.LITEAPI_API_KEY = 'prod_abc';
    let currency = 'USD';
    service = (url) => {
      const a = answers(url) as { data: { roomTypes: { rates: { retailRate: Record<string, unknown> }[] }[] }[] };
      if (url.pathname.endsWith('/rates')) a.data[0].roomTypes[0].rates[0].retailRate.taxesAndFees = [{ included: false, description: 'Resort fee', amount: 80, currency }];
      return a;
    };
    const first = async () => (await staysJob.run(envFor(brief()).env)).patch.stays!.find((s) => s.name === 'Live A Hotel')!.price;
    expect(await first()).toMatchObject({ low: 120, covers: expect.stringContaining('taxes included, USD 80 of the whole stay is paid at the hotel (resort fee)') });
    currency = 'EUR';
    __resetLiteapi();
    expect(await first()).toMatchObject({ low: 100, covers: expect.stringContaining('taxes included, plus EUR 80 for the stay to pay at the hotel (resort fee)') });
  });

  it('says so when the service does not say whether a tax is in the price, and claims nothing when it says nothing', async () => {
    process.env.LITEAPI_API_KEY = 'prod_abc';
    let list: unknown;
    service = (url) => {
      const a = answers(url) as { data: { roomTypes: { rates: { retailRate: Record<string, unknown> }[] }[] }[] };
      if (url.pathname.endsWith('/rates')) a.data[0].roomTypes[0].rates[0].retailRate.taxesAndFees = list;
      return a;
    };
    const first = async (sent: unknown) => {
      list = sent;
      __resetLiteapi();
      return (await staysJob.run(envFor(brief()).env)).patch.stays!.find((s) => s.name === 'Live A Hotel')!.price;
    };
    expect(await first([{ description: 'City tax', amount: 80, currency: 'USD' }])).toMatchObject({ low: 120, covers: expect.stringContaining('about, because USD 80 for the stay (city tax) is counted on top and may already be in the price') });
    expect(await first([{ description: 'City tax', amount: 80, currency: 'EUR' }])).toMatchObject({ low: 100, covers: expect.stringContaining('about, because EUR 80 for the stay (city tax) may come on top') });
    expect(await first([{ included: true, description: 'VAT', amount: 80, currency: 'USD' }])).toMatchObject({ low: 100, covers: expect.stringContaining('taxes included') });
    expect(await first(undefined)).toMatchObject({ low: 100, covers: expect.stringContaining('taxes not stated') });
    expect(await first([{ included: false, description: 'City tax', amount: 8, currency: 'EUR' }, { included: false, description: 'Resort fee', amount: 80, currency: 'USD' }])).toMatchObject({
      low: 120, covers: expect.stringMatching(/USD 80 of the whole stay is paid at the hotel \(resort fee\), plus EUR 8 for the stay to pay at the hotel \(city tax\)/)
    });
  });

  it('live prices for the dates come first, and nobody reads pages for them', async () => {
    process.env.LITEAPI_API_KEY = 'prod_abc';
    service = answers;
    const { env } = envFor(brief());
    const { patch, note } = await staysJob.run(env);
    expect(patch.stays![0]).toMatchObject({
      name: 'Live A Hotel', price: { low: 100, currency: 'USD', basis: 'live', per: 'night', when: '2027-05-10', covers: 'one room for 2 adults, average over 4 nights, taxes not stated, breakfast included' },
      rating: { value: 9, outOf: 10, count: 500 }
    });
    expect(patch.stays![0].pros.map((p) => p.text)).toEqual(['Warm rooms', '"Tea is free and the beds are warm."', ].map((t, i) => (i ? `${t}, a guest on Booking.com` : t)));
    expect(patch.stays![0].cons[0].text).toBe('Small lift');
    expect(patch.stays![0].fits![0].text).toBe('Oxygen on request');
    expect(env.book.get(patch.stays![0].price!.src[0])?.snippet).toContain('USD 400 for 4 nights from 2027-05-10');
    expect(patch.gaps!.some((g) => g.key === 'gap-stays-prices')).toBe(false);
    expect(note).toContain('live prices');
    expect(checked(brief(), env, patch).dropped).toEqual([]);
    expect(hosts.some((h) => h.includes('overpass'))).toBe(false);
  });

  it('counts the children in the room when each has an age and one room holds them all', async () => {
    process.env.LITEAPI_API_KEY = 'prod_abc';
    service = answers;
    const price = async (people: Partial<TripBrief>) => {
      __resetLiteapi();
      const { env } = envFor(brief(people));
      const { price: p } = (await staysJob.run(env)).patch.stays![0];
      return { sent: bodies[bodies.length - 1].occupancies, covers: p!.covers, said: env.book.get(p!.src[0])!.snippet };
    };
    const family = await price({ adults: 2, children: 2, childAges: [4, 9] });
    expect(family.sent).toEqual([{ adults: 2, children: [4, 9] }]);
    expect(family.covers).toMatch(/^one room for 2 adults and 2 children aged 4 and 9, average over 4 nights/);
    expect(family.covers).not.toContain('not counted');
    expect(family.said).toContain('2 adults and 2 children aged 4 and 9');
    const unknown = await price({ adults: 2, children: 2 });
    expect(unknown.sent).toEqual([{ adults: 2, children: [] }]);
    expect(unknown.covers).toMatch(/^one room for 2 adults, .*children not counted/);
    // Six people need two rooms, and nobody knows who would sleep in which.
    const large = await price({ adults: 3, children: 3, childAges: [4, 9, 12] });
    expect(large.sent).toEqual([{ adults: 3, children: [] }]);
    expect(large.covers).toContain('children not counted');
    const key = (people: Partial<TripBrief>) => staysJob.key(brief(people), when);
    expect(key({ children: 2, childAges: [4, 9] })).not.toBe(key({ children: 2 }));
  });

  it('a sandbox key is never used for people', async () => {
    process.env.LITEAPI_API_KEY = 'sand_abc';
    const { patch } = await staysJob.run(envFor(brief()).env);
    expect(hosts.some((h) => h.includes('liteapi'))).toBe(false);
    expect(patch.stays!.some((s) => s.price?.basis === 'live')).toBe(false);
  });

  it('Google Hotels: what guests talk about counts only when they lean one way', async () => {
    process.env.SERPAPI_API_KEY = 'serp';
    service = () => ({
      properties: [1, 2, 3].map((n) => ({
        name: `Google ${n} House`, gps_coordinates: { latitude: -13.51, longitude: -71.97 }, overall_rating: 4.5, reviews: 100 * n, rate_per_night: { extracted_lowest: 90, extracted_before_taxes_fees: 80 },
        reviews_breakdown: [{ name: 'Sleep', total_mentioned: 60, positive: 10, negative: 45 }, { name: 'Service', total_mentioned: 50, positive: 45, negative: 3 }, { name: 'Bar', total_mentioned: 40, positive: 20, negative: 14 }]
      }))
    });
    const { patch } = await staysJob.run(envFor(brief()).env);
    expect(patch.stays![0].pros.map((p) => p.text)).toEqual(['Service: liked in 45 of 50 mentions']);
    expect(patch.stays![0].cons.map((p) => p.text)).toEqual(['Sleep: a complaint in 45 of 60 mentions', 'Bar: a complaint in 14 of 40 mentions']);
    expect(patch.stays![0].price).toMatchObject({ basis: 'live', covers: 'one room for 2 adults, taxes included' });
  });
});

describe('small parts', () => {
  it('the nights of each stop', () => {
    const b = brief({ stops: [{ ...cusco, nights: 3 }, { ...lima, nights: 2 }] });
    expect(nightsAt(b, { start: '2027-05-10', nights: 5 }, 1)).toEqual({ start: '2027-05-13', nights: 2 });
    expect(nightsAt(brief(), when, 0)).toEqual(when);
  });
  it('the month a price belongs to', () => {
    expect(monthOfPrice('Rooms cost $85 in January and $90 in February', '$90')).toBe(2);
    expect(monthOfPrice('January: $85. February: $90', '$90')).toBe(2);
    expect(monthOfPrice('June to August costs $140', '$140')).toBeNull();
    expect(monthOfPrice('In June 40 hotels ask $140', '$140')).toBeNull();
  });
  it('a need is met only by words that say yes', () => {
    const [near] = needsOf(brief({ diet: [], prefer: ['train'], stops: [lima] }), lima);
    expect(near('It is five minutes from the train station')).toBe(true);
    expect(near('It is not near the station')).toBe(false);
    const [eggs] = needsOf(brief({ stops: [lima] }), lima);
    expect(eggs('Breakfast can be made without eggs')).toBe(true);
    expect(eggs('There are no vegan options at breakfast')).toBe(false);
  });
  it('the answer is shared only between trips that ask the same thing', () => {
    expect(staysJob.key(brief(), when)).toBe(staysJob.key(brief(), { start: '2027-06-01', nights: 4 }));
    process.env.LITEAPI_API_KEY = 'prod_abc';
    expect(staysJob.key(brief(), when)).not.toBe(staysJob.key(brief(), { start: '2027-06-01', nights: 4 }));
    expect(staysJob.key(brief(), when)).not.toContain('prod_abc');
  });
});

describe('a wheelchair', () => {
  const withDoor = (wheelchair: string) => () => new Response(JSON.stringify({ elements: map.elements.map((e) => (e.id === 7 ? { ...e, tags: { ...e.tags, wheelchair } } : e)) }));
  const patio = async (interests: string[]) => (await staysJob.run(envFor(brief({ interests })).env)).patch.stays!;
  it('shows what the map says about the door, only to those who asked', async () => {
    mapAnswer = withDoor('yes');
    expect((await patio(['wheelchair access'])).find((s) => s.name.startsWith('Sample Patio'))!.pros[0].text).toBe('The map marks it as open to wheelchairs');
    expect(JSON.stringify(await patio(['food']))).not.toContain('wheelchairs');
  });
  it('puts a hotel they cannot enter behind the others', async () => {
    mapAnswer = withDoor('no');
    const stays = await patio(['wheelchair access']);
    expect(stays[0].name).not.toContain('Sample Patio');
    expect(stays.find((s) => s.name.startsWith('Sample Patio'))!.cons[0].text).toBe('The map marks it as not open to wheelchairs');
  });
});

describe('the travel guide, where nothing else named a place', () => {
  const text = `'''Cusco''' is a city in Peru.
==Sleep==
===Budget===
* {{sleep | name=Old Yard Hostel | lat=-13.516 | long=-71.978 | price=US$15 | lastedit=2026-03-02 | content=Dorms around a yard. Hot water in the evening only.}}
* {{sleep | name=Far Away Inn | lat=-12.1 | long=-77.0 | content=In another town.}}
===Mid-range===
* {{sleep | name=Hill House | lat=-13.514 | long=-71.975 | price=US$60 | lastedit=2015-03-02 | content=Rooms with a view over the roofs.}}
===Splurge===
* {{sleep | name=Closed Palace | lat=-13.514 | long=-71.975 | content=Permanently closed.}}
`;
  it('fills the stop, says that no guest was read, and keeps old prices out', async () => {
    guideText = text;
    const { env } = envFor(brief(), async () => ({ results: [], provider: 'test', status: 'empty' }) as never);
    const { patch, note } = await staysJob.run(env);
    expect(patch.stays!.map((s) => [s.name, s.price?.low])).toEqual([['Old Yard Hostel', 15], ['Hill House', undefined]]);
    expect(patch.stays![0].note).toBe('The travel guide says: Dorms around a yard. No guest reviews of it were read.');
    expect(env.book.get(patch.stays![0].src[0])).toMatchObject({ credit: 'Wikivoyage, CC BY-SA 4.0' });
    expect(note).toContain('ook 2 places from the travel guide');
    expect(patch.gaps!.some((g) => g.key === 'gap-stays-cusco')).toBe(false);
    expect(checked(brief(), env, patch).dropped).toEqual([]);
  });
});
