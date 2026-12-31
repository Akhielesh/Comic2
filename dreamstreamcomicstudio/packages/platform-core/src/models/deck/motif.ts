/**
 * The shapes of a look on its opening, section and closing slides. They come from the deck's own title, so a deck
 * keeps its picture from one day to the next, and two decks in the same look do not share one.
 */
import type { Ink, Look } from './looks.js';
import type { Box, SceneShape } from './scene.js';

/** A small, fixed run of numbers from 0 to 1 that starts at the words. */
export const seeded = (words: string): (() => number) => {
  let h = 2166136261;
  for (let i = 0; i < words.length; i++) {
    h ^= words.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
};

type Draw = (shape: SceneShape['shape'], box: Box, fill: Ink, corner?: SceneShape['corner']) => void;

const CORNERS: NonNullable<SceneShape['corner']>[] = ['tl', 'tr', 'br', 'bl'];

/** The shapes that fill `region`, back to front. */
export const motifShapes = (look: Look, region: Box, words: string, id: string): SceneShape[] => {
  const out: SceneShape[] = [];
  const rnd = seeded(words);
  const [X, Y, W, H] = region;
  const inks = look.motifInks;
  const pick = (not?: Ink): Ink => {
    const from = inks.filter((c) => c !== not && c !== look.cover.bg);
    return from[Math.floor(rnd() * from.length)] || inks[0];
  };
  const draw: Draw = (shape, box, fill, corner) => {
    const [x, y, w, h] = box;
    // Nothing leaves the region (a slide has no outside).
    if (w <= 0 || h <= 0) return;
    out.push({ kind: 'shape', id: `${id}-${out.length + 1}`, box: [x, y, w, h], layer: 'back', shape, fill, ...(corner ? { corner } : {}) });
  };
  switch (look.motif) {
    case 'quarters': {
      const cols = Math.max(2, Math.round(W / 96));
      const rows = Math.max(1, Math.round(H / 100));
      const w = W / cols;
      const h = H / rows;
      let last = '';
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cell: Box = [X + c * w, Y + r * h, w, h];
          const roll = rnd();
          const ground = pick(last);
          last = ground;
          if (roll < 0.16) continue;
          if (roll < 0.34) {
            draw('quarter', cell, ground, CORNERS[Math.floor(rnd() * 4)]);
          } else if (roll < 0.74) {
            draw('rect', cell, ground);
            draw('quarter', cell, pick(ground), CORNERS[Math.floor(rnd() * 4)]);
          } else if (roll < 0.9) {
            draw('rect', cell, ground);
            const d = Math.min(w, h) * 0.56;
            draw('ellipse', [cell[0] + (w - d) / 2, cell[1] + (h - d) / 2, d, d], pick(ground));
          } else draw('ellipse', cell, ground);
        }
      }
      break;
    }
    case 'dots': {
      const step = Math.max(36, Math.min(W, H) / 5);
      const cols = Math.max(2, Math.floor(W / step));
      const rows = Math.max(2, Math.floor(H / step));
      const gx = W / cols;
      const gy = H / rows;
      const lift = rnd() * 3;
      const special = Math.floor(rnd() * cols * rows);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const wave = 0.5 + 0.5 * Math.sin(lift + c * 0.75 + r * 0.95);
          const grow = 0.35 + 0.65 * (c / Math.max(1, cols - 1));
          const d = Math.min(gx, gy) * (0.14 + 0.62 * wave * grow);
          const strong = r * cols + c === special;
          const ink = strong ? inks[3] : inks[wave > 0.66 ? 0 : wave > 0.33 ? 1 : 2];
          draw('ellipse', [X + (c + 0.5) * gx - d / 2, Y + (r + 0.5) * gy - d / 2, d, d], look.id === 'classroom' && !strong && ink === look.cover.bg ? inks[0] : ink);
        }
      }
      break;
    }
    case 'rings': {
      // Half and quarter rings that open from the outer corner, the smallest the brightest.
      const low = Y > 0 || H > W;
      const steps = 5;
      const order = [inks[3], inks[2], inks[1], inks[0], look.cover.bg];
      for (let i = 0; i < steps; i++) {
        const k = 1 - i * 0.19;
        const w = W * k;
        const h = Math.min(H, W * 1.02) * k;
        draw('quarter', [X + W - w, low ? Y + H - h : Y, w, h], order[i], low ? 'br' : 'tr');
      }
      break;
    }
    case 'hills': {
      const sun = H * 0.42;
      draw('ellipse', [X + W * (0.62 + rnd() * 0.16), Y + H * 0.02, sun, sun], inks[2]);
      draw('quarter', [X, Y + H * 0.3, W * (0.5 + rnd() * 0.1), H * 0.7], inks[3], 'bl');
      draw('quarter', [X + W * 0.34, Y + H * 0.2, W * 0.66, H * 0.8], inks[0], 'br');
      draw('quarter', [X, Y + H * 0.56, W * (0.66 + rnd() * 0.12), H * 0.44], inks[1], 'bl');
      draw('quarter', [X + W * 0.62, Y + H * 0.68, W * 0.38, H * 0.32], inks[3], 'br');
      break;
    }
    case 'bars': {
      const n = Math.max(6, Math.round(W / 34));
      const w = W / n;
      const lift = rnd() * 6;
      for (let i = 0; i < n; i++) {
        const wave = 0.5 + 0.28 * Math.sin(lift + i * 0.62) + 0.22 * Math.sin(lift * 2 + i * 1.7);
        const h = H * (0.22 + 0.74 * Math.max(0, Math.min(1, wave)));
        draw('rect', [X + i * w, Y + H - h, w * 0.72, h], inks[[2, 1, 2, 0][Math.floor(rnd() * 4)]]);
      }
      break;
    }
    case 'steps': {
      const n = Math.max(3, Math.round(W / 58));
      const w = W / n;
      for (let i = 0; i < n; i++) {
        const h = (H * (i + 1.4)) / (n + 1.4);
        draw('rect', [X + i * w, Y + H - h, w, h], [inks[1], inks[3], inks[0]][i % 3 === n % 3 ? 2 : i % 2]);
      }
      draw('ellipse', [X + w * 0.2, Y + H * 0.2, w * 0.62, w * 0.62], inks[2]);
      break;
    }
    case 'stripes': {
      let y = Y;
      let t = H * 0.045;
      let i = 0;
      while (y + t <= Y + H * 0.98) {
        draw('rect', [X, y, W, t], inks[0]);
        y += t + H * 0.07;
        t *= 1.42;
        i++;
        if (i > 9) break;
      }
      const d = Math.min(W, H) * 0.7;
      draw('ellipse', [X + W * (0.08 + rnd() * 0.2), Y + (H - d) / 2, d, d], inks[1]);
      break;
    }
  }
  return out;
};
