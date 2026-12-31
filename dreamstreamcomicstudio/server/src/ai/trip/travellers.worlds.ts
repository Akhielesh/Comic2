// The worlds five invented travellers go to (travellers.test.ts). Every hotel, kitchen, page, fare and figure is made up.

import { addDays } from '../../../../shared/trip/when.js';
import type { Segment, World } from './travellers.testkit.js';

const RATES = { EUR: 1, GBP: 0.86, USD: 1.08, INR: 98, JPY: 170, THB: 38 };
const flight = (carrier: string, code: string, number: string, from: string, departs: string, to: string, arrives: string, minutes: number): Segment => ({ carrier, code, number, from, departs, to, arrives, minutes });
const advice = (name: string, entry: string) => ({
  name,
  parts: [
    { slug: 'warnings-and-insurance', title: 'Warnings and insurance', body: '<p>Before you travel, read this.</p>' },
    { slug: 'entry-requirements', title: 'Entry requirements', body: `<p>This information is for people travelling on a full ‘British citizen’ passport from the UK.</p>${entry}` }
  ]
});
const ride = (type: string, name: string, agency: string, from: string, to: string, minutes: number, headway?: string) => ({
  travelMode: 'TRANSIT', staticDuration: `${minutes * 60}s`, distanceMeters: 140_000,
  transitDetails: { stopDetails: { departureStop: { name: from }, arrivalStop: { name: to } }, ...(headway ? { headway } : {}), transitLine: { agencies: [{ name: agency, uri: 'https://rail.example.org/' }], name, vehicle: { name: { text: type }, type } }, stopCount: 3 }
});

/** Lifts, doors and steps. */
export const PORTO: World = {
  places: [{ name: 'Porto', lat: 41.1496, lng: -8.611, cc: 'PT' }, { name: 'London', lat: 51.5074, lng: -0.1278, cc: 'GB' }],
  fare: (a) => (a.path !== 'round-trip' ? null : [{ total: 118, currency: 'GBP', legs: [
    [flight('TAP Air Portugal', 'TP', '1327', a.origin!, `${a.departure_date}T07:15`, a.destination!, `${a.departure_date}T09:35`, 140)],
    [flight('TAP Air Portugal', 'TP', '1330', a.destination!, `${a.return_date}T19:10`, a.origin!, `${a.return_date}T21:30`, 140)]
  ] }]),
  dayFare: () => 120, dayFareCurrency: 'GBP',
  hotels: [
    { id: 'p1', name: 'Alta Sample House', at: { lat: 41.152, lng: -8.609 }, nightly: 58, currency: 'EUR', stars: 2, rating: 9.4 },
    { id: 'p2', name: 'Ribeira Sample Hotel', at: { lat: 41.1425, lng: -8.614 }, nightly: 96, currency: 'EUR', stars: 4, pros: ['Quiet rooms'], cons: ['Small lift'], facilities: ['Lift', 'Wheelchair accessible'] },
    { id: 'p3', name: 'Bolhao Sample Rooms', at: { lat: 41.149, lng: -8.606 }, nightly: 64, currency: 'EUR', stars: 3 }
  ],
  map: [
    { type: 'node', id: 1, lat: 41.1425, lon: -8.614, tags: { tourism: 'hotel', name: 'Ribeira Sample Hotel', wheelchair: 'yes' } },
    { type: 'node', id: 2, lat: 41.152, lon: -8.609, tags: { tourism: 'hotel', name: 'Alta Sample House', wheelchair: 'no' } },
    { type: 'node', id: 3, lat: 41.1465, lon: -8.6148, tags: { tourism: 'museum', name: 'Museu Exemplo', opening_hours: 'Tu-Su 10:00-18:00', wheelchair: 'limited' } },
    { type: 'node', id: 4, lat: 41.1459, lon: -8.6146, tags: { historic: 'monument', tourism: 'attraction', name: 'Torre Exemplo', wheelchair: 'no' } },
    { type: 'node', id: 5, lat: 41.1445, lon: -8.612, tags: { amenity: 'restaurant', name: 'Tasca Exemplo', cuisine: 'portuguese', opening_hours: 'Mo-Su 12:00-23:00', wheelchair: 'yes' } }
  ],
  guides: { Porto: { lat: 41.15, lng: -8.61, text: "'''Porto''' is a city.\n==See==\n* {{see | name=Torre Exemplo | lat=41.1459 | long=-8.6146 | price=€6 | content=A tower with 225 steps.}}\n* {{see | name=Museu Exemplo | lat=41.1465 | long=-8.6148 | price=€8 | hours=Tu-Su 10:00-18:00 | content=A museum of the river.}}\n* {{see | name=Jardim Exemplo | lat=41.1478 | long=-8.6251 | price=free | content=A garden above the river.}}\n==Eat==\n* {{eat | name=Tasca Exemplo | lat=41.1445 | long=-8.612 | price=€12-18 | content=Grilled fish and rice.}}\n==Get around==\nThe metro goes to the airport.\n" } },
  rates: RATES, weather: (m) => ({ high: 14 + (m > 5 && m < 10 ? 11 : 0), low: 6, wet: 0.5 }),
  advice: { portugal: advice('Portugal', '<h3>Passport validity requirements</h3><p>Your passport must have an expiry date at least 3 months after the day you plan to leave.</p>') },
  transit: () => ({ routes: [{ duration: '2100s', distanceMeters: 17_000, travelAdvisory: { transitFare: { currencyCode: 'EUR', units: '2', nanos: 250_000_000 } }, legs: [{ steps: [ride('SUBWAY', 'Line E', 'Metro Exemplo', 'Aeroporto', 'Trindade', 30, '1200s')] }] }] })
};

/** Food by rule, a season of a few days, a night on the way. */
export const KYOTO: World = {
  places: [{ name: 'Kyoto', lat: 35.0116, lng: 135.7681, cc: 'JP' }, { name: 'Mumbai', lat: 19.076, lng: 72.8777, cc: 'IN' }],
  fare: (a) => (a.path !== 'round-trip' ? null : [{ total: 118_400, currency: 'INR', legs: [
    [flight('Cathay Pacific', 'CX', '660', a.origin!, `${a.departure_date}T23:55`, 'HKG', `${addDays(a.departure_date!, 1)}T08:20`, 355), flight('Cathay Pacific', 'CX', '566', 'HKG', `${addDays(a.departure_date!, 1)}T10:20`, a.destination!, `${addDays(a.departure_date!, 1)}T14:50`, 330)],
    [flight('Cathay Pacific', 'CX', '567', a.destination!, `${a.return_date}T15:55`, 'HKG', `${a.return_date}T19:00`, 245), flight('Cathay Pacific', 'CX', '663', 'HKG', `${a.return_date}T20:30`, a.origin!, `${addDays(a.return_date!, 1)}T00:20`, 470)]
  ] }]),
  dayFare: (d) => (d.startsWith('2027-03') ? 104_000 : 122_000) + Number(d.slice(8)) * 300, dayFareCurrency: 'INR',
  hotels: [
    { id: 'k1', name: 'Gion Sample Ryokan', at: { lat: 35.004, lng: 135.775 }, nightly: 18_500, currency: 'INR', stars: 4, pros: ['Quiet garden'], cons: ['Thin walls'] },
    { id: 'k2', name: 'Station Sample Inn', at: { lat: 34.987, lng: 135.758 }, nightly: 7_400, currency: 'INR' },
    { id: 'k3', name: 'Karasuma Sample Hotel', at: { lat: 35.002, lng: 135.759 }, nightly: 9_900, currency: 'INR' }
  ],
  map: [
    { type: 'node', id: 11, lat: 35.0035, lon: 135.7655, tags: { amenity: 'restaurant', name: 'Shanti Sample', cuisine: 'indian;vegetarian', 'diet:jain': 'yes', 'diet:vegetarian': 'only', opening_hours: 'Mo-Su 11:30-22:00' } },
    { type: 'node', id: 12, lat: 35.0045, lon: 135.7725, tags: { amenity: 'restaurant', name: 'Green Leaf Sample', cuisine: 'vegan', 'diet:vegan': 'only', opening_hours: 'We-Mo 11:00-20:00' } },
    { type: 'node', id: 13, lat: 35.0055, lon: 135.7705, tags: { amenity: 'restaurant', name: 'Ramen Sample', cuisine: 'ramen', opening_hours: 'Mo-Su 11:00-23:00' } }
  ],
  pages: [
    { url: 'https://blossom.example/kyoto', title: 'Kyoto cherry blossom season: when to go', for: /festival|event|blossom|sakura/i, text: 'Kyoto cherry blossom season. The cherry blossom season in Kyoto usually runs from 26 March to 10 April. Hotels fill up months ahead in this season.', items: [{ name: 'cherry blossom season', kind: 'season', dates: '26 March to 10 April', effect: '', quote: 'The cherry blossom season in Kyoto usually runs from 26 March to 10 April.' }] },
    { url: 'https://eats.example/jain-kyoto', title: 'Jain and vegetarian food in Kyoto', for: /jain|vegetarian|restaurants in kyoto/i, text: '1. Shanti Sample\nThey cook Jain meals without onion and garlic on request. Set meals cost ¥1,600. Service is slow at lunch.\n2. Green Leaf Sample\nEverything is vegan. Bowls cost ¥1,300. The broth uses garlic and onion.', items: [
      { place: 'Shanti Sample', kind: 'price', words: '¥1,600', quote: 'Set meals cost ¥1,600.' }, { place: 'Shanti Sample', kind: 'complaint', words: 'Service is slow at lunch', quote: 'Service is slow at lunch.' },
      { place: 'Green Leaf Sample', kind: 'price', words: '¥1,300', quote: 'Bowls cost ¥1,300.' }
    ] }
  ],
  guides: { Kyoto: { lat: 35.01, lng: 135.77, text: "'''Kyoto''' is a city.\n==See==\n* {{see | name=Philosopher Sample Path | lat=35.0268 | long=135.7955 | content=A canal walk under cherry trees.}}\n* {{see | name=Golden Sample Temple | lat=35.0394 | long=135.7292 | price=¥500 | hours=daily 09:00-17:00 | content=A gilded hall by a pond.}}\n* {{see | name=Fox Sample Shrine | lat=34.9671 | long=135.7727 | price=free | content=Thousands of red gates up the hill.}}\n==Get around==\nCity buses go to most sights.\n" } },
  rates: RATES, weather: (m) => ({ high: [9, 10, 14, 20, 25, 28, 32, 34, 29, 23, 17, 12][m - 1], low: [1, 1, 4, 9, 14, 19, 23, 24, 20, 14, 8, 3][m - 1], wet: 0.35 }),
  advice: { japan: advice('Japan', '<h3>Visa requirements</h3><p>You can visit Japan without a visa for up to 90 days.</p>') }
};

/** A family, an allergy, an island, a budget that is a limit. */
export const SAMUI: World = {
  places: [{ name: 'Bangkok', lat: 13.7563, lng: 100.5018, cc: 'TH' }, { name: 'Koh Samui', lat: 9.512, lng: 100.0136, cc: 'TH' }, { name: 'London', lat: 51.5074, lng: -0.1278, cc: 'GB' }],
  fare: (a) => {
    if (a.path === 'one-way') return [{ total: 412, currency: 'GBP', legs: [[flight('Bangkok Airways', 'PG', '125', a.origin!, `${a.departure_date}T10:00`, a.destination!, `${a.departure_date}T11:15`, 75)]] }];
    const [out, back] = a.legs ? a.legs.map((l) => ({ from: l.origin, to: l.destination, day: l.departure_date })) : [{ from: a.origin!, to: a.destination!, day: a.departure_date! }, { from: a.destination!, to: a.origin!, day: a.return_date! }];
    return [{ total: 5_890, currency: 'GBP', legs: [
      [flight('Thai Airways', 'TG', '911', out.from, `${out.day}T12:30`, out.to, `${addDays(out.day, 1)}T06:20`, 650)],
      [flight('Thai Airways', 'TG', '910', back.from, `${back.day}T00:15`, back.to, `${back.day}T06:30`, 795)]
    ] }];
  },
  dayFare: () => 1_960, dayFareCurrency: 'GBP',
  hotels: [
    { id: 'b1', name: 'Riverside Sample Hotel', at: { lat: 13.752, lng: 100.51 }, nightly: 92, currency: 'GBP', stars: 4, pros: ['Large pool'], cons: ['Far from the train'], facilities: ['Family rooms', 'Cots on request'] },
    { id: 'b2', name: 'Sukhumvit Sample Suites', at: { lat: 13.745, lng: 100.53 }, nightly: 71, currency: 'GBP', stars: 4 },
    { id: 'b3', name: 'Old Town Sample House', at: { lat: 13.755, lng: 100.495 }, nightly: 38, currency: 'GBP', stars: 2 },
    { id: 's1', name: 'Bophut Sample Resort', at: { lat: 9.538, lng: 100.03 }, nightly: 148, currency: 'GBP', stars: 4, facilities: ['Family rooms', "Kids' club"] },
    { id: 's2', name: 'Lamai Sample Bungalows', at: { lat: 9.48, lng: 100.02 }, nightly: 64, currency: 'GBP' },
    { id: 's3', name: 'Chaweng Sample Hotel', at: { lat: 9.52, lng: 100.03 }, nightly: 97, currency: 'GBP' }
  ],
  map: [
    { type: 'node', id: 21, lat: 13.752, lon: 100.504, tags: { amenity: 'restaurant', name: 'Pad Sample', cuisine: 'thai', opening_hours: 'Mo-Su 10:00-22:00' } },
    { type: 'node', id: 22, lat: 13.758, lon: 100.499, tags: { amenity: 'restaurant', name: 'Family Sample Kitchen', cuisine: 'international', highchair: 'yes', opening_hours: 'Mo-Su 08:00-21:00' } },
    { type: 'node', id: 23, lat: 9.515, lon: 100.015, tags: { amenity: 'restaurant', name: 'Beach Sample Grill', cuisine: 'seafood', opening_hours: 'Mo-Su 11:00-22:00' } }
  ],
  pages: [
    { url: 'https://eats.example/bangkok-nut', title: 'Restaurants in Bangkok for a nut allergy', for: /restaurants?.*bangkok|bangkok.*(?:nut|restaurants?)/i, text: '1. Family Sample Kitchen\nThey run a nut-free kitchen. Mains cost ฿280.\n2. Pad Sample\nEvery dish has crushed peanuts. Mains cost ฿120.', items: [
      { place: 'Family Sample Kitchen', kind: 'price', words: '฿280', quote: 'Mains cost ฿280.' }, { place: 'Pad Sample', kind: 'price', words: '฿120', quote: 'Mains cost ฿120.' }
    ] }
  ],
  guides: {
    Bangkok: { lat: 13.75, lng: 100.5, text: "'''Bangkok''' is the capital.\n==See==\n* {{see | name=Emerald Sample Temple | lat=13.7515 | long=100.4925 | price=฿500 | hours=daily 08:30-15:30 | content=A temple in the palace grounds.}}\n* {{see | name=Lumphini Sample Park | lat=13.7307 | long=100.5418 | price=free | content=A park with a lake and playgrounds.}}\n==Get around==\nThe Skytrain runs above the traffic.\n" },
    'Koh Samui': { lat: 9.5, lng: 100.0, text: "'''Koh Samui''' is an island.\n==See==\n* {{see | name=Sample Waterfall | lat=9.473 | long=99.99 | price=free | content=A waterfall with a short walk.}}\n==Get around==\nSongthaews go round the island.\n" }
  },
  rates: RATES, weather: () => ({ high: 32, low: 24, wet: 0.25 }),
  advice: { thailand: advice('Thailand', '<h3>Passport validity requirements</h3><p>Your passport must have an expiry date at least 6 months after the date you arrive.</p><h3>Visa requirements</h3><p>You can visit Thailand without a visa for tourism for up to 60 days.</p>') }
};

/** Many people, rails, one source that is down (the map) and one that never comes back in time (the travel guide). */
export const ALPS: World = {
  places: [{ name: 'Munich', lat: 48.1351, lng: 11.582, cc: 'DE' }, { name: 'Salzburg', lat: 47.8095, lng: 13.055, cc: 'AT' }, { name: 'Vienna', lat: 48.2082, lng: 16.3738, cc: 'AT' }, { name: 'Berlin', lat: 52.52, lng: 13.405, cc: 'DE' }],
  hotels: [
    { id: 'm1', name: 'Isar Sample Hotel', at: { lat: 48.13, lng: 11.58 }, nightly: 118, currency: 'EUR' }, { id: 'm2', name: 'Ost Sample Hostel', at: { lat: 48.127, lng: 11.6 }, nightly: 74, currency: 'EUR', stars: 2 }, { id: 'm3', name: 'Stern Sample Hotel', at: { lat: 48.14, lng: 11.56 }, nightly: 131, currency: 'EUR' },
    { id: 'z1', name: 'Salzach Sample Inn', at: { lat: 47.8, lng: 13.045 }, nightly: 109, currency: 'EUR' }, { id: 'z2', name: 'Burg Sample Hotel', at: { lat: 47.806, lng: 13.05 }, nightly: 152, currency: 'EUR' }, { id: 'z3', name: 'Linz Gasse Sample Hotel', at: { lat: 47.807, lng: 13.05 }, nightly: 99, currency: 'EUR' },
    { id: 'v1', name: 'Ring Sample Hotel', at: { lat: 48.21, lng: 16.37 }, nightly: 127, currency: 'EUR' }, { id: 'v2', name: 'West Sample Hostel', at: { lat: 48.196, lng: 16.337 }, nightly: 69, currency: 'EUR', stars: 2 }, { id: 'v3', name: 'Prater Sample Hotel', at: { lat: 48.216, lng: 16.4 }, nightly: 94, currency: 'EUR' }
  ],
  map: [], down: /overpass/, slow: { host: /wikivoyage/, ms: 30_000 },
  rates: RATES, weather: (m) => ({ high: [3, 5, 10, 15, 20, 23, 25, 25, 20, 14, 8, 4][m - 1], low: 2, wet: 0.4 }),
  transit: (a, b) => {
    const minutes = Math.round(Math.hypot(a.lat - b.lat, a.lng - b.lng) * 45);
    return minutes < 45 ? {} : { routes: [{ duration: `${minutes * 60}s`, distanceMeters: 140_000, travelAdvisory: { transitFare: { currencyCode: 'EUR', units: '34' } }, legs: [{ steps: [ride('HEAVY_RAIL', 'RailSample 63', 'Example Rail', 'Hbf', 'Hbf', minutes)] }] }] };
  }
};

/** Leaves just after midnight and lands at noon the day before. */
export const OAHU: World = {
  places: [{ name: 'Honolulu', lat: 21.3069, lng: -157.8583, cc: 'US' }, { name: 'Tokyo', lat: 35.6762, lng: 139.6503, cc: 'JP' }],
  fare: (a) => (a.path !== 'round-trip' ? null : [{ total: 168_000, currency: 'JPY', legs: [
    [flight('Example Pacific', 'XP', '182', a.origin!, `${a.departure_date}T00:05`, a.destination!, `${addDays(a.departure_date!, -1)}T12:20`, 435)],
    [flight('Example Pacific', 'XP', '181', a.destination!, `${a.return_date}T13:00`, a.origin!, `${addDays(a.return_date!, 1)}T17:15`, 555)]
  ] }]),
  dayFare: () => 150_000, dayFareCurrency: 'JPY',
  hotels: [
    { id: 'h1', name: 'Ala Moana Sample Hotel', at: { lat: 21.29, lng: -157.84 }, nightly: 39_000, currency: 'JPY', stars: 4 },
    { id: 'h2', name: 'Downtown Sample Suites', at: { lat: 21.308, lng: -157.86 }, nightly: 27_000, currency: 'JPY' },
    { id: 'h3', name: 'Harbour Sample Tower', at: { lat: 21.305, lng: -157.865 }, nightly: 61_000, currency: 'JPY', stars: 5, rating: 9.6 }
  ],
  map: [{ type: 'node', id: 41, lat: 21.307, lon: -157.86, tags: { amenity: 'restaurant', name: 'Poke Sample', cuisine: 'hawaiian', opening_hours: 'Mo-Su 10:00-21:00' } }],
  guides: { Honolulu: { lat: 21.3, lng: -157.85, text: "'''Honolulu''' is a city.\n==See==\n* {{see | name=Palace Sample | lat=21.3066 | long=-157.8588 | price=$25 | hours=Tu-Sa 09:00-16:00 | content=A royal palace.}}\n==Get around==\nBuses go everywhere.\n" } },
  rates: RATES, weather: () => ({ high: 27, low: 20, wet: 0.3 })
};
