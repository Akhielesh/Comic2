// Read tab exports (P2-WIRING-CLIENT): the SOURCE doc goes to every exporter with the edition's
// `lang` (so files are named "…-te" and that script's faces load), every result's `notice` is shown,
// and "All languages (ZIP)" exports the published editions — sized to the device first.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { FONT_NOTICE } from '../export/fonts';
import { plateWidthFor } from '../export/batch';
import { collectExportSlots } from '../export/sequence';

const ex = vi.hoisted(() => ({
  pdf: vi.fn(),
  zip: vi.fn(),
  zipAll: vi.fn(),
  print: vi.fn(),
  motion: vi.fn(),
  gif: vi.fn(),
  plan: null as null | { fits: boolean; maxEdge?: number },
  oneFits: null as null | boolean,
  planCalls: [] as unknown[][]
}));
vi.mock('../export/pdfExport', () => ({ exportComicPdf: ex.pdf }));
vi.mock('../export/zipExport', () => ({ exportPngZip: ex.zip, exportLanguagesZip: ex.zipAll }));
vi.mock('../export/gifExport', () => ({ exportComicGif: ex.gif }));
vi.mock('../export/printView', () => ({ openPrintView: ex.print }));
vi.mock('../export/motionComic', async (importOriginal) => ({ ...(await importOriginal<typeof import('../export/motionComic')>()), exportMotionComic: ex.motion }));
vi.mock('../export/zipMemory', async (importOriginal) => {
  const real = await importOriginal<typeof import('../export/zipMemory')>();
  return {
    ...real,
    planZipMemory: (...args: Parameters<typeof real.planZipMemory>) => {
      ex.planCalls.push(args);
      return ex.plan ? { fullBytes: 0, bytes: 0, budget: 1, fullEdge: 2048, ...ex.plan } : real.planZipMemory(...args);
    },
    oneLanguageZipFits: (...args: Parameters<typeof real.oneLanguageZipFits>) => (ex.oneFits ?? real.oneLanguageZipFits(...args))
  };
});

import { ReaderTab } from './ReaderTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';
import { teluguEdition } from '../export/__fixtures__/books';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { computeAccessibleName } from 'dom-accessibility-api';
import { QA_NOW, makeQaDoc } from '../testing/qaFixtures';
import { comicStage, stageFacts } from '../../../shared/comic/stage';

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('offline');
    })
  );
  ex.plan = null;
  ex.oneFits = null;
  ex.planCalls = [];
  for (const f of [ex.pdf, ex.zip, ex.zipAll, ex.print, ex.motion, ex.gif]) f.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const withTelugu = (published?: string[]) =>
  makeSampleDoc((d) => {
    d.i18n = { editions: { te: teluguEdition() }, glossary: [] };
    if (published) d.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nOp5q', publishedRev: 3, publishedAt: SAMPLE_NOW, languages: published };
  });

const openSheet = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Share & export' }));
  return screen.getByTestId('share-export-sheet');
};

const pickTelugu = () => fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Reading language' })).getByRole('radio', { name: /Telugu/ }));

describe('ReaderTab exports', () => {
  it('PDF: the source doc + the picked edition’s lang, and the font notice is shown (never swallowed)', async () => {
    ex.pdf.mockResolvedValue({ fileName: 'kunkuma-te.pdf', pages: 3, failed: [], skipped: [], notice: FONT_NOTICE });
    const doc = withTelugu();
    const studio = makeStudio(doc);
    render(<ReaderTab studio={studio} doc={doc} />);
    pickTelugu();
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^PDF/ }));
    const status = await screen.findByText(/Downloaded kunkuma-te\.pdf \(3 pages\)\./);
    expect(status).toHaveTextContent(FONT_NOTICE);
    const [passedDoc, urlFor, opts] = ex.pdf.mock.calls[0] as [ComicDoc, unknown, { lang?: string }];
    expect(passedDoc).toBe(doc); // the SOURCE doc, not a localized copy
    expect(urlFor).toBe(studio.urlFor);
    expect(opts.lang).toBe('te');
    // A font fallback is a warning, not a plain success: the attention status surface (the warning token).
    expect(status.closest('[role="status"]')!.className).toContain('--ds-warning');
  });

  it('a draft edition’s download says how many lines are still in the original language', async () => {
    ex.zip.mockResolvedValue({ fileName: 'x-te-pages.zip', files: 2, failed: [], skipped: [] });
    const doc = makeSampleDoc((d) => {
      d.i18n = { editions: { te: { lang: 'te', lines: {}, balloons: {}, register: 'everyday' } }, glossary: [] };
    });
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    pickTelugu();
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^PNG pages/ }));
    expect(await screen.findByText(/Downloaded x-te-pages\.zip \(2 images\)\. .*lines? (is|are) still in English in this edition\./)).toBeInTheDocument();
    expect((ex.zip.mock.calls[0][2] as { lang?: string }).lang).toBe('te');
  });

  it('PNG ZIP in the source language: lang is the source (no suffix), notice and left-out pages shown', async () => {
    ex.zip.mockResolvedValue({ fileName: 'the-saffron-thief-pages.zip', files: 2, failed: [{ label: 'Page 5', message: 'didn’t load' }], skipped: ['Page 2 (not drawn yet)'], notice: 'To fit in this device’s memory, the images were saved at up to 1,472 px (full size is 2,048 px).' });
    const doc = makeSampleDoc();
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^PNG pages/ }));
    const status = await screen.findByText(/Downloaded the-saffron-thief-pages\.zip/);
    expect(status).toHaveTextContent('Left out — Page 5: didn’t load; Page 2 (not drawn yet).');
    expect(status).toHaveTextContent('saved at up to 1,472 px');
    expect((ex.zip.mock.calls[0][2] as { lang?: string }).lang).toBe('en');
    expect(ex.zip.mock.calls[0][0]).toBe(doc);
  });

  it('exports larger PNGs through the existing device memory budget', async () => {
    ex.zip.mockResolvedValue({ fileName: 'comic-pages-large.zip', files: 2, failed: [], skipped: [] });
    const doc = makeSampleDoc();
    const studio = makeStudio(doc);
    render(<ReaderTab studio={studio} doc={doc} />);
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^Large PNG pages/ }));
    expect(await screen.findByText(/Downloaded comic-pages-large/)).toBeInTheDocument();
    expect(ex.zip).toHaveBeenCalledWith(doc, studio.urlFor, expect.objectContaining({ longEdge: 3840, lang: 'en' }));
  });

  it('exports the selected edition as a GIF after two pages are drawn', async () => {
    ex.gif.mockResolvedValue({ fileName: 'comic-te-preview.gif', frames: 2, skipped: [] });
    const doc = withTelugu();
    const art = doc.pages.find((page) => page.render.asset)?.render.asset;
    doc.pages[1].render = { ...doc.pages[1].render, status: 'ready', asset: { ...art!, path: 'qa/page-2.webp' } };
    const studio = makeStudio(doc);
    render(<ReaderTab studio={studio} doc={doc} />);
    pickTelugu();
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^GIF preview/ }));
    expect(await screen.findByText(/Downloaded comic-te-preview/)).toBeInTheDocument();
    expect(ex.gif).toHaveBeenCalledWith(doc, studio.urlFor, expect.objectContaining({ lang: 'te' }));
  });

  it('print and motion get the edition too, and show their notice', async () => {
    ex.print.mockResolvedValue({ pages: 4, skipped: [], failedImages: [], notice: FONT_NOTICE });
    ex.motion.mockResolvedValue({ fileName: 'x-te-motion.mp4', durationMs: 12_300, mimeType: 'video/mp4', skipped: [], engine: 'webcodecs', notice: FONT_NOTICE });
    const doc = withTelugu();
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    pickTelugu();
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^Print/ }));
    expect(await screen.findByText(/Print view ready/)).toHaveTextContent(FONT_NOTICE);
    expect(ex.print.mock.calls[0][0]).toBe(doc);
    expect((ex.print.mock.calls[0][2] as { lang?: string }).lang).toBe('te');

    fireEvent.click(within(openSheet()).getByRole('button', { name: 'Motion comic, Square 1:1' }));
    expect(await screen.findByText(/Downloaded x-te-motion\.mp4 — 12\.3s, 1:1\./)).toHaveTextContent(FONT_NOTICE);
    expect(ex.motion.mock.calls[0][2]).toMatchObject({ aspect: '1:1', lang: 'te' });
  });

  it('"All languages (ZIP)" exports every published edition, a folder each', async () => {
    ex.zipAll.mockResolvedValue({ fileName: 'the-saffron-thief-all-languages.zip', files: 6, failed: [], skipped: [], languages: ['en', 'te'], notice: FONT_NOTICE });
    const doc = withTelugu(['en', 'te']);
    const studio = makeStudio(doc);
    render(<ReaderTab studio={studio} doc={doc} />);
    const row = within(openSheet()).getByRole('button', { name: /^All languages \(ZIP\)/ });
    expect(row).toHaveTextContent('English and Telugu — a folder each');
    fireEvent.click(row);
    const status = await screen.findByText(/Downloaded the-saffron-thief-all-languages\.zip — English and Telugu, a folder each \(6 images\)\./);
    expect(status).toHaveTextContent(FONT_NOTICE);
    expect(ex.zipAll).toHaveBeenCalledWith(doc, studio.urlFor, expect.objectContaining({ languages: ['en', 'te'] }));
  });

  it('only published languages go in, even when the comic has more editions', () => {
    const doc = withTelugu(['en']);
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    expect(within(openSheet()).queryByRole('button', { name: /^All languages/ })).toBeNull();
  });

  it('before publishing, drafts are never part of "All languages"', () => {
    const doc = makeSampleDoc((d) => {
      d.i18n = { editions: { te: { lang: 'te', lines: {}, balloons: {}, register: 'everyday' } }, glossary: [] };
    });
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    expect(within(openSheet()).queryByRole('button', { name: /^All languages/ })).toBeNull();
  });

  it('too big for this device: the row says so up front and is not offered (no crashed tab)', () => {
    ex.plan = { fits: false, maxEdge: 1280 };
    ex.oneFits = true;
    const doc = withTelugu(['en', 'te']);
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    const row = within(openSheet()).getByRole('button', { name: /^All languages \(ZIP\)/ });
    expect(row).toBeDisabled();
    expect(row).toHaveTextContent('Too big for one ZIP on this device — pick one language with the language switch and download its PNG pages');
    fireEvent.click(row);
    expect(ex.zipAll).not.toHaveBeenCalled();
  });

  it('too big even one language at a time: the row points to the PDF, never to a ZIP that would be refused too', () => {
    ex.plan = { fits: false, maxEdge: 1280 };
    ex.oneFits = false;
    const doc = withTelugu(['en', 'te']);
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    const row = within(openSheet()).getByRole('button', { name: /^All languages \(ZIP\)/ });
    expect(row).toBeDisabled();
    expect(row).toHaveTextContent('Too big to zip on this device, even one language at a time — download each language’s PDF instead');
    expect(row).not.toHaveTextContent(/pick one language/);
  });

  it('the row is sized exactly as the exporter sizes it (same plate width)', () => {
    const doc = withTelugu(['en', 'te']);
    const studio = makeStudio(doc);
    render(<ReaderTab studio={studio} doc={doc} />);
    openSheet();
    const call = ex.planCalls.find((c) => c[1] === 2);
    expect(call).toBeDefined();
    const { slots } = collectExportSlots(doc, studio.urlFor);
    expect(call![0]).toEqual(slots);
    expect((call![2] as { plateWidth?: number }).plateWidth).toBe(plateWidthFor(slots));
  });

  it('a ZIP that has to be smaller says so before the click', () => {
    ex.plan = { fits: true, maxEdge: 1472 };
    const doc = withTelugu(['en', 'te']);
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    expect(within(openSheet()).getByRole('button', { name: /^All languages \(ZIP\)/ })).toHaveTextContent('saved smaller to fit this device (up to 1,472 px)');
  });

  it('an export that fails shows its honest message as an alert', async () => {
    ex.zipAll.mockRejectedValue(new Error('This book is too big to zip in all 2 languages at once on this device. Download one language at a time instead.'));
    const doc = withTelugu(['en', 'te']);
    render(<ReaderTab studio={makeStudio(doc)} doc={doc} />);
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^All languages \(ZIP\)/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Download one language at a time instead/));
  });
});

// Phone landscape (ui-findings 2026-10-29, board/read at 734×343): the board pane is ~100 px tall, so the
// tab's own action row plus the reader toolbar (two rows) left the toolbar clipped under the pane. On a
// compact-height device the actions fold into the reader's toolbar: one row, every control reachable.
describe('ReaderTab in phone landscape (compact height)', () => {
  it('folds its actions into the reader toolbar and drops the browser full-screen button', () => {
    const doc = makeSampleDoc();
    render(
      <FormFactorProvider value={formFactorFor({ w: 734, h: 343, coarse: true })}>
        <ReaderTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    expect(screen.queryByRole('toolbar', { name: 'Reader actions' })).toBeNull();
    const toolbar = screen.getByTestId('reader-toolbar');
    expect(within(toolbar).getByRole('button', { name: 'Read full screen' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Share & export' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('button', { name: 'Reader look' })).toBeInTheDocument();
    expect(within(toolbar).queryByRole('button', { name: 'Full screen' })).toBeNull();
  });

  // Review 2026-10-29: in a 127 px pane one notice stacked above the reader left a 16 px page, and a
  // second (the draft-edition line, a two-line copy error) pushed the folded toolbar out of the pane.
  it('notices float over the page area at a compact height: the toolbar stays the first row', async () => {
    ex.print.mockResolvedValue({ pages: 0, skipped: [], failedImages: [], notice: undefined });
    const doc = makeSampleDoc((d) => {
      d.i18n = { editions: { te: { lang: 'te', lines: {}, balloons: {}, register: 'everyday' } }, glossary: [] };
    });
    render(
      <FormFactorProvider value={formFactorFor({ w: 734, h: 343, coarse: true })}>
        <ReaderTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    pickTelugu();
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^Print/ }));
    const status = await screen.findByText(/Print view ready/);
    const draft = screen.getByText(/still shown in English — not translated yet/);
    const toolbar = screen.getByTestId('reader-toolbar');
    const overlay = screen.getByTestId('reader-overlay');
    for (const notice of [status, draft]) {
      // Laid over the page (absolutely positioned inside the reader), after the toolbar — never above it.
      expect(overlay).toContainElement(notice);
      expect(toolbar.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(overlay.className).toMatch(/\babsolute\b/);
    // The tab's own column holds nothing but the reader (and the closed sheets' anchors).
    const column = document.querySelector('[data-reader-tab]') as HTMLElement;
    expect(within(column.firstElementChild as HTMLElement).getByTestId('reader-toolbar')).toBe(toolbar);
    // The notices keep working there: Dismiss clears the status.
    fireEvent.click(within(status.closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/Print view ready/)).toBeNull();
    expect(overlay).toContainElement(screen.getByText(/still shown in English/));
  });

  it('the dense language switch keeps its width in the toolbar (never squeezed to nothing)', () => {
    const doc = withTelugu();
    render(
      <FormFactorProvider value={formFactorFor({ w: 734, h: 343, coarse: true })}>
        <ReaderTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    const sw = within(screen.getByTestId('reader-toolbar')).getByRole('radiogroup', { name: 'Reading language' });
    expect(sw.className).toMatch(/\bshrink-0\b/);
    expect(screen.getByTestId('reader-toolbar-actions')).toContainElement(sw);
  });

  it('keeps the action row above the reader at regular heights', () => {
    const doc = makeSampleDoc();
    render(
      <FormFactorProvider value={formFactorFor({ w: 1024, h: 768, coarse: true })}>
        <ReaderTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    expect(screen.getByRole('toolbar', { name: 'Reader actions' })).toBeInTheDocument();
    expect(within(screen.getByTestId('reader-toolbar')).queryByRole('button', { name: 'Read full screen' })).toBeNull();
  });
});

// Declutter DC-1 (F1; clean-and-smooth.md C2): "Read full screen" is the Read tab's one full-screen entry. The inline
// reader's browser full-screen icon did a different thing with the same icon, and the Share & export sheet repeated it.
describe('ReaderTab: one full-screen entry', () => {
  const FULL_SCREEN = /^(Read full screen|Full screen|Exit full screen)\b/i;
  const fullScreenControls = () => screen.getAllByRole('button').filter((b) => FULL_SCREEN.test(computeAccessibleName(b)));

  it.each([
    ['a regular height (1280 × 800)', formFactorFor({ w: 1280, h: 800 })],
    ['a compact height (phone landscape)', formFactorFor({ w: 734, h: 343, coarse: true })]
  ])('at %s: exactly one full-screen control, with the Share & export sheet closed or open', (_label, ff) => {
    const doc = makeSampleDoc();
    render(
      <FormFactorProvider value={ff}>
        <ReaderTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    expect(fullScreenControls()).toHaveLength(1);
    const [only] = fullScreenControls();
    expect(computeAccessibleName(only)).toBe('Read full screen');
    expect(only).toHaveAttribute('data-action', 'read');
    expect(screen.getByRole('button', { name: 'Share & export' })).toHaveAttribute('data-action', 'share');
    const sheet = openSheet();
    expect(within(sheet).queryByRole('button', { name: /^Read full screen/ })).toBeNull();
    expect(fullScreenControls()).toHaveLength(1);
  });

  it('the inline reader is told to keep its browser full-screen icon off at every height', () => {
    const doc = makeSampleDoc();
    render(
      <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
        <ReaderTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    expect(within(screen.getByTestId('reader-toolbar')).queryByRole('button', { name: /^(Full screen|Exit full screen)$/ })).toBeNull();
    // "Read full screen" still opens the immersive reader.
    fireEvent.click(screen.getByRole('button', { name: 'Read full screen' }));
    expect(screen.getByTestId('immersive-reader')).toBeInTheDocument();
  });
});

// Declutter F9 / rubric C5 (DC-1): an editing row carries no price word when nothing beside it costs.
describe('ReaderTab: the Reader look panel says no price word', () => {
  it('neither the Reader look toggle nor its panel says "free"', () => {
    const doc = makeSampleDoc();
    render(
      <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
        <ReaderTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    const toggle = screen.getByRole('button', { name: 'Reader look' });
    expect(toggle.getAttribute('title') || '').not.toMatch(/\bfree\b/i);
    fireEvent.click(toggle);
    const panel = screen.getByRole('region', { name: 'Reader look' });
    expect(panel).toHaveTextContent('Readers can still change it for themselves');
    expect(panel.textContent || '').not.toMatch(/\bfree\b/i);
  });
});

describe('ReaderTab: the End card line of a comic made with all its parts', () => {
  const whole = (book: Partial<NonNullable<ComicDoc['book']>>): ComicDoc =>
    makeSampleDoc((d) => (d.book = { titlePage: false, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, auto: [], ...book }));
  const open = (doc: ComicDoc) => {
    render(
      <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
        <ReaderTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reader look' }));
  };

  it('shows the automatic credits until the person writes a line', () => {
    open(whole({ author: 'Mina Vale' }));
    expect(screen.getByPlaceholderText(/^Story by Mina Vale/)).toBeInTheDocument();
  });

  it('credits written in the book: says where they are instead of a field that changes nothing', () => {
    open(whole({ credits: ['For the harbour cats'] }));
    expect(screen.getByText('The End card shows your credits. Change them in Pages, under Book.')).toBeInTheDocument();
    expect(screen.queryByText('End card line')).toBeNull();
  });
});

// PROGRAM3 B25 / collisions C-15 (one "drawn" definition; DC-1 verifies it on the loop's fixture): a page with a picture is
// drawn, changed since or not, so the Read tab, the stage strip and the Board tab say the same number on heist-12p.
describe('ReaderTab: the reader and the stage strip agree on heist-12p', () => {
  it('"7 of 12 pages drawn · 1 changed", the strip’s own words', () => {
    vi.spyOn(Date, 'now').mockReturnValue(QA_NOW);
    const doc = makeQaDoc('heist-12p');
    expect(stageFacts(doc)).toMatchObject({ drawn: 7, current: 6, outOfDate: 1, pages: 12 });
    render(
      <FormFactorProvider value={formFactorFor({ w: 1280, h: 800 })}>
        <ReaderTab studio={makeStudio(doc)} doc={doc} />
      </FormFactorProvider>
    );
    expect(screen.getByTestId('reader-drawn').textContent).toBe('7 of 12 pages drawn · 1 changed');
    expect(comicStage(doc).progress).toBe('7 of 12 pages drawn · 1 changed');
  });
});
