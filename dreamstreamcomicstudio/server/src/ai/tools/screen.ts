// Films and series.
//
// Series: TVmaze (tvmaze.com/api), free for any use with its credit (CC BY-SA 4.0) and a link: what is on next, the
// cast, the seasons, every episode with what its viewers gave it. Who made it and what critics gave it come from
// Wikidata, and only from the item that carries the same IMDb number. Films: the facts are Wikidata's (CC0) and the words Wikipedia's (CC BY-SA 4.0); the film databases
// we looked at need a contract for a commercial product. A poster on Wikipedia is not free to use here, so only a
// picture from Wikimedia Commons is shown.
//
// Cinema times are nobody's open data: with `showtimes_near` the cinema's or a listings page is found and read.

import type { ScreenEpisode, ScreenRating, ScreenTitleArtifact } from '../../../../apiTypes.js';
import { TtlCache, orStopped } from '../../lib/cache.js';
import { fetchJson } from './http.js';
import { readOfficial } from './officialAnswer.js';
import { notAnswered, notFound } from './sourceAnswers.js';
import type { ChatTool, ToolExecResult } from './types.js';
import { bestStatements, getEntities, itemId, quantity, wikiSearch, wikiSummary, wikidataLabels, type Statement, type WikidataEntity } from './wikipedia.js';

const KEEP_MS = 7 * 86_400_000;
/** A title that was found: how well its name fits what was asked, or only what came closest. */
type Found = { card: ScreenTitleArtifact; fit: 'same' | 'near' } | { closest: string };
const seriesCache = new TtlCache<Found>(60 * 60_000, 200, KEEP_MS);
const filmCache = new TtlCache<Found | null>(24 * 3_600_000, 200, KEEP_MS);
/** Test hook. */
export const __resetScreen = (): void => {
  seriesCache.clear();
  filmCache.clear();
};

const https = (v: unknown): string | undefined => (typeof v === 'string' && /^https:\/\/[^\s"'<>()]+$/.test(v) ? v : undefined);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', '#39': "'" };
const words = (html: string | null | undefined, max: number): string | undefined => {
  const s = (html ?? '').replace(/<[^>]+>/g, ' ').replace(/&(#?\w+);/g, (_, n: string) => ENTITIES[n] ?? ' ').replace(/\s+/g, ' ').replace(/ ([.,;:!?])/g, '$1').trim();
  if (s.length <= max) return s || undefined;
  const cut = s.slice(0, max);
  const end = cut.lastIndexOf('. ');
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
};

// --- Is it the title that was asked for? ----------------------------------------------------------

/** "The Office (US)" and "office" are one name; "Dune: Part Three" and "dune part 3" too. */
const NUMBERS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9' };
const nameWords = (s: string): string[] =>
  s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/\s*\([^)]*\)\s*$/, '').replace(/&/g, ' and ').replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).filter((w, i) => i > 0 || !/^(?:the|a|an)$/.test(w)).map((w) => NUMBERS[w] ?? w);
/** One letter more, fewer or other. */
const oneSlip = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j += 1;
  return Math.max(a.length, b.length) - i - j <= 1;
};
/**
 * How well a title fits the words that were asked. 'near' is a slip of one letter, or a longer title that holds them all in
 * a row. "The Offer" and "The Office" are 'other': both search engines give their best guess for any words. Pure.
 */
export const titleFit = (asked: string, names: readonly (string | undefined)[]): 'same' | 'near' | 'other' => {
  const want = nameWords(asked);
  const digits = (w: string[]) => w.filter((x) => /\d/.test(x)).join(' ');
  let fit: 'near' | 'other' = 'other';
  for (const name of names) {
    const have = nameWords(name ?? '');
    if (!have.length || !want.length) continue;
    if (have.join('') === want.join('')) return 'same';
    const inside = ` ${have.join(' ')} `.includes(` ${want.join(' ')} `) && (want.length > 1 || want[0].length > 5);
    const slip = want.join('').length > 6 && digits(have) === digits(want) && oneSlip(have.join(''), want.join(''));
    if (inside || slip) fit = 'near';
  }
  return fit;
};

// --- Series (TVmaze) -------------------------------------------------------------------------

interface MazeEpisode {
  season?: number;
  number?: number;
  name?: string;
  airdate?: string;
  airtime?: string;
  airstamp?: string;
  rating?: { average?: number | null };
  summary?: string | null;
}
interface MazeChannel {
  name?: string;
  country?: { name?: string } | null;
  officialSite?: string | null;
}
export interface MazeShow {
  name?: string;
  type?: string;
  language?: string;
  genres?: string[];
  status?: string;
  runtime?: number | null;
  averageRuntime?: number | null;
  premiered?: string | null;
  ended?: string | null;
  officialSite?: string | null;
  url?: string;
  rating?: { average?: number | null };
  network?: MazeChannel | null;
  webChannel?: MazeChannel | null;
  externals?: { imdb?: string | null } | null;
  image?: { medium?: string; original?: string } | null;
  summary?: string | null;
  _embedded?: {
    nextepisode?: MazeEpisode;
    previousepisode?: MazeEpisode;
    cast?: { person?: { name?: string; image?: { medium?: string } | null }; character?: { name?: string } }[];
    episodes?: MazeEpisode[];
    seasons?: { number?: number; episodeOrder?: number | null; premiereDate?: string | null }[];
    /** Its names in other countries. */
    akas?: { name?: string }[];
  };
}

const episode = (e: MazeEpisode | undefined): ScreenEpisode | undefined => {
  if (!e || typeof e.season !== 'number') return undefined;
  // A streamed episode often has a day and no hour: then its time stamp is only a stand-in.
  const at = e.airtime && e.airstamp ? e.airstamp : e.airdate || undefined;
  return { season: e.season, ...(typeof e.number === 'number' ? { number: e.number } : {}), ...(e.name ? { name: e.name } : {}), ...(at ? { at } : {}) };
};
const outOfTen = (v: number | null | undefined): number | undefined => (typeof v === 'number' && v > 0 && v <= 10 ? v : undefined);
/** What a saved card may carry of a series that has run for decades. */
const MOST_EPISODES = 300;
/** Every episode in order, a day each: the hour matters only for the next one. */
const guide = (list: MazeEpisode[] | undefined): Pick<ScreenTitleArtifact, 'episodes' | 'episodesTotal'> => {
  const known = (list ?? []).flatMap((e) => {
    const one = episode(e);
    if (!one || !one.number) return [];
    const rating = outOfTen(e.rating?.average);
    return [{ ...one, ...(e.airdate ? { at: e.airdate } : {}), ...(rating ? { rating } : {}) }];
  });
  if (!known.length) return {};
  known.sort((a, b) => a.season - b.season || (a.number ?? 0) - (b.number ?? 0));
  if (known.length <= MOST_EPISODES) return { episodes: known };
  // Whole seasons only: half a season would look like a short one.
  const first = known[known.length - MOST_EPISODES].season;
  const kept = known.filter((e) => e.season > first);
  return { episodes: kept.length ? kept : known.slice(-MOST_EPISODES), episodesTotal: known.length };
};
const STATUS: Record<string, string> = { Running: 'Still running', Ended: 'Ended', 'To Be Determined': 'Not decided if it goes on', 'In Development': 'Not out yet' };

/** A TVmaze record as the card shows it. Pure. */
export const seriesCard = (s: MazeShow, readAt: number): ScreenTitleArtifact => {
  const [from, to] = [s.premiered?.slice(0, 4), s.ended?.slice(0, 4)];
  const minutes = s.averageRuntime ?? s.runtime ?? undefined;
  const country = s.network?.country?.name ?? s.webChannel?.country?.name;
  const channel = s.network ?? s.webChannel;
  const cast = (s._embedded?.cast ?? [])
    .flatMap((c) => {
      const face = https(c.person?.image?.medium);
      return c.person?.name ? [{ name: c.person.name, ...(c.character?.name ? { as: c.character.name } : {}), ...(face ? { face } : {}) }] : [];
    })
    .slice(0, 12);
  const seasons = (s._embedded?.seasons ?? []).flatMap((x) => (typeof x.number === 'number' ? [{ number: x.number, ...(x.episodeOrder ? { episodes: x.episodeOrder } : {}), ...(x.premiereDate ? { from: x.premiereDate } : {}) }] : []));
  const about = words(s.summary, 700);
  const ahead = episode(s._embedded?.nextepisode);
  const plot = words(s._embedded?.nextepisode?.summary, 240);
  const next = ahead && { ...ahead, ...(plot ? { about: plot } : {}) };
  const last = episode(s._embedded?.previousepisode);
  const poster = https(s.image?.original) ?? https(s.image?.medium);
  const on = s.network?.name ?? s.webChannel?.name;
  return {
    kind: 'series',
    title: s.name ?? 'Series',
    ...(from ? { years: to && to !== from ? `${from} to ${to}` : from } : {}),
    ...(poster ? { poster } : {}),
    genres: (s.genres?.length ? s.genres : s.type ? [s.type] : []).slice(0, 5),
    ...(minutes ? { minutes } : {}),
    ...(s.status ? { status: STATUS[s.status] ?? s.status } : {}),
    ...(on ? { on } : {}),
    ...(country ? { countries: [country] } : {}),
    ...(s.language ? { language: s.language } : {}),
    ...(cast.length ? { cast } : {}),
    ...(about ? { about } : {}),
    ...(typeof s.rating?.average === 'number' ? { rating: { value: s.rating.average, outOf: 10, from: 'TVmaze viewers' } } : {}),
    ...(next ? { next } : {}),
    ...(last ? { last } : {}),
    ...(seasons.length ? { seasons } : {}),
    ...guide(s._embedded?.episodes),
    ...(channel?.name ? { channel: { name: channel.name, ...(https(channel.officialSite) ? { url: https(channel.officialSite)! } : {}), ...(channel.country?.name ? { country: channel.country.name } : {}) } } : {}),
    links: [
      ...(https(s.officialSite) ? [{ label: 'Official site', url: https(s.officialSite)! }] : []),
      ...(https(s.url) ? [{ label: 'On TVmaze', url: https(s.url)! }] : [])
    ],
    source: { name: 'TVmaze', url: https(s.url) ?? 'https://www.tvmaze.com/', at: new Date(readAt).toISOString(), note: 'CC BY-SA 4.0' }
  };
};

/** Who made a series and what critics gave it. The item must carry the same IMDb number, so it is never another show's. */
const seriesExtras = async (name: string, imdb: string | null | undefined): Promise<Partial<ScreenTitleArtifact>> => {
  if (!imdb || !IMDB.test(imdb)) return {};
  // Five seconds for all of it: the series itself is already here.
  const opts = { timeoutMs: 4_000, signal: AbortSignal.timeout(5_000) };
  const hits = await wikiSearch('en.wikipedia.org', `${name} TV series`, 5, opts);
  if (!hits.length) return {};
  const entity = (await getEntities({ sites: 'enwiki', titles: hits.map((h) => h.title).join('|') }, 'claims', opts)).find((e) => (e.claims?.P345 ?? []).some((c) => textOf(c) === imdb));
  if (!entity) return {};
  const labels = await wikidataLabels([...all(entity, 'P170', 3), ...reviewers(entity)], opts);
  const by = all(entity, 'P170', 3).flatMap((id) => labels[id] ?? []);
  return { ...(by.length ? { by } : {}), ...reviewScores(entity, labels), ...servicePages(entity) };
};

const readSeries = async (query: string): Promise<Found> => {
  const embed = ['nextepisode', 'previousepisode', 'cast', 'seasons', 'episodes', 'akas'].map((e) => `&embed[]=${e}`).join('');
  const s = await fetchJson<MazeShow>(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(query)}${embed}`, { timeoutMs: 8_000 });
  if (!s?.name) throw new Error('TVmaze answered without a series');
  const year = s.premiered?.slice(0, 4);
  const plain = query.replace(/\b(?:tv|television)\s+(?:series|show)\b|\bseason\s+\d+\b|\((?:tv|\d{4}|us|uk)[^)]*\)/gi, ' ');
  // The guide answers any words with its best guess.
  const names = [s.name, ...(s._embedded?.akas ?? []).map((a) => a.name)];
  const whole = titleFit(plain, names);
  const fit = whole === 'other' && year && plain.includes(year) ? titleFit(plain.replace(year, ' '), names) : whole;
  if (fit === 'other') return { closest: `${s.name}${year ? ` (${year})` : ''}` };
  // The series is the answer; these are worth having and never worth waiting long for.
  return { card: { ...seriesCard(s, Date.now()), ...(await seriesExtras(s.name, s.externals?.imdb).catch(() => ({}))) }, fit };
};

// --- Films (Wikipedia and Wikidata) --------------------------------------------------------------

const MINUTE = /\/Q7727$/;
const HOUR = /\/Q25235$/;
const all = (e: WikidataEntity, prop: string, max: number): string[] => [...new Set(bestStatements(e, prop).map(itemId).filter((x): x is string => !!x))].slice(0, max);
const textOf = (s: Statement | undefined): string | undefined => (typeof s?.mainsnak?.datavalue?.value === 'string' ? s.mainsnak.datavalue.value : undefined);

const IMDB = /^tt\d{5,10}$/;

// Review scores (P444): who gave it (P447), how many reviews (P7887), when it was read (P585).
const MOST_SCORES = 5;
const scoresOf = (e: WikidataEntity) => (e.claims?.P444 ?? []).filter((s) => s.rank !== 'deprecated' && s.mainsnak?.snaktype === 'value');
const reviewer = (s: Statement): string | undefined => {
  const id = (s.qualifiers?.P447?.[0]?.datavalue?.value as { id?: string } | undefined)?.id;
  return id && /^Q\d{1,12}$/.test(id) ? id : undefined;
};
const reviewers = (e: WikidataEntity): string[] => [...new Set(scoresOf(e).flatMap((s) => reviewer(s) ?? []))].slice(0, 8);
/** "94%", "8.4/10", "4 out of 5". Anything else has no scale we could name. Pure. */
export const readScore = (raw: string | undefined): { value: number; outOf: number } | undefined => {
  const m = /^\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:(%)|(?:\/|out of|of)\s*(\d{1,3}))\s*$/i.exec(raw ?? '');
  if (!m) return undefined;
  const [value, outOf] = [Number(m[1].replace(',', '.')), m[2] ? 100 : Number(m[3])];
  return outOf >= 4 && value <= outOf ? { value, outOf } : undefined;
};
/** One line for each reviewer and scale, the latest reading of each. Pure. */
export const reviewScores = (e: WikidataEntity, labels: Record<string, string>): Pick<ScreenTitleArtifact, 'ratings' | 'ratingsFrom'> => {
  const latest = new Map<string, ScreenRating>();
  for (const s of scoresOf(e)) {
    const score = readScore(textOf(s));
    const by = labels[reviewer(s) ?? ''];
    if (!score || !by) continue;
    const count = Number((s.qualifiers?.P7887?.[0]?.datavalue?.value as { amount?: string } | undefined)?.amount);
    const day = /^\+(\d{4})-(\d{2})-(\d{2})/.exec((s.qualifiers?.P585?.[0]?.datavalue?.value as { time?: string } | undefined)?.time ?? '');
    const at = day ? (day[2] === '00' ? day[1] : `${day[1]}-${day[2]}${day[3] === '00' ? '' : `-${day[3]}`}`) : undefined;
    const one: ScreenRating = { by, ...score, ...(count > 0 ? { reviews: count } : {}), ...(at ? { at } : {}) };
    const key = `${by}:${score.outOf}`;
    const was = latest.get(key);
    if (!was || (one.at ?? '') > (was.at ?? '')) latest.set(key, one);
  }
  const ratings = [...latest.values()].sort((a, b) => (b.reviews ?? 0) - (a.reviews ?? 0)).slice(0, MOST_SCORES);
  return ratings.length ? { ratings, ratingsFrom: { name: 'Wikidata', url: `https://www.wikidata.org/wiki/${e.id}` } } : {};
};

/** Services whose own number for the title Wikidata keeps. */
const SERVICES: { prop: string; name: string; id: RegExp; url: (id: string) => string }[] = [
  { prop: 'P1874', name: 'Netflix', id: /^\d{4,12}$/, url: (id) => `https://www.netflix.com/title/${id}` },
  { prop: 'P9586', name: 'Apple TV', id: /^umc\.cmc\.[a-z0-9]{8,40}$/, url: (id) => `https://tv.apple.com/movie/${id}` }
];
const servicePages = (e: WikidataEntity): Pick<ScreenTitleArtifact, 'pages'> => {
  const pages = SERVICES.flatMap((s) => {
    const id = textOf(bestStatements(e, s.prop)[0]);
    return id && s.id.test(id) ? [{ name: s.name, url: s.url(id) }] : [];
  });
  return pages.length ? { pages } : {};
};

/** What Wikidata says of a film, with the names of the items it points to. Pure. */
export const filmFacts = (e: WikidataEntity, labels: Record<string, string>): Partial<ScreenTitleArtifact> => {
  const named = (prop: string, max: number) => all(e, prop, max).flatMap((id) => labels[id] ?? []);
  const years = (e.claims?.P577 ?? []).flatMap((s) => {
    const v = s.mainsnak?.datavalue?.value as { time?: string } | undefined;
    const y = /^\+(\d{4})-/.exec(v?.time ?? '');
    return s.rank !== 'deprecated' && y ? [Number(y[1])] : [];
  });
  const length = bestStatements(e, 'P2047').map(quantity).find((q) => q && (MINUTE.test(q.unit) || HOUR.test(q.unit)));
  const cast = bestStatements(e, 'P161').flatMap((s) => {
    const id = itemId(s);
    const name = id && labels[id];
    if (!name) return [];
    const role = (s.qualifiers?.P453?.[0]?.datavalue?.value as { id?: string } | undefined)?.id;
    return [{ name, ...(role && labels[role] ? { as: labels[role] } : {}) }];
  });
  const imdb = textOf(bestStatements(e, 'P345')[0]);
  const site = https(textOf(bestStatements(e, 'P856')[0]));
  const [genres, by, countries, languages] = [named('P136', 4), named('P57', 3), named('P495', 3), named('P364', 1)];
  return {
    ...(years.length ? { years: String(Math.min(...years)) } : {}),
    genres: genres.map((g) => g.replace(/ film$/, '')).map((g) => g.charAt(0).toUpperCase() + g.slice(1)),
    ...(length ? { minutes: Math.round(length.amount * (HOUR.test(length.unit) ? 60 : 1)) } : {}),
    ...(by.length ? { by } : {}),
    ...(countries.length ? { countries } : {}),
    ...(languages[0] ? { language: languages[0] } : {}),
    ...(cast.length ? { cast: cast.slice(0, 10) } : {}),
    ...reviewScores(e, labels),
    ...servicePages(e),
    links: [...(site ? [{ label: 'Official site', url: site }] : []), ...(imdb && IMDB.test(imdb) ? [{ label: 'On IMDb', url: `https://www.imdb.com/title/${imdb}/` }] : [])]
  };
};
const labelIds = (e: WikidataEntity): string[] => {
  const cast = bestStatements(e, 'P161').slice(0, 10);
  const roles = cast.flatMap((s) => (s.qualifiers?.P453?.[0]?.datavalue?.value as { id?: string } | undefined)?.id ?? []);
  return [...new Set([...all(e, 'P57', 3), ...all(e, 'P136', 4), ...all(e, 'P495', 3), ...all(e, 'P364', 1), ...cast.flatMap((s) => itemId(s) ?? []), ...roles, ...reviewers(e)])];
};

const FILM = /\b(film|movie)\b/i;
const NOT_ONE_FILM = /\b(film series|franchise|actor|actress|director|filmmaker|list of|soundtrack|film festival|film studio)\b/i;

const readFilm = async (title: string, year: string | undefined, signal?: AbortSignal): Promise<Found | null> => {
  const opts = { signal, timeoutMs: 5_000 };
  const hits = await wikiSearch('en.wikipedia.org', `${title}${year ? ` ${year}` : ''} film`, 8, opts);
  const films = hits.filter((h) => FILM.test(`${h.description ?? ''} ${h.title}`) && !NOT_ONE_FILM.test(h.description ?? ''));
  // The best name first, then the right year: a festival and the cinemas can be a year apart. The search puts something
  // first for any words, so what fits neither is only "the closest".
  const yearsIn = (s: string): number[] => (s.match(/\b(?:19|20)\d{2}\b/g) ?? []).map(Number);
  const off = (years: number[]): number => (!year ? 0 : !years.length ? 1 : Math.min(2, ...years.map((y) => Math.abs(y - Number(year)))));
  const ranked = films
    .map((h, i) => ({ h, i, fit: titleFit(title, [h.title, h.matched]), off: off(yearsIn(`${h.description ?? ''} ${/\(([^)]*)\)$/.exec(h.title)?.[1] ?? ''}`)) }))
    .sort((a, b) => Number(a.fit === 'other') - Number(b.fit === 'other') || Number(a.off === 2) - Number(b.off === 2) || (a.fit === b.fit ? 0 : a.fit === 'same' ? -1 : 1) || a.off - b.off || a.i - b.i);
  const best = ranked[0];
  if (!best) return null;
  const { h: hit, fit } = best;
  const called = (name: string, when?: string) => `${name.replace(/\s*\([^)]*\)$/, '')}${when ? ` (${when})` : ''}`;
  if (fit === 'other' || best.off === 2) return { closest: called(hit.title, String(yearsIn(hit.description ?? hit.title)[0] ?? '')) };
  const [summary, entity] = await Promise.all([
    wikiSummary('en.wikipedia.org', hit.key, opts),
    // The facts are worth having, and the words alone are still an answer.
    getEntities({ sites: 'enwiki', titles: hit.title }, 'labels|claims', opts).then((e) => e[0], () => undefined)
  ]);
  const facts: Partial<ScreenTitleArtifact> = entity ? filmFacts(entity, await wikidataLabels(labelIds(entity), opts).catch(() => ({}))) : {};
  // Only the facts knew the year.
  if (facts.years && !yearsIn(`${hit.description ?? ''} ${hit.title}`).length && off([Number(facts.years)]) === 2) return { closest: called(hit.title, facts.years) };
  const about = words(summary.extract, 700);
  const free = summary.thumbnail && /\/wikipedia\/commons\//.test(summary.thumbnail) ? summary.thumbnail : undefined;
  const card: ScreenTitleArtifact = {
    kind: 'film',
    title: hit.title.replace(/\s*\((?:\d{4} )?(?:[A-Za-z]+ )?film\)$/i, ''),
    genres: [],
    ...facts,
    ...(facts.years ? {} : /\b(19|20)\d{2}\b/.exec(hit.description ?? '') ? { years: /\b(19|20)\d{2}\b/.exec(hit.description ?? '')![0] } : {}),
    ...(free ? { poster: free } : {}),
    ...(about ? { about } : {}),
    links: [...(facts.links ?? []), { label: 'On Wikipedia', url: summary.url }],
    source: { name: 'Wikipedia and Wikidata', url: summary.url, at: new Date().toISOString(), note: 'CC BY-SA 4.0' }
  };
  return { card, fit };
};

// --- The tools -------------------------------------------------------------------------------

const dayOf = (e: ScreenEpisode): string => (e.at ? (e.at.length > 10 ? `${e.at.slice(0, 16).replace('T', ' ')} ${e.at.slice(19) || 'UTC'}` : e.at) : 'no date yet');
const code = (e: ScreenEpisode): string => `season ${e.season}${e.number ? `, episode ${e.number}` : ''}${e.name ? ` "${e.name}"` : ''}`;
const score = (r: ScreenRating): string => `${r.by} ${r.outOf === 100 ? `${r.value}%` : `${r.value} of ${r.outOf}`}${r.reviews ? ` from ${r.reviews} reviews` : ''}${r.at ? ` (read ${r.at})` : ''}`;
/** The episode its viewers liked best, when enough of them were rated to say so. */
const favourite = (list: ScreenEpisode[] | undefined): ScreenEpisode | undefined => {
  const rated = (list ?? []).filter((e) => e.rating);
  return rated.length > 4 ? rated.reduce((a, b) => (b.rating! > a.rating! ? b : a)) : undefined;
};
/** A card in words, for the model. */
const said = (c: ScreenTitleArtifact): string => {
  const best = favourite(c.episodes);
  return [
    `${c.title}${c.years ? ` (${c.years})` : ''}, ${c.kind}`,
    c.genres.length ? `Genres: ${c.genres.join(', ')}` : '',
    c.status ? `Status: ${c.status}` : '',
    c.on ? `Made for: ${c.on}${c.channel?.country ? `, first shown in ${c.channel.country}` : ''}` : '',
    c.pages?.length ? `Has a page on: ${c.pages.map((p) => p.name).join(', ')} (whether it plays there depends on the country)` : '',
    c.by?.length ? `${c.kind === 'film' ? 'Directed' : 'Created'} by: ${c.by.join(', ')}` : '',
    c.minutes ? `Length: ${c.minutes} min${c.kind === 'series' ? ' an episode' : ''}` : '',
    c.seasons?.length ? `Seasons: ${c.seasons.length}` : '',
    c.next ? `Next: ${code(c.next)}, ${dayOf(c.next)}` : c.kind === 'series' ? 'Next episode: no date is known' : '',
    c.last ? `Last shown: ${code(c.last)}, ${dayOf(c.last)}` : '',
    c.cast?.length ? `Cast: ${c.cast.slice(0, 6).map((p) => `${p.name}${p.as ? ` as ${p.as}` : ''}`).join(', ')}` : '',
    c.rating ? `Rating: ${c.rating.value} of ${c.rating.outOf} (${c.rating.from})` : '',
    c.ratings?.length ? `Critics: ${c.ratings.map(score).join('; ')} (from ${c.ratingsFrom?.name})` : '',
    best ? `Best rated episode: ${code(best)}, ${best.rating} of 10` : '',
    c.about ?? ''
  ]
    .filter(Boolean)
    .join('\n');
};
const answer = (c: ScreenTitleArtifact, extra = ''): ToolExecResult => ({
  content: `${extra}${said(c)}\n(A card with this is shown to the user, so do not repeat the facts. It can play the trailer in place. Which services stream it is not in it: search the web for that, for their country.)`,
  citations: [{ url: c.source.url, title: `${c.title}, ${c.source.name}`, ...(c.about ? { text: c.about, readAt: c.source.at } : {}), credit: `${c.source.name}, CC BY-SA 4.0` }],
  artifacts: [{ type: 'screen_title', data: c }]
});
const kept = (at: number): string => `The source does not answer right now. This was read on ${new Date(at).toISOString().slice(0, 10)}: say so.\n`;

/** The card when the name fits. Another title is never shown in its place: it is offered as a question. */
const show = (found: Found, asked: string, ask: { source: string; title: string; search: string }, kind: 'series' | 'film', extra = ''): ToolExecResult =>
  'card' in found
    ? answer(found.card, `${extra}${found.fit === 'near' ? `The name asked for was "${asked}"; this is "${found.card.title}". Say its full name, in case they meant another.\n` : ''}`)
    : notFound(
        { ...ask, routes: [{ kind: 'send', label: `I meant ${found.closest}`.slice(0, 80), text: `Look up the ${kind} ${found.closest}` }] },
        `There is no ${kind} called "${asked}" in ${ask.source.charAt(0).toLowerCase()}${ask.source.slice(1)}. The closest match is ${found.closest}, which is another title. Say so and ask if they meant that one. Give no facts about "${asked}" from memory; a web search may find it.`
      );

export const tvShowTool: ChatTool = {
  name: 'tv_show',
  description:
    'Look up a TV or streaming series: the next episode and when, the last one, every episode with its rating, seasons, cast, who made it, channel, what critics gave it and what it is about. Use for "when is the next episode of X", "is X renewed or ended", "who plays in X", "which are the best episodes of X", "which season of X is best". Films: film_lookup.',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string', description: 'The title of the series, e.g. "The Office".' } },
    required: ['query']
  },
  execute: async (args, signal) => {
    const query = String(args?.query || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!query) return { content: 'No show title was provided.', failure: 'input' };
    const ask = { source: 'The series guide', title: `Look up ${query}`, search: `${query} TV series next episode` };
    const key = query.toLowerCase();
    try {
      return show(await orStopped(seriesCache.getOrSet(key, () => readSeries(query)), signal), query, ask, 'series');
    } catch (err) {
      const last = signal?.aborted ? undefined : seriesCache.getStale(key, KEEP_MS);
      return last ? show(last.value, query, ask, 'series', kept(last.at)) : notAnswered(ask, err, signal);
    }
  }
};

export const filmLookupTool: ChatTool = {
  name: 'film_lookup',
  description:
    'Look up a film: year, director, cast and roles, length, genre, country, what critics gave it and what it is about. With `showtimes_near`, finds and reads a page with cinema times for a place. Use for "who directed X", "how long is X", "what is X about", "is X showing near me". Series: tv_show.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'The title of the film. Leave out only to ask what is showing at a place.' },
      year: { type: 'number', description: 'Its year, when two films share the title.' },
      showtimes_near: { type: 'string', description: 'A town or cinema, when they ask where or when it is showing.' }
    }
  },
  execute: async (args, signal) => {
    const title = String(args?.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const near = String(args?.showtimes_near || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const year = Number(args?.year) > 1880 && Number(args?.year) < 2100 ? String(Math.floor(Number(args?.year))) : undefined;
    if (!title && !near) return { content: 'No film title was provided.', failure: 'input' };
    if (near) {
      const search = `${title ? `${title} showtimes` : 'cinema programme today'} ${near}`;
      return readOfficial({ query: search, why: 'Cinema times are not in any source this app may use.', ask: { source: 'The web search', title: `Find cinema times in ${near}`, search } }, signal);
    }
    const ask = { source: 'The film encyclopedia', title: `Look up ${title}`, search: `${title}${year ? ` ${year}` : ''} film` };
    const key = `${title.toLowerCase()}:${year ?? ''}`;
    try {
      const film = await orStopped(filmCache.getOrSet(key, () => readFilm(title, year)), signal);
      return film ? show(film, `${title}${year ? ` (${year})` : ''}`, ask, 'film') : notFound(ask, `No film called "${title}" was found. It may be a series: try tv_show. Or search the web.`);
    } catch (err) {
      const last = signal?.aborted ? undefined : filmCache.getStale(key, KEEP_MS);
      return last?.value ? show(last.value, title, ask, 'film', kept(last.at)) : notAnswered(ask, err, signal);
    }
  }
};

export const SCREEN_TOOLS: ChatTool[] = [tvShowTool, filmLookupTool];
