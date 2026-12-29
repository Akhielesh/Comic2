// Boards that can be built on the device, with no model: the words after "a board for…" name a goal the app
// already knows how to lay out, or list the tiles outright. Anything else is the planner's job.
import type { BoardPurpose, NewTile } from '../../shared/board/types';
import { personalTile } from '../../shared/board/tileKinds';
import { currencyOfPlace, isKnownPlace } from './places';
import { cryptoOf } from '../widgetIntent';
import { resolveKnownSymbol } from '../symbolResolve';
import { findDate, withoutTimeWords } from './dates';
import { properCase } from './tileSpecs';

export interface BoardPlan {
  name: string;
  icon?: string;
  reason?: string;
  purpose?: BoardPurpose;
  sections?: { title: string; tiles: number[] }[];
  tiles: NewTile[];
}

const live = (tool: string, args: Record<string, unknown>, label: string, size: NewTile['size']): NewTile => ({ tool, args, label, size, density: size === 's' || size === 'm' ? 'compact' : 'detailed' });

/** "plan a trip to Lisbon next weekend", "a board for my Tokyo trip, 3 to 9 April": the place and any dates. */
export const tripIn = (raw: string, now: Date): { place: string; start?: string; end?: string } | null => {
  const when = findDate(raw, now);
  const text = withoutTimeWords(when ? raw.replace(new RegExp(when.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ') : raw).split(/\s*[:;]\s*/)[0];
  const m =
    text.match(/\b(?:trip|travel(?:ling|ing)?|holiday|vacation|visit|getaway|going|weekend|planner|flying)\b.*?\b(?:to|in|for)\s+(?:my\s+|our\s+|the\s+)?([^,.!?]+)/i) ??
    text.match(/\b(?:for|about|on)\s+(?:my\s+|our\s+|the\s+|a\s+)?([^,.!?]+?)\s+(?:trip|holiday|vacation|getaway|visit|weekend)\b/i) ??
    text.match(/^(?:(?:a|an|my|our|plan|new)\s+)*([^,.!?]+?)\s+(?:trip|holiday|vacation|getaway)\b/i);
  const place = m?.[1].replace(/\b(?:board|dashboard|trip|with|and|on|from|for)\b.*$/i, '').replace(/\s+/g, ' ').trim();
  if (!place || place.split(' ').length > 4 || /^(?:a|my|the|our|next|this|new|plan)$/i.test(place)) return null;
  return { place: properCase(place), ...(when ? { start: when.start, ...(when.end ? { end: when.end } : {}) } : {}) };
};

const trip = (t: { place: string; start?: string; end?: string }, homeCurrency: string): BoardPlan => {
  const local = currencyOfPlace(t.place);
  const own = { args: { destination: t.place } };
  const tiles: NewTile[] = [
    live('get_weather', { location: t.place }, `Weather · ${t.place}`, 'm'),
    personalTile('my_trip', 'timeline', own),
    personalTile('my_trip', 'packing', own),
    live('find_places', { query: 'things to see', near: t.place }, `See in ${t.place}`, 'l'),
    live('show_map', { places: [t.place] }, `Map · ${t.place}`, 'l'),
    ...(local && local !== homeCurrency ? [live('exchange_rate', { from: homeCurrency, to: local }, `${homeCurrency} → ${local}`, 's')] : []),
    live('get_news', { query: t.place }, `News · ${t.place}`, 'l')
  ];
  return { name: `Trip · ${t.place}`, icon: '✈️', reason: `Planning a trip to ${t.place}.`, purpose: { kind: 'trip', subject: t.place, start: t.start, end: t.end, source: 'you' }, tiles };
};

const PLANS: { re: RegExp; build: () => BoardPlan }[] = [
  {
    re: /\b(spending|budget(?:ing)?|expenses?|money|finances|bills)\b/,
    build: () => ({
      name: 'Money', icon: '💳', reason: 'What came in, what went out and what is due.', purpose: { kind: 'money', source: 'you' },
      tiles: [personalTile('my_money', 'month'), personalTile('my_money', 'categories'), personalTile('my_money', 'upcoming'), personalTile('my_money', 'recurring')]
    })
  },
  {
    re: /\b(meals?|recipes?|cooking|kitchen|groceries|dinners?)\b/,
    build: () => ({
      name: 'Kitchen', icon: '🍳', reason: 'The week’s meals and what to buy for them.', purpose: { kind: 'kitchen', source: 'you' },
      tiles: [personalTile('my_kitchen', 'week'), personalTile('my_kitchen', 'shopping'), personalTile('my_kitchen', 'recipe')]
    })
  },
  {
    re: /\b(habits?|workouts?|fitness|health|exercise)\b/,
    build: () => ({
      name: 'Habits', icon: '🌱', reason: 'Today’s habits and how they are going.', purpose: { kind: 'health', source: 'you' },
      tiles: [personalTile('my_habits', 'today'), personalTile('my_habits', 'streaks'), personalTile('my_habits', 'trend')]
    })
  },
  {
    re: /\b(my\s+)?(emails?|inbox|mail)\b/,
    build: () => ({
      name: 'Inbox', icon: '✉️', reason: 'The messages that need an answer, beside the day ahead.', purpose: { kind: 'inbox', source: 'you' },
      tiles: [personalTile('important_mail'), live('calendar_agenda', { view: 'agenda' }, 'Calendar', 'l'), personalTile('my_pad', 'checklist')]
    })
  },
  {
    re: /\b(my\s+)?(holdings|investments|portfolio)\b/,
    build: () => ({
      name: 'Investing', icon: '📊', reason: 'What you hold, beside the markets.', purpose: { kind: 'markets', source: 'you' },
      tiles: [personalTile('my_holdings', 'summary'), live('get_stock', { symbol: '^GSPC' }, 'S&P 500', 's'), live('get_market_sentiment', { market: 'both' }, 'Fear & Greed', 'm'), live('get_news', { topic: 'business' }, 'Business news', 'l')]
    })
  }
];

const study = (subject: string | undefined): BoardPlan => ({
  name: subject ? `Study · ${subject}` : 'Study', icon: '📚', reason: subject ? `Studying ${subject}.` : 'What to study next, and when it is due.', purpose: { kind: 'study', ...(subject ? { subject } : {}), source: 'you' },
  tiles: [
    personalTile('my_study', 'next', subject ? { args: { course: subject } } : undefined), personalTile('my_study', 'deadlines'), personalTile('my_study', 'cards'),
    ...(subject ? [live('video_search', { query: `${subject} tutorial` }, `Learn ${subject}`, 'l')] : [])
  ]
});

const markets = (): BoardPlan => ({
  name: 'Markets', icon: '📈', reason: 'The big indexes, the mood and the headlines.', purpose: { kind: 'markets', source: 'you' },
  tiles: [
    live('get_stock', { symbol: '^GSPC' }, 'S&P 500', 's'), live('get_stock', { symbol: '^IXIC' }, 'Nasdaq', 's'), live('crypto_price', { coin: 'bitcoin' }, 'Bitcoin', 's'),
    live('get_market_sentiment', { market: 'both' }, 'Fear & Greed', 'm'), live('get_news', { query: 'stock market' }, 'Market news', 'l')
  ]
});

const day = (): BoardPlan => ({
  name: 'My day', icon: '☀️', reason: 'The day ahead in one look.', purpose: { kind: 'day', source: 'you' },
  tiles: [live('calendar_agenda', { view: 'agenda' }, 'Calendar', 'l'), personalTile('my_pad', 'checklist'), personalTile('important_mail'), live('get_news', { topic: 'top' }, 'Top headlines', 'l')]
});

/** The subject of "a board about AI chips" once the framing words are gone. */
export const boardTopic = (raw: string): string =>
  raw
    .replace(/^.*?\b(?:boards?|dashboards?|spaces?)\b\s*(?:(?:for|about|on|of|to|with|called|named)\b)?\s*/i, '')
    .replace(/^(?:tracking|following|watching|track|follow|watch|studying|learning|the|my|our)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The person's own kinds of board: complete without a model, so they never wait for one. */
export const personalPlan = (raw: string): BoardPlan | null => {
  const text = raw.toLowerCase();
  if (/\b(stud(?:y|ying|ies)|exams?|revision|course|learn(?:ing)?)\b/.test(text)) {
    const about = raw.match(/\b(?:study(?:ing)?|learn(?:ing)?|revision|revising|exam|course)\s+(?:board\s+|dashboard\s+|plan\s+)?(?:for\s+|in\s+|on\s+)?(?:my\s+)?(.+)$/i)?.[1];
    const subject = about?.replace(/^(?:board|dashboard|plan|sprint)\s*(?:for|on|about)?\s*/i, '').replace(/\b(?:exams?|course|board|dashboard)\b/gi, '').replace(/\s+/g, ' ').trim();
    return study(subject && subject.split(' ').length <= 5 ? properCase(subject) : undefined);
  }
  return PLANS.find((p) => p.re.test(text))?.build() ?? null;
};

/** What the device can build when the planner cannot be reached: a trip, the markets, the day, or one clear topic. */
export const offlinePlan = (raw: string, now: Date, homeCurrency = 'USD'): BoardPlan | null => {
  const t = tripIn(raw, now);
  if (t) return trip(t, homeCurrency);
  const text = raw.toLowerCase();
  if (/\b(markets?|stocks?|trading|investing)\b/.test(text) && !/\b(farmers|flea|christmas)\b/.test(text)) return markets();
  if (/\b(morning|daily|day|briefing|today)\b/.test(text)) return day();
  if (!/\b(?:boards?|dashboards?|spaces?)\b/i.test(raw)) return null;
  const topic = withoutTimeWords(boardTopic(raw));
  if (!topic || topic.split(' ').length > 6) return null;
  if (isKnownPlace(topic)) return trip({ place: properCase(topic) }, homeCurrency);
  const asset = cryptoOf(topic) ?? resolveKnownSymbol(topic);
  if (asset) {
    const quote = 'coin' in asset ? live('crypto_price', { coin: asset.coin }, asset.name, 's') : live('get_stock', { symbol: asset.symbol }, asset.name, 's');
    return { name: asset.name, icon: '📈', reason: `Following ${asset.name}.`, purpose: { kind: 'markets', subject: asset.name, source: 'you' }, tiles: [quote, live('get_news', { query: asset.name }, `News · ${asset.name}`, 'l'), live('video_search', { query: asset.name }, `Videos · ${asset.name}`, 'l')] };
  }
  const name = topic.charAt(0).toUpperCase() + topic.slice(1);
  return { name, icon: '✨', reason: `Following ${topic}.`, purpose: { kind: 'general', subject: topic, source: 'you' }, tiles: [live('get_news', { query: topic }, `News · ${topic}`, 'l'), live('video_search', { query: topic }, `Videos · ${topic}`, 'l')] };
};
