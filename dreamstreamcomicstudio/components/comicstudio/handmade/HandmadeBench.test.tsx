// The Book bench in the studio: the ways in (New comic's Other ways, the empty conversation's starter, the header
// slot that opens an empty book on arrival), the bench by device, the tray's words, the problem choices, the corner
// editor's keys and labels, and My comics' contained cover. Synthetic data; no network, no worker.

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc';
import { defaultRecipe } from '../../../shared/comic/handmade/recipe';
import { handmadeStartOps } from '../../../shared/comic/handmade/start';
import type { Quad } from '../../../shared/comic/handmade/types';
import { DESKTOP_FORM_FACTOR, classifyViewport, type FormFactor } from '../mobile/formFactor';
import { FormFactorProvider } from '../mobile/useFormFactor';
import { makeFakeStudio } from '../conversation/testing/fixtures';
import { EmptyConversation } from '../conversation/EmptyConversation';
import { StartComic } from '../start/StartComic';
import { HandmadeBench, benchPresentationOf } from './HandmadeBench';
import { CornerAdjust, containedRect } from './CornerAdjust';
import { HandmadeSlot, OPEN_HANDMADE_EVENT } from './HandmadeSlot';
import { HandmadeNudge } from './HandmadeNudge';
import { PhotoTile } from './PhotoTile';
import { StudioApiError } from '../studioApi';
import type { TileView } from './handmadeModel';

const worker = vi.hoisted(() => ({
  analyze: vi.fn(async (_key: string, _file: Blob): Promise<unknown> => {
    throw new Error('no worker in tests');
  }),
  preview: vi.fn(async () => null),
  load: vi.fn(async () => true),
  forget: vi.fn(),
  terminate: vi.fn()
}));
vi.mock('./handmadeWorker', () => ({ createHandmadeWorker: () => worker }));
// No canvas in jsdom: a picked photo is sent as it is.
vi.mock('../refs/downscale', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../refs/downscale')>()),
  quickReject: async () => null,
  prepareImageFile: async (file: Blob) => ({ blob: file })
}));

let objectUrls = 0;
beforeEach(() => {
  objectUrls = 0;
  Object.assign(URL, { createObjectURL: vi.fn(() => `blob:local-${(objectUrls += 1)}`), revokeObjectURL: vi.fn() });
  worker.load.mockClear();
  worker.preview.mockClear();
  worker.terminate.mockClear();
  worker.analyze.mockReset();
  worker.analyze.mockImplementation(async () => {
    throw new Error('no worker in tests');
  });
});

const QUAD: Quad = [
  [0.1, 0.1],
  [0.9, 0.1],
  [0.9, 0.9],
  [0.1, 0.9]
];
const ref = (n: number) => ({ path: `u/u1/p/d1/ref/photo-${n}.webp`, source: 'upload' as const, at: n });

const bookDoc = (n = 3, extra: (doc: ComicDoc) => DocOp[] = () => []): ComicDoc => {
  let doc = createEmptyDoc('d1');
  doc = applyOps(doc, [...handmadeStartOps(doc), ...Array.from({ length: n }, (_, i): DocOp => ({ op: 'ref_add', owner: { kind: 'handmade' }, ref: ref(i + 1) }))]);
  return applyOps(doc, extra(doc));
};

const ff = (w: number, h: number, coarse: boolean): FormFactor => ({ ...DESKTOP_FORM_FACTOR, width: w, height: h, coarse, anyFine: !coarse, hover: !coarse, ...classifyViewport({ w, h, coarse }) });

afterEach(() => vi.restoreAllMocks());

describe('the bench by device', () => {
  it('is a full-height sheet on a phone, a two-pane sheet on a tablet, the stage on a desktop', () => {
    expect(benchPresentationOf(ff(390, 844, true))).toBe('phone');
    expect(benchPresentationOf(ff(820, 1180, true))).toBe('tablet');
    expect(benchPresentationOf(ff(1440, 900, false))).toBe('desktop');
  });
});

describe('the Book bench', () => {
  const renderBench = (doc: ComicDoc, form: FormFactor = ff(1440, 900, false)) => {
    const studio = makeFakeStudio({ doc });
    const onClose = vi.fn();
    const utils = render(
      <FormFactorProvider value={form}>
        <HandmadeBench studio={studio} open onClose={onClose} />
      </FormFactorProvider>
    );
    return { studio, onClose, ...utils };
  };

  it('shows the Photos step, the ways to bring photos, and a tray with the cover first', async () => {
    let doc = bookDoc(3, (d) => [{ op: 'handmade_role', photoId: d.handmade!.photos[2].id, role: 'cover' }]);
    const c = doc.handmade!.photos[2];
    doc = applyOps(doc, [{ op: 'handmade_flat', photoId: c.id, recipeHash: c.recipeHash, flat: { path: 'u/u1/p/d1/ref/flat-c.webp', source: 'derived', at: 2 } }]);
    const studio = makeFakeStudio({ doc });
    // A flatten that is still running: the next one waits for it.
    studio.act.mockImplementation(async (action: { type: string }) => (action.type === 'handmade_flatten' ? new Promise(() => undefined) : undefined));
    render(
      <FormFactorProvider value={ff(1440, 900, false)}>
        <HandmadeBench studio={studio} open onClose={vi.fn()} />
      </FormFactorProvider>
    );
    const steps = screen.getByRole('navigation', { name: 'Book steps' });
    expect(within(steps).getByText('Photos').closest('[aria-current]')?.getAttribute('aria-current')).toBe('step');
    expect(screen.getByRole('button', { name: /Take photos/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Choose photos/ })).toBeTruthy();
    expect(screen.getByText('Drop photos of the book here')).toBeTruthy();
    expect(screen.getByText('Cover first, then each page. Any order works.')).toBeTruthy();
    const tiles = within(screen.getByRole('list', { name: 'Photos of the book' })).getAllByRole('listitem');
    expect(tiles[0].getAttribute('aria-label')).toMatch(/^Cover: Ready/);
    expect(tiles[1].getAttribute('aria-label')).toMatch(/^Page 1: /);
    // The two pages without a flat are straightened, one at a time, through the free action; the Cover tile's flat
    // becomes the comic's cover.
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_flatten', photoId: doc.handmade!.photos[0].id }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_cover', photoId: c.id }));
    expect(studio.act.mock.calls.filter(([a]) => (a as { type: string }).type === 'handmade_flatten')).toHaveLength(1);
  });

  it('a flatten that ends without a flat is said in words and never asked for again (no retry storm)', async () => {
    const doc = bookDoc(1);
    const { studio } = renderBench(doc);
    await waitFor(() => expect(screen.getByText('Couldn’t straighten this one.')).toBeTruthy());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(studio.act.mock.calls.filter(([a]) => (a as { type: string }).type === 'handmade_flatten')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Use as it is' })).toBeTruthy();
  });

  it('Fix corners on a photo picked here loads it once, however often the bench redraws', async () => {
    const doc = bookDoc(1, (d) => [{ op: 'handmade_photo', photoId: d.handmade!.photos[0].id, patch: { recipe: defaultRecipe('text', QUAD), cleanup: { confidence: 0.9, flags: [] } } }]);
    const p = doc.handmade!.photos[0];
    worker.analyze.mockImplementation(async () => ({ pages: [{ recipe: defaultRecipe('text', QUAD), quad: QUAD, flags: [], cutSides: [] }], confidence: 0.9, coverScore: 0.1 }));
    const { studio } = renderBench(doc, ff(820, 1180, true));
    vi.mocked(studio.uploadRef).mockResolvedValue({ photoId: p.id });
    const picker = document.querySelector('input[type="file"][multiple]:not([webkitdirectory])') as HTMLInputElement;
    const file = new File(['pixels'], 'page.jpg', { type: 'image/jpeg' });
    fireEvent.change(picker, { target: { files: [file] } });
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: 'Fix corners' }));
    await waitFor(() => expect(worker.load).toHaveBeenCalledWith(p.id, file));
    const made = objectUrls;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(worker.load).toHaveBeenCalledTimes(1);
    expect(objectUrls).toBe(made);
    expect(screen.getByAltText('Page 1, as photographed').getAttribute('src')).toMatch(/^blob:local-/);
  });

  it('the tablet’s Remove asks first; only the answer removes the photo', async () => {
    const doc = bookDoc(1);
    const { studio } = renderBench(doc, ff(820, 1180, true));
    const removes = () => studio.patch.mock.calls.filter(([ops]) => (ops as DocOp[]).some((o) => o.op === 'ref_remove'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const ask = screen.getByRole('group', { name: 'Remove this photo?' });
    expect(removes()).toHaveLength(0);
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep' }));
    expect(screen.queryByRole('group', { name: 'Remove this photo?' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Remove this photo?' })).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(removes()).toHaveLength(1));
    expect(removes()[0][0]).toEqual([{ op: 'ref_remove', owner: { kind: 'handmade' }, path: doc.handmade!.photos[0].ref.path }]);
  });

  it('a paste into a field beside the bench stays there; a paste on the page joins the book', async () => {
    renderBench(bookDoc(0));
    const field = document.createElement('textarea');
    document.body.appendChild(field);
    const paste = (target: EventTarget, prevented: boolean) => {
      const e = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { files: [new File(['x'], 'shot.png', { type: 'image/png' })] } });
      if (prevented) e.preventDefault();
      act(() => void target.dispatchEvent(e));
    };
    paste(field, false);
    paste(document.body, true);
    expect(screen.queryByRole('list', { name: 'Photos of the book' })).toBeNull();
    paste(document.body, false);
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Photos of the book' })).getAllByRole('listitem')).toHaveLength(1));
    field.remove();
  });

  it('says what to do when no photo looks like a cover', async () => {
    const doc = bookDoc(2, (d) => d.handmade!.photos.map((p, i) => ({ op: 'handmade_flat', photoId: p.id, recipeHash: p.recipeHash, flat: { path: `u/u1/p/d1/ref/flat-${i}.webp`, source: 'derived', at: 2 } }) as DocOp));
    renderBench(doc);
    expect(screen.getByText(/No cover\? Use a drawing from a page, or leave it for later\./)).toBeTruthy();
  });

  it('Done closes; Copy link copies the comic’s plain address', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const { onClose } = renderBench(bookDoc(0));
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/?view=studio&id=d1`));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('a problem is said in words with its choices; Keep it answers it', async () => {
    const doc = bookDoc(1, (d) => [{ op: 'handmade_photo', photoId: d.handmade!.photos[0].id, patch: { recipe: defaultRecipe('text', QUAD), cleanup: { confidence: 0.9, flags: ['dark'] } } }]);
    renderBench(doc);
    expect(screen.getByText('Too dark to read well.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByText('Too dark to read well.')).toBeNull());
  });

  it('a phone gets the full-height sheet, without the desktop’s drop stage', () => {
    renderBench(bookDoc(1), ff(390, 844, true));
    expect(screen.getByRole('dialog', { name: 'Your handmade book' })).toBeTruthy();
    expect(screen.queryByText('Drop photos of the book here')).toBeNull();
  });
});

describe('Fix corners', () => {
  it('names every corner, nudges with the arrows (Shift: ten), and saves the choice', () => {
    const onSave = vi.fn();
    render(<CornerAdjust open onClose={vi.fn()} pageName="Page 2" src="blob:photo" quad={QUAD} detected={QUAD} fullScreen={false} coarse={false} onSave={onSave} />);
    const img = screen.getByAltText('Page 2, as photographed');
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({ width: 500, height: 500, left: 0, top: 0, right: 500, bottom: 500, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.load(img);
    const tl = screen.getByRole('button', { name: 'Top-left corner, 10% from the left, 10% from the top' });
    fireEvent.keyDown(tl, { key: 'ArrowRight', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Top-left corner, 12% from the left, 10% from the top' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    const saved = onSave.mock.calls[0][0] as { quad: Quad };
    expect(saved.quad[0][0]).toBeCloseTo(0.12, 6);
    expect(saved.quad.slice(1)).toEqual(QUAD.slice(1));
    fireEvent.click(screen.getByRole('button', { name: 'Use the photo as it is' }));
    expect(onSave).toHaveBeenLastCalledWith({ asIs: true });
  });
});

const libraryInput = () => document.querySelector('input[type="file"][multiple]:not([webkitdirectory])') as HTMLInputElement;
const pick = (name = 'page.jpg') => {
  const file = new File(['pixels'], name, { type: 'image/jpeg' });
  fireEvent.change(libraryInput(), { target: { files: [file] } });
  return file;
};
const halfRecipe = (half: 'left' | 'right') => ({ ...defaultRecipe('text', QUAD), half });
const spreadPage = (half: 'left' | 'right') => ({ recipe: halfRecipe(half), quad: QUAD, flags: [] as string[], cutSides: [] as string[] });
const spread = { pages: [spreadPage('left'), spreadPage('right')], confidence: 0.9, coverScore: 0.1 };
const hang = () => new Promise<never>(() => undefined);

describe('nothing picked is lost', () => {
  it('Done hides the sheet; a photo still being prepared is sent all the same, then the helper goes', async () => {
    let doc = createEmptyDoc('d-done');
    doc = applyOps(doc, handmadeStartOps(doc));
    const studio = makeFakeStudio({ doc });
    let finish: (v: unknown) => void = () => undefined;
    worker.analyze.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    render(
      <FormFactorProvider value={ff(1440, 900, false)}>
        <HandmadeSlot studio={studio} compact={false} />
      </FormFactorProvider>
    );
    // The empty book opens on arrival.
    const done = await screen.findByRole('button', { name: 'Done' });
    pick();
    await waitFor(() => expect(worker.analyze).toHaveBeenCalled());
    fireEvent.click(done);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Done' })).toBeNull());
    expect(worker.terminate).not.toHaveBeenCalled();
    await act(async () => finish({ pages: [{ recipe: defaultRecipe('text', QUAD), quad: QUAD, flags: [], cutSides: [] }], confidence: 0.9, coverScore: 0.1 }));
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(worker.terminate).toHaveBeenCalled());
  });

  it('Try again on the right page of a two-page photo sends just that page, without looking at the photo again', async () => {
    const doc = bookDoc(1);
    const left = doc.handmade!.photos[0];
    worker.analyze.mockResolvedValue(spread);
    const studio = makeFakeStudio({ doc });
    studio.act.mockImplementation(hang);
    vi.mocked(studio.uploadRef).mockResolvedValueOnce({ photoId: left.id }).mockRejectedValueOnce(new StudioApiError('network', 'Offline', { status: 0, retryable: true })).mockResolvedValue({});
    render(
      <FormFactorProvider value={ff(1440, 900, false)}>
        <HandmadeBench studio={studio} open onClose={vi.fn()} />
      </FormFactorProvider>
    );
    pick();
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(3));
    const sent = vi.mocked(studio.uploadRef).mock.calls.map((c) => (c[2] as { handmade: { recipe: { half?: string } } }).handmade.recipe.half);
    expect(sent).toEqual(['left', 'right', 'right']);
    expect(worker.analyze).toHaveBeenCalledTimes(1);
  });

  it('when words run off the right page of a two-page photo, only that page is sent with the finding', async () => {
    const doc = bookDoc(1);
    const right = { ...spreadPage('right'), flags: ['cut_edge'], cutSides: ['right'] };
    worker.analyze.mockResolvedValue({ ...spread, pages: [spreadPage('left'), right] });
    const studio = makeFakeStudio({ doc });
    studio.act.mockImplementation(hang);
    render(
      <FormFactorProvider value={ff(1440, 900, false)}>
        <HandmadeBench studio={studio} open onClose={vi.fn()} />
      </FormFactorProvider>
    );
    pick();
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(2));
    const sent = vi.mocked(studio.uploadRef).mock.calls.map((c) => (c[2] as { handmade: { flags: string[] } }).handmade.flags);
    expect(sent).toEqual([[], ['cut_edge']]);
  });

  it('“Just this one” keeps the right page of the photo out of the book, even when it was already on its way', async () => {
    const doc = bookDoc(2);
    const [a, b] = doc.handmade!.photos;
    worker.analyze.mockResolvedValue(spread);
    const studio = makeFakeStudio({ doc });
    studio.act.mockImplementation(hang);
    let land: (v: unknown) => void = () => undefined;
    vi.mocked(studio.uploadRef).mockResolvedValueOnce({ photoId: a.id }).mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    render(
      <FormFactorProvider value={ff(1440, 900, false)}>
        <HandmadeBench studio={studio} open onClose={vi.fn()} />
      </FormFactorProvider>
    );
    pick();
    await waitFor(() => expect(studio.uploadRef).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole('button', { name: 'Just this one' }));
    await act(async () => land({ photoId: b.id }));
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'ref_remove', owner: { kind: 'handmade' }, path: b.ref.path }], { undo: false }));
  });
});

describe('the comic’s cover follows the Cover tile', () => {
  it('on a new cover photo, and back again on Undo', async () => {
    let doc = bookDoc(2, (d) => d.handmade!.photos.map((p): DocOp => ({ op: 'handmade_recipe', photoId: p.id, patch: { mode: 'art' } })));
    const [x, y] = doc.handmade!.photos;
    doc = applyOps(doc, [
      { op: 'handmade_role', photoId: x.id, role: 'cover' },
      ...doc.handmade!.photos.map((p, i): DocOp => ({ op: 'handmade_flat', photoId: p.id, recipeHash: p.recipeHash, flat: { path: `u/u1/p/d1/ref/flat-${i}.webp`, source: 'derived', at: 2 } }))
    ]);
    doc = applyOps(doc, [{ op: 'render_use', target: { kind: 'cover' }, path: 'u/u1/p/d1/ref/flat-0.webp', at: 3 }]);
    const covers = (s: ReturnType<typeof makeFakeStudio>) => s.act.mock.calls.filter(([a]) => (a as { type: string }).type === 'handmade_cover').map(([a]) => a);
    const at = (d: ComicDoc) => {
      const s = makeFakeStudio({ doc: d });
      s.act.mockImplementation(hang);
      return s;
    };
    const first = at(doc);
    const view = (s: ReturnType<typeof makeFakeStudio>) => (
      <FormFactorProvider value={ff(1440, 900, false)}>
        <HandmadeBench studio={s} open onClose={vi.fn()} />
      </FormFactorProvider>
    );
    const { rerender } = render(view(first));
    await act(async () => undefined);
    expect(covers(first)).toEqual([]);
    // "Make this the cover" on y: the comic's cover follows.
    const made = applyOps(doc, [{ op: 'handmade_role', photoId: y.id, role: 'cover' }]);
    const second = at(made);
    rerender(view(second));
    await waitFor(() => expect(covers(second)).toEqual([{ type: 'handmade_cover', photoId: y.id }]));
    // The server adopted y; then Undo gives the Cover tag back to x, and the comic's cover follows it back.
    const undone = applyOps(made, [{ op: 'render_use', target: { kind: 'cover' }, path: 'u/u1/p/d1/ref/flat-1.webp', at: 4 }, { op: 'handmade_role', photoId: x.id, role: 'cover' }]);
    const third = at(undone);
    rerender(view(third));
    await waitFor(() => expect(covers(third)).toEqual([{ type: 'handmade_cover', photoId: x.id }]));
  });
});

describe('a problem’s Remove', () => {
  it('asks first for a photo in the book', () => {
    const photo = bookDoc(1).handmade!.photos[0];
    const tile: TileView = {
      key: photo.id,
      photoId: photo.id,
      photo,
      status: 'ready',
      statusLabel: 'Ready',
      isCover: false,
      pageLabel: 'Page 1',
      problem: { kind: 'near_duplicate', message: 'You already added this page.', actions: [{ action: 'keep_both', label: 'Keep both' }, { action: 'remove', label: 'Remove' }] }
    };
    const onProblem = vi.fn();
    const onMenu = vi.fn();
    render(<PhotoTile tile={tile} urlFor={() => undefined} onProblem={onProblem} onMenu={onMenu} onMove={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onProblem).not.toHaveBeenCalled();
    expect(onMenu).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('group', { name: 'Remove this photo?' })).getByRole('button', { name: 'Remove' }));
    expect(onMenu).toHaveBeenCalledWith(tile, 'remove');
  });
});

describe('the page lifting out of the photo', () => {
  it('under reduced motion cross-fades in on the motion token instead of moving', async () => {
    const before = window.matchMedia;
    const matchMedia = vi.fn((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: matchMedia });
    const tile: TileView = {
      key: 'k1',
      local: { key: 'k1', name: 'p.jpg', stage: 'uploading', progress: 0.3, addedAt: 1, originalUrl: 'blob:o', previewUrl: 'blob:p', analysis: { recipe: defaultRecipe('text', QUAD), confidence: 0.9, flags: [], cutSides: [], coverScore: 0, quad: QUAD } },
      status: 'uploading',
      statusLabel: 'Uploading 30%',
      progress: 0.3,
      isCover: false,
      pageLabel: 'New photo',
      problem: null
    };
    render(<PhotoTile tile={tile} urlFor={() => undefined} onProblem={vi.fn()} onMenu={vi.fn()} onMove={vi.fn()} />);
    const page = screen.getByAltText('New photo');
    expect(page.style.opacity).toBe('0');
    expect(page.style.transition).toContain('var(--ds-motion-enter)');
    expect(page.style.transform).toBe('');
    await waitFor(() => expect(page.style.opacity).toBe('1'));
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: before });
  });
});

describe('Fix corners on a contained photo', () => {
  const mount = (quad: Quad, onSave = vi.fn()) => {
    const utils = render(<CornerAdjust open onClose={vi.fn()} pageName="Page 3" src="blob:photo" quad={quad} detected={QUAD} fullScreen={false} coarse={false} onSave={onSave} />);
    const img = screen.getByAltText('Page 3, as photographed') as HTMLImageElement;
    // A 3:4 page in a 448 × 480 box: drawn 360 × 480, with 44 px bars on each side.
    Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 300 });
    Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 400 });
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({ width: 448, height: 480, left: 0, top: 0, right: 448, bottom: 480, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.load(img);
    return { ...utils, onSave };
  };

  it('puts the handles on the photo as drawn, not on its letterboxed box', () => {
    const { onSave } = mount(QUAD);
    const tl = screen.getByRole('button', { name: /^Top-left corner/ });
    expect(tl.style.left).toBe('80px'); // 44 + 0.1 × 360
    expect(tl.style.top).toBe('48px'); // 0.1 × 480
    expect(containedRect(448, 480, 300, 400)).toEqual({ x: 44, y: 0, w: 360, h: 480 });
    // Ten pixels of the drawn photo, not of the box.
    fireEvent.keyDown(tl, { key: 'ArrowRight', shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect((onSave.mock.calls[0][0] as { quad: Quad }).quad[0][0]).toBeCloseTo(0.1 + 10 / 360, 6);
  });

  it('keeps the corners being placed when the bench hands over the same corners again', () => {
    const { rerender } = mount(QUAD);
    fireEvent.keyDown(screen.getByRole('button', { name: /^Top-left corner/ }), { key: 'ArrowDown', shiftKey: true });
    const moved = screen.getByRole('button', { name: /^Top-left corner/ }).getAttribute('aria-label');
    rerender(<CornerAdjust open onClose={vi.fn()} pageName="Page 3" src="blob:photo" quad={QUAD.map(([x, y]) => [x, y]) as Quad} detected={QUAD} fullScreen={false} coarse={false} onSave={vi.fn()} />);
    expect(screen.getByRole('button', { name: /^Top-left corner/ }).getAttribute('aria-label')).toBe(moved);
  });
});

describe('ways in', () => {
  it('New comic offers “From my drawings” under Other ways, with no price', async () => {
    const onHandmade = vi.fn();
    const noop = () => undefined;
    render(<StartComic name="" idea="" pending={false} onName={noop} onIdea={noop} onMake={noop} ways={{ onHandmade, onBlank: noop, onClassic: noop }} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Other ways' }), { key: 'Enter' });
    const start = await screen.findByRole('menuitem', { name: /^From my drawings/ });
    expect(start.textContent).not.toMatch(/\$|%/);
    fireEvent.click(start);
    expect(onHandmade).toHaveBeenCalled();
  });

  it('the empty conversation’s “Bring a handmade book” opens the bench', () => {
    const heard = vi.fn();
    window.addEventListener(OPEN_HANDMADE_EVENT, heard);
    render(<EmptyConversation onSend={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Bring a handmade book/ }));
    expect(heard).toHaveBeenCalled();
    window.removeEventListener(OPEN_HANDMADE_EVENT, heard);
  });

  it('the header slot shows “Handmade book” on a book, and stays away from a comic that already has pages', async () => {
    const studio = makeFakeStudio({ doc: bookDoc(2) });
    render(
      <FormFactorProvider value={ff(1440, 900, false)}>
        <HandmadeSlot studio={studio} compact={false} />
      </FormFactorProvider>
    );
    expect(screen.getByRole('button', { name: /Handmade book/ })).toBeTruthy();
    const plain = makeFakeStudio();
    const { container } = render(<HandmadeSlot studio={plain} compact={false} />);
    expect(container.textContent).toBe('');
    const ev = new CustomEvent(OPEN_HANDMADE_EVENT, { cancelable: true });
    act(() => void window.dispatchEvent(ev));
  });

  it('a phone header has no room for the icon (the ⋯ menu has the row); the book still gets straightened, the cover first, without the bench being opened', async () => {
    const doc = bookDoc(3, (d) => [{ op: 'handmade_role', photoId: d.handmade!.photos[2].id, role: 'cover' }]);
    const studio = makeFakeStudio({ doc });
    studio.act.mockImplementation(async (action: { type: string }) => (action.type === 'handmade_flatten' ? new Promise(() => undefined) : undefined));
    render(
      <FormFactorProvider value={ff(360, 740, true)}>
        <HandmadeSlot studio={studio} compact />
      </FormFactorProvider>
    );
    expect(screen.queryByRole('button', { name: 'Handmade book' })).toBeNull();
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_flatten', photoId: doc.handmade!.photos[2].id }));
    expect(studio.act).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a refused “Use these photos” keeps the photos in the composer', async () => {
    let doc = createEmptyDoc('d1');
    doc = applyOps(doc, [1, 2, 3].map((n): DocOp => ({ op: 'ref_add', owner: { kind: 'inbox' }, ref: { ...ref(n), subject: 'artwork' } })));
    const studio = makeFakeStudio({ doc });
    studio.act.mockResolvedValue({ ok: false, aborted: false, retryable: false, gated: false, error: 'This comic already has pages.' });
    const onTaken = vi.fn();
    render(<HandmadeNudge studio={studio} photos={[1, 2, 3].map((n) => ({ path: ref(n).path }))} onTaken={onTaken} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use these photos' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalled());
    await act(async () => undefined);
    expect(onTaken).not.toHaveBeenCalled();
  });

  it('the composer nudges after three photos described as drawings, and moves them into the book for free', async () => {
    let doc = createEmptyDoc('d1');
    doc = applyOps(doc, [1, 2, 3].map((n): DocOp => ({ op: 'ref_add', owner: { kind: 'inbox' }, ref: { ...ref(n), subject: 'artwork', caption: 'a crayon drawing on lined paper' } })));
    const studio = makeFakeStudio({ doc });
    studio.act.mockResolvedValue({ ok: true, aborted: false, retryable: false, gated: false });
    const onTaken = vi.fn();
    const photos = [1, 2, 3].map((n) => ({ path: ref(n).path }));
    const { rerender } = render(<HandmadeNudge studio={studio} photos={photos.slice(0, 2)} onTaken={onTaken} />);
    expect(screen.queryByText(/pages of a handmade book/)).toBeNull();
    rerender(<HandmadeNudge studio={studio} photos={photos} onTaken={onTaken} />);
    expect(screen.getByText('These look like pages of a handmade book. Make a comic from them?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use these photos' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_take_inbox', paths: photos.map((p) => p.path) }));
    await waitFor(() => expect(onTaken).toHaveBeenCalledWith(photos.map((p) => p.path)));
  });
});
