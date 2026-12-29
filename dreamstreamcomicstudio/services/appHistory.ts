// App's own history entries (docs/features/comic-studio.md § Back and the address bar).
//
// App.tsx's URL sync is the one writer for app views. Each time the view changes it plans ONE step from what it
// last wrote for to what is on screen now (planNavStep, pure, tested here):
//   - opening a comic adds one entry for it (`/?view=studio&id=<id>`; an older comic's classic editor or Page Studio,
//     `/?view=editor|pagestudio&id=<id>`), so the entry it came from — My comics — keeps its own address and system
//     Back (Android Back, an iOS edge swipe, the browser's button) returns there;
//   - that entry is the comic's place: a view that rewrites it (Privacy or Terms opened by a link) and the comic again
//     share it;
//   - a navigation App asked to push (handleNavigate: My comics, the Library, Images, a profile, …; Settings opened
//     from a view) adds one entry;
//   - leaving any entry App pushed for the view under it (the comic's Back or the panel's My comics, Settings' Back,
//     Images' or the chat's way back to My comics) goes back over it instead of writing, so a later Back never lands
//     on a duplicate and Forward reopens what was left; Settings' Back to a view with an address of its own (the
//     catalog, a reader) goes back over Settings' entry BEFORE that view shows (returnOver), so what the view pushes
//     as it mounts (a reader's back layer) goes on its own entry;
//   - everything else rewrites the current entry, as before.
// Before it writes, the entries of the sheets of the view it leaves (closed in the same tap, or still on screen while a
// lazy view loads: the back stack's layerRunAbove / releaseLayerRun) are popped in the same traversal. The address bar
// that already shows the target, and every change that came from a popstate, write nothing new. App's own views all
// live at '/': a view reached from a page with a path of its own (the catalog's /models, a /share/<token> link) is
// written at '/'.
//
// Each entry App pushes carries `{ dsNav: { below, belowId?, comic?, profile? } }`: the view of the entry under it
// (with its project id when it is a workspace, its username when it is a profile), whether it was pushed for a comic
// (the comic's place), and the profile it shows (so Forward can show it again). A rewrite keeps the first three (the
// entry's position does not change). Back stack layers copy the state, so a sheet's entry above a comic still says
// what is under the comic; nothing else may copy it onto an entry of its own (the Library's sample entries start
// empty).

// App.tsx loads this module right after the first paint (its first load stays as it was) and only imports types
// from it; a step asked for before it has loaded runs once it has, with the state of that moment.

import { LEAVE_SETTLE_MS, layerRunAbove, layersOnEntry, releaseLayerRun } from '../components/comicstudio/mobile/layerHandoff';
import { isPublicComicPath } from '../components/comicstudio/reader/publicComicRoute';
import { COMIC_STUDIO_URL_VIEW, resolveStudioDeepLink, studioViewToUrlParam, type StudioDeepLinkTarget, type StudioDeepLinkView } from './studioDeepLink';

/** The history-state key of App's own entry data. */
export const NAV_STATE_KEY = 'dsNav';

export interface NavMeta {
  /** The view of the entry right under this one (set when App pushed this entry). */
  below?: string;
  /**
   * That entry's own id: the project when it is a workspace (the comic Images or Settings was opened from), the
   * username when it is a profile.
   */
  belowId?: string;
  /** App pushed this entry for a comic: it is the comic's place, under every view that rewrote it since. */
  comic?: boolean;
  /** The profile (username) this entry shows: Back or Forward onto it shows that profile again. */
  profile?: string;
}

/** The nav data an entry's state carries ({} for an entry App never wrote). */
export const navMetaOf = (state: unknown): NavMeta => {
  if (!state || typeof state !== 'object') return {};
  const meta = (state as Record<string, unknown>)[NAV_STATE_KEY];
  if (!meta || typeof meta !== 'object') return {};
  const { below, belowId, comic, profile } = meta as Record<string, unknown>;
  const shown = typeof profile === 'string' && profile ? { profile } : {};
  if (typeof below !== 'string' || !below) return shown;
  return { below, ...(typeof belowId === 'string' && belowId ? { belowId } : {}), ...(comic === true ? { comic: true } : {}), ...shown };
};

/** The state App writes: its own data only (a closed sheet's layer ids never ride along to another view). */
export const navState = (meta: NavMeta): Record<string, unknown> => ({
  [NAV_STATE_KEY]: {
    ...(meta.below ? { below: meta.below, ...(meta.belowId ? { belowId: meta.belowId } : {}), ...(meta.comic ? { comic: true } : {}) } : {}),
    ...(meta.profile ? { profile: meta.profile } : {})
  }
});

export interface ViewAddress {
  /** App's view ('home' has no ?view). */
  view: string;
  /** A project workspace: its URL view ('studio', 'editor', 'pagestudio') and the project id. */
  workspace?: { urlView: string; id: string } | null;
  /** The sign-in page opened on "Sign up". */
  signup?: boolean;
  /** The sign-in page opened on "Reset your password". */
  reset?: boolean;
  /** Keep the page's path: App's first write, while the page may still be settling on a path of its own. */
  keepPath?: boolean;
}

/**
 * Params a view keeps for itself: they never follow the person out of it (Settings' tab and the admin console's
 * section; the Library's open sample, which would otherwise open again the next time the Library shows).
 */
const VIEW_PARAMS: Readonly<Record<string, readonly string[]>> = { settings: ['tab', 'section'], gallery: ['sample'] };

/** The sign-in page's own steps (?mode=): they never follow the person out of it. */
const AUTH_STEPS: ReadonlySet<string> = new Set(['signup', 'reset']);

/**
 * The address App keeps for a view: at '/' (App's views all live there; the catalog's /models and a /share/<token>
 * link are left by it), other params, such as a reader's ?p=, kept, and a view's own (VIEW_PARAMS) only in that view.
 */
export const viewUrl = (href: string, target: ViewAddress): URL => {
  const url = new URL(href);
  if (!target.keepPath) url.pathname = '/';
  for (const [view, keys] of Object.entries(VIEW_PARAMS)) if (target.view !== view) for (const key of keys) url.searchParams.delete(key);
  if (target.workspace) {
    url.searchParams.set('view', target.workspace.urlView);
    url.searchParams.set('id', target.workspace.id);
    url.searchParams.delete('board');
  } else {
    url.searchParams.delete('id');
    if (target.view === 'home') url.searchParams.delete('view');
    else url.searchParams.set('view', target.view);
  }
  const step = target.view !== 'auth' ? null : target.signup ? 'signup' : target.reset ? 'reset' : null;
  if (step) url.searchParams.set('mode', step);
  else if (AUTH_STEPS.has(url.searchParams.get('mode') ?? '')) url.searchParams.delete('mode');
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
  /** The current entry's `belowId` (the project of the workspace under it). */
  belowId: string | null;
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
const PROFILE = 'profile';
/** Project workspaces whose identity lives in the URL as ?view=<workspace>&id=<projectId>: a comic, old or new. */
const WORKSPACE_VIEWS: ReadonlySet<string> = new Set(['editor', 'pagestudio', STUDIO]);

/** Where App is: a view, with its project when it is a workspace and its username when it is a profile. */
export const navPoint = (view: string, projectId: string | null, profile: string | null): NavPoint => ({
  view,
  id: WORKSPACE_VIEWS.has(view) ? projectId : view === PROFILE ? profile : null
});

/**
 * Views a popstate never moves App away from: they own their address and its entries (the readers and their
 * immersive entry, the sign-in link step, a public comic, the font lab). Their Back works as it did.
 */
export const OWN_ADDRESS_VIEWS: ReadonlySet<string> = new Set(['reader', 'auth-callback', 'publiccomic', 'fontlab']);

/** A chat share link's path (the page loaded on it: App never writes one). */
const SHARE_PATH = /^\/share\/[^/]+$/;
/** The views with a path of their own: the model catalog and a chat share. */
const pathView = (pathname: string): string | null => (pathname === '/models' ? 'models' : SHARE_PATH.test(pathname) ? 'shared' : null);

export type EntryRoute =
  /** The entry is a comic workspace (?view=studio&id=…) that is not the one open: open it (the deep-link path). */
  | { kind: 'workspace'; target: StudioDeepLinkTarget }
  /** The entry is a reader's (?view=read&id=…): open that comic in the reader (App's navigateToReader). */
  | { kind: 'reader'; id: string }
  /** The entry is a profile App pushed (its username rides in the entry's state): show that profile. */
  | { kind: 'profile'; username: string }
  /** The entry is another view: show it (leaving the studio when it is open). */
  | { kind: 'view'; view: string; tab: string | null };

/**
 * Where a popstate lands App (the browser has already moved; App only follows): null when the entry is the place on
 * screen, a sheet's entry above it (same address), or an entry App does not route (another path, the font lab).
 * The catalog's /models and a /share/<token> link show their view again; a reader's entry reopens its comic; a
 * profile's entry shows its profile (the username is in the entry's `state`). In a comic an entry App does not keep a
 * view for reads as My comics: a comic never stays under another address.
 */
export const entryRoute = (
  loc: Pick<Location, 'pathname' | 'search'>,
  current: NavPoint,
  restorable: ReadonlySet<string>,
  state: unknown = null
): EntryRoute | null => {
  if (OWN_ADDRESS_VIEWS.has(current.view)) return null;
  if (loc.pathname !== '/') {
    const own = pathView(loc.pathname);
    return own && own !== current.view ? { kind: 'view', view: own, tab: null } : null;
  }
  const params = new URLSearchParams(loc.search);
  const raw = params.get('view');
  if (raw === 'fontlab') return null;
  const readId = raw === 'read' ? params.get('id') : null;
  if (readId) return { kind: 'reader', id: readId };
  const workspace = resolveStudioDeepLink(params);
  if (workspace) return workspace.view === current.view && workspace.id === current.id ? null : { kind: 'workspace', target: workspace };
  const username = raw === PROFILE ? navMetaOf(state).profile : undefined;
  if (username) return current.view === PROFILE && current.id === username ? null : { kind: 'profile', username };
  const view = raw === null ? 'home' : restorable.has(raw) ? raw : WORKSPACE_VIEWS.has(current.view) ? 'dashboard' : null;
  if (!view || view === current.view) return null;
  return { kind: 'view', view, tab: view === 'settings' ? params.get('tab') : null };
};

/** The one history step for a view change (see the header). */
export const planNavStep = (i: NavStepInput): NavStep => {
  if (i.fromHistory) return { back: 0, write: i.atTarget ? 'none' : 'replace' };
  const closed = Math.max(0, i.closedLayers);
  const changed = !i.prev || i.prev.view !== i.next.view || i.prev.id !== i.next.id;
  if (!changed) return { back: 0, write: i.atTarget ? 'none' : 'replace' };
  // A comic, whichever workspace shows it (the studio, an older comic's classic editor or Page Studio).
  const wasComic = !!i.prev && WORKSPACE_VIEWS.has(i.prev.view);
  const isComic = WORKSPACE_VIEWS.has(i.next.view);
  // A deep link or a reload of a comic: its address is already there.
  if (i.atTarget) return { back: closed, write: closed ? 'replace' : 'none' };
  // Back to the view under an entry App pushed (the comic's Back or the panel's My comics and New comic, Settings'
  // Back to the comic or My comics, Images' or the chat's way back to My comics): over that entry, so a later Back
  // never lands on a duplicate and Forward reopens what was left. A comic (or a profile) under it must be the same.
  if (i.prev && i.below === i.next.view && i.belowId === i.next.id) return { back: closed + 1, write: 'replace' };
  // Opening a comic adds its place; coming back to it from a view that rewrote its place (Privacy, Terms) reuses it.
  if (isComic && !wasComic) return { back: closed, write: i.comicPlace ? 'replace' : 'push' };
  if (i.pushRequested && !isComic) return { back: closed, write: 'push' };
  return { back: closed, write: 'replace' };
};

// ── App's URL sync and popstate (App.tsx keeps the state; this module decides and writes) ──────────────────────────

/** The workspaces' URL spellings ('comicstudio' is the accepted alias of ?view=studio: studioViewFromUrlParam). */
const WORKSPACE_URL_VIEWS: ReadonlySet<string> = new Set(['editor', 'pagestudio', COMIC_STUDIO_URL_VIEW, STUDIO]);
/** Views that manage their own URL (the readers' ?view=read and ?p=, a chat share, the sign-in link step, /models). */
const SELF_URL_VIEWS: ReadonlySet<string> = new Set(['reader', 'shared', 'auth-callback', 'models', 'publiccomic']);

/** App's history bookkeeping (one object per App, held in a ref). */
export interface AppNav {
  /** What the address was last written for. */
  prev: NavPoint | null;
  /** App's own traversal under way: `land` runs on its popstate (or after the settle time). */
  traversal: { land: () => void; timer: ReturnType<typeof setTimeout> } | null;
  /** The view a popstate just asked for (the browser has already moved: nothing new is written for it). */
  fromHistory: NavPoint | null;
  /** The view handleNavigate asked a new entry for. */
  pushFor: string | null;
}

export interface SyncInput {
  view: string;
  projectId: string | null;
  /** The profile on screen (App's viewedProfile): a profile's place is its username. */
  profile: string | null;
  /** A workspace link waiting to open (App's pendingStudioTarget). */
  pending: { id: string; view: string } | null;
  /** A comic is being opened (its full state is loading; App shows its loader): the address waits for it. */
  opening: boolean;
  signup: boolean;
  reset?: boolean;
  /** A cold shared reader link is still waiting for the reader deep-link effect (it waits for auth). */
  readerLinkWaiting: boolean;
  /** The back stack's mark taken as the view changed (layerHandoff.ts layerMark). */
  layerMark: number;
  /** Run the sync again with App's latest state (after a traversal lands). */
  again: (force?: boolean) => void;
}

const samePoint = (a: NavPoint | null, b: NavPoint): boolean => !!a && a.view === b.view && a.id === b.id;

/**
 * Start waiting for a traversal (App's own, or one of the back stack's still landing): `onLand` runs once, on its
 * popstate (followPopState) or after the settle time when it never reports back.
 */
const awaitTraversal = (nav: AppNav, onLand: () => void): (() => void) => {
  const traversal = { land: () => undefined as void, timer: setTimeout(() => traversal.land(), LEAVE_SETTLE_MS) };
  traversal.land = () => {
    if (nav.traversal !== traversal) return;
    nav.traversal = null;
    clearTimeout(traversal.timer);
    onLand();
  };
  nav.traversal = traversal;
  return () => traversal.land();
};

/** App's URL sync: plan the one step for this view (planNavStep), pop the left view's sheets with it, write. */
export function syncAppHistory(nav: AppNav, i: SyncInput, force = false): void {
  if (nav.traversal) return; // its landing writes the address (and syncs again)
  const point = navPoint(i.view, i.projectId, i.profile);
  // Views that manage their own URL write nothing (Settings' Back to one goes back over Settings' entry first:
  // returnOver).
  if (SELF_URL_VIEWS.has(i.view)) {
    if (samePoint(nav.fromHistory, point)) nav.fromHistory = null;
    nav.prev = point;
    return;
  }
  if (typeof window === 'undefined' || isPublicComicPath(window.location.pathname) || i.readerLinkWaiting || i.opening) return;
  try {
    const url = new URL(window.location.href);
    const urlView = url.searchParams.get('view');
    // Until the link's workspace is on screen (a project id left over from a comic closed earlier is not it: Back
    // from Images onto a comic's entry waits here until that comic opens).
    if (
      i.pending &&
      url.searchParams.get('id') === i.pending.id &&
      urlView !== null &&
      WORKSPACE_URL_VIEWS.has(urlView) &&
      !(i.view === i.pending.view && i.projectId === i.pending.id)
    ) {
      return;
    }
    const address: ViewAddress = {
      view: i.view,
      workspace: WORKSPACE_VIEWS.has(i.view) && i.projectId ? { urlView: studioViewToUrlParam(i.view as StudioDeepLinkView), id: i.projectId } : null,
      signup: i.signup,
      reset: i.reset,
      // The first write leaves the page's own path alone (/models, a /share/ link: their view may not be set yet).
      keepPath: !nav.prev && !(WORKSPACE_VIEWS.has(i.view) && i.projectId)
    };
    const closedLayers = layerRunAbove({ before: i.layerMark, force });
    if (closedLayers === null) {
      // A sheet's own Back traversal is still landing: plan once it has.
      awaitTraversal(nav, () => i.again(true));
      return;
    }
    const fromHistory = samePoint(nav.fromHistory, point);
    const pushRequested = nav.pushFor === point.view;
    nav.fromHistory = null;
    nav.pushFor = null;
    const below = nav.prev?.view;
    const belowId = nav.prev?.id ?? undefined;
    const here = navMetaOf(window.history.state);
    // The profile an entry shows rides in its state (every profile has the same address), so Back or Forward onto it
    // shows that profile again.
    const profile = point.view === PROFILE ? point.id ?? undefined : undefined;
    const step = planNavStep({
      prev: nav.prev,
      next: point,
      atTarget: addressOf(viewUrl(url.href, address)) === addressOf(url) && here.profile === profile,
      fromHistory,
      pushRequested,
      closedLayers,
      below: here.below ?? null,
      belowId: here.belowId ?? null,
      comicPlace: !!here.comic
    });
    nav.prev = point;
    // On the entry the traversal landed on (its own params, such as a reader's ?p=, are kept).
    const write = () => {
      const target = viewUrl(window.location.href, address);
      if (step.write === 'push') {
        window.history.pushState(navState({ below, belowId, comic: WORKSPACE_VIEWS.has(point.view), profile }), '', target);
        return;
      }
      if (step.write !== 'replace') return;
      const kept = navMetaOf(window.history.state);
      if (addressOf(target) !== addressOf(window.location) || kept.profile !== profile) window.history.replaceState(navState({ ...kept, profile }), '', target);
    };
    if (step.back <= 0) {
      write();
      return;
    }
    // The sheets' entries go with App's traversal (the back stack forgets them, so it never pops them again).
    releaseLayerRun(Math.min(closedLayers, step.back));
    const land = awaitTraversal(nav, () => {
      try {
        write();
      } catch {
        /* history unavailable */
      }
      // The view may have moved on while the traversal was landing.
      i.again();
    });
    try {
      window.history.go(-step.back);
    } catch {
      land();
    }
  } catch {
    /* history unavailable; navigation still works via state */
  }
}

/**
 * Settings' Back to a view with an address of its own (the catalog's /models, a reader's ?view=read&id=, a chat
 * share) that Settings' entry was pushed over: App goes back over Settings' entry (with the entries of sheets closed on
 * it) FIRST and calls `show` once that lands, so whatever the view pushes as it mounts (a reader's back layer) goes on
 * the view's own entry, never on Settings' (where the landing would close it again). False when the entry on screen is
 * not one App pushed over that view, or a sheet is still open on it: the caller shows the view as usual (the URL sync
 * writes nothing for it).
 */
export function returnOver(nav: AppNav, view: string, show: () => void, force = false): boolean {
  if (typeof window === 'undefined' || !SELF_URL_VIEWS.has(view) || nav.traversal || !nav.prev || SELF_URL_VIEWS.has(nav.prev.view)) return false;
  try {
    const here = navMetaOf(window.history.state);
    if (here.below !== view || here.belowId) return false;
    const closed = layerRunAbove({ force });
    if (closed === null) {
      // A sheet's own Back traversal is still landing: go once it has.
      awaitTraversal(nav, () => {
        if (!returnOver(nav, view, show, true)) show();
      });
      return true;
    }
    if (layersOnEntry() > closed) return false;
    releaseLayerRun(closed);
    const land = awaitTraversal(nav, () => {
      nav.fromHistory = { view, id: null };
      show();
    });
    try {
      window.history.go(-(closed + 1));
    } catch {
      land();
    }
    return true;
  } catch {
    return false;
  }
}

export interface PopInput {
  view: string;
  projectId: string | null;
  /** The profile on screen (App's viewedProfile). */
  profile: string | null;
  /** Views App restores from ?view= (App's RESTORABLE_VIEWS). */
  restorable: ReadonlySet<string>;
  /** Open a workspace link through App's deep-link path (sign-in, a missing comic, a classic project). */
  openWorkspace: (target: StudioDeepLinkTarget) => void;
  /** Open a comic in the reader (App's navigateToReader: it keeps the reader's own entry and address). */
  openReader: (id: string) => void;
  /** Show a profile again (leaving the studio when it is open). */
  openProfile: (username: string) => void;
  /** Show a view (leaving the studio when it is open); Settings with its tab. */
  showView: (view: string, tab: string | null) => void;
}

/** `view` is being shown on the way back to it: a popstate landed on its entry, or it is under the entry being left. */
export const isWayBack = (nav: AppNav, view: string): boolean =>
  nav.fromHistory?.view === view || navMetaOf(window.history.state).below === view;

/**
 * System Back and Forward: App follows the entry the browser landed on (entryRoute). App's own traversals land here
 * too: their write runs instead, a tick later (after the back stack has read the entry it landed on).
 */
export function followPopState(nav: AppNav, i: PopInput): void {
  const traversal = nav.traversal;
  if (traversal) {
    window.setTimeout(() => traversal.land(), 0);
    return;
  }
  const route = entryRoute(window.location, navPoint(i.view, i.projectId, i.profile), i.restorable, window.history.state);
  if (!route) return;
  if (route.kind === 'workspace') {
    nav.fromHistory = { view: route.target.view, id: route.target.id };
    i.openWorkspace(route.target);
    return;
  }
  if (route.kind === 'reader') {
    nav.fromHistory = { view: 'reader', id: null };
    i.openReader(route.id);
    return;
  }
  if (route.kind === 'profile') {
    nav.fromHistory = { view: PROFILE, id: route.username };
    i.openProfile(route.username);
    return;
  }
  nav.fromHistory = { view: route.view, id: null };
  i.showView(route.view, route.tab);
}
