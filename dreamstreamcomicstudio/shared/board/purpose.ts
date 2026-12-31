// What a board is for. The person's own choice wins; otherwise it is read off the tiles, then the name.
import { cityOf, placeInText } from './places.js';
import type { Board, BoardPurpose, BoardTile, PurposeKind, TileSummaries, TileSummary } from './types.js';
import { dayOf, daysInText } from './when.js';

type Weights = Partial<Record<PurposeKind, number>>;

/** How strongly a tile speaks for a purpose. A share price on a trip board does not make it a markets board. */
const TOOL_SAYS: Record<string, Weights> = {
  my_trip: { trip: 5 },
  trip_board: { trip: 5 },
  get_flight_status: { trip: 3 },
  convert_currency: { trip: 1 },
  exchange_rate: { trip: 1 },
  get_directions: { trip: 1, day: 0.5 },
  transit_departures: { day: 1, trip: 0.5 },
  find_places: { trip: 1 },
  show_map: { trip: 0.5 },
  my_holdings: { markets: 3 },
  build_portfolio: { markets: 3 },
  get_stock: { markets: 1.5 },
  crypto_price: { markets: 1.5 },
  compare_stocks: { markets: 2 },
  get_ticker_tape: { markets: 2 },
  get_market_sentiment: { markets: 2 },
  get_yield_curve: { markets: 2 },
  get_earnings_calendar: { markets: 2 },
  get_company_filings: { markets: 2 },
  get_econ_calendar: { markets: 1.5 },
  show_macro_tiles: { markets: 1.5 },
  get_funding_rates: { markets: 2 },
  get_stablecoins: { markets: 2 },
  get_cot_positioning: { markets: 2 },
  get_predictions: { markets: 1 },
  get_national_debt: { markets: 1 },
  my_money: { money: 5 },
  my_kitchen: { kitchen: 5 },
  my_study: { study: 5 },
  my_habits: { health: 3, day: 1 },
  email_inbox: { inbox: 3, day: 1 },
  important_mail: { inbox: 3, day: 1 },
  email_compose: { inbox: 1 },
  calendar_agenda: { day: 2 },
  get_weather: { day: 1, trip: 0.5 },
  get_news: { day: 0.75 }
};

const CARD_SAYS: Record<string, Weights> = {
  itinerary: { trip: 4 },
  trip_board: { trip: 5 },
  trip_countdown: { trip: 4 },
  packing_list: { trip: 3 },
  trip_budget: { trip: 3 },
  boarding_pass: { trip: 3 },
  flight_results: { trip: 2 },
  recipe: { kitchen: 3 },
  cook_along: { kitchen: 3 },
  learning_path: { study: 3 },
  flashcards: { study: 3 },
  quiz: { study: 3 },
  reading_shelf: { study: 1 },
  rent_or_buy: { money: 2 },
  portfolio: { markets: 3 },
  stock_quote: { markets: 1.5 }
};

const NAME_SAYS: [RegExp, PurposeKind][] = [
  [/\b(trip|travel|holiday|vacation|honeymoon|getaway|itinerary|road ?trip|city break|flight|flights)\b/i, 'trip'],
  [/\b(markets?|stocks?|portfolio|watch ?list|crypto|invest(ing|ments?)?|trading|earnings|shares)\b/i, 'markets'],
  [/\b(money|budget|spending|bills?|expenses|finances?|subscriptions)\b/i, 'money'],
  [/\b(kitchen|recipes?|meals?|dinners?|cooking|groceries|meal plan)\b/i, 'kitchen'],
  [/\b(study|exams?|revision|course|class|semester|midterms?|finals|homework|learning)\b/i, 'study'],
  [/\b(inbox|e-?mail|mail)\b/i, 'inbox'],
  [/\b(health|fitness|workouts?|habits?|sleep|running|gym|training plan)\b/i, 'health'],
  [/\b(morning|today|my day|daily|evening|day at a glance|commute|briefing)\b/i, 'day']
];

const cardType = (t: BoardTile): string => t.snapshot?.type ?? '';

const pickTop = (weights: Weights): PurposeKind | null => {
  const ranked = (Object.entries(weights) as [PurposeKind, number][]).sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  if (!first || first[1] < 2) return null;
  // Two equal claims are no answer.
  return second && second[1] === first[1] ? null : first[0];
};

const tripFacts = (tiles: readonly BoardTile[], summaries: TileSummaries): { start?: string; end?: string; subject?: string } => {
  const said = tiles.map((t) => ({ t, s: summaries[t.id] })).filter((x): x is { t: BoardTile; s: TileSummary } => !!x.s);
  let start: string | undefined;
  let end: string | undefined;
  let subject: string | undefined;
  for (const { t, s } of said) {
    const from = s.dates?.find((d) => d.kind === 'start');
    const to = s.dates?.find((d) => d.kind === 'end');
    if (!start && from) {
      start = dayOf(from.at) ?? undefined;
      end = dayOf(to?.at) ?? undefined;
    }
    if (!subject && (from || t.tool === 'my_trip' || t.tool === 'trip_board') && s.subject) subject = s.subject;
  }
  if (!start) {
    // A plan with no start of its own still has first and last stops.
    const stops = said.filter(({ t }) => t.tool === 'my_trip' || cardType(t) === 'itinerary').flatMap(({ s }) => s.dates ?? []).map((d) => dayOf(d.at)).filter((d): d is string => !!d).sort();
    if (stops.length) [start, end] = [stops[0], stops[stops.length - 1]];
  }
  return { start, end, subject };
};

const textArg = (t: BoardTile, ...keys: string[]): string | undefined => {
  for (const k of keys) {
    const v = t.args?.[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
};

/** The place most tiles agree on. */
const commonPlace = (tiles: readonly BoardTile[]): string | undefined => {
  const seen = new Map<string, { name: string; n: number }>();
  for (const t of tiles) {
    const place = t.tool === 'get_weather' ? textArg(t, 'location') : t.tool === 'find_places' ? textArg(t, 'near') : undefined;
    if (!place) continue;
    const name = cityOf(place);
    const key = name.toLowerCase();
    seen.set(key, { name, n: (seen.get(key)?.n ?? 0) + 1 });
  }
  return [...seen.values()].sort((a, b) => b.n - a.n)[0]?.name;
};

/** A guess at what the board is for, or null when its tiles and name do not settle it. */
export const inferPurpose = (board: Pick<Board, 'name' | 'tiles'>, summaries: TileSummaries, now: Date): BoardPurpose | null => {
  const weights: Weights = {};
  const add = (w: Weights | undefined, times = 1) => {
    for (const [k, v] of Object.entries(w ?? {}) as [PurposeKind, number][]) weights[k] = (weights[k] ?? 0) + v * times;
  };
  for (const t of board.tiles) add(TOOL_SAYS[t.tool] ?? CARD_SAYS[cardType(t)]);
  const named = NAME_SAYS.find(([re]) => re.test(board.name))?.[1];
  if (named) add({ [named]: 4 });
  const place = placeInText(board.name);
  const dates = daysInText(board.name, now);
  if (place) add({ trip: dates ? 4 : 2 });
  const kind = pickTop(weights);
  if (!kind) return null;
  if (kind !== 'trip') return { kind, source: 'inferred' };
  const facts = tripFacts(board.tiles, summaries);
  const start = facts.start ?? dates?.start;
  const end = facts.start ? facts.end : dates?.end;
  const subject = facts.subject ?? place ?? commonPlace(board.tiles);
  return { kind, ...(subject ? { subject } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}), source: 'inferred' };
};

/** The purpose to work from: what was set on the board, with gaps (dates, place) filled from the tiles; else the guess. */
export const purposeOf = (board: Pick<Board, 'name' | 'tiles' | 'purpose'>, summaries: TileSummaries, now: Date): BoardPurpose | null => {
  const guess = inferPurpose(board, summaries, now);
  const set = board.purpose;
  if (!set) return guess;
  if (set.kind !== 'trip') return set;
  const facts = tripFacts(board.tiles, summaries);
  const named = daysInText(board.name, now);
  const start = set.start ?? facts.start ?? named?.start;
  const end = set.end ?? (set.start ? undefined : facts.start ? facts.end : named?.end);
  const subject = set.subject ?? facts.subject ?? placeInText(board.name) ?? commonPlace(board.tiles);
  return { ...set, ...(subject ? { subject } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}) };
};
