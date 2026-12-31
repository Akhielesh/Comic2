import type { RecipeCardArtifact, RecipeParameterView } from '../../../apiTypes';
import type { IconName } from '../../icons';

// Words for a saved job: what it asks, what it does on the way, and how it is started again from the chat. No name of a
// tool, no placeholder and no tag of the instructions ever reaches the person.

/** "travel_dates" as a person reads it: "Travel dates". A length kept in seconds says so: "Interval, in seconds". */
export const nameOf = (key: string): string => {
  const words = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase().replace(/ (?:secs?|seconds)$/, ', in seconds');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
/** One of the choices of a question, as it was written: "co-op" stays "Co-op". */
export const choiceName = (option: string): string => {
  const words = option.replace(/_+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What to type in a field that stands alone: the first words of its description ("Where to go"), else its name. */
export const hintOf = (p: Pick<RecipeParameterView, 'key' | 'description'>): string => {
  const first = (p.description ?? '').split(/,? e\.g\. |\. /)[0].replace(/\.$/, '').trim();
  return first && first.length <= 40 ? first : nameOf(p.key);
};

/** What each tool does, as part of "It …". Tools with one meaning share a line. The tools of the chat are all here. */
const DOES: ReadonlyArray<readonly [icon: IconName, say: string, tools: string]> = [
  ['search', 'searches the web', 'web_search wiki_lookup search_part deep_research'],
  ['file-text', 'opens pages', 'read_url read_page read_sources'],
  ['newspaper', 'reads the news', 'get_news hacker_news'],
  ['cloud-sun', 'looks up the weather', 'get_weather'],
  ['chart-line', 'looks up market prices', 'get_stock compare_stocks crypto_price get_ticker_tape build_portfolio build_finance_terminal get_market_sentiment get_funding_rates get_stablecoins get_cot_positioning'],
  ['exchange', 'looks up exchange rates', 'exchange_rate convert_currency'],
  ['bank', 'looks up interest rates, prices and debt', 'get_yield_curve show_macro_tiles get_national_debt render_central_banks'],
  ['calendar', 'looks up when results and figures come out', 'get_econ_calendar get_earnings_calendar'],
  ['vote', 'looks up what people bet on', 'get_predictions'],
  ['receipt', 'reads company reports', 'get_company_filings'],
  ['bag', 'compares products', 'find_products'],
  ['shield-check', 'checks official recall lists', 'check_recalls'],
  ['car', 'compares cars', 'compare_cars'],
  ['home', 'compares renting and buying', 'rent_or_buy'],
  ['gamepad', 'looks up game prices', 'find_game_deals'],
  ['fact-check', 'looks for evidence', 'check_claim'],
  ['pill', 'reads medicine labels', 'read_medicine_label'],
  ['pin', 'looks up places', 'find_places maps_lookup'],
  ['map', 'draws a map', 'show_map'],
  ['route', 'looks up the way', 'get_directions'],
  ['plane', 'looks up flights', 'get_flight_status search_flights'],
  ['luggage', 'plans a trip', 'plan_trip plan_day'],
  ['luggage', 'makes cards for a trip', 'render_boarding_pass render_packing_list render_trip_countdown render_trip_budget render_cheatsheet render_loyalty_wallet'],
  ['train', 'looks up departures', 'transit_departures'],
  ['clock', 'looks up the time in other places', 'world_time render_world_clocks'],
  ['sunrise', 'looks up sunrise and sunset', 'sun_times'],
  ['calendar', 'looks up public holidays', 'public_holidays'],
  ['globe', 'looks up facts about countries and addresses', 'country_info zip_lookup ip_lookup'],
  ['books', 'looks for books', 'search_books show_reading_shelf'],
  ['file-text', 'looks for research papers', 'search_papers'],
  ['text', 'looks up words', 'define_word word_assoc'],
  ['person', 'looks up first names', 'predict_name'],
  ['planet', 'looks at the night sky', 'sky_tonight iss_location'],
  ['rocket', 'looks up rocket launches', 'space_launches'],
  ['activity', 'looks up earthquakes', 'earthquakes'],
  ['chef-hat', 'looks for recipes', 'find_recipe find_cocktail'],
  ['pot', 'sets up a recipe to cook from', 'cook_along'],
  ['film', 'looks up films and series', 'film_lookup tv_show anime_info'],
  ['gamepad', 'looks up Pokémon', 'pokemon_info'],
  ['gamepad', 'opens a game', 'play_game'],
  ['whistle', 'looks up matches', 'sports_matches'],
  ['idea', 'looks for a joke or an odd fact', 'random_joke random_advice useless_fact'],
  ['image', 'looks for pictures', 'image_search nasa_apod'],
  ['image', 'draws pictures', 'generate_image offer_picture'],
  ['image', 'changes pictures into other files', 'convert_image'],
  ['video', 'looks for videos', 'video_search check_video'],
  ['video', 'makes a video', 'render_video'],
  ['chart-bar', 'draws tables and charts', 'render_chart render_table render_heatmap show_metrics render_pnl_calendar create_dashboard'],
  ['grid', 'lays out the answer in cards', 'render_ui render_live_template create_widget_stack'],
  ['cube', 'builds a 3D model', 'build_3d_design'],
  ['sum', 'works through figures', 'analyze_data transform_data convert_data'],
  ['graduation', 'makes quizzes and cards', 'generate_quiz generate_flashcards trivia_questions'],
  ['graduation', 'sets up a course', 'create_learning_path'],
  ['code', 'sets up coding practice', 'sql_exercise code_exercise'],
  ['code', 'runs a small program', 'run_python'],
  ['code', 'builds a small app', 'render_react'],
  ['code', 'reads and reviews code', 'fetch_github_pr render_code_review'],
  ['code', 'looks up code projects', 'github_repo npm_package pypi_package'],
  ['open-out', 'gets a GitHub page ready for you', 'official_page'],
  ['qr-code', 'makes a QR code', 'qr_code'],
  ['file-text', 'writes documents', 'generate_document'],
  ['file-archive', 'makes files to download', 'generate_bundle'],
  ['file-slides', 'drafts slides', 'deck_create'],
  ['comic', 'drafts a comic', 'start_comic_idea'],
  ['comic', 'looks up your comics', 'comic_status'],
  ['target', 'sets up a goal to follow', 'create_goal_tracker'],
  ['list', 'lists what changed', 'render_whats_changed'],
  ['eye', 'keeps an eye on something', 'create_monitor'],
  ['board', 'sets up a board', 'pin_live_board'],
  ['mail', 'reads your mail', 'gmail_search gmail_inbox gmail_unread'],
  ['pencil', 'drafts a mail', 'gmail_compose email_draft'],
  ['calendar', 'reads your calendar', 'calendar_agenda calendar_find_free_time'],
  ['calendar-add', 'drafts changes to your calendar', 'calendar_create_event calendar_create_events calendar_update_event calendar_delete_event calendar_rsvp'],
  ['file', 'reads your files', 'drive_search sheets_read'],
  ['link', 'uses accounts you connected', 'connected_data_search nango_call_api nango_search_integrations nango_connect_integration'],
  ['people', 'works on several parts at once', 'run_agent_swarm delegate'],
  ['clipboard', 'uses your other saved jobs', 'run_recipe save_recipe']
];
const BY_TOOL = new Map(DOES.flatMap(([icon, say, tools]) => tools.split(' ').map((tool) => [tool, [icon, say] as const] as const)));
/** Not something a job does: it asks back when something is missing, which the card says anyway. */
const NOT_SAID = new Set(['ask_user']);
/** A tool that is not in the list, by the words in its name: one a person connected, or one of an older card. */
const LIKE: ReadonlyArray<readonly [RegExp, IconName, string]> = [
  [/^agent_/, 'people', 'works on several parts at once'],
  [/scholar|wiki|web/, 'search', 'searches the web'],
  [/page|fetch|read_url/, 'file-text', 'opens pages'],
  [/news|headline/, 'newspaper', 'reads the news'],
  [/weather/, 'cloud-sun', 'looks up the weather'],
  [/crypto|stock|market|finance|earnings/, 'chart-line', 'looks up market prices'],
  [/places|directions|geocode/, 'pin', 'looks up places'],
  [/flight|hotel|trip|travel/, 'plane', 'looks up travel'],
  [/chart|table|dashboard/, 'chart-bar', 'draws tables and charts'],
  [/product|shop/, 'bag', 'compares products']
];
export interface Use {
  icon: IconName;
  say: string;
  times: number;
  failed: number;
}
export const usesOf = (steps: ReadonlyArray<{ tool: string; times?: number; failed?: number }>): Use[] => {
  const out = new Map<string, Use>();
  for (const s of steps) {
    if (NOT_SAID.has(s.tool)) continue;
    const like = LIKE.find(([re]) => re.test(s.tool));
    const [icon, say]: readonly [IconName, string] = BY_TOOL.get(s.tool) ?? (like ? [like[1], like[2]] : ['settings', `uses ${nameOf(s.tool.replace(/^mcp_+/, '')).toLowerCase()}`]);
    const before = out.get(say);
    out.set(say, { icon, say, times: (before?.times ?? 0) + (s.times ?? 1), failed: (before?.failed ?? 0) + (s.failed ?? 0) });
  }
  return [...out.values()];
};

const PAST: Record<string, string> = {
  builds: 'built', changes: 'changed', checks: 'checked', compares: 'compared', drafts: 'drafted', draws: 'drew', gets: 'got', keeps: 'kept', lays: 'laid', lists: 'listed', looks: 'looked', makes: 'made',
  opens: 'opened', plans: 'planned', reads: 'read', runs: 'ran', searches: 'searched', sets: 'set', uses: 'used', works: 'worked', writes: 'wrote'
};
/** "searches the web", once it has: "searched the web". */
export const past = (say: string): string => say.replace(/^\w+/, (w) => PAST[w] ?? w).replace(' and reviews ', ' and reviewed ');

/** A piece of the instructions: words, or a blank by the name it has in the form. */
export interface ToldPart {
  text: string;
  blank?: true;
}
/**
 * The instructions as a person reads them. A blank shows its name, a part that only counts when something was filled in
 * says so, and the name of a tool is words: "web_search" reads “web search”.
 */
export const toldParts = (text: string): ToldPart[] => {
  const plain = (words: string) => words.replace(/(^|[^\w/.@])([a-z][a-z0-9]*(?:_[a-z0-9]+)+)(?![\w/])/g, (_all, before: string, name: string) => before + (BY_TOOL.has(name) || NOT_SAID.has(name) ? `“${name.replace(/_/g, ' ')}”` : name.replace(/_/g, ' ')));
  const parts = text.split(/(\{\{[^}]*\}\}|\{%[^%]*%\})/g).flatMap((part): ToldPart[] => {
    const blank = /^\{\{\s*([\w-]+)/.exec(part)?.[1];
    if (blank) return [{ text: nameOf(blank).toLowerCase(), blank: true }];
    if (!part.startsWith('{%')) return part && !part.startsWith('{{') ? [{ text: plain(part) }] : [];
    const only = /^\{%-?\s*if\s+([\w-]+)/.exec(part)?.[1];
    if (only) return [{ text: ' (if you give ' }, { text: nameOf(only).toLowerCase(), blank: true }, { text: ': ' }];
    return [{ text: /^\{%-?\s*else/.test(part) ? '; if not: ' : /^\{%-?\s*endif/.test(part) ? ')' : '' }];
  });
  // The instructions carry their own spaces: never two in a row where a part was put in.
  let last = ' ';
  return parts.flatMap((p) => {
    const words = /\s$/.test(last) ? p.text.replace(/^ +/, '') : p.text;
    if (words) last = words;
    return words ? [{ ...p, text: words }] : [];
  });
};
export const joined = (parts: readonly string[]): string => (parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

export type Values = Record<string, string>;
export const startValues = (params: readonly RecipeParameterView[]): Values => Object.fromEntries(params.map((p) => [p.key, p.default === undefined ? '' : String(p.default)]));
/** What it cannot run without and does not have yet. */
export const missingOf = (params: readonly RecipeParameterView[], values: Values): string[] => params.filter((p) => p.requirement === 'required' && !(values[p.key] ?? '').trim()).map((p) => nameOf(p.key).toLowerCase());
/** The message that starts it. The id is what the chat finds it by. */
export const runMessage = (recipe: Pick<RecipeCardArtifact, 'title' | 'slug' | 'id'>, values: ReadonlyArray<readonly [string, string]>): string => {
  const id = recipe.slug ?? recipe.id;
  const rows = values.filter(([, v]) => v.trim()).map(([k, v]) => `• ${nameOf(k)}: ${v.trim()}`);
  return [`Run my saved job “${recipe.title}”${id ? ` (${id})` : ''}.`, ...rows].join('\n');
};

/** Seconds as one says them: "40 seconds", "2 min 5 s". */
export const tookText = (seconds: number): string => (seconds < 90 ? `${seconds} second${seconds === 1 ? '' : 's'}` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ''}`);
