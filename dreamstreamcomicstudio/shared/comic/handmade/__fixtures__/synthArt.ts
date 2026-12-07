// Synthetic drawings on white for the style meter and the paper composite (seeded, deterministic). Never a real
// child's drawing: generated shapes only.
//
//   'hand'      thick, wobbly black marker outlines; crayon filled in hatching strokes with white gaps, sometimes past
//               the lines; round heads with dot eyes; a cover-like look.
//   'polished'  the same scene as a polished twin: thin, even outlines and smooth shaded gradients (a highlight on top,
//               darker below), the look the meter must tell apart.
//
// `rules`: the model drew notebook lines anyway (pale blue rows at a pitch), for the drawn-rule removal.

import { makeImage, seededRandom, type Rgba } from '../image.js';
import { CRAYONS, MARKER, type RGB } from './synthNotebook.js';

export interface SynthArtOptions {
  seed?: number;
  w?: number;
  h?: number;
  style?: 'hand' | 'polished';
  /** The outline's width (px), when it is not the style's own. */
  line?: number;
  /** Pale blue rows drawn across the page every `pitch` px (a model that drew lined paper). */
  rules?: { pitch: number; first: number; color?: RGB };
}

export type Shape = { kind: 'circle'; cx: number; cy: number; r: number; fill: RGB } | { kind: 'poly'; pts: [number, number][]; fill: RGB };

export const inside = (s: Shape, x: number, y: number): boolean => {
  if (s.kind === 'circle') return (x - s.cx) ** 2 + (y - s.cy) ** 2 <= s.r * s.r;
  let c = false;
  const p = s.pts;
  for (let i = 0, j = p.length - 1; i < p.length; j = i, i += 1) {
    const [xi, yi] = p[i];
    const [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

export const outlineOf = (s: Shape): [number, number][] => {
  if (s.kind === 'poly') return [...s.pts, s.pts[0]];
  const out: [number, number][] = [];
  for (let k = 0; k <= 48; k += 1) {
    const a = (k / 48) * Math.PI * 2;
    out.push([s.cx + Math.cos(a) * s.r, s.cy + Math.sin(a) * s.r]);
  }
  return out;
};

export const put = (img: Rgba, x: number, y: number, c: RGB, a = 1) => {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= img.w || yi >= img.h) return;
  const p = (yi * img.w + xi) * 4;
  img.data[p] += (c[0] - img.data[p]) * a;
  img.data[p + 1] += (c[1] - img.data[p + 1]) * a;
  img.data[p + 2] += (c[2] - img.data[p + 2]) * a;
};

export const stroke = (img: Rgba, x0: number, y0: number, x1: number, y1: number, width: number, c: RGB) => {
  const r = width / 2;
  const minX = Math.floor(Math.min(x0, x1) - r - 1);
  const maxX = Math.ceil(Math.max(x0, x1) + r + 1);
  const minY = Math.floor(Math.min(y0, y1) - r - 1);
  const maxY = Math.ceil(Math.max(y0, y1) + r + 1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2));
      const d = Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy));
      const a = Math.max(0, Math.min(1, r + 0.5 - d));
      if (a > 0) put(img, x, y, c, a);
    }
  }
};

/** The scene: two round-headed figures, a sun and a house (sizes in fractions of the page). */
export const sceneOf = (w: number, h: number, rnd: () => number): { shapes: Shape[]; strokes: [number, number, number, number][]; dots: [number, number][] } => {
  const jitter = (v: number, s: number) => v + (rnd() - 0.5) * s;
  const shapes: Shape[] = [];
  const strokes: [number, number, number, number][] = [];
  const dots: [number, number][] = [];
  const colours = [CRAYONS.red, CRAYONS.blue, CRAYONS.yellow, CRAYONS.green];
  // Sun.
  shapes.push({ kind: 'circle', cx: jitter(w * 0.82, w * 0.04), cy: jitter(h * 0.14, h * 0.03), r: w * 0.08, fill: CRAYONS.yellow });
  // House.
  const hx = jitter(w * 0.12, w * 0.04);
  const hy = jitter(h * 0.56, h * 0.04);
  const hw = w * 0.3;
  const hh = h * 0.2;
  shapes.push({ kind: 'poly', pts: [[hx, hy], [hx + hw, hy], [hx + hw, hy + hh], [hx, hy + hh]], fill: colours[Math.floor(rnd() * 4)] });
  shapes.push({ kind: 'poly', pts: [[hx - w * 0.02, hy], [hx + hw / 2, hy - h * 0.12], [hx + hw + w * 0.02, hy]], fill: CRAYONS.red });
  // Two figures: a dress (triangle), a head (circle), stick arms and legs, dot eyes and a smile.
  for (const fx of [w * 0.58, w * 0.8]) {
    const cx = jitter(fx, w * 0.03);
    const top = jitter(h * 0.42, h * 0.03);
    const head = w * 0.06;
    shapes.push({ kind: 'poly', pts: [[cx, top + head], [cx - w * 0.09, top + head + h * 0.2], [cx + w * 0.09, top + head + h * 0.2]], fill: colours[Math.floor(rnd() * 4)] });
    shapes.push({ kind: 'circle', cx, cy: top, r: head, fill: [244, 204, 170] });
    strokes.push([cx - w * 0.05, top + head + h * 0.06, cx - w * 0.13, top + head + h * 0.1]);
    strokes.push([cx + w * 0.05, top + head + h * 0.06, cx + w * 0.13, top + head + h * 0.1]);
    strokes.push([cx - w * 0.03, top + head + h * 0.2, cx - w * 0.04, top + head + h * 0.3]);
    strokes.push([cx + w * 0.03, top + head + h * 0.2, cx + w * 0.04, top + head + h * 0.3]);
    dots.push([cx - head * 0.4, top - head * 0.15], [cx + head * 0.4, top - head * 0.15]);
    strokes.push([cx - head * 0.35, top + head * 0.35, cx + head * 0.35, top + head * 0.35]);
  }
  // Ground.
  strokes.push([w * 0.04, h * 0.9, w * 0.96, h * 0.9]);
  return { shapes, strokes, dots };
};

/** A drawing on white. */
export function synthArt(opts: SynthArtOptions = {}): Rgba {
  const w = opts.w ?? 480;
  const h = opts.h ?? 640;
  const rnd = seededRandom(opts.seed ?? 1);
  const img = makeImage(w, h, [255, 255, 255]);
  const scene = sceneOf(w, h, rnd);
  const polished = opts.style === 'polished';
  const line = opts.line ?? (polished ? Math.max(1, Math.round(w * 0.0022)) : Math.max(3, Math.round(w * 0.011)));

  // Fills first, then the outlines over them.
  for (const s of scene.shapes) {
    const [minX, minY, maxX, maxY] =
      s.kind === 'circle' ? [s.cx - s.r, s.cy - s.r, s.cx + s.r, s.cy + s.r] : [Math.min(...s.pts.map((p) => p[0])), Math.min(...s.pts.map((p) => p[1])), Math.max(...s.pts.map((p) => p[0])), Math.max(...s.pts.map((p) => p[1]))];
    if (polished) {
      // Smooth shading: a highlight at the top, a darker tone at the bottom, no white showing through.
      for (let y = Math.floor(minY); y <= Math.ceil(maxY); y += 1) {
        const t = (y - minY) / Math.max(1, maxY - minY);
        const k = 1.25 - 0.65 * t;
        const c: RGB = [Math.min(255, s.fill[0] * k), Math.min(255, s.fill[1] * k), Math.min(255, s.fill[2] * k)];
        for (let x = Math.floor(minX); x <= Math.ceil(maxX); x += 1) if (inside(s, x, y)) put(img, x, y, c, 1);
      }
    } else {
      // Crayon: diagonal hatching strokes with white gaps, some running past the outline.
      const spacing = 4 + Math.floor(rnd() * 2);
      const over = w * 0.012;
      for (let y = Math.floor(minY - over); y <= Math.ceil(maxY + over); y += 1) {
        for (let x = Math.floor(minX - over); x <= Math.ceil(maxX + over); x += 1) {
          const lane = (((x + y) % spacing) + spacing) % spacing;
          if (lane > 1) continue;
          const inShape = inside(s, x, y);
          if (!inShape && !(inside(s, x - over, y) && rnd() < 0.08)) continue;
          if (rnd() < 0.18) continue;
          const v = 0.82 + rnd() * 0.18;
          put(img, x, y, s.fill, v);
        }
      }
    }
  }
  const wob = polished ? 0 : w * 0.006;
  const wobble = (v: number) => v + (rnd() - 0.5) * wob;
  for (const s of scene.shapes) {
    const pts = outlineOf(s);
    for (let i = 1; i < pts.length; i += 1) stroke(img, wobble(pts[i - 1][0]), wobble(pts[i - 1][1]), wobble(pts[i][0]), wobble(pts[i][1]), line, MARKER);
  }
  for (const [x0, y0, x1, y1] of scene.strokes) stroke(img, wobble(x0), wobble(y0), wobble(x1), wobble(y1), line, MARKER);
  for (const [x, y] of scene.dots) stroke(img, x, y, x + 0.01, y, polished ? line + 1 : line + 2, MARKER);
  if (polished) {
    // A studio finish: soft highlights and a faint background gradient.
    for (let y = 0; y < h; y += 1) {
      const k = 1 - (y / h) * 0.06;
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        if (img.data[p] > 250 && img.data[p + 1] > 250 && img.data[p + 2] > 250) {
          img.data[p] = 255 * k;
          img.data[p + 1] = 255 * k;
          img.data[p + 2] = 255 * (k + 0.03);
        }
      }
    }
  }
  if (opts.rules && opts.rules.pitch > 0) {
    const c = opts.rules.color ?? [176, 204, 232];
    for (let y = opts.rules.first; y < h; y += opts.rules.pitch) {
      const yi = Math.round(y);
      for (let x = 0; x < w; x += 1) {
        const p = (yi * w + x) * 4;
        // Drawn under the art: only on the white.
        if (img.data[p] > 245 && img.data[p + 1] > 245 && img.data[p + 2] > 245) put(img, x, yi, c, 1);
      }
    }
  }
  return img;
}
