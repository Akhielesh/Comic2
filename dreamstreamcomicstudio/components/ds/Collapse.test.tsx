import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Collapse, COLLAPSE_SETTLE_MS } from './Collapse';

afterEach(() => vi.useRealTimers());

describe('Collapse', () => {
  it('stays as wide as what holds it once it is open, so a wide table inside scrolls in its own box', () => {
    vi.useFakeTimers();
    const { container } = render(<Collapse open><table /></Collapse>);
    act(() => void vi.advanceTimersByTime(COLLAPSE_SETTLE_MS + 400));
    const body = container.querySelector('[data-slot="collapse"] > div')!;
    // Settled: it no longer clips, so nothing but this keeps the grid from growing with its content.
    expect(body).toHaveClass('overflow-visible', 'min-w-0');
  });
});
