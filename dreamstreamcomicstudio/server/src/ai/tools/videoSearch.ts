// video_search: type a topic, get videos that play right here. YouTube's own search with the server's key, else
// DuckDuckGo's video search. Every YouTube result is then looked up once more (one call for all of them, 1 unit), so the
// card can say how long and how old each one is, which chapters it has, and whether it plays here, before anyone
// presses it. The answer names only what those two say: no chapter, date or reason is made up.

import { lengthWords, momentFor, playClock, stateWords } from '../../../../shared/videoFacts.js';
import { youtubeVideoId } from '../../../../shared/videoUrl.js';
import { TtlCache } from '../../lib/cache.js';
import { countryName } from '../trip/place.js';
import { checkYoutubeVideos, countryOf, stateIn } from './checkVideo.js';
import { ddgVideoSearch, type VideoFilter, type VideoSearchResult } from './duckduckgo.js';
import { failureReason } from './http.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';
import { recentSince, youtubeVideoSearch } from './youtubeSearch.js';

const LIMIT = 8;
const LENGTHS: Record<NonNullable<VideoFilter['length']>, [number, number]> = { short: [0, 240], medium: [240, 1200], long: [1200, Infinity] };
const LENGTH_WORDS = { short: 'under 4 minutes', medium: '4 to 20 minutes', long: 'over 20 minutes' } as const;

interface Found {
  results: VideoSearchResult[];
  source: { name: string; url: string; at: string };
}
/** The same words asked again within a quarter of an hour: a search costs 100 of the key's 10,000 units a day. */
const found = new TtlCache<Found>(15 * 60_000, 150);
export const clearVideoSearches = (): void => found.clear();

const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined => allowed.find((v) => v === value);

/** Leaves out what a filter was meant to leave out, where the video's own facts say so. */
const fits = (v: VideoSearchResult, { length, recent }: VideoFilter): boolean => {
  if (length && v.seconds && (v.seconds < LENGTHS[length][0] || v.seconds > LENGTHS[length][1])) return false;
  // A day of slack: the two sides read the clock at different times.
  return !(recent && v.publishedAt && Date.parse(v.publishedAt) < recentSince(recent) - 86_400_000);
};

/** What YouTube itself says about each result, laid over what the search said. One it no longer lists is left out. */
const withDetails = async (results: VideoSearchResult[], country: string | undefined, signal?: AbortSignal): Promise<VideoSearchResult[]> => {
  const ids = results.map((r) => youtubeVideoId(r.url));
  const checks = await checkYoutubeVideos(ids.filter((id): id is string => Boolean(id)), signal);
  return results.flatMap((result, i) => {
    const check = ids[i] ? checks.get(ids[i]!) : undefined;
    if (!check) return [result];
    if (check.state === 'gone') return [];
    const stated = Object.fromEntries(Object.entries(check.video ?? {}).filter(([, v]) => v !== undefined));
    return [{ ...result, ...stated, ...(stateIn(check, country) ? { state: stateIn(check, country) } : {}) } as VideoSearchResult];
  });
};

const look = async (query: string, filter: VideoFilter, country: string | undefined, language: string | undefined, signal?: AbortSignal): Promise<Found> => {
  const fromYouTube = await youtubeVideoSearch(query, signal, LIMIT, { ...filter, country, language }).catch(() => [] as VideoSearchResult[]);
  const listed = fromYouTube.length ? fromYouTube : await ddgVideoSearch(query, signal, LIMIT, filter);
  const results = (await withDetails(listed, country, signal)).filter((r) => fits(r, filter));
  const q = encodeURIComponent(query);
  return {
    results,
    source: {
      ...(fromYouTube.length
        ? { name: 'YouTube', url: `https://www.youtube.com/results?search_query=${q}` }
        : { name: 'DuckDuckGo', url: `https://duckduckgo.com/?q=${q}&iax=videos&ia=videos` }),
      at: new Date().toISOString()
    }
  };
};

const rowFor = (query: string, country?: string) => (r: VideoSearchResult, i: number): string => {
  const moment = momentFor(query, r.chapters, r.title);
  const facts = [
    r.publisher,
    r.live === 'now' ? 'live now' : r.live === 'soon' ? 'not begun yet' : r.seconds ? lengthWords(r.seconds) : r.duration,
    r.publishedAt?.slice(0, 10),
    r.views,
    r.chapters?.length && `${r.chapters.length} chapters`,
    moment && `its chapter "${moment.title}" starts at ${playClock(moment.at)}`,
    r.state === 'region' ? `not shown in ${countryName(country) ?? 'their country'}` : stateWords(r.state)
  ].filter(Boolean);
  return `[${i + 1}] ${r.title}${facts.length ? ` — ${facts.join('; ')}` : ''} (${r.url})`;
};

export const makeVideoSearchTool = (ctx?: ToolContext): ChatTool => ({
  name: 'video_search',
  description:
    'Find videos to watch (tutorials, how-tos, reviews, clips). Use whenever the user types a topic and wants to find or see videos (e.g. "how to make X", "lo-fi beats", "Rivian review"). They are shown as a card that plays them in place, with how long and how old each one is, its chapters and why the first was picked. Put everything the person wants to know into the query: a chapter that names it is pointed out with its time. Set length or recent only when they ask for it.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'What videos to find.' },
      length: { type: 'string', enum: ['short', 'medium', 'long'], description: 'short: under 4 minutes. medium: 4 to 20. long: over 20.' },
      recent: { type: 'string', enum: ['day', 'week', 'month', 'year'], description: 'Only videos put online within this time.' }
    },
    required: ['query']
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    const query = String(args?.query || '').trim().slice(0, 300);
    if (!query) return { content: 'No video query was provided.', failure: 'input' };
    const filter: VideoFilter = { length: oneOf(args?.length, ['short', 'medium', 'long']), recent: oneOf(args?.recent, ['day', 'week', 'month', 'year']) };
    const country = countryOf(ctx);
    const language = /^[a-z]{2}(?=-|$)/i.exec(ctx?.locale ?? '')?.[0].toLowerCase();
    const asked = [filter.length && LENGTH_WORDS[filter.length], filter.recent && `from the last ${filter.recent}`].filter(Boolean).join(', ');
    try {
      const key = JSON.stringify([query.toLowerCase(), filter, country, language]);
      const { results, source } = await found.getOrSet(key, () => look(query, filter, country, language, signal));
      if (!results.length) {
        found.delete(key);
        return {
          content: `No videos found for "${query}"${asked ? ` (${asked})` : ''}. ${asked ? 'Say so, and offer to look again without that limit.' : 'Say so.'}`,
          failure: 'empty',
          notice: { level: 'warn', message: `Video search returned no results for "${query}".` }
        };
      }
      const content =
        `Found ${results.length} videos for "${query}"${asked ? ` (${asked})` : ''}, in the order ${source.name} gives them:\n${results.map(rowFor(query, country)).join('\n')}\n` +
        'The card with all of them is shown and plays them in place, so do not list the links again. What is said in them was not read: do not claim to know it.';
      return {
        content,
        artifacts: [{ type: 'video_results', data: { query, results, source, ...(asked ? { asked: { ...(filter.length ? { length: filter.length } : {}), ...(filter.recent ? { recent: filter.recent } : {}) } } : {}) } }]
      };
    } catch (err) {
      return {
        content: `Video search did not answer (${failureReason(err, signal)}). That does not mean there are no videos.`,
        failure: 'provider',
        notice: { level: 'error', message: 'The video search did not answer just now. Try again in a few minutes.' }
      };
    }
  }
});
