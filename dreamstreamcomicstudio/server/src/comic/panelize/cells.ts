// Drawn to the layout (LAY-2; docs/features/page-compositions.md § Drawn to the layout): how well a drawing followed
// its cells, and where to cut it.
//
// A cells page is drawn from a guide of light-grey cells on white paper (wireframe.ts renderCellsGuide), each cell its
// frame grown by COMPOSE_LIMITS.fitSlack. measureCells reads a 640 px grey copy of the drawing (under the sharp gate)
// and, per cell:
//   • finds where the picture really ends on scanlines across each side (the content-to-paper edge), so a cell drawn up
//     to COMPOSE_LIMITS.cellsShift off its place is still cut where it was drawn;
//   • reads a drawn border inside that edge (straight sides) and insets the cut past it;
//   • scores the picture reaching the cell's edge (content just inside the cut) and the paper kept white outside it
//     (ink in the gutter). A light cell (snow, a pale sky) is judged by its paper only: it is never off for being pale;
//     an empty one (flat, no picture at all) is.
// The page reads its weakest cell: ok ≥ cellsOk, loose ≥ cellsLoose, else off. Never throws (null: the page is committed
// as today). Logs `comic_cells_measured {status, score, family, composition}` — numbers and catalog ids only, no content.
//
// gutterScan finds a drawn page's panels from its white gutters (rows, then columns in each band) for "Make panels
// editable" when the page check's own boxes do not match the panel count.

import sharp from 'sharp';
import type { Box } from '../../../../shared/comic/doc.js';
import { cellsStatusOf, growCells, pointInCell, type Cell, type CellMeasure, type CellsVerdict, type GuideCell } from '../../../../shared/comic/composition/cells.js';
import { COMPOSE_LIMITS } from '../../../../shared/comic/limits.js';
import { logger } from '../../lib/logger.js';
import { decodeImageDataUrl, MAX_GENERATED_BYTES } from '../assets.js';
import { SHARP_INPUT, withSharpSlot } from '../imageMeasure.js';

/** The grey copy's long edge (pixels). */
export const MEASURE_EDGE = 640;
/** Paper: a 3×3-blurred pixel at least this light. */
const PAPER = 228;
/** A pixel this light still reads as picture only when the place around it is textured. */
const LIGHT = 240;
/** Texture: the blurred grey's range in a 5×5 window (raised to the page's own paper noise, see paperNoise). */
const TEXTURE = 8;
/** A drawn border: blurred grey this dark. */
const INK = 90;

export interface Grey {
  width: number;
  height: number;
  /** 3×3 box-blurred grey, one byte per pixel. */
  px: Uint8Array;
  /** The texture threshold for this page (its paper's own grain), when measured. */
  texture?: number;
}

/** Decode a drawing to the grey copy the measures read (MEASURE_EDGE long edge). Throws on an unreadable image. */
export async function greyCopy(dataUrl: string, edge = MEASURE_EDGE): Promise<Grey> {
  if (typeof dataUrl !== 'string' || dataUrl.length > Math.ceil(MAX_GENERATED_BYTES / 3) * 4 + 256) throw new Error('Oversized raster');
  const { buffer } = decodeImageDataUrl(dataUrl);
  const { data, info } = await withSharpSlot(async () => {
    const input = sharp(buffer, SHARP_INPUT);
    const meta = await input.metadata();
    const w = meta.width || edge;
    const h = meta.height || edge;
    const scale = edge / Math.max(w, h);
    return input
      .greyscale()
      .resize({ width: Math.max(8, Math.round(w * scale)), height: Math.max(8, Math.round(h * scale)), fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });
  });
  const ch = info.channels || 1;
  const raw = new Uint8Array(info.width * info.height);
  for (let i = 0; i < raw.length; i += 1) raw[i] = data[i * ch];
  return { width: info.width, height: info.height, px: boxBlur(raw, info.width, info.height) };
}

/** A separable 3×3 box blur (edges clamp): noise reads as paper, lines and shading stay. */
export const boxBlur = (src: Uint8Array, w: number, h: number): Uint8Array => {
  const tmp = new Uint16Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const row = y * w;
      tmp[row + x] = src[row + Math.max(0, x - 1)] + src[row + x] + src[row + Math.min(w - 1, x + 1)];
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const up = Math.max(0, y - 1) * w;
    const down = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x += 1) out[y * w + x] = Math.round((tmp[up + x] + tmp[y * w + x] + tmp[down + x]) / 9);
  }
  return out;
};

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const at = (g: Grey, x: number, y: number): number => g.px[clampInt(y, 0, g.height - 1) * g.width + clampInt(x, 0, g.width - 1)];
const range5 = (g: Grey, x: number, y: number): number => {
  let lo = 255;
  let hi = 0;
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const v = at(g, x + dx, y + dy);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  return hi - lo;
};
const textured = (g: Grey, x: number, y: number): boolean => range5(g, x, y) >= (g.texture ?? TEXTURE);
/** Picture, not paper: darker than LIGHT, or light but textured. */
const content = (g: Grey, x: number, y: number): boolean => at(g, x, y) < LIGHT || textured(g, x, y);
const paper = (g: Grey, x: number, y: number): boolean => at(g, x, y) >= PAPER;
/** Paper across the whole 5×5 place around a point. */
const paperAround = (g: Grey, x: number, y: number): boolean => {
  for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) if (!paper(g, x + dx, y + dy)) return false;
  return true;
};

type Side = 'l' | 'r' | 't' | 'b';
const SIDES: Side[] = ['l', 'r', 't', 'b'];
const SCANS = 13;

/** Where the cell's shape meets a scanline (page units): the first/last inside point along it, or null. */
const shapeEdge = (cell: Pick<GuideCell, 'box' | 'shape'>, side: Side, t: number, steps = 160): number | null => {
  const b = cell.box;
  const horizontal = side === 'l' || side === 'r';
  const fixed = horizontal ? b.y + b.h * t : b.x + b.w * t;
  let first: number | null = null;
  let last: number | null = null;
  for (let k = 0; k <= steps; k += 1) {
    const s = horizontal ? b.x + (b.w * k) / steps : b.y + (b.h * k) / steps;
    const inside = horizontal ? pointInCell(b, cell.shape, s, fixed) : pointInCell(b, cell.shape, fixed, s);
    if (!inside) continue;
    if (first === null) first = s;
    last = s;
  }
  if (first === null || last === null) return null;
  return side === 'l' || side === 't' ? first : last;
};

interface SideRead {
  /** Measured offset of the drawn edge from the guide's (page units, + = right/down), median of the scanlines. */
  offset: number | null;
  /** How far the edge leans along the scanlines (0: square to them), so a slide down a leaning cut is not read as one
   *  sideways. */
  lean: number;
  /** A drawn border's thickness just inside the edge (page units), or 0. */
  border: number;
}
const NO_READ: SideRead = { offset: null, lean: 0, border: 0 };

/**
 * One side of a grown cell: on SCANS scanlines across its middle 60%, walk from inside the cell outward through the
 * guide's edge and find the first run of paper (the drawn edge; the 3×3 blur smears a picture one pixel past it, which
 * the read takes back). Lines that start on pale picture are skipped (a snowy or misty edge has no line to find); sides
 * on the page edge have no paper to find. Then a drawn border: a run of ink just inside the edge, the same width on
 * most lines (a picture's own dark places vary).
 */
const readSide = (g: Grey, cell: GuideCell, side: Side): SideRead => {
  const horizontal = side === 'l' || side === 'r';
  const outward = side === 'r' || side === 'b' ? 1 : -1;
  const size = horizontal ? g.width : g.height;
  const across = horizontal ? g.height : g.width;
  const window = Math.max(3, Math.round((COMPOSE_LIMITS.cellsShift + 0.02) * size));
  const offsets: number[] = [];
  const borders: number[] = [];
  for (let k = 0; k < SCANS; k += 1) {
    const t = 0.2 + (0.6 * k) / (SCANS - 1);
    const edge = shapeEdge(cell, side, t);
    if (edge === null) continue;
    if (outward > 0 ? edge >= 0.995 : edge <= 0.005) return NO_READ;
    const fixed = Math.min(across - 1, Math.floor(across * (horizontal ? cell.box.y + cell.box.h * t : cell.box.x + cell.box.w * t)));
    const px = (s: number) => (horizontal ? at(g, s, fixed) : at(g, fixed, s));
    const start = Math.round(edge * size) - outward * window;
    if (px(start) >= PAPER) continue; // a pale place: nothing to find on this line
    let found: number | null = null;
    for (let i = 0; i <= 2 * window; i += 1) {
      const s = start + outward * i;
      if (s < 0 || s >= size) break;
      if (px(s) < PAPER) continue;
      if (px(s + outward) >= PAPER && px(s + 2 * outward) >= PAPER) {
        found = s;
        break;
      }
    }
    if (found === null) continue;
    // `found` is the first paper pixel; one smeared pixel lies between it and the picture's true edge.
    const edgeAt = found + 0.5 - outward * 1.5;
    offsets.push(edgeAt / size - edge);
    // The i-th pixel inside the edge (1-based); the outermost one is smeared with the paper, so a border may start at 2.
    const inner = (i: number) => px(outward > 0 ? edgeAt - i : edgeAt + i - 1);
    let i = inner(1) > INK && inner(2) <= INK ? 2 : 1;
    const from = i;
    const cap = Math.round(size * 0.05);
    while (i <= cap && inner(i) <= INK) i += 1;
    borders.push(i - from >= 2 ? i / size : 0);
  }
  if (offsets.length < Math.ceil(SCANS / 3)) return NO_READ;
  const offset = median(offsets);
  const inked = borders.filter((b) => b > 0);
  let border = 0;
  if (inked.length >= borders.length * 0.6) {
    const m = median(inked);
    const steady = inked.filter((b) => Math.abs(b - m) <= Math.max(2 / size, m * 0.3)).length;
    // A drawn border is one unbroken line: ink all along the side, half its width in from the drawn edge.
    if (steady >= borders.length * 0.6 && unbroken(g, cell, side, offset, m / 2)) border = m;
  }
  return { offset, lean: leanOf(cell, side), border };
};

/** The edge's run across the page per step along it, over the part readSide reads. */
const leanOf = (cell: GuideCell, side: Side): number => {
  if (!cell.shape) return 0;
  const from = shapeEdge(cell, side, 0.25);
  const to = shapeEdge(cell, side, 0.75);
  const along = (side === 'l' || side === 'r' ? cell.box.h : cell.box.w) / 2;
  return from === null || to === null ? 0 : (to - from) / along;
};

interface Slide {
  dx: number;
  dy: number;
}

/**
 * How far cells slid from where their sides were read: the least-squares slide over the sides (a side drawn `offset`
 * off reads dx − lean·dy across, dy − lean·dx down), a side that disagrees with the rest counting less. `toward` is
 * where a cell with too few sides to tell (pale, or off the page's edge) is taken to have gone: with its page.
 */
const slideOf = (reads: readonly Record<Side, SideRead>[], toward: Slide, pull: number): Slide => {
  const lines = reads.flatMap((sides) =>
    SIDES.flatMap((s) => {
      const { offset, lean } = sides[s];
      if (offset === null) return [];
      return [s === 'l' || s === 'r' ? { x: 1, y: -lean, o: offset } : { x: -lean, y: 1, o: offset }];
    })
  );
  let at: Slide = toward;
  for (let round = 0; round < 4; round += 1) {
    let xx = pull;
    let yy = pull;
    let xy = 0;
    let xo = pull * toward.dx;
    let yo = pull * toward.dy;
    for (const l of lines) {
      const w = round ? 1 / (1 + Math.abs(l.x * at.dx + l.y * at.dy - l.o) / 0.004) : 1;
      xx += w * l.x * l.x;
      yy += w * l.y * l.y;
      xy += w * l.x * l.y;
      xo += w * l.x * l.o;
      yo += w * l.y * l.o;
    }
    const det = xx * yy - xy * xy;
    if (det < 1e-9) return at;
    at = { dx: (xo * yy - yo * xy) / det, dy: (yo * xx - xo * xy) / det };
  }
  return at;
};

/** Ink on at least 85% of the side (its middle 90%), `depth` page units in from the edge drawn at `offset`. */
const unbroken = (g: Grey, cell: GuideCell, side: Side, offset: number, depth: number): boolean => {
  const horizontal = side === 'l' || side === 'r';
  const inward = side === 'l' || side === 't' ? 1 : -1;
  let ink = 0;
  let total = 0;
  for (let k = 0; k < 40; k += 1) {
    const t = 0.05 + (0.9 * k) / 39;
    const edge = shapeEdge(cell, side, t, 120);
    if (edge === null) continue;
    const s = edge + offset + inward * depth;
    const f = horizontal ? cell.box.y + cell.box.h * t : cell.box.x + cell.box.w * t;
    total += 1;
    if ((horizontal ? at(g, s * g.width, f * g.height) : at(g, f * g.width, s * g.height)) <= INK) ink += 1;
  }
  return total > 0 && ink / total >= 0.85;
};

/**
 * The page's paper grain: the 80th-percentile 5×5 range at paper points well outside every cell (margins and
 * gutters). A noisy scan or a grainy render raises the texture threshold so its paper never reads as picture.
 */
const paperNoise = (g: Grey, grown: readonly GuideCell[]): number => {
  const ranges: number[] = [];
  const pad = 0.01;
  for (let a = 0; a < 32; a += 1) {
    for (let b = 0; b < 48; b += 1) {
      const x = (a + 0.5) / 32;
      const y = (b + 0.5) / 48;
      if (grown.some((c) => x > c.box.x - pad && x < c.box.x + c.box.w + pad && y > c.box.y - pad && y < c.box.y + c.box.h + pad)) continue;
      const px = x * g.width;
      const py = y * g.height;
      // Only where the paper is clean all round: a sample beside a picture that slid into this margin reads the
      // picture's edge, and would teach the measure to call every picture flat.
      if (!paperAround(g, px, py)) continue;
      ranges.push(range5(g, px, py));
    }
  }
  if (ranges.length < 12) return TEXTURE;
  const sorted = ranges.sort((p, q) => p - q);
  return Math.max(TEXTURE, sorted[Math.floor(sorted.length * 0.8)] + 4);
};

const shiftBox = (b: Box, dx: number, dy: number): Box => ({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h });
const clampBox = (b: Box): Box => {
  const x = Math.max(0, Math.min(1, b.x));
  const y = Math.max(0, Math.min(1, b.y));
  return { x, y, w: Math.max(0.01, Math.min(1 - x, b.x + b.w - x)), h: Math.max(0.01, Math.min(1 - y, b.y + b.h - y)) };
};
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/**
 * Points along a cell's boundary, moved `d` along its normal: inside (d > 0) or outside (d < 0). The distance is in page
 * units of the direction it runs (a gap of `d` across is d of the width, down is d of the height, as growCells spaces
 * cells), so a slanted or round edge is measured square to itself, never along a near-tangent scanline.
 */
const ring = (g: Pick<Grey, 'width' | 'height'>, cell: Pick<GuideCell, 'box' | 'shape'>, d: number, per = 24): { x: number; y: number }[] => {
  const out: { x: number; y: number }[] = [];
  const cx = cell.box.x + cell.box.w / 2;
  const cy = cell.box.y + cell.box.h / 2;
  for (const side of SIDES) {
    const horizontal = side === 'l' || side === 'r';
    const point = (t: number) => {
      const e = shapeEdge(cell, side, t, 120);
      if (e === null) return null;
      const f = horizontal ? cell.box.y + cell.box.h * t : cell.box.x + cell.box.w * t;
      return horizontal ? { x: e, y: f } : { x: f, y: e };
    };
    for (let k = 0; k < per; k += 1) {
      const t = 0.08 + (0.84 * k) / (per - 1);
      const p = point(t);
      if (!p) continue;
      const a = point(Math.max(0, t - 0.03)) ?? p;
      const b = point(Math.min(1, t + 0.03)) ?? p;
      // The normal in pixels, turned to face away from the cell's middle (every cell shape is convex).
      let nx = -(b.y - a.y) * g.height;
      let ny = (b.x - a.x) * g.width;
      const len = Math.hypot(nx, ny);
      if (len < 1e-9) {
        nx = horizontal ? (side === 'r' ? 1 : -1) : 0;
        ny = horizontal ? 0 : side === 'b' ? 1 : -1;
      } else {
        nx /= len;
        ny /= len;
      }
      if (nx * (p.x - cx) * g.width + ny * (p.y - cy) * g.height < 0) {
        nx = -nx;
        ny = -ny;
      }
      const dist = d * (Math.abs(nx) * g.width + Math.abs(ny) * g.height);
      out.push({ x: p.x - (nx * dist) / g.width, y: p.y - (ny * dist) / g.height });
    }
  }
  return out;
};

const insideAny = (cells: readonly Pick<GuideCell, 'box' | 'shape'>[], x: number, y: number): boolean => cells.some((c) => pointInCell(c.box, c.shape, x, y));

/** The nearest place outside a drawn edge that the blur leaves clean (page units), and the fewest places that make a
 *  reading of the white around a cell. */
const GUTTER_NEAR = 0.005;
const GUTTER_MIN = 6;

/** The pure measure over a grey copy (exported for tests and the eval script). */
export const measureCellsGrey = (grey: Grey, cells: readonly Cell[]): CellsVerdict => {
  const grown = growCells(cells);
  const g: Grey = { ...grey, texture: grey.texture ?? paperNoise(grey, grown) };
  const max = COMPOSE_LIMITS.cellsShift;
  const near = (v: number) => Math.max(-max, Math.min(max, v));
  const sidesOf = grown.map((cell) => Object.fromEntries(SIDES.map((s) => [s, readSide(g, cell, s)])) as Record<Side, SideRead>);
  // A drawing usually slides as one page, so the page's own slide is found first and each cell is read from there.
  const whole = slideOf(sidesOf, { dx: 0, dy: 0 }, 0.05);
  const page: Slide = { dx: near(whole.dx), dy: near(whole.dy) };
  const reads = grown.map((cell, i) => {
    const sides = sidesOf[i];
    // A picture that runs off the paper stays with the paper where nothing was read.
    const slid = slideOf([sides], cell.edge === 'bleed' ? { dx: 0, dy: 0 } : page, 0.05);
    const strayed = Math.abs(slid.dx) > max + 0.005 || Math.abs(slid.dy) > max + 0.005;
    return { cell, sides, dx: near(slid.dx), dy: near(slid.dy), strayed };
  });
  // Where each cell was really drawn (grown, moved by its shift): the paper outside all of them is the gutter.
  const drawn = reads.map((r) => ({ box: shiftBox(r.cell.box, r.dx, r.dy), shape: r.cell.shape }));
  const keep = (x: number, y: number) => x > 0.004 && x < 0.996 && y > 0.004 && y < 0.996;
  const measures: CellMeasure[] = reads.map((r, i) => {
    const frame = shiftBox(r.cell.frame, r.dx, r.dy);
    // The picture reaches the cut: points just inside the frame read as picture.
    const edge = ring(g, { box: frame, shape: r.cell.shape }, 0.012).filter((p) => keep(p.x, p.y));
    const edgeScore = edge.length ? edge.filter((p) => content(g, p.x * g.width, p.y * g.height)).length / edge.length : 1;
    // Empty (flat, any tone) or pale (light but drawn): read across the cell's middle.
    let flat = 0;
    let light = 0;
    let total = 0;
    for (let a = 0; a < 12; a += 1) {
      for (let b = 0; b < 12; b += 1) {
        const x = frame.x + frame.w * (0.1 + (0.8 * a) / 11);
        const y = frame.y + frame.h * (0.1 + (0.8 * b) / 11);
        if (!pointInCell(frame, r.cell.shape, x, y)) continue;
        total += 1;
        if (!textured(g, x * g.width, y * g.height)) flat += 1;
        if (at(g, x * g.width, y * g.height) >= LIGHT - 8) light += 1;
      }
    }
    const empty = total > 0 && flat / total >= 0.97;
    const pale = !empty && total > 0 && light / total >= 0.6;
    const contentScore = empty ? 0 : pale ? Math.max(edgeScore, 0.9) : edgeScore;
    // Paper kept white: points just outside the drawn cell that no other drawn cell covers.
    const others = drawn.filter((_, k) => k !== i);
    // The middle of the white between neighbours (and as far into a margin). A neighbour that slid closer narrows the
    // white, so a place counts as white when it is white there or nearer the cell; a few leftover places say nothing.
    let close: { x: number; y: number }[] | undefined;
    const nearer = (k: number) => (close ??= ring(g, drawn[i], -GUTTER_NEAR))[k];
    const gutter = ring(g, drawn[i], -Math.max(0.004, COMPOSE_LIMITS.guideGapMin / 2))
      .map((p, k) => ({ p, k }))
      .filter(({ p }) => keep(p.x, p.y) && !insideAny(others, p.x, p.y));
    const white = (p: { x: number; y: number }) => paper(g, p.x * g.width, p.y * g.height);
    const gutterScore = gutter.length >= GUTTER_MIN ? gutter.filter(({ p, k }) => white(p) || white(nearer(k) ?? p)).length / gutter.length : 1;
    let score = Math.min(contentScore, gutterScore);
    if (r.strayed) score = Math.min(score, COMPOSE_LIMITS.cellsLoose);
    // The cut: the frame where it was drawn, inset past a drawn border on a straight side.
    const straight = !r.cell.shape && r.cell.edge !== 'slant';
    const ins = (s: Side) => (straight ? r.sides[s].border : 0);
    // Each side's drawn edge where it was read, else the guide's edge moved by the cell's shift.
    const g0 = r.cell.box;
    const sideAt = (s: Side, guide: number, moved: number) => {
      const o = r.sides[s].offset;
      return o === null ? guide + moved : guide + Math.max(-COMPOSE_LIMITS.cellsShift, Math.min(COMPOSE_LIMITS.cellsShift, o));
    };
    const left = Math.max(frame.x, sideAt('l', g0.x, r.dx) + ins('l'));
    const top = Math.max(frame.y, sideAt('t', g0.y, r.dy) + ins('t'));
    const right = Math.min(frame.x + frame.w, sideAt('r', g0.x + g0.w, r.dx) - ins('r'));
    const bottom = Math.min(frame.y + frame.h, sideAt('b', g0.y + g0.h, r.dy) - ins('b'));
    const cut = clampBox({ x: left, y: top, w: right - left, h: bottom - top });
    return { panelId: r.cell.panelId, score: Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000, cut: { x: r4(cut.x), y: r4(cut.y), w: r4(cut.w), h: r4(cut.h) } };
  });
  const score = measures.length ? Math.min(...measures.map((m) => m.score)) : 0;
  return { status: cellsStatusOf(score), score, cells: measures };
};

/**
 * How well the drawing followed its cells, and where to cut it; null when it could not be read (the page is committed
 * as today). Never throws.
 */
export async function measureCells(dataUrl: string, cells: readonly Cell[], context: { family?: string; composition?: string; projectId?: string; pageId?: string } = {}): Promise<CellsVerdict | null> {
  try {
    if (!cells.length) return null;
    const grey = await greyCopy(dataUrl);
    const verdict = measureCellsGrey(grey, cells);
    logger.info('comic_cells_measured', { status: verdict.status, score: verdict.score, family: context.family ?? 'none', composition: context.composition ?? 'none', cells: cells.length, ...(context.projectId ? { projectId: context.projectId } : {}), ...(context.pageId ? { pageId: context.pageId } : {}) });
    return verdict;
  } catch (err) {
    logger.warn('comic_cells_measure_failed', { ...(context.projectId ? { projectId: context.projectId } : {}), message: String((err as Error)?.message || err) });
    return null;
  }
}

// ── Make panels editable: the gutter scan ─────────────────────────────────────────────────────────────────────────

/** Runs of `true` at least `min` long: [start, end) pairs. */
const runs = (flags: boolean[], min: number): [number, number][] => {
  const out: [number, number][] = [];
  let start = -1;
  flags.forEach((f, i) => {
    if (f && start < 0) start = i;
    if ((!f || i === flags.length - 1) && start >= 0) {
      const end = f ? i + 1 : i;
      if (end - start >= min) out.push([start, end]);
      start = -1;
    }
  });
  return out;
};

/** Split [0, size) at the paper runs (gutters): the picture spans between them. */
const spans = (white: boolean[], min: number): [number, number][] => {
  const gaps = runs(white, min);
  const out: [number, number][] = [];
  let at0 = 0;
  for (const [s, e] of gaps) {
    if (s - at0 >= min * 4) out.push([at0, s]);
    at0 = e;
  }
  if (white.length - at0 >= min * 4) out.push([at0, white.length]);
  return out;
};

/** The pure gutter scan over a grey copy: panel boxes in reading order, or null when it does not find `n`. */
export const gutterScanGrey = (g: Grey, n: number, rtl = false): Box[] | null => {
  const min = Math.max(2, Math.round(Math.max(g.width, g.height) * 0.006));
  const rowWhite = (y: number, x0: number, x1: number) => {
    let w = 0;
    for (let x = x0; x < x1; x += 1) if (g.px[y * g.width + x] >= PAPER) w += 1;
    return w / Math.max(1, x1 - x0) >= 0.985;
  };
  const colWhite = (x: number, y0: number, y1: number) => {
    let w = 0;
    for (let y = y0; y < y1; y += 1) if (g.px[y * g.width + x] >= PAPER) w += 1;
    return w / Math.max(1, y1 - y0) >= 0.985;
  };
  const bands = spans(Array.from({ length: g.height }, (_, y) => rowWhite(y, 0, g.width)), min);
  const boxes: Box[] = [];
  for (const [y0, y1] of bands) {
    let cols = spans(Array.from({ length: g.width }, (_, x) => colWhite(x, y0, y1)), min);
    if (rtl) cols = [...cols].reverse();
    for (const [x0, x1] of cols) {
      boxes.push({ x: r4(x0 / g.width), y: r4(y0 / g.height), w: r4((x1 - x0) / g.width), h: r4((y1 - y0) / g.height) });
    }
  }
  return boxes.length === n ? boxes : null;
};

/** A drawn page's panels from its white gutters (reading order), or null. Never throws. */
export async function gutterScan(dataUrl: string, n: number, rtl = false): Promise<Box[] | null> {
  try {
    return gutterScanGrey(await greyCopy(dataUrl, 640), n, rtl);
  } catch (err) {
    logger.warn('comic_gutter_scan_failed', { message: String((err as Error)?.message || err) });
    return null;
  }
}
