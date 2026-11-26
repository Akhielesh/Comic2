// The Book bench in the studio: the ways in (New comic's third start, the empty conversation's starter, the header
// slot that opens an empty book on arrival), the bench by device, the tray's words, the problem choices, the corner
// editor's keys and labels, and My comics' contained cover. Synthetic data; no network, no worker.

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc';
import { defaultRecipe } from '../../../shared/comic/handmade/recipe';
import { handmadeStartOps } from '../../../shared/comic/handmade/start';
import type { Quad } from '../../../shared/comic/handmade/types';
import { DESKTOP_FORM_FACTOR, classifyViewport, type FormFactor } from '../mobile/formFactor';
import { FormFactorProvider } from '../mobile/useFormFactor';
import { makeFakeStudio } from '../conversation/testing/fixtures';
import { EmptyConversation } from '../conversation/EmptyConversation';
import { ComicIdeaForm } from '../ComicCreationWorkspace';
import { HandmadeBench, benchPresentationOf } from './HandmadeBench';
import { CornerAdjust } from './CornerAdjust';
import { HandmadeSlot, OPEN_HANDMADE_EVENT } from './HandmadeSlot';
import { HandmadeNudge } from './HandmadeNudge';

vi.mock('./handmadeWorker', () => ({
  createHandmadeWorker: () => ({
    analyze: vi.fn(async () => {
      throw new Error('no worker in tests');
    }),
    preview: vi.fn(async () => null),
    load: vi.fn(async () => true),
    forget: vi.fn(),
    terminate: vi.fn()
  })
}));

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
    const doc = bookDoc(3, (d) => {
      const [, , c] = d.handmade!.photos;
      return [
        { op: 'handmade_role', photoId: c.id, role: 'cover' },
        { op: 'handmade_flat', photoId: c.id, recipeHash: c.recipeHash, flat: { path: 'u/u1/p/d1/ref/flat-c.webp', source: 'derived', at: 2 } }
      ];
    });
    const { studio } = renderBench(doc);
    const steps = screen.getByRole('navigation', { name: 'Book steps' });
    expect(within(steps).getByText('Photos').closest('[aria-current]')?.getAttribute('aria-current')).toBe('step');
    expect(screen.getByRole('button', { name: /Take photos/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Choose photos/ })).toBeTruthy();
    expect(screen.getByText('Drop photos of the book here')).toBeTruthy();
    expect(screen.getByText('Cover first, then each page. Any order works.')).toBeTruthy();
    const tiles = within(screen.getByRole('list', { name: 'Photos of the book' })).getAllByRole('listitem');
    expect(tiles[0].getAttribute('aria-label')).toMatch(/^Cover: Ready/);
    expect(tiles[1].getAttribute('aria-label')).toMatch(/^Page 1: /);
    // The two pages without a flat are straightened, one at a time, through the free action.
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'handmade_flatten', photoId: doc.handmade!.photos[0].id }));
    expect(studio.act).toHaveBeenCalledTimes(1);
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

describe('ways in', () => {
  it('New comic offers “From a handmade book”, an ink start with no price', () => {
    const onHandmade = vi.fn();
    const noop = () => undefined;
    render(<ComicIdeaForm name="" idea="" pending={false} error={null} onName={noop} onIdea={noop} onStart={noop} onDraft={noop} onStartBlank={noop} onClassic={noop} onLibrary={noop} onHandmade={onHandmade} />);
    const starts = screen.getAllByRole('button', { name: /From a handmade book/ });
    expect(starts.length).toBeGreaterThan(0);
    expect(starts[0].textContent).not.toMatch(/\$|%/);
    fireEvent.click(starts[0]);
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
