// Same hand (style-from-drawings.md § Same hand): the free fit of a drawn page to the person's drawings. Synthetic images
// only (generated media and their polished twins; never a person's drawing).
import { describe, expect, it } from 'vitest';
import type { FingerprintBands, StyleFingerprint, StyleFlag, StyleMeasure } from '../doc.js';
import { bandsOf, centreOf, measureStyle, STYLE_MEASURES } from './fingerprint.js';
import { bandScore, offAxesOf, offPaletteShare, POLISHED_CENTRE, STYLE_FIT, styleFit } from './styleFit.js';
import { STYLE_PASS } from './thresholds.js';
import { SYNTH_MEDIA, synthStyle, synthTwin, type SynthMedium } from './__fixtures__/synthStyles.js';

interface SetOf {
  bands: FingerprintBands;
  centre: Record<StyleMeasure, number>;
  palette: string[];
}
const sets = new Map<SynthMedium, SetOf>();
/** The person's set: 4 drawings in one medium (seeds 1-4), as the profile holds them. */
const setOf = async (medium: SynthMedium): Promise<SetOf> => {
  if (!sets.has(medium)) {
    const fps = await Promise.all([1, 2, 3, 4].map((seed) => measureStyle(synthStyle({ medium, seed }))));
    sets.set(medium, { bands: bandsOf(fps), centre: centreOf(fps), palette: [...new Set(fps.flatMap((f) => f.palette))].slice(0, 8) });
  }
  return sets.get(medium)!;
};
const pages = new Map<string, StyleFingerprint>();
const pageOf = async (kind: 'in' | 'twin', medium: SynthMedium, seed: number): Promise<StyleFingerprint> => {
  const key = `${kind}:${medium}:${seed}`;
  if (!pages.has(key)) pages.set(key, await measureStyle(kind === 'in' ? synthStyle({ medium, seed }) : synthTwin({ medium, seed })));
  return pages.get(key)!;
};

describe('styleFit: the same hand against its polished twin', () => {
  const SEEDS = [5, 6, 7, 8, 9, 10];

  it('tells a new drawing in the same hand from its polished twin in at least 95% of cases, across media and seeds', async () => {
    let right = 0;
    let total = 0;
    for (const medium of SYNTH_MEDIA) {
      const set = await setOf(medium);
      for (const seed of SEEDS) {
        const same = styleFit(await pageOf('in', medium, seed), set.bands, set);
        const twin = styleFit(await pageOf('twin', medium, seed), set.bands, set);
        total += 1;
        if (same.score >= STYLE_PASS.fit && twin.score < STYLE_PASS.fit) right += 1;
      }
    }
    expect(right / total).toBeGreaterThanOrEqual(0.95);
  }, 60_000);

  it('bands from 4 drawings: a drawing in the same hand fits at 0.8 or more, its twin at 0.5 or less', async () => {
    for (const medium of SYNTH_MEDIA) {
      const set = await setOf(medium);
      for (const seed of SEEDS) {
        const same = styleFit(await pageOf('in', medium, seed), set.bands, set);
        const twin = styleFit(await pageOf('twin', medium, seed), set.bands, set);
        expect(same.score, `${medium} ${seed} same`).toBeGreaterThanOrEqual(0.8);
        expect(same.flags, `${medium} ${seed} same`).toEqual([]);
        expect(twin.score, `${medium} ${seed} twin`).toBeLessThanOrEqual(0.5);
      }
    }
  }, 60_000);

  // What the polished twin does to each medium, named (STYLE_FLAGS order).
  const EXPECTED: Record<SynthMedium, StyleFlag[]> = {
    marker_crayon: ['too_polished', 'thin_lines', 'texture_lost'],
    ink_pen: ['too_polished', 'shading', 'wrong_colour_mode'],
    pencil: ['too_polished', 'shading', 'wrong_colour_mode'],
    watercolour: ['too_polished'],
    digital_flat: ['too_polished', 'thin_lines', 'shading'],
    screentone: ['too_polished', 'thin_lines', 'shading', 'texture_lost', 'wrong_colour_mode']
  };
  it.each(SYNTH_MEDIA)('%s: the twin is flagged for what it really changed', async (medium) => {
    const set = await setOf(medium);
    for (const seed of [5, 6]) {
      const fit = styleFit(await pageOf('twin', medium, seed), set.bands, set);
      for (const f of EXPECTED[medium]) expect(fit.flags, `${medium} ${seed}`).toContain(f);
      // Crayon samples are never "off" for colour mode; black-and-white ones never lose a texture they never had.
      if (medium === 'marker_crayon' || medium === 'watercolour' || medium === 'digital_flat') expect(fit.flags).not.toContain('wrong_colour_mode');
      if (medium === 'ink_pen' || medium === 'pencil') expect(fit.flags).not.toContain('texture_lost');
    }
  }, 30_000);

  it('another medium drawn instead reads as the change it is: thick marker lines on fine pen drawings', async () => {
    const ink = await setOf('ink_pen');
    const fit = styleFit(await pageOf('in', 'marker_crayon', 5), ink.bands, ink);
    expect(fit.flags).toContain('thick_lines');
    expect(fit.flags).toContain('wrong_colour_mode');
    expect(fit.score).toBeLessThan(STYLE_PASS.fit);
  });

  it('any flag keeps the score under the pass line', async () => {
    const set = await setOf('digital_flat');
    const fit = styleFit(await pageOf('twin', 'digital_flat', 5), set.bands, { ...set, centre: undefined });
    expect(fit.flags.length).toBeGreaterThan(0);
    expect(fit.score).toBeLessThanOrEqual(STYLE_FIT.flaggedCap);
  });
});

describe('styleFit: Inspired and the person’s own corrections', () => {
  it('Inspired judges by wider bands: the same page never scores lower than in Exactly', async () => {
    for (const medium of SYNTH_MEDIA) {
      const set = await setOf(medium);
      for (const seed of [5, 7]) {
        const fp = await pageOf('in', medium, seed);
        expect(styleFit(fp, set.bands, { ...set, strength: 'inspired' }).score).toBeGreaterThanOrEqual(styleFit(fp, set.bands, set).score);
      }
    }
  }, 30_000);

  it('a struck or nudged axis is not judged: no colour-mode flag once colour is off', async () => {
    const ink = await setOf('ink_pen');
    const twin = await pageOf('twin', 'ink_pen', 5);
    expect(styleFit(twin, ink.bands, ink).flags).toContain('wrong_colour_mode');
    const off = styleFit(twin, ink.bands, { ...ink, off: ['colour', 'fill'] });
    expect(off.flags).not.toContain('wrong_colour_mode');
    expect(off.flags).not.toContain('shading');
    expect(offAxesOf({ traits: [{ axis: 'colour', off: true }, { axis: 'lines' }] }, { shading: -1, detail: 0 })).toEqual(['colour', 'fill']);
  });
});

describe('styleFit: measures judged loose (a look mixed with a Studio Original)', () => {
  it('`loose` widens only the measures it names, as Inspired would; every other band stays as Exactly judges it', async () => {
    const ink = await setOf('ink_pen');
    const fp = await pageOf('in', 'ink_pen', 5);
    const [lo, hi] = ink.bands.shadingLf;
    // Shading a quarter of a band width past the drawings': out at Exactly's width, in at Inspired's.
    const shaded = { ...fp, shadingLf: Math.min(1, hi + (hi - lo) * STYLE_FIT.inspiredWiden * 0.5) };
    expect(styleFit(shaded, ink.bands, ink).flags).toContain('shading');
    expect(styleFit(shaded, ink.bands, { ...ink, loose: ['shadingLf'] }).flags).not.toContain('shading');
    // A loose measure never loosens another: thin lines still read as thin.
    const thin = { ...shaded, strokeW: Math.max(0, ink.bands.strokeW[0] - (ink.bands.strokeW[1] - ink.bands.strokeW[0]) * 0.25) };
    const fit = styleFit(thin, ink.bands, { ...ink, loose: ['shadingLf'] });
    expect(fit.flags).toEqual(['thin_lines']);
    expect(styleFit(thin, ink.bands, { ...ink, loose: [] })).toEqual(styleFit(thin, ink.bands, ink));
  }, 30_000);
});

describe('styleFit: the numbers', () => {
  it('the polished centre is what the polished twins measure (the generic drift the check looks for)', async () => {
    const twins = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => measureStyle(synthTwin({ medium: 'digital_flat', seed }))));
    const centre = centreOf(twins);
    for (const k of STYLE_MEASURES) expect(Math.abs(centre[k] - POLISHED_CENTRE[k]), k).toBeLessThanOrEqual(k === 'strokeW' ? 0.001 : 0.03);
  }, 30_000);

  it('frozen: the fit’s fixed numbers move only with an owner decision and a fresh eval', () => {
    expect(STYLE_FIT).toEqual({
      flaggedCap: 0.65,
      perFlag: 0.08,
      inspiredWiden: 0.5,
      minHalf: 0.02,
      offPaletteDeltaE: 25,
      offPaletteShare: 0.5,
      polishMin: 2.5,
      bwMax: 0.1,
      colourOn: 0.2,
      texturedFrom: 0.15,
      tonedFrom: 0.3
    });
  });

  it('a band scores 1 inside and falls off by its own width outside', () => {
    expect(bandScore(0.5, 0.4, 0.6)).toBe(1);
    expect(bandScore(0.7, 0.4, 0.6)).toBeCloseTo(0.5);
    expect(bandScore(0.9, 0.4, 0.6)).toBe(0);
    expect(bandScore(0, 0.4, 0.6)).toBe(0);
  });

  it('off-palette counts the page’s main colours most, and never fires without both palettes', () => {
    expect(offPaletteShare(['#ff0000', '#00ff00'], ['#ff0000'])).toBeCloseTo(1 / 3, 2);
    expect(offPaletteShare(['#00ff00', '#ff0000'], ['#ff0000'])).toBeCloseTo(2 / 3, 2);
    expect(offPaletteShare([], ['#ff0000'])).toBe(0);
    expect(offPaletteShare(['#ff0000'], [])).toBe(0);
  });
});
