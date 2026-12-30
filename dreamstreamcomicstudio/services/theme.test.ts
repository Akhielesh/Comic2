// @vitest-environment jsdom
// The look nobody has chosen (docs/features/ios-app-bridge.md § 1): a browser stays Light, the DreamStream iOS app's
// studio follows the device. public/theme-boot.js decides it before first paint and services/theme.ts once the page has
// loaded, so every row here asks both and wants one answer. Neither may write anything.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAppearance, setAppearance, type Appearance } from './appearance';
import { APP_BRIDGE_HANDLER } from './appHost';
import { loadThemePreference, resolveIsDark } from './theme';

const MODE_KEY = 'ds.theme.v1';
const MATERIAL_KEY = 'ds.comic-theme.v1';
const BOOT = readFileSync('public/theme-boot.js', 'utf8');
const root = document.documentElement;
const realMatchMedia = window.matchMedia;

/** The app's message handler on the page, or none; `broken` throws when it is looked for. */
const host = (kind: 'app' | 'browser' | 'broken') => {
  if (kind === 'browser') return;
  const messageHandlers =
    kind === 'app'
      ? { [APP_BRIDGE_HANDLER]: { postMessage: () => Promise.resolve(null) } }
      : Object.defineProperty({}, APP_BRIDGE_HANDLER, {
          get: () => {
            throw new Error('gone');
          }
        });
  (window as unknown as { webkit?: unknown }).webkit = { messageHandlers };
};
const device = (dark: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: dark && q === '(prefers-color-scheme: dark)' })) as unknown as typeof window.matchMedia;
};
/** public/theme-boot.js on a fresh <html>: whether the first paint is dark. */
const firstPaintIsDark = (): boolean => {
  const html = document.createElement('html');
  new Function('window', 'document', BOOT)(window, { documentElement: html });
  return html.classList.contains('dark');
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as { webkit?: unknown }).webkit;
  window.matchMedia = realMatchMedia;
  localStorage.clear();
  root.classList.remove('dark', 'ds-no-transitions');
});

type Row = [string, Record<string, string>, { app: 'light' | 'dark' | 'device'; browser: 'light' | 'dark' | 'device'; reads: Appearance }];
const ROWS: Row[] = [
  ['nothing chosen', {}, { app: 'device', browser: 'light', reads: 'system' }],
  ['an unknown value', { [MODE_KEY]: 'sepia' }, { app: 'device', browser: 'light', reads: 'system' }],
  ['Light', { [MODE_KEY]: 'light', [MATERIAL_KEY]: 'atlas' }, { app: 'light', browser: 'light', reads: 'light' }],
  ['Dark', { [MODE_KEY]: 'dark', [MATERIAL_KEY]: 'atlas' }, { app: 'dark', browser: 'dark', reads: 'dark' }],
  ['System', { [MODE_KEY]: 'system', [MATERIAL_KEY]: 'atlas' }, { app: 'device', browser: 'device', reads: 'system' }],
  ['Paper', { [MODE_KEY]: 'light', [MATERIAL_KEY]: 'paper' }, { app: 'light', browser: 'light', reads: 'paper' }],
  ['Paper stored on its own', { [MATERIAL_KEY]: 'paper' }, { app: 'light', browser: 'light', reads: 'paper' }]
];

describe('the look before anybody chose one, and after', () => {
  for (const [name, stored, want] of ROWS) {
    for (const kind of ['app', 'browser'] as const) {
      for (const dark of [false, true]) {
        it(`${name}, in ${kind === 'app' ? 'the app' : 'a browser'}, on a ${dark ? 'dark' : 'light'} device`, () => {
          for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value);
          host(kind);
          device(dark);
          const set = vi.spyOn(Storage.prototype, 'setItem');
          const expected = want[kind] === 'device' ? dark : want[kind] === 'dark';
          expect(firstPaintIsDark()).toBe(expected);
          expect(resolveIsDark(loadThemePreference())).toBe(expected);
          if (kind === 'app') expect(loadAppearance()).toBe(want.reads);
          // Reading a look never becomes a choice.
          expect(set).not.toHaveBeenCalled();
          expect({ ...localStorage }).toEqual(stored);
        });
      }
    }
  }

  it('a choice made in the app is kept, and wins over the device from then on', () => {
    host('app');
    device(true);
    expect(loadAppearance()).toBe('system');
    setAppearance('light');
    expect(localStorage.getItem(MODE_KEY)).toBe('light');
    expect(firstPaintIsDark()).toBe(false);
    expect(loadAppearance()).toBe('light');
  });

  it('a handler that cannot be read, or blocked storage in the app, leaves the page light', () => {
    device(true);
    host('broken');
    expect(firstPaintIsDark()).toBe(false);
    expect(loadThemePreference()).toBe('light');
    host('app');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(firstPaintIsDark()).toBe(false);
    expect(loadThemePreference()).toBe('light');
  });

  it('the device changing repaints the app’s studio with nothing chosen, and leaves a browser alone', async () => {
    for (const kind of ['app', 'browser'] as const) {
      const listeners: Array<() => void> = [];
      const mq = { matches: false, addEventListener: (_type: string, fn: () => void) => listeners.push(fn), removeEventListener: () => undefined };
      window.matchMedia = (() => mq) as unknown as typeof window.matchMedia;
      delete (window as unknown as { webkit?: unknown }).webkit;
      host(kind);
      vi.resetModules();
      const fresh = await import('./theme');
      fresh.initTheme();
      expect(root.classList.contains('dark')).toBe(false);
      mq.matches = true;
      listeners.forEach((fn) => fn());
      expect(root.classList.contains('dark'), kind).toBe(kind === 'app');
      mq.matches = false;
      listeners.forEach((fn) => fn());
      expect(root.classList.contains('dark')).toBe(false);
      expect(localStorage.length).toBe(0);
    }
  });
});
