// What the video card says and in which order: pure, so the glance, the full card and the tests read the same words. The
// facts come from the search (shared/videoFacts.ts, server/src/ai/tools/videoSearch.ts); an older answer has fewer of
// them and simply says less.

import type { VideoResult, VideoResultsArtifact } from '../../../apiTypes';
import { chaptersIn, lengthWords, momentFor, secondsOf, stateWords, type VideoChapterMark, type VideoMoment } from '../../../shared/videoFacts';
import { toVideoEmbed, videoSite, type VideoEmbed } from '../videoEmbed';

export interface VideoView {
  /** Its address, which names it within the card. */
  id: string;
  /** Its place in the order the source gave. */
  rank: number;
  url: string;
  title: string;
  maker?: string;
  site: string;
  embed: VideoEmbed | null;
  seconds?: number;
  /** "12 min", "Live now". Empty when nobody said. */
  length: string;
  publishedAt?: string;
  views?: number;
  /** The count in words, from an older answer that kept only those. */
  viewWords?: string;
  about?: string;
  chapters: readonly VideoChapterMark[];
  captions?: boolean;
  live?: 'now' | 'soon';
  /** The part of it that holds what was asked for. */
  moment: VideoMoment | null;
  /** Why it does not play here, in words. Null when it does, or when nobody checked. */
  blocked: string | null;
  /** It is there to be watched on its own site. */
  opens: boolean;
  pictures: readonly string[];
}

const DAY = 86_400_000;
/** YouTube asks that a count is not shown once it is a month old, and by then it is wrong. */
const COUNT_KEEPS = 30 * DAY;

const picturesOf = (v: VideoResult, embed: VideoEmbed | null): string[] =>
  [v.poster, v.thumbnail, embed?.provider === 'youtube' ? `https://i.ytimg.com/vi/${embed.id}/mqdefault.jpg` : undefined].filter((u, i, all): u is string => Boolean(u) && all.indexOf(u) === i);

export const readVideos = (data: VideoResultsArtifact, now = Date.now()): VideoView[] => {
  const seen = new Set<string>();
  const read = data.source ? Date.parse(data.source.at) : NaN;
  const countHolds = !Number.isFinite(read) || now - read < COUNT_KEEPS;
  return (Array.isArray(data.results) ? data.results : []).flatMap((v, rank) => {
    if (!v?.url || !v.title || seen.has(v.url)) return [];
    seen.add(v.url);
    const embed = toVideoEmbed(v.url);
    const site = videoSite(v.url);
    const seconds = v.seconds ?? secondsOf(v.duration);
    const chapters = v.chapters?.length ? v.chapters : chaptersIn(v.about, seconds);
    const blocked = stateWords(v.state, site) ?? (embed ? null : `It plays only on ${site}`);
    return [{
      id: v.url,
      rank,
      url: v.url,
      title: v.title,
      maker: v.publisher && v.publisher !== site ? v.publisher : undefined,
      site,
      embed,
      seconds: v.live ? undefined : seconds,
      length: v.live === 'now' ? 'Live now' : v.live === 'soon' ? 'Not begun yet' : seconds ? lengthWords(seconds) : v.duration ?? '',
      publishedAt: v.publishedAt,
      views: countHolds ? v.viewCount : undefined,
      viewWords: countHolds && !v.viewCount ? v.views : undefined,
      about: v.about,
      chapters,
      captions: v.captions,
      live: v.live,
      // The card of one link that was given has the video's own title as its words: nothing was asked.
      moment: data.query === v.title ? null : momentFor(data.query, chapters, v.title),
      blocked,
      opens: v.state !== 'gone',
      pictures: picturesOf(v, embed)
    }];
  });
};

export const canPlay = (v: VideoView): boolean => Boolean(v.embed) && !v.blocked;

/** "today", "5 days ago", "3 weeks ago", "8 months ago", "2 years ago". */
export const ageWords = (at: string | undefined, now = Date.now()): string => {
  const then = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(then)) return '';
  const days = Math.floor((now - then) / DAY);
  if (days < 0) return '';
  const ago = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return ago(days, 'day');
  if (days < 60) return ago(Math.floor(days / 7), 'week');
  if (days < 365) return ago(Math.floor(days / 30.44), 'month');
  return ago(Math.floor(days / 365.25) || 1, 'year');
};

const counter = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
export const viewText = (v: VideoView): string => (v.views ? `${counter.format(v.views)} views` : v.viewWords ?? '');

export type VideoOrder = 'match' | 'short' | 'long' | 'new' | 'seen';
export const ORDER_WORDS: Record<VideoOrder, string> = { match: 'Best match', short: 'Shortest', long: 'Longest', new: 'Newest', seen: 'Most watched' };

const has: Record<Exclude<VideoOrder, 'match'>, (v: VideoView) => number | undefined> = {
  short: (v) => v.seconds,
  long: (v) => v.seconds,
  new: (v) => (v.publishedAt ? Date.parse(v.publishedAt) : undefined),
  seen: (v) => v.views
};

/** The orders this set can be put in: three videos or more, and the fact is known for more than half of them. */
export const ordersFor = (videos: readonly VideoView[]): VideoOrder[] =>
  videos.length < 3 ? [] : (['match', 'short', 'long', 'new', 'seen'] as const).filter((o) => o === 'match' || videos.filter((v) => has[o](v)).length > videos.length / 2);

/** One where the fact is not known goes last: it is not the shortest, it is unknown. */
export const inOrder = (videos: readonly VideoView[], order: VideoOrder): VideoView[] => {
  if (order === 'match') return matchOrder(videos);
  const of = has[order];
  const up = order === 'short' ? 1 : -1;
  return [...videos].sort((a, b) => {
    const [x, y] = [of(a), of(b)];
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined) || a.rank - b.rank;
    return (x - y) * up || a.rank - b.rank;
  });
};

/**
 * The source's own order, with two exceptions that can be said in words: one that plays comes before one that only opens
 * on its own site, and that before one that is gone; and among the first four a video with a chapter that holds two of
 * the words that were asked for comes first.
 */
const matchOrder = (videos: readonly VideoView[]): VideoView[] => {
  const strong = (v: VideoView) => v.rank < 4 && canPlay(v) && (v.moment?.words ?? 0) >= 2;
  const place = (v: VideoView) => (strong(v) ? 0 : canPlay(v) ? 1 : v.opens ? 2 : 3);
  return [...videos].sort((a, b) => place(a) - place(b) || a.rank - b.rank);
};

/** What sets one apart from the rest, said only when it is known for all of them. */
const standsOut = (v: VideoView, all: readonly VideoView[]): string => {
  if (all.length < 3) return '';
  const best = (read: (x: VideoView) => number | undefined, sign: 1 | -1): boolean => {
    const values = all.map(read);
    const own = read(v);
    return own !== undefined && values.every((x) => x !== undefined && (own - x) * sign >= 0) && values.filter((x) => x === own).length === 1;
  };
  const words = [
    best(has.seen, 1) && 'the most watched',
    best(has.new, 1) && 'the newest',
    best(has.short, -1) && 'the shortest',
    !best(has.seen, 1) && !best(has.new, 1) && best(has.long, 1) && 'the longest'
  ].filter(Boolean);
  return words.slice(0, 2).join(' and ');
};

/** Why this one is shown first. Facts only: where the source put it, what sets it apart, which chapter names what was asked. */
export const whyWords = (v: VideoView, all: readonly VideoView[], source?: string): string => {
  if (v.moment) return `It has a chapter called “${v.moment.title}”`;
  if (all.length < 2) return '';
  const out = standsOut(v, all);
  const first = [...all].sort((a, b) => a.rank - b.rank)[0];
  const place = first === v ? `The first result ${source ? `on ${source}` : 'of the search'}` : first && !canPlay(first) && canPlay(v) && all.every((x) => x.rank >= v.rank || !canPlay(x)) ? 'The first that plays here' : '';
  if (place && out) return `${place}, and ${out} of the ${all.length}`;
  return place || (out ? `${out.charAt(0).toUpperCase()}${out.slice(1)} of the ${all.length}` : '');
};

/** The chapter that is on at this second. -1 before the first. */
export const chapterAt = (chapters: readonly VideoChapterMark[], time: number): number => {
  let at = -1;
  chapters.forEach((c, i) => {
    if (c.at <= time + 0.5) at = i;
  });
  return at;
};

/** Where a chapter ends: at the next one, or with the video. */
export const chapterEnd = (chapters: readonly VideoChapterMark[], i: number, length?: number): number | undefined => chapters[i + 1]?.at ?? length;

/** The words put in the message box to ask about a video. The link lets the assistant look it up again. */
export const askWords = (v: VideoView, at?: number): string =>
  `About the video “${v.title}”${v.maker ? ` by ${v.maker}` : ''} (${linkAt(v, at)}): `;

/** The link to a video from a second on, as its own site writes it. */
export const linkAt = (v: VideoView, at = 0): string => {
  const s = Math.floor(at);
  if (!s || !v.embed) return v.url;
  return v.embed.provider === 'youtube' ? `https://youtu.be/${v.embed.id}?t=${s}` : `${v.url.split('#')[0]}#t=${s}s`;
};
