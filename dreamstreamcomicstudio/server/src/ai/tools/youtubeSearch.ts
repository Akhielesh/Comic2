// YouTube Data API video search — the reliable path for `video_search` when a
// YOUTUBE_API_KEY is configured (the keyless DuckDuckGo scraper is the fallback).
// Returns the same VideoSearchResult shape the video card renders.

import { YOUTUBE_API_KEY } from '../../config.js';
import type { VideoFilter, VideoSearchResult } from './duckduckgo.js';
import { fetchJson } from './http.js';
import { decodeText } from './pageTree.js';

const YT_SEARCH = 'https://www.googleapis.com/youtube/v3/search';

interface YtSearchItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: Record<string, { url?: string } | undefined>;
  };
}

/** True when the YouTube Data API key is configured (so we can prefer it). */
export const youtubeSearchEnabled = (): boolean => Boolean(YOUTUBE_API_KEY);

const DAY_MS = 86_400_000;
const RECENT_DAYS = { day: 1, week: 7, month: 31, year: 366 } as const;
/** The oldest a video may be, for a search that asks for recent ones. */
export const recentSince = (recent: NonNullable<VideoFilter['recent']>, now = Date.now()): number => now - RECENT_DAYS[recent] * DAY_MS;

/**
 * Search YouTube for videos: titles, makers and pictures only. How long, how old and whether they play here comes from
 * checkVideo.ts, which asks for all of them in one call. Returns [] when no key is set (caller falls back to DDG).
 */
export const youtubeVideoSearch = async (
  query: string,
  signal?: AbortSignal,
  limit = 8,
  { length, recent, country, language }: VideoFilter & { country?: string; language?: string } = {}
): Promise<VideoSearchResult[]> => {
  if (!YOUTUBE_API_KEY) return [];
  const url =
    `${YT_SEARCH}?part=snippet&type=video&safeSearch=none&maxResults=${Math.min(12, Math.max(1, limit))}` +
    (length ? `&videoDuration=${length}` : '') +
    (recent ? `&publishedAfter=${encodeURIComponent(new Date(recentSince(recent)).toISOString().replace(/\.\d+Z$/, 'Z'))}` : '') +
    // Leaves out what cannot be watched in the person's country.
    (country ? `&regionCode=${country}` : '') +
    (language ? `&relevanceLanguage=${language}` : '') +
    `&q=${encodeURIComponent(query)}&key=${encodeURIComponent(YOUTUBE_API_KEY)}`;
  // Through fetchJson so the provider budget (lib/providerUsage.ts: 'youtube') meters and caps
  // every call — each search costs 100 of the key's 10,000 daily quota units. A budget hit
  // throws and video_search falls back to the keyless scraper.
  const json = await fetchJson<{ items?: YtSearchItem[] }>(url, { accept: 'application/json', timeoutMs: 10_000, signal });
  const items = Array.isArray(json.items) ? json.items : [];
  return items
    .map((it): VideoSearchResult | null => {
      const id = it?.id?.videoId;
      const sn = it?.snippet || {};
      if (!id) return null;
      const thumbs = sn.thumbnails || {};
      return {
        title: decodeText(sn.title || '') || '(untitled)',
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnail: thumbs.medium?.url || thumbs.high?.url || thumbs.default?.url || undefined,
        publisher: decodeText(sn.channelTitle || '') || undefined
      };
    })
    .filter((r): r is VideoSearchResult => r !== null);
};
