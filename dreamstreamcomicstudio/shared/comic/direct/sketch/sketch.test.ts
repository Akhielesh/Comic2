// Draw my own layout (VIS-4; docs/features/page-compositions.md § Draw it): strokes read as boxes, lines, scribbles
// or noise on synthetic sets; rough boxes snap into frames (margins, shared edges, one gutter), lines split, scribbles
// delete; frameMin, the 9-panel cap and right-to-left reading order hold; and the frames land on a page as one LAY hand
// edit with an exact Undo. Synthetic strokes and pages only.
import { describe, expect, it } from 'vitest';
import { CUSTOM_COMPOSITION, type ComicDoc } from '../../doc';
import { DOC_LIMITS, EDITOR_LIMITS } from '../../limits';
import { apply, baseDoc, drawnPage, line, pageOf, panel, withPages } from '../../editor/__fixtures__/editorDoc';
import { straightFramesOf } from '../../editor/handLayout';
import { classifyStroke, framesFromSketch, type PageBox, type SketchPage, type Stroke, type StrokeKind } from './strokes';
import { sameAsPage, sketchBaseOf, sketchFitOf, sketchLayoutEdit, sketchPageOf } from './layout';

const rng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
type R = () => number;
const jitter = (r: R, k: number) => (r() - 0.5) * 2 * k;

/** A hand-drawn rough rectangle: four wobbly sides, starting at a corner, sometimes left a little open. */
const boxStroke = (b: PageBox, r: R, wobble = 0.006): Stroke => {
  const pts = [];
  const corners = [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x + b.w, b.y + b.h],
    [b.x, b.y + b.h],
    [b.x + jitter(r, 0.01), b.y + Math.max(0, jitter(r, 0.02))]
  ];
  for (let s = 0; s < 4; s += 1) {
    const [x0, y0] = corners[s];
    const [x1, y1] = corners[s + 1];
    for (let i = 0; i < 10; i += 1) pts.push({ x: x0 + ((x1 - x0) * i) / 10 + jitter(r, wobble), y: y0 + ((y1 - y0) * i) / 10 + jitter(r, wobble) });
  }
  pts.push({ x: corners[4][0], y: corners[4][1] });
  return { points: pts };
};
const lineStroke = (x0: number, y0: number, x1: number, y1: number, r: R): Stroke => ({
  points: Array.from({ length: 16 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / 15 + jitter(r, 0.004), y: y0 + ((y1 - y0) * i) / 15 + jitter(r, 0.004) }))
});
/** Back and forth over a small area. */
const scribbleStroke = (cx: number, cy: number, r: R, size = 0.08): Stroke => {
  const pts = [];
  const turns = 6 + Math.floor(r() * 6);
  for (let i = 0; i <= turns * 4; i += 1) {
    const t = i / 4;
    pts.push({ x: cx + (i % 8 < 4 ? -1 : 1) * size * 0.5 * (0.6 + 0.4 * r()) + jitter(r, 0.004), y: cy - size / 2 + (size * t) / turns + jitter(r, 0.004) });
  }
  return { points: pts };
};
const noiseStroke = (r: R): Stroke => {
  const x = 0.2 + r() * 0.6;
  const y = 0.2 + r() * 0.6;
  return { points: Array.from({ length: 1 + Math.floor(r() * 4) }, () => ({ x: x + jitter(r, 0.008), y: y + jitter(r, 0.008) })) };
};

const PAGE: SketchPage = { aspect: 2 / 3, margin: 0.03, gutter: 0.02, frameMin: EDITOR_LIMITS.frameMin, maxFrames: DOC_LIMITS.panelsPerPage };

describe('classifyStroke', () => {
  it('reads at least 95% of synthetic boxes, lines, scribbles and noise right', () => {
    const r = rng(3);
    const cases: [StrokeKind, () => Stroke][] = [
      ['box', () => boxStroke({ x: 0.05 + r() * 0.4, y: 0.05 + r() * 0.4, w: 0.12 + r() * 0.4, h: 0.1 + r() * 0.4 }, r)],
      ['line', () => (r() < 0.5 ? lineStroke(0.1, 0.2 + r() * 0.6, 0.3 + r() * 0.6, 0.2 + r() * 0.6, r) : lineStroke(0.2 + r() * 0.6, 0.1, 0.2 + r() * 0.6, 0.3 + r() * 0.6, r))],
      ['scribble', () => scribbleStroke(0.3 + r() * 0.4, 0.3 + r() * 0.4, r, 0.06 + r() * 0.1)],
      ['noise', () => noiseStroke(r)]
    ];
    for (const [kind, make] of cases) {
      let right = 0;
      for (let i = 0; i < 200; i += 1) if (classifyStroke(make(), PAGE.aspect) === kind) right += 1;
      expect(right / 200, kind).toBeGreaterThanOrEqual(0.95);
    }
  });
});

const corners = (b: PageBox) => [b.x, b.y, b.x + b.w, b.y + b.h];
const close = (a: PageBox, b: PageBox, tol: number) => corners(a).every((v, i) => Math.abs(v - corners(b)[i]) <= tol);

describe('framesFromSketch', () => {
  it('turns a rough 2 × 2 grid into four frames inside the margins, edges shared, one gutter apart, in reading order', () => {
    const r = rng(5);
    const strokes = [
      boxStroke({ x: 0.04, y: 0.05, w: 0.43, h: 0.42 }, r),
      boxStroke({ x: 0.52, y: 0.07, w: 0.44, h: 0.4 }, r),
      boxStroke({ x: 0.05, y: 0.5, w: 0.42, h: 0.46 }, r),
      boxStroke({ x: 0.51, y: 0.52, w: 0.46, h: 0.44 }, r)
    ];
    const { frames, used } = framesFromSketch(strokes, PAGE);
    expect(used).toEqual(['box', 'box', 'box', 'box']);
    expect(frames).toHaveLength(4);
    const [a, b, c, d] = frames;
    expect(a.x).toBe(0.03);
    expect(a.y).toBe(0.03);
    expect(d.x + d.w).toBeCloseTo(0.97, 4);
    expect(d.y + d.h).toBeCloseTo(0.97, 4);
    // Rows share their top and bottom, neighbours meet across exactly one gutter.
    expect(a.y).toBeCloseTo(b.y, 4);
    expect(c.y).toBeCloseTo(d.y, 4);
    expect(b.x - (a.x + a.w)).toBeCloseTo(0.02, 4);
    expect(c.y - (a.y + a.h)).toBeCloseTo(0.02, 4);
    expect(a.x < b.x && c.y > a.y).toBe(true);
  });

  it('a line across a frame splits it; a scribble over a frame deletes it; noise does nothing', () => {
    const r = rng(9);
    const whole = [boxStroke({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 }, r)];
    expect(framesFromSketch(whole, PAGE).frames).toHaveLength(1);
    const split = framesFromSketch([...whole, lineStroke(0.08, 0.4, 0.92, 0.41, r)], PAGE);
    expect(split.frames).toHaveLength(2);
    expect(split.frames[0].y + split.frames[0].h).toBeLessThan(split.frames[1].y);
    expect(split.frames[0].h).toBeLessThan(split.frames[1].h);
    const down = framesFromSketch([...whole, lineStroke(0.6, 0.08, 0.6, 0.9, r)], PAGE);
    expect(down.frames).toHaveLength(2);
    expect(down.frames[0].x).toBeLessThan(down.frames[1].x);
    const base: PageBox[] = [
      { x: 0.03, y: 0.03, w: 0.94, h: 0.3 },
      { x: 0.03, y: 0.35, w: 0.94, h: 0.3 },
      { x: 0.03, y: 0.67, w: 0.94, h: 0.3 }
    ];
    const gone = framesFromSketch([scribbleStroke(0.5, 0.5, r), noiseStroke(r)], PAGE, base);
    expect(gone.used).toEqual(['scribble']);
    expect(gone.frames).toHaveLength(2);
    expect(gone.frames.every((f) => f.y + f.h < 0.4 || f.y > 0.6)).toBe(true);
  });

  it('keeps frameMin, never goes over the 9-panel cap, and says why', () => {
    const r = rng(13);
    const tiny = framesFromSketch([boxStroke({ x: 0.4, y: 0.4, w: 0.02, h: 0.09 }, r, 0.001)], PAGE);
    expect(tiny.frames).toEqual([]);
    const strokes: Stroke[] = [];
    for (let row = 0; row < 4; row += 1) for (let col = 0; col < 3; col += 1) strokes.push(boxStroke({ x: 0.05 + col * 0.31, y: 0.05 + row * 0.23, w: 0.27, h: 0.19 }, r, 0.003));
    const capped = framesFromSketch(strokes, PAGE);
    expect(capped.frames).toHaveLength(9);
    expect(capped.notes.join(' ')).toMatch(/9 panels/);
    for (const f of capped.frames) expect(Math.min(f.w, f.h)).toBeGreaterThanOrEqual(EDITOR_LIMITS.frameMin);
  });

  it('reads right to left on a right-to-left page', () => {
    const r = rng(17);
    const strokes = [boxStroke({ x: 0.05, y: 0.05, w: 0.42, h: 0.9 }, r), boxStroke({ x: 0.53, y: 0.05, w: 0.42, h: 0.9 }, r)];
    expect(framesFromSketch(strokes, PAGE).frames[0].x).toBeLessThan(0.3);
    expect(framesFromSketch(strokes, { ...PAGE, rtl: true }).frames[0].x).toBeGreaterThan(0.3);
  });

  it('draws at least 95% of 200 synthetic rough layouts as the layout meant', () => {
    const r = rng(21);
    let right = 0;
    const trials = 200;
    for (let t = 0; t < trials; t += 1) {
      const rows = 1 + Math.floor(r() * 3);
      const truth: PageBox[] = [];
      const h = (0.94 - 0.02 * (rows - 1)) / rows;
      for (let row = 0; row < rows; row += 1) {
        const cols = 1 + Math.floor(r() * 3);
        const w = (0.94 - 0.02 * (cols - 1)) / cols;
        for (let col = 0; col < cols; col += 1) truth.push({ x: 0.03 + col * (w + 0.02), y: 0.03 + row * (h + 0.02), w, h });
      }
      // Drawn a little inside its place, each edge off by up to 1.5% of the page.
      const strokes = truth.map((b) => boxStroke({ x: b.x + 0.01 + jitter(r, 0.012), y: b.y + 0.01 + jitter(r, 0.012), w: b.w - 0.02 + jitter(r, 0.012), h: b.h - 0.02 + jitter(r, 0.012) }, r));
      const { frames } = framesFromSketch(strokes, PAGE);
      if (frames.length === truth.length && frames.every((f, i) => close(f, truth[i], 0.03))) right += 1;
    }
    expect(right / trials).toBeGreaterThanOrEqual(0.95);
  });
});

describe('sketchLayoutEdit (LAY’s own hand edit)', () => {
  const doc0 = (): ComicDoc => withPages(baseDoc(), [drawnPage('pg_a', 1, 'two-tiers', [panel('p1', 1), panel('p2', 2)]), drawnPage('pg_b', 2, 'four-grid', [panel('q1', 1), panel('q2', 2), panel('q3', 3), panel('q4', 4)])]);
  const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (x === null ? undefined : x)));

  it('puts the frames on the page as one edit, the composition the person’s own, with an exact Undo', () => {
    const doc = doc0();
    const page = pageOf(doc, 'pg_a');
    const frames: PageBox[] = [
      { x: 0.03, y: 0.03, w: 0.46, h: 0.94 },
      { x: 0.51, y: 0.03, w: 0.46, h: 0.94 }
    ];
    const r = sketchLayoutEdit(doc, page, frames, { compose: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const after = apply(doc, r.ops);
    const shown = straightFramesOf(after, pageOf(after, 'pg_a'));
    expect(shown.map((b) => Math.round(b.x * 100))).toEqual([3, 51]);
    expect(pageOf(after, 'pg_a').composition).toMatchObject({ id: CUSTOM_COMPOSITION, by: 'person' });
    expect(r.ops.some((op) => op.op === 'page_composition' && (op as { keep?: true }).keep)).toBe(true);
    expect(strip(apply(after, r.undo))).toEqual(strip(doc));
  });

  it('a different count is refused in words unless the person says Add a panel / Remove panel N', () => {
    const doc = doc0();
    const page = pageOf(doc, 'pg_a');
    const three: PageBox[] = [
      { x: 0.03, y: 0.03, w: 0.94, h: 0.3 },
      { x: 0.03, y: 0.35, w: 0.94, h: 0.3 },
      { x: 0.03, y: 0.67, w: 0.94, h: 0.3 }
    ];
    expect(sketchFitOf(page, three)).toEqual({ kind: 'add', n: 1, label: 'Add a panel' });
    const refused = sketchLayoutEdit(doc, page, three);
    expect(refused.ok === false && refused.reason).toMatch(/3 panels and page 1 has 2\. Add a panel, or draw it again\./);
    const added = sketchLayoutEdit(doc, page, three, { fit: true, compose: true });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const after = apply(doc, added.ops);
    expect(pageOf(after, 'pg_a').panels).toHaveLength(3);
    expect(added.notes?.join(' ')).toMatch(/Panel 3 is new and empty/);
    expect(strip(apply(after, added.undo))).toEqual(strip(doc));
    const grid = pageOf(doc, 'pg_b');
    expect(sketchFitOf(grid, three.slice(0, 2))).toEqual({ kind: 'remove', panels: [3, 4], label: 'Remove panels 3 and 4' });
    const removed = sketchLayoutEdit(doc, grid, three.slice(0, 2), { fit: true });
    expect(removed.ok && apply(doc, removed.ops).pages[1].panels.map((p) => p.id)).toEqual(['q1', 'q2']);
  });

  // The page's panels stay in their own frames (framesFromSketch says which frame each one keeps).
  const gridDoc = (): ComicDoc =>
    withPages(baseDoc(), [drawnPage('pg_b', 1, 'four-grid', [panel('q1', 1), panel('q2', 2, [line('l_q2', 'Over here!')]), panel('q3', 3), panel('q4', 4)])]);
  const near = (a: PageBox, b: PageBox) => close(a, b, 0.02);

  it('a scribble over panel 2 of 4 removes panel 2; panels 3 and 4 stay in their own frames and its lines go to panel 1', () => {
    const doc = gridDoc();
    const grid = pageOf(doc, 'pg_b');
    const base = sketchBaseOf(doc, grid);
    const sp = sketchPageOf(doc, grid, 2 / 3);
    const f2 = base[1];
    const out = framesFromSketch([scribbleStroke(f2.x + f2.w / 2, f2.y + f2.h / 2, rng(31))], sp, base);
    expect(out.used).toEqual(['scribble']);
    expect(out.frames.map((f) => f.from)).toEqual([0, 2, 3]);
    expect(sketchFitOf(grid, out.frames)).toEqual({ kind: 'remove', panels: [2], label: 'Remove panel 2' });
    const r = sketchLayoutEdit(doc, grid, out.frames, { fit: true, compose: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const after = apply(doc, r.ops);
    const pg = pageOf(after, 'pg_b');
    expect(pg.panels.map((p) => p.id)).toEqual(['q1', 'q3', 'q4']);
    expect(pg.panels[0].lines.map((l) => l.id)).toEqual(['l_q2']);
    const shown = straightFramesOf(after, pg);
    expect(near(shown[1], base[2]) && near(shown[2], base[3]) && near(shown[0], base[0])).toBe(true);
    expect(r.notes?.join(' ')).toMatch(/The lines of panel 2 moved to the panel before it\./);
    expect(strip(apply(after, r.undo))).toEqual(strip(doc));
  });

  it('a line splitting panel 1 puts the new panel right after it; a split read right to left keeps the right half', () => {
    const doc = gridDoc();
    const grid = pageOf(doc, 'pg_b');
    const base = sketchBaseOf(doc, grid);
    const sp = sketchPageOf(doc, grid, 2 / 3);
    const f1 = base[0];
    const x = f1.x + f1.w / 2;
    const cut = lineStroke(x, f1.y + 0.02, x, f1.y + f1.h - 0.02, rng(37));
    const out = framesFromSketch([cut], sp, base);
    expect(out.used).toEqual(['line']);
    expect(out.frames.map((f) => f.from)).toEqual([0, undefined, 1, 2, 3]);
    expect(sketchFitOf(grid, out.frames)).toEqual({ kind: 'add', n: 1, label: 'Add a panel' });
    const r = sketchLayoutEdit(doc, grid, out.frames, { fit: true, compose: true, ids: (_k, taken) => (taken.has('q_new') ? 'q_new2' : 'q_new') });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const after = apply(doc, r.ops);
    const pg = pageOf(after, 'pg_b');
    expect(pg.panels.map((p) => p.id)).toEqual(['q1', 'q_new', 'q2', 'q3', 'q4']);
    const shown = straightFramesOf(after, pg);
    expect(shown[0].x + shown[0].w).toBeLessThan(shown[1].x);
    expect(near(shown[2], base[1]) && near(shown[3], base[2]) && near(shown[4], base[3])).toBe(true);
    expect(pg.panels[2].lines.map((l) => l.id)).toEqual(['l_q2']);
    expect(r.notes?.join(' ')).toMatch(/Panel 2 is new and empty/);
    expect(strip(apply(after, r.undo))).toEqual(strip(doc));
    // Right to left: the right half is read first, so it keeps panel 1.
    const halves = framesFromSketch([cut], { ...sp, rtl: true }, base).frames.filter((f) => f.x < f1.x + f1.w && f.y < f1.y + f1.h);
    expect(halves).toHaveLength(2);
    const [right, left] = [...halves].sort((a, b) => b.x - a.x);
    expect(right.from).toBe(0);
    expect(left.from).toBeUndefined();
  });

  it('panels taken out and new ones drawn say both; without fit the change is refused in words', () => {
    const doc = gridDoc();
    const grid = pageOf(doc, 'pg_b');
    const base = sketchBaseOf(doc, grid);
    const sp = sketchPageOf(doc, grid, 2 / 3);
    const [f1, f2] = base;
    const x = f1.x + f1.w / 2;
    const out = framesFromSketch([scribbleStroke(f2.x + f2.w / 2, f2.y + f2.h / 2, rng(31)), lineStroke(x, f1.y + 0.02, x, f1.y + f1.h - 0.02, rng(37))], sp, base);
    expect(out.frames).toHaveLength(4);
    expect(sketchFitOf(grid, out.frames)).toEqual({ kind: 'change', n: 1, panels: [2], label: 'Remove panel 2, add a panel' });
    const refused = sketchLayoutEdit(doc, grid, out.frames);
    expect(refused.ok === false && refused.reason).toBe('Your drawing takes out panel 2 and draws a new one. Remove panel 2, add a panel, or draw it again.');
    // A box drawn over a frame keeps that frame's panel.
    const f3 = base[2];
    const redrawn = framesFromSketch([boxStroke({ x: f3.x + 0.005, y: f3.y + 0.005, w: f3.w - 0.01, h: f3.h - 0.01 }, rng(41), 0.002)], sp, base);
    expect(redrawn.frames.map((f) => f.from)).toEqual([0, 1, 2, 3]);
    expect(sketchFitOf(grid, redrawn.frames)).toEqual({ kind: 'same' });
  });

  it('says softly when the drawing is the same as another page’s layout', () => {
    const doc = doc0();
    const b = sketchBaseOf(doc, pageOf(doc, 'pg_b'));
    expect(sameAsPage(doc, pageOf(doc, 'pg_a'), b)).toBe(2);
    expect(sameAsPage(doc, pageOf(doc, 'pg_b'), b)).toBeNull();
    const sp = sketchPageOf(doc, pageOf(doc, 'pg_a'), 2 / 3);
    expect(sp.maxFrames).toBe(9);
    expect(sp.margin).toBeGreaterThan(0);
  });
});
