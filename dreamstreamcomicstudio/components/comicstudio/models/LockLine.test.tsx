// The lock line's quiet offer: a comic on the everyday model before the newest hears about it once, in one sentence,
// while it is new, and a comic on a retiring model sees the day. Nothing is switched: the line only opens the picker.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LockLine } from './LockLine';
import { OPEN_MODEL_PICKER_EVENT } from './openPicker';
import { freshDoc, lakeDoc } from './testing/fixtures';

const at = (iso: string) => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(`${iso}T12:00:00Z`) });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('LockLine', () => {
  it('a Nano Banana 2.1 comic is told once that 3 is out, stays on its model, and "Change" points at the newer one', () => {
    at('2026-12-28');
    const doc = lakeDoc();
    const before = JSON.stringify(doc);
    const asked: unknown[] = [];
    const listen = (e: Event) => asked.push((e as CustomEvent).detail);
    window.addEventListener(OPEN_MODEL_PICKER_EVENT, listen);
    render(<LockLine doc={doc} />);
    expect(screen.getByText('Drawn with Nano Banana 2.1 · used for every picture in this comic')).toBeInTheDocument();
    expect(screen.getByText('Nano Banana 3 is out, at the same price. This comic stays on Nano Banana 2.1 unless you change it.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button'));
    window.removeEventListener(OPEN_MODEL_PICKER_EVENT, listen);
    expect(asked).toEqual([{ suggest: 'nano-banana-3' }]);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it('says nothing once the newer model is no longer new, before a comic is drawn, or on a model with no successor', () => {
    at('2027-06-01');
    const { container, rerender } = render(<LockLine doc={lakeDoc()} />);
    expect(container.querySelector('p')).toBeNull();
    at('2026-12-28');
    rerender(<LockLine doc={freshDoc()} />);
    expect(container.querySelector('p')).toBeNull();
    rerender(<LockLine doc={lakeDoc({ model: 'nano-banana-pro' })} />);
    expect(container.querySelector('p')).toBeNull();
  });

  it('a comic on a retiring model sees the day it stops, at any time', () => {
    at('2027-03-01');
    render(<LockLine doc={lakeDoc({ model: 'nano-banana-legacy' })} />);
    expect(screen.getByText(/^Google shuts it down on March 15, 2027\. Nano Banana 3 is out/)).toBeInTheDocument();
  });
});
