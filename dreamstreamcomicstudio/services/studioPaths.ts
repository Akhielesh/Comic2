// Studio paths: the addresses the iOS app (and anyone) opens the studio at (docs/ios/README.md § 3.5;
// docs/features/ios-app-bridge.md § 9). They are ordinary URLs: nothing new appears on the web unless one is opened.
//
//   /?view=dashboard&look=<Original slug>      New comic in a Studio Original's look (existing, originalLooks.ts)
//   /?view=dashboard&design=<Original slug>    New comic with an Original's page design (existing)
//   /?view=dashboard&preset=<style preset id>  New comic with a style preset's art direction
//   /?view=dashboard&starter=<starter id>      New comic filled with a story starter's words
//   /?view=dashboard#idea=<text>               New comic filled with this idea (like Chat's Make this a comic)
//   /?view=studio&id=<comic id>&task=<task>    The comic, on the stage the task names (workspaceTaskTarget.ts)
//
// Parsed once when the page loads; anything unknown or malformed is dropped, so the studio opens plain. The idea rides
// only in the fragment (never sent to a server, never logged) and leaves the address once read. Nothing in a path
// spends, publishes, shares or sends: the words wait in New comic for the person's own tap.
//
// Signed out, the New comic parts and the task are kept in this tab (sessionStorage, 30 minutes) and applied once the
// person is signed in: the iOS app's hand-off returns to the hand-off's own allowlisted page (shared/comicsHandoff.ts,
// unchanged), and the web's sign-in keeps the page. Only a path opened signed out is held, and only until it is used:
// a sign-out after that holds nothing (and clears this tab's hold), so the next account on the tab never gets it.
// Dependency-free and small: App reads it on first load.

/** Story starters a path may name (their words: components/comicstudio/start/StorySeeds.tsx STARTER_WORDS). */
export const STUDIO_PATH_STARTERS: readonly string[] = ['last-tram', 'hello-europa', 'a-small-giant', 'smallest-rescuer', 'paper-boat', 'robot-friend'];
/** Steps a comic's path can open on (workspaceTaskTarget's destinations and the premiere). */
export const STUDIO_PATH_TASKS: readonly string[] = ['conversation', 'share', 'bench', 'story', 'pages', 'cast', 'style', 'languages', 'read', 'premiere'];
/** The longest idea a path carries (characters, after trimming). */
export const STUDIO_PATH_IDEA_MAX = 4000;
/** This tab's held path while the person signs in. */
export const STUDIO_PATH_KEY = 'ds.studioPath';
const HOLD_MS = 30 * 60_000;

const PRESET_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
/** Unicode controls, except line breaks and tabs. */
const CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;

/** New comic's seeds from a path: an idea, a starter, a style preset (each checked; at least one). */
export interface NewComicSeed {
  idea?: string;
  starter?: string;
  preset?: string;
}

export interface StudioPath {
  newComic: NewComicSeed | null;
  /** A comic's step (the id as the address gives it: the studio checks it, the server owns it). */
  task: { id: string; task: string } | null;
}

const EMPTY: StudioPath = { newComic: null, task: null };

const cleanIdea = (raw: string | null): string | undefined => {
  if (!raw) return undefined;
  const text = raw.replace(/\r\n?/g, '\n').replace(CONTROLS, '').trim();
  return text && text.length <= STUDIO_PATH_IDEA_MAX ? text : undefined;
};

/** The path a page was opened at (null parts when it names none, or names them wrongly). */
export const parseStudioPath = (location: { pathname: string; search: string; hash: string }): StudioPath => {
  if (location.pathname !== '/') return EMPTY;
  let params: URLSearchParams;
  let fragment: URLSearchParams;
  try {
    params = new URLSearchParams(location.search);
    fragment = new URLSearchParams(location.hash.replace(/^#/, ''));
  } catch {
    return EMPTY;
  }
  const view = params.get('view');
  if (view === 'dashboard') {
    const seed: NewComicSeed = {};
    const idea = cleanIdea(fragment.get('idea'));
    if (idea) seed.idea = idea;
    const starter = params.get('starter');
    if (starter && STUDIO_PATH_STARTERS.includes(starter)) seed.starter = starter;
    const preset = params.get('preset');
    if (preset && PRESET_ID.test(preset)) seed.preset = preset;
    return { newComic: Object.keys(seed).length ? seed : null, task: null };
  }
  if (view === 'studio' || view === 'comicstudio') {
    const id = params.get('id')?.trim();
    const task = params.get('task');
    return { newComic: null, task: id && task && STUDIO_PATH_TASKS.includes(task) ? { id, task } : null };
  }
  return EMPTY;
};

/** The address without the path's one-time parts (the idea, the starter, the preset), for history.replaceState. */
export const withoutSeeds = (href: string): string | null => {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.pathname !== '/') return null;
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  const hadIdea = fragment.has('idea');
  if (!hadIdea && !url.searchParams.has('starter') && !url.searchParams.has('preset')) return null;
  fragment.delete('idea');
  url.searchParams.delete('starter');
  url.searchParams.delete('preset');
  url.hash = fragment.toString() ? `#${fragment.toString()}` : '';
  return `${url.pathname}${url.search}${url.hash}`;
};

const store = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

/** Signed out: keep the path in this tab until the person is signed in (a newer path replaces it). */
export const holdStudioPath = (path: StudioPath, now = Date.now()): void => {
  if (!path.newComic && !path.task) return;
  try {
    store()?.setItem(STUDIO_PATH_KEY, JSON.stringify({ at: now, newComic: path.newComic, task: path.task }));
  } catch {
    /* storage unavailable: the path still works on this page once signed in here */
  }
};

/**
 * A sign-out after the path was used: nothing of it may wait in this tab for whoever signs in next (a held path is only
 * ever the one opened signed out, before any sign-in on this page).
 */
export const forgetHeldStudioPath = (): void => {
  try {
    store()?.removeItem(STUDIO_PATH_KEY);
  } catch {
    /* storage unavailable: nothing was held */
  }
};

/** Signed in: the path held in this tab (fresh, re-checked), taken once. */
export const takeHeldStudioPath = (now = Date.now()): StudioPath => {
  const s = store();
  let raw: string | null = null;
  try {
    raw = s?.getItem(STUDIO_PATH_KEY) ?? null;
    s?.removeItem(STUDIO_PATH_KEY);
  } catch {
    return EMPTY;
  }
  if (!raw) return EMPTY;
  let held: { at?: unknown; newComic?: NewComicSeed | null; task?: { id?: unknown; task?: unknown } | null };
  try {
    held = JSON.parse(raw);
  } catch {
    return EMPTY;
  }
  const at = typeof held?.at === 'number' ? held.at : 0;
  if (!(now - at >= 0 && now - at < HOLD_MS)) return EMPTY;
  // The same checks as a fresh address.
  const seed = held.newComic ?? null;
  const fresh = parseStudioPath({
    pathname: '/',
    search: `?view=dashboard${seed?.starter ? `&starter=${encodeURIComponent(seed.starter)}` : ''}${seed?.preset ? `&preset=${encodeURIComponent(seed.preset)}` : ''}`,
    hash: seed?.idea ? `#idea=${encodeURIComponent(seed.idea)}` : ''
  });
  const t = held.task;
  const task = t && typeof t.id === 'string' && typeof t.task === 'string' ? parseStudioPath({ pathname: '/', search: `?view=studio&id=${encodeURIComponent(t.id)}&task=${encodeURIComponent(t.task)}`, hash: '' }).task : null;
  return { newComic: fresh.newComic, task };
};
