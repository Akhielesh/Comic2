// Shape it by hand (LAY-3; docs/features/page-compositions.md § Shape it by hand): Layout mode's pure edits — slanted
// lines between pictures, edges, the page's shadow, breathing room and mirror — with exact Undo, the person's layout
// kept from the Director, the drawing's reach and fit words, "Redraw panel N to fit"'s rectangle, the reading-order
// note and the spoken labels. Synthetic data only.

import { describe, expect, it } from 'vitest';
import { CUSTOM_COMPOSITION, normalizePageComposition, type Box, type CellShape, type ComicDoc, type Page } from '../doc.js';
import { COMPOSE_LIMITS, EDITOR_LIMITS } from '../limits.js';
import { cellsComposition, cellsMode, cellsOf, RECROP_KEEP } from '../composition/cells.js';
import { isStickyPage } from '../composition/choose.js';
import { invertCompositionOp } from '../composition/ops.js';
import { plannedFrameBoxes } from '../pageGeometry.js';
import { inverseOps } from '../undo.js';
import { cropReach, extendBox, reachHoldOf } from '../panelize/reach.js';
import { apply, baseDoc, drawnPage, pageOf, panel, undrawnPage, withPages } from './__fixtures__/editorDoc.js';
import { splitFrameEdit } from './frames.js';
import {
  BREATHE_LEVELS,
  breatheEdit,
  breatheLevelOf,
  edgeEdit,
  frameSpeech,
  gutterSpeech,
  handEdit,
  handGutterDragEdit,
  handGuttersOf,
  HAND_SHADOW,
  layoutModeOf,
  mirrorEdit,
  mirrorShape,
  readingOrderNote,
  shadowEdit,
  slantGutterEdit,
  straightFramesOf
} from './handLayout.js';
import type { EditOk, EditResult } from './scene.js';

const ON = { composedPages: true };
const OFF = { composedPages: false };

/** Wire equality (undo.ts R4): a cleared key may come back as null. */
const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (x === null ? undefined : x)));
const okOf = (r: EditResult): EditOk => {
  if (r.ok === false) throw new Error(`refused: ${(r as { reason: string }).reason}`);
  return r as EditOk;
};
const reasonOf = (r: EditResult): string => (r.ok === false ? r.reason : '');
/** Apply an edit, then its inverse: the doc must come back exactly. Returns the edited doc. */
const roundTrip = (doc: ComicDoc, r: EditResult): ComicDoc => {
  const e = okOf(r);
  const after = apply(doc, e.ops);
  expect(strip(apply(after, e.undo))).toEqual(strip(doc));
  return after;
};

const tiers = (patch: (d: ComicDoc) => void = () => undefined) => {
  const doc = withPages(baseDoc(), [drawnPage('pg_a', 1, 'two-tiers', [panel('p1', 1), panel('p2', 2)])]);
  patch(doc);
  return doc;
};
const grid = () => withPages(baseDoc(), [drawnPage('pg_a', 1, 'four-grid', [panel('p1', 1), panel('p2', 2), panel('p3', 3), panel('p4', 4)])]);
const tallLeft = (rtl = false) => {
  const doc = withPages(baseDoc(), [drawnPage('pg_a', 1, 'tall-left-two', [panel('p1', 1), panel('p2', 2), panel('p3', 3)])]);
  if (rtl) doc.format = { ...doc.format, readingDirection: 'rtl' };
  return doc;
};
const rowGutter = (doc: ComicDoc) => handGuttersOf(doc, pageOf(doc, 'pg_a')).find((g) => g.axis === 'y')!;

/** Where a frame's slanted side sits at page x (its polygon read back to page units). */
const sideAt = (box: Box, shape: CellShape | undefined, which: 'top' | 'bottom', x: number): number => {
  if (!shape || shape.kind !== 'poly') return which === 'top' ? box.y : box.y + box.h;
  const p = shape.pts;
  const [a, b] = which === 'top' ? [p[1], p[3]] : [p[7], p[5]];
  const t = (x - box.x) / box.w;
  return box.y + (a + (b - a) * t) * box.h;
};

/** Convex, as normalizeCellShape demands (it would drop the shape otherwise). */
const convex = (s: CellShape): boolean => {
  if (s.kind !== 'poly') return true;
  const pts = s.pts;
  const n = pts.length / 2;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = [pts[2 * i], pts[2 * i + 1]];
    const [bx, by] = [pts[(2 * i + 2) % pts.length], pts[(2 * i + 3) % pts.length]];
    const [cx, cy] = [pts[(2 * i + 4) % pts.length], pts[(2 * i + 5) % pts.length]];
    const cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    if (Math.abs(cross) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
};

describe('where Layout mode shows', () => {
  it('never with composed pages off, in a handmade book or on a page shown as drawn; always on a page in frames', () => {
    const doc = tiers();
    expect(layoutModeOf(doc, pageOf(doc, 'pg_a'), OFF).on).toBe(false);
    expect(layoutModeOf({ ...doc, handmade: { v: 1 } as unknown as ComicDoc['handmade'] }, pageOf(doc, 'pg_a'), ON).on).toBe(false);
    expect(layoutModeOf(doc, pageOf(doc, 'pg_a'), ON)).toMatchObject({ on: true, drawn: true, kids: false });
    const asDrawn = { ...pageOf(doc, 'pg_a'), artMode: undefined };
    const view = layoutModeOf(doc, asDrawn, ON);
    expect(view.on).toBe(false);
    expect(view.on === false && view.reason).toBe('Page 1 is shown as drawn. Make its panels editable first (free).');
  });

  it('on a page not drawn yet only while it draws into its cells (no dead controls otherwise)', () => {
    const plain = withPages(baseDoc(), [undrawnPage('pg_u', 1, [panel('p1', 1), panel('p2', 2)])]);
    expect(layoutModeOf(plain, pageOf(plain, 'pg_u'), ON)).toEqual({ on: false });
    const framed = withPages(baseDoc(), [
      {
        ...undrawnPage('pg_u', 1, [panel('p1', 1, [], { frame: { box: { x: 0.02, y: 0.02, w: 0.96, h: 0.47 } } }), panel('p2', 2, [], { frame: { box: { x: 0.02, y: 0.51, w: 0.96, h: 0.47 } } })]),
        composition: { id: CUSTOM_COMPOSITION, v: 1, by: 'person' }
      }
    ]);
    const page = pageOf(framed, 'pg_u');
    expect(cellsMode(framed, page, ON)).toBe(true);
    expect(layoutModeOf(framed, page, ON)).toMatchObject({ on: true, drawn: false });
    expect(layoutModeOf(framed, page, OFF).on).toBe(false);
  });

  it('cellsPage: this page draws into its frames (its own layout in a book that takes cells), not just the book', () => {
    const doc = tiers();
    // A drawn page in frames with no layout of its own: the book takes cells, the page redraws from its sentence.
    expect(layoutModeOf(doc, pageOf(doc, 'pg_a'), ON)).toMatchObject({ on: true, drawn: true, compose: true, cellsPage: false });
    const laid = tiers((d) => {
      d.pages[0] = { ...d.pages[0], composition: { id: CUSTOM_COMPOSITION, v: 1, by: 'person' } };
    });
    expect(cellsMode(laid, pageOf(laid, 'pg_a'), ON)).toBe(true);
    expect(layoutModeOf(laid, pageOf(laid, 'pg_a'), ON)).toMatchObject({ on: true, drawn: true, compose: true, cellsPage: true });
    // A book that cannot take cells (lettering in the art): neither.
    const baked = tiers((d) => {
      d.pages[0] = { ...d.pages[0], composition: { id: CUSTOM_COMPOSITION, v: 1, by: 'person' } };
      d.format = { ...d.format, lettering: 'in_art' };
    });
    expect(layoutModeOf(baked, pageOf(baked, 'pg_a'), ON)).toMatchObject({ compose: false, cellsPage: false });
  });
});

describe('slanted lines between pictures', () => {
  it('writes a convex four-point shape for both pictures and keeps the white gap even across the page', () => {
    const doc = tiers();
    const g = rowGutter(doc);
    expect(g.tilt).toBe(0);
    const after = roundTrip(doc, slantGutterEdit(doc, pageOf(doc, 'pg_a'), g, 0.06));
    const page = pageOf(after, 'pg_a');
    const c = page.composition!;
    expect(c).toMatchObject({ id: CUSTOM_COMPOSITION, by: 'person', edges: { p1: 'slant', p2: 'slant' } });
    for (const id of ['p1', 'p2']) {
      const s = c.shapes![id];
      expect(s.kind).toBe('poly');
      expect(s.kind === 'poly' && s.pts.length).toBeLessThanOrEqual(8);
      expect(convex(s)).toBe(true);
    }
    // The doc's own check keeps them (convex, ≤ 8 points, big enough).
    expect(normalizePageComposition(c, 2, ['p1', 'p2'])?.shapes).toEqual(c.shapes);
    const [b1, b2] = page.panels.map((p) => p.frame!.box);
    for (const x of [b1.x, 0.5, b1.x + b1.w]) {
      const gap = sideAt(b2, c.shapes!.p2, 'top', x) - sideAt(b1, c.shapes!.p1, 'bottom', x);
      expect(gap).toBeGreaterThanOrEqual(COMPOSE_LIMITS.guideGapMin - 1e-4);
    }
    // Read back: the line is tilted by what was asked.
    expect(rowGutter(after).tilt).toBeCloseTo(0.06, 2);
    // The cells the guide draws from carry the shapes.
    expect(cellsOf(after, page).every((cell) => cell.shape?.kind === 'poly')).toBe(true);
  });

  it('a tilt is clamped to COMPOSE_LIMITS.slantMax; 0 straightens the line and the frames come back', () => {
    const doc = tiers();
    const steep = apply(doc, okOf(slantGutterEdit(doc, pageOf(doc, 'pg_a'), rowGutter(doc), 1)).ops);
    expect(Math.abs(rowGutter(steep).tilt)).toBeLessThanOrEqual(COMPOSE_LIMITS.slantMax + 1e-3);
    const straight = apply(steep, okOf(slantGutterEdit(steep, pageOf(steep, 'pg_a'), rowGutter(steep), 0)).ops);
    const page = pageOf(straight, 'pg_a');
    expect(page.composition?.shapes).toBeUndefined();
    expect(page.composition?.edges).toBeUndefined();
    page.panels.forEach((p, i) => {
      const was = pageOf(doc, 'pg_a').panels[i].frame!.box;
      expect(p.frame!.box.y).toBeCloseTo(was.y, 3);
      expect(p.frame!.box.h).toBeCloseTo(was.h, 3);
    });
  });

  it('dragging a slanted line moves it as one and keeps its tilt', () => {
    const doc = tiers();
    const slanted = apply(doc, okOf(slantGutterEdit(doc, pageOf(doc, 'pg_a'), rowGutter(doc), -0.05)).ops);
    const g = rowGutter(slanted);
    const moved = roundTrip(slanted, handGutterDragEdit(slanted, pageOf(slanted, 'pg_a'), g, 0.08, { detents: false }));
    const after = rowGutter(moved);
    expect(after.at).toBeCloseTo(g.at + 0.08, 3);
    expect(after.tilt).toBeCloseTo(-0.05, 2);
  });

  it('a picture already leaning one way is not slanted the other way (plain words)', () => {
    const doc = grid();
    const rows = handGuttersOf(doc, pageOf(doc, 'pg_a')).find((g) => g.axis === 'y')!;
    const slanted = apply(doc, okOf(slantGutterEdit(doc, pageOf(doc, 'pg_a'), rows, 0.05)).ops);
    const cols = handGuttersOf(slanted, pageOf(slanted, 'pg_a')).find((g) => g.axis === 'x' && g.before.includes('p1'))!;
    expect(reasonOf(slantGutterEdit(slanted, pageOf(slanted, 'pg_a'), cols, 0.05))).toMatch(/^Panel 1 already leans the other way\. Straighten it first\.$/);
  });

  it('a locked frame refuses in words', () => {
    const doc = tiers((d) => {
      d.pages[0].panels[1].frame = { ...d.pages[0].panels[1].frame!, locked: true };
    });
    expect(reasonOf(slantGutterEdit(doc, pageOf(doc, 'pg_a'), rowGutter(doc), 0.05))).toBe('Panel 2 is locked. Unlock it to change it.');
  });
});

describe('edges, shadow, breathing room and mirror', () => {
  it('edges: open and to the edge change the composition only; slant tilts the line below; straight undoes it', () => {
    const doc = tiers();
    const page = pageOf(doc, 'pg_a');
    const open = okOf(edgeEdit(doc, page, 'p1', 'open'));
    expect(open.ops.every((op) => op.op === 'page_composition')).toBe(true);
    expect(pageOf(roundTrip(doc, open), 'pg_a').composition?.edges).toEqual({ p1: 'open' });
    expect(pageOf(roundTrip(doc, edgeEdit(doc, page, 'p2', 'bleed')), 'pg_a').composition?.edges).toEqual({ p2: 'bleed' });
    const slanted = roundTrip(doc, edgeEdit(doc, page, 'p1', 'slant'));
    expect(rowGutter(slanted).tilt).not.toBe(0);
    const straight = apply(slanted, okOf(edgeEdit(slanted, pageOf(slanted, 'pg_a'), 'p1', 'straight')).ops);
    expect(rowGutter(straight).tilt).toBe(0);
    expect(pageOf(straight, 'pg_a').composition?.shapes).toBeUndefined();
    expect(reasonOf(edgeEdit(doc, page, 'p1', 'straight'))).toBe('It already looks like that.');
  });

  it('shadow: bounded by COMPOSE_LIMITS.shadowMax, and off again', () => {
    const doc = tiers();
    const on = roundTrip(doc, shadowEdit(doc, pageOf(doc, 'pg_a'), true));
    const shadow = pageOf(on, 'pg_a').composition!.shadow!;
    expect(shadow).toEqual({ dx: HAND_SHADOW.dx, dy: HAND_SHADOW.dy, color: HAND_SHADOW.color });
    expect(Math.abs(shadow.dx)).toBeLessThanOrEqual(COMPOSE_LIMITS.shadowMax);
    expect(Math.abs(shadow.dy)).toBeLessThanOrEqual(COMPOSE_LIMITS.shadowMax);
    const off = roundTrip(on, shadowEdit(on, pageOf(on, 'pg_a'), false));
    expect(pageOf(off, 'pg_a').composition?.shadow).toBeUndefined();
  });

  it('breathing room widens every line between pictures and keeps the page margins', () => {
    const doc = grid();
    const before = handGuttersOf(doc, pageOf(doc, 'pg_a'));
    const boxes = pageOf(doc, 'pg_a').panels.map((p) => p.frame!.box);
    const roomy = roundTrip(doc, breatheEdit(doc, pageOf(doc, 'pg_a'), 2));
    const page = pageOf(roomy, 'pg_a');
    expect(page.composition?.params?.space).toBe(BREATHE_LEVELS[2]);
    expect(breatheLevelOf(page)).toBe(2);
    const after = handGuttersOf(roomy, page);
    expect(after).toHaveLength(before.length);
    after.forEach((g, i) => expect(g.gap).toBeCloseTo(before[i].gap + BREATHE_LEVELS[2], 3));
    const outer = (bs: Box[]) => [Math.min(...bs.map((b) => b.x)), Math.min(...bs.map((b) => b.y)), Math.max(...bs.map((b) => b.x + b.w)), Math.max(...bs.map((b) => b.y + b.h))];
    const now = page.panels.map((p) => p.frame!.box);
    outer(now).forEach((v, i) => expect(v).toBeCloseTo(outer(boxes)[i], 4));
    // And back: level 0 closes it up again.
    const closed = apply(roomy, okOf(breatheEdit(roomy, page, 0)).ops);
    pageOf(closed, 'pg_a').panels.forEach((p, i) => (['x', 'y', 'w', 'h'] as const).forEach((k) => expect(p.frame!.box[k]).toBeCloseTo(boxes[i][k], 3)));
  });

  it('mirror flips the frames left for right, twice is where it started; RTL reads the mirror as its own order', () => {
    const doc = tallLeft();
    const page = pageOf(doc, 'pg_a');
    const once = roundTrip(doc, mirrorEdit(doc, page));
    pageOf(once, 'pg_a').panels.forEach((p, i) => {
      const was = page.panels[i].frame!.box;
      expect(p.frame!.box.x).toBeCloseTo(1 - was.x - was.w, 4);
      expect(p.frame!.box.y).toBe(was.y);
    });
    const twice = apply(once, okOf(mirrorEdit(once, pageOf(once, 'pg_a'))).ops);
    pageOf(twice, 'pg_a').panels.forEach((p, i) => expect(p.frame!.box).toEqual(page.panels[i].frame!.box));
    // Left-to-right, the mirrored page reads panel 2 first: a soft note with a free Renumber.
    const note = readingOrderNote(once, pageOf(once, 'pg_a'));
    expect(note?.text).toBe('Readers may read panel 2 before panel 1');
    const renumbered = apply(once, note!.fix.ops);
    expect(readingOrderNote(renumbered, pageOf(renumbered, 'pg_a'))).toBeUndefined();
    // Right-to-left, the same mirror is the natural order.
    const rtl = tallLeft(true);
    const rtlOnce = apply(rtl, okOf(mirrorEdit(rtl, pageOf(rtl, 'pg_a'))).ops);
    expect(readingOrderNote(rtlOnce, pageOf(rtlOnce, 'pg_a'))).toBeUndefined();
  });

  it('a mirrored slant is a slant the other way (shapes flip in the order the maths reads them)', () => {
    const y: CellShape = { kind: 'poly', pts: [0, 0, 1, 0.2, 1, 1, 0, 0.9] };
    expect(mirrorShape(y)).toEqual({ kind: 'poly', pts: [0, 0.2, 1, 0, 1, 0.9, 0, 1] });
    expect(mirrorShape(mirrorShape(y))).toEqual(y);
    const x: CellShape = { kind: 'poly', pts: [0, 0, 0.8, 0, 1, 1, 0.1, 1] };
    expect(mirrorShape(mirrorShape(x))).toEqual(x);
    const doc = tiers();
    const slanted = apply(doc, okOf(slantGutterEdit(doc, pageOf(doc, 'pg_a'), rowGutter(doc), 0.06)).ops);
    const mirrored = roundTrip(slanted, mirrorEdit(slanted, pageOf(slanted, 'pg_a')));
    expect(rowGutter(mirrored).tilt).toBeCloseTo(-0.06, 2);
  });
});

describe('frames.ts edits made by hand', () => {
  it('a composed page becomes the person’s own; a slanted picture whose frame moved is straightened, in words', () => {
    const doc = tiers();
    const slanted = apply(doc, okOf(slantGutterEdit(doc, pageOf(doc, 'pg_a'), rowGutter(doc), 0.06)).ops);
    const page = pageOf(slanted, 'pg_a');
    const split = handEdit(slanted, page, (d, p) => splitFrameEdit(d, p, 'p1', 'down'));
    expect(okOf(split).notes).toContain('Panels 1 and 3 are straight again.');
    const after = roundTrip(slanted, split);
    const c = pageOf(after, 'pg_a').composition!;
    expect(c).toMatchObject({ id: CUSTOM_COMPOSITION, by: 'person' });
    expect(c.shapes).toBeUndefined();
    expect(isStickyPage(pageOf(after, 'pg_a'))).toBe(true);
  });

  it('a page without a composition stays as it was, unless cells pages are on (compose)', () => {
    const doc = tiers();
    const page = pageOf(doc, 'pg_a');
    const plain = splitFrameEdit(doc, page, 'p1', 'down');
    expect(handEdit(doc, page, () => plain)).toBe(plain);
    const composed = roundTrip(doc, handEdit(doc, page, () => plain, { compose: true }));
    expect(pageOf(composed, 'pg_a').composition).toMatchObject({ id: CUSTOM_COMPOSITION, by: 'person' });
  });

  it('a page laid out by hand plans its own frames and draws into them', () => {
    const doc = withPages(baseDoc(), [
      {
        ...undrawnPage('pg_u', 1, [panel('p1', 1, [], { frame: { box: { x: 0.02, y: 0.02, w: 0.6, h: 0.96 } } }), panel('p2', 2, [], { frame: { box: { x: 0.64, y: 0.02, w: 0.34, h: 0.96 } } })]),
        composition: { id: CUSTOM_COMPOSITION, v: 1, by: 'person', params: { space: 0.01 } }
      }
    ]);
    const page = pageOf(doc, 'pg_u');
    expect(cellsComposition(page)).toBe(true);
    expect(plannedFrameBoxes(page)).toEqual(page.panels.map((p) => p.frame!.box));
    expect(normalizePageComposition({ id: CUSTOM_COMPOSITION, v: 1, by: 'person', params: { space: 0.5 } }, 2, ['p1', 'p2'])?.params?.space).toBe(COMPOSE_LIMITS.spaceMax);
    // A hand edit on it moves the frames; the plan's sentence follows (undrawn), and Undo is exact.
    const moved = roundTrip(doc, handGutterDragEdit(doc, page, handGuttersOf(doc, page)[0], -0.1, { detents: false }));
    expect(pageOf(moved, 'pg_u').composition?.id).toBe(CUSTOM_COMPOSITION);
    expect(straightFramesOf(moved, pageOf(moved, 'pg_u'))[0].w).toBeCloseTo(0.5, 3);
  });

  it('another layout picked and undone brings back each panel’s own crop, border and lock, not only its place', () => {
    const framed = withPages(baseDoc(), [
      {
        ...undrawnPage('pg_u', 1, [
          panel('p1', 1, [], { frame: { box: { x: 0.02, y: 0.02, w: 0.96, h: 0.47 }, fit: { s: 1.4, x: 0.1, y: 0 }, border: { w: 0.006, color: '#111111' }, z: 2 } }),
          panel('p2', 2, [], { frame: { box: { x: 0.02, y: 0.51, w: 0.96, h: 0.47 }, locked: true } })
        ]),
        composition: { id: CUSTOM_COMPOSITION, v: 1, by: 'person' }
      }
    ]);
    const op = { op: 'page_composition', pageId: 'pg_u', composition: { id: 'two-tiers', v: 1, by: 'person' } } as const;
    const after = apply(framed, [op]);
    expect(pageOf(after, 'pg_u').panels.map((p) => p.frame)).toEqual([undefined, undefined]);
    const undo = invertCompositionOp(framed, op)!;
    expect(strip(apply(after, undo))).toEqual(strip(framed));
    // The Undo's own Undo is the layout again.
    const redo = inverseOps(after, undo);
    expect(strip(apply(apply(after, undo), redo))).toEqual(strip(after));
  });
});

describe('the drawing’s reach (cropReach)', () => {
  it('inside: the frame it was cut for shows all of it; at the edge it still fits; beyond needs a redraw', () => {
    const doc = grid();
    const page = pageOf(doc, 'pg_a');
    const frame = page.panels[0].frame!.box;
    const inside = cropReach(doc, page, 'p1')!;
    expect(inside).toMatchObject({ keep: 1, fits: true, soft: false });
    expect(inside.reach.w).toBeGreaterThan(frame.w);
    expect(inside.reach.h).toBeGreaterThan(frame.h);
    const edge = cropReach(doc, page, 'p1', { ...frame, w: frame.w * 1.15 })!;
    expect(edge.keep).toBeGreaterThanOrEqual(RECROP_KEEP);
    expect(edge.fits).toBe(true);
    const beyond = cropReach(doc, page, 'p1', { ...frame, w: frame.w * 2 })!;
    expect(beyond.keep).toBeCloseTo(0.5, 2);
    expect(beyond.fits).toBe(false);
    // The outline is where it stops fitting: narrower than a frame that went past it.
    expect(beyond.reach.w).toBeLessThan(frame.w * 2);
  });

  it('a crop shown much larger than drawn may look soft (upscale past EDITOR_LIMITS.upscaleSoft)', () => {
    const doc = grid();
    const page = pageOf(doc, 'pg_a');
    const f = page.panels[0].frame!.box;
    const big = cropReach(doc, page, 'p1', { x: 0, y: 0, w: f.w * 2, h: f.h * 2 })!;
    expect(big.keep).toBe(1);
    expect(big.upscale!).toBeGreaterThan(EDITOR_LIMITS.upscaleSoft);
    expect(big.soft).toBe(true);
  });

  it('nothing to say on a page not drawn yet', () => {
    const doc = withPages(baseDoc(), [undrawnPage('pg_u', 1, [panel('p1', 1, [], { frame: { box: { x: 0, y: 0, w: 1, h: 1 } } })])]);
    expect(cropReach(doc, pageOf(doc, 'pg_u'), 'p1')).toBeNull();
  });

  it('the outline grows from the side that moves: the frame is past it exactly when the word says it needs a redraw', () => {
    const doc = tiers();
    const page = pageOf(doc, 'pg_a');
    const stored = straightFramesOf(doc, page)[0];
    const inside = (b: Box, r: Box) => b.x >= r.x - 1e-4 && b.y >= r.y - 1e-4 && b.x + b.w <= r.x + r.w + 1e-4 && b.y + b.h <= r.y + r.h + 1e-4;
    let caught = 0;
    for (const delta of [-0.12, -0.08, -0.05, -0.02, 0.02, 0.05, 0.07, 0.09, 0.12, 0.16]) {
      const r = okOf(handGutterDragEdit(doc, page, rowGutter(doc), delta, { compose: true }));
      const after = apply(doc, r.ops);
      const box = straightFramesOf(after, pageOf(after, 'pg_a'))[0];
      const hold = reachHoldOf(stored, box);
      // Moving the line between the rows moves picture 1's bottom only: its top and sides stay put.
      expect(hold).toEqual({ y: 'start' });
      const live = cropReach(doc, page, 'p1', box, hold)!;
      expect(inside(box, live.reach)).toBe(live.fits);
      if (live.fits) expect(live.reach.y).toBeCloseTo(stored.y, 4);
      // The word reads the same frame either way (the hold only places the outline).
      expect(cropReach(doc, page, 'p1', box)!.fits).toBe(live.fits);
      // The old outline (the stored frame's reach, centred on it) said "past it" on frames that still fit.
      const old = cropReach(doc, page, 'p1')!;
      if (live.fits && !inside(box, old.reach)) caught++;
    }
    expect(caught).toBeGreaterThan(0);
  });

  it('a held side: which ends a gesture kept (none when both moved or neither)', () => {
    const a = { x: 0.1, y: 0.1, w: 0.4, h: 0.3 };
    expect(reachHoldOf(a, { ...a, h: 0.35 })).toEqual({ y: 'start' });
    expect(reachHoldOf(a, { ...a, y: 0.05, h: 0.35 })).toEqual({ y: 'end' });
    expect(reachHoldOf(a, { ...a, x: 0.12 })).toEqual({});
    expect(reachHoldOf(a, { ...a, w: 0.5 })).toEqual({ x: 'start' });
    expect(reachHoldOf(a, a)).toEqual({});
  });
});

describe('Redraw panel N to fit (extendBox)', () => {
  const physical = (b: Box, aspect: number) => (b.w * aspect) / b.h;

  it('grows the cut to the frame’s shape inside the drawing, clear of the other panels', () => {
    const doc = tiers();
    const page = pageOf(doc, 'pg_a');
    const f = page.panels[0].frame!.box;
    const short = { ...page, panels: page.panels.map((p) => (p.id === 'p1' ? { ...p, frame: { ...p.frame!, box: { ...f, h: f.h * 0.8 } } } : p)) };
    const r = extendBox(doc, short, 'p1');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const cut = page.render.cuts!.cuts[0].box;
    const other = page.render.cuts!.cuts[1].box;
    expect(r.cut).toEqual(cut);
    expect(r.box.x).toBeGreaterThanOrEqual(0);
    expect(r.box.x + r.box.w).toBeLessThanOrEqual(1 + 1e-4);
    expect(r.box.y + r.box.h).toBeLessThanOrEqual(other.y);
    // Its shape is the frame's (both at the 2:3 page).
    expect(physical(r.box, 2 / 3)).toBeCloseTo(physical({ ...f, h: f.h * 0.8 }, 2 / 3), 1);
  });

  it('refuses in words: already fits, no room, not in frames, locked', () => {
    const doc = tiers();
    const page = pageOf(doc, 'pg_a');
    expect(extendBox(doc, page, 'p1')).toEqual({ ok: false, reason: 'Panel 1 already fits its drawing. Nothing was drawn or charged.' });
    const f = page.panels[0].frame!.box;
    const sliver = { ...page, panels: page.panels.map((p) => (p.id === 'p1' ? { ...p, frame: { ...p.frame!, box: { ...f, h: 0.08 } } } : p)) };
    expect(extendBox(doc, sliver, 'p1')).toMatchObject({ ok: false, reason: expect.stringMatching(/^There is no room on the drawing to redraw panel 1 that wide\./) });
    expect(extendBox(doc, { ...page, artMode: undefined }, 'p1')).toMatchObject({ ok: false, reason: 'Page 1 is not shown in frames. Make its panels editable first (free).' });
    const locked: Page = { ...page, panels: page.panels.map((p) => (p.id === 'p1' ? { ...p, frame: { ...p.frame!, locked: true as const } } : p)) };
    expect(extendBox(doc, locked, 'p1')).toMatchObject({ ok: false, reason: 'Panel 1 is locked. Unlock it before redrawing it.' });
  });
});

describe('words: the reading-order note and spoken labels', () => {
  it('a swap that reads out of order leaves a soft note with a free Renumber; a slant alone never does', () => {
    const doc = grid();
    const page = pageOf(doc, 'pg_a');
    expect(readingOrderNote(doc, page)).toBeUndefined();
    const [b2, b3] = [page.panels[1].frame!.box, page.panels[2].frame!.box];
    const swapped = { ...page, panels: page.panels.map((p) => (p.id === 'p2' ? { ...p, frame: { box: b3 } } : p.id === 'p3' ? { ...p, frame: { box: b2 } } : p)) };
    const note = readingOrderNote(doc, swapped)!;
    expect(note.text).toBe('Readers may read panel 3 before panel 2');
    expect(note.fix.label).toBe('Renumber the panels');
    expect(note.fix.ops.some((op) => op.op === 'panels_order')).toBe(true);
    const rows = handGuttersOf(doc, page).find((g) => g.axis === 'y')!;
    const slanted = apply(doc, okOf(slantGutterEdit(doc, page, rows, 0.1)).ops);
    expect(readingOrderNote(slanted, pageOf(slanted, 'pg_a'))).toBeUndefined();
  });

  it('gutters speak as sliders and frames by shape and place (kids: plain words)', () => {
    const doc = grid();
    const page = pageOf(doc, 'pg_a');
    const col = handGuttersOf(doc, page).find((g) => g.axis === 'x' && g.before.includes('p1'))!;
    expect(gutterSpeech(page, col)).toBe('Line between pictures 1 and 2, 50% from the left');
    expect(gutterSpeech(page, col, { rtl: true })).toBe('Line between pictures 1 and 2, 50% from the right');
    expect(gutterSpeech(page, col, { kids: true })).toBe('The white line between pictures 1 and 2, 50% from the left');
    expect(gutterSpeech(page, { ...col, tilt: 0.05 })).toBe('Line between pictures 1 and 2, 50% from the left, slanted');
    expect(frameSpeech(doc, page, 'p1', page.panels[0].frame!.box)).toBe('Panel 1, tall, top left');
    expect(frameSpeech(doc, page, 'p4', page.panels[3].frame!.box, { kids: true })).toBe('Picture 4, tall, bottom right');
  });
});
