import React from 'react';
import type { ChartArtifact, DataTableArtifact, MetricBoardArtifact } from '../../../apiTypes';
import type { GalleryDemo } from '../ComponentGallery';
import { ChartCard } from '../artifacts/ChartCard';
import { DataTableCard } from '../artifacts/DataTableCard';
import { MetricBoard } from '../artifacts/MetricBoard';

// Samples of the cards for numbers. The planets are the figures NASA publishes; everything about a shop, a site or a
// dinner is made up for this page, and its card says so.

const SAMPLE = { name: 'Made-up figures for this gallery' };

export const planets: DataTableArtifact = {
  title: 'The planets, side by side',
  columns: [
    { label: 'Planet', kind: 'text' },
    { label: 'Kind', kind: 'text' },
    { label: 'Diameter (km)', kind: 'number' },
    { label: 'Day (hours)', kind: 'number' },
    { label: 'Gravity (m/s²)', kind: 'number' },
    { label: 'Mean temperature (°C)', kind: 'number' }
  ],
  rows: [
    ['Mercury', 'Rocky', 4879, 4222.6, 3.7, 167],
    ['Venus', 'Rocky', 12104, 2802, 8.9, 464],
    ['Earth', 'Rocky', 12756, 24, 9.8, 15],
    ['Mars', 'Rocky', 6792, 24.7, 3.7, -65],
    ['Jupiter', 'Gas giant', 142984, 9.9, 23.1, -110],
    ['Saturn', 'Gas giant', 120536, 10.7, 9, -140],
    ['Uranus', 'Ice giant', 51118, 17.2, 8.7, -195],
    ['Neptune', 'Ice giant', 49528, 16.1, 11, -200]
  ],
  source: { name: 'NASA planetary fact sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/' }
};

const dinners: DataTableArtifact = {
  title: 'Five quick dinners',
  subtitle: 'For 2 people, all under 35 minutes',
  columns: [
    { label: 'Dinner', kind: 'text' },
    { label: 'Minutes', kind: 'number' },
    { label: 'Protein (g)', kind: 'number' },
    { label: 'Cost', kind: 'currency', currency: 'EUR' }
  ],
  rows: [
    [{ value: 'Tomato and garlic pasta', sub: 'Monday' }, 25, 16, 3.8],
    [{ value: 'Chickpea and spinach curry', sub: 'Tuesday' }, 30, 18, 4.1],
    [{ value: 'Salmon rice bowls', sub: 'Wednesday' }, 25, 34, 9.6],
    [{ value: 'Egg fried rice', sub: 'Thursday, with the rice left from Wednesday' }, 15, 17, 2.9],
    [{ value: 'Chicken tacos', sub: 'Friday' }, 30, 32, 7.2]
  ],
  caption: 'Protein is for one person, cost is for both',
  source: SAMPLE
};

const THINGS = ['Paper lantern', 'Folding stool', 'Enamel mug', 'Wool blanket', 'Brass hook', 'Garden twine', 'Oak tray', 'Linen apron', 'Glass jar with a clip lid and a spare rubber ring', 'Donaudampfschifffahrtskapitänsmütze', 'مصباح ورقي', '紙のランタン'];
const SHELVES = ['Home', 'Garden', 'Kitchen', 'Hallway'];
/** The same scattered numbers every time, between 0 and 1. */
const wave = (i: number, by: number) => {
  const x = Math.sin(i * 12.9898 + by * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
/** Two thousand four hundred rows, gaps, long names and other scripts. */
const stockList: DataTableArtifact = {
  title: 'Everything on the shelves of a sample shop',
  columns: [
    { label: 'Item', kind: 'text' },
    { label: 'Shelf', kind: 'text' },
    { label: 'Price', kind: 'currency', currency: 'EUR' },
    { label: 'Sold', kind: 'number' },
    { label: 'Change in a week', kind: 'deltaPercent' },
    { label: 'Last six weeks', kind: 'spark' }
  ],
  rows: Array.from({ length: 2400 }, (_, i) => {
    const sold = Math.round(4 + wave(i, 1.7) * 260);
    return [
      `${THINGS[i % THINGS.length]} ${i + 1}`,
      SHELVES[Math.floor(wave(i, 2.3) * 3.99)],
      Number((3 + wave(i, 0.9) * 58).toFixed(2)),
      i % 17 === 5 ? null : sold,
      i % 17 === 5 ? null : Number(((wave(i, 3.1) - 0.45) * 24).toFixed(2)),
      i % 17 === 5 ? null : { spark: Array.from({ length: 6 }, (_, k) => Math.round(sold * (0.7 + wave(i + k, 1.3) * 0.5))) }
    ];
  }),
  sort: { column: 4, dir: 'desc' },
  source: SAMPLE
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const along = (labels: readonly string[], ys: readonly (number | null)[]) => labels.flatMap((x, i) => (ys[i] === null ? [] : [{ x, y: ys[i] as number }]));

const regions: ChartArtifact = {
  title: 'Sales by region',
  variant: 'line',
  unit: 'K€',
  series: [
    { name: 'Americas', points: along(MONTHS, [31, 33, 36, 35, 40, 44, 49, 53, 58, 61, 66, 72]) },
    { name: 'Europe', points: along(MONTHS, [42, 41, 43, 45, 44, 46, 47, 46, 49, 50, 52, 54]) },
    { name: 'Asia Pacific', points: along(MONTHS, [18, 19, 18, 21, 23, 24, 26, 25, 27, 29, 30, 33]) }
  ],
  source: SAMPLE
};
const steps: ChartArtifact = {
  title: 'Steps this week',
  variant: 'bar',
  series: [{ name: 'Steps', points: along(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], [6240, 8120, 7430, 9010, 5890, 12460, 10350]) }],
  source: SAMPLE
};
const spending: ChartArtifact = {
  title: 'Where the money went in May',
  variant: 'donut',
  unit: '€',
  series: [{ name: 'Spent', points: along(['Rent', 'Food', 'Getting around', 'Going out', 'Phone and internet', 'Clothes', 'Presents', 'Haircut', 'Books'], [980, 412, 164, 138, 62, 55, 40, 28, 19]) }],
  source: SAMPLE
};
const channels: ChartArtifact = {
  title: 'Orders by where they came from',
  variant: 'stacked-bar',
  unit: 'orders',
  series: [
    { name: 'Website', points: along(['Q1', 'Q2', 'Q3', 'Q4'], [820, 910, 1080, 1340]) },
    { name: 'Shop', points: along(['Q1', 'Q2', 'Q3', 'Q4'], [640, 610, 590, 720]) },
    { name: 'Phone', points: along(['Q1', 'Q2', 'Q3', 'Q4'], [210, 180, 150, 140]) }
  ],
  source: SAMPLE
};
const flats: ChartArtifact = {
  title: 'Rent and size of 24 flats',
  variant: 'scatter',
  unit: '€',
  xLabel: 'Size in m²',
  yLabel: 'Rent a month',
  series: [{ name: 'Flats', points: Array.from({ length: 24 }, (_, i) => ({ x: 28 + i * 3 + Math.round(wave(i, 0.4) * 3), y: Math.round((420 + i * 41 + wave(i, 1.9) * 330) / 5) * 5 })) }],
  source: SAMPLE
};
const languages: ChartArtifact = {
  title: 'Minutes of practice by language',
  variant: 'bar',
  unit: 'min',
  series: [
    { name: 'This month', points: along(['Portuguese', 'Japanese', 'Welsh', 'Arabic', 'Finnish', 'Greek'], [410, 355, 120, 95, 240, 60]) },
    { name: 'Last month', points: along(['Portuguese', 'Japanese', 'Welsh', 'Arabic', 'Finnish', 'Greek'], [360, 390, 80, 130, 150, 75]) }
  ],
  source: SAMPLE
};
/** Below zero, three months nobody wrote down, a long name and another script. */
const gappy: ChartArtifact = {
  title: 'Balance of a small club, month by month',
  variant: 'area',
  unit: '€',
  labels: MONTHS,
  series: [{ name: 'Balance', points: along(MONTHS, [240, 180, -60, -140, null, null, 90, 310, 280, null, 420, 390]) }]
};
const crowded: ChartArtifact = {
  title: 'Visitors by exhibition',
  variant: 'bar',
  series: [
    {
      name: 'Visitors',
      points: Array.from({ length: 40 }, (_, i) => ({ x: `${['Donaudampfschifffahrtsgesellschaft', 'معرض الخط العربي', 'Paper boats and other small craft from the harbour towns', '紙の灯り', 'Glass'][i % 5]} ${i + 1}`, y: i === 7 ? 0 : Math.round(90 + wave(i, 4.2) ** 3 * 5200) }))
    }
  ],
  source: SAMPLE
};

const siteNumbers: MetricBoardArtifact = {
  title: 'The site, last 30 days',
  comparedWith: 'the 30 days before',
  tiles: [
    { label: 'Visitors', value: 84230, delta: 5120, deltaPercent: 6.5, spark: [2610, 2680, 2720, 2660, 2790, 2850, 2810, 2900, 2940, 2880, 2990, 3050], goodWhen: 'up' },
    { label: 'Left after one page', value: 38, unit: '%', deltaPercent: -5.2, goodWhen: 'down', spark: [42, 41, 42, 40, 41, 40, 39, 40, 39, 38, 39, 38] },
    { label: 'Average order', value: '€72', delta: 3, deltaPercent: 4.3, goodWhen: 'up', spark: [68, 69, 68, 70, 69, 70, 71, 70, 72, 71, 73, 72] },
    { label: 'Pages that failed to load', value: 1240, delta: 413, deltaPercent: 50, goodWhen: 'down', spark: [22, 24, 21, 26, 25, 31, 34, 33, 40, 44, 47, 52] }
  ],
  source: SAMPLE
};
const readingGoals: MetricBoardArtifact = {
  title: 'Goals for the year',
  tiles: [
    { label: 'Books read', value: 18, progress: { value: 18, max: 24 } },
    { label: 'Days with a walk', value: 211, progress: { value: 211, max: 300 } },
    { label: 'Saved for the trip', value: '€640', progress: { value: 640, max: 1600 } },
    { label: 'Piano lessons', value: 31, progress: { value: 31, max: 40 } }
  ],
  source: SAMPLE
};
/** Nobody said what is good, what it is compared with or where it is from; one number is missing. */
const bareNumbers: MetricBoardArtifact = {
  title: 'Numbers without much to go with them',
  tiles: [
    { label: 'Durchschnittliche Bearbeitungszeit je Kundenanfrage', value: '3 h 20 min', deltaPercent: -12 },
    { label: 'Licence', value: 'Creative Commons Attribution 4.0 International' },
    { label: 'زوار الموقع', value: 9120000, deltaPercent: 0 },
    { label: 'Returns', value: '—' },
    { label: 'Largest order', value: 1, unit: 'pallet' }
  ]
};

export const DATA_DEMOS: GalleryDemo[] = [
  { title: 'Board of numbers (what needs a look first · a trail for each · changes on one scale)', type: 'metric_board', category: 'Data & charts', node: <MetricBoard data={siteNumbers} /> },
  { title: 'Board of numbers: goals and how far along', type: 'metric_board', category: 'Data & charts', label: 'Goals', line: 'How far along you are, and what is left.', prompt: 'Show my reading goals as key numbers: 14 of 24 books, 41 of 60 pages a day', needs: ['study', 'work'], node: <MetricBoard data={readingGoals} /> },
  { title: 'Board of numbers with little said about them', type: 'metric_board', category: 'Data & charts', state: true, node: <MetricBoard data={bareNumbers} /> },
  { title: 'Chart: lines by name (reads itself in a sentence · follow a day along the lines · change since the start · table, picture and CSV)', type: 'chart', category: 'Data & charts', node: <ChartCard data={regions} /> },
  { title: 'Chart: bars, one for each day', type: 'chart', category: 'Data & charts', label: 'Bars by day', line: 'One bar for each day, with the highest named.', prompt: 'Chart my steps this week: 6200, 8100, 4300, 9700, 7600, 11200, 5400', needs: ['work'], node: <ChartCard data={steps} /> },
  { title: 'Chart: one whole and its parts', type: 'chart', category: 'Data & charts', label: 'Parts of a whole', line: 'How a whole splits up, biggest part first.', prompt: 'Show how my spending splits up: rent 900, food 420, travel 180, fun 150', needs: ['work', 'money'], node: <ChartCard data={spending} /> },
  { title: 'Chart: stacked bars, and their shares', type: 'chart', category: 'Data & charts', state: true, node: <ChartCard data={channels} /> },
  { title: 'Chart: points with a number each way', type: 'chart', category: 'Data & charts', label: 'Dots', line: 'Two numbers for each thing, to see what goes with what.', prompt: 'Plot size against rent for these flats: 32 m² 780, 45 m² 990, 58 m² 1150, 71 m² 1320', needs: ['work'], node: <ChartCard data={flats} /> },
  { title: 'Chart: names side by side', type: 'chart', category: 'Data & charts', state: true, node: <ChartCard data={languages} /> },
  { title: 'Chart with missing months, below zero, no source', type: 'chart', category: 'Data & charts', state: true, node: <ChartCard data={gappy} /> },
  { title: 'Chart with 40 long names', type: 'chart', category: 'Data & charts', state: true, node: <ChartCard data={crowded} /> },
  { title: 'Data table (typed columns · sort, search, narrow · bars in the column being read · copy and CSV)', type: 'data_table', category: 'Data & charts', node: <DataTableCard data={planets} /> },
  { title: 'Data table: a week of dinners', type: 'data_table', category: 'Travel & life', label: 'Dinners for the week', line: 'A plan for the week in a table you can sort.', prompt: 'Plan five quick dinners for two and show them in a table', needs: ['cook'], node: <DataTableCard data={dinners} /> },
  { title: 'Data table with 2,400 rows, gaps and long names', type: 'data_table', category: 'Data & charts', state: true, node: <DataTableCard data={stockList} /> }
];
