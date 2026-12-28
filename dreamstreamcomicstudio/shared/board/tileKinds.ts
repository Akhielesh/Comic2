// The tiles that hold the person's own data, in words the command bar and the planner both understand:
// which view a phrase means, how big each tile starts, and which tiles must never send their contents.
import type { BoardTile, NewTile, TileSize } from './types.js';
import type { DatasetKind } from './data/types.js';

export interface PersonalView {
  label: string;
  size: TileSize;
}

export interface PersonalTileKind {
  /** What a person calls it: "Money". */
  label: string;
  /** The dataset it reads; absent for a connected-account tile. */
  dataset?: DatasetKind;
  defaultView?: string;
  views: Record<string, PersonalView>;
}

export const PERSONAL_TILE_KINDS: Record<string, PersonalTileKind> = {
  my_money: {
    label: 'Money',
    dataset: 'ledger',
    defaultView: 'month',
    views: {
      month: { label: 'Spending this month', size: 'l' },
      categories: { label: 'Spending by category', size: 'm' },
      recurring: { label: 'Recurring charges', size: 'm' },
      upcoming: { label: 'Upcoming bills', size: 'm' },
      activity: { label: 'Transactions', size: 'l' }
    }
  },
  my_trip: {
    label: 'Trip',
    dataset: 'trip',
    defaultView: 'today',
    views: {
      today: { label: 'Trip today', size: 'l' },
      timeline: { label: 'Itinerary', size: 'l' },
      bookings: { label: 'Bookings', size: 'm' },
      packing: { label: 'Packing list', size: 'm' },
      budget: { label: 'Trip budget', size: 'm' },
      countdown: { label: 'Trip countdown', size: 's' }
    }
  },
  my_holdings: {
    label: 'Holdings',
    dataset: 'holdings',
    defaultView: 'summary',
    views: { summary: { label: 'My holdings', size: 'm' }, lots: { label: 'Holdings by lot', size: 'l' } }
  },
  my_kitchen: {
    label: 'Kitchen',
    dataset: 'kitchen',
    defaultView: 'week',
    views: {
      week: { label: 'Meal plan', size: 'l' },
      recipe: { label: 'Recipe', size: 'l' },
      shopping: { label: 'Shopping list', size: 'm' }
    }
  },
  my_study: {
    label: 'Study',
    dataset: 'study',
    defaultView: 'next',
    views: {
      next: { label: 'Next up', size: 'm' },
      deadlines: { label: 'Deadlines', size: 'm' },
      cards: { label: 'Flashcards', size: 'l' },
      week: { label: 'Study week', size: 'm' }
    }
  },
  my_habits: {
    label: 'Habits',
    dataset: 'habits',
    defaultView: 'today',
    views: {
      today: { label: 'Habits today', size: 'm' },
      streaks: { label: 'Streaks', size: 'm' },
      trend: { label: 'Trend', size: 'm' }
    }
  },
  my_pad: {
    label: 'Notes',
    dataset: 'pad',
    defaultView: 'note',
    views: {
      note: { label: 'Note', size: 'm' },
      checklist: { label: 'Checklist', size: 'm' },
      countdown: { label: 'Countdown', size: 's' }
    }
  },
  important_mail: { label: 'Important email', views: {} }
};

export const isPersonalTool = (tool: string): boolean => Object.prototype.hasOwnProperty.call(PERSONAL_TILE_KINDS, tool);

/** A personal tile ready to add. An unknown view falls back to the kind's first one. */
export const personalTile = (tool: string, view?: string, extra?: { label?: string; args?: Record<string, unknown>; why?: string }): NewTile => {
  const kind = PERSONAL_TILE_KINDS[tool];
  const v = view && kind.views[view] ? view : kind.defaultView;
  const size = (v && kind.views[v]?.size) || 'l';
  return {
    tool,
    args: { ...(extra?.args ?? {}) },
    label: extra?.label || (v && kind.views[v]?.label) || kind.label,
    density: size === 'l' || size === 'xl' ? 'detailed' : 'compact',
    size,
    ...(v ? { view: v } : {}),
    ...(extra?.why ? { why: extra.why } : {})
  };
};

/** Phrases for the person's own data, most specific first. `view` undefined = the kind's first view. */
const PERSONAL_PHRASES: { re: RegExp; tool: string; view?: string }[] = [
  { re: /\b(important|urgent|priority)\s+(e-?mails?|mails?|messages?|inbox)\b|\b(e-?mails?|mails?|messages?)\s+that\s+(matter|need|are\s+important)/, tool: 'important_mail' },
  { re: /\bpacking(\s+(list|checklist))?\b|\bwhat\s+to\s+pack\b/, tool: 'my_trip', view: 'packing' },
  { re: /\b(trip|travel|holiday|vacation)\s+(budget|spending|costs?)\b/, tool: 'my_trip', view: 'budget' },
  { re: /\b(trip|travel|holiday|vacation)\s+countdown\b|\bcountdown\s+to\s+(my|our|the)\s+(trip|holiday|vacation)\b/, tool: 'my_trip', view: 'countdown' },
  { re: /\bcount\s*-?\s*down\b/, tool: 'my_pad', view: 'countdown' },
  { re: /\b(bookings?|reservations?|confirmations?)\b/, tool: 'my_trip', view: 'bookings' },
  { re: /\bitinerary\b|\b(trip|travel)\s+(plan|timeline|schedule)\b/, tool: 'my_trip', view: 'timeline' },
  { re: /\b(my|our)\s+(trip|travel|travels|holiday|vacation)\b/, tool: 'my_trip', view: 'today' },
  { re: /\b(subscriptions?|recurring\s+(charges?|payments?))\b/, tool: 'my_money', view: 'recurring' },
  { re: /\b(upcoming\s+)?bills?\b(?!\s*(gates|clinton|nye|maher|murray))/, tool: 'my_money', view: 'upcoming' },
  { re: /\b(transactions?|my\s+purchases|bank\s+(activity|statement))\b/, tool: 'my_money', view: 'activity' },
  { re: /\bspending\s+(by|per)\s+categor|\bspending\s+categor/, tool: 'my_money', view: 'categories' },
  { re: /\b(my|our|monthly|household|personal|family)\s+(\w+\s+)?(budget|spending|expenses?|money|finances|outgoings)\b|^(budget|budgets|spending|expenses|expense\s+tracker|budget\s+tracker|spending\s+tracker|money|finances|personal\s+finance)$/, tool: 'my_money', view: 'month' },
  { re: /\b(my|our)\s+(holdings?|portfolio|investments?|shares|stocks|positions)\b|^holdings$/, tool: 'my_holdings', view: 'summary' },
  { re: /\b(shopping|grocery|groceries)\s+list\b|^(my\s+)?(groceries|shopping)$/, tool: 'my_kitchen', view: 'shopping' },
  { re: /\b(meal|meals|dinner|lunch|weekly)\s+(plan|planner|planning|menu)\b|\bmy\s+(meals|cooking|kitchen)\b|\bplan\s+(my\s+|our\s+)?(meals|dinners)\b|^(meals|kitchen)$/, tool: 'my_kitchen', view: 'week' },
  { re: /\b(my|our|a)\s+recipes?\b|^recipes?$/, tool: 'my_kitchen', view: 'recipe' },
  { re: /\b(flash\s*cards?|cards\s+due|revision\s+cards)\b/, tool: 'my_study', view: 'cards' },
  { re: /\b(my\s+)?(deadlines?|assignments?|homework|coursework|exam\s+dates?|(my|upcoming)\s+exams?)\b/, tool: 'my_study', view: 'deadlines' },
  { re: /\bstudy\s+(week|hours|time|sessions)\b/, tool: 'my_study', view: 'week' },
  { re: /\b(my|our)\s+(stud(y|ies|ying)|revision|revising|courses?|classes)\b|\bstudy\s+(plan|planner|schedule|tracker)\b|^(studying|study|revision)$/, tool: 'my_study', view: 'next' },
  { re: /\bstreaks?\b/, tool: 'my_habits', view: 'streaks' },
  { re: /\bmy\s+(weight|sleep|steps|mood|measurements?)\b|\bweight\s+(trend|tracker|log)\b/, tool: 'my_habits', view: 'trend' },
  { re: /\bhabits?\b|\bmy\s+(routine|workouts?|exercise)\b|\b(workout|exercise)\s+(tracker|log)\b/, tool: 'my_habits', view: 'today' },
  { re: /\b(check\s*-?\s*list|to\s*-?\s*do(\s+list)?|to\s*-?\s*dos|task\s+list|my\s+tasks|my\s+to\s*-?\s*dos?)\b|^tasks$/, tool: 'my_pad', view: 'checklist' },
  { re: /\b(sticky\s+)?notes?\b|\bnotepad\b|\bscratch\s*pad\b/, tool: 'my_pad', view: 'note' }
];

/** Which of the person's own tiles a phrase names, or null. */
export const personalKindOf = (phrase: string): { tool: string; view?: string } | null => {
  const p = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  const hit = PERSONAL_PHRASES.find((x) => x.re.test(p));
  return hit ? { tool: hit.tool, view: hit.view } : null;
};

/**
 * Tiles that show public data fetched from a question the person can see. Only these may send their arguments
 * and reading to the planner; every other tile (mail, calendar, notes, a card pinned from chat, the person's
 * own data) sends its kind and label.
 */
const PUBLIC_TOOLS = new Set([
  'get_weather', 'get_news', 'get_stock', 'compare_stocks', 'find_places', 'crypto_price', 'exchange_rate', 'show_map',
  'get_directions', 'video_search', 'get_ticker_tape', 'get_market_sentiment', 'get_yield_curve', 'build_portfolio',
  'convert_currency', 'get_national_debt', 'show_macro_tiles', 'get_econ_calendar', 'get_earnings_calendar',
  'get_flight_status', 'get_predictions', 'get_funding_rates', 'get_stablecoins', 'get_cot_positioning'
]);
export const sendsContent = (tool: string): boolean => PUBLIC_TOOLS.has(tool);

/** Whether what the tile says now may be sent. A portfolio's tickers are public; what it is worth is not. */
export const sendsReading = (tool: string): boolean => sendsContent(tool) && tool !== 'build_portfolio';

/** The arguments the planner may see: symbols from a portfolio, never share counts or costs. */
export const shareableArgs = (tool: string, args: Record<string, unknown>): Record<string, unknown> => {
  if (!sendsContent(tool)) return {};
  if (tool === 'build_portfolio' && Array.isArray(args.holdings)) {
    return { holdings: args.holdings.map((h) => (h && typeof h === 'object' ? { symbol: (h as { symbol?: unknown }).symbol } : { symbol: h })) };
  }
  return args;
};

const DEFAULT_SIZE: Record<string, TileSize> = {
  get_stock: 's', crypto_price: 's', exchange_rate: 's', convert_currency: 'm', get_flight_status: 's',
  get_weather: 'm', get_market_sentiment: 'm', get_yield_curve: 'm', get_national_debt: 'm', get_cot_positioning: 'm',
  get_funding_rates: 'm', get_stablecoins: 'm', get_predictions: 'm', get_econ_calendar: 'm', get_earnings_calendar: 'm',
  get_ticker_tape: 'm', show_macro_tiles: 'm', email_compose: 'm'
};

/** The size a tile shows at now, so "bigger" has a step to start from. */
export const sizeOf = (tile: Pick<BoardTile, 'tool' | 'size' | 'colSpan' | 'density' | 'view'>): TileSize => {
  if (tile.size) return tile.size;
  if (tile.colSpan === 3) return 'xl';
  const view = tile.view && PERSONAL_TILE_KINDS[tile.tool]?.views[tile.view];
  if (view) return view.size;
  const own = DEFAULT_SIZE[tile.tool];
  if (own) return tile.density === 'detailed' && own === 's' ? 'm' : own;
  return tile.density === 'compact' ? 'm' : 'l';
};
