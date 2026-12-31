// Metadata backbone for the Widget Studio (Gallery view). The core idea (per the
// product vision): a VISUAL is decoupled from any single data source — a line chart can
// plot finance, polls, metrics or anything; a table can render screeners, schedules or a
// COT report. So each artifact type maps to ALL the tools / APIs that can feed it, and
// when NO tool supplies what the user wants, the agent builds the visual + sources the
// data custom (web_search / analyze_data / render_react). The producing-tool names are
// matched against TOOL_CATALOG for the rich technical spec.

import type { ToolMeta } from '../../toolCatalog';

/** Artifact `type` → every tool / API that can feed that visual (primary first). A
 *  visual with several entries is general-purpose: the same component renders data from
 *  any of them. `render_*` tools accept ANY data the agent computes or gathers. */
export const ARTIFACT_TOOLS: Record<string, string[]> = {
  // General-purpose visuals — fed by a universal render_* tool PLUS domain tools.
  chart: ['render_chart'],
  data_table: ['render_table', 'analyze_data', 'get_cot_positioning', 'get_funding_rates'],
  metric_board: ['show_metrics', 'country_info', 'npm_package', 'pypi_package', 'sun_times'],
  market_heatmap: ['render_heatmap', 'build_finance_terminal'],
  map: ['show_map', 'find_places', 'get_directions'],
  news_results: ['get_news', 'hacker_news'],
  document: ['generate_document', 'wiki_lookup', 'search_papers'],
  generative_ui: ['render_ui'],
  react_component: ['render_react'],
  // Domain visuals — typically one live source, occasionally a couple.
  weather: ['get_weather'],
  video_results: ['video_search'],
  image_results: ['image_search', 'generate_image'],
  directions: ['get_directions'],
  places_results: ['find_places'],
  stock_quote: ['get_stock'],
  stock_comparison: ['compare_stocks'],
  finance_terminal: ['build_finance_terminal'],
  quiz: ['generate_quiz'],
  flashcards: ['generate_flashcards'],
  sql_exercise: ['sql_exercise'],
  code_exercise: ['code_exercise'],
  resource_bundle: ['generate_bundle'],
  files: ['run_python'],
  dashboard: ['create_dashboard'],
  live_board: ['pin_live_board', 'plan_trip'],
  learning_path: ['create_learning_path'],
  itinerary: ['plan_day'],
  trip_board: ['plan_trip'],
  ticker_tape: ['get_ticker_tape'],
  market_sentiment: ['get_market_sentiment'],
  yield_curve: ['get_yield_curve'],
  portfolio: ['build_portfolio'],
  currency_converter: ['convert_currency'],
  whats_changed: ['render_whats_changed'],
  boarding_pass: ['render_boarding_pass'],
  world_clocks: ['render_world_clocks'],
  packing_list: ['render_packing_list'],
  cook_along: ['cook_along', 'find_recipe', 'find_cocktail'],
  trip_countdown: ['render_trip_countdown'],
  goal_tracker: ['create_goal_tracker'],
  code_review: ['render_code_review'],
  live_monitor: ['create_monitor'],
  macro_tiles: ['show_macro_tiles'],
  econ_calendar: ['get_econ_calendar'],
  earnings_calendar: ['get_earnings_calendar'],
  central_bank_watch: ['render_central_banks'],
  company_filings: ['get_company_filings'],
  launch_schedule: ['space_launches'],
  sports_board: ['sports_matches'],
  screen_title: ['film_lookup', 'tv_show'],
  book_finder: ['search_books'],
  product_finder: ['find_products'],
  recall_watch: ['check_recalls'],
  evidence_board: ['check_claim'],
  medicine_leaflet: ['read_medicine_label'],
  car_chooser: ['compare_cars'],
  rent_or_buy: ['rent_or_buy'],
  game_deals: ['find_game_deals'],
  sky_tonight: ['sky_tonight'],
  reading_shelf: ['show_reading_shelf'],
  departure_board: ['transit_departures'],
  pnl_calendar: ['render_pnl_calendar'],
  debt_clock: ['get_national_debt'],
  flight_status: ['get_flight_status'],
  flight_results: ['search_flights'],
  trip_budget: ['render_trip_budget'],
  local_cheatsheet: ['render_cheatsheet'],
  loyalty_wallet: ['render_loyalty_wallet'],
  widget_stack: ['create_widget_stack'],
  clarify: ['ask_user'],
  // Also shown by the chat itself, under an answer that a source or a missing link kept from being whole.
  next_routes: ['official_page', 'offer_picture'],
  // Email widgets — fed by the user's connected (read-only) Gmail.
  email_inbox: ['gmail_inbox', 'gmail_search'],
  email_unread: ['gmail_unread'],
  email_compose: ['gmail_compose'],
  // Shared-platform drafts (behind the platform rollout): the chat model writes the document as the tool arguments.
  email_draft: ['email_draft'],
  deck_draft: ['deck_create'],
  // Chat and Comic Studio as one (dr-chatlink): a free idea card, and one of the person's own comics (DreamStream on).
  comic_idea: ['start_comic_idea'],
  comic_status: ['comic_status'],
  // An object as named parts: the chat model writes the parts as the tool arguments, and changes them part by part.
  design_3d: ['build_3d_design'],
  // Calendar — read agenda + the confirmed write tools that emit a draft card.
  calendar_agenda: ['calendar_agenda'],
  calendar_event_draft: ['calendar_create_event', 'calendar_create_events', 'calendar_update_event', 'calendar_delete_event', 'calendar_rsvp'],
  game: ['play_game']
};

/** Artifact types the MODEL composes directly (no single producing data tool).
 *  `agent_activity` is generated by the chat agent's tool loop at runtime (a live trace
 *  of the tools it ran), so — like `swarm_trace` — it has no single producing tool. */
// code_studio: no tool emits it any more (Code Studio retired, ADR 0005) — it only renders apps in old chats.
export const MODEL_AUTHORED = new Set(['swarm_trace', 'agent_activity', 'recipe_card', 'recipe_run', 'research_report', 'code_studio']);

/** A natural-language prompt that makes the chat agent produce each widget — for the
 *  Studio's "Open in chat" action (benchmark a widget against real, live data). */
export const EXAMPLE_PROMPT: Record<string, string> = {
  weather: "What's the weather in New York?",
  stock_quote: 'How is Apple stock doing?',
  stock_comparison: 'Compare AAPL, TSLA and gold over the last year',
  chart: 'Chart this revenue series: 12, 14, 13, 18, 22, 25 across 6 months',
  data_table: 'Make a table of the big tech stocks with price and change',
  metric_board: 'Show me key facts about Japan',
  market_heatmap: 'Which parts of the market are up today?',
  finance_terminal: 'Give me a market dashboard with Apple up front',
  ticker_tape: 'Show me the markets at a glance',
  market_sentiment: 'Are markets nervous or confident right now?',
  yield_curve: 'Show the US Treasury yield curve',
  portfolio: 'Track my holdings: 24 NVDA, 18 AAPL and 10 VTI',
  map: 'Map a day of sights in Paris',
  directions: 'Directions from the Lincoln Memorial to the Georgetown waterfront',
  places_results: 'Find a good restaurant near me',
  news_results: 'What is the latest AI news?',
  itinerary: 'Plan my Saturday in Lisbon',
  trip_board: 'Plan 6 nights in Lisbon and Porto next spring for two vegetarians',
  live_board: 'Keep a live board for my Lisbon trip',
  trip_budget: 'Track a $3,000 budget for my Japan trip',
  packing_list: 'Packing list for 7 days in Japan',
  cook_along: 'Let us cook a tomato pasta for two',
  generative_ui: 'Lay out our Q3: revenue, active users and churn, with a chart and a takeaway',
  react_component: 'Build me a tip calculator',
  quiz: 'Quiz me on photosynthesis',
  flashcards: 'Make flashcards for common Spanish verbs',
  learning_path: 'Teach me Spanish in two weeks',
  video_results: 'Find videos on how neural networks work',
  currency_converter: 'Convert 500 USD to JPY',
  world_clocks: 'What time is it in New York and Tokyo?',
  image_results: 'Show me pictures of red foxes in the snow',
  email_inbox: 'Open my Gmail inbox',
  email_unread: 'Show my unread emails',
  email_compose: 'Draft an email to alex@example.com about rescheduling Friday',
  email_draft: 'Draft an announcement email to dana@northwind.co about our studio opening on Friday at 6pm',
  deck_draft: 'Make a short deck on how much of the sea floor has been mapped, with a chart and sources',
  comic_idea: 'Make this a comic: a shy fox carries the last lantern across a frozen lake',
  comic_status: "How's my comic going?",
  design_3d: 'Design a small camera drone in 3D',
  calendar_agenda: "What's on my calendar this week?",
  calendar_event_draft: 'Add coffee with Priya the day after tomorrow at 3pm to my calendar',
  game: "Let's play Snake",
  sql_exercise: 'Give me a SQL exercise on sorting and filtering',
  code_exercise: 'Give me a JavaScript exercise on arrays',
  document: 'Write a one-page guide to SQL joins',
  resource_bundle: 'Make me a study pack on photosynthesis',
  files: 'Make an Excel workbook of my monthly budget, with a chart',
  dashboard: 'Make me a trip desk with clocks, a countdown and a checklist',
  whats_changed: 'What changed in my watchlist since yesterday?',
  boarding_pass: 'Make a boarding pass card for my flight UA2402',
  trip_countdown: 'Count down to my trip to Kyoto',
  goal_tracker: 'Help me run 10 km in under an hour',
  code_review: 'Review this function for me',
  live_monitor: 'Keep watching the Apple share price',
  macro_tiles: 'How is the US economy doing?',
  econ_calendar: 'Which economic releases are coming up?',
  earnings_calendar: 'Who reports earnings this week?',
  central_bank_watch: 'What are the big central banks doing with rates?',
  company_filings: 'What did Microsoft report to the SEC lately?',
  launch_schedule: 'When is the next rocket launch?',
  sports_board: 'Show the Premier League table and the next matches',
  screen_title: 'Tell me about the film Metropolis from 1927',
  book_finder: 'Find me a short, funny novel I can read this weekend',
  product_finder: 'Help me choose a quiet dishwasher under 700',
  recall_watch: 'Any recalls on peanut butter this year?',
  evidence_board: 'Is it true that cracking your knuckles causes arthritis?',
  medicine_leaflet: 'What does the leaflet say about taking ibuprofen with food?',
  rent_or_buy: 'Should I buy a home for 480,000 or keep renting for 2,600 a month?',
  game_deals: 'Which good PC games are on sale for under 15 dollars?',
  sky_tonight: 'What can I see in the sky tonight, and when should I go out?',
  car_chooser: 'Compare a 2021 Honda CR-V and a 2021 Toyota RAV4 for 12,000 miles a year',
  reading_shelf: 'What should I read next from my shelf?',
  departure_board: 'Next departures from Oxford Circus, London',
  pnl_calendar: 'Show my trading results on a calendar',
  debt_clock: 'How big is the US national debt right now?',
  flight_status: 'Track flight UA2402',
  flight_results: 'Find flights from Washington to Bangalore in three weeks',
  local_cheatsheet: 'What should I know before visiting Tokyo?',
  loyalty_wallet: 'Lay out my airline and hotel points',
  widget_stack: 'Stack the weather, headlines and my stocks in one card',
  clarify: 'Plan a weekend away, and ask me what you need to know',
  next_routes: 'Open a codespace for my repository octo-org/demo-app',
  research_report: 'Research where solid-state batteries stand today'
};

/** A widget's source kind — drives the badge + a tag. */
export type WidgetKind = 'api' | 'mcp' | 'builtin' | 'model-authored' | 'static';

export const KIND_LABEL: Record<WidgetKind, string> = {
  api: 'Live API',
  mcp: 'MCP',
  builtin: 'Built-in',
  'model-authored': 'Model-authored',
  static: 'Static'
};

export interface TagInput {
  category?: string;
  kind: WidgetKind;
  refreshable: boolean;
  densityAware: boolean;
  multiSource: boolean;
  toolMeta?: ToolMeta;
  title: string;
}

/** Clean, relevant tags for search + categorization (source kind, liveness, density,
 *  multi-source, auth, and a couple of capability keywords from the tool + title). */
export const deriveTags = ({ kind, refreshable, densityAware, multiSource, toolMeta, title }: TagInput): string[] => {
  const tags = new Set<string>();
  tags.add(KIND_LABEL[kind].toLowerCase());
  if (refreshable) tags.add('live data');
  if (multiSource) tags.add('multi-source');
  if (densityAware) tags.add('compact + detailed');
  if (toolMeta?.auth === 'required') tags.add('needs key');
  else if (toolMeta?.auth === 'optional') tags.add('key optional');
  const hay = `${title} ${toolMeta?.keywords?.join(' ') ?? ''}`.toLowerCase();
  for (const cap of ['chart', 'map', 'route', 'gauge', 'table', 'timeline', 'animated', 'live', 'interactive', 'finance', 'travel', 'crypto'])
    if (hay.includes(cap)) tags.add(cap);
  return [...tags].slice(0, 7);
};
