// @vitest-environment jsdom
// Stream Studio shows the look every DreamStream studio shares (docs/features/one-look.md) and keeps only its own density,
// corners and layout. Ink is the accent: no colour is written on the page, and one chosen before stays in storage unread.
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAppearance as sharedLook, setAppearance as chooseLook } from '../services/appearance';
import { COVER_THEMES, INK_COVER, applyAppearance, coverGradient, currentTheme, flipLook, initLiveTheme, loadAppearance, saveAppearance, useLiveTheme } from './theme';

const OWN = 'ds-live-appearance';
const html = document.documentElement;
const realMatchMedia = window.matchMedia;

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.matchMedia = realMatchMedia;
  localStorage.clear();
  html.removeAttribute('style');
  html.classList.remove('dark');
  document.head.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
});

describe('Stream Studio and the shared look', () => {
  it('follows a look chosen in any studio, and draws it on the page and the browser bar', () => {
    // live.html has one meta per device scheme: the look chosen here wins over the device in both.
    const metas = ['light', 'dark'].map((scheme) => document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color', media: `(prefers-color-scheme: ${scheme})` })));
    const { result } = renderHook(() => useLiveTheme());
    for (const [look, theme, bar] of [['dark', 'dark', '#0a0a0a'], ['paper', 'light', '#ffffff'], ['light', 'light', '#ffffff']] as const) {
      act(() => chooseLook(look));
      expect(result.current).toBe(theme);
      applyAppearance(loadAppearance(), result.current);
      expect(html.getAttribute('data-theme')).toBe(theme);
      expect(metas.map((m) => m.getAttribute('content'))).toEqual([bar, bar]);
      // The class the stylesheet reads (live/styles/tokens.css), and never a colour of its own over it.
      expect(html.classList.contains('dark')).toBe(theme === 'dark');
      expect(html.getAttribute('style') ?? '').not.toContain('--');
    }
  });

  it('one press turns light into dark and back, for every studio', () => {
    chooseLook('light');
    flipLook();
    expect([currentTheme(), sharedLook()]).toEqual(['dark', 'dark']);
    flipLook();
    expect([currentTheme(), sharedLook()]).toEqual(['light', 'light']);
  });

  it('System follows the device while Stream Studio is open', () => {
    const heard: Array<() => void> = [];
    const mq = { matches: false, addEventListener: (_: string, fn: () => void) => heard.push(fn), removeEventListener: () => undefined };
    window.matchMedia = (() => mq) as unknown as typeof window.matchMedia;
    chooseLook('system');
    const { result } = renderHook(() => useLiveTheme());
    expect(result.current).toBe('light');
    mq.matches = true;
    act(() => heard.forEach((fn) => fn()));
    expect(result.current).toBe('dark');
  });

  it('keeps an old Stream Studio dark where nobody chose a look, never an old light, and never over a choice', () => {
    for (const [stored, want] of [
      [{ [OWN]: '{"theme":"dark","accent":"sage"}' }, 'dark'],
      [{ 'ds-live-theme': 'dark' }, 'dark'],
      [{ [OWN]: '{"theme":"light"}' }, 'light'],
      [{ [OWN]: '{"theme":"dark"}', 'ds.theme.v1': 'light' }, 'light'],
      [{ [OWN]: 'not json' }, 'light'],
      [{}, 'light']
    ] as Array<[Record<string, string>, 'light' | 'dark']>) {
      localStorage.clear();
      Object.entries(stored).forEach(([k, v]) => localStorage.setItem(k, v));
      initLiveTheme();
      expect(currentTheme(), JSON.stringify(stored)).toBe(want);
    }
    // An old light was saved on every visit, so it is no choice and stores none.
    localStorage.clear();
    localStorage.setItem(OWN, '{"theme":"light"}');
    initLiveTheme();
    expect(localStorage.getItem('ds.theme.v1')).toBeNull();
  });

  it('its own settings stay its own, and light or dark is no longer saved with them', () => {
    localStorage.setItem(OWN, '{"theme":"dark","accent":"sage","density":"pro"}');
    const own = loadAppearance();
    expect(own).toEqual({ density: 'pro', corners: 'soft', studioLayout: 'chat-right' });
    initLiveTheme();
    saveAppearance({ ...own, corners: 'sharp' });
    // An accent chosen before ink was the accent stays where it is.
    expect(JSON.parse(localStorage.getItem(OWN)!)).toEqual({ accent: 'sage', density: 'pro', corners: 'sharp', studioLayout: 'chat-right' });
    // The old dark was carried over before it was dropped.
    expect(sharedLook()).toBe('dark');
  });

  it('reads a value it does not know, unreadable JSON or a storage that throws as the default', () => {
    const plain = { density: 'calm', corners: 'soft', studioLayout: 'chat-right' };
    for (const stored of ['{"density":"max","corners":1,"studioLayout":"x"}', '{not json', '"dark"', '[1,2]', 'null']) {
      localStorage.setItem(OWN, stored);
      expect(loadAppearance(), stored).toEqual(plain);
    }
    localStorage.setItem(OWN, '{"studioLayout":"cinema","corners":"sharp","density":"max"}');
    expect(loadAppearance()).toEqual({ density: 'calm', corners: 'sharp', studioLayout: 'cinema' });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadAppearance()).toEqual(plain);
    expect(() => saveAppearance(loadAppearance())).not.toThrow();
  });
});

describe('covers', () => {
  it('an event with no cover, or an unreadable one, shows ink; the host’s own choice is kept', () => {
    const ink = coverGradient(INK_COVER);
    expect(ink).toContain('#0a0a0a');
    for (const none of [undefined, null, Number.NaN]) expect(coverGradient(none)).toBe(ink);
    expect(coverGradient(0)).toContain(COVER_THEMES[0][0]);
    expect(coverGradient(2)).toContain(COVER_THEMES[2][0]);
  });
});
