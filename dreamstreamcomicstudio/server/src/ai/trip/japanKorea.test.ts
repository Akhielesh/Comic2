// @vitest-environment node
// One wish, three messages, one board: ten days in Japan and Korea, then another month and two days more, then no
// buses. The specialists, the connectors, the last check, the day plan and the slider are the real ones; the world they
// ask is made up and answers in this process (travellers.testkit.ts). What the chat model would write into its call is
// given by hand, because no model runs here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripBoardData } from '../../../../shared/trip/types.js';
import { addDays, fillLink, firstWhen, tripView, type TripView } from '../../../../shared/trip/when.js';
import { runTripWith } from './engine.js';
import { sanitizeTripContext } from './tripContext.js';
import { runPlanTrip } from './tripTool.js';
import { isTripTurn } from './tripTurn.js';
import { copyist, enter, hurry, sent, type FareAskSeen, type Segment, type World } from './travellers.testkit.js';

const flight = (carrier: string, code: string, number: string, from: string, departs: string, to: string, arrives: string, minutes: number): Segment => ({ carrier, code, number, from, departs, to, arrives, minutes });
const inOctober = (day: string): boolean => day.slice(5, 7) === '10';
const ride = (type: string, name: string, agency: string, from: string, to: string, minutes: number) => ({
  travelMode: 'TRANSIT', staticDuration: `${minutes * 60}s`,
  transitDetails: { stopDetails: { departureStop: { name: from }, arrivalStop: { name: to } }, headway: '1200s', transitLine: { agencies: [{ name: agency, uri: 'https://rides.example.org/' }], name, vehicle: { name: { text: type }, type } }, stopCount: 3 }
});
const route = (minutes: number, fare: number, step: ReturnType<typeof ride>) => ({ duration: `${minutes * 60}s`, distanceMeters: 60_000, travelAdvisory: { transitFare: { currencyCode: 'USD', units: String(fare) } }, legs: [{ steps: [step] }] });
const advice = (name: string, days: number) => ({ name, parts: [{ slug: 'warnings-and-insurance', title: 'Warnings and insurance', body: '<p>Before you travel, read this.</p>' }, { slug: 'entry-requirements', title: 'Entry requirements', body: `<p>This information is for people travelling on a full ‘British citizen’ passport from the UK.</p><h3>Visa requirements</h3><p>You can visit ${name} without a visa for up to ${days} days.</p>` }] });

const WORLD: World = {
  places: [{ name: 'Tokyo', lat: 35.6812, lng: 139.7671, cc: 'JP' }, { name: 'Hakone', lat: 35.2324, lng: 139.1069, cc: 'JP' }, { name: 'Kyoto', lat: 35.0116, lng: 135.7681, cc: 'JP' }, { name: 'Seoul', lat: 37.5665, lng: 126.978, cc: 'KR' }, { name: 'Austin', lat: 30.2672, lng: -97.7431, cc: 'US' }],
  fare: (a) => {
    if (a.path === 'one-way') return [{ total: inOctober(a.departure_date!) ? 260 : 320, currency: 'USD', legs: [[flight('Sample Straits Air', 'SX', '21', a.origin!, `${a.departure_date}T10:30`, a.destination!, `${a.departure_date}T12:25`, 115)]] }];
    const [out, back] = a.legs ? a.legs.map((l) => ({ from: l.origin, to: l.destination, day: l.departure_date })) : [{ from: a.origin!, to: a.destination!, day: a.departure_date! }, { from: a.destination!, to: a.origin!, day: a.return_date! }];
    return [{ total: inOctober(out.day) ? 2_240 : 3_180, currency: 'USD', legs: [
      [flight('Sample Pacific', 'SP', '801', out.from, `${out.day}T11:20`, out.to, `${addDays(out.day, 1)}T14:55`, 815)],
      [flight('Sample Pacific', 'SP', '802', back.from, `${back.day}T17:40`, back.to, `${back.day}T16:55`, 795)]
    ] }];
  },
  dayFare: (d) => (inOctober(d) ? 2_200 : d.slice(5, 7) === '04' ? 3_140 : 2_700) + Number(d.slice(8)) * 4, dayFareCurrency: 'USD',
  hotels: [
    { id: 't1', name: 'Asakusa Sample Inn', at: { lat: 35.711, lng: 139.797 }, nightly: (d) => (inOctober(d) ? 118 : 164), currency: 'USD', pros: ['Quiet rooms'], cons: ['Small bathrooms'] },
    { id: 't2', name: 'Shinjuku Sample Hotel', at: { lat: 35.692, lng: 139.7 }, nightly: (d) => (inOctober(d) ? 171 : 232), currency: 'USD', stars: 4 },
    { id: 't3', name: 'Ueno Sample Hostel', at: { lat: 35.712, lng: 139.777 }, nightly: (d) => (inOctober(d) ? 74 : 96), currency: 'USD', stars: 2 },
    { id: 'h1', name: 'Lake Sample Ryokan', at: { lat: 35.204, lng: 139.03 }, nightly: (d) => (inOctober(d) ? 210 : 298), currency: 'USD', stars: 4 },
    { id: 'h2', name: 'Gora Sample Guesthouse', at: { lat: 35.247, lng: 139.047 }, nightly: (d) => (inOctober(d) ? 121 : 155), currency: 'USD' },
    { id: 'k1', name: 'Gion Sample Ryokan', at: { lat: 35.004, lng: 135.775 }, nightly: (d) => (inOctober(d) ? 188 : 246), currency: 'USD', stars: 4 },
    { id: 'k2', name: 'Station Sample Inn', at: { lat: 34.987, lng: 135.758 }, nightly: (d) => (inOctober(d) ? 92 : 131), currency: 'USD' },
    { id: 's1', name: 'Jongno Sample Stay', at: { lat: 37.571, lng: 126.99 }, nightly: (d) => (inOctober(d) ? 99 : 87), currency: 'USD' },
    { id: 's2', name: 'Hongdae Sample House', at: { lat: 37.556, lng: 126.924 }, nightly: (d) => (inOctober(d) ? 68 : 61), currency: 'USD', stars: 2 }
  ],
  map: [
    { type: 'node', id: 1, lat: 35.683, lon: 139.769, tags: { amenity: 'restaurant', name: 'Midori Sample Table', cuisine: 'japanese', 'diet:vegetarian': 'only', opening_hours: 'Mo-Su 11:00-21:00' } },
    { type: 'node', id: 2, lat: 35.679, lon: 139.765, tags: { amenity: 'restaurant', name: 'Goma Sample Kitchen', cuisine: 'japanese', 'diet:vegetarian': 'yes', opening_hours: 'Mo-Su 11:00-22:00' } },
    { type: 'node', id: 3, lat: 35.0045, lon: 135.7725, tags: { amenity: 'restaurant', name: 'Tofu Sample House', cuisine: 'tofu', 'diet:vegetarian': 'yes', opening_hours: 'Mo-Su 11:30-20:00' } },
    { type: 'node', id: 4, lat: 37.568, lon: 126.98, tags: { amenity: 'restaurant', name: 'Temple Sample Food', cuisine: 'korean', 'diet:vegetarian': 'only', opening_hours: 'Mo-Su 11:30-21:00' } },
    { type: 'node', id: 5, lat: 37.566, lon: 126.976, tags: { amenity: 'restaurant', name: 'Grill Sample Seoul', cuisine: 'barbecue', 'diet:vegetarian': 'no', opening_hours: 'Mo-Su 16:00-23:00' } }
  ],
  pages: [
    { url: 'https://season.example/tokyo', title: 'Tokyo by season', for: /tokyo.*(?:festival|best time)/i, text: 'Tokyo by season. The Sample Lantern Festival in Tokyo runs from 12 April to 14 April. Museums close early on these days.', items: [
      { name: 'Sample Lantern Festival', kind: 'festival', dates: '12 April to 14 April', effect: 'Museums close early', quote: 'The Sample Lantern Festival in Tokyo runs from 12 April to 14 April. Museums close early on these days.' }
    ] },
    { url: 'https://eats.example/tokyo-vegetarian', title: 'Vegetarian restaurants in Tokyo', for: /vegetarian.*tokyo/i, text: '1. Midori Sample Table\nEvery dish is vegetarian. Set meals cost ¥1,800.\n2. Goma Sample Kitchen\nThey have a vegetarian menu. Every bowl is finished with sesame oil. Bowls cost ¥1,200.', items: [
      { place: 'Midori Sample Table', kind: 'price', words: '¥1,800', quote: 'Set meals cost ¥1,800.' }, { place: 'Goma Sample Kitchen', kind: 'price', words: '¥1,200', quote: 'Bowls cost ¥1,200.' }
    ] },
    { url: 'https://meals.example/kyoto-vegetarian', title: 'Vegetarian restaurants in Kyoto', for: /vegetarian.*kyoto/i, text: '1. Tofu Sample House\nThey have a vegetarian menu. The tofu comes with a sesame sauce. Set menus cost ¥2,400.', items: [
      { place: 'Tofu Sample House', kind: 'price', words: '¥2,400', quote: 'Set menus cost ¥2,400.' }
    ] },
    { url: 'https://ways.example/tokyo-hakone', title: 'Tokyo to Hakone: bus and train', for: /tokyo.* to .*hakone/i, text: 'Tokyo to Hakone. The Sample Highway Bus runs from Tokyo to Hakone in 1 h 40 min and costs ¥2,000. The Sample Romance Train runs from Tokyo to Hakone in 2 h 5 min and costs ¥2,470.', items: [
      { mode: 'bus', operator: 'Sample Highway Bus', from: 'Tokyo', to: 'Hakone', time: '1 h 40 min', price: '¥2,000', quote: 'The Sample Highway Bus runs from Tokyo to Hakone in 1 h 40 min and costs ¥2,000.' },
      { mode: 'train', operator: 'Sample Romance Train', from: 'Tokyo', to: 'Hakone', time: '2 h 5 min', price: '¥2,470', quote: 'The Sample Romance Train runs from Tokyo to Hakone in 2 h 5 min and costs ¥2,470.' }
    ] },
    { url: 'https://ways.example/hakone-kyoto', title: 'Hakone to Kyoto by train', for: /hakone.* to .*kyoto/i, text: 'Hakone to Kyoto. The Sample Express train runs from Hakone to Kyoto in 2 h 45 min and costs ¥12,500.', items: [
      { mode: 'train', operator: 'Sample Express', from: 'Hakone', to: 'Kyoto', time: '2 h 45 min', price: '¥12,500', quote: 'The Sample Express train runs from Hakone to Kyoto in 2 h 45 min and costs ¥12,500.' }
    ] }
  ],
  guides: {
    Tokyo: { lat: 35.68, lng: 139.69, text: "'''Tokyo''' is the capital.\n==See==\n* {{see | name=Senso Sample Temple | lat=35.7148 | long=139.7967 | price=free | content=The oldest temple of the city.}}\n* {{see | name=Meiji Sample Shrine | lat=35.6764 | long=139.6993 | price=free | content=A shrine in a forest.}}\n* {{see | name=Tower Sample Deck | lat=35.7101 | long=139.8107 | price=¥2,100 | hours=daily 10:00-21:00 | content=A view over the city.}}\n==Get around==\nThe metro goes everywhere.\n" },
    Hakone: { lat: 35.23, lng: 139.1, text: "'''Hakone''' is a mountain town.\n==See==\n* {{see | name=Lake Sample View | lat=35.204 | long=139.025 | price=free | content=A view of the mountain over the lake.}}\n==Get around==\nA cable car goes over the valley.\n" },
    Kyoto: { lat: 35.01, lng: 135.77, text: "'''Kyoto''' is a city.\n==See==\n* {{see | name=Golden Sample Temple | lat=35.0394 | long=135.7292 | price=¥500 | hours=daily 09:00-17:00 | content=A gilded hall by a pond.}}\n* {{see | name=Fox Sample Shrine | lat=34.9671 | long=135.7727 | price=free | content=Thousands of red gates up the hill.}}\n==Get around==\nThe subway has two lines.\n" },
    Seoul: { lat: 37.56, lng: 126.98, text: "'''Seoul''' is the capital.\n==See==\n* {{see | name=Palace Sample Seoul | lat=37.5796 | long=126.977 | price=₩3,000 | hours=We-Mo 09:00-18:00 | content=The largest palace of the city.}}\n* {{see | name=Hanok Sample Village | lat=37.5826 | long=126.983 | price=free | content=Old houses on a hill.}}\n==Get around==\nThe metro goes everywhere.\n" }
  },
  rates: { EUR: 1, USD: 1.08, JPY: 170, KRW: 1_560, GBP: 0.86 },
  weather: (m, lat) => ({ high: [6, 7, 13, 19, 23, 26, 30, 31, 27, 21, 15, 9][m - 1] - (lat > 37 ? 3 : 0), low: [-2, 0, 4, 9, 14, 19, 23, 24, 20, 13, 7, 1][m - 1], wet: m === 4 ? 0.4 : m === 10 ? 0.2 : 0.35 }),
  advice: { japan: advice('Japan', 90), 'south-korea': advice('South Korea', 90) },
  // From an airport to its town: a line, and a bus that is quicker. No timetable of Japan is asked from this source.
  transit: (a, b) => (Math.hypot(a.lat - b.lat, a.lng - b.lng) > 2 ? {} : { routes: [route(50, 9, ride('BUS', 'Limousine Sample Bus', 'Sample Airport Bus', 'Airport', 'Centre', 45)), route(62, 11, ride('COMMUTER_TRAIN', 'Airport Sample Line', 'Sample Rail', 'Airport', 'Centre', 50))] })
};

/** The small model of this world: it copies from the pages, and it writes the card for the waiter and reads it back. */
const model = (): ((system: string, user: string) => Promise<string | null>) => {
  const copies = copyist(WORLD);
  let card = '';
  return async (system, user) => {
    if (/guest shows to a waiter/.test(system)) {
      card = user.split('\n').slice(1).join(' ');
      return '私はベジタリアンで、ごまに重いアレルギーがあります。少しでも具合が悪くなります。';
    }
    if (/^You translate into English/.test(system)) return card;
    return copies(system, user);
  };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: new Date('2026-12-30T15:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

interface Turn {
  board: TripBoardData;
  view: TripView;
  /** What the chat model reads. */
  words: string;
  asked: { fares: FareAskSeen[]; rooms: { checkin: string; checkout: string }[]; searches: string[] };
}

/** One message after the other in the same chat: each changes the trip the one before left on the board. */
const chat = () => {
  const tools = enter(WORLD);
  const [ask, search] = [model(), tools.search as (query: string, ...rest: unknown[]) => Promise<unknown>];
  let searches: string[] = [];
  tools.search = ((query: string, ...rest: unknown[]) => {
    searches.push(query);
    return search(query, ...rest);
  }) as never;
  let last: TripBoardData | undefined;
  return async (args: Record<string, unknown>): Promise<Turn> => {
    const from = sent.length;
    searches = [];
    const trip = last && sanitizeTripContext(JSON.parse(JSON.stringify({ tripId: last.tripId, brief: last.brief })));
    const said = await hurry(runPlanTrip(args, { ask, ...(trip ? { trip } : {}), run: (a, deps) => runTripWith(a, deps, tools), limitMs: 60_000 }));
    const board = (last = said.artifacts![0].data as TripBoardData);
    const bodies = <T>(path: RegExp): T[] => sent.slice(from).filter((s) => path.test(s.url.pathname)).map((s) => ({ path: s.url.pathname.split('/').pop(), ...JSON.parse(s.body) }) as T);
    return { board, view: tripView(board, firstWhen(board.brief)), words: said.content, asked: { fares: bodies(/\/fares\//), rooms: bodies(/\/hotels\/rates$/), searches } };
  };
};

const named = <T extends { name: string }>(list: T[], name: string): T => {
  const one = list.find((x) => x.name === name);
  if (!one) throw new Error(`${name} is not on the board: ${list.map((x) => x.name).join(', ')}`);
  return one;
};
const legOf = ({ board: b }: Turn, from: string, to: string) => b.legs.find((l) => l.fromName.startsWith(from) && l.toName.startsWith(to))!;
const line = ({ view }: Turn, key: string) => view.budget!.lines.find((l) => l.key === key)!;
const plan = ({ board: b }: Turn): string[] => b.days.map((d) => d.title);
/** The mean high of the days there, from the past years. */
const high = ({ view }: Turn, i: number): number => view.climate[i].highC.mid;

/** Everything on the board comes from this world, and says from which page. */
const nothingInvented = ({ board: b, view, words }: Turn): void => {
  const pages = new Set(b.sources.map((s) => s.key));
  const sourced = (what: string, x: { src: string[] }) => {
    expect(x.src.length, `${what} has no source`).toBeGreaterThan(0);
    for (const key of x.src) expect(pages.has(key), `${what}: ${key}`).toBe(true);
  };
  const priced = (what: string, x: { price?: { src: string[] } }) => x.price && sourced(`the price of ${what}`, x.price);
  const points = (what: string, x: { pros: { src: string[] }[]; cons: { src: string[] }[] }) => [...x.pros, ...x.cons].forEach((p) => sourced(`a point about ${what}`, p));
  for (const x of [...b.stays, ...b.food, ...b.sights]) {
    sourced(x.name, x);
    priced(x.name, x);
    points(x.name, x);
  }
  for (const l of b.legs) for (const o of l.options) {
    sourced(`${o.name} in ${l.key}`, o);
    priced(o.name, o);
    points(o.name, o);
  }
  for (const [what, list] of Object.entries({ climate: b.climate, months: b.monthPrices, events: b.events, moods: b.moods, notes: b.notes, rates: b.rates, budget: view.budget!.lines })) for (const x of list) sourced(what, x);
  for (const s of b.sources) expect(s.url, s.key).toMatch(/^https:\/\//);

  // The names and the figures are those of the world, and no other.
  const guide = Object.values(WORLD.guides!).map((g) => g.text).join('\n');
  for (const s of b.stays) {
    const hotel = named(WORLD.hotels!, s.name);
    expect(s.price!.low, s.name).toBe((hotel.nightly as (day: string) => number)(s.price!.when!));
  }
  for (const f of b.food) expect(WORLD.map!.some((e) => e.tags.name === f.name), f.name).toBe(true);
  for (const s of b.sights) expect(guide).toContain(`name=${s.name} `);
  // Nobody here holds the passport the read pages speak of, so no visa rule is told as theirs.
  expect(b.notes.filter((n) => n.topic === 'visa')).toEqual([]);
  expect(words).not.toMatch(/90 days/);
  // Every address the chat may link to is a page of this board or the way to look for what is missing.
  const known = new Set([...b.sources.map((s) => s.url), ...b.gaps.flatMap((g) => g.links.map((l) => fillLink(l, view.when, b.brief)))]);
  for (const [, url] of words.matchAll(/<(https:[^>]+)>/g)) expect(known.has(url), url).toBe(true);
  // The money is the sum of its lines, and they are the whole of it.
  expect(view.budget!.low).toBeCloseTo(view.budget!.lines.reduce((n, l) => n + l.low, 0), 2);
  expect(b.days.map((d) => d.n)).toEqual(Array.from({ length: view.when.nights + 1 }, (_, i) => i + 1));
};

describe('Japan and Korea from Austin, message by message', () => {
  const SAID = [
    'Plan 10 days in Japan and Korea from Austin in April for two, one of us is vegetarian and allergic to sesame, not more than 6000 dollars',
    'what if we go in October instead and stay two days longer?',
    'no buses please'
  ];

  it('knows each message as one about the trip', () => {
    expect(isTripTurn([SAID[0]])).toBe(true);
    expect(isTripTurn(SAID.slice(0, 2), { tripId: 't' })).toBe(true);
    expect(isTripTurn(SAID, { tripId: 't' })).toBe(true);
  });

  it('plans April, moves to October with two days more, and then without a bus, and every part follows', async () => {
    const say = chat();

    // --- the first message ---
    const april = await say({
      stops: ['Tokyo, Japan', 'Hakone, Japan', 'Kyoto, Japan', 'Seoul, South Korea'], nightsPerStop: [3, 1, 2, 3], nights: 9, from: 'Austin, Texas', month: '2027-04', adults: 2,
      diet: ['vegetarian'], dietNote: 'one of us is vegetarian and allergic to sesame', budget: { amount: 6000, currency: 'USD', per: 'group' }, homeCurrency: 'USD'
    });
    nothingInvented(april);
    expect(april.view.when).toMatchObject({ start: '2027-04-11', nights: 9, lands: 1 });
    // The way there: there to Tokyo, home from Seoul, for two, on the days of the board.
    expect(april.asked.fares.find((f) => f.legs)).toMatchObject({ adults: 2, legs: [{ origin: 'AUS', departure_date: '2027-04-11' }, { origin: 'ICN', destination: 'AUS', departure_date: '2027-04-20' }] });
    expect(legOf(april, 'Austin (AUS)', 'Tokyo').options[0]).toMatchObject({ mode: 'flight', departs: '2027-04-11T11:20', arrives: '2027-04-12T14:55', price: { low: 1_590, per: 'person', basis: 'live' } });
    expect(line(april, 'flights')).toMatchObject({ low: 3_180, high: 3_180 });
    // They land the next day, so the rooms are priced from the first night anybody sleeps there.
    expect(april.board.stays.filter((s) => s.placeKey === april.board.brief.stops[0].key).map((s) => s.price!.when)).toEqual(['2027-04-12', '2027-04-12', '2027-04-12']);
    expect(named(april.board.stays, 'Asakusa Sample Inn').price).toMatchObject({ low: 164, currency: 'USD', per: 'night' });
    expect(line(april, 'stays').how).toMatch(/^8 nights, one room/);
    // The bus is the quickest way that was read, so it is in the plan and in the money.
    expect(legOf(april, 'Tokyo', 'Hakone').options.map((o) => o.mode)).toEqual(['bus', 'train', 'car']);
    expect(plan(april)).toEqual([
      'Fly to Tokyo', 'Arrive in Tokyo', 'Easy day: Senso Sample Temple', 'Bus to Hakone', 'Train to Kyoto', 'Fox Sample Shrine and Golden Sample Temple', 'Fly to Seoul', 'Palace Sample Seoul', 'Hanok Sample Village', 'Home to Austin'
    ]);
    // A page says that every bowl of one kitchen has sesame oil: it is no table for them. One with sesame in some of it says so.
    expect(april.board.food.map((f) => f.name)).toEqual(expect.arrayContaining(['Midori Sample Table', 'Tofu Sample House', 'Temple Sample Food']));
    expect(april.board.food.map((f) => f.name)).not.toEqual(expect.arrayContaining(['Goma Sample Kitchen']));
    expect(april.board.food.map((f) => f.name)).not.toEqual(expect.arrayContaining(['Grill Sample Seoul']));
    expect(named(april.board.food, 'Tofu Sample House').cons.map((c) => c.text)).toEqual(['The tofu comes with a sesame sauce.']);
    // Of that one something was read, so it is not called unchecked.
    for (const f of april.board.food) expect(f).toMatchObject({ match: 'ask', matchWhy: expect.stringContaining(f.name === 'Tofu Sample House' ? 'A page says it cooks with sesame.' : 'Nothing was checked for "allergic to sesame"') });
    expect(april.board.phrase).toMatchObject({ lang: 'ja-JP', machine: true, means: expect.stringMatching(/serious allergy to sesame/) });
    // The weather and the days of that month.
    expect(high(april, 0)).toBeCloseTo(19, 0);
    expect(april.view.events.map((e) => e.name)).toContain('Sample Lantern Festival');
    expect(april.view.flight).toMatchObject({ month: '2027-04' });
    // What was priced fits, and what was not is named beside it.
    expect(april.view.budget!.limit).toMatchObject({ amount: 6_000, verdict: 'under' });
    expect(april.view.budget!.missing).toEqual(expect.arrayContaining(['Travel insurance']));

    // --- the second one ---
    const october = await say({ month: '2027-10', nights: 11 });
    nothingInvented(october);
    expect(october.board.tripId).toBe(april.board.tripId);
    expect(october.view.when).toMatchObject({ start: '2027-10-11', nights: 11, lands: 1 });
    // Nothing they said before is asked again or lost.
    expect(october.board.brief).toMatchObject({ adults: 2, diet: ['vegetarian'], dietNote: 'one of us is vegetarian and allergic to sesame', budget: { amount: 6_000, currency: 'USD', per: 'group' } });
    expect(october.board.brief.stops.map((s) => s.name)).toEqual(['Tokyo', 'Hakone', 'Kyoto', 'Seoul']);
    expect(october.asked.fares.find((f) => f.legs)!.legs!.map((l) => l.departure_date)).toEqual(['2027-10-11', '2027-10-22']);
    expect(legOf(october, 'Austin (AUS)', 'Tokyo').options[0]).toMatchObject({ departs: '2027-10-11T11:20', price: { low: 1_120 } });
    expect(legOf(october, 'Kyoto', 'Seoul').options[0]).toMatchObject({ mode: 'flight', departs: '2027-10-18T10:30', price: { low: 130 } });
    expect(october.asked.rooms.every((r) => r.checkin.startsWith('2027-10') && r.checkout <= '2027-10-22')).toBe(true);
    expect(named(october.board.stays, 'Asakusa Sample Inn').price).toMatchObject({ low: 118, when: '2027-10-12' });
    expect(named(october.board.stays, 'Jongno Sample Stay').price).toMatchObject({ low: 99, when: '2027-10-18' });
    expect(line(october, 'stays').how).toMatch(/^10 nights, one room/);
    expect(plan(october)).toHaveLength(12);
    expect(plan(october)[11]).toBe('Home to Austin');
    // Warmer and drier, no festival, and the month is the cheaper one of the two that were looked up.
    expect(high(october, 0)).toBeGreaterThan(high(april, 0));
    expect(october.view.climate[0].wetShare).toBeLessThan(april.view.climate[0].wetShare);
    expect(october.view.events.map((e) => e.name)).not.toContain('Sample Lantern Festival');
    expect(october.view.flight!.month).toBe('2027-10');
    expect(october.view.flight!.low).toBeLessThan(april.view.flight!.low);
    expect(line(october, 'flights').low).toBe(2_240);
    expect(october.view.budget!.limit!.left).toBeGreaterThan(april.view.budget!.limit!.left);
    expect(october.board.food.map((f) => f.name)).toEqual(april.board.food.map((f) => f.name));
    expect(october.board.phrase?.means).toBe(april.board.phrase!.means);

    // --- the third one ---
    const noBus = await say({ refuse: ['bus'] });
    nothingInvented(noBus);
    expect(noBus.board.tripId).toBe(april.board.tripId);
    expect(noBus.view.when).toEqual(october.view.when);
    expect(noBus.board.brief).toMatchObject({ refuse: ['bus'], diet: ['vegetarian'], budget: { amount: 6_000 } });
    expect(noBus.board.legs.flatMap((l) => l.options).filter((o) => o.mode === 'bus')).toEqual([]);
    expect(JSON.stringify([noBus.board.legs, noBus.board.days, noBus.board.budget])).not.toMatch(/\bbus/i);
    expect(plan(noBus)).toEqual(plan(october).map((t) => t.replace('Bus to Hakone', 'Train to Hakone')));
    expect(plan(noBus)).toContain('Train to Hakone');
    // Two train tickets instead of two for the bus, and nothing else in the money moves.
    const [bus, train] = [line(october, 'way-1'), line(noBus, 'way-1')];
    expect([bus.how, train.how]).toEqual([expect.stringContaining('Sample Highway Bus'), expect.stringContaining('Sample Romance Train')]);
    expect(train.low / bus.low).toBeCloseTo(2_470 / 2_000, 2);
    expect(noBus.view.budget!.low - october.view.budget!.low).toBeCloseTo(train.low - bus.low, 2);
    expect(noBus.board.stays).toEqual(october.board.stays);
    expect(noBus.board.food.map((f) => f.name)).toEqual(october.board.food.map((f) => f.name));
    expect(noBus.asked.searches.filter((q) => /timetable/.test(q)).every((q) => !/\bbus\b/.test(q))).toBe(true);
  });
});
