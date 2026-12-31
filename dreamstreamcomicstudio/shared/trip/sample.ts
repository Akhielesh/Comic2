// One worked example of a Trip Board for tests and the component gallery. Lisbon and Porto, invented for the demo:
// the gallery says so, and every source points at a real, general page.
import { emptyTripBoard, type ClimateWeek, type TripBoardData, type TripBrief, type TripOption } from './types.js';

const brief: TripBrief = {
  title: 'Lisbon and Porto',
  origin: { key: 'home', name: 'Chicago', country: 'United States', countryCode: 'US', lat: 41.98, lng: -87.9, tz: 'America/Chicago', currency: 'USD', airport: { iata: 'ORD', name: "Chicago O'Hare" } },
  stops: [
    { key: 'lisbon', name: 'Lisbon', country: 'Portugal', countryCode: 'PT', lat: 38.72, lng: -9.14, tz: 'Europe/Lisbon', currency: 'EUR', nights: 4, airport: { iata: 'LIS', name: 'Lisbon Airport', km: 7 } },
    { key: 'porto', name: 'Porto', country: 'Portugal', countryCode: 'PT', lat: 41.15, lng: -8.61, tz: 'Europe/Lisbon', currency: 'EUR', nights: 2, airport: { iata: 'OPO', name: 'Porto Airport', km: 11 } }
  ],
  windowFrom: '2027-03-01',
  windowTo: '2027-10-31',
  nights: 6,
  adults: 2,
  budget: { amount: 3600, currency: 'USD', per: 'group' },
  diet: ['vegetarian', 'eggless'],
  dietNote: 'Vegetarian, no eggs. Dairy is fine.',
  pace: 'steady',
  interests: ['food', 'architecture'],
  mustDo: ['Sintra'],
  avoid: [],
  assumed: ['Flying from Chicago', 'One room for two']
};

/** A smooth year around a warmest week, for the demo. */
export const sampleWeeks = (coldHigh: number, warmHigh: number, dryWeek = 29): ClimateWeek[] =>
  Array.from({ length: 52 }, (_, week) => {
    const warm = (1 + Math.cos(((week - dryWeek) / 52) * 2 * Math.PI)) / 2;
    const high = Math.round((coldHigh + (warmHigh - coldHigh) * warm) * 10) / 10;
    const low = Math.round((high - 7 - 2 * warm) * 10) / 10;
    return {
      week,
      highC: { low: high - 3, mid: high, high: high + 4 },
      lowC: { low: low - 3, mid: low, high: low + 2 },
      wet: Math.round((0.42 - 0.38 * warm) * 100) / 100,
      rainMm: Math.round((3.4 - 3.2 * warm) * 10) / 10
    };
  });

const READ = '2026-12-30T12:00:00.000Z';

const FARES = 'https://www.google.com/travel/flights?q=Flights%20from%20ORD%20to%20LIS%20on%20{depart}%20through%20{return}';
/** One flight with the times of the day it was priced for. Into Lisbon and out of Porto, on one ticket. */
const fly = (key: string, name: string, low: number, more: Partial<TripOption>): TripOption => ({
  key, mode: 'flight', name, stops: more.layovers?.length ?? 0, minutesBasis: 'live',
  price: { low, currency: 'USD', per: 'person', basis: 'live', covers: 'round trip, economy, back from Porto', when: '2027-06-28', src: ['s-live'] },
  pros: [], cons: [], links: [{ label: 'See fares for these dates', provider: 'Google Flights', template: FARES }], src: ['s-live'], ...more
});
/** The way home on the same ticket: its price is in the way out. */
const back = (key: string, name: string, more: Partial<TripOption>): TripOption => ({
  key, mode: 'flight', name, stops: more.layovers?.length ?? 0, minutesBasis: 'live', withOut: true, pros: [], cons: [], links: [], src: ['s-live'], ...more
});

export const sampleTripBoard = (): TripBoardData => {
  const board = emptyTripBoard(structuredClone(brief), { tripId: 'sample-lisbon', runId: 'sample-run', asOf: READ });
  const src = (key: string, url: string, title: string, snippet: string, credit?: string) => ({
    key, url, title, site: new URL(url).hostname.replace(/^www\./, ''), snippet, readAt: READ, ...(credit ? { credit } : {})
  });
  board.sources = [
    src('s-climate', 'https://power.larc.nasa.gov/', 'NASA POWER daily weather records', 'Daily highs, lows and rain for this place, 2006 to 2025.', 'NASA POWER'),
    src('s-live', 'https://www.google.com/travel/flights', 'Sample fares for June 28 to July 4', 'Sample figure for the gallery. A real board shows the flight, its times and when the fare was seen.'),
    src('s-fares', 'https://www.google.com/travel/flights', 'Sample fares by month', 'Sample figure for the gallery. A real board shows the words the fare was read from.'),
    src('s-rail', 'https://www.cp.pt/', 'CP, trains of Portugal', 'Sample words from the rail operator about the Lisbon to Porto service.'),
    src('s-guide', 'https://en.wikivoyage.org/wiki/Lisbon', 'Lisbon travel guide', 'Sample words from the guide about getting around the city by tram and metro.', 'Wikivoyage, CC BY-SA 4.0'),
    src('s-osm', 'https://www.openstreetmap.org/', 'OpenStreetMap', 'diet:vegetarian=only, opening_hours=Tu-Su 12:00-22:00', 'OpenStreetMap contributors, ODbL'),
    src('s-advice', 'https://travel.state.gov/', 'Travel advisories', 'Sample words from the advisory for this country.'),
    src('s-fx', 'https://frankfurter.dev', 'Frankfurter (central bank reference rates)', '1 USD = 0.87 EUR'),
    src('s-holiday', 'https://date.nager.at/', 'Public holidays', 'Freedom Day, 25 April')
  ];
  board.climate = [
    { placeKey: 'lisbon', weeks: sampleWeeks(15, 28), years: '2006 to 2025', src: ['s-climate'] },
    { placeKey: 'porto', weeks: sampleWeeks(14, 25), years: '2006 to 2025', src: ['s-climate'] }
  ];
  board.monthPrices = ([
    ['2027-03', 520], ['2027-04', 610], ['2027-05', 680], ['2027-06', 890], ['2027-07', 960], ['2027-08', 940], ['2027-09', 720], ['2027-10', 560]
  ] as const).map(([month, low]) => ({ what: 'flight', month, low, high: low + 140, currency: 'USD', per: 'person', basis: 'reported', covers: 'round trip, economy', src: ['s-fares'] }));
  board.rates = [{ from: 'USD', to: 'EUR', rate: 0.87, date: '2026-12-29', src: ['s-fx'] }];
  board.legs = [
    {
      key: 'leg-out', kind: 'main', from: 'home', to: 'lisbon', fromName: 'Chicago', toName: 'Lisbon',
      options: [
        fly('fly-stop', 'United Airlines', 890, {
          minutes: 690, departs: '2027-06-28T16:30', arrives: '2027-06-29T10:00', flights: ['UA1914', 'UA64'], layovers: [{ at: 'EWR', name: 'Newark', minutes: 135 }],
          pros: [{ text: 'Lowest fare found for these dates', src: ['s-live'] }], cons: [{ text: 'No checked bag in this price', src: ['s-live'] }]
        }),
        fly('fly-direct', 'TAP Air Portugal', 1012, {
          minutes: 490, departs: '2027-06-28T18:05', arrives: '2027-06-29T08:15', flights: ['TP218'],
          pros: [{ text: 'Checked bag in the price', src: ['s-live'] }], cons: []
        }),
        fly('fly-montreal', 'Air Canada', 934, {
          minutes: 765, departs: '2027-06-28T14:20', arrives: '2027-06-29T09:05', flights: ['AC7664', 'AC812'], layovers: [{ at: 'YUL', name: 'Montreal', minutes: 210 }],
          pros: [], cons: [{ text: 'A wait of 3 h 30 min in Montreal (YUL)', src: ['s-live'] }]
        })
      ]
    },
    {
      key: 'leg-lis-opo', kind: 'between', from: 'lisbon', to: 'porto', fromName: 'Lisbon', toName: 'Porto',
      options: [
        {
          key: 'train', mode: 'train', name: 'Alfa Pendular', minutes: 180, minutesBasis: 'published', km: 336, runs: 'Several a day',
          price: { low: 30, high: 45, currency: 'EUR', per: 'person', basis: 'published', covers: 'one way, second class', src: ['s-rail'] },
          pros: [{ text: 'City centre to city centre', src: ['s-rail'] }], cons: [{ text: 'Cheapest seats go early', src: ['s-rail'] }],
          links: [{ label: 'Book', provider: 'CP', template: 'https://www.cp.pt/passageiros/en' }], src: ['s-rail']
        },
        {
          key: 'bus', mode: 'bus', name: 'Express coach', minutes: 210, minutesBasis: 'reported', km: 313,
          price: { low: 9, high: 22, currency: 'EUR', per: 'person', basis: 'reported', covers: 'one way', src: ['s-guide'] },
          pros: [{ text: 'Usually the cheapest', src: ['s-guide'] }], cons: [], links: [{ label: 'See times', provider: 'Rome2Rio', template: 'https://www.rome2rio.com/s/Lisbon/Porto' }], src: ['s-guide']
        },
        {
          key: 'car', mode: 'car', name: 'Drive', minutes: 185, minutesBasis: 'estimate', km: 313, pros: [], cons: [{ text: 'Tolls on the motorway', src: ['s-guide'] }],
          links: [{ label: 'Route', provider: 'Google Maps', template: 'https://www.google.com/maps/dir/?api=1&origin=Lisbon&destination=Porto&travelmode=driving' }], src: ['s-guide']
        }
      ]
    },
    {
      key: 'leg-home', kind: 'main', from: 'porto', to: 'home', fromName: 'Porto', toName: 'Chicago',
      options: [
        back('home-stop', 'United Airlines', { minutes: 760, departs: '2027-07-04T11:25', arrives: '2027-07-04T18:05', flights: ['UA145', 'UA1021'], layovers: [{ at: 'EWR', name: 'Newark', minutes: 140 }] }),
        back('home-tap', 'TAP Air Portugal', { minutes: 805, departs: '2027-07-04T08:10', arrives: '2027-07-04T15:35', flights: ['TP1929', 'TP217'], layovers: [{ at: 'LIS', name: 'Lisbon', minutes: 125 }] })
      ]
    }
  ];
  board.stays = [
    {
      key: 'stay-1', name: 'Sample guesthouse in Alfama', placeKey: 'lisbon', area: 'Alfama', kind: 'Guesthouse', lat: 38.713, lng: -9.13,
      price: { low: 110, high: 160, currency: 'EUR', per: 'night', basis: 'reported', covers: 'double room', src: ['s-guide'] },
      rating: { value: 8.7, outOf: 10, count: 412, platform: 'Sample reviews', src: ['s-guide'] },
      pros: [{ text: 'Guests like the view and the quiet', src: ['s-guide'] }], cons: [{ text: 'Steep walk up, no lift', src: ['s-guide'] }],
      fits: [{ text: 'Breakfast can be made without eggs', src: ['s-guide'] }],
      links: [{ label: 'Prices for these dates', provider: 'Booking.com', template: 'https://www.booking.com/searchresults.html?ss=Alfama%2C%20Lisbon&checkin={depart}&checkout={return}&group_adults={adults}' }], src: ['s-guide']
    }
  ];
  board.food = [
    {
      key: 'food-1', name: 'Sample vegetarian kitchen', placeKey: 'lisbon', area: 'Chiado', cuisine: 'Portuguese', lat: 38.711, lng: -9.142, match: 'all',
      matchWhy: 'OpenStreetMap: diet:vegetarian=only', hours: 'Tu-Su 12:00-22:00', pros: [{ text: 'The whole menu is vegetarian', src: ['s-osm'] }], cons: [{ text: 'Closed on Mondays', src: ['s-osm'] }],
      links: [{ label: 'Directions', provider: 'Google Maps', template: 'https://www.google.com/maps/search/?api=1&query=38.711,-9.142' }], src: ['s-osm']
    },
    { key: 'food-2', name: 'Sample tavern', placeKey: 'porto', cuisine: 'Portuguese', lat: 41.142, lng: -8.612, match: 'ask', matchWhy: 'No page says what it can cook without eggs', pros: [], cons: [], links: [], src: ['s-osm'] }
  ];
  board.sights = [
    {
      key: 'sight-1', name: 'Belém Tower', placeKey: 'lisbon', kind: 'Landmark', why: 'A river fort from the 1500s', lat: 38.6916, lng: -9.216, minutes: 60,
      price: { low: 8, currency: 'EUR', per: 'ticket', basis: 'reported', src: ['s-guide'] }, bookAhead: { text: 'Queues are long by late morning', src: ['s-guide'] },
      pros: [], cons: [], links: [{ label: 'Tickets', provider: 'Museums of Portugal', template: 'https://www.museusemonumentos.pt/' }], src: ['s-guide']
    },
    { key: 'sight-2', name: 'Sintra', placeKey: 'lisbon', kind: 'Day trip', why: 'Palaces in the hills, 40 minutes by train', lat: 38.7876, lng: -9.3906, minutes: 360, pros: [], cons: [], links: [], src: ['s-guide'] },
    { key: 'sight-3', name: 'Ribeira', placeKey: 'porto', kind: 'Old town', why: 'Riverside streets below the bridge', lat: 41.1406, lng: -8.613, minutes: 120, pros: [], cons: [], links: [], src: ['s-guide'] }
  ];
  board.events = [
    { key: 'e1', name: 'Freedom Day', from: '04-25', to: '04-25', yearly: true, kind: 'holiday', effect: 'Many shops and museums close', src: ['s-holiday'] },
    { key: 'e2', name: 'Festas de Lisboa', from: '06-01', to: '06-30', yearly: true, placeKey: 'lisbon', kind: 'festival', effect: 'Street parties; rooms fill up', src: ['s-guide'] }
  ];
  board.moods = [
    { month: 3, crowds: 'quiet', src: ['s-guide'] },
    { month: 5, crowds: 'normal', src: ['s-guide'] },
    { month: 7, crowds: 'busy', text: 'The busiest and hottest weeks', src: ['s-guide'] },
    { month: 8, crowds: 'busy', src: ['s-guide'] }
  ];
  board.notes = [
    { key: 'n1', topic: 'advice', level: 'Level 1: Exercise normal precautions', tone: 'ok', text: 'Sample advisory text for the gallery.', src: ['s-advice'] },
    { key: 'n2', topic: 'power', text: 'Type C and F sockets, 230 V', src: ['s-guide'] }
  ];
  board.budget = {
    currency: 'USD',
    lines: [
      { key: 'b-fly', label: 'Flights', low: 1360, high: 1640, basis: 'reported', how: '2 people, round trip', scales: 'month-flight', src: ['s-fares'] },
      { key: 'b-stay', label: 'Rooms', low: 760, high: 1100, basis: 'reported', how: '6 nights, one room', scales: 'nights', src: ['s-guide'] },
      { key: 'b-train', label: 'Lisbon to Porto', low: 69, high: 103, basis: 'published', how: '2 people, one way', scales: 'fixed', src: ['s-rail'] }
    ],
    missing: ['Food', 'Travel insurance']
  };
  board.days = [
    { key: 'd1', n: 1, title: 'Fly to Lisbon', items: [{ key: 'd1-1', part: 'afternoon', kind: 'travel', ref: 'leg-out', title: 'Chicago to Lisbon', note: 'You land the next morning.' }] },
    {
      key: 'd2', n: 2, placeKey: 'lisbon', title: 'Belém and the river', items: [
        { key: 'd2-1', part: 'morning', kind: 'sight', ref: 'sight-1', title: 'Belém Tower' },
        { key: 'd2-2', part: 'midday', kind: 'food', ref: 'food-1', title: 'Lunch in Chiado', hop: { mode: 'car', minutes: 18, km: 7.4 } }
      ]
    },
    { key: 'd3', n: 3, placeKey: 'lisbon', title: 'Sintra', items: [{ key: 'd3-1', part: 'morning', kind: 'sight', ref: 'sight-2', title: 'Palaces of Sintra' }] },
    {
      key: 'd4', n: 4, placeKey: 'lisbon', title: 'A slow day in Alfama', items: [
        { key: 'd4-1', part: 'morning', kind: 'free', title: 'Walk the lanes of Alfama', note: 'Nothing here needs a ticket.' },
        { key: 'd4-2', part: 'evening', kind: 'food', ref: 'food-1', title: 'Dinner in Chiado' }
      ]
    },
    {
      key: 'd5', n: 5, placeKey: 'porto', title: 'On to Porto', items: [
        { key: 'd5-1', part: 'morning', kind: 'travel', ref: 'leg-lis-opo', title: 'Train to Porto' },
        { key: 'd5-2', part: 'afternoon', kind: 'sight', ref: 'sight-3', title: 'Ribeira' }
      ]
    },
    {
      key: 'd6', n: 6, placeKey: 'porto', title: 'A day in Porto', items: [
        { key: 'd6-1', part: 'morning', kind: 'free', title: 'Porto at your own pace' },
        { key: 'd6-2', part: 'evening', kind: 'food', ref: 'food-2', title: 'Dinner by the river' }
      ]
    },
    { key: 'd7', n: 7, title: 'Home to Chicago', items: [{ key: 'd7-1', part: 'morning', kind: 'travel', ref: 'leg-home', title: 'Porto to Chicago' }] }
  ];
  board.phrase = { language: 'Portuguese', lang: 'pt-PT', text: 'Sou vegetariano e não como ovos. Posso comer laticínios.', means: 'I am vegetarian and do not eat eggs. Dairy is fine.', machine: true };
  board.gaps = [
    { key: 'g1', section: 'flights', text: 'Exact fares were read for one pair of dates. The other months are typical fares.', links: [{ label: 'Exact fares', provider: 'Google Flights', template: FARES }] }
  ];
  board.status = board.status.map((s) => ({
    ...s,
    state: s.key === 'news' || s.key === 'photos' ? 'none' : s.key === 'flights' ? 'partial' : 'ready',
    asOf: READ,
    ...(s.key === 'news' ? { note: 'No recent news that changes a trip' } : {})
  }));
  return board;
};
