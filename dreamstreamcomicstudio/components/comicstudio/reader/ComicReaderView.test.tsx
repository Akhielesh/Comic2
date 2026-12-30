// The inline reader shell (reader.md §11.1, contract §13.3, jsdom): one layout decision with the
// immersive reader (cover alone on its side, page 1 facing the inside cover), turns by key / swipe /
// toolbar, deep links in (`initialPage`, honest fallback for an undrawn page) and out (`?p=`), the
// language slot, the withheld tile (never an <img>), the rating badge, Report only when offered, the
// End card, auto-hiding chrome, zoom, and the immersive entry.
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { pageImageCache } from '../immersive/pageImageCache';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { ComicReaderView, ReaderMenu } from './ComicReaderView';

const pdfMock = vi.hoisted(() => ({ exportComicPdf: vi.fn() }));
vi.mock('../export/pdfExport', () => pdfMock);

const drawnDoc = (mutate?: (d: ComicDoc) => void) =>
  makeSampleDoc((d) => {
    d.cover.render = { status: 'ready', history: [], asset: { path: 'u/cover.png', source: 'generated', at: 0, w: 1000, h: 1500 } };
    d.pages.forEach((p, i) => {
      if (!p.render.asset) p.render = { ...p.render, status: 'ready', asset: { path: `u/p${i + 1}.png`, source: 'generated', at: 0 } };
    });
    mutate?.(d);
  });

const shownKeys = () => screen.queryAllByTestId('reader-page').map((el) => el.getAttribute('data-key'));
const reader = () => screen.getByTestId('comic-reader');
const press = (key: string) => fireEvent.keyDown(reader(), { key });

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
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
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
  pdfMock.exportComicPdf.mockReset();
});

describe('ComicReaderView', () => {
  it('starts on the cover, shows it through the page cache, and turns with the arrow keys', async () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    expect(shownKeys()).toEqual(['cover']);
    // The cover is decoded through the shared cache before it shows (no white flash on turns).
    const cover = await screen.findByRole('img', { name: 'Cover of The Saffron Thief' });
    expect(cover.getAttribute('src')).toMatch(/^blob:test\//);
    expect(fetch).toHaveBeenCalledWith('https://cdn.test/u/cover.png', expect.objectContaining({ credentials: 'omit' }));
    press('ArrowRight');
    expect(shownKeys()).toEqual(['pg_1']);
    expect(screen.getByTestId('reader-counter')).toHaveTextContent('Page 1 · 2/7');
    press('ArrowRight');
    press('ArrowLeft');
    expect(shownKeys()).toEqual(['pg_1']);
  });

  it('jumps with Home/End and stops at the ends', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    press('End');
    expect(shownKeys()).toEqual(['pg_6']);
    press('ArrowRight');
    expect(shownKeys()).toEqual(['pg_6']);
    press('Home');
    expect(shownKeys()).toEqual(['cover']);
    press('ArrowLeft');
    expect(shownKeys()).toEqual(['cover']);
  });

  it('lays a spread out like print: the cover alone on the right, page 1 facing the inside cover', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="spread" />);
    expect(reader()).toHaveAttribute('data-layout', 'spread');
    expect(shownKeys()).toEqual(['cover']);
    expect(screen.getByTestId('reader-page')).toHaveAttribute('data-side', 'right');
    press('ArrowRight');
    expect(shownKeys()).toEqual(['pg_1']);
    expect(screen.getByTestId('endpaper-front')).toBeInTheDocument();
    press('ArrowRight');
    expect(shownKeys()).toEqual(['pg_2', 'pg_3']);
    expect(screen.getByTestId('reader-counter')).toHaveTextContent('Pages 2–3 · 3/5');
  });

  it('reads right to left: ← is next, the cover sits on the left and the earlier page on the right', () => {
    render(<ComicReaderView doc={drawnDoc((d) => (d.format.readingDirection = 'rtl'))} urlFor={fakeUrlFor} initialMode="spread" />);
    expect(screen.getByText('Reads right to left')).toBeInTheDocument();
    expect(screen.getByTestId('reader-page')).toHaveAttribute('data-side', 'left');
    press('ArrowLeft');
    press('ArrowLeft');
    // Screen order (left → right): page 3, page 2.
    expect(shownKeys()).toEqual(['pg_3', 'pg_2']);
    press('ArrowRight');
    expect(shownKeys()).toEqual(['pg_1']);
  });

  it('falls back to single pages where a spread cannot fit, and leaves the Spread option out', () => {
    Object.defineProperty(window, 'innerWidth', { value: 700, configurable: true });
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="spread" />);
    expect(reader()).toHaveAttribute('data-layout', 'single');
    expect(screen.queryByRole('radio', { name: /Spread/ })).toBeNull();
  });

  it('keeps your place when switching modes, and remembers the choice for both readers', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="spread" />);
    press('ArrowRight');
    press('ArrowRight');
    expect(shownKeys()).toEqual(['pg_2', 'pg_3']);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Single page' }));
    expect(shownKeys()).toEqual(['pg_2']);
    expect(window.localStorage.getItem('comicstudio.reader.mode')).toBe('page');
  });

  it('gives focused reading controls their own keyboard actions before the page shortcuts', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    const paged = screen.getByRole('radio', { name: 'Page turn' });
    const scroll = screen.getByRole('radio', { name: 'Scroll' });
    expect(paged).toHaveAttribute('title', 'Drag a page edge or use the arrows to turn pages.');
    expect(scroll).toHaveAttribute('title', 'Scroll vertically through the comic.');
    fireEvent.keyDown(scroll, { key: ' ' });
    expect(shownKeys()).toEqual(['cover']);
    fireEvent.keyDown(paged, { key: 'ArrowRight' });
    expect(screen.getByTestId('reader-scroll')).toBeInTheDocument();
    fireEvent.keyDown(scroll, { key: 'ArrowLeft' });
    expect(shownKeys()).toEqual(['cover']);
  });

  it('turns pages with swipes', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    const stage = screen.getByTestId('reader-stage');
    fireEvent.pointerDown(stage, { clientX: 300, clientY: 100, pointerType: 'touch' });
    fireEvent.pointerUp(stage, { clientX: 150, clientY: 110, pointerType: 'touch' });
    expect(shownKeys()).toEqual(['pg_1']);
    fireEvent.pointerDown(stage, { clientX: 100, clientY: 100, pointerType: 'touch' });
    fireEvent.pointerUp(stage, { clientX: 260, clientY: 100, pointerType: 'touch' });
    expect(shownKeys()).toEqual(['cover']);
  });

  it('uses the toolbar arrows', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    const toolbar = screen.getByTestId('reader-counter').parentElement!;
    const [prev, next] = Array.from(toolbar.querySelectorAll('button'));
    expect(prev).toBeDisabled();
    fireEvent.click(next);
    expect(shownKeys()).toEqual(['pg_1']);
  });

  it('scroll mode lays every page out vertically, lettered', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="scroll" />);
    expect(shownKeys()).toEqual(['cover', 'pg_1', 'pg_2', 'pg_3', 'pg_4', 'pg_5', 'pg_6']);
    expect(screen.getByTestId('reader-scroll').querySelectorAll('[data-testid="balloon"]').length).toBeGreaterThan(0);
    expect(screen.getByText('The End.')).toBeInTheDocument();
  });

  it('scroll mode draws the Meet the cast page as itself: the cast by name, never a loading cover', () => {
    const doc = drawnDoc((d) => {
      d.cover.lettering = 'overlay';
      d.cover.title = 'The Saffron Thief';
      d.book = { ...d.book!, castPage: true };
    });
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="scroll" />);
    expect(shownKeys()).toEqual(['cover', 'cast', 'pg_1', 'pg_2', 'pg_3', 'pg_4', 'pg_5', 'pg_6']);
    const plate = screen.getAllByTestId('reader-page').find((el) => el.getAttribute('data-key') === 'cast')!;
    expect(plate).toHaveAttribute('data-plate', 'cast');
    expect(within(plate).getByRole('img', { name: /Meet the cast/ })).toHaveAccessibleName(/Maya/);
    expect(plate.querySelector('image')?.getAttribute('href')).toContain('maya-v2');
    // Not a cover: no still-loading tile, no cover title on it.
    expect(within(plate).queryByRole('img', { name: 'Loading cover' })).toBeNull();
    expect(within(plate).queryByTestId('cover-title')).toBeNull();
    expect(screen.queryAllByRole('img', { name: 'Loading cover' })).toHaveLength(0);
  });

  it('scroll mode letters a textless cover with its typed title, and adds nothing to a painted one', () => {
    const overlay = drawnDoc((d) => {
      d.cover.lettering = 'overlay';
      d.cover.title = 'The Saffron Thief';
    });
    const { unmount } = render(<ComicReaderView doc={overlay} urlFor={fakeUrlFor} initialMode="scroll" />);
    const cover = screen.getAllByTestId('reader-page').find((el) => el.getAttribute('data-key') === 'cover')!;
    expect(within(cover).getByTestId('cover-title')).toHaveAccessibleName(/THE SAFFRON THIEF/i);
    unmount();
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="scroll" />);
    expect(screen.queryAllByTestId('cover-title')).toHaveLength(0);
  });

  it('starts a paginated webtoon with page turns and restores the reader’s explicit scroll choice', () => {
    const doc = drawnDoc(d => { d.format.kind = 'webtoon'; });
    const { unmount } = render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} />);
    expect(screen.getByRole('radio', { name: 'Page turn' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('reader-book').querySelector('[data-paper-turn-surface]')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Scroll' }));
    expect(screen.getByTestId('reader-scroll')).toBeInTheDocument();
    unmount();
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} />);
    expect(screen.getByRole('radio', { name: 'Scroll' })).toHaveAttribute('aria-checked', 'true');
  });

  // Review 2026-10-29 (axe scrollable-region-focusable on the studio Read tab): without an End card the
  // scroller holds nothing focusable, so it must be keyboard-reachable itself — a named region.
  it('the scroll-mode scroller is keyboard-reachable on its own: tabindex 0, a named region', () => {
    const continuous = drawnDoc(d => { d.format.kind = 'webtoon'; d.pages = d.pages.slice(0, 1); });
    const { unmount } = render(<ComicReaderView doc={continuous} urlFor={fakeUrlFor} />);
    expect(screen.queryByRole('radiogroup', { name: 'Reading mode' })).toBeNull();
    const scroller = screen.getByTestId('reader-scroll');
    expect(scroller).toHaveAttribute('tabindex', '0');
    expect(scroller).toHaveAttribute('role', 'region');
    expect(scroller).toHaveAccessibleName('The Saffron Thief — Scroll');
    // Nothing else inside it is focusable (the studio passes no End card): the scroller is the stop.
    expect(scroller.querySelector('button, a[href], input, [tabindex="0"]')).toBeNull();
    unmount();
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="scroll" />);
    expect(screen.getByRole('region', { name: 'The Saffron Thief — Scroll' })).toBe(screen.getByTestId('reader-scroll'));
  });

  it('keyboard in scroll mode: Home/End jump through the scroller; Space and the arrows stay native', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="scroll" />);
    const scroller = screen.getByTestId('reader-scroll');
    Object.defineProperty(scroller, 'scrollHeight', { value: 6000, configurable: true });
    scroller.focus();
    expect(document.activeElement).toBe(scroller);
    fireEvent.keyDown(scroller, { key: 'End' });
    expect(scroller.scrollTop).toBe(6000);
    fireEvent.keyDown(scroller, { key: 'Home' });
    expect(scroller.scrollTop).toBe(0);
    // Native keys are left alone (not prevented), so the focused scroller scrolls itself.
    for (const key of [' ', 'PageDown', 'ArrowDown']) expect(fireEvent.keyDown(scroller, { key })).toBe(true);
  });

  it('reads only what is drawn, and says so', () => {
    render(<ComicReaderView doc={makeSampleDoc()} urlFor={fakeUrlFor} initialMode="page" showDrawnStatus />);
    expect(shownKeys()).toEqual(['pg_1']);
    // One "drawn" definition with the board (B25): page 5 has art but is out of date, so it reads, and it is
    // counted apart — the board's Pages badge says 1/6 too. (The owner's studio tab only: showDrawnStatus.)
    expect(screen.getByText('1 of 6 pages drawn · 1 out of date')).toBeInTheDocument();
  });

  it('has an empty state', () => {
    const doc = makeSampleDoc((d) => d.pages.forEach((p) => (p.render = { status: 'none', history: [] })));
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} />);
    expect(screen.getByText('Nothing to read yet')).toBeInTheDocument();
  });

  it('renders extra toolbar controls', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} toolbarExtra={<button type="button">Export it</button>} />);
    expect(screen.getByRole('button', { name: 'Export it' })).toBeInTheDocument();
  });

  it('opens a deep link at its page, and says honestly when that page is not drawn', () => {
    const { unmount } = render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" initialPage={3} />);
    expect(shownKeys()).toEqual(['pg_3']);
    unmount();
    render(<ComicReaderView doc={makeSampleDoc()} urlFor={fakeUrlFor} initialMode="page" initialPage={4} />);
    // Pages 1 and 5 are drawn: the nearest (page 5, one away) is shown, and the reader says so.
    expect(screen.getByRole('status')).toHaveTextContent('Page 4 isn’t drawn yet — showing page 5.');
    expect(shownKeys()).toEqual(['pg_5']);
  });

  it('reports the settled page and writes ?p= (keeping other params) once the reader moves — never on open', async () => {
    window.history.replaceState(null, '', '/c/AbCdEfGhIjKlMnOpQ?via=x');
    const onPageChange = vi.fn();
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" syncUrl onPageChange={onPageChange} />);
    expect(onPageChange).toHaveBeenLastCalledWith(0);
    await new Promise((r) => setTimeout(r, 350));
    expect(window.location.search).toBe('?via=x');
    press('ArrowRight');
    press('ArrowRight');
    expect(onPageChange).toHaveBeenLastCalledWith(2);
    await waitFor(() => expect(window.location.search).toBe('?via=x&p=2'));
  });

  it('offers to continue where you left off (never jumps on its own)', () => {
    const doc = drawnDoc();
    window.localStorage.setItem(`comicstudio.reader.pos.${doc.id}`, JSON.stringify({ key: 'pg_4', at: Date.now() - 1000 }));
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="page" />);
    expect(shownKeys()).toEqual(['cover']);
    fireEvent.click(screen.getByRole('button', { name: 'Continue from page 4' }));
    expect(shownKeys()).toEqual(['pg_4']);
    expect(screen.queryByRole('button', { name: 'Continue from page 4' })).toBeNull();
  });

  it('shows the language picker from the slot and reads the chosen edition', () => {
    const doc = drawnDoc((d) => {
      const line = d.pages[0].panels[0].lines[0];
      d.i18n = {
        editions: { te: { lang: 'te', lines: { [line.id]: { text: 'తెలుగు వాక్యం', status: 'edited', sourceHash: 'x' } }, balloons: {}, register: 'neutral' } as never },
        glossary: []
      };
    });
    const onChange = vi.fn();
    render(
      <ComicReaderView
        doc={doc}
        urlFor={fakeUrlFor}
        initialMode="scroll"
        language={{ current: 'te', options: [{ code: 'en', label: 'English', status: 'ready' }, { code: 'te', label: 'Telugu', native: 'తెలుగు', status: 'ready' }], onChange }}
      />
    );
    expect(screen.getAllByText('తెలుగు వాక్యం').length).toBeGreaterThan(0);
    // Untranslated lines fall back to the original — and the reader says so.
    expect(screen.getByTestId('reader-fallback-chip')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /తెలుగు|Telugu|Language/ }).length).toBeGreaterThan(0);
  });

  it('never fetches or shows a withheld (safety-blocked) page — a neutral tile instead', async () => {
    const doc = drawnDoc((d) => {
      d.pages[0].render.asset = { path: 'u/blocked.png', source: 'generated', at: 0, safety: { assessed: 'X', at: 1 } };
    });
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="page" initialPage={1} />);
    expect(shownKeys()).toEqual(['pg_1']);
    expect(await screen.findByRole('img', { name: 'Image withheld' })).toBeInTheDocument();
    expect(document.querySelector('img[src*="blocked"]')).toBeNull();
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([u]) => String(u).includes('blocked'))).toBe(false);
  });

  it('shows the rating badge, and Report only when the host offers it (never for the owner)', () => {
    const onReport = vi.fn();
    const { unmount } = render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" rating="PG" />);
    expect(screen.getByRole('img', { name: 'Rated PG' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByRole('menuitem', { name: 'Report this comic' })).toBeNull();
    unmount();
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" initialPage={2} onReport={onReport} />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Report this comic' }));
    expect(onReport).toHaveBeenCalledWith(2);
  });

  it('downloads a PDF only when allowed, from the images it already shows (withheld excluded)', async () => {
    pdfMock.exportComicPdf.mockResolvedValue({ fileName: 'x.pdf', pages: 7, failed: [], skipped: [] });
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" allowDownload />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download (PDF)' }));
    await waitFor(() => expect(screen.getByText('Downloaded the PDF.')).toBeInTheDocument());
    const urlFor = pdfMock.exportComicPdf.mock.calls[0][1] as (a: unknown) => string | undefined;
    expect(urlFor({ path: 'u/bad.png', source: 'generated', at: 0, safety: { assessed: 'X', at: 1 } })).toBeUndefined();
    expect(urlFor({ path: 'u/p1.png', source: 'generated', at: 0 })).toBe('https://cdn.test/u/p1.png');
  });

  it('shows the export notice with the done line, and a failure calmly (never a raw error)', async () => {
    pdfMock.exportComicPdf.mockResolvedValueOnce({ fileName: 'x.pdf', pages: 7, failed: [], skipped: [], notice: 'Some lettering used a fallback font.' });
    const doc = drawnDoc();
    const { unmount } = render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="page" allowDownload />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download (PDF)' }));
    await waitFor(() => expect(screen.getByText('Downloaded the PDF. Some lettering used a fallback font.')).toBeInTheDocument());
    // The source doc goes to the export (it localizes the edition itself and names the file by language).
    expect(pdfMock.exportComicPdf.mock.calls[0][0]).toBe(doc);
    unmount();
    pdfMock.exportComicPdf.mockRejectedValueOnce(new TypeError("Cannot read properties of undefined (reading 'w')"));
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" allowDownload />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download (PDF)' }));
    await waitFor(() => expect(screen.getByText('Couldn’t make the PDF. Please try again.')).toBeInTheDocument());
    expect(screen.queryByText(/Cannot read properties/)).toBeNull();
  });

  it('a host download (the share-link embed) also replaces the immersive reader’s built-in PDF', async () => {
    vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const onDownload = vi.fn(async () => 'Downloaded the PDF (Hindi).');
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" immersiveEntry onDownload={onDownload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    const dialog = screen.getByTestId('immersive-reader');
    await act(async () => {
      fireEvent.click(within(dialog).getAllByRole('button', { name: 'Download' })[0]);
    });
    expect(onDownload).toHaveBeenCalledTimes(1);
    expect(pdfMock.exportComicPdf).not.toHaveBeenCalled();
    expect(await within(dialog).findByText('Downloaded the PDF (Hindi).')).toBeInTheDocument();
  });

  it('readerDownload: offered in the full-screen reader and on the End card, never as a second entry in the ⋯ menu', async () => {
    vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    const readerDownload = vi.fn(async () => 'Downloaded the PDF.');
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" immersiveEntry endCard={{}} readerDownload={readerDownload} />);
    // The host's header carries Download: nothing here duplicates it.
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByRole('menuitem', { name: /Download/ })).toBeNull();
    press('Escape');
    press('End');
    expect(within(screen.getByTestId('end-card')).getByRole('button', { name: /Download/ })).toBeInTheDocument();
    press('Home');
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    const dialog = screen.getByTestId('immersive-reader');
    await act(async () => {
      fireEvent.click(within(dialog).getAllByRole('button', { name: 'Download' })[0]);
    });
    expect(readerDownload).toHaveBeenCalledTimes(1);
    expect(pdfMock.exportComicPdf).not.toHaveBeenCalled();
  });

  it('inline, a host download runs once per tap; its own notice is the one on screen, a throw reads calmly', async () => {
    let finish!: (v: string) => void;
    const onDownload = vi.fn(() => new Promise<string>((r) => (finish = r)));
    const { unmount } = render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" onDownload={onDownload} />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download (PDF)' }));
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Preparing…' }));
    expect(onDownload).toHaveBeenCalledTimes(1);
    await act(async () => finish('Downloaded the PDF (Hindi).'));
    expect(screen.queryByText('Downloaded the PDF (Hindi).')).toBeNull();
    expect(pdfMock.exportComicPdf).not.toHaveBeenCalled();
    unmount();
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" onDownload={() => Promise.reject(new Error('NetworkError when attempting to fetch resource.'))} />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download (PDF)' }));
    await waitFor(() => expect(screen.getByText('Couldn’t make the PDF. Please try again.')).toBeInTheDocument());
    expect(screen.queryByText(/NetworkError/)).toBeNull();
  });

  it('the reader menu lets a long download label wrap (the edition stays readable at 320 px)', () => {
    const label = 'Download page images (.zip) (Telugu)';
    render(<ReaderMenu label="More" items={[{ id: 'zip', label, icon: <span aria-hidden>z</span>, onSelect: () => undefined }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const text = screen.getByText(label);
    expect(text.className).not.toMatch(/\btruncate\b/);
    expect(text.className).toMatch(/whitespace-normal/);
    expect(text.className).toMatch(/\[overflow-wrap:anywhere\]/);
    expect(screen.getByRole('menuitem', { name: label })).toBeInTheDocument();
  });

  it('closes with the End card when the host gives one', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" endCard={{ browseLibraryHref: '/library', makeLikeThisHref: '/#register' }} />);
    press('End');
    expect(screen.getByTestId('end-card')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'The End' })).toHaveFocus();
    // The host's actions pass through unchanged: the Library link is the one filled action, register interest sits beside it.
    expect(screen.getByRole('link', { name: 'Browse the Library' })).toHaveAttribute('data-primary');
    expect(screen.getByRole('link', { name: 'Make comics like this' })).toHaveAttribute('href', '/#register');
    fireEvent.click(screen.getByRole('button', { name: /Read again/ }));
    expect(shownKeys()).toEqual(['cover']);
  });

  it('a tap on the End card’s Up next cover (in the turn-back third) opens it and never turns the page back', () => {
    render(
      <FormFactorProvider value={formFactorFor({ w: 360, h: 740, coarse: true })}>
        <ComicReaderView
          doc={drawnDoc()}
          urlFor={fakeUrlFor}
          initialMode="page"
          endCard={{ upNext: { href: '/c/brick-bridge', title: 'Brick Bridge', coverUrl: 'https://media.example.test/pub/brick-bridge/cover-w480.webp' } }}
        />
      </FormFactorProvider>
    );
    press('End');
    const atEnd = shownKeys();
    const stage = screen.getByTestId('reader-stage');
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 740, right: 360, bottom: 740, x: 0, y: 0, toJSON: () => ({}) });
    const cover = screen.getByTestId('end-card').querySelector('[data-part="up-next"] img') as HTMLElement;
    // x = 60 of 360: inside the left 30%, which turns back in a left-to-right book.
    fireEvent.pointerDown(cover, { clientX: 60, clientY: 300, pointerType: 'touch' });
    fireEvent.pointerUp(cover, { clientX: 60, clientY: 300, pointerType: 'touch' });
    expect(shownKeys()).toEqual(atEnd);
    expect(screen.getByTestId('end-card')).toBeInTheDocument();
    // The tap belongs to the Read next link instead: the cover sits inside a copy of it.
    expect(cover.closest('a')).toHaveAttribute('href', '/c/brick-bridge');
  });

  it('auto-hides its chrome while reading and brings it back on a center tap', () => {
    vi.useFakeTimers();
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" chrome="auto-hide" />);
    const toolbar = screen.getByTestId('reader-toolbar');
    expect(toolbar).toHaveAttribute('data-shown', 'true');
    act(() => {
      vi.advanceTimersByTime(2600);
    });
    expect(toolbar).toHaveAttribute('data-shown', 'false');
    const stage = screen.getByTestId('reader-stage');
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 700, right: 1000, bottom: 700, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(stage, { clientX: 500, clientY: 300, pointerType: 'touch' });
    fireEvent.pointerUp(stage, { clientX: 500, clientY: 300, pointerType: 'touch' });
    expect(toolbar).toHaveAttribute('data-shown', 'true');
  });

  it('pinch-zooms the page (TouchCanvas), but never in scroll mode', () => {
    const { unmount } = render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    expect(screen.getByRole('group', { name: 'Zoomable page' })).toBeInTheDocument();
    unmount();
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="scroll" />);
    expect(screen.queryByRole('group', { name: 'Zoomable page' })).toBeNull();
  });

  it('pauses swipes while zoomed (a drag pans), but an arrow key or toolbar button still turns and snaps back to fit', () => {
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    const canvas = screen.getByRole('group', { name: 'Zoomable page' });
    // Trackpad pinch (ctrl+wheel) zooms in.
    fireEvent.wheel(canvas, { ctrlKey: true, deltaY: -300, clientX: 10, clientY: 10 });
    expect(Number(canvas.getAttribute('data-zoom'))).toBeGreaterThan(1.05);
    const stage = screen.getByTestId('reader-stage');
    fireEvent.pointerDown(stage, { clientX: 300, clientY: 100, pointerType: 'touch' });
    fireEvent.pointerUp(stage, { clientX: 150, clientY: 110, pointerType: 'touch' });
    expect(shownKeys()).toEqual(['cover']);
    // An explicit control is never dead: it turns, and the new page opens at fit.
    press('ArrowRight');
    expect(shownKeys()).toEqual(['pg_1']);
    expect(screen.getByRole('group', { name: 'Zoomable page' })).toHaveAttribute('data-zoom', '1.00');
    fireEvent.wheel(screen.getByRole('group', { name: 'Zoomable page' }), { ctrlKey: true, deltaY: -300, clientX: 10, clientY: 10 });
    const next = screen.getByTestId('reader-counter').parentElement!.querySelectorAll('button')[1];
    fireEvent.click(next);
    expect(shownKeys()).toEqual(['pg_2']);
  });

  it('never puts invisible tap buttons on touch screens (mouse-only side zones)', () => {
    const { unmount } = render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    expect(document.querySelectorAll('[data-zone]')).toHaveLength(2);
    unmount();
    render(
      <FormFactorProvider value={formFactorFor({ w: 1024, h: 768, coarse: true })}>
        <ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />
      </FormFactorProvider>
    );
    expect(document.querySelector('[data-zone]')).toBeNull();
    // The outer thirds still turn by tap, through the stage itself.
    const stage = screen.getByTestId('reader-stage');
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 700, right: 1000, bottom: 700, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(stage, { clientX: 900, clientY: 300, pointerType: 'touch' });
    fireEvent.pointerUp(stage, { clientX: 900, clientY: 300, pointerType: 'touch' });
    expect(shownKeys()).toEqual(['pg_1']);
  });

  it('opens the immersive reader at the current page and comes back to where it ended', () => {
    const onImmersiveChange = vi.fn();
    vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" initialPage={2} immersiveEntry onImmersiveChange={onImmersiveChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
    const dialog = screen.getByTestId('immersive-reader');
    expect(dialog).toHaveAttribute('role', 'dialog');
    expect(onImmersiveChange).toHaveBeenLastCalledWith(true);
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    fireEvent.click(screen.getAllByRole('button', { name: /^Close/ })[0]);
    expect(screen.queryByTestId('immersive-reader')).toBeNull();
    expect(onImmersiveChange).toHaveBeenLastCalledWith(false);
  });
});

// Device-matrix follow-ups (ui-findings 2026-10-29, P2-READER-PUBLIC / P2-BOARD): on a dual-screen
// foldable the zoomable page straddled the hinge; in a split pane the stage ran into the home-indicator
// inset; the phone-landscape (fit-to-width) scroller had no keyboard access; the toolbar wrapped to two
// rows in a 99 px tall landscape pane.
describe('ComicReaderView on devices', () => {
  const segments = (w: number, h: number) => {
    const rect = (x: number, width: number) => ({ x, y: 0, left: x, top: 0, width, height: h, right: x + width, bottom: h, toJSON: () => ({}) }) as DOMRectReadOnly;
    return { count: 2 as const, axis: 'horizontal' as const, rects: [rect(0, w / 2), rect(w / 2, w / 2)], hinge: { start: w / 2, end: w / 2 } };
  };
  const size = (w: number, h: number) => {
    Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
  };
  const paneOf = (el: HTMLElement) => el.closest('[data-pane]')!.getAttribute('style') || '';

  it('dual-screen spread: each page sits in its own segment with its own zoomable canvas; nothing spans the fold', () => {
    size(882, 1104);
    render(
      <FormFactorProvider value={formFactorFor({ w: 882, h: 1104, coarse: true, segments: segments(882, 1104) })}>
        <ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} />
      </FormFactorProvider>
    );
    expect(reader()).toHaveAttribute('data-layout', 'spread');
    // The cover alone on the right: no canvas is rendered for the empty left side.
    expect(screen.queryByRole('group', { name: 'Zoomable page' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Zoomable left page' })).toBeNull();
    expect(paneOf(screen.getByRole('group', { name: 'Zoomable right page' }))).toMatch(/left: 441px/);
    press('ArrowRight');
    expect(shownKeys()).toEqual(['pg_1']);
    const left = screen.getByRole('group', { name: 'Zoomable left page' });
    expect(paneOf(left)).toMatch(/width: 441px/);
    expect(paneOf(left)).toMatch(/left: 0px/);
    expect(paneOf(screen.getByRole('group', { name: 'Zoomable right page' }))).toMatch(/left: 441px/);
  });

  it('dual-screen, one page at a time: the page lays on the recto segment, never across the fold', () => {
    size(882, 1104);
    render(
      <FormFactorProvider value={formFactorFor({ w: 882, h: 1104, coarse: true, segments: segments(882, 1104) })}>
        <ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />
      </FormFactorProvider>
    );
    expect(reader()).toHaveAttribute('data-layout', 'single');
    const pane = paneOf(screen.getByRole('group', { name: 'Zoomable page' }));
    expect(pane).toMatch(/left: 441px/);
    expect(pane).toMatch(/width: 441px/);
  });

  it('phone landscape: the fit-to-width page scroller is keyboard-focusable (a named region)', () => {
    size(734, 343);
    const { unmount } = render(
      <FormFactorProvider value={formFactorFor({ w: 734, h: 343, coarse: true })}>
        <ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />
      </FormFactorProvider>
    );
    const box = screen.getByTestId('reader-stage-box');
    expect(box.className).toContain('overflow-y-auto');
    // The page inside the scroller is the focusable content (the box itself can be ~40 px tall in a
    // landscape studio pane; the page is always ≥ 44 px).
    const page = within(box).getByTestId('reader-page-scroller');
    expect(page).toHaveAttribute('tabindex', '0');
    expect(page).toHaveAttribute('role', 'region');
    expect(page.getAttribute('aria-label')).toBeTruthy();
    expect(page).toContainElement(screen.getByTestId('reader-book'));
    unmount();
    size(1280, 800);
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    expect(screen.getByTestId('reader-stage-box')).not.toHaveAttribute('tabindex');
    expect(screen.queryByTestId('reader-page-scroller')).toBeNull();
  });

  it('pads the stage by the bottom safe area only when the reader ends at the viewport bottom', () => {
    size(1280, 800);
    const rect = (flush: boolean) => ({ x: 0, y: 0, left: 0, top: 0, width: 1280, height: 800, right: 1280, bottom: flush ? 800 : 0, toJSON: () => ({}) }) as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return rect(this.dataset?.testid === 'comic-reader');
    });
    const { unmount } = render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    expect(screen.getByTestId('reader-stage').style.paddingBottom).toBe('var(--sa-bottom-eff, 0px)');
    unmount();
    spy.mockImplementation(() => rect(false));
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    expect(screen.getByTestId('reader-stage').style.paddingBottom).toBe('');
  });

  it('fullscreenControl={false} leaves the browser full-screen button out (the host has its own)', () => {
    size(1280, 800);
    const { unmount } = render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" fullscreenControl={false} />);
    expect(screen.queryByRole('button', { name: 'Full screen' })).toBeNull();
    unmount();
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
  });

  it('both full-screen entries carry data-action="read", the one full-screen home in the view (declutter C2; DC-1 #4)', () => {
    size(1280, 800);
    const { unmount } = render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" immersiveEntry />);
    expect(screen.getByRole('button', { name: 'Full screen' })).toHaveAttribute('data-action', 'read');
    expect(document.querySelectorAll('[data-action="read"]')).toHaveLength(1);
    unmount();
    render(<ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />);
    expect(screen.getByRole('button', { name: 'Full screen' })).toHaveAttribute('data-action', 'read');
    expect(document.querySelectorAll('[data-action="read"]')).toHaveLength(1);
  });

  it('compact height: one toolbar row — segment labels go icon-only (still named) and the row never wraps', () => {
    size(734, 343);
    render(
      <FormFactorProvider value={formFactorFor({ w: 734, h: 343, coarse: true })}>
        <ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" />
      </FormFactorProvider>
    );
    const toolbar = screen.getByTestId('reader-toolbar');
    expect(toolbar.className).toContain('flex-nowrap');
    expect(toolbar.className).not.toContain('flex-wrap');
    const scroll = within(toolbar).getByRole('radio', { name: 'Scroll' });
    expect(scroll.querySelector('.sr-only')).toHaveTextContent('Scroll');
  });

  // Review 2026-10-29 (iPhone 15 landscape, 734×343): with rtl the row was already full, so an edition's
  // picker was squeezed to ~0 px; an RTL, rated, partly translated edition needed ~700 px of a 616 px row.
  const teluguDraft = (rtl: boolean) =>
    drawnDoc((d) => {
      if (rtl) d.format.readingDirection = 'rtl';
      const line = d.pages[0].panels[0].lines[0];
      d.i18n = {
        editions: { te: { lang: 'te', lines: { [line.id]: { text: 'తెలుగు వాక్యం', status: 'edited', sourceHash: 'x' } }, balloons: {}, register: 'neutral' } as never },
        glossary: []
      };
    });
  const teluguSlot = { current: 'te', options: [{ code: 'en', label: 'English', status: 'ready' as const }, { code: 'te', label: 'Telugu', native: 'తెలుగు', status: 'ready' as const }], onChange: () => undefined };

  it('compact height: the RTL and untranslated chips are read out, not drawn; the leading controls scroll sideways, the trailing group never shrinks', () => {
    size(734, 343);
    const { unmount } = render(
      <FormFactorProvider value={formFactorFor({ w: 734, h: 343, coarse: true })}>
        <ComicReaderView doc={teluguDraft(true)} urlFor={fakeUrlFor} initialMode="page" rating="PG" language={teluguSlot} allowDownload />
      </FormFactorProvider>
    );
    const toolbar = screen.getByTestId('reader-toolbar');
    // (The chrome speaks the edition's language here, so the chips are found by their test ids.)
    expect(within(toolbar).getByTestId('reader-rtl-chip')).toHaveClass('sr-only');
    expect(within(toolbar).getByTestId('reader-rtl-chip').textContent).toBeTruthy();
    expect(within(toolbar).getByTestId('reader-fallback-chip')).toHaveClass('sr-only');
    // Only the leading part scrolls (its items never shrink): the ⋯ menu and the language picker sit in
    // the trailing group, outside any scroller, so their popovers are never clipped.
    const lead = within(toolbar).getByTestId('reader-toolbar-lead');
    expect(lead.className).toMatch(/\boverflow-x-auto\b/);
    expect(lead.className).toContain('[&>*]:shrink-0');
    expect(lead).toContainElement(within(toolbar).getByRole('radiogroup', { name: 'Reading mode' }));
    // The arrows and the counter are pinned beside the lead, never under its fade (320 px: Next reads as enabled).
    const nav = within(toolbar).getByTestId('reader-page-nav');
    expect(lead).not.toContainElement(nav);
    expect(nav).toContainElement(within(toolbar).getByTestId('reader-counter'));
    expect(nav.className).toMatch(/\bshrink-0\b/);
    const actions = within(toolbar).getByTestId('reader-toolbar-actions');
    expect(actions.className).toMatch(/\bshrink-0\b/);
    expect(actions).toContainElement(within(toolbar).getByRole('button', { name: 'More' }));
    expect(toolbar.className).not.toMatch(/overflow-(x-)?auto/);
    unmount();
    const english = render(
      <FormFactorProvider value={formFactorFor({ w: 734, h: 343, coarse: true })}>
        <ComicReaderView doc={drawnDoc((d) => (d.format.readingDirection = 'rtl'))} urlFor={fakeUrlFor} initialMode="page" />
      </FormFactorProvider>
    );
    expect(screen.getByText('Reads right to left')).toHaveClass('sr-only');
    english.unmount();
    // Regular heights: the chips are drawn and the row wraps as before (the lead adds no box).
    size(1280, 800);
    render(<ComicReaderView doc={teluguDraft(true)} urlFor={fakeUrlFor} initialMode="page" language={teluguSlot} />);
    expect(screen.getByTestId('reader-rtl-chip')).not.toHaveClass('sr-only');
    expect(screen.getByTestId('reader-fallback-chip')).not.toHaveClass('sr-only');
    expect(screen.getByTestId('reader-toolbar-lead')).toHaveClass('contents');
  });

  it('phone-narrow (under 400 px) the pinned arrows always fit: a bare counter, Share in More, and Full screen too when four controls would trail', () => {
    const embedLink = <a href="/c/qa">Open on DreamStream</a>;
    const share = vi.fn();
    const open = (w: number, extra: { language?: typeof teluguSlot } = {}) => {
      size(w, 740);
      return render(
        <FormFactorProvider value={formFactorFor({ w, h: 740, coarse: true })}>
          <ComicReaderView doc={extra.language ? teluguDraft(false) : drawnDoc()} urlFor={fakeUrlFor} initialMode="page" onShare={share} toolbarExtra={embedLink} immersiveEntry {...extra} />
        </FormFactorProvider>
      );
    };
    const menuNames = () => {
      fireEvent.click(within(screen.getByTestId('reader-toolbar-actions')).getByRole('button', { name: 'More' }));
      const names = within(screen.getByRole('menu', { name: 'More' })).getAllByRole('menuitem').map((b) => b.textContent);
      fireEvent.click(within(screen.getByTestId('reader-toolbar-actions')).getByRole('button', { name: 'More' }));
      return names;
    };
    // An embed at 360: the counter shows just the page's number, or its name (the whole label is still read out); Share
    // moves into More.
    const embed = open(360);
    const counter = screen.getByTestId('reader-counter');
    expect(counter.querySelector('[aria-hidden]')?.textContent).toBe('Cover');
    expect(counter.querySelector('.sr-only')?.textContent).toMatch(/^Cover · 1\/\d+$/);
    expect(counter.className).not.toMatch(/min-w-/);
    const actions = screen.getByTestId('reader-toolbar-actions');
    expect(within(actions).queryByRole('button', { name: 'Share' })).toBeNull();
    expect(within(actions).getByRole('button', { name: 'Full screen' })).toHaveAttribute('data-action', 'read');
    expect(menuNames()).toContain('Share');
    fireEvent.click(within(actions).getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }));
    expect(share).toHaveBeenCalledTimes(1);
    embed.unmount();
    // The number is the one printed on the page, never the place among the views (the cover is a view too).
    size(360, 740);
    const onPage = render(
      <FormFactorProvider value={formFactorFor({ w: 360, h: 740, coarse: true })}>
        <ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" initialPage={5} />
      </FormFactorProvider>
    );
    expect(screen.getByTestId('reader-counter').querySelector('[aria-hidden]')?.textContent).toMatch(/^5\/\d+$/);
    onPage.unmount();
    // A translated embed at 320: link, language, More and Full screen would not fit beside the arrows: Full screen
    // joins the menu (still one tap away), and the language picker keeps its place.
    const translated = open(320, { language: teluguSlot });
    const row = screen.getByTestId('reader-toolbar-actions');
    expect(within(row).queryByRole('button', { name: /Full screen/ })).toBeNull();
    expect(within(row).getByRole('button', { name: /^Read in: / })).toBeInTheDocument();
    expect(within(row).getAllByRole('button').length).toBe(2);
    translated.unmount();
    // A wider box keeps every control on the row and the counter whole.
    open(600);
    expect(within(screen.getByTestId('reader-toolbar-actions')).getByRole('button', { name: 'Share' })).toBeInTheDocument();
    expect(screen.getByTestId('reader-counter').textContent).toMatch(/^Cover · 1\/\d+$/);
  });

  it('the sideways-scrolling lead fades the edge that has more', () => {
    size(734, 343);
    render(
      <FormFactorProvider value={formFactorFor({ w: 734, h: 343, coarse: true })}>
        <ComicReaderView doc={teluguDraft(false)} urlFor={fakeUrlFor} initialMode="page" />
      </FormFactorProvider>
    );
    const lead = screen.getByTestId('reader-toolbar-lead');
    expect(lead.className).not.toContain('mask-image');
    Object.defineProperty(lead, 'scrollWidth', { value: 400, configurable: true });
    Object.defineProperty(lead, 'clientWidth', { value: 200, configurable: true });
    fireEvent.scroll(lead);
    expect(lead.className).toContain('[mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)]');
    lead.scrollLeft = 200;
    fireEvent.scroll(lead);
    expect(lead.className).toContain('[mask-image:linear-gradient(to_right,transparent,black_20px)]');
  });

  it('host notices float over the page area below the toolbar; at a compact height the reader’s own join them', () => {
    size(734, 343);
    render(
      <FormFactorProvider value={formFactorFor({ w: 734, h: 343, coarse: true })}>
        <ComicReaderView doc={drawnDoc()} urlFor={fakeUrlFor} initialMode="page" initialPage={9} overlay={<p role="status">Print view ready.</p>} />
      </FormFactorProvider>
    );
    const overlay = screen.getByTestId('reader-overlay');
    expect(overlay.className).toMatch(/\babsolute\b/);
    expect(overlay).toContainElement(screen.getByText('Print view ready.'));
    // The reader's own note (an undrawn deep link) is in the overlay too, not stacked under the toolbar.
    expect(overlay).toContainElement(screen.getByText(/Page 9 isn’t drawn yet/));
    // The toolbar stays the first row of the reader; nothing sits between it and the page.
    const root = reader();
    expect(root.firstElementChild).toBe(screen.getByTestId('reader-toolbar'));
    expect(screen.getByTestId('reader-toolbar').nextElementSibling).toBe(screen.getByTestId('reader-stage'));
  });

  it('a cover and pages still loading are still paper, never a shimmer (the reader animates transform and opacity only)', async () => {
    const hanging: ((r: Response) => void)[] = [];
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => hanging.push(r))));
    try {
      // Scroll mode draws every page at once (ScrollPage): the cover and the pages are all waiting for a link.
      render(<ComicReaderView doc={drawnDoc()} urlFor={() => undefined} initialMode="scroll" />);
      const loading = await screen.findByRole('img', { name: 'Loading cover' });
      expect(loading.className).not.toContain('studio-shimmer');
      expect(loading.getAttribute('style')).toContain('var(--ds-reader-paper-back)');
      expect(screen.getAllByRole('img', { name: 'Loading page image' }).length).toBeGreaterThan(0);
      expect(reader().querySelector('.studio-shimmer')).toBeNull();
    } finally {
      pageImageCache.clear();
      for (const r of hanging.splice(0)) r(new Response(null, { status: 404 }));
    }
  });
});

// Handmade Books' "Their page" and a cover's own description, inside an edition (Fixes A reader languages × Handmade Books).
describe('ComicReaderView in an edition: "Their page" and the cover', () => {
  const edition = (lang: string, mutate?: (d: ComicDoc) => void) =>
    drawnDoc((d) => {
      const line = d.pages[0].panels[0].lines[0];
      d.i18n = { editions: { [lang]: { lang, lines: { [line.id]: { text: '…', status: 'edited', sourceHash: 'x' } }, balloons: {}, register: 'neutral' } as never }, glossary: [] };
      mutate?.(d);
    });
  const slotOf = (lang: string) => ({ current: lang, options: [{ code: 'en', label: 'English', status: 'ready' as const }, { code: lang, label: lang, status: 'ready' as const }], onChange: () => undefined });
  const hands = (doc: ComicDoc) => ({ [doc.pages[1].id]: ['u/hand-2.webp'], [doc.pages[2].id]: ['u/hand-3.webp'] });

  it('Arabic edition: the toggle, sheet, back button and handwriting stay English, and the handwriting keeps the spread\'s sides', () => {
    const doc = edition('ar');
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="spread" initialPage={2} language={slotOf('ar')} theirPages={hands(doc)} />);
    // A left-to-right book: page 2 on the left, page 3 on the right.
    expect(shownKeys()).toEqual(['pg_2', 'pg_3']);
    expect(screen.getAllByTestId('reader-page').map((p) => p.getAttribute('data-side'))).toEqual(['left', 'right']);
    fireEvent.click(screen.getByRole('button', { name: 'Their page' }));
    const sheet = screen.getByRole('dialog', { name: 'Their page: the handwritten page this page came from' });
    // The sheet is the app's words: it never takes the edition's lang or direction.
    expect(sheet).not.toHaveAttribute('lang');
    expect(sheet.closest('[dir="rtl"]')).toBeNull();
    expect(within(sheet).getByText('Their page')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Back to the comic page' })).toHaveFocus();
    // The images run left to right like the spread, in reading order.
    const grid = within(sheet).getByTestId('reader-their-page-images');
    expect(grid).toHaveAttribute('dir', 'ltr');
    const imgs = within(grid).getAllByRole('img');
    expect(imgs.map((img) => img.getAttribute('src') || '')).toEqual([expect.stringContaining('hand-2'), expect.stringContaining('hand-3')]);
    expect(imgs.map((img) => img.getAttribute('alt'))).toEqual(['The handwritten page 1 of 2', 'The handwritten page 2 of 2']);
  });

  it('a right-to-left book: the handwriting runs right to left like its spread (page 2 on the right), under an English chrome', () => {
    const doc = drawnDoc((d) => (d.format.readingDirection = 'rtl'));
    render(<ComicReaderView doc={doc} urlFor={fakeUrlFor} initialMode="spread" initialPage={2} theirPages={hands(doc)} />);
    // Screen order (left → right): page 3, page 2.
    expect(shownKeys()).toEqual(['pg_3', 'pg_2']);
    fireEvent.click(screen.getByRole('button', { name: 'Their page' }));
    const sheet = screen.getByRole('dialog', { name: 'Their page: the handwritten page this page came from' });
    expect(sheet.closest('[dir="rtl"]')).toBeNull();
    const grid = within(sheet).getByTestId('reader-their-page-images');
    expect(grid).toHaveAttribute('dir', 'rtl');
    expect(within(grid).getAllByRole('img').map((img) => img.getAttribute('alt'))).toEqual(['The handwritten page 1 of 2', 'The handwritten page 2 of 2']);
    expect(within(grid).getAllByRole('img')[0].getAttribute('src')).toContain('hand-2');
  });

  it('Hindi: a handmade cover\'s English description says en in page and scroll modes; without one the cover is named in English', async () => {
    const alt = 'The original hand-drawn cover: two people, a car and a flag.';
    const { unmount } = render(<ComicReaderView doc={edition('hi', (d) => (d.cover.readerAlt = alt))} urlFor={fakeUrlFor} initialMode="page" language={slotOf('hi')} />);
    expect(await screen.findByRole('img', { name: alt })).toHaveAttribute('lang', 'en');
    unmount();
    const scroll = render(<ComicReaderView doc={edition('hi', (d) => (d.cover.readerAlt = alt))} urlFor={fakeUrlFor} initialMode="scroll" language={slotOf('hi')} />);
    expect(await screen.findByRole('img', { name: alt })).toHaveAttribute('lang', 'en');
    scroll.unmount();
    render(<ComicReaderView doc={edition('hi')} urlFor={fakeUrlFor} initialMode="page" language={slotOf('hi')} />);
    const named = await screen.findByRole('img', { name: 'Cover of The Saffron Thief' });
    expect(named).not.toHaveAttribute('lang');
  });
});
