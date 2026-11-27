// A drawn page laid on the child's notebook paper (Handmade Books, $0): the image model draws on plain white, and
// code lays the measured paper under it. Pure; the server (server/src/comic/handmade/paper.ts) decodes and encodes
// with sharp and multiplies there.
//
//   whitePoint        the art's paper-white (the brightest neutral tone) becomes 255, so the paper shows its own tone
//                     under the drawing, never a grey film. Gain capped at 1.3; a dark page is left as it is.
//   removeDrawnRules  rows of pale blue at a regular pitch (a model that drew lined paper anyway) become white. Ink,
//                     crayon and anything not pale are never touched.
//   paperFor          the measured paper at the art's size (paper.ts synthesizePaper): the same rule pitch and first
//                     rule as a fraction of the page, the margin, and a faint grain seeded by the page id (the same page
//                     always gets the same grain, so a redraw never shimmers).
//   multiplyOnPaper   art × paper / 255 per channel (what sharp's `multiply` blend does).
//
// The paper-free art is kept beside the page (VersionMeta.paperless): edits and panel fixes start from it, so the
// lines never double.

import { chromaOf, lumaOf, quantileByte, type Rgba } from './image.js';
import { findRules, synthesizePaper } from './paper.js';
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

/** The art's paper-white mapped to 255 (per channel, from the brightest near-neutral tones). */
export const whitePoint = (img: Rgba): Rgba => {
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
  if (r.length < 50) return copy(img);
  const q = (v: number[]) => quantileByte(Float32Array.from(v), 0.98);
  const white = [q(r), q(g), q(b)];
  // A page that is mostly dark (a night scene) has no white to find: left as drawn.
  if (Math.min(...white) < 170) return copy(img);
  const gain = white.map((v) => Math.min(1.3, 255 / Math.max(1, v)));
  if (gain.every((k) => k <= 1.002)) return copy(img);
  const out = copy(img);
  for (let i = 0; i < n; i += 1) {
    const p = i * 4;
    out.data[p] = data[p] * gain[0];
    out.data[p + 1] = data[p + 1] * gain[1];
    out.data[p + 2] = data[p + 2] * gain[2];
  }
  return out;
};

/** Blue-ness of a pixel (a ruled line). */
const blueOf = (r: number, g: number, b: number) => b - (r + g) / 2;

/** A pixel a printed or drawn notebook rule would be: pale, bluish, never marker. */
const paleBlue = (r: number, g: number, b: number): boolean => blueOf(r, g, b) > 6 && lumaOf(r, g, b) > 150 && chromaOf(r, g, b) < 110 && !isMarker(r, g, b);

/** The row profile of pale blue (the comb findRules looks for). */
export const paleBlueRows = (img: Rgba): Float64Array => {
  const { w, h, data } = img;
  const rows = new Float64Array(h);
  for (let y = 0; y < h; y += 1) {
    let s = 0;
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      if (paleBlue(data[p], data[p + 1], data[p + 2])) s += Math.max(0, blueOf(data[p], data[p + 1], data[p + 2]));
    }
    rows[y] = s / w;
  }
  return rows;
};

/** Rows of pale blue at a regular pitch become white; returns the art and how many rows were found. */
export const removeDrawnRules = (img: Rgba): { img: Rgba; rows: number } => {
  const rows = paleBlueRows(img);
  const found = findRules(rows, img.h);
  if (!found) return { img: copy(img), rows: 0 };
  const out = copy(img);
  const { w, h, data } = img;
  const half = Math.max(2, Math.round(found.pitch * 0.12));
  for (const yc of found.peaks) {
    for (let y = Math.max(0, Math.floor(yc - half)); y <= Math.min(h - 1, Math.ceil(yc + half)); y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        if (!paleBlue(data[p], data[p + 1], data[p + 2])) continue;
        out.data[p] = 255;
        out.data[p + 1] = 255;
        out.data[p + 2] = 255;
      }
    }
  }
  return { img: out, rows: found.peaks.length };
};

/** The clean, paper-free art of a drawn page (what the page is laid on the paper from, and what edits start from). */
export const paperlessArt = (img: Rgba): { img: Rgba; drawnRules: number } => {
  const removed = removeDrawnRules(whitePoint(img));
  return { img: removed.img, drawnRules: removed.rows };
};

/** The measured paper at the art's size, seeded by the page. */
export const paperFor = (spec: PaperSpec, w: number, h: number, seed: number): Rgba => synthesizePaper(spec, w, h, { seed, grain: 0.8 });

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
