// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RangeBand, ribbon } from './RangeBand';
import { RangeBars, standing } from './RangeBars';
import { RangeTrack } from './RangeTrack';

vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => {
  // jsdom has no layout: every chart is 400 by 200.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 400, height: 200, right: 400, bottom: 200, x: 0, y: 0, toJSON: () => '' } as DOMRect);
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly tell: (e: unknown[]) => void) {}
    observe(el: Element) { this.tell([{ target: el, contentRect: { width: 400, height: 200 } }]); }
    unobserve() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('RangeBand', () => {
  it('outlines the range and runs the middle through it', () => {
    expect(ribbon([0, 10], [8, 9], [5, 6], [2, 3])).toEqual({ band: 'M0,2L10,3L10,9L0,8Z', line: 'M0,5L10,6' });
    expect(ribbon([], [], [], [])).toEqual({ band: '', line: '' });
  });

  it('draws a ribbon for each series, marks the span, and reads a point out by key', () => {
    const points = [1, 2, 3, 4].map((v) => ({ low: v, mid: v + 1, high: v + 3 }));
    render(
      <RangeBand
        series={[{ name: 'Day', points, fill: 'fill-a', stroke: 'stroke-a' }, { name: 'Empty', points: [], fill: 'fill-b', stroke: 'stroke-b' }]}
        label="Usual temperatures"
        span={{ from: 0.25, to: 0.5 }}
        bottom={[{ at: 0.1, label: 'Jan' }]}
        formatTick={(n) => `${n}°`}
        heading={(i) => `Week ${i + 1}`}
        rows={(i) => [{ label: 'High', value: `${points[i].high}°` }]}
      />
    );
    expect(document.querySelectorAll('[data-ribbon]')).toHaveLength(1);
    expect((document.querySelector('[data-ribbon-span]') as HTMLElement).style.left).toBe('25%');
    const chart = screen.getByRole('slider', { name: 'Usual temperatures' });
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(chart).toHaveAttribute('aria-valuetext', 'Week 1. High 4°');
  });
});

describe('RangeBars', () => {
  const items = [
    { key: 'a', label: 'Mar', low: 100, high: 150 }, { key: 'b', label: 'Apr' }, { key: 'c', label: 'May' }, { key: 'd', label: 'Jun', title: 'June 2027', low: 200, note: 'reported' }
  ];
  const show = () => render(<RangeBars items={items} current="d" label="Prices" gap="no fare found" formatValue={(n) => `$${n}`} formatSpan={(a, b) => (b ? `$${a} to $${b}` : `$${a}`)} />);

  it('leaves a gap where nothing is known and says so, once for months in a row', () => {
    show();
    expect(document.querySelectorAll('[data-range-bar]')).toHaveLength(2);
    expect(document.querySelectorAll('[data-range-gap]')).toHaveLength(1);
    expect(document.querySelector('[data-range-gap]')!.textContent).toBe('no fare found');
  });

  it('writes the figure on the chosen bar and reads each slot out', () => {
    show();
    expect(document.querySelector('[data-current]')).toHaveAttribute('data-range-bar', 'd');
    expect(screen.getAllByText('$200').length).toBeGreaterThan(0);
    const chart = screen.getByRole('slider', { name: 'Prices' });
    fireEvent.keyDown(chart, { key: 'Home' });
    expect(chart).toHaveAttribute('aria-valuetext', 'Mar. $100 to $150');
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    expect(chart).toHaveAttribute('aria-valuetext', 'Apr. no fare found');
    fireEvent.keyDown(chart, { key: 'End' });
    expect(chart).toHaveAttribute('aria-valuetext', 'June 2027. $200, reported');
  });

  it('stands square on the axis, round only at the top', () => {
    expect(standing(0, 10, 8, 20, 0)).toBe('M0,30V10H8V30Z');
    expect(standing(0, 10, 8, 20, 3)).toContain('Q0,10 3,10');
  });
});

it('lays low to high on a shared scale and never leaves the track', () => {
  render(<RangeTrack min={0} max={200} limit={150} bands={[{ low: 50, high: 100, className: 'one' }, { low: 100, high: 400, className: 'two' }]} />);
  const [a, b] = ['.one', '.two'].map((c) => (document.querySelector(c) as HTMLElement).style);
  expect([a.left, a.width, b.left, b.width]).toEqual(['25%', '25%', '50%', '50%']);
  expect((document.querySelector('[data-range-limit]') as HTMLElement).style.left).toBe('75%');
});
