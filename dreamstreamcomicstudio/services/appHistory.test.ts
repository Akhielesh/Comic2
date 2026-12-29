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
  navPoint,
  navState,
  planNavStep,
  returnOver,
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
    belowId: null,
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
    // Settings opened from the comic asks for an entry of its own.
    expect(step({ prev: studio('c1'), next: { view: 'settings', id: null }, comicPlace: true, below: 'dashboard', pushRequested: true })).toEqual({ back: 0, write: 'push' });
    // A view nothing asked a new entry for (Privacy opened by a link) rewrites the comic's place.
    expect(step({ prev: studio('c1'), next: { view: 'privacy', id: null }, comicPlace: true, below: 'dashboard' })).toEqual({ back: 0, write: 'replace' });
    // A profile asks for its own entry: Back returns to the comic.
    expect(step({ prev: studio('c1'), next: { view: 'profile', id: 'ada' }, comicPlace: true, below: 'dashboard', pushRequested: true })).toEqual({ back: 0, write: 'push' });
    // A comic opened from a deep link has nothing of ours under it: My comics rewrites its entry (Back then leaves).
    expect(step({ prev: studio('c1'), next: { view: 'dashboard', id: null }, below: null })).toEqual({ back: 0, write: 'replace' });
  });

  it('any entry App pushed is gone back over when its view is left for the view under it', () => {
    // Images' My comics, the chat's Back, the Library's My comics: over their entry, never a second My comics.
    expect(step({ prev: { view: 'images', id: null }, next: { view: 'dashboard', id: null }, below: 'dashboard', pushRequested: true })).toEqual({ back: 1, write: 'replace' });
    expect(step({ prev: { view: 'chat', id: null }, next: { view: 'dashboard', id: null }, below: 'dashboard' })).toEqual({ back: 1, write: 'replace' });
    expect(step({ prev: { view: 'gallery', id: null }, next: { view: 'dashboard', id: null }, below: 'dashboard', closedLayers: 1 })).toEqual({ back: 2, write: 'replace' });
    // Settings' Back to the view it was opened from.
    expect(step({ prev: { view: 'settings', id: null }, next: { view: 'dashboard', id: null }, below: 'dashboard' })).toEqual({ back: 1, write: 'replace' });
    // Somewhere other than what is under it: a navigation pushes, anything else rewrites.
    expect(step({ prev: { view: 'images', id: null }, next: { view: 'gallery', id: null }, below: 'dashboard', pushRequested: true })).toEqual({ back: 0, write: 'push' });
    expect(step({ prev: { view: 'chat', id: null }, next: { view: 'home', id: null }, below: 'dashboard' })).toEqual({ back: 0, write: 'replace' });
    // App's first write on a page load is never a way back, whatever the entry says is under it.
    expect(step({ prev: null, next: { view: 'home', id: null }, below: 'home' })).toEqual({ back: 0, write: 'replace' });
  });

  it('Settings or Images opened from a comic: back to that comic goes over their entry; another comic adds its own', () => {
    const overComic = { below: 'comicstudio', belowId: 'c1' };
    expect(step({ prev: { view: 'settings', id: null }, next: studio('c1'), ...overComic })).toEqual({ back: 1, write: 'replace' });
    expect(step({ prev: { view: 'images', id: null }, next: studio('c1'), ...overComic, closedLayers: 1 })).toEqual({ back: 2, write: 'replace' });
    expect(step({ prev: { view: 'images', id: null }, next: studio('c2'), ...overComic })).toEqual({ back: 0, write: 'push' });
  });

  it('a view that rewrote the comic’s place shares it: back to the comic reuses it, back to My comics goes over it', () => {
    const onPlace = { comicPlace: true, below: 'dashboard' };
    expect(step({ prev: { view: 'privacy', id: null }, next: studio('c1'), ...onPlace })).toEqual({ back: 0, write: 'replace' });
    expect(step({ prev: { view: 'privacy', id: null }, next: { view: 'dashboard', id: null }, ...onPlace })).toEqual({ back: 1, write: 'replace' });
  });

  it('an older comic (the classic editor, Page Studio) has a place of its own, like a studio comic', () => {
    const editor = (id: string) => ({ view: 'editor', id });
    expect(step({ next: editor('k1') })).toEqual({ back: 0, write: 'push' });
    expect(step({ next: { view: 'pagestudio', id: 'k2' } })).toEqual({ back: 0, write: 'push' });
    // Its Back (to My comics) goes back over its place.
    expect(step({ prev: editor('k1'), next: { view: 'dashboard', id: null }, comicPlace: true, below: 'dashboard' })).toEqual({ back: 1, write: 'replace' });
    // A studio comic opened in the classic editor moves to the studio on the same place.
    expect(step({ prev: editor('k1'), next: studio('k1'), comicPlace: true, below: 'dashboard' })).toEqual({ back: 0, write: 'replace' });
    // A reload of its address writes nothing.
    expect(step({ prev: null, next: editor('k1'), atTarget: true })).toEqual({ back: 0, write: 'none' });
  });

  it('a profile is a place of its own: another profile pushes, and Settings’ Back to it goes over Settings’ entry', () => {
    const profile = (name: string) => ({ view: 'profile', id: name });
    expect(step({ prev: profile('ada'), next: profile('bo'), pushRequested: true })).toEqual({ back: 0, write: 'push' });
    expect(step({ prev: { view: 'settings', id: null }, next: profile('ada'), below: 'profile', belowId: 'ada' })).toEqual({ back: 1, write: 'replace' });
    expect(step({ prev: { view: 'settings', id: null }, next: profile('bo'), below: 'profile', belowId: 'ada' })).toEqual({ back: 0, write: 'replace' });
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

  it('App’s views live at /: leaving the catalog’s /models or a /share/<token> link writes the view at /', () => {
    expect(addressOf(viewUrl(`${ORIGIN}/models`, { view: 'gallery' }))).toBe('/?view=gallery');
    expect(addressOf(viewUrl(`${ORIGIN}/share/abc`, { view: 'dashboard' }))).toBe('/?view=dashboard');
    expect(addressOf(viewUrl(`${ORIGIN}/share/abc`, { view: 'home' }))).toBe('/');
    expect(addressOf(viewUrl(`${ORIGIN}/models`, { view: 'auth', signup: true }))).toBe('/?view=auth&mode=signup');
    // App's first write, before a path's own view is set, leaves the path alone.
    expect(addressOf(viewUrl(`${ORIGIN}/models`, { view: 'home', keepPath: true }))).toBe('/models');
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

  it('the Library’s open sample stays in the Library: My comics from a sample never carries it', () => {
    expect(addressOf(viewUrl(`${ORIGIN}/?view=gallery&sample=last-tram`, { view: 'dashboard' }))).toBe('/?view=dashboard');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=gallery&sample=last-tram`, { view: 'gallery' }))).toBe('/?view=gallery&sample=last-tram');
  });

  it('the sign-up step carries ?mode=signup; every other view drops it', () => {
    expect(addressOf(viewUrl(`${ORIGIN}/`, { view: 'auth', signup: true }))).toBe('/?view=auth&mode=signup');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=auth&mode=signup`, { view: 'auth' }))).toBe('/?view=auth');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=auth&mode=signup`, { view: 'dashboard', signup: true }))).toBe('/?view=dashboard');
  });

  it('so does the password reset (?mode=reset), and a mode that is not the sign-in page’s is left alone', () => {
    expect(addressOf(viewUrl(`${ORIGIN}/`, { view: 'auth', reset: true }))).toBe('/?view=auth&mode=reset');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=auth&mode=reset`, { view: 'auth' }))).toBe('/?view=auth');
    expect(addressOf(viewUrl(`${ORIGIN}/?view=auth&mode=reset`, { view: 'home', reset: true }))).toBe('/');
    expect(addressOf(viewUrl(`${ORIGIN}/?mode=night`, { view: 'home' }))).toBe('/?mode=night');
  });
});

describe('nav state', () => {
  it('a place: the project of a workspace, the username of a profile, nothing for any other view', () => {
    expect(navPoint('comicstudio', 'c1', 'ada')).toEqual({ view: 'comicstudio', id: 'c1' });
    expect(navPoint('editor', 'k1', null)).toEqual({ view: 'editor', id: 'k1' });
    expect(navPoint('profile', 'c1', 'ada')).toEqual({ view: 'profile', id: 'ada' });
    expect(navPoint('dashboard', 'c1', 'ada')).toEqual({ view: 'dashboard', id: null });
  });

  it('reads what is under an entry and whether it is a comic’s place, from App’s key only, and ignores anything else', () => {
    expect(navMetaOf({ [NAV_STATE_KEY]: { below: 'dashboard' }, csLayers: ['sheet#x.1'] })).toEqual({ below: 'dashboard' });
    expect(navMetaOf({ [NAV_STATE_KEY]: { below: 'dashboard', comic: true } })).toEqual({ below: 'dashboard', comic: true });
    expect(navMetaOf({ [NAV_STATE_KEY]: { below: 'dashboard', comic: 'yes' } })).toEqual({ below: 'dashboard' });
    expect(navMetaOf({ [NAV_STATE_KEY]: { below: 'comicstudio', belowId: 'c1' } })).toEqual({ below: 'comicstudio', belowId: 'c1' });
    expect(navMetaOf({ [NAV_STATE_KEY]: { below: 'comicstudio', belowId: 3 } })).toEqual({ below: 'comicstudio' });
    for (const state of [null, undefined, 'x', {}, { [NAV_STATE_KEY]: 'dashboard' }, { [NAV_STATE_KEY]: { below: 7 } }, { [NAV_STATE_KEY]: { below: '' } }, { [NAV_STATE_KEY]: { comic: true } }, { [NAV_STATE_KEY]: { profile: 4 } }]) {
      expect(navMetaOf(state)).toEqual({});
    }
    // The profile an entry shows, with or without what is under it.
    expect(navMetaOf({ [NAV_STATE_KEY]: { below: 'dashboard', profile: 'ada' } })).toEqual({ below: 'dashboard', profile: 'ada' });
    expect(navMetaOf({ [NAV_STATE_KEY]: { profile: 'ada' } })).toEqual({ profile: 'ada' });
  });

  it('writes App’s own data only (a closed sheet’s layer ids never ride along)', () => {
    expect(navState({ below: 'dashboard' })).toEqual({ [NAV_STATE_KEY]: { below: 'dashboard' } });
    expect(navState({ below: 'dashboard', comic: true })).toEqual({ [NAV_STATE_KEY]: { below: 'dashboard', comic: true } });
    expect(navState({ below: 'comicstudio', belowId: 'c1' })).toEqual({ [NAV_STATE_KEY]: { below: 'comicstudio', belowId: 'c1' } });
    expect(navState({})).toEqual({ [NAV_STATE_KEY]: {} });
    expect(navState({ below: 'reader', profile: 'ada' })).toEqual({ [NAV_STATE_KEY]: { below: 'reader', profile: 'ada' } });
    expect(navState({ profile: 'ada' })).toEqual({ [NAV_STATE_KEY]: { profile: 'ada' } });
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

  it('a reader’s entry reopens its comic in the reader: the studio never stays under a reader’s address', () => {
    expect(entryRoute(at('?view=read&id=z1'), studio('c1'), RESTORABLE)).toEqual({ kind: 'reader', id: 'z1' });
    expect(entryRoute(at('?view=read&id=z1&p=4'), { view: 'gallery', id: null }, RESTORABLE)).toEqual({ kind: 'reader', id: 'z1' });
    // A reader link with no comic is no reader: in the studio it reads as My comics.
    expect(entryRoute(at('?view=read'), studio('c1'), RESTORABLE)).toEqual({ kind: 'view', view: 'dashboard', tab: null });
    expect(entryRoute(at('?view=read'), { view: 'gallery', id: null }, RESTORABLE)).toBeNull();
  });

  it('the catalog’s /models and a chat share’s /share/<token> show their view again, and are left for App’s entries', () => {
    expect(entryRoute(at('', '/models'), { view: 'gallery', id: null }, RESTORABLE)).toEqual({ kind: 'view', view: 'models', tab: null });
    expect(entryRoute(at('?view=gallery', '/models'), studio('c1'), RESTORABLE)).toEqual({ kind: 'view', view: 'models', tab: null });
    expect(entryRoute(at('', '/share/abc'), { view: 'gallery', id: null }, RESTORABLE)).toEqual({ kind: 'view', view: 'shared', tab: null });
    expect(entryRoute(at('?view=gallery'), { view: 'models', id: null }, RESTORABLE)).toEqual({ kind: 'view', view: 'gallery', tab: null });
    expect(entryRoute(at('?view=dashboard'), { view: 'shared', id: null }, RESTORABLE)).toEqual({ kind: 'view', view: 'dashboard', tab: null });
    // Their own entries (the catalog's, an immersive reader's inside a share) change nothing.
    expect(entryRoute(at('', '/models'), { view: 'models', id: null }, RESTORABLE)).toBeNull();
    expect(entryRoute(at('?p=3', '/share/abc'), { view: 'shared', id: null }, RESTORABLE)).toBeNull();
  });

  it('an older comic follows the entry too: My comics shows, another place reads as My comics, its own entry changes nothing', () => {
    const editor = { view: 'editor', id: 'k1' };
    expect(entryRoute(at('?view=dashboard'), editor, RESTORABLE)).toEqual({ kind: 'view', view: 'dashboard', tab: null });
    expect(entryRoute(at('?view=profile'), { view: 'pagestudio', id: 'k2' }, RESTORABLE)).toEqual({ kind: 'view', view: 'dashboard', tab: null });
    expect(entryRoute(at('?view=editor&id=k1'), editor, RESTORABLE)).toBeNull();
    // Forward onto it from My comics opens it through the deep-link path.
    expect(entryRoute(at('?view=editor&id=k1'), { view: 'dashboard', id: null }, RESTORABLE)).toEqual({ kind: 'workspace', target: { id: 'k1', view: 'editor', source: 'id' } });
  });

  it('a profile’s entry shows its profile again (its username rides in the state); Back out of a profile follows the entry', () => {
    const shows = (name: string) => ({ [NAV_STATE_KEY]: { below: 'dashboard', profile: name } });
    expect(entryRoute(at('?view=profile'), { view: 'dashboard', id: null }, RESTORABLE, shows('ada'))).toEqual({ kind: 'profile', username: 'ada' });
    expect(entryRoute(at('?view=profile'), studio('c1'), RESTORABLE, shows('ada'))).toEqual({ kind: 'profile', username: 'ada' });
    expect(entryRoute(at('?view=profile'), { view: 'profile', id: 'bo' }, RESTORABLE, shows('ada'))).toEqual({ kind: 'profile', username: 'ada' });
    expect(entryRoute(at('?view=profile'), { view: 'profile', id: 'ada' }, RESTORABLE, shows('ada'))).toBeNull();
    expect(entryRoute(at('?view=dashboard'), { view: 'profile', id: 'ada' }, RESTORABLE)).toEqual({ kind: 'view', view: 'dashboard', tab: null });
    expect(entryRoute(at('?view=read&id=z1'), { view: 'profile', id: 'ada' }, RESTORABLE)).toEqual({ kind: 'reader', id: 'z1' });
  });

  it('leaves alone what App does not route: other paths, the font lab, views that own their address', () => {
    expect(entryRoute(at('?view=dashboard', '/c/AbCdEf'), studio('c1'), RESTORABLE)).toBeNull();
    expect(entryRoute(at('?view=dashboard', '/auth/callback'), { view: 'home', id: null }, RESTORABLE)).toBeNull();
    expect(entryRoute(at('?view=fontlab'), { view: 'home', id: null }, RESTORABLE)).toBeNull();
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
    profile: null,
    opening: false,
    signup: false,
    readerLinkWaiting: false,
    layerMark: 0,
    again: vi.fn(),
    ...over
  });
  const popInput = (over: Partial<Parameters<typeof followPopState>[1]>): Parameters<typeof followPopState>[1] => ({
    view: 'dashboard',
    projectId: null,
    profile: null,
    restorable: new Set(['dashboard']),
    openWorkspace: vi.fn(),
    openReader: vi.fn(),
    openProfile: vi.fn(),
    showView: vi.fn(),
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

  it('Images or Settings opened from a comic remembers which comic is under it', () => {
    window.history.replaceState({ [NAV_STATE_KEY]: { below: 'dashboard', comic: true } }, '', '/?view=studio&id=c1');
    const n = nav({ prev: studio('c1'), pushFor: 'settings' });
    syncAppHistory(n, input({ view: 'settings', projectId: 'c1' }));
    expect(window.location.search).toBe('?view=settings');
    expect(window.history.state).toEqual({ [NAV_STATE_KEY]: { below: 'comicstudio', belowId: 'c1' } });
  });

  it('Settings’ Back to a view with its own address (the catalog) goes back over Settings’ entry BEFORE the view shows', async () => {
    window.history.replaceState({}, '', '/models');
    const n = nav({ prev: { view: 'models', id: null }, pushFor: 'settings' });
    syncAppHistory(n, input({ view: 'settings' }));
    expect(`${window.location.pathname}${window.location.search}`).toBe('/?view=settings');
    expect(window.history.state).toEqual({ [NAV_STATE_KEY]: { below: 'models' } });
    const go = vi.spyOn(window.history, 'go');
    const show = vi.fn();
    expect(returnOver(n, 'models', show)).toBe(true);
    expect(go).toHaveBeenCalledWith(-1);
    // Nothing shows until the traversal lands: the view's own entries (a reader's back layer) go on its own entry.
    expect(show).not.toHaveBeenCalled();
    await new Promise((r) => window.addEventListener('popstate', r, { once: true }));
    n.traversal?.land();
    expect(show).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/models');
    expect(window.location.search).toBe('');
    // The view shows as from history: the sync writes nothing for it.
    syncAppHistory(n, input({ view: 'models' }));
    expect(n.prev).toEqual({ view: 'models', id: null });
    expect(n.fromHistory).toBeNull();
    expect(go).toHaveBeenCalledTimes(1);
    go.mockRestore();
  });

  it('returnOver only goes back over an entry App pushed over that view, with no sheet still open on it', async () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    const n = nav({ prev: { view: 'settings', id: null } });
    window.history.replaceState({ [NAV_STATE_KEY]: { below: 'dashboard' } }, '', '/?view=settings');
    expect(returnOver(n, 'reader', vi.fn())).toBe(false);
    // My comics is no view with an address of its own: the URL sync goes back over Settings' entry for it.
    expect(returnOver(n, 'dashboard', vi.fn())).toBe(false);
    expect(go).not.toHaveBeenCalled();
    // A sheet still open on Settings' entry stays: nothing is popped under it.
    const stack = await import('../components/comicstudio/mobile/backStack');
    stack.resetBackStack();
    window.history.replaceState({ [NAV_STATE_KEY]: { below: 'reader' } }, '', '/?view=settings');
    stack.pushLayer('ds-dialog', vi.fn());
    expect(returnOver(n, 'reader', vi.fn())).toBe(false);
    expect(go).not.toHaveBeenCalled();
    stack.resetBackStack();
    // A sheet that closed on it (an entry nothing owns) goes in the same traversal.
    window.history.replaceState({ [NAV_STATE_KEY]: { below: 'reader' }, csLayers: ['ds-dialog#elsewhere.1'] }, '', '/?view=settings');
    expect(returnOver(n, 'reader', vi.fn())).toBe(true);
    expect(go).toHaveBeenCalledWith(-2);
    n.traversal?.land();
    // (The mocked traversal never lands: the back stack forgets the entries it handed over.)
    stack.resetBackStack();
    go.mockRestore();
  });

  it('a comic being opened (its full state loading) writes nothing until it shows, and a popstate’s place is kept for it', () => {
    window.history.replaceState({ [NAV_STATE_KEY]: { below: 'dashboard', comic: true } }, '', '/?view=editor&id=k1');
    const n = nav({ prev: { view: 'dashboard', id: null }, fromHistory: { view: 'editor', id: 'k1' } });
    syncAppHistory(n, input({ view: 'dashboard', opening: true }));
    expect(window.location.search).toBe('?view=editor&id=k1');
    expect(n.fromHistory).toEqual({ view: 'editor', id: 'k1' });
    const length = window.history.length;
    syncAppHistory(n, input({ view: 'editor', projectId: 'k1' }));
    expect(window.location.search).toBe('?view=editor&id=k1');
    expect(window.history.length).toBe(length);
    expect(n.prev).toEqual({ view: 'editor', id: 'k1' });
  });

  it('a profile pushes one entry carrying its username; another profile pushes its own', () => {
    window.history.replaceState({}, '', '/?view=dashboard');
    const length = window.history.length;
    const n = nav({ prev: { view: 'dashboard', id: null }, pushFor: 'profile' });
    syncAppHistory(n, input({ view: 'profile', profile: 'ada' }));
    expect(window.location.search).toBe('?view=profile');
    expect(window.history.length).toBe(length + 1);
    expect(window.history.state).toEqual({ [NAV_STATE_KEY]: { below: 'dashboard', profile: 'ada' } });
    n.pushFor = 'profile';
    syncAppHistory(n, input({ view: 'profile', profile: 'bo' }));
    expect(window.history.length).toBe(length + 2);
    expect(window.history.state).toEqual({ [NAV_STATE_KEY]: { below: 'profile', belowId: 'ada', profile: 'bo' } });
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
    followPopState(n, popInput({ openWorkspace, showView }));
    expect(land).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    expect(land).toHaveBeenCalledTimes(1);
    expect(openWorkspace).not.toHaveBeenCalled();
    expect(showView).not.toHaveBeenCalled();
  });

  it('a popstate onto a reader’s entry reopens that comic in the reader', () => {
    const openReader = vi.fn();
    const showView = vi.fn();
    const n = nav();
    window.history.replaceState({}, '', '/?view=read&id=z1');
    followPopState(n, popInput({ view: 'comicstudio', projectId: 'c1', openReader, showView }));
    expect(openReader).toHaveBeenCalledWith('z1');
    expect(showView).not.toHaveBeenCalled();
    expect(n.fromHistory).toEqual({ view: 'reader', id: null });
  });

  it('a popstate follows the entry: a comic opens through the deep-link path, a view shows; either is marked as from history', () => {
    const openWorkspace = vi.fn();
    const showView = vi.fn();
    const openReader = vi.fn();
    const n = nav();
    window.history.replaceState({}, '', '/?view=studio&id=c2');
    followPopState(n, popInput({ openWorkspace, openReader, showView }));
    expect(openWorkspace).toHaveBeenCalledWith({ id: 'c2', view: 'comicstudio', source: 'id' });
    expect(n.fromHistory).toEqual({ view: 'comicstudio', id: 'c2' });
    window.history.replaceState({}, '', '/?view=settings&tab=security');
    followPopState(n, popInput({ view: 'comicstudio', projectId: 'c2', restorable: new Set(['dashboard', 'settings']), openWorkspace, openReader, showView }));
    expect(showView).toHaveBeenCalledWith('settings', 'security');
    expect(n.fromHistory).toEqual({ view: 'settings', id: null });
  });

  it('a popstate onto a profile’s entry shows that profile; out of a profile it follows the entry', () => {
    const openProfile = vi.fn();
    const showView = vi.fn();
    const n = nav();
    window.history.replaceState({ [NAV_STATE_KEY]: { below: 'dashboard', profile: 'ada' } }, '', '/?view=profile');
    followPopState(n, popInput({ openProfile, showView }));
    expect(openProfile).toHaveBeenCalledWith('ada');
    expect(n.fromHistory).toEqual({ view: 'profile', id: 'ada' });
    window.history.replaceState({}, '', '/?view=dashboard');
    followPopState(n, popInput({ view: 'profile', profile: 'ada', openProfile, showView }));
    expect(showView).toHaveBeenCalledWith('dashboard', null);
  });
});
