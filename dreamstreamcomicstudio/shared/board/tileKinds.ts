// The tiles that hold the person's own data: what each one shows, in which views, at what size, and which must
// never send their contents. The one list everybody reads: the board, the picker, the command bar and the planner.
import type { BoardTile, NewTile, TileSize } from './types.js';
import type { DatasetKind } from './data/types.js';

export interface PersonalView {
  /** The tile's name until someone gives it another. */
  label: string;
  size: TileSize;
  /** One line for the picker. */
  blurb: string;
}

export interface PersonalTileKind {
  /** What a person calls it: "My money". */
  label: string;
  /** The dataset it reads; absent for mail, which is read from the connected account. */
  dataset?: DatasetKind;
  /** The first view is the one shown when nobody asked for another. */
  views: Record<string, PersonalView>;
}

export const PERSONAL_TILE_KINDS: Record<string, PersonalTileKind> = {
  my_money: {
    label: 'My money',
    dataset: 'ledger',
    views: {
      month: { label: 'Spending this month', size: 'l', blurb: 'Spent so far, day by day, against your limit' },
      categories: { label: 'Spending by category', size: 'm', blurb: 'Where it goes, with a limit for each' },
      upcoming: { label: 'Upcoming bills', size: 'm', blurb: 'Bills expected in the next 30 days' },
      recurring: { label: 'Bills and subscriptions', size: 'm', blurb: 'What repeats, and what it adds up to a month' },
      activity: { label: 'All payments', size: 'l', blurb: 'Search every payment and change its category' }
    }
  },
  my_trip: {
    label: 'My trip',
    dataset: 'trip',
    views: {
      today: { label: 'Trip today', size: 'l', blurb: 'What is next, and where you sleep tonight' },
      timeline: { label: 'Day by day', size: 'l', blurb: 'The whole plan, one day after another' },
      bookings: { label: 'Bookings', size: 'm', blurb: 'Flights, trains and stays with their codes' },
      packing: { label: 'Packing list', size: 'm', blurb: 'Tick things off as they go in' },
      budget: { label: 'Trip budget', size: 'm', blurb: 'Spent, booked and left for each day' },
      countdown: { label: 'Days to go', size: 's', blurb: 'How long until you leave' }
    }
  },
  my_kitchen: {
    label: 'My kitchen',
    dataset: 'kitchen',
    views: {
      week: { label: 'Meals this week', size: 'l', blurb: 'What is for dinner each day' },
      recipe: { label: 'Recipe', size: 'l', blurb: 'Scale it, shop for it, cook it step by step with timers' },
      shopping: { label: 'Shopping list', size: 'm', blurb: 'Sorted by aisle' }
    }
  },
  my_study: {
    label: 'My study',
    dataset: 'study',
    views: {
      next: { label: 'Up next', size: 'm', blurb: 'The one thing to do now' },
      deadlines: { label: 'Deadlines', size: 'm', blurb: 'What is due and what it is worth' },
      cards: { label: 'Flashcards', size: 'l', blurb: 'The cards due today, spaced so they stick' },
      week: { label: 'Study time', size: 'm', blurb: 'Minutes a day against your goal' }
    }
  },
  my_pad: {
    label: 'My notes',
    dataset: 'pad',
    views: {
      note: { label: 'Note', size: 'm', blurb: 'A page to write on' },
      checklist: { label: 'Checklist', size: 'm', blurb: 'Things to do, with dates if you want them' },
      countdown: { label: 'Countdown', size: 's', blurb: 'Days until something you name' }
    }
  },
  important_mail: { label: 'Mail that needs you', views: { list: { label: 'Mail that needs you', size: 'l', blurb: 'The few worth opening, and why' } } },
  my_habits: {
    label: 'My habits',
    dataset: 'habits',
    views: {
      today: { label: 'Habits today', size: 'm', blurb: 'Tick what you did' },
      streaks: { label: 'Streaks', size: 'm', blurb: 'The last two weeks at a glance' },
      trend: { label: 'Measure', size: 'm', blurb: 'Weight, sleep or anything you count' }
    }
  },
  my_holdings: {
    label: 'My holdings',
    dataset: 'holdings',
    views: {
      summary: { label: 'My holdings', size: 'm', blurb: 'What they add up to at the latest prices' },
      lots: { label: 'Shares and gains', size: 'l', blurb: 'Shares, cost and gain for each' }
    }
  }
};

export const isPersonalTool = (tool: string): boolean => Object.prototype.hasOwnProperty.call(PERSONAL_TILE_KINDS, tool);

/** The view a tile shows: its own, the one an older board kept in its arguments, or the kind's first. */
export const viewOf = (tile: { tool: string; view?: string; args?: Record<string, unknown> }): string | undefined => {
  const views = PERSONAL_TILE_KINDS[tile.tool]?.views;
  if (!views) return tile.view;
  const asked = tile.view ?? (typeof tile.args?.view === 'string' ? tile.args.view : undefined);
  return asked && views[asked] ? asked : Object.keys(views)[0];
};

/** A personal tile ready to add. An unknown view falls back to the kind's first one. */
export const personalTile = (tool: string, view?: string, extra?: { label?: string; args?: Record<string, unknown>; why?: string; size?: TileSize }): NewTile => {
  const v = viewOf({ tool, view })!;
  const shown = PERSONAL_TILE_KINDS[tool].views[v];
  const size = extra?.size ?? shown.size;
  return {
    tool,
    args: { ...(extra?.args ?? {}) },
    label: extra?.label || shown.label,
    density: size === 'l' || size === 'xl' ? 'detailed' : 'compact',
    size,
    view: v,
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
  'get_flight_status', 'get_predictions', 'get_funding_rates', 'get_stablecoins', 'get_cot_positioning', 'get_company_filings',
  'space_launches', 'sports_matches', 'transit_departures', 'search_books', 'find_products', 'check_recalls', 'compare_cars',
  'find_game_deals', 'sky_tonight'
  // read_medicine_label is left out on purpose: what somebody takes never leaves their board. rent_or_buy, check_claim and
  // cook_along are on a board only as cards pinned from a chat, and a pinned card sends its kind and label.
]);
export const sendsContent = (tool: string): boolean => PUBLIC_TOOLS.has(tool);

/** Whether what the tile says now may be sent. A portfolio's tickers are public; what it is worth is not. Nor is a recall on something a person owns. */
export const sendsReading = (tool: string): boolean => sendsContent(tool) && tool !== 'build_portfolio' && tool !== 'check_recalls';

/** The arguments the planner may see: symbols from a portfolio, never share counts or costs; where recalls are looked for, never what the person owns. */
export const shareableArgs = (tool: string, args: Record<string, unknown>): Record<string, unknown> => {
  if (!sendsContent(tool)) return {};
  if (tool === 'build_portfolio' && Array.isArray(args.holdings)) {
    return { holdings: args.holdings.map((h) => (h && typeof h === 'object' ? { symbol: (h as { symbol?: unknown }).symbol } : { symbol: h })) };
  }
  if (tool === 'check_recalls') return args.countries ? { countries: args.countries } : {};
  // Which cars, never how far they drive or what they pay.
  if (tool === 'compare_cars') return args.cars ? { cars: args.cars } : {};
  // Which thing, never what they said about why, for whom or for how much.
  if (tool === 'find_products') return { ...(args.what ? { what: args.what } : {}), ...(args.models ? { models: args.models } : {}) };
  return args;
};

/** What a tile gets until someone picks a size: one number is small, a list or a map is large. */
const DEFAULT_SIZE: Record<string, TileSize> = {
  get_stock: 's',
  crypto_price: 's',
  exchange_rate: 's',
  convert_currency: 's',
  get_flight_status: 's',
  get_national_debt: 's',
  get_weather: 'm',
  sky_tonight: 'm',
  get_market_sentiment: 'm',
  get_yield_curve: 'm',
  get_ticker_tape: 'm',
  email_compose: 'm',
  trip_board: 'xl'
};

export const defaultSizeOf = (tile: { tool: string; view?: string; args?: Record<string, unknown> }): TileSize =>
  PERSONAL_TILE_KINDS[tile.tool]?.views[viewOf(tile)!]?.size ?? DEFAULT_SIZE[tile.tool] ?? 'l';

/** The size a tile shows at: the one it was given, the nearest one to an older board's pixels, or its default. */
export const sizeOf = (tile: Pick<BoardTile, 'tool' | 'size' | 'colSpan' | 'heightPx' | 'view'> & { args?: Record<string, unknown> }): TileSize => {
  if (tile.size) return tile.size;
  if (tile.colSpan === 3) return 'xl';
  // Older boards kept pixels: two of today's rows are 316 px, one is 152.
  if (tile.heightPx) return tile.heightPx >= 234 ? 'l' : tile.colSpan === 2 ? 'm' : 's';
  return defaultSizeOf(tile);
};
