// What a running answer is doing right now, in words. Pure: the live facts of the stream (services/chatStreams.ts
// TurnLive), the steps so far and the clock go in; one line comes out. TurnActivity draws it.
import type { AgentActivityStep, CapabilityNotice, ChatToolEvent } from '../../apiTypes';
import type { TurnLive } from '../../services/chatStreams';
import type { ChatAttempt, ChatFailureCode, ChatOpenTask, ChatStatusEvent } from '../../shared/chatStream';
import type { ChatTurn } from '../../services/chatStorage';
import { prettyModelLabel } from '../../services/modelCatalog';
import { MISSED_WORDS, MODEL_HEALTH_RULES } from '../../shared/modelHealth';

/** Nothing back from our own server after this long: say that it is starting. */
export const STARTING_AFTER_MS = 4_000;
/** The clock shows once a wait is long enough to wonder about. */
export const CLOCK_AFTER_MS = 3_000;
/** With no usual time to compare with, a wait counts as slow after this: the same line the model picker draws. */
export const SLOW_WITHOUT_USUAL_MS = MODEL_HEALTH_RULES.slowMs;
const SLOW_FLOOR_MS = 4_000;
const SLOW_THINKING_MS = 30_000;
const SLOW_TOOL_MS = 20_000;

export interface ToolWords {
  /** While it runs: "Checking the weather". */
  doing: string;
  /** In a list of finished steps: "Weather". */
  name: string;
  icon: ToolIcon;
}
export type ToolIcon = 'web' | 'page' | 'news' | 'weather' | 'market' | 'place' | 'media' | 'code' | 'chart' | 'calendar' | 'mail' | 'file' | 'trip' | 'board' | 'agents' | 'image' | 'connected' | 'tool';

const T = (doing: string, name: string, icon: ToolIcon): ToolWords => ({ doing, name, icon });

const TOOLS: Record<string, ToolWords> = {
  web_search: T('Searching the web', 'Web search', 'web'),
  search: T('Searching the web', 'Web search', 'web'),
  read_url: T('Reading a page', 'Page', 'page'),
  read_file: T('Reading the file', 'File', 'file'),
  fetch_url: T('Reading a page', 'Page', 'page'),
  get_news: T('Gathering news', 'News', 'news'),
  news_search: T('Gathering news', 'News', 'news'),
  hacker_news: T('Gathering news', 'News', 'news'),
  get_weather: T('Checking the weather', 'Weather', 'weather'),
  get_stock: T('Checking the market', 'Stock price', 'market'),
  compare_stocks: T('Comparing stocks', 'Stock comparison', 'market'),
  crypto_price: T('Checking crypto prices', 'Crypto prices', 'market'),
  exchange_rate: T('Checking exchange rates', 'Exchange rate', 'market'),
  convert_currency: T('Converting currency', 'Currency', 'market'),
  get_ticker_tape: T('Checking the market', 'Market prices', 'market'),
  get_earnings_calendar: T('Checking earnings dates', 'Earnings dates', 'market'),
  get_econ_calendar: T('Checking economic dates', 'Economic dates', 'market'),
  get_company_filings: T('Reading company filings', 'Company filings', 'market'),
  find_places: T('Finding places', 'Places', 'place'),
  maps_lookup: T('Looking up a map', 'Map lookup', 'place'),
  show_map: T('Drawing a map', 'Map', 'place'),
  get_directions: T('Working out the route', 'Directions', 'place'),
  transit_departures: T('Checking departures', 'Departures', 'place'),
  space_launches: T('Checking rocket launches', 'Rocket launches', 'calendar'),
  sky_tonight: T('Working out the night sky', 'Sky tonight', 'weather'),
  sports_matches: T('Checking matches', 'Matches', 'calendar'),
  film_lookup: T('Looking up the film', 'Film', 'media'),
  tv_show: T('Looking up the series', 'Series', 'media'),
  search_books: T('Looking for books', 'Books', 'media'),
  find_products: T('Comparing products', 'Products', 'market'),
  check_recalls: T('Checking official recall lists', 'Recall check', 'web'),
  check_claim: T('Looking for evidence', 'Evidence board', 'web'),
  read_medicine_label: T('Reading the official label', 'Medicine leaflet', 'web'),
  compare_cars: T('Comparing cars', 'Cars', 'web'),
  rent_or_buy: T('Working out rent or buy', 'Rent or buy', 'market'),
  find_game_deals: T('Checking game prices', 'Game deals', 'market'),
  show_reading_shelf: T('Opening your shelf', 'Reading shelf', 'media'),
  cook_along: T('Setting up the recipe', 'Recipe', 'page'),
  find_recipe: T('Looking for recipes', 'Recipes', 'web'),
  find_cocktail: T('Looking for drink recipes', 'Drink recipes', 'web'),
  plan_trip: T('Planning the trip', 'Trip plan', 'trip'),
  plan_day: T('Checking the day', 'Day plan', 'trip'),
  // The parts of a plan, each a step of its own while they run at the same time (server/src/ai/trip/jobs).
  trip_flights: T('Checking flights', 'Flights', 'trip'),
  trip_ground: T('Finding trains, buses and rides', 'Trains, buses and rides', 'trip'),
  trip_stays: T('Reading hotel reviews', 'Stays', 'place'),
  trip_food: T('Finding food that fits you', 'Food', 'place'),
  trip_sights: T('Finding what to see', 'Sights', 'place'),
  trip_climate: T('Reading 20 years of weather', 'Past weather', 'weather'),
  trip_photos: T('Finding photos', 'Photos', 'image'),
  trip_entry: T('Checking entry rules', 'Entry rules', 'page'),
  trip_calendar: T('Checking holidays and events', 'Holidays and events', 'calendar'),
  trip_money: T('Checking money and prices', 'Money', 'market'),
  trip_news: T('Reading the local news', 'Local news', 'news'),
  trip_phrase: T('Writing a food card in their language', 'Food card', 'page'),
  get_flight_status: T('Checking the flight', 'Flight status', 'trip'),
  search_flights: T('Looking for flights', 'Flights', 'trip'),
  render_trip_budget: T('Adding up the trip', 'Trip budget', 'trip'),
  image_search: T('Finding pictures', 'Pictures', 'image'),
  generate_image: T('Drawing a picture', 'Picture', 'image'),
  video_search: T('Finding videos', 'Videos', 'media'),
  run_python: T('Running code', 'Code', 'code'),
  analyze_data: T('Working through the data', 'Data', 'chart'),
  render_chart: T('Drawing a chart', 'Chart', 'chart'),
  render_table: T('Laying out a table', 'Table', 'chart'),
  render_ui: T('Laying out the answer', 'Layout', 'board'),
  render_react: T('Building a component', 'Component', 'code'),
  build_3d_design: T('Building the 3D design', '3D design', 'tool'),
  generate_document: T('Writing a document', 'Document', 'file'),
  deck_create: T('Drafting slides', 'Slides', 'file'),
  calendar_agenda: T('Reading your calendar', 'Calendar', 'calendar'),
  calendar_find_free_time: T('Looking for free time', 'Free time', 'calendar'),
  calendar_create_event: T('Drafting an event', 'Event draft', 'calendar'),
  calendar_create_events: T('Drafting events', 'Event drafts', 'calendar'),
  calendar_update_event: T('Drafting a change to an event', 'Event change', 'calendar'),
  calendar_delete_event: T('Finding the event', 'Event', 'calendar'),
  calendar_rsvp: T('Finding the invitation', 'Invitation', 'calendar'),
  gmail_search: T('Searching your mail', 'Mail search', 'mail'),
  gmail_inbox: T('Reading your inbox', 'Inbox', 'mail'),
  gmail_unread: T('Checking unread mail', 'Unread mail', 'mail'),
  gmail_compose: T('Drafting an email', 'Email draft', 'mail'),
  email_draft: T('Drafting an email', 'Email draft', 'mail'),
  drive_search: T('Searching your files', 'File search', 'file'),
  sheets_read: T('Reading your sheet', 'Sheet', 'file'),
  connected_data_search: T('Searching your connected accounts', 'Connected accounts', 'connected'),
  nango_call_api: T('Reading a connected account', 'Connected account', 'connected'),
  pin_live_board: T('Building your board', 'Live board', 'board'),
  create_dashboard: T('Building a dashboard', 'Dashboard', 'board'),
  create_monitor: T('Setting up a watch', 'Watch', 'board'),
  create_widget_stack: T('Laying out widgets', 'Widgets', 'board'),
  comic_status: T('Checking your comic', 'Comic', 'page'),
  ask_user: T('Writing a question for you', 'Question', 'tool'),
  run_agent_swarm: T('Working with several agents', 'Agents', 'agents'),
  delegate: T('Working with several agents', 'Agents', 'agents'),
  deep_research: T('Researching', 'Research', 'web'),
  // The parts of a research run (server/src/ai/agents/liveSteps.ts).
  search_part: T('Searching the web', 'Web search', 'web'),
  read_sources: T('Reading the sources', 'Sources', 'page')
};

/** A tool this list does not know still reads as words, never as an id. */
export const toolWords = (tool: string): ToolWords => {
  const known = TOOLS[tool] ?? TOOLS[tool.replace(/_\d+$/, '')];
  if (known) return known;
  // One of several agents at work: "agent_news", and "agent_news_2" when it was sent out twice.
  const agent = /^agent_(.+?)(?:_\d+)?$/.exec(tool)?.[1].replace(/[_-]+/g, ' ');
  if (agent) return T(`Asking the ${agent} agent`, `${agent.charAt(0).toUpperCase()}${agent.slice(1)} agent`, 'agents');
  const plain = tool.replace(/^mcp_/, '').replace(/^(get|render|find|show|build|create|generate)_/, '').replace(/[_-]+/g, ' ').trim() || 'a tool';
  const name = plain.charAt(0).toUpperCase() + plain.slice(1);
  return T(`Using ${plain}`, name, 'tool');
};

const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** "Searching the web, 1 of 3" for one kind of tool, "Checking the weather and gathering news, and 2 more" for several. */
export const toolsLine = (steps: readonly AgentActivityStep[]): string => {
  const round = steps.length ? steps[steps.length - 1].round : undefined;
  const now = steps.filter((s) => s.round === round);
  const running = now.filter((s) => s.status === 'running');
  const shown = running.length ? running : now;
  if (!shown.length) return 'Using tools';
  const words = Array.from(new Set(shown.map((s) => toolWords(s.tool).doing)));
  if (words.length === 1) {
    const same = now.filter((s) => toolWords(s.tool).doing === words[0]);
    const settled = same.filter((s) => s.status !== 'running').length;
    return same.length > 1 ? `${words[0]}, ${Math.min(settled + 1, same.length)} of ${same.length}` : words[0];
  }
  const more = words.length - 2;
  return `${words[0]} and ${lowerFirst(words[1])}${more > 0 ? `, and ${more} more` : ''}`;
};

/** "web search (ferry times), a page (example.com) and 2 more": what an answer that stopped early had not looked up. */
export const openTaskWords = (tasks: readonly ChatOpenTask[]): string => {
  const named = tasks.slice(0, 3).map((t) => `${lowerFirst(toolWords(t.tool).name)}${t.query ? ` (${t.query})` : ''}`);
  const more = tasks.length - named.length;
  if (more > 0) return `${named.join(', ')} and ${more} more`;
  return named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}` : named[0] ?? '';
};

/** What a `status` event changes on a running answer. `nameFor` names a model the event leaves unnamed. */
export const livePatchOf = (e: ChatStatusEvent, nameFor: (id: string | undefined) => string | undefined = () => undefined): Partial<TurnLive> => ({
  phase: e.phase,
  ...(e.model ? { model: e.model, modelName: e.modelName || nameFor(e.model) } : {}),
  ...(e.phase === 'asking' || e.phase === 'switching' ? { expectedMs: e.expectedMs } : {}),
  ...(e.coldStart !== undefined ? { coldStart: e.coldStart } : {}),
  ...(e.tools ? { tools: e.tools } : {}),
  ...(e.phase === 'switching' ? { fromName: e.fromName || nameFor(e.from), reason: e.reason } : {}),
  ...(e.phase === 'writing' ? { fromName: undefined, reason: undefined } : {})
});

/** "Grok 3 Mini was too busy": the reason another model took over. */
export const switchWords = (from: string | undefined, reason: ChatFailureCode | undefined): string =>
  `${from || 'The first model'} ${MISSED_WORDS[reason ?? 'UNKNOWN']}`;

export interface TurnStage {
  /** Changes when the stage does, and only then (the announcer speaks it). */
  key: string;
  /** What is happening now. */
  text: string;
  /** The model's latest thought, shown after the words. */
  thought?: string;
  /** Whole seconds since the answer was asked for, once it is worth showing. */
  seconds: number | null;
  /** Longer than usual, and what usual is when it is known. */
  slow: { usualMs?: number } | null;
}

/** The last non-empty line of a streaming reasoning trace, trimmed for one line. */
export const latestThought = (reasoning?: string): string => {
  const lines = (reasoning || '').slice(-2_000).split('\n').map((l) => l.replace(/[*_#\x60>]+/g, '').trim()).filter(Boolean);
  const last = lines[lines.length - 1] || '';
  return last.length > 140 ? `…${last.slice(-140)}` : last;
};

export const deriveTurnStage = (
  live: TurnLive,
  turn: { reasoning?: string; steps?: readonly AgentActivityStep[] },
  now: number
): TurnStage => {
  const total = Math.max(0, now - live.startedAt);
  const inPhase = Math.max(0, now - live.phaseAt);
  const seconds = total >= CLOCK_AFTER_MS ? Math.floor(total / 1000) : null;
  const who = live.modelName;
  const stage = (key: string, text: string, slow: TurnStage['slow'] = null, thought?: string): TurnStage => ({
    key, text, seconds, slow, ...(thought ? { thought } : {})
  });
  if (live.answerDone) return stage('finishing', 'Finishing up');
  // The connection first: whatever the answer was doing, this is what the person is waiting for.
  if (live.link === 'starting') return stage('starting', 'Starting the server. Your message is sent as soon as it is up');
  if (live.link === 'offline') return stage('offline', 'You are offline. Your answer is picked up when you are back');
  if (live.link === 'reconnecting') return stage('reconnecting', 'The connection dropped. Picking up your answer');
  switch (live.phase) {
    case 'preparing':
      if (live.coldStart) return stage('starting', 'The server was asleep. Starting it, this takes a few seconds');
      if (!live.accepted && total >= STARTING_AFTER_MS) return stage('starting', 'Starting the server, this can take a few seconds');
      return stage('preparing', 'Getting ready');
    case 'switching':
      return stage(`switch:${live.model ?? ''}`, `${switchWords(live.fromName, live.reason)}. ${who ? `Using ${who}` : 'Using another model'}`);
    case 'asking': {
      const limit = live.expectedMs ? Math.max(live.expectedMs * 1.5, SLOW_FLOOR_MS) : SLOW_WITHOUT_USUAL_MS;
      const slow = inPhase > limit ? { ...(live.expectedMs ? { usualMs: live.expectedMs } : {}) } : null;
      // Known to be slow before it starts: said at once, not after the wait.
      const known = live.expectedMs && live.expectedMs >= MODEL_HEALTH_RULES.slowMs ? `, slow right now, usually starts in ${aboutDuration(live.expectedMs)}` : '';
      const asking = `${who ? `Asking ${who}` : 'Asking the model'}${known}`;
      const text = live.fromName ? `${switchWords(live.fromName, live.reason)}. ${asking}` : asking;
      return stage(`asking:${live.model ?? ''}`, text, slow);
    }
    case 'thinking': {
      const thought = latestThought(turn.reasoning);
      return stage('thinking', who ? `${who} is thinking` : 'Thinking', inPhase > SLOW_THINKING_MS ? {} : null, thought || undefined);
    }
    case 'tools': {
      const steps = turn.steps ?? [];
      const text = steps.length
        ? toolsLine(steps)
        : toolsLine((live.tools ?? []).map((tool) => ({ tool, status: 'running' as const })));
      return stage(`tools:${text}`, text, inPhase > SLOW_TOOL_MS ? {} : null);
    }
    default:
      return stage('writing', who ? `${who} is writing` : 'Writing the answer');
  }
};

/** "about 3 s", "about 1.2 s", "about 2 min". */
export const aboutDuration = (ms: number): string => {
  if (ms < 950) return 'under 1 s';
  if (ms < 9_500) {
    const s = ms / 1000;
    return `about ${s < 3 ? (Math.round(s * 10) / 10).toString() : Math.round(s)} s`;
  }
  if (ms < 90_000) return `about ${Math.round(ms / 1000)} s`;
  return `about ${Math.round(ms / 60_000)} min`;
};

/** A finished answer's time: "0.8 s", "12 s", "1 min 4 s". */
export const answerTime = (ms: number): string => {
  if (ms < 9_950) return `${(ms / 1000).toFixed(1).replace(/\.0$/, '')} s`;
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
};

/** One line of the finished answer's step list. */
export interface ReceiptStep {
  words: ToolWords;
  query?: string;
  /** What came back, or why it failed. */
  result?: string;
  state: 'running' | 'done' | 'failed';
  /** The tries behind this one line, when it took more than one. */
  tries?: number;
}

type ToolStep = ReceiptStep & { tool: string };

/**
 * A try that failed and was made again is one line with the later one: "Code, worked on try 3". Only a script
 * (it is rewritten between tries), or the very same lookup: a price that failed for one name stays on the list when the
 * price of another came through.
 */
const foldTries = (steps: readonly ToolStep[]): ReceiptStep[] => {
  const out: (ReceiptStep | null)[] = [];
  const failedAt = new Map<string, number>();
  for (const { tool, ...step } of steps) {
    const key = tool === 'run_python' ? tool : step.query ? `${tool} ${step.query.trim().toLowerCase()}` : null;
    const before = key === null ? undefined : failedAt.get(key);
    if (before !== undefined) {
      step.tries = (out[before]?.tries ?? 1) + 1;
      out[before] = null;
    }
    if (key !== null) {
      if (step.state === 'failed') failedAt.set(key, out.length);
      else failedAt.delete(key);
    }
    out.push(step);
  }
  return out.filter((step): step is ReceiptStep => step !== null);
};

export const receiptStepsOf = (events: readonly ChatToolEvent[] | undefined): ReceiptStep[] =>
  foldTries((events || []).map((e) => ({
    tool: e.tool,
    words: toolWords(e.tool),
    ...(e.query ? { query: e.query } : {}),
    ...(e.summary ? { result: e.summary } : {}),
    state: e.ok ? 'done' as const : 'failed' as const
  })));

export const liveStepsOf = (steps: readonly AgentActivityStep[] | undefined): ReceiptStep[] =>
  foldTries((steps || []).map((s) => ({
    tool: s.tool,
    words: toolWords(s.tool),
    ...(s.query ? { query: s.query } : {}),
    ...(s.status !== 'running' && s.summary ? { result: s.summary } : {}),
    state: s.status === 'error' ? 'failed' as const : s.status === 'running' ? 'running' as const : 'done' as const
  })));

/** The notices still worth showing: a script's error is not, once a later run of it worked. */
export const openNotices = (notices: readonly CapabilityNotice[] | undefined, events: readonly ChatToolEvent[] | undefined): CapabilityNotice[] => {
  const lastRun = (events || []).filter((e) => e.tool === 'run_python').pop();
  return (notices || []).filter((n) => !(n.tool === 'run_python' && n.level === 'error' && lastRun?.ok));
};

/**
 * The attempt whose words are on screen: the one that answered, or, of an answer that ended early, the last model asked.
 * Undefined when nobody wrote it (`partial`: only what was found is there).
 */
export const writerOf = (turn: Pick<ChatTurn, 'attempts'> & Partial<Pick<ChatTurn, 'content' | 'partial'>>): ChatAttempt | undefined =>
  turn.attempts?.find((a) => a.ok) ?? (turn.content?.trim() && !turn.partial ? turn.attempts?.[turn.attempts.length - 1] : undefined);

/** Who wrote the shown answer, under the name the person saw while it was being written ('' when not known). */
export const answeredBy = (turn: Pick<ChatTurn, 'model' | 'attempts'> & Partial<Pick<ChatTurn, 'content' | 'partial'>>): string => {
  const named = writerOf(turn)?.modelName;
  return named || (turn.model ? prettyModelLabel(turn.model) : '');
};
