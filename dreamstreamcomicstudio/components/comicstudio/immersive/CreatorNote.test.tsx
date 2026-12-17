// PUB-4: "Show the creator's notes" in the immersive reader. The note sits in a strip of its own under the page, and the
// strip is kept for the whole read while the notes are on, so turning between a page with a note and one without never
// resizes the stage (the page art never jumps). The note's box and the stage never overlap: never over the art.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import type { ComicDoc } from '../../../shared/comic/doc';
import { ImmersiveReader } from './ImmersiveReader';
import { pageImageCache } from './pageImageCache';
import { writePrefs, readPrefs } from './readerPrefs';
import { CREATOR_NOTE_STRIP, noteStripHeight, notesForItems } from './CreatorNote';

const NOTE = 'I redrew the market roofs three times before the lanterns felt stolen.';

/** Six drawn pages; only page 2 carries a note for readers, and the Extras publish the notes. */
const notedDoc = (notes = true): ComicDoc =>
  makeSampleDoc((d) => {
    d.cover.render = { status: 'ready', history: [], asset: { path: 'u/cover.png', source: 'generated', at: 0, w: 1000, h: 1500 } };
    d.pages.forEach((p, i) => {
      p.render = { status: 'ready', history: [], asset: { path: `u/p${i + 1}.png`, source: 'generated', at: 0, w: 1000, h: 1500 } };
      if (p.n === 2) p.readerNote = NOTE;
    });
    d.release = { v: 1, extras: { on: true, ...(notes ? { notes: true } : {}) } };
  });

const realMatchMedia = window.matchMedia;
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion') || query.includes('hover: hover') || query.includes('any-pointer: fine'),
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
});
afterEach(() => {
  window.matchMedia = realMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
});

const root = () => screen.getByTestId('immersive-reader');
const room = () => root().querySelector('[data-part="reading-room"]') as HTMLElement;
const counter = () => screen.getByTestId('reader-hud-counter').textContent;
const note = () => document.querySelector('[data-part="creator-note"]') as HTMLElement | null;

describe('the creator’s notes in the reader', () => {
  it('the strip is the same on every page while the notes are on; the note shows only under its page, never over it', () => {
    writePrefs({ ...readPrefs(), creatorNotes: true });
    render(<ImmersiveReader doc={notedDoc()} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    const strips = new Map<string, string | undefined>();
    const notes = new Map<string, string | null>();
    for (let i = 0; i < 9 && counter() !== 'The End'; i += 1) {
      strips.set(counter() ?? '', room().dataset.noteStrip);
      notes.set(counter() ?? '', note()?.textContent ?? null);
      if (note()) {
        // The note fills the strip under the stage: as tall as the room's bottom offset, so the two never meet.
        expect(note()!.style.height).toBe(`${CREATOR_NOTE_STRIP}px`);
        expect(room().dataset.noteStrip).toBe(String(CREATOR_NOTE_STRIP));
      }
      fireEvent.keyDown(root(), { key: 'ArrowRight' });
    }
    expect(strips.get('Page 1 of 6')).toBe(String(CREATOR_NOTE_STRIP));
    expect(new Set(strips.values())).toEqual(new Set([String(CREATOR_NOTE_STRIP)]));
    expect(notes.get('Page 2 of 6')).toContain(NOTE);
    expect(notes.get('Page 2 of 6')).toContain('Page 2');
    expect(notes.get('Page 1 of 6')).toBeNull();
    expect(notes.get('Page 3 of 6')).toBeNull();
  });

  it('with the notes switched off (or none published), the stage keeps the whole room and no note shows', () => {
    const { unmount } = render(<ImmersiveReader doc={notedDoc()} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    fireEvent.keyDown(root(), { key: 'ArrowRight' });
    fireEvent.keyDown(root(), { key: 'ArrowRight' });
    expect(counter()).toBe('Page 2 of 6');
    expect(room().dataset.noteStrip).toBeUndefined();
    expect(note()).toBeNull();
    unmount();
    writePrefs({ ...readPrefs(), creatorNotes: true });
    render(<ImmersiveReader doc={notedDoc(false)} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    expect(room().dataset.noteStrip).toBeUndefined();
  });

  it('a note says the comic’s own language (the reader’s chrome is English); its page label stays English', () => {
    writePrefs({ ...readPrefs(), creatorNotes: true });
    const hindi = notedDoc();
    hindi.format.language = 'hi';
    render(<ImmersiveReader doc={hindi} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    fireEvent.keyDown(root(), { key: 'ArrowRight' });
    fireEvent.keyDown(root(), { key: 'ArrowRight' });
    expect(counter()).toBe('Page 2 of 6');
    expect(root()).toHaveAttribute('lang', 'en');
    const text = [...note()!.querySelectorAll('span')].find((s) => s.textContent === NOTE)!;
    expect(text).toHaveAttribute('lang', 'hi');
    expect([...note()!.querySelectorAll('span')].find((s) => s.textContent?.trim() === 'Page 2')).toHaveAttribute('lang', 'en');
  });

  it('the strip height depends on the book, never on the page; notes follow the pages on screen', () => {
    expect(noteStripHeight(true, 2)).toBe(CREATOR_NOTE_STRIP);
    expect(noteStripHeight(true, 0)).toBe(0);
    expect(noteStripHeight(false, 2)).toBe(0);
    const notes = [
      { pageId: 'a', n: 1, text: 'one' },
      { pageId: 'c', n: 3, text: 'three' }
    ];
    expect(notesForItems(notes, [{ page: { id: 'c' } }, { page: { id: 'b' } }, undefined]).map((x) => x.n)).toEqual([3]);
  });
});
