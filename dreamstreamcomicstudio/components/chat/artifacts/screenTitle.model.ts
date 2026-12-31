// What the card of a film or a series says, and the sums behind it: pure, so the glance, the full card and the tests
// read the same words.

import type { ScreenEpisode, ScreenRating, ScreenTitleArtifact } from '../../../apiTypes';
import type { VideoView } from './videoResults.model';
import { clockText, dayName, midSentence } from './liveWords';

/** "1 h 52 min". */
export const lengthText = (minutes: number): string => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`);
export const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** "Fri, Jan 8 at 9:00 PM", or the day alone when no hour is known. */
export const episodeTime = (e: ScreenEpisode, now: number): string => (!e.at ? '' : e.at.length > 10 ? `${dayName(e.at, now)} at ${clockText(e.at)}` : dayName(e.at, now));
export const episodeCode = (e: ScreenEpisode): string => `Season ${e.season}${e.number ? `, episode ${e.number}` : ''}`;
export const episodeKey = (e: ScreenEpisode): string => `${e.season}:${e.number ?? 0}`;
/** The next one may have been shown since the card was made. */
export const stillAhead = (e: ScreenEpisode | undefined, now: number): boolean => !!e?.at && Date.parse(e.at.length > 10 ? e.at : `${e.at}T23:59:59`) >= now;

/** The one sentence a person would say about it. */
export const titleSentence = (d: ScreenTitleArtifact, now: number): string => {
  if (d.kind === 'series') {
    if (d.next && stillAhead(d.next, now)) return `The next episode${d.next.name ? `, \u201c${d.next.name}\u201d,` : ''} is on ${midSentence(episodeTime(d.next, now))}.`.replace('is on today', 'is today').replace('is on tomorrow', 'is tomorrow');
    const seasons = d.seasons?.length;
    if (d.status === 'Ended') return `It ended${d.last?.at ? ` in ${d.last.at.slice(0, 4)}` : ''}${seasons ? ` after ${seasons} season${seasons === 1 ? '' : 's'}` : ''}.`;
    return `${d.status ?? 'A series'}. No date is known for the next episode.`;
  }
  const kind = d.genres[0] ? `${d.genres[0].toLowerCase()} film` : 'film';
  const start = d.years ? `A ${d.years} ${kind}` : `${/^[aeiou]/.test(kind) ? 'An' : 'A'} ${kind}`;
  return `${start}${d.by?.length ? ` by ${listed(d.by)}` : ''}${d.minutes ? `, ${lengthText(d.minutes)} long` : ''}.`;
};

// ---- Episodes ----

const round = (n: number): number => Math.round(n * 10) / 10;

export interface SeasonView {
  number: number;
  episodes: readonly ScreenEpisode[];
  rated: number;
  /** Of ten, over the episodes somebody rated. */
  mean?: number;
}
export const seasonsOf = (d: ScreenTitleArtifact): SeasonView[] => {
  const by = new Map<number, ScreenEpisode[]>();
  for (const e of d.episodes ?? []) if (typeof e?.season === 'number') by.set(e.season, [...(by.get(e.season) ?? []), e]);
  return [...by.entries()].sort(([a], [b]) => a - b).map(([number, episodes]) => {
    const marks = episodes.flatMap((e) => (typeof e.rating === 'number' ? [e.rating] : []));
    return { number, episodes, rated: marks.length, ...(marks.length ? { mean: marks.reduce((a, b) => a + b, 0) / marks.length } : {}) };
  });
};

/** The scale all episodes share: whole numbers around the lowest and the highest, so its ends can be written. */
export const markScale = (seasons: readonly SeasonView[]): [number, number] | null => {
  const marks = seasons.flatMap((s) => s.episodes.flatMap((e) => e.rating ?? []));
  if (marks.length < 3) return null;
  const [lo, hi] = [Math.floor(Math.min(...marks)), Math.ceil(Math.max(...marks))];
  return [hi - lo < 2 ? Math.max(0, hi - 2) : lo, hi];
};

export const bestEpisode = (seasons: readonly SeasonView[]): ScreenEpisode | undefined => {
  const rated = seasons.flatMap((s) => s.episodes).filter((e) => e.rating);
  return rated.length > 4 ? rated.reduce((a, b) => (b.rating! > a.rating! ? b : a)) : undefined;
};

/** What the ratings say, in one sentence. A season counts once at least half of it has been rated. */
export const episodesSentence = (seasons: readonly SeasonView[]): string => {
  const best = bestEpisode(seasons);
  const full = seasons.flatMap((s) => (s.mean !== undefined && s.rated >= 3 && s.rated >= s.episodes.length / 2 ? [{ number: s.number, mean: round(s.mean) }] : []));
  const top = Math.max(...full.map((s) => s.mean));
  const tops = full.filter((s) => s.mean === top).map((s) => String(s.number));
  const compared = full.length < 2 ? '' : tops.length === full.length ? `Every season is liked the same, ${top} on average.` : `${tops.length > 1 ? `Seasons ${listed(tops)} are` : `Season ${tops[0]} is`} liked best, ${top} on average.`;
  const favourite = best ? `The favourite is ${best.name ? `“${best.name}”` : `episode ${best.number} of season ${best.season}`}, ${best.rating}.` : '';
  return [compared, favourite].filter(Boolean).join(' ');
};

const dateText = (at: string | undefined): string => {
  if (!at) return '';
  const d = new Date(at.length > 10 ? at : `${at}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};
export const episodeDate = (e: ScreenEpisode): string => dateText(e.at);
/** What one episode says when it is pointed at. */
export const episodeWords = (e: ScreenEpisode, now: number): string => {
  const mark = e.rating ? `${e.rating} of 10` : stillAhead(e, now) ? 'not out yet' : 'not rated';
  const day = dateText(e.at);
  return `${episodeCode(e)}${e.name ? `, “${e.name}”` : ''}: ${mark}${day ? `, ${day}` : ''}.`;
};

// ---- Ratings on one scale ----

export interface RatingRow {
  key: string;
  by: string;
  /** "94%", "8.4 of 10": as its source writes it. */
  text: string;
  /** Of a hundred, to stand on one line with the others. */
  at: number;
  note: string;
}
const monthText = (at: string): string => {
  if (/^\d{4}$/.test(at)) return at;
  const d = new Date(`${at.length === 7 ? `${at}-15` : at.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
};
const rowOf = (r: ScreenRating): RatingRow => {
  const when = r.at ? monthText(r.at) : '';
  return {
    key: `${r.by}:${r.outOf}`,
    by: r.by,
    text: r.outOf === 100 ? `${r.value}%` : `${r.value} of ${r.outOf}`,
    at: (r.value / r.outOf) * 100,
    note: [r.reviews ? `${r.reviews.toLocaleString('en')} review${r.reviews === 1 ? '' : 's'}` : 'Number of reviews not given', when ? `read ${when}` : ''].filter(Boolean).join(', ')
  };
};
export const ratingRows = (d: ScreenTitleArtifact): RatingRow[] => [
  ...(d.ratings ?? []).filter((r) => r?.by && r.outOf > 0 && r.value >= 0 && r.value <= r.outOf).map(rowOf),
  ...(d.rating ? [{ key: 'viewers', by: d.rating.from, text: `${d.rating.value} of ${d.rating.outOf}`, at: (d.rating.value / d.rating.outOf) * 100, note: 'Number of votes not given' }] : [])
];
/** Whether they agree. Said only when there are two or more. */
export const ratingsSentence = (rows: readonly RatingRow[]): string => {
  if (rows.length < 2) return '';
  const [lo, hi] = [Math.round(Math.min(...rows.map((r) => r.at))), Math.round(Math.max(...rows.map((r) => r.at)))];
  return hi - lo >= 20 ? `They do not agree: from ${lo} to ${hi} of 100 on one scale.` : lo === hi ? `They agree: ${hi} of 100 on one scale.` : `They are close: ${lo} to ${hi} of 100 on one scale.`;
};

// ---- Where to watch ----

export const whereWords = (d: ScreenTitleArtifact): string[] => {
  // Nobody keeps an open list of who streams what in which country, so what is not known is said.
  const name = d.channel?.name ?? d.on;
  const country = d.channel?.country;
  return [
    name ? `Made for ${name}${country ? ` and first shown in ${country}` : ''}.` : '',
    d.pages?.length ? `It has a page on ${listed(d.pages.map((p) => p.name))}. Whether it plays there depends on your country.` : 'Which services have it differs by country and is not in this source.'
  ].filter(Boolean);
};

// ---- The trailer ----

export const nameOf = (d: ScreenTitleArtifact): string => `${d.title}${d.years ? ` (${d.years})` : ''}`;
export const trailerQuery = (d: ScreenTitleArtifact): string => `${d.title} ${d.kind === 'film' ? `${d.years ? `${d.years} ` : ''}film` : 'series'} official trailer`;
const plain = (s: string): string => ` ${s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const TRAILER = / (trailers?|teaser|bande annonce) /;
const NOT_IT = / (reaction|review|explained|parody|fan made|fanmade|concept|recap|breakdown) /;
/** Only videos that call themselves a trailer of this title. Another film's trailer is worse than none. */
export const trailersIn = (videos: readonly VideoView[], d: ScreenTitleArtifact): VideoView[] => {
  const title = plain(d.title);
  const year = d.kind === 'film' ? d.years : undefined;
  return videos
    .filter((v) => {
      const said = plain(v.title);
      // A film of the same name from another year says its own year.
      const years = said.match(/ (19|20)\d{2}(?= )/g)?.map((y) => y.trim()) ?? [];
      return v.embed && !v.blocked && said.includes(title) && TRAILER.test(said) && !NOT_IT.test(said) && (!year || !years.length || years.some((y) => Math.abs(Number(y) - Number(year)) <= 1) || title.includes(` ${years[0]} `));
    })
    .slice(0, 5);
};
