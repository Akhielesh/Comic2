import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { NO_EDITS } from './contract';
import { TripBoardView } from './TripBoardView';

vi.setConfig({ testTimeout: 60_000 });

const HERE = __dirname;
const css = fs.readFileSync(path.join(HERE, 'print.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const fire = (name: string) => act(() => { window.dispatchEvent(new Event(name)); });

describe('a trip on paper', () => {
  afterEach(() => document.documentElement.classList.remove('dark'));

  it('is printed light and with its drawings inside the paper, and the page is as it was afterwards', () => {
    document.documentElement.classList.add('dark');
    const { container } = render(<TripBoardView board={sampleTripBoard()} when={{ start: '2027-05-10', nights: 6 }} onWhen={() => {}} edits={NO_EDITS} mode="page" />);
    const map = container.querySelector<HTMLElement>('[data-drawn]')!;
    Object.defineProperty(map, 'offsetWidth', { value: 1120 });
    const styles = () => [...container.querySelectorAll('[style]')].map((el) => el.getAttribute('style'));
    const before = styles();
    fire('beforeprint');
    expect(document.documentElement).not.toHaveClass('dark');
    expect(map.style.width).toBe('1120px');
    expect(Number(map.style.zoom)).toBeCloseTo(0.5);
    // Some browsers say it twice: for the preview and for the print.
    fire('beforeprint');
    fire('afterprint');
    expect(document.documentElement).toHaveClass('dark');
    expect(styles()).toEqual(before);
  });

  it('draws the bars full that nobody has scrolled to, and leaves a mark that never rests', () => {
    render(<TripBoardView board={sampleTripBoard()} when={{ start: '2027-05-10', nights: 6 }} onWhen={() => {}} edits={NO_EDITS} mode="page" />);
    const motion = (endTime: number) => ({ effect: { getComputedTiming: () => ({ endTime }) }, finish: vi.fn() });
    const [grows, breathes] = [motion(280), motion(Infinity)];
    const own = Object.getOwnPropertyDescriptor(Element.prototype, 'getAnimations');
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [grows, breathes] });
    try {
      fire('beforeprint');
      expect(grows.finish).toHaveBeenCalled();
      expect(breathes.finish).not.toHaveBeenCalled();
      fire('afterprint');
    } finally {
      if (own) Object.defineProperty(Element.prototype, 'getAnimations', own);
      else delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
    }
  });

  it('gives every chart of a pair the whole width of the paper', () => {
    const { container } = render(<TripBoardView board={sampleTripBoard()} when={{ start: '2027-05-10', nights: 6 }} onWhen={() => {}} edits={NO_EDITS} mode="page" />);
    expect(css).toMatch(/\[data-beside\] \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    expect(container.querySelector('[data-trip-section="prices"] [data-beside] > figure')).not.toBeNull();
  });

  it('puts everything back when the board is closed while the print window is open', () => {
    document.documentElement.classList.add('dark');
    const { unmount } = render(<TripBoardView board={sampleTripBoard()} when={{ start: '2027-05-10', nights: 6 }} onWhen={() => {}} edits={NO_EDITS} mode="page" />);
    fire('beforeprint');
    unmount();
    expect(document.documentElement).toHaveClass('dark');
  });

  it('lets the page be as long as it is, alone on the paper, and changes nothing on a screen', () => {
    expect(css.replace(/\s+/g, ' ').trim()).toMatch(/^@media print \{.*\}$/);
    for (const rule of ['overflow: visible !important', 'height: auto !important', 'position: static !important']) expect(css).toContain(rule);
    // Every mark the rules look for is really on the board. A selector inside its own kind is dropped with its whole rule.
    expect(css).not.toMatch(/:has\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*:has\(/);
    const board = sampleTripBoard();
    board.stays[0].image = { url: 'https://upload.wikimedia.org/a.jpg', alt: 'A room', credit: 'Photo: Sample, CC BY 4.0', pageUrl: 'https://commons.wikimedia.org/a' };
    const { container } = render(<TripBoardView board={board} when={{ start: '2027-05-10', nights: 6 }} onWhen={() => {}} edits={NO_EDITS} mode="page" />);
    const marks = [...new Set([...css.matchAll(/\[(data-(?!slot|whole)[a-z-]+)(?:="([a-z]+)")?\]/g)].map((m) => `[${m[1]}${m[2] ? `="${m[2]}"` : ''}]`))];
    expect(marks.length).toBeGreaterThan(5);
    expect(marks.filter((m) => !container.querySelector(m))).toEqual([]);
  });
});
