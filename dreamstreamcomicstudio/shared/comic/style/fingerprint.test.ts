// The measured hand of a set of drawings (style-from-drawings.md): synthetic images only (generated media, no person's
// drawing). The measures hold across sizes, the palette holds, and each medium reads as itself.
import { describe, expect, it } from 'vitest';
import { deltaE2000, fromHex, resizeArea, rgbToLab } from '../handmade/image.js';
import type { StyleFingerprint } from '../doc.js';
import { bandsOf, centreOf, measureStyle, STYLE_MEASURES } from './fingerprint.js';
import { mediumOf } from './samplesSpec.js';
import { SYNTH_MEDIA, synthStyle, type SynthMedium } from './__fixtures__/synthStyles.js';

const near = (a: number, b: number, rel: number, floor: number) => Math.abs(a - b) <= Math.max(rel * Math.max(Math.abs(a), Math.abs(b)), floor);
const lab = (hex: string) => {
  const c = fromHex(hex)!;
  return rgbToLab(c[0], c[1], c[2]);
};
/** Each colour of `a` has a colour in `b` within ΔE2000 `limit`. */
const paletteHolds = (a: string[], b: string[], limit: number) => a.every((x) => b.some((y) => deltaE2000(lab(x), lab(y)) < limit));

describe('measureStyle', () => {
  const cache = new Map<SynthMedium, { big: StyleFingerprint; small: StyleFingerprint }>();
  const pair = async (medium: SynthMedium) => {
    if (!cache.has(medium)) {
      const big = synthStyle({ medium, seed: 3, w: 768, h: 1024 });
      const small = resizeArea(big, 384, 512);
      cache.set(medium, { big: await measureStyle(big), small: await measureStyle(small) });
    }
    return cache.get(medium)!;
  };

  it.each(SYNTH_MEDIA)('%s: every measure holds within 10%% between 1024 and 512 px, and the palette within ΔE 4', async (medium) => {
    const { big, small } = await pair(medium);
    for (const k of STYLE_MEASURES) expect(near(big[k], small[k], 0.1, 0.01), `${medium} ${k}: ${big[k]} vs ${small[k]}`).toBe(true);
    // Black-and-white media have no palette of their own (greys are not colours); the colour ones keep theirs.
    expect(big.palette.length > 0).toBe(!['ink_pen', 'pencil', 'screentone'].includes(medium));
    expect(small.palette.length > 0).toBe(big.palette.length > 0);
    expect(paletteHolds(big.palette, small.palette, 4)).toBe(true);
  });

  it('the stroke width, line tone, white space and colour hold at an odd size too', async () => {
    for (const medium of SYNTH_MEDIA) {
      const big = synthStyle({ medium, seed: 5, w: 768, h: 1024 });
      const a = await measureStyle(big);
      const b = await measureStyle(resizeArea(big, 525, 700));
      for (const k of ['strokeW', 'lineDark', 'whiteSpace', 'chroma'] as const) expect(near(a[k], b[k], 0.1, 0.01), `${medium} ${k}: ${a[k]} vs ${b[k]}`).toBe(true);
    }
  });

  it.each(SYNTH_MEDIA)('%s reads as its own medium', async (medium) => {
    for (const seed of [1, 2]) {
      const fp = await measureStyle(synthStyle({ medium, seed }));
      const centre = centreOf([fp]);
      expect(mediumOf(centre)).toBe(medium);
    }
  });

  it('bands hold every drawing of the set and a centre between them', async () => {
    const fps = await Promise.all([1, 2, 3].map((seed) => measureStyle(synthStyle({ medium: 'ink_pen', seed }))));
    const bands = bandsOf(fps);
    const centre = centreOf(fps);
    for (const k of STYLE_MEASURES) {
      for (const fp of fps) {
        expect(fp[k]).toBeGreaterThanOrEqual(bands[k][0] - 1e-9);
        expect(fp[k]).toBeLessThanOrEqual(bands[k][1] + 1e-9);
      }
      expect(centre[k]).toBeGreaterThanOrEqual(Math.min(...fps.map((f) => f[k])) - 1e-9);
      expect(centre[k]).toBeLessThanOrEqual(Math.max(...fps.map((f) => f[k])) + 1e-9);
    }
  });
});
