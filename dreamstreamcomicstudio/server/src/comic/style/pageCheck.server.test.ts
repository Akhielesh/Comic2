// @vitest-environment node
// What a saved page is judged against (style-from-drawings.md § Same hand): the look it was drawn from. A look mixed with
// a Studio Original takes colour, fill and texture from the Original, so a page drawn in the person's line with the
// Original's colour is the look working, never a miss: no colour-mode or palette flag, no page-1 pause. Synthetic
// drawings only (generated media); the kit's words are the bundled harbor look, its crops synthetic colour drawings.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import { createEmptyDoc, type ComicDoc, type RefAsset, type StyleFingerprint, type StyleOriginalLook, type StyleProfile } from '../../../../shared/comic/doc.js';
import { ORIGINAL_STYLE_KITS, originalLookOf } from '../../../../shared/comic/originalStyles.js';
import { AXIS_MEASURES, originalMeasures } from '../../../../shared/comic/style/mix.js';
import { centreOf, measureStyle, STYLE_MEASURES } from '../../../../shared/comic/style/fingerprint.js';
import { offAxesOf, styleFit, STYLE_FIT } from '../../../../shared/comic/style/styleFit.js';
import { synthStyle, type SynthMedium } from '../../../../shared/comic/style/__fixtures__/synthStyles.js';
import { profileOf } from './measure.js';
import { lookFitOptions, pilotDecision, qcStyleFrom } from './pageCheck.js';

const PAUSE: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true, stylePause: true };

const fpsOf = (medium: SynthMedium) => Promise.all([1, 2, 3, 4].map((seed) => measureStyle(synthStyle({ medium, seed }))));
const ref = (n: number): RefAsset => ({ path: `refs/style/d${n}.png`, source: 'upload', at: n }) as RefAsset;

/** Black pen drawings of the person's own, mixed with a colour Original (its crops: flat colour drawings). */
const mixedLook = async (): Promise<{ profile: StyleProfile; mine: StyleFingerprint[]; kit: StyleOriginalLook }> => {
  const mine = await fpsOf('ink_pen');
  const crops = await fpsOf('digital_flat');
  const kit: StyleOriginalLook = { ...originalLookOf(ORIGINAL_STYLE_KITS.harbor), centre: centreOf(crops), palette: [...new Set(crops.flatMap((f) => f.palette))].slice(0, 8), fps: crops };
  return { profile: profileOf([1, 2, 3, 4].map(ref), mine, 10, kit), mine, kit };
};

/** A page drawn in the mixed look: the person's line (lines, detail, space), the Original's colour, fill and texture. */
const pageIn = (mine: readonly StyleFingerprint[], kit: StyleOriginalLook): StyleFingerprint => {
  const hand = centreOf(mine);
  const fromKit = new Set(originalMeasures({ original: kit, samples: ['d1.png'] }));
  const out = {} as StyleFingerprint;
  for (const k of STYLE_MEASURES) out[k] = fromKit.has(k) ? kit.centre[k] : hand[k];
  out.palette = kit.palette.slice(0, 4);
  return out;
};

const docOf = (profile: StyleProfile, strength: 'exact' | 'inspired' = 'exact'): ComicDoc => {
  const d = createEmptyDoc('doc_mixfit', 'Mix', 1);
  d.style = { ...d.style, lead: 'samples', strength, profile };
  return d;
};

describe('a page drawn in a look mixed with a Studio Original', () => {
  it('is judged against the look, not the drawings alone: no colour-mode flag, and page 1 passes in Exactly like mine', async () => {
    const { profile, mine, kit } = await mixedLook();
    const page = pageIn(mine, kit);
    // The drawings' own numbers alone (the old judge) read the Original's colour as a miss on black pen drawings.
    const raw = styleFit(page, profile.bands, { strength: 'exact', off: offAxesOf(profile, undefined), centre: profile.centre, palette: profile.palette });
    expect(raw.flags).toContain('wrong_colour_mode');

    const doc = docOf(profile);
    const fit = styleFit(page, profile.bands, lookFitOptions(doc.style));
    expect(fit.flags).toEqual([]);
    expect(fit.score).toBeGreaterThanOrEqual(0.7);
    expect(pilotDecision({ caps: PAUSE }, doc, qcStyleFrom(fit, { sameHand: 0.8, drift: [] }))).toBe('pass');
  }, 30_000);

  it('in Exactly like mine the Original’s measures are judged at Inspired width; the person’s hand stays exact', async () => {
    const { profile, mine, kit } = await mixedLook();
    const opts = lookFitOptions(docOf(profile).style);
    expect([...(opts.loose ?? [])].sort()).toEqual([...AXIS_MEASURES.colour!, ...AXIS_MEASURES.fill!, ...AXIS_MEASURES.texture!].sort());
    expect(opts.strength).toBe('exact');
    // A shade more fill than the Original's crops: within the look.
    const [lo, hi] = profile.bands.shadingLf;
    const page = { ...pageIn(mine, kit), shadingLf: Math.min(1, hi + (hi - lo) * STYLE_FIT.inspiredWiden * 0.5) };
    expect(styleFit(page, profile.bands, { ...opts, loose: [] }).flags).toContain('shading');
    expect(styleFit(page, profile.bands, opts).flags).not.toContain('shading');
    // Lines thinner than the person's own still read as a miss, and page 1 pauses on it.
    const [slo, shi] = profile.bands.strokeW;
    const thin = { ...pageIn(mine, kit), strokeW: Math.max(0, slo - (shi - slo) * 0.6) };
    const fit = styleFit(thin, profile.bands, opts);
    expect(fit.flags).toContain('thin_lines');
    expect(pilotDecision({ caps: PAUSE }, docOf(profile), qcStyleFrom(fit, { sameHand: 0.8, drift: [] }))).toBe('pause');
  }, 30_000);

  it('no Original: exactly the drawings’ own profile, as before (nothing judged loose)', async () => {
    const mine = await fpsOf('digital_flat');
    const profile = profileOf([1, 2, 3, 4].map(ref), mine, 10);
    expect(profile.palette.length).toBeGreaterThan(0);
    const opts = lookFitOptions(docOf(profile).style);
    expect(opts).toEqual({ strength: 'exact', off: [], centre: profile.centre, palette: profile.palette });
    expect(lookFitOptions(docOf(profile, 'inspired').style).strength).toBe('inspired');
  }, 30_000);
});
