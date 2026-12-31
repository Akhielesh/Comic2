// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://comics.dreamstreamstudio.ai/" }
// One look for every DreamStream address (docs/features/one-look.md). A browser keeps localStorage per address and the
// ds_look cookie for all of them, so "going to another address" here is: that address's own localStorage, the same
// cookies, and a page that loads afresh. public/theme-boot.js paints the first frame by the same rule as
// services/theme.ts, so every arrival asks both.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOOK_AT_KEY, lookCookie, lookStamp, parseLook, parseStamp, readSharedLook, sharedLookWins, sharesLook, writeSharedLook, type Look } from './look';

const MODE_KEY = 'ds.theme.v1';
const MATERIAL_KEY = 'ds.comic-theme.v1';
const BOOT = readFileSync('public/theme-boot.js', 'utf8');
const html = document.documentElement;
const realMatchMedia = window.matchMedia;

const forget = () => {
  document.cookie = 'ds_look=; Domain=dreamstreamstudio.ai; Path=/; Max-Age=0; Secure';
};
const device = (dark: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: dark && q === '(prefers-color-scheme: dark)', addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
};
/** public/theme-boot.js on a fresh <html> for this address: the first frame. */
const firstPaint = (attrs: Record<string, string> = {}): HTMLElement => {
  const page = document.createElement('html');
  for (const [k, v] of Object.entries(attrs)) page.setAttribute(k, v);
  new Function('window', 'document', BOOT)(window, { documentElement: page, cookie: document.cookie });
  return page;
};
const kept: Record<string, Record<string, string>> = {};
let here = 'comics';
const listeners: Array<[EventTarget, string, EventListener]> = [];

/** Open DreamStream at an address: its own storage, the browser's cookies, a fresh page. Returns that page's modules. */
const open = async (address: string) => {
  kept[here] = { ...localStorage };
  localStorage.clear();
  here = address;
  for (const [k, v] of Object.entries(kept[address] ?? {})) localStorage.setItem(k, v);
  html.classList.remove('dark');
  listeners.splice(0).forEach(([on, type, fn]) => on.removeEventListener(type, fn));
  const painted = firstPaint();
  vi.resetModules();
  const [theme, appearance] = [await import('./theme'), await import('./appearance')];
  theme.initTheme();
  // The first frame and the loaded page agree, so nothing flashes.
  expect(html.classList.contains('dark')).toBe(painted.classList.contains('dark'));
  return { ...theme, ...appearance, painted };
};
const cameBack = () => document.dispatchEvent(new Event('visibilitychange'));
/** What a copy of the app from before looks were shared writes: its two keys, no stamp and no cookie. */
const olderAppChooses = (mode: string, material = 'atlas') => {
  localStorage.setItem(MODE_KEY, mode);
  localStorage.setItem(MATERIAL_KEY, material);
};

beforeEach(() => {
  localStorage.clear();
  Object.keys(kept).forEach((k) => delete kept[k]);
  here = 'comics';
  forget();
  device(false);
  // The page's own listeners, so the next "page" starts without the last one's.
  for (const on of [window, document] as EventTarget[]) {
    const add = on.addEventListener.bind(on);
    vi.spyOn(on, 'addEventListener').mockImplementation(((type: string, fn: EventListener, opts?: AddEventListenerOptions) => {
      listeners.push([on, type, fn]);
      add(type, fn, opts);
    }) as typeof on.addEventListener);
  }
});
afterEach(() => {
  listeners.splice(0).forEach(([on, type, fn]) => on.removeEventListener(type, fn));
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.matchMedia = realMatchMedia;
  localStorage.clear();
  forget();
  html.classList.remove('dark', 'ds-no-transitions');
});

describe('the ds_look cookie', () => {
  it('holds only the look and when it was chosen, for every DreamStream address, for a year', () => {
    expect(lookCookie({ look: 'dark', at: 1798675200000 })).toBe(
      `ds_look=1.dark.${(1798675200000).toString(36)}; Domain=dreamstreamstudio.ai; Path=/; Max-Age=31536000; Secure; SameSite=Lax`
    );
    for (const look of ['light', 'dark', 'paper', 'system'] as Look[]) {
      const back = parseLook(`a=b; ${lookCookie({ look, at: 1798675200000 }).split(';')[0]}; ds_member=1`);
      expect(back).toEqual({ look, at: 1798675200000 });
    }
  });

  it('reads nothing from a cookie it did not write', () => {
    for (const bad of ['', 'ds_look=', 'ds_look=dark', 'ds_look=1.sepia.k0', 'ds_look=2.dark.k0', 'xds_look=1.dark.k0', 'ds_look=1.dark.k0k0k0k0k0k0', 'ds_look=1.dark.<b>', null, undefined])
      expect(parseLook(bad), String(bad)).toBeNull();
  });

  it('the stamp at one address names its look and time, and anything else reads as none', () => {
    expect(parseStamp(lookStamp({ look: 'paper', at: 1798675200000 }))).toEqual({ look: 'paper', at: 1798675200000 });
    for (const bad of [null, '', '0', 'dark', 'dark.', 'sepia.k0', 'dark.k0 ', 'mfo1x2yz']) expect(parseStamp(bad), String(bad)).toBeNull();
  });

  it('is shared by dreamstreamstudio.ai and its subdomains, and by nobody else', () => {
    for (const yes of ['dreamstreamstudio.ai', 'www.dreamstreamstudio.ai', 'comics.dreamstreamstudio.ai', 'stream.dreamstreamstudio.ai.', 'COMICS.dreamstreamstudio.ai']) expect(sharesLook(yes), yes).toBe(true);
    for (const no of ['localhost', 'comic2.pages.dev', 'notdreamstreamstudio.ai', 'dreamstreamstudio.ai.example.com', '127.0.0.1']) expect(sharesLook(no), no).toBe(false);
  });

  it('newest wins, and an address where nothing was chosen takes the shared one', () => {
    expect(sharedLookWins(null, { look: 'dark', at: 0 })).toBe(true);
    expect(sharedLookWins({ look: 'light', at: 0 }, { look: 'dark', at: 0 })).toBe(true);
    expect(sharedLookWins({ look: 'light', at: 5 }, { look: 'dark', at: 6 })).toBe(true);
    expect(sharedLookWins({ look: 'light', at: 6 }, { look: 'dark', at: 5 })).toBe(false);
    expect(sharedLookWins({ look: 'light', at: 0 }, null)).toBe(false);
  });

  it('a blocked cookie store reads as no shared look, and writing to it does nothing', () => {
    const denied = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    Object.defineProperty(document, 'cookie', { configurable: true, get: denied, set: denied });
    expect(readSharedLook()).toBeNull();
    expect(() => writeSharedLook({ look: 'dark', at: 1 })).not.toThrow();
    delete (document as { cookie?: unknown }).cookie;
  });
});

describe('one look, wherever the person goes', () => {
  it('every choice made at one address is the look at the next, from its first frame', async () => {
    for (const [look, dark] of [['dark', true], ['paper', false], ['light', false], ['system', false]] as Array<[Look, boolean]>) {
      (await open('comics')).setAppearance(look);
      const main = await open('main');
      expect(main.loadAppearance(), look).toBe(look);
      expect(html.classList.contains('dark'), look).toBe(dark);
      // And back again, where it was chosen.
      expect((await open('comics')).loadAppearance()).toBe(look);
    }
  });

  it('the last choice wins both ways', async () => {
    (await open('comics')).setAppearance('dark');
    (await open('main')).setAppearance('light');
    expect((await open('comics')).loadAppearance()).toBe('light');
    expect(html.classList.contains('dark')).toBe(false);
  });

  it('a clock set back does not make a new choice lose', async () => {
    vi.useFakeTimers({ now: 2_000_000_000_000, toFake: ['Date'] });
    (await open('comics')).setAppearance('dark');
    vi.setSystemTime(1_700_000_000_000);
    (await open('main')).setAppearance('light');
    expect((await open('comics')).loadAppearance()).toBe('light');
  });

  it('different looks chosen before looks were shared agree after one visit each: the address opened first keeps its own', async () => {
    for (const first of ['main', 'comics'] as const) {
      localStorage.clear();
      forget();
      delete kept.stream;
      kept.main = { [MODE_KEY]: 'dark', [MATERIAL_KEY]: 'atlas' };
      kept.comics = { [MODE_KEY]: 'light', [MATERIAL_KEY]: 'atlas' };
      here = 'nowhere';
      const want = first === 'main' ? 'dark' : 'light';
      expect((await open(first)).loadAppearance()).toBe(want);
      for (const address of ['comics', 'main', 'stream']) expect((await open(address)).loadAppearance(), `${first} first, then ${address}`).toBe(want);
      // A choice made after that is later than all of them.
      (await open('stream')).setAppearance('paper');
      for (const address of ['main', 'comics']) expect((await open(address)).loadAppearance(), address).toBe('paper');
    }
  });

  /** The browser telling this tab what another tab at the same address wrote. */
  const heard = (key: string) => window.dispatchEvent(new StorageEvent('storage', { key }));

  it('a choice in a tab still on an older copy counts from when it was made: a later one elsewhere is not undone by it', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    (await open('main')).setAppearance('light');
    vi.advanceTimersByTime(5000);
    olderAppChooses('dark');
    heard(MODE_KEY);
    expect(html.classList.contains('dark')).toBe(true);
    vi.advanceTimersByTime(100);
    expect(readSharedLook()?.look).toBe('dark');
    vi.advanceTimersByTime(5000);
    (await open('comics')).setAppearance('paper');
    expect((await open('main')).loadAppearance()).toBe('paper');
  });

  it('a second tab that hears a choice while it is still being written leaves it whole', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const page = await open('main');
    page.setAppearance('dark');
    // Another tab chooses Paper: its mode has arrived here, its stamp and its material have not.
    localStorage.setItem(MODE_KEY, 'light');
    heard(MODE_KEY);
    localStorage.setItem(LOOK_AT_KEY, lookStamp({ look: 'paper', at: Date.now() + 1 }));
    localStorage.setItem(MATERIAL_KEY, 'paper');
    writeSharedLook({ look: 'paper', at: Date.now() + 1 });
    vi.advanceTimersByTime(100);
    expect(page.loadAppearance()).toBe('paper');
    expect(readSharedLook()?.look).toBe('paper');
  });

  it('writes nothing for someone who never chose', async () => {
    await open('main');
    await open('comics');
    cameBack();
    expect(document.cookie).toBe('');
    expect({ ...localStorage }).toEqual({});
  });

  it('a page that was open all along follows a choice made elsewhere when the person comes back to it, and tells its controls', async () => {
    const page = await open('comics');
    page.setAppearance('light');
    const heard = vi.fn();
    window.addEventListener(page.THEME_CHANGED_EVENT, heard);
    writeSharedLook({ look: 'dark', at: Date.now() + 60_000 });
    expect(html.classList.contains('dark')).toBe(false);
    cameBack();
    expect(html.classList.contains('dark')).toBe(true);
    expect(page.loadAppearance()).toBe('dark');
    expect(heard).toHaveBeenCalledTimes(1);
    // A choice made here after that is the later one, and coming back does not undo it.
    page.setAppearance('light');
    cameBack();
    window.dispatchEvent(new Event('pageshow'));
    expect(page.loadAppearance()).toBe('light');
    expect(html.classList.contains('dark')).toBe(false);
  });

  it('a second window that stayed in view follows when it is clicked into (no visibilitychange there)', async () => {
    const page = await open('comics');
    page.setAppearance('light');
    writeSharedLook({ look: 'dark', at: Date.now() + 60_000 });
    window.dispatchEvent(new Event('focus'));
    expect(html.classList.contains('dark')).toBe(true);
    expect(page.loadAppearance()).toBe('dark');
  });

  it('a choice made in an older copy of the app (a tab left open, a rolled-back release) is the newest one, here and everywhere', async () => {
    kept.main = { [MODE_KEY]: 'light', [MATERIAL_KEY]: 'atlas' };
    await open('main'); // shares Light, with no time
    olderAppChooses('dark');
    expect((await open('main')).loadAppearance()).toBe('dark'); // and open() checks the first frame was dark
    expect((await open('comics')).loadAppearance()).toBe('dark');
    // The same after a choice that has a time, and for Paper.
    (await open('comics')).setAppearance('dark');
    olderAppChooses('light', 'paper');
    expect(firstPaint().getAttribute('data-comic-theme')).toBe('paper');
    expect((await open('comics')).loadAppearance()).toBe('paper');
    expect((await open('main')).loadAppearance()).toBe('paper');
    // A later choice in the current app still wins over it.
    (await open('main')).setAppearance('system');
    expect((await open('comics')).loadAppearance()).toBe('system');
  });

  it('Paper chosen in an older tab gets its time at once, though only the material’s key changes; a later choice elsewhere wins', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      for (const [from, material, to] of [['light', 'paper', 'paper'], ['paper', 'atlas', 'light']] as const) {
        (await open('comics')).setAppearance(from);
        vi.advanceTimersByTime(5_000);
        localStorage.setItem(MATERIAL_KEY, material);
        window.dispatchEvent(new StorageEvent('storage', { key: MATERIAL_KEY }));
        vi.advanceTimersByTime(100);
        expect(readSharedLook()?.look).toBe(to);
        vi.advanceTimersByTime(5_000);
        (await open('main')).setAppearance('dark');
        vi.advanceTimersByTime(5_000);
        expect((await open('comics')).loadAppearance()).toBe('dark');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('an old Paper + Dark (or System) pair is its mode from the first frame, and stays so', async () => {
    for (const mode of ['dark', 'system'] as const) {
      localStorage.clear();
      forget();
      olderAppChooses(mode, 'paper');
      expect(firstPaint().hasAttribute('data-comic-theme'), mode).toBe(false);
      kept.main = { ...localStorage };
      here = 'nowhere';
      const page = await open('main');
      expect(page.loadAppearance(), mode).toBe(mode);
      expect(page.appearanceSettled(), mode).toBe(true);
      cameBack();
      window.dispatchEvent(new Event('pageshow'));
      expect(page.loadAppearance(), mode).toBe(mode);
    }
  });

  it('a second tab repaints on return even when the first one already took the look for this address', async () => {
    const page = await open('main');
    page.setAppearance('light');
    // The first tab at this address took the shared Dark while this one was frozen (no storage event reaches a frozen page).
    const at = Date.now() + 60_000;
    writeSharedLook({ look: 'dark', at });
    localStorage.setItem(MODE_KEY, 'dark');
    localStorage.setItem(LOOK_AT_KEY, lookStamp({ look: 'dark', at }));
    window.dispatchEvent(new Event('pageshow'));
    expect(html.classList.contains('dark')).toBe(true);
  });

  it('follows a choice in another tab of the same address with no control on the screen', async () => {
    await open('comics');
    localStorage.setItem(MODE_KEY, 'dark');
    window.dispatchEvent(new StorageEvent('storage', { key: MODE_KEY, newValue: 'dark' }));
    expect(html.classList.contains('dark')).toBe(true);
    localStorage.setItem(MODE_KEY, 'light');
    window.dispatchEvent(new StorageEvent('storage', { key: 'something.else' }));
    expect(html.classList.contains('dark')).toBe(true);
    window.dispatchEvent(new StorageEvent('storage', { key: MODE_KEY, newValue: 'light' }));
    expect(html.classList.contains('dark')).toBe(false);
  });

  it('listens once however often the look is initialised', async () => {
    const page = await open('comics');
    const before = listeners.length;
    page.initTheme();
    page.initTheme();
    expect(listeners.length).toBe(before);
  });

  it('with storage blocked the shared look still decides the first frame and the page', async () => {
    writeSharedLook({ look: 'dark', at: 7 });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(firstPaint().classList.contains('dark')).toBe(true);
    vi.resetModules();
    const theme = await import('./theme');
    theme.initTheme();
    expect(theme.loadThemePreference()).toBe('dark');
    expect(html.classList.contains('dark')).toBe(true);
  });

  it('an old look of Stream Studio’s own is kept only where nobody chose one anywhere', async () => {
    let page = await open('main');
    page.adoptOldLook('dark');
    expect(page.loadAppearance()).toBe('dark');
    expect(localStorage.getItem(LOOK_AT_KEY)).toBe('dark.0');
    // With a choice here, or one shared from another address, the old look is ignored.
    page.setAppearance('light');
    page.adoptOldLook('dark');
    expect(page.loadAppearance()).toBe('light');
    page = await open('stream');
    page.adoptOldLook('dark');
    expect(page.loadAppearance()).toBe('light');
  });
});

describe('the first frame', () => {
  it('sets data-theme only on a page that carries it (Stream Studio)', () => {
    writeSharedLook({ look: 'dark', at: 7 });
    expect(firstPaint({ 'data-theme': 'light' }).getAttribute('data-theme')).toBe('dark');
    expect(firstPaint().hasAttribute('data-theme')).toBe(false);
    writeSharedLook({ look: 'light', at: 8 });
    expect(firstPaint({ 'data-theme': 'light' }).getAttribute('data-theme')).toBe('light');
  });

  it('puts Paper on the comics host from the shared look, and never leaves an older Paper on', () => {
    writeSharedLook({ look: 'paper', at: 7 });
    expect(firstPaint().getAttribute('data-comic-theme')).toBe('paper');
    localStorage.setItem(MODE_KEY, 'light');
    localStorage.setItem(MATERIAL_KEY, 'paper');
    writeSharedLook({ look: 'dark', at: 9 });
    const page = firstPaint();
    expect(page.hasAttribute('data-comic-theme')).toBe(false);
    expect(page.classList.contains('dark')).toBe(true);
  });
});
