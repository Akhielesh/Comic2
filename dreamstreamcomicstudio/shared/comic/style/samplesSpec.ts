// The words for a comic led by the person's drawings (style-from-drawings.md): a deterministic spec written from the
// samples' measured hand, never from a preset. The drawings are the anchor; these words only describe them. Pure, $0.
//
// The words describe the medium, never the maker: no "child", no age, no name, no artist or brand (a test pins it).
// Handmade Books' look (handmade/style.ts handmadeStyle) is this module's marker-and-crayon, naive, ruled-paper case.

import type { StyleMeasure, StyleProfile, StyleTune } from '../doc.js';
import { AXIS_LABEL, hasRead, traitsOff, traitsOn, traitValue, tuneWords } from './traits.js';

/** The studio's default never-list (prompts.ts resolveStyle; one definition). */
export const DEFAULT_AVOID: readonly string[] = ['photorealism', 'muddy or blurry rendering', 'warped anatomy or extra fingers', 'watermarks or signatures'];

/** The medium the samples look drawn in, guessed from their measures. */
export type SampleMedium = 'marker_crayon' | 'ink_pen' | 'pencil' | 'watercolour' | 'paint' | 'digital_flat' | 'digital_painted' | 'screentone' | 'mixed';
export type SampleFinish = 'naive' | 'sketchy' | 'clean' | 'painterly';

/** The samples' mean measures (absent with no profile). */
export type MeasureMids = Partial<Record<StyleMeasure, number>>;

export const midsOf = (profile: Pick<StyleProfile, 'centre'> | undefined): MeasureMids => {
  const out: MeasureMids = {};
  const c = profile?.centre;
  if (!c) return out;
  for (const k of Object.keys(c) as StyleMeasure[]) if (Number.isFinite(c[k])) out[k] = c[k];
  return out;
};

/** The medium the measures point to; 'mixed' when nothing stands out (and with no measures). */
export const mediumOf = (m: MeasureMids): SampleMedium => {
  if (m.strokeW === undefined) return 'mixed';
  const sat = m.satMean ?? 0;
  const tex = m.textureHf ?? 0;
  const shade = m.shadingLf ?? 0;
  const dark = m.lineDark ?? 0;
  if (sat < 0.1) {
    if ((m.screentone ?? 0) >= 0.3) return 'screentone';
    return dark < 0.68 ? 'pencil' : 'ink_pen';
  }
  if (tex >= 0.25 && (m.strokeW ?? 0) >= 0.006 && dark >= 0.7) return 'marker_crayon';
  if (tex >= 0.25) return shade >= 0.15 ? 'paint' : 'mixed';
  if (shade >= 0.15) return dark >= 0.75 ? 'digital_painted' : 'watercolour';
  return 'digital_flat';
};

export const finishOf = (medium: SampleMedium, m: MeasureMids): SampleFinish => {
  if (medium === 'marker_crayon') return 'naive';
  if (medium === 'pencil' || (m.strokeVar ?? 0) >= 0.4) return 'sketchy';
  if (medium === 'watercolour' || medium === 'paint') return 'painterly';
  if ((m.strokeW ?? 0) >= 0.009 && (m.detail ?? 1) <= 0.45) return 'naive';
  return 'clean';
};

/** The line width as the spec states it: "about 0.6% of the page width" (one decimal, 0.2..3 %). */
export const strokePercentOf = (strokeW: number): string => `${Math.round(Math.max(0.2, Math.min(3, strokeW * 100)) * 10) / 10}%`;

/**
 * The marker-and-crayon, naive case (Handmade Books' look, and any samples that measure so). `anchor` names the images
 * the model copies ('the STYLE BOARD' for a handmade book, "THE ARTIST'S OWN DRAWINGS" for samples).
 */
export const markerCrayonSpec = (o: { pct: string; textured: boolean; simple: boolean; anchor: string }): string => {
  const fill = o.textured
    ? 'flat crayon colour with visible strokes and white showing through, sometimes past the lines'
    : 'flat colour filled in by hand, sometimes past the lines';
  return [
    `Naive hand-drawn picture in thick black felt-tip marker and wax crayon, exactly like ${o.anchor}: bold, uneven black outlines about ${o.pct} of the page width, no tapering`,
    fill,
    'people as simple shapes: round heads, dot eyes, a few-line smile, straight stick arms and legs, hair as a few thick strokes, a ponytail as one curved stroke',
    'everything faces the viewer, flat, no perspective',
    `objects drawn flat from the front like icons${o.simple ? ', with very few details' : ''}.`
  ].join('; ');
};

const MEDIUM_WORDS: Record<SampleMedium, string> = {
  marker_crayon: 'thick marker lines and crayon colour',
  ink_pen: 'black ink pen lines on white',
  pencil: 'soft graphite pencil',
  watercolour: 'soft watercolour washes',
  paint: 'textured paint',
  digital_flat: 'clean flat digital colour',
  digital_painted: 'smooth digitally painted colour',
  screentone: 'black ink with dot screen tones',
  mixed: 'the same mixed media'
};

export interface SamplesSpec {
  spec: string;
  linework: string;
  avoid: string[];
  palette: string[];
  medium: SampleMedium;
  finish: SampleFinish;
}

const SPEC_WORD_LIMIT = 120;
const clipWords = (s: string, n: number): string => {
  const words = s.split(/\s+/).filter(Boolean);
  return words.length <= n ? s : `${words.slice(0, n).join(' ').replace(/[;,:]$/, '')}.`;
};

/** What the line looks like, in words (also the linework field). */
const lineWords = (m: MeasureMids, medium: SampleMedium): string => {
  const w = m.strokeW;
  if (w === undefined) return 'lines exactly as drawn in THE ARTIST\'S OWN DRAWINGS';
  const weight = w >= 0.009 ? 'bold' : w >= 0.005 ? 'medium' : 'fine';
  const wobble = (m.strokeVar ?? 0) >= 0.3 ? 'uneven, hand-wobbly' : 'steady';
  const tone = (m.lineDark ?? 1) >= 0.68 ? 'dark' : 'light grey';
  const tool = medium === 'pencil' ? 'pencil' : medium === 'marker_crayon' ? 'marker' : medium === 'watercolour' ? 'outline' : 'line';
  return `${weight}, ${wobble}, ${tone} ${tool} about ${strokePercentOf(w)} of the page width`;
};

const fillWords = (m: MeasureMids, medium: SampleMedium): string => {
  if ((m.satMean ?? 0) < 0.1) return medium === 'screentone' ? 'tone made only with dot screens, no colour' : 'no colour: black and white only';
  const flat = (m.shadingLf ?? 0) < 0.15;
  const grain = (m.textureHf ?? 0) >= 0.25;
  return `${flat ? 'flat' : 'gently shaded'} ${grain ? 'colour with visible strokes and grain' : 'colour'}${(m.chroma ?? 0) >= 0.35 ? ', bright' : ', soft'}`;
};

/** A few plain words for the Director and the writer ("bold, dark marker lines; flat bright colour; lots of white space"). */
export const fingerprintWords = (profile: Pick<StyleProfile, 'centre'> | undefined): string => {
  const m = midsOf(profile);
  if (m.strokeW === undefined) return 'as drawn in the samples';
  const medium = mediumOf(m);
  const parts = [MEDIUM_WORDS[medium], fillWords(m, medium)];
  if ((m.whiteSpace ?? 0) >= 0.6) parts.push('lots of white space');
  if ((m.detail ?? 0) <= 0.3) parts.push('few details');
  return parts.join('; ');
};

/**
 * What the samples must never turn into: the studio's default never-list minus what the samples themselves do (a naive
 * finish keeps simple, imperfect anatomy; a painterly one keeps soft edges), plus what they never do (shading on flat
 * samples, colour on black and white ones, a smooth finish on textured ones), and never a more polished finish. ≤ 8.
 */
export const avoidFrom = (profile: Pick<StyleProfile, 'centre'> | undefined): string[] => {
  const m = midsOf(profile);
  const medium = mediumOf(m);
  const finish = finishOf(medium, m);
  const out = DEFAULT_AVOID.filter((a) => {
    if (a === 'warped anatomy or extra fingers') return finish !== 'naive';
    if (a === 'muddy or blurry rendering') return finish !== 'painterly';
    return true;
  });
  out.push('a more polished or professional finish than the drawings');
  if (m.strokeW !== undefined) {
    if ((m.shadingLf ?? 0) < 0.15 && (m.satMean ?? 0) >= 0.1) out.push('shading or gradients');
    if ((m.satMean ?? 0) < 0.1) out.push('added colour');
    if ((m.textureHf ?? 0) >= 0.25) out.push('smooth digital colour');
  }
  return [...new Set(out)].slice(0, 8);
};

/** The read's fields samplesSpec uses (all optional: a measured-only profile has none). */
type ReadParts = Partial<Pick<StyleProfile, 'readKey' | 'medium' | 'finish' | 'traits' | 'never'>>;

/** Inspired by them keeps the medium, palette, texture and finish only: these rows. */
const INSPIRED_AXES: ReadonlySet<string> = new Set(['colour', 'fill', 'texture', 'detail']);

/**
 * The read's words on top of the measured spec (style-from-drawings.md § The Look card): the medium and finish the read
 * named, the traits that are on as the person corrected them (Inspired: colour, fill, texture and detail only), what they
 * struck and what the drawings never do as avoid lines, and the tune's steps. ≤ 120 words, the read's own words first.
 */
const withRead = (base: SamplesSpec, profile: ReadParts, inspired: boolean, tune: StyleTune | undefined, anchor: string): SamplesSpec => {
  const medium = profile.medium ?? base.medium;
  const finish = profile.finish ?? base.finish;
  const traits = traitsOn(profile).filter((t) => !inspired || INSPIRED_AXES.has(t.axis));
  const lead = inspired ? `In the medium, palette, texture and finish of ${anchor}` : `Drawn in the same hand as ${anchor}`;
  const tw = tuneWords(tune);
  const parts = [`${lead}: ${MEDIUM_WORDS[medium]}, a ${finish} finish`, ...traits.map((t) => `${AXIS_LABEL[t.axis].toLowerCase()}: ${traitValue(t)}`)];
  // A mixed look (style/mix.ts): the rows that follow a Studio Original say so, when the hand is the person's own.
  const fromSources = anchor === SOURCES_ANCHOR ? [] : traits.filter((t) => t.from === 'original').map((t) => AXIS_LABEL[t.axis].toLowerCase());
  if (fromSources.length) parts.push(`the ${fromSources.join(', ')} as in ${SOURCES_ANCHOR}`);
  if (tw) parts.push(tw);
  const lines = traits.find((t) => t.axis === 'lines');
  const linework = [lines ? traitValue(lines) : base.linework, tune?.lines ? tuneWords({ lines: tune.lines }) : ''].filter(Boolean).join('; ');
  const struck = [...traitsOff(profile).map((t) => `no ${t.value}`), ...(profile.never ?? [])];
  const avoid = [...new Set([...struck, ...base.avoid])].slice(0, 8);
  return { ...base, spec: clipWords(`${parts.join('; ')}. ${base.spec}`, SPEC_WORD_LIMIT), linework, avoid, medium, finish };
};

/**
 * The style words for a samples-led comic. With no measures yet (just added), a medium-free same-hand spec; the anchor is
 * always the drawings themselves. Inspired by them: medium, palette, texture and finish only. ≤ 120 words. With a read
 * (or a tune) its words lead (withRead); a profile with neither gives exactly the measured words.
 */
export function samplesSpec(
  profile: (Pick<StyleProfile, 'centre' | 'palette'> & ReadParts) | undefined,
  opts: SamplesSpecOptions = {}
): SamplesSpec {
  const base = measuredSpec(profile, opts);
  const inspired = opts.strength === 'inspired';
  const tuned = !!opts.tune && Object.values(opts.tune).some((v) => !!v);
  if (!profile || (!hasRead(profile) && !tuned)) return base;
  return withRead(base, hasRead(profile) ? profile : {}, inspired, opts.tune, anchorOf(opts));
}

/**
 * How the samples are spoken of. `sourcesOnly`: every sample is a Studio Original's crop (style/mix.ts kitOnly), so the
 * anchor is the STYLE SOURCES at either strength: there are no drawings of the person's own to name.
 */
export interface SamplesSpecOptions {
  strength?: 'exact' | 'inspired';
  tune?: StyleTune;
  sourcesOnly?: boolean;
}

const SOURCES_ANCHOR = 'the STYLE SOURCES';
const anchorOf = (opts: Pick<SamplesSpecOptions, 'strength' | 'sourcesOnly'>): string =>
  opts.strength === 'inspired' || opts.sourcesOnly ? SOURCES_ANCHOR : "THE ARTIST'S OWN DRAWINGS";

/** The measured words alone (STY-1's spec). */
function measuredSpec(profile: Pick<StyleProfile, 'centre' | 'palette'> | undefined, opts: Pick<SamplesSpecOptions, 'strength' | 'sourcesOnly'>): SamplesSpec {
  const m = midsOf(profile);
  const medium = mediumOf(m);
  const finish = finishOf(medium, m);
  const inspired = opts.strength === 'inspired';
  const anchor = anchorOf(opts);
  const avoid = avoidFrom(profile);
  const palette = (profile?.palette ?? []).slice(0, 8);
  const linework = m.strokeW === undefined ? `Lines exactly as drawn in ${anchor}` : lineWords(m, medium);
  let spec: string;
  if (m.strokeW === undefined) {
    spec = inspired
      ? `In the medium, palette, texture and finish of ${anchor}: the same tools, the same kind of line and colour, the same level of finish.`
      : `Drawn in the same hand as ${anchor}: the same tools, line weight, wobble, colour fill, shapes and proportions, at the same level of finish; never refined or redrawn in another style.`;
  } else if (medium === 'marker_crayon' && !inspired) {
    spec = markerCrayonSpec({ pct: strokePercentOf(m.strokeW), textured: (m.textureHf ?? 0) >= 0.12, simple: (m.detail ?? 1) <= 0.35, anchor });
  } else {
    const lead = inspired ? `In the medium, palette, texture and finish of ${anchor}` : `Drawn in the same hand as ${anchor}`;
    const parts = [`${lead}: ${MEDIUM_WORDS[medium]}`, lineWords(m, medium), fillWords(m, medium)];
    if (finish === 'naive') parts.push('simple shapes, flat and facing the viewer, as drawn');
    if (finish === 'sketchy') parts.push('loose, sketchy marks left visible');
    if (finish === 'painterly') parts.push('soft edges where the paint pools');
    if ((m.whiteSpace ?? 0) >= 0.6) parts.push('lots of bare white paper');
    parts.push((m.detail ?? 0) <= 0.3 ? 'few details' : 'as much detail as the drawings, no more');
    spec = `${parts.join('; ')}.`;
  }
  return { spec: clipWords(spec, SPEC_WORD_LIMIT), linework, avoid, palette, medium, finish };
}
