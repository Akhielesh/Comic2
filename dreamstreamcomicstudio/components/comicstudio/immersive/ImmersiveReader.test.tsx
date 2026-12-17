// Immersive reader integration (reader.md §15, jsdom): the cover intro (skippable by key, once per
// session), turns (instant under reduced motion), the End card taking focus, Guided View by `G` with
// "Panel 1 of 3" announced, deep links (?p=3 and an undrawn page), the Escape cascade, the transcript
// with aria-hidden lettering, settings, and closing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { fakeUrlFor, makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import type { ComicDoc } from '../../../shared/comic/doc';
import { ImmersiveReader, pdfDownloadFailedNote, pdfDownloadNote, readerExportOptions } from './ImmersiveReader';
import { ExportError } from '../export/errors';
import { pageImageCache } from './pageImageCache';
import { LANG_KEY, writePosition } from './readerPrefs';
import { IOS_FULLSCREEN_NOTE, resetIosFullscreenNoteForTests } from '../../../services/fullscreen';
import type { ReaderLanguageSlot } from '../i18n/ReaderLanguagePicker';

const pdfMock = vi.hoisted(() => ({ exportComicPdf: vi.fn() }));
vi.mock('../export/pdfExport', () => pdfMock);

const drawnDoc = (): ComicDoc =>
  makeSampleDoc((d) => {
    d.cover.render = { status: 'ready', history: [], asset: { path: 'u/cover.png', source: 'generated', at: 0, w: 1000, h: 1500 } };
    d.pages.forEach((p, i) => {
      p.render = { status: 'ready', history: [], asset: { path: `u/p${i + 1}.png`, source: 'generated', at: 0, w: 1000, h: 1500 } };
    });
  });

/** A comic whose creator picked the paper turn (a stored 'paper' alone is the old default, which flips). */
const paperDoc = (): ComicDoc => {
  const doc = drawnDoc();
  doc.reader = { ...doc.reader, turn: 'paper', turnChosen: true };
  return doc;
};

let reduce = false;
const realMatchMedia = window.matchMedia;
const setViewport = (w: number, h: number) => {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
};

beforeEach(() => {
  reduce = false;
  pdfMock.exportComicPdf.mockReset();
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduce : query.includes('hover: hover') || query.includes('any-pointer: fine'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  setViewport(390, 844);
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
const press = (key: string, init: Partial<KeyboardEvent> = {}) => fireEvent.keyDown(root(), { key, ...init });
const counter = () => screen.getByTestId('reader-hud-counter').textContent;

describe('ImmersiveReader', () => {
  it('opens as a modal dialog with the cover intro, skippable by a key (once per session)', () => {
    const onExit = vi.fn();
    const { unmount } = render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro onExit={onExit} />);
    expect(root()).toHaveAttribute('role', 'dialog');
    expect(root()).toHaveAttribute('aria-modal', 'true');
    expect(root()).toHaveAttribute('aria-label', 'Reading The Saffron Thief');
    expect(root().dataset.phase).toBe('intro');
    expect(screen.getByTestId('cover-intro')).toHaveAccessibleName('Open The Saffron Thief');
    press('ArrowRight');
    expect(root().dataset.phase).toBe('reading');
    unmount();
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro onExit={onExit} />);
    expect(root().dataset.phase).toBe('reading');
  });

  it('the premiere (fn-premiere) plays the cover intro once more and ends on the owner’s steps; Read again goes to the cover', () => {
    const doc = drawnDoc();
    const { unmount } = render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro onExit={() => undefined} />);
    press('ArrowRight');
    unmount();
    // This session already saw the intro: a premiere plays it anyway.
    const steps = vi.fn(({ readAgain }: { readAgain(): void }) => (
      <button type="button" onClick={readAgain}>
        Owner read again
      </button>
    ));
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro premiere={{ steps }} onExit={() => undefined} />);
    expect(root().dataset.phase).toBe('intro');
    press('ArrowRight');
    press('End');
    const end = screen.getByTestId('end-card');
    expect(within(end).queryByRole('button', { name: /^Share/ })).toBeNull();
    fireEvent.click(within(end).getByRole('button', { name: 'Owner read again' }));
    expect(counter()).toBe('Cover');
  });

  it('turns pages with the keyboard (instant crossfade under reduced motion) and lands on the End card with focus', async () => {
    reduce = true;
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    expect(counter()).toBe('Cover');
    press('ArrowRight');
    expect(counter()).toBe('Page 1 of 6');
    press('ArrowLeft');
    expect(counter()).toBe('Cover');
    press(' ');
    press(' ');
    expect(counter()).toBe('Page 2 of 6');
    press('End');
    expect(counter()).toBe('The End');
    await waitFor(() => expect(document.activeElement).toHaveTextContent('The End'));
    expect(screen.getByRole('button', { name: /Read again/ })).toBeInTheDocument();
    expect(screen.getByTestId('reader-live').textContent).toBe('The End.');
  });

  it('a tap on the End card’s Up next cover (in the turn-back third) never turns the book back', () => {
    reduce = true;
    setViewport(360, 740);
    render(
      <ImmersiveReader
        doc={drawnDoc()}
        urlFor={fakeUrlFor}
        intro={false}
        onExit={() => undefined}
        endCard={{ upNext: { href: '/c/brick-bridge', title: 'Brick Bridge', coverUrl: 'https://media.example.test/pub/brick-bridge/cover-w480.webp' } }}
      />
    );
    press('End');
    expect(counter()).toBe('The End');
    const stage = screen.getByTestId('book-stage');
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 740, right: 360, bottom: 740, x: 0, y: 0, toJSON: () => ({}) });
    const cover = within(stage).getByTestId('end-card').querySelector('[data-part="up-next"] img') as HTMLElement;
    // x = 60 of 360: inside the left 30%, which turns back in a left-to-right book.
    act(() => {
      fireEvent.pointerDown(cover, { clientX: 60, clientY: 400, pointerId: 1, pointerType: 'touch' });
      fireEvent.pointerUp(cover, { clientX: 60, clientY: 400, pointerId: 1, pointerType: 'touch' });
    });
    expect(counter()).toBe('The End');
  });

  it('a right-to-left comic turns forward with ←', () => {
    reduce = true;
    const doc = drawnDoc();
    doc.format = { ...doc.format, readingDirection: 'rtl', kind: 'manga' };
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    press('ArrowLeft');
    expect(counter()).toBe('Page 1 of 6');
  });

  it('keeps normal page navigation when the old Guided shortcuts are used', () => {
    reduce = true;
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    expect(screen.queryByRole('button', { name: /guided|panel by panel/i })).toBeNull();
    press('g');
    press('p');
    expect(counter()).toBe('Page 1 of 6');
    press('ArrowRight');
    expect(counter()).toBe('Page 2 of 6');
  });

  it('deep links: ?p=3 opens page 3; an undrawn page shows the nearest one and says so', () => {
    reduce = true;
    const { unmount } = render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro initialPage={3} onExit={() => undefined} />);
    expect(root().dataset.phase).toBe('reading'); // a deep link skips the intro
    expect(counter()).toBe('Page 3 of 6');
    unmount();
    render(<ImmersiveReader doc={makeSampleDoc()} urlFor={fakeUrlFor} intro={false} initialPage={3} onExit={() => undefined} />);
    // Two of the book's six pages are drawn: the total is still the book's (never "of 2").
    expect(counter()).toBe('Page 1 of 6');
    expect(screen.getByRole('status')).toHaveTextContent('Page 3 isn’t drawn yet — showing page 1.');
  });

  it('double-tapping an unzoomed spread keeps the same pages', () => {
    reduce = true;
    setViewport(1280, 800);
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={2} onExit={() => undefined} />);
    expect(root().dataset.layout).toBe('spread');
    expect(counter()).toBe('Pages 2–3 of 6');
    const stage = screen.getByTestId('book-stage');
    // jsdom has no layout: the stage rect is 0×0, so client coordinates are stage coordinates and every tap
    // reads as a centre tap. The book is centred (x ≈ 139..1141); x = 890 is on the right-hand page.
    const tap = (x: number) => {
      fireEvent.pointerDown(stage, { clientX: x, clientY: 400, pointerId: 1, pointerType: 'touch' });
      fireEvent.pointerUp(stage, { clientX: x, clientY: 400, pointerId: 1, pointerType: 'touch' });
    };
    act(() => {
      tap(890);
      tap(890);
    });
    expect(root().dataset.layout).toBe('spread');
    expect(counter()).toBe('Pages 2–3 of 6');
  });

  it('Escape closes the reader from a normal page', () => {
    reduce = true;
    const onExit = vi.fn();
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={onExit} />);
    press('Escape');
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('"Their page" (the owner’s handmade book) takes the focus, and Escape closes it before the reader', () => {
    reduce = true;
    const onExit = vi.fn();
    const doc = drawnDoc();
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={onExit} theirPages={{ [doc.pages[0].id]: ['u/hand-1.webp'] }} />);
    const toggle = screen.getByTestId('reader-hud-their-page');
    fireEvent.click(toggle);
    const sheet = screen.getByTestId('immersive-their-page');
    expect(sheet).toHaveFocus();
    expect(screen.getByAltText('The handwritten page')).toBeInTheDocument();
    fireEvent.keyDown(sheet, { key: 'Escape' });
    expect(screen.queryByTestId('immersive-their-page')).toBeNull();
    expect(onExit).not.toHaveBeenCalled();
    expect(screen.getByTestId('reader-hud-their-page')).toHaveFocus();
    press('Escape');
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('"Their page" on a spread shows the handwriting of both pages on screen, in reading order', () => {
    reduce = true;
    setViewport(1280, 800);
    const doc = drawnDoc();
    // Pages 2 and 3 came from different handwritten pages; page 4's is not on screen.
    const theirPages = { [doc.pages[1].id]: ['u/hand-2.webp'], [doc.pages[2].id]: ['u/hand-3.webp', 'u/hand-2.webp'], [doc.pages[3].id]: ['u/hand-4.webp'] };
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={2} onExit={() => undefined} theirPages={theirPages} />);
    expect(counter()).toBe('Pages 2–3 of 6');
    fireEvent.click(screen.getByTestId('reader-hud-their-page'));
    const sheet = screen.getByTestId('immersive-their-page');
    const shown = within(sheet).getAllByRole('img').map((img) => img.getAttribute('alt'));
    expect(shown).toEqual(['The handwritten page 1 of 2', 'The handwritten page 2 of 2']);
    const srcs = within(sheet).getAllByRole('img').map((img) => img.getAttribute('src') || '');
    expect(srcs[0]).toContain('hand-2');
    expect(srcs[1]).toContain('hand-3');
    expect(srcs.some((src) => src.includes('hand-4'))).toBe(false);
  });

  it('"Their page" on a spread whose right-hand page alone has handwriting still offers it', () => {
    reduce = true;
    setViewport(1280, 800);
    const doc = drawnDoc();
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={2} onExit={() => undefined} theirPages={{ [doc.pages[2].id]: ['u/hand-3.webp'] }} />);
    expect(counter()).toBe('Pages 2–3 of 6');
    fireEvent.click(screen.getByTestId('reader-hud-their-page'));
    expect(within(screen.getByTestId('immersive-their-page')).getByAltText('The handwritten page')).toBeInTheDocument();
  });

  it('screen readers get an ordered transcript; the lettering layer is aria-hidden', async () => {
    reduce = true;
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    const transcript = screen.getByTestId('reader-transcript');
    expect(transcript).toHaveTextContent('Page 1.');
    expect(transcript).toHaveTextContent('Caption: Old Delhi. Before the heat.');
    expect(transcript).toHaveTextContent('Vendor shouts: “Thief!”');
    await waitFor(() => expect(screen.getAllByTestId('balloon-layer').length).toBeGreaterThan(0));
    for (const layer of screen.getAllByTestId('balloon-layer')) expect(layer).toHaveAttribute('aria-hidden', 'true');
    // The visible page is a labelled group inside the book region.
    expect(screen.getByRole('region', { name: 'The Saffron Thief' })).toBeInTheDocument();
  });

  it('settings persist locally; the close button exits', () => {
    reduce = true;
    const onExit = vi.fn();
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={onExit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reader settings' }));
    const dialog = screen.getByRole('dialog', { name: 'Reader settings' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(screen.getByText('Display and accessibility'));
    fireEvent.click(screen.getByLabelText('Page-turn sound'));
    expect(JSON.parse(window.localStorage.getItem('comicstudio.reader.prefs.v1')!)).toMatchObject({ sound: true });
    expect(screen.getByRole('radio', { name: 'Page turn' })).toBeChecked();
    // The page-turn style: the flip first; a comic that never chose shows its flip as the creator's.
    const style = within(screen.getByRole('group', { name: 'Page turn style' }));
    expect(style.getAllByRole('radio').map((r) => r.closest('label')!.textContent)).toEqual(['Flip', 'Paper', 'Slide', 'Fade']);
    expect(style.getByRole('radio', { name: 'Flip' })).toBeChecked();
    expect(style.getByRole('radio', { name: 'Flip' }).closest('label')).toHaveAttribute('title', expect.stringMatching(/this comic’s own style/));
    // Said on screen too (touch screens show no tooltips) and read with the group.
    const group = screen.getByRole('group', { name: 'Page turn style' });
    expect(group).toHaveAccessibleDescription(/^Flip is this comic’s own style\./);
    fireEvent.click(style.getByRole('radio', { name: 'Paper' }));
    // The reader's own pick carries its mark, so it is never read as #316's mode-switch 'paper'.
    expect(JSON.parse(window.localStorage.getItem('comicstudio.reader.prefs.v1')!)).toMatchObject({ turn: 'paper', turnPicked: true });
    fireEvent.click(screen.getByRole('radio', { name: 'Scroll' }));
    expect(screen.getByRole('radio', { name: 'Scroll' })).toBeChecked();
    expect(screen.queryByRole('group', { name: 'Page turn style' })).toBeNull();
    // Back to turning pages: the style the reader picked stays.
    fireEvent.click(screen.getByRole('radio', { name: 'Page turn' }));
    expect(JSON.parse(window.localStorage.getItem('comicstudio.reader.prefs.v1')!)).toMatchObject({ turn: 'paper' });
    // Picking the creator's own style follows the creator again.
    fireEvent.click(within(screen.getByRole('group', { name: 'Page turn style' })).getByRole('radio', { name: 'Flip' }));
    expect(JSON.parse(window.localStorage.getItem('comicstudio.reader.prefs.v1')!)).toMatchObject({ turn: 'auto' });
    expect(JSON.parse(window.localStorage.getItem('comicstudio.reader.prefs.v1')!)).not.toHaveProperty('turnPicked');
    press('Escape');
    expect(screen.queryByRole('dialog', { name: 'Reader settings' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close reader' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('switches room light on mobile and remembers it when the reader reopens', () => {
    reduce = true;
    const props = { doc: drawnDoc(), urlFor: fakeUrlFor, intro: false, initialPage: 1, onExit: () => undefined };
    const { unmount } = render(<ImmersiveReader {...props} />);
    const position = counter();
    expect(root()).toHaveAttribute('data-reader-room', 'night');
    const settings = screen.getByRole('button', { name: 'Reader settings' });
    fireEvent.click(settings);
    fireEvent.click(screen.getByText('Display and accessibility'));
    const roomLight = within(screen.getByRole('group', { name: 'Room light' }));
    expect(roomLight.getByRole('radio', { name: 'Night' })).toBeChecked();
    fireEvent.click(roomLight.getByRole('radio', { name: 'Day' }));
    expect(roomLight.getByRole('radio', { name: 'Day' })).toBeChecked();
    expect(root()).toHaveAttribute('data-reader-room', 'day');
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute('content', '#ebe8e2');
    expect(counter()).toBe(position);
    unmount();
    render(<ImmersiveReader {...props} />);
    expect(root()).toHaveAttribute('data-reader-room', 'day');
    fireEvent.click(screen.getByRole('button', { name: 'Reader settings' }));
    fireEvent.click(screen.getByText('Display and accessibility'));
    fireEvent.click(screen.getByRole('radio', { name: 'Night' }));
    expect(root()).toHaveAttribute('data-reader-room', 'night');
    expect(counter()).toBe(position);
  });

  it('downloads only when allowed', () => {
    reduce = true;
    setViewport(1280, 800);
    const { unmount } = render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    unmount();
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} allowDownload={false} onExit={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
  });

  it('a withheld (blocked) page never goes into the PDF; the toast counts what was left out', async () => {
    reduce = true;
    setViewport(1280, 800);
    const seen: (string | undefined)[] = [];
    const spy = pdfMock.exportComicPdf.mockImplementation(async (d: ComicDoc, urlFor: (a: unknown) => string | undefined) => {
      for (const p of d.pages) seen.push(urlFor(p.render.asset));
      return { fileName: 'x.pdf', pages: 5, failed: [{ label: 'Page 6', message: 'network' }], skipped: ['Page 2 (image link not ready yet)'] };
    });
    const doc = drawnDoc();
    doc.pages[1].render.asset!.safety = { assessed: 'X', at: 1 };
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(seen[1]).toBeUndefined();
    expect(seen[0]).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/Downloaded 5 pages — 2 couldn’t be included/)).toBeInTheDocument());
  });

  it('a host download (share links: the gated public one) replaces the built-in PDF; its line shows here', async () => {
    reduce = true;
    setViewport(1280, 800);
    let finish!: (note: string) => void;
    const onDownload = vi.fn(() => new Promise<string>((r) => (finish = r)));
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} allowDownload={false} onDownload={onDownload} onExit={() => undefined} />);
    const button = screen.getByRole('button', { name: 'Download' });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button); // a double tap never starts two downloads
    });
    expect(onDownload).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Preparing the PDF…')).toBeInTheDocument();
    await act(async () => finish('Downloaded the PDF (Telugu).'));
    expect(await screen.findByText('Downloaded the PDF (Telugu).')).toBeInTheDocument();
    // The display URLs never feed a download on a share link.
    expect(pdfMock.exportComicPdf).not.toHaveBeenCalled();
  });

  it('the built-in PDF exports the edition being read by name and shows the export notice', async () => {
    reduce = true;
    setViewport(1280, 800);
    const spy = pdfMock.exportComicPdf.mockResolvedValue({ fileName: 'x.pdf', pages: 7, failed: [], skipped: [], notice: 'Some lettering used a fallback font.' });
    const doc = drawnDoc();
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0][0]).toBe(doc);
    expect(spy.mock.calls[0][2]).toEqual({});
    expect(await screen.findByText('Downloaded the PDF. Some lettering used a fallback font.')).toBeInTheDocument();
  });

  it('readerExportOptions names an existing edition only (the source and a missing edition export the doc as is)', () => {
    const doc = drawnDoc();
    doc.i18n = { glossary: [], editions: { te: { lang: 'te', register: 'everyday', lines: {}, balloons: {} } } };
    expect(readerExportOptions(doc, 'te')).toEqual({ lang: 'te' });
    expect(readerExportOptions(doc, 'TE')).toEqual({ lang: 'TE' });
    expect(readerExportOptions(doc, doc.format.language)).toEqual({});
    expect(readerExportOptions(doc, 'hi')).toEqual({});
    expect(readerExportOptions(doc, undefined)).toEqual({});
  });

  it('a failed PDF reads calmly, never as a raw error string', async () => {
    reduce = true;
    setViewport(1280, 800);
    pdfMock.exportComicPdf.mockRejectedValue(new TypeError("Cannot read properties of undefined (reading 'width')"));
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    });
    expect(await screen.findByText('Couldn’t make the PDF. Please try again.')).toBeInTheDocument();
    expect(screen.queryByText(/Cannot read properties/)).toBeNull();
  });

  it('pdfDownloadNote / pdfDownloadFailedNote', () => {
    expect(pdfDownloadNote({ pages: 1, failed: [], skipped: ['Page 2'] })).toBe('Downloaded 1 page — 1 couldn’t be included (not drawn, withheld or didn’t load).');
    expect(pdfDownloadNote({ pages: 3, failed: [], skipped: [], notice: '  Smaller images were used.  ' })).toBe('Downloaded the PDF. Smaller images were used.');
    expect(pdfDownloadFailedNote(new ExportError('This comic is too big for one PDF on this device.', 'too_big'))).toBe('Couldn’t make the PDF. This comic is too big for one PDF on this device.');
    expect(pdfDownloadFailedNote(new Error('boom'))).toBe('Couldn’t make the PDF. Please try again.');
  });

  it('wide screens read in spreads with the cover alone on the right', () => {
    reduce = true;
    setViewport(1280, 800);
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    expect(root().dataset.layout).toBe('spread');
    const cover = document.querySelector('[data-slot="i0"]') as HTMLElement;
    expect(cover.dataset.side).toBe('right');
    act(() => {
      press('ArrowRight');
    });
    expect(counter()).toBe('Page 1 of 6');
    expect((document.querySelector('[data-slot="ep-front"]') as HTMLElement).dataset.visible).toBe('true');
  });

  it('the page flip (a comic that never chose): the new page swings in from the spine, never folds, then lands', async () => {
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    expect(counter()).toBe('Page 1 of 6');
    const page1 = document.querySelector('[data-slot="i1"]') as HTMLElement;
    const page2 = document.querySelector('[data-slot="i2"]') as HTMLElement;
    press('ArrowRight');
    await waitFor(() => expect(page2.classList.contains('animate-page-flip-next')).toBe(true), { timeout: 3000, interval: 5 });
    // The page you were on goes; the new one swings in over the desk (the Classic reader's Page Flip).
    expect(page2.dataset.visible).toBe('true');
    expect(page1.dataset.visible).toBe('false');
    expect(page1.style.clipPath).toBe('');
    expect(screen.queryByTestId('paper-back')).toBeNull();
    await waitFor(() => expect(counter()).toBe('Page 2 of 6'), { timeout: 3000 });
    expect(page2.className).not.toMatch(/animate-page-flip/);
    // Back: the previous page swings in from the other edge.
    press('ArrowLeft');
    await waitFor(() => expect(page1.classList.contains('animate-page-flip-prev')).toBe(true), { timeout: 3000, interval: 5 });
    await waitFor(() => expect(counter()).toBe('Page 1 of 6'), { timeout: 3000 });
  });

  it('the page flip: a swipe turns it (no leaf follows the finger); reduced motion changes the page at once', async () => {
    const { unmount } = render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    const stage = () => screen.getByTestId('book-stage');
    const page2 = () => document.querySelector('[data-slot="i2"]') as HTMLElement;
    fireEvent.pointerDown(stage(), { clientX: 300, clientY: 400, pointerId: 3, pointerType: 'touch' });
    fireEvent.pointerMove(stage(), { clientX: 240, clientY: 402, pointerId: 3, pointerType: 'touch' });
    expect(page2().dataset.visible).toBe('false');
    fireEvent.pointerUp(stage(), { clientX: 200, clientY: 402, pointerId: 3, pointerType: 'touch' });
    await waitFor(() => expect(page2().classList.contains('animate-page-flip-next')).toBe(true), { timeout: 3000, interval: 5 });
    await waitFor(() => expect(counter()).toBe('Page 2 of 6'), { timeout: 3000 });
    unmount();
    reduce = true;
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    press('ArrowRight');
    expect(counter()).toBe('Page 2 of 6');
    expect(document.querySelector('.animate-page-flip-next, .animate-page-flip-prev')).toBeNull();
  });

  it('a real paper turn (the creator’s choice) folds the page, lands, and leaves no styles behind', async () => {
    render(<ImmersiveReader doc={paperDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    expect(counter()).toBe('Page 1 of 6');
    const page1 = document.querySelector('[data-slot="i1"]') as HTMLElement;
    const page2 = document.querySelector('[data-slot="i2"]') as HTMLElement;
    expect(page2.dataset.visible).toBe('false'); // mounted early (decoded, measured), not shown
    press('ArrowRight');
    expect(page2.dataset.visible).toBe('true'); // revealed under the leaf
    // Polled finely: the fold lives ~560 ms, and a loaded CI box can be slow to schedule frames.
    await waitFor(() => expect(page1.style.clipPath).toMatch(/^polygon\(/), { timeout: 3000, interval: 5 });
    expect(screen.getByTestId('paper-back')).toBeInTheDocument();
    await waitFor(() => expect(counter()).toBe('Page 2 of 6'), { timeout: 3000 });
    expect(page1.style.clipPath).toBe('');
    expect(page1.dataset.visible).toBe('false');
    expect(screen.queryByTestId('paper-back')).toBeNull();
  });

  it('reduced motion: dragging a paper page is a crossfade that follows the finger — no fold, no paper back', async () => {
    reduce = true;
    render(<ImmersiveReader doc={paperDoc()} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    const stage = screen.getByTestId('book-stage');
    const page1 = document.querySelector('[data-slot="i1"]') as HTMLElement;
    const page2 = document.querySelector('[data-slot="i2"]') as HTMLElement;
    fireEvent.pointerDown(stage, { clientX: 300, clientY: 400, pointerId: 7, pointerType: 'touch' });
    fireEvent.pointerMove(stage, { clientX: 260, clientY: 402, pointerId: 7, pointerType: 'touch' });
    expect(page2.dataset.visible).toBe('true');
    expect(page2.style.opacity).toBe('0'); // fades in as the finger travels
    expect(page1.style.clipPath).toBe('');
    expect(page1.style.transform).toBe('');
    expect(screen.queryByTestId('paper-back')).toBeNull();
    fireEvent.pointerMove(stage, { clientX: -200, clientY: 402, pointerId: 7, pointerType: 'touch' });
    fireEvent.pointerUp(stage, { clientX: -200, clientY: 402, pointerId: 7, pointerType: 'touch' });
    await waitFor(() => expect(counter()).toBe('Page 2 of 6'), { timeout: 3000 });
    expect(page2.style.opacity).toBe('');
  });

  it('the cover intro opens once on a swipe (no double turn from the click that may follow)', async () => {
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro onExit={() => undefined} />);
    // Page 1 decoded first: the cover turn then never waits at the decode gate (a loaded run stays in time).
    await waitFor(() => expect(pageImageCache.isDecoded('u/p1.png')).toBe(true));
    const intro = screen.getByTestId('cover-intro');
    fireEvent.pointerDown(intro, { clientX: 300, clientY: 400, pointerType: 'touch' });
    fireEvent.pointerUp(intro, { clientX: 200, clientY: 400, pointerType: 'touch' });
    fireEvent.click(intro);
    expect(root().dataset.phase).toBe('reading');
    await waitFor(() => expect(counter()).toBe('Page 1 of 6'), { timeout: 6000 });
    // No queued second turn: it stays on page 1.
    await new Promise((r) => setTimeout(r, 1200));
    expect(counter()).toBe('Page 1 of 6');
  }, 15_000);

  it('Tab never leaves the reader; off-screen pages are inert', () => {
    reduce = true;
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={() => undefined} />);
    const hidden = document.querySelector('[data-slot][data-visible="false"]') as HTMLElement;
    expect(hidden).toHaveAttribute('inert');
    const close = screen.getByRole('button', { name: 'Close reader' });
    const scrubber = screen.getByRole('slider', { name: 'Page' });
    scrubber.focus();
    fireEvent.keyDown(scrubber, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(scrubber);
  });

  it('a language switch never writes the reader\'s stored language: the host\'s slot decides (T11, studio preview persist:false)', () => {
    reduce = true;
    const doc = drawnDoc();
    const slot = (current: string): ReaderLanguageSlot => ({
      current,
      options: [
        { code: doc.format.language, label: 'English', status: 'ready' },
        { code: 'te', label: 'Telugu', percent: 40 } // a DRAFT edition: the studio preview only
      ],
      onChange: () => undefined
    });
    const view = render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} language={slot(doc.format.language)} onExit={() => undefined} />);
    view.rerender(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} language={slot('te')} onExit={() => undefined} />);
    expect(window.localStorage.getItem(LANG_KEY)).toBeNull();
  });

  describe('?lang= in the address bar (publish-share-reader-08)', () => {
    const slot = (current: string): ReaderLanguageSlot => ({
      current,
      options: [
        { code: 'en', label: 'English', status: 'ready' },
        { code: 'hi', label: 'Hindi', status: 'ready' }
      ],
      onChange: () => undefined
    });
    beforeEach(() => window.history.replaceState(null, '', '/c/AbCdEfGhIjKlMnOpQ'));
    afterEach(() => window.history.replaceState(null, '', '/'));

    it('a page turn in the comic\'s own language writes ?p= but never ?lang=', async () => {
      reduce = true;
      render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} syncUrl language={slot('en')} onExit={() => undefined} />);
      press('ArrowRight');
      await waitFor(() => expect(window.location.search).toContain('p=1'), { timeout: 2000 });
      expect(window.location.search).not.toMatch(/lang=/);
    });

    it('another edition keeps its ?lang=', async () => {
      reduce = true;
      render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} syncUrl language={slot('hi')} onExit={() => undefined} />);
      press('ArrowRight');
      await waitFor(() => expect(window.location.search).toContain('p=1'), { timeout: 2000 });
      expect(window.location.search).toContain('lang=hi');
    });

    it('a shared reader can keep the page in the URL while keeping the language private to the visit', async () => {
      reduce = true;
      render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} syncUrl syncLanguageInUrl={false} language={slot('hi')} onExit={() => undefined} />);
      press('ArrowRight');
      await waitFor(() => expect(window.location.search).toContain('p=1'), { timeout: 2000 });
      expect(window.location.search).not.toMatch(/lang=/);
    });
  });

  it('nothing drawn yet: an honest empty state', () => {
    render(<ImmersiveReader doc={makeSampleDoc((d) => d.pages.forEach((p) => (p.render = { status: 'none', history: [] })))} urlFor={fakeUrlFor} intro onExit={() => undefined} />);
    expect(screen.getByText('Nothing to read yet')).toBeInTheDocument();
  });
});

// Mobile-reading hotfix: iPhone browsers have no element full screen. The reading room fills the viewport anyway
// (the overlay is the fallback) and says once, honestly, what does go edge-to-edge — never on other phones.
describe('ImmersiveReader on iPhone', () => {
  const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/156.0 Mobile/15E148 Safari/604.1';
  const realUA = window.navigator.userAgent;
  beforeEach(() => resetIosFullscreenNoteForTests());
  afterEach(() => {
    Object.defineProperty(window.navigator, 'userAgent', { value: realUA, configurable: true });
    resetIosFullscreenNoteForTests();
  });

  it('no Fullscreen API: the one-time note, exact copy, then never again', () => {
    Object.defineProperty(window.navigator, 'userAgent', { value: IPHONE_UA, configurable: true });
    const first = render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={vi.fn()} />);
    expect(screen.getByText(IOS_FULLSCREEN_NOTE)).toBeInTheDocument();
    expect(IOS_FULLSCREEN_NOTE).toBe('iPhone browsers keep their toolbars. Share → Add to Home Screen opens comics edge-to-edge.');
    first.unmount();
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={vi.fn()} />);
    expect(screen.queryByText(/keep their toolbars/)).toBeNull();
  });

  it('not on other phones', () => {
    render(<ImmersiveReader doc={drawnDoc()} urlFor={fakeUrlFor} intro={false} onExit={vi.fn()} />);
    expect(screen.queryByText(/keep their toolbars/)).toBeNull();
  });
});

// fx-readerchrome: the counter counts to the book's page total. Owner decision 24 (LANG-1): the HUD, counter,
// announcements and toasts stay English in every edition and the root says en; only the comic's own words (the
// transcript, the title, the logline, chapter names) speak their language and say so (lang, dir).
describe('ImmersiveReader: English chrome, the edition\'s own words (LANG-1)', () => {
  const text = (t: string) => ({ text: t, status: 'reviewed', sourceHash: 'x', at: 1 });
  /** The drawn book with one edition: the title and the first caption translated, every other line left to the source. */
  const editionDoc = (lang: string, title: string, caption: string): ComicDoc => {
    const doc = drawnDoc();
    doc.i18n = {
      glossary: [],
      editions: { [lang]: { lang, register: 'everyday', lines: { pg_1_l1: text(caption) }, balloons: {}, cover: { title: text(title) } } }
    } as unknown as ComicDoc['i18n'];
    return doc;
  };
  const slot = (current: string): ReaderLanguageSlot => ({
    current,
    options: [
      { code: 'en', label: 'English', status: 'ready' },
      { code: current, label: current, status: 'ready' }
    ],
    onChange: () => undefined
  });
  const live = () => screen.getByTestId('reader-live').textContent;

  it('a book with pages still to draw counts to its own length: "Page 5 of 6", never "of 2"', async () => {
    reduce = true;
    // Pages 1 and 5 of six are drawn.
    render(<ImmersiveReader doc={makeSampleDoc()} urlFor={fakeUrlFor} intro={false} initialPage={5} onExit={() => undefined} />);
    expect(counter()).toBe('Page 5 of 6');
    await waitFor(() => expect(live()).toBe('Page 5 of 6.'));
    // The page itself (the group a screen reader moves onto) has the same name: never "Page 5 of 2".
    expect(screen.getByRole('group', { name: 'Page 5 of 6' })).toHaveAttribute('aria-roledescription', 'page');
    expect(screen.queryByRole('group', { name: /of 2$/ })).toBeNull();
    press('ArrowLeft');
    expect(counter()).toBe('Page 1 of 6');
    // The scrubber names the same page and total.
    expect(screen.getByRole('slider', { name: 'Page' })).toHaveAttribute('aria-valuetext', 'Page 1 of 6');
  });

  it('Hindi: the HUD, counter, announcement and dialog stay English; the root says en, the transcript says hi, English framing and untranslated lines say en', async () => {
    reduce = true;
    setViewport(1280, 800);
    const doc = editionDoc('hi', 'केसर चोर', 'पुरानी दिल्ली। गर्मी से पहले।');
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={1} language={slot('hi')} endCard={{ shareUrl: 'https://comics.example.test/c/AbCdEfGhIjKlMnOpQ' }} onExit={() => undefined} />);
    expect(counter()).toBe('Page 1 of 6');
    await waitFor(() => expect(live()).toBe('Page 1 of 6.'));
    // The page a screen reader moves onto is named in English too, with the same total.
    expect(screen.getByRole('group', { name: 'Page 1 of 6' })).toBeInTheDocument();
    expect(root()).toHaveAttribute('lang', 'en');
    expect(root()).toHaveAttribute('dir', 'ltr');
    expect(root()).toHaveAttribute('aria-label', 'Reading केसर चोर');
    for (const name of ['Close reader', 'Share this comic', 'Download', 'Reader settings']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    // The HUD's title chip is the edition's own words and says so.
    expect(within(screen.getByTestId('reader-hud')).getByText('केसर चोर')).toHaveAttribute('lang', 'hi');
    const transcript = screen.getByTestId('reader-transcript');
    expect(transcript).toHaveAttribute('lang', 'hi');
    expect(transcript).toHaveAttribute('dir', 'ltr');
    // The transcript's name is the app's word, outside the edition's lang.
    const region = screen.getByRole('region', { name: 'Page transcript' });
    expect(region).not.toHaveAttribute('lang');
    expect(region.contains(transcript)).toBe(true);
    const english = Array.from(transcript.querySelectorAll('span[lang="en"]')).map((s) => s.textContent);
    // The transcript's own words, an untranslated line and the (never localized) panel action are English.
    expect(english).toEqual(expect.arrayContaining(['Page 1.', 'Panel 1.', 'Just one more…', 'The spice market at dawn, stalls opening under striped awnings.']));
    // The translated caption is Hindi: it carries no override (its own stop, never a second ".").
    expect(english).not.toContain('पुरानी दिल्ली। गर्मी से पहले।');
    expect(transcript).toHaveTextContent(/Caption: पुरानी दिल्ली। गर्मी से पहले।(?!\.)/);
  });

  it('Arabic: the chrome stays English and left to right; the stage keeps its own direction; the transcript says ar, rtl', () => {
    reduce = true;
    render(<ImmersiveReader doc={editionDoc('ar', 'لص الزعفران', 'دلهي القديمة.')} urlFor={fakeUrlFor} intro={false} initialPage={2} language={slot('ar')} onExit={() => undefined} />);
    expect(counter()).toBe('Page 2 of 6');
    expect(root()).toHaveAttribute('lang', 'en');
    expect(root()).toHaveAttribute('dir', 'ltr');
    expect(screen.getByTestId('book-stage').closest('[dir]')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByTestId('reader-transcript')).toHaveAttribute('lang', 'ar');
    expect(screen.getByTestId('reader-transcript')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('button', { name: 'Close reader' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reader settings' }));
    const sheet = screen.getByRole('dialog', { name: 'Reader settings' });
    expect(sheet.closest('[lang]')).toHaveAttribute('lang', 'en');
    expect(sheet.closest('[dir]')).toHaveAttribute('dir', 'ltr');
  });

  it('"Their page" (a handmade book, the owner’s reader) stays English in a Hindi edition: its toggle, layer and pages', () => {
    reduce = true;
    const doc = editionDoc('hi', 'केसर चोर', 'पुरानी दिल्ली। गर्मी से पहले।');
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={1} language={slot('hi')} onExit={() => undefined} theirPages={{ [doc.pages[0].id]: ['u/hand-1.webp'] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Their page' }));
    const layer = screen.getByRole('region', { name: /^Their page: the handwritten page this page came from/ });
    expect(within(layer).getByAltText('The handwritten page')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to the comic page' })).toBeInTheDocument();
    expect(layer.closest('[lang]')).toHaveAttribute('lang', 'en');
  });

  it('"Their page" on a spread keeps the book\'s sides in an Arabic edition: page 2\'s handwriting left, page 3\'s right', () => {
    reduce = true;
    setViewport(1280, 800);
    const doc = editionDoc('ar', 'لص الزعفران', 'دلهي القديمة.');
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={2} language={slot('ar')} onExit={() => undefined} theirPages={{ [doc.pages[1].id]: ['u/hand-2.webp'], [doc.pages[2].id]: ['u/hand-3.webp'] }} />);
    // A left-to-right book: the spread shows page 2 on the left and page 3 on the right.
    expect(root()).toHaveAttribute('dir', 'ltr');
    fireEvent.click(screen.getByRole('button', { name: 'Their page' }));
    const layer = screen.getByTestId('immersive-their-page');
    expect(layer).toHaveAttribute('dir', 'ltr');
    expect(layer.closest('[lang]')).toHaveAttribute('lang', 'en');
    expect(layer).toHaveAccessibleName(/^Their page: /);
    const imgs = within(layer).getAllByRole('img');
    expect(imgs.map((img) => img.getAttribute('src') || '')).toEqual([expect.stringContaining('hand-2'), expect.stringContaining('hand-3')]);
    expect(imgs.map((img) => img.getAttribute('alt'))).toEqual(['The handwritten page 1 of 2', 'The handwritten page 2 of 2']);
  });

  it('"Their page" on a right-to-left book\'s spread runs right to left like the spread, in reading order, under an English chrome', () => {
    reduce = true;
    setViewport(1280, 800);
    const doc = drawnDoc();
    doc.format = { ...doc.format, readingDirection: 'rtl' };
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={2} onExit={() => undefined} theirPages={{ [doc.pages[1].id]: ['u/hand-2.webp'], [doc.pages[2].id]: ['u/hand-3.webp'] }} />);
    expect(root()).toHaveAttribute('dir', 'ltr');
    fireEvent.click(screen.getByTestId('reader-hud-their-page'));
    const layer = screen.getByTestId('immersive-their-page');
    // Page 2 sits on the right of a right-to-left spread, so its handwriting does too: the row's first image is on the right,
    // and a screen reader still meets page 2's first.
    expect(layer).toHaveAttribute('dir', 'rtl');
    const imgs = within(layer).getAllByRole('img');
    expect(imgs.map((img) => img.getAttribute('src') || '')).toEqual([expect.stringContaining('hand-2'), expect.stringContaining('hand-3')]);
    expect(imgs[0]).toHaveAttribute('alt', 'The handwritten page 1 of 2');
  });

  it('a cover\'s own description (English, written by DreamStream) says en in a Hindi edition; without one the cover is named in English', async () => {
    reduce = true;
    const doc = editionDoc('hi', 'केसर चोर', 'पुरानी दिल्ली। गर्मी से पहले।');
    doc.cover.readerAlt = 'The original hand-drawn cover: two people, a car and a flag.';
    const view = render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage="cover" language={slot('hi')} onExit={() => undefined} />);
    expect(root()).toHaveAttribute('lang', 'en');
    const described = await screen.findByRole('img', { name: 'The original hand-drawn cover: two people, a car and a flag.' });
    expect(described).toHaveAttribute('lang', 'en');
    // The transcript (in the edition's lang) reads it in an English voice too.
    const english = Array.from(screen.getByTestId('reader-transcript').querySelectorAll('span[lang="en"]')).map((s) => s.textContent);
    expect(english).toContain('The original hand-drawn cover: two people, a car and a flag.');
    view.unmount();
    const plain = editionDoc('hi', 'केसर चोर', 'पुरानी दिल्ली। गर्मी से पहले।');
    render(<ImmersiveReader doc={plain} urlFor={fakeUrlFor} intro={false} initialPage="cover" language={slot('hi')} onExit={() => undefined} />);
    const named = await screen.findByRole('img', { name: /^(Cover of .+|Loading cover)$/ });
    expect(named.closest('[lang]')).toHaveAttribute('lang', 'en');
  });

  it('Japanese: the end reads "The End" with an English stop; an undrawn deep link explains itself in English', async () => {
    reduce = true;
    const doc = editionDoc('ja', 'サフランどろぼう', '旧デリー。');
    const { unmount } = render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={1} language={slot('ja')} onExit={() => undefined} />);
    expect(counter()).toBe('Page 1 of 6');
    press('End');
    expect(counter()).toBe('The End');
    await waitFor(() => expect(live()).toBe('The End.'));
    expect(within(screen.getByTestId('end-card')).getByRole('heading', { name: 'The End' })).toBeInTheDocument();
    unmount();
    const partial = makeSampleDoc((d) => {
      d.i18n = { glossary: [], editions: { ja: { lang: 'ja', register: 'everyday', lines: {}, balloons: {} } } } as unknown as ComicDoc['i18n'];
    });
    render(<ImmersiveReader doc={partial} urlFor={fakeUrlFor} intro={false} initialPage={3} language={slot('ja')} onExit={() => undefined} />);
    expect(screen.getByRole('status')).toHaveTextContent('Page 3 isn’t drawn yet — showing page 1.');
  });

  it('the cover intro names the book in English, its title in the language it is written in', () => {
    const doc = editionDoc('hi', 'केसर चोर', 'पुरानी दिल्ली।');
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro language={slot('hi')} onExit={() => undefined} />);
    expect(screen.getByTestId('cover-intro')).toHaveAccessibleName('Open केसर चोर');
    expect(screen.getByRole('heading', { level: 1, name: 'केसर चोर' })).toHaveAttribute('lang', 'hi');
    // The logline was not translated: it says it is English (never read in the Hindi voice).
    const intro = screen.getByRole('heading', { level: 1, name: 'केसर चोर' }).parentElement as HTMLElement;
    expect(intro).not.toHaveAttribute('lang');
    expect(within(intro).getByText('A pickpocket steals saffron to pay for her brother’s surgery.')).toHaveAttribute('lang', 'en');
  });

  it('an edition that kept the English title: the HUD chip, the cover and the End card say en; the cover is named in English', async () => {
    reduce = true;
    const doc = drawnDoc();
    doc.i18n = {
      glossary: [],
      editions: { hi: { lang: 'hi', register: 'everyday', lines: { pg_1_l1: text('पुरानी दिल्ली।') }, balloons: {} } }
    } as unknown as ComicDoc['i18n'];
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} language={slot('hi')} onExit={() => undefined} />);
    expect(counter()).toBe('Cover');
    expect(within(screen.getByTestId('reader-hud')).getByText('The Saffron Thief')).toHaveAttribute('lang', 'en');
    expect(screen.getByRole('group', { name: 'Cover' })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: /^(Cover of The Saffron Thief|Loading cover)$/ })).toBeInTheDocument();
    press('End');
    expect(within(screen.getByTestId('end-card')).getByText('The Saffron Thief')).toHaveAttribute('lang', 'en');
  });

  it('Arabic edition: the resume chip stays English and pads its leading edge (logical padding)', () => {
    const doc = editionDoc('ar', 'لص الزعفران', 'دلهي القديمة.');
    writePosition(doc.id, { key: doc.pages[2].id, at: Date.now() });
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} language={slot('ar')} onExit={() => undefined} />);
    const chip = screen.getByRole('button', { name: 'Continue from page 3' }).parentElement!;
    expect(chip.className.split(/\s+/)).toContain('ps-4');
    expect(chip.className.split(/\s+/)).not.toContain('pl-4');
    expect(within(chip).getByRole('button', { name: 'Start from the beginning' })).toBeInTheDocument();
  });

  it('an issue without a chapter shows its series line in English, not marked as the comic\'s language', () => {
    reduce = true;
    const doc = drawnDoc();
    doc.format = { ...doc.format, language: 'hi' };
    doc.issueOf = { slug: 'Ser1esPage0000001', title: 'Moon Pirates', n: 2, count: 4 };
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    const line = screen.getByTestId('reader-hud-chapter');
    expect(line).toHaveTextContent('Moon Pirates · Issue 2 of 4');
    expect(line).not.toHaveAttribute('lang');
  });

  it('a chapter\'s name is the comic\'s own words: the HUD and the announcement say its language, the rest stays English', async () => {
    reduce = true;
    const doc = drawnDoc();
    doc.format = { ...doc.format, language: 'hi' };
    doc.pages[0].chapterTitle = 'पहला दिन';
    render(<ImmersiveReader doc={doc} urlFor={fakeUrlFor} intro={false} initialPage={1} onExit={() => undefined} />);
    expect(screen.getByTestId('reader-hud-chapter')).toHaveAttribute('lang', 'hi');
    await waitFor(() => expect(live()).toBe('Page 1 of 6. Chapter: पहला दिन.'));
    const name = within(screen.getByTestId('reader-live')).getByText('पहला दिन');
    expect(name).toHaveAttribute('lang', 'hi');
    expect(screen.getByTestId('reader-live')).not.toHaveAttribute('lang');
  });
});
