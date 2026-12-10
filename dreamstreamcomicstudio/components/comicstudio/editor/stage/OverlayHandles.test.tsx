// The selected overlay's handles (fn-effects; the first piece of PE-STAGE): a drag previews live and lands as ONE
// `layer` op on release (one Undo), a corner resizes, Delete removes, Escape lets go, a locked overlay shows its name and
// no handles. Synthetic comic only.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../../shared/comic/ops';
import { effectTileOps } from '../../../../shared/comic/assets/effects';
import { effectsDemoDoc } from '../assets/EffectsGallery';
import { OverlayHandles } from './OverlayHandles';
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

const setup = (doc: ComicDoc = docWithBurst()) => {
  const props = { onPreview: vi.fn(), onCommit: vi.fn(), onRemove: vi.fn(), onDone: vi.fn(), onNotice: vi.fn() };
  render(<OverlayHandles doc={doc} page={doc.pages[0]} layerId="ly_burst" {...props} />);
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

  it('a corner resizes; a tap without a move sends nothing', () => {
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

  it('a locked overlay shows its name and no handles, and never moves', () => {
    const { props } = setup(docWithBurst(true));
    expect(document.querySelectorAll('[data-handle]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Remove burst' })).toBeNull();
    const move = screen.getByTestId('overlay-move');
    fireEvent.pointerDown(move, { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
    fireEvent.pointerMove(move, { clientX: 150, clientY: 150, pointerId: 1 });
    fireEvent.pointerUp(move, { clientX: 150, clientY: 150, pointerId: 1 });
    expect(props.onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(move, { key: 'Delete' });
    expect(props.onRemove).not.toHaveBeenCalled();
  });
});
