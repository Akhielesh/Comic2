// App's own history entries (services/appHistory.ts): the one step the URL sync takes per view change, the address it
// writes, and where a popstate lands App. Synthetic ids only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NAV_STATE_KEY,
  OWN_ADDRESS_VIEWS,
  addressOf,
  entryRoute,
  followPopState,
  navMetaOf,
  navState,
  planNavStep,
  syncAppHistory,
  viewUrl,
  type AppNav,
  type NavStepInput,
  type SyncInput
} from './appHistory';

const ORIGIN = 'https://comics.example.test';
const step = (over: Partial<NavStepInput>) =>
  planNavStep({
    prev: { view: 'dashboard', id: null },
    next: { view: 'dashboard', id: null },
    atTarget: false,
    fromHistory: false,
    pushRequested: false,
    closedLayers: 0,
    below: null,
    comicPlace: false,
    ...over
  });
const studio = (id: string) => ({ view: 'comicstudio', id });
const RESTORABLE = new Set(['auth', 'dashboard', 'chat', 'ventures', 'gallery', 'learn', 'privacy', 'terms', 'settings', 'images']);
const at = (search: string, pathname = '/') => ({ pathname, search });

describe('planNavStep: one history step per view change', () => {
  it('opening a comic adds one entry for it, so the entry it came from keeps its own address', () => {
    expect(step({ next: studio('c1') })).toEqual({ back: 0, write: 'push' });
    // From anywhere: Images, the Library, Home.
    expect(step({ prev: { view: 'images', id: null }, next: studio('c1') })).toEqual({ back: 0, write: 'push' });
    // A sheet that closed with the same tap (New comic's dialog) is popped first, in the same traversal.
    expect(step({ next: studio('c1'), closedLayers: 1 })).toEqual({ back: 1, write: 'push' });
  });

  it('a deep link or a reload of a comic writes nothing: its address is already there', () => {
    expect(step({ prev: null, next: studio('c1'), atTarget: true })).toEqual({ back: 0, write: 'none' });
    expect(step({ prev: { view: 'home', id: null }, next: studio('c1'), atTarget: true })).toEqual({ back: 0, write: 'none' });
  });

  it('a change that came from a popstate never pushes or goes back: the browser has already moved', () => {
    expect(step({ prev: studio('c1'), next: { view: 'dashboard', id: null }, fromHistory: true, atTarget: true, below: 'dashboard', comicPlace: true })).toEqual({ back: 0, write: 'none' });
    expect(step({ prev: { view: 'dashboard', id: null }, next: studio('c1'), fromHistory: true, atTarget: false, closedLayers: 2 })).toEqual({ back: 0, write: 'replace' });
  });

  it('leaving the comic for the place it was opened from goes back over the comic’s entry (and any closed sheet’s)', () => {
    const place = { comicPlace: true, below: 'dashboard' };
    expect(step({ prev: studio('c1'), next: { view: 'dashboard', id: null }, ...place })).toEqual({ back: 1, write: 'replace' });
    // The panel's drawer closed by the same tap: its entry and the comic's in one traversal.
    expect(step({ prev: studio('c1'), next: { view: 'dashboard', id: null }, ...place, closedLayers: 1 })).toEqual({ back: 2, write: 'replace' });
    // New comic from the panel asks for a push: My comics is under the comic, so it goes back there all the same.
    expect(step({ prev: studio('c1'), next: { view: 'dashboard', id: null }, ...place, pushRequested: true })).toEqual({ back: 1, write: 'replace' });
    // Back to Images when the comic was opened from Images.
    expect(step({ prev: studio('c1'), next: { view: 'images', id: null }, comicPlace: true, below: 'images', pushRequested: true })).toEqual({ back: 1, write: 'replace' });
  });

  it('leaving the comic for somewhere else: a navigation pushes (Back returns to the comic), anything else rewrites its entry', () => {
    expect(step({ prev: studio('c1'), next: { view: 'images', id: null }, comicPlace: true, below: 'dashboard', pushRequested: true })).toEqual({ back: 0, write: 'push' });
    expect(step({ prev: studio('c1'), next: { view: 'settings', id: null }, comicPlace: true, below: 'dashboard' })).toEqual({ back: 0, write: 'replace' });
    // A comic opened from a deep link has nothing of ours under it: My comics rewrites its entry (Back then leaves).
    expect(step({ prev: studio('c1'), next: { view: 'dashboard', id: null }, below: null })).toEqual({ back: 0, write: 'replace' });
    // An entry App pushed for another view is not a comic's place, whatever is under it.
    expect(step({ prev: { view: 'gallery', id: null }, next: { view: 'dashboard', id: null }, below: 'dashboard', pushRequested: true })).toEqual({ back: 0, write: 'push' });
  });

  it('Settings from the comic shares the comic’s place: back to the comic reuses it, Back to My comics goes over it', () => {
    const onPlace = { comicPlace: true, below: 'dashboard' };
    expect(step({ prev: { view: 'settings', id: null }, next: studio('c1'), ...onPlace })).toEqual({ back: 0, write: 'replace' });
    expect(step({ prev: { view: 'settings', id: null }, next: { view: 'dashboard', id: null }, ...onPlace })).toEqual({ back: 1, write: 'replace' });
  });

  it('switching comic inside the studio rewrites the studio’s one entry', () => {
    expect(step({ prev: studio('c1'), next: studio('c2'), comicPlace: true, below: 'dashboard' })).toEqual({ back: 0, write: 'replace' });
    expect(step({ prev: studio('c1'), next: studio('c2'), comicPlace: true, below: 'dashboard', closedLayers: 1 })).toEqual({ back: 1, write: 'replace' });
    // A push request never stacks a second comic.
    expect(step({ prev: studio('c1'), next: studio('c2'), pushRequested: true })).toEqual({ back: 0, write: 'replace' });
  });

  it('other views: a requested navigation pushes once, everything else rewrites; no change writes nothing', () => {
    expect(step({ prev: { view: 'home', id: null }, next: { view: 'gallery', id: null }, pushRequested: true })).toEqual({ back: 0, write: 'push' });
    expect(step({ prev: { view: 'home', id: null }, next: { view: 'privacy', id: null } })).toEqual({ back: 0, write: 'replace' });
    expect(step({ prev: { view: 'gallery', id: null }, next: { view: 'gallery', id: null }, atTarget: true })).toEqual({ back: 0, write: 'none' });
    // The same view with a stale address (the sign-up step's ?mode=): rewritten in place.
    expect(step({ prev: { view: 'auth', id: null }, next: { view: 'auth', id: null } })).toEqual({ back: 0, write: 'replace' });
  });
});

describe('viewUrl: the address App keeps for a view', () => {
  it('a comic: /?view=studio&id=…, board ids dropped, other params kept', () => {
    const url = viewUrl(`${ORIGIN}/somewhere?view=dashboard&board=b1&p=3`, { view: 'comicstudio', workspace: { urlView: 'studio', id: 'c1' } });
    expect(addressOf(url)).toBe('/?view=studio&p=3&id=c1');
  });

  it('a view: ?view=<view> without an id; home has no ?view; a Settings ?tab= stays', () => {
    expect(addressOf(viewUrl(`${ORIGIN}/?view=studio&id=c1`, { view: 'dashboard' }))).toBe('/?view=dashboard');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=gallery`, { view: 'home' }))).toBe('/');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=settings&tab=security`, { view: 'settings' }))).toBe('/?view=settings&tab=security');
  });

  it('Settings’ own params stay in Settings: back to a comic or My comics, they are gone', () => {
    expect(addressOf(viewUrl(`${ORIGIN}/?view=settings&tab=settings&section=users`, { view: 'comicstudio', workspace: { urlView: 'studio', id: 'c1' } }))).toBe('/?view=studio&id=c1');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=settings&tab=profile`, { view: 'dashboard' }))).toBe('/?view=dashboard');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=settings&tab=admin&section=users`, { view: 'settings' }))).toBe('/?view=settings&tab=admin&section=users');
  });

  it('the sign-up step carries ?mode=signup; every other view drops it', () => {
    expect(addressOf(viewUrl(`${ORIGIN}/`, { view: 'auth', signup: true }))).toBe('/?view=auth&mode=signup');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=auth&mode=signup`, { view: 'auth' }))).toBe('/?view=auth');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=auth&mode=signup`, { view: 'dashboard', signup: true }))).toBe('/?view=dashboard');
  });
});

describe('nav state', () => {
  it('reads what is under an entry and whether it is a comic’s place, from App’s key only, and ignores anything else', () => {
    expect(navMetaOf({ [NAV_STATE_KEY]: { below: 'dashboard' }, csLayers: ['sheet#x.1'] })).toEqual({ below: 'dashboard' });
    expect(navMetaOf({ [NAV_STATE_KEY]: { below: 'dashboard', comic: true } })).toEqual({ below: 'dashboard', comic: true });
    expect(navMetaOf({ [NAV_STATE_KEY]: { below: 'dashboard', comic: 'yes' } })).toEqual({ below: 'dashboard' });
    for (const state of [null, undefined, 'x', {}, { [NAV_STATE_KEY]: 'dashboard' }, { [NAV_STATE_KEY]: { below: 7 } }, { [NAV_STATE_KEY]: { below: '' } }, { [NAV_STATE_KEY]: { comic: true } }]) {
      expect(navMetaOf(state)).toEqual({});
    }
  });

  it('writes App’s own data only (a closed sheet’s layer ids never ride along)', () => {
    expect(navState({ below: 'dashboard' })).toEqual({ [NAV_STATE_KEY]: { below: 'dashboard' } });
    expect(navState({ below: 'dashboard', comic: true })).toEqual({ [NAV_STATE_KEY]: { below: 'dashboard', comic: true } });
    expect(navState({})).toEqual({ [NAV_STATE_KEY]: {} });
  });
});

describe('entryRoute: where a popstate lands App', () => {
  it('in the comic: its own entry (or a sheet’s above it, same address) changes nothing', () => {
    expect(entryRoute(at('?view=studio&id=c1'), studio('c1'), RESTORABLE)).toBeNull();
  });

  it('in the comic: an entry that no longer says this comic leaves for its view', () => {
    expect(entryRoute(at('?view=dashboard'), studio('c1'), RESTORABLE)).toEqual({ kind: 'view', view: 'dashboard', tab: null });
    expect(entryRoute(at(''), studio('c1'), RESTORABLE)).toEqual({ kind: 'view', view: 'home', tab: null });
    expect(entryRoute(at('?view=settings&tab=security'), studio('c1'), RESTORABLE)).toEqual({ kind: 'view', view: 'settings', tab: 'security' });
    // An entry App keeps no view for reads as My comics.
    expect(entryRoute(at('?view=profile'), studio('c1'), RESTORABLE)).toEqual({ kind: 'view', view: 'dashboard', tab: null });
  });

  it('another comic’s entry (Forward, or Back onto it) opens that comic through the deep-link path', () => {
    expect(entryRoute(at('?view=studio&id=c2'), studio('c1'), RESTORABLE)).toEqual({ kind: 'workspace', target: { id: 'c2', view: 'comicstudio', source: 'id' } });
    expect(entryRoute(at('?view=studio&id=c1'), { view: 'dashboard', id: null }, RESTORABLE)).toEqual({ kind: 'workspace', target: { id: 'c1', view: 'comicstudio', source: 'id' } });
  });

  it('a second Back from My comics follows the entry before it (Home, the Library)', () => {
    expect(entryRoute(at(''), { view: 'dashboard', id: null }, RESTORABLE)).toEqual({ kind: 'view', view: 'home', tab: null });
    expect(entryRoute(at('?view=gallery&sample=s1'), { view: 'dashboard', id: null }, RESTORABLE)).toEqual({ kind: 'view', view: 'gallery', tab: null });
    expect(entryRoute(at('?view=dashboard'), { view: 'dashboard', id: null }, RESTORABLE)).toBeNull();
  });

  it('leaves alone what App does not route: other paths, reader links, views that own their address', () => {
    expect(entryRoute(at('?view=dashboard', '/c/AbCdEf'), studio('c1'), RESTORABLE)).toBeNull();
    expect(entryRoute(at('?view=dashboard', '/models'), { view: 'home', id: null }, RESTORABLE)).toBeNull();
    expect(entryRoute(at('?view=read&id=c1'), studio('c1'), RESTORABLE)).toBeNull();
    for (const view of OWN_ADDRESS_VIEWS) expect(entryRoute(at('?view=dashboard'), { view, id: null }, RESTORABLE), view).toBeNull();
    // A view App does not restore is not routed from another view either.
    expect(entryRoute(at('?view=profile'), { view: 'dashboard', id: null }, RESTORABLE)).toBeNull();
  });
});

describe('syncAppHistory and followPopState (App’s writer and follower)', () => {
  afterEach(() => window.history.replaceState({}, '', '/'));
  const nav = (over: Partial<AppNav> = {}): AppNav => ({ prev: null, traversal: null, fromHistory: null, pushFor: null, ...over });
  const input = (over: Partial<SyncInput>): SyncInput => ({
    view: 'dashboard',
    projectId: null,
    pending: null,
    signup: false,
    readerLinkWaiting: false,
    layerMark: 0,
    again: vi.fn(),
    ...over
  });

  it('opening a comic pushes its place: the comic’s address, what is under it, and that it is a comic’s', () => {
    window.history.replaceState({}, '', '/?view=dashboard');
    const length = window.history.length;
    const n = nav({ prev: { view: 'dashboard', id: null } });
    syncAppHistory(n, input({ view: 'comicstudio', projectId: 'c1' }));
    expect(window.location.search).toBe('?view=studio&id=c1');
    expect(window.history.length).toBe(length + 1);
    expect(window.history.state).toEqual({ [NAV_STATE_KEY]: { below: 'dashboard', comic: true } });
    expect(n.prev).toEqual({ view: 'comicstudio', id: 'c1' });
  });

  it('a workspace link still waiting to open, or a reader link, is never rewritten; a view with its own address only moves prev', () => {
    window.history.replaceState({}, '', '/?view=studio&id=c9');
    const n = nav();
    syncAppHistory(n, input({ view: 'dashboard', projectId: 'c9', pending: { id: 'c9', view: 'comicstudio' } }));
    syncAppHistory(n, input({ view: 'home', readerLinkWaiting: true }));
    expect(window.location.search).toBe('?view=studio&id=c9');
    expect(n.prev).toBeNull();
    syncAppHistory(n, input({ view: 'reader', projectId: 'c9' }));
    expect(window.location.search).toBe('?view=studio&id=c9');
    expect(n.prev).toEqual({ view: 'reader', id: null });
  });

  it('a popstate during App’s own traversal runs its write (a tick later), never a route', async () => {
    const land = vi.fn();
    const n = nav({ traversal: { land, timer: setTimeout(() => undefined, 0) } });
    const openWorkspace = vi.fn();
    const showView = vi.fn();
    window.history.replaceState({}, '', '/?view=studio&id=c2');
    followPopState(n, { view: 'dashboard', projectId: null, restorable: new Set(['dashboard']), openWorkspace, showView });
    expect(land).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    expect(land).toHaveBeenCalledTimes(1);
    expect(openWorkspace).not.toHaveBeenCalled();
    expect(showView).not.toHaveBeenCalled();
  });

  it('a popstate follows the entry: a comic opens through the deep-link path, a view shows; either is marked as from history', () => {
    const openWorkspace = vi.fn();
    const showView = vi.fn();
    const n = nav();
    window.history.replaceState({}, '', '/?view=studio&id=c2');
    followPopState(n, { view: 'dashboard', projectId: null, restorable: new Set(['dashboard']), openWorkspace, showView });
    expect(openWorkspace).toHaveBeenCalledWith({ id: 'c2', view: 'comicstudio', source: 'id' });
    expect(n.fromHistory).toEqual({ view: 'comicstudio', id: 'c2' });
    window.history.replaceState({}, '', '/?view=settings&tab=security');
    followPopState(n, { view: 'comicstudio', projectId: 'c2', restorable: new Set(['dashboard', 'settings']), openWorkspace, showView });
    expect(showView).toHaveBeenCalledWith('settings', 'security');
    expect(n.fromHistory).toEqual({ view: 'settings', id: null });
  });
});
