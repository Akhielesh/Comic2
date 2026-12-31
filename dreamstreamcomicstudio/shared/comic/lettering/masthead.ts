// Masthead presets (PUB-1; docs/features/publishing-releases.md): eight looks for a software-lettered cover title, each
// built only from lettering faces the app already ships (fonts.ts: base faces and the drawn Pro faces). A preset is a
// whole look: the title's face, case, fill, outline and shadow, the tagline's and the kicker's, where the title sits
// (top, middle or bottom third) and how tall its block is. `CoverTitleStyle.preset` names one; the person's own colour
// and position (titleStyle.title.textColor, titleStyle.box) sit on top. No preset = Classic, which is exactly the cover
// title every comic had before (TITLE_DEFAULT / TAGLINE_DEFAULT), so older covers draw byte-identical.
//
// Pure data and geometry; this file imports types only, so doc.ts can import MASTHEAD_PRESET_IDS without a cycle.

import type { Box, ComicDoc } from '../doc.js';
import type { AnyFontId } from './proFonts.js';
import type { DropShadow, LetterStyle, TextCase, TextStroke } from './style.js';

export const MASTHEAD_PRESET_IDS = ['classic', 'storybook', 'poster', 'manga', 'kicker', 'handwritten', 'magazine', 'minimal'] as const;
export type MastheadPresetId = (typeof MASTHEAD_PRESET_IDS)[number];
export const isMastheadPreset = (v: unknown): v is MastheadPresetId => typeof v === 'string' && (MASTHEAD_PRESET_IDS as readonly string[]).includes(v);

/** One block's look (title, tagline or kicker). The face may be a drawn Pro face: presets are code, never client input. */
export interface CoverTextStyle {
  font: AnyFontId;
  weight: LetterStyle['weight'];
  italic: boolean;
  textCase: TextCase;
  textColor: string;
  textStroke: TextStroke | null;
  shadow: DropShadow | null;
  align: 'center' | 'left' | 'right';
  lineHeight: number;
  sizeScale: number;
}

export type CoverThird = 'top' | 'middle' | 'bottom';
export const COVER_THIRDS: readonly CoverThird[] = ['top', 'middle', 'bottom'];

export interface MastheadPreset {
  id: MastheadPresetId;
  label: string;
  /** One plain line for the tile's hint. */
  hint: string;
  title: CoverTextStyle;
  tagline: CoverTextStyle;
  kicker: CoverTextStyle;
  /** Where the title sits when the person has not moved it. */
  third: CoverThird;
  /** The title block's height, a fraction of the page height. */
  height: number;
  /** A soft dark band behind the words (Minimal): its contrast never depends on the art. */
  band?: boolean;
  /** The kicker sits on an ink strip (Kicker + title). */
  kickerStrip?: boolean;
  /** The badge's face and colours (a disc in a corner). */
  badge: { font: AnyFontId; fill: string; ink: string };
}

const INK = '#111111';
const WHITE = '#ffffff';

/** The cover title every comic had before presets (CoverTitleLayer TITLE_DEFAULT): Classic. */
export const CLASSIC_TITLE: CoverTextStyle = {
  font: 'bangers',
  weight: 400,
  italic: false,
  textCase: 'upper',
  textColor: WHITE,
  textStroke: { color: INK, width: 0.14 },
  shadow: { color: INK, dx: 0.04, dy: 0.05 },
  align: 'center',
  lineHeight: 1.05,
  sizeScale: 1
};
/** CoverTitleLayer TAGLINE_DEFAULT. */
export const CLASSIC_TAGLINE: CoverTextStyle = {
  font: 'comic-neue',
  weight: 700,
  italic: false,
  textCase: 'as_typed',
  textColor: WHITE,
  textStroke: { color: INK, width: 0.16 },
  shadow: null,
  align: 'center',
  lineHeight: 1.2,
  sizeScale: 1
};
const KICKER: CoverTextStyle = {
  font: 'atkinson',
  weight: 700,
  italic: false,
  textCase: 'upper',
  textColor: WHITE,
  textStroke: { color: INK, width: 0.18 },
  shadow: null,
  align: 'center',
  lineHeight: 1.1,
  sizeScale: 1
};
const BADGE = { font: 'lilita-one' as AnyFontId, fill: '#e23b2e', ink: WHITE };

const style = (base: CoverTextStyle, patch: Partial<CoverTextStyle>): CoverTextStyle => ({ ...base, ...patch });

export const MASTHEAD_PRESETS: Readonly<Record<MastheadPresetId, MastheadPreset>> = {
  classic: { id: 'classic', label: 'Classic', hint: 'Big comic letters with a bold outline, at the top.', title: CLASSIC_TITLE, tagline: CLASSIC_TAGLINE, kicker: KICKER, third: 'top', height: 0.2, badge: BADGE },
  storybook: {
    id: 'storybook',
    label: 'Storybook',
    hint: 'Soft, rounded letters for a picture book.',
    title: style(CLASSIC_TITLE, { font: 'fredoka', weight: 700, textCase: 'title', textColor: '#fff8e7', textStroke: { color: '#3a2a1a', width: 0.1 }, shadow: { color: '#3a2a1a', dx: 0.02, dy: 0.04 }, lineHeight: 1.08 }),
    tagline: style(CLASSIC_TAGLINE, { font: 'fredoka', weight: 600, textColor: '#fff8e7', textStroke: { color: '#3a2a1a', width: 0.14 } }),
    kicker: style(KICKER, { font: 'fredoka', weight: 600, textCase: 'as_typed', textColor: '#fff8e7', textStroke: { color: '#3a2a1a', width: 0.16 } }),
    third: 'top',
    height: 0.18,
    badge: { font: 'fredoka', fill: '#f4b942', ink: '#3a2a1a' }
  },
  poster: {
    id: 'poster',
    label: 'Poster',
    hint: 'Heavy capitals across the bottom, like a film poster.',
    title: style(CLASSIC_TITLE, { font: 'bowlby-one-sc', textStroke: { color: '#000000', width: 0.08 }, shadow: { color: '#000000', dx: 0.04, dy: 0.06 }, lineHeight: 1 }),
    tagline: style(CLASSIC_TAGLINE, { font: 'atkinson', weight: 700, textCase: 'upper', textStroke: { color: '#000000', width: 0.14 } }),
    kicker: KICKER,
    third: 'bottom',
    height: 0.22,
    badge: BADGE
  },
  manga: {
    id: 'manga',
    label: 'Manga',
    hint: 'Blocky letters set left, with a thick outline.',
    title: style(CLASSIC_TITLE, { font: 'bungee', textStroke: { color: INK, width: 0.16 }, shadow: null, align: 'left', lineHeight: 1 }),
    tagline: style(CLASSIC_TAGLINE, { font: 'atkinson', weight: 700, align: 'left' }),
    kicker: style(KICKER, { align: 'left' }),
    third: 'top',
    height: 0.2,
    badge: { font: 'bungee', fill: INK, ink: WHITE }
  },
  kicker: {
    id: 'kicker',
    label: 'Kicker + title',
    hint: 'A short line on an ink strip, then the title.',
    title: style(CLASSIC_TITLE, { font: 'luckiest-guy', textStroke: { color: INK, width: 0.1 }, lineHeight: 1.02 }),
    tagline: CLASSIC_TAGLINE,
    kicker: style(KICKER, { textColor: '#ffd23f', textStroke: null }),
    third: 'top',
    height: 0.2,
    kickerStrip: true,
    badge: BADGE
  },
  handwritten: {
    id: 'handwritten',
    label: 'Handwritten',
    hint: 'Lettered by hand, warm and loose.',
    title: style(CLASSIC_TITLE, { font: 'kalam', weight: 700, textCase: 'as_typed', textStroke: { color: '#1b1b1b', width: 0.12 }, shadow: null, lineHeight: 1.05 }),
    tagline: style(CLASSIC_TAGLINE, { font: 'kalam', weight: 700 }),
    kicker: style(KICKER, { font: 'kalam', textCase: 'as_typed' }),
    third: 'top',
    height: 0.2,
    badge: { font: 'kalam', fill: WHITE, ink: '#1b1b1b' }
  },
  magazine: {
    id: 'magazine',
    label: 'Magazine',
    hint: 'A serif nameplate across the top.',
    title: style(CLASSIC_TITLE, { font: 'cinzel', weight: 700, textStroke: null, shadow: { color: '#000000b3', dx: 0.02, dy: 0.03 }, lineHeight: 1, sizeScale: 1.1 }),
    tagline: style(CLASSIC_TAGLINE, { font: 'cinzel', weight: 700, textCase: 'upper', textStroke: { color: '#000000', width: 0.1 } }),
    kicker: style(KICKER, { font: 'cinzel', textStroke: { color: '#000000', width: 0.12 } }),
    third: 'top',
    height: 0.16,
    badge: { font: 'cinzel', fill: '#b11226', ink: WHITE }
  },
  minimal: {
    id: 'minimal',
    label: 'Minimal',
    hint: 'Clean small type on a soft band at the bottom.',
    title: style(CLASSIC_TITLE, { font: 'atkinson', weight: 700, textCase: 'as_typed', textStroke: null, shadow: null, align: 'left', lineHeight: 1.1, sizeScale: 0.72 }),
    tagline: style(CLASSIC_TAGLINE, { font: 'atkinson', weight: 400, textStroke: null, align: 'left' }),
    kicker: style(KICKER, { textStroke: null, align: 'left' }),
    third: 'bottom',
    height: 0.12,
    band: true,
    badge: { font: 'atkinson', fill: WHITE, ink: INK }
  }
};

export const mastheadPreset = (id: unknown): MastheadPreset => (isMastheadPreset(id) ? MASTHEAD_PRESETS[id] : MASTHEAD_PRESETS.classic);

/** The faces a preset draws (title, tagline, kicker, badge), for the font loader. */
export const mastheadFaces = (id: unknown): AnyFontId[] => {
  const p = mastheadPreset(id);
  return [...new Set([p.title.font, p.tagline.font, p.kicker.font, p.badge.font])];
};

const r4 = (n: number) => Math.round(n * 10000) / 10000;
/** Minimal and Manga set left: a narrower block from the left margin. */
const leftSet = (p: MastheadPreset) => p.title.align === 'left';

/** The title block for a third (page-normalized). Top keeps the classic box; the tagline sits under the block. */
export const mastheadBox = (presetId: unknown, third: CoverThird): Box => {
  const p = mastheadPreset(presetId);
  const h = p.height;
  const x = leftSet(p) ? 0.07 : 0.06;
  const w = leftSet(p) ? 0.82 : 0.88;
  const y = third === 'top' ? 0.04 : third === 'middle' ? 0.5 - h / 2 - 0.04 : 1 - h - 0.13;
  return { x, y: r4(y), w, h };
};

/** Which third a stored title box sits in (its centre). */
export const thirdOf = (box: Box | undefined): CoverThird => {
  if (!box) return 'top';
  const c = box.y + box.h / 2;
  return c < 1 / 3 ? 'top' : c < 2 / 3 ? 'middle' : 'bottom';
};

const overlap = (a: Box, b: Box): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

/** Faces on the cover art (its last check's face boxes), page-normalized. */
export const coverFaces = (doc: Pick<ComicDoc, 'cover'>): Box[] =>
  (doc.cover?.render?.qc?.keepOut ?? []).filter((k) => k?.kind === 'face' && k.box).map((k) => k.box);

/**
 * The third that keeps the title off faces: the preset's own third unless a face sits under it, then the third whose
 * block covers the least face area (ties keep the order top, bottom, middle: a title in the middle of a face is last).
 */
export const clearThird = (presetId: unknown, faces: readonly Box[]): CoverThird => {
  const p = mastheadPreset(presetId);
  const cover = (t: CoverThird) => faces.reduce((sum, f) => sum + overlap(mastheadBox(p.id, t), f), 0);
  if (cover(p.third) === 0) return p.third;
  const order: CoverThird[] = [p.third, ...(['top', 'bottom', 'middle'] as CoverThird[]).filter((t) => t !== p.third)];
  return order.reduce((best, t) => (cover(t) < cover(best) - 1e-9 ? t : best), order[0]);
};
