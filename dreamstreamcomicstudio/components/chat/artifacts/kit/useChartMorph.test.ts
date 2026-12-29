import { describe, expect, it } from 'vitest';
import { shapeBetween, type ChartShape } from './useChartMorph';

// A day (many points, falling) and five years (few points, rising), each filling its own unit box. This is the switch
// that used to squash the line flat half way.
const line = (n: number, f: (x: number) => number): ChartShape => {
  const xs = Array.from({ length: n }, (_, i) => i / (n - 1));
  return { lines: [{ xs, ys: xs.map(f) }], marks: [0.5] };
};
const day = line(195, (x) => 0.95 - 0.9 * x + 0.04 * Math.sin(x * 40));
const years = line(80, (x) => 0.05 + 0.9 * x + 0.04 * Math.cos(x * 31));
const height = (s: ChartShape) => Math.max(...s.lines[0].ys) - Math.min(...s.lines[0].ys);

describe('moving a line to new data', () => {
  it('starts as the old line, ends as the new one', () => {
    const at = shapeBetween(day, years);
    const first = at(0).lines[0];
    const last = at(1).lines[0];
    day.lines[0].xs.forEach((x, i) => expect(first.ys[first.xs.findIndex((v) => Math.abs(v - x) < 1e-6)]).toBeCloseTo(day.lines[0].ys[i], 6));
    years.lines[0].xs.forEach((x, i) => expect(last.ys[last.xs.findIndex((v) => Math.abs(v - x) < 1e-6)]).toBeCloseTo(years.lines[0].ys[i], 6));
  });

  it('never collapses on the way, even from a falling line to a rising one', () => {
    const at = shapeBetween(day, years);
    const least = Math.min(height(day), height(years));
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const h = height(at(Math.min(1, t)));
      expect(h, `at ${t.toFixed(2)}`).toBeGreaterThan(least * 0.6);
      expect(h).toBeLessThan(1.1);
    }
  });

  it('keeps most of the height between two lines that rise', () => {
    const month = line(22, (x) => 0.05 + 0.85 * x * x);
    const at = shapeBetween(month, years);
    const least = Math.min(height(month), height(years));
    for (let t = 0; t <= 1; t += 0.05) expect(height(at(t))).toBeGreaterThan(least * 0.9);
  });

  it('moves the baseline with the line', () => {
    const at = shapeBetween({ ...day, marks: [0.2] }, { ...years, marks: [0.8] });
    expect(at(0.5).marks?.[0]).toBeCloseTo(0.5, 6);
  });

  it('can turn round half way, from what is on screen', () => {
    const half = shapeBetween(day, years)(0.4);
    const back = shapeBetween(half, day);
    expect(height(back(0))).toBeCloseTo(height(half), 6);
    expect(height(back(1))).toBeCloseTo(height(day), 6);
  });
});
