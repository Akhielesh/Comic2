// The selected overlay's handles (fn-effects; the first piece of PE-STAGE): a drag previews live and lands as ONE
// `layer` op on release (one Undo), a corner resizes, a tap lets go, Delete removes (from anywhere in the editor), Escape
// lets go, the bar stays on the page, a locked overlay shows its name and no handles. Synthetic comic only.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../../shared/comic/ops';
import { effectTileOps } from '../../../../shared/comic/assets/effects';
import { effectsDemoDoc } from '../assets/EffectsGallery';
import { OverlayHandles, TAP_SLOP_PX, overlayBarPlace } from './OverlayHandles';
import { part, loadOverlayHandles } from './index';

afterEach(() => cleanup());

/** The demo page with burst in panel 1 (a centred box), its id ly_burst. */
const docWithBurst = (locked = false): ComicDoc => {
  const doc = effectsDemoDoc();
  const r = effectTileOps(doc, doc.pages[0], 'burst', { panelId: 'pn_fx_1' }, { id: 'ly_burst' });
  if (!r.ok) throw new Error(r.reason);
  const after = applyOps(doc, r.ops);
  return locked ? applyOps(after, [{ op: 'layer', pageId: 'pg_fx_1', id: 'ly_burst', patch: { locked: true } }]) : after;
};

const setup = (doc: ComicDoc = docWithBurst(), layerId = 'ly_burst') => {
  const props = { onPreview: vi.fn(), onCommit: vi.fn(), onRemove: vi.fn(), onDone: vi.fn(), onNotice: vi.fn() };
  render(<OverlayHandles doc={doc} page={doc.pages[0]} layerId={layerId} {...props} />);
  const root = screen.getByTestId('overlay-handles');
  // The page box: 400 × 600 px at the origin.
  root.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600, toJSON: () => ({}) }) as DOMRect;
  return { doc, props };
};

describe('OverlayHandles', () => {
  it('ships behind a lazy door; the stage part stays not ready (no smart guides, carry or clipboard yet)', async () => {
    expect(part).toEqual({ id: 'stage', ready: false });
    expect((await loadOverlayHandles()).OverlayHandles).toBe(OverlayHandles);
  });

  it('a drag previews live and lands as one move on release', () => {
    const { doc, props } = setup();
    const from = doc.pages[0].layers!.find((l) => l.id === 'ly_burst')!.box;
    const move = screen.getByTestId('overlay-move');
    fireEvent.pointerDown(move, { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
    fireEvent.pointerMove(move, { clientX: 140, clientY: 160, pointerId: 1 });
    expect(props.onPreview).toHaveBeenCalled();
    const preview = props.onPreview.mock.calls.at(-1)![0] as ComicDoc;
    expect(preview.pages[0].layers!.find((l) => l.id === 'ly_burst')!.box.x).toBeCloseTo(from.x + 0.1, 3);
    fireEvent.pointerUp(move, { clientX: 140, clientY: 160, pointerId: 1 });
    expect(props.onCommit).toHaveBeenCalledTimes(1);
    const [ops, label] = props.onCommit.mock.calls[0] as [DocOp[], string];
    expect(label).toBe('Move burst');
    expect(ops).toHaveLength(1);
    const box = (ops[0] as Extract<DocOp, { op: 'layer' }>).patch!.box!;
    expect(box.x).toBeCloseTo(from.x + 0.1, 3);
    expect(box.y).toBeCloseTo(from.y + 0.1, 3);
    expect(box.w).toBeCloseTo(from.w, 4);
    expect(props.onPreview).toHaveBeenLastCalledWith(null);
  });

  it('a corner resizes; a tap without a move sends nothing and lets go, so the next tap reaches the balloons', () => {
    const { doc, props } = setup();
    const from = doc.pages[0].layers!.find((l) => l.id === 'ly_burst')!.box;
    const se = document.querySelector('[data-handle="se"]')!;
    fireEvent.pointerDown(se, { clientX: 200, clientY: 300, pointerId: 2, button: 0 });
    fireEvent.pointerMove(se, { clientX: 220, clientY: 330, pointerId: 2 });
    fireEvent.pointerUp(se, { clientX: 220, clientY: 330, pointerId: 2 });
    const [ops, label] = props.onCommit.mock.calls[0] as [DocOp[], string];
    expect(label).toBe('Resize burst');
    const box = (ops[0] as Extract<DocOp, { op: 'layer' }>).patch!.box!;
    expect(box.x).toBeCloseTo(from.x, 4);
    expect(box.w).toBeCloseTo(from.w + 0.05, 3);
    expect(box.h).toBeCloseTo(from.h + 0.05, 3);
    props.onCommit.mockClear();
    const move = screen.getByTestId('overlay-move');
    fireEvent.pointerDown(move, { clientX: 10, clientY: 10, pointerId: 3, button: 0 });
    fireEvent.pointerUp(move, { clientX: 10, clientY: 10, pointerId: 3 });
    expect(props.onCommit).not.toHaveBeenCalled();
    expect(props.onDone).toHaveBeenCalledTimes(1);
    // A finger's jitter inside the slop is still a tap: no preview, no move, no Undo entry.
    props.onPreview.mockClear();
    fireEvent.pointerDown(move, { clientX: 50, clientY: 50, pointerId: 4, button: 0 });
    fireEvent.pointerMove(move, { clientX: 50 + TAP_SLOP_PX - 2, clientY: 51, pointerId: 4 });
    fireEvent.pointerUp(move, { clientX: 50 + TAP_SLOP_PX - 2, clientY: 51, pointerId: 4 });
    expect(props.onPreview).not.toHaveBeenCalledWith(expect.objectContaining({ pages: expect.anything() }));
    expect(props.onCommit).not.toHaveBeenCalled();
    expect(props.onDone).toHaveBeenCalledTimes(2);
    // A tap on a corner is no gesture at all: it neither moves nor lets go.
    fireEvent.pointerDown(se, { clientX: 200, clientY: 300, pointerId: 5, button: 0 });
    fireEvent.pointerUp(se, { clientX: 200, clientY: 300, pointerId: 5 });
    expect(props.onDone).toHaveBeenCalledTimes(2);
  });

  it('Delete or Backspace anywhere in the editor removes it; typing and another sheet keep their keys', () => {
    const { props } = setup();
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(props.onRemove).toHaveBeenCalledWith('ly_burst', 'Burst');
    fireEvent.keyDown(document.body, { key: 'Backspace' });
    expect(props.onRemove).toHaveBeenCalledTimes(2);
    const field = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(field, { key: 'Backspace' });
    const sheet = document.body.appendChild(document.createElement('div'));
    sheet.setAttribute('role', 'dialog');
    const tile = sheet.appendChild(document.createElement('button'));
    fireEvent.keyDown(tile, { key: 'Delete' });
    fireEvent.keyDown(document.body, { key: 'Delete', metaKey: true });
    expect(props.onRemove).toHaveBeenCalledTimes(2);
    field.remove();
    sheet.remove();
  });

  it('the bar stays on the page: above the box, else below it, else inside its top corner', () => {
    expect(overlayBarPlace({ y: 0.4, h: 0.3 })).toBe('above');
    expect(overlayBarPlace({ y: 0, h: 0.5 })).toBe('below');
    expect(overlayBarPlace({ y: 0, h: 1 })).toBe('inside');
    expect(overlayBarPlace({ y: 0.04, h: 0.9 })).toBe('inside');
    // A whole-page effect (the torn-paper edge round the page): Remove and Done sit inside it, on the page.
    const doc = effectsDemoDoc();
    const r = effectTileOps(doc, doc.pages[0], 'torn-paper', 'page', { id: 'ly_torn' });
    if (!r.ok) throw new Error(r.reason);
    setup(applyOps(doc, r.ops), 'ly_torn');
    const bar = screen.getByTestId('overlay-bar');
    expect(bar.getAttribute('data-place')).toBe('inside');
    expect(bar.className).toContain('top-2');
    expect(bar.className).not.toContain('top-full');
    expect(screen.getByRole('button', { name: 'Remove torn paper' })).toBeTruthy();
  });

  it('Delete removes, Escape lets go; the bar names it with Remove and Done', () => {
    const { props } = setup();
    const move = screen.getByTestId('overlay-move');
    expect(move.getAttribute('aria-label')).toBe('Burst: drag to move, drag a corner to resize. Arrow keys nudge, Delete removes, Escape lets go.');
    fireEvent.keyDown(move, { key: 'Delete' });
    expect(props.onRemove).toHaveBeenCalledWith('ly_burst', 'Burst');
    fireEvent.keyDown(move, { key: 'Escape' });
    expect(props.onDone).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove burst' }));
    expect(props.onRemove).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(props.onDone).toHaveBeenCalledTimes(2);
    expect(screen.getAllByTestId('overlay-bar')[0].textContent).toContain('Burst');
  });

  it('a locked overlay shows its name and no handles, never moves or goes, and says why; a tap still lets go', () => {
    const { props } = setup(docWithBurst(true));
    expect(document.querySelectorAll('[data-handle]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Remove burst' })).toBeNull();
    const move = screen.getByTestId('overlay-move');
    fireEvent.pointerDown(move, { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
    fireEvent.pointerMove(move, { clientX: 150, clientY: 150, pointerId: 1 });
    fireEvent.pointerUp(move, { clientX: 150, clientY: 150, pointerId: 1 });
    expect(props.onCommit).not.toHaveBeenCalled();
    expect(props.onPreview).not.toHaveBeenCalledWith(expect.objectContaining({ pages: expect.anything() }));
    expect(props.onNotice).toHaveBeenLastCalledWith('Burst is locked. Unlock it in Layers to move it.');
    fireEvent.keyDown(move, { key: 'Delete' });
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(props.onRemove).not.toHaveBeenCalled();
    expect(props.onNotice).toHaveBeenLastCalledWith('Burst is locked. Unlock it in Layers to remove it.');
    fireEvent.pointerDown(move, { clientX: 100, clientY: 100, pointerId: 2, button: 0 });
    fireEvent.pointerUp(move, { clientX: 100, clientY: 100, pointerId: 2 });
    expect(props.onDone).toHaveBeenCalledTimes(1);
  });
});
