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
  stock_quote: { label: 'Stock price', line: 'What a price did and against what, a chart to trace, its year, and the results behind it.', needs: ['money'] },
  stock_comparison: { label: 'Compare investments', line: 'Up to six stocks, coins or commodities on one scale, and how much they move together.', needs: ['money'] },
  portfolio: { label: 'Your holdings', line: 'What it is worth, what moved it today, where it leans and what it pays.', needs: ['money'] },
  ticker_tape: { label: 'Market tape', line: 'Several markets at once: prices, moves and small charts.', needs: ['money'] },
  market_heatmap: { label: 'Market map', line: 'Which parts of the market are up or down, at a glance.', needs: ['money'] },
  finance_terminal: { label: 'Market dashboard', line: 'Quotes, a chart, a table and headlines on one card.', needs: ['money'] },
  market_sentiment: { label: 'Fear and greed', line: 'How nervous or confident markets are today.', needs: ['money'] },
  yield_curve: { label: 'Yield curve', line: 'Government bond rates now against a month and a year ago.', needs: ['money'] },
  currency_converter: { label: 'Currency converter', line: 'Type on either side, see where today stands in its year, and keep a small table for a phone without a network.', needs: ['money', 'travel'] },
  macro_tiles: { label: 'Economy at a glance', line: 'Inflation, jobs and rates, with the next release date.', needs: ['money'] },
  econ_calendar: { label: 'Economic calendar', line: 'The releases coming up, and how the last ones came in.', needs: ['money'] },
  earnings_calendar: { label: 'Earnings dates', line: 'Which companies report next and what is expected.', needs: ['money'] },
  central_bank_watch: { label: 'Central banks', line: 'Interest rates on one scale, when they last moved and how far.', needs: ['money'] },
  launch_schedule: { label: 'Rocket launches', line: 'The next rockets on one line of time, with the weather and a countdown.', needs: ['news', 'fun'] },
  sports_board: { label: 'Football matches', line: 'A club\u2019s season match by match, its place in the table, and who is next.', needs: ['fun', 'news'] },
  screen_title: { label: 'Film or series', line: 'The trailer, every episode rated, who is in it, and when the next one is on.', needs: ['fun'] },
  book_finder: { label: 'Book finder', line: 'Covers to browse, narrowed by length and language, with every honest way to get each book.', needs: ['fun', 'study'] },
  reading_shelf: { label: 'Reading shelf', line: 'What you read now, when you will finish, and what to pick up next.', needs: ['fun', 'study'] },
  product_finder: { label: 'Product finder', line: 'Say what you need, slide your budget and what matters, and see which model fits best.', needs: ['money'] },
  recall_watch: { label: 'Recall check', line: 'Whether something you own is recalled, what to do about it, and one press to check your whole list.', needs: ['news'] },
  evidence_board: { label: 'Evidence board', line: 'What was found for a claim and against it, in exact quotes, with how strong each source is.', needs: ['news', 'study'] },
  medicine_leaflet: { label: 'Medicine leaflet', line: 'What the official US label says, part by part, and the sentences where one medicine\u2019s label names another.', needs: ['news'] },
  car_chooser: { label: 'Car chooser', line: 'What each car costs you a year to run, how it did in crash tests, and which model years owners complain about.', needs: ['money'] },
  rent_or_buy: { label: 'Rent or buy', line: 'The first year buying comes out ahead, and the three guesses that decide it. Drag any figure.', needs: ['money'] },
  game_deals: { label: 'Game deals', line: 'What a PC game costs in each store, the lowest it has ever been, and a target price to wait for.', needs: ['fun', 'money'] },
  sky_tonight: { label: 'Sky tonight', line: 'What is up where you are and where to look, hour by hour, with the cloud, the Moon and the next eclipse.', needs: ['fun', 'travel'] },
  departure_board: { label: 'Departures', line: 'The next trains, trams and buses by the minute, what you can still catch, and what goes instead of a cancelled one.', needs: ['travel'] },
  company_filings: { label: 'Company reports', line: 'Sales, profit and cash as the company filed them, with every filing linked.', needs: ['money'] },
  debt_clock: { label: 'National debt clock', line: 'The last published figure, an estimate counting on from it, and who it is owed to.', needs: ['money'] },
  pnl_calendar: { label: 'Profit calendar', line: 'Good and bad days on a calendar, with the best and worst.', needs: ['money'] },

  // Study
  quiz: { label: 'Quiz', line: 'Questions of several kinds, why each answer is right, and what to look at again.', needs: ['study'] },
  flashcards: { label: 'Flashcards', line: 'Say it, turn it, and see each card again on the day you would forget it.', needs: ['study'] },
  learning_path: { label: 'Study plan', line: 'Where you stand in a topic, what is next and why, with a lesson one press away.', needs: ['study'] },
  sql_exercise: { label: 'SQL practice', line: 'Write a query, run it, see what differs from the answer, and take one hint at a time.', needs: ['study'] },
  code_exercise: { label: 'Code practice', line: 'Edit the code, run it against its tests, and take one hint at a time.', needs: ['study'] },
  resource_bundle: { label: 'Study pack', line: 'Files made for you, to look into first and keep together.', needs: ['study', 'work'] },

  // Travel
  trip_board: { label: 'Trip board', line: 'Slide the dates, and the weather, fares, opening hours and days all follow.', needs: ['travel', 'money'] },
  itinerary: { label: 'A day out', line: 'When to leave for the next stop, what closes too early, and what moves when you run late.', needs: ['travel'] },
  weather: { label: 'Weather', line: 'When to go out, when it rains, and the days ahead on one scale.', needs: ['travel'] },
  map: { label: 'Map', line: 'Places pinned on a map, joined by a route.', needs: ['travel'] },
  directions: { label: 'Directions', line: 'Drive, walk or bike, with times and other routes.', needs: ['travel'] },
  flight_status: { label: 'Flight tracker', line: 'Where the plane is on its way, gates and belt, what a delay means for the next flight, and when to set out.', needs: ['travel'] },
  flight_results: { label: 'Flight search', line: 'Fares compared by price, time and stops.', needs: ['travel', 'money'] },
  trip_budget: { label: 'Trip budget', line: 'What each day left may cost, spent and planned by kind, in both currencies, and a line to add an expense.', needs: ['travel', 'money'] },
  boarding_pass: { label: 'Boarding pass', line: 'Gate, seat and time in large figures, and a bright full-screen view for the gate.', needs: ['travel'] },
  packing_list: { label: 'Packing list', line: 'What to take, ticked off as you pack.', needs: ['travel'] },
  trip_countdown: { label: 'Trip countdown', line: 'What is left to do before the day, and the weather waiting there.', needs: ['travel', 'fun'] },
  local_cheatsheet: { label: 'City cheat sheet', line: 'Phrases to show large or hear, numbers to tap, and whether your plug fits.', needs: ['travel'] },
  loyalty_wallet: { label: 'Loyalty cards', line: 'What expires first, how far the next tier is, and whether to pay with points or money.', needs: ['travel', 'money'] },
  world_clocks: { label: 'World clocks', line: 'Who is awake where, and a meeting time that suits everyone.', needs: ['travel', 'work'] },

  // Cook. Above the table of the week's dinners, so it leads.
  cook_along: { label: 'Recipe', line: 'Step by step, scaled to who is eating, with timers that ring.', needs: ['cook'] },

  // Work
  email_inbox: { label: 'Inbox', line: 'Who waits for your answer, what is due, and the mail itself, opened in place.', needs: ['work'] },
  email_unread: { label: 'Unread mail', line: 'Only what you have not opened yet.', needs: ['work'] },
  email_compose: { label: 'Write an email', line: 'A mail to go over: it says what is missing, and opens in your own mail.', needs: ['work'] },
  email_draft: { label: 'Announcement email', line: 'A designed mail on a computer and a phone, with every link and address to check.', needs: ['work'] },
  calendar_agenda: { label: 'Calendar', line: 'What is next, when to leave and where you are free.', needs: ['work'] },
  calendar_event_draft: { label: 'New calendar event', line: 'An event shown in its day before you add it.', needs: ['work'] },
  deck_draft: { label: 'Slide deck', line: 'A talk with charts, notes and sources, to present or download.', needs: ['work', 'study'] },
  document: { label: 'Document', line: 'A write-up you can keep as PDF, a web page or text.', needs: ['work', 'study'] },
  files: { label: 'Files made for you', line: 'Excel, Word, slides, PDF and more, with a look inside and a download.', needs: ['work', 'study'] },
  research_report: { label: 'Research report', line: 'The answer first, then each part with the sources under it.', needs: ['work', 'study', 'news'] },
  chart: { label: 'Chart', line: 'Your numbers as lines, bars or parts, with a sentence that reads them.', needs: ['work'] },
  data_table: { label: 'Table', line: 'Rows you can sort, search and narrow down, then take with you.', needs: ['work', 'money'] },
  metric_board: { label: 'Key numbers', line: 'The few figures that matter, with what needs a look first.', needs: ['work'] },
  goal_tracker: { label: 'Goal tracker', line: 'A goal against its plan: how far you are, how far you should be, and the next date.', needs: ['work', 'study'] },
  code_review: { label: 'Code review', line: 'What to fix first, file by file, with the change to make.', needs: ['work'] },
  clarify: { label: 'Quick questions', line: 'A question you answer with a press, or in your own words.', needs: ['work'] },

  // Cook (the recipe itself is above Work)
  places_results: { label: 'Places nearby', line: 'Restaurants, cafes and shops with ratings, hours and a map.', needs: ['cook', 'travel'] },

  // News
  news_results: { label: 'Headlines', line: 'The latest on a topic, with a reader built in.', needs: ['news'] },
  whats_changed: { label: 'What changed', line: 'Only what moved since you last looked, before and after.', needs: ['news', 'money'] },
  next_routes: { label: 'Next steps', line: 'The ways to finish what one answer could not: link, retry, open or draw.', needs: ['work'] },
  live_monitor: { label: 'Keep watching', line: 'Something you follow: what changed since you last looked, and the figure you wait for.', needs: ['news', 'work'] },

  // Fun
  game: { label: 'Game', line: 'Snake, brick breaker, 2048 or pairs. It waits when you look away, and keeps your tries.', needs: ['fun'] },
  video_results: { label: 'Videos', line: 'Clips and lessons that play in place.', needs: ['fun', 'study'] },

  // Create
  comic_idea: { label: 'Comic idea', line: 'A story in a few panels, ready to open as a new comic.', needs: ['create', 'fun'] },
  comic_status: { label: 'Your comic', line: 'Its pages as they stand, and what it waits on.', needs: ['create'] },
  design_3d: { label: '3D design', line: 'An object built from named parts that you can turn, pull apart and change by asking.', needs: ['create', 'work'] },
  react_component: { label: 'Small app', line: 'A small tool made for you that starts right in the chat.', needs: ['create', 'work'] },
  generative_ui: { label: 'Custom page', line: 'A page put together for exactly what you asked.', needs: ['create', 'work'] },
  dashboard: { label: 'Desk of widgets', line: 'What matters now from your clocks, lists and figures.', needs: ['create', 'work'] },
  image_results: { label: 'Pictures', line: 'Pictures found on the web or made for you, with where each came from.', needs: ['create', 'fun'] },
  live_board: { label: 'Live board', line: 'A board of your own that keeps itself up to date.', needs: ['create', 'news'] },
  widget_stack: { label: 'Cards in one', line: 'A few live cards together: a line for each, opened with a press.', needs: ['create', 'news'] }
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
