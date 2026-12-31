import React from 'react';
import { ChatMarkdown } from './ChatMarkdown';
import { WebsiteCard } from './WebsiteCard';
import { SlidesCard } from './SlidesCard';
import { AskAgain, JustWritten } from './answerContext';
import { ChatMessageView } from './ChatMessageView';
import { SAMPLE_BROKEN_GAME, SAMPLE_GAME } from './gallery/sampleGame';
import { SAMPLE_LEAVING_PAGE, SAMPLE_PAGE } from './gallery/samplePage';
import { SAMPLE_SCENE } from './gallery/sampleScene';
import { SAMPLE_GOT_PAST, SAMPLE_READ_FIRST, SAMPLE_UNFINISHED } from './gallery/sampleTurns';
import { SAMPLE_FILE, SAMPLE_FILES, SAMPLE_FILES_LEFT_OUT, samplePageFiles } from './gallery/sampleFiles';
import { SAMPLE_SLIDES } from './gallery/sampleSlides';
import { WeatherStation } from './artifacts/WeatherStation';
import { NewsDigest } from './artifacts/NewsDigest';
import { MarketCard } from './artifacts/MarketCard';
import { ComparisonChart } from './artifacts/ComparisonChart';
import { LiveComponentCard } from './artifacts/LiveComponentCard';
import { LegacyCodeStudioCard } from './artifacts/LegacyCodeStudioCard';
import { VideoResults } from './artifacts/VideoResults';
import { ImageResults } from './artifacts/ImageResults';
import { PlacesResults } from './artifacts/PlacesResults';
import { SwarmTraceCard } from './artifacts/SwarmTraceCard';
import { AgentActivityCard } from './artifacts/AgentActivityCard';
import { ChartCard } from './artifacts/ChartCard';
import { MetricBoard } from './artifacts/MetricBoard';
import { MapArtifactCard } from './artifacts/MapArtifactCard';
import { DirectionsCard } from './artifacts/DirectionsCard';
import { DataTableCard } from './artifacts/DataTableCard';
import { HeatmapCard } from './artifacts/HeatmapCard';
import { FinanceTerminal } from './artifacts/FinanceTerminal';
import { RecipeCard } from './artifacts/RecipeCard';
import { RecipeRunCard } from './artifacts/RecipeRunCard';
import { ResearchReport } from './artifacts/ResearchReport';
import { Quiz } from './artifacts/Quiz';
import { DocumentCard } from './artifacts/DocumentCard';
import { Flashcards } from './artifacts/Flashcards';
import { SqlPlayground } from './artifacts/SqlPlayground';
import { ResourceBundle } from './artifacts/ResourceBundle';
import { MadeFilesCard } from './artifacts/MadeFilesCard';
import { CodePlayground } from './artifacts/CodePlayground';
import { GenerativeUICard } from './artifacts/GenerativeUICard';
import { DashboardCard } from './artifacts/DashboardCard';
import { LiveBoardCard } from './artifacts/LiveBoardCard';
import { LearningPathCard } from './artifacts/LearningPathCard';
import { ItineraryCard } from './artifacts/ItineraryCard';
import { TickerTape } from './artifacts/TickerTape';
import { MarketSentiment } from './artifacts/MarketSentiment';
import { YieldCurveCard } from './artifacts/YieldCurveCard';
import { PortfolioCard } from './artifacts/PortfolioCard';
import { WhatsChangedCard } from './artifacts/WhatsChangedCard';
import { BoardingPass } from './artifacts/BoardingPass';
import { CurrencyConverter } from './artifacts/CurrencyConverter';
import { WorldClocks } from './artifacts/WorldClocks';
import { PackingListCard } from './artifacts/PackingListCard';
import { TripCountdown } from './artifacts/TripCountdown';
import { GoalTracker } from './artifacts/GoalTracker';
import { CodeReviewCard } from './artifacts/CodeReviewCard';
import { LiveMonitorCard } from './artifacts/LiveMonitorCard';
import { MacroTiles } from './artifacts/MacroTiles';
import { EconCalendar } from './artifacts/EconCalendar';
import { EarningsCountdown } from './artifacts/EarningsCountdown';
import { CentralBankWatch } from './artifacts/CentralBankWatch';
import { PnlCalendar } from './artifacts/PnlCalendar';
import { DebtClock } from './artifacts/DebtClock';
import { FlightStatus } from './artifacts/FlightStatus';
import { FlightResults } from './artifacts/FlightResults';
import { TripBudget } from './artifacts/TripBudget';
import { LocalCheatsheet } from './artifacts/LocalCheatsheet';
import { LoyaltyWallet } from './artifacts/LoyaltyWallet';
import { WidgetStack } from './artifacts/WidgetStack';
import { ClarifyCard } from './artifacts/ClarifyCard';
import { EmailTerminal } from './artifacts/EmailTerminal';
import { EmailCompose } from './artifacts/EmailCompose';
import { CalendarAgenda } from './artifacts/CalendarAgenda';
import { CalendarEventDraft } from './artifacts/CalendarEventDraft';
import { EmailDraftCard } from './artifacts/EmailDraftCard';
import { DeckDraftCard } from './artifacts/DeckDraftCard';
import { ComicIdeaCard } from './artifacts/ComicIdeaCard';
import { ComicStatusCard } from './artifacts/ComicStatusCard';
import { Design3DCard } from './artifacts/Design3DCard';
import { DELTA_WING_DEMO, DRONE_DESIGN_DEMO } from './artifacts/design3d/demoDesign';
import type { ComicIdeaArtifact, ComicStatusArtifact, Design3DArtifact } from '../../apiTypes';

// dr-chatlink demos (synthetic): "Make this a comic" and "How's my comic going?".
const comicIdeaDemo: ComicIdeaArtifact = {
  title: 'The Lantern Fox',
  logline: 'A shy fox carries the last lantern across a frozen lake to bring the morning back to her village.',
  format: 'Storybook',
  pages: 8,
  look: 'Ink wash, moonlit blues',
  cast: [{ name: 'Wren', role: 'the fox who carries the lantern' }, { name: 'Old Moss', role: 'a heron who knows the ice' }]
};
const comicStatusDemo: ComicStatusArtifact = {
  projectId: 'demo-comic',
  title: 'The Lantern Fox',
  logline: 'A shy fox carries the last lantern across a frozen lake.',
  status: {
    v: 1,
    stage: { v: 1, stage: 'draw', done: ['story', 'style', 'plan'], pages: 8, planned: 8, drawn: 5, current: 5, outOfDate: 0, drawing: 0, withheld: 0, failed: 0, looks: 0, paused: false, next: 'review_estimate' },
    needs: 'approval'
  },
  others: 3
};
import { GameCard } from './artifacts/GameCard';
import { ModelPopularityCard } from '../models/ModelPopularityPanel';
import type { ModelPopularity } from '../../services/modelPopularity';
import type { ClarifyArtifact } from '../../apiTypes';
import { renderArtifactNode, type ArtifactTurn } from './artifacts/ChatArtifacts';
import { WidgetWall } from './gallery/WidgetWall';
import type { Need } from './gallery/widgetCopy';
import { agoIso, relDate, relDay, relHours, relLabel, relMonth, relMonthYear, relWorkday } from './gallery/demoDates';
import { Button } from '../ds/Button';
import type {
  DashboardArtifact, LiveBoardArtifact, LearningPathArtifact, ItineraryArtifact,
  TickerTapeArtifact, MarketSentimentArtifact, YieldCurveArtifact, PortfolioArtifact, WhatsChangedArtifact,
  BoardingPassArtifact, CurrencyConverterArtifact, WorldClocksArtifact, PackingListArtifact, TripCountdownArtifact,
  GoalTrackerArtifact, CodeReviewArtifact, LiveMonitorArtifact,
  MacroTilesArtifact, EconCalendarArtifact, EarningsCalendarArtifact, CentralBankWatchArtifact,
  PnlCalendarArtifact, DebtClockArtifact, FlightStatusArtifact, TripBudgetArtifact,
  LocalCheatsheetArtifact, LoyaltyWalletArtifact, WidgetStackArtifact
} from '../../apiTypes';
import type {
  WeatherArtifact, NewsResultsArtifact, StockQuoteArtifact,
  ImageResultsArtifact, VideoResultsArtifact, PlacesResultsArtifact, SwarmTraceArtifact,
  ChartArtifact, MetricBoardArtifact, MapArtifact, DirectionsArtifact,
  DataTableArtifact, HeatmapArtifact, FinanceTerminalArtifact,
  RecipeCardArtifact, RecipeRunArtifact, ResearchReportArtifact, QuizArtifact, DocumentArtifact, FlashcardsArtifact, SqlExerciseArtifact, ResourceBundleArtifact, CodeExerciseArtifact,
  GenerativeUIArtifact, StockComparisonArtifact, ReactComponentArtifact,
  EmailInboxArtifact, EmailComposeArtifact, AgentActivityArtifact, CalendarAgendaArtifact, CalendarEventDraftArtifact, FlightResultsArtifact
} from '../../apiTypes';
import type { Balloon, ComicDoc, Page } from '../../shared/comic/doc';
import { emailComposeLinks, type DeckDraftArtifact, type EmailDraftArtifact } from '../../apiTypes';
import { candleSetsOf } from '../../shared/priceHistory';

const sqlExerciseDemo: SqlExerciseArtifact = {
  title: 'SQL practice — filter & sort',
  instructions: 'Practice a SELECT with a WHERE filter and ORDER BY against a small employees table.',
  schema: "CREATE TABLE employees (id INTEGER, name TEXT, dept TEXT, salary INTEGER);\nINSERT INTO employees VALUES\n  (1,'Ann','Eng',120000),(2,'Bob','Sales',80000),\n  (3,'Cy','Eng',135000),(4,'Di','Sales',95000);",
  task: 'List the names and salaries of Engineering employees earning over 125k, highest first.',
  starterSql: 'SELECT name, salary\nFROM employees\nWHERE ...'
};

// What `find_recipe` sends: a dish as a document, ingredients first.
const dinnersDemo: DataTableArtifact = {
  title: 'Five quick dinners',
  subtitle: 'For 2 people, all under 35 minutes',
  columns: [
    { label: 'Dinner', kind: 'text' },
    { label: 'Minutes', kind: 'number' },
    { label: 'Protein (g)', kind: 'number' }
  ],
  rows: [
    [{ value: 'Tomato and garlic pasta', sub: 'Monday' }, 25, 16],
    [{ value: 'Chickpea and spinach curry', sub: 'Tuesday' }, 30, 18],
    [{ value: 'Salmon rice bowls', sub: 'Wednesday' }, 25, 34],
    [{ value: 'Egg fried rice', sub: 'Thursday, with the rice left from Wednesday' }, 15, 17],
    [{ value: 'Chicken tacos', sub: 'Friday' }, 30, 32]
  ]
};
const cookingRecipeDemo: DocumentArtifact = {
  title: 'Tomato and garlic pasta',
  subtitle: 'Serves 2 · 25 minutes',
  filename: 'recipe-tomato-garlic-pasta',
  content: [
    '## Ingredients',
    '',
    '- 200 g spaghetti',
    '- 400 g ripe cherry tomatoes, halved',
    '- 3 cloves of garlic, thinly sliced',
    '- 3 tbsp olive oil',
    '- A small bunch of basil',
    '- Parmesan, to serve',
    '',
    '## Instructions',
    '',
    '1. Boil a large pan of salted water and cook the pasta until it still has some bite. Keep a cup of the water.',
    '2. Meanwhile, warm the oil over a low heat and cook the garlic for 2 minutes, until it smells sweet.',
    '3. Add the tomatoes and a pinch of salt. Cook for 10 minutes, pressing them down as they soften.',
    '4. Toss the pasta through the sauce with a splash of its water until glossy.',
    '5. Tear in the basil and finish with parmesan.'
  ].join('\n')
};

const flashcardsDemo: FlashcardsArtifact = {
  title: 'Spanish — common verbs',
  topic: 'Vocabulary',
  cards: [
    { front: 'ser', back: 'to be (permanent)' },
    { front: 'estar', back: 'to be (temporary / location)' },
    { front: 'tener', back: 'to have' },
    { front: 'hacer', back: 'to do / to make' },
    { front: 'poder', back: 'to be able to / can' }
  ]
};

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

const codeExerciseDemo: CodeExerciseArtifact = {
  title: 'Array practice — map & filter',
  instructions: 'Use array methods to transform the data, then log the result.',
  task: 'Log the names of users aged 18 or over, uppercased.',
  language: 'javascript',
  starterCode: "const users = [\n  { name: 'ana', age: 20 },\n  { name: 'bo', age: 16 },\n  { name: 'cy', age: 31 },\n];\n\nconst adults = users\n  .filter(u => u.age >= 18)\n  .map(u => u.name.toUpperCase());\n\nconsole.log(adults);"
};

const pythonExerciseDemo: CodeExerciseArtifact = {
  title: 'Python practice — list comprehension',
  instructions: 'Use a list comprehension, then print the result.',
  task: 'Print the squares of the even numbers from 0 to 9.',
  language: 'python',
  starterCode: 'squares = [n * n for n in range(10) if n % 2 == 0]\nprint(squares)'
};

const resourceBundleDemo: ResourceBundleArtifact = {
  title: 'Photosynthesis study pack',
  description: 'Everything to revise the topic — guide, practice, flashcards.',
  files: [
    { name: 'study-guide.md', label: 'The full guide', content: '# Photosynthesis\n\n6CO2 + 6H2O + light → C6H12O6 + 6O2.\n\n- **Light reactions** (thylakoid): make ATP + NADPH.\n- **Calvin cycle** (stroma): fix CO2 into sugar.' },
    { name: 'practice-questions.md', label: '5 questions', content: '1. Where do the light reactions occur?\n2. Name the two inputs.\n3. What gas is released?\n4. What does the Calvin cycle produce?\n5. Which pigment captures light?' },
    { name: 'flashcards.csv', label: 'Import into Anki', content: 'front,back\nChloroplast,Site of photosynthesis\nChlorophyll,Green pigment that captures light\nStroma,Where the Calvin cycle runs' }
  ]
};

const quizDemo: QuizArtifact = {
  title: 'Photosynthesis — quick check',
  topic: 'Biology',
  description: 'A short mixed-format quiz to test the basics.',
  questions: [
    {
      id: 'q1', type: 'single', prompt: 'Where in the cell does photosynthesis occur?',
      choices: [
        { id: 'a', text: 'Mitochondria' },
        { id: 'b', text: 'Chloroplast' },
        { id: 'c', text: 'Nucleus' },
        { id: 'd', text: 'Ribosome' }
      ],
      correct: ['b'], explanation: 'Chloroplasts contain chlorophyll, which captures light energy.', hint: 'It is green.'
    },
    {
      id: 'q2', type: 'multi', prompt: 'Which are INPUTS to photosynthesis? (select all)',
      choices: [
        { id: 'a', text: 'Carbon dioxide' },
        { id: 'b', text: 'Water' },
        { id: 'c', text: 'Oxygen' },
        { id: 'd', text: 'Sunlight' }
      ],
      correct: ['a', 'b', 'd'], explanation: 'CO₂, water and light are inputs; oxygen is an output.'
    },
    {
      id: 'q3', type: 'true_false', prompt: 'Photosynthesis releases oxygen.',
      choices: [{ id: 't', text: 'True' }, { id: 'f', text: 'False' }],
      correct: ['t']
    },
    {
      id: 'q4', type: 'short', prompt: 'What gas do plants release as a by-product?',
      correct: ['oxygen', 'o2'], explanation: 'Oxygen (O₂) is released during the light reactions.'
    }
  ]
};

// A living gallery of the chat's rich-output components, each with sample data, so
// the UI library can be seen and sanity-checked in one place.

const weather: WeatherArtifact = {
  location: 'New York, NY',
  coords: { lat: 40.7128, lng: -74.006 },
  current: { tempC: 22, tempF: 72, feelsLikeC: 23, code: 2, description: 'Partly cloudy', windKph: 12, windDir: 230, windGustKph: 28, humidity: 54, uvIndex: 5, precipProb: 10, pressureHpa: 1014, dewPointC: 12, visibilityKm: 16, cloudCover: 40, isDay: true },
  hourly: Array.from({ length: 12 }, (_, i) => ({ time: new Date(Date.now() + i * 3600_000).toISOString(), tempC: 22 - i * 0.4, code: i % 3, precipProb: i * 4 })),
  daily: Array.from({ length: 5 }, (_, i) => ({ date: new Date(Date.now() + i * 86400_000).toISOString(), minC: 14 + i, maxC: 24 + i, code: [0, 2, 61, 3, 1][i], description: ['Clear', 'Partly cloudy', 'Light rain', 'Overcast', 'Mostly clear'][i], precipProb: [0, 10, 60, 20, 5][i], uvMax: 6, sunrise: relDate(i, '06:48'), sunset: relDate(i, '18:12') })),
  airQuality: { usAqi: 42, pm25: 9, category: 'Good' },
  pollen: { grass: 12, tree: 30, weed: 5, level: 'Moderate' }
};

const news: NewsResultsArtifact = {
  query: 'AI', items: [
    { title: 'Artificial intelligence', url: 'https://en.wikipedia.org/wiki/Artificial_intelligence', source: 'Wikipedia', publishedAt: agoIso(60), snippet: 'What the field covers, how it started and where it is used. Open it to read the page without leaving the chat.', sentiment: 'positive', readMinutes: 4 },
    { title: 'Smaller models catch up on everyday tasks', url: 'https://example.com/ai/models', source: 'The Daily Example', publishedAt: agoIso(120), snippet: 'New tests put compact models close behind the largest ones for writing and search.' },
    { title: 'Chip makers add capacity as demand grows', url: 'https://example.com/ai/chips', source: 'Example Business', publishedAt: agoIso(300), snippet: 'Two new plants are due to open next year, and prices are expected to ease.', sentiment: 'neutral', readMinutes: 6 },
    { title: 'What new labelling rules would mean for AI apps', url: 'https://example.com/ai/rules', source: 'Example Weekly', publishedAt: agoIso(540), sentiment: 'negative' }
  ]
};

// Build a synthetic price walk and bucket it into ranges + candles so the gallery
// exercises the timeline selector and candlestick toggle.
const walk = (n: number, start: number, drift: number, vol: number): number[] => {
  const out: number[] = [];
  let v = start;
  for (let i = 0; i < n; i++) {
    v += drift + Math.sin(i / 4) * vol + (Math.cos(i / 9) * vol) / 2;
    out.push(Number(v.toFixed(2)));
  }
  return out;
};
const dateOffset = (daysAgo: number): string => new Date(Date.now() - daysAgo * 86400_000).toISOString().slice(0, 10);
const toSeries = (vals: number[]): { date: string; close: number }[] =>
  vals.map((close, i) => ({ date: dateOffset(vals.length - i), close }));
/** Moves a series up or down so it ends on `last`: the chart agrees with the price above it. */
const endingAt = (vals: number[], last: number): number[] => vals.map((v) => Number((v + last - vals[vals.length - 1]).toFixed(2)));
const maxVals = endingAt(walk(260, 150, 0.22, 5), 204.2);
const sessions = maxVals.map((close, i) => {
  const open = i === 0 ? close - 1 : maxVals[i - 1];
  return { date: dateOffset(maxVals.length - i), open, high: Math.max(open, close) + Math.abs(Math.sin(i)) * 2, low: Math.min(open, close) - Math.abs(Math.cos(i)) * 2, close };
});
// One session in 5-minute steps: opens at 201.50, dips to the 199.80 low, touches the 205.10 high, ends at 204.20.
const SESSION: [step: number, price: number][] = [[0, 201.5], [16, 199.8], [38, 202.9], [62, 205.1], [77, 204.2]];
const intradayVals = Array.from({ length: 78 }, (_, i) => {
  const to = Math.max(1, SESSION.findIndex(([step]) => step >= i));
  const [[x0, y0], [x1, y1]] = [SESSION[to - 1], SESSION[to]];
  const t = (i - x0) / (x1 - x0);
  // Wobbles between the marks and never past the day's high or low.
  return Number(Math.min(205.1, Math.max(199.8, y0 + (y1 - y0) * t + Math.sin(i * 1.9) * 0.45 * Math.sin(t * Math.PI))).toFixed(2));
});
/** The last full trading day, 9:30 to 15:55. */
const SESSION_DAY = relWorkday(-1);
const sessionOpen = new Date(`${SESSION_DAY}T09:30:00`).getTime();
const intraday = intradayVals.map((close, i) => ({ date: new Date(sessionOpen + i * 5 * 60_000).toISOString(), close }));

const stock: StockQuoteArtifact = {
  symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', currency: 'USD', marketState: 'closed',
  price: 204.2, change: 2.8, changePercent: 1.39, open: 201.5, high: 205.1, low: 199.8,
  volume: 51_000_000, previousClose: 201.4, asOf: SESSION_DAY,
  series: toSeries(maxVals.slice(-30)),
  ranges: {
    '1D': intraday,
    '5D': toSeries(maxVals.slice(-5)),
    '1M': toSeries(maxVals.slice(-22)),
    '6M': toSeries(maxVals.slice(-126)),
    '1Y': toSeries(maxVals.slice(-252)),
    MAX: toSeries(maxVals)
  },
  candles: sessions.slice(-40),
  // Weeks for 6 months and a year, months for all of it.
  candleSets: candleSetsOf(sessions),
  stats: { marketCap: 3.12e12, peRatio: 31.4, eps: 6.5, dividendYield: 0.52, avgVolume: 58_000_000, beta: 1.21, week52Low: 164.1, week52High: 237.2 },
  headlines: [
    { title: 'Apple unveils on-device model toolkit at WWDC', url: 'https://example.com/a', source: 'TechDaily', publishedAt: new Date(Date.now() - 5400_000).toISOString() },
    { title: 'Analysts raise price targets ahead of earnings', url: 'https://example.com/b', source: 'MarketWire', publishedAt: new Date(Date.now() - 3 * 86400_000).toISOString() }
  ],
  related: [
    { symbol: 'MSFT', name: 'Microsoft Corp', price: 429.46, changePercent: 0.5, currency: 'USD' },
    { symbol: 'NVDA', name: 'NVIDIA Corp', price: 214.12, changePercent: -0.09, currency: 'USD' },
    { symbol: 'AMZN', name: 'Amazon.com Inc', price: 253.92, changePercent: 1.56, currency: 'USD' },
    { symbol: 'GOOGL', name: 'Alphabet Inc', price: 182.4, changePercent: 0.83, currency: 'USD' }
  ]
};

// Comparison overlay — three assets at very different price scales (a stock, a
// volatile growth name, a commodity) so the % rebasing + range tabs + legend toggle
// are all exercised.
const cmpRanges = (vals: number[]): NonNullable<StockComparisonArtifact['series'][number]['ranges']> => ({
  '5D': toSeries(vals.slice(-5)),
  '1M': toSeries(vals.slice(-22)),
  '6M': toSeries(vals.slice(-126)),
  '1Y': toSeries(vals.slice(-252)),
  MAX: toSeries(vals)
});
const cmpAapl = walk(260, 150, 0.22, 5);
const cmpTsla = walk(260, 240, 0.05, 12);
const cmpGold = walk(260, 1800, 1.1, 16);
const comparison: StockComparisonArtifact = {
  title: 'AAPL vs TSLA vs Gold',
  asOf: new Date().toISOString(),
  defaultRange: '1Y',
  mode: 'percent',
  palette: 'brand',
  series: [
    { symbol: 'AAPL', name: 'Apple Inc.', currency: 'USD', last: cmpAapl[cmpAapl.length - 1], ranges: cmpRanges(cmpAapl) },
    { symbol: 'TSLA', name: 'Tesla Inc.', currency: 'USD', last: cmpTsla[cmpTsla.length - 1], ranges: cmpRanges(cmpTsla) },
    { symbol: 'GC=F', name: 'Gold', currency: 'USD', last: cmpGold[cmpGold.length - 1], ranges: cmpRanges(cmpGold) }
  ]
};

const legacyCodeStudioDemo = {
  title: 'Habit tracker',
  description: 'A tiny streak tracker built in Code Studio.',
  template: 'react-ts',
  files: [
    { path: '/App.tsx', content: "import { useState } from 'react';\n\nexport default function App() {\n  const [days, setDays] = useState(3);\n  return <button onClick={() => setDays(days + 1)}>🔥 {days}-day streak</button>;\n}\n" },
    { path: '/index.css', content: 'button {\n  font: 600 18px system-ui;\n  padding: 12px 18px;\n  border-radius: 12px;\n}\n' }
  ]
};

const reactComponentDemo: ReactComponentArtifact = {
  title: 'Tip calculator',
  description: 'Split a bill between friends.',
  height: 300,
  code: `import { useState } from 'react';

export default function App() {
  const [bill, setBill] = useState(64);
  const [tip, setTip] = useState(18);
  const [people, setPeople] = useState(2);
  const each = (bill * (1 + tip / 100)) / Math.max(1, people);
  const row = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, margin: '14px 0' };
  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 360, margin: '0 auto', padding: 24 }}>
      <label style={row}>Bill <input type="number" value={bill} onChange={(e) => setBill(+e.target.value)} style={{ width: 90, padding: 8 }} /></label>
      <label style={row}>Tip {tip}% <input type="range" min="0" max="30" value={tip} onChange={(e) => setTip(+e.target.value)} /></label>
      <label style={row}>People <input type="number" min="1" value={people} onChange={(e) => setPeople(+e.target.value)} style={{ width: 90, padding: 8 }} /></label>
      <div style={{ fontSize: 34, fontWeight: 700, textAlign: 'center', marginTop: 20 }}>{each.toFixed(2)}</div>
      <div style={{ textAlign: 'center', opacity: 0.6 }}>each</div>
    </div>
  );
}`
};

const videos: VideoResultsArtifact = {
  query: 'how neural networks work', results: [
    { title: 'But what is a neural network? | Deep learning chapter 1', url: 'https://www.youtube.com/watch?v=aircAruvnKk', thumbnail: 'https://i.ytimg.com/vi/aircAruvnKk/mqdefault.jpg', publisher: '3Blue1Brown', duration: '18:40' },
    { title: 'Transformers, the tech behind LLMs | Deep Learning Chapter 5', url: 'https://www.youtube.com/watch?v=wjZofJX0v4M', thumbnail: 'https://i.ytimg.com/vi/wjZofJX0v4M/mqdefault.jpg', publisher: '3Blue1Brown', duration: '27:14' }
  ]
};

// The app's own sample art, so the gallery needs no other site. One of them does not exist: it shows the tile for a picture that did not load.
const imagesFound: ImageResultsArtifact = {
  query: 'comic pages with trains',
  images: [
    { url: '/assets/comic-sample/last-tram-page-1-1200.webp', thumbnail: '/assets/comic-sample/last-tram-page-1-480.webp', title: 'The last tram, page 1', source: 'dreamstream.example', pageUrl: 'https://example.com/last-tram', width: 1200, height: 960 },
    { url: '/assets/comic-sample/a-small-giant-page-1-1200.webp', thumbnail: '/assets/comic-sample/a-small-giant-page-1-480.webp', title: 'A small giant, page 1', source: 'dreamstream.example', pageUrl: 'https://example.com/a-small-giant', width: 1200, height: 1499 },
    { url: '/assets/comic-sample/hello-europa-page-1-1200.webp', thumbnail: '/assets/comic-sample/hello-europa-page-1-480.webp', title: 'Hello, Europa, page 1', source: 'dreamstream.example', pageUrl: 'https://example.com/hello-europa', width: 1200, height: 800 },
    { url: '/assets/comic-sample/paper-boat-cover.webp', title: 'Paper boat, the cover', source: 'dreamstream.example', pageUrl: 'https://example.com/paper-boat', width: 768, height: 1152 },
    { url: '/assets/original-looks/harbor.webp', title: 'Harbor', source: 'dreamstream.example', width: 480, height: 360 },
    { url: '/assets/original-looks/night-atlas.webp', title: 'Night atlas', source: 'dreamstream.example', width: 480, height: 360 },
    { url: '/assets/comic-sample/last-tram-page-2-1200.webp', thumbnail: '/assets/comic-sample/last-tram-page-2-480.webp', title: 'The last tram, page 2', source: 'dreamstream.example', pageUrl: 'https://example.com/last-tram-2', width: 1200, height: 1000 },
    { url: '/assets/comic-sample/no-such-picture.webp', title: 'A picture its site took down', source: 'example.com', pageUrl: 'https://example.com/gone', width: 800, height: 600 },
    { url: '/assets/original-looks/fox.webp', title: 'Fox', source: 'dreamstream.example', width: 480, height: 360 }
  ]
};
const imageMade: ImageResultsArtifact = {
  generated: true,
  images: [{ url: '/assets/comic-sample/ligne-claire-1.webp', title: 'A quiet street at noon, drawn in clear lines', width: 1224, height: 1020 }]
};

const places: PlacesResultsArtifact = {
  query: 'restaurants', near: 'your location', anchor: { lat: 40.7128, lng: -74.006 },
  results: [
    { name: 'Trattoria Bella', category: 'restaurant', cuisine: 'italian', lat: 40.713, lng: -74.005, distanceKm: 0.3, address: '12 Mulberry St', openingHours: 'Open until 11 PM', website: 'https://example.com', rating: 4.6, price: 2 },
    { name: 'Corner Cafe', category: 'cafe', cuisine: 'coffee', lat: 40.715, lng: -74.008, distanceKm: 0.6, rating: 4.2, price: 1 }
  ]
};

const swarm: SwarmTraceArtifact = {
  goal: 'Brief me on tech news + the market',
  agents: [
    { id: 'tech', name: 'Tech Reporter', task: 'Latest tech news', status: 'done', summary: 'Found 3 major releases…', confidence: 0.9, flags: [], toolEvents: [{ tool: 'get_news', query: 'tech', ok: true }] },
    { id: 'finance', name: 'Markets Analyst', task: 'Market summary', status: 'done', summary: 'Indices up 0.8%…', confidence: 0.55, flags: ['hedged'], toolEvents: [{ tool: 'get_stock', ok: true }] },
    { id: 'research', name: 'Web Researcher', task: 'Context', status: 'done', summary: 'Background gathered from memory only.', confidence: 0.35, flags: ['no_sources'] }
  ]
};

const agentActivity: AgentActivityArtifact = {
  done: false,
  steps: [
    { tool: 'web_search', query: 'NVDA vs AMD latest results', status: 'done', summary: 'Top 6 sources gathered', round: 1 },
    { tool: 'get_stock', query: 'NVDA', status: 'done', summary: 'NVDA $1,024.30 (+2.1%)', round: 1 },
    { tool: 'read_url', query: 'reuters.com/markets/ai-chips', status: 'done', summary: 'Read 1,840 words', round: 2 },
    { tool: 'get_news', query: 'AI chips', status: 'running', round: 2 }
  ]
};

const barChart: ChartArtifact = {
  variant: 'grouped-bar', title: 'Quarterly revenue by region', subtitle: '$M, FY26', palette: 'ocean', unit: 'M',
  xLabel: 'Quarter', yLabel: '$M',
  series: [
    { name: 'Americas', points: [{ x: 'Q1', y: 120 }, { x: 'Q2', y: 145 }, { x: 'Q3', y: 138 }, { x: 'Q4', y: 162 }] },
    { name: 'EMEA', points: [{ x: 'Q1', y: 88 }, { x: 'Q2', y: 96 }, { x: 'Q3', y: 110 }, { x: 'Q4', y: 121 }] },
    { name: 'APAC', points: [{ x: 'Q1', y: 64 }, { x: 'Q2', y: 78 }, { x: 'Q3', y: 92 }, { x: 'Q4', y: 105 }] }
  ]
};

const donutChart: ChartArtifact = {
  variant: 'donut', title: 'Traffic by source', palette: 'sunset',
  series: [{ points: [{ x: 'Organic', y: 42 }, { x: 'Direct', y: 26 }, { x: 'Social', y: 18 }, { x: 'Referral', y: 14 }] }]
};

const board: MetricBoardArtifact = {
  title: 'Site KPIs · last 30 days', columns: 4,
  tiles: [
    { label: 'Visitors', value: 84230, delta: 5120, deltaPercent: 6.5, spark: [60, 62, 65, 63, 70, 74, 78], goodWhen: 'up', status: 'good' },
    { label: 'Bounce rate', value: 38, unit: '%', delta: -2.1, deltaPercent: -5.2, goodWhen: 'down', status: 'good', progress: { value: 38, max: 100 } },
    { label: 'Avg. order', value: '$72', delta: 3, deltaPercent: 4.3, spark: [64, 66, 65, 68, 70, 71, 72] },
    { label: 'Errors', value: 12, delta: 4, deltaPercent: 50, goodWhen: 'down', status: 'bad', spark: [4, 6, 5, 8, 7, 10, 12] }
  ]
};

const tableMd = `| Model | Params (B) | MMLU | Cost ($/M) |
|---|---|---|---|
| Sonnet 4.6 | 175 | 88.7 | 3.00 |
| Llama 3.1 8B | 8 | 73.0 | 0.06 |
| Gemini Flash | 32 | 78.9 | 0.15 |
| GPT-4o mini | 8 | 82.0 | 0.15 |
| Mixtral 8x7B | 47 | 70.6 | 0.24 |`;

const dataTable: DataTableArtifact = {
  title: 'Watchlist · Megacap tech',
  subtitle: '15-min delayed · USD',
  palette: 'ocean',
  sort: { column: 3, dir: 'desc' },
  caption: 'Source: composite feed · illustrative data',
  columns: [
    { label: 'Symbol', kind: 'badge' },
    { label: 'Company', kind: 'text' },
    { label: 'Price', kind: 'currency', currency: 'USD' },
    { label: 'Chg %', kind: 'deltaPercent' },
    { label: '5d', kind: 'spark' },
    { label: 'Mkt cap', kind: 'number' }
  ],
  rows: [
    [{ value: 'AAPL', color: '#2563eb' }, { value: 'Apple Inc.', sub: 'NASDAQ' }, 204.2, 1.39, { spark: [198, 199, 201, 200, 203, 204] }, 3.12e12],
    [{ value: 'MSFT', color: '#2563eb' }, { value: 'Microsoft Corp', sub: 'NASDAQ' }, 429.46, 0.5, { spark: [421, 423, 425, 424, 428, 429] }, 3.19e12],
    [{ value: 'NVDA', color: '#16a34a' }, { value: 'NVIDIA Corp', sub: 'NASDAQ' }, 214.12, -0.09, { spark: [220, 218, 216, 217, 215, 214] }, 5.28e12],
    [{ value: 'AMZN', color: '#ea580c' }, { value: 'Amazon.com Inc', sub: 'NASDAQ' }, 253.92, 1.56, { spark: [244, 246, 249, 248, 252, 254] }, 2.64e12],
    [{ value: 'GOOGL', color: '#dc2626' }, { value: 'Alphabet Inc', sub: 'NASDAQ' }, 182.4, 0.83, { spark: [178, 179, 181, 180, 182, 182] }, 2.24e12]
  ]
};

const heatmap: HeatmapArtifact = {
  title: 'Sector heatmap', subtitle: 'Today · % change', unit: '%',
  caption: 'Tile size ∝ market cap · illustrative data',
  groups: [
    { name: 'Technology', cells: [
      { label: 'AAPL', value: 1.39, sub: '$3.1T', weight: 5 },
      { label: 'MSFT', value: 0.5, sub: '$3.2T', weight: 5 },
      { label: 'NVDA', value: -0.09, sub: '$5.3T', weight: 6 },
      { label: 'AVGO', value: 2.1, sub: '$1.1T', weight: 3 }
    ] },
    { name: 'Financials', cells: [
      { label: 'JPM', value: -1.2, sub: '$680B', weight: 3 },
      { label: 'BAC', value: -2.4, sub: '$320B', weight: 2 },
      { label: 'V', value: 0.7, sub: '$560B', weight: 2 }
    ] },
    { name: 'Energy', cells: [
      { label: 'XOM', value: 3.6, sub: '$520B', weight: 3 },
      { label: 'CVX', value: 2.9, sub: '$280B', weight: 2 }
    ] }
  ]
};

const terminal: FinanceTerminalArtifact = {
  title: 'Markets Terminal', subtitle: 'US equities · session snapshot', asOf: relLabel(0), palette: 'mono',
  metrics: {
    title: undefined, columns: 4,
    tiles: [
      { label: 'S&P 500', value: '5,431', delta: 18, deltaPercent: 0.34, status: 'good', spark: [5400, 5410, 5405, 5420, 5431] },
      { label: 'Nasdaq', value: '17,612', delta: 92, deltaPercent: 0.52, status: 'good', spark: [17500, 17540, 17520, 17580, 17612] },
      { label: 'VIX', value: 13.8, delta: -0.6, deltaPercent: -4.2, status: 'good' },
      { label: 'US 10Y', value: '4.28%', delta: 0.03, deltaPercent: 0.7, status: 'neutral' }
    ]
  },
  focus: stock,
  table: dataTable,
  heatmap,
  charts: [
    { variant: 'donut', title: 'Portfolio allocation', palette: 'violet',
      series: [{ points: [{ x: 'Equities', y: 58 }, { x: 'Bonds', y: 22 }, { x: 'Cash', y: 12 }, { x: 'Alt', y: 8 }] }] }
  ],
  news: [
    { title: 'Megacap tech leads broad rally as yields ease', url: 'https://example.com/x', source: 'MarketWire', publishedAt: new Date(Date.now() - 3600_000).toISOString() },
    { title: 'Energy outperforms on supply concerns', url: 'https://example.com/y', source: 'Example Business', publishedAt: new Date(Date.now() - 4 * 3600_000).toISOString() }
  ]
};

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

const recipeDemo: RecipeCardArtifact = {
  id: 'comic-concept-forge',
  title: 'Comic Concept Forge',
  description: 'Forge a complete comic concept: logline, world, a cast bible, and the first 6 beats.',
  builtin: true,
  agents: [],
  tools: [],
  swarm: false,
  parameters: [
    { key: 'premise', input_type: 'string', requirement: 'required', description: 'The core idea or what-if.' },
    { key: 'genre', input_type: 'string', requirement: 'optional', default: 'sci-fi' },
    { key: 'tone', input_type: 'select', requirement: 'optional', default: 'hopeful', options: ['hopeful', 'noir', 'epic', 'comedic'] }
  ],
  instructions: 'You are a senior comic showrunner. Develop a vivid, internally-consistent comic concept for: {{ premise }} ({{ genre }}, {{ tone }}). Build a logline, a setting bible, a 3–5 character cast with consistent visual signatures, and the first arc beats.',
  activities: ['Expand issue 1 into a script', 'Design a cover concept', 'Write character image prompts']
};

const recipeRunDemo: RecipeRunArtifact = {
  recipeId: 'deep-research-brief',
  title: 'Deep Research Brief',
  mode: 'swarm',
  status: 'done',
  params: [
    { key: 'topic', value: 'solid-state batteries' },
    { key: 'depth', value: 'standard' }
  ],
  structured: { score: 0.82, learnings: ['Lead with the bottom line', 'Cite primary sources with dates'] },
  activities: ['Turn this into a one-slide summary', 'Strongest counter-arguments?']
};

const researchReportDemo: ResearchReportArtifact = {
  topic: 'solid-state batteries',
  depth: 'exhaustive',
  audience: 'a busy executive',
  questions: [
    'What are solid-state batteries and how do they differ from Li-ion?',
    'Which companies and labs lead the field, and what are their timelines?',
    'What energy-density and safety gains do peer-reviewed results show?',
    'What manufacturing and cost barriers remain at scale?',
    'What is the realistic commercialization outlook for EVs by 2030?'
  ],
  sourceCount: 11,
  readCount: 8,
  sources: [
    { title: 'Solid-state battery — Wikipedia', url: 'https://en.wikipedia.org/wiki/Solid-state_battery' },
    { title: 'Toyota outlines solid-state roadmap', url: 'https://www.reuters.com/business/autos-transportation/' },
    { title: 'QuantumScape Q4 results and data', url: 'https://www.quantumscape.com/' },
    { title: 'Nature Energy: sulfide electrolyte advances', url: 'https://www.nature.com/nenergy/' }
  ]
};

// Agent-composed bespoke layout from the whitelisted block tree (reuses the existing
// barChart demo as an embedded chart block).
const generativeUiDemo: GenerativeUIArtifact = {
  title: 'Q3 performance — composed layout',
  subtitle: 'Agent-built from blocks · metrics · chart · gauge · bars · timeline · rating · tags',
  palette: 'brand',
  accent: '#3B82F6',
  root: {
    kind: 'stack',
    gap: 3,
    children: [
      {
        kind: 'grid',
        columns: 3,
        gap: 2,
        children: [
          { kind: 'metric', label: 'Revenue', value: 1284000, unit: 'USD', deltaPercent: 12.4, spark: [9, 10, 11, 10, 12, 13, 14] },
          { kind: 'metric', label: 'Active users', value: 84230, delta: 5200, spark: [70, 72, 75, 78, 80, 82, 84] },
          { kind: 'metric', label: 'Churn', value: '2.1%', deltaPercent: -0.4 }
        ]
      },
      { kind: 'chart', chart: barChart },
      {
        kind: 'section',
        title: 'Highlights',
        accent: '#3B82F6',
        children: [
          {
            kind: 'row',
            gap: 3,
            wrap: true,
            align: 'center',
            children: [
              { kind: 'gauge', value: 78, max: 100, label: 'Health', unit: 'score' },
              { kind: 'bars', items: [{ label: 'EU', value: 540, color: '#3B82F6' }, { label: 'US', value: 420, color: '#10b981' }, { label: 'APAC', value: 324, color: '#f59e0b' }] }
            ]
          },
          { kind: 'rating', value: 4.6, count: 1280, label: 'CSAT' },
          { kind: 'tags', items: ['EU launch', 'Mobile', 'Enterprise', 'Self-serve'] },
          {
            kind: 'timeline',
            items: [
              { title: 'EU launch', time: 'Jul 2', text: 'Live in 6 countries', accent: '#3B82F6' },
              { title: 'Pricing refresh', time: 'Aug 9', text: 'New self-serve tier' },
              { title: 'Mobile GA', time: 'Sep 1', accent: '#10b981' }
            ]
          }
        ]
      },
      {
        kind: 'row',
        gap: 2,
        wrap: true,
        children: [
          { kind: 'badge', text: 'On track', tone: 'good' },
          { kind: 'badge', text: 'EU launch', tone: 'info' },
          { kind: 'pill', label: 'MoM', changePercent: 8.3 }
        ]
      },
      { kind: 'callout', tone: 'good', title: 'Takeaway', text: 'Revenue beat plan by 12%, driven by the EU launch; churn is down for the third straight month.' }
    ]
  }
};


// Glass dashboard demo — one widget of each major kind, realistic trip+study mix.
// Preview only in the Gallery: the card never saves this demo into the viewer's own dashboards.
const liveBoardDemo: LiveBoardArtifact = {
  key: 'trip-lisbon',
  name: 'Trip · Lisbon',
  icon: '🧳',
  reason: 'Your Lisbon trip from ' + relLabel(12) + ': weather, map, flight and what’s happening, kept live.',
  tiles: [
    { tool: 'get_weather', args: { location: 'Lisbon, Portugal' }, label: 'Lisbon weather', density: 'detailed' },
    { tool: 'show_map', args: { places: ['Belém Tower, Lisbon', 'Alfama, Lisbon', 'LX Factory, Lisbon'] }, label: 'Trip map', density: 'detailed' },
    { tool: 'get_flight_status', args: { flightNumber: 'TP202' }, label: 'Flight TP202', density: 'compact' },
    { tool: 'convert_currency', args: { from: 'USD', to: 'EUR', amount: 100 }, label: 'USD → EUR', density: 'compact' },
    { tool: 'get_news', args: { query: 'Lisbon' }, label: 'Lisbon news', density: 'compact' }
  ]
};

const boardUpdateDemo: LiveBoardArtifact = {
  key: 'trip-lisbon',
  name: 'Trip · Lisbon',
  tiles: [],
  update: { id: 'demo', board: 'Trip · Lisbon', changes: [{ do: 'change', tile: 'the weather', to: 'Porto' }, { do: 'remove', tile: 'gold' }] }
};

const dashboardDemo: DashboardArtifact = {
  title: 'Tokyo trip · launch week',
  subtitle: 'Flight, prep checklist, budget and countdown in one board — drag cards to rearrange.',
  widgets: [
    { id: 'w-clock', kind: 'clock', title: 'Time zones', size: 'md', timeZones: [{ label: 'New York', tz: 'America/New_York' }, { label: 'Tokyo', tz: 'Asia/Tokyo' }] },
    { id: 'w-count', kind: 'countdown', title: 'Departure', target: new Date(Date.now() + 9 * 86400e3 + 5 * 3600e3).toISOString() },
    { id: 'w-stat', kind: 'stat', title: 'Budget left', value: '$1,840', delta: -120, spark: [2400, 2300, 2240, 2100, 2050, 1960, 1840] },
    { id: 'w-globe', kind: 'globe', title: 'Flight path', size: 'md', globePoints: [{ label: 'JFK', lat: 40.64, lon: -73.78 }, { label: 'HND', lat: 35.55, lon: 139.78 }], globeArcs: [['JFK', 'HND']] },
    { id: 'w-prog', kind: 'progress', title: 'JLPT N5 prep', progress: { value: 34, max: 50, label: '34 of 50 lessons done' } },
    { id: 'w-list', kind: 'list', title: 'Before you fly', items: [{ text: 'Renew passport', done: true }, { text: 'Book Shinkansen seats', meta: 'Fri' }, { text: 'Travel insurance' }, { text: 'Download offline maps' }] },
    { id: 'w-chart', kind: 'chart', title: 'Yen per dollar (30d)', size: 'md', chartVariant: 'area', points: [151.2, 152.8, 154.1, 153.4, 155.0].map((y, i) => ({ x: relLabel(-28 + i * 7), y })) },
    { id: 'w-note', kind: 'note', title: 'Note', text: 'Hotel check-in after 3pm. Ghibli Museum tickets release on the 10th — set an alarm.' }
  ]
};

const learningPathDemo: LearningPathArtifact = {
  id: 'spanish-2-weeks',
  title: 'Spanish in 2 weeks — survival course',
  topic: 'Spanish',
  level: 'beginner',
  description: 'Daily 30-minute path from zero to ordering food, asking directions and small talk.',
  outcomes: ['Hold a 2-minute introduction', 'Order food and ask prices', 'Navigate a city in Spanish'],
  modules: [
    {
      id: 'm1',
      title: 'Sounds & survival phrases',
      summary: 'Pronunciation, greetings, numbers 1–20.',
      estMinutes: 90,
      steps: [
        { id: 'm1-s1', kind: 'read', title: 'How Spanish vowels work', content: 'Spanish has **5 pure vowel sounds** — a, e, i, o, u — always pronounced the same…', estMinutes: 10 },
        { id: 'm1-s2', kind: 'practice', title: 'Say the 10 survival phrases out loud', prompt: 'Drill me on 10 Spanish survival phrases with pronunciation tips.', estMinutes: 15 },
        { id: 'm1-s3', kind: 'quiz', title: 'Checkpoint: greetings & numbers', prompt: 'Quiz me on Spanish greetings and numbers 1–20.', estMinutes: 10 }
      ]
    },
    {
      id: 'm2',
      title: 'Ordering & paying',
      summary: 'Restaurant vocabulary, polite requests, money.',
      estMinutes: 120,
      steps: [
        { id: 'm2-s1', kind: 'read', title: 'The polite request pattern', content: 'Use **"Quisiera…"** (I would like…) — it works everywhere…', estMinutes: 10 },
        { id: 'm2-s2', kind: 'flashcards', title: 'Food vocabulary deck', prompt: 'Make me flashcards for the 30 most useful Spanish food words.', estMinutes: 20 },
        { id: 'm2-s3', kind: 'checkpoint', title: 'Role-play: order a full meal', prompt: 'Role-play a Madrid waiter; I will order a full meal in Spanish and you correct me.', estMinutes: 15 }
      ]
    }
  ],
  palette: 'violet'
};

const itineraryDemo: ItineraryArtifact = {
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
        { time: '11:30', name: 'Takeshita Street', kind: 'shopping', lat: 35.6716, lng: 139.7031, notes: 'Crepes + vintage shops.' },
        { time: '15:00', name: 'Shibuya Crossing & Sky', kind: 'sight', lat: 35.6595, lng: 139.7005, cost: 18 },
        { time: '19:00', name: 'Omoide Yokocho izakaya crawl', kind: 'food', lat: 35.6938, lng: 139.6995, cost: 40 }
      ]
    }
  ],
  tips: ['Get a Suica card in Apple/Google Wallet before landing', 'Most small izakaya are cash-only', 'Trains stop ~midnight — plan the last leg'],
  packing: ['Compact umbrella (afternoon showers)', 'Cash (¥20–30k)', 'Comfortable walking shoes'],
  weather: { description: 'Partly cloudy', tempC: 28, tempF: 82, daily: [{ date: relDay(12), minC: 24, maxC: 31, description: 'Humid, afternoon shower risk', precipProb: 40 }, { date: relDay(13), minC: 24, maxC: 30, description: 'Partly cloudy', precipProb: 20 }] },
  palette: 'ocean'
};

// ── Widget-platform demos: finance, travel and productivity cards. ─────────────

const tickerTapeDemo: TickerTapeArtifact = {
  title: 'Markets',
  asOf: agoIso(4),
  items: [
    { symbol: '^GSPC', name: 'S&P 500', price: 6712.4, change: 38.2, changePercent: 0.57, currency: 'USD', spark: [6630, 6655, 6648, 6674, 6661, 6690, 6705, 6712] },
    { symbol: '^IXIC', name: 'Nasdaq Composite', price: 22418.9, change: -54.1, changePercent: -0.24, currency: 'USD', spark: [22510, 22460, 22490, 22440, 22473, 22431, 22405, 22419] },
    { symbol: 'GC=F', name: 'Gold', price: 3286.5, change: 21.7, changePercent: 0.66, currency: 'USD', spark: [3198, 3220, 3215, 3241, 3236, 3262, 3270, 3287] },
    { symbol: 'CL=F', name: 'Crude Oil (WTI)', price: 71.84, change: -1.12, changePercent: -1.53, currency: 'USD', spark: [74.5, 74.0, 73.2, 73.6, 72.8, 72.2, 72.9, 71.8] },
    { symbol: 'BTC-USD', name: 'Bitcoin', price: 118240, change: 2210, changePercent: 1.9, currency: 'USD', spark: [109800, 112400, 111200, 114800, 113600, 116100, 116030, 118240] },
    { symbol: 'EURUSD=X', name: 'EUR/USD', price: 1.1042, change: 0.0018, changePercent: 0.16, currency: 'USD', spark: [1.096, 1.098, 1.101, 1.099, 1.102, 1.1, 1.103, 1.104] }
  ]
};

const sentimentDemo: MarketSentimentArtifact = {
  asOf: agoIso(4),
  gauges: [
    {
      market: 'stocks',
      score: 62,
      rating: 'greed',
      previous: [
        { label: '1 day ago', score: 58 },
        { label: '1 week ago', score: 49 },
        { label: '1 month ago', score: 41 }
      ],
      history: [38, 41, 39, 44, 47, 45, 49, 52, 50, 55, 58, 62],
      components: [
        { label: 'Market momentum', score: 71, rating: 'greed' },
        { label: 'Price strength', score: 64, rating: 'greed' },
        { label: 'Price breadth', score: 55, rating: 'neutral' },
        { label: 'Put/call options', score: 60, rating: 'greed' },
        { label: 'Volatility (VIX)', score: 48, rating: 'neutral' },
        { label: 'Safe haven demand', score: 67, rating: 'greed' }
      ]
    },
    {
      market: 'crypto',
      score: 54,
      rating: 'Neutral',
      previous: [
        { label: '1 day ago', score: 57 },
        { label: '1 week ago', score: 63 }
      ],
      history: [70, 68, 66, 61, 63, 59, 57, 60, 58, 55, 57, 54]
    }
  ],
  sources: [
    { name: 'CNN Fear & Greed', url: 'https://www.cnn.com/markets/fear-and-greed' },
    { name: 'alternative.me', url: 'https://alternative.me/crypto/fear-and-greed-index/' }
  ]
};

const yieldCurveDemo: YieldCurveArtifact = {
  latest: {
    date: relWorkday(-1),
    points: [
      { label: '1M', years: 1 / 12, yieldPct: 4.32 },
      { label: '3M', years: 0.25, yieldPct: 4.24 },
      { label: '6M', years: 0.5, yieldPct: 4.1 },
      { label: '1Y', years: 1, yieldPct: 3.96 },
      { label: '2Y', years: 2, yieldPct: 3.84 },
      { label: '5Y', years: 5, yieldPct: 3.92 },
      { label: '7Y', years: 7, yieldPct: 4.04 },
      { label: '10Y', years: 10, yieldPct: 4.19 },
      { label: '20Y', years: 20, yieldPct: 4.52 },
      { label: '30Y', years: 30, yieldPct: 4.61 }
    ]
  },
  monthAgo: {
    date: relDay(-31),
    points: [
      { label: '1M', years: 1 / 12, yieldPct: 4.36 },
      { label: '3M', years: 0.25, yieldPct: 4.31 },
      { label: '6M', years: 0.5, yieldPct: 4.2 },
      { label: '1Y', years: 1, yieldPct: 4.08 },
      { label: '2Y', years: 2, yieldPct: 3.97 },
      { label: '5Y', years: 5, yieldPct: 4.0 },
      { label: '7Y', years: 7, yieldPct: 4.1 },
      { label: '10Y', years: 10, yieldPct: 4.22 },
      { label: '20Y', years: 20, yieldPct: 4.5 },
      { label: '30Y', years: 30, yieldPct: 4.58 }
    ]
  },
  yearAgo: {
    date: relDay(-366),
    points: [
      { label: '1M', years: 1 / 12, yieldPct: 5.12 },
      { label: '3M', years: 0.25, yieldPct: 5.08 },
      { label: '6M', years: 0.5, yieldPct: 4.95 },
      { label: '1Y', years: 1, yieldPct: 4.71 },
      { label: '2Y', years: 2, yieldPct: 4.48 },
      { label: '5Y', years: 5, yieldPct: 4.25 },
      { label: '7Y', years: 7, yieldPct: 4.27 },
      { label: '10Y', years: 10, yieldPct: 4.31 },
      { label: '20Y', years: 20, yieldPct: 4.56 },
      { label: '30Y', years: 30, yieldPct: 4.47 }
    ]
  },
  spread10y2y: 0.35,
  inverted: false
};

const portfolioDemo: PortfolioArtifact = {
  title: 'Growth portfolio',
  currency: 'USD',
  asOf: agoIso(4),
  positions: [
    { symbol: 'NVDA', name: 'NVIDIA', shares: 24, costBasis: 96.5, price: 187.4, change: 4.1, changePercent: 2.24, value: 4497.6, dayPnl: 98.4, totalPnl: 2181.6, totalPnlPercent: 94.2, weightPct: 34.4, spark: [168, 172, 170, 176, 181, 178, 183, 187] },
    { symbol: 'AAPL', name: 'Apple', shares: 18, costBasis: 182.1, price: 224.7, change: -1.2, changePercent: -0.53, value: 4044.6, dayPnl: -21.6, totalPnl: 766.8, totalPnlPercent: 23.4, weightPct: 31.0, spark: [219, 221, 224, 222, 226, 225, 226, 225] },
    { symbol: 'VTI', name: 'Vanguard Total Market', shares: 10, costBasis: 248.0, price: 312.2, change: 1.7, changePercent: 0.55, value: 3122.0, dayPnl: 17.0, totalPnl: 642.0, totalPnlPercent: 25.9, weightPct: 23.9, spark: [302, 305, 304, 308, 306, 310, 311, 312] },
    { symbol: 'BTC-USD', name: 'Bitcoin', shares: 0.012, costBasis: 64200, price: 118240, change: 2210, changePercent: 1.9, value: 1418.9, dayPnl: 26.5, totalPnl: 648.5, totalPnlPercent: 84.2, weightPct: 10.8, spark: [109800, 112400, 111200, 114800, 113600, 116100, 116030, 118240] }
  ],
  totals: { value: 13083.1, dayPnl: 120.3, dayPnlPercent: 0.93, totalPnl: 4238.9, totalPnlPercent: 47.9 }
};

const whatsChangedDemo: WhatsChangedArtifact = {
  since: 'since yesterday',
  summary:
    'Chips led the session — NVDA broke out on the hyperscaler capex headlines while crude slid on the inventory build. Your earnings calendar gets busy next week.',
  changes: [
    { kind: 'price', title: 'NVDA +4.2% — broke above its three-month high', detail: 'Volume 1.8× the 30-day average.', deltaPercent: 4.2, weight: 3 },
    { kind: 'news', title: 'Hyperscalers guide AI capex up again', detail: 'Three outlets corroborate; bullish for accelerators.', weight: 3, url: 'https://news.google.com' },
    { kind: 'price', title: 'Crude oil −1.5% on a surprise inventory build', deltaPercent: -1.5, weight: 2 },
    { kind: 'event', title: 'ORCL reports next week, implied move ±6%', weight: 2 },
    { kind: 'metric', title: '10Y−2Y spread steepened to +0.35 pp', detail: 'Third straight week of steepening.', delta: 0.04, weight: 1 }
  ]
};

const boardingPassDemo: BoardingPassArtifact = {
  airline: 'United',
  flightNumber: 'UA 2402',
  from: { code: 'SFO', city: 'San Francisco', time: '09:15', date: relLabel(3), terminal: 'I' },
  to: { code: 'HND', city: 'Tokyo Haneda', time: '13:05 +1', date: relLabel(4) },
  gate: 'G92',
  seat: '21A',
  boardingGroup: '2',
  boardingTime: '08:35',
  passenger: 'A. Traveler',
  status: 'on-time',
  confirmation: 'K8X2QF',
  fareClass: 'Economy Plus (W)',
  baggage: '1 checked · 1 carry-on',
  durationMin: 665,
  aircraft: 'Boeing 787-9',
  notes: ['Gate G92 is a 12-min walk from security — leave the lounge by 08:15', 'Mt. Fuji is on the LEFT side on this route'],
  accent: '#1414D2'
};

const currencyDemo: CurrencyConverterArtifact = {
  from: 'USD',
  to: 'JPY',
  rate: 146.82,
  amount: 500,
  converted: 73410,
  date: relWorkday(-1),
  series: [143.1, 143.8, 144.4, 143.9, 144.8, 145.3, 144.9, 145.6, 146.1, 145.8, 146.4, 146.82].map((rate, i, all) => ({
    date: relWorkday((i - all.length) * 2 + 1),
    rate
  })),
  avg30d: 145.2,
  vsAvgPct: 1.12
};

const worldClocksDemo: WorldClocksArtifact = {
  title: 'Home ↔ destination',
  zones: [
    { label: 'Home — San Francisco', tz: 'America/Los_Angeles' },
    { label: 'Tokyo', tz: 'Asia/Tokyo' }
  ]
};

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

const tripCountdownDemo: TripCountdownArtifact = {
  destination: 'Kyoto, Japan',
  startDate: relDate(12, '09:15'),
  endDate: relDay(19),
  title: 'Kyoto trip',
  weather: {
    description: 'Partly cloudy',
    tempC: 28,
    daily: [
      { date: relDay(0), minC: 22, maxC: 29, description: 'Partly cloudy', precipProb: 20 },
      { date: relDay(1), minC: 23, maxC: 30, description: 'Humid, shower risk', precipProb: 55 },
      { date: relDay(2), minC: 22, maxC: 28, description: 'Light rain', precipProb: 70 },
      { date: relDay(3), minC: 21, maxC: 27, description: 'Clearing', precipProb: 30 },
      { date: relDay(4), minC: 22, maxC: 29, description: 'Sunny', precipProb: 10 }
    ]
  },
  checklist: [
    { text: 'Book Shinkansen seats', done: true },
    { text: 'Reserve Fushimi Inari sunrise slot', done: false },
    { text: 'Finish packing list', done: false }
  ],
  accent: '#0ea5e9'
};

const clarifyDemo: ClarifyArtifact = {
  title: 'A few quick questions',
  intro: 'so I can tailor your Tokyo trip',
  questions: [
    {
      id: 'dates',
      prompt: 'When are you going?',
      type: 'single',
      required: true,
      options: [{ label: 'Specific dates', hint: 'I’ll enter them' }, { label: 'Flexible in summer' }, { label: 'Next free weekend' }]
    },
    {
      id: 'interests',
      prompt: 'What are you most into?',
      type: 'multi',
      options: [{ label: 'Food' }, { label: 'History & temples' }, { label: 'Nightlife' }, { label: 'Nature & day trips' }, { label: 'Shopping' }, { label: 'Anime & games' }]
    },
    {
      id: 'budget',
      prompt: 'Rough nightly hotel budget?',
      type: 'single',
      options: [{ label: 'Under $120' }, { label: '$120–250' }, { label: '$250+' }]
    },
    { id: 'notes', prompt: 'Anything else I should know?', type: 'text', placeholder: 'Travelling with kids, dietary needs, must-sees…' }
  ]
};

const goalDemo: GoalTrackerArtifact = {
  id: 'demo-goal-10k',
  title: 'Run a 10k under 60 minutes',
  why: 'Energy, sleep, and a finish line on the calendar.',
  targetDate: relDay(98),
  cadence: '3 runs / week',
  metric: { label: 'Longest run', start: 3, target: 10, unit: 'km' },
  milestones: [
    { id: 'm1', title: 'Run 3 km without stopping', due: relDay(6) },
    { id: 'm2', title: 'Complete week 4 of the plan (4×/wk)', due: relDay(27) },
    { id: 'm3', title: 'Run 6 km at conversational pace', due: relDay(48), notes: 'If knees complain, swap one run for cycling.' },
    { id: 'm4', title: 'Run 8 km — long-run Sunday', due: relDay(76) },
    { id: 'm5', title: '10k race day 🏁', due: relDay(98) }
  ],
  nextActions: ['Schedule the three runs in your calendar tonight', `Register for the ${relLabel(98)} race (early entry closes ${relLabel(10)})`]
};

const codeReviewDemo: CodeReviewArtifact = {
  title: 'Review: add retry logic to the fetcher',
  target: 'https://github.com/acme/fetcher/pull/482',
  verdict: 'request-changes',
  summary:
    'The retry wrapper is well structured and the tests cover the happy path, but the backoff loop can hammer the upstream on non-retryable errors and a secret leaks into the debug log.',
  scores: [
    { label: 'Correctness', score: 6 },
    { label: 'Security', score: 4 },
    { label: 'Readability', score: 8 },
    { label: 'Tests', score: 7 }
  ],
  stats: { files: 4, additions: 186, deletions: 42 },
  findings: [
    {
      severity: 'critical',
      title: 'API token logged on retry failure',
      detail: 'The full request config — including the Authorization header — is serialized into the warn log.',
      file: 'src/retry.ts',
      line: 58,
      suggestion: "log.warn('retry failed', { url: cfg.url, attempt }); // never log cfg.headers",
      category: 'security'
    },
    {
      severity: 'major',
      title: 'Retries fire on 4xx responses',
      detail: 'Only 408/429/5xx are worth retrying; a 401 will loop five times and mask the real error.',
      file: 'src/retry.ts',
      line: 31,
      suggestion: 'const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);\nif (!RETRYABLE.has(res.status)) throw new HttpError(res);',
      category: 'correctness'
    },
    {
      severity: 'minor',
      title: 'Backoff jitter is deterministic in tests but unseeded in prod',
      file: 'src/backoff.ts',
      line: 12,
      category: 'correctness'
    },
    { severity: 'nit', title: 'Prefer `const` for `attempt` accumulator via reduce', file: 'src/retry.ts', line: 44, category: 'style' }
  ],
  positives: ['Clean separation of backoff policy from the fetch wrapper', 'Table-driven tests make the retry matrix easy to extend']
};

const liveMonitorDemo: LiveMonitorArtifact = {
  label: 'AAPL monitor',
  tool: 'get_stock',
  args: { symbol: 'AAPL' },
  intervalSec: 300,
  asOf: agoIso(4),
  artifact: { type: 'stock_quote', data: stock, origin: { tool: 'get_stock', args: { symbol: 'AAPL' } } }
};

// ── Wave-2 widget demos: macro/calendar, travel ops and the smart stack. ────────

const macroTilesDemo: MacroTilesArtifact = {
  title: 'US macro at a glance',
  live: true,
  asOf: agoIso(4),
  tiles: [
    { label: 'CPI (YoY)', seriesId: 'CPIAUCSL', value: 2.9, unit: '%', delta: -0.1, spark: [3.4, 3.3, 3.3, 3.2, 3.1, 3.1, 3.0, 2.9], nextRelease: relWorkday(1), source: 'FRED', asOf: relDay(-10) },
    { label: 'Unemployment', seriesId: 'UNRATE', value: 4.1, unit: '%', delta: 0.1, spark: [3.8, 3.9, 3.9, 4.0, 4.0, 4.0, 4.1, 4.1], nextRelease: relWorkday(4), source: 'FRED', asOf: relDay(-10) },
    { label: 'Fed funds (effective)', seriesId: 'FEDFUNDS', value: 3.83, unit: '%', delta: -0.25, spark: [4.58, 4.58, 4.33, 4.33, 4.08, 4.08, 3.83, 3.83], source: 'FRED', asOf: relDay(-10) },
    { label: 'GDP (QoQ ann.)', seriesId: 'GDP', value: 2.4, unit: '%', delta: 0.3, spark: [1.6, 2.8, 3.0, 2.1, 1.9, 2.4], nextRelease: relWorkday(12), source: 'FRED', asOf: relDay(-70) },
    { label: 'Payrolls (monthly Δ)', seriesId: 'PAYEMS', value: '+178K', delta: -22, spark: [256, 212, 190, 240, 200, 178], nextRelease: relWorkday(4), source: 'FRED' },
    { label: '30Y mortgage', seriesId: 'MORTGAGE30US', value: 6.12, unit: '%', delta: -0.08, spark: [6.7, 6.6, 6.5, 6.4, 6.3, 6.3, 6.2, 6.12], source: 'FRED', asOf: relDay(-4) }
  ]
};

const econCalendarDemo: EconCalendarArtifact = {
  live: true,
  asOf: agoIso(4),
  events: [
    { time: `${relWorkday(-2)}T10:00:00`, title: 'Wholesale inventories (MoM)', country: 'US', importance: 1, actual: 0.2, forecast: 0.1, previous: 0.1, unit: '%' },
    { time: `${relWorkday(-1)}T08:30:00`, title: 'CPI (YoY)', country: 'US', importance: 3, actual: 2.9, forecast: 3.0, previous: 3.1, unit: '%' },
    { time: `${relWorkday(1)}T14:00:00`, title: 'FOMC rate decision', country: 'US', importance: 3, forecast: 4.0, previous: 4.0, unit: '%' },
    { time: `${relWorkday(2)}T08:30:00`, title: 'PPI (MoM)', country: 'US', importance: 2, forecast: 0.2, previous: 0.3, unit: '%' },
    { time: `${relWorkday(3)}T10:00:00`, title: 'UMich consumer sentiment', country: 'US', importance: 2, forecast: 72.5, previous: 71.8 },
    { time: `${relWorkday(4)}T05:00:00`, title: 'ZEW economic sentiment', country: 'EU', importance: 2, forecast: 38.0, previous: 35.1 },
    { time: `${relWorkday(5)}T08:30:00`, title: 'Retail sales (MoM)', country: 'US', importance: 3, forecast: 0.3, previous: -0.1, unit: '%' }
  ]
};

const earningsDemo: EarningsCalendarArtifact = {
  live: true,
  asOf: agoIso(4),
  items: [
    { symbol: 'AVGO', name: 'Broadcom', date: relWorkday(-1), session: 'after', epsEstimate: 1.85, epsActual: 1.92, impliedMovePct: 6.1, preview: 'Beat on AI networking strength.' },
    { symbol: 'ORCL', name: 'Oracle', date: relWorkday(1), session: 'after', epsEstimate: 1.62, impliedMovePct: 7.4, preview: 'Watch OCI growth rate and capex guide.' },
    { symbol: 'ADBE', name: 'Adobe', date: relWorkday(2), session: 'after', epsEstimate: 4.97, impliedMovePct: 5.2, preview: 'Firefly monetization vs seat growth.' },
    { symbol: 'LEN', name: 'Lennar', date: relWorkday(4), session: 'after', epsEstimate: 2.1, impliedMovePct: 4.0, preview: 'Margins under rate-buydown pressure.' },
    { symbol: 'KR', name: 'Kroger', date: relWorkday(6), session: 'pre', epsEstimate: 1.43, impliedMovePct: 3.5, preview: 'Grocery inflation pass-through read.' }
  ]
};

const centralBanksDemo: CentralBankWatchArtifact = {
  asOf: agoIso(4),
  banks: [
    {
      name: 'Federal Reserve', code: 'Fed', rateName: 'Fed funds target (upper)', ratePct: 4.0,
      nextMeeting: relWorkday(6), lastChange: `−25 bps · ${relMonthYear(-3)}`,
      impliedPath: [{ label: relMonth(0), ratePct: 4.0 }, { label: relMonth(3), ratePct: 3.75 }, { label: relMonth(6), ratePct: 3.5 }],
      summary: 'On hold. Further cuts depend on housing costs easing.'
    },
    {
      name: 'European Central Bank', code: 'ECB', rateName: 'Deposit facility', ratePct: 2.15,
      nextMeeting: relWorkday(22), lastChange: `−25 bps · ${relMonthYear(-2)}`,
      impliedPath: [{ label: relMonth(1), ratePct: 2.15 }, { label: relMonth(4), ratePct: 2.0 }, { label: relMonth(7), ratePct: 2.0 }],
      summary: 'A pause is priced in while wage growth cools.'
    },
    {
      name: 'Bank of Japan', code: 'BoJ', rateName: 'Policy rate', ratePct: 0.75,
      nextMeeting: relWorkday(12), lastChange: `+25 bps · ${relMonthYear(-5)}`,
      impliedPath: [{ label: relMonth(0), ratePct: 0.75 }, { label: relMonth(3), ratePct: 1.0 }],
      summary: 'Another rise is possible if wage gains keep spreading.'
    }
  ]
};

// Deterministic ~14 weeks of trading-day P&L (weekends skipped).
const pnlDemo: PnlCalendarArtifact = {
  title: 'Daily P&L',
  currency: 'USD',
  days: Array.from({ length: 98 }, (_, i) => {
    const date = relDay(i - 97);
    const day = new Date(`${date}T12:00:00`).getDay();
    if (day === 0 || day === 6) return null;
    const value = Math.round(Math.sin(i * 1.7) * 420 + Math.cos(i * 0.9) * 180);
    return { date, value };
  }).filter((d): d is { date: string; value: number } => d !== null)
};

const debtDemo: DebtClockArtifact = {
  label: 'US national debt',
  amount: 37_214_582_113_402,
  asOf: relWorkday(-1),
  perSecond: 48_950,
  previous: { date: relWorkday(-2), amount: 37_210_352_833_120 },
  source: 'US Treasury · Debt to the Penny'
};

const flightDemo: FlightStatusArtifact = {
  airline: 'United',
  flightNumber: 'UA2402',
  status: 'active',
  departure: { code: 'SFO', city: 'San Francisco', scheduled: relHours(-7), actual: relHours(-6.75), terminal: 'I', gate: 'G92' },
  arrival: { code: 'HND', city: 'Tokyo Haneda', scheduled: relHours(4), estimated: relHours(4.25), terminal: '3' },
  progressPct: 62,
  altitudeM: 10_600,
  speedKmh: 905,
  delayMin: 15,
  live: true,
  asOf: agoIso(4)
};

// No live flight data source: the flight number and a web link, never times.
const flightUnavailableDemo: FlightStatusArtifact = { airline: 'United', flightNumber: 'UA2402', live: false, unavailable: true };

const flightResultsDemo: FlightResultsArtifact = {
  origin: 'IAD',
  destination: 'BLR',
  departureDate: relDay(21),
  adults: 1,
  live: true,
  searchUrl: 'https://www.google.com/travel/flights',
  offers: [
    { airline: 'Virgin Atlantic', airlineCode: 'VS', price: 488, currency: 'USD', durationMinutes: 1710, stops: 1, layovers: ['11h 05m in LHR'], departTime: relDate(21, '22:55'), arriveTime: relDate(23, '12:55'), departCode: 'IAD', arriveCode: 'BLR' },
    { airline: 'Virgin Atlantic', airlineCode: 'VS', price: 745, currency: 'USD', durationMinutes: 1305, stops: 1, layovers: ['4h 20m in LHR'], departCode: 'IAD', arriveCode: 'BLR' },
    { airline: 'Etihad', airlineCode: 'EY', price: 864, currency: 'USD', durationMinutes: 1155, stops: 1, layovers: ['2h 00m in AUH'], departTime: relDate(21, '15:10'), arriveTime: relDate(22, '19:55'), departCode: 'IAD', arriveCode: 'BLR' },
    { airline: 'Lufthansa', airlineCode: 'LH', price: 924, currency: 'USD', durationMinutes: 1315, stops: 1, layovers: ['2h 15m in FRA'], departCode: 'IAD', arriveCode: 'BLR' }
  ]
};

const tripBudgetDemo: TripBudgetArtifact = {
  title: 'Japan trip budget',
  currency: 'USD',
  total: 3000,
  spent: 1240,
  startDate: relDay(-4),
  endDate: relDay(6),
  categories: [
    { label: 'Food', spent: 420, budget: 600 },
    { label: 'Stay', spent: 520, budget: 1200 },
    { label: 'Transport', spent: 180, budget: 400 },
    { label: 'Fun & shopping', spent: 120, budget: 500 }
  ]
};

const cheatsheetDemo: LocalCheatsheetArtifact = {
  destination: 'Tokyo',
  language: 'Japanese',
  currency: 'JPY (¥)',
  police: '110',
  ambulance: '119',
  tipping: 'Not customary — refusing change can cause confusion; never tip at restaurants',
  plug: 'Type A / B',
  voltage: '100V · 50/60Hz',
  cashNorm: 'Cash-heavy: many izakaya and shrines are card-free; load a Suica for transit',
  tapWater: 'Safe to drink',
  phrases: [
    { local: 'すみません', meaning: 'Excuse me / sorry', say: 'soo-mee-mah-sen' },
    { local: 'ありがとうございます', meaning: 'Thank you (polite)', say: 'ah-ree-gah-toh go-zai-mas' },
    { local: '英語を話せますか？', meaning: 'Do you speak English?', say: 'ay-go o ha-nah-seh-mas-ka' },
    { local: 'お会計お願いします', meaning: 'The bill, please', say: 'o-kai-kay o-neh-gai-shi-mas' }
  ],
  warnings: ['Ignore street touts in Kabukichō offering "free" bar guides', 'Taxis are honest but expensive — trains beat them until midnight'],
  etiquette: ['Stand left on Tokyo escalators (right in Osaka)', 'No phone calls on trains; set your phone to manner mode', 'Carry your trash — public bins are rare']
};

const loyaltyDemo: LoyaltyWalletArtifact = {
  title: 'Your programs',
  cards: [
    {
      program: 'United MileagePlus', member: 'A. Traveler', number: '1234', points: 84_200, pointsLabel: 'miles',
      tier: 'Gold', tierProgress: { value: 8200, max: 12_000, nextTier: 'Platinum' }, accent: '#1414D2',
      note: 'Enough for a one-way SFO→HND saver — 24k miles on your dates.'
    },
    {
      program: 'Marriott Bonvoy', member: 'A. Traveler', number: '5678', points: 61_500, pointsLabel: 'points',
      tier: 'Platinum', tierProgress: { value: 38, max: 75, nextTier: 'Titanium' }, accent: '#b45309',
      note: 'Kyoto Mon–Thu runs 38k/night — book with points, pay cash on the weekend.'
    },
    { program: 'JR East', points: 3_180, pointsLabel: 'points', tier: 'Basic', accent: '#0f766e', expiry: relDay(120) }
  ]
};

const widgetStackDemo: WidgetStackArtifact = {
  label: 'Morning glance',
  intervalSec: 8,
  items: [
    { type: 'stock_quote', data: stock, origin: { tool: 'get_stock', args: { symbol: 'AAPL' } } },
    { type: 'currency_converter', data: currencyDemo, origin: { tool: 'convert_currency', args: { from: 'USD', to: 'JPY' } } },
    { type: 'debt_clock', data: debtDemo, origin: { tool: 'get_national_debt', args: {} } }
  ]
};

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

const emailDemoMessages: EmailInboxArtifact['emails'] = [
  {
    id: 'm1', threadId: 't1', subject: 'Q3 board deck — final v4 (with appendix)', from: { name: 'Dana Whitfield', email: 'dana@northwind.co' }, to: 'you@gmail.com',
    snippet: 'Hi — attaching the final board deck. The appendix now has the cohort retention curves you asked for…', date: new Date(Date.now() - 36 * 60_000).toISOString(),
    unread: true, starred: true, category: 'primary', hasAttachments: true, labels: ['INBOX', 'UNREAD', 'STARRED', 'CATEGORY_PERSONAL'], url: 'https://mail.google.com/mail/u/0/#all/m1',
    text: 'Hi —\n\nAttaching the final board deck. The appendix now has the cohort retention curves you asked for, plus the updated ARR bridge.\n\nLet me know if you want the speaker notes exported too.\n\nThanks,\nDana',
    html: '<div style="font-family:system-ui"><p>Hi —</p><p>Attaching the <strong>final board deck</strong>. The appendix now has the cohort retention curves you asked for, plus the updated ARR bridge.</p><p>Live preview: <a href="https://example.com/deck">open the deck</a>.</p><p>Thanks,<br>Dana</p></div>',
    attachments: [{ attachmentId: 'a1', filename: 'Q3-board-deck-v4.pdf', mimeType: 'application/pdf', size: 2_400_000 }]
  },
  { id: 'm2', threadId: 't2', subject: 'Re: invoice #4471', from: { name: 'Billing · Vercel', email: 'billing@vercel.com' }, to: 'you@gmail.com', snippet: `Your receipt for the Pro plan is attached. Next charge: ${relLabel(14)}.`, date: new Date(Date.now() - 3 * 3600_000).toISOString(), unread: true, category: 'updates', labels: ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'], url: 'https://mail.google.com/mail/u/0/#all/m2' },
  { id: 'm3', threadId: 't3', subject: 'Lunch Thursday?', from: { name: 'Marcus Lee', email: 'marcus@gmail.com' }, to: 'you@gmail.com', snippet: 'Free around 12:30 near the office? That new ramen place finally opened.', date: new Date(Date.now() - 26 * 3600_000).toISOString(), unread: false, category: 'primary', labels: ['INBOX', 'CATEGORY_PERSONAL'], url: 'https://mail.google.com/mail/u/0/#all/m3' },
  { id: 'm4', threadId: 't4', subject: '🔥 48h only: 40% off everything', from: { name: 'Acme Store', email: 'deals@acme.com' }, to: 'you@gmail.com', snippet: 'Our biggest sale of the season ends Sunday — shop now.', date: new Date(Date.now() - 2 * 24 * 3600_000).toISOString(), unread: false, category: 'promotions', labels: ['INBOX', 'CATEGORY_PROMOTIONS'], url: 'https://mail.google.com/mail/u/0/#all/m4' }
];
const emailInboxDemo: EmailInboxArtifact = { box: 'inbox', category: 'primary', account: 'you@gmail.com', accountLabel: 'you@gmail.com', connectionId: 'demo-connection', emails: emailDemoMessages, nextCursor: null };
const emailUnreadDemo: EmailInboxArtifact = { box: 'unread', category: 'primary', account: 'you@gmail.com', accountLabel: 'you@gmail.com', connectionId: 'demo-connection', emails: emailDemoMessages.filter((m) => m.unread), nextCursor: null };
const emailComposeDemo: EmailComposeArtifact = {
  to: 'dana@northwind.co',
  subject: 'Re: Q3 board deck — final v4 (with appendix)',
  body: 'Hi Dana,\n\nThis looks great — the retention curves are exactly what I needed. One small ask: could you also export the speaker notes?\n\nThanks for turning this around so fast.\n\nBest,',
  account: 'you@gmail.com',
  gmailUrl: 'https://mail.google.com/mail/?view=cm&fs=1&to=dana%40northwind.co&su=Re%3A%20Q3%20board%20deck',
  mailto: 'mailto:dana@northwind.co?subject=Re%3A%20Q3%20board%20deck'
};

// Shared-platform drafts (email_draft, deck_create). The email demo is exactly what the server tool returns for this
// draft: `html`/`text` are platform-core's renderEmail output and `review` its reviewEmail with the person having typed
// dana@ and marcus@ (artifacts/EmailDraftCard.test.tsx re-renders and compares them, so they cannot drift).
const emailDraftDoc: EmailDraftArtifact['doc'] = {"v": 1, "mode": "compose", "subject": "Northwind studio opening — Friday 6pm", "preheader": "Tours, a short talk and drinks. RSVP by Wednesday.", "to": [{"address": "dana@northwind.co", "name": "Dana Ortiz"}, {"address": "press@citydesk.news"}], "cc": [{"address": "marcus@northwind.co"}], "blocks": [{"type": "heading", "id": "h1", "level": 1, "runs": [{"text": "We open the doors on Friday"}]}, {"type": "paragraph", "id": "p1", "runs": [{"text": "Hi Dana, the new studio is finally ready. Join us from 6pm for a tour of the space, a ten-minute talk on the first season, and drinks on the roof."}]}, {"type": "list", "id": "l1", "ordered": false, "items": [{"runs": [{"text": "6:00 — doors and studio tours"}]}, {"runs": [{"text": "6:45 — \"Season one\" talk"}]}, {"runs": [{"text": "7:15 — roof terrace"}]}]}, {"type": "button", "id": "b1", "label": "RSVP for Friday", "href": "https://northwind.co/opening/rsvp"}, {"type": "paragraph", "id": "p2", "runs": [{"text": "Directions and parking are on the "}, {"text": "event page", "link": {"href": "https://northwind.co/opening"}}, {"text": "."}]}], "signature": "Priya Raman\nStudio lead, Northwind"};
const emailDraftReview: EmailDraftArtifact['review'] = {"prefill": {"to": [{"address": "dana@northwind.co"}], "cc": [{"address": "marcus@northwind.co"}], "bcc": []}, "flagged": [{"address": "press@citydesk.news", "field": "to", "reason": "model-only"}], "links": [{"href": "https://northwind.co/opening/rsvp", "text": "RSVP for Friday", "blockId": "b1", "source": "button"}, {"href": "https://northwind.co/opening", "text": "event page", "blockId": "p2", "source": "run"}], "warnings": []};
const emailDraftText = "We open the doors on Friday\n\nHi Dana, the new studio is finally ready. Join us from 6pm for a tour of the space, a ten-minute talk on the first season, and drinks on the roof.\n\n- 6:00 — doors and studio tours\n- 6:45 — \"Season one\" talk\n- 7:15 — roof terrace\n\nRSVP for Friday: https://northwind.co/opening/rsvp\n\nDirections and parking are on the event page (https://northwind.co/opening).\n\n-- \nPriya Raman\nStudio lead, Northwind";
const emailDraftLinks = emailComposeLinks({
  to: emailDraftReview.prefill.to.map((r) => r.address),
  cc: emailDraftReview.prefill.cc.map((r) => r.address),
  subject: emailDraftDoc.subject,
  body: emailDraftText
});
export const emailDraftDemo: EmailDraftArtifact = {
  draftId: 'draft-demo-opening',
  doc: emailDraftDoc,
  html: "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<meta name=\"x-apple-disable-message-reformatting\">\n<meta name=\"color-scheme\" content=\"light only\">\n<meta name=\"supported-color-schemes\" content=\"light only\">\n<title>Northwind studio opening — Friday 6pm</title>\n<style>\nbody { margin:0; padding:0; width:100% !important; -webkit-text-size-adjust:100%; }\n@media (max-width:600px) { .ds-card { padding:24px 18px !important; } .ds-col { display:block !important; width:100% !important; padding:0 !important; } }\n</style>\n</head>\n<body style=\"margin:0;padding:0;background:#faf9f5;\">\n<div style=\"display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:#faf9f5;\">Tours, a short talk and drinks. RSVP by Wednesday.&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>\n<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:#faf9f5;\">\n<tr><td align=\"center\" style=\"padding:24px 12px;\">\n<table role=\"presentation\" width=\"600\" cellpadding=\"0\" cellspacing=\"0\" style=\"width:100%;max-width:600px;\">\n<tr><td class=\"ds-card\" style=\"background:#ffffff;border:1px solid #e6e6e6;border-radius:16px;padding:32px;\">\n<h1 style=\"margin:0 0 16px;font-family:'Inter', -apple-system, 'Segoe UI', Arial, Helvetica, sans-serif;font-size:26px;line-height:1.25;font-weight:700;color:#1a1915;\">We open the doors on Friday</h1>\n<p style=\"margin:0 0 16px;font-family:'Inter', -apple-system, 'Segoe UI', Arial, Helvetica, sans-serif;font-size:16px;line-height:1.6;color:#1a1915;\">Hi Dana, the new studio is finally ready. Join us from 6pm for a tour of the space, a ten-minute talk on the first season, and drinks on the roof.</p>\n<ul style=\"margin:0 0 16px;padding:0 0 0 24px;font-family:'Inter', -apple-system, 'Segoe UI', Arial, Helvetica, sans-serif;font-size:16px;line-height:1.6;color:#1a1915;\"><li style=\"margin:0 0 6px;\">6:00 — doors and studio tours</li><li style=\"margin:0 0 6px;\">6:45 — &quot;Season one&quot; talk</li><li style=\"margin:0 0 6px;\">7:15 — roof terrace</li></ul>\n<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" style=\"margin:8px 0 24px;\"><tr><td align=\"center\" bgcolor=\"#d97757\" style=\"border-radius:12px;background:#d97757;\"><a href=\"https://northwind.co/opening/rsvp\" target=\"_blank\" rel=\"noopener noreferrer\" style=\"display:inline-block;padding:12px 24px;font-family:'Inter', -apple-system, 'Segoe UI', Arial, Helvetica, sans-serif;font-size:16px;font-weight:600;line-height:1.2;color:#1a1915;text-decoration:none;border-radius:12px;\">RSVP for Friday</a></td></tr></table>\n<p style=\"margin:0 0 16px;font-family:'Inter', -apple-system, 'Segoe UI', Arial, Helvetica, sans-serif;font-size:16px;line-height:1.6;color:#1a1915;\">Directions and parking are on the <a href=\"https://northwind.co/opening\" target=\"_blank\" rel=\"noopener noreferrer\" style=\"color:#a0472a;text-decoration:underline;\">event page</a>.</p>\n<p style=\"margin:24px 0 0;font-family:'Inter', -apple-system, 'Segoe UI', Arial, Helvetica, sans-serif;font-size:15px;line-height:1.6;color:#67635a;\">Priya Raman<br>Studio lead, Northwind</p>\n</td></tr>\n</table>\n</td></tr>\n</table>\n</body>\n</html>\n",
  text: emailDraftText,
  review: emailDraftReview,
  gmailUrl: emailDraftLinks.gmailUrl,
  mailto: emailDraftLinks.mailto,
  governed: true
};
const deckText = (id: string, rect: [number, number, number, number], role: 'title' | 'subtitle' | 'body' | 'caption', lines: string[], bullet = false) => ({
  kind: 'text' as const,
  id,
  rect,
  layer: 'content' as const,
  role,
  paragraphs: lines.map((text) => ({ runs: [{ text }], ...(bullet ? { bullet: true } : {}) }))
});
const deckDraftDeck: DeckDraftArtifact['deck'] = {
  v: 1,
  title: 'Northwind studio — season one',
  size: '16:9',
  theme: { preset: 'light', accent: '#D97757' },
  slides: [
    {
      id: 's1',
      layout: 'title',
      elements: [
        { kind: 'shape', id: 'band', rect: [0, 0.82, 1, 0.18], layer: 'background', shape: 'rect', fill: '#D97757' },
        deckText('t1', [0.08, 0.3, 0.84, 0.2], 'title', ['Season one']),
        deckText('t2', [0.08, 0.52, 0.84, 0.1], 'subtitle', ['Northwind studio · opening review'])
      ]
    },
    {
      id: 's2',
      layout: 'content',
      notes: 'Lead with the RSVP numbers, then the press list.',
      elements: [
        deckText('h2', [0.06, 0.06, 0.88, 0.12], 'title', ['What we shipped']),
        deckText('b2', [0.06, 0.24, 0.42, 0.66], 'body', ['New studio space open', 'Six-episode first season', '312 RSVPs for the opening'], true),
        { kind: 'chart', id: 'c2', rect: [0.52, 0.24, 0.42, 0.66], layer: 'content', chart: 'bar', title: 'RSVPs by week', categories: ['W1', 'W2', 'W3', 'W4'], series: [{ name: 'RSVPs', values: [40, 72, 96, 104] }] }
      ]
    },
    {
      id: 's3',
      layout: 'content',
      elements: [
        deckText('h3', [0.06, 0.06, 0.88, 0.12], 'title', ['Budget']),
        {
          kind: 'table',
          id: 'tb3',
          rect: [0.06, 0.24, 0.88, 0.5],
          layer: 'content',
          header: true,
          rows: [
            { cells: [{ runs: [{ text: 'Line' }] }, { runs: [{ text: 'Planned' }] }, { runs: [{ text: 'Spent' }] }] },
            { cells: [{ runs: [{ text: 'Fit-out' }] }, { runs: [{ text: '48k' }] }, { runs: [{ text: '45k' }] }] },
            { cells: [{ runs: [{ text: 'Launch' }] }, { runs: [{ text: '12k' }] }, { runs: [{ text: '13k' }] }] }
          ]
        },
        deckText('cap3', [0.06, 0.8, 0.88, 0.08], 'caption', ['Figures in thousands, as of the opening week.'])
      ]
    }
  ]
};
export const deckDraftDemo: DeckDraftArtifact = { draftId: 'draft-demo-deck', deck: deckDraftDeck, overlaps: [], governed: true };
const deckOverlapDemo: DeckDraftArtifact = {
  draftId: 'draft-demo-deck-overlap',
  deck: {
    ...deckDraftDeck,
    slides: [
      {
        ...deckDraftDeck.slides[1],
        elements: deckDraftDeck.slides[1].elements.map((el) => (el.id === 'c2' ? { ...el, rect: [0.4, 0.2, 0.54, 0.7] as [number, number, number, number] } : el))
      }
    ]
  },
  overlaps: [{ slideId: 's2', pairs: [{ a: 'b2', b: 'c2', area: 0.0528 }] }],
  governed: true
};

// Calendar demos — events anchored to "now" so the agenda/week/month views always look live.
const calAt = (days: number, hh: number, mm = 0): string => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hh, mm, 0, 0);
  return d.toISOString();
};
const calDay = (days: number): string => calAt(days, 0).slice(0, 10);
const calendarAgendaDemo: CalendarAgendaArtifact = {
  account: 'you@gmail.com', accountLabel: 'you@gmail.com', connectionId: 'demo-connection', canWrite: false, timezone: 'America/New_York', // read-only: a sample never writes to a calendar
  window: { timeMin: new Date().toISOString(), timeMax: calAt(14, 23) },
  events: [
    { id: 'e1', title: 'Morning standup', start: calAt(0, 9, 30), end: calAt(0, 9, 45), colorId: '7', responseStatus: 'accepted', hangoutLink: 'https://meet.google.com/abc-defg-hij', htmlLink: 'https://calendar.google.com/', attendees: [{ email: 'you@gmail.com', self: true, responseStatus: 'accepted' }, { email: 'team@northwind.co' }] },
    { id: 'e2', title: '1:1 with Dana', start: calAt(0, 11, 0), end: calAt(0, 11, 30), colorId: '2', htmlLink: 'https://calendar.google.com/' },
    { id: 'e3', title: 'Design review — Studio v2', start: calAt(0, 14, 0), end: calAt(0, 15, 0), colorId: '3', location: 'Room 4 / Meet', responseStatus: 'tentative', attendees: [{ email: 'you@gmail.com', self: true, responseStatus: 'tentative' }, { email: 'a@x.co' }, { email: 'b@x.co' }] },
    { id: 'e4', title: 'Dentist', start: calAt(1, 8, 0), end: calAt(1, 8, 45), colorId: '6', location: '5th Ave Dental' },
    { id: 'e5', title: 'Lunch w/ Marcus', start: calAt(1, 12, 30), end: calAt(1, 13, 30), colorId: '5', location: 'Ichiran Ramen', responseStatus: 'needsAction', attendees: [{ email: 'you@gmail.com', self: true, responseStatus: 'needsAction' }, { email: 'marcus@gmail.com', organizer: true }] },
    { id: 'e6', title: 'Website launch', start: calDay(3), allDay: true, colorId: '10', htmlLink: 'https://calendar.google.com/' },
    { id: 'e7', title: 'Quarterly planning', start: calAt(5, 10, 0), end: calAt(5, 12, 0), colorId: '9', location: 'Boardroom', attendees: [{ email: 'you@gmail.com', self: true, responseStatus: 'accepted' }] }
  ]
};
const calendarDraftDemo: CalendarEventDraftArtifact = {
  action: 'create', connectionId: 'demo-connection', account: 'you@gmail.com', canWrite: true,
  event: { title: 'Coffee with Priya', start: calAt(2, 15, 0), end: calAt(2, 15, 30), location: 'Blue Bottle, 5th Ave', attendees: ['priya@example.com'], timeZone: 'America/New_York' }
};
const calendarBatchDraftDemo: CalendarEventDraftArtifact = {
  action: 'create', connectionId: 'demo-connection', account: 'you@gmail.com', canWrite: true,
  event: { title: 'Flight to Tokyo (NH 11)', start: calAt(7, 11, 0), end: calAt(7, 14, 30), timeZone: 'America/New_York' },
  events: [
    { title: 'Flight to Tokyo (NH 11)', start: calAt(7, 11, 0), end: calAt(7, 14, 30), location: 'SFO → HND', timeZone: 'America/New_York' },
    { title: 'Hotel check-in — Park Hyatt', start: calDay(8), allDay: true },
    { title: 'Team dinner', start: calAt(8, 19, 0), end: calAt(8, 21, 0), location: 'Shinjuku' },
    { title: 'Client workshop', start: calAt(9, 10, 0), end: calAt(9, 16, 0), location: 'Roppongi office', attendees: ['lead@client.co'] }
  ]
};

// Settled states of the cards that act for the user (CHAT-0, lead decision D3): once the action is
// done, or the conversation has moved on, a card is one quiet line with no controls. A demo turn
// stands in for the chat turn the card would sit on (it records nothing).
const demoTurn = (over: Partial<ArtifactTurn>): ArtifactTurn => ({
  passed: true,
  busy: false,
  writing: false,
  settle: () => {},
  writeKey: 'gallery-demo',
  ...over
});

// The same drone with something for the checks to say: a part left hanging is named in plain words.
const design3dChecksDemo: Design3DArtifact = { ...DRONE_DESIGN_DEMO, warnings: ['Landing pad does not touch any other part.'] };

export const GALLERY_DEMOS: GalleryDemo[] = [
  { title: 'Comic idea from a chat (title · logline · format and look · cast · Open in Comic Studio fills in New comic)', type: 'comic_idea', category: 'World & media', node: <ComicIdeaCard data={comicIdeaDemo} /> },
  { title: 'My comic status (cover · stage · pages drawn · what it waits on · Open)', type: 'comic_status', category: 'World & media', node: <ComicStatusCard data={comicStatusDemo} /> },
  { title: '3D design · a delta-wing aircraft (lofted body · airfoil wings · openings cut out · parts that glow · hologram, solid, x-ray, blueprint)', type: 'design_3d', category: 'World & media', node: <Design3DCard data={DELTA_WING_DEMO} /> },
  { title: '3D design (turn · zoom · pull apart · pick a part and ask · changed by talking)', type: 'design_3d', category: 'World & media', node: <Design3DCard data={DRONE_DESIGN_DEMO} /> },
  { title: '3D design · the checks found something (the checks line names the part)', type: 'design_3d', category: 'World & media', state: true, node: <Design3DCard data={design3dChecksDemo} /> },
  { title: 'Model popularity ranking (What DreamStream users run · share bars · req/user counts)', category: 'Data & charts', state: true, node: <ModelPopularityCard data={modelPopularityDemo} /> },
  { title: 'Guided learning path (modules · tracked progress · practice prompts)', type: 'learning_path', category: 'Learning', node: <LearningPathCard data={learningPathDemo} /> },
  { title: 'Travel itinerary (day tabs · map · budget · live weather)', type: 'itinerary', category: 'World & media', node: <ItineraryCard data={itineraryDemo} /> },
  { title: 'Weather station (animated · gauges · map)', type: 'weather', category: 'World & media', node: <WeatherStation data={weather} /> },
  { title: 'Market card (hover · range timeline · candlesticks)', type: 'stock_quote', category: 'Finance', node: <MarketCard data={stock} /> },
  { title: 'Comparison chart (overlay 2–6 assets · % rebase ⇄ price · range tabs · legend toggle)', type: 'stock_comparison', category: 'Finance', node: <ComparisonChart data={comparison} /> },
  { title: 'Custom React component (agent-written TSX · sandboxed run · code view)', type: 'react_component', category: 'Agents & code', node: <LiveComponentCard data={reactComponentDemo} /> },
  { title: 'Web page built in chat (desktop · phone · code · full size · download)', category: 'Agents & code', label: 'Website', line: 'A finished page from one message. Change it by asking, then download it.', prompt: 'Build a website for my bakery', needs: ['create', 'work'], node: <WebsiteCard code={SAMPLE_PAGE} /> },
  { title: 'Game built in chat (tried out by itself · play at full size · download)', category: 'Agents & code', label: 'Game', line: 'A game you can play in the chat, tried out before you get it. Change it by asking.', prompt: 'Build a snake game with a night theme', needs: ['create'], node: <JustWritten.Provider value><WebsiteCard code={SAMPLE_GAME} /></JustWritten.Provider> },
  { title: '3D page built in chat (drag to look around · open at full size · one file to download)', category: 'Agents & code', label: '3D scene', line: 'A place you can turn and light yourself, built from one message. Change it by asking.', prompt: 'Build a 3D lighthouse island I can turn from day to night', needs: ['create'], node: <JustWritten.Provider value><WebsiteCard code={SAMPLE_SCENE} /></JustWritten.Provider> },
  { title: 'Game that breaks when it is tried', category: 'Agents & code', state: true, node: <AskAgain.Provider value={{ busy: false }}><JustWritten.Provider value><WebsiteCard code={SAMPLE_BROKEN_GAME} /></JustWritten.Provider></AskAgain.Provider> },
  { title: 'Web page, while it is being built', category: 'Agents & code', state: true, node: <WebsiteCard code={SAMPLE_PAGE.slice(0, 2600)} streaming /> },
  { title: 'Web page that stopped before its end', category: 'Agents & code', state: true, node: <WebsiteCard code={SAMPLE_PAGE.slice(0, -400)} /> },
  { title: 'Web page that sends itself to another site (one line · open it again)', category: 'Agents & code', state: true, node: <WebsiteCard code={SAMPLE_LEAVING_PAGE} /> },
  { title: 'Slides made in chat (every slide · speaker notes · PowerPoint file)', category: 'Agents & code', label: 'Slides', line: 'Designed slides from one message. Change them by asking, then download the PowerPoint file.', prompt: 'Make slides about our first season', needs: ['create', 'work'], node: <SlidesCard code={SAMPLE_SLIDES} /> },
  { title: 'Slides, while they are being made', category: 'Agents & code', state: true, node: <SlidesCard code={SAMPLE_SLIDES.slice(0, 760)} streaming /> },
  { title: 'Answer that got past two failed steps (the run as bars · steps inside)', category: 'Agents & code', state: true, node: <ChatMessageView turn={SAMPLE_GOT_PAST} /> },
  { title: 'Answer with something to know first (what is missing · what puts it right)', category: 'Agents & code', state: true, node: <ChatMessageView turn={SAMPLE_READ_FIRST} onFailureAction={() => {}} /> },
  { title: 'Answer that ran out of steps (how far it got · Continue)', category: 'Agents & code', state: true, node: <ChatMessageView turn={SAMPLE_UNFINISHED} onContinue={() => {}} /> },
  { title: 'Code Studio app (retired · read-only code + .zip)', type: 'code_studio', category: 'Agents & code', node: <LegacyCodeStudioCard data={legacyCodeStudioDemo} /> },
  { title: 'News digest (compact · source-branded · snippets)', type: 'news_results', category: 'News & knowledge', node: <NewsDigest data={news} /> },
  { title: 'Email terminal (inbox · search · reading pane · open/reply)', type: 'email_inbox', category: 'News & knowledge', node: <EmailTerminal data={emailInboxDemo} /> },
  { title: 'Unread email (unread-only inbox terminal)', type: 'email_unread', category: 'News & knowledge', node: <EmailTerminal data={emailUnreadDemo} /> },
  { title: 'Email compose (editable draft · open in Gmail · mailto)', type: 'email_compose', category: 'News & knowledge', node: <EmailCompose data={emailComposeDemo} /> },
  { title: 'Email draft (AI-suggested address flagged until you add it · sandboxed preview · every link listed · no Send)', type: 'email_draft', category: 'News & knowledge', node: <EmailDraftCard data={emailDraftDemo} /> },
  { title: 'Slide deck (live slide previews · chart and table · Download .pptx built on your device)', type: 'deck_draft', category: 'News & knowledge', node: <DeckDraftCard data={deckDraftDemo} /> },
  { title: 'Slide deck — overlap check (outlined elements · download blocked until fixed)', type: 'deck_draft', category: 'News & knowledge', state: true, node: <DeckDraftCard data={deckOverlapDemo} /> },
  { title: 'Calendar agenda (agenda · week · month views · click-to-detail · create/RSVP/edit)', type: 'calendar_agenda', category: 'News & knowledge', node: <CalendarAgenda data={calendarAgendaDemo} /> },
  { title: 'Calendar event draft (AI-prepared action · confirm to create/edit/delete/RSVP)', type: 'calendar_event_draft', category: 'News & knowledge', node: <CalendarEventDraft data={calendarDraftDemo} /> },
  { title: 'Calendar batch draft (AI parsed an itinerary · review/remove · Add all)', type: 'calendar_event_draft', category: 'News & knowledge', label: 'A trip on your calendar', line: 'Several events filled in at once. Take out any you do not want.', prompt: 'Put my Tokyo trip on my calendar', needs: ['work', 'travel'], node: <CalendarEventDraft data={calendarBatchDraftDemo} /> },
  { title: 'Calendar draft · settled: added (recorded on the turn · never offered again after a reload)', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={calendarDraftDemo} turn={demoTurn({ passed: false, state: { status: 'done', at: 0, result: { htmlLink: 'https://calendar.google.com/' } } })} /> },
  { title: 'Calendar draft · settled: the chat moved on (one line, no controls)', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={calendarDraftDemo} turn={demoTurn({})} /> },
  { title: 'Calendar draft · settled: the answer never came back (may already be added)', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={calendarDraftDemo} turn={demoTurn({ passed: false, state: { status: 'pending', at: 0 } })} /> },
  { title: 'Calendar batch · part-added, restored after a reload (only the rest can be added)', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={calendarBatchDraftDemo} turn={demoTurn({ passed: false, state: { status: 'pending', at: 0, result: { rows: ['done', 'done', 'idle', 'error'] } } })} /> },
  { title: 'Calendar batch · still adding from an earlier view (its progress shows; no second Add all)', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={calendarBatchDraftDemo} turn={demoTurn({ passed: false, writing: true, state: { status: 'pending', at: 0, result: { rows: ['done', 'pending', 'idle', 'idle'] } } })} /> },
  { title: 'Calendar batch · settled: the chat moved on after 3 of 4', type: 'calendar_event_draft', category: 'News & knowledge', state: true, node: <CalendarEventDraft data={calendarBatchDraftDemo} turn={demoTurn({ state: { status: 'pending', at: 0, result: { rows: ['done', 'done', 'done', 'idle'] } } })} /> },
  { title: 'Places (local) card', type: 'places_results', category: 'World & media', node: <PlacesResults data={places} /> },
  { title: 'Map (markers · route)', type: 'map', category: 'World & media', node: <MapArtifactCard data={mapArtifact} /> },
  { title: 'Trip map (day-colored legs · flight arcs · sequential draw)', type: 'map', category: 'World & media', label: 'Trip map', line: 'A trip across several cities, one colour per day.', prompt: 'Map a trip from San Francisco to Los Angeles to New York', needs: ['travel'], node: <MapArtifactCard data={tripMapDemo} /> },
  { title: 'Directions (drive/walk/bike toggle · animated route · alternatives)', type: 'directions', category: 'World & media', node: <DirectionsCard data={directionsDemo} /> },
  { title: 'Video results', type: 'video_results', category: 'World & media', node: <VideoResults data={videos} /> },
  { title: 'Pictures found (rows that fill the width · sources · one that did not load)', type: 'image_results', category: 'World & media', node: <ImageResults data={imagesFound} /> },
  { title: 'Picture made for you (whole, large)', type: 'image_results', category: 'World & media', label: 'Picture made for you', line: 'One picture, whole and large. Press it to look closer.', prompt: 'Draw a paper lantern shop at night in the rain', needs: ['create', 'fun'], node: <ImageResults data={imageMade} /> },
  { title: 'Agent swarm trace', type: 'swarm_trace', category: 'Agents & code', node: <SwarmTraceCard data={swarm} /> },
  { title: 'Agent activity (live tool-loop trace · search → read → fetch → synthesize)', type: 'agent_activity', category: 'Agents & code', node: <AgentActivityCard data={agentActivity} /> },
  { title: 'Chart — grouped bars (legend · hover)', type: 'chart', category: 'Data & charts', node: <ChartCard data={barChart} /> },
  { title: 'Chart — donut', type: 'chart', category: 'Data & charts', label: 'Ring chart', line: 'How a whole splits into parts.', prompt: 'Show my traffic by source as a ring chart: organic 42, direct 26, social 18, referral 14', needs: ['work'], node: <ChartCard data={donutChart} /> },
  { title: 'Metric board (KPIs · sparklines · rings)', type: 'metric_board', category: 'Data & charts', node: <MetricBoard data={board} /> },
  { title: 'Data table (typed cells · sortable · sparklines)', type: 'data_table', category: 'Data & charts', node: <DataTableCard data={dataTable} /> },
  { title: 'Generative UI (agent-composed layout · grid · metrics · chart · callout)', type: 'generative_ui', category: 'Data & charts', node: <GenerativeUICard data={generativeUiDemo} /> },
  { title: 'Glass dashboard (drag-drop widgets · clock · countdown · globe · chart · checklist)', type: 'dashboard', category: 'Data & charts', node: <DashboardCard data={dashboardDemo} /> },
  { title: 'Live board (AI-pinned · auto-saved to Dashboards · self-refreshing tiles · Open / Undo)', type: 'live_board', category: 'Data & charts', node: <LiveBoardCard data={liveBoardDemo} preview /> },
  { title: 'Board change (asked for in chat · receipt · Open / Undo)', type: 'live_board', category: 'Data & charts', label: 'Board change', line: 'A change you asked for on a board you have, with Undo.', prompt: 'Swap Apple for NVIDIA on my markets board', needs: ['create'], node: <LiveBoardCard data={boardUpdateDemo} preview /> },
  { title: 'Market heatmap (sectors · cap-weighted tiles)', type: 'market_heatmap', category: 'Finance', node: <HeatmapCard data={heatmap} /> },
  { title: 'Finance Terminal (composite: quote · KPIs · table · heatmap · news)', type: 'finance_terminal', category: 'Finance', node: <FinanceTerminal data={terminal} /> },
  { title: 'Recipe card (reusable agent workflow · params · tools)', type: 'recipe_card', category: 'Agents & code', node: <RecipeCard data={recipeDemo} /> },
  { title: 'Recipe run (params · structured output · follow-ups)', type: 'recipe_run', category: 'Agents & code', node: <RecipeRunCard data={recipeRunDemo} /> },
  { title: 'Research report (questions · sources read · grounded brief header)', type: 'research_report', category: 'News & knowledge', node: <ResearchReport data={researchReportDemo} /> },
  { title: 'Quiz (MCQ · multi-select · true/false · short answer · self-grading)', type: 'quiz', category: 'Learning', node: <Quiz data={quizDemo} /> },
  { title: 'Document (custom resource · download .md / .html / PDF)', type: 'document', category: 'News & knowledge', node: <DocumentCard data={documentDemo} /> },
  { title: 'Recipe (ingredients · steps · download)', type: 'document', category: 'Travel & life', label: 'Recipe', line: 'Ingredients and steps for a dish, ready to keep or print.', prompt: 'Find me a recipe for tomato pasta', needs: ['cook'], node: <DocumentCard data={cookingRecipeDemo} /> },
  { title: 'Data table — a week of dinners', type: 'data_table', category: 'Travel & life', label: 'Dinners for the week', line: 'A plan for the week in a table you can sort.', prompt: 'Plan five quick dinners for two this week', needs: ['cook'], node: <DataTableCard data={dinnersDemo} /> },
  { title: 'Flashcards (flip · known/review · shuffle · progress)', type: 'flashcards', category: 'Learning', node: <Flashcards data={flashcardsDemo} /> },
  { title: 'SQL playground (real sandboxed execution · results · errors)', type: 'sql_exercise', category: 'Learning', node: <SqlPlayground data={sqlExerciseDemo} /> },
  { title: 'Code playground (run real JS · console + errors)', type: 'code_exercise', category: 'Learning', node: <CodePlayground data={codeExerciseDemo} /> },
  { title: 'Code playground — Python (Pyodide · real tracebacks)', type: 'code_exercise', category: 'Learning', label: 'Python practice', line: 'Real Python that runs here, errors and all.', prompt: 'Give me a Python exercise on list comprehensions', needs: ['study'], node: <CodePlayground data={pythonExerciseDemo} /> },
  { title: 'Resource bundle (per-file download + all as .zip)', type: 'resource_bundle', category: 'News & knowledge', node: <ResourceBundle data={resourceBundleDemo} /> },
  { title: 'Made files (download each · all as .zip · look inside)', type: 'made_files', category: 'Agents & code', node: <MadeFilesCard data={SAMPLE_FILES} /> },
  { title: 'Made files: one file', type: 'made_files', category: 'Agents & code', state: true, node: <MadeFilesCard data={SAMPLE_FILE} /> },
  { title: 'Made files: one was too big for the chat', type: 'made_files', category: 'Agents & code', state: true, node: <MadeFilesCard data={SAMPLE_FILES_LEFT_OUT} /> },
  { title: 'Made files: a web page and its data', type: 'made_files', category: 'Agents & code', state: true, node: <MadeFilesCard data={samplePageFiles(SAMPLE_PAGE)} /> },
  { title: 'Markdown table (inline)', category: 'Data & charts', state: true, node: <ChatMarkdown text={tableMd} /> },
  { title: 'Ticker tape (live scrolling market strip · pause on hover)', type: 'ticker_tape', category: 'Finance', node: <TickerTape data={tickerTapeDemo} /> },
  { title: 'Fear & Greed (live sentiment gauges · components · history)', type: 'market_sentiment', category: 'Finance', node: <MarketSentiment data={sentimentDemo} /> },
  { title: 'Yield curve (morphs today ↔ 1M ↔ 1Y ago · inversion flag)', type: 'yield_curve', category: 'Finance', node: <YieldCurveCard data={yieldCurveDemo} /> },
  { title: 'Portfolio (live-priced · allocation donut · P&L)', type: 'portfolio', category: 'Finance', node: <PortfolioCard data={portfolioDemo} /> },
  { title: 'What changed (agent changelog · weighted · deltas)', type: 'whats_changed', category: 'News & knowledge', node: <WhatsChangedCard data={whatsChangedDemo} /> },
  { title: 'Boarding pass (flip card · status glow · QR)', type: 'boarding_pass', category: 'Travel & life', node: <BoardingPass data={boardingPassDemo} /> },
  { title: 'Currency converter (live ECB rate · 30-day verdict)', type: 'currency_converter', category: 'Travel & life', node: <CurrencyConverter data={currencyDemo} /> },
  { title: 'World clocks (ticking · sleep shading · call window)', type: 'world_clocks', category: 'Travel & life', node: <WorldClocks data={worldClocksDemo} /> },
  { title: 'Packing list (check-off · saved progress · tips)', type: 'packing_list', category: 'Travel & life', node: <PackingListCard data={packingDemo} /> },
  { title: 'Trip countdown (live D/H/M/S · weather strip · prep list)', type: 'trip_countdown', category: 'Travel & life', node: <TripCountdown data={tripCountdownDemo} /> },
  { title: 'Clarifying questions (single · multi · text → auto-sent)', type: 'clarify', category: 'Travel & life', node: <ClarifyCard data={clarifyDemo} /> },
  { title: 'Clarifying questions · settled: answered (never re-sent)', type: 'clarify', category: 'Travel & life', state: true, node: <ClarifyCard data={clarifyDemo} turn={demoTurn({ state: { status: 'sent', at: 0, result: { answered: 3 } } })} /> },
  { title: 'Clarifying questions · settled: the chat moved on', type: 'clarify', category: 'Travel & life', state: true, node: <ClarifyCard data={clarifyDemo} turn={demoTurn({})} /> },
  { title: 'Goal tracker (/goal · milestones · saved progress)', type: 'goal_tracker', category: 'Travel & life', node: <GoalTracker data={goalDemo} /> },
  { title: 'Code review (/code-review · verdict · findings · fixes)', type: 'code_review', category: 'Agents & code', node: <CodeReviewCard data={codeReviewDemo} /> },
  { title: 'Live monitor (/loop · reads again when you come back after its cadence, or on Refresh)', type: 'live_monitor', category: 'Agents & code', node: <LiveMonitorCard data={liveMonitorDemo} renderEmbedded={renderArtifactNode} refreshOnReturn={false} /> },
  { title: 'Macro tiles (FRED-live indicators · release countdowns)', type: 'macro_tiles', category: 'Finance', node: <MacroTiles data={macroTilesDemo} /> },
  { title: 'Economic calendar (timeline · importance · beat/miss)', type: 'econ_calendar', category: 'Finance', node: <EconCalendar data={econCalendarDemo} /> },
  { title: 'Earnings countdown (carousel · implied move · previews)', type: 'earnings_calendar', category: 'Finance', node: <EarningsCountdown data={earningsDemo} /> },
  { title: 'Central bank watch (rates · meeting countdowns · implied path)', type: 'central_bank_watch', category: 'Finance', node: <CentralBankWatch data={centralBanksDemo} /> },
  { title: 'National debt clock (live odometer · $/second drift)', type: 'debt_clock', category: 'Finance', node: <DebtClock data={debtDemo} /> },
  { title: 'Calendar heatmap (daily P&L · win rate · best/worst)', type: 'pnl_calendar', category: 'Data & charts', node: <PnlCalendar data={pnlDemo} /> },
  { title: 'Flight tracker (route arc · live progress · delays)', type: 'flight_status', category: 'Travel & life', node: <FlightStatus data={flightDemo} /> },
  { title: 'Flight tracker (no live data source)', type: 'flight_status', category: 'Travel & life', state: true, node: <FlightStatus data={flightUnavailableDemo} /> },
  { title: 'Flight deals (real fares · cheapest/fastest badges · layovers · Google Flights link)', type: 'flight_results', category: 'Travel & life', node: <FlightResults data={flightResultsDemo} /> },
  { title: 'Trip budget burn (fuel gauge · pace verdict · categories)', type: 'trip_budget', category: 'Travel & life', node: <TripBudget data={tripBudgetDemo} /> },
  { title: 'Destination cheat-sheet (emergency · plugs · phrases · scams)', type: 'local_cheatsheet', category: 'Travel & life', node: <LocalCheatsheet data={cheatsheetDemo} /> },
  { title: 'Loyalty wallet (stacked cards · tier progress · redemption tips)', type: 'loyalty_wallet', category: 'Travel & life', node: <LoyaltyWallet data={loyaltyDemo} /> },
  { title: 'Smart stack (auto-rotating live cards · per-card refresh)', type: 'widget_stack', category: 'Agents & code', node: <WidgetStack data={widgetStackDemo} renderEmbedded={renderArtifactNode} /> },
  { title: 'Snake (canvas engine · rising speed · keyboard + swipe · S/M/L + fullscreen)', type: 'game', category: 'Games', label: 'Snake', line: 'Eat, grow and do not bite your own tail.', prompt: "Let's play Snake", node: <GameCard data={{ game: 'snake' }} /> },
  { title: 'Brick breaker (paddle physics · brick collisions · lives · levels)', type: 'game', category: 'Games', label: 'Brick breaker', line: 'Bounce the ball and clear the wall.', prompt: "Let's play Brick breaker", node: <GameCard data={{ game: 'breakout' }} /> },
  { title: '2048 (slide & merge · win + game over · animated tiles)', type: 'game', category: 'Games', label: '2048', line: 'Slide the tiles and join them up to 2048.', prompt: "Let's play 2048", node: <GameCard data={{ game: '2048' }} /> },
  { title: 'Memory match (flip-card concentration · move counter · best score)', type: 'game', category: 'Games', label: 'Memory match', line: 'Turn over two at a time and find the pairs.', prompt: "Let's play Memory match", node: <GameCard data={{ game: 'memory' }} /> }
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
