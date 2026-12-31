// Making a tile from words ("weather tokyo", "a packing list for Lisbon", "NVDA") and pointing an existing
// tile at something else ("change the weather to Porto"). Nothing here guesses: words that do not name one
// clear thing give null, and the planner or a question takes over.
import type { BoardOp, BoardTile, NewTile } from '../../shared/board/types';
import { PERSONAL_TILE_KINDS, personalKindOf, personalTile, viewOf } from '../../shared/board/tileKinds';
import { isEmbeddableVideo } from '../../components/chat/videoEmbed';
import { EMBED_TILE } from '../../components/chat/widgetCatalog';
import { CURRENCIES, cryptoOf, currencyOf, resolveWidgetIntent } from '../widgetIntent';
import { resolveKnownSymbol, resolveStockSymbol } from '../symbolResolve';
import { findDate, withoutTimeWords } from './dates';

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

const SMALL = new Set(['of', 'de', 'da', 'do', 'del', 'la', 'le', 'and', 'the', 'in', 'on']);
/** "tokyo" to "Tokyo"; anything the person already capitalised is left as typed. */
export const properCase = (s: string): string =>
  tidy(s)
    .split(' ')
    .map((w, i) => (/[A-Z]/.test(w) || (i > 0 && SMALL.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
const sentence = (s: string) => {
  const t = tidy(s);
  return t.charAt(0).toUpperCase() + t.slice(1);
};

const tile = (tool: string, args: Record<string, unknown>, label: string, density: NewTile['density'] = 'detailed'): NewTile => ({ tool, args, label: label.slice(0, 60), density });

/** Kinds of tile whose words carry over a list: "weather tokyo and paris" is two weather tiles. */
export type CarriedNoun = 'weather' | 'news' | 'videos' | 'stock' | 'map' | 'flight' | 'crypto';

const HEAD: { noun: CarriedNoun; re: RegExp }[] = [
  { noun: 'weather', re: /\b(?:weather|forecast|temperature)\b/i },
  { noun: 'news', re: /\b(?:news|headlines)\b/i },
  { noun: 'videos', re: /\b(?:videos?|tutorials?|clips?)\b/i },
  { noun: 'map', re: /\bmaps?\b/i },
  { noun: 'flight', re: /\bflights?\b/i },
  { noun: 'stock', re: /\b(?:stocks?|shares?|tickers?)\b/i },
  { noun: 'crypto', re: /\b(?:crypto|coins?)\b/i }
];
export const carriedNounOf = (phrase: string): CarriedNoun | undefined => HEAD.find((h) => h.re.test(phrase))?.noun;

/** What is left of a phrase once its noun and the joining words are gone: "weather in tokyo" is "tokyo". */
const valueOf = (phrase: string, noun: RegExp): string =>
  tidy(
    phrase
      .replace(noun, ' ')
      .replace(/^\s*(?:the|a|an|some|my|latest|live|current)\b/i, ' ')
      .replace(/^\s*(?:in|at|for|about|on|of|from|near|to|search(?:ing)?\s+for)\b/i, ' ')
      .replace(/\b(?:in|at|for|about|on|of)\s*$/i, ' ')
      .replace(/\b(?:widget|tile|card)\b/gi, ' ')
  ).replace(/^(?:in|at|for|about|on|of|the)\s+/i, '');

const NEWS_SECTIONS: Record<string, string> = { world: 'world', business: 'business', technology: 'technology', tech: 'technology', science: 'science', sports: 'sports', sport: 'sports', health: 'health' };

const make: Record<CarriedNoun, (value: string) => NewTile | null> = {
  weather: (v) => {
    const place = withoutTimeWords(v).replace(/^(?:here|near\s+me|outside|my\s+(?:city|town|area|location)|where\s+i\s+(?:am|live))$/i, '');
    return place ? tile('get_weather', { location: properCase(place) }, `Weather · ${properCase(place)}`) : null;
  },
  news: (v) => {
    const topic = v.replace(/^(?:latest|breaking)$/i, '');
    const section = NEWS_SECTIONS[topic.toLowerCase()];
    if (section) return tile('get_news', { topic: section }, `${sentence(section)} news`);
    if (!topic || /^(?:top|main|big)$/i.test(topic)) return tile('get_news', { topic: 'top' }, 'Top headlines');
    const about = resolveKnownSymbol(topic)?.name ?? topic;
    return tile('get_news', { query: about }, `News · ${about}`);
  },
  videos: (v) => (v ? tile('video_search', { query: v }, `Videos · ${v}`) : null),
  map: (v) => {
    const places = v.split(/\s*,\s*|\s+and\s+/i).map(properCase).filter(Boolean);
    return places.length ? tile('show_map', { places }, `Map · ${places.length > 2 ? `${places[0]} and ${places.length - 1} more` : places.join(' and ')}`) : null;
  },
  flight: (v) => {
    const m = v.toUpperCase().match(/\b([A-Z][A-Z0-9])\s?(\d{1,4})\b/);
    return m ? tile('get_flight_status', { flightNumber: `${m[1]}${m[2]}` }, `Flight ${m[1]}${m[2]}`, 'compact') : null;
  },
  stock: (v) => {
    const s = resolveKnownSymbol(v) ?? resolveStockSymbol(v);
    return s ? tile('get_stock', { symbol: s.symbol }, s.name, 'compact') : null;
  },
  crypto: (v) => {
    const c = cryptoOf(v);
    if (c) return tile('crypto_price', { coin: c.coin }, c.name, 'compact');
    return /^[\w-]+$/.test(v) ? tile('crypto_price', { coin: v.toLowerCase() }, properCase(v), 'compact') : null;
  }
};

const FOOD_OR_PLACE = /\b(restaurants?|coffee|caf[eé]s?|ramen|sushi|pizza|tapas|brunch|breakfast|lunch|dinner|bakery|bakeries|bars?|pubs?|hotels?|museums?|attractions?|things\s+to\s+(?:do|see)|sights?|gyms?|parks?|pharmac(?:y|ies)|shops?|places)\b/i;

/** The person's own data: "a packing list for Lisbon", "countdown to 14 March", "a note: call the bank". */
const ownTile = (phrase: string, now: Date): NewTile | null => {
  const own = personalKindOf(phrase);
  if (!own) return null;
  if (own.tool === 'my_trip') {
    const city = tidy(withoutTimeWords(phrase.match(/\b(?:for|to|in)\s+(?!my\b|our\b|the\b)(.+)$/i)?.[1] ?? '')).replace(/\btrip\b/i, '').trim();
    const place = city ? properCase(city) : '';
    const base = personalTile(own.tool, own.view);
    return place ? personalTile(own.tool, own.view, { args: { destination: place }, label: `${base.label} · ${place}` }) : base;
  }
  if (own.tool === 'my_pad' && own.view === 'countdown') {
    const when = findDate(phrase, now);
    const rest = tidy(
      (when ? phrase.replace(new RegExp(when.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ') : phrase)
        .replace(/\bcount\s*-?\s*down\b/i, ' ')
        .replace(/^\s*(?:a|an|the|my)\b/i, ' ')
        .replace(/^\s*(?:to|for|until|till|on)\b/i, ' ')
        .replace(/\b(?:on|to|at|until)\s*$/i, ' ')
    ).replace(/^(?:my|the)\s+/i, '');
    const title = rest ? sentence(rest) : when ? sentence(when.text) : '';
    if (!title && !when) return personalTile(own.tool, own.view);
    return personalTile(own.tool, own.view, { args: { ...(title ? { title } : {}), ...(when ? { at: when.start } : {}) }, label: title ? `Countdown · ${title}` : 'Countdown' });
  }
  if (own.tool === 'my_pad' && own.view === 'note') {
    // Its words go into the note itself, not into the tile's name.
    const text = phrase.match(/\bnotes?\b\s*(?::|-|saying|that\s+says|to)\s*(.+)$/i)?.[1]?.trim();
    return personalTile(own.tool, own.view, text ? { args: { text } } : undefined);
  }
  if ((own.tool === 'my_pad' && own.view === 'checklist') || (own.tool === 'my_kitchen' && own.view === 'shopping')) {
    const about = phrase.match(/list\s+for\s+(.+)$/i)?.[1];
    const base = personalTile(own.tool, own.view);
    return about ? personalTile(own.tool, own.view, { label: `${base.label} \u00b7 ${sentence(about)}`.slice(0, 60) }) : base;
  }
  if (own.tool === 'my_kitchen' && own.view === 'recipe') {
    const dish = phrase.match(/\brecipes?\s+for\s+(.+)$/i)?.[1];
    return dish ? personalTile(own.tool, own.view, { args: { title: sentence(dish) }, label: `Recipe · ${sentence(dish)}` }) : personalTile(own.tool, own.view);
  }
  if (own.tool === 'my_study') {
    const course = phrase.match(/\b(?:for|in|on)\s+(.+)$/i)?.[1];
    const label = personalTile(own.tool, own.view).label;
    return course ? personalTile(own.tool, own.view, { args: { course: sentence(course) }, label: `${label} · ${sentence(course)}` }) : personalTile(own.tool, own.view);
  }
  return personalTile(own.tool, own.view);
};

export type MakeResult =
  | { tile: NewTile }
  /** The tile is clear but one detail is missing: "add the weather" does not say where. */
  | { needs: 'place' | 'topic' | 'flight' | 'route'; noun: CarriedNoun | 'directions' }
  | null;

export const makeTile = (raw: string, now: Date, carry?: CarriedNoun): MakeResult => {
  const phrase = tidy(raw.replace(/[.!]+$/, ''));
  if (!phrase) return null;
  if (/^https?:\/\/\S+$/i.test(phrase)) return isEmbeddableVideo(phrase) ? { tile: tile(EMBED_TILE, { url: phrase }, 'Video') } : null;
  const bare = tidy(phrase.replace(/^(?:a|an|the|some|another)\s+/i, '').replace(/\s+(?:widget|tile|card)$/i, ''));

  if (/^(?:directions|route|commute)\b|\bdirections\b/i.test(bare)) {
    const a = bare.match(/\bfrom\s+(.+?)\s+to\s+(.+)$/i);
    const b = bare.match(/\bto\s+(.+?)\s+from\s+(.+)$/i);
    const [from, to] = a ? [a[1], a[2]] : b ? [b[2], b[1]] : [];
    return from && to ? { tile: tile('get_directions', { from: tidy(from), to: tidy(to) }, `${sentence(from)} → ${sentence(to)}`) } : { needs: 'route', noun: 'directions' };
  }

  // "Tesla stock price", "Apple shares": a company known by name, with the words people put after it.
  const company = bare.match(/^(.+?)\s+(?:stocks?|shares?)(?:\s+(?:price|quote|chart))?$/i)?.[1] ?? bare.match(/^(.+?)\s+(?:price|quote|chart)$/i)?.[1];
  const listed = company && !/^(?:my|more|some|other|new)$/i.test(company) ? resolveKnownSymbol(company) : null;
  if (listed) return { tile: tile('get_stock', { symbol: listed.symbol }, listed.name, 'compact') };

  const head = HEAD.find((h) => h.re.test(bare));
  // Food and sights near somewhere, before the bare nouns: "coffee near Shibuya", "restaurants in Porto".
  if (!head && FOOD_OR_PLACE.test(bare) && !personalKindOf(phrase)) {
    const m = bare.match(/^(.*?)\s+(?:near|in|around|close\s+to)\s+(.+)$/i);
    const what = tidy((m ? m[1] : bare).replace(/^(?:good|best|find|show|nice)\s+/i, '').replace(/\s+(?:nearby|near\s+me|around\s+here)$/i, ''));
    const near = m && !/^(?:me|here|my\s+area)$/i.test(m[2]) ? properCase(m[2]) : undefined;
    if (what) return { tile: tile('find_places', { query: what, ...(near ? { near } : {}) }, near ? `${sentence(what)} near ${near}` : sentence(what)) };
  }
  if (!head || head.noun === 'crypto') {
    const own = ownTile(phrase, now);
    if (own) return { tile: own };
  } else if (/\bmy\s+(?:stocks|shares)\b/i.test(phrase)) return { tile: personalTile('my_holdings', 'summary') };

  // A pair of currencies, before "to" is read as anything else.
  const pair = bare.match(/^(?:convert\s+)?(?:[\d.,]+\s+)?([a-z]{3})\s*(?:to|in|into|\/|->|→)\s*([a-z]{3})$/i);
  if (pair && CURRENCIES.has(pair[1].toLowerCase()) && CURRENCIES.has(pair[2].toLowerCase())) {
    const [from, to] = [pair[1].toUpperCase(), pair[2].toUpperCase()];
    return { tile: tile('exchange_rate', { from, to }, `${from} → ${to}`, 'compact') };
  }

  if (head) {
    const value = valueOf(bare, head.re);
    const t = make[head.noun](value);
    if (t) return { tile: t };
    if (head.noun === 'weather') return { needs: 'place', noun: 'weather' };
    if (head.noun === 'map' && !value) return { needs: 'place', noun: 'map' };
    if (head.noun === 'videos') return { needs: 'topic', noun: 'videos' };
    if (head.noun === 'flight') return { needs: 'flight', noun: 'flight' };
    if (value || head.noun !== 'crypto') return null;
  }

  // One thing that is known by name.
  const coin = cryptoOf(bare);
  if (coin) return { tile: tile('crypto_price', { coin: coin.coin }, coin.name, 'compact') };
  const code = currencyOf(bare);
  if (code) {
    const [from, to] = code === 'USD' ? ['USD', 'EUR'] : ['USD', code];
    return { tile: tile('exchange_rate', { from, to }, `${from} → ${to}`, 'compact') };
  }
  const sym = resolveKnownSymbol(bare.replace(/\s+(?:price|quote)$/i, ''));
  if (sym) return { tile: tile('get_stock', { symbol: sym.symbol }, sym.name, 'compact') };

  const s = resolveWidgetIntent(phrase).find((x) => !x.guess);
  if (s?.ready) return { tile: { ...tile(s.def.tool, s.args, s.label, s.density), ...(s.view ? { view: s.view } : {}) } };

  if (carry) {
    const t = make[carry](bare);
    if (t) return { tile: t };
  }
  return null;
};

/** Point one tile at something else, or null when the new thing does not fit this kind of tile. */
export const changeTile = (t: BoardTile, raw: string): Extract<BoardOp, { op: 'update' }> | null => {
  const v = tidy(raw.replace(/[.!]+$/, ''));
  if (!v) return null;
  const to = (args: Record<string, unknown>, label: string): Extract<BoardOp, { op: 'update' }> => ({ op: 'update', tileId: t.id, args, label: label.slice(0, 60) });
  const from = (n: NewTile | null) => (n ? to(n.args, n.label ?? '') : null);
  const kind = PERSONAL_TILE_KINDS[t.tool];
  if (kind) {
    const own = personalKindOf(v);
    const view = own?.tool === t.tool ? own.view : Object.keys(kind.views).find((k) => k === v.toLowerCase());
    return view && view !== viewOf(t) ? { op: 'update', tileId: t.id, view, label: kind.views[view].label } : null;
  }
  const other = carriedNounOf(v);
  switch (t.tool) {
    case 'get_weather':
      return other && other !== 'weather' ? null : resolveKnownSymbol(v) && !/^[A-Z]?[a-z]/.test(v) ? null : from(make.weather(valueOf(v, HEAD[0].re) || v));
    case 'get_news':
      return other && other !== 'news' ? null : from(make.news(valueOf(v, HEAD[1].re)));
    case 'video_search':
      return other && other !== 'videos' ? null : from(make.videos(valueOf(v, HEAD[2].re)));
    case 'get_stock': {
      if (cryptoOf(v)) return null;
      const s = resolveKnownSymbol(v.replace(/\s+(?:stock|shares?|price)$/i, ''));
      return s ? to({ symbol: s.symbol }, s.name) : null;
    }
    case 'crypto_price':
      if (!cryptoOf(v) && resolveKnownSymbol(v)) return null;
      return from(make.crypto(v.replace(/\s+(?:price|coin)$/i, '')));
    case 'exchange_rate':
    case 'convert_currency': {
      const pair = v.match(/\b([a-z]{3})\s*(?:to|\/|->|→|and)\s*([a-z]{3})\b/i);
      const a = pair ? currencyOf(pair[1]) : String(t.args.from ?? 'USD');
      const b = pair ? currencyOf(pair[2]) : currencyOf(v);
      return a && b && a !== b ? to({ ...t.args, from: a, to: b }, `${a} → ${b}`) : null;
    }
    case 'show_map':
      return other && other !== 'map' ? null : from(make.map(valueOf(v, HEAD[3].re) || v));
    case 'get_flight_status':
      return from(make.flight(v));
    case 'find_places': {
      const m = v.match(/^(.*?)\s*\b(?:near|in|around)\s+(.+)$/i);
      const near = m ? properCase(m[2]) : undefined;
      const what = m ? tidy(m[1]) : FOOD_OR_PLACE.test(v) || !t.args.near ? v : '';
      const query = what || String(t.args.query ?? '');
      const around = near ?? (what ? (t.args.near as string | undefined) : properCase(v));
      return query ? to({ ...t.args, query, ...(around ? { near: around } : {}) }, around ? `${sentence(query)} near ${around}` : sentence(query)) : null;
    }
    case 'get_directions': {
      const m = v.match(/^(?:from\s+)?(.+?)\s+to\s+(.+)$/i);
      const a = m ? tidy(m[1]) : String(t.args.from ?? '');
      const b = m ? tidy(m[2]) : v;
      return a && b ? to({ ...t.args, from: a, to: b }, `${sentence(a)} → ${sentence(b)}`) : null;
    }
    case 'compare_stocks':
    case 'get_ticker_tape': {
      const syms = v.split(/\s*,\s*|\s+(?:and|vs\.?|versus)\s+/i).map((x) => resolveKnownSymbol(x));
      return syms.length >= (t.tool === 'compare_stocks' ? 2 : 1) && syms.every(Boolean) ? to({ ...t.args, symbols: syms.map((s) => s!.symbol) }, syms.map((s) => s!.name).join(t.tool === 'compare_stocks' ? ' vs ' : ', ')) : null;
    }
    case 'calendar_agenda': {
      const view = v.toLowerCase().match(/\b(agenda|week|month)\b/)?.[1];
      return view ? to({ ...t.args, view }, view === 'agenda' ? 'Calendar' : sentence(view)) : null;
    }
    case 'email_inbox': {
      const box = /\bunread\b/i.test(v) ? 'unread' : /\b(inbox|all|everything)\b/i.test(v) ? 'inbox' : null;
      return box ? to({ ...t.args, box }, box === 'unread' ? 'Unread email' : 'Inbox') : null;
    }
    case 'sky_tonight': {
      const place = withoutTimeWords(v).replace(/^(?:the\s+)?(?:night\s+)?sky\s+(?:over|in|at|above)\s+/i, '');
      return place && !other ? to({ ...t.args, place: properCase(place) }, `Sky over ${properCase(place)}`) : null;
    }
    case 'get_market_sentiment': {
      const market = v.toLowerCase().match(/\b(stocks|crypto|both)\b/)?.[1];
      return market ? to({ ...t.args, market }, market === 'crypto' ? 'Crypto mood' : market === 'stocks' ? 'Stock market mood' : 'Fear & Greed') : null;
    }
    case 'get_predictions':
      return to({ ...t.args, query: v }, `Odds · ${v}`);
    default:
      return null;
  }
};
