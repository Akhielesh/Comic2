/**
 * Appearance on <html>. Light or dark is the look every DreamStream studio shares (services/theme.ts,
 * docs/features/one-look.md); density, corners and the studio layout are Stream Studio's own and saved here.
 *
 * live/styles/tokens.css reads light or dark from the `.dark` class, which services/theme.ts flips inside its one
 * cross-fade (public/theme-boot.js before the first paint). No colour is written inline: an inline token would beat the
 * stylesheet's.
 */
import { useSyncExternalStore } from 'react';
import { adoptOldLook, initTheme, loadThemePreference, setThemePreference, resolveIsDark, subscribeThemePreference } from '../services/theme';

export type Theme = 'light' | 'dark';
export type Density = 'calm' | 'pro';
export type Corners = 'soft' | 'sharp';
export type StudioLayout = 'chat-right' | 'chat-left' | 'cinema';

export interface Appearance {
  density: Density;
  corners: Corners;
  studioLayout: StudioLayout;
}

/** Cover-theme gradients shared by the create form, invite page and join gate. */
export const COVER_THEMES: [string, string][] = [
  ['#c2603f', '#8a4a2f'], ['#4f7396', '#37536f'], ['#5f8a5a', '#3f6b3c'],
  ['#7d5577', '#553a52'], ['#b5832c', '#7d5a1c'], ['#3a3a3a', '#0a0a0a'],
];

/** The ink cover: what a new event starts with, and what an event with no cover stored shows. The others are the host's choice. */
export const INK_COVER = COVER_THEMES.length - 1;

export const coverGradient = (i: number | null | undefined): string => {
  const n = typeof i === 'number' && Number.isFinite(i) ? Math.trunc(i) : INK_COVER;
  const c = COVER_THEMES[Math.min(COVER_THEMES.length - 1, Math.max(0, n))];
  return `linear-gradient(135deg, ${c[0]}, ${c[1]})`;
};

const KEY = 'ds-live-appearance';

/** Everything saved under the key, also what this build no longer reads (an accent chosen before ink was the accent). */
function stored(): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {}; // unreadable, or storage unavailable
  }
}

/** The first choice is the default; a value this build does not know reads as it. */
const pick = <T extends string>(v: unknown, choices: readonly [T, ...T[]]): T => (choices.includes(v as T) ? (v as T) : choices[0]);

export function loadAppearance(): Appearance {
  const own = stored();
  return {
    density: pick(own.density, ['calm', 'pro']),
    corners: pick(own.corners, ['soft', 'sharp']),
    studioLayout: pick(own.studioLayout, ['chat-right', 'chat-left', 'cinema']),
  };
}

/** Saves Stream Studio's own settings and leaves the rest of the entry alone, except an old light or dark (initLiveTheme took it over). */
export function saveAppearance(a: Appearance): void {
  try {
    const { theme: _old, ...rest } = stored();
    localStorage.setItem(KEY, JSON.stringify({ ...rest, ...a }));
  } catch {
    /* storage unavailable (private mode) */
  }
}

/** Stream Studio used to keep light or dark to itself. Only dark was ever a choice: light was saved on every visit. */
function oldTheme(): Theme | null {
  try {
    if (localStorage.getItem(KEY)) return stored().theme === 'dark' ? 'dark' : null;
    const older = localStorage.getItem('ds-live-theme');
    return older && older !== 'light' ? 'dark' : null;
  } catch {
    return null;
  }
}

/** Before the first render (live/main.tsx): the shared look, with an old Stream Studio dark kept where nobody chose one. */
export function initLiveTheme(): void {
  if (oldTheme() === 'dark') adoptOldLook('dark');
  initTheme();
}

export const currentTheme = (): Theme => (resolveIsDark(loadThemePreference()) ? 'dark' : 'light');

/** Light and dark, one press: the choice for every DreamStream studio. */
export const flipLook = (): void => setThemePreference(currentTheme() === 'dark' ? 'light' : 'dark');

const subscribeTheme = (notify: () => void): (() => void) => {
  const off = subscribeThemePreference(notify);
  // System: the device's own switch changes no saved choice, so nothing else tells this page.
  const device = window.matchMedia?.('(prefers-color-scheme: dark)');
  device?.addEventListener?.('change', notify);
  return () => {
    off();
    device?.removeEventListener?.('change', notify);
  };
};

/** Light or dark now, following a change made in any studio, tab or address, and the device under System. */
export const useLiveTheme = (): Theme => useSyncExternalStore(subscribeTheme, currentTheme, () => 'light');

/** The browser's own bar around the page: the page colour (live/styles/tokens.css --bg). */
const CHROME: Record<Theme, string> = { light: '#ffffff', dark: '#0a0a0a' };

/** Writes theme/density/corners onto <html> as data-attrs, and the page colour into every theme-color meta (live.html has one per device scheme; the look chosen here wins over the device). */
export function applyAppearance(a: Appearance, theme: Theme): void {
  const el = document.documentElement;
  el.setAttribute('data-theme', theme);
  el.setAttribute('data-density', a.density);
  el.setAttribute('data-corners', a.corners);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', CHROME[theme]));
}
