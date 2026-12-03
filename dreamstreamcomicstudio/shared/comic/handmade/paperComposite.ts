// A drawn page laid on the child's notebook paper (Handmade Books, $0): the image model draws on plain white, and
// code lays the measured paper under it. Pure; the server (server/src/comic/handmade/paper.ts) decodes and encodes
// with sharp and multiplies there.
//
//   whitePoint        the art's paper-white (the brightest neutral tone) becomes 255, so the paper shows its own tone
//                     under the drawing, never a grey film. Gain capped at 1.3; a dark page is left as it is.
//   removeDrawnRules  rows of pale blue at a regular pitch (a model that drew lined paper anyway) become white. Ink,
//                     crayon, anything not pale and a pale-blue fill the rows cross (a sky) are never touched.
//   paperFor          the measured paper at the art's size (paper.ts synthesizePaper): the same rule pitch and first
//                     rule as a fraction of the page, the margin, and a faint grain seeded by the page id (the same page
//                     always gets the same grain, so a redraw never shimmers).
//   multiplyOnPaper   art × paper / 255 per channel (what sharp's `multiply` blend does).
//
// The paper-free art is kept beside the page (VersionMeta.paperless): edits and panel fixes start from it, so the
// lines never double. paperlessArtAsync and paperForAsync are the same pixels in row bands with a yield between them:
// the server's finish uses those, so a 2K page never holds the event loop for a whole pass.

import { chromaOf, forRows, lumaOf, quantileByte, type Rgba, type YieldFn } from './image.js';
import { findRules, paperRowPainter, synthesizePaper } from './paper.js';
import { isMarker } from './fingerprint.js';
import type { PaperSpec } from './types.js';

const copy = (img: Rgba): Rgba => ({ w: img.w, h: img.h, data: new Uint8ClampedArray(img.data) });

/** A stable seed for a page's grain (FNV-1a of its id). */
export const paperSeedOf = (id: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % 2147483647 || 1;
};

/** The per-channel gain that maps the art's paper-white to 255 (from the brightest near-neutral tones), or null. */
const whiteGain = (img: Rgba): number[] | null => {
  const { w, h, data } = img;
  const n = w * h;
  const step = Math.max(1, Math.floor(n / 50000));
  const r: number[] = [];
  const g: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < n; i += step) {
    const p = i * 4;
    if (chromaOf(data[p], data[p + 1], data[p + 2]) > 24) continue;
    r.push(data[p]);
    g.push(data[p + 1]);
    b.push(data[p + 2]);
  }
  if (r.length < 50) return null;
  const q = (v: number[]) => quantileByte(Float32Array.from(v), 0.98);
  const white = [q(r), q(g), q(b)];
  // A page that is mostly dark (a night scene) has no white to find: left as drawn.
  if (Math.min(...white) < 170) return null;
  const gain = white.map((v) => Math.min(1.3, 255 / Math.max(1, v)));
  return gain.every((k) => k <= 1.002) ? null : gain;
};

/** Row y of `src` with the gain, into `out`. */
const gainRow = (src: Rgba, out: Rgba, gain: number[]) => (y: number) => {
  const { w, data } = src;
  for (let x = 0; x < w; x += 1) {
    const p = (y * w + x) * 4;
    out.data[p] = data[p] * gain[0];
    out.data[p + 1] = data[p + 1] * gain[1];
    out.data[p + 2] = data[p + 2] * gain[2];
  }
};

/** The art's paper-white mapped to 255 (per channel, from the brightest near-neutral tones). */
export const whitePoint = (img: Rgba): Rgba => {
  const gain = whiteGain(img);
  const out = copy(img);
  if (!gain) return out;
  const row = gainRow(img, out, gain);
  for (let y = 0; y < img.h; y += 1) row(y);
  return out;
};

/** Blue-ness of a pixel (a ruled line). */
const blueOf = (r: number, g: number, b: number) => b - (r + g) / 2;

/** A pixel a printed or drawn notebook rule would be: pale, bluish, never marker. */
const paleBlue = (r: number, g: number, b: number): boolean => blueOf(r, g, b) > 6 && lumaOf(r, g, b) > 150 && chromaOf(r, g, b) < 110 && !isMarker(r, g, b);

/** Row y's pale blue, into `rows[y]`. */
const paleBlueRow = (img: Rgba, rows: Float64Array) => (y: number) => {
  const { w, data } = img;
  let s = 0;
  for (let x = 0; x < w; x += 1) {
    const p = (y * w + x) * 4;
    if (paleBlue(data[p], data[p + 1], data[p + 2])) s += Math.max(0, blueOf(data[p], data[p + 1], data[p + 2]));
  }
  rows[y] = s / w;
};

/** The row profile of pale blue (the comb findRules looks for). */
export const paleBlueRows = (img: Rgba): Float64Array => {
  const rows = new Float64Array(img.h);
  const row = paleBlueRow(img, rows);
  for (let y = 0; y < img.h; y += 1) row(y);
  return rows;
};

/** Rows just outside a rule's band that tell a thin rule from a pale-blue fill (a sky, water) it crosses. */
const BAND_EDGE = 2;

/**
 * The rows findRules found in `img` (its pale-blue profile `rows`) made white, in place. Only a thin rule: in each
 * column, the band is erased only when the pixels just above and below it are not pale blue too, so a pale-blue crayon
 * sky or sea crossing the rows keeps every pixel (a rule drawn through it stays under the fill). The edge rows sit
 * between the bands (each is ±12% of the pitch), so they are read as drawn.
 */
const eraseRules = (img: Rgba, rows: Float64Array): number => {
  const found = findRules(rows, img.h);
  if (!found) return 0;
  const { w, h, data } = img;
  const half = Math.max(2, Math.round(found.pitch * 0.12));
  const paleAt = (x: number, y: number) => {
    if (y < 0 || y >= h) return false;
    const p = (y * w + x) * 4;
    return paleBlue(data[p], data[p + 1], data[p + 2]);
  };
  for (const yc of found.peaks) {
    const y0 = Math.max(0, Math.floor(yc - half));
    const y1 = Math.min(h - 1, Math.ceil(yc + half));
    for (let x = 0; x < w; x += 1) {
      let fill = false;
      for (let d = 1; d <= BAND_EDGE && !fill; d += 1) fill = paleAt(x, y0 - d) || paleAt(x, y1 + d);
      if (fill) continue;
      for (let y = y0; y <= y1; y += 1) {
        const p = (y * w + x) * 4;
        if (!paleBlue(data[p], data[p + 1], data[p + 2])) continue;
        data[p] = 255;
        data[p + 1] = 255;
        data[p + 2] = 255;
      }
    }
  }
  return found.peaks.length;
};

/** Rows of pale blue at a regular pitch become white; returns the art and how many rows were found. */
export const removeDrawnRules = (img: Rgba): { img: Rgba; rows: number } => {
  const out = copy(img);
  return { img: out, rows: eraseRules(out, paleBlueRows(img)) };
};

/** The clean, paper-free art of a drawn page (what the page is laid on the paper from, and what edits start from). */
export const paperlessArt = (img: Rgba): { img: Rgba; drawnRules: number } => {
  const removed = removeDrawnRules(whitePoint(img));
  return { img: removed.img, drawnRules: removed.rows };
};

/**
 * paperlessArt in row bands, awaiting `tick` between them (image.ts forRows): the same pixels, without holding the
 * server's event loop for a whole 2K page at a time.
 */
export const paperlessArtAsync = async (img: Rgba, tick?: YieldFn): Promise<{ img: Rgba; drawnRules: number }> => {
  const gain = whiteGain(img);
  const white = copy(img);
  if (gain) await forRows(img.h, tick, gainRow(img, white, gain));
  const rows = new Float64Array(white.h);
  await forRows(white.h, tick, paleBlueRow(white, rows));
  // Erased in place, like removeDrawnRules: only rows near a found rule are visited.
  return { img: white, drawnRules: eraseRules(white, rows) };
};

/** The measured paper at the art's size, seeded by the page. */
export const paperFor = (spec: PaperSpec, w: number, h: number, seed: number): Rgba => synthesizePaper(spec, w, h, { seed, grain: 0.8 });

/** paperFor in row bands, awaiting `tick` between them: the same sheet. */
export const paperForAsync = async (spec: PaperSpec, w: number, h: number, seed: number, tick?: YieldFn): Promise<Rgba> => {
  const img: Rgba = { data: new Uint8ClampedArray(w * h * 4), w, h };
  await forRows(h, tick, paperRowPainter(img, spec, { x: 0, y: 0, w, h }, { seed, grain: 0.8 }));
  return img;
};

/** art × paper / 255 (both the same size). */
export const multiplyOnPaper = (art: Rgba, paper: Rgba): Rgba => {
  if (art.w !== paper.w || art.h !== paper.h) throw new Error('The paper must be the size of the art.');
  const out: Rgba = { w: art.w, h: art.h, data: new Uint8ClampedArray(art.data.length) };
  for (let i = 0; i < art.data.length; i += 4) {
    out.data[i] = (art.data[i] * paper.data[i]) / 255;
    out.data[i + 1] = (art.data[i + 1] * paper.data[i + 1]) / 255;
    out.data[i + 2] = (art.data[i + 2] * paper.data[i + 2]) / 255;
    out.data[i + 3] = 255;
  }
  return out;
};

/** The rules a sheet of this paper holds at height h (the count and the rows, px). */
export const ruleRowsOf = (spec: PaperSpec, h: number): number[] => {
  const rule = spec.rule;
  if (!rule || !(rule.pitch > 0)) return [];
  const out: number[] = [];
  for (let y = rule.first * h; y < h - 0.5; y += rule.pitch * h) out.push(y);
  return out;
};
