// The app's fold-to-turn command, `window.dsReader.next()` (docs/ios/README.md § 3.2; reader/readerCommand.ts): one
// forward turn through each reader's own Next, answered once from the same settled locator `?p=` writes, and
// "busy" / "end" / "loading" leaving the view where it is.
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { pageImageCache } from '../immersive/pageImageCache';
import { ImmersiveReader } from '../immersive/ImmersiveReader';
import { ComicReaderView } from './ComicReaderView';
import {
  CONTINUOUS_SETTLE_MS,
  READER_NEXT_DEADLINE_MS,
  installReaderCommand,
  overlayOpen,
  readerNext,
  readerSettled,
  registerReaderSurface,
  resetReaderCommandForTests,
  type ReaderNextResult,
  type ReaderSpot
} from './readerCommand';

const drawnDoc = (mutate?: (d: ComicDoc) => void) =>
  makeSampleDoc((d) => {
    d.cover.render = { status: 'ready', history: [], asset: { path: 'u/cover.png', source: 'generated', at: 0, w: 1000, h: 1500 } };
    d.pages.forEach((p, i) => {
      p.render = { status: 'ready', history: [], asset: { path: `u/p${i + 1}.png`, source: 'generated', at: 0, w: 1000, h: 1500 } };
    });
    mutate?.(d);
  });

const shownKeys = () => screen.queryAllByTestId('reader-page').map((el) => el.getAttribute('data-key'));

/** One fold: started inside act (so the turn renders and settles), awaited after. */
const fold = async (): Promise<ReaderNextResult> => {
  let pending!: Promise<ReaderNextResult>;
  await act(async () => {
    pending = readerNext();
  });
  return pending;
};

const realMatchMedia = window.matchMedia;
let reduce = false;

beforeEach(() => {
  resetReaderCommandForTests();
  reduce = false;
  window.localStorage.clear();
  window.sessionStorage.clear();
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduce : false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
  window.history.replaceState(null, '', '/c/AbCdEfGhIjKlMnOpQ');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.matchMedia = realMatchMedia;
  resetReaderCommandForTests();
  pageImageCache.clear();
  delete (window as unknown as { dsReader?: unknown }).dsReader;
});

describe('the command itself', () => {
  const surface = (spot: ReaderSpot | null, opts: { busy?: boolean; continuous?: boolean; next?: () => void } = {}) => ({
    spot: () => spot,
    busy: () => !!opts.busy,
    next: opts.next ?? (() => undefined),
    continuous: opts.continuous
  });
  const at = (key: string, extra: Partial<ReaderSpot> = {}): ReaderSpot => ({ key, page: 1, pages: 4, lang: 'en', atEnd: false, ...extra });

  it('is loading with no reader, or a reader with nothing settled yet', async () => {
    await expect(readerNext()).resolves.toEqual({ status: 'unavailable', reason: 'loading' });
    registerReaderSurface(surface(null));
    await expect(readerNext()).resolves.toEqual({ status: 'unavailable', reason: 'loading' });
  });

  it('is busy while the reader is, or while any picker, sheet, menu or dialog is open, and never turns then', async () => {
    const next = vi.fn();
    const off = registerReaderSurface(surface(at('a'), { busy: true, next }));
    await expect(readerNext()).resolves.toEqual({ status: 'unavailable', reason: 'busy' });
    off();
    registerReaderSurface(surface(at('a'), { next }));
    const menu = document.createElement('div');
    menu.setAttribute('role', 'listbox');
    document.body.appendChild(menu);
    expect(overlayOpen()).toBe(true);
    await expect(readerNext()).resolves.toEqual({ status: 'unavailable', reason: 'busy' });
    menu.remove();
    // The full-screen reader's own dialog frame is not a picker over it.
    const frame = document.createElement('div');
    frame.setAttribute('role', 'dialog');
    frame.setAttribute('data-testid', 'immersive-reader');
    document.body.appendChild(frame);
    expect(overlayOpen()).toBe(false);
    frame.remove();
    expect(next).not.toHaveBeenCalled();
  });

  it('is end on the last view, and never turns there', async () => {
    const next = vi.fn();
    registerReaderSurface(surface(at('end', { page: 4, atEnd: true }), { next }));
    await expect(readerNext()).resolves.toEqual({ status: 'unavailable', reason: 'end' });
    expect(next).not.toHaveBeenCalled();
  });

  it('answers once, when the newest reader settles on another view; a second call meanwhile is busy', async () => {
    let spot = at('i1');
    registerReaderSurface({ spot: () => spot, busy: () => false, next: () => undefined });
    const first = readerNext();
    await expect(readerNext()).resolves.toEqual({ status: 'unavailable', reason: 'busy' });
    readerSettled(); // nothing moved yet
    spot = at('i2', { page: 2 });
    readerSettled();
    readerSettled();
    await expect(first).resolves.toEqual({ status: 'success', page: 2, pages: 4, lang: 'en', atEnd: false });
  });

  it('a turn that never lands answers busy once the deadline passes (a local timer, cleared on an answer)', async () => {
    vi.useFakeTimers();
    registerReaderSurface(surface(at('i1')));
    const result = readerNext();
    vi.advanceTimersByTime(READER_NEXT_DEADLINE_MS);
    await expect(result).resolves.toEqual({ status: 'unavailable', reason: 'busy' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a scrolling reader answers from where the scroll comes to rest', async () => {
    vi.useFakeTimers();
    registerReaderSurface(surface(at('s:pg_2', { page: 2 }), { continuous: true }));
    const result = readerNext();
    vi.advanceTimersByTime(CONTINUOUS_SETTLE_MS);
    await expect(result).resolves.toEqual({ status: 'success', page: 2, pages: 4, lang: 'en', atEnd: false });
  });

  it('a reader that throws is busy, and the command is free again', async () => {
    registerReaderSurface(surface(at('i1'), { next: () => { throw new Error('gone'); } }));
    await expect(readerNext()).resolves.toEqual({ status: 'unavailable', reason: 'busy' });
    await expect(readerNext()).resolves.toEqual({ status: 'unavailable', reason: 'busy' });
  });

  it('defines window.dsReader only when installed, and removes only its own', async () => {
    expect((window as unknown as { dsReader?: unknown }).dsReader).toBeUndefined();
    const remove = installReaderCommand();
    const command = (window as unknown as { dsReader: { next: () => Promise<ReaderNextResult> } }).dsReader;
    expect(typeof command.next).toBe('function');
    await expect(command.next()).resolves.toEqual({ status: 'unavailable', reason: 'loading' });
    remove();
    expect((window as unknown as { dsReader?: unknown }).dsReader).toBeUndefined();
  });
});

describe('the inline reader', () => {
  it('runs its own Next and answers the ?p= locator, then End with atEnd, then "end"', async () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" endCard={{}} />);
    expect(shownKeys()).toEqual(['cover']);
    expect(await fold()).toEqual({ status: 'success', page: 1, pages: 6, lang: 'en', atEnd: false });
    expect(shownKeys()).toEqual(['pg_1']);
    for (const n of [2, 3, 4, 5, 6]) expect(await fold()).toEqual({ status: 'success', page: n, pages: 6, lang: 'en', atEnd: false });
    // The separate End card keeps the last page number and says it is the end.
    expect(await fold()).toEqual({ status: 'success', page: 6, pages: 6, lang: 'en', atEnd: true });
    expect(await fold()).toEqual({ status: 'unavailable', reason: 'end' });
    expect(screen.getByTestId('end-card')).toBeInTheDocument();
  });

  it('in spreads: the first item of each spread, and atEnd as soon as the last page faces End', async () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="spread" endCard={{}} />);
    const pages: number[] = [];
    let last: ReaderNextResult | null = null;
    for (let i = 0; i < 4; i++) {
      last = await fold();
      if (last.status === 'success') pages.push(last.page);
    }
    expect(pages).toEqual([1, 2, 4, 6]);
    expect(last).toEqual({ status: 'success', page: 6, pages: 6, lang: 'en', atEnd: true });
    expect(await fold()).toEqual({ status: 'unavailable', reason: 'end' });
  });

  it('an unnumbered plate (Meet the cast) answers page 0', async () => {
    render(<ComicReaderView doc={drawnDoc((d) => { d.book = { ...d.book!, castPage: true }; })} urlFor={fakeUrlFor} initialMode="page" endCard={{}} />);
    expect(await fold()).toEqual({ status: 'success', page: 0, pages: 6, lang: 'en', atEnd: false });
    expect(shownKeys()).toEqual(['cast']);
    expect((await fold()).status === 'success' && shownKeys()).toEqual(['pg_1']);
  });

  it('with a menu open it is busy and the page stays', async () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" endCard={{}} />);
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.appendChild(menu);
    expect(await fold()).toEqual({ status: 'unavailable', reason: 'busy' });
    expect(shownKeys()).toEqual(['cover']);
    menu.remove();
  });
});

describe('the full-screen reader', () => {
  it('steps with its own Next once the turn lands, and answers end on the End card', async () => {
    reduce = true;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    expect(await fold()).toEqual({ status: 'success', page: 1, pages: 6, lang: 'en', atEnd: false });
    expect(screen.getByTestId('reader-hud-counter').textContent).toBe('Page 1 of 6');
    for (let i = 0; i < 5; i++) await fold();
    expect(await fold()).toEqual({ status: 'success', page: 6, pages: 6, lang: 'en', atEnd: true });
    expect(await fold()).toEqual({ status: 'unavailable', reason: 'end' });
  });
});
