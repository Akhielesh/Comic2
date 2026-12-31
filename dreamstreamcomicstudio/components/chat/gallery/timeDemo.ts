// Samples for the world clocks and the trip countdown, for the gallery and the tests: made up, but shaped like the real
// answers. Everything is counted from now, so a sample is never over.
import type { TripCountdownArtifact, WeatherDaily, WorldClocksArtifact } from '../../../apiTypes';

/** A family and an office over four time zones, with a half-hour one. */
export const threeOffices = (): WorldClocksArtifact => ({
  title: 'London, New York and Mumbai',
  zones: [
    { label: 'London', tz: 'Europe/London' },
    { label: 'New York', tz: 'America/New_York' },
    { label: 'Mumbai', tz: 'Asia/Kolkata' }
  ]
});
/** The hard one: no hour of the day when all of them are up. */
export const farApart = (): WorldClocksArtifact => ({
  zones: [
    { label: 'London', tz: 'Europe/London' },
    { label: 'San Francisco, California', tz: 'America/Los_Angeles' },
    { label: 'Auckland', tz: 'Pacific/Auckland' },
    { label: 'Tokyo, Japan', tz: 'Asia/Tokyo', coords: { lat: 35.68, lng: 139.69 } }
  ],
  meet: { minutes: 30 }
});

const day = (now: number, n: number): string => {
  const d = new Date(now + n * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const SKY: [number, string, number, number, number, number][] = [
  [2, 'Partly cloudy', 14, 21, 10, 0], [1, 'Mainly clear', 13, 22, 5, 0], [3, 'Overcast', 15, 20, 35, 0.4], [61, 'Slight rain', 14, 18, 75, 6.2], [80, 'Rain showers', 13, 18, 60, 3.1],
  [2, 'Partly cloudy', 12, 20, 15, 0], [0, 'Clear sky', 11, 21, 5, 0], [1, 'Mainly clear', 12, 22, 5, 0], [3, 'Overcast', 14, 20, 30, 0.2], [61, 'Slight rain', 13, 17, 70, 4.8]
];
const forecast = (now: number): WeatherDaily[] =>
  SKY.map(([code, description, minC, maxC, precipProb, rainMm], i) => ({ date: day(now, i), code, description, minC, maxC, precipProb, rainMm, windKph: 12 + (i % 4) * 3 }));

const KYOTO = { destination: 'Kyoto, Japan', tz: 'Asia/Tokyo', coords: { lat: 35.01, lng: 135.77 } };
const read = (now: number) => ({ description: 'Partly cloudy', tempC: 19, daily: forecast(now), source: { name: 'Sample figures', url: 'https://www.met.no/en' }, readAt: new Date(now - 25 * 60_000).toISOString() });

/** Six days before: the forecast reaches the first days, one thing is late. */
export const kyotoSoon = (now = Date.now()): TripCountdownArtifact => ({
  ...KYOTO,
  title: 'A week in Kyoto',
  startDate: `${day(now, 6)}T09:15`,
  endDate: day(now, 13),
  weather: read(now),
  checklist: [
    { text: 'Book the train from the airport', done: true, by: day(now, -3) },
    { text: 'Reserve the ryokan dinner', by: day(now, -1) },
    { text: 'Order yen from the bank', by: day(now, 3) },
    { text: 'Download the offline map', by: day(now, 5) },
    { text: 'Ask a neighbour to water the plants' }
  ]
});
/** Months away: no forecast yet, what is usual instead, and little on the list. */
export const kyotoFar = (now = Date.now()): TripCountdownArtifact => ({
  ...KYOTO,
  startDate: day(now, 96),
  endDate: day(now, 103),
  weather: {
    ...read(now),
    usual: { highC: { low: 14, mid: 18, high: 23 }, lowC: { low: 4, mid: 8, high: 12 }, wet: 0.31, years: '2016 to 2025', source: { name: 'Sample figures', url: 'https://meteostat.net/en/' } }
  },
  checklist: [{ text: 'Check that the passport is valid', by: day(now, 30) }, { text: 'Book the flights', by: day(now, 21) }]
});
/** On the way: the third day of eight. */
export const kyotoNow = (now = Date.now()): TripCountdownArtifact => ({ ...KYOTO, startDate: day(now, -2), endDate: day(now, 5), weather: read(now), checklist: [{ text: 'Pay the ryokan', by: day(now, 1) }, { text: 'Book the train from the airport', done: true }] });
