// Which tools ride on a turn. The menu is short (every spec is sent again on every call of the tool loop), so the order
// here decides what the model can do: what every answer may need first, then what this message asks for, then the rest.

import { CORE_ALWAYS_TOOLS, PLATFORM_ROLLOUT_TOOL_NAMES, ROUTABLE_TOOL_NAMES, scoreTools } from '../../../../toolCatalog.js';
import { ACCOUNTS, askedTools, officialPageAsked, personalReads, wantsReminder } from './intents.js';
import { videoRenderEnabled } from '../tools/videoRender.js';
import { nangoEnabled } from '../tools/nango.js';
import { LIVE_BOARD_INTENT, LIVE_BOARD_TOOL_NAME } from '../tools/liveBoard.js';
import { PLAN_TRIP_TOOL_NAME } from '../trip/args.js';
import { TRIP_TOOLKIT } from '../trip/tripGuidance.js';
import { youtubeVideoIdsIn } from '../../../../shared/videoUrl.js';
import { DESIGN3D_TOOL_NAME } from '../../../../shared/design3d/index.js';

/** The tools the study guidance names: practice, a guide, a pack to keep, a picture of the thing. */
export const STUDY_TOOLS = ['generate_quiz', 'generate_flashcards', 'generate_document', 'generate_bundle', 'image_search'];
/** The planner and the tools its guidance names. */
export const TRIP_TOOLS: readonly string[] = [PLAN_TRIP_TOOL_NAME, ...TRIP_TOOLKIT];
/** Search and the page behind it: no turn loses them, whatever else is on the table. */
export const ALWAYS_KEPT = ['web_search', 'read_url'];

/** Tools that only read a linked account. Drafts (gmail_compose) and event cards need none and are not here. */
export const ACCOUNT_READ_TOOLS: ReadonlySet<string> = new Set([
  ...Object.values(ACCOUNTS).flatMap((a) => a.reads),
  'maps_lookup',
  'connected_data_search'
]);
/** Which linked account a read tool needs. */
export const ACCOUNT_OF_TOOL: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(ACCOUNTS).flatMap(([id, a]) => a.reads.map((t) => [t, id]))),
  maps_lookup: 'google_maps'
};

/**
 * Tools that need something this server may not have, and whether it is there. A tool that could only answer "not set
 * up" never takes a place on the menu. Tools with a useful answer without their key (a fare link, a flight page) are
 * not listed.
 */
const NEEDS: Record<string, () => boolean> = {
  render_video: videoRenderEnabled,
  nango_search_integrations: nangoEnabled,
  nango_connect_integration: nangoEnabled,
  nango_call_api: nangoEnabled
};
export const toolRunnable = (name: string): boolean => NEEDS[name]?.() ?? true;

/** Tools about something people come back to. */
const BOARD_TOPICS = new Set(['get_stock', 'compare_stocks', 'crypto_price', 'build_portfolio', 'get_flight_status', 'get_directions']);

/** Tools that only make sense with something in the message. */
const TIED_TO_MESSAGE: Record<string, (text: string) => boolean> = {
  check_video: (text) => youtubeVideoIdsIn(text).length > 0,
  official_page: (text) => officialPageAsked(text) !== null
};

export interface ToolsetInput {
  /** The words the tools are chosen for (followUp.ts: the message, plus what it answers). */
  text: string;
  max: number;
  /** Connector ids linked to this person. Empty when connected accounts are kept out of this turn. */
  linked: readonly string[];
  /** Linked accounts' tools in the order they take free places. */
  linkedTools: readonly string[];
  study?: boolean;
  trip?: boolean;
  /** Not surely about a trip, but it may be (tripTurn.ts mayBeTripTurn): the planner is on the table, the model decides. */
  mayBeTrip?: boolean;
  /** Files came with the message. */
  files?: boolean;
  /** The page saves the boards it is given. An older tab would hear of a board and have none. */
  savesBoards?: boolean;
  platformDrafts?: boolean;
  /**
   * build_3d_design. 'turn': the chat shows a design or the message asks for one, so the tool is on the table even when no
   * word matches ("make the arms longer"). 'offered': a candidate like any other. 'off' (the default): this person has none.
   */
  design3d?: 'off' | 'offered' | 'turn';
}

/**
 * The menu for one turn, best first, never more than `max`:
 * 1. what is always kept: search and reading a page, and what this kind of turn cannot do without;
 * 2. the accounts the message asks about;
 * 3. what the trip or study guidance names;
 * 4. tools whose words match the message;
 * 5. one search over all linked accounts, then the everyday tools;
 * 6. the linked accounts' own readers, while places are free.
 */
export const composeToolset = (input: ToolsetInput): string[] => {
  const { text, max, linked } = input;
  const candidates = new Set([...ROUTABLE_TOOL_NAMES, ...(input.platformDrafts ? PLATFORM_ROLLOUT_TOOL_NAMES : [])]);
  const follow = LIVE_BOARD_INTENT.test(text);
  const mayRun = (name: string): boolean => {
    if (!candidates.has(name) || !toolRunnable(name)) return false;
    if (name === DESIGN3D_TOOL_NAME && (input.design3d ?? 'off') === 'off') return false;
    if (name === LIVE_BOARD_TOOL_NAME && (!input.savesBoards || (input.trip && !follow))) return false;
    if (TIED_TO_MESSAGE[name] && !TIED_TO_MESSAGE[name](text)) return false;
    if (name === 'connected_data_search') return linked.length > 0;
    const account = ACCOUNT_OF_TOOL[name];
    return !account || linked.includes(account);
  };
  const matched = [...askedTools(text), ...scoreTools(text, [...candidates]).map((s) => s.name)];
  // A board is there whenever the turn is about something worth following; the model decides whether to pin one. A trip
  // has a board of its own, so a trip turn gets one only when they ask to follow something.
  const board = follow || (!input.trip && matched.some((n) => BOARD_TOPICS.has(n)));
  const reserved = [
    ...ALWAYS_KEPT,
    ...(input.files ? ['run_python'] : []),
    ...(input.design3d === 'turn' ? [DESIGN3D_TOOL_NAME] : []),
    ...Object.keys(TIED_TO_MESSAGE),
    ...(board ? [LIVE_BOARD_TOOL_NAME] : [])
  ];
  const asked = [...personalReads(text).flatMap((p) => p.tools), ...(wantsReminder(text) ? ['calendar_create_events'] : [])];
  const intent = [...(input.trip ? TRIP_TOOLS : input.mayBeTrip ? [PLAN_TRIP_TOOL_NAME] : []), ...(input.study ? STUDY_TOOLS : [])];
  const order = [...reserved, ...asked, ...intent, ...matched, 'connected_data_search', ...CORE_ALWAYS_TOOLS, ...input.linkedTools];
  const picked: string[] = [];
  for (const name of order) {
    if (picked.length >= max) break;
    if (!picked.includes(name) && mayRun(name)) picked.push(name);
  }
  return picked;
};
