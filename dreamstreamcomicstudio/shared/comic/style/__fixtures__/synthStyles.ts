// Synthetic drawings in six media for "Your drawings lead" (seeded, deterministic): the same scene as synthArt (two
// round-headed figures, a sun, a house, the ground) drawn as marker and crayon, ink pen, pencil, watercolour, flat
// digital colour and screentone. Generated shapes only: never a person's drawing.
//
// synthTwin is each drawing's polished twin: the very same scene in the generic studio finish an image model drifts to
// (thin even outlines, smooth shaded gradients, full colour, a tinted background, extra fine detail). The same-hand
// meter (styleFit.ts) must tell every drawing from its twin.

import { makeImage, seededRandom, type Rgba } from '../../handmade/image.js';
import { inside, outlineOf, put, sceneOf, stroke, synthArt, type Shape } from '../../handmade/__fixtures__/synthArt.js';
import { MARKER, type RGB } from '../../handmade/__fixtures__/synthNotebook.js';

export type SynthMedium = 'marker_crayon' | 'ink_pen' | 'pencil' | 'watercolour' | 'digital_flat' | 'screentone';
export const SYNTH_MEDIA: readonly SynthMedium[] = ['marker_crayon', 'ink_pen', 'pencil', 'watercolour', 'digital_flat', 'screentone'];

export interface SynthStyleOptions {
  medium: SynthMedium;
  seed?: number;
  w?: number;
  h?: number;
}

const boundsOf = (s: Shape): [number, number, number, number] =>
  s.kind === 'circle' ? [s.cx - s.r, s.cy - s.r, s.cx + s.r, s.cy + s.r] : [Math.min(...s.pts.map((p) => p[0])), Math.min(...s.pts.map((p) => p[1])), Math.max(...s.pts.map((p) => p[0])), Math.max(...s.pts.map((p) => p[1]))];

const fillShape = (img: Rgba, s: Shape, colour: (x: number, y: number) => RGB | null, a = 1) => {
  const [x0, y0, x1, y1] = boundsOf(s);
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y += 1) {
    for (let x = Math.floor(x0); x <= Math.ceil(x1); x += 1) {
      if (!inside(s, x, y)) continue;
      const c = colour(x, y);
      if (c) put(img, x, y, c, a);
    }
  }
};

const outline = (img: Rgba, scene: ReturnType<typeof sceneOf>, width: number, c: RGB, wobble: (v: number) => number = (v) => v, dots = true) => {
  for (const s of scene.shapes) {
    const pts = outlineOf(s);
    for (let i = 1; i < pts.length; i += 1) stroke(img, wobble(pts[i - 1][0]), wobble(pts[i - 1][1]), wobble(pts[i][0]), wobble(pts[i][1]), width, c);
  }
  for (const [x0, y0, x1, y1] of scene.strokes) stroke(img, wobble(x0), wobble(y0), wobble(x1), wobble(y1), width, c);
  if (dots) for (const [x, y] of scene.dots) stroke(img, x, y, x + 0.01, y, width + 1, c);
};

/** A drawing on white in one of six media. Sizes scale with the width, so a smaller copy is the same drawing. */
export function synthStyle(opts: SynthStyleOptions): Rgba {
  const w = opts.w ?? 768;
  const h = opts.h ?? 1024;
  const seed = opts.seed ?? 1;
  if (opts.medium === 'marker_crayon') return synthArt({ seed, w, h, style: 'hand' });
  const rnd = seededRandom(seed);
  const img = makeImage(w, h, [255, 255, 255]);
  const scene = sceneOf(w, h, rnd);
  switch (opts.medium) {
    case 'ink_pen': {
      // Thin even black pen lines, no colour, a little hatching on the house.
      outline(img, scene, Math.max(1, Math.round(w * 0.0028)), [12, 12, 14]);
      const house = scene.shapes[1];
      fillShape(img, house, (x, y) => (((x - y) % 9 + 9) % 9 === 0 ? [12, 12, 14] : null));
      break;
    }
    case 'pencil': {
      // Soft grey graphite: light thin lines and grey shading strokes.
      for (const s of scene.shapes) fillShape(img, s, (x, y) => ((((x + 2 * y) % 5) + 5) % 5 < 2 && rnd() < 0.7 ? [150, 150, 152] : null), 0.6);
      const wob = w * 0.003;
      outline(img, scene, Math.max(1, Math.round(w * 0.0035)), [96, 96, 100], (v) => v + (rnd() - 0.5) * wob);
      break;
    }
    case 'watercolour': {
      // Soft, uneven washes bleeding past light outlines; tone drifts slowly across each shape.
      for (const s of scene.shapes) {
        const [x0, y0, x1, y1] = boundsOf(s);
        fillShape(
          img,
          s,
          (x, y) => {
            const t = 0.55 + 0.35 * Math.sin((x - x0) / Math.max(1, x1 - x0) * 3.1) * Math.cos((y - y0) / Math.max(1, y1 - y0) * 2.3);
            return [255 - (255 - s.fill[0]) * t, 255 - (255 - s.fill[1]) * t, 255 - (255 - s.fill[2]) * t];
          },
          0.85
        );
      }
      outline(img, scene, Math.max(1, Math.round(w * 0.002)), [110, 92, 80], (v) => v, false);
      break;
    }
    case 'digital_flat': {
      // Flat even fills, clean medium outlines, no texture.
      for (const s of scene.shapes) fillShape(img, s, () => s.fill);
      outline(img, scene, Math.max(2, Math.round(w * 0.005)), MARKER);
      break;
    }
    case 'screentone': {
      // Black ink with dot screens for tone (no colour).
      const pitch = Math.max(3, Math.round(w * 0.008));
      for (const s of scene.shapes) {
        fillShape(img, s, (x, y) => {
          const cx = ((x % pitch) + pitch) % pitch - pitch / 2;
          const cy = ((y % pitch) + pitch) % pitch - pitch / 2;
          return cx * cx + cy * cy <= (pitch * 0.32) ** 2 ? [20, 20, 20] : [200, 200, 200];
        });
      }
      outline(img, scene, Math.max(2, Math.round(w * 0.004)), [8, 8, 8]);
      break;
    }
  }
  return img;
}

/** The polished twin of synthStyle({medium, seed}): the same scene in the generic studio finish (see the header). */
export function synthTwin(opts: SynthStyleOptions): Rgba {
  const w = opts.w ?? 768;
  const h = opts.h ?? 1024;
  const seed = opts.seed ?? 1;
  const img = synthArt({ seed, w, h, style: 'polished' });
  // Fine studio detail: thin rim lights and folds inside each shape (the samples never draw them).
  const rnd = seededRandom(seed * 31 + 7);
  const scene = sceneOf(w, h, seededRandom(seed));
  const fine = Math.max(1, Math.round(w * 0.0014));
  for (const s of scene.shapes) {
    const [x0, y0, x1, y1] = boundsOf(s);
    for (let k = 0; k < 6; k += 1) {
      const ax = x0 + (x1 - x0) * (0.15 + rnd() * 0.7);
      const ay = y0 + (y1 - y0) * (0.15 + rnd() * 0.7);
      const bx = ax + (x1 - x0) * (rnd() - 0.5) * 0.4;
      const by = ay + (y1 - y0) * (rnd() - 0.5) * 0.4;
      if (inside(s, ax, ay) && inside(s, bx, by)) stroke(img, ax, ay, bx, by, fine, [40, 36, 44]);
    }
  }
  return img;
}
