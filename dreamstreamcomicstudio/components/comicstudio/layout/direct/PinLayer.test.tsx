// VIS-3 (Point and say) PinLayer's hold on the art (docs/features/direct.md § Point and say): a still 500 ms press drops a
// pin, but never one the page never saw the end of (the page hidden or the window left mid-press), and never a press
// that belongs to another layer of the editor on the page (the Pro Shapes tool's placing layer, an effect's handles).
// Synthetic page; no requests.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Page } from '../../../../shared/comic/doc';
import { PIN_HOLD_MS, PinLayer } from './PinLayer';

const page = {
  id: 'pg_1',
  n: 1,
  panels: [],
  render: { status: 'ready', asset: { path: 'u/user-1/p/proj-1/img/p1.webp', source: 'generated', at: 1, w: 400, h: 600 }, history: [] }
} as unknown as Page;

const mount = (extra?: React.ReactNode) => {
  const onDrop = vi.fn();
  render(
    <div data-testid="host">
      {extra}
      <PinLayer page={page} active={false} enabled selectedId={null} onSelect={() => undefined} onDrop={onDrop} onChange={() => undefined} onRemove={() => undefined} onOpen={() => undefined} />
    </div>
  );
  screen.getByTestId('pin-layer').getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
  return { onDrop, host: screen.getByTestId('host') };
};
const press = (el: Element, id = 1) => fireEvent.pointerDown(el, { clientX: 100, clientY: 300, button: 0, pointerType: 'touch', pointerId: id, isPrimary: true });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a hold on the art', () => {
  it('drops a pin where it was held, after half a second', () => {
    const { onDrop, host } = mount();
    press(host);
    vi.advanceTimersByTime(PIN_HOLD_MS + 10);
    expect(onDrop).toHaveBeenCalledWith(0.25, 0.5);
  });

  it('stops when the page hides or the window loses focus: no pin waits in the background', () => {
    const { onDrop, host } = mount();
    press(host, 1);
    window.dispatchEvent(new Event('pagehide'));
    vi.advanceTimersByTime(PIN_HOLD_MS + 10);
    press(host, 2);
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(PIN_HOLD_MS + 10);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('leaves a press on another layer of the editor to that layer (the Shapes tool, an effect’s handles)', () => {
    const { onDrop } = mount(
      <>
        <div data-testid="shape-place-layer" />
        <div data-no-canvas-gesture="">
          <div data-testid="overlay-bar">
            <span data-testid="overlay-name">Rain</span>
          </div>
        </div>
      </>
    );
    press(screen.getByTestId('shape-place-layer'), 1);
    vi.advanceTimersByTime(PIN_HOLD_MS + 10);
    press(screen.getByTestId('overlay-name'), 2);
    vi.advanceTimersByTime(PIN_HOLD_MS + 10);
    expect(onDrop).not.toHaveBeenCalled();
  });
});
