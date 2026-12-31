// The sights of each stop: what the person asked for first, then what fits them, from the travel guide's listings.
// For the ones that matter most the official page and a search are read too, because a guide's prices are often old.
//
// A thing they asked for never disappears quietly: it is on the board with a source, or it is a gap with a link.

import { FREE_TO_ENTER } from '../../../../../shared/trip/free.js';
import type { TripBrief, TripGap, TripImage, TripPlace, TripSight } from '../../../../../shared/trip/types.js';
import { slug } from '../../../lib/travel/names.js';
import { articleFor, picturesFor, wikidataLinks, WIKIPEDIA_CREDIT, type Article, type PictureWish } from '../../../lib/travel/wikimediaPhotos.js';
import { kmBetween } from '../../../lib/travel/wikimedia.js';
import { askGuide, guideSource, listingWords, type Guide, type Listing } from '../../../lib/travel/wikivoyage.js';
import { namedQuery, osmPlaces } from '../../../lib/travel/overpass.js';
import { accessOf, needsAccess, shutToThem } from '../access.js';
import type { TripEnv, TripJob } from '../contract.js';
import { mapLink, placeWords } from '../links.js';
import type { PullDoc } from '../pull.js';
import { inTime, onMap, tellingWords } from '../reviews.js';
import { bookPoint, chooseSights, freeWhen, howManyAt, isAvoided, isFree, isWish, line, saysBook, sightOf, ticketPrice, visitMinutes, wishName, type Chosen } from './sightRead.js';

/** Searches are shared by the whole trip: this many are ours. */
const MAX_SEARCHES = 3;
/** Sights whose own pages are read for tickets and hours. */
const MAX_CHECKED = 6;
const MAX_SIGHTS = 40;
/** When the reading stops and what is there is handed in, a good while before the engine would stop it. */
const READ_MS = 19_000;
/** A guide's price is preferred to another page's only while somebody checked it this recently. */
const FRESH_DAYS = 540;

export interface StopSights {
  stop: TripPlace;
  guide: Guide | null;
  /** The guide gave no answer, which is not the same as having no page about the place. */
  unread?: true;
  chosen: Chosen[];
}

/** What the guide offers at each stop, chosen for this person. The photo specialist uses the same choice. */
export const sightsAt = async (brief: TripBrief, signal: AbortSignal): Promise<StopSights[]> => {
  const answers = await Promise.all(brief.stops.map((s) => askGuide(s, signal)));
  const guides = answers.map((a) => a.guide);
  const perStop = guides.map((g) => (g?.listings ?? []).filter((l) => l.kind === 'see' || l.kind === 'do'));
  const fame = await wikidataLinks(perStop.flatMap((list) => list.flatMap((l) => (l.wikidata ? [l.wikidata] : [])).slice(0, 60)), signal);
  // Two neighbouring stops may list the same sight: the first one keeps it.
  const taken = new Set<string>();
  return brief.stops.map((stop, i) => {
    const listings = perStop[i].filter((l) => !l.wikidata || !taken.has(l.wikidata));
    const chosen = chooseSights(listings, stop, brief, fame);
    for (const c of chosen) if (c.listing.wikidata) taken.add(c.listing.wikidata);
    return { stop, guide: guides[i], ...(answers[i].answered ? {} : { unread: true as const }), chosen };
  });
};

// ------------------------------------------------------- facts from pages ------

type Fact =
  | { kind: 'price'; price: NonNullable<ReturnType<typeof ticketPrice>>; published: boolean }
  /** `text`: "Free to enter", or the page's words when it is free for some or at times. */
  | { kind: 'free'; text: string }
  | { kind: 'hours'; text: string; published: boolean }
  | { kind: 'visit'; minutes: number }
  | { kind: 'book'; text: string }
  | { kind: 'like'; text: string }
  | { kind: 'dislike'; text: string }
  | { kind: 'why'; text: string };

const hostOf = (url: string | undefined): string => {
  try {
    return new URL(url ?? '').hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};
/** The venue's own site, or a government's: what it says is published, not reported. */
export const isPublisher = (url: string, own: string): boolean => {
  const host = hostOf(url);
  return (!!own && (host === own || host.endsWith(`.${own}`))) || /(^|\.)(gov|gob|gouv|gov\.[a-z]{2}|gob\.[a-z]{2}|gouv\.[a-z]{2}|go\.[a-z]{2})$/.test(host);
};

const HOURS = /\d{1,2}\s*(?:[:.h]\s*\d{2}|am\b|pm\b|a\.m|p\.m)|\b24 hours\b|\b(?:dawn|sunrise) (?:to|till|until)\b/i;
/** The price of something around the sight, not of the sight. */
const NOT_THE_TICKET = /\b(?:tours?|train|bus|shuttle|taxi|transfer|hotel|hostel|flight|package|guide|guided|skip[- ]the[- ]line|combo|lunch|parking|audio)\b/i;

export const readFact = (item: Record<string, string>, own: string, url: string, currency?: string): Fact | null => {
  const said = (item.words ?? '').trim();
  const quote = item.quote ?? '';
  if (said.length < 2) return null;
  const published = isPublisher(url, own);
  switch (item.fact) {
    case 'price': {
      if (NOT_THE_TICKET.test(quote)) return null;
      if (isFree(said)) return { kind: 'free', text: FREE_TO_ENTER };
      const price = ticketPrice(said, currency);
      if (price) return { kind: 'price', price, published };
      const some = freeWhen(said);
      return some ? { kind: 'free', text: some } : null;
    }
    case 'hours':
      return HOURS.test(said) && said.length <= 200 ? { kind: 'hours', text: line(said, 160), published } : null;
    case 'visit': {
      const minutes = visitMinutes(quote)?.minutes;
      return minutes ? { kind: 'visit', minutes } : null;
    }
    case 'book':
      return saysBook(quote) && said.length >= 12 ? { kind: 'book', text: line(said) } : null;
    case 'like':
    case 'dislike':
      // A venue praising itself is not a visitor.
      if (published) return null;
      return said.length >= 8 && said.length <= 160 ? { kind: item.fact, text: line(said) } : null;
    case 'why':
      return said.length >= 8 && said.length <= 160 ? { kind: item.fact, text: line(said) } : null;
    default:
      return null;
  }
};

const readFacts = (env: TripEnv, name: string, stop: TripPlace, own: string, docs: PullDoc[]) =>
  env.pull<Fact>(
    {
      what: `Facts for a visitor to "${name}" (near ${placeWords(stop)}): the ticket price, the opening hours, how far ahead to book, how long a visit takes, why it is worth going, and what visitors liked or disliked.`,
      example: { about: name, fact: 'price', words: 'the words that state it' },
      rules: [
        '"fact" is one of: price, hours, book, visit, why, like, dislike.',
        '"about" is the name of the sight as the page writes it.',
        `Only facts about ${name} itself: leave out tours, trains, hotels and other sights.`,
        'For price, copy the price for an adult visitor from abroad, with its currency sign. For like and dislike, copy at most 15 words of what visitors say.'
      ],
      copied: ['words'],
      named: ['about'],
      max: 10,
      keep: (item, doc) => (isWish({ name: item.about ?? '' }, name, stop) ? readFact(item, own, doc.url, stop.currency) : null)
    },
    docs
  );

type SourcedFact = Fact & { src: string[] };
const only = <K extends Fact['kind']>(facts: SourcedFact[], kind: K) => facts.filter((f): f is SourcedFact & { kind: K } => f.kind === kind);
const publishedFirst = <T extends { published: boolean }>(list: T[]): T | undefined => list.find((f) => f.published) ?? list[0];

/** What the pages add to what the guide says. A published figure replaces an older one; words are only added. */
export const withFacts = (sight: TripSight, facts: SourcedFact[], guideIsFresh: boolean): TripSight => {
  const out: TripSight = { ...sight, pros: [...sight.pros], cons: [...sight.cons] };
  const used = new Set(sight.src);
  const use = (f: SourcedFact | undefined) => f?.src.forEach((s) => used.add(s));
  const price = publishedFirst(only(facts, 'price'));
  if (price && (!out.price || price.published || !guideIsFresh)) {
    out.price = { ...price.price, per: 'ticket', basis: price.published ? 'published' : 'reported', src: price.src };
    use(price);
  }
  // Free for some or at times is the more careful word of two, and a price speaks against "free".
  const free = only(facts, 'free').find((f) => f.text !== FREE_TO_ENTER) ?? only(facts, 'free')[0];
  if (out.price || free) out.pros = out.pros.filter((p) => p.text !== FREE_TO_ENTER);
  if (free && !out.price && !out.pros.length) {
    out.pros.push({ text: free.text, src: free.src });
    use(free);
  }
  const hours = publishedFirst(only(facts, 'hours'));
  if (hours && (!out.hours || hours.published || !guideIsFresh)) {
    out.hours = hours.text;
    use(hours);
  }
  const visit = only(facts, 'visit')[0];
  if (visit && !out.minutes) {
    out.minutes = visit.minutes;
    use(visit);
  }
  const book = only(facts, 'book')[0];
  if (book && !out.bookAhead) {
    out.bookAhead = bookPoint(book.text, book.src);
    use(book);
  }
  const why = only(facts, 'why')[0];
  if (why && !out.why) {
    out.why = why.text;
    use(why);
  }
  for (const [kind, points] of [['like', out.pros], ['dislike', out.cons]] as const) {
    for (const f of only(facts, kind)) {
      if (points.length >= 3 || points.some((p) => p.text.toLowerCase() === f.text.toLowerCase())) continue;
      points.push({ text: f.text, src: f.src });
      use(f);
    }
  }
  return { ...out, src: [...used] };
};

// ---------------------------------------------------------------- links ------

const enc = (s: string): string => encodeURIComponent(s.replace(/[{}]/g, ''));
/** Links must be https and must not hold braces, which mean a date to fill in. */
const siteLink = (url: string | undefined, label: string) => {
  const host = hostOf(url);
  return host ? [{ label, provider: host, template: url!.replace(/^http:/, 'https:').replace(/\{/g, '%7B').replace(/\}/g, '%7D') }] : [];
};
const searchLink = (label: string, query: string) => ({ label, provider: 'Google', template: `https://www.google.com/search?q=${enc(query)}` });
const mapOf = (name: string, stop: TripPlace) => mapLink({ name: name.toLowerCase().includes(stop.name.toLowerCase()) ? name : `${name}, ${stop.name}`, region: stop.region, country: stop.country });

// ------------------------------------------------------------------ job ------

/** `promise`, or `otherwise` once `until` has passed: a slow page costs its own facts and nothing else. */
const by = <T>(until: number, promise: Promise<T>, otherwise: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(otherwise), Math.max(0, until - Date.now()));
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

const nearest = (stops: TripPlace[], at: { lat?: number; lng?: number }): TripPlace =>
  at.lat === undefined || at.lng === undefined ? stops[0] : [...stops].sort((a, b) => kmBetween(a, { lat: at.lat!, lng: at.lng! }) - kmBetween(b, { lat: at.lat!, lng: at.lng! }))[0];

/** Anything with a name the map says something about for wheelchairs. */
const DOOR_FILTER = '["wheelchair"]["name"]';
const DOOR_M = 15_000;
/** What the map says about the door of each sight, for somebody who asked. The ones it calls not open come last at their stop. */
const withDoors = async (env: TripEnv, sights: TripSight[], ms: number): Promise<TripSight[]> => {
  const { brief, signal } = env;
  if (!needsAccess(brief) || ms < 1_000) return sights;
  const maps = new Map(await Promise.all(brief.stops.map(async (stop) => {
    const query = namedQuery(stop, DOOR_FILTER, sights.filter((s) => s.placeKey === stop.key).map((s) => tellingWords(s.name, stop.name)), DOOR_M);
    return [stop.key, query ? await inTime(osmPlaces(query, { signal, waitMs: ms }), ms, null, signal) : null] as const;
  })));
  const told = sights.map((s): TripSight => {
    const stop = brief.stops.find((x) => x.key === s.placeKey);
    const place = stop && onMap(s.name, maps.get(s.placeKey) ?? [], stop);
    if (!place || place === 'several') return s;
    const { pro, con } = accessOf(place, env.book);
    return pro || con ? { ...s, pros: pro ? [pro, ...s.pros] : s.pros, cons: con ? [con, ...s.cons] : s.cons, src: [...new Set([...s.src, ...(pro ?? con)!.src])] } : s;
  });
  const at = (s: TripSight) => brief.stops.findIndex((x) => x.key === s.placeKey);
  return told.map((s, i) => ({ s, i })).sort((a, b) => at(a.s) - at(b.s) || Number(shutToThem(brief, a.s)) - Number(shutToThem(brief, b.s)) || a.i - b.i).map((x) => x.s);
};

/** A listing somebody checked lately. */
const isFresh = (l: Listing | undefined, today: string): boolean => !!l?.edited && (Date.parse(today) - Date.parse(l.edited)) / 86_400_000 <= FRESH_DAYS;

interface Entry {
  sight: TripSight;
  stop: TripPlace;
  listing?: Listing;
  article?: Article;
  wish?: string;
}

const asked = (wish: string, stop: TripPlace) => `${wishName(wish)} ${stop.name}`;
const ticketQuery = (name: string, where: string) => `${name} ${where} official tickets price opening hours book in advance`.replace(/\s+/g, ' ');
const SKIP = /(?:pinterest|facebook|instagram|tiktok|youtube|twitter|x)\.com|\.pdf(?:$|\?)/i;

const run: TripJob['run'] = async (env) => {
  const { brief, signal } = env;
  const until = Date.now() + READ_MS;
  const keys = new Set<string>();
  const keyFor = (stop: TripPlace, name: string): string => {
    const base = `sight-${stop.key}-${slug(name)}`;
    let key = base;
    for (let n = 2; keys.has(key); n += 1) key = `${base}-${n}`;
    keys.add(key);
    return key;
  };

  const perStop = await sightsAt(brief, signal);
  const entries: Entry[] = perStop.flatMap(({ stop, guide, chosen }) =>
    chosen.map(({ listing, wish }) => {
      const src = env.book.src(guideSource(guide!, listingWords(listing), listing));
      const sight = sightOf(listing, stop, keyFor(stop, listing.name), src);
      // The words a long story pushes out of a source get a source of their own.
      const booking = sight.bookAhead ? env.book.src(guideSource(guide!, sight.bookAhead.text, listing)) : [];
      if (sight.bookAhead) sight.bookAhead.src = booking;
      return { stop, listing, sight: { ...sight, src: [...new Set([...src, ...booking])] }, ...(wish ? { wish } : {}) };
    })
  );
  const total = Math.max(MAX_SIGHTS, entries.filter((e) => e.wish).length);
  // On a long trip every stop gives up its last sights, never one stop all of them.
  while (entries.length > total) {
    const most = brief.stops.map((s) => entries.filter((e) => e.stop === s && !e.wish)).sort((a, b) => b.length - a.length)[0];
    entries.splice(entries.indexOf(most[most.length - 1]), 1);
  }

  const wishOf = (e: Entry): PictureWish => {
    const { listing: l, article } = e;
    const title = article?.title ?? l?.wikipedia;
    return {
      name: e.sight.name, near: e.stop,
      ...(l?.alt ? { alt: l.alt } : {}), ...(l?.image ? { file: l.image } : {}), ...(l?.wikidata ? { wikidata: l.wikidata } : {}), ...(title ? { article: title } : {})
    };
  };
  const fromGuide = [...entries];
  const guidePictures = picturesFor(fromGuide.map(wishOf), signal);

  // ---- who gets a search: what they asked for and the guide does not know, then a stop without a guide, then the
  // tickets of what they asked for, then the best known sight of each stop
  const stopNames = new Set(brief.stops.map((s) => slug(s.name)));
  const open = brief.mustDo.filter((w) => !entries.some((e) => e.wish === w) && !stopNames.has(slug(wishName(w))));
  const thin = perStop.filter((p) => p.chosen.length < 3).map((p) => p.stop);
  const wished = entries.filter((e) => e.wish);
  const best = brief.stops.map((s) => entries.filter((e) => e.stop === s && !e.wish));
  const maySearch = new Set<unknown>([...open, ...thin, ...wished, ...best.flatMap((list) => list.slice(0, 1))].slice(0, MAX_SEARCHES));

  const gaps: TripGap[] = [];
  let pagesRead = 0;
  /** The pages about one sight: its own site, and a search when it may have one. */
  const pagesOf = async (query: string, name: string, own: string | undefined, search: boolean): Promise<{ docs: PullDoc[]; status: string }> => {
    const secure = own?.replace(/^http:/, 'https:');
    const [page, found] = await Promise.all([
      secure ? env.read(secure, 6_000) : null,
      search ? env.research(query, { pages: 3, maxChars: 5_000, prefer: /\.go[bv]\b|\.gouv\.|official|ticket/i, skip: SKIP }) : { docs: [], status: 'skipped' }
    ]);
    const docs: PullDoc[] = [...(page && secure ? [{ url: secure, title: name, text: page }] : []), ...found.docs.filter((d) => d.url !== secure)];
    pagesRead += docs.length;
    return { docs, status: found.status };
  };

  // ---- what they asked for and the guide does not list
  const lost = open.map(async (wish) => {
    const name = wishName(wish);
    // Side by side: the search need not wait to learn which stop it is near.
    const [found, pages] = await Promise.all([
      articleFor(name, brief.stops, signal, 150),
      pagesOf(ticketQuery(name, brief.stops.length === 1 ? brief.stops[0].name : brief.stops[0].country ?? brief.stops[0].name), name, undefined, maySearch.has(wish))
    ]);
    const article = found ?? undefined;
    const stop = nearest(brief.stops, article ?? {});
    const got = { status: pages.status, facts: await readFacts(env, name, stop, '', pages.docs) };
    if (!article && !got.facts.length) {
      gaps.push({
        key: `gap-sight-${slug(wish)}`,
        section: 'sights',
        placeKey: stop.key,
        text: got.status === 'ok' || got.status === 'empty' ? `No page that was read says enough about "${wish}".` : `"${wish}" could not be looked up just now.`,
        links: [searchLink('Search for it', asked(wish, stop)), mapOf(line(name, 80), stop)]
      });
      return;
    }
    const src = article ? env.book.src({ url: article.url, title: `${article.title} (Wikipedia)`, snippet: article.description ?? article.title, credit: WIKIPEDIA_CREDIT }) : [];
    const sight: TripSight = {
      key: keyFor(stop, name), name: article ? article.title.replace(/\s*\([^)]*\)$/, '') : line(name, 80), placeKey: stop.key,
      ...(article?.lat !== undefined && article.lng !== undefined ? { lat: article.lat, lng: article.lng } : {}),
      pros: [], cons: [], links: [], src
    };
    entries.push({ stop, wish, sight: withFacts(sight, got.facts, false), ...(article ? { article } : {}) });
  });

  // ---- tickets and hours of the sights that matter most: their own page, and a search for the first few
  const checked = [...wished, ...best.flatMap((list) => list.slice(0, 2))].slice(0, MAX_CHECKED).map(async (e) => {
    const { name } = e.sight;
    const { docs } = await pagesOf(ticketQuery(name, name.includes(e.stop.name) ? e.stop.country ?? '' : e.stop.name), name, e.listing?.url, maySearch.has(e));
    e.sight = withFacts(e.sight, await readFacts(env, name, e.stop, hostOf(e.listing?.url), docs), isFresh(e.listing, env.today));
  });

  // ---- a stop the guide says little about
  const filled = thin.filter((s) => maySearch.has(s)).map(async (stop) => {
    const where = placeWords(stop);
    const { docs } = await env.research(`best things to see in ${where}`, { pages: 3, maxChars: 5_000, skip: SKIP });
    pagesRead += docs.length;
    const named = await env.pull(
      {
        what: `Sights a visitor can see in or near ${where}: places, not tours, hotels or restaurants.`,
        example: { name: 'the name of the sight', why: 'the words that say what it is' },
        copied: ['why'],
        named: ['name'],
        max: 8,
        keep: (item) => (item.why?.length >= 12 && !isAvoided({ name: item.name }, brief.avoid) ? { name: item.name.slice(0, 80), why: line(item.why, 180) } : null)
      },
      docs
    );
    const known = await Promise.all(named.map((n) => articleFor(n.name, stop, signal)));
    named.forEach((n, i) => {
      if (entries.some((e) => isWish({ name: e.sight.name }, n.name, stop))) return;
      const article = known[i] ?? undefined;
      entries.push({
        stop,
        sight: { key: keyFor(stop, n.name), name: n.name, placeKey: stop.key, why: n.why, ...(article ? { lat: article.lat, lng: article.lng } : {}), pros: [], cons: [], links: [], src: n.src },
        ...(article ? { article } : {})
      });
    });
  });

  // A page that fails costs its own facts; stopping the run stops all of them.
  const finished = await by(until, Promise.allSettled([...lost, ...checked, ...filled]).then(() => true), false);
  signal.throwIfAborted();
  // What arrives after this moment is not on the board: both lists are copied once.
  const kept = [...entries];
  const told = [...gaps];
  for (const wish of open) {
    if (kept.some((e) => e.wish === wish) || told.some((g) => g.key === `gap-sight-${slug(wish)}`)) continue;
    told.push({ key: `gap-sight-${slug(wish)}`, section: 'sights', ...(brief.stops.length === 1 ? { placeKey: brief.stops[0].key } : {}), text: `"${wish}" could not be looked up in time.`, links: [searchLink('Search for it', asked(wish, brief.stops[0]))] });
  }

  const late = kept.slice(fromGuide.length);
  const none = Promise.resolve<(TripImage | null)[]>([]);
  const [early, added] = await Promise.all([guidePictures, late.length ? picturesFor(late.map(wishOf), signal) : none].map((p) => by<(TripImage | null)[]>(until + 3_000, p, [])));
  const images = [...fromGuide.map((_, i) => early[i] ?? null), ...late.map((_, i) => added[i] ?? null)];

  const order = new Map(brief.stops.map((s, i) => [s.key, i]));
  const sights = kept
    .map((e, i): Entry => ({ ...e, sight: { ...e.sight, ...(images[i] ? { image: images[i]! } : {}), links: [...siteLink(e.listing?.url, 'Official site'), mapOf(e.sight.name, e.stop)] } }))
    .filter((e) => e.sight.src.length)
    .sort((a, b) => order.get(a.stop.key)! - order.get(b.stop.key)! || Number(!!b.wish) - Number(!!a.wish));

  for (const e of sights) {
    if (!e.wish || e.sight.price || e.sight.pros.some((p) => p.text === FREE_TO_ENTER)) continue;
    told.push({ key: `gap-price-${e.sight.key}`, section: 'sights', placeKey: e.stop.key, text: `No page that was read gives a ticket price for ${e.sight.name}.`, links: [...siteLink(e.listing?.url, 'Official site'), searchLink('Look for tickets', `${asked(e.sight.name, e.stop)} official tickets`)] });
  }
  for (const stop of brief.stops) {
    if (sights.some((e) => e.stop === stop)) continue;
    told.push({ key: `gap-sights-${stop.key}`, section: 'sights', placeKey: stop.key, text: perStop.find((p) => p.stop === stop)?.unread ? `The travel guide could not be read just now, so no sights are shown for ${stop.name}.` : `No sights with a source were found for ${stop.name}.`, links: [mapLink({ name: `things to see in ${stop.name}`, country: stop.country }), { label: 'Travel guide', provider: 'Wikivoyage', template: `https://en.wikivoyage.org/w/index.php?search=${enc(stop.name)}` }] });
  }

  if (!sights.length) return { patch: { gaps: told }, state: 'none', note: perStop.some((p) => p.unread) ? 'The travel guide could not be read just now' : 'No sights with a source were found' };
  const guides = perStop.filter((p) => p.guide).length;
  const read = [guides ? `${guides} travel ${guides === 1 ? 'guide' : 'guides'}` : '', pagesRead ? `${pagesRead} ${pagesRead === 1 ? 'page' : 'pages'}` : ''].filter(Boolean).join(' and ');
  return {
    patch: { sights: await withDoors(env, sights.map((e) => e.sight), Math.min(6_000, until + 5_500 - Date.now())), gaps: told },
    state: told.length || !finished ? 'partial' : 'ready',
    note: `${read ? `Read ${read}, kept` : 'Found'} ${sights.length} ${sights.length === 1 ? 'sight' : 'sights'}`
  };
};

export const sightsJob: TripJob = {
  section: 'sights',
  step: 'trip_sights',
  ms: 26_000,
  key: (brief) =>
    JSON.stringify(['sights', brief.stops.map((s) => [s.key, s.name, s.country, s.lat.toFixed(2), s.lng.toFixed(2), howManyAt(s, brief), s.currency]), brief.pace, !!brief.children, brief.interests, brief.mustDo, brief.avoid]),
  run
};
