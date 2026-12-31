// The one list of places every studio menu is drawn from: its names, its order, and where each row leads from each address.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isPlainClick, isStudioPlace, placeLink, placeMark, placeName, placeOfView, PLACES, STUDIO_MARK, visiblePlaces, type PlaceId } from './places';
import { PLACE_ICON } from './placeIcons';

const MAIN = 'dreamstreamstudio.ai';
const COMICS = 'comics.dreamstreamstudio.ai';
const link = (id: PlaceId, hostname: string, signedIn = true) => placeLink(id, { signedIn, hostname });

describe('the places', () => {
  it('one name, one order, one short line each, and a studio’s own mark or one line icon', () => {
    expect(PLACES.map((p) => p.name)).toEqual(['Comic Studio', 'Images', 'Chat Studio', 'Stream Studio', 'Library', 'Models']);
    expect([...Object.keys(STUDIO_MARK), ...Object.keys(PLACE_ICON)].sort()).toEqual(PLACES.map((p) => p.id).sort());
    for (const { id, name } of PLACES) expect(isStudioPlace(id), name).toBe(/Studio$/.test(name));
    for (const place of PLACES) expect(place.about.length, place.name).toBeLessThanOrEqual(40);
  });

  it('an account kept to some studios loses only the other studios; staff and accounts with no limit see all', () => {
    const names = (allowed: Parameters<typeof visiblePlaces>[0], staff = false) => visiblePlaces(allowed, staff).map((p) => p.id);
    expect(names(null)).toHaveLength(PLACES.length);
    expect(names(new Set(['stream_studio']))).toEqual(['stream', 'library', 'models']);
    expect(names(new Set(['comic_studio']))).toEqual(['comics', 'images', 'library', 'models']);
    expect(names(new Set(), true)).toHaveLength(PLACES.length);
  });

  it('says where the person is: a comic is Comic Studio, a page of no studio is "Studios", and the comics address is Comic Studio', () => {
    for (const view of ['dashboard', 'comicstudio', 'editor', 'reader']) expect(placeName(placeOfView(view, false)), view).toBe('Comic Studio');
    expect(placeName(placeOfView('publiccomic', false))).toBe('Library');
    expect(placeName(placeOfView('home', false))).toBe('Studios');
    expect(placeName(placeOfView('settings', false))).toBe('Studios');
    expect(placeName(placeOfView('settings', true))).toBe('Comic Studio');
  });

  it('every screen wears its studio’s mark; a screen of no studio wears its address’s', () => {
    const mark = (view: string, onComicsHost: boolean) => placeMark(placeOfView(view, onComicsHost), onComicsHost);
    // Images is drawn inside Comic Studio's own frame on every address.
    for (const view of ['dashboard', 'comicstudio', 'editor', 'reader', 'images']) expect(mark(view, false), view).toBe('comic');
    for (const onComicsHost of [false, true]) expect(mark('chat', onComicsHost)).toBe('chat');
    expect(placeMark('stream', false)).toBe('stream');
    for (const view of ['home', 'settings', 'models', 'gallery', 'auth']) {
      expect(mark(view, false), view).toBe('main');
      expect(mark(view, true), view).toBe('comic');
    }
  });
});

describe('where a row leads', () => {
  it('stays at this address wherever this address has the place, so the sign-in here still counts', () => {
    for (const host of [MAIN, COMICS]) {
      for (const [id, view] of [['comics', 'dashboard'], ['images', 'images'], ['chat', 'chat'], ['library', 'gallery']] as const) {
        expect(link(id, host), `${id} on ${host}`).toEqual({ href: `/?view=${view}`, view, away: null });
      }
    }
    expect(link('models', MAIN)).toEqual({ href: '/models', view: 'models', away: null });
    expect(link('stream', MAIN)).toEqual({ href: '/live', view: null, away: null });
  });

  it('names the other address when it leaves this one', () => {
    expect(link('models', COMICS)).toEqual({ href: `https://${MAIN}/models`, view: null, away: MAIN });
    expect(link('stream', COMICS)).toEqual({ href: `https://${MAIN}/live`, view: null, away: MAIN });
  });

  it('signed out, Comic Studio is its own home page', () => {
    expect(link('comics', MAIN, false)).toMatchObject({ view: null, away: COMICS });
    expect(new URL(link('comics', MAIN, false).href).hostname).toBe(COMICS);
    expect(link('comics', COMICS, false)).toEqual({ href: '/', view: 'home', away: null });
    // Anywhere else (a preview, localhost) there is one address, and it has Comic Studio.
    expect(link('comics', 'localhost', false).away).toBeNull();
  });

  it('every view it names is one App has', () => {
    const app = readFileSync('App.tsx', 'utf8');
    for (const { id } of PLACES) {
      const { view } = link(id, MAIN);
      if (view) expect(app, view).toContain(`effectiveView === '${view}'`);
    }
  });
});

describe('a plain click', () => {
  const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
  it('is the app’s; a new tab, a new window or a handled click is not', () => {
    expect(isPlainClick(click)).toBe(true);
    for (const other of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }]) {
      expect(isPlainClick({ ...click, ...other }), JSON.stringify(other)).toBe(false);
    }
  });
});
