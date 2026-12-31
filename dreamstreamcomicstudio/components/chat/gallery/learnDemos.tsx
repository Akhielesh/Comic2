// Made-up sample data for the cards one learns with and does things with: the quiz, the flashcards, the exercises, the
// study plan, the saved jobs, goals, launches, matches, games, questions and next steps.
import React from 'react';
import type { ClarifyArtifact, CodeExerciseArtifact, FlashcardsArtifact, GoalTrackerArtifact, LaunchScheduleArtifact, LearningPathArtifact, LiveMonitorArtifact, NextRoutesArtifact, QuizArtifact, RecipeCardArtifact, RecipeRunArtifact, SportsBoardArtifact, SportsMatch, SportsSeasonStep, SqlExerciseArtifact, StockQuoteArtifact } from '../../../apiTypes';
import { CodePlayground } from '../artifacts/CodePlayground';
import { Flashcards } from '../artifacts/Flashcards';
import { GoalTracker } from '../artifacts/GoalTracker';
import { ClarifyCard } from '../artifacts/ClarifyCard';
import { GameCard } from '../artifacts/GameCard';
import { LaunchScheduleCard } from '../artifacts/LaunchScheduleCard';
import { LearningPathCard } from '../artifacts/LearningPathCard';
import { NextRoutesCard } from '../artifacts/NextRoutesCard';
import { LiveMonitorCard } from '../artifacts/LiveMonitorCard';
import type { MonitorEntry } from '../artifacts/monitorLogic';
import type { Need } from './widgetCopy';
import { Quiz } from '../artifacts/Quiz';
import { renderArtifactNode, type ArtifactTurn } from '../artifacts/ChatArtifacts';
import { RecipeCard } from '../artifacts/RecipeCard';
import { RecipeRunCard } from '../artifacts/RecipeRunCard';
import { SportsBoardCard } from '../artifacts/SportsBoardCard';
import { SqlPlayground } from '../artifacts/SqlPlayground';

const quizDemo: QuizArtifact = {
  title: 'Photosynthesis',
  topic: 'Biology',
  description: 'Six questions on how plants make sugar out of light.',
  questions: [
    {
      id: 'q1', type: 'single', prompt: 'Where in a plant cell does photosynthesis happen?', topic: 'the cell',
      choices: [{ id: 'a', text: 'Mitochondria' }, { id: 'b', text: 'Chloroplasts' }, { id: 'c', text: 'The nucleus' }, { id: 'd', text: 'Ribosomes' }],
      correct: ['b'], explanation: 'Chloroplasts hold chlorophyll, the green pigment that catches the light.', hint: 'It is the green part.', source: { title: 'Biology 2e, chapter 8.1', url: 'https://openstax.org/books/biology-2e/pages/8-1-overview-of-photosynthesis' }
    },
    {
      id: 'q2', type: 'multi', prompt: 'What goes into photosynthesis?', topic: 'what goes in and out',
      choices: [{ id: 'a', text: 'Carbon dioxide' }, { id: 'b', text: 'Water' }, { id: 'c', text: 'Oxygen' }, { id: 'd', text: 'Sunlight' }],
      correct: ['a', 'b', 'd'], explanation: 'Oxygen comes out at the end. It is what is left of the water once it has been split.', source: { title: 'Biology 2e, chapter 8.1', url: 'https://openstax.org/books/biology-2e/pages/8-1-overview-of-photosynthesis' }
    },
    {
      id: 'q3', type: 'order', prompt: 'What happens first, and what follows?', topic: 'the light reactions',
      choices: [{ id: 'a', text: 'Chlorophyll catches light' }, { id: 'b', text: 'Water is split and oxygen leaves' }, { id: 'c', text: 'The energy is stored in ATP and NADPH' }, { id: 'd', text: 'Carbon dioxide is built into sugar' }],
      correct: ['a', 'b', 'c', 'd'], explanation: 'The first three need light. The last one, the Calvin cycle, uses what they stored.'
    },
    {
      id: 'q4', type: 'match', prompt: 'Where does each part happen?', topic: 'the light reactions',
      choices: [{ id: 'a', text: 'Light reactions' }, { id: 'b', text: 'Calvin cycle' }, { id: 'c', text: 'Gas exchange' }],
      matches: [{ id: '1', text: 'Thylakoid membrane' }, { id: '2', text: 'Stroma' }, { id: '3', text: 'Stomata' }],
      correct: ['a:1', 'b:2', 'c:3'], explanation: 'The names look alike: stroma is the fluid inside the chloroplast, stomata are the openings in the leaf.'
    },
    { id: 'q5', type: 'number', prompt: 'How many molecules of carbon dioxide go into one molecule of glucose?', topic: 'what goes in and out', correct: ['6'], explanation: 'Glucose is `C6H12O6`: six carbons, one from each carbon dioxide.' },
    { id: 'q6', type: 'short', prompt: 'Which gas do plants give off?', topic: 'what goes in and out', correct: ['oxygen', 'o2'], explanation: 'It comes from the water, not from the carbon dioxide.' }
  ]
};
const quizLongDemo: QuizArtifact = {
  title: 'Verkehrsschilder und Vorfahrt',
  questions: [
    {
      id: 'q1', type: 'single', prompt: 'Sie nähern sich einer Kreuzung ohne Schilder und ohne Ampel. Wer darf zuerst fahren?',
      choices: [{ id: 'a', text: 'Wer von rechts kommt, auch wenn die andere Straße breiter ist' }, { id: 'b', text: 'Wer geradeaus fährt' }, { id: 'c', text: 'Wer zuerst an der Kreuzung ist, solange niemand Geschwindigkeitsbegrenzungsschilder übersehen hat' }],
      correct: ['a'], explanation: 'Rechts vor links gilt überall, wo nichts anderes geregelt ist.'
    },
    { id: 'q2', type: 'true_false', prompt: 'Eine durchgezogene Linie darf beim Abbiegen überfahren werden.', choices: [{ id: 't', text: 'Stimmt' }, { id: 'f', text: 'Stimmt nicht' }], correct: ['f'] }
  ]
};

const flashcardsDemo: FlashcardsArtifact = {
  title: 'Spanish verbs you need first',
  topic: 'Spanish',
  frontLang: 'es',
  backLang: 'en',
  cards: [
    { front: 'ser', back: 'to be (what something is)', note: 'Soy de Lima: I am from Lima.' },
    { front: 'estar', back: 'to be (how or where it is)', note: 'Estoy en casa: I am at home.' },
    { front: 'tener', back: 'to have', note: 'Tengo hambre: I am hungry. Word for word, I have hunger.' },
    { front: 'hacer', back: 'to do, to make' },
    { front: 'ir', back: 'to go', note: 'Voy a comer: I am going to eat.' },
    { front: 'querer', back: 'to want', also: ['to love'] },
    { front: 'poder', back: 'can, to be able to' },
    { front: 'decir', back: 'to say, to tell' }
  ]
};
const flashcardsLongDemo: FlashcardsArtifact = {
  title: 'Bilanzierung',
  cards: [
    { front: 'Was ist der Unterschied zwischen Rückstellungen und Verbindlichkeiten?', back: 'Bei Verbindlichkeiten stehen Höhe und Fälligkeit fest. Bei Rückstellungen ist mindestens eines davon ungewiss, der Grund aber wahrscheinlich.' },
    { front: 'Abschreibungsmethoden', back: 'linear, degressiv, leistungsabhängig' }
  ]
};

const learningPathDemo: LearningPathArtifact = {
  id: 'spanish-2-weeks',
  title: 'Spanish for a first trip',
  topic: 'Spanish',
  level: 'beginner',
  outcomes: ['Introduce yourself and keep talking for two minutes', 'Order a meal and ask what things cost', 'Ask the way and understand the answer'],
  modules: [
    {
      id: 'm1', title: 'Sounds and first phrases', summary: 'How it is said, greetings, numbers up to twenty.',
      steps: [
        { id: 'm1-s1', kind: 'read', title: 'Five vowels that never change', why: 'Everything you say later leans on these five sounds.', estMinutes: 10, content: 'Spanish has five vowels, and each one always sounds the same:\n\n- **a** as in *father*: casa\n- **e** as in *bed*: mesa\n- **i** as in *machine*: vino\n- **o** as in *more*: solo\n- **u** as in *rule*: luna\n\nRead the five words aloud twice. Do not let the last vowel fade, which is the habit English speakers bring along.' },
        { id: 'm1-s2', kind: 'practice', title: 'Ten phrases said out loud', why: 'Saying them early makes the first real conversation less of a jump.', prompt: 'Drill me on ten Spanish phrases for a first trip, one at a time, with how each is said.', estMinutes: 20 },
        { id: 'm1-s3', kind: 'quiz', title: 'Greetings and numbers', prompt: 'Quiz me on Spanish greetings and the numbers 1 to 20.', estMinutes: 10 }
      ]
    },
    {
      id: 'm2', title: 'Ordering and paying', summary: 'Food words, asking politely, prices.',
      steps: [
        { id: 'm2-s1', kind: 'read', title: 'Asking politely with quisiera', estMinutes: 10, content: '**Quisiera** means *I would like* and works everywhere: *Quisiera un café, por favor.*\n\nTo ask for several things, join them with *y*. To ask the price, say *¿Cuánto cuesta?*' },
        { id: 'm2-s2', kind: 'flashcards', title: 'Thirty food words', prompt: 'Make me flashcards for the 30 most useful Spanish food words.', estMinutes: 25 },
        { id: 'm2-s3', kind: 'checkpoint', title: 'Order a whole meal', why: 'It puts the words, the numbers and the polite form into one conversation.', prompt: 'Play a waiter in Madrid. I order a full meal in Spanish and you correct me afterwards.', estMinutes: 15 }
      ]
    },
    {
      id: 'm3', title: 'Finding the way', summary: 'Left, right and what the answer sounds like.',
      steps: [
        { id: 'm3-s1', kind: 'resource', title: 'Directions, with recordings', url: 'https://www.bbc.co.uk/languages/spanish/', estMinutes: 20 },
        { id: 'm3-s2', kind: 'project', title: 'Describe the way from your hotel', prompt: 'I will describe the way from my hotel to the station in Spanish. Tell me where a taxi driver would get lost.', estMinutes: 20 }
      ]
    }
  ]
};
const learningPathBareDemo: LearningPathArtifact = {
  id: 'grundlagen-statistik',
  title: 'Grundlagen der Wahrscheinlichkeitsrechnung',
  modules: [{ id: 'm1', title: 'Einstieg', steps: [{ id: 's1', kind: 'read', title: 'Unabhängigkeitsannahmen und Gegenbeispiele', content: 'Zwei Ereignisse sind **unabhängig**, wenn das eine nichts über das andere verrät.' }, { id: 's2', kind: 'practice', title: 'Drei Aufgaben', prompt: 'Gib mir drei Aufgaben zur Unabhängigkeit.' }] }]
};

const codeExerciseDemo: CodeExerciseArtifact = {
  title: 'Filter, then map',
  instructions: 'Two steps on one list: keep some of it, then change what is left.',
  language: 'javascript',
  task: 'Make `names`: the names of everyone who is 18 or older, in capitals.',
  starterCode: "const people = [\n  { name: 'Mina', age: 34 },\n  { name: 'Jonas', age: 15 },\n  { name: 'Adwoa', age: 18 }\n];\n\n// Keep the adults, then take their names.\nconst names = people.filter((p) => p.age > 18);\n\nconsole.log(names);",
  tests: [
    { say: 'Two people are left', expr: 'names.length', equals: 2 },
    { say: 'Someone who is exactly 18 counts', expr: "JSON.stringify(names).toLowerCase().includes('adwoa')" },
    { say: 'The names are in capitals', expr: 'names', equals: ['MINA', 'ADWOA'] }
  ],
  hints: ['Look at the sign in the filter: is someone who is 18 kept?', '`map` makes a new list out of the old one, one item at a time.', "A word in capitals is `word.toUpperCase()`."],
  solution: "const people = [\n  { name: 'Mina', age: 34 },\n  { name: 'Jonas', age: 15 },\n  { name: 'Adwoa', age: 18 }\n];\n\n// Keep the adults, then take their names.\nconst names = people\n  .filter((p) => p.age >= 18)\n  .map((p) => p.name.toUpperCase());\n\nconsole.log(names);"
};
/** Python, with its own checks: the words are counted, but the ones with a capital are counted apart. */
const pythonExerciseDemo: CodeExerciseArtifact = {
  title: 'Count the words',
  instructions: 'A dictionary keeps one number for each word.',
  language: 'python',
  task: 'Make `counts`: how often each word is in the text, capital or not.',
  starterCode: "text = 'The cat saw the other cat'\n\ncounts = {}\nfor word in text.split():\n    counts[word] = counts.get(word, 0) + 1\n\nprint(counts)",
  tests: [
    { say: 'There are two cats', expr: "counts['cat']", equals: 2 },
    { say: '“The” and “the” count as one word', expr: "counts['the']", equals: 2 },
    { say: 'Four different words', expr: 'len(counts)', equals: 4 }
  ],
  hints: ['Look at what is printed: which word is there twice?', 'A text in small letters is `text.lower()`.'],
  solution: "text = 'The cat saw the other cat'\n\ncounts = {}\nfor word in text.lower().split():\n    counts[word] = counts.get(word, 0) + 1\n\nprint(counts)"
};
const codeReadDemo: CodeExerciseArtifact = {
  title: 'Reading a match',
  language: 'rust',
  task: 'Which arm runs for 7?',
  starterCode: 'fn main() {\n    let n = 7;\n    match n {\n        1..=5 => println!("small"),\n        x if x % 2 == 0 => println!("even"),\n        _ => println!("something else"),\n    }\n}'
};
const sqlExerciseDemo: SqlExerciseArtifact = {
  title: 'Filter and sort',
  instructions: 'WHERE decides which rows stay, ORDER BY in what order they come.',
  schema: "CREATE TABLE employees (id INTEGER PRIMARY KEY, name TEXT, dept TEXT, salary INTEGER);\nINSERT INTO employees VALUES (1,'Ada','Engineering',120000),(2,'Bo','Sales',80000),(3,'Cy','Engineering',95000),(4,'Di','Sales',91000),(5,'Eli','Support',62000);",
  task: 'Show the `name` and `salary` of everyone in Engineering, the highest salary first.',
  starterSql: 'SELECT name, salary\nFROM employees\nWHERE ',
  solution: "SELECT name, salary\nFROM employees\nWHERE dept = 'Engineering'\nORDER BY salary DESC;",
  ordered: true,
  hints: ["Words in SQL stand in single quotes: `'Engineering'`.", 'ORDER BY sorts upwards unless you add one word.']
};

const recipeDemo: RecipeCardArtifact = {
  id: 'weekend-planner',
  slug: 'weekend-planner',
  title: 'Weekend planner',
  description: 'Two days somewhere, hour by hour, with the weather and what is open.',
  builtin: false,
  agents: [],
  tools: ['get_weather', 'find_places', 'web_search', 'show_map'],
  swarm: false,
  parameters: [
    { key: 'place', input_type: 'string', requirement: 'required', description: 'A town, a region or a park.' },
    { key: 'dates', input_type: 'string', requirement: 'optional', default: 'this weekend' },
    { key: 'pace', input_type: 'select', requirement: 'optional', default: 'calm', options: ['calm', 'steady', 'full'] },
    { key: 'with_children', input_type: 'boolean', requirement: 'optional', description: 'Children are coming', default: 'false' }
  ],
  instructions: 'Plan two days in {{ place }} for {{ dates }}, at a {{ pace }} pace. Check the weather for both days and put what is indoors where rain is likely. For each stop, say how long it takes and whether it is open.',
  activities: ['Move everything indoors in case it rains', 'Make it cheaper']
};

const recipeTeamDemo: RecipeCardArtifact = {
  id: 'market-pulse',
  title: 'Market pulse',
  description: 'What moved the market today, and why.',
  builtin: true,
  agents: ['finance', 'news'],
  tools: [],
  swarm: true,
  parameters: [],
  activities: []
};

const recipeRunDemo: RecipeRunArtifact = {
  recipeId: 'deep-research-brief',
  title: 'Research brief',
  description: 'A sourced brief on any topic.',
  mode: 'swarm',
  status: 'done',
  params: [
    { key: 'topic', value: 'solid-state batteries' },
    { key: 'audience', value: 'a busy executive' },
    { key: 'depth', value: 'standard' }
  ],
  steps: [
    { tool: 'web_search', times: 9 },
    { tool: 'read_page', times: 6, failed: 2 },
    { tool: 'get_news', times: 4 },
    { tool: 'render_table', times: 1 }
  ],
  sources: 11,
  seconds: 96,
  structured: { bottom_line: 'Pilot lines are running, cars in volume are not promised before the end of the decade.', open_questions: ['What does a cell cost at volume?', 'How many cycles does it last in the cold?'], confidence: 'medium' },
  activities: ['Turn this into one slide', 'What speaks against it?']
};

const recipeRunFailedDemo: RecipeRunArtifact = { recipeId: 'weekend-planner', title: 'Weekend planner', mode: 'agent', status: 'error', params: [{ key: 'place', value: 'the Lofoten islands' }], seconds: 14 };

/** A day some days from now, so the samples never grow old. */
const inDays = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const goalDemo: GoalTrackerArtifact = {
  id: 'demo-goal-ten-k',
  title: 'Run 10 km in one go',
  why: 'More energy, better sleep, and a finish line in the calendar.',
  startDate: inDays(-41),
  targetDate: inDays(57),
  cadence: 'Three runs a week',
  metric: { label: 'Longest run', start: 3, target: 10, unit: 'km' },
  milestones: [
    { id: 'm1', title: 'Run 4 km without stopping', due: inDays(-24), value: 4, doneOn: inDays(-27) },
    { id: 'm2', title: 'Three runs in one week, twice', due: inDays(-10), doneOn: inDays(-11) },
    { id: 'm3', title: 'Run 6 km at a pace you can talk at', due: inDays(5), value: 6, notes: 'If the knees complain, swap one run for the bicycle.' },
    { id: 'm4', title: 'Run 8 km on a Sunday', due: inDays(33), value: 8 },
    { id: 'm5', title: 'The 10 km race', due: inDays(57), value: 10 }
  ],
  readings: [
    { day: inDays(-38), value: 3 }, { day: inDays(-33), value: 3.4 }, { day: inDays(-27), value: 4.1 }, { day: inDays(-21), value: 4 }, { day: inDays(-14), value: 5 }, { day: inDays(-6), value: 5.6 }, { day: inDays(-2), value: 6.2 }
  ],
  nextActions: ['Put the three runs of this week in your calendar', 'Sign up for the race']
};

const goalStepsDemo: GoalTrackerArtifact = {
  id: 'demo-goal-move',
  title: 'Move out of the flat',
  startDate: inDays(-20),
  targetDate: inDays(25),
  milestones: [
    { id: 'a', title: 'Give notice', due: inDays(-15), doneOn: inDays(-16) },
    { id: 'b', title: 'Book the van', due: inDays(-4) },
    { id: 'c', title: 'Pack everything you do not use every day', due: inDays(9) },
    { id: 'd', title: 'Hand over the keys', due: inDays(25) }
  ]
};

/** The close of each of the last thirty sessions of a share that does not exist. */
const closes = [212, 213.5, 211.8, 214.2, 216, 215.1, 217.4, 219, 218.2, 220.6, 222.1, 221, 219.4, 220.8, 223.5, 225, 224.2, 226.7, 228.1, 227.3, 225.9, 227.6, 229.8, 231.2, 230.1, 229, 230.7, 232.4, 231.1, 228.9];
const watchedShare: StockQuoteArtifact = {
  symbol: 'ACME', name: 'Acme Tools', price: 228.9, change: -2.2, changePercent: -0.95, previousClose: 231.1, open: 231, high: 231.6, low: 228.2, currency: 'USD', marketState: 'open',
  series: closes.map((close, i) => ({ date: inDays(i - 30), close })),
  ranges: { '1D': [231, 231.4, 230.8, 230.2, 230.9, 230.1, 229.6, 229.9, 229.3, 229.1, 228.4, 228.9].map((close, i) => ({ date: new Date(Date.now() - (12 - i) * 30 * 60_000).toISOString(), close })) }
};
const monitorDemo: LiveMonitorArtifact = {
  label: 'Acme share price', tool: 'get_stock', args: { symbol: 'ACME' }, intervalSec: 300, asOf: new Date(Date.now() - 4 * 60_000).toISOString(),
  artifact: { type: 'stock_quote', data: watchedShare, origin: { tool: 'get_stock', args: { symbol: 'ACME' } } }
};
const monitorReadings: MonitorEntry = {
  log: [[26, 231.1], [22, 230.4], [5.5, 230.9], [3, 229.6], [1.4, 229.1]].map(([hours, v]) => ({ at: Date.now() - hours * 3_600_000, v })),
  mark: { at: 229, from: 'above' }
};
const monitorEmptyDemo: LiveMonitorArtifact = { label: 'Weather in Porto', tool: 'get_weather', args: { location: 'Porto' }, intervalSec: 1800 };

const minutesFrom = (n: number): string => new Date(Date.now() + n * 60_000).toISOString();
const sampleSource = (name: string, note?: string) => ({ name, url: 'https://example.com/', at: minutesFrom(-3), ...(note ? { note } : {}) });
const launchDemo: LaunchScheduleArtifact = {
  when: 'upcoming',
  launches: [
    { id: 'l1', name: 'Harbour Relay 7', rocket: 'Meridian 4', by: 'Northwind Launch', at: minutesFrom(3 * 1440 + 254), known: 'minute', windowEnd: minutesFrom(3 * 1440 + 344), state: 'go', pad: 'Pad 2', place: 'Sample Point', coords: { lat: -21.2, lng: 149.2 }, orbit: 'Low Earth orbit', kind: 'Communications', about: 'Twelve small satellites that pass messages between ships far from land.', watchUrl: 'https://example.com/watch', weatherChance: 70, weatherNote: 'Thick clouds', landing: { where: 'the barge Second Wind' } },
    { id: 'l2', name: 'Lighthouse 12', rocket: 'Tern', by: 'Sample Space Agency', at: minutesFrom(6 * 1440), known: 'day', state: 'open', place: 'North Cape', kind: 'Earth science', orbit: 'Sun-synchronous orbit' },
    { id: 'l3', name: 'Crew rotation 4', rocket: 'Meridian Heavy', by: 'Northwind Launch', at: minutesFrom(9 * 1440 + 90), known: 'hour', state: 'hold', reason: 'A valve is being replaced.', place: 'Sample Point', kind: 'Crew' },
    { id: 'l5', name: 'Harbour Relay 8', rocket: 'Meridian 4', by: 'Northwind Launch', at: minutesFrom(16 * 1440 + 300), known: 'minute', state: 'open', place: 'Sample Point', kind: 'Communications' },
    { id: 'l4', name: 'Moon Post', rocket: 'Tern XL', by: 'Sample Space Agency', at: minutesFrom(80 * 1440), known: 'month', state: 'open', place: 'North Cape', kind: 'Moon lander' },
    { id: 'l6', name: 'Far Window', rocket: 'Curlew 2', by: 'Little Rocket Works', at: minutesFrom(130 * 1440), until: minutesFrom(220 * 1440), known: 'later', span: 'some time in the spring or summer', state: 'open', place: 'North Cape' }
  ],
  source: sampleSource('Launch Library 2')
};
const launchFlownDemo: LaunchScheduleArtifact = {
  when: 'recent',
  launches: [
    { id: 'p1', name: 'Harbour Relay 6', rocket: 'Meridian 4', by: 'Northwind Launch', at: minutesFrom(-2 * 1440), known: 'minute', state: 'success', place: 'Sample Point', orbit: 'Low Earth orbit', watchUrl: 'https://example.com/watch', landing: { where: 'the barge Second Wind', ok: true } },
    { id: 'p2', name: 'Test flight 3', rocket: 'Curlew', by: 'Little Rocket Works', at: minutesFrom(-5 * 1440), known: 'minute', state: 'failure', reason: 'The second stage did not start.', place: 'North Cape' }
  ],
  source: sampleSource('Launch Library 2')
};

// A league that does not exist, with a season that adds up: the points, the places and the results are one story.
const matchOn = (days: number, home: string, away: string, more: Partial<SportsMatch> = {}): SportsMatch => {
  const at = new Date(Date.now() + days * 86_400_000);
  at.setHours(15, 0, 0, 0);
  return { date: at.toISOString().slice(0, 10), at: at.toISOString(), home, away, state: more.score ? 'played' : 'ahead', ...more };
};
const seasonDemo: SportsSeasonStep[] = ([
  ['Harbour Town', 1, 0, 2, 6], ['Lakeside', 0, 1, 1, 6], ['Eastbrook', 1, 1, 3, 7], ['Westfield Rovers', 0, 2, 0, 5], ['Northgate', 1, 3, 1, 3], ['Old Mill', 0, 0, 0, 4], ['Harbour Town', 0, 1, 2, 5], ['Lakeside', 1, 4, 0, 3], ['Eastbrook', 0, 2, 2, 4], ['Old Mill', 1, 2, 1, 3], ['Westfield Rovers', 0, 1, 3, 4], ['Lakeside', 1, 0, 0, 4], ['Northgate', 0, 2, 1, 3]
] as [string, number, number, number, number][]).reduce<SportsSeasonStep[]>((all, [other, home, own, their, place], i, list) => {
  const points = (all.at(-1)?.points ?? 0) + (own > their ? 3 : own === their ? 1 : 0);
  return [...all, { date: matchOn(-4 - 7 * (list.length - 1 - i), other, other).date, home: !!home, other, score: [own, their], points, place }];
}, []);
const sportsDemo: SportsBoardArtifact = {
  league: 'Sample League', season: '2026 to 2027', team: 'Riverside', missing: 0, clubs: 7, left: 5, run: seasonDemo,
  upcoming: [matchOn(3, 'Riverside', 'Harbour Town', { round: 'Matchday 14' }), matchOn(10, 'Old Mill', 'Riverside', { round: 'Matchday 15' }), matchOn(17, 'Riverside', 'Eastbrook', { round: 'Matchday 16' })],
  results: [...seasonDemo].reverse().slice(0, 6).map((s, i) => ({ ...matchOn(-4 - 7 * i, s.home ? 'Riverside' : s.other, s.home ? s.other : 'Riverside', { score: s.home ? s.score : [s.score[1], s.score[0]], round: `Matchday ${13 - i}` }) })),
  table: ([['Harbour Town', 9, 2, 2, 27, 12, 'wwdwl'], ['Eastbrook', 8, 3, 2, 25, 14, 'wdwlw'], ['Riverside', 5, 4, 4, 19, 16, 'dwldw'], ['Old Mill', 5, 4, 4, 18, 17, 'lwdld'], ['Northgate', 4, 5, 4, 17, 17, 'dldwl'], ['Lakeside', 2, 5, 6, 11, 20, 'lddld'], ['Westfield Rovers', 2, 3, 8, 13, 28, 'lldll']] as [string, number, number, number, number, number, string][]).map(([team, won, drawn, lost, scored, conceded, form]) => ({
    team, played: 13, won, drawn, lost, scored, conceded, points: won * 3 + drawn, form: [...form].map((c) => (c === 'w' ? 'won' as const : c === 'l' ? 'lost' as const : 'drawn' as const))
  })),
  resultsTo: inDays(-4), official: { name: 'example.com', url: 'https://example.com/' }, source: sampleSource('openfootball')
};
const sportsBehindDemo: SportsBoardArtifact = {
  league: 'Sample League', season: '2026 to 2027', missing: 14,
  upcoming: [matchOn(2, 'Harbour Town', 'Eastbrook'), matchOn(2, 'Old Mill', 'Lakeside'), matchOn(3, 'Riverside', 'Northgate')],
  results: [matchOn(-40, 'Lakeside', 'Riverside', { score: [1, 1] }), matchOn(-41, 'Eastbrook', 'Old Mill', { score: [2, 0] })],
  resultsTo: inDays(-40), official: { name: 'example.com', url: 'https://example.com/' }, source: sampleSource('openfootball')
};

const clarifyDemo: ClarifyArtifact = {
  title: 'Three things before I plan it',
  questions: [
    { id: 'dates', prompt: 'When are you going?', type: 'single', required: true, options: [{ label: 'I have dates' }, { label: 'Some time in summer' }, { label: 'The next free weekend' }] },
    { id: 'likes', prompt: 'What should there be plenty of?', type: 'multi', options: [{ label: 'Food' }, { label: 'Old streets and temples' }, { label: 'Nights out' }, { label: 'Nature' }, { label: 'Shops' }, { label: 'Games and comics' }] },
    { id: 'notes', prompt: 'Anything else I should know?', type: 'text', placeholder: 'Children, what you do not eat, what you must see' }
  ]
};
const clarifyOneDemo: ClarifyArtifact = {
  questions: [{ id: 'which', prompt: 'Which one do you mean?', type: 'single', options: [{ label: 'The river', hint: 'In the north, 340 km long' }, { label: 'The town', hint: 'On the east coast' }, { label: 'The film', hint: 'From 1987' }] }]
};
const nextRoutesDemo: NextRoutesArtifact = {
  title: 'Get the live price for AAPL',
  reason: 'The market data source did not answer just now.',
  routes: [
    { kind: 'retry_tool', label: 'Try again now', hint: 'Reads the same source again, here.', tool: 'get_stock', args: { symbol: 'AAPL' } },
    { kind: 'monitor', label: 'Keep a live card here', hint: 'Shows the price as soon as it is back.', tool: 'get_stock', args: { symbol: 'AAPL' } },
    { kind: 'open_link', label: 'See it on Nasdaq', hint: 'Opens the page of the exchange.', url: 'https://www.nasdaq.com/market-activity/stocks/aapl', host: 'www.nasdaq.com' }
  ]
};
const connectRoutesDemo: NextRoutesArtifact = {
  title: 'Connect Google Calendar',
  reason: 'Your calendar is not linked yet, so nothing in it was read.',
  ask: 'What is on my calendar tomorrow?',
  routes: [
    { kind: 'connect', label: 'Connect Google Calendar', hint: 'Google asks you to confirm. Your question is sent again after.', connectorId: 'google_calendar' },
    { kind: 'compose', label: 'Paste your plans instead', hint: 'They go in the message box.', text: 'Here are my plans for tomorrow: ' }
  ]
};
const drawRoutesDemo: NextRoutesArtifact = {
  title: 'Draw this picture',
  routes: [{ kind: 'draw_picture', label: 'Draw it', hint: 'You see the price first.', prompt: 'A lighthouse on a cliff at dusk, in ink and wash', aspect: '16:9' }]
};
/** A turn as the chat keeps it, for the settled states. It keeps nothing. */
const sampleTurn = (over: Partial<ArtifactTurn>): ArtifactTurn => ({ passed: true, busy: false, writing: false, writeKey: 'sample', settle: () => undefined, ...over });

export const LEARN_DEMOS: { title: string; type: string; category: 'Learning' | 'Games' | 'Agents & code' | 'Travel & life' | 'World & media'; state?: true; node: React.ReactNode; label?: string; line?: string; prompt?: string; needs?: readonly [Need, ...Need[]] }[] = [
  { title: 'Quiz (one at a time or all · choices, several, order, pairs, a number, a word · why, with its source · practise what was missed)', type: 'quiz', category: 'Learning', node: <Quiz data={quizDemo} /> },
  { title: 'Quiz · long words, no topics', type: 'quiz', category: 'Learning', state: true, node: <Quiz data={quizLongDemo} /> },
  { title: 'Flashcards (each card back when it is due · either side first · type the answer · read aloud · the days behind and ahead)', type: 'flashcards', category: 'Learning', node: <Flashcards data={flashcardsDemo} /> },
  { title: 'Flashcards · two long cards', type: 'flashcards', category: 'Learning', state: true, node: <Flashcards data={flashcardsLongDemo} /> },
  { title: 'Study plan (what is next and why · lessons open in place · minutes a day give the finish date)', type: 'learning_path', category: 'Learning', node: <LearningPathCard data={learningPathDemo} /> },
  { title: 'Study plan · one part, no times given', type: 'learning_path', category: 'Learning', state: true, node: <LearningPathCard data={learningPathBareDemo} /> },
  { title: 'Code exercise (an editor that runs · checks in words · hints one at a time · a solution after a try)', type: 'code_exercise', category: 'Learning', node: <CodePlayground data={codeExerciseDemo} /> },
  { title: 'Code exercise in Python (runs in the browser · an error says its line and what it means)', type: 'code_exercise', category: 'Learning', label: 'Python practice', line: 'Real Python that runs here, with checks and hints.', prompt: 'Give me a Python exercise on list comprehensions', needs: ['study'], node: <CodePlayground data={pythonExerciseDemo} /> },
  { title: 'Code exercise · a language that cannot run here', type: 'code_exercise', category: 'Learning', state: true, node: <CodePlayground data={codeReadDemo} /> },
  { title: 'SQL exercise (tables to look into · rows compared with the answer · hints · a solution after a try)', type: 'sql_exercise', category: 'Learning', node: <SqlPlayground data={sqlExerciseDemo} /> },
  { title: 'Saved job (what it does and uses · asks for what it needs · says what a run counts as · starts in the chat)', type: 'recipe_card', category: 'Agents & code', node: <RecipeCard data={recipeDemo} /> },
  { title: 'Saved job · several helpers, nothing to fill in', type: 'recipe_card', category: 'Agents & code', state: true, node: <RecipeCard data={recipeTeamDemo} /> },
  { title: 'A saved job that ran (started with what · what it did and how often · sources · what it made)', type: 'recipe_run', category: 'Agents & code', node: <RecipeRunCard data={recipeRunDemo} /> },
  { title: 'A saved job that did not finish', type: 'recipe_run', category: 'Agents & code', state: true, node: <RecipeRunCard data={recipeRunFailedDemo} /> },
  { title: 'Goal (the plan as a line, what you write down over it · days ahead or behind · the date at this pace · steps)', type: 'goal_tracker', category: 'Travel & life', node: <GoalTracker data={goalDemo} /> },
  { title: 'Goal · only steps, and one is late', type: 'goal_tracker', category: 'Travel & life', state: true, node: <GoalTracker data={goalStepsDemo} /> },
  { title: 'Keeps an eye on something (what changed since you looked · each reading · a figure to hear about · reads when you come back)', type: 'live_monitor', category: 'Agents & code', node: <LiveMonitorCard data={monitorDemo} renderEmbedded={renderArtifactNode} refreshOnReturn={false} startFrom={monitorReadings} /> },
  { title: 'Keeps an eye on something · no answer from the source yet', type: 'live_monitor', category: 'Agents & code', state: true, node: <LiveMonitorCard data={monitorEmptyDemo} renderEmbedded={renderArtifactNode} refreshOnReturn={false} /> },
  { title: 'Rocket launches (all on one line of time, as wide as the time is unsure · countdown · weather · pick one)', type: 'launch_schedule', category: 'World & media', node: <LaunchScheduleCard data={launchDemo} /> },
  { title: 'Rocket launches · flown, one of them lost', type: 'launch_schedule', category: 'World & media', state: true, node: <LaunchScheduleCard data={launchFlownDemo} /> },
  { title: 'Football club (next match · the season match by match, with its place in the table · results · table with the last five)', type: 'sports_board', category: 'World & media', node: <SportsBoardCard data={sportsDemo} /> },
  { title: 'Football league · results are behind', type: 'sports_board', category: 'World & media', state: true, node: <SportsBoardCard data={sportsBehindDemo} /> },
  { title: 'Snake (glides between the cells · keys, swipe or pad · waits when it leaves the screen · tries kept)', type: 'game', category: 'Games', label: 'Snake', line: 'Eat, grow and do not bite your own tail.', prompt: "Let's play Snake", node: <GameCard data={{ game: 'snake' }} /> },
  { title: 'Brick breaker (upper rows worth more · next wall · tries kept)', type: 'game', category: 'Games', label: 'Brick breaker', line: 'Bounce the ball and clear the wall.', prompt: "Let's play Brick breaker", node: <GameCard data={{ game: 'breakout' }} /> },
  { title: '2048 (tiles that slide · take a move back · the game is kept)', type: 'game', category: 'Games', label: '2048', line: 'Slide the tiles and join them up to 2048.', prompt: "Let's play 2048", node: <GameCard data={{ game: '2048' }} /> },
  { title: 'Find the pairs (three sizes · arrows go from card to card · fewest turns)', type: 'game', category: 'Games', label: 'Find the pairs', line: 'Turn over two at a time and find the pairs.', prompt: "Let's play Find the pairs", node: <GameCard data={{ game: 'memory' }} /> },
  { title: 'Quick questions (one at a time · what was said can be changed · own words · sent with one press)', type: 'clarify', category: 'Travel & life', node: <ClarifyCard data={clarifyDemo} /> },
  { title: 'Quick question · one answer, and the press sends it', type: 'clarify', category: 'Travel & life', node: <ClarifyCard data={clarifyOneDemo} /> },
  { title: 'Quick questions · answered (never sent again)', type: 'clarify', category: 'Travel & life', state: true, node: <ClarifyCard data={clarifyDemo} turn={sampleTurn({ state: { status: 'sent', at: 0, result: { answered: 3 } } })} /> },
  { title: 'Quick questions · the chat moved on', type: 'clarify', category: 'Travel & life', state: true, node: <ClarifyCard data={clarifyDemo} turn={sampleTurn({})} /> },
  { title: 'Next steps (the first way as a button · the others as rows · each works in place)', type: 'next_routes', category: 'Agents & code', node: <NextRoutesCard data={nextRoutesDemo} renderEmbedded={renderArtifactNode} /> },
  { title: 'Next steps · an account to link, then the question goes again', type: 'next_routes', category: 'Agents & code', state: true, node: <NextRoutesCard data={connectRoutesDemo} renderEmbedded={renderArtifactNode} /> },
  { title: 'Next steps · a picture, its price before the press', type: 'next_routes', category: 'Agents & code', state: true, node: <NextRoutesCard data={drawRoutesDemo} renderEmbedded={renderArtifactNode} /> },
  { title: 'Next steps · the question was sent again', type: 'next_routes', category: 'Agents & code', state: true, node: <NextRoutesCard data={connectRoutesDemo} turn={sampleTurn({ state: { status: 'sent', at: 0, result: { next: { did: 'asked', route: 0 } } } })} renderEmbedded={renderArtifactNode} /> }
];
