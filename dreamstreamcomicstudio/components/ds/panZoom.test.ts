import { describe, expect, it } from 'vitest';
import { clampView, FIT_VIEW, fitInside, HARD_MAX_SCALE, maxScaleFor, MIN_MAX_SCALE, wheelFactor, zoomAbout, zoomAt, type ZoomView } from './panZoom';

const STAGE = { width: 1000, height: 600 };
const WIDE = { width: 2000, height: 1200 };
/** The picture's own point (at zoom 1) that shows at `p`. */
const under = (v: ZoomView, p: { x: number; y: number }) => ({ x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale });

describe('panZoom', () => {
  it('fits a picture inside the stage and never blows a small one up past twice its size', () => {
    expect(fitInside(STAGE, WIDE)).toEqual({ width: 1000, height: 600 });
    expect(fitInside(STAGE, { width: 600, height: 1200 })).toEqual({ width: 300, height: 600 });
    expect(fitInside(STAGE, { width: 96, height: 96 })).toEqual({ width: 192, height: 192 });
    expect(fitInside(STAGE, null)).toEqual(STAGE);
  });

  it('keeps the detail under the cursor where it is, step after step', () => {
    let view: ZoomView = { ...FIT_VIEW };
    const cursor = { x: 180, y: -90 };
    const detail = under(view, cursor);
    for (const scale of [1.3, 1.9, 2.8, 4, 2.2]) {
      view = zoomAt(view, scale, cursor, STAGE, WIDE);
      const now = under(view, cursor);
      expect(now.x).toBeCloseTo(detail.x, 6);
      expect(now.y).toBeCloseTo(detail.y, 6);
    }
  });

  it('keeps it there for a picture narrower than the stage, too', () => {
    const tall = { width: 600, height: 1200 };
    const cursor = { x: 120, y: 200 };
    let view: ZoomView = { ...FIT_VIEW };
    for (const scale of [1.2, 1.7, 2.6, 3.8, 1.4]) {
      view = zoomAt(view, scale, cursor, STAGE, tall);
      expect(under(view, cursor).x).toBeCloseTo(120, 6);
      expect(under(view, cursor).y).toBeCloseTo(200, 6);
    }
  });

  it('carries the detail between two fingers along with them', () => {
    const start = { scale: 1.5, x: 20, y: 10 };
    const from = { x: 50, y: 60 };
    const to = { x: -30, y: 90 };
    const next = zoomAbout(start, 3, from, to);
    expect(under(next, to)).toEqual(under(start, from));
  });

  it('always leaves the picture covering the box it had when it fitted', () => {
    expect(clampView({ scale: 2, x: 9999, y: -9999 }, STAGE, WIDE)).toEqual({ scale: 2, x: 500, y: -300 });
    expect(clampView({ scale: 2, x: 200, y: 100 }, STAGE, { width: 600, height: 1200 })).toEqual({ scale: 2, x: 150, y: 100 });
    expect(clampView({ scale: 1, x: 40, y: 40 }, STAGE, WIDE)).toEqual(FIT_VIEW);
  });

  it('stops at fit and at the picture’s own limit', () => {
    expect(zoomAt({ scale: 1.2, x: 10, y: 0 }, 0.2, { x: 300, y: 0 }, STAGE, WIDE)).toEqual(FIT_VIEW);
    expect(maxScaleFor(STAGE, WIDE)).toBe(MIN_MAX_SCALE);
    expect(maxScaleFor(STAGE, { width: 4000, height: 2400 })).toBe(8);
    expect(maxScaleFor(STAGE, { width: 40000, height: 24000 })).toBe(HARD_MAX_SCALE);
    expect(zoomAt(FIT_VIEW, 99, { x: 0, y: 0 }, STAGE, WIDE).scale).toBe(MIN_MAX_SCALE);
  });

  it('reads a wheel notch, a line-mode wheel and a trackpad pinch as gentle steps', () => {
    expect(wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false })).toBeCloseTo(1.22, 2);
    expect(wheelFactor({ deltaY: -3, deltaMode: 1, ctrlKey: false })).toBeCloseTo(1.1, 2);
    expect(wheelFactor({ deltaY: -4, deltaMode: 0, ctrlKey: true })).toBeCloseTo(1.04, 2);
    expect(wheelFactor({ deltaY: 100, deltaMode: 0, ctrlKey: false }) * wheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false })).toBeCloseTo(1, 6);
  });
});
