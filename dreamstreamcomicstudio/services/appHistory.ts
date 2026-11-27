// App's own history entries (docs/features/comic-studio.md § Back and the address bar).
//
// App.tsx's URL sync is the one writer for app views. Each time the view changes it plans ONE step from what it
// last wrote for to what is on screen now (planNavStep, pure, tested here):
//   - opening a comic adds one entry for it (`/?view=studio&id=<id>`), so the entry it came from — My comics —
//     keeps its own address and system Back (Android Back, an iOS edge swipe, the browser's button) returns there;
//   - that entry is the comic's place: a view that rewrites it (a profile opened from the comic) and the comic again
//     share it;
//   - a navigation App asked to push (handleNavigate: My comics, the Library, Images, …; Settings opened from a view)
//     adds one entry;
//   - leaving any entry App pushed for the view under it (the comic's Back or the panel's My comics, Settings' Back,
//     Images' or the chat's way back to My comics) goes back over it instead of writing, so a later Back never lands
//     on a duplicate and Forward reopens what was left; this holds for a view with an address of its own too (Settings'
//     Back to the catalog or a reader lands on that view's own entry);
//   - everything else rewrites the current entry, as before.
// Before it writes, the entries of the sheets of the view it leaves (closed in the same tap, or still on screen while a
// lazy view loads: the back stack's layerRunAbove / releaseLayerRun) are popped in the same traversal. The address bar
// that already shows the target, and every change that came from a popstate, write nothing new. App's own views all
// live at '/': a view reached from a page with a path of its own (the catalog's /models, a /share/<token> link) is
// written at '/'.
//
// Each entry App pushes carries `{ dsNav: { below, belowId?, comic? } }`: the view of the entry under it (with its
// project id when it is a workspace), and whether it was pushed for a comic (the comic's place). A rewrite keeps them
// (the entry's position does not change). Back stack layers copy the state, so a sheet's entry above a comic still says
// what is under the comic.

// App.tsx loads this module right after the first paint (its first load stays as it was) and only imports types
// from it; a step asked for before it has loaded runs once it has, with the state of that moment.

import { LEAVE_SETTLE_MS, layerRunAbove, releaseLayerRun } from '../components/comicstudio/mobile/layerHandoff';
import { isPublicComicPath } from '../components/comicstudio/reader/publicComicRoute';
import { COMIC_STUDIO_URL_VIEW, resolveStudioDeepLink, studioViewToUrlParam, type StudioDeepLinkTarget, type StudioDeepLinkView } from './studioDeepLink';

/** The history-state key of App's own entry data. */
export const NAV_STATE_KEY = 'dsNav';

export interface NavMeta {
  /** The view of the entry right under this one (set when App pushed this entry). */
  below?: string;
  /** The project of that entry when it is a workspace (the comic Images or Settings was opened from). */
  belowId?: string;
  /** App pushed this entry for a comic: it is the comic's place, under every view that rewrote it since. */
  comic?: boolean;
}

/** The nav data an entry's state carries ({} for an entry App never wrote). */
export const navMetaOf = (state: unknown): NavMeta => {
  if (!state || typeof state !== 'object') return {};
  const meta = (state as Record<string, unknown>)[NAV_STATE_KEY];
  if (!meta || typeof meta !== 'object') return {};
  const { below, belowId, comic } = meta as Record<string, unknown>;
  if (typeof below !== 'string' || !below) return {};
  return { below, ...(typeof belowId === 'string' && belowId ? { belowId } : {}), ...(comic === true ? { comic: true } : {}) };
};

/** The state App writes: its own data only (a closed sheet's layer ids never ride along to another view). */
export const navState = (meta: NavMeta): Record<string, unknown> => ({
  [NAV_STATE_KEY]: meta.below
    ? { below: meta.below, ...(meta.belowId ? { belowId: meta.belowId } : {}), ...(meta.comic ? { comic: true } : {}) }
    : {}
});

export interface ViewAddress {
  /** App's view ('home' has no ?view). */
  view: string;
  /** A project workspace: its URL view ('studio', 'editor', 'pagestudio') and the project id. */
  workspace?: { urlView: string; id: string } | null;
  /** The sign-in page opened on "Sign up". */
  signup?: boolean;
  /** Keep the page's path: App's first write, while the page may still be settling on a path of its own. */
  keepPath?: boolean;
}

/** Settings' own params (its tab, the admin console's section): they never follow the person out of Settings. */
const SETTINGS_PARAMS = ['tab', 'section'] as const;

/**
 * The address App keeps for a view: at '/' (App's views all live there; the catalog's /models and a /share/<token>
 * link are left by it), other params, such as a reader's ?p=, kept, and Settings' only in Settings.
 */
export const viewUrl = (href: string, target: ViewAddress): URL => {
  const url = new URL(href);
  if (!target.keepPath) url.pathname = '/';
  if (target.view !== 'settings') for (const key of SETTINGS_PARAMS) url.searchParams.delete(key);
  if (target.workspace) {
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

/**
 * Views a popstate never moves App away from: they own their address and its entries (the readers and their
 * immersive entry, the sign-in link step, a public comic, the font lab) or keep the entry they opened on (the classic
 * editor, Page Studio, a profile). Their Back works as it did.
 */
export const OWN_ADDRESS_VIEWS: ReadonlySet<string> = new Set([
  'reader',
  'auth-callback',
  'publiccomic',
  'fontlab',
  'editor',
  'pagestudio',
  'profile'
]);

/** A chat share link's path (the page loaded on it: App never writes one). */
const SHARE_PATH = /^\/share\/[^/]+$/;
/** The views with a path of their own: the model catalog and a chat share. */
const pathView = (pathname: string): string | null => (pathname === '/models' ? 'models' : SHARE_PATH.test(pathname) ? 'shared' : null);

export type EntryRoute =
  /** The entry is a comic workspace (?view=studio&id=…) that is not the one open: open it (the deep-link path). */
  | { kind: 'workspace'; target: StudioDeepLinkTarget }
  /** The entry is a reader's (?view=read&id=…): open that comic in the reader (App's navigateToReader). */
  | { kind: 'reader'; id: string }
  /** The entry is another view: show it (leaving the studio when it is open). */
  | { kind: 'view'; view: string; tab: string | null };

/**
 * Where a popstate lands App (the browser has already moved; App only follows): null when the entry is the place on
 * screen, a sheet's entry above it (same address), or an entry App does not route (another path, the font lab).
 * The catalog's /models and a /share/<token> link show their view again; a reader's entry reopens its comic. In the
 * studio an entry App does not keep a view for reads as My comics: the studio never stays under another address.
 */
export const entryRoute = (loc: Pick<Location, 'pathname' | 'search'>, current: NavPoint, restorable: ReadonlySet<string>): EntryRoute | null => {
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
  // Back to the view under an entry App pushed (the comic's Back or the panel's My comics and New comic, Settings'
  // Back to the comic or My comics, Images' or the chat's way back to My comics): over that entry, so a later Back
  // never lands on a duplicate and Forward reopens what was left. A comic under it must be the same comic.
  if (i.prev && i.below === i.next.view && i.belowId === i.next.id) return { back: closed + 1, write: 'replace' };
  // Opening a comic adds its place; coming back to it from a view that rewrote its place (a profile) reuses it.
  if (isStudio && !wasStudio) return { back: closed, write: i.comicPlace ? 'replace' : 'push' };
  if (i.pushRequested && !isStudio) return { back: closed, write: 'push' };
  return { back: closed, write: 'replace' };
};

// ── App's URL sync and popstate (App.tsx keeps the state; this module decides and writes) ──────────────────────────

/** Project workspaces whose identity lives in the URL as ?view=<workspace>&id=<projectId>. */
const WORKSPACE_VIEWS: ReadonlySet<string> = new Set(['editor', 'pagestudio', STUDIO]);
/** Their URL spellings ('comicstudio' is the accepted alias of ?view=studio: studioViewFromUrlParam). */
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
  /** A workspace link waiting to open (App's pendingStudioTarget). */
  pending: { id: string; view: string } | null;
  signup: boolean;
  /** A cold shared reader link is still waiting for the reader deep-link effect (it waits for auth). */
  readerLinkWaiting: boolean;
  /** The back stack's mark taken as the view changed (layerHandoff.ts layerMark). */
  layerMark: number;
  /** Run the sync again with App's latest state (after a traversal lands). */
  again: (force?: boolean) => void;
}

const samePoint = (a: NavPoint | null, b: NavPoint): boolean => !!a && a.view === b.view && a.id === b.id;

/**
 * A view with an address of its own is shown again from one of App's views over an entry App pushed above the view's
 * own (Settings' Back to the catalog or to a reader): App goes back over it, onto that view's own address.
 */
const returnsOverPushed = (nav: AppNav, point: NavPoint, i: SyncInput): boolean => {
  if (typeof window === 'undefined' || !nav.prev || SELF_URL_VIEWS.has(nav.prev.view) || i.readerLinkWaiting) return false;
  if (samePoint(nav.fromHistory, point)) return false;
  const here = navMetaOf(window.history.state);
  return here.below === point.view && (here.belowId ?? null) === point.id;
};

/** App's URL sync: plan the one step for this view (planNavStep), pop the left view's sheets with it, write. */
export function syncAppHistory(nav: AppNav, i: SyncInput, force = false): void {
  if (nav.traversal) return; // its landing writes the address (and syncs again)
  const point: NavPoint = { view: i.view, id: WORKSPACE_VIEWS.has(i.view) ? i.projectId : null };
  // Views that manage their own URL write nothing (unless they are returned to over an entry App pushed).
  const ownAddress = SELF_URL_VIEWS.has(i.view);
  if (ownAddress && !returnsOverPushed(nav, point, i)) {
    if (samePoint(nav.fromHistory, point)) nav.fromHistory = null;
    nav.prev = point;
    return;
  }
  if (typeof window === 'undefined' || isPublicComicPath(window.location.pathname) || i.readerLinkWaiting) return;
  try {
    const url = new URL(window.location.href);
    const urlView = url.searchParams.get('view');
    // Until the link's workspace is on screen (a project id left over from a comic closed earlier is not it: Back
    // from Images onto a comic's entry waits here until that comic opens).
    if (
      !ownAddress &&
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
      // The first write leaves the page's own path alone (/models, a /share/ link: their view may not be set yet).
      keepPath: !nav.prev && !(WORKSPACE_VIEWS.has(i.view) && i.projectId)
    };
    const closedLayers = layerRunAbove({ before: i.layerMark, force });
    if (closedLayers === null) {
      // A sheet's own Back traversal is still landing: plan once it has.
      const wait = { land: () => undefined as void, timer: setTimeout(() => wait.land(), LEAVE_SETTLE_MS) };
      wait.land = () => {
        if (nav.traversal !== wait) return;
        nav.traversal = null;
        clearTimeout(wait.timer);
        i.again(true);
      };
      nav.traversal = wait;
      return;
    }
    const fromHistory = samePoint(nav.fromHistory, point);
    const pushRequested = nav.pushFor === point.view;
    nav.fromHistory = null;
    nav.pushFor = null;
    const below = nav.prev?.view;
    const belowId = nav.prev?.id ?? undefined;
    const here = navMetaOf(window.history.state);
    // A view with its own address only goes back over the entry above its own; it writes nothing there.
    const step: NavStep = ownAddress
      ? { back: closedLayers + 1, write: 'none' }
      : planNavStep({
          prev: nav.prev,
          next: point,
          atTarget: addressOf(viewUrl(url.href, address)) === addressOf(url),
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
      if (step.write === 'push') window.history.pushState(navState({ below, belowId, comic: point.view === STUDIO }), '', target);
      else if (step.write === 'replace' && addressOf(target) !== addressOf(window.location)) {
        window.history.replaceState(navState(navMetaOf(window.history.state)), '', target);
      }
    };
    if (step.back <= 0) {
      write();
      return;
    }
    // The sheets' entries go with App's traversal (the back stack forgets them, so it never pops them again).
    releaseLayerRun(Math.min(closedLayers, step.back));
    const traversal = { land: () => undefined as void, timer: setTimeout(() => traversal.land(), LEAVE_SETTLE_MS) };
    traversal.land = () => {
      if (nav.traversal !== traversal) return;
      nav.traversal = null;
      clearTimeout(traversal.timer);
      try {
        write();
      } catch {
        /* history unavailable */
      }
      // The view may have moved on while the traversal was landing.
      i.again();
    };
    nav.traversal = traversal;
    try {
      window.history.go(-step.back);
    } catch {
      traversal.land();
    }
  } catch {
    /* history unavailable; navigation still works via state */
  }
}

export interface PopInput {
  view: string;
  projectId: string | null;
  /** Views App restores from ?view= (App's RESTORABLE_VIEWS). */
  restorable: ReadonlySet<string>;
  /** Open a workspace link through App's deep-link path (sign-in, a missing comic, a classic project). */
  openWorkspace: (target: StudioDeepLinkTarget) => void;
  /** Open a comic in the reader (App's navigateToReader: it keeps the reader's own entry and address). */
  openReader: (id: string) => void;
  /** Show a view (leaving the studio when it is open); Settings with its tab. */
  showView: (view: string, tab: string | null) => void;
}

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
  const route = entryRoute(window.location, { view: i.view, id: i.projectId }, i.restorable);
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
  nav.fromHistory = { view: route.view, id: null };
  i.showView(route.view, route.tab);
}
