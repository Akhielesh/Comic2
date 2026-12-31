// One "drawn" definition (PROGRAM3 B25, declutter F7): a page with a picture is drawn, and one that changed since is drawn
// and changed. The inline reader says it in the stage strip's own words. That line is the author's working status: only
// the owner's studio Read tab asks for it (showDrawnStatus); a shared or public reader never shows it. Its progress bar
// moves by transform only (reader.md §5.3).
import React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, RenderState } from '../../../shared/comic/doc';
import { comicStage } from '../../../shared/comic/stage';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { pageImageCache } from '../immersive/pageImageCache';
import { ComicReaderView, drawnCount, drawnLabel } from './ComicReaderView';
import { readerItems } from './readerModel';

const pdfMock = vi.hoisted(() => ({ exportComicPdf: vi.fn() }));
vi.mock('../export/pdfExport', () => pdfMock);

const art = (n: number) => ({ path: `u/p${n}.png`, source: 'generated' as const, at: 0, w: 1000, h: 1500 });

/** Pages 1–3 drawn and current, page 4 drawn but out of date (its script changed), the rest not drawn. */
const halfDrawn = (): ComicDoc =>
  makeSampleDoc((d) => {
    d.cover.render = { status: 'ready', history: [], asset: { path: 'u/cover.png', source: 'generated', at: 0, w: 1000, h: 1500 } };
    d.pages.forEach((p, i) => {
      const n = i + 1;
      p.render = n <= 3 ? { status: 'ready', history: [], asset: art(n) } : n === 4 ? { status: 'stale', history: [], asset: art(n) } : { status: 'none', history: [] };
    });
  });

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(8), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
});

describe('the reader and the stage strip agree on "drawn"', () => {
  it('counts the pages it can show, and says one of them changed', () => {
    const doc = halfDrawn();
    // The reader shows the changed page too (it has art): 4 readable pages, and 4 counted.
    expect(readerItems(doc).filter((i) => i.kind === 'page')).toHaveLength(4);
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="page" showDrawnStatus />);
    expect(screen.getByTestId('reader-drawn').textContent).toBe('4 of 6 pages drawn · 1 changed');
  });

  it('every page drawn and every page changed: "6 pages drawn · 6 changed", never "0 of 6"', () => {
    const doc = makeSampleDoc((d) => d.pages.forEach((p, i) => (p.render = { status: 'stale', history: [], asset: art(i + 1) })));
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="page" showDrawnStatus />);
    expect(screen.getByTestId('reader-drawn').textContent).toBe('6 pages drawn · 6 changed');
  });

  it('drawnCount / drawnLabel: the strip’s words for every mix of pages, singular and plural', () => {
    expect(drawnCount(halfDrawn())).toEqual({ ready: 3, total: 6, drawn: 4, outOfDate: 1, redrawing: 0, redrawFailed: 0 });
    const withheld = { ...art(9), safety: { quarantined: true, at: 0 } };
    const kinds: RenderState[] = [
      { status: 'ready', history: [], asset: art(1) },
      { status: 'stale', history: [], asset: art(2) },
      { status: 'queued', history: [], asset: art(3) },
      { status: 'rendering', history: [], asset: art(4) },
      { status: 'failed', history: [], asset: art(5) },
      { status: 'failed', history: [] },
      { status: 'rendering', history: [] },
      { status: 'none', history: [] },
      { status: 'ready', history: [], asset: withheld },
      { status: 'rendering', history: [], asset: withheld }
    ];
    // Every pair of page states, in books of one, two and three pages.
    let checked = 0;
    for (const size of [1, 2, 3]) {
      for (const a of kinds) {
        for (const b of kinds) {
          const doc = makeSampleDoc((d) => {
            d.style.options = [];
            d.planStatus = 'approved';
            d.pages = d.pages.slice(0, size);
            d.pages.forEach((p, i) => (p.render = i ? b : a));
          });
          const stage = comicStage(doc);
          expect(drawnLabel(drawnCount(doc)), `${a.status}, ${b.status}, ${size} pages`).toBe(stage.progress);
          checked += 1;
        }
      }
    }
    expect(checked).toBe(300);
  });

  it('a fully drawn, current comic shows no drawn chip', () => {
    const doc = makeSampleDoc((d) => d.pages.forEach((p, i) => (p.render = { status: 'ready', history: [], asset: art(i + 1) })));
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="page" showDrawnStatus />);
    expect(screen.queryByTestId('reader-drawn')).toBeNull();
  });

  it('without showDrawnStatus (every reader but the owner’s studio tab) the working status is never rendered, not even for screen readers', () => {
    const { container } = render(<ComicReaderView doc={halfDrawn()} urlFor={fakeUrlFor} initialMode="page" />);
    expect(screen.queryByTestId('reader-drawn')).toBeNull();
    expect(container.textContent).not.toMatch(/pages? drawn|changed/);
  });
});

describe('the inline progress bar', () => {
  it('scales from the reading edge (transform) and never animates width', () => {
    const doc = halfDrawn();
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="page" initialPage={2} />);
    const bar = screen.getByTestId('reader-progress');
    expect(bar.style.width).toBe('');
    expect(bar.style.transform).toMatch(/^scaleX\(0?\.\d+\)$/);
    expect(bar.style.transformOrigin).toBe('left');
    expect(bar.className).not.toMatch(/transition-\[width\]/);
  });
});

// fx-readerchrome: a page names the book's length, not the pages drawn so far (pages 1–4 of six can be read here).
describe('a page’s name counts to the book', () => {
  it('"Page 4 of 6", never "of 4"', () => {
    render(<ComicReaderView doc={halfDrawn()} urlFor={fakeUrlFor} initialMode="page" initialPage={4} />);
    const names = screen.getAllByTestId('reader-page').map((el) => el.getAttribute('aria-label'));
    expect(names).toContain('Page 4 of 6');
    expect(names.some((n) => / of 4$/.test(n ?? ''))).toBe(false);
  });
});
