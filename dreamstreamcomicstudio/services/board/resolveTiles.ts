// Which tile does a phrase mean? "the weather", "gold", "the first one", "all the stocks", "it".
// One clear match is acted on; several are asked about; none changes nothing.
import type { Board, BoardTile } from '../../shared/board/types';
import { PERSONAL_TILE_KINDS, viewOf } from '../../shared/board/tileKinds';
import { cryptoOf, currencyOf } from '../widgetIntent';
import { resolveKnownSymbol, symbolName } from '../symbolResolve';

export interface TileMatch {
  tileIds: string[];
  confidence: 'exact' | 'several' | 'none';
  /** The phrase named a group ("all the stocks", "both news tiles"), so acting on all of them is what was asked. */
  group?: boolean;
  /** The kind of tile the phrase names ("weather"), when it names one; lets a miss say "There is no weather tile". */
  noun?: string;
}

export interface TileNoun {
  id: string;
  /** What to call it: "There is no weather tile here". */
  name: string;
  re: RegExp;
  /** Words that mean more than one of them. */
  plural?: RegExp;
  tools: readonly string[];
  view?: string;
}

/** The words people use for each kind of tile. Order matters: the more specific word first. */
export const TILE_NOUNS: readonly TileNoun[] = [
  { id: 'econ', name: 'economic calendar', re: /\b(econ(omic)?\s+(calendar|events|releases))\b/, tools: ['get_econ_calendar'] },
  { id: 'earnings', name: 'earnings calendar', re: /\bearnings(\s+calendar)?\b/, tools: ['get_earnings_calendar'] },
  { id: 'filings', name: 'company filings', re: /\b(company\s+|sec\s+)?filings?\b/, tools: ['get_company_filings'] },
  { id: 'debt', name: 'debt clock', re: /\b(national\s+debt|debt\s+clock)\b/, tools: ['get_national_debt'] },
  { id: 'sentiment', name: 'market mood', re: /\b(fear\s*(and|&)?\s*greed|sentiment|market\s+mood)\b/, tools: ['get_market_sentiment'] },
  { id: 'yield', name: 'yield curve', re: /\byield(\s+curve)?s?\b/, tools: ['get_yield_curve'] },
  { id: 'odds', name: 'prediction markets', re: /\b(prediction\s+markets?|predictions|odds|polymarket)\b/, tools: ['get_predictions'] },
  { id: 'macro', name: 'economic indicators', re: /\b(macro(\s+indicators)?|indicators|inflation|cpi)\b/, tools: ['show_macro_tiles'] },
  { id: 'funding', name: 'funding rates', re: /\b(perp(\s+funding)?|funding(\s+rates?)?)\b/, tools: ['get_funding_rates'] },
  { id: 'stablecoins', name: 'stablecoins', re: /\bstablecoins?\b/, tools: ['get_stablecoins'] },
  { id: 'cot', name: 'positioning', re: /\b(cot(\s+positioning)?|positioning)\b/, tools: ['get_cot_positioning'] },
  { id: 'tape', name: 'market tape', re: /\b(ticker\s+tape|market\s+tape|tape)\b/, tools: ['get_ticker_tape'] },
  { id: 'compare', name: 'comparison', re: /\b(comparison|compare\s+chart)\b/, plural: /\bcomparisons\b/, tools: ['compare_stocks'] },
  { id: 'launches', name: 'rocket launches', re: /\b(rockets?|(rocket|space)\s+launch(es)?|launches)\b/, tools: ['space_launches'] },
  { id: 'matches', name: 'football matches', re: /\b(football|soccer|fixtures|match(es)?|league\s+table)\b/, tools: ['sports_matches'] },
  { id: 'books', name: 'books', re: /\b(books?|novels?|audiobooks?)\b/, plural: /\b(books|novels|audiobooks)\b/, tools: ['search_books'] },
  { id: 'products', name: 'products', re: /\b(products?(\s+finder)?|product\s+comparison)\b/, plural: /\bproducts\b/, tools: ['find_products'] },
  { id: 'cars', name: 'car chooser', re: /\b(cars?\s+(chooser|comparison|check)|compare\s+cars)\b/, tools: ['compare_cars'] },
  { id: 'gamedeals', name: 'game deals', re: /\b((video\s+|pc\s+|steam\s+)?games?\s+(deals?|sales?|prices?|wish\s*list)|steam\s+(deals?|sales?|wish\s*list))\b/, tools: ['find_game_deals'] },
  { id: 'medicines', name: 'medicine leaflet', re: /\b(medicines?|medications?|(medicine|drug)\s+(labels?|leaflets?)|leaflets?)\b/, tools: ['read_medicine_label'] },
  { id: 'recalls', name: 'recall check', re: /\b(recalls|recall\s+(check|watch|list)|(product|safety|food|car)\s+recalls?)\b/, tools: ['check_recalls'] },
  { id: 'departures', name: 'departures', re: /\b(departures?|departure\s+board|(trains?|trams?|bus(es)?)\s+times)\b/, tools: ['transit_departures'] },
  { id: 'flight', name: 'flight', re: /\bflights?(\s+status)?\b/, plural: /\bflights\b/, tools: ['get_flight_status'] },
  { id: 'directions', name: 'directions', re: /\b(directions?|route|commute)\b/, plural: /\broutes\b/, tools: ['get_directions'] },
  { id: 'map', name: 'map', re: /\bmaps?\b/, plural: /\bmaps\b/, tools: ['show_map'] },
  { id: 'sky', name: 'sky tonight', re: /\b((night|tonight['’]?s?)\s+sky|sky\s+(tonight|map)|star\s*gazing|(northern|southern)\s+lights|next\s+eclipse)\b/, tools: ['sky_tonight'] },
  { id: 'weather', name: 'weather', re: /\b(weather|forecasts?|temperatures?)\b/, plural: /\b(forecasts|temperatures)\b/, tools: ['get_weather'] },
  { id: 'news', name: 'news', re: /\b(news|headlines?|stories)\b/, tools: ['get_news'] },
  { id: 'videos', name: 'video', re: /\b(videos?|clips?|tutorials?)\b/, plural: /\b(videos|clips|tutorials)\b/, tools: ['video_search', 'embed'] },
  { id: 'fx', name: 'currency', re: /\b(fx|currenc(y|ies)|exchange\s+rates?|converter)\b/, plural: /\b(currencies|exchange\s+rates)\b/, tools: ['exchange_rate', 'convert_currency'] },
  { id: 'crypto', name: 'crypto', re: /\b(cryptos?|coins?)\b/, plural: /\b(cryptos|coins)\b/, tools: ['crypto_price'] },
  { id: 'stock', name: 'stock', re: /\b(stocks?|shares?|tickers?|quotes?)\b/, plural: /\b(stocks|tickers|quotes)\b/, tools: ['get_stock'] },
  { id: 'price', name: 'price', re: /\bprices?\b/, plural: /\bprices\b/, tools: ['get_stock', 'crypto_price'] },
  { id: 'places', name: 'places', re: /\b(places?|restaurants?|cafes?|food\s+spots?)\b/, plural: /\b(places|restaurants|cafes)\b/, tools: ['find_places'] },
  { id: 'packing', name: 'packing list', re: /\bpacking(\s+list)?\b/, tools: ['my_trip'], view: 'packing' },
  { id: 'itinerary', name: 'itinerary', re: /\b(itinerary|timeline)\b/, tools: ['my_trip'], view: 'timeline' },
  { id: 'bookings', name: 'bookings', re: /\b(bookings?|reservations?)\b/, tools: ['my_trip'], view: 'bookings' },
  { id: 'bills', name: 'bills', re: /\b(upcoming\s+)?bills?\b/, tools: ['my_money'], view: 'upcoming' },
  { id: 'recurring', name: 'recurring charges', re: /\b(subscriptions?|recurring(\s+charges)?)\b/, tools: ['my_money'], view: 'recurring' },
  { id: 'transactions', name: 'transactions', re: /\btransactions?\b/, tools: ['my_money'], view: 'activity' },
  { id: 'money', name: 'spending', re: /\b(spending|budget|expenses?|money|finances)\b/, tools: ['my_money'] },
  { id: 'shopping', name: 'shopping list', re: /\b(shopping|grocery|groceries)(\s+list)?\b/, tools: ['my_kitchen'], view: 'shopping' },
  { id: 'meals', name: 'meal plan', re: /\b(meal\s+plan|meals|menu)\b/, tools: ['my_kitchen'], view: 'week' },
  { id: 'recipe', name: 'recipe', re: /\brecipes?\b/, tools: ['my_kitchen'], view: 'recipe' },
  { id: 'cards', name: 'flashcards', re: /\bflash\s*cards?\b/, tools: ['my_study'], view: 'cards' },
  { id: 'deadlines', name: 'deadlines', re: /\b(deadlines?|assignments?)\b/, tools: ['my_study'], view: 'deadlines' },
  { id: 'study', name: 'study plan', re: /\b(study(ing)?(\s+plan)?|next\s+up)\b/, tools: ['my_study'] },
  { id: 'habits', name: 'habits', re: /\b(habits?|streaks?)\b/, tools: ['my_habits'] },
  { id: 'checklist', name: 'checklist', re: /\b(check\s*list|to\s*-?\s*dos?(\s+list)?|tasks?)\b/, tools: ['my_pad'], view: 'checklist' },
  { id: 'countdown', name: 'countdown', re: /\bcount\s*-?\s*downs?\b/, plural: /\bcount\s*-?\s*downs\b/, tools: ['my_pad', 'my_trip'], view: 'countdown' },
  { id: 'note', name: 'note', re: /\b(sticky\s+)?notes?\b/, plural: /\bnotes\b/, tools: ['my_pad'], view: 'note' },
  { id: 'portfolio', name: 'portfolio', re: /\b(portfolio|watch\s*list|holdings|investments)\b/, tools: ['build_portfolio', 'my_holdings'] },
  { id: 'calendar', name: 'calendar', re: /\b(calendars?|agenda|schedule|meetings)\b/, tools: ['calendar_agenda'] },
  { id: 'compose', name: 'compose email', re: /\bcompose(\s+e-?mail)?\b/, tools: ['email_compose'] },
  { id: 'email', name: 'email', re: /\b((important|unread)\s+)?(e-?mails?|inbox|gmail|mail)\b/, tools: ['email_inbox', 'important_mail'] },
  { id: 'game', name: 'game', re: /\b(games?|snake|breakout|brick\s+breaker|2048|memory\s+match)\b/, plural: /\bgames\b/, tools: ['play_game'] },
  { id: 'chat', name: 'Ask AI', re: /\b(ask\s+ai|assistant|chat(\s+box)?)\b/, tools: ['ai_chat'] },
  { id: 'trip', name: 'trip', re: /\btrip\b/, tools: ['trip_board', 'my_trip'] }
];

export const nounById = (id: string): TileNoun | undefined => TILE_NOUNS.find((n) => n.id === id);

export const plain = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']s\b/g, '')
    .replace(/[“”"‘’'·,:!?()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const FILLER = new Set('the a an my our your this that these those all both every each of on in for about tile tiles widget widgets card cards box one ones thing things chart charts panel block item items please from at to some'.split(' '));

const strings = (v: unknown): string[] =>
  typeof v === 'string' || typeof v === 'number' ? [String(v)] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];

/** What a person would call this tile. */
export const tileName = (t: Pick<BoardTile, 'label' | 'tool' | 'args' | 'view'>): string => {
  if (t.label) return t.label;
  if (typeof t.args.symbol === 'string') return symbolName(t.args.symbol);
  const kind = PERSONAL_TILE_KINDS[t.tool];
  if (kind) return kind.views[viewOf(t)!].label;
  const noun = TILE_NOUNS.find((n) => n.tools.includes(t.tool));
  const value = strings(t.args)[0];
  const name = noun ? noun.name.charAt(0).toUpperCase() + noun.name.slice(1) : t.tool.replace(/^(get|show|find)_/, '').replace(/_/g, ' ');
  return value ? `${name} · ${value}` : name;
};

/** The one value a tile is about: its symbol, coin, city or question. */
const primaryValues = (t: BoardTile): string[] => {
  const a = t.args;
  const one = [a.symbol, a.coin, a.location, a.query, a.topic, a.near, a.flightNumber, a.to].filter((v): v is string => typeof v === 'string');
  return [...one, ...(typeof a.symbol === 'string' ? [symbolName(a.symbol)] : []), ...(typeof a.location === 'string' ? [a.location.split(',')[0]] : [])].map(plain);
};

const sameAsset = (t: BoardTile, phrase: string): 'own' | 'listed' | null => {
  const coin = cryptoOf(phrase);
  const sym = resolveKnownSymbol(phrase);
  const code = currencyOf(phrase);
  const own = String(t.args.symbol ?? '').toUpperCase();
  const listed = strings([t.args.symbols, t.args.holdings]).map((s) => s.toUpperCase());
  if (coin && t.tool === 'crypto_price' && plain(String(t.args.coin ?? '')) === coin.coin) return 'own';
  if (code && (t.tool === 'exchange_rate' || t.tool === 'convert_currency') && (t.args.to === code || t.args.from === code)) return 'own';
  if (sym && own && own === sym.symbol.toUpperCase()) return 'own';
  if (sym && listed.includes(sym.symbol.toUpperCase())) return 'listed';
  return null;
};

const ORDINAL: Record<string, number> = { first: 0, '1st': 0, top: 0, second: 1, '2nd': 1, third: 2, '3rd': 2, fourth: 3, '4th': 3, fifth: 4, '5th': 4, sixth: 5, '6th': 5 };

const NONE: TileMatch = { tileIds: [], confidence: 'none' };
const hit = (tiles: BoardTile[], group = false, noun?: string): TileMatch =>
  !tiles.length
    ? { ...NONE, noun }
    : { tileIds: tiles.map((t) => t.id), confidence: tiles.length === 1 || group ? 'exact' : 'several', ...(group ? { group: true } : {}), noun };

export const resolveTiles = (phraseRaw: string, board: Pick<Board, 'tiles' | 'sections'>, lastTouchedId?: string): TileMatch => {
  const phrase = plain(phraseRaw);
  const tiles = board.tiles;
  if (!phrase || !tiles.length) return NONE;

  // Everything.
  if (/^(everything|all|all of (it|them)|all (the )?(tiles|widgets|cards)|every (tile|widget|card)|the (whole )?board|them all)$/.test(phrase)) return hit(tiles, true);

  // A label said exactly.
  const labelled = tiles.filter((t) => t.label && plain(t.label) === phrase.replace(/^(the|my) /, ''));
  if (labelled.length === 1) return hit(labelled);

  // It, this, that one: the tile last touched, or the only one there is.
  if (/^(it|this|that|this one|that one|(this|that|the|current|selected) (tile|widget|card|one))$/.test(phrase)) {
    const last = tiles.find((t) => t.id === lastTouchedId);
    return last ? hit([last]) : hit(tiles);
  }

  // "the first one", "tile 3", "the last two", "the second stock".
  const nth = phrase.match(/^(?:the )?(first|1st|top|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|last|bottom|(?:tile|widget|number|no\.?) ?(\d{1,2}))(?: (two|three|2|3))?(?: (.+))?$/);
  if (nth) {
    const rest = (nth[4] ?? '').split(' ').filter((w) => w && !FILLER.has(w)).join(' ');
    const inner = rest ? resolveTiles(rest, board, lastTouchedId) : null;
    // "top headlines" is a label or a topic, not a position, unless the words after it name tiles.
    if (!rest || inner?.tileIds.length) {
      const pool = inner ? tiles.filter((t) => inner.tileIds.includes(t.id)) : tiles;
      const n = nth[3] ? (nth[3] === 'two' || nth[3] === '2' ? 2 : 3) : 1;
      if (nth[1] === 'last' || nth[1] === 'bottom') return hit(pool.slice(-n), n > 1);
      const at = nth[2] ? Number(nth[2]) - 1 : ORDINAL[nth[1]];
      const picked = pool.slice(at, at + n);
      if (picked.length && !(nth[1] === 'top' && !!rest)) return hit(picked, n > 1);
    }
  }

  // A section by name: "the Markets section".
  const sec = phrase.match(/^(?:the )?(.+?) section$/);
  if (sec) {
    const s = board.sections?.find((x) => plain(x.title) === sec[1]);
    if (s) return hit(tiles.filter((t) => t.sectionId === s.id), true);
  }

  // The kind of tile, and whatever words are left after it.
  const noun = TILE_NOUNS.find((n) => n.re.test(phrase));
  const pool = noun ? tiles.filter((t) => noun.tools.includes(t.tool) && (!noun.view || viewOf(t) === noun.view || (!viewOf(t) && noun.tools.length === 1))) : tiles;
  const left = (noun ? phrase.replace(noun.re, ' ') : phrase).split(' ').filter((w) => w && !FILLER.has(w));
  const group =
    /\b(all|both|every|each|these|those)\b/.test(phrase) || /\b(tiles|widgets|cards)$/.test(phrase) || !!noun?.plural?.test(phrase);

  if (noun && !left.length) return pool.length ? hit(pool, group && pool.length > 1, noun.name) : { ...NONE, noun: noun.name };

  const words = left.join(' ');
  if (!words) return NONE;
  const best = (list: BoardTile[]): BoardTile[] => {
    const own = list.filter((t) => sameAsset(t, words) === 'own' || primaryValues(t).includes(words));
    if (own.length) return own;
    const said = list.filter((t) => {
      const hay = new Set([...plain(t.label ?? '').split(' '), ...strings(t.args).flatMap((s) => plain(s).split(' ')), ...(typeof t.args.symbol === 'string' ? plain(symbolName(t.args.symbol)).split(' ') : [])]);
      return left.every((w) => hay.has(w) || (w.length >= 4 && [...hay].some((h) => h.startsWith(w) || (h.length >= 4 && w.startsWith(h)))));
    });
    if (said.length) return said;
    return list.filter((t) => sameAsset(t, words) === 'listed');
  };
  const found = best(pool);
  if (found.length) return hit(found, group && found.length > 1, noun?.name);
  // "the Apple news" where the word before a noun belongs to a label of another kind ("Market news" pinned as a card).
  if (noun) {
    const byLabel = tiles.filter((t) => t.label && phrase.split(' ').filter((w) => !FILLER.has(w)).every((w) => plain(t.label!).split(' ').includes(w)));
    if (byLabel.length) return hit(byLabel, group && byLabel.length > 1, noun.name);
  }
  return NONE;
};

/** Chips to choose between tiles that share a name need more than the name: "News · AI chips", "News · Lisbon". */
export const tileChoices = (board: Pick<Board, 'tiles'>, ids: readonly string[]): { id: string; label: string }[] => {
  const list = ids.map((id) => board.tiles.find((t) => t.id === id)).filter((t): t is BoardTile => !!t);
  const names = list.map(tileName);
  return list.map((t, i) => {
    const twins = names.filter((n) => n === names[i]).length > 1;
    return { id: t.id, label: twins ? `${names[i]} (${board.tiles.findIndex((x) => x.id === t.id) + 1})` : names[i] };
  });
};
