// Design checks for covers and link cards (PUB-1; docs/features/publishing-releases.md). Pure, no network: contrast
// (WCAG relative luminance), the automatic outline when words would not read on the art, how much of a face a text
// box covers, the square-safe region link previews crop to, colour swatches taken from the art, and the distance
// between two 64-bit difference hashes (the server's dHash, 16 hex).

import type { Box } from '../doc.js';
import type { CoverTextStyle } from '../lettering/masthead.js';

export const MIN_CONTRAST = 4.5;
/** A card's important words, its rating chip and its kicker sit inside the centre square previews crop to. */
export const CARD_W = 1200;
export const CARD_H = 630;
export const SQUARE_SAFE = { x: (CARD_W - CARD_H) / 2, y: 0, w: CARD_H, h: CARD_H } as const;
/** A text box may cover at most this much of any head box. */
export const MAX_FACE_COVER = 0.05;
/** Two suggested designs differ by at least this many of 64 dHash bits. */
export const MIN_DISTINCT_BITS = 12;

const HEX = /^#?([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/;

export const parseHex = (hex: string): [number, number, number] | null => {
  const m = HEX.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const toHex = (rgb: readonly number[]): string => `#${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('')}`;

const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
/** WCAG relative luminance, 0 (black) .. 1 (white). */
export const luminance = (rgb: readonly number[]): number => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
export const luminanceOfHex = (hex: string): number | null => {
  const rgb = parseHex(hex);
  return rgb ? luminance(rgb) : null;
};
/** WCAG contrast ratio between two luminances (1..21). */
export const contrastRatio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The ink that reads on a backdrop of this luminance: near-black on light art, white on dark. */
export const inkFor = (backdrop: number): string => (contrastRatio(backdrop, 0) >= contrastRatio(backdrop, 1) ? '#111111' : '#ffffff');

/**
 * The style to draw words in so they read on a backdrop of this mean luminance (0..1): unchanged when the fill already
 * reads (≥ 4.5:1) or an outline at least 8% of the size already contrasts with the fill; else an outline in the ink
 * that reads, 12% of the size (the "automatic stroke"). Returns the style and whether it changed.
 */
export const ensureContrast = (style: CoverTextStyle, backdrop: number): { style: CoverTextStyle; changed: boolean } => {
  const fill = luminanceOfHex(style.textColor);
  if (fill === null || contrastRatio(fill, backdrop) >= MIN_CONTRAST) return { style, changed: false };
  const strokeLum = style.textStroke ? luminanceOfHex(style.textStroke.color) : null;
  if (style.textStroke && style.textStroke.width >= 0.08 && strokeLum !== null && contrastRatio(strokeLum, fill) >= MIN_CONTRAST) return { style, changed: false };
  const ink = contrastRatio(fill, 0) >= contrastRatio(fill, 1) ? '#111111' : '#ffffff';
  return { style: { ...style, textStroke: { color: ink, width: 0.12 } }, changed: true };
};

/** How much of the face a box covers (0..1 of the face's area). */
export const faceCover = (box: Box, face: Box): number => {
  const w = Math.min(box.x + box.w, face.x + face.w) - Math.max(box.x, face.x);
  const h = Math.min(box.y + box.h, face.y + face.h) - Math.max(box.y, face.y);
  const area = face.w * face.h;
  return w > 0 && h > 0 && area > 0 ? (w * h) / area : 0;
};
/** True when no face is covered by more than MAX_FACE_COVER. */
export const facesClear = (boxes: readonly Box[], faces: readonly Box[]): boolean => boxes.every((b) => faces.every((f) => faceCover(b, f) <= MAX_FACE_COVER + 1e-9));

/** True when a rectangle (card pixels) lies inside the centre square. */
export const squareSafe = (r: { x: number; y: number; w: number; h: number }): boolean =>
  r.x >= SQUARE_SAFE.x - 0.5 && r.y >= SQUARE_SAFE.y - 0.5 && r.x + r.w <= SQUARE_SAFE.x + SQUARE_SAFE.w + 0.5 && r.y + r.h <= SQUARE_SAFE.y + SQUARE_SAFE.h + 0.5;

/** Bits that differ between two 16-hex dHashes (64 when either is malformed). */
export const hammingHex = (a: string, b: string): number => {
  if (!/^[0-9a-f]{16}$/i.test(a) || !/^[0-9a-f]{16}$/i.test(b)) return 64;
  let bits = 0;
  for (let i = 0; i < 16; i += 4) {
    let x = parseInt(a.slice(i, i + 4), 16) ^ parseInt(b.slice(i, i + 4), 16);
    while (x) {
      bits += x & 1;
      x >>>= 1;
    }
  }
  return bits;
};

/**
 * Up to `n` colours that tell this art apart, from its RGBA pixels (any size; a small thumbnail is enough): pixels are
 * binned on a 4×4×4 grid, near-grey and near-black/white bins are passed over when colourful ones exist, and the most
 * filled bins are returned as their mean colour, each at least a step apart. Deterministic.
 */
export const swatchesOf = (pixels: ArrayLike<number>, n = 5): string[] => {
  const bins = new Map<number, { r: number; g: number; b: number; count: number }>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const key = ((r >> 6) << 4) | ((g >> 6) << 2) | (b >> 6);
    const bin = bins.get(key) ?? { r: 0, g: 0, b: 0, count: 0 };
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bin.count += 1;
    bins.set(key, bin);
  }
  const all = [...bins.entries()].map(([key, v]) => ({ key, rgb: [v.r / v.count, v.g / v.count, v.b / v.count], count: v.count }));
  const chroma = (rgb: number[]) => Math.max(...rgb) - Math.min(...rgb);
  const colourful = all.filter((x) => chroma(x.rgb) >= 40);
  const pool = (colourful.length >= Math.min(n, 2) ? colourful : all).sort((a, b) => b.count - a.count || a.key - b.key);
  const out: number[][] = [];
  for (const x of pool) {
    if (out.some((o) => Math.abs(o[0] - x.rgb[0]) + Math.abs(o[1] - x.rgb[1]) + Math.abs(o[2] - x.rgb[2]) < 60)) continue;
    out.push(x.rgb);
    if (out.length >= n) break;
  }
  return out.map(toHex);
};

/** Mean relative luminance of RGBA pixels (transparent ones skipped); 0.5 when there are none. */
export const meanLuminance = (pixels: ArrayLike<number>): number => {
  let sum = 0;
  let count = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    sum += luminance([pixels[i], pixels[i + 1], pixels[i + 2]]);
    count += 1;
  }
  return count ? sum / count : 0.5;
};
