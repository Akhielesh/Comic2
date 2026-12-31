// The Book bench inside the DreamStream iPhone app: its photo buttons ask the app's own picker or camera (Studio bridge
// `media.pick`) for no more photos than they can take, photos the app still holds come back to the book, and the app's
// copy is let go only once every page made from a photo is safe. Synthetic data; no network, no worker.

import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as bridge from '../../../services/appBridge';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import { defaultRecipe } from '../../../shared/comic/handmade/recipe';
import { handmadeStartOps } from '../../../shared/comic/handmade/start';
import type { Quad } from '../../../shared/comic/handmade/types';
import { DESKTOP_FORM_FACTOR, classifyViewport } from '../mobile/formFactor';
import { FormFactorProvider } from '../mobile/useFormFactor';
import { makeFakeStudio } from '../conversation/testing/fixtures';
import { StudioApiError } from '../studioApi';
import { HandmadeBench } from './HandmadeBench';

const worker = vi.hoisted(() => ({ analyze: vi.fn(), preview: vi.fn(async () => null), load: vi.fn(async () => true), forget: vi.fn(), terminate: vi.fn() }));
vi.mock('./handmadeWorker', () => ({ createHandmadeWorker: () => worker }));
// No canvas in jsdom: a picked photo is sent as it is.
vi.mock('../refs/downscale', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../refs/downscale')>()),
  quickReject: async () => null,
  prepareImageFile: async (file: Blob) => ({ blob: file })
}));

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const photo = (name: string, id?: string, type = 'image/png') => ({ name, type, data: PNG_1PX, ...(id ? { id } : {}) });
const QUAD: Quad = [
  [0.1, 0.1],
  [0.9, 0.1],
  [0.9, 0.9],
  [0.1, 0.9]
];
const page = (half?: 'left' | 'right') => ({ recipe: { ...defaultRecipe('text', QUAD), ...(half ? { half } : {}) }, quad: QUAD, flags: [], cutSides: [] });
const looked = (...pages: ReturnType<typeof page>[]) => ({ pages, confidence: 0.9, coverScore: 0.1 });

/** What the server answers for a photo it stored. */
const stored = { ref: { path: 'u/u1/p/d1/ref/new.webp', source: 'upload' as const, at: 9 } };

type Sent = Record<string, unknown> & { id: string; type: string };
/** An app of version 2 with the photo picker and `media.ack`; `answer` is what each pick replies. */
const inApp = async (answer: (m: Sent) => Record<string, unknown> | Promise<Record<string, unknown>>, hello: Record<string, unknown> = {}) => {
  const sent: Sent[] = [];
  const postMessage = (m: Sent) => {
    sent.push(m);
    if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version: 2, actions: ['media.pick', 'media.ack'], ...hello });
    if (m.type === 'media.pick') return Promise.resolve(answer(m)).then((a) => ({ v: 1, id: m.id, ...a }));
    return Promise.resolve({ v: 1, id: m.id, status: 'success' });
  };
  (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
  bridge.resetAppBridgeForTests();
  await bridge.startAppBridge();
  const of = (type: string) => sent.filter((m) => m.type === type);
  return { picks: () => of('media.pick'), acks: () => of('media.ack').map((m) => m.mediaId) };
};

const bookDoc = (n: number, extra: (doc: ComicDoc) => DocOp[] = () => []): ComicDoc => {
  let doc = createEmptyDoc('d1');
  doc = applyOps(doc, [
    ...handmadeStartOps(doc),
    ...Array.from({ length: n }, (_, i): DocOp => ({ op: 'ref_add', owner: { kind: 'handmade' }, ref: { path: `u/u1/p/d1/ref/photo-${i + 1}.webp`, source: 'upload', at: i + 1 } }))
  ]);
  return applyOps(doc, extra(doc));
};
const PHONE = { ...DESKTOP_FORM_FACTOR, width: 390, height: 844, coarse: true, anyFine: false, hover: false, ...classifyViewport({ w: 390, h: 844, coarse: true }) };
const openBench = (doc: ComicDoc) => {
  const studio = makeFakeStudio({ doc });
  // A flatten that never ends: these tests are about the photos.
  studio.act.mockImplementation(() => new Promise<never>(() => undefined));
  render(
    <FormFactorProvider value={PHONE}>
      <HandmadeBench studio={studio} open onClose={vi.fn()} />
    </FormFactorProvider>
  );
  return studio;
};

let click: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  sessionStorage.clear();
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:local'), revokeObjectURL: vi.fn() });
  worker.analyze.mockReset();
  worker.analyze.mockResolvedValue(looked(page()));
  click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as unknown as { webkit?: unknown }).webkit;
  bridge.resetAppBridgeForTests();
  sessionStorage.clear();
});

describe('the bench’s photo buttons inside the iPhone app', () => {
  it('Take photos and Choose photos ask the app for as many as the book still takes, and the photos join the book', async () => {
    const app = await inApp((m) => ({ status: 'success', files: [photo(`${String(m.source)}.png`, `d-${String(m.source)}`)] }));
    const studio = openBench(bookDoc(DOC_LIMITS.handmadePhotos - 5));
    fireEvent.click(screen.getByRole('button', { name: 'Take photos' }));
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(1));
    // The next photo is one tap away, as after the browser's camera.
    expect(await screen.findByRole('button', { name: 'Take the next photo' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }));
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(2));
    expect(app.picks()[0]).toMatchObject({ source: 'camera', max: 5, longEdge: 3072 });
    expect(app.picks()[1]).toMatchObject({ source: 'library', longEdge: 3072 });
    expect(click).not.toHaveBeenCalled();
  });

  it('cancelling adds nothing and opens no file picker; an app that cannot opens today’s', async () => {
    let status = 'cancelled';
    const app = await inApp(() => ({ status }));
    const studio = openBench(bookDoc(0));
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }));
    await waitFor(() => expect(app.picks()).toHaveLength(1));
    await act(async () => undefined);
    expect(click).not.toHaveBeenCalled();
    status = 'unavailable';
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(studio.uploadRef).not.toHaveBeenCalled();
    // From then on the file picker opens in the same tap.
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }));
    expect(click).toHaveBeenCalledTimes(2);
    expect(app.picks()).toHaveLength(2);
  });

  it('a photo the studio cannot take is named in the bench’s line, and the others still come', async () => {
    await inApp(() => ({ status: 'success', files: [photo('page.png', 'd-1'), photo('scan.heic', 'd-2', 'image/heic')] }));
    const studio = openBench(bookDoc(0));
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }));
    // The visible line (a screen reader hears it through the app's one announcer).
    await waitFor(() => expect(document.querySelector('[data-slot="handmade-photo-line"]')).toHaveTextContent('That photo couldn’t be opened — choose a JPG, PNG or WebP.'));
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(1));
    expect(vi.mocked(studio.uploadRef).mock.calls[0][2]).toMatchObject({ name: 'page.png' });
  });

  it('a retake asks the app’s camera for one photo, which takes the old one’s place', async () => {
    const app = await inApp(() => ({ status: 'success', files: [photo('again.png', 'd-1')] }));
    const doc = bookDoc(1, (d) => [{ op: 'handmade_photo', photoId: d.handmade!.photos[0].id, patch: { recipe: defaultRecipe('text', QUAD), cleanup: { confidence: 0.9, flags: ['dark'] } } }]);
    const studio = openBench(doc);
    fireEvent.click(screen.getByRole('button', { name: 'Retake' }));
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(1));
    expect(app.picks()[0]).toMatchObject({ source: 'camera', max: 1 });
    expect(vi.mocked(studio.uploadRef).mock.calls[0][2]).toMatchObject({ handmade: { replaces: doc.handmade!.photos[0].id } });
  });
});

describe('a second tap, a full book, and the bench’s line', () => {
  // The app answers another request at once with "cancelled" while its camera is up or a photo is being prepared.
  const twice = async () => {
    let give: (r: Record<string, unknown>) => void = () => undefined;
    let n = 0;
    const app = await inApp(() => ((n += 1) === 1 ? new Promise((resolve) => (give = resolve)) : { status: 'cancelled' }));
    return { ...app, give: () => act(async () => give({ status: 'success', files: [photo('again.png', 'd-1')] })) };
  };

  it('a double tap on Retake still puts the photo in the old one’s place', async () => {
    const app = await twice();
    const doc = bookDoc(1, (d) => [{ op: 'handmade_photo', photoId: d.handmade!.photos[0].id, patch: { recipe: defaultRecipe('text', QUAD), cleanup: { confidence: 0.9, flags: ['dark'] } } }]);
    const studio = openBench(doc);
    fireEvent.click(screen.getByRole('button', { name: 'Retake' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retake' }));
    await waitFor(() => expect(app.picks()).toHaveLength(2));
    await act(async () => undefined);
    await app.give();
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(1));
    expect(vi.mocked(studio.uploadRef).mock.calls[0][2]).toMatchObject({ handmade: { replaces: doc.handmade!.photos[0].id } });
  });

  it('more photos than the book holds: the ones over it say so, and Remove lets the app’s copy go', async () => {
    // Two photos for the one place left (a photo of two pages took the other while the picker was up).
    let give: (r: Record<string, unknown>) => void = () => undefined;
    const app = await inApp(() => new Promise((resolve) => (give = resolve)));
    const studio = openBench(bookDoc(DOC_LIMITS.handmadePhotos - 2));
    vi.mocked(studio.uploadRef).mockImplementation(() => new Promise<never>(() => undefined));
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }));
    await waitFor(() => expect(app.picks()).toHaveLength(1));
    const library = document.querySelector('input[type="file"][multiple]:not([webkitdirectory])') as HTMLInputElement;
    fireEvent.change(library, { target: { files: [new File(['x'], 'mine.jpg', { type: 'image/jpeg' })] } });
    await act(async () => give({ status: 'success', files: [photo('one.png', 'd-1'), photo('two.png', 'd-2')] }));
    const over = (await screen.findByText(`That's ${DOC_LIMITS.handmadePhotos} photos, the most one book can hold.`, { selector: '[data-slot="handmade-tile"] *' })).closest('li')!;
    expect(app.acks()).toEqual([]);
    fireEvent.click(within(over).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(app.acks()).toEqual(['d-2']));
  });

  it('the line about photos that did not come goes when the bench is closed', async () => {
    await inApp(() => ({ status: 'success', files: [photo('scan.heic', 'd-2', 'image/heic')] }));
    const studio = makeFakeStudio({ doc: bookDoc(0) });
    const at = (open: boolean) => (
      <FormFactorProvider value={PHONE}>
        <HandmadeBench studio={studio} open={open} onClose={vi.fn()} />
      </FormFactorProvider>
    );
    const { rerender } = render(at(true));
    const line = () => document.querySelector('[data-slot="handmade-photo-line"]');
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }));
    await waitFor(() => expect(line()).not.toBeNull());
    rerender(at(false));
    rerender(at(true));
    expect(line()).toBeNull();
  });
});

describe('the iPhone app’s copies of the book’s photos', () => {
  it('goes when the photo is stored; one that was not sent stays with the app until it is', async () => {
    const app = await inApp(() => ({ status: 'success', files: [photo('one.png', 'd-1'), photo('two.png', 'd-2')] }));
    const studio = makeFakeStudio({ doc: bookDoc(0) });
    studio.act.mockImplementation(() => new Promise<never>(() => undefined));
    vi.mocked(studio.uploadRef).mockResolvedValueOnce(stored).mockRejectedValueOnce(new StudioApiError('network', 'Offline', { status: 0, retryable: true })).mockResolvedValue(stored);
    render(
      <FormFactorProvider value={PHONE}>
        <HandmadeBench studio={studio} open onClose={vi.fn()} />
      </FormFactorProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }));
    const again = await screen.findByRole('button', { name: 'Try again' });
    expect(app.acks()).toEqual(['d-1']);
    fireEvent.click(again);
    await waitFor(() => expect(app.acks()).toEqual(['d-1', 'd-2']));
  });

  it('a photo of two pages goes only when both are stored', async () => {
    worker.analyze.mockResolvedValue(looked(page('left'), page('right')));
    const app = await inApp(() => ({ status: 'success', files: [photo('spread.png', 'd-1')] }));
    const studio = makeFakeStudio({ doc: bookDoc(0) });
    studio.act.mockImplementation(() => new Promise<never>(() => undefined));
    let land: (v: object) => void = () => undefined;
    vi.mocked(studio.uploadRef).mockResolvedValueOnce(stored).mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    render(
      <FormFactorProvider value={PHONE}>
        <HandmadeBench studio={studio} open onClose={vi.fn()} />
      </FormFactorProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose photos' }));
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(app.acks()).toEqual([]);
    await act(async () => land(stored));
    expect(app.acks()).toEqual(['d-1']);
  });

  it('photos picked for the book and still held are offered in the book; ones picked for a message are not', async () => {
    sessionStorage.setItem('ds.appPickPlace', 'book');
    const app = await inApp(() => ({ status: 'success', files: [photo('one.png', 'd-1'), photo('two.png', 'd-2')] }), { pendingMedia: 2 });
    const studio = openBench(bookDoc(0));
    const offer = await screen.findByRole('group', { name: 'Add the 2 photos you picked?' });
    expect(studio.uploadRef).not.toHaveBeenCalled();
    fireEvent.click(within(offer).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(2));
    expect(app.picks()[0]).toMatchObject({ source: 'pending', max: 2 });
    expect(screen.queryByRole('group', { name: /photos you picked/ })).toBeNull();
    cleanup();
    for (const place of ['message', null]) {
      sessionStorage.clear();
      if (place) sessionStorage.setItem('ds.appPickPlace', place);
      await inApp(() => ({ status: 'success', files: [] }), { pendingMedia: 2 });
      openBench(bookDoc(0));
      await act(async () => undefined);
      expect(screen.queryByRole('group', { name: /photos you picked/ })).toBeNull();
      cleanup();
    }
  });
});
