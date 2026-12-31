// The ground specialist with every service replaced. Answers of the services have the shape their clients return
// (tested on their own in lib/travel); pages are short made-up texts in the style of operator sites, airport pages and
// travel guides. Facts go through the real pull, so words that are not on the page are refused here too. No figure is
// a real fare.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripBrief, TripLeg, TripPlace } from '../../../../../shared/trip/types.js';
import { SourceBook } from '../book.js';
import type { TripEnv, TripJobResult } from '../contract.js';
import { createPull, type PullDoc } from '../pull.js';

const svc = vi.hoisted(() => ({ key: false, googleTransit: vi.fn(), googleDrive: vi.fn(), roadTimes: vi.fn(), ferries: vi.fn(), fetchGuide: vi.fn() }));
vi.mock('../../../lib/travel/googleRoutes.js', async (real) => ({
  ...(await real<typeof import('../../../lib/travel/googleRoutes.js')>()),
  hasGoogleRoutes: () => svc.key, googleTransit: svc.googleTransit, googleDrive: svc.googleDrive
}));
vi.mock('../../../lib/travel/osrm.js', async (real) => ({ ...(await real<typeof import('../../../lib/travel/osrm.js')>()), roadTimes: svc.roadTimes }));
vi.mock('../../../lib/travel/ferryhopper.js', async (real) => ({ ...(await real<typeof import('../../../lib/travel/ferryhopper.js')>()), ferries: svc.ferries }));
vi.mock('../../../lib/travel/wikivoyage.js', async (real) => ({ ...(await real<typeof import('../../../lib/travel/wikivoyage.js')>()), fetchGuide: svc.fetchGuide }));

const { groundJob, planMoves, planSearches } = await import('./ground.js');

const place = (key: string, name: string, country: string, countryCode: string, currency: string, tz: string, lat: number, lng: number, iata?: string, nights?: number): TripPlace => ({
  key, name, country, countryCode, currency, tz, lat, lng, ...(iata ? { airport: { iata, name: iata === 'IAD' ? 'Washington Dulles International Airport' : iata === 'CUZ' ? 'Cusco International Airport' : `${name} Airport`, km: 5 } } : {}), ...(nights ? { nights } : {})
});
const fairfax = place('home', 'Fairfax', 'United States', 'US', 'USD', 'America/New_York', 38.8462, -77.3064, 'IAD');
const cusco = place('cusco', 'Cusco', 'Peru', 'PE', 'PEN', 'America/Lima', -13.5167, -71.9786, 'CUZ', 3);
const aguas = place('aguas', 'Aguas Calientes', 'Peru', 'PE', 'PEN', 'America/Lima', -13.1547, -72.5254, 'CUZ', 2);
const athens = place('athens', 'Athens', 'Greece', 'GR', 'EUR', 'Europe/Athens', 37.9755, 23.7348, 'ATH', 3);
const naxos = place('naxos', 'Naxos', 'Greece', 'GR', 'EUR', 'Europe/Athens', 37.1036, 25.3767, undefined, 3);
const tokyo = place('tokyo', 'Tokyo', 'Japan', 'JP', 'JPY', 'Asia/Tokyo', 35.6812, 139.7671, 'HND', 4);
const kyoto = place('kyoto', 'Kyoto', 'Japan', 'JP', 'JPY', 'Asia/Tokyo', 35.0116, 135.7681, 'KIX', 3);
const boston = place('boston', 'Boston', 'United States', 'US', 'USD', 'America/New_York', 42.3601, -71.0589, 'BOS', 3);
const newYork = place('nyc', 'New York', 'United States', 'US', 'USD', 'America/New_York', 40.7128, -74.006, 'JFK');

const brief = (over: Partial<TripBrief> = {}): TripBrief => ({
  title: 'T', origin: fairfax, stops: [cusco, aguas], windowFrom: '2027-02-01', windowTo: '2027-08-31', nights: 5, adults: 2, diet: [], pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [], ...over
});

/** A small model that copies well: each item is offered on every page that holds its quote. */
type Item = Record<string, string>;
const copier = (items: Item[]) => async (_system: string, user: string): Promise<string> => {
  const pages = [...user.matchAll(/<page number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/page>/g)];
  return JSON.stringify({ items: pages.flatMap(([, n, text]) => items.filter((i) => text.includes(i.quote)).map((i) => ({ page: Number(n), ...i }))) });
};
const makeEnv = (b: TripBrief, o: { pages?: [RegExp, PullDoc[]][]; items?: Item[]; status?: 'ok' | 'empty' | 'error'; start?: string; signal?: AbortSignal; research?: TripEnv['research'] } = {}) => {
  const book = new SourceBook('g', () => new Date('2026-12-30T12:00:00Z'));
  const research = vi.fn(o.research ?? (async (q: string) => ({ docs: (o.pages ?? []).filter(([re]) => re.test(q)).flatMap(([, d]) => d), status: o.status ?? ('ok' as const) })));
  const env: TripEnv = {
    brief: b, when: { start: o.start ?? '2027-02-08', nights: b.nights }, today: '2026-12-30', book, signal: o.signal ?? new AbortController().signal,
    search: async () => ({ results: [], status: 'empty' }), read: async () => null, research, pull: createPull(copier(o.items ?? []), book)
  };
  return { env, research, book };
};
const guide = (title: string, sections: Record<string, string>) => ({ url: `https://en.wikivoyage.org/wiki/${title.replace(/ /g, '_')}`, title, sections, listings: [], revisedAt: '2026-09-01T00:00:00Z' });
const legOf = (r: TripJobResult, key: string): TripLeg => {
  const leg = r.patch.legs!.find((l) => l.key === key);
  if (!leg) throw new Error(`${key} is not among ${r.patch.legs!.map((l) => l.key).join(', ')}`);
  return leg;
};
const words = (points: { text: string }[]) => points.map((p) => p.text);
/** Every fact on the board must lead to a source that exists and shows its words. */
const checkSources = (r: TripJobResult, book: SourceBook) => {
  const all = r.patch.legs!.flatMap((l) => l.options.flatMap((x) => [x.src, ...x.pros.map((p) => p.src), ...x.cons.map((c) => c.src), ...(x.price ? [x.price.src] : [])]));
  expect(all.length).toBeGreaterThan(0);
  for (const src of all) {
    expect(src.length).toBeGreaterThan(0);
    src.forEach((k) => expect(book.get(k)?.snippet).toBeTruthy());
  }
  for (const l of [...r.patch.legs!.flatMap((x) => x.options.flatMap((y) => y.links)), ...r.patch.gaps!.flatMap((g) => g.links)]) expect(l.template).toMatch(/^https:\/\//);
};

beforeEach(() => {
  svc.key = false;
  [svc.googleTransit, svc.googleDrive, svc.roadTimes, svc.ferries, svc.fetchGuide].forEach((f) => f.mockReset());
  svc.roadTimes.mockImplementation(async (_m: string, pairs: unknown[]) => pairs.map(() => null));
  svc.ferries.mockResolvedValue({ state: 'no-port' });
  svc.fetchGuide.mockResolvedValue(null);
  svc.googleTransit.mockResolvedValue(null);
  svc.googleDrive.mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe('which moves', () => {
  const shape = (b: TripBrief) => planMoves(b).map((m) => `${m.kind} ${m.from.iata ?? m.from.key} ${m.to.iata ?? m.to.key}${m.backOf ? ' (back)' : ''}`);

  it('covers home to the airport, in from the airport, stop to stop and the way back', () => {
    expect(shape(brief())).toEqual(['local home IAD', 'local CUZ cusco', 'between cusco aguas', 'between aguas cusco (back)']);
  });
  it('goes by land where flying is not worth it', () => {
    expect(shape(brief({ origin: { ...boston, key: 'home' }, stops: [place('salem', 'Salem', 'United States', 'US', 'USD', 'America/New_York', 42.52, -70.9, 'BOS', 2)] }))).toEqual(['main home salem']);
  });
  it('looks at both between 250 and 900 km, and only at land for someone who will not fly', () => {
    const b = brief({ origin: { ...newYork, key: 'home' }, stops: [boston] });
    expect(shape(b)).toEqual(['main home boston', 'local home JFK', 'local BOS boston']);
    expect(shape({ ...b, refuse: ['flight'] })).toEqual(['main home boston']);
  });
  it('still says how to get in from the airport when nobody said where they start', () => {
    expect(shape(brief({ origin: undefined, stops: [cusco] }))).toEqual(['local CUZ cusco']);
  });
  it('asks nothing for a trip with no places', async () => {
    const { env, research } = makeEnv(brief({ stops: [] }));
    expect((await groundJob.run(env)).state).toBe('none');
    expect(research).not.toHaveBeenCalled();
  });
});

describe('which searches', () => {
  it('asks the longest move first, and in two ways when there is room', () => {
    const asks = planSearches(planMoves(brief()), brief());
    expect(asks.map((a) => a.query)).toEqual([
      'Cusco, Peru to Aguas Calientes, Peru train bus ferry official timetable fare',
      'Cusco International Airport CUZ to Cusco, Peru city centre taxi fare official train bus',
      'Fairfax, United States to Washington Dulles International Airport IAD taxi fare train bus official',
      'how to get from Cusco, Peru to Aguas Calientes, Peru price time'
    ]);
  });
  it('never asks more than five times, however many stops', async () => {
    const stops = [athens, naxos, cusco, aguas, tokyo, kyoto, boston].map((s, i) => ({ ...s, key: `${s.key}${i}` }));
    const { env, research } = makeEnv(brief({ stops, nights: 21 }));
    await groundJob.run(env);
    expect(research.mock.calls.length).toBe(5);
  });
  it('asks only for what they like and leaves out what they refuse', () => {
    const [a] = planSearches(planMoves(brief()), { prefer: ['train'] });
    expect(a.query).toContain('Peru train official');
    expect(planSearches(planMoves(brief()), { refuse: ['bus'] })[0].query).toContain('train ferry');
  });
});

// Made-up pages in the style of an operator, a blog, an airport and a guide.
const operator: PullDoc = {
  url: 'https://www.perurail.com/trains/expedition', title: 'Expedition train',
  text: 'PeruRail Expedition runs from Ollantaytambo to Machu Picchu Pueblo in 1 h 45 min.\nPeruRail Expedition one way tickets from Ollantaytambo to Machu Picchu Pueblo start at US$ 64.\nPeruRail runs 8 trains a day from Ollantaytambo to Machu Picchu Pueblo.\nMany guests start in Cusco.'
};
const blog: PullDoc = {
  url: 'https://trips.example.com/machu-picchu', title: 'From Cusco to Machu Picchu Pueblo',
  text: 'PeruRail from Ollantaytambo to Machu Picchu Pueblo costs about US$ 120 one way in high season.\nThe Inca Rail bimodal service from Cusco to Machu Picchu Pueblo takes 4 hours and costs US$ 90 each way.\nInca Rail service from Cusco sells out weeks ahead in July, so book early.\nBuses from Lima to Paracas cost US$ 20.'
};
const aguasGuide = guide('Aguas Calientes', {
  Intro: 'Aguas Calientes, also officially called Machu Picchu Pueblo, is a town in Peru.',
  'Get in': 'There is no road to Aguas Calientes. From Cusco, take a train.',
  'Get around': 'The town is small and you can walk everywhere in town.'
});
const items: Item[] = [
  { mode: 'train', operator: 'PeruRail', from: 'Ollantaytambo', to: 'Machu Picchu Pueblo', time: '1 h 45 min', price: '', quote: 'PeruRail Expedition runs from Ollantaytambo to Machu Picchu Pueblo in 1 h 45 min' },
  { mode: 'train', operator: 'PeruRail', from: 'Ollantaytambo', to: 'Machu Picchu Pueblo', time: '', price: 'US$ 64', quote: 'PeruRail Expedition one way tickets from Ollantaytambo to Machu Picchu Pueblo start at US$ 64' },
  { mode: 'train', operator: 'PeruRail', from: 'Ollantaytambo', to: 'Machu Picchu Pueblo', runs: '8 trains a day', quote: 'PeruRail runs 8 trains a day from Ollantaytambo to Machu Picchu Pueblo' },
  { mode: 'train', operator: 'PeruRail', from: 'Ollantaytambo', to: 'Machu Picchu Pueblo', price: 'US$ 120', quote: 'PeruRail from Ollantaytambo to Machu Picchu Pueblo costs about US$ 120 one way in high season' },
  { mode: 'train', operator: 'Inca Rail', from: 'Cusco', to: 'Machu Picchu Pueblo', time: '4 hours', price: 'US$ 90', quote: 'The Inca Rail bimodal service from Cusco to Machu Picchu Pueblo takes 4 hours and costs US$ 90 each way' },
  { mode: 'train', operator: 'Inca Rail', from: 'Cusco', to: '', note: 'sells out weeks ahead in July', tone: 'bad', quote: 'Inca Rail service from Cusco sells out weeks ahead in July, so book early' },
  // Another journey on the same page, and a price the model made up.
  { mode: 'bus', operator: 'Buses', from: 'Lima', to: 'Paracas', price: 'US$ 20', quote: 'Buses from Lima to Paracas cost US$ 20' },
  { mode: 'train', operator: 'Inca Rail', from: 'Cusco', to: 'Machu Picchu Pueblo', price: 'US$ 55', quote: 'The Inca Rail bimodal service from Cusco to Machu Picchu Pueblo takes 4 hours' },
  { mode: 'walk', operator: 'walk', note: 'you can walk everywhere in town', tone: 'good', quote: 'The town is small and you can walk everywhere in town' }
];

describe('Cusco to Aguas Calientes, read off pages', () => {
  const read = async (b = brief()) => {
    svc.fetchGuide.mockImplementation(async (p: { name: string }) => (p.name === 'Aguas Calientes' ? aguasGuide : null));
    const made = makeEnv(b, { pages: [[/^Cusco, Peru to Aguas/, [operator]], [/^how to get from Cusco/, [blog]]], items });
    return { ...made, r: await groundJob.run(made.env) };
  };

  it('puts the services side by side with times, fares and who said it', async () => {
    const { r, book } = await read();
    const leg = legOf(r, 'ground-cusco-aguas');
    expect(leg).toMatchObject({ kind: 'between', from: 'cusco', to: 'aguas', fromName: 'Cusco', toName: 'Aguas Calientes' });
    expect(leg.options.map((o) => o.name)).toEqual(['Inca Rail', 'PeruRail from Ollantaytambo']);
    const [inca, peru] = leg.options;
    expect(inca).toMatchObject({ mode: 'train', minutes: 240, minutesBasis: 'reported', price: { low: 90, currency: 'USD', per: 'person', basis: 'reported', covers: 'one way' } });
    expect(words(inca.cons)).toEqual(['Sells out weeks ahead in July']);
    expect(book.get(inca.price!.src[0])).toMatchObject({ site: 'trips.example.com' });
    // The operator's own fare stands; the far dearer one is said, not averaged in.
    expect(peru).toMatchObject({ minutes: 105, minutesBasis: 'published', runs: '8 trains a day', price: { low: 64, currency: 'USD', basis: 'published', covers: 'one way' } });
    expect(peru.price!.high).toBeUndefined();
    expect(words(peru.cons)).toEqual(['Starts in Ollantaytambo: getting there is separate', 'Other pages say 120 USD']);
    expect(peru.links[0]).toMatchObject({ label: 'Operator page', provider: 'PeruRail', template: operator.url });
    expect(peru.links.map((l) => l.provider)).toContain('Rome2Rio');
    checkSources(r, book);
  });

  it('shows no drive where no road goes', async () => {
    const { r } = await read();
    expect(svc.roadTimes.mock.calls.some(([mode]) => mode === 'drive')).toBe(true);
    expect(legOf(r, 'ground-cusco-aguas').options.some((o) => o.mode === 'car')).toBe(false);
  });

  it('gives the way back from the same pages and says the figures are for the other direction', async () => {
    const { r } = await read();
    const [inca] = legOf(r, 'ground-aguas-cusco').options;
    expect(inca).toMatchObject({ name: 'Inca Rail', minutes: 240, minutesBasis: 'estimate', price: { low: 90, basis: 'estimate', how: 'The fare read for the other direction.' } });
    expect(words(inca.cons)).toContain('The time and fare were read for the other direction');
  });

  it('lists getting around inside the town, and a gap where no guide could be read', async () => {
    const { r } = await read();
    expect(legOf(r, 'ground-in-aguas')).toMatchObject({ kind: 'local', from: 'aguas', to: 'aguas', options: [{ mode: 'walk', name: 'Walk', pros: [{ text: 'You can walk everywhere in town' }] }] });
    expect(r.patch.gaps!.find((g) => g.key === 'ground-in-cusco-gap')!.text).toBe('No guide could be read about getting around Cusco.');
    expect(r.state).toBe('partial');
  });

  it('does not call a guide unread that was read and names no way', async () => {
    svc.fetchGuide.mockImplementation(async (p: { name: string }) => (p.name === 'Cusco' ? guide('Cusco', { Intro: 'Cusco is a city in Peru.', 'Get around': 'The centre is hilly and the air is thin, so take the first day slowly.' }) : null));
    const { env } = makeEnv(brief(), { items: [] });
    const text = (r: Awaited<ReturnType<typeof groundJob.run>>, town: string) => r.patch.gaps!.find((g) => g.key === `ground-in-${town}-gap`)!.text;
    const r = await groundJob.run(env);
    expect(text(r, 'cusco')).toBe('The guide to Cusco was read, but it names no way of getting around clearly enough to show.');
    expect(text(r, 'aguas')).toBe('No guide could be read about getting around Aguas Calientes.');
    // The one who reads the pages did not answer: then nobody knows what the guide names.
    const silent = makeEnv(brief());
    silent.env.pull = createPull(async () => null, silent.book);
    expect(text(await groundJob.run(silent.env), 'cusco')).toBe('No guide could be read about getting around Cusco.');
  });

  it('puts what they like first and leaves out what they refuse', async () => {
    svc.roadTimes.mockImplementation(async (m: string, pairs: unknown[]) => pairs.map(() => (m === 'drive' ? { minutes: 300, km: 200, offKm: 0 } : null)));
    const liked = legOf((await read(brief({ prefer: ['car'] }))).r, 'ground-cusco-aguas');
    expect(liked.options[0]).toMatchObject({ mode: 'car', name: 'Drive', minutes: 300, minutesBasis: 'estimate', km: 200 });
    const { r } = await read(brief({ refuse: ['train'] }));
    expect(legOf(r, 'ground-cusco-aguas').options.map((o) => o.mode)).toEqual(['car']);
    expect(r.patch.gaps!.find((g) => g.key === 'ground-cusco-aguas-gap')!.text).toBe('Nothing read names a train, bus, boat or taxi from Cusco to Aguas Calientes.');
  });
});

describe('taxis', () => {
  const county: PullDoc = {
    url: 'https://www.examplecounty.gov/taxi-rates', title: 'Taxi rates in Fairfax and at Dulles airport',
    text: 'A taxi from Fairfax to Washington Dulles International Airport runs on the meter.\nThe taxi meter starts at $3.50 and then costs $2.16 per mile.\nTaxi drivers add a $1.50 fee for each extra person.'
  };
  const meter: Item[] = [
    { mode: 'taxi', operator: 'taxi', start: '$3.50', each: '$2.16 per mile', quote: 'The taxi meter starts at $3.50 and then costs $2.16 per mile' },
    { mode: 'taxi', operator: 'Taxi', price: '$1.50', quote: 'Taxi drivers add a $1.50 fee for each extra person' }
  ];
  const road = () => svc.roadTimes.mockImplementation(async (m: string, pairs: unknown[]) => pairs.map(() => (m === 'drive' ? { minutes: 30, km: 27.7, offKm: 0 } : null)));

  it('works a fare out from a published tariff and the road, and says so', async () => {
    road();
    const { env, book } = makeEnv(brief(), { pages: [[/^Fairfax/, [county]]], items: meter });
    const r = await groundJob.run(env);
    const [taxi] = legOf(r, 'ground-home-iad').options;
    // 27.7 km is 17.2 miles: 3.50 + 17.2 x 2.16.
    expect(taxi).toMatchObject({ mode: 'taxi', name: 'Taxi', minutes: 30, minutesBasis: 'estimate', km: 27.7, price: { low: 40.65, currency: 'USD', per: 'ride', basis: 'estimate', covers: 'one way, by the meter' } });
    expect(taxi.price!.how).toBe('3.50 USD to start plus 2.16 USD a mile for 17.2 miles by road, from the tariff on examplecounty.gov. Waiting, tolls and tips are not counted.');
    expect(taxi.price!.src.length).toBe(2);
    expect(words(taxi.pros)).toEqual(['By the meter: 3.50 USD to start, then 2.16 USD a mile']);
    expect(taxi.links.map((l) => l.provider)).toEqual(['Google Maps', 'Uber', 'Lyft']);
    checkSources(r, book);
  });
  it('gives no fare without a tariff, and a gap that names the pair', async () => {
    road();
    const { env } = makeEnv(brief(), { pages: [[/^Fairfax/, [{ ...county, text: 'A taxi from Fairfax to Washington Dulles International Airport is easy to find at any hour.' }]]], items: [{ mode: 'taxi', operator: 'taxi', note: 'easy to find at any hour', tone: 'good', quote: 'A taxi from Fairfax to Washington Dulles International Airport is easy to find at any hour' }] });
    const r = await groundJob.run(env);
    expect(legOf(r, 'ground-home-iad').options.find((o) => o.mode === 'taxi')!.price).toBeUndefined();
    const gap = r.patch.gaps!.find((g) => g.key === 'ground-home-iad-gap')!;
    expect(gap.text).toBe('No published fare was found from Fairfax to Washington Dulles International Airport (IAD).');
    // The apps that say what a ride costs come first.
    expect(gap.links.map((l) => l.provider)).toEqual(['Uber', 'Lyft', 'Omio', 'Rome2Rio', 'Google Maps']);
  });
  it('keeps the tariff in words when the road is not known', async () => {
    const { env } = makeEnv(brief(), { pages: [[/^Fairfax/, [county]]], items: meter });
    const [taxi] = legOf(await groundJob.run(env), 'ground-home-iad').options;
    expect(taxi.price).toBeUndefined();
    expect(words(taxi.pros)[0]).toContain('2.16 USD a mile');
  });
  it('refuses a fare in a currency nobody pays there, and any fare for a ride app', async () => {
    road();
    const page: PullDoc = { url: 'https://airport-taxi-guide.example.com/iad', title: 'Fairfax to Dulles airport taxi', text: 'A taxi from Fairfax to Dulles airport costs £45 on average.\nUber from Fairfax to Dulles airport costs about $38 today.' };
    const { env } = makeEnv(brief(), {
      pages: [[/^Fairfax/, [page]]],
      items: [
        { mode: 'taxi', operator: 'taxi', from: 'Fairfax', to: 'Dulles airport', price: '£45', quote: 'A taxi from Fairfax to Dulles airport costs £45 on average' },
        { mode: 'rideshare', operator: 'Uber', from: 'Fairfax', to: 'Dulles airport', price: '$38', quote: 'Uber from Fairfax to Dulles airport costs about $38 today' }
      ]
    });
    const { options } = legOf(await groundJob.run(env), 'ground-home-iad');
    expect(options.every((o) => !o.price)).toBe(true);
    expect(options.find((o) => o.mode === 'rideshare')!.links.map((l) => l.provider)).toEqual(['Uber', 'Lyft']);
  });
});

describe('landing', () => {
  const road = () => svc.roadTimes.mockImplementation(async (m: string, pairs: unknown[]) => pairs.map(() => (m === 'drive' ? { minutes: 15, km: 6.1, offKm: 0 } : null)));
  const airportPage = (line: string): PullDoc => ({ url: 'https://www.cuzairport.example.gov/transport', title: 'Cusco airport to the city centre', text: `The airport bus goes from Cusco International Airport to Cusco for 10 soles.\n${line}` });
  const bus: Item = { mode: 'bus', operator: 'Airport bus', from: 'Cusco International Airport', to: 'Cusco', price: '10 soles', quote: 'The airport bus goes from Cusco International Airport to Cusco for 10 soles' };

  it('always has a taxi or a ride into town, with the apps, and says when no fare is published', async () => {
    road();
    const { env, book } = makeEnv(brief());
    const r = await groundJob.run(env);
    const [option] = legOf(r, 'ground-cuz-cusco').options;
    expect(option).toMatchObject({ mode: 'car', name: 'By road: taxi, ride or hire car', minutes: 15, km: 6.1, minutesBasis: 'estimate' });
    expect(option.price).toBeUndefined();
    expect(option.links.map((l) => l.provider)).toContain('Uber');
    const gap = r.patch.gaps!.find((g) => g.key === 'ground-cuz-cusco-gap')!;
    expect(gap).toMatchObject({ placeKey: 'cusco' });
    expect(gap.text).toMatch(/^(Nothing read names|Trains, buses|No published)/);
    expect(gap.links[0].provider).toBe('Uber');
    checkSources(r, book);
  });
  it('names only the ways they did not rule out', async () => {
    road();
    const name = async (refuse: TripBrief['refuse']) => legOf(await groundJob.run(makeEnv(brief({ refuse })).env), 'ground-cuz-cusco').options[0]?.name;
    expect(await name(['rideshare'])).toBe('By road: taxi or hire car');
    expect(await name(['rideshare', 'car'])).toBe('By road: taxi');
  });
  it('says so when no page tells how late public transport runs, and not when one does', async () => {
    road();
    const at = async (line: string, more: Item[] = []) => {
      const { env } = makeEnv(brief(), { pages: [[/^Cusco International Airport/, [airportPage(line)]]], items: [bus, ...more] });
      return (await groundJob.run(env)).patch.gaps!.find((g) => g.key === 'ground-cuz-cusco-gap')!.text;
    };
    expect(await at('Taxis wait outside.')).toBe('No page says how long it takes by bus from Cusco International Airport (CUZ) to Cusco. No published taxi fare was found either. Nothing read says how late the trains and buses run. If you land late, check first or plan on a taxi or a ride.');
    const night: Item = { mode: 'bus', operator: 'Airport bus', from: 'Cusco International Airport', to: 'Cusco', runs: 'every 20 minutes until 11 pm', quote: 'The airport bus runs from Cusco International Airport to Cusco every 20 minutes until 11 pm' };
    expect(await at('The airport bus runs from Cusco International Airport to Cusco every 20 minutes until 11 pm.', [night])).not.toContain('how late');
  });
});

describe('Google Routes', () => {
  const ride = { mode: 'train' as const, minutes: 215, line: 'Regional 171', agency: 'Example Rail', agencyUrl: 'https://rail.example.org/' };
  const b = brief({ origin: { ...newYork, key: 'home' }, stops: [boston], nights: 3, refuse: ['flight'] });
  beforeEach(() => {
    svc.key = true;
    svc.googleTransit.mockResolvedValue([{ minutes: 260, rides: [ride], fare: { amount: 49, currency: 'USD' } }, { minutes: 270, rides: [ride] }]);
    svc.googleDrive.mockResolvedValue({ minutes: 230, km: 346, offKm: 0 });
  });

  it('is live for a day inside its window, and credited', async () => {
    const { env, book } = makeEnv(b);
    const r = await groundJob.run(env);
    const [train, car] = legOf(r, 'ground-home-boston').options;
    expect(train).toMatchObject({ name: 'Example Rail Regional 171', minutes: 260, minutesBasis: 'live', stops: 0, price: { low: 49, currency: 'USD', basis: 'live', covers: 'one way', when: '2027-02-08' } });
    expect(train.links[0]).toMatchObject({ label: 'Operator site', provider: 'Example Rail', template: 'https://rail.example.org/' });
    expect(car).toMatchObject({ mode: 'car', minutes: 230, km: 346, minutesBasis: 'estimate' });
    for (const o of [train, car]) o.src.forEach((k) => expect(book.get(k)?.credit).toBe('Google Maps'));
    expect(svc.googleTransit.mock.calls[0][2].toISOString()).toBe('2027-02-08T14:00:00.000Z');
    // Google gave the drive, so the free routing service is left alone.
    expect(svc.roadTimes.mock.calls.filter(([m, pairs]) => m === 'drive' && pairs.length)).toEqual([]);
    checkSources(r, book);
  });
  it('is a typical schedule, and says so, for a day further away', async () => {
    const { env } = makeEnv(b, { start: '2027-07-15' });
    const [train] = legOf(await groundJob.run(env), 'ground-home-boston').options;
    expect(train.minutesBasis).toBe('reported');
    expect(train.price!.basis).toBe('reported');
    expect(words(train.cons)).toEqual(['Typical schedule, read for Thu 1 Apr 2027']);
    // A fare that is the same any day is not "not your dates".
    expect(train.price!.when).toBeUndefined();
  });
  it('says how often it runs only for the hours it was asked about', async () => {
    svc.googleTransit.mockResolvedValue([{ minutes: 260, rides: [{ ...ride, everyMinutes: 10 }] }]);
    const train = legOf(await groundJob.run(makeEnv(b).env), 'ground-home-boston').options.find((o) => o.mode === 'train');
    expect(train?.runs).toBe('Every 10 minutes in the morning');
  });
  it('is not asked for public transport inside Japan', async () => {
    const { env } = makeEnv(brief({ origin: undefined, stops: [tokyo, kyoto], nights: 7 }));
    await groundJob.run(env);
    expect(svc.googleTransit).not.toHaveBeenCalled();
    expect(svc.googleDrive).toHaveBeenCalled();
  });
  it('is not asked at all without a key', async () => {
    svc.key = false;
    const { env } = makeEnv(b);
    const r = await groundJob.run(env);
    expect(svc.googleTransit).not.toHaveBeenCalled();
    expect(svc.googleDrive).not.toHaveBeenCalled();
    expect(JSON.stringify(r)).not.toMatch(/key is|not set|API/);
  });
});

describe('ferries', () => {
  const b = brief({ origin: undefined, stops: [athens, naxos], nights: 6 });
  const sail = (operator: string, minutes: number, euros: number, departs: string) => ({
    operator, fromPort: 'Piraeus, Athens', toPort: 'Naxos', departs: `2027-02-11T${departs}`, arrives: '2027-02-11T12:30', minutes, changes: 0, euros, link: 'https://www.ferryhopper.com/en/booking/results?itinerary=PIR,JNX&dates=20270211'
  });

  it('shows each operator with its sailings that day and the price of a seat', async () => {
    svc.ferries.mockImplementation(async (from: { name: string }) => (from.name === 'Athens' ? { state: 'ok', sailings: [sail('Slow Line', 330, 41, '07:00'), sail('Slow Line', 340, 45, '17:30'), sail('Fast Line', 210, 79, '07:15')] } : { state: 'ok', sailings: [] }));
    const { env, book } = makeEnv(b);
    const r = await groundJob.run(env);
    expect(svc.ferries.mock.calls[0][2]).toBe('2027-02-11');
    const { options } = legOf(r, 'ground-athens-naxos');
    expect(options.map((o) => o.name)).toEqual(['Fast Line', 'Slow Line']);
    expect(options[1]).toMatchObject({ minutes: 330, minutesBasis: 'live', runs: '2 sailings on Thu 11 Feb 2027', price: { low: 41, high: 45, currency: 'EUR', per: 'person', basis: 'live', when: '2027-02-11' } });
    expect(words(options[0].pros)).toEqual(['Fastest of these']);
    expect(words(options[1].pros)).toEqual(['Lowest fare of these']);
    expect(options[0].links[0]).toMatchObject({ label: 'Book this ferry', provider: 'Ferryhopper', note: 'Opens on Thu 11 Feb 2027.' });
    checkSources(r, book);
  });
  it('says that no ferry is on sale yet, and does not ask for someone who refuses boats', async () => {
    svc.ferries.mockResolvedValue({ state: 'ok', sailings: [] });
    const { env } = makeEnv(b);
    expect((await groundJob.run(env)).patch.gaps!.find((g) => g.key === 'ground-athens-naxos-gap')!.text).toBe('Nothing read names a train, bus, boat or taxi from Athens to Naxos. No ferry is on sale for that day yet.');
    svc.ferries.mockClear();
    await groundJob.run(makeEnv({ ...b, refuse: ['ferry'] }).env);
    expect(svc.ferries).not.toHaveBeenCalled();
  });
});

describe('a ferry a page names on a day without a sailing', () => {
  const page: PullDoc = { url: 'https://islands.example.com/naxos', title: 'Athens to Naxos by ferry', text: 'The Blue Line ferry from Athens to Naxos takes 5 hours and costs 40 EUR.' };
  const items: Item[] = [{ mode: 'ferry', operator: 'Blue Line', from: 'Athens', to: 'Naxos', time: '5 hours', price: '40 EUR', quote: 'The Blue Line ferry from Athens to Naxos takes 5 hours and costs 40 EUR' }];
  it('says that nobody sells one that day, on the boat itself and as a gap', async () => {
    svc.ferries.mockResolvedValue({ state: 'ok', sailings: [] });
    const { env, book } = makeEnv(brief({ origin: undefined, stops: [athens, naxos], nights: 6 }), { pages: [[/Athens, Greece to Naxos/, [page]]], items });
    const r = await groundJob.run(env);
    const [boat] = legOf(r, 'ground-athens-naxos').options;
    expect(boat).toMatchObject({ mode: 'ferry', name: 'Blue Line', offSale: true });
    expect(words(boat.cons)[0]).toBe('No sailing is on sale for Thu 11 Feb 2027. What is said here is from a guide, not a timetable');
    const gap = r.patch.gaps!.find((g) => g.key === 'ground-athens-naxos-gap')!;
    expect(gap.text).toContain('No ferry from Athens to Naxos is on sale for that day.');
    expect(gap.links.length).toBeGreaterThan(0);
    expect(r.state).toBe('partial');
    checkSources(r, book);
  });
});

describe('when little can be read', () => {
  it('says "could not be checked" when nobody could be asked', async () => {
    const { env } = makeEnv(brief(), { status: 'error' });
    const r = await groundJob.run(env);
    expect(r.state).toBe('none');
    const gap = r.patch.gaps!.find((g) => g.key === 'ground-cusco-aguas-gap')!;
    expect(gap.text).toBe('Trains, buses and taxis from Cusco to Aguas Calientes could not be checked just now.');
    // Omio does not sell Peru, so it is not offered there.
    expect(gap.links.map((l) => l.provider)).toEqual(['Rome2Rio', 'Google Maps']);
  });
  it('says the same thing once for many journeys between towns, and keeps each airport beside its town', async () => {
    const names = ['Oruro', 'Potosi', 'Sucre', 'Tarija', 'Uyuni'];
    const stops = names.map((n, i) => place(n.toLowerCase(), n, 'Bolivia', 'BO', 'BOB', 'America/La_Paz', -18 - i, -66));
    const { patch } = await groundJob.run(makeEnv(brief({ stops, nights: 10 })).env);
    const between = patch.gaps!.filter((g) => g.text.includes('Oruro to Potosi'));
    expect(between).toHaveLength(1);
    expect(between[0].text).toBe('Nothing read names a train, bus, boat or taxi for these journeys: Oruro to Potosi; Potosi to Sucre; Sucre to Tarija; Tarija to Uyuni.');
    expect(between[0].links.map((l) => l.label)).toEqual(['Oruro to Potosi', 'Potosi to Sucre', 'Sucre to Tarija', 'Tarija to Uyuni']);
    expect(patch.gaps!.some((g) => g.placeKey === 'oruro')).toBe(true);
  });
  it('tells someone who will not fly that the far side of the world is left open', async () => {
    const gapOf = async (b: TripBrief) => (await groundJob.run(makeEnv(b).env)).patch.gaps!.find((g) => g.key === 'ground-no-fly-gap');
    expect((await gapOf(brief({ refuse: ['flight'] })))!.text).toMatch(/^You said no flights, and Fairfax to Cusco is about 5,\d{3} km in a straight line\. No way there or back is on this board, so plan that part first\.$/);
    expect(await gapOf(brief())).toBeUndefined();
  });
  it('hands over what it has before its time is up', async () => {
    vi.useFakeTimers();
    svc.roadTimes.mockImplementation(async (m: string, pairs: unknown[]) => pairs.map(() => (m === 'drive' ? { minutes: 30, km: 27.7, offKm: 0 } : null)));
    const { env } = makeEnv(brief(), { pages: [[/Cusco/, [operator]]] });
    // The pages come, but the reader never answers.
    env.pull = () => new Promise(() => {});
    let done: TripJobResult | undefined;
    void groundJob.run(env).then((r) => (done = r));
    await vi.advanceTimersByTimeAsync(17_400);
    expect(done).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(done?.state).toBe('partial');
    expect(legOf(done!, 'ground-home-iad').options[0]).toMatchObject({ mode: 'car', minutes: 30 });
    expect(groundJob.ms).toBeGreaterThan(17_500);
  });
  it('does not let one slow search hold up the rest', async () => {
    vi.useFakeTimers();
    svc.fetchGuide.mockImplementation(async (p: { name: string }) => (p.name === 'Aguas Calientes' ? aguasGuide : null));
    const { env } = makeEnv(brief(), { items, research: async (q) => (/^how to get/.test(q) ? { docs: [blog], status: 'ok' } : new Promise(() => {})) });
    let done: TripJobResult | undefined;
    void groundJob.run(env).then((r) => (done = r));
    await vi.advanceTimersByTimeAsync(10_100);
    expect(legOf(done!, 'ground-cusco-aguas').options.map((o) => o.name)).toContain('Inca Rail');
  });
  it('ends at once when the run is stopped', async () => {
    const stop = new AbortController();
    const { env } = makeEnv(brief(), { research: () => new Promise(() => {}), signal: stop.signal });
    const work = groundJob.run(env);
    stop.abort();
    expect((await work).state).toBe('none');
  });
  it('has a key that changes with the trip, and not with things it does not read', () => {
    const when = { start: '2027-02-08', nights: 5 };
    const key = (over: Partial<TripBrief>) => groundJob.key(brief(over), when);
    expect(key({ diet: ['vegan'] })).toBe(key({}));
    expect(key({ refuse: ['bus'] })).not.toBe(key({}));
    expect(key({ stops: [cusco] })).not.toBe(key({}));
  });
});
