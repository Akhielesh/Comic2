// When a picture an answer brings from the web waits for a press, in one place.
//
// A picture's address tells its site whatever is written in it, as soon as it is loaded. So a picture that an answer
// names waits when words from outside the chat may have been at hand while it was written: a file, a connected account
// (mail, calendar, drive, sheets), or a page of the web. It holds from the turn that read them on, for their words stay
// in the chat; what was answered before is as it was. The cards load their own pictures (they are no part of the words),
// and a picture that a tool found and the page shows anyway loads in the words too.
import { createContext } from 'react';
import type { ChatArtifact, ImageResultsArtifact } from '../../../apiTypes';
import type { ChatTurn, ChatTurnVariant } from '../../../services/chatStorage';
import { turnCarriesConnectorData } from '../connectorPrivacy';

export interface PictureRule {
  /** A picture from the web waits for a press. */
  waits: boolean;
  /** Addresses that a tool of this chat brought back as pictures: they load. */
  found: ReadonlySet<string>;
}
const LOADS: PictureRule = { waits: false, found: new Set() };
export const PictureRuleContext = createContext<PictureRule>(LOADS);

/**
 * Tools that answer with figures, or that draw what the answer says already: nobody else's sentences come with them. A
 * tool that is not here (a search, a page, the news, a tool server, one that is new) may bring some.
 */
const FIGURES = new Set([
  'get_weather', 'get_stock', 'compare_stocks', 'crypto_price', 'exchange_rate', 'convert_currency', 'get_ticker_tape', 'build_finance_terminal', 'build_portfolio',
  'get_market_sentiment', 'get_yield_curve', 'show_macro_tiles', 'get_econ_calendar', 'get_earnings_calendar', 'get_national_debt', 'get_funding_rates', 'get_stablecoins',
  'get_cot_positioning', 'public_holidays', 'sun_times', 'world_time', 'sky_tonight', 'iss_location', 'earthquakes', 'zip_lookup', 'transit_departures',
  'show_map', 'get_directions', 'show_metrics', 'ask_user', 'sql_exercise', 'code_exercise', 'build_3d_design', 'play_game', 'qr_code', 'offer_picture', 'deck_create',
  'email_draft', 'start_comic_idea'
]);
const DRAWS = /^(?:render|create|generate)_/;
const bringsWords = (tool: unknown): boolean => typeof tool === 'string' && !FIGURES.has(tool) && !DRAWS.test(tool);

type Answer = Pick<ChatTurnVariant, 'toolEvents' | 'citations' | 'connectorData' | 'artifacts' | 'images'> & Pick<ChatTurn, 'activity'>;

const answerRead = (a: Answer): boolean =>
  a.connectorData === true ||
  (a.toolEvents ?? []).some((e) => bringsWords(e?.tool)) ||
  (a.activity ?? []).some((s) => bringsWords(s?.tool)) ||
  // The model's own search of the web leaves its sources and no step.
  (!a.toolEvents?.length && Boolean(a.citations?.length));

/** Words from outside the chat came with this turn: what was attached, or what its answer (any version) looked up. */
export const readsOutside = (turn: ChatTurn): boolean =>
  turnCarriesConnectorData(turn) ||
  turn.pendingAnswer?.connectorPrivacy === true ||
  (turn.attachments ?? []).some((a) => a.library || a.file || a.kind === 'document') ||
  (turn.role === 'assistant' && [turn, ...(turn.variants ?? [])].some(answerRead));

const picturesOf = (cards: readonly ChatArtifact[] | undefined): ImageResultsArtifact['images'] =>
  (cards ?? []).flatMap((c) => (c.type === 'image_results' ? ((c.data as Partial<ImageResultsArtifact> | undefined)?.images ?? []) : []));
const foundBy = (turn: ChatTurn): string[] =>
  turn.role === 'assistant'
    ? [turn, ...(turn.variants ?? [])].flatMap((a) => [...(a.images ?? []), ...picturesOf(a.artifacts)]).flatMap((p) => [p?.url, p?.thumbnail]).filter((url): url is string => Boolean(url))
    : [];

/** The same rule object for the same turns: the thread draws again only what changed. */
const known = new WeakMap<ChatTurn, { before: PictureRule; rule: PictureRule }>();

/** The rule from this turn on, given the one before it. */
export const withTurn = (before: PictureRule, turn: ChatTurn): PictureRule => {
  const had = known.get(turn);
  if (had?.before === before) return had.rule;
  const found = foundBy(turn).filter((url) => !before.found.has(url));
  const waits = before.waits || readsOutside(turn);
  const rule = waits === before.waits && !found.length ? before : { waits, found: found.length ? new Set([...before.found, ...found]) : before.found };
  known.set(turn, { before, rule });
  return rule;
};

/** For each turn, the rule its own words begin with (`withTurn` adds the turn), and the rule of the whole chat last. */
export const pictureRules = (turns: readonly ChatTurn[]): PictureRule[] => {
  const rules = [LOADS];
  for (const turn of turns) rules.push(withTurn(rules[rules.length - 1], turn));
  return rules;
};
export const pictureRuleOf = (turns: readonly ChatTurn[]): PictureRule => turns.reduce(withTurn, LOADS);
