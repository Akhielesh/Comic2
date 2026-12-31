// What this board could do for the person right now: a fixed list of rules, read on the device from what the tiles say and
// how the board is used. Each suggestion is a list of ordinary board changes, so taking one has a receipt and an Undo.
import { PERSONAL_TILE_KINDS, sizeOf, viewOf } from '../../shared/board/tileKinds';
import { currencyOfPlace, currencyOfRegion, samePlace } from '../../shared/board/places';
import { purposeOf } from '../../shared/board/purpose';
import { applyOps, tileIdentityOf } from '../../shared/board/ops';
import { BIG_MOVE, RAINY, move, shortCompany, soundsOutdoors } from '../../shared/board/summarize';
import type { Board, BoardOp, BoardPurpose, BoardSuggestion, BoardTile, NewTile, TileDate, TileSize, TileSummaries, TileSummary } from '../../shared/board/types';
import { dayOf, daysBetween, instantOf, onDay, sayDate, sayDay, sayTime } from '../../shared/board/when';
import { resolveStockSymbol } from '../symbolResolve';
import { isDismissed, type BoardSignals, type TileSignals } from './signals';

export interface SuggestOptions {
  /** The person's own currency. Default: from the browser's region. */
  homeCurrency?: string | null;
}

interface Seen {
  tile: BoardTile;
  index: number;
  said?: TileSummary;
  used?: TileSignals;
}

interface Look {
  board: Board;
  tiles: Seen[];
  signals: BoardSignals;
  now: Date;
  today: string;
  purpose: BoardPurpose | null;
  /** Set on a trip board with dates. `startsIn` is negative once it has begun; `endedFor` is positive once it is over. */
  trip: { place?: string; start: string; end: string; startsIn: number; endedFor: number } | null;
  home: string | null;
}

type Draft = Omit<BoardSuggestion, 'id' | 'rule'>;

const DAY = 86_400_000;
const PINNED = 'pinned_artifact';
/** The researched trip: it fills the top of its board and has the climate and the exchange rate in it. */
const TRIP_BOARD = 'trip_board';
const SELF_MADE = new Set([PINNED, 'ai_chat', 'embed', 'play_game', 'email_compose', TRIP_BOARD]);
/** A forecast reaches about this far. */
const FORECAST_DAYS = 7;
const HOLDINGS = new Set(['build_portfolio', 'my_holdings']);

export const homeCurrency = (): string | null => {
  const lang = typeof navigator === 'undefined' ? '' : navigator.language || '';
  return currencyOfRegion(lang.split('-')[1]);
};

const TOOL_NAME: Record<string, string> = {
  get_weather: 'Weather', get_news: 'News', get_flight_status: 'Flight', find_places: 'Places', get_directions: 'Directions', convert_currency: 'Exchange rate', exchange_rate: 'Exchange rate',
  show_map: 'Map', get_earnings_calendar: 'Earnings', get_econ_calendar: 'Economic calendar', get_company_filings: 'Company filings', calendar_agenda: 'Calendar', email_inbox: 'Inbox', video_search: 'Videos',
  build_portfolio: 'Portfolio', get_ticker_tape: 'Prices', trip_board: 'Trip board', cook_along: 'Recipe', space_launches: 'Rocket launches', sports_matches: 'Football', transit_departures: 'Departures', search_books: 'Books',
  find_products: 'Products', check_recalls: 'Recall check', check_claim: 'Evidence board', read_medicine_label: 'Medicine leaflet', compare_cars: 'Cars',
  find_game_deals: 'Game deals', sky_tonight: 'Sky tonight'
};
export const tileName = (t: Pick<BoardTile, 'label' | 'tool'> & { view?: string }): string => t.label || PERSONAL_TILE_KINDS[t.tool]?.views[viewOf(t)!]?.label || TOOL_NAME[t.tool] || t.tool.replace(/^(get|show|find|my)_/, '').replace(/_/g, ' ');

const listed = (names: string[]): string => (names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const kindOf = (t: BoardTile): string => (t.tool === PINNED ? t.snapshot?.type ?? '' : t.tool);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const bigger: Record<TileSize, TileSize> = { s: 'm', m: 'l', l: 'xl', xl: 'xl' };
const add = (tile: NewTile, index?: number, sectionId?: string): BoardOp => ({ op: 'add', tile, ...(index === undefined ? {} : { index }), ...(sectionId ? { sectionId } : {}) });

/** A new tile beside one reads the same data: its own dataset when it has one, else the one both fall back to. */
const sameData = (t: BoardTile) => (t.datasetId ? { datasetId: t.datasetId } : {});

/** Bring tiles to the front of the board, or of the section each one lives in. Empty when they are there already. */
const toFront = (look: Look, chosen: Seen[]): BoardOp[] => {
  const groups = new Map<string, Seen[]>();
  for (const s of chosen) groups.set(s.tile.sectionId ?? '', [...(groups.get(s.tile.sectionId ?? '') ?? []), s]);
  const ops: BoardOp[] = [];
  for (const [section, wanted] of groups) {
    const group = look.tiles.filter((s) => (s.tile.sectionId ?? '') === section);
    const lead = new Set(group.slice(0, wanted.length).map((s) => s.tile.id));
    if (wanted.every((s) => lead.has(s.tile.id))) continue;
    const first = group[0].index;
    wanted.forEach((s, i) => ops.push({ op: 'move', tileId: s.tile.id, toIndex: first + i }));
  }
  return ops;
};

const symbolOf = (s: Seen): { symbol: string; name: string; crypto: boolean } | null => {
  if (s.tile.tool !== 'get_stock' && s.tile.tool !== 'crypto_price') return null;
  const crypto = s.tile.tool === 'crypto_price';
  const mover = s.said?.movers?.[0];
  const raw = text(s.tile.args.symbol) || text(s.tile.args.coin);
  const symbol = mover?.symbol ?? raw;
  return symbol ? { symbol, name: mover?.name || shortCompany(s.tile.label || raw), crypto: crypto || !!mover?.crypto } : null;
};

const newsFor = (look: Look, name: string, symbol: string): Seen | undefined =>
  look.tiles.find((s) => s.tile.tool === 'get_news' && [name, symbol].some((w) => w && text(s.tile.args.query).toLowerCase().includes(w.toLowerCase())));

const outdoors = (d: TileDate) => d.outdoors ?? soundsOutdoors(d.label);

/** Forecast days for a place: a weather tile for it or a trip card that carries its own. With no place, the only forecast there is. */
export const forecastFor = (tiles: { tile: BoardTile; said?: TileSummary }[], place?: string): NonNullable<TileSummary['forecast']> => {
  const have = tiles.filter((t) => t.said?.forecast?.length);
  const match = place ? have.find((t) => samePlace(t.said!.subject, place) || samePlace(text(t.tile.args.location), place)) : have.length === 1 ? have[0] : undefined;
  return match?.said!.forecast ?? [];
};

/** On a researched trip with several stops, the one place the person is in today, or arrives in first. */
export const tripStop = (tiles: { tile: BoardTile; said?: TileSummary }[], today: string): string | undefined => {
  const dates = tiles.find((t) => t.tile.tool === TRIP_BOARD)?.said?.dates ?? [];
  return (dates.find((d) => dayOf(d.at) === today && d.kind !== 'start' && d.subject) ?? dates.find((d) => d.kind === 'start'))?.subject;
};

/** "$1,240 of $2,000" when the summary gives its limit, or says it that way itself. */
export const spentOf = (s: TileSummary): { spent: number; limit: number } | null => {
  if (typeof s.value === 'number' && typeof s.limit === 'number' && s.limit > 0) return { spent: s.value, limit: s.limit };
  const m = s.headline.match(/^\D{0,4}([\d,]+(?:\.\d+)?)\s+of\s+\D{0,4}([\d,]+(?:\.\d+)?)/i);
  if (!m) return null;
  const [spent, limit] = [m[1], m[2]].map((x) => Number(x.replace(/,/g, '')));
  return limit > 0 ? { spent, limit } : null;
};

// ---------------------------------------------------------------- the rules ------

const UNKNOWN = /no quote found|unknown (symbol|coin|city|place)|(couldn.t|could not) (find|locate)|not found|no such/i;

const RULES: Record<string, (look: Look) => Draft[]> = {
  broken: (look) =>
    look.tiles.flatMap(({ tile, said, used }): Draft[] => {
      if (SELF_MADE.has(tile.tool)) return [];
      const unknown = said?.state === 'error' && UNKNOWN.test(said.headline);
      const failures = used?.failures ?? [];
      const often = failures.length >= 3 && new Set(failures.map((f) => f.visit)).size >= 2;
      if (!unknown && !often) return [];
      const base = { subject: tile.id, score: 70, when: 'soon' as const };
      const asked = text(tile.args.symbol);
      const meant = unknown && asked ? resolveStockSymbol(asked) : null;
      if (meant && meant.symbol.toUpperCase() !== asked.toUpperCase())
        return [{ ...base, title: `Use ${meant.symbol} for ${tileName(tile)}`, reason: `No price was found for ${asked}.`, ops: [{ op: 'update', tileId: tile.id, args: { ...tile.args, symbol: meant.symbol } }] }];
      return [{ ...base, title: `Remove ${tileName(tile)}`, reason: unknown ? 'Its source does not know this one.' : 'It has not loaded on your last visits.', ops: [{ op: 'remove', tileId: tile.id }] }];
    }),

  duplicate: (look) => {
    const first = new Map<string, Seen>();
    const out: Draft[] = [];
    for (const s of look.tiles) {
      if (SELF_MADE.has(s.tile.tool)) continue;
      const key = tileIdentityOf(s.tile).toLowerCase();
      const twin = first.get(key);
      if (!twin) {
        first.set(key, s);
        continue;
      }
      // The one that is used stays.
      const extra = (s.used?.opens.length ?? 0) > (twin.used?.opens.length ?? 0) ? twin : s;
      out.push({ subject: key, title: `Remove the second ${tileName(extra.tile)}`, reason: 'Two tiles show the same thing.', ops: [{ op: 'remove', tileId: extra.tile.id }], score: 45, when: 'tidy' });
    }
    return out;
  },

  trip_soon: (look) => {
    const { trip } = look;
    if (!trip || trip.startsIn < 1 || trip.startsIn > 3) return [];
    const lead = [...look.tiles.filter((s) => kindOf(s.tile) === 'get_flight_status' || kindOf(s.tile) === 'boarding_pass'), ...look.tiles.filter((s) => s.tile.tool === 'get_weather')];
    const packing = look.tiles.find((s) => (s.tile.tool === 'my_trip' && viewOf(s.tile) === 'packing') || kindOf(s.tile) === 'packing_list');
    const grow: BoardOp[] = packing && sizeOf(packing.tile) !== 'l' && sizeOf(packing.tile) !== 'xl' ? [{ op: 'size', tileId: packing.tile.id, size: 'l' }] : [];
    const front = lead.length ? toFront(look, lead) : [];
    if (!front.length && !grow.length) return [];
    const names = [...new Set(lead.map((s) => (s.tile.tool === 'get_weather' ? 'weather' : 'flight')))];
    return [
      {
        subject: trip.start,
        title: front.length ? `Put the ${listed(names)} first` : 'Open up the packing list',
        reason: `${trip.place ?? 'Your trip'} starts ${onDay(trip.start, look.today)}.${front.length && grow.length ? ' The packing list gets more room too.' : ''}`,
        ops: [...front, ...grow],
        score: 62,
        when: trip.startsIn === 1 ? 'now' : 'soon'
      }
    ];
  },

  trip_today: (look) => {
    const { trip } = look;
    if (!trip || trip.startsIn > 0 || trip.endedFor > 0) return [];
    const out: Draft[] = [];
    const todays = look.tiles.filter(
      (s) =>
        (s.tile.tool === 'my_trip' && viewOf(s.tile) === 'today') || s.tile.tool === 'get_weather' || s.tile.tool === 'get_directions' ||
        (kindOf(s.tile) === 'get_flight_status' && !!s.said?.dates?.some((d) => dayOf(d.at) === look.today)) || kindOf(s.tile) === 'itinerary'
    );
    const has = (look.board.sections ?? []).some((s) => /^today\b/i.test(s.title));
    if (!has && todays.length >= 2 && look.tiles.length > todays.length)
      out.push({
        subject: `today:${trip.start}`,
        title: 'Put today at the top',
        reason: `You are in ${trip.place ?? 'the middle of your trip'}. ${listed(todays.slice(0, 3).map((s) => tileName(s.tile)))} go in one section.`,
        ops: [{ op: 'section_add', id: `today-${trip.start}`, title: 'Today', index: 0, tileIds: todays.map((s) => s.tile.id) }],
        score: 66,
        when: 'now'
      });
    const stops = look.tiles.flatMap((s) => s.said?.dates ?? []).filter((d) => d.kind === 'stop' && dayOf(d.at) === look.today && d.at.length > 10).sort((a, b) => instantOf(a.at) - instantOf(b.at));
    const next = stops.find((d) => instantOf(d.at) > look.now.getTime());
    const before = [...stops].reverse().find((d) => instantOf(d.at) <= look.now.getTime());
    if (next && before && !look.tiles.some((s) => s.tile.tool === 'get_directions' && text(s.tile.args.to).toLowerCase().includes(next.label.toLowerCase()))) {
      const near = tripStop(look.tiles, look.today) ?? trip.place;
      const at = (d: TileDate) => d.subject || (near ? `${d.label}, ${near}` : d.label);
      out.push({
        subject: `next:${look.today}:${next.label}`,
        title: `Add directions to ${next.label}`,
        reason: `It is your next stop, at ${sayTime(next.at)}.`,
        ops: [add({ tool: 'get_directions', args: { from: at(before), to: at(next) }, label: `To ${next.label}`, density: 'compact', size: 'm', why: `Your next stop on ${sayDate(look.today)}.` }, 0)],
        score: 64,
        when: 'now'
      });
    }
    return out;
  },

  trip_over: (look) => {
    const { trip } = look;
    if (!trip || trip.endedFor <= 2) return [];
    const spent = new Set(['get_flight_status', 'get_weather', 'get_directions', 'convert_currency', 'exchange_rate', 'boarding_pass', 'packing_list', 'trip_countdown', 'flight_results', 'find_places']);
    const folded = new Set((look.board.sections ?? []).filter((s) => s.collapsed).map((s) => s.id));
    const away = look.tiles.filter((s) => (spent.has(kindOf(s.tile)) || (s.tile.tool === 'my_trip' && (viewOf(s.tile) === 'packing' || viewOf(s.tile) === 'countdown' || viewOf(s.tile) === 'today'))) && !folded.has(s.tile.sectionId ?? ''));
    if (away.length < 2 || away.length === look.tiles.length) return [];
    return [
      {
        subject: trip.start,
        title: 'Fold the travel tiles away',
        reason: `${trip.place ?? 'Your trip'} ended ${sayDay(trip.end, look.today)}. The plan and what you spent stay on top.`,
        ops: [{ op: 'section_add', id: `after-${trip.start}`, title: 'During the trip', collapsed: true, tileIds: away.map((s) => s.tile.id) }],
        score: 50,
        when: 'soon'
      }
    ];
  },

  big_move: (look) => {
    const out: Draft[] = [];
    const own = new Set<string>();
    for (const s of look.tiles) {
      const about = symbolOf(s);
      if (!about) continue;
      own.add(about.symbol.toUpperCase());
      const pct = s.said?.changePct;
      if (pct === undefined || Math.abs(pct) < (about.crypto ? BIG_MOVE.crypto : BIG_MOVE.stock)) continue;
      const grow = ['s', 'm'].includes(sizeOf(s.tile));
      const news = newsFor(look, about.name, about.symbol);
      if (!grow && news) continue;
      out.push({
        subject: about.symbol.toUpperCase(),
        title: news ? `Make ${about.name} bigger` : grow ? `Look closer at ${about.name}` : `Add news about ${about.name}`,
        reason: `It is ${move(pct)}.${news ? '' : grow ? ' This makes it bigger and adds its news.' : ''}`,
        ops: [
          ...(grow ? [{ op: 'size' as const, tileId: s.tile.id, size: bigger[sizeOf(s.tile)] }] : []),
          ...(news ? [] : [add({ tool: 'get_news', args: { query: about.name }, label: `${about.name} news`, density: 'compact', size: 'm', why: `${about.name} was ${move(pct)}.` }, s.index + 1, s.tile.sectionId)])
        ],
        score: 72 + Math.min(12, Math.abs(pct)),
        when: 'now'
      });
    }
    // Something held or followed in a list moved, and has no tile of its own.
    for (const s of look.tiles) {
      if (symbolOf(s)) continue;
      const top = s.said?.movers?.find((m) => m.symbol && !own.has(m.symbol.toUpperCase()) && Math.abs(m.changePct) >= (m.crypto ? BIG_MOVE.crypto : BIG_MOVE.stock));
      if (!top?.symbol || s.tile.tool === PINNED) continue;
      own.add(top.symbol.toUpperCase());
      out.push({
        subject: top.symbol.toUpperCase(),
        title: `Add ${top.name}`,
        reason: `${HOLDINGS.has(s.tile.tool) ? 'You hold it' : `It is in ${tileName(s.tile)}`} and it is ${move(top.changePct)}.`,
        ops: [add({ tool: 'get_stock', args: { symbol: top.symbol }, label: top.name, density: 'detailed', size: 'm', why: `It was ${move(top.changePct)}.` }, s.index + 1, s.tile.sectionId)],
        score: 68 + Math.min(12, Math.abs(top.changePct)),
        when: 'now'
      });
    }
    return out;
  },

  event_near: (look) => {
    const near = (d: TileDate) => {
      const n = daysBetween(look.today, dayOf(d.at) ?? '1970-01-01');
      return n >= 0 && n <= 7;
    };
    const out: Draft[] = [];
    const held = look.tiles.map((s) => ({ s, about: symbolOf(s) })).filter((x) => x.about);
    const calendar = look.tiles.find((s) => s.tile.tool === 'get_earnings_calendar');
    const event = calendar?.said?.dates?.find((d) => d.subject && near(d) && held.some((x) => x.about!.symbol.toUpperCase() === d.subject!.toUpperCase()));
    if (calendar && event) {
      const beside = held.find((x) => x.about!.symbol.toUpperCase() === event.subject!.toUpperCase())!;
      if (Math.abs(calendar.index - beside.s.index) > 1)
        out.push({
          subject: `${event.subject}:${dayOf(event.at)}`,
          title: `Put earnings next to ${beside.about!.name}`,
          reason: `${beside.about!.name} reports ${onDay(dayOf(event.at)!, look.today)}.`,
          ops: [{ op: 'move', tileId: calendar.tile.id, toIndex: calendar.index < beside.s.index ? beside.s.index : beside.s.index + 1, sectionId: beside.s.tile.sectionId ?? null }],
          score: 58,
          when: 'soon'
        });
    }
    const release = look.tiles.filter((s) => s.tile.tool === 'show_macro_tiles').flatMap((s) => s.said?.dates ?? []).find(near);
    if (release && !look.tiles.some((s) => s.tile.tool === 'get_econ_calendar'))
      out.push({
        subject: `econ:${dayOf(release.at)}`,
        title: 'Add the economic calendar',
        reason: `${release.label} ${onDay(dayOf(release.at)!, look.today)}.`,
        ops: [add({ tool: 'get_econ_calendar', args: {}, label: 'Economic calendar', density: 'detailed', size: 'l', why: `${release.label} on ${sayDate(dayOf(release.at)!)}.` })],
        score: 48,
        when: 'soon'
      });
    return out;
  },

  wet_day: (look) => {
    const { trip } = look;
    // A researched trip already lists what to see in each of its places.
    if (!trip || trip.endedFor > 0 || !trip.place || look.tiles.some((s) => s.tile.tool === TRIP_BOARD)) return [];
    if (look.tiles.some((s) => s.tile.tool === 'find_places' && /indoor|museum|galler/i.test(text(s.tile.args.query)))) return [];
    const stops = look.tiles.flatMap((s) => s.said?.dates ?? []).filter((d) => d.kind !== 'start' && d.kind !== 'end' && outdoors(d));
    for (const day of forecastFor(look.tiles, trip.place)) {
      if (day.day < look.today || day.day < trip.start || day.day > trip.end || (day.rain ?? 0) < RAINY) continue;
      const out = stops.find((d) => dayOf(d.at) === day.day);
      if (!out) continue;
      return [
        {
          subject: `${trip.place}:${day.day}`,
          title: `Add indoor places in ${trip.place}`,
          reason: `${Math.round(day.rain!)}% chance of rain ${onDay(day.day, look.today)}, the day of ${out.label}.`,
          ops: [add({ tool: 'find_places', args: { query: 'museums and indoor attractions', near: trip.place }, label: `Indoors in ${trip.place}`, density: 'compact', size: 'm', why: `Rain was likely on ${sayDate(day.day)}.` })],
          score: 74,
          when: daysBetween(look.today, day.day) <= 2 ? 'now' : 'soon'
        }
      ];
    }
    return [];
  },

  missing_piece: (look) => {
    const has = (...tools: string[]) => look.tiles.some((s) => tools.includes(kindOf(s.tile)));
    const place = look.purpose?.kind === 'trip' && (!look.trip || look.trip.endedFor <= 0) ? tripStop(look.tiles, look.today) ?? look.purpose.subject : undefined;
    // A researched trip says what the weather is usually like. A forecast adds something once the days are close.
    const early = has(TRIP_BOARD) && (!look.trip || look.trip.startsIn > FORECAST_DAYS);
    const out: Draft[] = [];
    if (place && !early && !has('get_weather', 'weather'))
      out.push({
        subject: 'weather',
        title: `Add the weather in ${place}`,
        reason: look.trip && look.trip.startsIn > 0 ? `You arrive ${onDay(look.trip.start, look.today)}.` : 'This trip has no forecast yet.',
        ops: [add({ tool: 'get_weather', args: { location: place }, label: `Weather in ${place}`, density: 'detailed', size: 'm', why: 'The forecast for your trip.' }, 0)],
        score: 56,
        when: 'soon'
      });
    const money = place ? currencyOfPlace(place) : null;
    if (place && money && look.home && money !== look.home && !has('convert_currency', 'exchange_rate', 'currency_converter', TRIP_BOARD))
      out.push({
        subject: 'currency',
        title: `Add ${look.home} to ${money}`,
        reason: `Prices in ${place} are in ${money}.`,
        ops: [add({ tool: 'convert_currency', args: { from: look.home, to: money }, label: `${look.home} to ${money}`, density: 'compact', size: 's', why: `Prices in ${place} are in ${money}.` })],
        score: 44,
        when: 'soon'
      });
    const held = look.tiles.map(symbolOf).filter((x): x is NonNullable<typeof x> => !!x);
    const names = [...new Set(held.map((x) => x.name))];
    if (names.length >= 2 && !has('get_news', 'news_results'))
      out.push({
        subject: 'news',
        title: `Add news about ${listed(names.slice(0, 2))}`,
        reason: 'This board has prices but nothing on why they move.',
        ops: [add({ tool: 'get_news', args: { query: names.slice(0, 3).join(' OR ') }, label: 'News on these', density: 'compact', size: 'm', why: 'News on the companies here.' })],
        score: 38,
        when: 'tidy'
      });
    return out;
  },

  budget_over: (look) =>
    look.tiles.flatMap((s): Draft[] => {
      const said = s.said;
      if (!said || (s.tile.tool !== 'my_money' && kindOf(s.tile) !== 'trip_budget')) return [];
      const m = spentOf(said);
      const ratio = m ? m.spent / m.limit : 0;
      if (ratio < 0.8) return [];
      const level = ratio >= 1 ? 'over' : 'near';
      const upcoming = s.tile.tool === 'my_money' && !look.tiles.some((x) => x.tile.tool === 'my_money' && (viewOf(x.tile) === 'upcoming' || viewOf(x.tile) === 'recurring'));
      const front = toFront(look, [s]);
      const ops: BoardOp[] = [...front, ...(upcoming ? [add({ tool: 'my_money', args: {}, ...sameData(s.tile), view: 'upcoming', label: 'Upcoming bills', density: 'detailed', size: 'm', why: 'What is still to come this month.' }, s.tile.sectionId ? undefined : 1, s.tile.sectionId)] : [])];
      if (!ops.length) return [];
      return [
        {
          subject: `${s.tile.id}:${level}`,
          title: upcoming ? 'Show what is still to come' : `Put ${tileName(s.tile)} first`,
          reason: ratio >= 1 ? 'You have spent more than you planned.' : `${Math.round(ratio * 100)}% of the plan is spent.`,
          ops,
          score: ratio >= 1 ? 69 : 57,
          when: ratio >= 1 ? 'now' : 'soon'
        }
      ];
    }).slice(0, 1),

  bill_due: (look) => {
    const due = look.tiles
      .filter((s) => s.tile.tool === 'my_money')
      .flatMap((s) => (s.said?.dates ?? []).map((d) => ({ s, d, in: daysBetween(look.today, dayOf(d.at) ?? '1970-01-01') })))
      .filter((x) => x.in >= 0 && x.in <= 3)
      .sort((a, b) => a.in - b.in)[0];
    if (!due) return [];
    const list = look.tiles.find((s) => s.tile.tool === 'my_money' && viewOf(s.tile) === 'upcoming');
    const ops = list ? toFront(look, [list]) : !look.tiles.some((s) => viewOf(s.tile) === 'recurring') ? [add({ tool: 'my_money', args: {}, ...sameData(due.s.tile), view: 'upcoming', label: 'Upcoming bills', density: 'detailed', size: 'm', why: `${due.d.label} is due on ${sayDate(dayOf(due.d.at)!)}.` }, 0)] : toFront(look, [due.s]);
    if (!ops.length) return [];
    return [{ subject: `${due.d.label}:${dayOf(due.d.at)}`, title: list ? 'Put upcoming bills first' : 'Show upcoming bills', reason: `${due.d.label} is due ${onDay(dayOf(due.d.at)!, look.today)}.`, ops, score: 67, when: due.in <= 1 ? 'now' : 'soon' }];
  },

  exam_near: (look) => {
    const mine = look.tiles.filter((s) => s.tile.tool === 'my_study');
    const due = mine
      .flatMap((s) => (s.said?.dates ?? []).map((d) => ({ s, d, in: daysBetween(look.today, dayOf(d.at) ?? '1970-01-01') })))
      .filter((x) => x.in >= 0 && x.in <= 7)
      .sort((a, b) => (a.d.kind === 'exam' ? 0 : 1) - (b.d.kind === 'exam' ? 0 : 1) || a.in - b.in)[0];
    if (!due) return [];
    const cards = mine.find((s) => viewOf(s.tile) === 'cards');
    const next = mine.find((s) => viewOf(s.tile) === 'next');
    const front = toFront(look, [cards, next].filter((s): s is Seen => !!s));
    const make = !cards && due.d.kind === 'exam' ? [add({ tool: 'my_study', args: {}, ...sameData(due.s.tile), view: 'cards', label: 'Cards', density: 'detailed', size: 'l', why: `${due.d.label} is on ${sayDate(dayOf(due.d.at)!)}.` }, 0)] : [];
    const ops = [...front, ...make];
    if (!ops.length) return [];
    return [{ subject: `${due.d.label}:${dayOf(due.d.at)}`, title: make.length ? 'Add your cards' : cards ? 'Put your cards first' : 'Put what is next first', reason: `${due.d.label} is ${onDay(dayOf(due.d.at)!, look.today)}.`, ops, score: 65, when: due.in <= 2 ? 'now' : 'soon' }];
  },

  used_most: (look) => {
    const since = look.now.getTime() - 7 * DAY;
    const count = (s: Seen) => (s.used?.opens ?? []).filter((at) => Date.parse(at) >= since).length;
    const best = look.tiles.filter((s) => s.tile.tool !== TRIP_BOARD && s.index >= 3 && count(s) >= 5).sort((a, b) => count(b) - count(a))[0];
    const ops = best ? toFront(look, [best]) : [];
    return best && ops.length ? [{ subject: best.tile.id, title: `Move ${tileName(best.tile)} to the top`, reason: `You opened it ${count(best)} times this week.`, ops, score: 36, when: 'tidy' }] : [];
  },

  ignored: (look) => {
    // Without a single open on record this says nothing about what is ignored.
    if (!look.tiles.some((s) => s.used?.opens.length)) return [];
    const cutoff = look.now.getTime() - 21 * DAY;
    if (look.signals.visits.filter((at) => Date.parse(at) >= cutoff).length < 6) return [];
    const idle = look.tiles.filter((s) => s.tile.tool !== TRIP_BOARD && s.used && Date.parse(s.used.firstSeenAt) <= cutoff && Date.parse(s.used.lastTouchAt ?? s.used.firstSeenAt) <= cutoff && sizeOf(s.tile) !== 's' && (s.said?.urgency ?? 0) < 2);
    if (!idle.length || idle.length === look.tiles.length) return [];
    return [
      {
        subject: 'idle',
        title: idle.length === 1 ? `Make ${tileName(idle[0].tile)} small` : `Make ${idle.length} tiles small`,
        reason: idle.length === 1 ? 'You have not opened it in three weeks.' : `You have not opened ${listed(idle.slice(0, 3).map((s) => tileName(s.tile)))}${idle.length > 3 ? ' and others' : ''} in three weeks.`,
        ops: idle.map((s) => ({ op: 'size' as const, tileId: s.tile.id, size: 's' as const })),
        score: 28,
        when: 'tidy'
      }
    ];
  },

  time_of_day: (look) => {
    if (look.purpose?.kind !== 'day') return [];
    const part = (d: Date) => (d.getHours() >= 5 && d.getHours() < 11 ? 'morning' : d.getHours() >= 17 ? 'evening' : null);
    const nowPart = part(look.now);
    if (!nowPart) return [];
    const byDay = new Map<string, Set<string>>();
    for (const at of look.signals.visits) {
      const d = new Date(at);
      const p = part(d);
      const day = dayOf(d)!;
      byDay.set(day, byDay.get(day) ?? new Set());
      if (p) byDay.get(day)!.add(p);
    }
    const lately = [...byDay.entries()].sort(([a], [b]) => b.localeCompare(a)).slice(0, 5);
    if (lately.filter(([, parts]) => parts.has(nowPart)).length < 3) return [];
    const of = (...tools: string[]) => look.tiles.filter((s) => tools.includes(s.tile.tool)).slice(0, 1);
    const wanted = nowPart === 'morning' ? [...of('calendar_agenda'), ...of('get_weather')] : [...of('calendar_agenda'), ...of('my_habits', 'my_kitchen')];
    const ops = wanted.length ? toFront(look, wanted) : [];
    if (!ops.length) return [];
    return [{ subject: nowPart, title: `Put ${listed(wanted.map((s) => tileName(s.tile)))} first`, reason: nowPart === 'morning' ? 'You look at this board in the morning.' : 'You look at this board in the evening.', ops, score: 40, when: 'tidy' }];
  },

  frozen_copy: (look) =>
    look.tiles.flatMap((s): Draft[] => {
      const age = s.tile.tool === PINNED && s.tile.addedAt ? Math.floor((look.now.getTime() - Date.parse(s.tile.addedAt)) / DAY) : 0;
      if (age <= 14) return [];
      const live = liveTileFor(s.tile);
      if (!live || look.tiles.some((x) => tileIdentityOf(x.tile) === tileIdentityOf(live))) return [];
      const name = tileName(live);
      return [
        {
          subject: s.tile.id,
          title: `Make ${name} live`,
          reason: `This copy is ${age} days old.`,
          ops: [{ op: 'remove', tileId: s.tile.id }, add({ ...live, ...(s.tile.size ? { size: s.tile.size } : {}) }, s.index, s.tile.sectionId)],
          score: 42,
          when: 'tidy'
        }
      ];
    })
};

export const SUGGESTION_RULES: readonly string[] = Object.keys(RULES);

/** The live tile that shows what a card kept from chat showed, read from the card itself. */
export const liveTileFor = (tile: BoardTile): NewTile | null => {
  const card = tile.snapshot;
  if (!card || !card.data || typeof card.data !== 'object') return null;
  const d = card.data as Record<string, unknown>;
  const at = (k: string, of: unknown = d) => (of && typeof of === 'object' ? text((of as Record<string, unknown>)[k]) : '');
  const make = (tool: string, args: Record<string, unknown>, label: string): NewTile | null =>
    Object.values(args).every((v) => (Array.isArray(v) ? v.length > 0 : !!v)) ? { tool, args, label: (tile.label || label).slice(0, 60), density: tile.density } : null;
  switch (card.type) {
    case 'stock_quote':
      return at('exchange') === 'CoinGecko' ? make('crypto_price', { coin: at('name').toLowerCase() || at('symbol').toLowerCase() }, at('name') || at('symbol')) : make('get_stock', { symbol: at('symbol') }, shortCompany(at('name') || at('symbol')));
    case 'weather':
      return make('get_weather', { location: at('location') }, `Weather in ${at('location').split(',')[0]}`);
    case 'news_results':
      return make('get_news', { query: at('query') }, `${at('query')} news`);
    case 'places_results':
      return /your location/i.test(at('near')) ? null : make('find_places', { query: at('query'), near: at('near') }, at('query'));
    case 'currency_converter':
      return make('convert_currency', { from: at('from'), to: at('to') }, `${at('from')} to ${at('to')}`);
    case 'flight_status':
      return make('get_flight_status', { flightNumber: at('flightNumber') }, at('flightNumber'));
    case 'directions':
      return make('get_directions', { from: at('label', d.origin), to: at('label', d.destination) }, `To ${at('label', d.destination)}`);
    case 'ticker_tape':
      return make('get_ticker_tape', { symbols: (Array.isArray(d.items) ? d.items : []).map((i) => at('symbol', i)).filter(Boolean) }, 'Prices');
    default:
      return null;
  }
};

// ---------------------------------------------------------------- choosing ------

const WHEN = { now: 2, soon: 1, tidy: 0 } as const;
export const MAX_SUGGESTIONS = 3;

/** Changes that only rearrange: nothing is added, removed, retargeted or renamed. */
const SAFE_OPS: ReadonlySet<BoardOp['op']> = new Set(['move', 'size', 'section_add', 'section_update', 'section_remove', 'refresh']);
export const isRearrangement = (s: Pick<BoardSuggestion, 'ops'>): boolean => s.ops.length > 0 && s.ops.every((o) => SAFE_OPS.has(o.op));

const lookAt = (board: Board, summaries: TileSummaries, signals: BoardSignals, now: Date, opts: SuggestOptions): Look => {
  const today = dayOf(now)!;
  const purpose = purposeOf(board, summaries, now);
  const start = purpose?.kind === 'trip' ? dayOf(purpose.start) : null;
  const end = start ? dayOf(purpose!.end) ?? start : null;
  return {
    board,
    tiles: board.tiles.map((tile, index) => ({ tile, index, said: summaries[tile.id], used: signals.tiles[tile.id] })),
    signals,
    now,
    today,
    purpose,
    trip: start && end ? { place: purpose!.subject, start, end, startsIn: daysBetween(today, start), endedFor: daysBetween(end, today) } : null,
    home: opts.homeCurrency === undefined ? homeCurrency() : opts.homeCurrency
  };
};

/** Everything this board has a reason to offer, best first, without what was turned down. Empty when the board is locked or suggestions are off. */
export const suggest = (board: Board, summaries: TileSummaries, signals: BoardSignals, now: Date, opts: SuggestOptions = {}): BoardSuggestion[] => {
  if (board.locked || board.tidy === 'off' || !board.tiles.length) return [];
  const look = lookAt(board, summaries, signals, now, opts);
  const gone = signals.removed.filter((r) => now.getTime() - Date.parse(r.at) < 60 * DAY).map((r) => r.identity);
  const goneTools = new Set(gone.map((id) => id.split('|')[0]));
  const out: BoardSuggestion[] = [];
  for (const [rule, find] of Object.entries(RULES)) {
    for (const draft of find(look)) {
      const id = `${rule}:${draft.subject}`;
      if (isDismissed(signals, id, now)) continue;
      // Never offer back what the person took off.
      const added = draft.ops.flatMap((o) => (o.op === 'add' ? [o.tile] : []));
      if (added.some((t) => gone.includes(tileIdentityOf(t)) || (rule === 'missing_piece' && goneTools.has(t.tool)))) continue;
      const { applied } = applyOps(board, draft.ops, { now: now.toISOString(), newId: (p) => p });
      if (applied.length !== draft.ops.length) continue;
      out.push({ ...draft, id, rule, score: draft.score + ((signals.accepted[rule] ?? 0) >= 2 ? 15 : 0) });
    }
  }
  return out.sort((a, b) => WHEN[b.when] - WHEN[a.when] || b.score - a.score || a.id.localeCompare(b.id));
};

/**
 * What to show in this visit. Something that matters now always may appear; otherwise at most one suggestion the person has
 * not seen before joins per visit, and turning it down does not bring the next one.
 */
export const pickForVisit = (all: readonly BoardSuggestion[], signals: BoardSignals): BoardSuggestion[] => {
  const visit = signals.visits[signals.visits.length - 1] ?? '';
  let room = Object.values(signals.shown).some((at) => at >= visit) ? 0 : 1;
  return all
    .filter((s) => {
      if (s.when === 'now' || signals.shown[s.id]) return true;
      if (!room) return false;
      room -= 1;
      return true;
    })
    .slice(0, MAX_SUGGESTIONS);
};

/** The tiles a suggestion changes, to outline them. */
export const touchedTiles = (s: Pick<BoardSuggestion, 'ops'>): string[] => [
  ...new Set(s.ops.flatMap((o) => ('tileId' in o ? [o.tileId] : 'tileIds' in o ? o.tileIds ?? [] : [])))
];
