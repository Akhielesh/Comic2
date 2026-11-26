// App's own history entries (docs/features/comic-studio.md § Back and the address bar).
//
// App.tsx's URL sync is the one writer for app views. Each time the view changes it plans ONE step from what it
// last wrote for to what is on screen now (planNavStep, pure, tested here):
//   - opening a comic adds one entry for it (`/?view=studio&id=<id>`), so the entry it came from — My comics —
//     keeps its own address and system Back (Android Back, an iOS edge swipe, the browser's button) returns there;
//   - that entry is the comic's place: a view that rewrites it (Settings from the comic) and the comic again share
//     it, and leaving it for the place under it (the comic's Back, the panel's My comics, Settings' Back to My comics)
//     goes back over it instead of rewriting it, so a later Back never lands on a dead duplicate and Forward reopens
//     the comic;
//   - a navigation App asked to push (handleNavigate: My comics, the Library, Images, …) adds one entry;
//   - everything else rewrites the current entry, as before.
// Before it writes, the entries of the sheets of the view it leaves (closed in the same tap, or still on screen while a
// lazy view loads: the back stack's layerRunAbove / releaseLayerRun) are popped in the same traversal. The address bar
// that already shows the target, and every change that came from a popstate, write nothing new.
//
// Each entry App pushes carries `{ dsNav: { below, comic? } }`: the view of the entry under it, and whether it was
// pushed for a comic (the comic's place). A rewrite keeps them (the entry's position does not change). Back stack
// layers copy the state, so a sheet's entry above a comic still says what is under the comic.

import { resolveStudioDeepLink, type StudioDeepLinkTarget } from './studioDeepLink';

/** The history-state key of App's own entry data. */
export const NAV_STATE_KEY = 'dsNav';

export interface NavMeta {
  /** The view of the entry right under this one (set when App pushed this entry). */
  below?: string;
  /** App pushed this entry for a comic: it is the comic's place, under every view that rewrote it since. */
  comic?: boolean;
}

/** The nav data an entry's state carries ({} for an entry App never wrote). */
export const navMetaOf = (state: unknown): NavMeta => {
  if (!state || typeof state !== 'object') return {};
  const meta = (state as Record<string, unknown>)[NAV_STATE_KEY];
  if (!meta || typeof meta !== 'object') return {};
  const { below, comic } = meta as Record<string, unknown>;
  if (typeof below !== 'string' || !below) return {};
  return comic === true ? { below, comic: true } : { below };
};

/** The state App writes: its own data only (a closed sheet's layer ids never ride along to another view). */
export const navState = (meta: NavMeta): Record<string, unknown> => ({
  [NAV_STATE_KEY]: meta.below ? { below: meta.below, ...(meta.comic ? { comic: true } : {}) } : {}
});

export interface ViewAddress {
  /** App's view ('home' has no ?view). */
  view: string;
  /** A project workspace: its URL view ('studio', 'editor', 'pagestudio') and the project id. */
  workspace?: { urlView: string; id: string } | null;
  /** The sign-in page opened on "Sign up". */
  signup?: boolean;
}

/** Settings' own params (its tab, the admin console's section): they never follow the person out of Settings. */
const SETTINGS_PARAMS = ['tab', 'section'] as const;

/** The address App keeps for a view (other params, such as a reader's ?p=, are kept; Settings' only in Settings). */
export const viewUrl = (href: string, target: ViewAddress): URL => {
  const url = new URL(href);
  if (target.view !== 'settings') for (const key of SETTINGS_PARAMS) url.searchParams.delete(key);
  if (target.workspace) {
    url.pathname = '/';
    url.searchParams.set('view', target.workspace.urlView);
    url.searchParams.set('id', target.workspace.id);
    url.searchParams.delete('board');
  } else {
    url.searchParams.delete('id');
    if (target.view === 'home') url.searchParams.delete('view');
    else url.searchParams.set('view', target.view);
  }
  if (target.view === 'auth' && target.signup) url.searchParams.set('mode', 'signup');
  else if (url.searchParams.get('mode') === 'signup') url.searchParams.delete('mode');
  return url;
};

/** Path, query and fragment: what the address bar shows. */
export const addressOf = (url: Pick<URL, 'pathname' | 'search' | 'hash'>): string => `${url.pathname}${url.search}${url.hash}`;

export interface NavPoint {
  view: string;
  id: string | null;
}

export interface NavStepInput {
  /** What App last wrote the address for (null on the first run). */
  prev: NavPoint | null;
  /** What is on screen now. */
  next: NavPoint;
  /** The address bar already shows next's address. */
  atTarget: boolean;
  /** The change came from a popstate (the browser has already moved). */
  fromHistory: boolean;
  /** App asked for a new entry for this view (handleNavigate). */
  pushRequested: boolean;
  /** Entries of the left view's sheets on top of the current entry (the back stack's layerRunAbove). */
  closedLayers: number;
  /** The current entry's `below`. */
  below: string | null;
  /** The current entry is a comic's place (its `comic`). */
  comicPlace: boolean;
}

export interface NavStep {
  /** Entries to pop first, in one traversal. */
  back: number;
  /** Then: add an entry, rewrite the one landed on (only when its address differs), or nothing. */
  write: 'push' | 'replace' | 'none';
}

const STUDIO = 'comicstudio';

/**
 * Views a popstate never moves App away from: they own their address (the readers, a chat share, the sign-in link
 * step, the model catalog, the font lab) or keep the entry they opened on (the classic editor, Page Studio, a
 * profile). Their Back works as it did.
 */
export const OWN_ADDRESS_VIEWS: ReadonlySet<string> = new Set([
  'reader',
  'shared',
  'auth-callback',
  'models',
  'publiccomic',
  'fontlab',
  'editor',
  'pagestudio',
  'profile'
]);

export type EntryRoute =
  /** The entry is a comic workspace (?view=studio&id=…) that is not the one open: open it (the deep-link path). */
  | { kind: 'workspace'; target: StudioDeepLinkTarget }
  /** The entry is another view: show it (leaving the studio when it is open). */
  | { kind: 'view'; view: string; tab: string | null };

/**
 * Where a popstate lands App (the browser has already moved; App only follows): null when the entry is the place on
 * screen, a sheet's entry above it (same address), or an entry App does not route (another path, a reader link).
 * In the studio an entry App does not keep a view for reads as My comics.
 */
export const entryRoute = (loc: Pick<Location, 'pathname' | 'search'>, current: NavPoint, restorable: ReadonlySet<string>): EntryRoute | null => {
  if (loc.pathname !== '/' || OWN_ADDRESS_VIEWS.has(current.view)) return null;
  const params = new URLSearchParams(loc.search);
  const raw = params.get('view');
  if (raw === 'read' || raw === 'fontlab') return null;
  const workspace = resolveStudioDeepLink(params);
  if (workspace) return workspace.view === current.view && workspace.id === current.id ? null : { kind: 'workspace', target: workspace };
  const view = raw === null ? 'home' : restorable.has(raw) ? raw : current.view === STUDIO ? 'dashboard' : null;
  if (!view || view === current.view) return null;
  return { kind: 'view', view, tab: view === 'settings' ? params.get('tab') : null };
};

/** The one history step for a view change (see the header). */
export const planNavStep = (i: NavStepInput): NavStep => {
  if (i.fromHistory) return { back: 0, write: i.atTarget ? 'none' : 'replace' };
  const closed = Math.max(0, i.closedLayers);
  const changed = !i.prev || i.prev.view !== i.next.view || i.prev.id !== i.next.id;
  if (!changed) return { back: 0, write: i.atTarget ? 'none' : 'replace' };
  const wasStudio = i.prev?.view === STUDIO;
  const isStudio = i.next.view === STUDIO;
  // A deep link or a reload of a comic: its address is already there.
  if (i.atTarget) return { back: closed, write: closed ? 'replace' : 'none' };
  // Back to the place the comic was opened from (its Back, the panel's My comics, New comic, Settings' Back to My
  // comics): over the comic's entry.
  if (!isStudio && i.comicPlace && i.below === i.next.view) return { back: closed + 1, write: 'replace' };
  // Opening a comic adds its place; coming back to it from a view that rewrote its place (Settings) reuses it.
  if (isStudio && !wasStudio) return { back: closed, write: i.comicPlace ? 'replace' : 'push' };
  if (i.pushRequested && !isStudio) return { back: closed, write: 'push' };
  return { back: closed, write: 'replace' };
};
