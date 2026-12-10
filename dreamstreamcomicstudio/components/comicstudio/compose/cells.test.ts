// LAY-2 cells in the composer (shared/comic/panelize/compose.ts → pageNodes.ts): a page drawn into cells and shown in
// its frames is clipped to each cell's shape, a border follows the shape, an open or bleed edge has no border, an open
// edge fades into the paper inside its clip, and the page's offset shadow sits under each framed picture. A page with
// no cells composition, or one shown as drawn, composes exactly as before.

import { describe, expect, it } from 'vitest';
import { borderMarks, composePage, featherMarks, framePathD, shadowMarks, unitRect, FEATHER_STEPS } from '../../../shared/comic/panelize/compose';
import { nodesToMarkup } from '../lettering/svgMarkup';
import { composeScene, composeSvgNodes } from './pageNodes';
import { CELL_SHADOW, cellsComposedDoc, framedDoc, SLANT_PTS } from './__fixtures__/composeDocs';

const RASTER = 'https://cdn.test/raster.png';

describe('composePage reads a page’s cells (shapes, edges, shadow) only when it is shown in its frames', () => {
  it('pieces carry their shape, edge and the page shadow; an open edge has no border and no shadow', () => {
    const doc = cellsComposedDoc((page) => {
      page.panels[0].frame = { ...page.panels[0].frame!, border: { style: 'clean' } };
    });
    const [a, b, c] = composePage(doc, doc.pages[0]).pieces;
    expect(a.shape).toEqual({ kind: 'poly', pts: SLANT_PTS });
    expect(b.shape).toEqual({ kind: 'ellipse' });
    expect(c.edge).toBe('open');
    expect(c.border).toBeUndefined();
    expect(c.shadow).toBeUndefined();
    expect(a.shadow).toEqual(CELL_SHADOW);
    expect(a.border).toBeDefined();
  });

  it('a bleed cell has no border and no shadow (it runs off the page)', () => {
    const doc = cellsComposedDoc((page) => {
      page.composition = { ...page.composition!, edges: { [page.panels[0].id]: 'bleed' } };
    });
    const [a] = composePage(doc, doc.pages[0]).pieces;
    expect(a.edge).toBe('bleed');
    expect(a.border).toBeUndefined();
    expect(a.shadow).toBeUndefined();
  });

  it('a page shown as drawn (page mode) ignores its cells; a framed page without cells is unchanged', () => {
    const drawn = cellsComposedDoc((page) => {
      page.artMode = undefined;
    });
    expect(composePage(drawn, drawn.pages[0]).pieces).toEqual([]);
    const plain = framedDoc();
    for (const p of composePage(plain, plain.pages[0]).pieces) {
      expect(p.shape).toBeUndefined();
      expect(p.edge).toBeUndefined();
      expect(p.shadow).toBeUndefined();
    }
  });

  it('a shape stored under a foreign panel id, or a malformed one, is never drawn', () => {
    const doc = cellsComposedDoc((page) => {
      page.composition = {
        ...page.composition!,
        shapes: { pn_nobody: { kind: 'ellipse' }, [page.panels[0].id]: { kind: 'poly', pts: [0, 0, 2, 0, 1, 1] } }
      };
    });
    for (const p of composePage(doc, doc.pages[0]).pieces) expect(p.shape).toBeUndefined();
  });
});

describe('cell geometry in page units', () => {
  const box = { x: 0.1, y: 0.2, w: 0.4, h: 0.3 };
  const aspect = 2 / 3;

  it('framePathD follows the polygon on the frame’s rectangle, the ellipse inscribed in it, else the rectangle', () => {
    const r = unitRect(box, aspect);
    const poly = framePathD(box, 0, aspect, { kind: 'poly', pts: SLANT_PTS });
    expect(poly).toBe(`M${r.x} ${r.y}L${r.x + r.w} ${r.y}L${r.x + r.w} ${r.y + r.h * 0.8}L${r.x} ${r.y + r.h}Z`);
    expect(framePathD(box, 0, aspect, { kind: 'ellipse' })).toMatch(/^M[\d. ]+A/);
    expect(framePathD(box, 0, aspect)).toBe(framePathD(box, 0, aspect, undefined));
  });

  it('the border follows the shape (dashed keeps its dash)', () => {
    const shape = { kind: 'poly' as const, pts: SLANT_PTS };
    const border = { style: 'dashed' as const, w: 0.004, color: '#111111', seed: 1 };
    const [mark] = borderMarks({ dst: box, radius: 0, border, shape }, aspect);
    expect(mark.d).toBe(framePathD(box, 0, aspect, shape));
    expect(mark.dash).toHaveLength(2);
  });

  it('the shadow is the outline moved by (dx, dy) of the page width, filled', () => {
    const [mark] = shadowMarks({ dst: box, radius: 0, shadow: CELL_SHADOW }, aspect);
    const moved = { ...box, x: box.x + CELL_SHADOW.dx, y: box.y + (CELL_SHADOW.dy * aspect) };
    expect(mark.fill).toBe(CELL_SHADOW.color);
    expect(mark.d).toBe(framePathD(moved, 0, aspect));
    expect(shadowMarks({ dst: box, radius: 0 }, aspect)).toEqual([]);
  });

  it('an open edge’s feather: paper strokes, widest first, one opaque hairline at the very edge', () => {
    const marks = featherMarks({ dst: box, radius: 0, edge: 'open' }, aspect, '#fdfbf7');
    expect(marks).toHaveLength(FEATHER_STEPS + 1);
    for (const m of marks) expect(m.stroke).toBe('#fdfbf7');
    const widths = marks.slice(0, FEATHER_STEPS).map((m) => m.strokeW!);
    expect([...widths].sort((x, y) => y - x)).toEqual(widths);
    expect(marks[marks.length - 1].opacity).toBeUndefined();
    expect(featherMarks({ dst: box, radius: 0, edge: 'slant' }, aspect)).toEqual([]);
  });
});

describe('the page node tree draws cells for the screen and print', () => {
  it('a shadow path before the picture, the open edge’s picture and feather in one clipped group', () => {
    const doc = cellsComposedDoc();
    const scene = composeScene(doc, doc.pages[0], { resolve: { rasterUrl: RASTER } });
    const markup = nodesToMarkup(composeSvgNodes(scene, 'cl'));
    expect(markup).toContain('data-shadow="true"');
    expect(markup).toContain('data-edge="open"');
    expect(markup).toContain(`fill="${CELL_SHADOW.color}"`);
    // A plain framed page draws neither.
    const plain = framedDoc();
    const plainMarkup = nodesToMarkup(composeSvgNodes(composeScene(plain, plain.pages[0], { resolve: { rasterUrl: RASTER } }), 'cl'));
    expect(plainMarkup).not.toContain('data-shadow');
    expect(plainMarkup).not.toContain('data-edge');
  });
});
