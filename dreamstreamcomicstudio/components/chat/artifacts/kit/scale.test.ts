import { describe, expect, it } from 'vitest';
import { domainOf, lttb, niceTicks } from './scale';
import { spreadMarks } from './plot';

describe('the scale of a chart', () => {
  it('fits a line to its own range, so a weight going from 82.4 to 80.6 is a slope and not a flat line over zero', () => {
    const [min, max] = domainOf([82.4, 81.9, 81.2, 80.6]);
    expect(min).toBeGreaterThan(80);
    expect(max).toBeLessThan(83);
    expect((82.4 - 80.6) / (max - min)).toBeGreaterThan(0.8);
  });

  it('stands bars on zero, with no air under them unless something is below it', () => {
    expect(domainOf([1200, 900], { includeZero: true })[0]).toBe(0);
    const [min] = domainOf([1200, -300], { includeZero: true });
    expect(min).toBeLessThan(-300);
  });

  it('puts a series that never moves in the middle, and a missing value nowhere', () => {
    const [min, max] = domainOf([5, 5, NaN, 5]);
    expect((5 - min) / (max - min)).toBeCloseTo(0.5, 5);
    expect(domainOf([NaN])).toEqual([0, 1]);
  });

  it('keeps ticks round and inside', () => {
    expect(niceTicks(80.45, 82.55, 4)).toEqual([80.5, 81, 81.5, 82, 82.5]);
    expect(niceTicks(3, 3)).toEqual([]);
  });

  it('thins a long line to its ends and its extremes', () => {
    const values = Array.from({ length: 5000 }, (_, i) => Math.sin(i / 90) + (i === 1234 ? 9 : 0) + (i === 4000 ? -9 : 0));
    const kept = lttb(values, 200);
    expect(kept.length).toBeLessThanOrEqual(200);
    expect(kept[0]).toBe(0);
    expect(kept[kept.length - 1]).toBe(4999);
    expect(kept).toContain(1234);
    expect(kept).toContain(4000);
  });
});

describe('the names along the bottom', () => {
  it('spaces them evenly and never lets two touch', () => {
    const labels = Array.from({ length: 30 }, (_, i) => `Day ${i + 1}`);
    const marks = spreadMarks(labels, 300);
    const gaps = marks.slice(1).map((m, i) => (m.at - marks[i].at) * 300);
    expect(marks.length).toBeGreaterThan(3);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.01);
    expect(Math.min(...gaps)).toBeGreaterThan(30);
  });
});
