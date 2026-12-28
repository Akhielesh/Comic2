// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCRUB_HOLD_MS, useScrub, type ScrubState } from './useScrub';

// A chart 100 px wide with 11 points: every 10 px is one of them.
const seen: ScrubState[] = [];
const capture = vi.fn();
const Plot: React.FC = () => {
  const scrub = useScrub({ count: 11, width: 100, padL: 0, padR: 0, label: 'Price', valueText: (i) => `Point ${i}`, onChange: (s) => seen.push(s) });
  return (
    <div {...scrub.bind}>
      {scrub.range ? `${scrub.range[0]} to ${scrub.range[1]}` : scrub.index ?? 'nothing'}
    </div>
  );
};
const plot = () => screen.getByRole('slider');
const touch = (type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number, y = 0, pointerId = 1) => fireEvent[type](plot(), { pointerType: 'touch', pointerId, clientX: x, clientY: y, button: 0 });
const mouse = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, buttons = 0) => fireEvent[type](plot(), { pointerType: 'mouse', pointerId: 9, clientX: x, clientY: 0, button: 0, buttons });

beforeEach(() => {
  vi.useFakeTimers();
  seen.length = 0;
  capture.mockReset();
  // jsdom has no layout and no PointerEvent fields of its own.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 50, right: 100, bottom: 50, x: 0, y: 0, toJSON: () => '' } as DOMRect);
  (HTMLElement.prototype as unknown as { setPointerCapture: unknown }).setPointerCapture = capture;
  if (typeof window.PointerEvent === 'undefined') {
    class PE extends MouseEvent {
      pointerType: string;
      pointerId: number;
      constructor(type: string, init: PointerEventInit) {
        super(type, init);
        this.pointerType = init.pointerType ?? '';
        this.pointerId = init.pointerId ?? 0;
      }
    }
    vi.stubGlobal('PointerEvent', PE);
  }
  render(<Plot />);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('reading a chart with a finger', () => {
  it('leaves up and down to the page and takes sideways', () => {
    expect(plot().style.touchAction).toBe('pan-y');
    touch('pointerDown', 20);
    touch('pointerMove', 22, 30);
    expect(plot().textContent).toBe('nothing');
    expect(capture).not.toHaveBeenCalled();
    touch('pointerMove', 60, 34);
    expect(capture).toHaveBeenCalledWith(1);
    expect(plot().textContent).toBe('6');
    touch('pointerMove', 300, 34);
    expect(plot().textContent).toBe('10');
  });

  it('keeps the reading a moment after the finger lifts, then lets go', () => {
    touch('pointerDown', 20);
    touch('pointerMove', 50);
    touch('pointerUp', 50);
    act(() => void vi.advanceTimersByTime(SCRUB_HOLD_MS - 50));
    expect(plot().textContent).toBe('5');
    act(() => void vi.advanceTimersByTime(100));
    expect(plot().textContent).toBe('nothing');
  });

  it('reads a tap', () => {
    touch('pointerDown', 70);
    touch('pointerUp', 70);
    expect(plot().textContent).toBe('7');
  });

  it('measures between two fingers', () => {
    touch('pointerDown', 80, 0, 1);
    touch('pointerDown', 20, 0, 2);
    expect(plot().textContent).toBe('2 to 8');
    touch('pointerMove', 40, 0, 2);
    expect(plot().textContent).toBe('4 to 8');
  });

  it('gives up when the browser takes the gesture for scrolling', () => {
    touch('pointerDown', 20);
    touch('pointerMove', 50);
    touch('pointerCancel', 50);
    expect(plot().textContent).toBe('nothing');
  });
});

describe('reading a chart with a mouse or the keyboard', () => {
  it('follows the mouse and measures while it is pressed', () => {
    mouse('pointerMove', 30);
    expect(plot().textContent).toBe('3');
    mouse('pointerDown', 30, 1);
    mouse('pointerMove', 90, 1);
    expect(plot().textContent).toBe('3 to 9');
  });

  it('moves with the arrow keys, says each value, and lets go on Escape', () => {
    fireEvent.keyDown(plot(), { key: 'ArrowLeft' });
    fireEvent.keyDown(plot(), { key: 'ArrowLeft' });
    expect(plot().getAttribute('aria-valuetext')).toBe('Point 9');
    fireEvent.keyDown(plot(), { key: 'Home' });
    expect(plot().textContent).toBe('0');
    fireEvent.keyDown(plot(), { key: 'Escape' });
    expect(plot().textContent).toBe('nothing');
  });

  it('reports each point once, however many times the pointer moves on it', () => {
    mouse('pointerMove', 30);
    mouse('pointerMove', 31);
    mouse('pointerMove', 32);
    expect(seen).toHaveLength(1);
  });
});
