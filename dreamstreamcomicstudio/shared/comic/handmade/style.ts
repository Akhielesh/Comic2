// The comic's look from the child's own cover: the style spec written with the measured hand, and the notebook
// lettering sized to the measured marker. Pure. The words describe the medium only, never who drew it (no age, no
// "child": an image model draws a medium, and age words invite refusals).

import type { LetteringStyle, LetterStylePatch } from '../lettering/style.js';
import type { ComicDoc, StyleBible } from '../doc.js';
import { HANDMADE_PRESET, HANDMADE_PRESET_ID } from '../stylePresets.js';
import type { HandFingerprint, HandmadeBook } from './types.js';

/** What the look card says the look is, in three words. */
export const HANDMADE_LOOK_WORDS = 'thick marker · crayon fill · lined paper';
export const HANDMADE_LOOK_NAME = HANDMADE_PRESET.name;

/** A typical marker stroke on a notebook cover (fraction of the page width), when none could be measured. */
export const DEFAULT_STROKE_W = 0.006;

/** The stroke as the spec states it: "about 0.6% of the page width" (one decimal, 0.2..3 %). */
export const strokePercent = (strokeW: number | undefined): string => {
  const pct = Math.max(0.2, Math.min(3, (Number.isFinite(strokeW) && (strokeW as number) > 0 ? (strokeW as number) : DEFAULT_STROKE_W) * 100));
  return `${Math.round(pct * 10) / 10}%`;
};

/**
 * The style patch of a handmade book: the hidden handmade preset with the spec, linework, palette and avoid list from
 * the measured hand; locked (the look is the child's, the director never re-drafts it) and on ruled paper.
 */
export function handmadeStyle(hand: HandFingerprint | undefined): Pick<StyleBible, 'status' | 'name' | 'spec' | 'palette' | 'linework' | 'avoid' | 'presetId' | 'paperGround'> {
  const pct = strokePercent(hand?.strokeW);
  const textured = (hand?.crayonHf ?? 0.3) >= 0.12;
  const simple = (hand?.detail ?? 0.2) <= 0.35;
  const fill = textured
    ? 'flat crayon colour with visible strokes and white showing through, sometimes past the lines'
    : 'flat colour filled in by hand, sometimes past the lines';
  const spec = [
    `Naive hand-drawn picture in thick black felt-tip marker and wax crayon, exactly like the STYLE BOARD: bold, uneven black outlines about ${pct} of the page width, no tapering`,
    fill,
    'people as simple shapes: round heads, dot eyes, a few-line smile, straight stick arms and legs, hair as a few thick strokes, a ponytail as one curved stroke',
    'everything faces the viewer, flat, no perspective',
    `objects drawn flat from the front like icons${simple ? ', with very few details' : ''}.`
  ].join('; ');
  const palette = hand?.palette?.length ? hand.palette.slice(0, 8) : HANDMADE_PRESET.palette;
  return {
    status: 'locked',
    name: HANDMADE_PRESET.name,
    presetId: HANDMADE_PRESET_ID,
    spec,
    palette,
    linework: `Thick, uneven black felt-tip marker, about ${pct} of the page width, never tapered`,
    avoid: HANDMADE_PRESET.avoid.slice(),
    paperGround: 'ruled'
  };
}

/** The notebook lettering's balloon outline (× the base stroke, 0.0028 of the page width), clamped to 1.2..3.2. */
export const notebookBorderWidth = (strokeW: number | undefined): number => {
  const w = Number.isFinite(strokeW) && (strokeW as number) > 0 ? (strokeW as number) : DEFAULT_STROKE_W;
  return Math.round(Math.max(1.2, Math.min(3.2, w / 0.0028)) * 100) / 100;
};

/** The comic's lettering for a handmade book: the free notebook look, its balloons outlined like the artist's marker. */
export const notebookLettering = (strokeW: number | undefined): LetteringStyle => {
  const borderWidth = notebookBorderWidth(strokeW);
  const speech: LetterStylePatch = { borderWidth };
  return { presetId: 'notebook', kinds: { speech, thought: { borderWidth }, shout: { borderWidth } } };
};

/**
 * The look is the family's own pick, so the build leaves it as it is: a locked look other than the handmade one, or,
 * once the build has set the handmade look, any other look the family chose since (the studio's picker applies a preset
 * as drafted). Before the first build a drafted look is only a suggestion: the child's own look replaces it.
 */
export const familyPickedLook = (doc: Pick<ComicDoc, 'style'>, book: Pick<HandmadeBook, 'build'> | undefined): boolean => {
  const s = doc.style;
  if (s.presetId === HANDMADE_PRESET_ID || s.status === 'empty') return false;
  return s.status === 'locked' || !!book?.build;
};
