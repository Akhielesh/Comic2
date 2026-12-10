// @vitest-environment node
// Drawn to the layout (LAY-2): measureCells on synthetic rasters — a drawing that followed its cells, one drawn 2% off
// (cut where it was drawn), drawn borders (cut past them), ink across the gutters and an empty cell (off), a pale snowy
// cell (never off), noise, slanted cells, an inset in its white ring, 1:4 and 4:1 cells, and its speed; the cells guide
// (light-grey cells on white, no lines); the gutter scan "Make panels editable" falls back to. Synthetic data only.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { applyOp } from '../../../../shared/comic/ops.js';
import { createEmptyDoc, emptyRender, type Box, type CellShape, type ComicDoc, type Page } from '../../../../shared/comic/doc.js';
import { cellsOf, growCells, pointInCell, type Cell } from '../../../../shared/comic/composition/cells.js';
import { COMPOSE_LIMITS } from '../../../../shared/comic/limits.js';
import { boxBlur, greyCopy, gutterScan, measureCells, measureCellsGrey, type Grey } from './cells.js';
import { CELLS_GUIDE_FILL, GUIDE_GUTTER, renderCellsGuide, tryRenderCellsGuide } from './wireframe.js';

const W = 768;
const H = 1152;

type Painter = (x: number, y: number) => number;
/** A drawn picture: strong shading in every direction (what a model paints into a cell). */
const picture: Painter = (x, y) => 95 + Math.round(70 * Math.sin(x / 5) * Math.cos(y / 7));
/** A pale snowy place: light, softly shaded, a few small dark marks (snowflakes, a far figure). */
const snow: Painter = (x, y) => ((x * 7 + y * 13) % 97 === 0 ? 150 : 246 - Math.round(6 * Math.sin(x / 9) * Math.sin(y / 11)) - (x % 41 < 3 && y % 37 < 3 ? 40 : 0));

const blank = (): Uint8Array => new Uint8Array(W * H).fill(255);
const paint = (px: Uint8Array, box: Box, shape: CellShape | undefined, fill: Painter) => {
  for (let y = Math.max(0, Math.floor(box.y * H)); y < Math.min(H, Math.ceil((box.y + box.h) * H)); y += 1) {
    for (let x = Math.max(0, Math.floor(box.x * W)); x < Math.min(W, Math.ceil((box.x + box.w) * W)); x += 1) {
      if (pointInCell(box, shape, (x + 0.5) / W, (y + 0.5) / H)) px[y * W + x] = fill(x, y);
    }
  }
};
const shift = (b: Box, dx: number, dy = 0): Box => ({ ...b, x: b.x + dx, y: b.y + dy });
/** Paint every cell as the guide asks (its grown cell, moved by dx/dy), white paper around. */
const drawn = (cells: readonly Cell[], opts: { dx?: number; dy?: number; fills?: Record<number, Painter | null> } = {}): Uint8Array => {
  const px = blank();
  const grown = growCells(cells);
  grown.forEach((c, i) => {
    if (c.inset) return;
    const fill = opts.fills?.[i] === undefined ? picture : opts.fills[i];
    if (fill) paint(px, shift(c.box, opts.dx ?? 0, opts.dy ?? 0), c.shape, fill);
  });
  grown.forEach((c, i) => {
    if (!c.inset) return;
    paint(px, { x: c.box.x - COMPOSE_LIMITS.guideGapMin, y: c.box.y - COMPOSE_LIMITS.guideGapMin, w: c.box.w + 2 * COMPOSE_LIMITS.guideGapMin, h: c.box.h + 2 * COMPOSE_LIMITS.guideGapMin }, c.shape, () => 255);
    const fill = opts.fills?.[i] === undefined ? picture : opts.fills[i];
    if (fill) paint(px, shift(c.box, opts.dx ?? 0, opts.dy ?? 0), c.shape, fill);
  });
  return px;
};
const png = async (px: Uint8Array, w = W, h = H) => `data:image/png;base64,${(await sharp(Buffer.from(px), { raw: { width: w, height: h, channels: 1 } }).png().toBuffer()).toString('base64')}`;

const twoTiers: Cell[] = [
  { panelId: 'pn_1', box: { x: 0.05, y: 0.05, w: 0.9, h: 0.42 } },
  { panelId: 'pn_2', box: { x: 0.05, y: 0.53, w: 0.9, h: 0.42 } }
];
const grid: Cell[] = [0, 1, 2].flatMap((r) =>
  [0, 1, 2].map((c) => ({ panelId: `pn_${r * 3 + c + 1}`, box: { x: 0.04 + c * 0.315, y: 0.04 + r * 0.315, w: 0.29, h: 0.29 } }))
);

const docWith = (n: number, id: string): ComicDoc => {
  const doc = createEmptyDoc('doc_cells_measure', 'Synthetic', 1);
  doc.format.lettering = 'overlay';
  doc.format.layoutFamily = 'action';
  doc.pages = [
    {
      id: 'pg_1',
      n: 1,
      summary: '',
      layout: 'Row 1: one wide panel. Row 2: one wide panel.',
      render: emptyRender(),
      balloons: [],
      panels: Array.from({ length: n }, (_, k) => ({ id: `pn_${k + 1}`, n: k + 1, size: 'wide', shot: 'medium', action: 'a', castIds: [], lines: [] }))
    } as unknown as Page
  ];
  return applyOp(doc, { op: 'page_composition', pageId: 'pg_1', composition: { id, v: 1, by: 'person' } });
};

const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('measureCells', () => {
  it('a drawing that followed its cells is ok and is cut at its frames', async () => {
    const v = await measureCells(await png(drawn(twoTiers)), twoTiers);
    expect(v?.status).toBe('ok');
    v!.cells.forEach((c, i) => {
      near(c.cut.x, twoTiers[i].box.x, 0.005);
      near(c.cut.y, twoTiers[i].box.y, 0.005);
      near(c.cut.w, twoTiers[i].box.w, 0.005);
    });
  });

  it('cuts a drawing made 2% off its cells where it was drawn (within 0.5%)', async () => {
    const v = await measureCells(await png(drawn(twoTiers, { dx: 0.02 })), twoTiers);
    expect(v?.status).not.toBe('off');
    v!.cells.forEach((c, i) => near(c.cut.x, twoTiers[i].box.x + 0.02, 0.005));
    const down = await measureCells(await png(drawn(grid, { dy: -0.02 })), grid);
    expect(down?.status).not.toBe('off');
    down!.cells.forEach((c, i) => near(c.cut.y, grid[i].box.y - 0.02, 0.005));
  });

  it('cuts past borders the model drew anyway', async () => {
    const px = drawn(twoTiers);
    const ink = 0.03;
    for (const c of growCells(twoTiers)) {
      const b = c.box;
      paint(px, { x: b.x, y: b.y, w: b.w, h: ink }, undefined, () => 10);
      paint(px, { x: b.x, y: b.y + b.h - ink, w: b.w, h: ink }, undefined, () => 10);
      paint(px, { x: b.x, y: b.y, w: ink, h: b.h }, undefined, () => 10);
      paint(px, { x: b.x + b.w - ink, y: b.y, w: ink, h: b.h }, undefined, () => 10);
    }
    const v = await measureCells(await png(px), twoTiers);
    expect(v?.status).not.toBe('off');
    v!.cells.forEach((c, i) => {
      const g = growCells(twoTiers)[i].box;
      expect(c.cut.x).toBeGreaterThanOrEqual(g.x + ink - 0.004);
      expect(c.cut.y).toBeGreaterThanOrEqual(g.y + ink - 0.004);
      expect(c.cut.x + c.cut.w).toBeLessThanOrEqual(g.x + g.w - ink + 0.004);
    });
  });

  it('is off when the picture spills across the gutters (a page drawn as one picture)', async () => {
    const px = blank();
    paint(px, { x: 0, y: 0, w: 1, h: 1 }, undefined, picture);
    expect((await measureCells(await png(px), twoTiers))?.status).toBe('off');
  });

  it('is off when a cell was left empty, white or the guide’s flat grey', async () => {
    expect((await measureCells(await png(drawn(twoTiers, { fills: { 1: null } })), twoTiers))?.status).toBe('off');
    expect((await measureCells(await png(drawn(twoTiers, { fills: { 0: () => CELLS_GUIDE_FILL } })), twoTiers))?.status).toBe('off');
  });

  it('is never off for a pale snowy cell', async () => {
    const v = await measureCells(await png(drawn(twoTiers, { fills: { 0: snow } })), twoTiers);
    expect(v?.status).not.toBe('off');
  });

  it('reads through noise', async () => {
    const px = drawn(grid);
    let seed = 7;
    for (let i = 0; i < px.length; i += 1) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      px[i] = Math.max(0, Math.min(255, px[i] + ((seed >> 16) % 21) - 10));
    }
    expect((await measureCells(await png(px), grid))?.status).toBe('ok');
  });

  it('reads slanted cells and an inset in its white ring', async () => {
    for (const [n, id] of [
      [2, 'slant-pair'],
      [3, 'slant-trio'],
      [2, 'bleed-reveal'],
      [2, 'round-window']
    ] as const) {
      const doc = docWith(n, id);
      const cells = cellsOf(doc, doc.pages[0]);
      const v = await measureCells(await png(drawn(cells)), cells);
      expect(v?.status, id).toBe('ok');
    }
  });

  it('reads very tall and very wide cells (1:4 and 4:1)', async () => {
    const cells: Cell[] = [
      { panelId: 'a', box: { x: 0.05, y: 0.05, w: 0.2, h: 0.9 * (0.2 * 4 * (W / H)) / 0.9 } },
      { panelId: 'b', box: { x: 0.32, y: 0.05, w: 0.63, h: (0.63 * (W / H)) / 4 } }
    ];
    const v = await measureCells(await png(drawn(cells)), cells);
    expect(v?.status).toBe('ok');
  });

  it('never throws on an unreadable image', async () => {
    expect(await measureCells('data:image/png;base64,AAAA', twoTiers)).toBeNull();
    expect(await measureCells('not a picture', twoTiers)).toBeNull();
  });

  it('measures a nine-cell page in under 60 ms', async () => {
    const grey: Grey = await greyCopy(await png(drawn(grid)));
    measureCellsGrey(grey, grid);
    const times = [0, 1, 2].map(() => {
      const t = performance.now();
      measureCellsGrey(grey, grid);
      return performance.now() - t;
    });
    expect(Math.min(...times)).toBeLessThan(60);
  });

  it('blurs noise away but keeps lines', () => {
    const src = new Uint8Array(9).fill(255);
    src[4] = 0;
    expect(boxBlur(src, 3, 3)[4]).toBe(Math.round((255 * 8) / 9));
  });
});

describe('renderCellsGuide', () => {
  it('paints light-grey cells on white paper and nothing else, grown past each frame', async () => {
    const guide = await renderCellsGuide(twoTiers, '2:3', '1K');
    const { data, info } = await sharp(guide.buffer).greyscale().raw().toBuffer({ resolveWithObject: true });
    const values = new Set<number>();
    for (let i = 0; i < data.length; i += info.channels) values.add(data[i]);
    expect([...values].sort()).toEqual([CELLS_GUIDE_FILL, GUIDE_GUTTER].sort());
    const g = growCells(twoTiers)[0].box;
    const px = (x: number, y: number) => data[(Math.round(y * info.height) * info.width + Math.round(x * info.width)) * info.channels];
    expect(px(g.x + 0.005, g.y + 0.005)).toBe(CELLS_GUIDE_FILL);
    expect(px(twoTiers[0].box.x - 0.004, 0.25)).toBe(CELLS_GUIDE_FILL);
    expect(px(0.5, 0.5)).toBe(GUIDE_GUTTER);
  });

  it('cuts a round window to its ellipse and keeps a white ring round an inset', async () => {
    const doc = docWith(2, 'bleed-reveal');
    const cells = cellsOf(doc, doc.pages[0]);
    const guide = await renderCellsGuide(cells, '2:3', '1K');
    const { data, info } = await sharp(guide.buffer).greyscale().raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => data[(Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels];
    const inset = growCells(cells)[1].box;
    expect(px(inset.x + inset.w / 2, inset.y + inset.h / 2)).toBe(CELLS_GUIDE_FILL);
    expect(px(inset.x - COMPOSE_LIMITS.guideGapMin / 2, inset.y + inset.h / 2)).toBe(GUIDE_GUTTER);
    const round = docWith(2, 'round-window');
    const rc = cellsOf(round, round.pages[0]);
    const rg = await renderCellsGuide(rc, '2:3', '1K');
    const r = await sharp(rg.buffer).greyscale().raw().toBuffer({ resolveWithObject: true });
    const e = growCells(rc)[1].box;
    const corner = r.data[(Math.floor((e.y + 0.004) * r.info.height) * r.info.width + Math.floor((e.x + 0.004) * r.info.width)) * r.info.channels];
    expect(corner).toBe(GUIDE_GUTTER);
  });

  it('gives null, never a throw, when there is nothing to draw', async () => {
    expect(await tryRenderCellsGuide([], '2:3', '1K')).toBeNull();
  });
});

describe('gutterScan', () => {
  it('finds the panels between white gutters in reading order', async () => {
    const px = blank();
    for (const c of grid) paint(px, c.box, undefined, picture);
    const boxes = await gutterScan(await png(px), 9);
    expect(boxes).toHaveLength(9);
    boxes!.forEach((b, i) => {
      near(b.x, grid[i].box.x, 0.01);
      near(b.y, grid[i].box.y, 0.01);
    });
    expect(await gutterScan(await png(px), 4)).toBeNull();
    const rtl = await gutterScan(await png(px), 9, true);
    near(rtl![0].x, grid[2].box.x, 0.01);
  });
});
