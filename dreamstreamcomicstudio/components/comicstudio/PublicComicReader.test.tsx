// The public reader (sharing.md §7.2, reader.md §2.1, jsdom). Slug mode: the boot card paints before
// the snapshot arrives, the cover card opens the immersive reader with its intro, a ?p= deep link opens
// the inline reader, ?lang= picks a published edition, Download only when the author allows it, Report
// never for the owner, one "This link isn't active" for every dead link, analytics never for the owner,
// and the embed's minimal chrome. Project mode (legacy links + owner preview) keeps its states and the
// quiet relink of expired signed links.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicDoc } from '../../shared/comic/doc';
import type { PublicComicPayload } from '../../shared/comic/publication';
import { libraryReads } from '../../services/libraryDiscovery';
const memberSync = vi.hoisted(() => ({ record: vi.fn(), close: vi.fn(), options: [] as unknown[] }));
vi.mock('../../services/libraryReadingSync', () => ({
  createReadingRecorder: (_owner: string, _slug: string, options?: unknown) => {
    memberSync.options.push(options);
    return memberSync;
  }
}));
import { makeSampleDoc } from './board/__fixtures__/sampleDoc';
import { availableCachedPath, pageImageCache } from './immersive/pageImageCache';
import { legacyPagePath, signedLegacyPreview } from './legacyPreview.testkit';
import { readerEntryOnTop } from './immersive/useImmersive';
import { markIntroPlayed } from './immersive/readerPrefs';
import { ExportError } from './export/errors';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';

const api = vi.hoisted(() => ({
  loadPublicComic: vi.fn(),
  loadPublicComicBySlug: vi.fn(),
  trackPublicEvent: vi.fn<typeof import('./studioApi').trackPublicEvent>().mockResolvedValue(undefined),
  reportPublicComic: vi.fn(async () => undefined),
  // LAY-5: composed pages for the signed-in reader, read once on reaching the end (off unless a test turns them on).
  fetchCaps: vi.fn(async (_accountId: string) => ({ composedPages: false }) as Awaited<ReturnType<typeof import('./studioApi').fetchCaps>>)
}));
vi.mock('./studioApi', async (importOriginal) => ({ ...(await importOriginal<typeof import('./studioApi')>()), ...api }));
const pdfMock = vi.hoisted(() => ({ exportComicPdf: vi.fn() }));
vi.mock('./export/pdfExport', () => pdfMock);
const zipMock = vi.hoisted(() => ({ exportPngZip: vi.fn(), exportLanguagesZip: vi.fn() }));
vi.mock('./export/zipExport', () => zipMock);

// Imported after the mocks are registered.
const { PublicComicReader } = await import('./PublicComicReader');

const SLUG = 'AbCdEfGhIjKlMnOpQ';
/** A publication's asset key: published objects live at pub/<22-char key>/… */
const KEY = 'AbCdEfGhIjKlMnOpQrStUv';
const urls = { 'u/proj/pages/p1.png': 'https://signed.test/p1.png?token=a', 'u/proj/pages/p5.png': 'https://signed.test/p5.png?token=b' };

const snapshotDoc = (mutate?: (d: ComicDoc) => void): ComicDoc =>
  makeSampleDoc((d) => {
    d.cover.render = { status: 'ready', history: [], asset: { path: `pub/${KEY}/cover.webp`, source: 'generated', at: 0, w: 1000, h: 1500 } };
    d.pages.forEach((p, i) => {
      p.render = { status: 'ready', history: [], asset: { path: `pub/${KEY}/p${i + 1}.webp`, source: 'generated', at: 0, w: 1000, h: 1500 } };
    });
    mutate?.(d);
  });

const payload = (over: Partial<PublicComicPayload['publication']> = {}, doc = snapshotDoc()): PublicComicPayload => ({
  publication: {
    slug: SLUG,
    visibility: 'unlisted',
    languages: [],
    allowDownload: true,
    allowEmbed: true,
    publishedAt: 1,
    updatedAt: 1,
    card: { v: 1, title: 'The Saffron Thief', description: 'x', kindLabel: 'Comic', pageCount: 6, aspect: '2:3', og: {}, i18n: {} },
    ...over
  },
  doc,
  urls: Object.fromEntries(
    [doc.cover.render.asset, ...doc.pages.map((p) => p.render.asset)].filter(Boolean).map((a) => [a!.path, `https://public.test/${a!.path}`])
  )
});

const setBoot = (boot: Record<string, unknown>) => {
  const el = document.createElement('script');
  el.type = 'application/json';
  el.id = 'ds-share-boot';
  el.textContent = JSON.stringify(boot);
  document.body.appendChild(el);
};

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  [pdfMock.exportComicPdf, zipMock.exportPngZip, zipMock.exportLanguagesZip].forEach((f) => f.mockReset());
  api.trackPublicEvent.mockResolvedValue(undefined);
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
  window.history.replaceState(null, '', `/c/${SLUG}`);
});
afterEach(async () => {
  // A test that ends with the full-screen reader open: unmount it now and let its history entry's pop land, since
  // closing writes the page it closed on (?p=) onto the entry underneath. Left to RTL's own cleanup, the next test's
  // beforeEach resets the history state before that pop runs, the pop never happens, and the reader's bounded-wait
  // fallback writes ?p= into a LATER test's address 1 s on, which then opens deep-linked (no cover card).
  cleanup();
  await waitFor(() => expect(readerEntryOnTop()).toBe(false));
  await new Promise((r) => setTimeout(r, 0));
  document.getElementById('ds-share-boot')?.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
});

describe('PublicComicReader — share link (/c/<slug>)', () => {
  it('paints the boot card at once, then opens the comic in the immersive reader with its intro', async () => {
    setBoot({ slug: SLUG, card: { title: 'The Saffron Thief', description: 'A pickpocket steals saffron.', coverUrl: 'https://cdn.test/cover.jpg', aspect: '2:3', pageCount: 6, creator: 'mira' } });
    const d = deferred<PublicComicPayload>();
    api.loadPublicComicBySlug.mockReturnValue(d.promise);
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    // Before the snapshot arrives: the cover card from the boot data, its Read button waiting.
    expect(screen.getByRole('heading', { level: 1, name: 'The Saffron Thief' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Cover of The Saffron Thief' })).toHaveAttribute('src', 'https://cdn.test/cover.jpg');
    expect(screen.getByText('by mira')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Opening/ })).toBeDisabled();
    d.resolve(payload());
    const read = await screen.findByRole('button', { name: /Start reading/ });
    expect(screen.getByRole('img', { name: 'Cover of The Saffron Thief' })).toHaveAttribute('src', 'https://cdn.test/cover.jpg');
    fireEvent.click(read);
    const dialog = screen.getByTestId('immersive-reader');
    expect(dialog).toHaveAttribute('data-phase', 'intro');
    expect(api.loadPublicComicBySlug).toHaveBeenCalledWith(SLUG, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it.each([false, true])('warms only the first page’s small variant after cover load (Save-Data: %s)', async (saveData) => {
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'connection');
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData, effectiveType: '4g' } });
    try {
      const d = snapshotDoc((comic) => {
        for (const p of comic.pages) p.render.asset!.variants = [{ path: p.render.asset!.path.replace('.webp', '-480.webp'), w: 480, h: 720 }];
      });
      const data = payload({}, d);
      for (const p of d.pages) {
        const { path } = p.render.asset!.variants![0];
        data.urls[path] = `https://public.test/${path}`;
      }
      api.loadPublicComicBySlug.mockResolvedValue(data);
      const ensure = vi.spyOn(pageImageCache, 'ensure');
      render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
      const read = await screen.findByRole('button', { name: /Start reading/ });
      expect(ensure).not.toHaveBeenCalled();
      fireEvent.load(screen.getByRole('img', { name: /Cover of/ }));
      if (saveData) {
        fireEvent.focus(read);
        expect(ensure).not.toHaveBeenCalled();
      } else {
        const path = d.pages[0].render.asset!.variants![0].path;
        fireEvent.focus(read);
        expect(ensure).toHaveBeenCalledExactlyOnceWith(path, data.urls[path], 'next');
      }
    } finally {
      if (descriptor) Object.defineProperty(navigator, 'connection', descriptor);
      else Reflect.deleteProperty(navigator, 'connection');
    }
  });

  it('says "This link isn’t active" for any dead link — no retry, no hint of why', async () => {
    api.loadPublicComicBySlug.mockRejectedValue(Object.assign(new Error('nope'), { kind: 'not_found', status: 404 }));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    expect(await screen.findByText('This link isn’t active')).toBeInTheDocument();
    expect(screen.getByText('The creator may have turned this link off.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Go to DreamStream/ })).toHaveAttribute('href', '/');
  });

  it('/c/<slug>/embed with embedding turned off: shows the same "This link isn’t active" the server answered, not the comic', async () => {
    window.history.replaceState(null, '', `/c/${SLUG}/embed`);
    setBoot({ notFound: true }); // what functions/c/[[path]].ts injects for /embed when allowEmbed is false
    api.loadPublicComicBySlug.mockResolvedValue(payload({ allowEmbed: false }));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG, embed: true }} />);
    expect(await screen.findByText('This link isn’t active')).toBeInTheDocument();
    expect(screen.queryByTestId('comic-reader')).toBeNull();
    expect(api.loadPublicComicBySlug).not.toHaveBeenCalled();
    expect(document.title).not.toMatch(/Saffron/);
  });

  it('treats a malformed slug as the same dead link without asking the server', async () => {
    render(<PublicComicReader source={{ kind: 'slug', slug: '' }} />);
    expect(await screen.findByText('This link isn’t active')).toBeInTheDocument();
    expect(api.loadPublicComicBySlug).not.toHaveBeenCalled();
  });

  it('offers Try again for network trouble', async () => {
    api.loadPublicComicBySlug.mockRejectedValueOnce(Object.assign(new Error("Couldn't reach the studio server."), { kind: 'network', status: 0 }));
    api.loadPublicComicBySlug.mockResolvedValueOnce(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    expect(await screen.findByText("Couldn't reach the studio server.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByRole('button', { name: /Start reading/ })).toBeInTheDocument();
    expect(api.loadPublicComicBySlug).toHaveBeenCalledTimes(2);
  });

  it('opens a ?p= deep link straight in the inline reader at that page', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} start={{ page: 3 }} />);
    await waitFor(() => expect(screen.getByTestId('public-comic-reader')).toHaveAttribute('data-view', 'inline'));
    await waitFor(() => expect(screen.getAllByTestId('reader-page').map((el) => el.getAttribute('data-key'))).toContain('pg_3'));
    expect(screen.queryByTestId('reader-cover-card')).toBeNull();
  });

  it('suggests the old link’s language but lets the recipient choose before reading and sharing', async () => {
    window.history.replaceState(null, '', `/c/${SLUG}?lang=te`);
    const doc = snapshotDoc((d) => {
      d.i18n = { editions: { te: { lang: 'te', lines: {}, balloons: {}, brief: { title: { text: 'కుంకుమపువ్వు దొంగ', status: 'edited', sourceHash: 'h' } }, register: 'neutral' } as never }, glossary: [] };
    });
    api.loadPublicComicBySlug.mockResolvedValue(payload({ languages: ['en', 'te'], defaultLang: 'te' }, doc));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'కుంకుమపువ్వు దొంగ' })).toBeInTheDocument();
    const choice = screen.getByRole('combobox');
    expect(choice).toHaveValue('te');
    expect(api.trackPublicEvent).not.toHaveBeenCalled();
    fireEvent.change(choice, { target: { value: 'en' } });
    fireEvent.click(screen.getByRole('button', { name: 'Read on this page' }));
    expect(await screen.findByTestId('comic-reader')).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).has('lang')).toBe(false);
    expect(window.localStorage.getItem('comicstudio.reader.lang')).toBeNull();
    await waitFor(() => expect(api.trackPublicEvent).toHaveBeenCalledWith(SLUG, expect.objectContaining({ type: 'view', lang: 'en' })));
    const header = within(screen.getByTestId('public-reader-header'));
    expect(header.getByRole('button', { name: 'Read in: English' })).toBeInTheDocument();
    fireEvent.click(header.getByRole('button', { name: 'Share' }));
    const whatsapp = await screen.findByRole('menuitem', { name: 'WhatsApp' });
    expect(decodeURIComponent(whatsapp.getAttribute('href')!)).toContain(`/c/${SLUG}`);
    expect(decodeURIComponent(whatsapp.getAttribute('href')!)).not.toContain('lang=en');
  });

  it('asks each visit and suggests the publication default, independent of a saved language on the same device', async () => {
    const doc = snapshotDoc((d) => {
      d.i18n = { editions: { te: { lang: 'te', lines: {}, balloons: {}, brief: { title: { text: 'కుంకుమపువ్వు దొంగ', status: 'edited', sourceHash: 'h' } }, register: 'neutral' } as never }, glossary: [] };
    });
    api.loadPublicComicBySlug.mockResolvedValue(payload({ languages: ['en', 'te'], defaultLang: 'te' }, doc));
    const { unmount } = render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'కుంకుమపువ్వు దొంగ' })).toBeInTheDocument();
    unmount();
    window.localStorage.setItem('comicstudio.reader.lang', 'en');
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    expect(await screen.findByRole('combobox')).toHaveValue('te');
  });

  it('retains a multilingual link’s starting page after the visitor confirms their language', async () => {
    window.history.replaceState(null, '', `/c/${SLUG}?p=3`);
    const doc = snapshotDoc((d) => {
      d.i18n = { editions: { te: { lang: 'te', lines: {}, balloons: {}, register: 'neutral' } as never }, glossary: [] };
    });
    api.loadPublicComicBySlug.mockResolvedValue(payload({ languages: ['en', 'te'] }, doc));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    expect(await screen.findByRole('combobox', { name: 'Choose a language' })).toHaveValue('en');
    expect(screen.queryByTestId('comic-reader')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start reading' }));
    await waitFor(() => expect(screen.getAllByTestId('reader-page').map((el) => el.getAttribute('data-key'))).toContain('pg_3'));
    expect(screen.queryByTestId('reader-cover-card')).toBeNull();
  });

  it('offers downloads only when the author allows them', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload({ allowDownload: false }));
    const { unmount } = render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    await screen.findByRole('button', { name: /Start reading/ });
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
    unmount();
    pdfMock.exportComicPdf.mockResolvedValue({ fileName: 'x.pdf', pages: 7, failed: [], skipped: [] });
    api.loadPublicComicBySlug.mockResolvedValue(payload({ allowDownload: true }));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download PDF' }));
    await waitFor(() => expect(screen.getByText('Downloaded the PDF.')).toBeInTheDocument());
    // Built from the public images in the browser — nothing server-side, nothing private: only
    // pub/<22-char key>/ objects, through the edge's https URL, never a draft or anything else.
    const urlFor = pdfMock.exportComicPdf.mock.calls[0][1] as (a: unknown) => string | undefined;
    expect(urlFor({ path: `pub/${KEY}/p1.webp`, source: 'generated', at: 0 })).toBe(`https://public.test/pub/${KEY}/p1.webp`);
    expect(urlFor({ path: 'u/someone/private.png', source: 'generated', at: 0 })).toBeUndefined();
    expect(urlFor({ path: 'pub/short/p1.webp', source: 'generated', at: 0 })).toBeUndefined();
    expect(urlFor('https://evil.example/x.png')).toBeUndefined();
    expect(urlFor({ path: `pub/${KEY}/p1.webp`, source: 'generated', at: 0, safety: { assessed: 'X', at: 1 } })).toBeUndefined();
  });

  it('downloads only PUBLISHED languages: a reader on an unpublished source is offered the published edition, by name', async () => {
    pdfMock.exportComicPdf.mockResolvedValue({ fileName: 'x-te.pdf', pages: 2, failed: [], skipped: [] });
    const doc = snapshotDoc((d) => {
      d.i18n = { editions: { te: { lang: 'te', lines: {}, balloons: {}, register: 'neutral' } as never }, glossary: [] };
    });
    window.localStorage.setItem('comicstudio.reader.lang', 'en');
    api.loadPublicComicBySlug.mockResolvedValue(payload({ languages: ['te'] }, doc));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    expect(screen.queryByRole('menuitem', { name: /all .* languages/ })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download PDF (Telugu)' }));
    await waitFor(() => expect(screen.getByText('Downloaded the PDF (Telugu).')).toBeInTheDocument());
    const [passedDoc, , opts] = pdfMock.exportComicPdf.mock.calls[0] as [ComicDoc, unknown, { lang?: string }];
    // The snapshot in its source language (the exporter localizes it to the published edition).
    expect(passedDoc.format.language).toBe('en');
    expect(passedDoc.i18n?.editions.te).toBeDefined();
    expect(opts.lang).toBe('te');
  });

  it('offers every published language as one ZIP and shows the export’s notice', async () => {
    const FONT = 'Some lettering fonts didn’t load, so the file may use a fallback font. Try again in a moment for the exact lettering.';
    zipMock.exportLanguagesZip.mockResolvedValue({ fileName: 'x-all-languages.zip', files: 4, failed: [], skipped: [], languages: ['en', 'te'], notice: FONT });
    const doc = snapshotDoc((d) => {
      d.i18n = { editions: { te: { lang: 'te', lines: {}, balloons: {}, register: 'neutral' } as never }, glossary: [] };
    });
    api.loadPublicComicBySlug.mockResolvedValue(payload({ languages: ['en', 'te'] }, doc));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download all 2 languages (.zip)' }));
    await waitFor(() => expect(screen.getByText(`Downloaded 2 languages, a folder each. ${FONT}`)).toBeInTheDocument());
    const [, urlFor, opts] = zipMock.exportLanguagesZip.mock.calls[0] as [ComicDoc, (a: unknown) => string | undefined, { languages?: string[] }];
    expect(opts.languages).toEqual(['en', 'te']);
    expect(urlFor({ path: 'u/someone/private.png', source: 'generated', at: 0 })).toBeUndefined();
  });

  it('an export that refuses (too big for the device) says why, and the reader keeps working', async () => {
    // The real refusal (zipExport → zipTooBigMessage) is an ExportError, whose message is written for the reader.
    zipMock.exportPngZip.mockRejectedValue(
      new ExportError('This book has too many pages to zip on this device (it would need about 900 MB of memory). Download the PDF instead — it keeps every page in one smaller file — or use a computer.', 'too_big')
    );
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download page images (.zip)' }));
    expect(await screen.findByText(/Couldn’t prepare the download: This book has too many pages to zip on this device/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start reading/ })).toBeEnabled();
  });

  it('a download that fails for any other reason says so calmly — never the raw error', async () => {
    pdfMock.exportComicPdf.mockRejectedValue(new TypeError('Failed to fetch https://public.test/pub/x/p1.webp (net::ERR_CONNECTION_RESET)'));
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download PDF' }));
    expect(await screen.findByText('Couldn’t prepare the download. Please try again.')).toBeInTheDocument();
    expect(screen.queryByText(/Failed to fetch|ERR_CONNECTION_RESET/)).toBeNull();
  });

  it('the full-screen reader’s Download is the gated public download (pub/ images only), never its built-in PDF from display URLs', async () => {
    pdfMock.exportComicPdf.mockResolvedValue({ fileName: 'x.pdf', pages: 6, failed: [], skipped: [] });
    const p = payload();
    markIntroPlayed(p.doc.id);
    api.loadPublicComicBySlug.mockResolvedValue(p);
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    fireEvent.click(await screen.findByRole('button', { name: /Start reading/ }));
    const dialog = await screen.findByTestId('immersive-reader');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(pdfMock.exportComicPdf).toHaveBeenCalledTimes(1));
    // downloadPublicComic's resolver: only pub/<22-char key>/ objects through the edge's https URL —
    // the reader's display resolver would hand back any absolute URL as is.
    const urlFor = pdfMock.exportComicPdf.mock.calls[0][1] as (a: unknown) => string | undefined;
    expect(urlFor('https://evil.example/x.png')).toBeUndefined();
    expect(urlFor({ path: 'u/someone/private.png', source: 'generated', at: 0 })).toBeUndefined();
    expect(urlFor({ path: `pub/${KEY}/p1.webp`, source: 'generated', at: 0 })).toBe(`https://public.test/pub/${KEY}/p1.webp`);
    // The full-screen reader covers the page's notice, so it repeats the host's line itself.
    await waitFor(() => expect(within(dialog).getByText('Downloaded the PDF.')).toBeInTheDocument());
  });

  it('the full-screen reader opened from the inline view (a ?p= deep link → Full screen) offers the same gated Download (publish-share-reader-05)', async () => {
    pdfMock.exportComicPdf.mockResolvedValue({ fileName: 'x.pdf', pages: 6, failed: [], skipped: [] });
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} start={{ page: 1 }} />);
    const inline = await screen.findByTestId('comic-reader');
    // The header carries Download; the inline toolbar adds no second entry for it.
    expect(await screen.findByRole('button', { name: 'Download' })).toBeInTheDocument();
    const inlineMenu = within(inline).getByRole('button', { name: 'More' });
    fireEvent.click(inlineMenu);
    expect(within(inline).queryByRole('menuitem', { name: /Download/ })).toBeNull();
    fireEvent.click(inlineMenu);
    fireEvent.click(within(inline).getByRole('button', { name: /Full screen/ }));
    const dialog = await screen.findByTestId('immersive-reader');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(pdfMock.exportComicPdf).toHaveBeenCalledTimes(1));
    // The share link's gated download (pub/ objects only), never the reader's built-in PDF.
    const urlFor = pdfMock.exportComicPdf.mock.calls[0][1] as (a: unknown) => string | undefined;
    expect(urlFor('https://evil.example/x.png')).toBeUndefined();
    expect(urlFor({ path: `pub/${KEY}/p1.webp`, source: 'generated', at: 0 })).toBe(`https://public.test/pub/${KEY}/p1.webp`);
  });

  it('the full-screen reader opened from the inline view offers no Download when the author turned downloads off', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload({ allowDownload: false }));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} start={{ page: 1 }} />);
    const inline = await screen.findByTestId('comic-reader');
    fireEvent.click(within(inline).getByRole('button', { name: /Full screen/ }));
    const dialog = await screen.findByTestId('immersive-reader');
    expect(within(dialog).queryByRole('button', { name: /PDF|Download/i })).toBeNull();
  });

  it('the full-screen reader offers no Download when the author turned downloads off', async () => {
    const p = payload({ allowDownload: false });
    markIntroPlayed(p.doc.id);
    api.loadPublicComicBySlug.mockResolvedValue(p);
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    fireEvent.click(await screen.findByRole('button', { name: /Start reading/ }));
    const dialog = await screen.findByTestId('immersive-reader');
    expect(within(dialog).queryByRole('button', { name: /PDF|Download/i })).toBeNull();
    expect(pdfMock.exportComicPdf).not.toHaveBeenCalled();
  });

  it('the embed’s Download goes through the same gated public download', async () => {
    pdfMock.exportComicPdf.mockResolvedValue({ fileName: 'x.pdf', pages: 6, failed: [], skipped: [] });
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG, embed: true }} />);
    await screen.findByTestId('comic-reader');
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Download/ }));
    await waitFor(() => expect(pdfMock.exportComicPdf).toHaveBeenCalled());
    const urlFor = pdfMock.exportComicPdf.mock.calls[0][1] as (a: unknown) => string | undefined;
    expect(urlFor('https://evil.example/x.png')).toBeUndefined();
    expect(urlFor({ path: `pub/${KEY}/p1.webp`, source: 'generated', at: 0 })).toBe(`https://public.test/pub/${KEY}/p1.webp`);
  });

  it('a snapshot without publication info offers no download (never the language on screen, even with the boot switch on)', async () => {
    setBoot({ slug: SLUG, allowDownload: true, card: { title: 'The Saffron Thief', description: 'x', aspect: '2:3', pageCount: 6 } });
    const doc = snapshotDoc();
    const { publication: _omit, ...noPublication } = payload({}, doc);
    api.loadPublicComicBySlug.mockResolvedValue(noPublication as unknown as PublicComicPayload);
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    fireEvent.click(await screen.findByRole('button', { name: /Start reading/ }));
    const dialog = await screen.findByTestId('immersive-reader');
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /PDF|Download/i })).toBeNull();
    expect(pdfMock.exportComicPdf).not.toHaveBeenCalled();
  });

  it('an embed whose author turned downloads off offers none', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload({ allowDownload: false }));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG, embed: true }} />);
    await screen.findByTestId('comic-reader');
    // The ⋯ menu still offers Report, but no download of any kind.
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menuitem', { name: 'Report this comic' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Download/ })).toBeNull();
  });

  it('records a share for the selected action after opening the menu', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText }, userAgent: 'test' });
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} identityReady />);
    await screen.findByRole('button', { name: /Start reading/ });
    const share = within(screen.getByTestId('public-reader-header')).getByRole('button', { name: 'Share' });
    fireEvent.click(share);
    const copy = await screen.findByRole('menuitem', { name: 'Copy link' });
    const shares = () => api.trackPublicEvent.mock.calls.filter((c) => c[1].type === 'share');
    expect(shares()).toHaveLength(0);
    fireEvent.click(copy);
    await waitFor(() => expect(shares()).toHaveLength(1));
    expect(shares()[0][1]).toMatchObject({ channel: 'copy' });
    fireEvent.click(copy);
    expect(shares()).toHaveLength(1);
  });

  it('copies an explicit published page link with no reader identity or private parameters', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText }, userAgent: 'test' });
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} identityReady start={{ page: 2 }} />);
    const more = within(await screen.findByTestId('public-reader-header')).getByRole('button', { name: 'More' });
    fireEvent.click(more);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy link to page 2' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`https://comics.dreamstreamstudio.ai/c/${SLUG}?p=2&via=copy`));
    expect(api.trackPublicEvent).toHaveBeenCalledWith(SLUG, expect.objectContaining({type: 'share', channel: 'copy'}));
  });

  it('offers a page-specific link from full-screen reading settings', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: { writeText }, userAgent: 'test' });
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} identityReady isOwner start={{ page: 2 }} />);
    const inline = await screen.findByTestId('comic-reader');
    fireEvent.click(within(inline).getByRole('button', { name: 'Full screen' }));
    const reader = await screen.findByTestId('immersive-reader');
    fireEvent.click(within(reader).getByRole('button', { name: /Reader settings|Reading settings|^Settings$/i }));
    fireEvent.click(within(reader).getByRole('button', { name: 'Copy link to page 2' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`https://comics.dreamstreamstudio.ai/c/${SLUG}?p=2&via=copy`));
    expect(api.trackPublicEvent).not.toHaveBeenCalled();
  });

  it('Report waits until the reader is known (never flashes for the owner while identity loads)', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    const { rerender } = render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} identityReady={false} />);
    await screen.findByRole('button', { name: /Start reading/ });
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    rerender(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} identityReady />);
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
  });

  it('lets readers report the comic, but never shows Report to its owner', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    const { unmount } = render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} isOwner />);
    await screen.findByRole('button', { name: /Start reading/ });
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    unmount();
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    await screen.findByRole('button', { name: /Start reading/ });
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Report this comic' }));
    expect(await screen.findByRole('heading', { name: 'Report this comic' })).toBeInTheDocument();
  });

  it('counts a view once identity has settled, and never for the owner', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    const { rerender } = render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} identityReady={false} />);
    await screen.findByRole('button', { name: /Start reading/ });
    expect(api.trackPublicEvent).not.toHaveBeenCalled();
    rerender(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} identityReady />);
    await waitFor(() => expect(api.trackPublicEvent).toHaveBeenCalledWith(SLUG, expect.objectContaining({ type: 'view' })));
    expect(api.trackPublicEvent).toHaveBeenCalledTimes(1);
  });

  it('a link opened from a share action (?via=) counts its view under that channel and keeps a clean address', async () => {
    window.history.replaceState(null, '', `/c/${SLUG}?via=whatsapp`);
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    await waitFor(() => expect(api.trackPublicEvent).toHaveBeenCalledWith(SLUG, expect.objectContaining({ type: 'view', channel: 'whatsapp' })));
    // The channel tag is gone from the address (the reader's own page sync may add ?p= meanwhile).
    expect(new URLSearchParams(window.location.search).has('via')).toBe(false);
  });

  it('counts "complete" only after reading through to the end, never for a link that opens on the last page', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} start={{ page: 6 }} />);
    const reader = await screen.findByTestId('comic-reader');
    await waitFor(() => expect(api.trackPublicEvent).toHaveBeenCalledWith(SLUG, expect.objectContaining({ type: 'view' })));
    const types = () => api.trackPublicEvent.mock.calls.map((c) => (c as unknown[])[1] as { type: string }).map((e) => e.type);
    expect(types()).not.toContain('complete');
    fireEvent.keyDown(reader, { key: 'ArrowLeft' });
    expect(types()).not.toContain('complete');
    fireEvent.keyDown(reader, { key: 'ArrowRight' });
    await waitFor(() => expect(types()).toContain('complete'));
    expect(types().filter((t) => t === 'complete')).toHaveLength(1);
  });

  it('keeps the rating badge on phones (in the reader toolbar) and the inline reader clear of a landscape notch', async () => {
    const doc = snapshotDoc((d) => {
      (d as unknown as { safety: unknown }).safety = { publish: { ok: true, rating: 'PG', checkedAt: 1 } };
    });
    api.loadPublicComicBySlug.mockResolvedValue(payload({}, doc));
    render(
      <FormFactorProvider value={formFactorFor({ w: 390, h: 844, coarse: true })}>
        <PublicComicReader source={{ kind: 'slug', slug: SLUG }} start={{ page: 2 }} />
      </FormFactorProvider>
    );
    const toolbar = await screen.findByTestId('reader-toolbar');
    expect(toolbar.querySelector('[role="img"][aria-label="Rated PG"]')).not.toBeNull();
    const main = screen.getByTestId('public-comic-reader').querySelector('main')!;
    expect(main.style.paddingLeft).toBe('var(--sa-left)');
    expect(main.style.paddingRight).toBe('var(--sa-right)');
  });

  it('on a 360 px phone: no author working status, and Full screen stays on the toolbar row', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 740, configurable: true });
    // Pages 1–2 drawn, page 3 out of date, the rest not drawn: what the studio would call "2 of N pages drawn · 1 out of date".
    const doc = snapshotDoc((d) =>
      d.pages.forEach((p, i) => {
        if (i === 2) p.render = { ...p.render, status: 'stale' };
        if (i > 2) p.render = { status: 'none', history: [] };
      })
    );
    api.loadPublicComicBySlug.mockResolvedValue(payload({}, doc));
    render(
      <FormFactorProvider value={formFactorFor({ w: 360, h: 740, coarse: true })}>
        <PublicComicReader source={{ kind: 'slug', slug: SLUG }} start={{ page: 1 }} />
      </FormFactorProvider>
    );
    const toolbar = await screen.findByTestId('reader-toolbar');
    // A reader never sees how far the drawing got, not even as screen-reader text.
    expect(screen.queryByTestId('reader-drawn')).toBeNull();
    expect(screen.getByTestId('public-comic-reader').textContent).not.toMatch(/pages? drawn|out of date/);
    // One row: the leading controls scroll sideways, the trailing group (with Full screen) never wraps under them.
    expect(toolbar.className).toContain('flex-nowrap');
    expect(toolbar.className).not.toContain('flex-wrap');
    const actions = within(toolbar).getByTestId('reader-toolbar-actions');
    expect(actions.className).toMatch(/\bshrink-0\b/);
    const full = within(actions).getByRole('button', { name: 'Full screen' });
    expect(full).toHaveAttribute('data-action', 'read');
    expect(within(toolbar).getByTestId('reader-toolbar-lead').className).toMatch(/\boverflow-x-auto\b/);
  });

  it('sends nothing for the owner reading their own link', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} isOwner identityReady />);
    await screen.findByRole('button', { name: /Start reading/ });
    await new Promise((r) => setTimeout(r, 20));
    expect(api.trackPublicEvent).not.toHaveBeenCalled();
  });

  it('names the studio it was made with, linking to its front page (a full navigation out of /c/*); no sign-up invitation while sign-up is closed', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    await screen.findByRole('button', { name: /Start reading/ });
    expect(screen.getByRole('link', { name: 'Made with Comic Studio' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('link', { name: /make your own/i })).toBeNull();
  });

  it('embeds with minimal chrome: the reader itself, "Open on DreamStream", no call to action', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG, embed: true }} />);
    expect(await screen.findByTestId('comic-reader')).toBeInTheDocument();
    expect(screen.queryByTestId('public-reader-header')).toBeNull();
    expect(screen.getByRole('link', { name: /Open on DreamStream/ })).toHaveAttribute('href', `https://comics.dreamstreamstudio.ai/c/${SLUG}`);
    expect(screen.getByRole('link', { name: /Open on DreamStream/ })).toHaveAttribute('target', '_blank');
    expect(screen.queryByRole('link', { name: /make your own|Made with Comic Studio/i })).toBeNull();
  });
});

describe('PublicComicReader — project link and owner preview', () => {
  it('shows a loading state, then the title, logline and the comic', async () => {
    const d = deferred<unknown>();
    api.loadPublicComic.mockReturnValue(d.promise);
    render(<PublicComicReader projectId="proj_1" />);
    expect(screen.getByText('Opening the comic…')).toBeInTheDocument();
    d.resolve({ doc: makeSampleDoc(), urls });
    expect(await screen.findByRole('heading', { name: 'The Saffron Thief' })).toBeInTheDocument();
    expect(screen.getByText('A pickpocket steals saffron to pay for her brother’s surgery.')).toBeInTheDocument();
    expect(api.loadPublicComic).toHaveBeenCalledWith('proj_1', expect.objectContaining({ signal: expect.any(AbortSignal) }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('https://signed.test/p1.png?token=a', expect.anything()));
  });

  it('says plainly when the comic is not published', async () => {
    api.loadPublicComic.mockRejectedValue(Object.assign(new Error('nope'), { kind: 'not_found', status: 404 }));
    render(<PublicComicReader source={{ kind: 'project', projectId: 'proj_1' }} />);
    expect(await screen.findByText('This comic isn’t available')).toBeInTheDocument();
    expect(screen.getByText("This comic isn't published, or its creator made it private.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
  });

  it('offers a retry for network trouble', async () => {
    api.loadPublicComic.mockRejectedValueOnce(Object.assign(new Error("Couldn't reach the studio server."), { kind: 'network', status: 0 }));
    api.loadPublicComic.mockResolvedValueOnce({ doc: makeSampleDoc(), urls });
    render(<PublicComicReader projectId="proj_1" />);
    expect(await screen.findByText("Couldn't reach the studio server.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByRole('heading', { name: 'The Saffron Thief' })).toBeInTheDocument();
    expect(api.loadPublicComic).toHaveBeenCalledTimes(2);
  });

  it('closes when asked, and has no close button without onClose', async () => {
    api.loadPublicComic.mockResolvedValue({ doc: makeSampleDoc(), urls });
    const onClose = vi.fn();
    const { unmount } = render(<PublicComicReader projectId="proj_1" onClose={onClose} />);
    await screen.findByRole('heading', { name: 'The Saffron Thief' });
    fireEvent.click(screen.getByRole('button', { name: 'Close reader' }));
    expect(onClose).toHaveBeenCalled();
    unmount();
    render(<PublicComicReader projectId="proj_1" />);
    await screen.findByRole('heading', { name: 'The Saffron Thief' });
    expect(screen.queryByRole('button', { name: 'Close reader' })).toBeNull();
  });

  it('refreshes expired image links quietly when an image fails', async () => {
    api.loadPublicComic.mockResolvedValue({ doc: makeSampleDoc(), urls });
    render(<PublicComicReader projectId="proj_1" />);
    await screen.findByRole('heading', { name: 'The Saffron Thief' });
    const img = await screen.findByRole('img', { name: /Page 1/ });
    fireEvent.error(img);
    await waitFor(() => expect(api.loadPublicComic).toHaveBeenCalledTimes(2));
    // Still reading — no loading screen flash.
    expect(screen.getByRole('heading', { name: 'The Saffron Thief' })).toBeInTheDocument();
    expect(screen.queryByText('Opening the comic…')).toBeNull();
  });

  it('switches a decoded legacy page to its newly signed private copy and masks it on the next omission', async () => {
    const path = legacyPagePath;
    const doc = makeSampleDoc();
    doc.pages[0].render.asset = { ...doc.pages[0].render.asset!, path, variants: [] };
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const first = signedLegacyPreview(path, 'comic-assets', now);
    const second = signedLegacyPreview(path, 'comic-private', now + 271_000);
    try {
      api.loadPublicComic.mockResolvedValueOnce({ doc, urls: { [path]: first } })
        .mockResolvedValueOnce({ doc, urls: { [path]: second } }).mockResolvedValueOnce({ doc, urls: {} });
      render(<PublicComicReader projectId="proj_1" isOwner />);
      const image = () => screen.queryByRole('img', { name: /Page 1/ });
      await waitFor(() => expect(image()).toBeInTheDocument());
      const oldSrc = image()!.getAttribute('src');
      now += 271_000;
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => {
        const key = availableCachedPath(path, () => second);
        expect(pageImageCache.get(key!)?.state).toBe('ready');
        expect(image()).toBeInTheDocument();
        expect(image()!.getAttribute('src')).not.toBe(oldSrc);
      });
      now += 271_000;
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(image()).toBeNull());
      expect(screen.getByRole('heading', { name: 'The Saffron Thief' })).toBeInTheDocument();
      expect(api.loadPublicComic).toHaveBeenCalledTimes(3);
    } finally { clock.mockRestore(); }
  });

  it('renews a five-minute owner preview on waking and removes it on lost access', async () => {
    const path = 'u/member/p/proj_1/img/draft-v1-12345678-1234-4000-8000-123456789abc.webp';
    const doc = makeSampleDoc();
    doc.pages[0].render.asset = { ...doc.pages[0].render.asset!, path };
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      api.loadPublicComic.mockResolvedValueOnce({ doc, urls: { [path]: 'https://signed.test/first' } })
        .mockResolvedValueOnce({ doc, urls: { [path]: 'https://signed.test/second' } })
        .mockRejectedValueOnce(Object.assign(new Error('Private'), { status: 403 }));
      render(<PublicComicReader projectId="proj_1" isOwner />);
      expect(await screen.findByRole('img', { name: /Page 1/ })).toBeInTheDocument();
      expect(pageImageCache.get(path)?.url).toBe('https://signed.test/first');
      expect(api.loadPublicComic).toHaveBeenCalledTimes(1);
      now += 271_000;
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(api.loadPublicComic).toHaveBeenCalledTimes(2));
      expect(screen.getByRole('img', { name: /Page 1/ })).toBeInTheDocument();
      now += 271_000;
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(screen.queryByRole('img', { name: /Page 1/ })).toBeNull());
      expect(api.loadPublicComic).toHaveBeenCalledTimes(3);
    } finally {
      clock.mockRestore();
    }
  });

  it('never offers Report on a project link (no public slug), and downloads only to the owner', async () => {
    api.loadPublicComic.mockResolvedValue({ doc: makeSampleDoc(), urls });
    const { unmount } = render(<PublicComicReader projectId="proj_1" />);
    await screen.findByRole('heading', { name: 'The Saffron Thief' });
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByRole('menuitem', { name: /Report/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Download/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
    unmount();
    render(<PublicComicReader projectId="proj_1" isOwner />);
    await screen.findByRole('heading', { name: 'The Saffron Thief' });
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });
});

// The host decides which End card actions a reader gets (sharepage SPEC §5.0.5): a visitor gets Browse the Library
// (the one filled link when there is nothing to read next) and "Make comics like this" (register interest) beside
// it; the owner never gets register interest; an embed gets neither, so Read again stays the filled button.
describe('PublicComicReader — the End card the host gives', () => {
  const endCardOf = async (props: Partial<React.ComponentProps<typeof PublicComicReader>> = {}, embed = false) => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG, embed }} start={{ page: 1 }} {...props} />);
    fireEvent.keyDown(await screen.findByTestId('comic-reader'), { key: 'End' });
    return screen.findByTestId('end-card');
  };

  it('a visitor: the filled "Browse the Library" and the outlined "Make comics like this" to register interest', async () => {
    const card = await endCardOf();
    const library = within(card).getByRole('link', { name: 'Browse the Library' });
    expect(library).toHaveAttribute('data-primary');
    expect(library).toHaveAttribute('href', '/?view=gallery');
    const make = within(card).getByRole('link', { name: 'Make comics like this' });
    expect(make).not.toHaveAttribute('data-primary');
    expect(make.getAttribute('href')).toMatch(/\/#register$/);
    expect(make.className.split(/\s+/)).toContain('border');
    expect(card.querySelectorAll('[data-primary]')).toHaveLength(1);
  });

  it('the owner reading their own link: the Library, but never "Make comics like this"', async () => {
    const card = await endCardOf({ isOwner: true });
    expect(within(card).getByRole('link', { name: 'Browse the Library' })).toHaveAttribute('data-primary');
    expect(within(card).queryByRole('link', { name: 'Make comics like this' })).toBeNull();
  });

  it('an embed (/c/<slug>/embed): neither link, and Read again is the one filled button', async () => {
    window.history.replaceState(null, '', `/c/${SLUG}/embed`);
    const card = await endCardOf({}, true);
    expect(within(card).queryByRole('link', { name: 'Browse the Library' })).toBeNull();
    expect(within(card).queryByRole('link', { name: 'Make comics like this' })).toBeNull();
    expect(within(card).getByRole('button', { name: /Read again/ })).toHaveAttribute('data-primary');
    expect(card.querySelectorAll('[data-primary]')).toHaveLength(1);
  });

  // STY-5: a published Studio Original offers its look to a signed-in reader who is not its owner, as links into the
  // app (this page stays read-only). Everyone else keeps what they had.
  describe('a Studio Original (STY-5)', () => {
    const originalEndCard = async (slug: string, props: Partial<React.ComponentProps<typeof PublicComicReader>> = {}) => {
      const doc = snapshotDoc((d) => {
        d.cover.title = 'West of the Glass Hills';
      });
      const edition = payload({ slug, visibility: 'public' }, doc);
      edition.publication.card.title = 'West of the Glass Hills';
      api.loadPublicComicBySlug.mockResolvedValue(edition);
      window.history.replaceState(null, '', `/c/${slug}`);
      render(<PublicComicReader source={{ kind: 'slug', slug }} start={{ page: 1 }} {...props} />);
      fireEvent.keyDown(await screen.findByTestId('comic-reader'), { key: 'End' });
      return screen.findByTestId('end-card');
    };

    it('a signed-in reader: Start a comic like this and Use this look, named for the book, in place of register interest', async () => {
      const card = await originalEndCard('DSOriginalWest001', { libraryReaderId: 'member' });
      expect(within(card).getByRole('link', { name: 'Browse the Library' })).toHaveAttribute('data-primary');
      expect(within(card).queryByRole('link', { name: 'Make comics like this' })).toBeNull();
      const start = within(card).getByRole('link', { name: /^Start a comic like / });
      const use = within(card).getByRole('link', { name: 'Use the look of West of the Glass Hills' });
      expect(start).toHaveAttribute('aria-label', 'Start a comic like West of the Glass Hills');
      expect(start).toHaveAttribute('href', '/?view=dashboard&look=DSOriginalWest001');
      expect(use).toHaveAttribute('href', '/?view=gallery&uselook=DSOriginalWest001');
      expect(card.querySelectorAll('[data-primary]')).toHaveLength(1);
    });

    it('signed out: register interest stays, and no look actions', async () => {
      const card = await originalEndCard('DSOriginalWest001', { libraryReaderId: null });
      expect(within(card).getByRole('link', { name: 'Make comics like this' })).toBeInTheDocument();
      expect(within(card).queryByRole('link', { name: /Start a comic like|Use the look of/ })).toBeNull();
    });

    it('its owner and an embed get none; a held Original (Tide) is never offered', async () => {
      let card = await originalEndCard('DSOriginalWest001', { libraryReaderId: 'member', isOwner: true });
      expect(within(card).queryByRole('link', { name: /Start a comic like|Use the look of/ })).toBeNull();
      cleanup();
      window.history.replaceState(null, '', '/c/DSOriginalWest001/embed');
      api.loadPublicComicBySlug.mockResolvedValue(payload({ slug: 'DSOriginalWest001', visibility: 'public' }));
      render(<PublicComicReader source={{ kind: 'slug', slug: 'DSOriginalWest001', embed: true }} start={{ page: 1 }} libraryReaderId="member" />);
      fireEvent.keyDown(await screen.findByTestId('comic-reader'), { key: 'End' });
      card = await screen.findByTestId('end-card');
      expect(within(card).queryByRole('link', { name: /Start a comic like|Use the look of/ })).toBeNull();
      cleanup();
      card = await originalEndCard('DSOriginalTide001', { libraryReaderId: 'member' });
      expect(within(card).queryByRole('link', { name: /Start a comic like|Use the look of/ })).toBeNull();
      expect(within(card).getByRole('link', { name: 'Make comics like this' })).toBeInTheDocument();
    });

    it('a member’s own comic is never offered as a look', async () => {
      const card = await originalEndCard(SLUG, { libraryReaderId: 'member' });
      expect(within(card).queryByRole('link', { name: /Start a comic like|Use the look of/ })).toBeNull();
    });
  });

  // LAY-5: "Use this page design" joins the look actions when composed pages are on for that reader; the caps are asked
  // once, on reaching the end, and never for the owner, an embed or a signed-out reader.
  describe('a Studio Original’s page design (LAY-5)', () => {
    const DESIGN = "Use West of the Glass Hills's page design";
    const read = async (slug: string, props: Partial<React.ComponentProps<typeof PublicComicReader>>, embed = false) => {
      const doc = snapshotDoc((d) => {
        d.cover.title = 'West of the Glass Hills';
      });
      const edition = payload({ slug, visibility: 'public' }, doc);
      edition.publication.card.title = 'West of the Glass Hills';
      api.loadPublicComicBySlug.mockResolvedValue(edition);
      window.history.replaceState(null, '', embed ? `/c/${slug}/embed` : `/c/${slug}`);
      render(<PublicComicReader source={{ kind: 'slug', slug, ...(embed ? { embed: true } : {}) }} start={{ page: 1 }} {...props} />);
      const reader = await screen.findByTestId('comic-reader');
      // Nothing is asked before the end.
      expect(api.fetchCaps).not.toHaveBeenCalled();
      fireEvent.keyDown(reader, { key: 'End' });
      return screen.findByTestId('end-card');
    };

    it('composed pages on: the third outlined link opens New comic with the book’s page design', async () => {
      api.fetchCaps.mockResolvedValue({ composedPages: true } as never);
      const card = await read('DSOriginalWest001', { libraryReaderId: 'member' });
      const design = await within(card).findByRole('link', { name: DESIGN });
      expect(design).toHaveAttribute('href', '/?view=dashboard&design=DSOriginalWest001');
      expect(design.textContent).toBe('Use this page design');
      expect(design).not.toHaveAttribute('data-primary');
      expect(api.fetchCaps).toHaveBeenCalledTimes(1);
      expect(api.fetchCaps).toHaveBeenCalledWith('member');
      expect(card.querySelectorAll('[data-primary]')).toHaveLength(1);
    });

    it('composed pages off: the look actions only', async () => {
      api.fetchCaps.mockResolvedValue({ composedPages: false } as never);
      const card = await read('DSOriginalWest001', { libraryReaderId: 'member' });
      await waitFor(() => expect(api.fetchCaps).toHaveBeenCalledTimes(1));
      expect(within(card).getByRole('link', { name: 'Use the look of West of the Glass Hills' })).toBeInTheDocument();
      expect(within(card).queryByRole('link', { name: /page design/ })).toBeNull();
    });

    it('its owner, an embed and a signed-out reader: no page design, and nothing asked', async () => {
      api.fetchCaps.mockResolvedValue({ composedPages: true } as never);
      for (const [props, embed] of [[{ libraryReaderId: 'member', isOwner: true }, false], [{ libraryReaderId: 'member' }, true], [{ libraryReaderId: null }, false]] as const) {
        const card = await read('DSOriginalWest001', props, embed);
        expect(within(card).queryByRole('link', { name: /page design/ })).toBeNull();
        expect(api.fetchCaps).not.toHaveBeenCalled();
        cleanup();
        await waitFor(() => expect(readerEntryOnTop()).toBe(false));
      }
    });
  });
});

describe('account-scoped Library history at the reader entry point', () => {
  it.each(['public','unlisted'] as const)('remembers actual page turns only for a public publication (%s)',async visibility=>{
    localStorage.clear();sessionStorage.clear();memberSync.record.mockClear();memberSync.options=[];
    api.loadPublicComicBySlug.mockResolvedValue(payload({visibility}));
    render(<PublicComicReader source={{kind:'slug',slug:SLUG}} libraryReaderId="member" start={{page:2}}/>);
    await screen.findAllByTestId('reader-page');
    if (visibility==='public') {
      await waitFor(()=>expect(memberSync.record).toHaveBeenCalledWith(2, expect.any(Number)));
    } else {
      expect(memberSync.record).not.toHaveBeenCalled();
    }
    expect(libraryReads()).toEqual([]);
    // A member publication's place is synced or not kept at all: never in the tab, so its recorder has nowhere else to put it.
    expect(memberSync.options.every(options => options === undefined)).toBe(true);
  });
});

it('attributes a direct Original, opens editable editorial feedback, counts no read and keeps a member\'s place in it', async () => {
  const slug='DSOriginalTree001';
  const doc=snapshotDoc(d=>{d.cover.title='The Last Orchard on Six'; d.cover.readerAlt='An apprentice kneels beside a pear tree above a blue planet.';});
  const edition=payload({slug,visibility:'public'},doc);
  edition.publication.card.creator='DreamStream Studio Originals';
  const feedback=vi.fn();
  window.addEventListener('dreamstream:open-feedback-report',feedback);
  memberSync.record.mockClear();memberSync.options=[];
  try {
    api.loadPublicComicBySlug.mockResolvedValue(edition);
    const {unmount}=render(<PublicComicReader source={{kind:'slug',slug}} libraryReaderId="member" />);
    expect(await screen.findByRole('img',{name:doc.cover.readerAlt})).toBeVisible();
    // The Original's description is English, and says so (a screen reader reads it in an English voice in any edition).
    expect(screen.getByRole('img',{name:doc.cover.readerAlt})).toHaveAttribute('lang','en');
    expect(screen.getByText(/DreamStream Studio Originals/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'More'}));
    fireEvent.click(screen.getByRole('menuitem',{name:'Report this comic'}));
    expect(feedback.mock.calls[0][0].detail.editorialContext).toContain('The Last Orchard on Six');
    expect(screen.queryByRole('heading',{name:'Report this comic'})).toBeNull();
    unmount();
    sessionStorage.clear();
    render(<PublicComicReader source={{kind:'slug',slug}} libraryReaderId="member" start={{page:2}} />);
    await screen.findAllByTestId('reader-page');
    expect(api.trackPublicEvent).not.toHaveBeenCalled();
    // Continue reading for members: the place in an Original is synced like any public book's. The reader itself writes
    // nothing to the tab (with sync off nothing may be kept); only the recorder, once the account confirmed consent and
    // answered that it cannot save the edition yet, hands the place over with that consent epoch.
    await waitFor(()=>expect(memberSync.record).toHaveBeenCalledWith(2, expect.any(Number)));
    expect(libraryReads(Date.now(), { owner: 'member', epoch: 'epoch-1' })).toEqual([]);
    const { keepUnsaved } = memberSync.options.at(-1) as { keepUnsaved: (read: { page: number; lastPage: number }, epoch: string) => void };
    keepUnsaved({ page: 2, lastPage: 3 }, 'epoch-1');
    expect(libraryReads(Date.now(), { owner: 'member', epoch: 'epoch-1' })).toMatchObject([{ slug, page: 2, lastPage: 3 }]);
    expect(libraryReads(Date.now(), { owner: 'member', epoch: 'epoch-2' })).toEqual([]);
    expect(libraryReads(Date.now(), { owner: 'member' })).toEqual([]);
    expect(libraryReads()).toEqual([]);
    expect(libraryReads(Date.now(), { owner: 'someone-else', epoch: 'epoch-1' })).toEqual([]);
  } finally { window.removeEventListener('dreamstream:open-feedback-report',feedback); }
});

// fx-readerchrome: old /?view=read&id= links move to the full /c/<slug> reader; the owner stays on their preview, whose
// renewal waits for them after a failed reload; and the reader speaks (and declares) the reading language.
describe('PublicComicReader — legacy links, owner preview renewal, reader languages (fx-readerchrome)', () => {
  const publicPub = (over: Partial<PublicComicPayload['publication']> = {}) => payload({ visibility: 'public', ...over }).publication;

  it('a visitor’s legacy link moves to /c/<slug>, keeping ?p and ?lang — never the weaker reader meanwhile', async () => {
    window.history.replaceState(null, '', '/?view=read&id=proj_1&p=3&lang=hi');
    const navigate = vi.fn();
    api.loadPublicComic.mockResolvedValue({ doc: makeSampleDoc(), urls, languages: [], publication: publicPub() });
    render(<PublicComicReader projectId="proj_1" navigate={navigate} />);
    await waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith(`/c/${SLUG}?p=3&lang=hi`));
    expect(screen.queryByTestId('comic-reader')).toBeNull();
    expect(screen.getByText('Opening the comic…')).toBeInTheDocument();
    expect(api.loadPublicComic).toHaveBeenCalledTimes(1);
  });

  it('the owner stays on their preview, with Download (their own comic)', async () => {
    window.history.replaceState(null, '', '/?view=read&id=proj_1');
    const navigate = vi.fn();
    api.loadPublicComic.mockResolvedValue({ doc: makeSampleDoc(), urls, languages: [], preview: true });
    render(<PublicComicReader projectId="proj_1" isOwner navigate={navigate} />);
    await screen.findByRole('heading', { name: 'The Saffron Thief' });
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it('a legacy link that stays (the viewer took it for their own) follows the author’s download switch and shows the rating', async () => {
    window.history.replaceState(null, '', '/?view=read&id=proj_1');
    const navigate = vi.fn();
    api.loadPublicComic.mockResolvedValue({ doc: makeSampleDoc(), urls, languages: [], publication: publicPub({ allowDownload: false, rating: 'PG' }) });
    const { unmount } = render(<PublicComicReader projectId="proj_1" isOwner navigate={navigate} />);
    await screen.findByRole('heading', { name: 'The Saffron Thief' });
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
    expect(within(screen.getByTestId('public-reader-header')).getByRole('img', { name: 'Rated PG' })).toBeInTheDocument();
    unmount();
    api.loadPublicComic.mockResolvedValue({ doc: makeSampleDoc(), urls, languages: [], publication: publicPub({ allowDownload: true }) });
    render(<PublicComicReader projectId="proj_1" isOwner navigate={navigate} />);
    await screen.findByRole('heading', { name: 'The Saffron Thief' });
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it('a renewal that fails (not lost access) keeps the pages, asks again on the owner’s next press after its back-off, never per press or per failing image', async () => {
    window.history.replaceState(null, '', '/?view=read&id=proj_1');
    const path = 'u/member/p/proj_1/img/draft-v1-12345678-1234-4000-8000-123456789abc.webp';
    const doc = makeSampleDoc();
    doc.pages[0].render.asset = { ...doc.pages[0].render.asset!, path };
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const settle = () => act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    try {
      api.loadPublicComic
        .mockResolvedValueOnce({ doc, urls: { [path]: 'https://signed.test/first' }, preview: true })
        .mockRejectedValueOnce(Object.assign(new Error('The studio server is waking up.'), { kind: 'server', status: 503 }))
        .mockResolvedValueOnce({ doc, urls: { [path]: 'https://signed.test/third' }, preview: true });
      render(<PublicComicReader projectId="proj_1" isOwner />);
      expect(await screen.findByRole('img', { name: /Page 1/ })).toBeInTheDocument();
      now += 200_000; // 100 s left: under the early-renewal point (2 minutes for a 5-minute link)
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(api.loadPublicComic).toHaveBeenCalledTimes(2));
      await settle();
      // The cold start failed: still reading (no error screen). A press inside the back-off and a failing image ask nothing.
      expect(screen.getByRole('img', { name: /Page 1/ })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).toBeNull();
      now += 5_000;
      act(() => {
        window.dispatchEvent(new Event('pointerdown'));
      });
      fireEvent.error(screen.getByRole('img', { name: /Page 1/ }));
      await settle();
      expect(api.loadPublicComic).toHaveBeenCalledTimes(2);
      // The backend is up a moment later: the owner's next press (15 s on) asks once, and the page renews in place
      // (the owner never has to leave the tab).
      now += 16_000;
      act(() => {
        window.dispatchEvent(new Event('pointerdown'));
      });
      await waitFor(() => expect(api.loadPublicComic).toHaveBeenCalledTimes(3));
      await settle();
      expect(screen.getByRole('img', { name: /Page 1/ })).toBeInTheDocument();
      act(() => {
        window.dispatchEvent(new Event('pointerdown'));
      });
      await settle();
      expect(api.loadPublicComic).toHaveBeenCalledTimes(3);
    } finally {
      clock.mockRestore();
    }
  });

  it('never rewrites the page\'s own language: <html lang> stays English whatever edition is read (owner decision 24)', async () => {
    document.documentElement.setAttribute('lang', 'en');
    const doc = snapshotDoc((d) => {
      d.i18n = { editions: { te: { lang: 'te', lines: {}, balloons: {}, register: 'neutral' } as never }, glossary: [] };
    });
    api.loadPublicComicBySlug.mockResolvedValue(payload({ languages: ['en', 'te'], defaultLang: 'te' }, doc));
    const { unmount } = render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    const choice = await screen.findByRole('combobox');
    expect(choice).toHaveValue('te');
    expect(document.documentElement.getAttribute('lang')).toBe('en');
    fireEvent.change(choice, { target: { value: 'en' } });
    fireEvent.change(choice, { target: { value: 'te' } });
    expect(document.documentElement.getAttribute('lang')).toBe('en');
    unmount();
    expect(document.documentElement.getAttribute('lang')).toBe('en');
  });

  it('Hindi: the cover card and the header stay English; the title says the language it is written in', async () => {
    const text = (t: string) => ({ text: t, status: 'reviewed', sourceHash: 'h', at: 1 });
    const doc = snapshotDoc((d) => {
      d.i18n = { editions: { hi: { lang: 'hi', lines: {}, balloons: {}, brief: { title: text('केसर चोर') }, register: 'neutral' } as never }, glossary: [] };
    });
    api.loadPublicComicBySlug.mockResolvedValue(payload({ languages: ['en', 'hi'], defaultLang: 'hi' }, doc));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    const heading = await screen.findByRole('heading', { level: 1, name: 'केसर चोर' });
    expect(heading).toHaveAttribute('lang', 'hi');
    // The logline was not translated: it says so.
    expect(screen.getByText('A pickpocket steals saffron to pay for her brother’s surgery.', { selector: '[data-testid="reader-cover-card"] p' })).toHaveAttribute('lang', 'en');
    expect(screen.getByRole('button', { name: /Start reading/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Read on this page/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Made with Comic Studio' })).toHaveAttribute('href', '/');
    expect(screen.getByText('6 pages')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Cover of केसर चोर' })).toBeInTheDocument();
    // The language choice is English first, the edition's own name beside it.
    expect(Array.from((screen.getByRole('combobox', { name: 'Choose a language' }) as HTMLSelectElement).options).map((o) => o.textContent)).toEqual(['English', 'Hindi (हिन्दी)']);
    expect(screen.getByTestId('reader-cover-card')).not.toHaveAttribute('lang');
    fireEvent.click(within(screen.getByTestId('public-reader-header')).getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Report this comic' }));
    const sheet = await screen.findByRole('dialog', { name: 'Report this comic' });
    expect(within(sheet).getByText('Something else').closest('[lang]')).toHaveAttribute('lang', 'en');
  });

  it('Hindi: the Download menu and its notices stay English, naming the edition in English', async () => {
    const text = (t: string) => ({ text: t, status: 'reviewed', sourceHash: 'h', at: 1 });
    const doc = snapshotDoc((d) => {
      d.i18n = { editions: { hi: { lang: 'hi', lines: {}, balloons: {}, brief: { title: text('केसर चोर') }, register: 'neutral' } as never }, glossary: [] };
    });
    const pdf = deferred<{ fileName: string; pages: number; failed: unknown[]; skipped: string[] }>();
    pdfMock.exportComicPdf.mockReturnValue(pdf.promise);
    api.loadPublicComicBySlug.mockResolvedValue(payload({ languages: ['en', 'hi'], defaultLang: 'hi', allowDownload: true }, doc));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
    // Two published languages: each single-language item names the edition it makes, by its English name.
    expect(screen.getByRole('menuitem', { name: 'Download PDF (Hindi)' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Download page images (.zip) (Hindi)' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Download all 2 languages (.zip)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Download PDF (Hindi)' }));
    const preparing = await screen.findByText('Preparing the PDF…');
    // The notice is the app's words: no edition lang or direction on its way up to the page's own lang="en".
    const langOwner = preparing.closest('[lang]');
    expect(langOwner === null || langOwner === document.documentElement).toBe(true);
    expect(preparing.closest('[dir="rtl"]')).toBeNull();
    expect(within(preparing.closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'Dismiss' })).toBeInTheDocument();
    await act(async () => {
      pdf.resolve({ fileName: 'x-hi.pdf', pages: 6, failed: [], skipped: [] });
    });
    expect(await screen.findByText('Downloaded the PDF (Hindi).')).toBeInTheDocument();
  });

  it('Arabic edition: the cover card stays English and left to right; the title keeps its own language', async () => {
    const doc = snapshotDoc((d) => {
      d.i18n = { editions: { ar: { lang: 'ar', lines: {}, balloons: {}, register: 'neutral' } as never }, glossary: [] };
    });
    api.loadPublicComicBySlug.mockResolvedValue(payload({ languages: ['en', 'ar'], defaultLang: 'ar' }, doc));
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    const cta = await screen.findByRole('link', { name: 'Made with Comic Studio' });
    const card = screen.getByTestId('reader-cover-card');
    expect(card).not.toHaveAttribute('lang');
    expect(card).not.toHaveAttribute('dir');
    expect(card.contains(cta)).toBe(true);
    expect(cta.closest('[dir="rtl"]')).toBeNull();
    expect(within(card).getByText('6 pages')).toBeInTheDocument();
    // The untranslated title keeps its own language and direction.
    expect(within(card).getByRole('heading', { level: 1, name: 'The Saffron Thief' })).toHaveAttribute('dir', 'ltr');
  });
});

// IOS-1: inside the DreamStream app (its `dsBridge` handler present) the share page answers the app's fold-to-turn,
// `window.dsReader.next()` (reader/readerCommand.ts): "loading" before the comic arrives, and on the cover card Next
// opens the reader here on its cover. Outside the app, and in embeds, nothing is defined.
describe('PublicComicReader — fold to turn inside the DreamStream app', () => {
  type Command = { next: () => Promise<unknown> };
  const command = () => (window as unknown as { dsReader?: Command }).dsReader;
  const inApp = () => {
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage: vi.fn(() => new Promise(() => undefined)) } } };
  };
  afterEach(() => {
    delete (window as unknown as { webkit?: unknown }).webkit;
  });

  it('defines nothing on window outside the app', async () => {
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    await screen.findByRole('button', { name: /Start reading/ });
    expect(command()).toBeUndefined();
  });

  it('inside the app: loading until the comic arrives, then Next from the cover card opens the reader here on its cover', async () => {
    inApp();
    const d = deferred<PublicComicPayload>();
    api.loadPublicComicBySlug.mockReturnValue(d.promise);
    const { unmount } = render(<PublicComicReader source={{ kind: 'slug', slug: SLUG }} />);
    expect(typeof command()?.next).toBe('function');
    await expect(command()!.next()).resolves.toEqual({ status: 'unavailable', reason: 'loading' });
    d.resolve(payload());
    await screen.findByRole('button', { name: /Start reading/ });
    let result!: Promise<unknown>;
    await act(async () => {
      result = command()!.next();
    });
    await expect(result).resolves.toEqual({ status: 'success', page: 0, pages: 6, lang: 'en', atEnd: false });
    // The inline reader, on its cover: the same place the card's Read here opens, never the full-screen reader.
    expect(await screen.findByTestId('comic-reader')).toBeInTheDocument();
    expect(screen.queryByTestId('immersive-reader')).toBeNull();
    await act(async () => {
      result = command()!.next();
    });
    await expect(result).resolves.toMatchObject({ status: 'success', page: 1, pages: 6 });
    unmount();
    expect(command()).toBeUndefined();
  });

  it('inside the app, an embed defines nothing', async () => {
    inApp();
    api.loadPublicComicBySlug.mockResolvedValue(payload());
    render(<PublicComicReader source={{ kind: 'slug', slug: SLUG, embed: true }} />);
    expect(await screen.findByTestId('comic-reader')).toBeInTheDocument();
    expect(command()).toBeUndefined();
  });
});
