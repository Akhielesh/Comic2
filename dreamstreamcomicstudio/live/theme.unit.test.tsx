// @vitest-environment jsdom
// Stream Studio shows the look every DreamStream studio shares (docs/features/one-look.md) and keeps only its own accent,
// density, corners and layout.
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAppearance as sharedLook, setAppearance as chooseLook } from '../services/appearance';
import { applyAppearance, currentTheme, initLiveTheme, loadAppearance, saveAppearance, useLiveTheme } from './theme';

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
    const meta = document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' }));
    const { result } = renderHook(() => useLiveTheme());
    for (const [look, theme, bar] of [['dark', 'dark', '#211e1a'], ['paper', 'light', '#f4f2ea'], ['light', 'light', '#f4f2ea']] as const) {
      act(() => chooseLook(look));
      expect(result.current).toBe(theme);
      applyAppearance(loadAppearance(), result.current);
      expect(html.getAttribute('data-theme')).toBe(theme);
      expect(meta.getAttribute('content')).toBe(bar);
    }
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
    expect(own).toMatchObject({ accent: 'sage', density: 'pro', corners: 'soft' });
    initLiveTheme();
    saveAppearance(own);
    expect(JSON.parse(localStorage.getItem(OWN)!)).not.toHaveProperty('theme');
    // The old dark was carried over before it was dropped.
    expect(sharedLook()).toBe('dark');
  });
});
