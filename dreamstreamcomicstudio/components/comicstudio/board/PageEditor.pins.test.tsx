// VIS-3 (Point and say) in the page editor: Point & say drops a pin where the page is tapped (one page op, its Undo),
// P turns it on and off, "Pin a spot" places one for the keyboard, a pin's card opens on a second tap and Esc closes it
// without closing the editor, and Mark an area keeps the box marker. Synthetic comic only; nothing is drawn or spent.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComicDoc, PagePin } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { effectTileOps } from '../../../shared/comic/assets/effects';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { PIN_FULL } from '../../../shared/comic/direct/pins';
import { asCaps } from '../studioApi';
import { PageEditor } from './PageEditor';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

const allowance = vi.hoisted(() => ({ status: null as unknown }));
vi.mock('../../usage/useUsageAllowance', () => ({ useUsageAllowance: () => allowance.status }));

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const open = (doc: ComicDoc = makeSampleDoc(), over: Partial<ReturnType<typeof makeStudio>> = {}) => {
  const studio = makeStudio(doc, { focusedPageId: 'pg_1', ...over });
  render(<PageEditor studio={studio} doc={doc} pageId="pg_1" initialArea="pictures" />);
  return { studio, doc };
};
/** The pins' layer and card are lazy chunks: on a busy machine they take longer than the default second to load. */
const LAZY = { timeout: 5000 };
const pinsPatched = (studio: ReturnType<typeof makeStudio>): PagePin[] | null | undefined => {
  const calls = (studio.patch as ReturnType<typeof vi.fn>).mock.calls as [DocOp[]][];
  const op = calls.map(([ops]) => ops.find((o) => o.op === 'page')).filter(Boolean).at(-1) as { patch: { pins?: PagePin[] | null } } | undefined;
  return op?.patch.pins;
};

describe('Point & say in the page editor', () => {
  it('a tap on the page drops a numbered pin as one page op (its Undo is the studio’s)', async () => {
    const { studio } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Point & say' }));
    const layer = await screen.findByTestId('pin-layer', {}, LAZY);
    expect(layer.getAttribute('data-active')).toBe('true');
    layer.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(layer, { clientX: 100, clientY: 450, button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(window, { clientX: 100, clientY: 450 });
    await waitFor(() => expect(studio.patch).toHaveBeenCalled());
    const pins = pinsPatched(studio)!;
    expect(pins).toHaveLength(1);
    expect(pins[0]).toMatchObject({ x: 0.25, y: 0.75, text: '' });
    expect((studio.patch as ReturnType<typeof vi.fn>).mock.calls.at(-1)![1]).toMatchObject({ undo: true, label: 'Pin 1 on page 1' });
    // The box marker stays out of the way while pins drop.
    expect(screen.getByTestId('markup-layer').className).not.toContain('cursor-crosshair');
  });

  it('P turns Point & say on and off; Mark an area is the box marker in the same mode', async () => {
    open();
    const toggle = screen.getByRole('button', { name: 'Point & say' });
    fireEvent.keyDown(document.body, { key: 'p' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect((await screen.findByTestId('pin-layer', {}, LAZY)).getAttribute('data-active')).toBe('true');
    fireEvent.keyDown(document.body, { key: 'p' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getAllByRole('button', { name: /Mark an area/ })[0]);
    expect(screen.getByTestId('markup-layer').className).toContain('cursor-crosshair');
    expect(screen.getByTestId('pin-layer').getAttribute('data-active')).toBeNull();
  });

  it('"Pin a spot" places one in the middle of the page with no gesture', async () => {
    const { studio } = open();
    fireEvent.click(screen.getByTestId('pe-pin-a-spot'));
    await waitFor(() => expect(studio.patch).toHaveBeenCalled());
    expect(pinsPatched(studio)![0]).toMatchObject({ x: 0.5, y: 0.5 });
  });

  it('a second tap on a pin opens its card; Esc outside the card closes the card, not the editor', async () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].pins = [{ id: 'pin_1', x: 0.3, y: 0.3, text: 'make the sky pink', at: 1 }];
    });
    const { studio } = open(doc);
    const pin = await screen.findByRole('button', { name: /^Pin 1: make the sky pink/ }, LAZY);
    fireEvent.click(pin);
    fireEvent.click(pin);
    expect(await screen.findByTestId('pin-composer', {}, LAZY)).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('pin-composer')).toBeNull());
    expect(studio.openPage).not.toHaveBeenCalledWith(null);
  });

  it('a tap on a balloon in Point & say opens that balloon (free), never a pin on it', async () => {
    const { studio } = open();
    // Where balloon 1 is drawn on the page (its hit box, as fractions of the page).
    const hit = document.querySelector<HTMLElement>('[data-testid="balloon-hit"][data-line-id="pg_1_l1"]')!;
    const cx = (parseFloat(hit.style.left) + parseFloat(hit.style.width) / 2) / 100;
    const cy = (parseFloat(hit.style.top) + parseFloat(hit.style.height) / 2) / 100;
    fireEvent.click(screen.getByRole('button', { name: 'Point & say' }));
    const layer = await screen.findByTestId('pin-layer', {}, LAZY);
    layer.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(layer, { clientX: cx * 400, clientY: cy * 600, button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(window, { clientX: cx * 400, clientY: cy * 600 });
    expect(pinsPatched(studio)).toBeUndefined();
    // Back on the lettering, with that balloon picked for its editor.
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Words' })).toHaveAttribute('aria-checked', 'true'));
    expect(screen.queryByRole('button', { name: 'Point & say' })).toBeNull();
    await waitFor(() => expect(document.querySelector('[data-testid="balloon-hit"][data-line-id="pg_1_l1"]')!.className).toContain('outline-dashed'));
  });

  it('the fourth pin says why it can’t drop: in the hint, beside Pin a spot, and on a tap', async () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].pins = [0.6, 0.7, 0.8].map((y, i) => ({ id: `pin_${i + 1}`, x: 0.9, y, text: '', at: 1 }));
    });
    const { studio } = open(doc);
    expect(screen.getByTestId('pe-pin-a-spot')).toBeDisabled();
    expect(screen.getByTestId('pe-pins-full').textContent).toBe(PIN_FULL);
    fireEvent.click(screen.getByRole('button', { name: 'Point & say' }));
    const layer = await screen.findByTestId('pin-layer', {}, LAZY);
    layer.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(layer, { clientX: 380, clientY: 300, button: 0, pointerType: 'mouse' });
    await waitFor(() => expect(screen.getAllByText(PIN_FULL).length).toBeGreaterThan(1));
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('Draw it shows where the server turns guide pictures on, read through the caps the client keeps', async () => {
    const doc = makeSampleDoc((d) => {
      d.pages[0].pins = [{ id: 'pin_1', x: 0.9, y: 0.9, text: 'add a kite', at: 1 }];
    });
    open(doc, { caps: asCaps({ ...DEFAULT_CAPS, drawGuides: true }) });
    const pin = await screen.findByRole('button', { name: /^Pin 1: add a kite/ }, LAZY);
    fireEvent.click(pin);
    fireEvent.click(pin);
    expect(await screen.findByTestId('pin-draw-it', {}, LAZY)).toBeTruthy();
    cleanup();
    open(doc, { caps: asCaps({ ...DEFAULT_CAPS }) });
    const again = await screen.findByRole('button', { name: /^Pin 1: add a kite/ }, LAZY);
    fireEvent.click(again);
    fireEvent.click(again);
    await screen.findByTestId('pin-composer', {}, LAZY);
    expect(screen.queryByTestId('pin-draw-it')).toBeNull();
  });

  it('a still press on a selected effect is the effect’s (no pin); a hold on the bare art still drops one', async () => {
    let doc = makeSampleDoc();
    const fx = effectTileOps(doc, doc.pages[0], 'rain', { panelId: doc.pages[0].panels[0].id }, { id: 'ly_rain' });
    if (!fx.ok) throw new Error(fx.reason);
    doc = applyOps(doc, fx.ops);
    const { studio } = open(doc, { selection: { pageId: 'pg_1', lineIds: [], layerIds: ['ly_rain'], surface: 'page_editor' } });
    const layer = await screen.findByTestId('pin-layer', {}, LAZY);
    const box = await screen.findByTestId('overlay-move', {}, LAZY);
    layer.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // Pressed and held still on the rain's box, then on one of its corners: the effect keeps both presses.
      fireEvent.pointerDown(box, { clientX: 100, clientY: 100, button: 0, pointerType: 'mouse', pointerId: 1 });
      vi.advanceTimersByTime(600);
      fireEvent.pointerUp(box, { clientX: 100, clientY: 100, pointerId: 1 });
      const corner = document.querySelector<HTMLElement>('[data-handle]')!;
      fireEvent.pointerDown(corner, { clientX: 10, clientY: 10, button: 0, pointerType: 'touch', pointerId: 2, isPrimary: true });
      vi.advanceTimersByTime(600);
      fireEvent.pointerUp(corner, { clientX: 10, clientY: 10, pointerId: 2 });
      expect(pinsPatched(studio)).toBeUndefined();
      // The bare page beside it: a hold there is a pin, as anywhere else.
      fireEvent.pointerDown(layer.parentElement!, { clientX: 200, clientY: 450, button: 0, pointerType: 'mouse', pointerId: 3 });
      vi.advanceTimersByTime(600);
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(pinsPatched(studio)).toHaveLength(1));
    expect(pinsPatched(studio)![0]).toMatchObject({ x: 0.5, y: 0.75 });
  });

  it('the tools explain Point & say; a page with no drawing offers no pins', () => {
    open();
    expect(screen.getByTestId('pe-pins').textContent).toMatch(/say what should change there/);
    cleanup();
    const doc = makeSampleDoc((d) => {
      d.pages[0].render = { status: 'none', history: [] };
    });
    open(doc);
    expect(screen.getByTestId('pe-pin-a-spot')).toBeDisabled();
    expect(screen.queryByTestId('pin-layer')).toBeNull();
  });
});
