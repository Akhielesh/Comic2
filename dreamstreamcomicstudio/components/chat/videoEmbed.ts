// Turn a public video URL into an embeddable player URL so videos play *inside* the chat instead of bouncing the user
// out to another tab. Today we support YouTube (incl. youtu.be / shorts / embed, with start offsets) and Vimeo;
// anything else returns null and the UI falls back to opening the original link. Nothing here is loaded before a press.

import { youtubeIdPart } from '../../shared/videoUrl';

export interface VideoEmbed {
  provider: 'youtube' | 'vimeo';
  /** Privacy-friendly, autoplay-enabled embed URL for an <iframe>. */
  embedUrl: string;
  id: string;
}

const parseStart = (u: URL): number => {
  // Support ?t=90, ?t=1m30s, ?start=90.
  const raw = u.searchParams.get('start') || u.searchParams.get('t') || '';
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = raw.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
};

export const toVideoEmbed = (url: string): VideoEmbed | null => {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const yt = youtubeIdPart(u);
  if (yt && /^[\w-]{6,}$/.test(yt)) {
    const start = parseStart(u);
    const qs = new URLSearchParams({ autoplay: '1', rel: '0', modestbranding: '1' });
    if (start > 0) qs.set('start', String(start));
    return { provider: 'youtube', id: yt, embedUrl: `https://www.youtube-nocookie.com/embed/${yt}?${qs.toString()}` };
  }
  const host = u.hostname.replace(/^www\./, '');
  if (host === 'vimeo.com') {
    const id = u.pathname.split('/').filter(Boolean)[0];
    if (id && /^\d+$/.test(id)) {
      return { provider: 'vimeo', id, embedUrl: `https://player.vimeo.com/video/${id}?autoplay=1` };
    }
  }
  return null;
};

/** Whether a URL can be played inline (vs. only opened in a new tab). */
export const isEmbeddableVideo = (url: string): boolean => toVideoEmbed(url) !== null;

/**
 * The address of the one app-wide player (components/chat/video/playerStore.ts): it starts at a point, listens to the page
 * for play, pause and a jump to a chapter, and sets no cookies until it plays. `origin` is this page, which the player
 * asks for before it answers.
 */
export const playerUrl = (embed: VideoEmbed, at = 0, origin = ''): string => {
  const start = Math.max(0, Math.floor(at));
  if (embed.provider === 'youtube') {
    const qs = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1', enablejsapi: '1' });
    if (origin) qs.set('origin', origin);
    if (start) qs.set('start', String(start));
    return `https://www.youtube-nocookie.com/embed/${embed.id}?${qs.toString()}`;
  }
  return `https://player.vimeo.com/video/${embed.id}?autoplay=1&playsinline=1&dnt=1${start ? `#t=${start}s` : ''}`;
};

/** Where a link itself says to start (?t=90, ?t=1m30s). */
export const startOf = (url: string): number => {
  try {
    return parseStart(new URL(url));
  } catch {
    return 0;
  }
};

/** The site a video lives on, in words. */
export const videoSite = (url: string): string => {
  const embed = toVideoEmbed(url);
  if (embed) return embed.provider === 'youtube' ? 'YouTube' : 'Vimeo';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'its own site';
  }
};
