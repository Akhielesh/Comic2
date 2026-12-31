import React from 'react';
import type { DashboardArtifact, GenerativeUIArtifact, AgentActivityArtifact, CodeReviewArtifact, LegacyCodeStudioArtifact, LiveBoardArtifact, ReactComponentArtifact, ResearchReportArtifact, ResourceBundleArtifact, SwarmTraceArtifact, WhatsChangedArtifact, WidgetStackArtifact } from '../../../apiTypes';
import type { GalleryDemo } from '../ComponentGallery';
import { DashboardCard } from '../artifacts/DashboardCard';
import { GenerativeUICard } from '../artifacts/GenerativeUICard';
import { ResearchReport } from '../artifacts/ResearchReport';
import { AgentActivityCard } from '../artifacts/AgentActivityCard';
import { CodeReviewCard } from '../artifacts/CodeReviewCard';
import { renderArtifactNode } from '../artifacts/ChatArtifacts';
import { WidgetStack } from '../artifacts/WidgetStack';
import { LegacyCodeStudioCard } from '../artifacts/LegacyCodeStudioCard';
import { LiveComponentCard } from '../artifacts/LiveComponentCard';
import { LiveBoardCard } from '../artifacts/LiveBoardCard';
import { ResourceBundle } from '../artifacts/ResourceBundle';
import { SwarmTraceCard } from '../artifacts/SwarmTraceCard';
import { WhatsChangedCard } from '../artifacts/WhatsChangedCard';
import { lyon } from './weatherDemo';
import { agoIso, relDate, relLabel } from './demoDates';

// Samples of the cards for work: dashboards, reports, reviews and agents. The people, trips, code and runs in them are
// made up for this page; where a card names its source, it says so.

const SAMPLE = { name: 'Made-up figures for this gallery' };
const dayLabel = (days: number): string => new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// ── Dashboards ──────────────────────────────────────────────────────────────

const tokyo: DashboardArtifact = {
  title: 'Two weeks in Tokyo',
  subtitle: 'What is left to do, what is left to spend, and the way there',
  source: SAMPLE,
  widgets: [
    { id: 'w-count', kind: 'countdown', title: 'The flight leaves', target: relDate(9, '18:00') },
    { id: 'w-list', kind: 'list', title: 'Before you fly', items: [{ text: 'Renew the passport', done: true }, { text: 'Book the train to Kyoto', meta: 'by Friday' }, { text: 'Buy travel insurance' }, { text: 'Save the maps for offline use' }] },
    { id: 'w-stat', kind: 'stat', title: 'Left to spend', value: '$1,840', delta: -120, spark: [2400, 2300, 2240, 2100, 2050, 1960, 1840] },
    { id: 'w-globe', kind: 'globe', title: 'The way there', size: 'md', globePoints: [{ label: 'New York', lat: 40.64, lon: -73.78 }, { label: 'Tokyo', lat: 35.55, lon: 139.78 }], globeArcs: [['New York', 'Tokyo']] },
    { id: 'w-clock', kind: 'clock', title: 'What time it is', timeZones: [{ label: 'New York', tz: 'America/New_York' }, { label: 'Tokyo', tz: 'Asia/Tokyo' }] },
    { id: 'w-chart', kind: 'chart', title: 'Spent each day', size: 'md', unit: '$', chartVariant: 'line', points: [100, 60, 140, 50, 90, 120, 70].map((y, i) => ({ x: dayLabel(i - 7), y })) },
    { id: 'w-prog', kind: 'progress', title: 'Japanese lessons', progress: { value: 34, max: 50, label: '34 of 50 lessons' } },
    { id: 'w-note', kind: 'note', title: 'Remember', size: 'lg', text: 'Check-in at the hotel starts at 3 pm. Museum tickets go on sale on the 10th, so set an alarm for the morning.' }
  ]
};

const bakery: DashboardArtifact = {
  title: 'The bakery this week',
  source: SAMPLE,
  widgets: [
    { id: 'b-sales', kind: 'stat', title: 'Sales', value: 12480, unit: '€', deltaPercent: 8.2, spark: [10100, 10900, 10600, 11530, 12480] },
    { id: 'b-waste', kind: 'stat', title: 'Bread thrown away', value: 31, unit: 'kg', deltaPercent: -22, spark: [48, 44, 45, 40, 31] },
    { id: 'b-kinds', kind: 'chart', title: 'Sold by kind', size: 'md', chartVariant: 'bar', points: [{ x: 'Bread', y: 1240 }, { x: 'Rolls', y: 2110 }, { x: 'Cakes', y: 420 }, { x: 'Sandwiches', y: 690 }] },
    { id: 'b-links', kind: 'links', title: 'Open these', links: [{ label: 'Orders for the weekend', url: 'https://example.com/orders' }, { label: 'Staff plan', url: 'https://example.com/plan' }] }
  ]
};

const patchy: DashboardArtifact = {
  title: 'A board with gaps in it',
  widgets: [
    { id: 'p-a', kind: 'countdown', title: 'Handover', target: 'soon' },
    { id: 'p-b', kind: 'stat', title: 'Donaudampfschifffahrtsgesellschaft', value: '—' },
    { id: 'p-c', kind: 'chart', title: 'Visits', points: [] },
    { id: 'p-d', kind: 'list', title: 'To do', items: Array.from({ length: 24 }, (_, i) => ({ text: `Call number ${i + 1} on the list and write down what they need, in their own words`, done: i < 5 })) },
    { id: 'p-e', kind: 'clock', title: 'Clocks', timeZones: [{ label: 'Nowhere', tz: 'Mars/Olympus' }] }
  ]
};

// ── Layouts composed for one answer ─────────────────────────────────────────

const facts = (o: Record<string, string>) => ({ kind: 'keyValue' as const, items: Object.entries(o).map(([label, value]) => ({ label, value })) });
const bikes: GenerativeUIArtifact = {
  title: 'Three bikes for a hilly ride to work',
  source: SAMPLE,
  root: {
    kind: 'stack',
    gap: 4,
    children: [
      { kind: 'callout', tone: 'good', title: 'Take the Ridge if you can lift it', text: 'It climbs with the least effort and goes the furthest on a charge. The Feather is the one to carry up stairs.' },
      {
        kind: 'grid',
        columns: 3,
        children: [
          { kind: 'section', title: 'Ridge', children: [{ kind: 'text', text: 'Strong motor, big battery', tone: 'muted' }, facts({ Price: '€2,890', Range: '110 km', Weight: '24.5 kg', Brakes: 'Hydraulic discs' })] },
          { kind: 'section', title: 'Harbour', children: [{ kind: 'text', text: 'The one with everything on it', tone: 'muted' }, facts({ Price: '€2,250', Range: '80 km', Weight: '21 kg', Brakes: 'Hydraulic discs' })] },
          { kind: 'section', title: 'Feather', children: [{ kind: 'text', text: 'Light enough for a third floor', tone: 'muted' }, facts({ Price: '€1,990', Range: '55 km', Weight: '14.8 kg', Brakes: 'Rim brakes' })] }
        ]
      },
      { kind: 'section', title: 'Before you buy', children: [{ kind: 'steps', items: [{ title: 'Ride your own hill', text: 'Ask for a day with it, not a lap around the shop.' }, { title: 'Weigh it with the battery in', text: 'Shops often give the weight without it.' }, { title: 'Ask who repairs the motor', text: 'And how long that took last time.' }] }] }
    ]
  }
};

const summer: GenerativeUIArtifact = {
  title: 'How the summer went',
  subtitle: 'June to August, all three shops together',
  source: SAMPLE,
  root: {
    kind: 'stack',
    gap: 4,
    children: [
      { kind: 'grid', columns: 3, children: [{ kind: 'metric', label: 'Sales', value: 128400, unit: '€', deltaPercent: 12.4, spark: [9, 10, 11, 10, 12, 13, 14] }, { kind: 'metric', label: 'Customers', value: 8423, delta: 520, spark: [70, 72, 75, 78, 80, 82, 84] }, { kind: 'metric', label: 'Sent back', value: 2.1, unit: '%', deltaPercent: -0.4 }] },
      { kind: 'bars', items: [{ label: 'Old town', value: 54 }, { label: 'Station', value: 42 }, { label: 'Harbour', value: 32 }] },
      { kind: 'grid', columns: 2, children: [{ kind: 'gauge', value: 78, max: 100, label: 'Of the yearly goal' }, { kind: 'progress', value: 14, max: 20, label: 'New partners' }] },
      { kind: 'section', title: 'What happened when', children: [{ kind: 'timeline', items: [{ title: 'The harbour shop opened', time: 'Jul 2', text: 'Two weeks later than planned' }, { title: 'New prices', time: 'Aug 9' }, { title: 'Late hours began', time: 'Aug 21', text: 'Open until ten from Thursday to Saturday' }] }] },
      { kind: 'row', wrap: true, children: [{ kind: 'rating', value: 4.6, count: 1280, label: 'Reviews' }, { kind: 'badge', text: 'On track', tone: 'good' }, { kind: 'tags', items: ['Ice cream', 'Evening menu', 'Delivery'] }] },
      { kind: 'quote', text: 'The evenings are what people came back for.', author: 'The harbour shop, in its August notes' }
    ]
  }
};

const oneOfEach: GenerativeUIArtifact = {
  root: {
    kind: 'stack',
    children: [
      { kind: 'heading', text: 'Donaudampfschifffahrtsgesellschaftskapitän', level: 1 },
      { kind: 'text', text: 'A layout with no title, a long word, a warning and a part that cannot be drawn.' },
      { kind: 'callout', tone: 'warn', text: 'The figures for May are missing.' },
      { kind: 'metric' } as never,
      { kind: 'grid', columns: 2, children: [{ kind: 'metric', label: 'Visits in the first week of the new season', value: 'Not given' }, { kind: 'metric', label: 'Zero', value: 0 }] }
    ]
  }
};

// ── Research ────────────────────────────────────────────────────────────────

const leaves: ResearchReportArtifact = {
  topic: 'Why leaves change colour in autumn',
  depth: 'standard',
  audience: 'a curious reader',
  questions: [],
  sourceCount: 6,
  readCount: 4,
  sources: [
    { title: 'Autumn leaf color', url: 'https://en.wikipedia.org/wiki/Autumn_leaf_color', read: true },
    { title: 'Science of fall colors', url: 'https://www.fs.usda.gov/visit/fall-colors/science-of-fall-colors', read: true },
    { title: 'Chlorophyll', url: 'https://en.wikipedia.org/wiki/Chlorophyll', read: true },
    { title: 'Anthocyanin', url: 'https://en.wikipedia.org/wiki/Anthocyanin', read: true },
    { title: 'Carotenoid', url: 'https://en.wikipedia.org/wiki/Carotenoid', read: false },
    { title: 'Abscission', url: 'https://en.wikipedia.org/wiki/Abscission', read: false }
  ],
  findings: [
    { question: 'What gives a leaf its green, and why does it go?', sources: [1, 3, 2] },
    { question: 'Where do the yellow and the red come from?', sources: [2, 4, 5, 1] },
    { question: 'Why are some autumns brighter than others?', sources: [2, 1] },
    { question: 'Do trees in the southern half of the world do the same?', sources: [] }
  ],
  answer: 'The green goes, and that shows the yellow that was there all along [1][2]. The red is different: the leaf makes it new in autumn, out of the sugar left in it [2][4].',
  sections: [
    { heading: 'Why the green goes', text: 'A leaf is green because of **chlorophyll**, which wears out in the light and is made again all summer [3]. As the nights get longer the tree makes less of it, until there is none left [2].\n\nAt the same time a layer of cells grows across the foot of the leaf stalk and closes the way to the branch [6].', cites: [2, 3, 6] },
    { heading: 'Where yellow and red come from', text: '- **Yellow and orange** are carotenoids. They are in the leaf all year, under the green [1][5].\n- **Red and purple** are anthocyanins. Most leaves only make them in autumn, from sugar, in bright light [2][4].\n- **Brown** is what is left when the others have gone: tannins [1].', cites: [1, 2, 4, 5] },
    { heading: 'What makes a good year', text: 'Warm, sunny days and cool nights above freezing give the strongest reds. The days make sugar, and the cool nights keep it in the leaf [2]. A late spring or a dry summer can put the colours back by a few weeks [2].', cites: [2] },
    { heading: 'What is still open', text: 'Why a tree spends sugar on red in leaves it is about to drop is not settled. One idea is that it shields the leaf from light while the tree takes back what it can. Another is that it keeps insects away [1][4].', cites: [1, 4] }
  ],
  finishedAt: relDate(-1, '16:20'),
  tookMs: 96_000
};

const olderReport: ResearchReportArtifact = {
  topic: 'how night trains came back in Europe',
  depth: 'exhaustive',
  questions: ['Which night trains run today, and who runs them?', 'What does a night train cost next to a flight?', 'What stands in the way of more of them?'],
  sourceCount: 2,
  readCount: 1,
  sources: [{ title: 'Nightjet', url: 'https://en.wikipedia.org/wiki/Nightjet' }, { title: 'Sleeping car', url: 'https://en.wikipedia.org/wiki/Sleeping_car' }]
};

// ── What changed ────────────────────────────────────────────────────────────

const morning: WhatsChangedArtifact = {
  title: 'Since last night',
  since: 'since last night',
  summary: 'The flight is the one to act on: the later start leaves you 25 minutes to change trains.',
  changes: [
    { kind: 'event', title: 'Your flight to Lisbon leaves 35 minutes later', detail: 'Same gate, same terminal.', before: '9:40', after: '10:15', weight: 3, at: agoIso(50), source: 'The airline (sample)' },
    { kind: 'news', title: 'Train drivers in Lisbon call off the strike', detail: 'Trains to the coast run as planned.', weight: 3, at: agoIso(190), source: 'A newspaper (sample)', url: 'https://example.com/strike' },
    { kind: 'price', title: 'The hotel in Alfama', detail: 'Two nights, free to cancel until Friday.', before: '€214', after: '€188', deltaPercent: -12.1, weight: 2, at: agoIso(400), source: 'Hotel prices (sample)' },
    { kind: 'price', title: 'One euro in dollars', before: '1.171', after: '1.164', deltaPercent: -0.6, weight: 1, at: agoIso(30), source: 'Exchange rates (sample)' },
    { kind: 'metric', title: 'Chance of rain on Saturday', before: '60%', after: '20%', weight: 2, at: agoIso(120), source: 'Weather (sample)' },
    { kind: 'price', title: 'Rental car, small', before: '€41', after: '€44', deltaPercent: 7.3, weight: 1, at: agoIso(600), source: 'Car hire (sample)' }
  ],
  checkedAt: agoIso(2)
};
const oneChange: WhatsChangedArtifact = { changes: [{ title: 'The minutes of the last meeting were corrected, and the date in the second paragraph is now the right one' }] };

// ── Agents at work ──────────────────────────────────────────────────────────

const secondsAgo = (s: number): number => Date.now() - s * 1000;
const sharedWork: SwarmTraceArtifact = {
  goal: 'Is a weekend in Lisbon a good idea in March?',
  agents: [
    { id: 'weather', name: 'Weather Specialist', task: 'What March is usually like in Lisbon', status: 'done', startedAt: secondsAgo(74), endedAt: secondsAgo(61), summary: 'Mild days with a few wet ones. A light rain jacket is enough.', confidence: 0.9, toolEvents: [{ tool: 'get_weather', query: 'Lisbon in March', ok: true }] },
    { id: 'places', name: 'Local & Places', task: 'What is open on a Sunday, and what needs booking ahead', status: 'done', startedAt: secondsAgo(74), endedAt: secondsAgo(48), summary: 'The tile museum and the castle open on Sunday. The tower sells timed tickets that go early, so book it first. Most small shops in Baixa close after lunch.', confidence: 0.9, toolEvents: [{ tool: 'find_places', query: 'museums open on Sunday', ok: true }, { tool: 'read_url', query: 'example.com/tower', ok: true }] },
    { id: 'news', name: 'News Analyst', task: 'Strikes or works on that weekend', status: 'done', startedAt: secondsAgo(73), endedAt: secondsAgo(39), summary: 'One newspaper says that the coast line may run fewer trains. No official notice was found.', confidence: 0.5, flags: ['hedged', 'no_sources'], toolEvents: [{ tool: 'get_news', query: 'Lisbon trains', ok: true }, { tool: 'read_url', query: 'example.com/works', ok: false }] },
    { id: 'finance', name: 'Finance Terminal', task: 'What a weekend costs there', status: 'error', startedAt: secondsAgo(73), endedAt: secondsAgo(30), summary: 'Did not finish' }
  ]
};
const workingNow: SwarmTraceArtifact = {
  goal: 'Compare three used electric cars',
  agents: [
    { id: 'q0', name: 'Research', task: 'Battery life after five years', status: 'done', startedAt: secondsAgo(16), endedAt: secondsAgo(9), summary: '6 sources' },
    { id: 'q1', name: 'Research', task: 'Known faults and recalls', status: 'running', startedAt: secondsAgo(11) },
    { id: 'q2', name: 'Research', task: 'What a used one costs', status: 'pending' }
  ]
};
const lookups: AgentActivityArtifact = {
  done: true,
  steps: [
    { id: '0:0', tool: 'web_search', query: 'ferry Naxos to Santorini in May', status: 'done', summary: '6 results', round: 0, startedAt: secondsAgo(40), endedAt: secondsAgo(37) },
    { id: '0:1', tool: 'get_weather', query: 'Naxos', status: 'done', summary: '19°, clear', round: 0, startedAt: secondsAgo(40), endedAt: secondsAgo(38.6) },
    { id: '1:0', tool: 'read_url', query: 'example.com/timetable', status: 'done', summary: 'Four boats a day from 1 May', round: 1, startedAt: secondsAgo(36.5), endedAt: secondsAgo(31) },
    { id: '1:1', tool: 'read_url', query: 'example.org/prices', status: 'error', summary: 'The page did not open', round: 1, startedAt: secondsAgo(36.5), endedAt: secondsAgo(28) },
    { id: '2:0', tool: 'get_directions', query: 'Naxos town to the harbour', status: 'done', summary: '12 minutes on foot', round: 2, startedAt: secondsAgo(27), endedAt: secondsAgo(25) }
  ]
};
const lookupsNow: AgentActivityArtifact = {
  steps: [
    { id: '0:0', tool: 'web_search', query: 'best sourdough flour', status: 'done', summary: '8 results', round: 0, startedAt: secondsAgo(9), endedAt: secondsAgo(6) },
    { id: '1:0', tool: 'read_url', query: 'example.com/flour', status: 'running', round: 1, startedAt: secondsAgo(5) },
    { id: '1:1', tool: 'read_url', query: 'example.org/protein', status: 'running', round: 1, startedAt: secondsAgo(5) }
  ]
};

// ── Code review ─────────────────────────────────────────────────────────────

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
      detail: 'The full request, with its Authorization header, is written into the log.',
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
const cleanReview: CodeReviewArtifact = {
  target: 'the function you pasted',
  verdict: 'approve',
  findings: [],
  positives: ['Names say what things are', 'Every branch has a test']
};

// ── Files to keep ───────────────────────────────────────────────────────────

const studyPack: ResourceBundleArtifact = {
  title: 'Photosynthesis study pack',
  description: 'A guide to read once, questions to try without it, and cards for the week after.',
  files: [
    { name: 'study-guide.md', label: 'The guide', content: '## What goes in and what comes out\n\nA leaf takes in water and carbon dioxide, and with light it makes sugar and oxygen.\n\n- **Light reactions** happen in the thylakoids and store energy.\n- **The Calvin cycle** runs in the stroma and builds sugar from carbon dioxide.\n\n## What slows it down\n\nToo little light, too little carbon dioxide, or a leaf that is too cold or too hot.' },
    { name: 'practice-questions.md', label: 'Five questions', content: '1. Where do the light reactions happen?\n2. Which gas does a leaf take in?\n3. Which gas is given off?\n4. What does the Calvin cycle build?\n5. Which pigment takes in the light?' },
    { name: 'cards.csv', label: 'Cards for a flashcard app', content: 'front,back\nChloroplast,Where photosynthesis happens\nChlorophyll,"The green pigment, which takes in light"\nStroma,Where the Calvin cycle runs' },
    { name: 'plot.py', label: 'A small program that draws the curve', content: 'light = [0, 20, 40, 60, 80, 100]\nrate = [0, 9, 15, 18, 19, 19]\n\nfor x, y in zip(light, rate):\n    print(f"{x:>4} {\'#\' * y}")' }
  ]
};
const oneLongFile: ResourceBundleArtifact = {
  title: 'Opening hours',
  files: [{ name: 'opening-hours-of-every-museum-in-the-city-with-the-days-they-are-closed.json', content: JSON.stringify(Array.from({ length: 14 }, (_, i) => ({ museum: `Museum ${i + 1}`, closed: ['Monday'] })), null, 2), cut: true }]
};

// ── Live boards ─────────────────────────────────────────────────────────────

const lisbonBoard: LiveBoardArtifact = {
  key: 'trip-lisbon',
  name: 'Lisbon in the spring',
  reason: `Your trip from ${relLabel(12)}: the weather, the flight and what is going on there.`,
  tiles: [
    { tool: 'get_weather', args: { location: 'Lisbon, Portugal' }, label: 'Lisbon weather', density: 'detailed', seen: { tempC: 18, sky: 'Clear' } },
    { tool: 'get_flight_status', args: { flightNumber: 'XX 202' }, label: 'Flight there', density: 'compact', seen: { status: 'scheduled', delayMin: 25 } },
    { tool: 'convert_currency', args: { from: 'USD', to: 'EUR', amount: 100 }, label: 'One dollar', density: 'compact', seen: { rate: 0.8612, currency: 'EUR' } },
    { tool: 'get_news', args: { query: 'Lisbon' }, label: 'Lisbon news', density: 'compact', seen: { story: 'The tile museum opens its new wing (sample)' } },
    { tool: 'show_map', args: { places: ['Belém Tower, Lisbon', 'Alfama, Lisbon'] }, label: 'Trip map', density: 'detailed' },
    { tool: 'calendar_agenda', args: {}, label: 'Your calendar', density: 'compact' }
  ],
  seenAt: agoIso(3)
};
const marketBoard: LiveBoardArtifact = {
  key: 'markets',
  name: 'Before the market opens',
  tiles: [
    { tool: 'get_stock', args: { symbol: 'NVDA' }, label: 'A maker of chips with a rather long name', density: 'compact', seen: { price: 142.1, currency: 'USD', changePct: 2.3 } },
    { tool: 'get_stock', args: { symbol: 'AAPL' }, label: 'A maker of phones', density: 'compact', seen: { price: 211.64, currency: 'USD', changePct: -0.8 } }
  ],
  dropped: ['Copper'],
  seenAt: agoIso(20)
};
const boardChange: LiveBoardArtifact = {
  key: 'trip-lisbon', name: 'Lisbon in the spring', tiles: [],
  update: { id: 'demo', board: 'Lisbon in the spring', changes: [{ do: 'change', tile: 'the weather', to: 'Porto' }, { do: 'remove', tile: 'gold' }] }
};

// ── Several cards in one ────────────────────────────────────────────────────

const morningCards: WidgetStackArtifact = {
  label: 'This morning',
  labels: ['Lyon', 'One dollar', 'A maker of chips'],
  readAt: agoIso(4),
  items: [
    { type: 'weather', data: lyon(), origin: { tool: 'get_weather', args: { location: 'Lyon' } } },
    { type: 'currency_converter', data: { from: 'USD', to: 'EUR', rate: 0.8612, amount: 100, converted: 86.12, date: relDate(0, '00:00').slice(0, 10) }, origin: { tool: 'convert_currency', args: { from: 'USD', to: 'EUR' } } },
    { type: 'stock_quote', data: { symbol: 'CHIP', name: 'Sample Chips Inc', price: 142.1, change: 3.19, changePercent: 2.3, currency: 'USD', points: [138.9, 139.4, 138.7, 140.2, 141.6, 142.1].map((y, i) => ({ x: `${9 + i}:30`, y })) }, origin: { tool: 'get_stock', args: { symbol: 'CHIP' } } }
  ]
};
const twoLoose: WidgetStackArtifact = {
  items: [
    { type: 'chart', data: { title: 'Steps walked this week', variant: 'bar', series: [{ name: 'Steps', points: [{ x: 'Mon', y: 6200 }, { x: 'Tue', y: 8100 }, { x: 'Wed', y: 4300 }] }] } },
    { type: 'metric_board', data: { title: 'Sleep, on average, over a rather long stretch of weeks', tiles: [{ label: 'Hours', value: '7.1' }] } }
  ]
};

// ── Small tools and old apps ────────────────────────────────────────────────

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
const noCode: ReactComponentArtifact = { title: 'A counter for rows of knitting', code: '' };
const oldApp: LegacyCodeStudioArtifact = {
  title: 'Habit tracker',
  description: 'Counts the days in a row.',
  template: 'react-ts',
  files: [
    { path: '/App.tsx', content: "import { useState } from 'react';\n\nexport default function App() {\n  const [days, setDays] = useState(3);\n  return <button onClick={() => setDays(days + 1)}>{days} days in a row</button>;\n}\n" },
    { path: '/index.css', content: 'button {\n  font: 600 18px system-ui;\n  padding: 12px 18px;\n  border-radius: 12px;\n}\n' }
  ]
};

export const WORK_DEMOS: GalleryDemo[] = [
  { title: 'Dashboard (what matters now out of every part · lists to tick · a globe to turn · your own order)', type: 'dashboard', category: 'Data & charts', node: <DashboardCard data={tokyo} /> },
  { title: 'Dashboard: a small shop', type: 'dashboard', category: 'Data & charts', label: 'A small shop', line: 'What a small shop has to look at today, in one place.', prompt: 'Make a dashboard for my bakery: sales this week, what to order and today\'s list', needs: ['work'], node: <DashboardCard data={bakery} /> },
  { title: 'Dashboard: parts with nothing in them', type: 'dashboard', category: 'Data & charts', state: true, node: <DashboardCard data={patchy} /> },
  { title: 'Made for one answer (things side by side with bars · steps · a conclusion first)', type: 'generative_ui', category: 'Data & charts', node: <GenerativeUICard data={bikes} /> },
  { title: 'Made for one answer: a summary of a season', type: 'generative_ui', category: 'Data & charts', label: 'A summary', line: 'A season summed up, with the figures side by side.', prompt: 'Sum up my summer: 12 swims, 4 trips, 9 books', needs: ['create'], node: <GenerativeUICard data={summer} /> },
  { title: 'Made for one answer: long words and a missing part', type: 'generative_ui', category: 'Data & charts', state: true, node: <GenerativeUICard data={oneOfEach} /> },
  { title: 'Research (the answer first · parts that open · which source stands under which part)', type: 'research_report', category: 'News & knowledge', node: <ResearchReport data={leaves} /> },
  { title: 'Research saved before its text was part of the card', type: 'research_report', category: 'News & knowledge', state: true, node: <ResearchReport data={olderReport} /> },
  { title: 'What changed (the biggest first · before and after · how far things moved)', type: 'whats_changed', category: 'News & knowledge', node: <WhatsChangedCard data={morning} /> },
  { title: 'What changed: a single change with no source', type: 'whats_changed', category: 'News & knowledge', state: true, node: <WhatsChangedCard data={oneChange} /> },
  { title: 'Agents on one question (who did what · all on one clock)', type: 'swarm_trace', category: 'Agents & code', node: <SwarmTraceCard data={sharedWork} /> },
  { title: 'Agents still at work', type: 'swarm_trace', category: 'Agents & code', state: true, node: <SwarmTraceCard data={workingNow} /> },
  { title: 'Lookups behind an answer (what was checked · what came back)', type: 'agent_activity', category: 'Agents & code', node: <AgentActivityCard data={lookups} /> },
  { title: 'Lookups still running', type: 'agent_activity', category: 'Agents & code', state: true, node: <AgentActivityCard data={lookupsNow} /> },
  { title: 'Code review (what to fix first · by file · suggested changes)', type: 'code_review', category: 'Agents & code', node: <CodeReviewCard data={codeReviewDemo} /> },
  { title: 'Code review with nothing to change', type: 'code_review', category: 'Agents & code', state: true, node: <CodeReviewCard data={cleanReview} /> },
  { title: 'Files made for you (look inside before you keep them · one zip file)', type: 'resource_bundle', category: 'News & knowledge', node: <ResourceBundle data={studyPack} /> },
  { title: 'Files made for you: one long file, cut short', type: 'resource_bundle', category: 'News & knowledge', state: true, node: <ResourceBundle data={oneLongFile} /> },
  { title: 'Live board (what each part read · saved for you · open or undo)', type: 'live_board', category: 'Data & charts', node: <LiveBoardCard data={lisbonBoard} preview /> },
  { title: 'Board change (what changed · what was left alone · undo)', type: 'live_board', category: 'Data & charts', label: 'Board change', line: 'A change you asked for on a board you have, with Undo.', prompt: 'Swap Apple for NVIDIA on my markets board', needs: ['create'], node: <LiveBoardCard data={boardChange} preview /> },
  { title: 'Live board: a part with no data was left out', type: 'live_board', category: 'Data & charts', state: true, node: <LiveBoardCard data={marketBoard} preview /> },
  { title: 'Several cards in one (a line for each, all at once · open any of them)', type: 'widget_stack', category: 'Agents & code', node: <WidgetStack data={morningCards} renderEmbedded={renderArtifactNode} /> },
  { title: 'Several cards in one: cards with no single thing to say', type: 'widget_stack', category: 'Agents & code', state: true, node: <WidgetStack data={twoLoose} renderEmbedded={renderArtifactNode} /> },
  { title: 'A small tool made for you (starts here in a closed frame · its code to keep · ask for a change)', type: 'react_component', category: 'Agents & code', node: <LiveComponentCard data={reactComponentDemo} /> },
  { title: 'A small tool that came without its code', type: 'react_component', category: 'Agents & code', state: true, node: <LiveComponentCard data={noCode} /> },
  { title: 'An app from before (its code, file by file · all of it as one zip)', type: 'code_studio', category: 'Agents & code', node: <LegacyCodeStudioCard data={oldApp} /> }
];
