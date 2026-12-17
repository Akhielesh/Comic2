// Where the one-time sign-in handoff may land in Comic Studio (the `comics` destination of POST /api/auth/handoff).
//
// The iOS app runs the Studio in a web view on https://comics.dreamstreamstudio.ai. When that Studio is signed out
// while the app is signed in, the Studio asks the app (Studio bridge `auth.handoff`, docs/ios/README.md § 3.1), the
// app asks the backend for a one-time link with the Studio's own nonce, and the Studio opens it on its own
// /auth/callback, which then goes on to `next`. `next` is checked twice with the same rules: here on the backend before
// the link is made, and by the callback (services/safeNext) before it is followed. Only a handful of Studio pages are
// accepted, written exactly as the Studio writes them, so the link can never become an open redirect.
//
// Dependency-free on purpose: the backend (server/src/services/authEmailLinks.ts) and the browser both import it.

/** The Studio's home on the comics host: My comics when signed in. */
export const COMICS_HANDOFF_HOME = '/';

/** Studio views a handoff may return to (`/?view=<view>`): My comics, the Library and Settings. */
const COMICS_HANDOFF_VIEWS: ReadonlySet<string> = new Set(['dashboard', 'gallery', 'settings']);

/** A Comic Studio project id (server: not-a-UUID ids are simply "not found"). */
const PROJECT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Longest path accepted (the studio form is 52 characters). */
const MAX_PATH = 96;

/**
 * Strict allowlist for the handoff into Comic Studio: `/`, `/?view=dashboard`, `/?view=gallery`, `/?view=settings` or
 * `/?view=studio&id=<project id>`, exactly as written. Nothing given means the home page. Anything else (another
 * origin, `//host`, a backslash, encoded characters, extra parameters, another path) → null.
 */
export const parseComicsHandoffPath = (value: unknown): string | null => {
  if (value === undefined || value === null || value === '') return COMICS_HANDOFF_HOME;
  if (typeof value !== 'string' || value.length > MAX_PATH) return null;
  if (value === COMICS_HANDOFF_HOME) return COMICS_HANDOFF_HOME;
  const view = /^\/\?view=([a-z]{1,16})$/.exec(value);
  if (view) return COMICS_HANDOFF_VIEWS.has(view[1]) ? value : null;
  const studio = /^\/\?view=studio&id=([0-9A-Fa-f-]{36})$/.exec(value);
  return studio && PROJECT_ID_RE.test(studio[1]) ? value : null;
};

/**
 * The handoff path for the Studio page the person is on: that page when it is one the handoff may return to (a comic
 * open in the studio, My comics, the Library, Settings), else the home page. `?view=comicstudio` is the studio's
 * alias (services/studioDeepLink.ts) and returns as `studio`.
 */
export const comicsHandoffPathFor = (location: { pathname: string; search: string }): string => {
  if (location.pathname !== '/') return COMICS_HANDOFF_HOME;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(location.search);
  } catch {
    return COMICS_HANDOFF_HOME;
  }
  const view = params.get('view');
  const id = params.get('id')?.trim();
  const candidate = (view === 'studio' || view === 'comicstudio') && id ? `/?view=studio&id=${id}` : view ? `/?view=${view}` : COMICS_HANDOFF_HOME;
  return parseComicsHandoffPath(candidate) ?? COMICS_HANDOFF_HOME;
};
