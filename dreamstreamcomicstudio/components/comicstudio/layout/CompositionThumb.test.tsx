// A layout's small picture is true to the page (CompositionThumb.tsx, thumbShapes.ts): outlines, bleeds, insets and
// shadows; and it glides between layouts with transform and opacity only.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createEmptyDoc } from '../../../shared/comic/doc';
import { COMPOSITIONS, compositionById, isCellsEntry } from '../../../shared/comic/composition/catalog';
import { CompositionThumb } from './CompositionThumb';
import { bleedBox, drawOrderOf, insetHostsOf, outlineD } from './thumbShapes';
import { thumbFor } from './layoutModel';

const doc = createEmptyDoc('d', 'T', 1);
const thumb = (id: string) => thumbFor(doc, compositionById(id)!);
const frames = (root: HTMLElement) => Array.from(root.querySelectorAll('[data-frame]'));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (Element.prototype as { animate?: unknown }).animate;
});

describe('the shapes', () => {
  it('a slanted panel is a polygon, a round one an ellipse, a plain one a rectangle', () => {
    expect(thumb('slant-trio').cells.filter((c) => c.shape?.kind === 'poly')).toHaveLength(3);
    expect(thumb('round-window').cells.some((c) => c.shape?.kind === 'ellipse')).toBe(true);
    expect(outlineD({ x: 0, y: 0, w: 10, h: 20 }, { kind: 'poly', pts: [0, 0, 1, 0, 0.8, 1, 0, 1] })).toBe('M0 0L10 0L8 20L0 20Z');
    expect(outlineD({ x: 0, y: 0, w: 10, h: 20 }, { kind: 'ellipse' })).toMatch(/^M0 10A5 10 0 1 1 10 10A5 10 0 1 1 0 10Z$/);
    expect(outlineD({ x: 1, y: 2, w: 3, h: 4 })).toBe('M1 2H4V6H1Z');
  });

  it('a bleed runs to the page edge on the sides that meet it, and only those', () => {
    expect(bleedBox({ x: 0.02, y: 0.4, w: 0.96, h: 0.58 })).toEqual({ x: 0, y: 0.4, w: 1, h: 0.6 });
  });

  it('an inset sits on its picture whichever is read first; leaning neighbours are not insets', () => {
    const inset = thumb('inset-first');
    const hosts = insetHostsOf(inset.cells);
    expect(hosts.flat()).toHaveLength(1);
    const host = hosts.findIndex((h) => h.length > 0);
    // The inset is drawn after its host.
    expect(drawOrderOf(inset.cells).indexOf(hosts[host][0])).toBeGreaterThan(drawOrderOf(inset.cells).indexOf(host));
    expect(insetHostsOf(thumb('slant-trio').cells).flat()).toEqual([]);
    expect(insetHostsOf(thumb('blade-cuts').cells).flat()).toEqual([]);
  });

  it('every layout drawn into cells shows one frame per panel, and borders only where the page has them', () => {
    for (const entry of COMPOSITIONS.filter(isCellsEntry)) {
      const { container, unmount } = render(<CompositionThumb {...thumbFor(doc, entry)} />);
      const all = frames(container);
      expect(all, entry.id).toHaveLength(entry.panels);
      for (const g of all) {
        const open = g.getAttribute('data-edge');
        expect(!!g.querySelector('path')!.getAttribute('stroke'), entry.id).toBe(!open);
      }
      unmount();
    }
  });
});

describe('from one layout to the next', () => {
  const withAnimate = () => {
    const calls: { el: Element; frames: Keyframe[] }[] = [];
    const cancel = vi.fn();
    (Element.prototype as unknown as { animate: unknown }).animate = function animate(this: Element, keyframes: Keyframe[]) {
      calls.push({ el: this, frames: keyframes });
      return { cancel };
    };
    return { calls, cancel };
  };

  it('glides each frame with transform only; the same layout again moves nothing and stops nothing', () => {
    const { calls, cancel } = withAnimate();
    const { rerender } = render(<CompositionThumb {...thumb('establish-wide')} morph />);
    expect(calls).toHaveLength(0);
    rerender(<CompositionThumb {...thumb('low-bleed')} morph />);
    const n = thumb('low-bleed').cells.length;
    expect(calls.length).toBe(n === thumb('establish-wide').cells.length ? n : 1);
    for (const c of calls) for (const f of c.frames) expect(Object.keys(f).every((k) => k === 'transform' || k === 'opacity')).toBe(true);
    const before = calls.length;
    rerender(<CompositionThumb {...thumb('low-bleed')} morph />);
    expect(calls).toHaveLength(before);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('cross-fades when the panel count changes, and swaps at once under reduced motion', () => {
    const { calls } = withAnimate();
    const first = render(<CompositionThumb {...thumb('slant-pair')} morph />);
    first.rerender(<CompositionThumb {...thumb('slant-trio')} morph />);
    expect(calls).toHaveLength(1);
    expect(calls[0].el.tagName.toLowerCase()).toBe('svg');
    expect(calls[0].frames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    first.unmount();
    calls.length = 0;
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: /reduce/.test(query), addEventListener: () => undefined, removeEventListener: () => undefined }));
    const still = render(<CompositionThumb {...thumb('slant-trio')} morph />);
    still.rerender(<CompositionThumb {...thumb('offset-trio')} morph />);
    expect(calls).toHaveLength(0);
    vi.unstubAllGlobals();
  });
});
