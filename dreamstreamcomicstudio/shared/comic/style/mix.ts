// A Studio Original's look on a comic (STY-5; docs/features/style-from-drawings.md § Studio Originals as looks), alone or
// mixed with the person's own drawings. The kit is kept apart from the drawings' read (StyleProfile.original), so a
// re-measure or a read never loses it and adding it never makes a read stale. lookProfileOf is the ONE merged view the
// pages, the writer, the Director and the Look card read:
//  - no kit: the profile itself;
//  - only the kit (no drawing of the person's own): the kit's words, measures and palette;
//  - mixed: each trait axis follows its source (MIX_DEFAULT, or the person's swap): lines, faces, bodies and shapes from
//    the drawings; colour, fill and texture from the Original; the rest from the drawings. The measures follow the same
//    sources (AXIS_MEASURES), the palette follows colour, the medium and finish follow texture, and "never" is both.
// The status (measured, read, stale…) is always the raw profile's. Pure.

import type { ComicDoc, RefAsset, StyleFingerprint, StyleMeasure, StyleOriginalLook, StyleProfile, StyleTrait, TraitAxis, TraitSource } from '../doc.js';
import { isKitKey, type PublishableOriginalKey } from '../originalStyles.js';
import { styleSamplesOf } from './sampleSet.js';
import { NEVER_MAX, TRAIT_AXES, hasRead } from './traits.js';

/** Where each axis comes from when the drawings and an Original both lead. */
export const MIX_DEFAULT: Readonly<Record<TraitAxis, TraitSource>> = {
  lines: 'samples',
  faces: 'samples',
  bodies: 'samples',
  shapes: 'samples',
  colour: 'original',
  fill: 'original',
  texture: 'original',
  space: 'samples',
  backgrounds: 'samples',
  borders: 'samples',
  detail: 'samples'
};

/** The hand: these always follow the drawings unless the person swaps them. */
const HAND_AXES: ReadonlySet<TraitAxis> = new Set(['lines', 'faces', 'bodies', 'shapes']);

/** The measures each axis stands for (fingerprint.ts STYLE_MEASURES, every one in exactly one axis). */
export const AXIS_MEASURES: Readonly<Partial<Record<TraitAxis, readonly StyleMeasure[]>>> = {
  lines: ['strokeW', 'strokeVar', 'lineDark'],
  colour: ['chroma', 'satMean'],
  fill: ['shadingLf'],
  texture: ['textureHf', 'screentone'],
  detail: ['detail', 'edgeDensity'],
  space: ['whiteSpace']
};

/** The crops of a Studio Original in Style (servable, not hidden): what the comic's `original` is recomputed from. */
export const kitRefsOf = (doc: Pick<ComicDoc, 'style'>): RefAsset[] =>
  styleSamplesOf(doc).filter((r) => !r.hidden && r.provenance?.kind === 'original' && isKitKey(r.provenance.key));

/** The kit those crops are of (one kit at a time: adopting another replaces it). */
export const kitKeyOfRefs = (refs: readonly Pick<RefAsset, 'provenance'>[]): PublishableOriginalKey | undefined => {
  for (const r of refs) if (r.provenance?.kind === 'original' && isKitKey(r.provenance.key)) return r.provenance.key;
  return undefined;
};

/**
 * Only a preset's preview leads the look (COMIC_LIBRARY_PRESET_BOARD): no drawing of the person's own and no Original. The
 * preset's words lead the prompt then, and the preview is sent as a STYLE SOURCE.
 */
export const presetArtLed = (doc: Pick<ComicDoc, 'style'>): boolean => {
  if (doc.style.lead !== 'samples') return false;
  const refs = styleSamplesOf(doc).filter((r) => !r.hidden);
  return refs.length > 0 && refs.every((r) => r.provenance?.kind === 'preset');
};

/** A Library look's picture in Style: a Studio Original's crop or a preset's preview, never the person's own. */
export const isLibraryLook = (r: Pick<RefAsset, 'provenance'>): boolean => r.provenance?.kind === 'original' || r.provenance?.kind === 'preset';

/**
 * Only Library looks lead (a Studio Original's crops, a preset's preview): nothing of the person's own is in the set and
 * the book is not handmade. The person's tap on another Library look swaps it (actions/library.ts), as adopting another
 * Original does; their own drawings still lead until they switch away from them in Style.
 */
export const libraryLookLed = (doc: Pick<ComicDoc, 'style' | 'handmade'>): boolean => {
  if (doc.style.lead !== 'samples' || doc.handmade) return false;
  const refs = styleSamplesOf(doc).filter((r) => !r.hidden);
  return refs.length > 0 && refs.every(isLibraryLook);
};

/** The Original's look on this comic (its kit key), if any. */
export const kitKeyOf = (doc: Pick<ComicDoc, 'style'>): string | undefined => doc.style.profile?.original?.key;

/** Only the Original leads: no drawing of the person's own is measured. */
export const kitOnly = (profile: Pick<StyleProfile, 'original' | 'samples'> | undefined): boolean => !!profile?.original && !profile.samples?.length;

/** The person's drawings and an Original both lead (the Look card offers "Mix them" until answered). */
export const mixedOf = (profile: Pick<StyleProfile, 'original' | 'samples'> | undefined): boolean => !!profile?.original && !!profile.samples?.length;

/** Which source an axis follows. No kit: the drawings; only the kit: the Original. */
export const traitSource = (profile: Pick<StyleProfile, 'original' | 'samples'> | undefined, axis: TraitAxis): TraitSource => {
  if (!profile?.original) return 'samples';
  if (kitOnly(profile)) return 'original';
  return profile.original.mix?.[axis] ?? MIX_DEFAULT[axis];
};

/**
 * The trait axes a look mixed with a Studio Original takes from the Original (MIX_DEFAULT: colour, fill, texture, or the
 * rows the person swapped). Empty without a kit or with only the kit (nothing then follows the person's drawings): the
 * page check never judges these rows against the person's drawing, and Redraw closer asks for them from the STYLE SOURCES.
 */
export const originalAxesOf = (profile: Pick<StyleProfile, 'original' | 'samples'> | undefined): TraitAxis[] =>
  mixedOf(profile) ? TRAIT_AXES.filter((axis) => traitSource(profile, axis) === 'original') : [];

/** The measures the Original's crops lead in a mixed look (bandsOf's `bySource.measures`). */
export const originalMeasures = (profile: Pick<StyleProfile, 'original' | 'samples'> | undefined): StyleMeasure[] =>
  TRAIT_AXES.flatMap((axis) => (traitSource(profile, axis) === 'original' ? [...(AXIS_MEASURES[axis] ?? [])] : []));

const tagged = (t: StyleTrait, from: TraitSource): StyleTrait => (t.from === from || (from === 'samples' && !t.from) ? t : { ...t, from });

/** One trait per axis, in the order the axes are listed, each tagged with the source it came from. */
const mergedTraits = (profile: StyleProfile, kit: StyleOriginalLook): StyleTrait[] => {
  const read = hasRead(profile) ? (profile.traits ?? []) : [];
  const of = (src: TraitSource, axis: TraitAxis): StyleTrait | undefined =>
    src === 'original' ? kit.traits.find((t) => t.axis === axis) : read.find((t) => t.axis === axis);
  const out: StyleTrait[] = [];
  for (const axis of TRAIT_AXES) {
    const src = traitSource(profile, axis);
    const chosen = of(src, axis);
    if (chosen) {
      out.push(tagged(chosen, src));
      continue;
    }
    // A row the chosen source does not have: the other source's, unless the person chose this source themselves or it
    // is the hand (the drawings' measures speak for it then).
    if (kit.mix?.[axis] !== undefined || (HAND_AXES.has(axis) && src === 'samples')) continue;
    const other: TraitSource = src === 'original' ? 'samples' : 'original';
    const fallback = of(other, axis);
    if (fallback) out.push(tagged(fallback, other));
  }
  return out;
};

const centreOfMix = (profile: StyleProfile, kit: StyleOriginalLook): Record<StyleMeasure, number> => {
  const out = { ...profile.centre };
  for (const m of originalMeasures(profile)) if (Number.isFinite(kit.centre[m])) out[m] = kit.centre[m];
  return out;
};

/** The kit as the fingerprints bandsOf reads (its crops, else its centre as one print). */
export const kitFps = (kit: Pick<StyleOriginalLook, 'fps' | 'centre' | 'palette'>): StyleFingerprint[] => (kit.fps?.length ? kit.fps : [{ ...kit.centre, palette: kit.palette }]);

/**
 * The look as the pages draw it (see the file comment). A synthetic readKey (`original:<key>`) stands for the kit's
 * words when the drawings have no read, so samplesSpec and profileLine use them; read the status from the raw profile.
 */
export const lookProfileOf = <P extends StyleProfile | undefined>(profile: P): P => {
  if (!profile?.original) return profile;
  const kit = profile.original;
  if (kitOnly(profile)) {
    const traits = kit.traits.map((t) => tagged(t, 'original'));
    return {
      ...profile,
      readKey: profile.readKey ?? `original:${kit.key}`,
      medium: kit.medium,
      finish: kit.finish,
      colour: kit.colour,
      traits,
      never: kit.never.slice(0, NEVER_MAX),
      summary: kit.summary,
      centre: { ...kit.centre },
      palette: kit.palette.slice(0, 8)
    } as P;
  }
  const read = hasRead(profile);
  const fromKit = (axis: TraitAxis) => traitSource(profile, axis) === 'original';
  const textureKit = fromKit('texture');
  const colourKit = fromKit('colour');
  const never = [...new Set([...(read ? (profile.never ?? []) : []), ...kit.never])].slice(0, NEVER_MAX);
  return {
    ...profile,
    readKey: profile.readKey ?? `original:${kit.key}`,
    // A source with no words for it (drawings not read yet): the measured words speak (samplesSpec's own medium).
    medium: textureKit ? kit.medium : read ? profile.medium : undefined,
    finish: textureKit ? kit.finish : read ? profile.finish : undefined,
    colour: colourKit ? kit.colour : read ? profile.colour : undefined,
    traits: mergedTraits(profile, kit),
    never,
    summary: (read ? profile.summary : undefined) ?? kit.summary,
    centre: centreOfMix(profile, kit),
    palette: colourKit ? kit.palette.slice(0, 8) : profile.palette
  } as P;
};
