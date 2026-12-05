// Read to me in the immersive reader (fn-readaloud): offered only when the device has a voice for the edition's
// language, it opens a bar with one large Play, reads the page on screen in its own voices, rings the spoken balloon,
// pauses on Space and when the tab is hidden, and keeps the reader's speed. Table read's "Flag this line" exists only
// where the owner's studio passes it: shared and public readers only read.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import type { ComicDoc } from '../../../shared/comic/doc';
import { resetSpeechForTests } from '../../../services/speech';
import { ImmersiveReader } from './ImmersiveReader';
import { pageImageCache } from './pageImageCache';

type Utterance = { text: string; lang?: string; volume?: number; onend?: () => void; onerror?: () => void };
const spoken: Utterance[] = [];
let voices: unknown[] = [];
const synth = {
  getVoices: () => voices,
  speak: vi.fn((u: Utterance) => spoken.push(u)),
  cancel: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn()
};
const EN = { name: 'Ava', lang: 'en-US', localService: true, default: true };
let visibility: 'visible' | 'hidden' = 'visible';

const drawnDoc = (mutate?: (d: ComicDoc) => void): ComicDoc =>
  makeSampleDoc((d) => {
    d.cover.render = { status: 'ready', history: [], asset: { path: 'u/cover.png', source: 'generated', at: 0, w: 1000, h: 1500 } };
    d.pages.forEach((p, i) => {
      p.render = { status: 'ready', history: [], asset: { path: `u/p${i + 1}.png`, source: 'generated', at: 0, w: 1000, h: 1500 } };
    });
    mutate?.(d);
  });

const realMatchMedia = window.matchMedia;
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
  vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true });
  visibility = 'visible';
  voices = [EN];
  spoken.length = 0;
  synth.speak.mockClear();
  synth.cancel.mockClear();
  resetSpeechForTests();
});

afterEach(() => {
  window.matchMedia = realMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
});

const words = () => spoken.filter((u) => u.text.trim()).map((u) => u.text);
const bar = () => screen.queryByTestId('narration-bar');

describe('Read to me in the immersive reader', () => {
  it('is not offered without a voice for the language (even when asked to open reading)', () => {
    voices = [{ name: 'Online', lang: 'en-US', localService: false }];
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} readAloudOnOpen onExit={() => undefined} />);
    expect(screen.queryByTestId('reader-hud-read-to-me')).toBeNull();
    expect(bar()).toBeNull();
    expect(words()).toEqual([]);
  });

  it('the HUD button opens the bar and reads the page in view; Space pauses; Stop closes it', async () => {
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    expect(bar()).toBeNull();
    fireEvent.click(screen.getByTestId('reader-hud-read-to-me'));
    expect(bar()).toHaveAttribute('data-status', 'playing');
    // The click unlocked speech (a silent utterance), then page 1's first line in reading order.
    expect(spoken[0]).toMatchObject({ text: ' ', volume: 0 });
    expect(words()).toEqual(['Old Delhi. Before the heat.']);
    // The scrubber gives the bottom row to the bar.
    expect(screen.queryByRole('slider')).toBeNull();
    // The spoken balloon gets the ink ring.
    await waitFor(() => expect(document.querySelector('[data-testid="spoken-ring"]')?.getAttribute('data-line-id')).toBe('pg_1_l1'));
    // The next line follows when the voice ends.
    act(() => spoken[spoken.length - 1].onend?.());
    expect(words()[1]).toBe('Just one more…');
    // Space pauses (and does not turn the page).
    const counter = screen.getByTestId('reader-hud-counter').textContent;
    fireEvent.keyDown(screen.getByTestId('immersive-reader'), { key: ' ' });
    expect(bar()).toHaveAttribute('data-status', 'paused');
    expect(screen.getByTestId('reader-hud-counter').textContent).toBe(counter);
    fireEvent.click(screen.getByTestId('narration-stop'));
    expect(bar()).toBeNull();
    expect(document.querySelector('[data-testid="spoken-ring"]')).toBeNull();
  });

  it('pauses when the tab is hidden', () => {
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} readAloudOnOpen onExit={() => undefined} />);
    expect(bar()).toHaveAttribute('data-status', 'playing');
    expect(words()).toEqual(['Old Delhi. Before the heat.']);
    visibility = 'hidden';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(synth.cancel).toHaveBeenCalled();
    expect(bar()).toHaveAttribute('data-status', 'paused');
  });

  it('a creator who turned Read to me on: a Read to me pill beside the page scrubber, and Play waits for a tap', () => {
    render(<ImmersiveReader doc={drawnDoc((d) => (d.reader = { ...d.reader, readAloud: true }))} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    // Ready, not reading: the page scrubber stays (a reader who never plays keeps it) with the pill beside it.
    expect(bar()).toBeNull();
    expect(screen.getByRole('slider')).toBeInTheDocument();
    expect(screen.getByTestId('narration-ready')).toHaveAccessibleName('Read to me');
    expect(words()).toEqual([]);
    act(() => screen.getByTestId('narration-ready').focus());
    fireEvent.click(screen.getByTestId('narration-ready'));
    expect(bar()).toHaveAttribute('data-status', 'playing');
    expect(words()).toEqual(['Old Delhi. Before the heat.']);
    expect(screen.queryByRole('slider')).toBeNull();
    // Keyboard focus that was on the pill lands on Play.
    expect(document.activeElement).toBe(screen.getByTestId('narration-play'));
    // Stop turns it off: neither the bar nor the pill; focus goes to the HUD's Read to me.
    act(() => screen.getByTestId('narration-stop').focus());
    fireEvent.click(screen.getByTestId('narration-stop'));
    expect(screen.queryByTestId('narration-ready')).toBeNull();
    expect(screen.getByRole('slider')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('reader-hud-read-to-me'));
  });

  it('a line stepped to while paused is said to a screen reader (the voice says it while reading)', () => {
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} readAloudOnOpen onExit={() => undefined} />);
    const live = () => screen.getByTestId('narration-live');
    expect(live()).toHaveAttribute('aria-live', 'polite');
    // Reading: Next is heard in the voice, nothing in the live region.
    fireEvent.click(screen.getByTestId('narration-next'));
    expect(words()[words().length - 1]).toBe('Just one more…');
    expect(live().textContent).toBe('');
    fireEvent.click(screen.getByTestId('narration-play'));
    expect(bar()).toHaveAttribute('data-status', 'paused');
    const spokenSoFar = words().length;
    fireEvent.click(screen.getByTestId('narration-prev'));
    expect(words()).toHaveLength(spokenSoFar);
    expect(live().textContent).toBe('Old Delhi. Before the heat.');
    // Back to the first line of the book, and Previous once more: the same line again still changes the region (a
    // screen reader says it again).
    for (let i = 0; i < 5; i += 1) fireEvent.click(screen.getByTestId('narration-prev'));
    const first = live().textContent ?? '';
    fireEvent.click(screen.getByTestId('narration-prev'));
    const again = live().textContent ?? '';
    expect(again).not.toBe(first);
    expect(again.trim()).toBe(first.trim());
    expect(words()).toHaveLength(spokenSoFar);
  });

  it('a right-to-left book lays the bar out right to left, its previous line on the right, in an English edition too', () => {
    render(<ImmersiveReader doc={drawnDoc((d) => (d.format.readingDirection = 'rtl'))} urlFor={fakeUrlFor} intro={false} initialPage={1} readAloudOnOpen onExit={() => undefined} />);
    expect(bar()).toHaveAttribute('dir', 'rtl');
    expect(bar()?.firstElementChild).toBe(screen.getByTestId('narration-prev'));
  });

  it('the speed choice reaches the voice and is kept on this device', () => {
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} readAloudOnOpen onExit={() => undefined} />);
    fireEvent.click(screen.getByTestId('narration-speed'));
    expect(screen.getByTestId('narration-speed')).toHaveAccessibleName('Reading speed 1.25×');
    expect(JSON.parse(window.localStorage.getItem('comicstudio.reader.prefs.v1')!)).toMatchObject({ readRate: 1.25 });
    fireEvent.click(screen.getByTestId('narration-play'));
    fireEvent.click(screen.getByTestId('narration-play'));
    expect((spoken[spoken.length - 1] as { rate?: number }).rate).toBe(1.25);
  });

  it('Table read: "Flag this line" flags the spoken line; without it (shared and public readers) there is no flag', () => {
    const onFlag = vi.fn();
    const { unmount } = render(
      <ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} readAloudOnOpen tableRead={{ flagged: new Set(), onFlag }} onExit={() => undefined} />
    );
    fireEvent.click(screen.getByTestId('narration-flag'));
    expect(onFlag).toHaveBeenCalledWith(expect.objectContaining({ lineId: 'pg_1_l1', pageId: 'pg_1', text: 'Old Delhi. Before the heat.' }));
    // Every control is a fixed 44 px circle (the HUD's padding does not win), so the six fit a 320 px phone.
    for (const id of ['narration-prev', 'narration-next', 'narration-speed', 'narration-flag', 'narration-stop']) {
      const cls = screen.getByTestId(id).className.split(/\s+/);
      expect(cls, id).toEqual(expect.arrayContaining(['w-11', 'px-0']));
      expect(cls, id).not.toContain('px-2.5');
    }
    unmount();
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} readAloudOnOpen onExit={() => undefined} />);
    expect(bar()).not.toBeNull();
    expect(screen.queryByTestId('narration-flag')).toBeNull();
  });
});

describe('the read-only gate', () => {
  const app = join(__dirname, '..', '..', '..');
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (name === 'node_modules' || name.startsWith('.')) return [];
      if (statSync(path).isDirectory()) return sources(path);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
  it('only the owner’s studio Read view passes Table read to a reader; shared and public readers never do', () => {
    const passing = [...sources(join(app, 'components')), join(app, 'App.tsx')].filter((f) => /\btableRead=\{/.test(readFileSync(f, 'utf8'))).map((f) => relative(app, f));
    expect(passing).toEqual(['components/comicstudio/board/ReaderTab.tsx']);
  });
});
