// Samples for the cards of a journey (money, departures, flights, passes, phrases), for the gallery and the tests: made
// up, but shaped like the real answers. Everything is counted from now, so a sample is never over.
import type { BoardingPassArtifact, TripBudgetArtifact, CurrencyConverterArtifact, DepartureBoardArtifact, FlightStatusArtifact, LocalCheatsheetArtifact, ItineraryArtifact, LoyaltyWalletArtifact, TransitDeparture } from '../../../apiTypes';
import { agoIso, relDay, relHours } from './demoDates';

/** A made-up year of a rate: a slow swing with a kink, one point a week and one a working day for the last month. */
const rates = (base: number, swing: number, now: Date) => {
  const at = (n: number): number => Number((base * (1 + swing * (0.55 * Math.sin((n + 40) / 47) + 0.3 * Math.sin(n / 17) + 0.12 * Math.sin(n / 5.3)))).toPrecision(5));
  const point = (n: number) => ({ date: relDay(-n, now), rate: at(n) });
  const working = (n: number): boolean => ![0, 6].includes(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n).getDay());
  const month = Array.from({ length: 30 }, (_, i) => 30 - i).filter(working).map(point);
  return { month, year: [...Array.from({ length: 48 }, (_, i) => point(364 - i * 7)), ...month.filter((_, i) => (month.length - 1 - i) % 5 === 0)] };
};

export const dollarsToYen = (now = new Date()): CurrencyConverterArtifact => {
  const { month, year } = rates(151, 0.075, now);
  const last = month[month.length - 1];
  return { from: 'USD', to: 'JPY', rate: last.rate, amount: 100, converted: last.rate * 100, date: last.date, series: month, year, stamp: { source: 'Sample figures', at: last.date, timing: 'daily', note: 'Central bank reference rate' } };
};
/** The hard one: very large amounts, and a card saved before the year was kept. */
export const poundsToDong = (now = new Date()): CurrencyConverterArtifact => {
  const { month } = rates(33_480, 0.04, now);
  const last = month[month.length - 1];
  return { from: 'GBP', to: 'VND', rate: last.rate, amount: 2500, converted: last.rate * 2500, date: last.date, series: month, stamp: { source: 'Sample figures', at: last.date, timing: 'daily' } };
};

type Leaves = Partial<TransitDeparture> & { late?: number; calls?: [string, number][] };
const leaves = (now: Date) => {
  const at = (minutes: number): string => new Date(now.getTime() + minutes * 60_000).toISOString();
  return (minutes: number, line: string, mode: TransitDeparture['mode'], to: string, { late, calls, ...rest }: Leaves = {}): TransitDeparture => ({
    line, mode, to, planned: at(minutes), ...(late === undefined ? {} : { expected: at(minutes + late) }), ...rest, ...(calls ? { stops: calls.map(([name, after]) => ({ name, at: at(minutes + after) })) } : {})
  });
};
const boardSource = (now: Date, minutesAgo = 1): DepartureBoardArtifact['source'] => ({ name: 'Sample timetable', url: 'https://example.com/', at: new Date(now.getTime() - minutesAgo * 60_000).toISOString() });

export const harbourBoard = (now = new Date()): DepartureBoardArtifact => {
  const go = leaves(now);
  return {
    station: 'Harbour Central', tz: 'Europe/Zurich',
    departures: [
      go(4, 'S12', 'train', 'Old Mill', { late: 0, platform: '7', operator: 'Sample Rail', calls: [['Lakeside', 6], ['Mill Road', 13], ['Old Mill', 21]] }), go(6, '11', 'tram', 'Lakeside', { late: 2 }), go(9, 'IC 5', 'train', 'North Cape', { late: 6, platform: '4', moved: true, operator: 'Sample Rail', calls: [['Riverside', 18], ['Westbridge', 41], ['North Cape', 74]] }),
      go(12, '31', 'bus', 'Hospital'), go(16, 'S3', 'train', 'Eastbrook', { platform: '2', cancelled: true, operator: 'Sample Rail' }), go(21, '4', 'tram', 'Botanic garden', { late: 0 }), go(31, 'S3', 'train', 'Eastbrook', { late: 1, platform: '2', operator: 'Sample Rail' }), go(34, 'IR 70', 'train', 'Riverside', { late: 0, platform: '9', operator: 'Sample Rail' })
    ],
    others: ['Harbour Central, bus station', 'Harbour West'], source: boardSource(now)
  };
};
/** The hard one: read a while ago, long names, one cancelled with nothing else going there. */
export const oldBoard = (now = new Date()): DepartureBoardArtifact => {
  const go = leaves(now);
  return {
    station: 'Llanfairpwllgwyngyllgogerychwyrndrobwll', tz: 'Europe/London', source: boardSource(now, 22),
    departures: [go(3, 'Rail replacement bus', 'bus', 'Holyhead, harbour side entrance', { late: 14 }), go(8, 'Coastal', 'train', 'Bangor', { cancelled: true, platform: '1' }), go(55, 'Coastal', 'train', 'Holyhead', { platform: '1' })]
  };
};

/** In the air, a little late at both ends, with its reported position. */
export const pacificFlight = (now = new Date()): FlightStatusArtifact => {
  const at = (minutes: number): string => new Date(now.getTime() + minutes * 60_000).toISOString();
  return {
    airline: 'United', flightNumber: 'UA2402', status: 'active', live: true, delayMin: 17, asOf: at(-4), aircraft: 'B77W',
    departure: { code: 'SFO', city: 'San Francisco', airport: 'San Francisco International', tz: 'America/Los_Angeles', lat: 37.62, lng: -122.375, scheduled: at(-407), actual: at(-390), delayMin: 17, terminal: 'I', gate: 'G92' },
    arrival: { code: 'HND', city: 'Tokyo', airport: 'Haneda', tz: 'Asia/Tokyo', lat: 35.55, lng: 139.787, scheduled: at(233), estimated: at(246), delayMin: 13, terminal: '3' },
    progressPct: 62, progressFrom: 'position', position: { lat: 48.9, lng: 176.4, at: at(-9) }, distanceKm: 8290, leftKm: 3160, altitudeM: 10_600, speedKmh: 905,
    source: { name: 'Sample flight data', url: 'https://example.com/', at: at(-4) }
  };
};
/** Later today and late: when to set out, and whether the next one still fits. */
export const eveningFlight = (now = new Date()): FlightStatusArtifact => {
  const at = (minutes: number): string => new Date(now.getTime() + minutes * 60_000).toISOString();
  return {
    airline: 'Sample Air', flightNumber: 'SA318', status: 'scheduled', live: true, delayMin: 55, asOf: at(-1), distanceKm: 1450,
    departure: { code: 'CDG', city: 'Paris', airport: 'Charles de Gaulle', tz: 'Europe/Paris', lat: 49.013, lng: 2.55, scheduled: at(295), estimated: at(350), terminal: '2E' },
    arrival: { code: 'LIS', city: 'Lisbon', airport: 'Humberto Delgado', tz: 'Europe/Lisbon', lat: 38.774, lng: -9.134, scheduled: at(450), estimated: at(495), terminal: '1' },
    progressPct: 0, source: { name: 'Sample flight data', url: 'https://example.com/', at: at(-1) }
  };
};
export const cancelledFlight = (now = new Date()): FlightStatusArtifact => {
  const f = eveningFlight(now);
  return { ...f, flightNumber: 'SA320', status: 'cancelled', delayMin: undefined, departure: { ...f.departure!, estimated: undefined }, arrival: { ...f.arrival!, estimated: undefined } };
};

/** Three days from now, with everything a pass says. */
export const tokyoPass = (): BoardingPassArtifact => ({
  airline: 'United', flightNumber: 'UA 2402', from: { code: 'SFO', city: 'San Francisco', time: '09:15', date: relDay(3), terminal: 'I', tz: 'America/Los_Angeles' }, to: { code: 'HND', city: 'Tokyo', time: '13:05', date: relDay(4), tz: 'Asia/Tokyo' },
  gate: 'G92', seat: '21A', boardingGroup: '2', boardingTime: '08:35', passenger: 'A. Traveler', status: 'on-time', confirmation: 'K8X2QF', fareClass: 'Economy Plus (W)', baggage: '1 checked, 1 carry-on', durationMin: 665, aircraft: 'Boeing 787-9',
  notes: ['The bag has to be handed in an hour before the flight leaves.', 'Vegetarian meal is booked.']
});
/** The hard one: hardly anything known, long names, a changed status. */
export const barePass = (): BoardingPassArtifact => ({
  airline: 'Sample Regional Airways', flightNumber: 'SR 7741', from: { code: 'YYT', city: "St. John's, Newfoundland and Labrador", time: '18:40', tz: 'America/St_Johns' }, to: { code: 'YHZ', city: 'Halifax' }, status: 'delayed', statusNote: 'New time expected at 19:30'
});

/** Day five of eleven, with the days written down, two currencies and something that is not counted. */
export const japanBudget = (): TripBudgetArtifact => ({
  title: 'Japan trip budget', currency: 'USD', total: 3000, spent: 1312, startDate: relDay(-4), endDate: relDay(6),
  other: { currency: 'JPY', rate: 149.62, date: relDay(-1), source: { name: 'Sample central bank rates', url: 'https://example.com/' } }, notCounted: ['the flights'],
  categories: [{ label: 'Stay', spent: 520, budget: 1200 }, { label: 'Food', spent: 432, budget: 600 }, { label: 'Transport', spent: 180, budget: 400 }, { label: 'Shopping', spent: 180, budget: 150 }],
  expenses: [
    { label: 'Hotel in Asakusa, first nights', amount: 520, date: relDay(-4), kind: 'Stay' }, { label: 'Dinner in Ueno', amount: 64, date: relDay(-4), kind: 'Food' },
    { label: 'Market and lunch', amount: 88, date: relDay(-3), kind: 'Food' }, { label: 'Train tickets', amount: 132, date: relDay(-3), kind: 'Transport' }, { label: 'Tea bowl', amount: 180, date: relDay(-2), kind: 'Shopping' },
    { label: 'Sushi counter', amount: 146, date: relDay(-2), kind: 'Food' }, { label: 'Bus day passes', amount: 48, date: relDay(-1), kind: 'Transport' }, { label: 'Noodles, coffee', amount: 52, date: relDay(-1), kind: 'Food' }, { label: 'Breakfast and lunch', amount: 82, date: relDay(0), kind: 'Food' }
  ]
});
/** The hard one: over budget near the end, big numbers, no days known, kinds that do not add up. */
export const overBudget = (): TripBudgetArtifact => ({
  title: 'Familienurlaub an der Ostsee', currency: 'IDR', total: 45_000_000, spent: 48_350_000, startDate: relDay(-9), endDate: relDay(1),
  categories: [{ label: 'Ferienwohnungsendreinigung', spent: 21_000_000, budget: 20_000_000 }, { label: 'Food', spent: 18_400_000 }]
});

/** Numbers and plugs from a source, phrases by topic, and what somebody from home has to bring. */
export const tokyoSheet = (): LocalCheatsheetArtifact => ({
  destination: 'Tokyo', countryCode: 'JP', language: 'Japanese', languageCode: 'ja', currency: 'Yen (JPY)',
  sourced: { country: 'Japan', plugs: ['NEMA 1-15', 'NEMA 5-15'], volts: ['100 V'], emergency: [{ number: '110', for: 'police' }, { number: '119', for: 'ambulance, fire' }], source: { name: 'Sample country facts', url: 'https://example.com/' } },
  home: { country: 'Germany', plugs: ['Europlug', 'Schuko'], volts: ['230 V'] },
  tipping: 'Not customary; it can cause confusion', cashNorm: 'Cards are common, but carry cash for small shops and shrines', tapWater: 'Safe to drink',
  phrases: [
    { local: 'すみません', meaning: 'Excuse me, sorry', say: 'soo-mee-mah-sen', topic: 'Every day' }, { local: 'ありがとうございます', meaning: 'Thank you', say: 'ah-ree-gah-toh go-zai-mas', topic: 'Every day' },
    { local: '英語を話せますか？', meaning: 'Do you speak English?', say: 'ay-go o ha-na-seh-mas-ka', topic: 'Every day' }, { local: 'お会計お願いします', meaning: 'The bill, please', say: 'o-kai-kay o-neh-gai shi-mas', topic: 'Eating' },
    { local: 'これをください', meaning: 'This one, please', say: 'ko-reh o koo-da-sai', topic: 'Eating' }, { local: '駅はどこですか？', meaning: 'Where is the station?', say: 'eh-kee wa do-ko des-ka', topic: 'Getting around' }
  ],
  warnings: ['People in the street who offer a free guide to bars'], etiquette: ['Stand on the left on escalators', 'No phone calls on trains', 'Take your rubbish with you, bins are rare']
});
/** The hard one: a country nobody gives a number for, no source for the plug, long words, right to left. */
export const oldSheet = (): LocalCheatsheetArtifact => ({
  destination: 'Marrakesh', countryCode: 'MA', official: { title: 'sample travel advice', url: 'https://example.com/' }, language: 'Arabic', plug: 'Type C / E', voltage: '220V',
  phrases: [{ local: 'أين أقرب صيدلية من فضلك؟', meaning: 'Where is the nearest pharmacy, please?', say: 'ayna aqrab saydaliya min fadlik' }]
});

/** Points about to go, two tiers on one scale, and two bookings to compare. */
export const threePrograms = (): LoyaltyWalletArtifact => ({
  title: 'Your programs',
  cards: [
    { program: 'Sample Air Miles', member: 'A. Traveler', number: '1234', points: 84_200, pointsLabel: 'miles', tier: 'Gold', tierProgress: { value: 8200, max: 12_000, nextTier: 'Platinum', by: relDay(77) } },
    { program: 'Harbour Hotels', member: 'A. Traveler', number: '5678', points: 61_500, pointsLabel: 'points', tier: 'Silver', tierProgress: { value: 38, max: 75, nextTier: 'Gold', unit: 'nights', by: relDay(77) }, expiry: relDay(260), expiring: 12_000 },
    { program: 'Coast Rail', points: 3180, pointsLabel: 'points', tier: 'Basic', expiry: relDay(41) }
  ],
  offers: [{ label: 'Lisbon, one way', program: 'Sample Air Miles', points: 24_000, cash: 412, fees: 38, currency: 'USD' }, { label: 'Kyoto, two nights', program: 'Harbour Hotels', points: 76_000, cash: 520, currency: 'USD' }]
});
/** The hard one: seven programs, long names, nothing known but names and a few balances. */
export const sevenPrograms = (): LoyaltyWalletArtifact => ({
  cards: [{ program: 'Bundesbahn-Vielfahrerprogramm Komfortstatus' }, { program: 'Corner coffee', points: 7, pointsLabel: 'stamps' }, { program: 'Grocery', points: 1_284_300 }, { program: 'Bookshop', points: 90, expiry: 'at the end of the year' }, { program: 'Pharmacy', points: 412 }, { program: 'Cinema', points: 0 }, { program: 'Fuel', points: 88 }]
});

/**
 * Today, half way through: a visit going on, a table that will not wait, a garden that shuts too early, rain on the way.
 * Everything is on one day, from four hours before now to a little over six after; at night it is laid around the
 * nearest hour with room for that.
 */
export const dayOut = (now = new Date()): ItineraryArtifact => {
  const middle = new Date(now);
  if (now.getHours() < 5) middle.setHours(5, 0, 0, 0);
  else if (now.getHours() >= 17) middle.setHours(17, 0, 0, 0);
  const at = (h: number) => relHours(h, middle).slice(11, 16);
  const date = relHours(0, middle).slice(0, 10);
  const wet = Number(at(3).slice(0, 2));
  const spot = (name: string, lat: number, lng: number, h: number, more: object) => ({ name, lat, lng, time: at(h), ...more });
  const way = (minutes: number, km: number, line: [number, number][], drive?: number) => ({ way: { mode: 'walk' as const, minutes, km, line, ...(drive ? { drive: { minutes: drive, km: km * 1.3 } } : {}) } });
  const picture = (file: string, alt: string) => ({ photo: { url: `/assets/original-looks/${file}.webp`, alt, credit: 'Drawing: DreamStream sample library', pageUrl: 'https://example.com/' } });
  return {
    title: 'A day on foot by the river', destination: 'Lisbon, Portugal', startDate: date, endDate: date, currency: 'EUR', tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    source: { name: 'Sample map data', url: 'https://example.com/', at: agoIso(12) },
    weather: {
      daily: [{ date, minC: 14, maxC: 21, description: 'Partly cloudy', precipProb: 70, sunset: `${date}T18:52` }],
      hourly: Array.from({ length: 24 }, (_, h) => ({ time: `${date}T${String(h).padStart(2, '0')}:00`, tempC: 17, precipProb: Math.abs(h - wet) <= 1 ? 70 : Math.abs(h - wet) === 2 ? 35 : 5 })),
      source: { name: 'Sample forecast', url: 'https://example.com/', at: agoIso(40) }
    },
    days: [{
      date,
      stops: [
        spot('Tile museum', 38.7247, -9.1137, -2.5, { kind: 'sight', durationMin: 90, cost: 8, hours: `Mo-Su ${at(-4)}-${at(3)}`, ...picture('hat-shop', 'A shop front with a striped awning') }),
        spot('Riverside market', 38.7139, -9.1225, -0.5, { kind: 'shopping', durationMin: 60, hours: '24/7', notes: 'The stalls at the back take cash only.', ...way(24, 1.8, [[38.7247, -9.1137], [38.7218, -9.1152], [38.7177, -9.1189], [38.7139, -9.1225]]) }),
        spot('Harbour kitchen', 38.7078, -9.1366, 1, { kind: 'food', durationMin: 75, cost: 34, booked: true, address: 'Pier 4', ...way(21, 1.6, [[38.7139, -9.1225], [38.7109, -9.1268], [38.7089, -9.1331], [38.7078, -9.1366]]) }),
        spot('Castle garden', 38.7139, -9.1335, 2.75, { kind: 'sight', durationMin: 90, cost: 12, hours: `Mo-Su 06:00-${at(3.75)}`, ...way(16, 1.1, [[38.7078, -9.1366], [38.7103, -9.1352], [38.7139, -9.1335]]), ...picture('orchard', 'An arcade of glass with planters') }),
        spot('Evening viewpoint', 38.7189, -9.1323, 4.75, { kind: 'sight', ...way(38, 2.9, [[38.7139, -9.1335], [38.7171, -9.1309], [38.7189, -9.1323]], 11) }),
        { name: 'Boat across the river', kind: 'ferry', time: at(6), booked: false, cost: 4, transport: { mode: 'ferry', from: 'Pier 2', to: 'South bank', depart: at(6), arrive: at(6.25) } }
      ]
    }]
  };
};
/** The hard one: a trip saved earlier with several days in it, no hours, no ways, and prices for some stops only. */
export const savedTrip = (): ItineraryArtifact => ({
  title: 'Tokyo in 3 days',
  destination: 'Tokyo, Japan',
  startDate: relDay(12),
  endDate: relDay(14),
  travelers: 2,
  currency: 'USD',
  budget: { total: 1400, lines: [{ label: 'Hotel (2 nights)', amount: 520 }, { label: 'Food', amount: 360 }, { label: 'Transit & passes', amount: 120 }, { label: 'Tickets & museums', amount: 180 }] },
  days: [
    {
      label: 'Day 1 — Classic east side', date: relDay(12), summary: 'Land, drop bags, then Asakusa to the river and electric town.',
      stops: [
        { time: '06:55', name: 'SFO → HND', kind: 'flight', cost: 940, durationMin: 660, transport: { mode: 'flight', from: 'San Francisco (SFO)', to: 'Tokyo Haneda (HND)', carrier: 'ANA', code: 'NH 7', depart: '06:55', arrive: '11:25' } },
        { time: '12:10', name: 'Haneda → Asakusa', kind: 'train', cost: 6, durationMin: 45, transport: { mode: 'train', from: 'Haneda Airport', to: 'Asakusa Stn', carrier: 'Keikyū + Toei Asakusa Line', depart: '12:10', arrive: '12:55' } },
        { time: '14:00', name: 'Sensō-ji Temple', kind: 'sight', lat: 35.7148, lng: 139.7967, notes: 'Arrive mid-afternoon; Nakamise street for snacks.', durationMin: 90 },
        { time: '16:00', name: 'Ichiran Asakusa', kind: 'food', lat: 35.7115, lng: 139.7966, cost: 14, notes: 'Solo-booth tonkotsu ramen.' },
        { time: '18:30', name: 'Tokyo Skytree at sunset', kind: 'sight', lat: 35.7101, lng: 139.8107, cost: 21 }
      ]
    },
    {
      label: 'Day 2 — Shibuya & Harajuku', date: relDay(13), summary: 'Pop culture west side loop, evening bay cruise.',
      stops: [
        { time: '09:00', name: 'Asakusa → Hinode Pier', kind: 'ferry', cost: 8, durationMin: 40, transport: { mode: 'ferry', from: 'Asakusa', to: 'Hinode Pier', carrier: 'Tokyo Cruise Sumida line', depart: '09:00', arrive: '09:40' } },
        { time: '09:30', name: 'Meiji Jingu Shrine', kind: 'sight', lat: 35.6764, lng: 139.6993, durationMin: 90 },
        { time: '11:30', name: 'Takeshita Street', kind: 'shopping', lat: 35.6716, lng: 139.7031, notes: 'Crepes and vintage shops.' },
        { time: '15:00', name: 'Shibuya Crossing & Sky', kind: 'sight', lat: 35.6595, lng: 139.7005, cost: 18 },
        { time: '19:00', name: 'Omoide Yokocho izakaya crawl', kind: 'food', lat: 35.6938, lng: 139.6995, cost: 40 }
      ]
    }
  ],
  tips: ['Get a Suica card in Apple/Google Wallet before landing', 'Most small izakaya are cash-only', 'Trains stop around midnight, so plan the last ride'],
  packing: ['Compact umbrella (afternoon showers)', 'Cash (¥20–30k)', 'Comfortable walking shoes'],
  weather: { description: 'Partly cloudy', tempC: 28, tempF: 82, daily: [{ date: relDay(12), minC: 24, maxC: 31, description: 'Humid, afternoon shower risk', precipProb: 40 }, { date: relDay(13), minC: 24, maxC: 30, description: 'Partly cloudy', precipProb: 20 }] }
});
