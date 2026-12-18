// VIS-3 (Point and say) on the client: the pins on the art (tap, drag to widen, hold, right-click, keys, a second finger
// never draws), a pin's words with the route Send takes (free, a priced redraw that starts at once, Add to Redraw,
// Ask the Director), voice that reads back and never sends, the big-picture variant, the sketch pad (pen-first palm
// rejection, Undo, the content screen's words), the tray's free Remove the pins, the gallery demo and the QA scene.
// Synthetic comic only; nothing is drawn, uploaded or spent.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import { DRAWINGS_OFF } from '../../../../shared/comic/direct/pins';
import { panelFixJobs } from '../../../../shared/comic/panelFix';
import { estimateDocJobs } from '../../../../shared/comic/plan';
import { resetUsageStatus, showUsagePrices } from '../../conversation/testing/fixtures';
import { makeStudio } from '../../board/__fixtures__/sampleDoc';
import { RefUploadError, type UploadTransport } from '../../refs/useRefUpload';
import { __resetPanelFixRuns } from '../panelFixModel';
import { PinLayer, PIN_HOLD_MS } from './PinLayer';
import { PinComposer } from './PinComposer';
import { pinsDemoDoc, PinGallery } from './PinGallery';
import { RedrawTray } from './RedrawTray';
import { SketchPad } from './SketchPad';
import { ChangeCard, takeUndoLabels } from './ChangeCard';
import scene from '../../../../qa/app/scenes/pins';

vi.mock('../../../chat/DictationButton', () => ({
  DictationButton: (props: { onFinal: (t: string, info: { end: string; engine: string }) => void }) => (
    <button type="button" onClick={() => props.onFinal('make the hat red', { end: 'user', engine: 'whisper' })}>
      Mic
    </button>
  )
}));

const RECT = { left: 0, top: 0, right: 200, bottom: 300, width: 200, height: 300, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;

beforeEach(() => {
  __resetPanelFixRuns();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(RECT);
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const layerProps = (over: Partial<React.ComponentProps<typeof PinLayer>> = {}): React.ComponentProps<typeof PinLayer> => ({
  page: pinsDemoDoc('one').pages[0],
  active: false,
  enabled: true,
  selectedId: null,
  onSelect: vi.fn(),
  onDrop: vi.fn(),
  onChange: vi.fn(),
  onRemove: vi.fn(),
  onOpen: vi.fn(),
  ...over
});

/** The layer inside a page box, as the editor places it (the box takes the hold and the right-click). */
const renderLayer = (props: React.ComponentProps<typeof PinLayer>) =>
  render(
    <div data-testid="page-box" style={{ position: 'relative' }}>
      <button type="button" data-testid="balloon-hit" data-line-id="ln_1">
        Balloon
      </button>
      <PinLayer {...props} />
    </div>
  );

describe('PinLayer', () => {
  it('each pin is a button a screen reader hears as "Pin 1, panel 3: …"', () => {
    renderLayer(layerProps());
    expect(screen.getByRole('button', { name: 'Pin 1, panel 3: give the lantern a red tassel' })).toBeTruthy();
  });

  it('Point & say: a tap drops a pin where it lands; a drag outward widens it; a second finger cancels it', () => {
    const props = layerProps({ active: true, page: pinsDemoDoc('empty').pages[0] });
    renderLayer(props);
    const layer = screen.getByTestId('pin-layer');
    expect(layer.textContent).toContain('Tap where something should change');
    fireEvent.pointerDown(layer, { clientX: 50, clientY: 150, button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(window, { clientX: 50, clientY: 150 });
    expect(props.onDrop).toHaveBeenLastCalledWith(0.25, 0.5, undefined);
    fireEvent.pointerDown(layer, { clientX: 100, clientY: 150, button: 0, pointerType: 'mouse' });
    fireEvent.pointerMove(window, { clientX: 130, clientY: 150 });
    expect(screen.getByTestId('pin-draft')).toBeTruthy();
    fireEvent.pointerUp(window, { clientX: 130, clientY: 150 });
    const [, , r] = (props.onDrop as ReturnType<typeof vi.fn>).mock.calls.at(-1)!;
    expect(r).toBeCloseTo(0.1, 2);
    // A pinch: the second finger takes the gesture and nothing is dropped.
    (props.onDrop as ReturnType<typeof vi.fn>).mockClear();
    fireEvent.pointerDown(layer, { clientX: 100, clientY: 150, pointerType: 'touch', pointerId: 1, isPrimary: true });
    fireEvent.pointerDown(layer, { clientX: 120, clientY: 170, pointerType: 'touch', pointerId: 2, isPrimary: false });
    fireEvent.pointerUp(window, { clientX: 100, clientY: 150, pointerId: 1 });
    expect(props.onDrop).not.toHaveBeenCalled();
  });

  it('a 500 ms hold on the art drops a pin; a hold that moves, or starts on a balloon, never does', () => {
    vi.useFakeTimers();
    const props = layerProps({ page: pinsDemoDoc('empty').pages[0] });
    renderLayer(props);
    const box = screen.getByTestId('page-box');
    fireEvent.pointerDown(box, { clientX: 100, clientY: 30, button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true });
    act(() => void vi.advanceTimersByTime(PIN_HOLD_MS - 10));
    expect(props.onDrop).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(20));
    expect(props.onDrop).toHaveBeenCalledWith(0.5, 0.1);
    (props.onDrop as ReturnType<typeof vi.fn>).mockClear();
    fireEvent.pointerDown(box, { clientX: 100, clientY: 30, button: 0, pointerType: 'touch', pointerId: 2, isPrimary: true });
    fireEvent.pointerMove(box, { clientX: 140, clientY: 30, pointerId: 2 });
    act(() => void vi.advanceTimersByTime(PIN_HOLD_MS + 10));
    fireEvent.pointerDown(screen.getByTestId('balloon-hit'), { clientX: 10, clientY: 10, button: 0, pointerType: 'touch', pointerId: 3, isPrimary: true });
    act(() => void vi.advanceTimersByTime(PIN_HOLD_MS + 10));
    // A second finger turns the hold into a pinch, even when the first finger stays still.
    fireEvent.pointerDown(box, { clientX: 100, clientY: 30, button: 0, pointerType: 'touch', pointerId: 4, isPrimary: true });
    fireEvent.pointerDown(box, { clientX: 160, clientY: 90, button: 0, pointerType: 'touch', pointerId: 5, isPrimary: false });
    act(() => void vi.advanceTimersByTime(PIN_HOLD_MS + 10));
    expect(props.onDrop).not.toHaveBeenCalled();
  });

  it('right-click on the art offers "Pin a change here"', () => {
    const props = layerProps({ page: pinsDemoDoc('empty').pages[0] });
    renderLayer(props);
    fireEvent.contextMenu(screen.getByTestId('page-box'), { clientX: 20, clientY: 60 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin a change here' }));
    expect(props.onDrop).toHaveBeenCalledWith(0.1, 0.2);
  });

  it('keys: arrows move the pin, + and − resize it, Delete removes it, Enter opens its words', () => {
    const props = layerProps({ selectedId: 'pin_demo_1' });
    renderLayer(props);
    const pin = screen.getByTestId('pin');
    fireEvent.keyDown(pin, { key: 'ArrowLeft' });
    expect(props.onChange).toHaveBeenLastCalledWith('pin_demo_1', { x: 0.71, y: 0.72 });
    fireEvent.keyDown(pin, { key: 'ArrowDown', shiftKey: true });
    expect(props.onChange).toHaveBeenLastCalledWith('pin_demo_1', { x: 0.72, y: 0.77 });
    fireEvent.keyDown(pin, { key: '+' });
    expect(props.onChange).toHaveBeenLastCalledWith('pin_demo_1', { r: 0.09 });
    fireEvent.keyDown(pin, { key: 'Enter' });
    expect(props.onOpen).toHaveBeenCalledWith('pin_demo_1');
    fireEvent.keyDown(pin, { key: 'Delete' });
    expect(props.onRemove).toHaveBeenCalledWith('pin_demo_1');
  });

  it('three pins fill a page: a hold or a tap still reaches the editor, which says why no pin came; no draft is drawn', () => {
    vi.useFakeTimers();
    const doc = pinsDemoDoc('two');
    const page = { ...doc.pages[0], pins: [...doc.pages[0].pins!, { id: 'pin_3', x: 0.5, y: 0.5, text: 'x', at: 3 }] };
    const props = layerProps({ page });
    const { rerender } = renderLayer(props);
    fireEvent.pointerDown(screen.getByTestId('page-box'), { clientX: 100, clientY: 30, button: 0, pointerType: 'touch', pointerId: 1, isPrimary: true });
    act(() => void vi.advanceTimersByTime(PIN_HOLD_MS + 10));
    expect(props.onDrop).toHaveBeenCalledTimes(1);
    const active = { ...props, active: true };
    rerender(
      <div data-testid="page-box" style={{ position: 'relative' }}>
        <PinLayer {...active} />
      </div>
    );
    fireEvent.pointerDown(screen.getByTestId('pin-layer'), { clientX: 50, clientY: 150, button: 0, pointerType: 'mouse' });
    expect(props.onDrop).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('pin-draft')).toBeNull();
  });

  it('Point & say: a tap on a balloon is the balloon’s (the host opens it), never a pin', () => {
    const onBalloonAt = vi.fn(() => true);
    const props = layerProps({ active: true, page: pinsDemoDoc('empty').pages[0], onBalloonAt });
    renderLayer(props);
    fireEvent.pointerDown(screen.getByTestId('pin-layer'), { clientX: 50, clientY: 150, button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(window, { clientX: 50, clientY: 150 });
    expect(onBalloonAt).toHaveBeenCalledWith(0.25, 0.5);
    expect(props.onDrop).not.toHaveBeenCalled();
  });

  it('a pin on an earlier drawing reads so, and shows dashed', () => {
    const doc = pinsDemoDoc('one');
    const page = { ...doc.pages[0], pins: [{ ...doc.pages[0].pins![0], on: 'gallery/an-earlier-take.svg' }] };
    renderLayer(layerProps({ page }));
    const pin = screen.getByRole('button', { name: /^Pin 1, panel 3: give the lantern a red tassel \(placed on an earlier drawing of this page\)$/ });
    expect(pin.getAttribute('data-earlier')).toBe('true');
    expect(screen.getByTestId('pin-ring').className).toContain('border-dashed');
  });
});

const composer = (doc: ComicDoc, over: Partial<React.ComponentProps<typeof PinComposer>> = {}, studioOver = {}) => {
  const studio = makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true }, ...studioOver });
  const page = doc.pages[0];
  const onClose = vi.fn();
  render(<PinComposer studio={studio} doc={doc} page={page} pin={page.pins![0]} byok inline onClose={onClose} {...over} />);
  return { studio, onClose };
};

describe('PinComposer', () => {
  it('on a drawn panel: "Fix 1 spot" at the panel redraw’s price, which starts at once with the spot; Add to Redraw is free', async () => {
    const doc = pinsDemoDoc('one');
    const { studio, onClose } = composer(doc);
    const send = screen.getByTestId('pin-send');
    const usd = estimateDocJobs(doc, panelFixJobs(), { byok: true, directedCheck: true }).usd;
    expect(screen.getByTestId('pin-composer').getAttribute('data-route')).toBe('redraw');
    expect(within(send).getByTestId('pin-redraw').textContent).toMatch(/^Fix 1 spot · ≈ \$\d/);
    expect(within(send).getByTestId('pin-add').textContent).toBe('Add to Redraw · panel 3');
    fireEvent.click(within(send).getByTestId('pin-redraw'));
    await waitFor(() => expect(studio.act).toHaveBeenCalled());
    expect(studio.act).toHaveBeenCalledWith(expect.objectContaining({ type: 'fix_panel', panelId: 'pn_direct_3', mode: 'fix', pins: ['pin_demo_1'], quotedUsd: usd }));
    expect((studio.act as ReturnType<typeof vi.fn>).mock.calls[0][0].instruction).toContain('Spot 1 (panel 3): give the lantern a red tassel.');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('camera and light words: the panel’s own redraw of its plan (saved first, free, one Undo), never a fix of the spot', async () => {
    const doc = pinsDemoDoc('one', { words: 'make it night' });
    const { studio, onClose } = composer(doc);
    const usd = estimateDocJobs(doc, panelFixJobs(), { byok: true, directedCheck: true }).usd;
    expect(screen.getByTestId('pin-composer').getAttribute('data-route')).toBe('redraw');
    const redraw = screen.getByTestId('pin-redraw');
    expect(redraw.textContent).not.toMatch(/spot/);
    expect(screen.getByTestId('pin-add').textContent).toBe('Add to Redraw · panel 3');
    fireEvent.click(redraw);
    await waitFor(() => expect(studio.act).toHaveBeenCalled());
    const [ops, opts] = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0] as [{ op: string; patch?: { pins?: unknown } }[], { undo?: boolean }];
    expect(ops.map((o) => o.op)).toContain('panel');
    // The pin goes with its words: the plan carries them now.
    expect(ops.at(-1)).toEqual({ op: 'page', id: 'pg_direct_1', patch: { pins: null } });
    expect(opts.undo).toBe(true);
    const action = (studio.act as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(action).toMatchObject({ type: 'fix_panel', panelId: 'pn_direct_3', mode: 'redraw', quotedUsd: usd });
    expect(action.picks).toEqual(expect.arrayContaining([expect.stringMatching(/^mood:/)]));
    expect(action.pins).toBeUndefined();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    cleanup();
    // Add to Redraw saves the plan change only (free): nothing is spent.
    const later = composer(pinsDemoDoc('one', { words: 'close-up' }));
    fireEvent.click(screen.getByTestId('pin-add'));
    await waitFor(() => expect(later.onClose).toHaveBeenCalled());
    expect((later.studio.patch as ReturnType<typeof vi.fn>).mock.calls[0][0].map((o: { op: string }) => o.op)).toEqual(['panel', 'page']);
    expect(later.studio.act).not.toHaveBeenCalled();
  });

  it('a pin on an earlier drawing sends nothing until it is kept here (free) or moved', async () => {
    const doc = pinsDemoDoc('one');
    doc.pages[0].pins![0].on = 'gallery/an-earlier-take.svg';
    const { studio } = composer(doc);
    expect(screen.getByTestId('pin-earlier').textContent).toMatch(/^Placed on an earlier drawing of this page/);
    expect(screen.queryByTestId('pin-redraw')).toBeNull();
    expect(screen.queryByTestId('pin-add')).toBeNull();
    fireEvent.click(screen.getByTestId('pin-keep'));
    await waitFor(() => expect(studio.patch).toHaveBeenCalled());
    const ops = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0][0] as { patch: { pins: { on?: string }[] } }[];
    expect(ops[0].patch.pins[0].on).toBe(doc.pages[0].render.asset!.path);
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('words typed and not sent are kept when the card goes (another page, the editor closing), never for a pin that went', () => {
    const doc = pinsDemoDoc('one');
    const first = composer(doc, { liveDoc: () => doc });
    fireEvent.change(screen.getByTestId('pin-words'), { target: { value: 'make the tassel gold' } });
    cleanup();
    expect(first.studio.patch).toHaveBeenCalledTimes(1);
    const ops = (first.studio.patch as ReturnType<typeof vi.fn>).mock.calls[0][0] as { patch: { pins: { text: string }[] } }[];
    expect(ops[0].patch.pins[0].text).toBe('make the tassel gold');
    // The pin went meanwhile (its fix landed, an Undo took it): nothing brings it back.
    const gone = { ...doc, pages: [{ ...doc.pages[0], pins: undefined }] };
    const second = composer(doc, { liveDoc: () => gone });
    fireEvent.change(screen.getByTestId('pin-words'), { target: { value: 'make the tassel gold' } });
    cleanup();
    expect(second.studio.patch).not.toHaveBeenCalled();
  });

  it('a free change applies as one step (the pin goes with it); a story question asks the Director with the panel as focus', async () => {
    const doc = pinsDemoDoc('one', { words: 'add rain' });
    const { studio } = composer(doc);
    fireEvent.click(screen.getByTestId('pin-apply'));
    await waitFor(() => expect(studio.patch).toHaveBeenCalled());
    const ops = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0][0] as { op: string }[];
    expect(ops.map((o) => o.op)).toEqual(['layer', 'page']);
    expect(studio.act).not.toHaveBeenCalled();
    cleanup();
    const ask = composer(pinsDemoDoc('one', { words: 'should this happen at school instead?' }));
    fireEvent.click(screen.getByTestId('pin-ask'));
    await waitFor(() => expect(ask.studio.send).toHaveBeenCalled());
    expect(ask.studio.send).toHaveBeenCalledWith('should this happen at school instead?', expect.objectContaining({ focus: expect.objectContaining({ pageId: 'pg_direct_1', panelN: 3, surface: 'page_editor' }) }));
    expect(ask.studio.act).not.toHaveBeenCalled();
  });

  it('the route follows the words as they are typed', () => {
    composer(pinsDemoDoc('one'));
    const field = screen.getByTestId('pin-words');
    fireEvent.change(field, { target: { value: '' } });
    expect(screen.getByTestId('pin-composer').getAttribute('data-route')).toBe('empty');
    fireEvent.change(field, { target: { value: 'sparkles' } });
    expect(screen.getByTestId('pin-composer').getAttribute('data-route')).toBe('free');
    fireEvent.change(field, { target: { value: 'hmm not sure' } });
    expect(screen.getByTestId('pin-composer').getAttribute('data-route')).toBe('director');
  });

  it('a spoken pin reads back what it heard and never sends on its own', () => {
    const { studio } = composer(pinsDemoDoc('one', { words: '' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mic' }));
    expect(screen.getByTestId('pin-heard').textContent).toBe('Heard: “make the hat red”');
    expect((screen.getByTestId('pin-words') as HTMLInputElement).value).toBe('make the hat red');
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.send).not.toHaveBeenCalled();
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('on DreamStream’s allowance the price is a share of usage, never dollars', () => {
    showUsagePrices();
    composer(pinsDemoDoc('one'), { byok: false }, { caps: DEFAULT_CAPS });
    expect(screen.getByTestId('pin-composer').textContent).not.toContain('$');
  });

  it('kids: the mic first and four big chips; a chip fills the line', () => {
    composer(pinsDemoDoc('one', { words: '', kids: true }), { kid: true });
    const chips = screen.getAllByTestId('pin-chip');
    expect(chips.map((c) => c.textContent)).toEqual(['Bigger', 'New colour', 'Take away', 'Add a…']);
    const row = screen.getByTestId('pin-words').parentElement!;
    expect(row.firstElementChild?.textContent).toBe('Mic');
    fireEvent.click(chips[0]);
    expect((screen.getByTestId('pin-words') as HTMLInputElement).value).toBe('Make it bigger');
  });

  it('out of credit: only a young creator is told to ask a grown-up, never an adult on a kids book', async () => {
    const broke = async () => ({ ok: false, aborted: false, retryable: false, gated: false, code: 'BILLING_DENIED', error: 'Not enough credit.' });
    const adult = composer(pinsDemoDoc('one', { kids: true }), { kid: true }, { act: vi.fn(broke) });
    fireEvent.click(screen.getByTestId('pin-redraw'));
    expect(await screen.findByText('Not enough left for this redraw. The chat says how to go on.')).toBeTruthy();
    expect(screen.queryByText(/Ask a grown-up/)).toBeNull();
    expect(adult.onClose).not.toHaveBeenCalled();
    cleanup();
    composer(pinsDemoDoc('one', { kids: true }), { kid: true }, { caps: { ...DEFAULT_CAPS, byok: true, youngCreator: true }, act: vi.fn(broke) });
    fireEvent.click(screen.getByTestId('pin-redraw'));
    expect(await screen.findByText('Not enough drawing time left. Ask a grown-up for more.')).toBeTruthy();
  });

  it('Draw it shows only where guide pictures are on', () => {
    composer(pinsDemoDoc('one'));
    expect(screen.queryByTestId('pin-draw-it')).toBeNull();
    cleanup();
    const onDrawIt = vi.fn();
    composer(pinsDemoDoc('one'), { drawGuides: true, onDrawIt });
    fireEvent.click(screen.getByTestId('pin-draw-it'));
    expect(onDrawIt).toHaveBeenCalled();
  });

  it('a pin’s drawing says when it waits (drawings not on for the account) and when it goes with the pin', () => {
    composer(pinsDemoDoc('guide'));
    expect(screen.getByTestId('pin-drawing-line').textContent).toBe(`Your drawing waits: ${DRAWINGS_OFF}. Your words go with this pin.`);
    cleanup();
    composer(pinsDemoDoc('guide'), { drawGuides: true, onDrawIt: vi.fn() });
    expect(screen.getByTestId('pin-drawing-line').textContent).toBe('Your drawing goes with this pin.');
    cleanup();
    composer(pinsDemoDoc('one'));
    expect(screen.queryByTestId('pin-drawing-line')).toBeNull();
  });

  it('Esc saves the words and closes; remove takes the pin away (one Undo)', async () => {
    const doc = pinsDemoDoc('one');
    const { studio, onClose } = composer(doc);
    fireEvent.change(screen.getByTestId('pin-words'), { target: { value: 'make the tassel gold' } });
    fireEvent.keyDown(screen.getByTestId('pin-composer'), { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const ops = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0][0] as { op: string; patch: { pins: { text: string }[] } }[];
    expect(ops[0].patch.pins[0].text).toBe('make the tassel gold');
    cleanup();
    const gone = composer(pinsDemoDoc('one'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove this pin' }));
    await waitFor(() => expect(gone.onClose).toHaveBeenCalled());
    expect(gone.studio.patch).toHaveBeenCalledTimes(1);
    expect(gone.studio.patch).toHaveBeenCalledWith([expect.objectContaining({ op: 'page', patch: { pins: null } })], expect.objectContaining({ undo: true }));
  });

  it('cleared words stay cleared on close; Enter on a redraw saves the words for the tray and never spends', async () => {
    const cleared = composer(pinsDemoDoc('one'));
    fireEvent.change(screen.getByTestId('pin-words'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(cleared.onClose).toHaveBeenCalled());
    const ops = (cleared.studio.patch as ReturnType<typeof vi.fn>).mock.calls[0][0] as { patch: { pins: { text: string }[] } }[];
    expect(ops[0].patch.pins[0].text).toBe('');
    cleanup();
    const entered = composer(pinsDemoDoc('one'));
    fireEvent.change(screen.getByTestId('pin-words'), { target: { value: 'make the tassel gold' } });
    fireEvent.keyDown(screen.getByTestId('pin-words'), { key: 'Enter' });
    await waitFor(() => expect(entered.onClose).toHaveBeenCalled());
    expect(entered.studio.patch).toHaveBeenCalledTimes(1);
    expect(entered.studio.act).not.toHaveBeenCalled();
  });
});

describe('SketchPad', () => {
  const pad = (transport: UploadTransport, rasterize = vi.fn(async () => new Blob(['x'], { type: 'image/png' }))) => {
    const doc = pinsDemoDoc('one');
    const studio = makeStudio(doc);
    const onClose = vi.fn();
    render(<SketchPad studio={studio} page={doc.pages[0]} pin={doc.pages[0].pins![0]} onClose={onClose} transport={transport} rasterize={rasterize} />);
    return { onClose, rasterize };
  };
  const stroke = (canvas: HTMLElement, pointerType: string, pointerId: number, from: [number, number], to: [number, number]) => {
    fireEvent.pointerDown(canvas, { clientX: from[0], clientY: from[1], pointerType, pointerId, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: to[0], clientY: to[1], pointerType, pointerId });
    fireEvent.pointerUp(canvas, { clientX: to[0], clientY: to[1], pointerType, pointerId });
  };

  it('one finger draws; once a pen has drawn, fingers never do; Undo takes back a stroke', () => {
    pad(vi.fn());
    const canvas = screen.getByTestId('sketch-canvas');
    expect(screen.getByTestId('sketch-done')).toBeDisabled();
    stroke(canvas, 'touch', 1, [10, 10], [120, 150]);
    expect(canvas.getAttribute('aria-label')).toContain('1 stroke so far');
    stroke(canvas, 'pen', 2, [20, 20], [150, 30]);
    expect(canvas.getAttribute('aria-label')).toContain('2 strokes so far');
    stroke(canvas, 'touch', 3, [30, 30], [160, 90]);
    expect(canvas.getAttribute('aria-label')).toContain('2 strokes so far');
    fireEvent.click(screen.getByTestId('sketch-undo'));
    expect(canvas.getAttribute('aria-label')).toContain('1 stroke so far');
  });

  it('Done sends one picture for this pin (never the strokes) and closes', async () => {
    const transport = vi.fn<UploadTransport>(async () => ({ ops: [{ op: 'page', id: 'pg_direct_1', patch: {} }], urls: {} }));
    const { onClose, rasterize } = pad(transport);
    stroke(screen.getByTestId('sketch-canvas'), 'mouse', 1, [10, 10], [150, 150]);
    fireEvent.click(screen.getByTestId('sketch-done'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(rasterize).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ to: { kind: 'page', id: 'pg_direct_1' }, pin: 'pin_demo_1' }) }));
    const blob = transport.mock.calls[0][0].blob;
    expect(blob.type).toBe('image/png');
  });

  it('the pad takes the focus and keeps Tab inside it; closing gives the focus back', async () => {
    const opener = document.createElement('button');
    opener.textContent = 'Draw it';
    document.body.appendChild(opener);
    opener.focus();
    const { onClose } = pad(vi.fn());
    const dialog = screen.getByTestId('sketch-dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    cleanup();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('a refused doodle shows the content screen’s words and stays open', async () => {
    const transport = vi.fn<UploadTransport>(async () => {
      throw new RefUploadError(422, "Not added — this image doesn't fit DreamStream's content rules.", 'CONTENT_POLICY');
    });
    const { onClose } = pad(transport);
    stroke(screen.getByTestId('sketch-canvas'), 'mouse', 1, [10, 10], [150, 150]);
    fireEvent.click(screen.getByTestId('sketch-done'));
    expect(await screen.findByTestId('sketch-error')).toHaveTextContent("doesn't fit DreamStream's content rules");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('pins in the Redraw tray', () => {
  it('pins in two panels are one page edit, with a free Remove the pins', async () => {
    const doc = pinsDemoDoc('two');
    const studio = makeStudio(doc);
    render(<RedrawTray studio={studio} doc={doc} byok defaultOpen />);
    expect(screen.getByTestId('tray-redraw').textContent).toMatch(/^Fix 2 spots on page 1/);
    fireEvent.click(screen.getByTestId('tray-unpin'));
    const ops = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0][0] as { op: string; patch: { pins?: unknown } }[];
    expect(ops).toEqual([{ op: 'page', id: 'pg_direct_1', patch: { pins: null } }]);
  });
});

describe('the gallery demo and the QA scene', () => {
  it('the gallery shows pins, every route, kids, the tray and the sketch pad', () => {
    render(<PinGallery />);
    for (const id of ['page', 'redraw', 'staged', 'free', 'director', 'kids', 'tray', 'sketch']) expect(screen.getByTestId(`pin-gallery-${id}`)).toBeTruthy();
    expect(within(screen.getByTestId('pin-gallery-staged')).getByTestId('pin-composer').getAttribute('data-route')).toBe('redraw');
    expect(within(screen.getByTestId('pin-gallery-free')).getByTestId('pin-composer').getAttribute('data-route')).toBe('free');
    expect(within(screen.getByTestId('pin-gallery-director')).getByTestId('pin-composer').getAttribute('data-route')).toBe('director');
  });

  it('the QA scene `pins` shows a pin, its words and the tray; on the allowance no dollars', () => {
    expect(scene.id).toBe('pins');
    window.history.replaceState(null, '', '/?surface=app&scene=pins&who=allowance');
    render(<scene.Scene />);
    expect(screen.getByTestId('pin-composer').getAttribute('data-route')).toBe('redraw');
    expect(screen.getByTestId('pin-layer').getAttribute('data-active')).toBe('true');
    expect(document.body.textContent).not.toContain('$');
    window.history.replaceState(null, '', '/');
  });
});

describe('the Change card after a pinned fix', () => {
  it('says how many spots were fixed, that a doodle was left out, and offers no Try another', () => {
    const doc = pinsDemoDoc('empty');
    const page = doc.pages[0];
    const pinned: ComicDoc = {
      ...doc,
      pages: [
        {
          ...page,
          render: {
            ...page.render,
            asset: { path: 'gallery/direct-page-after.svg', source: 'generated', at: 2, w: 600, h: 900 },
            parentPath: 'gallery/direct-page.svg',
            origin: 'edit',
            change: { kind: 'pins', panelIds: ['pn_direct_1', 'pn_direct_3'], spots: 2, guidesSent: 1, guidesDropped: 1 },
            history: [page.render.asset!]
          }
        }
      ]
    };
    render(<ChangeCard studio={makeStudio(pinned)} doc={pinned} page={pinned.pages[0]} byok phone={false} rating="PG-13" />);
    expect(screen.getByTestId('change-card').textContent).toContain('2 spots fixed on page 1');
    expect(screen.getByTestId('change-guides-dropped').textContent).toMatch(/^Your drawing for a spot couldn’t go with it/);
    expect(screen.queryByTestId('change-again')).toBeNull();
    expect(screen.getByTestId('change-back')).toBeTruthy();
  });

  it('a doodle that waited (drawings not on) says so; Back to the earlier take is the fix’s own Undo, which brings the pin back', async () => {
    const doc = pinsDemoDoc('empty');
    const page = doc.pages[0];
    const pinned: ComicDoc = {
      ...doc,
      pages: [
        {
          ...page,
          render: {
            ...page.render,
            asset: { path: 'gallery/direct-page-after.svg', source: 'generated', at: 2, w: 600, h: 900 },
            parentPath: 'gallery/direct-page.svg',
            origin: 'edit',
            change: { kind: 'pins', panelIds: ['pn_direct_3'], spots: 1, guidesHeld: 1 },
            history: [page.render.asset!]
          }
        }
      ]
    };
    const studio = makeStudio(pinned, { canUndo: true, undoLabel: 'spot fix in panel 3 on page 1', undo: vi.fn() });
    render(<ChangeCard studio={studio} doc={pinned} page={pinned.pages[0]} byok phone={false} rating="PG-13" />);
    expect(screen.getByTestId('change-guides-held').textContent).toBe(`Your drawing for a spot waited (${DRAWINGS_OFF}), so that spot was drawn from your words.`);
    expect(screen.queryByTestId('change-guides-dropped')).toBeNull();
    fireEvent.click(screen.getByTestId('change-back'));
    await waitFor(() => expect(studio.undo).toHaveBeenCalledTimes(1));
    expect(studio.act).not.toHaveBeenCalled();
    cleanup();
    // A fix of spots across the page lands under its page label: the same Undo.
    const across = makeStudio(pinned, { canUndo: true, undoLabel: 'spot fix on page 1', undo: vi.fn() });
    render(<ChangeCard studio={across} doc={pinned} page={pinned.pages[0]} byok phone={false} rating="PG-13" />);
    fireEvent.click(screen.getByTestId('change-back'));
    await waitFor(() => expect(across.undo).toHaveBeenCalledTimes(1));
    expect(takeUndoLabels(3, 1)).toEqual(['redraw of panel 3 on page 1', 'spot fix in panel 3 on page 1', 'spot fix on page 1']);
  });
});
