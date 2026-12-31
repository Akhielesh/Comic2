// The one place that reads a video link: the player (components/chat/videoEmbed.ts) and the check_video tool use the same id.

/** A YouTube video id is exactly 11 of these. */
const YOUTUBE_ID = /^[\w-]{11}$/;

const parse = (raw: string): URL | null => {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
};

/** The id part of a YouTube address as written, or null. Not checked for length: the player has always taken older test ids. */
export const youtubeIdPart = (u: URL): string | null => {
  const host = u.hostname.toLowerCase().replace(/^(?:www|m|music)\./, '');
  if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch' || u.pathname === '/watch/') return u.searchParams.get('v');
    const m = u.pathname.match(/^\/(?:embed|shorts|v|live)\/([^/?#]+)/);
    if (m) return m[1];
  }
  return null;
};

/** The checked 11-character id of a YouTube video link. Null for a channel, a playlist or any other page. */
export const youtubeVideoId = (raw: string): string | null => {
  const u = parse(raw);
  const id = u && youtubeIdPart(u);
  return id && YOUTUBE_ID.test(id) ? id : null;
};

/** The address of a video by its id. */
export const youtubeWatchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;

const URL_IN_TEXT = /(?:https?:\/\/)?(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)\/[^\s<>()"'\]]+/gi;

/** The YouTube video links in a message, as ids, in order and once each. A link written without https:// counts too. */
export const youtubeVideoIdsIn = (text: string): string[] => {
  const ids = new Set<string>();
  for (const m of (text || '').match(URL_IN_TEXT) || []) {
    const bare = m.replace(/[.,;:!?]+$/, '');
    const id = youtubeVideoId(/^https?:/i.test(bare) ? bare : `https://${bare}`);
    if (id) ids.add(id);
  }
  return [...ids];
};
