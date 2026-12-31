import React from 'react';
import { ChatMarkdown } from './ChatMarkdown';
import { SourcesDemo } from './SourcesDemo';
import { WeatherStation } from './artifacts/WeatherStation';
import { NewsDigest } from './artifacts/NewsDigest';
import { PlacesResults } from './artifacts/PlacesResults';
import { MapArtifactCard } from './artifacts/MapArtifactCard';
import { DirectionsCard } from './artifacts/DirectionsCard';
import { DocumentCard } from './artifacts/DocumentCard';
import { FilesCard } from './artifacts/FilesCard';
import { newsDemo } from './gallery/newsDemo';
import { BOOK_DEMOS } from './gallery/bookDemos';
import { DATA_DEMOS } from './gallery/dataDemos';
import { LEARN_DEMOS } from './gallery/learnDemos';
import { WORK_DEMOS } from './gallery/workDemos';
import { MAIL_DEMOS } from './gallery/mailDemos';
import { CALENDAR_DEMOS } from './gallery/calendarDemos';
import { COMIC_DEMOS } from './gallery/comicDemos';
import { MARKET_DEMOS } from './gallery/marketDemos';
import { MEDIA_DEMOS } from './gallery/mediaDemos';
import { PRODUCT_DEMOS } from './gallery/productDemos';
import { RECALL_DEMOS } from './gallery/recallDemos';
import { CAR_DEMOS } from './gallery/carDemos';
import { DESIGN3D_DEMOS } from './gallery/design3dDemos';
import { HOME_DEMOS } from './gallery/homeDemos';
import { GAME_DEMOS } from './gallery/gameDemos';
import { ROAD_DEMOS } from './gallery/roadDemos';
import { EVIDENCE_DEMOS } from './gallery/evidenceDemos';
import { MEDICINE_DEMOS } from './gallery/medicineDemos';
import { SKY_DEMOS } from './gallery/skyDemos';
import { READER_DEMOS } from './gallery/ReaderDemo';
import { CookAlongCard } from './artifacts/CookAlongCard';
import { cookDemo, cookIdeasDemo, cookPageDemo } from './artifacts/cook/cookDemo';
import { DensityProvider } from './artifacts/kit';
import { madeFileDemo, madeFilesDemo, madeFilesTroubleDemo } from './gallery/madeFilesDemo';
import { WorldClocks } from './artifacts/WorldClocks';
import { PackingListCard } from './artifacts/PackingListCard';
import { TripCountdown } from './artifacts/TripCountdown';
import { farApart, kyotoFar, kyotoSoon, threeOffices } from './gallery/timeDemo';
import { lyon, threeCities, tromso } from './gallery/weatherDemo';
import { FlightResults } from './artifacts/FlightResults';
import TripBoardCard from './trip/TripBoardCard';
import { sampleTripBoard } from '../../shared/trip/sample';
import { emptyTripBoard, type TripBoardData } from '../../shared/trip/types';
import { DeckDraftCard } from './artifacts/DeckDraftCard';

import { ModelPopularityCard } from '../models/ModelPopularityPanel';
import type { ModelPopularity } from '../../services/modelPopularity';
import { WidgetWall } from './gallery/WidgetWall';
import type { Need } from './gallery/widgetCopy';
import { agoIso, relDate, relDay, relHours, relLabel, relMonth, relMonthYear } from './gallery/demoDates';
import { Button } from '../ds/Button';
import type {
  PackingListArtifact, TripCountdownArtifact,
} from '../../apiTypes';
import type {
  PlacesResultsArtifact,
  MapArtifact, DirectionsArtifact,
  DocumentArtifact,
  FlightResultsArtifact
} from '../../apiTypes';
import type { Balloon, ComicDoc, Page } from '../../shared/comic/doc';
import { deckAdditionDemo, deckDraftDemo, deckHardDemo, deckOlderDemo } from './gallery/deckSample';

const documentDemo: DocumentArtifact = {
  title: 'SQL JOINs — Cheat Sheet',
  subtitle: 'Quick reference · with examples',
  filename: 'sql-joins-cheatsheet',
  content: [
    '## The four core joins',
    '- **INNER JOIN** — rows with a match in *both* tables.',
    '- **LEFT JOIN** — all left rows + matches (NULLs where none).',
    '- **RIGHT JOIN** — all right rows + matches.',
    '- **FULL OUTER JOIN** — everything from both sides.',
    '',
    '```sql',
    'SELECT o.id, c.name',
    'FROM orders o',
    'LEFT JOIN customers c ON c.id = o.customer_id;',
    '```',
    '',
    '> Tip: start from the table you want *all* rows of, then LEFT JOIN the rest.'
  ].join('\n')
};

// A living gallery of the chat's rich-output components, each with sample data, so
// the UI library can be seen and sanity-checked in one place.

const places: PlacesResultsArtifact = {
  query: 'restaurants', near: 'your location', anchor: { lat: 40.7128, lng: -74.006 },
  results: [
    { name: 'Trattoria Bella', category: 'restaurant', cuisine: 'italian', lat: 40.713, lng: -74.005, distanceKm: 0.3, address: '12 Mulberry St', openingHours: 'Mo-Su 11:30-23:00', website: 'https://example.com', rating: 4.6, ratingScale: 5, price: 2, source: 'Foursquare', sourceUrl: 'https://foursquare.com/' },
    { name: 'Corner Cafe', category: 'cafe', cuisine: 'coffee', lat: 40.715, lng: -74.008, distanceKm: 0.6, address: '40 Reade St', openingHours: 'Mo-Fr 07:00-18:00; Sa 08:00-16:00', rating: 4.2, ratingScale: 5, price: 1, source: 'Foursquare', sourceUrl: 'https://foursquare.com/' },
    { name: 'Harbour Noodle Bar', category: 'restaurant', cuisine: 'noodles', lat: 40.7101, lng: -74.0021, distanceKm: 0.9, address: '8 Peck Slip', price: 2, source: 'Foursquare', sourceUrl: 'https://foursquare.com/' }
  ]
};
/** The same card for a diet: how sure the map is of each kitchen, and the words behind it. */
const placesDietDemo: PlacesResultsArtifact = {
  query: 'vegetarian restaurants', near: 'Old Town', anchor: { lat: 50.0875, lng: 14.4213 },
  results: [
    { name: 'Green Table', category: 'restaurant', cuisine: 'vegetarian', lat: 50.0881, lng: 14.4229, distanceKm: 0.2, address: 'Sample Lane 4', openingHours: 'Mo-Sa 11:00-22:00; Su off', website: 'https://example.com', diet: 'all', matchWhy: 'OpenStreetMap: diet:vegetarian=only', source: 'OpenStreetMap', sourceUrl: 'https://www.openstreetmap.org/' },
    { name: 'Spice Corner', category: 'restaurant', cuisine: 'indian', lat: 50.0862, lng: 14.4251, distanceKm: 0.4, address: 'Sample Street 19', openingHours: 'Mo-Su 11:30-22:30', phone: '+420 555 0100', diet: 'marked', matchWhy: 'OpenStreetMap: diet:vegetarian=yes, diet:vegan=yes', source: 'OpenStreetMap', sourceUrl: 'https://www.openstreetmap.org/' },
    { name: 'Bridge Tavern', category: 'pub', cuisine: 'czech', lat: 50.0869, lng: 14.4178, distanceKm: 0.5, diet: 'ask', matchWhy: 'The map does not say what this kitchen can cook: ask.', source: 'OpenStreetMap', sourceUrl: 'https://www.openstreetmap.org/' }
  ]
};
/** The card in a saved chat: the service that gave these places lets nobody keep more than this. */
const placesSavedDemo: PlacesResultsArtifact = {
  query: 'restaurants', near: 'Old Town', lent: 'away',
  results: ['Trattoria Bella', 'Corner Cafe', 'Harbour Noodle Bar'].map((name) => ({ name, source: 'Foursquare', sourceUrl: 'https://foursquare.com/' }))
};
/** Hotels, with what guests liked and complained about. */
const placesHotelsDemo: PlacesResultsArtifact = {
  query: 'places to stay', near: 'Old Town', anchor: { lat: 50.0875, lng: 14.4213 },
  results: [
    { name: 'Sample Patio Hotel', category: '4 star hotel', lat: 50.0891, lng: 14.4248, distanceKm: 0.3, address: 'Sample Square 2', rating: 4.3, ratingScale: 5, reviewCount: 812, source: 'LiteAPI', sourceUrl: 'https://www.liteapi.travel/', pros: [{ text: 'Friendly staff', source: 'LiteAPI, summary of guest reviews', url: 'https://www.liteapi.travel/' }, { text: 'Quiet courtyard', source: 'LiteAPI, summary of guest reviews', url: 'https://www.liteapi.travel/' }], cons: [{ text: 'Weak shower pressure', source: 'LiteAPI, summary of guest reviews', url: 'https://www.liteapi.travel/' }] },
    { name: 'Riverside Rooms', category: '3 star hotel', lat: 50.0849, lng: 14.4139, distanceKm: 0.6, address: 'Sample Quay 11', rating: 4, ratingScale: 5, reviewCount: 268, source: 'LiteAPI', sourceUrl: 'https://www.liteapi.travel/', pros: [{ text: 'Close to the bridge', source: 'LiteAPI, summary of guest reviews', url: 'https://www.liteapi.travel/' }], cons: [{ text: 'Trams run past until late', source: 'LiteAPI, summary of guest reviews', url: 'https://www.liteapi.travel/' }] }
  ]
};

const tableMd = `| Model | Params (B) | MMLU | Cost ($/M) |
|---|---|---|---|
| Sonnet 4.6 | 175 | 88.7 | 3.00 |
| Llama 3.1 8B | 8 | 73.0 | 0.06 |
| Gemini Flash | 32 | 78.9 | 0.15 |
| GPT-4o mini | 8 | 82.0 | 0.15 |
| Mixtral 8x7B | 47 | 70.6 | 0.24 |`;

const mapArtifact: MapArtifact = {
  title: 'A day in Paris',
  markers: [
    { lat: 48.8584, lng: 2.2945, label: '1. Eiffel Tower', category: 'sight', description: 'Start' },
    { lat: 48.8616, lng: 2.3216, label: '2. Café lunch', category: 'cafe', description: 'Rue Saint-Honoré' },
    { lat: 48.8606, lng: 2.3376, label: '3. Louvre', category: 'sight', description: 'Afternoon' },
    { lat: 48.8567, lng: 2.3508, label: '4. Hôtel · Le Marais', category: 'hotel', description: 'Check-in 15:00' }
  ],
  route: [
    { lat: 48.8584, lng: 2.2945 },
    { lat: 48.8616, lng: 2.3216 },
    { lat: 48.8606, lng: 2.3376 },
    { lat: 48.8567, lng: 2.3508 }
  ],
  routeInfo: { mode: 'walk' }
};

// Multi-city trip overview: day-colored legs, a straight dashed connector, and a
// curved dashed FLIGHT ARC — exercises the segment + arc + legend rendering.
const tripMapDemo: MapArtifact = {
  title: 'West-to-east trip',
  markers: [
    { lat: 37.8079, lng: -122.475, label: '1. Golden Gate', category: 'sight', color: '#3B82F6', description: 'Day 1 · San Francisco' },
    { lat: 37.8087, lng: -122.4098, label: '2. Fisherman’s Wharf', category: 'food', color: '#3B82F6', description: 'Day 1' },
    { lat: 37.7694, lng: -122.4862, label: '3. Golden Gate Park', category: 'park', color: '#3B82F6', description: 'Day 1' },
    { lat: 34.1184, lng: -118.3004, label: '1. Griffith Observatory', category: 'sight', color: '#10b981', description: 'Day 2 · Los Angeles' },
    { lat: 34.0099, lng: -118.496, label: '2. Santa Monica Pier', category: 'activity', color: '#10b981', description: 'Day 2' },
    { lat: 40.7484, lng: -73.9857, label: '1. Empire State', category: 'sight', color: '#f59e0b', description: 'Day 3 · New York' },
    { lat: 40.7812, lng: -73.9665, label: '2. Central Park', category: 'park', color: '#f59e0b', description: 'Day 3' }
  ],
  segments: [
    { label: 'Day 1 · SF', color: '#3B82F6', points: [{ lat: 37.8079, lng: -122.475 }, { lat: 37.8087, lng: -122.4098 }, { lat: 37.7694, lng: -122.4862 }] },
    { color: '#94a3b8', dashed: true, points: [{ lat: 37.7694, lng: -122.4862 }, { lat: 34.1184, lng: -118.3004 }] },
    { label: 'Day 2 · LA', color: '#10b981', points: [{ lat: 34.1184, lng: -118.3004 }, { lat: 34.0099, lng: -118.496 }] },
    { color: '#94a3b8', dashed: true, arc: true, points: [{ lat: 34.0099, lng: -118.496 }, { lat: 40.7484, lng: -73.9857 }] },
    { label: 'Day 3 · NYC', color: '#f59e0b', points: [{ lat: 40.7484, lng: -73.9857 }, { lat: 40.7812, lng: -73.9665 }] }
  ]
};

const directionsDemo: DirectionsArtifact = {
  origin: { label: 'Lincoln Memorial', lat: 38.8893, lng: -77.0502 },
  destination: { label: 'Georgetown Waterfront', lat: 38.9015, lng: -77.0633 },
  defaultMode: 'drive',
  googleMapsUrl: 'https://www.google.com/maps/dir/?api=1&origin=Lincoln%20Memorial&destination=Georgetown%20Waterfront',
  transitUrl: 'https://www.google.com/maps/dir/?api=1&origin=Lincoln%20Memorial&destination=Georgetown%20Waterfront&travelmode=transit',
  modes: [
    {
      mode: 'drive',
      routes: [
        {
          summary: 'via Whitehurst Freeway',
          distanceKm: 4.8,
          durationMin: 10,
          path: [
            [38.8893, -77.0502], [38.8901, -77.0521], [38.8923, -77.0547], [38.8951, -77.0568],
            [38.8972, -77.0591], [38.8994, -77.0612], [38.9015, -77.0633]
          ]
        },
        {
          summary: 'via Rock Creek Pkwy',
          distanceKm: 5.6,
          durationMin: 13,
          path: [
            [38.8893, -77.0502], [38.8918, -77.0489], [38.8956, -77.0511], [38.8987, -77.0556],
            [38.9002, -77.0601], [38.9015, -77.0633]
          ]
        }
      ]
    },
    {
      mode: 'bike',
      routes: [
        {
          summary: 'via Capital Crescent Trail',
          distanceKm: 4.2,
          durationMin: 16,
          path: [
            [38.8893, -77.0502], [38.8912, -77.0531], [38.8946, -77.0562], [38.8981, -77.0597], [38.9015, -77.0633]
          ]
        }
      ]
    },
    {
      mode: 'walk',
      routes: [
        {
          summary: 'via the riverfront',
          distanceKm: 3.9,
          durationMin: 48,
          path: [
            [38.8893, -77.0502], [38.8909, -77.0526], [38.8941, -77.0558], [38.8976, -77.0593], [38.9015, -77.0633]
          ]
        }
      ]
    }
  ]
};

// The single source of truth for the gallery. Each entry that renders a typed
// artifact carries its `type`; gallery.coverage.test.ts asserts every artifact type
// the renderer supports appears here, so a new component can't ship without a demo.
//
// RULE: whenever you add a new artifact component/visual, add a demo entry here
// (with its `type`). The coverage test will fail until you do.
export interface GalleryDemo {
  title: string;
  /** The ChatArtifact `type` this demo covers, when it renders a typed artifact. */
  type?: string;
  /** Gallery section the demo is grouped under. */
  category?: GalleryCategory;
  node: React.ReactNode;
  // The widget wall (gallery/): each is optional. Without them the wall uses gallery/widgetCopy.ts and EXAMPLE_PROMPT
  // for the type, then the title and the category.
  /** The tile's name, in plain words. A second demo of the same type gets a tile only when it has one. */
  label?: string;
  /** One sentence on what it does. */
  line?: string;
  /** What to ask for one. */
  prompt?: string;
  /** What it helps with, the main one first. */
  needs?: readonly [Need, ...Need[]];
  /** A settled, blocked or error state of a widget shown elsewhere: kept in the Developer view, left off the wall. */
  state?: true;
}

export type GalleryCategory =
  | 'Data & charts'
  | 'Finance'
  | 'News & knowledge'
  | 'World & media'
  | 'Travel & life'
  | 'Learning'
  | 'Games'
  | 'Agents & code';

// ── Widget-platform demos: finance, travel and productivity cards. ─────────────

const packingDemo: PackingListArtifact = {
  id: 'demo-packing-tokyo',
  title: 'Packing — 7 days in Japan',
  destination: 'Tokyo & Kyoto',
  context: '7 days · highs 29°C · rainy-season showers',
  groups: [
    { name: 'Clothing', items: ['Light rain shell', '5× breathable tees', 'Comfortable walking shoes', 'One smart-casual outfit'] },
    { name: 'Documents', items: ['Passport', 'Rail pass voucher', 'Travel insurance PDF'] },
    { name: 'Tech', items: ['Type-A plug adapter', 'Power bank', 'eSIM activated'] },
    { name: 'Extras', items: ['Compact umbrella', 'Coin purse (cash country!)', 'Hand towel'] }
  ],
  tips: ['Laundry machines are common in hotels — pack for 5 days, not 7', 'Konbini sell umbrellas everywhere if you forget one']
};

// ── Wave-2 widget demos: macro/calendar, travel ops and the smart stack. ────────

const flightResultsDemo: FlightResultsArtifact = {
  origin: 'IAD',
  destination: 'BLR',
  departureDate: relDay(21),
  returnDate: relDay(35),
  adults: 2,
  live: true,
  searchUrl: 'https://www.google.com/travel/flights',
  offers: [
    { airline: 'Virgin Atlantic', airlineCode: 'VS', price: 988, currency: 'USD', covers: 'round trip per person, one share of the price for 2 adults', durationMinutes: 1710, stops: 1, layovers: ['11 h 5 min in LHR overnight'], departTime: relDate(21, '22:55'), arriveTime: relDate(23, '12:55'), departCode: 'IAD', arriveCode: 'BLR', flightNumbers: ['VS22', 'VS354'], returnLeg: { departTime: relDate(35, '14:10'), arriveTime: relDate(36, '06:20'), durationMinutes: 1600, stops: 1, layovers: ['6 h 40 min in LHR'], departCode: 'BLR', arriveCode: 'IAD' }, bags: { cabin: 1, checked: 0 }, provider: 'Ignav', checkedAt: agoIso(6) },
    { airline: 'Etihad', airlineCode: 'EY', price: 1164, currency: 'USD', covers: 'round trip per person, one share of the price for 2 adults', durationMinutes: 1155, stops: 1, layovers: ['2 h in AUH'], departTime: relDate(21, '15:10'), arriveTime: relDate(22, '20:55'), departCode: 'IAD', arriveCode: 'BLR', returnLeg: { departTime: relDate(35, '21:30'), arriveTime: relDate(36, '08:35'), durationMinutes: 1295, stops: 1, layovers: ['2 h 35 min in AUH'], departCode: 'BLR', arriveCode: 'IAD' }, bags: { cabin: 1, checked: 2 }, provider: 'Ignav', checkedAt: agoIso(6) },
    { airline: 'Lufthansa', airlineCode: 'LH', price: 1224, currency: 'USD', covers: 'round trip per person, one share of the price for 2 adults', durationMinutes: 1315, stops: 1, layovers: ['2 h 15 min in FRA'], departTime: relDate(21, '18:00'), arriveTime: relDate(23, '02:25'), departCode: 'IAD', arriveCode: 'BLR', returnLeg: { departTime: relDate(35, '03:45'), arriveTime: relDate(35, '15:50'), durationMinutes: 1355, stops: 1, layovers: ['3 h 10 min in FRA'], departCode: 'BLR', arriveCode: 'IAD' }, provider: 'Ignav', checkedAt: agoIso(6) }
  ]
};
/** No live search answered: fares travellers have seen for the same days, each with the page it can be opened on. */
const flightSeenDemo: FlightResultsArtifact = {
  origin: 'LIS',
  destination: 'FNC',
  departureDate: relDay(40),
  live: false,
  searchUrl: 'https://www.google.com/travel/flights',
  offers: [
    { airline: 'TAP Air Portugal', airlineCode: 'TP', price: 62, currency: 'EUR', covers: 'one way for one adult, as a traveller has seen it lately', durationMinutes: 105, stops: 0, departTime: relDate(40, '07:35'), departCode: 'LIS', arriveCode: 'FNC', url: 'https://www.aviasales.com/', provider: 'Aviasales', checkedAt: agoIso(12) },
    { airline: 'easyJet', airlineCode: 'U2', price: 48, currency: 'EUR', covers: 'one way for one adult, as a traveller has seen it lately', durationMinutes: 110, stops: 0, departTime: relDate(40, '20:15'), departCode: 'LIS', arriveCode: 'FNC', url: 'https://www.aviasales.com/', provider: 'Aviasales', checkedAt: agoIso(12) }
  ]
};

const tripBoardDemo = sampleTripBoard();
/** The same trip while its helpers are still at work: the weather and the first fares are in. */
const tripBoardMakingDemo = ((): TripBoardData => {
  const { brief, tripId, runId, asOf, sources, climate, monthPrices, moods } = tripBoardDemo;
  const start = emptyTripBoard(brief, { tripId, runId, asOf });
  const working = new Set(['flights', 'ground', 'stays', 'food']);
  return { ...start, sources, climate, monthPrices, moods, status: start.status.map((s) => ({ ...s, state: s.key === 'climate' ? 'ready' : working.has(s.key) ? 'working' : 'waiting' })) };
})();
// "What DreamStream users run" — not a chat artifact (it lives in the Model Library's
// Leaderboards view), demoed here untyped so the visual stays covered by the gallery.
const modelPopularityDemo: ModelPopularity = {
  window: 'week',
  generatedAt: new Date(Date.now() - 23 * 60_000).toISOString(),
  models: [
    { model: 'claude-sonnet-4.5', provider: 'anthropic', requests: 412_300, users: 1840, sharePct: 31.2 },
    { model: 'gemini-2.5-flash', provider: 'google', requests: 286_900, users: 1510, sharePct: 21.7 },
    { model: 'gpt-5-mini', provider: 'openai', requests: 174_400, users: 980, sharePct: 13.2 },
    { model: 'llama-4-maverick', provider: 'meta', requests: 121_800, users: 640, sharePct: 9.2 },
    { model: 'deepseek-v3.2', provider: 'deepseek', requests: 98_500, users: 720, sharePct: 7.5 },
    { model: 'qwen3-coder', provider: 'qwen', requests: 64_100, users: 410, sharePct: 4.9 }
  ]
};

export const GALLERY_DEMOS: GalleryDemo[] = [
  ...DATA_DEMOS,
  ...WORK_DEMOS,
  ...COMIC_DEMOS,
  ...DESIGN3D_DEMOS,
  { title: 'Model popularity ranking (What DreamStream users run · share bars · req/user counts)', category: 'Data & charts', state: true, node: <ModelPopularityCard data={modelPopularityDemo} /> },
  { title: 'Weather (a sentence that decides, the hours on one scale, the days ahead)', type: 'weather', category: 'World & media', node: <WeatherStation data={lyon()} /> },
  { title: 'Weather, at a glance', type: 'weather', category: 'World & media', node: <DensityProvider value="compact"><WeatherStation data={lyon()} /></DensityProvider> },
  { title: 'Weather with an official warning', type: 'weather', category: 'World & media', node: <DensityProvider value="compact"><WeatherStation data={tromso()} /></DensityProvider> },
  { title: 'Weather in three places on one scale', type: 'weather', category: 'World & media', node: <WeatherStation data={threeCities()} /> },
  ...MARKET_DEMOS,
  { title: 'News, a front page with a reader (hover a headline, open a story)', type: 'news_results', category: 'News & knowledge', node: <NewsDigest data={newsDemo} /> },
  { title: 'News, at a glance', type: 'news_results', category: 'News & knowledge', node: <DensityProvider value="compact"><NewsDigest data={newsDemo} /></DensityProvider> },
  ...MAIL_DEMOS,
  { title: 'Slide deck (look through it · present · change words, order and look · PowerPoint and PDF)', type: 'deck_draft', category: 'News & knowledge', node: <DeckDraftCard data={deckDraftDemo} /> },
  { title: 'Slide deck, one slide made again and put in its place', type: 'deck_draft', category: 'News & knowledge', state: true, node: <DeckDraftCard data={deckAdditionDemo} /> },
  { title: 'Slide deck saved before the layouts (parts used to lie on each other)', type: 'deck_draft', category: 'News & knowledge', state: true, node: <DeckDraftCard data={deckOlderDemo} /> },
  { title: 'Slide deck, right to left, with very long words, no picture found and a missing source', type: 'deck_draft', category: 'News & knowledge', state: true, node: <DeckDraftCard data={deckHardDemo} /> },
  ...CALENDAR_DEMOS,
  { title: 'Places nearby (rating, price level and distance side by side)', type: 'places_results', category: 'World & media', node: <PlacesResults data={places} /> },
  { title: 'Places nearby · for a diet', type: 'places_results', category: 'World & media', state: true, node: <PlacesResults data={placesDietDemo} /> },
  { title: 'Places nearby · in a saved chat', type: 'places_results', category: 'World & media', state: true, node: <PlacesResults data={placesSavedDemo} /> },
  { title: 'Places nearby · hotels with what guests said', type: 'places_results', category: 'World & media', state: true, node: <PlacesResults data={placesHotelsDemo} /> },
  { title: 'Map (markers · route)', type: 'map', category: 'World & media', node: <MapArtifactCard data={mapArtifact} /> },
  { title: 'Trip map (day-colored legs · flight arcs · sequential draw)', type: 'map', category: 'World & media', label: 'Trip map', line: 'A trip across several cities, one colour per day.', prompt: 'Map a trip from San Francisco to Los Angeles to New York', needs: ['travel'], node: <MapArtifactCard data={tripMapDemo} /> },
  { title: 'Directions (drive/walk/bike toggle · animated route · alternatives)', type: 'directions', category: 'World & media', node: <DirectionsCard data={directionsDemo} /> },
  ...MEDIA_DEMOS,
  ...LEARN_DEMOS,
  { title: 'Document (custom resource · download .md / .html / PDF)', type: 'document', category: 'News & knowledge', node: <DocumentCard data={documentDemo} /> },
  { title: 'Cook along (scaling · steps · timers · swaps · shopping)', type: 'cook_along', category: 'Travel & life', node: <CookAlongCard data={cookDemo} /> },
  { title: 'Cook along · what can I make (ranked by what is missing)', type: 'cook_along', category: 'Travel & life', label: 'What can I make', line: 'Real recipes for what is in your kitchen, the fewest missing things first.', prompt: 'What can I make with eggs, spinach and rice?', needs: ['cook'], node: <CookAlongCard data={cookIdeasDemo} /> },
  { title: 'Cook along · a recipe from a page, its method left there', type: 'cook_along', category: 'Travel & life', state: true, node: <CookAlongCard data={cookPageDemo} /> },
  { title: 'Files a script made (a look inside each · download one or all)', type: 'files', category: 'News & knowledge', node: <FilesCard data={madeFilesDemo} /> },
  { title: 'Files · one file, named by itself', type: 'files', category: 'News & knowledge', state: true, node: <FilesCard data={madeFileDemo} /> },
  { title: 'Files · a script that stopped early, and one too large to keep', type: 'files', category: 'News & knowledge', state: true, node: <FilesCard data={madeFilesTroubleDemo} /> },
  { title: 'Markdown table (inline)', category: 'Data & charts', state: true, node: <ChatMarkdown text={tableMd} /> },
  { title: 'Sources in an answer (rest on a link to see its words · numbers · marks · list)', category: 'News & knowledge', state: true, node: <SourcesDemo /> },
  ...ROAD_DEMOS,
  { title: 'World clocks (who is awake, and a meeting time to slide along the day)', type: 'world_clocks', category: 'Travel & life', node: <WorldClocks data={threeOffices()} /> },
  { title: 'World clocks, when nobody shares an hour', type: 'world_clocks', category: 'Travel & life', node: <DensityProvider value="compact"><WorldClocks data={farApart()} /></DensityProvider> },
  { title: 'Packing list (check-off · saved progress · tips)', type: 'packing_list', category: 'Travel & life', node: <PackingListCard data={packingDemo} /> },
  { title: 'Trip countdown (the way to the day, and what is left to do on it)', type: 'trip_countdown', category: 'Travel & life', node: <TripCountdown data={kyotoSoon()} /> },
  { title: 'Trip countdown, months away', type: 'trip_countdown', category: 'Travel & life', node: <DensityProvider value="compact"><TripCountdown data={kyotoFar()} /></DensityProvider> },
  ...BOOK_DEMOS,
  ...READER_DEMOS,
  ...PRODUCT_DEMOS,
  ...RECALL_DEMOS,
  ...CAR_DEMOS,
  ...HOME_DEMOS,
  ...GAME_DEMOS,
  ...EVIDENCE_DEMOS,
  ...MEDICINE_DEMOS,
  ...SKY_DEMOS,
  { title: 'Flight search (both ways on one scale · bags · what the price covers)', type: 'flight_results', category: 'Travel & life', node: <FlightResults data={flightResultsDemo} /> },
  { title: 'Flight search · fares seen lately', type: 'flight_results', category: 'Travel & life', state: true, node: <FlightResults data={flightSeenDemo} /> },
  { title: 'Trip board (one slider moves dates, weather, fares, hours and days)', type: 'trip_board', category: 'Travel & life', node: <TripBoardCard data={tripBoardDemo} preview /> },
  { title: 'Trip board · still being made (parts land in place)', type: 'trip_board', category: 'Travel & life', state: true, node: <TripBoardCard data={tripBoardMakingDemo} preview /> },
];

/** Artifact types that have a live demo in the gallery (used by the coverage test). */
export const GALLERY_DEMO_TYPES: string[] = GALLERY_DEMOS.filter((d) => d.type).map((d) => d.type as string);

// ── Comic Studio (v4) showcase ───────────────────────────────────────────────
// Not a chat artifact (so it is NOT in GALLERY_DEMOS / ARTIFACT_TYPES): the studio's own
// page visuals, rendered by the real board components against a static sample doc. The
// whole showcase is one lazy chunk behind an error boundary, so a missing or broken
// studio chunk degrades to a one-line notice instead of taking the gallery down.

/** Panel rectangles of the sample page art (page-normalized; 800×1200 SVG below). */
const SAMPLE_PANEL_BOXES = [
  { x: 30 / 800, y: 30 / 1200, w: 740 / 800, h: 400 / 1200 },
  { x: 30 / 800, y: 460 / 1200, w: 355 / 800, h: 400 / 1200 },
  { x: 415 / 800, y: 460 / 1200, w: 355 / 800, h: 400 / 1200 },
  { x: 30 / 800, y: 890 / 1200, w: 740 / 800, h: 280 / 1200 }
];

/** A finished-looking page (clean art, no text) drawn as inline SVG — no network, no storage. */
const SAMPLE_PAGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1200" width="800" height="1200">
<defs>
<linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b2a6b"/><stop offset=".55" stop-color="#d9636b"/><stop offset="1" stop-color="#f6b26b"/></linearGradient>
<linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#101a3a"/><stop offset="1" stop-color="#2d3f74"/></linearGradient>
<radialGradient id="glow" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="#ffd27a"/><stop offset="1" stop-color="#7b3f5e"/></radialGradient>
<radialGradient id="cool" cx=".5" cy=".45" r=".6"><stop offset="0" stop-color="#9fd3e8"/><stop offset="1" stop-color="#29406b"/></radialGradient>
</defs>
<rect width="800" height="1200" fill="#fff"/>
<rect x="30" y="30" width="740" height="400" fill="url(#dusk)"/>
<rect x="30" y="460" width="355" height="400" fill="url(#glow)"/>
<rect x="415" y="460" width="355" height="400" fill="url(#cool)"/>
<rect x="30" y="890" width="740" height="280" fill="url(#night)"/>
<circle cx="610" cy="150" r="46" fill="#ffe7b0" opacity=".9"/>
<path d="M30 430V300h73v-40h60v70h50V230h80v90h40v-60h70v120h60V280h90v50h50v-80h70v120h97v60z" fill="#1d1630"/>
<g fill="#ffd27a" opacity=".85"><rect x="120" y="290" width="10" height="14"/><rect x="250" y="260" width="10" height="14"/><rect x="270" y="300" width="10" height="14"/><rect x="520" y="300" width="10" height="14"/><rect x="640" y="320" width="10" height="14"/></g>
<path d="M120 860c10-100 60-150 92-160 32 10 82 60 92 160z" fill="#2a1a2e"/>
<circle cx="212" cy="640" r="58" fill="#2a1a2e"/>
<path d="M152 688c38 22 82 22 120 0l8 26c-46 26-92 26-136 0z" fill="#d9363e"/>
<path d="M505 860c8-95 50-145 88-155 38 10 80 60 88 155z" fill="#132238"/>
<circle cx="593" cy="640" r="56" fill="#132238"/>
<path d="M531 628h124v16h-124z" fill="#0b1626"/><circle cx="535" cy="640" r="14" fill="#0b1626"/><circle cx="651" cy="640" r="14" fill="#0b1626"/>
<circle cx="640" cy="960" r="30" fill="#f4f1de"/>
<path d="M30 1170v-70h740v70z" fill="#0b1026"/>
<path d="M300 1100c4-60 22-92 40-96 18 4 36 36 40 96z" fill="#0b1026"/><circle cx="340" cy="990" r="22" fill="#0b1026"/>
<path d="M420 1100c4-64 24-98 44-102 20 4 40 38 44 102z" fill="#0b1026"/><circle cx="464" cy="982" r="24" fill="#0b1026"/>
<path d="M300 1018l-12 10M300 1040h-16M592 1010c40-20 80-20 120 0M592 1040c40-20 80-20 120 0" stroke="#f4f1de" stroke-width="4" fill="none" opacity=".6"/>
<g fill="none" stroke="#111" stroke-width="6" stroke-linejoin="round">
<rect x="30" y="30" width="740" height="400"/><rect x="30" y="460" width="355" height="400"/><rect x="415" y="460" width="355" height="400"/><rect x="30" y="890" width="740" height="280"/>
</g>
</svg>`;

const SAMPLE_PAGE_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SAMPLE_PAGE_SVG)}`;

const SAMPLE_BALLOONS: Balloon[] = [
  { lineId: 'gl_l1', x: 0.06, y: 0.045, w: 0.42 },
  { lineId: 'gl_l2', x: 0.06, y: 0.395, w: 0.34, tailX: 0.255, tailY: 0.478 },
  { lineId: 'gl_l3', x: 0.585, y: 0.398, w: 0.28, tailX: 0.72, tailY: 0.478 },
  { lineId: 'gl_l4', x: 0.07, y: 0.755, w: 0.27, tailX: 0.42, tailY: 0.81 },
  { lineId: 'gl_l5', x: 0.66, y: 0.865, w: 0.26 }
];

/** Static sample doc: a drawn page (overlay lettering) and the same page as a plan. */
export const buildComicStudioGallerySample = (createEmptyDoc: (id: string, title?: string, now?: number) => ComicDoc) => {
  const at = Date.UTC(2026, 9, 1);
  const base = createEmptyDoc('gallery_sample', 'The Signal', at);
  const panels: Page['panels'] = [
    {
      id: 'gl_p1', n: 1, size: 'wide', shot: 'establishing', castIds: [], mood: 'hushed',
      action: 'The city skyline at dusk, every window going dark one block at a time.',
      lines: [{ id: 'gl_l1', kind: 'caption', text: 'Neo-Mumbai. The night the lights went out.' }]
    },
    {
      id: 'gl_p2', n: 2, size: 'medium', shot: 'close_up', castIds: ['gl_maya'],
      action: 'Maya on the rooftop, red scarf whipping in the wind, squinting into the dark.',
      lines: [{ id: 'gl_l2', kind: 'speech', speakerId: 'gl_maya', text: 'You said the signal came from up here.' }]
    },
    {
      id: 'gl_p3', n: 3, size: 'medium', shot: 'close_up', castIds: ['gl_arjun'],
      action: 'Arjun adjusts his headset, eyes closed, listening.',
      lines: [{ id: 'gl_l3', kind: 'speech', speakerId: 'gl_arjun', text: 'It did. Listen.' }]
    },
    {
      id: 'gl_p4', n: 4, size: 'wide', shot: 'wide', castIds: ['gl_maya', 'gl_arjun'],
      action: 'Both stand silhouetted under the moon as a hum rolls over the dark city.',
      lines: [
        { id: 'gl_l4', kind: 'whisper', speakerId: 'gl_maya', text: "…It's singing." },
        { id: 'gl_l5', kind: 'sfx', text: 'HMMMMM' }
      ]
    }
  ];
  const layout = 'Row 1: one wide establishing panel. Row 2: two equal close-ups side by side. Row 3: one wide panel.';
  const doc: ComicDoc = {
    ...base,
    brief: { ...base.brief, logline: 'Two friends chase a mysterious signal across a blacked-out city.', genre: 'sci-fi mystery' },
    cast: [
      { id: 'gl_maya', name: 'Maya', tier: 'lead', look: { summary: 'Wiry teen in a red scarf and patched bomber jacket' }, refs: [], sheet: { status: 'none', history: [] } },
      { id: 'gl_arjun', name: 'Arjun', tier: 'support', look: { summary: 'Tall, calm, oversized headphones, cropped beard' }, refs: [], sheet: { status: 'none', history: [] } }
    ]
  };
  const drawnPage: Page = {
    id: 'gl_page1', n: 1, summary: 'The blackout and the signal on the roof.', layout, panels,
    render: {
      status: 'ready',
      asset: { path: 'gallery/sample-page.svg', w: 800, h: 1200, source: 'generated', at },
      history: [],
      updatedAt: at,
      qc: { score: 0.94, issues: [], panelBoxes: SAMPLE_PANEL_BOXES, checkedAt: at }
    },
    balloons: SAMPLE_BALLOONS
  };
  const plannedPage: Page = { ...drawnPage, id: 'gl_page2', n: 2, render: { status: 'none', history: [] }, balloons: [] };
  return { doc: { ...doc, pages: [drawnPage, plannedPage], planStatus: 'approved' as const }, drawnPage, plannedPage };
};

const ComicStudioShowcase = React.lazy(async () => {
  const [{ ComicPageView }, { createEmptyDoc }] = await Promise.all([
    import('../comicstudio/board/ComicPageView'),
    import('../../shared/comic/doc')
  ]);
  const sample = buildComicStudioGallerySample(createEmptyDoc);

  const Showcase: React.FC = () => {
    // Balloon edits stay local to the demo — drag one to see the page editor's lettering.
    const [balloons, setBalloons] = React.useState<Balloon[]>(sample.drawnPage.balloons);
    const page: Page = { ...sample.drawnPage, balloons };
    const doc: ComicDoc = { ...sample.doc, pages: [page, sample.plannedPage] };
    const onBalloonChange = (lineId: string, patch: Partial<Balloon>) =>
      setBalloons((prev) => prev.map((b) => (b.lineId === lineId ? { ...b, ...patch } : b)));
    const moved = balloons !== sample.drawnPage.balloons;
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <figure className="space-y-1.5">
          <figcaption className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--ds-muted)]">
            <span>Drawn page · overlay balloons (drag one, aim its tail)</span>
            {moved && (
              <button
                type="button"
                onClick={() => setBalloons(sample.drawnPage.balloons)}
                className="rounded-md px-1.5 py-0.5 text-[11px] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]"
              >
                Reset
              </button>
            )}
          </figcaption>
          <ComicPageView
            doc={doc}
            page={page}
            imageUrl={SAMPLE_PAGE_URL}
            editable
            develop={false}
            loading="eager"
            onBalloonChange={onBalloonChange}
            className="rounded-xl border border-[var(--ds-hairline)] shadow-sm"
          />
        </figure>
        <figure className="space-y-1.5">
          <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">Planned page · the sketch you approve before any spend</figcaption>
          <ComicPageView doc={doc} page={sample.plannedPage} className="rounded-xl border border-[var(--ds-hairline)] shadow-sm" />
        </figure>
      </div>
    );
  };
  return { default: Showcase };
});

/** Handmade Books' cast and look cards, the storyboard card, the Style check, the Comes Alive stage and the by-line card (synthetic drawings and invented words only). */
const HandmadeShowcase = React.lazy(() => import('../comicstudio/handmade/HandmadeGallery'));
/** The plan of work: its card offered (own key and allowance), running, paused and closed, and the run under the ActivityLine (synthetic plans only). */
const WorkPlanShowcase = React.lazy(() => import('../comicstudio/conversation/cards/WorkPlanGallery'));
/** Change the structure: panels and pages before and after, versions of a page, the Director's ideas (a synthetic comic only). */
const StructureShowcase = React.lazy(() => import('../comicstudio/conversation/cards/structure/StructureGallery'));
/** Planning a comic: the pages as the Director writes them, and the plan card with its price and one Approve (synthetic comic only). */
const PlanningShowcase = React.lazy(() => import('../comicstudio/board/PlanningGallery'));
/** Adaptive reply: one ask in the four voices, folded behind More and with the voice's chips (synthetic replies only). */
const AdaptiveReplyShowcase = React.lazy(() => import('../comicstudio/voice/AdaptiveReplyGallery'));
/** Asks less, asks well: Picked for you tiles, a v2 question (consequence, Recommended, You decide), a must-ask, the drawings card and the settled row (synthetic cards only). */
const PickedShowcase = React.lazy(() => import('../comicstudio/conversation/cards/PickedGallery'));
/** Your book and its languages: the book card half drawn (art for drawn pages, plans for the rest) and the translation card (synthetic comic only). */
const BookShowcase = React.lazy(() => import('../comicstudio/breakdown/BookGallery'));
/** Board pages: the layout pieces Story, Cast, Cover, Assets and Languages share, and a stored picture waiting, standing in, shown and lost (synthetic pictures only). */
const BoardPagesShowcase = React.lazy(() => import('../comicstudio/board/BoardPagesGallery'));
/** Work receipts: what a reply changed, each change with its own Undo, the redraw's previous version, the steps (synthetic comic only). */
const ReceiptShowcase = React.lazy(() => import('../comicstudio/conversation/ReceiptGallery'));
/** The right book: Shape tiles (Length, Kind, More options) at 320, sideways, a tablet and a desktop, and the picture starters (synthetic formats only). */
const ShapeShowcase = React.lazy(() => import('../comicstudio/simple/ShapeGallery'));
/** In your book: the row of tiny pages, its Change button and the parts panel, before and after the pages are written, and a child's (synthetic comic only). */
const BookPartsShowcase = React.lazy(() => import('../comicstudio/simple/BookPartsGallery'));
/** New comic: the one screen a comic starts from, its chips filled in from the words, and a start that failed on a phone (synthetic words only). */
const StartShowcase = React.lazy(() => import('../comicstudio/start/StartGallery'));
/** Typing help: a box right after a pause fixed three slips, the "Fixed 3 words · Undo" row, the list (sheet, popover, right to left), turned off, and a Try it box (synthetic words; Try it loads the real list on focus). */
const TypingHelpShowcase = React.lazy(() => import('../comicstudio/typing/TypingHelpGallery'));
/** Read the plan: a planned page in the reader's Storyboard mode, its panel sheet, and the last page's estimate and Approve (synthetic comic only). */
const StoryboardShowcase = React.lazy(() => import('../comicstudio/confidence/StoryboardGallery'));
const PremiereShowcase = React.lazy(() => import('../comicstudio/premiere/PremiereGallery'));
/** Your drawings lead: the Your drawings tile before and while the drawings lead, empty, and the composer's nudge (synthetic doodles only). */
const StyleSamplesShowcase = React.lazy(() => import('../comicstudio/style/StyleSamplesGallery'));
/** Use what's already yours: the "Use a look from…" sheet on each tab, a comic opening, no other comics, picture options in the chat, the Look card's "From:" and every reason a picture can't be used (synthetic doodles only). */
const SourceShowcase = React.lazy(() => import('../comicstudio/style/SourceGallery'));
/** Studio Originals as looks: a Library card's Use this look and its sheet on every screen, the End card, the Look card of an Original alone and mixed with the person's drawings, and the presets' Use this look (synthetic comics; the Original's own thumbnail). */
const OriginalLooksShowcase = React.lazy(() => import('../comicstudio/style/OriginalLooksGallery'));
/** The Style page: a comic's look shown on its own pages, a look with only a sample, one with no drawing yet, and the gallery with its calm question (the bundled sample comic only). */
const LookPageShowcase = React.lazy(() => import('../comicstudio/style/LookPageGallery'));
/** Same hand on every page: the Style check (pass, miss, the phone's wipe), Same hand / Drifting tiles, adopted figures. */
const SameHandShowcase = React.lazy(() => import('../comicstudio/style/SameHandGallery'));
/** Page layouts: the Layout sheet (undrawn, drawn with Redraw's price, kids), the page family sheet and the layout card in chat (synthetic comic only). */
const LayoutShowcase = React.lazy(() => import('../comicstudio/layout/LayoutGallery'));
/** Publishing a release: the six link-card designs, Make it look great, the kids' picture pick, the published moment and the release look card (synthetic comic only). */
const PublishShowcase = React.lazy(() => import('../comicstudio/publish/PublishGallery'));
/** Series: the next-issue card, a series' stacked card in My comics, and issue 2's title and Previously… pages (synthetic comic only). */
const SeriesShowcase = React.lazy(() => import('../comicstudio/sets/SeriesGallery'));
/** Collections (PUB-3): the Director's card, the four wrappers and layouts, the story strip, the shelves and the collection page (synthetic). */
const CollectionShowcase = React.lazy(() => import('../comicstudio/sets/CollectionGallery'));
/** Print & keep and the Extras (PUB-4): the sheet's tiles, the Extras row, the Extras plates and the creator's note. */
const PrintShowcase = React.lazy(() => import('../comicstudio/share/PrintGallery'));
/** Effects and sound words (fn-effects): every tile of the Effects drawer, previewed on a synthetic drawn page (synthetic comic only). */
const EffectsShowcase = React.lazy(() => import('../comicstudio/editor/assets/EffectsGallery'));
/** Direct a panel (VIS-1): the Panel sheet's pictures for a planned panel, a drawn one that changed, and the big-picture variant (synthetic comic only). */
const DirectShowcase = React.lazy(() => import('../comicstudio/layout/direct/DirectGallery'));
/** Redraw your changes (VIS-2): the Redraw tray (one, many, drawing, kids) and the Change card's Before/After (synthetic comic only). */
const RedrawShowcase = React.lazy(() => import('../comicstudio/layout/direct/RedrawGallery'));
/** Point and say (VIS-3): pins on the art, a pin's words with each route Send takes, the big-picture chips, pins in the Redraw tray and the sketch pad (synthetic comic only). */
const PinsShowcase = React.lazy(() => import('../comicstudio/layout/direct/PinGallery'));
/** Show it with a drawing (VIS-4): the pose figure and its big-picture variant, the People tab's three pose ways, and Draw it in Layout mode (synthetic comic only). */
const PoseShowcase = React.lazy(() => import('../comicstudio/layout/direct/PoseGallery'));
/** Review my comic (dr-eye): the Director's notes card, the chat's card, and the line under a finished drawing (synthetic comic only). */
const ReviewShowcase = React.lazy(() => import('../comicstudio/review/ReviewGallery'));
// fn-coach: the first-comic coach (trail line, one-time tips) and the Studio guide inside the comic.
const GuideShowcase = React.lazy(() => import('../comicstudio/guide/GuideGallery'));
/** Tiles that hold the person's own data: every view and size with sample rows, and the add sheet. */
const BoardTilesShowcase = React.lazy(() => import('./board/BoardGallery'));

/**
 * A heavy showcase (one that brings the board's page tiles with it) mounts only once its place nears the screen, so
 * opening the Gallery never waits on it. Where IntersectionObserver is missing, a button shows it instead.
 */
export const WhenNear: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => {
  const ref = React.useRef<HTMLDivElement>(null);
  const [near, setNear] = React.useState(false);
  const observe = typeof IntersectionObserver !== 'undefined';
  React.useEffect(() => {
    const el = ref.current;
    if (near || !el || !observe) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: '400px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near, observe]);
  if (near) return <>{children}</>;
  return (
    <div ref={ref} className="min-h-12">
      {!observe && (
        <Button variant="outline" size="sm" onClick={() => setNear(true)}>
          {label}
        </Button>
      )}
    </div>
  );
};

class ShowcaseBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('[gallery] Comic Studio showcase failed to render', error);
  }
  render() {
    if (this.state.failed) {
      return <p className="text-[12px] text-[var(--ds-muted)]">The Comic Studio showcase couldn’t load right now.</p>;
    }
    return this.props.children;
  }
}

/** Settings → Gallery section for the v4 Comic Studio's page visuals. */
export const ComicStudioGallerySection: React.FC = () => (
  <section aria-label="Comic Studio">
    <h3 className="mb-2 border-b border-[var(--ds-hairline-soft)] pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]">
      Comic Studio
    </h3>
    <p className="mb-3 text-[12px] text-[var(--ds-muted)]">
      One image per page, lettered with editable vector balloons — and the plan sketch shown before anything is drawn.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-64 rounded-xl" role="status" aria-label="Loading the Comic Studio showcase" />}>
        <ComicStudioShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      A handmade book: the artist's own figures as the cast, the look drawn like the cover, and the storyboard that keeps every word.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the handmade book showcase" />}>
        <HandmadeShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      The plan of work: everything left, priced row by row and approved once, then run step by step.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the plan of work showcase" />}>
        <WorkPlanShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Change the structure: swap, move, merge or split by saying it, versions of a page, and what the Director would change.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the structure showcase" />}>
        <StructureShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Planning: the pages appear as they are written, then one card shows the plan, its price and one Approve.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the planning showcase" />}>
        <PlanningShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Adaptive reply: the Director answers in the creator’s voice — young, simple, balanced or detailed — with the rest behind More.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the adaptive reply showcase" />}>
        <AdaptiveReplyShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Picked for you: the Director picks and shows the choice as tiles you can change with one free tap; it asks only what it must, with what each answer means.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the Picked for you showcase" />}>
        <PickedShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Your book in the chat: drawn pages and the cover as their art, a page still to draw as its plan, and the chosen page large beside its panels in plain words; then a translation’s result, one short line per language and one next move.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the book and languages demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the book and languages showcase" />}>
          <BookShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Work receipts: under each reply, what it changed — every change with its own Undo, and a redraw’s previous version one tap away.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the work receipts showcase" />}>
        <ReceiptShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Board pages: the wall, the subject with its facts beside it, and what a picture shows while it loads, in a wide pane and a narrow one.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the board page demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the board pages showcase" />}>
          <BoardPagesShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      The right book: young and simple creators pick a book’s length and kind from picture tiles, and can start a story from a picture.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the right book showcase" />}>
        <ShapeShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      In your book: every part of the comic as tiny pages and in words, and the panel that switches them (page numbers, The End, the back cover, your name).
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the In your book showcase" />}>
        <BookPartsShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      New comic: one box for an idea or a whole script, with Format, Length, Feel and Look chips that fill in from the words.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the New comic showcase" />}>
        <StartShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Typing help: after a pause the slips are fixed on the device, never the word being typed, with “Fixed 3 words · Undo” under the box.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the typing help showcase" />}>
        <TypingHelpShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Read the plan: the owner reads the whole book in the reader before it is drawn — each planned page in pencil with its lines lettered, a tapped panel ready to change, and the one estimate with Approve on the last page.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the Read the plan showcase" />}>
        <StoryboardShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      The finish line: while the pages draw, the free “While it draws” card (title ideas, book pages, who the book is for); the Meet the cast page from the cast’s sheets; “Your comic is ready” once per comic; and the owner’s next steps at The End — share, publish, a cover with its price in ink — or, for a young creator, Read it again · Read to me · Make another.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the finish line showcase" />}>
        <PremiereShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Your drawings lead: the person’s own drawings in Style, made to lead with Draw like these — one sent first, one kept and not sent, Exactly like mine or Inspired by them — and the composer’s “Draw my comic like these drawings?” after drawings are sent.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the your drawings showcase" />}>
        <StyleSamplesShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Use what’s already yours: a picture from the person’s other comics, their Images or this comic becomes the look, a character or a place with one free tap and Undo; when a rule keeps one out, one plain sentence and the closest looks.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the use what’s yours showcase" />}>
        <SourceShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Studio Originals as looks: a published Original’s look, free with Undo — Use this look beside Start a comic like this on its Library card and its End card, asking where the look goes; the Look card with the Original’s crops, words and palette, mixed trait by trait with the person’s drawings; and Use this look for the presets with sample art.
    </p>
    <ShowcaseBoundary>
      <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the Studio Originals as looks showcase" />}>
        <OriginalLooksShowcase />
      </React.Suspense>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      The Style page: a comic’s look shown on its own cover and pages, with its colours, words and never list edited in place; a look nothing is drawn in yet, with its sample or its colours; and the looks to choose from, with one calm question when pages are already drawn.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the Style page demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the Style page showcase" />}>
          <LookPageShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Same hand on every page: the Style check after page 1 passed and after it missed (Redraw page 1 closer, Keep going, Change the look; side by side, and the phone’s wipe with its slider), a page that reads “Same hand”, one “Drifting” with Redraw closer to your drawings in Exactly and the words only in Inspired, and Characters in your drawings with one figure used exactly as drawn.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the same hand demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the same hand showcase" />}>
          <SameHandShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Page layouts: every page laid out for its moment. The Layout sheet with the Director’s pick first, each layout’s reason and fit and “Same as page 1”; a drawn page’s Redraw with its price; three big cards for kids; the page family for the whole book, saying what stays; and the layout card in chat with its Undo.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the page layout demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the page layouts showcase" />}>
          <LayoutShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Publishing a release: the link card in six designs drawn from the comic’s own art (Cover, Poster, Panel, Quote, Issue, Peek inside), “Make it look great” with the cover’s title look, kicker and badge and the messenger preview with its square guide, the kids’ “Pick your favourite picture”, the published moment on its shelf, and the Director’s release look card with its Undo. Free; nothing spends.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the publishing demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the publishing showcase" />}>
          <PublishShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Series: Start issue 2 in one free tap (the Director’s card, or Make this a series), a series as one stacked card in My comics (“3 issues · Issue 3 drawing”) with Start issue in a comic’s menu, and issue 2’s first pages — the title page with its series line and the editable Previously… page, in the plates’ own colours and on a page design’s paper. Nothing spends.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the series demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the series showcase" />}>
          <SeriesShowcase />
          <CollectionShowcase />
          <PrintShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Effects and sound words: rain, snow, petals and sparkles; speed lines, focus lines, a burst and shock rings; sweat, hearts and anger marks; a torn-paper edge; and BOOM, WHOOSH, KRAK or your own word in the sound-effect looks. Each tile is the page’s own drawing with the effect on it; a tap puts it in the panel, free, with one Undo.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the effects demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the effects showcase" />}>
          <EffectsShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Direct a panel: the camera (nine shots, six angles), the light (twelve moods) and each person’s face, pose, gaze and spot, all as pictures. Before a page is drawn every pick is a free change to the plan; after, the panel says it changed and offers to redraw only that panel at its price. Kids see three tabs of big pictures and a Magic row.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the Panel sheet demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the Panel sheet showcase" />}>
          <DirectShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Redraw your changes: changes to drawn panels wait in one tray, each a small redraw at its own price (a page redraw when that is cheaper), with Keep the old drawing for free. Redraw all asks for one Approve. A landed redraw shows Before and After, with a free way back to the earlier take.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the Redraw tray demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the Redraw tray showcase" />}>
          <RedrawShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Point and say: hold on the art (or turn on Point &amp; say) to drop a numbered pin, then say or type what should change there. Send shows where the words go: a free change, one small redraw at its price, or the Director. Pins wait in the Redraw tray; Draw it sends a rough doodle with the pin.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the Point and say demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the Point and say showcase" />}>
          <PinsShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Show it with a drawing: pose a stick figure for anyone in a panel (its plain words always go with the panel, for free), sketch the pose or use a figurine photo where guide pictures are on, and draw your own layout in Layout mode.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the pose figure and layout sketch demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the pose figure showcase" />}>
          <PoseShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      Review my comic: the Director’s notes on the whole comic, from checks the studio already ran, for free. Each note shows where it is, offers a free fix where there is one, and asks the Director to look closer only when the person taps it.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the review demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the review showcase" />}>
          <ReviewShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
    <p className="mb-3 mt-5 text-[12px] text-[var(--ds-muted)]">
      The first-comic coach: one plain sentence for each step of a first comic under the header, with Skip; one-time tips at the first drawn page, the first balloon, the first Read and the first Share; and the Studio guide inside the comic.
    </p>
    <ShowcaseBoundary>
      <WhenNear label="Show the first-comic coach demos">
        <React.Suspense fallback={<div className="studio-shimmer h-48 rounded-xl" role="status" aria-label="Loading the first-comic coach showcase" />}>
          <GuideShowcase />
        </React.Suspense>
      </WhenNear>
    </ShowcaseBoundary>
  </section>
);

interface ComponentGalleryProps {
  /** Opens a chat with this prompt in the message box. Without it the prompt waits in the next open chat. */
  onTry?: (prompt: string) => void;
  /** The person is leaving for the chat or a dashboard: close Settings. */
  onLeave?: () => void;
}

/** Settings → Gallery: the same wall as the Gallery page, then the Comic Studio's own pieces once they are reached. */
export const ComponentGallery: React.FC<ComponentGalleryProps> = ({ onTry, onLeave }) => (
  <div className="-mx-4 -mt-4 sm:-mx-6 sm:-mt-5">
    <WidgetWall demos={GALLERY_DEMOS} onTry={onTry} onLeave={onLeave} stick="-top-4 sm:-top-5" />
    <div className="px-4 sm:px-6">
      <WhenNear label="Show board tiles"><React.Suspense fallback={null}><BoardTilesShowcase /></React.Suspense></WhenNear>
      <WhenNear label="Show the Comic Studio pieces">
        <ComicStudioGallerySection />
      </WhenNear>
    </div>
  </div>
);
