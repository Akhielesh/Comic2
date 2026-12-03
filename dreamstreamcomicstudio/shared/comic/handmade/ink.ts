// A figure's box tightened to the ink the child drew inside it (the reading model's boxes are loose). Pure.

import { chromaOf, lumaOf, type Rgba } from './image.js';
import type { Box1000 } from './types.js';

/** Ink: dark marker or chromatic crayon (paper is light and grey). */
const isInk = (r: number, g: number, b: number) => lumaOf(r, g, b) < 150 || chromaOf(r, g, b) > 60;

/**
 * The box shrunk to the ink inside it, with a 2 % margin (of the page); the box as it was when it holds almost no ink
 * (under 1 % of its area), so a faint drawing never collapses to a point.
 */
export const tightenToInk = (img: Rgba, box: Box1000): Box1000 => {
  const x0 = Math.max(0, Math.floor((box[0] / 1000) * img.w));
  const y0 = Math.max(0, Math.floor((box[1] / 1000) * img.h));
  const x1 = Math.min(img.w, Math.ceil(((box[0] + box[2]) / 1000) * img.w));
  const y1 = Math.min(img.h, Math.ceil(((box[1] + box[3]) / 1000) * img.h));
  let minX = x1;
  let minY = y1;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * img.w + x) * 4;
      if (!isInk(img.data[i], img.data[i + 1], img.data[i + 2])) continue;
      count += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const area = Math.max(1, (x1 - x0) * (y1 - y0));
  if (maxX < 0 || count < area * 0.01) return box;
  const mx = img.w * 0.02;
  const my = img.h * 0.02;
  const nx0 = Math.max(x0, minX - mx);
  const ny0 = Math.max(y0, minY - my);
  const nx1 = Math.min(x1, maxX + 1 + mx);
  const ny1 = Math.min(y1, maxY + 1 + my);
  const out: Box1000 = [Math.round((nx0 / img.w) * 1000), Math.round((ny0 / img.h) * 1000), Math.round(((nx1 - nx0) / img.w) * 1000), Math.round(((ny1 - ny0) / img.h) * 1000)];
  return out[2] > 0 && out[3] > 0 ? out : box;
};
