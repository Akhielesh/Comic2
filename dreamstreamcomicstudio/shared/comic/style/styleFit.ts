// Same hand on every page (style-from-drawings.md § Same hand): a drawn page's measured fit to the person's drawings.
// Pure, $0, no model. The server measures the stored art after each page save (server/src/comic/style/pageCheck.ts) and
// fits it here against the drawings' bands (fingerprint.ts bandsOf; this file never changes how bands are made).
//
//   the band fit     each judged measure scores 1 inside its band and falls off with the distance outside it, by the
//                    band's own width (a weighted mean; white space is never judged: a comic page has backgrounds and
//                    balloons a drawing on white does not).
//   the drift flags  what moved, as ids (StyleFlag): thin_lines / thick_lines (line width out of its band), shading
//                    (slow tone the drawings lack), too_detailed, texture_lost (a textured or toned set lost it),
//                    wrong_colour_mode (colour on black-and-white drawings, or the reverse), off_palette (most of the
//                    page's colours are ones the drawings never use) and too_polished (the generic drift below).
//   generic drift    POLISHED_CENTRE is the centre of the generic studio finish an image model drifts to (thin even
//                    lines, smooth gradients, full colour), measured on the polished twins of the synthetic drawings
//                    (__fixtures__/synthStyles.ts synthTwin). A page nearer to it than to the drawings' own centre reads
//                    too_polished, and the score never exceeds how far the page stayed from it (relative to the
//                    drawings' own distance). Drawings that are themselves near that finish skip the check.
//
// Inspired (by them, not like them) widens every band by half its width; `loose` widens only the measures named (a look
// mixed with a Studio Original: the measures it takes from the Original's crops, which the page follows as STYLE
// SOURCES whatever the strength). Trait axes the person struck ("Not this") or nudged on the Look card are not judged.
// Any flag keeps the score under the pass line (thresholds.ts).

import { STYLE_FLAGS, type FingerprintBands, type StyleFingerprint, type StyleFit, type StyleFlag, type StyleMeasure, type TraitAxis } from '../doc.js';
import { deltaE2000, fromHex, rgbToLab } from '../handmade/image.js';
import { STYLE_MEASURES } from './fingerprint.js';

export { STYLE_FLAGS };

/** The fit's fixed numbers (frozen by styleFit.test.ts; server/scripts/styleEval.ts reports against them). */
export const STYLE_FIT = {
  /** The score a page with any flag never reaches (under the 0.7 pass line). */
  flaggedCap: 0.65,
  /** Each flag past the first takes this much more off the score. */
  perFlag: 0.08,
  /** Inspired: every band widened by this share of its width on each side. */
  inspiredWiden: 0.5,
  /** A band narrower than this (per side) is judged as this wide. */
  minHalf: 0.02,
  /** ΔE2000 past which a page colour is one the drawings never use. */
  offPaletteDeltaE: 25,
  /** Off-palette: more than this share (by rank) of the page's colours. */
  offPaletteShare: 0.5,
  /** Drawings at least this far (band-normalised) from the polished finish are judged for generic drift. */
  polishMin: 2.5,
  /** Black and white: mean saturation under this; colour: at least `colourOn`. */
  bwMax: 0.1,
  colourOn: 0.2,
  /** A set is textured (crayon, paint grain) or toned (screentone) from these centres up. */
  texturedFrom: 0.15,
  tonedFrom: 0.3
} as const;

/** How much each measure counts in the band fit (white space: never). */
export const FIT_WEIGHTS: Readonly<Record<StyleMeasure, number>> = {
  strokeW: 2,
  strokeVar: 0.5,
  lineDark: 1,
  textureHf: 1.5,
  shadingLf: 1.5,
  edgeDensity: 0.5,
  detail: 0.5,
  chroma: 1,
  satMean: 1.5,
  whiteSpace: 0,
  screentone: 1
};

/** The measures the generic-drift distance reads (composition-free ones). */
const POLISH_MEASURES: readonly StyleMeasure[] = ['strokeW', 'strokeVar', 'lineDark', 'textureHf', 'shadingLf', 'chroma', 'satMean', 'screentone'];

/** The generic studio finish (the polished twins' measured centre; styleFit.test.ts re-measures it). */
export const POLISHED_CENTRE: Readonly<Record<StyleMeasure, number>> = {
  strokeW: 0.0026,
  strokeVar: 0,
  lineDark: 0.855,
  textureHf: 0.057,
  shadingLf: 0.382,
  edgeDensity: 0.037,
  detail: 0.118,
  chroma: 0.485,
  satMean: 0.641,
  whiteSpace: 0.837,
  screentone: 0.052
};

/** Which measures (and checks) a trait axis covers: an axis struck or nudged is not judged. */
export const AXIS_MEASURES: Readonly<Partial<Record<TraitAxis, readonly (StyleMeasure | 'palette')[]>>> = {
  lines: ['strokeW', 'strokeVar', 'lineDark'],
  colour: ['chroma', 'satMean', 'palette'],
  fill: ['shadingLf'],
  texture: ['textureHf', 'screentone'],
  detail: ['detail', 'edgeDensity']
};

/** The flag each axis can raise (an axis not judged raises none of its flags). */
const FLAG_AXIS: Readonly<Record<StyleFlag, TraitAxis | null>> = {
  thin_lines: 'lines',
  thick_lines: 'lines',
  shading: 'fill',
  off_palette: 'colour',
  wrong_colour_mode: 'colour',
  too_detailed: 'detail',
  texture_lost: 'texture',
  too_polished: null
};

export interface StyleFitOptions {
  strength?: 'exact' | 'inspired';
  /** Trait axes not judged (struck by the person, or nudged on the Look card). */
  off?: readonly TraitAxis[];
  /** The drawings' centre (StyleProfile.centre): colour mode, texture and the generic-drift check read it. */
  centre?: Readonly<Record<StyleMeasure, number>>;
  /** The drawings' measured colours (StyleProfile.palette). */
  palette?: readonly string[];
  /** Measures judged at Inspired width whatever the strength (a mixed look's measures that follow a Studio Original). */
  loose?: readonly StyleMeasure[];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/** The band as judged: Inspired widens it. */
const judgedBand = (band: readonly [number, number], inspired: boolean): [number, number] => {
  const [lo, hi] = band;
  if (!inspired) return [lo, hi];
  const pad = (hi - lo) * STYLE_FIT.inspiredWiden;
  return [Math.max(0, lo - pad), Math.min(1, hi + pad)];
};

/** 1 inside [lo, hi]; outside it falls to 0 over one band width (at least 2 × minHalf). */
export const bandScore = (v: number, lo: number, hi: number): number => {
  if (v >= lo && v <= hi) return 1;
  const scale = Math.max(hi - lo, STYLE_FIT.minHalf * 2);
  const d = v < lo ? lo - v : v - hi;
  return clamp01(1 - d / scale);
};

/** The band-normalised distance between two sets of measures (each scaled by the drawings' band half-width). */
export const bandDistance = (a: Readonly<Record<StyleMeasure, number>>, b: Readonly<Record<StyleMeasure, number>>, bands: FingerprintBands, measures: readonly StyleMeasure[] = POLISH_MEASURES): number => {
  let sum = 0;
  for (const k of measures) {
    const band = bands[k] ?? [0, 1];
    const half = Math.max((band[1] - band[0]) / 2, STYLE_FIT.minHalf);
    const d = ((a[k] ?? 0) - (b[k] ?? 0)) / half;
    sum += d * d;
  }
  return Math.sqrt(sum);
};

/** The middle of each band (when no centre is known). */
const midOf = (bands: FingerprintBands): Record<StyleMeasure, number> => {
  const out = {} as Record<StyleMeasure, number>;
  for (const k of STYLE_MEASURES) out[k] = ((bands[k]?.[0] ?? 0) + (bands[k]?.[1] ?? 1)) / 2;
  return out;
};

const labOf = (hex: string) => {
  const c = fromHex(hex);
  return c ? rgbToLab(c[0], c[1], c[2]) : null;
};

/** The rank-weighted share of the page's colours that are none of the drawings' (ΔE2000 past the limit). */
export const offPaletteShare = (page: readonly string[], samples: readonly string[]): number => {
  const theirs = samples.map(labOf).filter((c): c is [number, number, number] => !!c);
  const mine = page.map(labOf);
  if (!theirs.length || !mine.some(Boolean)) return 0;
  let total = 0;
  let off = 0;
  mine.forEach((c, i) => {
    if (!c) return;
    const w = 1 / (i + 1);
    total += w;
    if (Math.min(...theirs.map((t) => deltaE2000(c, t))) > STYLE_FIT.offPaletteDeltaE) off += w;
  });
  return total ? off / total : 0;
};

/**
 * How close the generic polished finish pulled the page: 1 when it stayed as far from that finish as the drawings
 * are, 0 on it. `near`: the page is nearer the finish than the drawings' own centre. Drawings near the finish
 * themselves (polishMin) are never judged so.
 */
export const polishOf = (fp: Readonly<Record<StyleMeasure, number>>, centre: Readonly<Record<StyleMeasure, number>>, bands: FingerprintBands): { judged: boolean; stay: number; near: boolean } => {
  const fromCentre = bandDistance(centre, POLISHED_CENTRE, bands);
  if (fromCentre < STYLE_FIT.polishMin) return { judged: false, stay: 1, near: false };
  const toPolished = bandDistance(fp, POLISHED_CENTRE, bands);
  const toSamples = bandDistance(fp, centre, bands);
  return { judged: true, stay: clamp01(toPolished / fromCentre), near: toPolished < toSamples };
};

/** A page's measured fit to the drawings: a score 0..1 (under 0.7 with any flag) and what drifted (flag ids, in STYLE_FLAGS order). */
export function styleFit(fp: StyleFingerprint, bands: FingerprintBands, opts: StyleFitOptions = {}): StyleFit {
  const inspired = opts.strength === 'inspired';
  const loose = new Set(opts.loose ?? []);
  const offAxes = new Set(opts.off ?? []);
  const skipped = new Set<StyleMeasure | 'palette'>();
  for (const axis of offAxes) for (const m of AXIS_MEASURES[axis] ?? []) skipped.add(m);
  const centre = opts.centre ?? midOf(bands);
  const flags = new Set<StyleFlag>();

  // The band fit.
  let sum = 0;
  let weight = 0;
  const band: Partial<Record<StyleMeasure, [number, number]>> = {};
  for (const k of STYLE_MEASURES) {
    const w = FIT_WEIGHTS[k];
    const b = judgedBand(bands[k] ?? [0, 1], inspired || loose.has(k));
    band[k] = b;
    if (!w || skipped.has(k)) continue;
    sum += w * bandScore(fp[k] ?? 0, b[0], b[1]);
    weight += w;
  }
  const bandFit = weight ? sum / weight : 1;
  const out = (k: StyleMeasure, side: 'lo' | 'hi') => !skipped.has(k) && (side === 'lo' ? (fp[k] ?? 0) < band[k]![0] : (fp[k] ?? 0) > band[k]![1]);

  // What drifted.
  if (out('strokeW', 'lo')) flags.add('thin_lines');
  if (out('strokeW', 'hi')) flags.add('thick_lines');
  if (out('shadingLf', 'hi')) flags.add('shading');
  if (out('detail', 'hi')) flags.add('too_detailed');
  if ((centre.textureHf >= STYLE_FIT.texturedFrom && out('textureHf', 'lo')) || (centre.screentone >= STYLE_FIT.tonedFrom && out('screentone', 'lo'))) flags.add('texture_lost');
  if (!skipped.has('satMean')) {
    const bw = centre.satMean < STYLE_FIT.bwMax;
    const colour = centre.satMean >= STYLE_FIT.colourOn;
    if ((bw && fp.satMean >= STYLE_FIT.colourOn) || (colour && fp.satMean < STYLE_FIT.bwMax)) flags.add('wrong_colour_mode');
  }
  if (!skipped.has('palette') && !flags.has('wrong_colour_mode') && opts.palette?.length && fp.palette?.length) {
    if (offPaletteShare(fp.palette, opts.palette) > STYLE_FIT.offPaletteShare) flags.add('off_palette');
  }
  const polish = polishOf(fp, centre, bands);
  if (polish.judged && polish.near) flags.add('too_polished');

  const ordered = STYLE_FLAGS.filter((f) => flags.has(f) && (FLAG_AXIS[f] === null || !offAxes.has(FLAG_AXIS[f]!)));
  let score = Math.min(bandFit, polish.stay);
  if (ordered.length) score = Math.min(STYLE_FIT.flaggedCap, score) - STYLE_FIT.perFlag * (ordered.length - 1);
  return { score: r3(clamp01(score)), flags: ordered };
}

/** The trait axes a fit leaves out for this look: struck traits and the Look card's nudged steps. */
export const offAxesOf = (profile: { traits?: { axis: TraitAxis; off?: boolean }[] } | undefined, tune: Partial<Record<'lines' | 'colour' | 'shading' | 'detail' | 'texture', number>> | undefined): TraitAxis[] => {
  const out = new Set<TraitAxis>();
  for (const t of profile?.traits ?? []) if (t.off) out.add(t.axis);
  const TUNE_AXIS = { lines: 'lines', colour: 'colour', shading: 'fill', detail: 'detail', texture: 'texture' } as const;
  for (const [k, axis] of Object.entries(TUNE_AXIS) as [keyof typeof TUNE_AXIS, TraitAxis][]) if (tune?.[k]) out.add(axis);
  return [...out];
};
