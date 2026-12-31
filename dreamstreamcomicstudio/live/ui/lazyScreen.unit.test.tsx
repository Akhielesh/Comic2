// @vitest-environment jsdom
// A screen fetched when it is opened is never drawn before its stylesheet, also when the first download of that sheet
// failed. The build's own loader forgets that: it marks a sheet as asked for before it is in, so only the first screen
// that needs it waits. `vite()` below is that loader; the browser's part (a <link>'s load and error) is played by hand.
import React, { Suspense } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lazyScreen, withStyles } from './lazyScreen';

const HREF = '/assets/monitor-abc.css';
const sheets = () => [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
const answer = (link: HTMLLinkElement, how: 'load' | 'error') => act(async () => {
  link.dispatchEvent(new Event(how));
  for (let i = 0; i < 10; i++) await Promise.resolve();
});
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });

/** Vite's preload helper (vite:build-import-analysis), as built into live.html's bundle. */
let seen: Record<string, true> = {};
const vite = <T,>(load: () => Promise<T>, href = HREF): Promise<T> => {
  let css: Promise<unknown> = Promise.resolve();
  if (!(href in seen)) {
    seen[href] = true;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.appendChild(link);
    css = new Promise((resolve, reject) => {
      link.addEventListener('load', resolve);
      link.addEventListener('error', () => reject(new Error(`Unable to preload CSS for ${href}`)));
    });
  }
  return css.then(load);
};
const show = (name: string, load: () => Promise<unknown> = async () => undefined) => {
  const Screen = lazyScreen(() => vite(async () => { await load(); return () => <p>{name}</p>; }));
  render(<Suspense fallback={<p>Opening</p>}><Screen /></Suspense>);
};

beforeEach(() => {
  seen = {};
});
afterEach(() => {
  document.head.querySelectorAll('link').forEach((l) => l.remove());
});

describe('lazyScreen', () => {
  it('waits for a sheet that another screen asked for and that is still on its way', async () => {
    show('Watch');
    show('Invite');
    await settle();
    expect(screen.queryByText('Watch')).toBeNull();
    expect(screen.queryByText('Invite')).toBeNull();
    await answer(sheets()[0], 'load');
    expect(screen.getByText('Watch')).toBeInTheDocument();
    expect(screen.getByText('Invite')).toBeInTheDocument();
    expect(sheets()).toHaveLength(1);
  });

  it('asks again once for a sheet that failed, in the same place, and opens when it is in', async () => {
    show('Monitor');
    await settle();
    const after = document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
    const [failed] = sheets();
    await answer(failed, 'error');
    expect(screen.queryByText('Monitor')).toBeNull();
    const [fresh] = sheets();
    expect(sheets()).toHaveLength(1);
    expect(fresh).not.toBe(failed);
    expect(fresh.getAttribute('href')).toBe(HREF);
    expect(fresh.nextElementSibling).toBe(after);
    await answer(fresh, 'load');
    expect(screen.getByText('Monitor')).toBeInTheDocument();
  });

  it('after a screen that gave up, the next one that needs the sheet asks again instead of opening bare', async () => {
    const first = withStyles(() => vite(async () => 'camera')).catch((e: Error) => e.message);
    await answer(sheets()[0], 'error');
    await answer(sheets()[0], 'error');
    expect(await first).toContain('Unable to load the stylesheet');

    show('Watch');
    await settle();
    expect(screen.queryByText('Watch')).toBeNull();
    await answer(sheets()[0], 'load');
    expect(screen.getByText('Watch')).toBeInTheDocument();
    // And it is in for good: nothing more is fetched.
    show('Camera');
    await settle();
    expect(screen.getByText('Camera')).toBeInTheDocument();
    expect(sheets()).toHaveLength(1);
  });

  it('two screens waiting on one failed sheet share the second try', async () => {
    show('Watch');
    show('Invite');
    await answer(sheets()[0], 'error');
    expect(sheets()).toHaveLength(1);
    await answer(sheets()[0], 'load');
    expect(screen.getByText('Watch')).toBeInTheDocument();
    expect(screen.getByText('Invite')).toBeInTheDocument();
  });

  it('a sheet that is not ours holds nothing up', async () => {
    const link = document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'https://elsewhere.example/x.css' }));
    await answer(link, 'error');
    await expect(withStyles(async () => 'camera')).resolves.toBe('camera');
    expect(sheets()).toEqual([link]);
  });

  it('a screen whose own file is missing fails at once: that is not retried', async () => {
    const load = vi.fn(async () => { throw new Error('gone'); });
    await expect(withStyles(load)).rejects.toThrow('gone');
    expect(load).toHaveBeenCalledTimes(1);
  });
});
