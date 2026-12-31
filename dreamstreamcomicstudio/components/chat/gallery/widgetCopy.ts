import { Briefcase, ChefHat, Gamepad2, GraduationCap, Newspaper, Palette, Plane, Wallet, type LucideIcon } from 'lucide-react';

// What each widget is for, in the words of someone who has never seen it. The wall groups by need, not by the kind of
// chart. A type with no entry here still gets a tile: its label comes from the demo's title and its need from the
// demo's category, so a new widget never breaks the wall.

export type Need = 'money' | 'cook' | 'study' | 'travel' | 'work' | 'news' | 'fun' | 'create';

export interface NeedInfo {
  id: Need;
  label: string;
  icon: LucideIcon;
  line: string;
  /** Other words people search with. */
  words: string;
}

export const NEEDS: readonly NeedInfo[] = [
  { id: 'money', label: 'Money', icon: Wallet, line: 'Prices, savings and what markets are doing', words: 'finance stocks investing budget economy bank' },
  { id: 'cook', label: 'Cook', icon: ChefHat, line: 'Recipes, step by step, and where to eat', words: 'food recipe dinner lunch meal kitchen restaurant' },
  { id: 'study', label: 'Study', icon: GraduationCap, line: 'Practise, test yourself and keep a plan', words: 'learn school exam homework revision practice lesson' },
  { id: 'travel', label: 'Travel', icon: Plane, line: 'Plan a trip and carry it with you', words: 'trip holiday vacation flight hotel city' },
  { id: 'work', label: 'Work', icon: Briefcase, line: 'Mail, calendar, documents and numbers', words: 'office meeting business report project team' },
  { id: 'news', label: 'News', icon: Newspaper, line: 'Catch up, and keep an eye on things', words: 'headlines today updates current events' },
  { id: 'fun', label: 'Fun', icon: Gamepad2, line: 'Games and videos, right in the chat', words: 'play game entertainment watch break' },
  { id: 'create', label: 'Create', icon: Palette, line: 'Comics, small tools and pages of your own', words: 'make build design art story app' }
];

export const NEED_BY_ID = Object.fromEntries(NEEDS.map((n) => [n.id, n])) as Record<Need, NeedInfo>;

export interface WidgetCopy {
  label: string;
  /** One sentence on what it does. */
  line: string;
  /** The first is the section it sits in; the rest also find it. */
  needs: readonly [Need, ...Need[]];
}

/** Each section shows its widgets in this order, the most useful first. */
export const WIDGET_COPY: Record<string, WidgetCopy> = {
  // Money
  stock_quote: { label: 'Stock price', line: 'A price, its chart over any range, and the headlines behind it.', needs: ['money'] },
  stock_comparison: { label: 'Compare investments', line: 'Up to six stocks, coins or commodities on one chart.', needs: ['money'] },
  portfolio: { label: 'Your holdings', line: 'What you own, what it is worth now and how it is split.', needs: ['money'] },
  ticker_tape: { label: 'Market tape', line: 'Quotes that scroll past; hover to pause.', needs: ['money'] },
  market_heatmap: { label: 'Market map', line: 'Which parts of the market are up or down, at a glance.', needs: ['money'] },
  finance_terminal: { label: 'Market dashboard', line: 'Quotes, a chart, a table and headlines on one card.', needs: ['money'] },
  market_sentiment: { label: 'Fear and greed', line: 'How nervous or confident markets are today.', needs: ['money'] },
  yield_curve: { label: 'Yield curve', line: 'Government bond rates now against a month and a year ago.', needs: ['money'] },
  currency_converter: { label: 'Currency converter', line: 'Type an amount and see it converted, with a 30-day trend.', needs: ['money', 'travel'] },
  macro_tiles: { label: 'Economy at a glance', line: 'Inflation, jobs and rates, with the next release date.', needs: ['money'] },
  econ_calendar: { label: 'Economic calendar', line: 'The releases coming up, and how the last ones landed.', needs: ['money'] },
  earnings_calendar: { label: 'Earnings dates', line: 'Which companies report next and what is expected.', needs: ['money'] },
  central_bank_watch: { label: 'Central banks', line: 'Interest rates and the next meeting for each bank.', needs: ['money'] },
  debt_clock: { label: 'National debt clock', line: 'The US national debt, counting up as you watch.', needs: ['money'] },
  pnl_calendar: { label: 'Profit calendar', line: 'Good and bad days on a calendar, with the best and worst.', needs: ['money'] },

  // Study
  quiz: { label: 'Quiz', line: 'Questions that mark themselves and explain the answer.', needs: ['study'] },
  flashcards: { label: 'Flashcards', line: 'Flip, mark what you know and go over the rest.', needs: ['study'] },
  learning_path: { label: 'Study plan', line: 'A topic split into steps you can tick off.', needs: ['study'] },
  sql_exercise: { label: 'SQL practice', line: 'Write a query, run it and see the rows.', needs: ['study'] },
  code_exercise: { label: 'Code practice', line: 'Edit the code, run it and see what it prints.', needs: ['study'] },
  resource_bundle: { label: 'Study pack', line: 'A guide, questions and cards to download together.', needs: ['study', 'work'] },

  // Travel
  itinerary: { label: 'Trip plan', line: 'Your trip day by day, with a map, costs and the weather.', needs: ['travel'] },
  weather: { label: 'Weather', line: 'Now, the next hours and the week ahead.', needs: ['travel'] },
  map: { label: 'Map', line: 'Places pinned on a map, joined by a route.', needs: ['travel'] },
  directions: { label: 'Directions', line: 'Drive, walk or bike, with times and other routes.', needs: ['travel'] },
  flight_status: { label: 'Flight tracker', line: 'Where a flight is, its gates and any delay.', needs: ['travel'] },
  flight_results: { label: 'Flight search', line: 'Fares compared by price, time and stops.', needs: ['travel', 'money'] },
  trip_budget: { label: 'Trip budget', line: 'What you have spent, what is left and whether you are on pace.', needs: ['travel', 'money'] },
  boarding_pass: { label: 'Boarding pass', line: 'Gate, seat and time, ready when you need it.', needs: ['travel'] },
  packing_list: { label: 'Packing list', line: 'What to take, ticked off as you pack.', needs: ['travel'] },
  trip_countdown: { label: 'Trip countdown', line: 'Days to go, with the forecast and what is left to do.', needs: ['travel', 'fun'] },
  local_cheatsheet: { label: 'City cheat sheet', line: 'Emergency numbers, plugs, phrases and scams to avoid.', needs: ['travel'] },
  loyalty_wallet: { label: 'Loyalty cards', line: 'Points, tiers and what they are good for.', needs: ['travel', 'money'] },
  world_clocks: { label: 'World clocks', line: 'The time in each city and a good hour to call.', needs: ['travel', 'work'] },

  // Work
  email_inbox: { label: 'Inbox', line: 'Your mail in the chat: search it and read it.', needs: ['work'] },
  email_unread: { label: 'Unread mail', line: 'Only what you have not opened yet.', needs: ['work'] },
  email_compose: { label: 'Write an email', line: 'A draft you can edit, then open in your mail app.', needs: ['work'] },
  email_draft: { label: 'Announcement email', line: 'A designed email to check before you send it yourself.', needs: ['work'] },
  calendar_agenda: { label: 'Calendar', line: 'Your day, week or month, with free time marked.', needs: ['work'] },
  calendar_event_draft: { label: 'New calendar event', line: 'An event filled in for you. Nothing is added until you say so.', needs: ['work'] },
  deck_draft: { label: 'Slide deck', line: 'Slides with charts and tables, ready to download.', needs: ['work', 'study'] },
  document: { label: 'Document', line: 'A write-up you can keep as Word, PDF or text.', needs: ['work', 'study'] },
  research_report: { label: 'Research report', line: 'An answer built from many sources, with every one listed.', needs: ['work', 'study', 'news'] },
  chart: { label: 'Chart', line: 'Your numbers as bars, lines or a ring.', needs: ['work'] },
  data_table: { label: 'Table', line: 'Rows you can sort, with trends in the cells.', needs: ['work', 'money'] },
  metric_board: { label: 'Key numbers', line: 'The few figures that matter and which way they moved.', needs: ['work'] },
  goal_tracker: { label: 'Goal tracker', line: 'A goal split into dated steps you can tick off.', needs: ['work', 'study'] },
  code_review: { label: 'Code review', line: 'What to fix in your code, with the change to make.', needs: ['work'] },
  github_action: { label: 'New GitHub repository', line: 'What it wants to do on GitHub. Nothing happens until you press the button.', needs: ['work'] },
  github_workspace: { label: 'Code on GitHub', line: 'The files it changed, the branch and the pull request, ready to open.', needs: ['work'] },
  github_run: { label: 'Run on GitHub', line: 'Whether your code works: each step, the output and a link.', needs: ['work'] },
  clarify: { label: 'Quick questions', line: 'A few taps to tell the assistant what you mean.', needs: ['work'] },

  // Cook. The recipe demo is a `document` above, so it leads.
  places_results: { label: 'Places nearby', line: 'Restaurants, cafes and shops with ratings, hours and a map.', needs: ['cook', 'travel'] },

  // News
  news_results: { label: 'Headlines', line: 'The latest on a topic, with a reader built in.', needs: ['news'] },
  whats_changed: { label: 'What changed', line: 'Only what moved since you last looked.', needs: ['news', 'money'] },
  live_monitor: { label: 'Keep watching', line: 'Something you follow, read again when you come back to it.', needs: ['news', 'work'] },

  // Fun
  game: { label: 'Game', line: 'Play it right here.', needs: ['fun'] },
  video_results: { label: 'Videos', line: 'Clips and lessons that play in place.', needs: ['fun', 'study'] },

  // Create
  comic_idea: { label: 'Comic idea', line: 'A story idea you can open as a new comic.', needs: ['create', 'fun'] },
  comic_status: { label: 'Your comic', line: 'How far your comic has got and what it waits on.', needs: ['create'] },
  design_3d: { label: '3D design', line: 'An object built from named parts that you can turn, pull apart and change by asking.', needs: ['create', 'work'] },
  react_component: { label: 'Small app', line: 'A working tool made for you, running safely in the chat.', needs: ['create', 'work'] },
  generative_ui: { label: 'Custom page', line: 'A layout put together for exactly what you asked.', needs: ['create', 'work'] },
  dashboard: { label: 'Desk of widgets', line: 'Clocks, lists and charts you can move around.', needs: ['create', 'work'] },
  image_results: { label: 'Pictures', line: 'Pictures found on the web or made for you, with where each came from.', needs: ['create', 'fun'] },
  live_board: { label: 'Live board', line: 'A board that saves itself and stays up to date.', needs: ['create', 'news'] },
  widget_stack: { label: 'Card stack', line: 'A few live cards taking turns in one place.', needs: ['create', 'news'] }
};

/** Shown to nobody but developers: traces of how an answer was made, and cards kept only for old chats. */
export const DEVELOPER_ONLY: ReadonlySet<string> = new Set(['swarm_trace', 'agent_activity', 'recipe_card', 'recipe_run', 'code_studio']);

/** Where a demo with no entry above goes, by its gallery category. */
export const NEED_OF_CATEGORY: Record<string, Need> = {
  Finance: 'money',
  Learning: 'study',
  'Travel & life': 'travel',
  'World & media': 'travel',
  'News & knowledge': 'news',
  Games: 'fun',
  'Data & charts': 'work',
  'Agents & code': 'work'
};
