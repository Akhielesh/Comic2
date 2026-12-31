// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setComicMaterial, useComicTheme, useComicThemeScope, useLibraryTheme } from './useComicTheme';

const host = vi.hoisted(() => ({ comics: true }));
vi.mock('../../services/productHost', async (orig) => ({ ...(await orig<object>()), isComicsHost: () => host.comics }));

const storageKey = 'ds.comic-theme.v1';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.classList.remove('dark', 'ds-no-transitions');
});

describe('Comic Studio appearance', () => {
  it('defaults to Atlas; setComicMaterial changes only the material and is remembered', () => {
    window.localStorage.setItem('ds.theme.v1', 'dark');
    const { result, unmount } = renderHook(useComicTheme);
    expect(result.current.theme).toBe('atlas');

    act(() => setComicMaterial('paper'));
    expect(result.current.theme).toBe('paper');
    expect(window.localStorage.getItem('ds.theme.v1')).toBe('dark');
    unmount();

    expect(renderHook(useComicTheme).result.current.theme).toBe('paper');
  });

  it('the Library wears Paper on the comics address and never on the main site', () => {
    setComicMaterial('paper');
    host.comics = false;
    expect(renderHook(useLibraryTheme).result.current).toBe('atlas');
    host.comics = true;
    expect(renderHook(useLibraryTheme).result.current).toBe('paper');
  });

  it('the hook setter goes through the one appearance writer, so a leftover caller writes both keys', () => {
    window.localStorage.setItem('ds.theme.v1', 'dark');
    const { result } = renderHook(useComicTheme);
    // Paper is the light Paper look: the mode moves to light with it.
    act(() => result.current.setTheme('paper'));
    expect(result.current.theme).toBe('paper');
    expect(window.localStorage.getItem('ds.theme.v1')).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    // Atlas keeps the mode the person has.
    window.localStorage.setItem('ds.theme.v1', 'system');
    act(() => result.current.setTheme('atlas'));
    expect(result.current.theme).toBe('atlas');
    expect(window.localStorage.getItem('ds.theme.v1')).toBe('system');
    expect(window.localStorage.getItem(storageKey)).toBe('atlas');
  });

  it('applies the appearance to the document only while a scoped screen is active', () => {
    const root = document.documentElement;
    const { result, rerender, unmount } = renderHook(({ active }) => {
      useComicThemeScope(active);
      return useComicTheme();
    }, { initialProps: { active: false } });

    act(() => result.current.setTheme('paper'));
    expect(root.hasAttribute('data-comic-theme')).toBe(false);
    rerender({ active: true });
    expect(root.getAttribute('data-comic-theme')).toBe('paper');

    act(() => {
      window.localStorage.setItem(storageKey, 'atlas');
      window.dispatchEvent(new StorageEvent('storage', { key: storageKey }));
    });
    expect(result.current.theme).toBe('atlas');
    expect(root.hasAttribute('data-comic-theme')).toBe(false);

    act(() => result.current.setTheme('paper'));
    unmount();
    expect(root.hasAttribute('data-comic-theme')).toBe(false);
  });

  it.each([
    ['comics.dreamstreamstudio.ai', 'paper'],
    ['comic.dreamstreamstudio.ai', 'paper'],
    ['dreamstreamstudio.ai', null],
    ['localhost', null]
  ])('boots Paper before React only on a Comics host (%s)', (hostname, expected) => {
    const source = readFileSync('public/theme-boot.js', 'utf8');
    const root = document.createElement('html');
    const boot = new Function('window', 'document', source);
    window.localStorage.setItem(storageKey, 'paper');
    window.localStorage.setItem('ds.theme.v1', 'light');
    boot({ localStorage: window.localStorage, location: { hostname } }, { documentElement: root });
    expect(root.getAttribute('data-comic-theme')).toBe(expected);
    expect(root.classList.contains('dark')).toBe(false);
    // Paper is a light look: an old Paper + Dark pair is Dark (services/theme.ts settles it so once the page loads).
    const dark = document.createElement('html');
    window.localStorage.setItem('ds.theme.v1', 'dark');
    boot({ localStorage: window.localStorage, location: { hostname } }, { documentElement: dark });
    expect(dark.hasAttribute('data-comic-theme')).toBe(false);
    expect(dark.classList.contains('dark')).toBe(true);
  });
});
