// News that changes a trip: strikes, closures, floods, big events, new rules at the border. The headlines come from
// the app's news source; which of them matter is decided by the tables below, not by a model, so the same headline is
// always judged the same way. An empty list is a good answer, and is said as one; "could not check" is said too.

import type { TripBrief, TripGap, TripNewsItem, TripPlace } from '../../../../../shared/trip/types.js';
import { daysBetween } from '../../../../../shared/trip/when.js';
import { orStop } from '../../../lib/travel/wikimedia.js';
import { decodeGoogleNewsUrl, isGoogleNewsUrl } from '../../tools/googleNews.js';
import { fetchNews } from '../../tools/news.js';
import type { NewsItem } from '../../../../../apiTypes.js';
import type { TripJob } from '../contract.js';
import { plain } from '../read.js';

const MAX_ITEMS = 6;
const MAX_QUERIES = 6;
const DAYS_BACK = 30;
const ASK_MS = 12_000;
/** A strike of this week says nothing about a trip further off than this. */
const SOON_DAYS = 45;

// --------------------------------------------------------- what matters ------

export type NewsTopic = 'strike' | 'nature' | 'transport' | 'closure' | 'entry' | 'tickets' | 'event';

/** Words that settle the topic alone, and words that count only beside something a traveller uses. */
const TOPICS: { topic: NewsTopic; sure?: RegExp; with?: RegExp }[] = [
  {
    topic: 'strike',
    sure: /\b(?:general strikes?|transport strikes?|(?:rail|train|airport|airline|pilots?|metro|bus|ferry|transit|taxi|baggage)[\w ]{0,24} strikes?|strikes? (?:by|of|at|on|hits?|threat\w*)[\w ]{0,30}(?:rail|train|airport|airline|pilots?|metro|bus|ferry|transit|museum)\w*|industrial action|walkouts?|road ?blocks?|blockades?)\b/i,
    with: /\b(?:strikes?|protests?|demonstrations?|unrest|curfew|state of emergency)\b/i
  },
  {
    topic: 'nature',
    sure: /\b(?:floods?|flooding|landslides?|mudslides?|hurricane|typhoon|cyclone|earthquake|tsunami|wildfires?|volcan(?:o|ic)|eruption|heat ?wave|red alert|blizzard|avalanche)\b/i,
    with: /\b(?:storms?|heavy (?:rain|snow)s?|snowfall|monsoon|evacuat\w+|smoke)\b/i
  },
  {
    topic: 'transport',
    sure: /\b(?:flights? (?:cancell?ed|suspended|grounded|disrupted|resume\w*)|(?:cancell?ed|suspended|grounded|new direct|direct) flights?|airspace (?:closed|closure|reopens)|(?:rail|train|metro|ferry|bus) (?:services? )?(?:suspended|disrupt\w+|resumes?|halted|line (?:closed|reopens))|travel (?:disruption|chaos))\b/i
  },
  {
    topic: 'closure',
    with: /\b(?:clos(?:e|es|ed|ure|ures|ing)|shut(?:s|down|ting)?|suspend(?:s|ed|ing)?|suspension|re-?open(?:s|ed|ing)?|renovations?|restoration)\b/i
  },
  {
    topic: 'entry',
    sure: /\b(?:e-?visas?|visa(?:s|-free|-on-arrival)?|entry (?:rules?|requirements?|fees?|permits?|ban)|travel (?:advisory|advisories|warning|ban|authori[sz]ation)|tourist (?:tax|levy|fee)|tourism tax|ETIAS|border (?:clos\w+|control\w*|crossing\w*|reopen\w*)|departure tax)\b/i
  },
  {
    topic: 'tickets',
    sure: /\b(?:visitor (?:caps?|limits?|quota)|(?:caps?|limits?|cuts?) (?:on |the )?(?:number of )?(?:daily )?(?:visitors|tourists)|timed entry|ticket (?:sales?|system|platform|prices?)|(?:new|higher|raises?|increased?) (?:entrance|entry|admission|ticket) (?:fees?|prices?))\b/i
  },
  {
    topic: 'event',
    sure: /\b(?:festivals?|carnival|world cup|olympics?|expo 20\d\d|grand prix|marathon|papal visit|pope(?:'s)? visit|coronation|jubilee|public holiday)\b/i
  }
];
/** What a traveller uses. */
const TRAVEL = /\b(?:touris\w+|travell?ers?|travel|visitors?|airports?|flights?|airlines?|airspace|trains?|rail\w*|metro|subway|tram|bus(?:es)?|ferr(?:y|ies)|roads?|highways?|motorways?|border|museums?|galler(?:y|ies)|ruins?|citadel|temples?|parks?|trails?|beach(?:es)?|monuments?|cathedral|palace|castle|landmarks?|attractions?|sites?|hotels?|old town|unesco)\b/i;

/** Not news for a visitor, whatever words it uses: sport, crime, war words, markets, lists and offers. */
const NOT_THIS =
  /\b(?:air ?strikes?|drone|missiles?|lightning strikes?|strikes? (?:a )?(?:deal|gold|late|twice|price)|stock|shares|bonds?|lawsuit|goals?|striker|match|league|cup final|coach|vs\.?|quarter-?finals?|murder\w*|stabb\w+|shooting|shot dead|rape\w*|kidnap\w*|assault|trafficking|arrested|sentenced|body found|horror|horrif\w+|terrifying|nightmare|shocking|carnage|bloodbath|heartbreaking|best (?:hotels|restaurants|things|places|time)|things to do|where to (?:stay|eat)|how to|guide to|ultimate|deals?|giveaway|review|recipe|opinion|podcast|quiz|horoscope|school closures?|schools? close[sd]?|store closures?|closing (?:price|arguments|bell)|closes? (?:higher|lower|deal|round))\b/i;

/** The topics of a headline; none means it does not change a trip. */
export const topicsOf = (item: Pick<NewsItem, 'title' | 'snippet'>): NewsTopic[] => {
  if (NOT_THIS.test(item.title)) return [];
  // The headline decides. The snippet only helps to say what a loose word is about.
  const about = TRAVEL.test(`${item.title} ${item.snippet ?? ''}`);
  return TOPICS.filter((t) => t.sure?.test(item.title) || (about && t.with?.test(item.title))).map((t) => t.topic);
};

/** Topics that outlast a week: they matter for a trip months away. */
const LASTING: ReadonlySet<NewsTopic> = new Set(['closure', 'entry', 'tickets', 'event']);

// ------------------------------------------------------- is it about there ------

/** Peoples whose word is not the country's name with an ending. */
const PEOPLES: Record<string, string> = {
  france: 'french', spain: 'spanish', 'united kingdom': 'british|uk|britain|england|scotland|wales', netherlands: 'dutch', germany: 'german', greece: 'greek', turkey: 'turkish|turkiye', turkiye: 'turkish|turkey',
  switzerland: 'swiss', denmark: 'danish', sweden: 'swedish', poland: 'polish', ireland: 'irish', china: 'chinese', japan: 'japanese', portugal: 'portuguese', 'united states': 'us|usa|american|u s',
  thailand: 'thai', philippines: 'filipino|philippine', finland: 'finnish', norway: 'norwegian', argentina: 'argentine', iceland: 'icelandic', czechia: 'czech', 'czech republic': 'czech|czechia', 'united arab emirates': 'uae|emirates', 'south korea': 'korean|korea', 'new zealand': 'nz'
};

/** Does the text name the place, its country or its people? */
export const isAbout = (text: string, names: string[]): boolean => {
  const page = ` ${plain(text)} `;
  return names.some((n) => {
    const name = plain(n);
    if (name.length < 2) return false;
    if (page.includes(` ${name} `)) return true;
    if (PEOPLES[name]?.split('|').some((p) => page.includes(` ${p} `))) return true;
    // "Peruvian", "Italians", "Moroccan": the start of a one-word name with an ending.
    return !name.includes(' ') && name.length >= 4 && new RegExp(` (?:${name}|${name.slice(0, Math.max(4, name.length - 1))})(?:ans?|ians?|vians?|ns?|ese|is?|ish) `, 'u').test(page);
  });
};

/** Two headlines about one thing. */
const isSame = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((t) => new Set(plain(t).split(' ').filter((w) => w.length > 3)));
  if (!x.size || !y.size) return plain(a) === plain(b);
  const both = [...x].filter((w) => y.has(w)).length;
  // "Airport in Lima closed" and "Airport in Puno closed" share most words and are two stories.
  return both >= 3 && both / Math.min(x.size, y.size) >= 0.6;
};

/** The headlines worth a place on the board: about there, about the trip, recent, newest first, each story once. */
export const newsForTrip = (items: NewsItem[], names: string[], today: string, tripFrom: string): NewsItem[] => {
  const soon = daysBetween(today, tripFrom) <= SOON_DAYS;
  const out: NewsItem[] = [];
  const dated = items.filter((i) => {
    const age = i.publishedAt ? daysBetween(i.publishedAt.slice(0, 10), today) : NaN;
    return age >= -1 && age <= DAYS_BACK;
  });
  for (const item of dated.sort((a, b) => b.publishedAt!.localeCompare(a.publishedAt!))) {
    const topics = topicsOf(item);
    if (!topics.length || !(soon || topics.some((t) => LASTING.has(t)))) continue;
    if (!isAbout(`${item.title} ${item.snippet ?? ''}`, names) || out.some((o) => isSame(o.title, item.title))) continue;
    out.push(item);
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
};

// --------------------------------------------------------------- asking ------

const WORDS = '(strike OR closed OR closure OR flood OR flights OR train OR visa OR tourists OR festival OR protest)';
const quoted = (s: string): string => `"${s.replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim()}"`;

/** One question for each country, then one for each stop, as many as we ask. */
export const newsQueries = (stops: TripPlace[]): string[] => {
  const countries = [...new Set(stops.map((s) => s.country).filter((c): c is string => !!c))];
  const lists = [countries.map((c) => `${quoted(c)} travel ${WORDS} when:${DAYS_BACK}d`), stops.map((s) => `${quoted(s.name)} ${s.region ?? s.country ?? ''} ${WORDS} when:${DAYS_BACK}d`.replace(/\s+/g, ' '))];
  return [...new Set(lists.flat())].slice(0, MAX_QUERIES);
};

interface Heard {
  items: NewsItem[];
  /** An older list kept from before may miss today's news, so finding nothing in it proves nothing. */
  full: boolean;
}
/**
 * Null when the news could not be asked. The news source keeps its lists for a while itself. Its backup index must be
 * named with a link wherever its stories show, and the board has no place for that, so those stories stay out.
 */
const askNews = (query: string, signal: AbortSignal): Promise<Heard | null> =>
  orStop(fetchNews({ query }, signal, 24, { maxWaitMs: ASK_MS }).then((a) => (a.credit?.label === 'Google News' ? { items: a.items, full: !a.stale } : null)), signal, null);

const namesOf = (brief: TripBrief): string[] => [...new Set([...brief.stops.flatMap((s) => [s.name, s.country ?? '']), ...brief.mustDo])].filter(Boolean);

/** The publisher's own address behind the news service's link, when it can be read in time. */
const ownAddress = async (url: string, signal: AbortSignal): Promise<string> => {
  if (!isGoogleNewsUrl(url)) return url;
  const own = await orStop(decodeGoogleNewsUrl(url, AbortSignal.any([signal, AbortSignal.timeout(4_000)])), signal, null);
  return own?.startsWith('https://') ? own : url;
};

export const NO_NEWS = 'Nothing in the news that changes this trip';

export const newsJob: TripJob = {
  section: 'news',
  step: 'trip_news',
  ms: 18_000,
  key: (brief) => JSON.stringify(['news', brief.stops.map((s) => [s.name, s.country]), brief.mustDo, brief.windowFrom]),
  run: async ({ brief, today, signal }) => {
    const queries = newsQueries(brief.stops);
    const found = await Promise.all(queries.map((q) => askNews(q, signal)));
    signal.throwIfAborted();
    const heard = found.filter((f): f is Heard => !!f);
    const missed = found.length - heard.filter((h) => h.full).length;
    const picked = newsForTrip(heard.flatMap((h) => h.items), namesOf(brief), today, brief.windowFrom);
    if (!picked.length && missed === found.length) {
      const where = [...new Set(brief.stops.map((s) => s.country ?? s.name))].join(', ');
      const link = { label: 'Search the news', provider: 'Google News', template: `https://news.google.com/search?q=${encodeURIComponent(`${where} travel`.replace(/[{}]/g, ''))}` };
      const gaps: TripGap[] = [{ key: 'gap-news', section: 'news', text: 'The news could not be checked just now.', links: [link] }];
      return { patch: { gaps }, state: 'none', note: 'The news could not be checked' };
    }
    const news = await Promise.all(
      picked.map(async (item, i): Promise<TripNewsItem> => ({
        key: `news-${i + 1}`,
        title: item.title.slice(0, 200),
        url: await ownAddress(item.url, signal),
        site: item.source ?? item.sourceDomain ?? 'news.google.com',
        ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
        ...(item.snippet ? { snippet: item.snippet } : {})
      }))
    );
    const part = missed ? `, ${missed} of ${found.length} searches did not answer just now` : '';
    if (!news.length) return { patch: {}, state: 'none', note: `${NO_NEWS}${part}` };
    return { patch: { news }, state: missed ? 'partial' : 'ready', note: `${news.length} ${news.length === 1 ? 'story' : 'stories'} from the last ${DAYS_BACK} days${part}` };
  }
};
