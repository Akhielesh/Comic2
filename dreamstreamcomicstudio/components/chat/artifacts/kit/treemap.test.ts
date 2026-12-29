import { describe, expect, it } from 'vitest';
import { squarify } from './treemap';

const area = (r: { w: number; h: number }) => r.w * r.h;

describe('squarify', () => {
  it('gives every item an area that is its share, whatever order they come in', () => {
    const weights = [1.1, 3.2, 2.9, 0.4, 3.0, 0.2, 1.6];
    const rects = squarify(weights, 600, 320);
    const total = weights.reduce((a, b) => a + b, 0);
    weights.forEach((w, i) => expect(area(rects[i]) / (600 * 320)).toBeCloseTo(w / total, 6));
  });

  it('fills the box without leaving it or overlapping', () => {
    const rects = squarify([5, 4, 3, 3, 2, 1, 1, 1], 390, 420);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(-1e-6);
      expect(r.y).toBeGreaterThanOrEqual(-1e-6);
      expect(r.x + r.w).toBeLessThanOrEqual(390 + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(420 + 1e-6);
    }
    rects.forEach((a, i) =>
      rects.slice(i + 1).forEach((b) => {
        const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const down = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(Math.min(across, down)).toBeLessThanOrEqual(1e-6);
      })
    );
  });

  it('keeps rects close to square and leaves out items with no weight', () => {
    const rects = squarify([6, 6, 4, 3, 2, 2, 1, 0, NaN], 600, 400);
    for (const r of rects.slice(0, 7)) expect(Math.max(r.w / r.h, r.h / r.w)).toBeLessThan(3);
    expect(area(rects[7])).toBe(0);
    expect(area(rects[8])).toBe(0);
  });
});
