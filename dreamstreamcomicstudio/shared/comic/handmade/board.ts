// The child's cover as the comic's style board and the figures' crops: software only, on the cleaned cover. Pure.
//
//   removeRules    the notebook's printed lines (the blue rules and the red margin) become white: a pixel within a rule's
//                  band whose hue is within ±15° of the rule's, whose tone is near the rule's, and that neither is ink
//                  nor touches ink. Crayon of the same hue is darker or stronger than a printed rule, so it stays.
//   whitenPaper    the paper itself becomes white (the art is drawn on white; the paper is laid under it afterwards).
//   whitenBoxes    the title and the by-line become white: the artist's name never reaches an image model.
//   drawingBounds  the drawing's extent (ink and crayon, writing left out) plus 4 %.
//   cropFigure     a figure's box plus 8 %, rules removed, on white, padded to 3:4.

import { chromaOf, crop as cropRect, fromHex, lumaOf, makeImage, type Rgba } from './image.js';
import { boxMask, isCrayon, isMarker } from './fingerprint.js';
import type { Box1000, PaperSpec } from './types.js';

const WHITE: [number, number, number] = [255, 255, 255];

/** Hue in degrees (0..360) of an RGB colour; NaN for a grey. */
export const hueOf = (r: number, g: number, b: number): number => {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 1) return Number.NaN;
  let hue: number;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue *= 60;
  return hue < 0 ? hue + 360 : hue;
};

const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

const copy = (img: Rgba): Rgba => ({ w: img.w, h: img.h, data: new Uint8ClampedArray(img.data) });

const setPx = (img: Rgba, i: number, c: readonly [number, number, number]) => {
  img.data[i * 4] = c[0];
  img.data[i * 4 + 1] = c[1];
  img.data[i * 4 + 2] = c[2];
  img.data[i * 4 + 3] = 255;
};

/** Marker ink and its 1-pixel ring (rules are never whitened against a line the child drew). */
const inkNear = (img: Rgba): Uint8Array => {
  const { w, h, data } = img;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) if (isMarker(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])) ink[i] = 1;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!ink[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const xx = x + dx;
          if (xx >= 0 && xx < w) out[yy * w + xx] = 1;
        }
      }
    }
  }
  return out;
};

interface RuleInk {
  hue: number;
  luma: number;
  chroma: number;
}
const inkOf = (hex: string): RuleInk | null => {
  const c = fromHex(hex);
  if (!c) return null;
  const hue = hueOf(c[0], c[1], c[2]);
  return Number.isNaN(hue) ? null : { hue, luma: lumaOf(c[0], c[1], c[2]), chroma: chromaOf(c[0], c[1], c[2]) };
};

/** The pixel looks like a printed rule of this colour (±15° hue, near its tone, not stronger than it). */
const ruleLike = (r: number, g: number, b: number, rule: RuleInk): boolean => {
  const hue = hueOf(r, g, b);
  if (Number.isNaN(hue) || hueDistance(hue, rule.hue) > 15) return false;
  const chroma = chromaOf(r, g, b);
  return Math.abs(lumaOf(r, g, b) - rule.luma) <= 45 && chroma <= rule.chroma * 1.6 + 24 && chroma >= 8;
};

/**
 * The image with the notebook's rules and margin turned white. A rule's band is its measured width plus 2 px each side
 * (and a slight tilt the straightening left is covered by the hue test). Without a measured paper: unchanged.
 */
export const removeRules = (img: Rgba, paper: PaperSpec | undefined): Rgba => {
  const out = copy(img);
  if (!paper?.rule && !paper?.margin) return out;
  const { w, h, data } = img;
  const near = inkNear(img);
  const rule = paper.rule ? inkOf(paper.rule.color) : null;
  if (paper.rule && rule && paper.rule.pitch > 0) {
    const pitch = paper.rule.pitch * h;
    const half = Math.max(1, (paper.rule.width * h) / 2) + 2;
    for (let y = 0; y < h; y += 1) {
      const k = Math.round((y - paper.rule.first * h) / pitch);
      const yc = paper.rule.first * h + k * pitch;
      if (Math.abs(y - yc) > half) continue;
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        if (near[i]) continue;
        if (ruleLike(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], rule)) setPx(out, i, WHITE);
      }
    }
  }
  const margin = paper.margin ? inkOf(paper.margin.color) : null;
  if (paper.margin && margin) {
    const xc = paper.margin.x * w;
    const half = Math.max(3, w * 0.004);
    for (let x = Math.max(0, Math.floor(xc - half)); x <= Math.min(w - 1, Math.ceil(xc + half)); x += 1) {
      for (let y = 0; y < h; y += 1) {
        const i = y * w + x;
        if (near[i]) continue;
        if (ruleLike(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], margin)) setPx(out, i, WHITE);
      }
    }
  }
  return out;
};

/** Paper (light, near-grey, neither ink nor crayon) becomes white. */
export const whitenPaper = (img: Rgba): Rgba => {
  const out = copy(img);
  const { w, h, data } = img;
  for (let i = 0; i < w * h; i += 1) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    if (isMarker(r, g, b) || isCrayon(r, g, b)) continue;
    if (lumaOf(r, g, b) >= 150 && chromaOf(r, g, b) < 40) setPx(out, i, WHITE);
  }
  return out;
};

/** Boxes (per-mille) turned white, each grown by `pad` of the page on every side. */
export const whitenBoxes = (img: Rgba, boxes: readonly Box1000[], pad = 10): Rgba => {
  const out = copy(img);
  const grown = boxes.map((b): Box1000 => [b[0] - pad, b[1] - pad, b[2] + 2 * pad, b[3] + 2 * pad]);
  const mask = boxMask(img.w, img.h, grown);
  for (let i = 0; i < img.w * img.h; i += 1) if (mask[i]) setPx(out, i, WHITE);
  return out;
};

/** Pixel rect {x, y, w, h} of a per-mille box grown by `grow` (a fraction of the box), clipped to the image. */
export const rectOfBox = (img: Pick<Rgba, 'w' | 'h'>, box: Box1000, grow = 0): { x: number; y: number; w: number; h: number } => {
  const gx = (box[2] * grow) / 1000;
  const gy = (box[3] * grow) / 1000;
  const x0 = Math.max(0, Math.floor((box[0] / 1000 - gx) * img.w));
  const y0 = Math.max(0, Math.floor((box[1] / 1000 - gy) * img.h));
  const x1 = Math.min(img.w, Math.ceil(((box[0] + box[2]) / 1000 + gx) * img.w));
  const y1 = Math.min(img.h, Math.ceil(((box[1] + box[3]) / 1000 + gy) * img.h));
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
};

/**
 * Where the drawing is (ink and crayon), writing left out, plus 4 % of the page each side; a 2 % border band is ignored
 * (the edge of the paper). The whole page when nothing is drawn.
 */
export const drawingBounds = (img: Rgba, exclude: readonly Box1000[] = []): Box1000 => {
  const { w, h, data } = img;
  const skip = exclude.length ? boxMask(w, h, exclude) : undefined;
  const bx = Math.floor(w * 0.02);
  const by = Math.floor(h * 0.02);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = by; y < h - by; y += 1) {
    for (let x = bx; x < w - bx; x += 1) {
      const i = y * w + x;
      if (skip?.[i]) continue;
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      if (!isMarker(r, g, b) && !isCrayon(r, g, b)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return [0, 0, 1000, 1000];
  const m = 0.04;
  const x0 = Math.max(0, minX / w - m);
  const y0 = Math.max(0, minY / h - m);
  const x1 = Math.min(1, (maxX + 1) / w + m);
  const y1 = Math.min(1, (maxY + 1) / h + m);
  return [Math.round(x0 * 1000), Math.round(y0 * 1000), Math.round((x1 - x0) * 1000), Math.round((y1 - y0) * 1000)];
};

/** The image padded with white to `aspect` (w/h), centred; never cropped. */
export const padToAspect = (img: Rgba, aspect: number, fill: [number, number, number] = WHITE): Rgba => {
  const want = aspect > 0 ? aspect : 0.75;
  let W = img.w;
  let H = img.h;
  if (W / H > want) H = Math.ceil(W / want);
  else W = Math.ceil(H * want);
  if (W === img.w && H === img.h) return img;
  const out = makeImage(W, H, fill);
  const ox = Math.floor((W - img.w) / 2);
  const oy = Math.floor((H - img.h) / 2);
  for (let y = 0; y < img.h; y += 1) out.data.set(img.data.subarray(y * img.w * 4, (y + 1) * img.w * 4), ((y + oy) * W + ox) * 4);
  return out;
};

/**
 * The drawing-only style board: rules and paper white, the title and by-line boxes white, cropped to the drawing plus 4 %.
 * Returns the image and the crop (per-mille of the cover).
 */
export const boardOf = (cover: Rgba, opts: { paper?: PaperSpec; writing?: readonly Box1000[] }): { image: Rgba; box: Box1000 } => {
  const writing = opts.writing ?? [];
  const clean = whitenBoxes(whitenPaper(removeRules(cover, opts.paper)), writing);
  const box = drawingBounds(clean, writing);
  const r = rectOfBox(clean, box);
  return { image: cropRect(clean, r.x, r.y, r.w, r.h), box };
};

/** The paper's own tone around a crop: the median of its edge pixels per channel (the figure sits inside its margin). */
const edgeTone = (img: Rgba): [number, number, number] => {
  const ch: number[][] = [[], [], []];
  const take = (x: number, y: number) => {
    const i = (y * img.w + x) * 4;
    for (let c = 0; c < 3; c += 1) ch[c].push(img.data[i + c]);
  };
  for (let x = 0; x < img.w; x += 1) {
    take(x, 0);
    take(x, img.h - 1);
  }
  for (let y = 1; y < img.h - 1; y += 1) {
    take(0, y);
    take(img.w - 1, y);
  }
  const median = (v: number[]) => (v.length ? v.sort((a, b) => a - b)[Math.floor(v.length / 2)] : 255);
  return [median(ch[0]), median(ch[1]), median(ch[2])];
};

/**
 * A figure (or a thing) from a page: its box plus 8 %, rules and paper white, writing white, padded to 3:4. `asDrawn`
 * (a figure used exactly as drawn): every mark kept as it is, light pencil included, padded with the paper's own tone.
 */
export const cropFigure = (page: Rgba, box: Box1000, opts: { paper?: PaperSpec; writing?: readonly Box1000[]; asDrawn?: boolean } = {}): Rgba => {
  const r = rectOfBox(page, box, 0.08);
  const piece = cropRect(page, r.x, r.y, r.w, r.h);
  if (opts.asDrawn) return padToAspect(piece, 3 / 4, edgeTone(piece));
  // The writing boxes in the crop's own per-mille frame.
  const writing = (opts.writing ?? []).map((b): Box1000 => [
    ((b[0] / 1000) * page.w - r.x) / r.w * 1000,
    ((b[1] / 1000) * page.h - r.y) / r.h * 1000,
    ((b[2] / 1000) * page.w) / r.w * 1000,
    ((b[3] / 1000) * page.h) / r.h * 1000
  ]);
  // The paper's rules keep their place: re-expressed in the crop's frame.
  const paper: PaperSpec | undefined = opts.paper
    ? {
        ...opts.paper,
        ...(opts.paper.rule ? { rule: { ...opts.paper.rule, pitch: (opts.paper.rule.pitch * page.h) / r.h, first: (opts.paper.rule.first * page.h - r.y) / r.h, width: (opts.paper.rule.width * page.h) / r.h } } : {}),
        ...(opts.paper.margin ? { margin: { ...opts.paper.margin, x: (opts.paper.margin.x * page.w - r.x) / r.w } } : {})
      }
    : undefined;
  const clean = whitenBoxes(whitenPaper(removeRules(piece, paper)), writing, 0);
  return padToAspect(clean, 3 / 4);
};
