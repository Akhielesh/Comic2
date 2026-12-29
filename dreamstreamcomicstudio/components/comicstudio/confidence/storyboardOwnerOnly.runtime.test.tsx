// Storyboard mode is the owner's alone, at run time (dr-storyboard; the static half is storyboardOwnerOnly.test.ts):
// the reader without the owner's mode shows a half-drawn book's drawn pages only (no plan, no "not drawn yet" note),
// readerItems never makes a storyboard item, and a storyboard item outside the owner's host draws nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { ImmersiveReader } from '../immersive/ImmersiveReader';
import { pageImageCache } from '../immersive/pageImageCache';
import { SlotContentView, type SlotContentProps } from '../immersive/ReaderSlot';
import { readerItems } from '../reader/readerModel';
import { StoryboardContext, type StoryboardSlot } from './storyboardContext';
import { storyboardItems } from './storyboardModel';

/** Three pages: page 1 drawn, pages 2 and 3 planned only. */
const halfDrawn = (): ComicDoc =>
  makeSampleDoc((d) => {
    d.pages = d.pages.slice(0, 3).map((p, i) => (i === 0 ? p : { ...p, render: { status: 'none', history: [] }, balloons: [] }));
    d.format = { ...d.format, pageCount: 3 };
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
});

afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
});

describe('Storyboard is the owner’s alone (run time)', () => {
  it('readerItems never makes a storyboard item; only storyboardItems does', () => {
    const doc = halfDrawn();
    expect(readerItems(doc).map((i) => i.key)).toEqual(['pg_1']);
    expect(readerItems(doc).some((i) => i.storyboard)).toBe(false);
    expect(storyboardItems(doc).filter((i) => i.storyboard).map((i) => i.key)).toEqual(['pg_2', 'pg_3']);
  });

  it('the reader without the owner’s mode shows the drawn pages only: no plan, no "not drawn yet"', () => {
    render(<ImmersiveReader doc={halfDrawn()} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    const reader = screen.getByTestId('immersive-reader');
    expect(reader.textContent ?? '').not.toMatch(/storyboard|not drawn yet/i);
    expect(screen.queryByTestId('reader-hud-note')).toBeNull();
    expect(document.querySelector('[data-storyboard], [data-testid="storyboard-page"], [data-wireframe-tone], [data-storyboard-panel]')).toBeNull();
    expect(screen.queryByTestId('storyboard-end')).toBeNull();
  });

  it('a storyboard item draws nothing outside the owner’s host (no context), and the host’s renderer inside it', () => {
    const doc = halfDrawn();
    const items = storyboardItems(doc);
    const index = items.findIndex((i) => i.key === 'pg_2');
    const props: SlotContentProps = {
      doc,
      content: { kind: 'item', index },
      reduced: false,
      items,
      width: 300,
      height: 450,
      contentAspect: 2 / 3,
      img: { urlFor: fakeUrlFor, dpr: 1, saveData: false, original: false },
      prio: 'now',
      paper: true,
      letteringAriaHidden: false
    };
    const bare = render(<SlotContentView {...props} />);
    expect(bare.container.innerHTML).toBe('');
    bare.unmount();
    const slot: StoryboardSlot = { Page: ({ page }) => <p data-testid="owner-page">{page.id}</p>, onPanel: () => undefined };
    render(
      <StoryboardContext.Provider value={slot}>
        <SlotContentView {...props} />
      </StoryboardContext.Provider>
    );
    expect(screen.getByTestId('owner-page').textContent).toBe('pg_2');
  });
});
