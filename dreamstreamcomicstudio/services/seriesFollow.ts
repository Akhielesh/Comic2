// Follow a series on this device (PUB-2/PUB-3; docs/features/series-and-collections.md): no account, no server. The
// series page's Follow button and the Library's "New from series you follow" shelf read and write this one list.
// localStorage only, every access in try/catch: private windows, blocked storage and quota errors read as "nothing
// followed" and never break a page. At most FOLLOW_MAX slugs, newest first.

const FOLLOW_KEY = 'ds.series.follow.v1';
export const FOLLOW_MAX = 24;
const SLUG = /^[A-Za-z0-9]{17}$/;

/** The series this device follows (no account; this browser only). */
export function followedSeries(): string[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(FOLLOW_KEY) ?? '[]');
    return Array.isArray(raw) ? [...new Set(raw.filter((s): s is string => typeof s === 'string' && SLUG.test(s)))].slice(0, FOLLOW_MAX) : [];
  } catch {
    return [];
  }
}

/** Follow or stop following a series on this device. Returns whether it is followed now. */
export function setFollowed(slug: string, on: boolean): boolean {
  if (!SLUG.test(slug)) return false;
  const next = [slug, ...followedSeries().filter((s) => s !== slug)].slice(0, FOLLOW_MAX);
  try {
    window.localStorage.setItem(FOLLOW_KEY, JSON.stringify(on ? next : next.filter((s) => s !== slug)));
  } catch {
    return false;
  }
  return on;
}
