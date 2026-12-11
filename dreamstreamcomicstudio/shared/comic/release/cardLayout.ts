// Link-card geometry (PUB-1; docs/features/publishing-releases.md): the 1200×630 layout of every card design, pure.
// The client draws it as SVG (the Publish sheet's tiles and its messenger preview) and the server composes the same
// layout with sharp + Pango (server publication/ogTemplates.ts), so the card the person picks is the card people see.
// Text is fitted with the injected Measure: both sides pass the registry estimate (lettering/layout.ts estimateMeasure),
// so line breaks and sizes agree exactly; each line is then drawn on its own.
//
// Rules every template keeps: the important words (title, line, quote, numeral), the rating chip and the kicker sit
// inside the centre 630×630 square that WhatsApp, Discord and iMessage crop to; decorative pictures may sit outside it.
// 'cover' here is only the preview of today's card: the server keeps drawing that one exactly as before (ogImage.ts).

import type { Box } from '../doc.js';
import { scriptOf } from '../languages.js';
import { normalizeLetteringText, wrapBalancedLines } from '../textLayout.js';
import { fontString, resolveLetteringFont } from '../lettering/fonts.js';
import { applyTextCase, type Measure } from '../lettering/layout.js';
import type { AnyFontId } from '../lettering/proFonts.js';
import type { TextCase } from '../lettering/style.js';
import type { CardTemplate, CardTone } from './card.js';
import { CARD_H, CARD_W, SQUARE_SAFE, contrastRatio, inkFor, luminanceOfHex } from './designChecks.js';

/** The card picture's shape (Poster, Panel): the whole card's. */
export const CARD_CROP_ASPECT = CARD_W / CARD_H;
/** Each Peek inside picture's shape. */
export const PEEK_ASPECT = 360 / 410;
export const PAPER = '#f4efe4';
export const INK_BG = '#141414';

export interface CardRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Where a picture comes from: the published cover, or a part of a drawn page. */
export type CardSource = { kind: 'cover' } | { kind: 'page'; pageId: string; box: Box };
export interface CardImage {
  slot: 'backdrop' | 'hero' | 'thumb' | 'peek';
  src: CardSource;
  rect: CardRect;
  radius: number;
  /** Backdrop only: blurred and darkened under the words. */
  blur?: boolean;
}
export interface CardShape {
  rect: CardRect;
  fill: string;
  opacity: number;
  radius: number;
  /** A vertical fade from clear (top) to `opacity` (bottom). */
  fade?: boolean;
}
export interface CardText {
  role: 'title' | 'line' | 'quote' | 'speaker' | 'numeral' | 'eyebrow' | 'meta' | 'chip';
  lines: string[];
  fontId: AnyFontId;
  weight: number;
  size: number;
  /** Line advance in px. */
  lineHeight: number;
  /** Anchor x and the first line's baseline. */
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  color: string;
  /** Outline (px) under the fill, for words on art. */
  stroke?: { color: string; width: number };
  dir: 'ltr' | 'rtl';
  lang: string;
}
export interface CardLayoutPlan {
  /** A card design, or PUB-5's 'teaser' (the "Out Fri 5 Dec" card a scheduled link previews with until release). */
  template: CardTemplate | 'teaser';
  w: number;
  h: number;
  /** The card's ground colour (under any backdrop). */
  ground: string;
  images: CardImage[];
  shapes: CardShape[];
  texts: CardText[];
}

export interface CardInput {
  template: CardTemplate;
  tone: CardTone;
  /** The Colour tone's colour (from the art's palette) and the art's own dominant colour (the Art tone's ground). */
  swatch?: string;
  themeColor?: string;
  title: string;
  /** The title's masthead face and case (the cover's look). */
  titleFont: AnyFontId;
  titleCase: TextCase;
  line?: string;
  quote?: { text: string; speaker?: string };
  /** The Issue design's number ("2"). */
  numeral?: string;
  /** "Kids comic · 8 pages". */
  meta: string;
  /** "Rated PG"; absent when the publication has no rating yet. */
  chip?: string;
  lang: string;
  /** The picture (Poster, Panel; the Quote and Issue thumbnails when there is no cover). */
  hero?: CardSource;
  hasCover: boolean;
  /** Peek inside's three pictures. */
  peeks?: CardSource[];
}

const SANS: AnyFontId = 'noto-sans';
const sq = SQUARE_SAFE;
const r1 = (n: number) => Math.round(n * 10) / 10;

interface Fitted {
  lines: string[];
  size: number;
  fontId: AnyFontId;
  weight: number;
  lineHeight: number;
  dir: 'ltr' | 'rtl';
}

/** The largest size (from `sizes`, largest first) whose balanced wrap fits `maxW` × `maxLines`; the smallest otherwise. */
export const fitCardText = (text: string, fontId: AnyFontId, weight: number, lang: string, maxW: number, maxLines: number, sizes: readonly number[], measure: Measure, textCase: TextCase = 'as_typed'): Fitted | null => {
  const spec = scriptOf(lang);
  const t = applyTextCase(normalizeLetteringText(text), textCase, lang);
  if (!t) return null;
  const rf = resolveLetteringFont(fontId, 'caption', lang, { weight });
  let best: Fitted | null = null;
  for (const size of sizes) {
    const font = fontString(rf.fontId, size, rf.weight, false);
    const m = (s: string) => measure(s, font);
    const lines = wrapBalancedLines(t, lang, maxW, m);
    best = { lines, size, fontId: rf.fontId, weight: rf.weight, lineHeight: r1(size * 1.12 * (spec.lineHeight / 1.3)), dir: spec.dir };
    if (lines.length <= maxLines && Math.max(0, ...lines.map(m)) <= maxW) return best;
  }
  if (!best) return null;
  // Still too long at the smallest size: keep `maxLines` lines and end the last with an ellipsis.
  if (best.lines.length > maxLines) {
    const kept = best.lines.slice(0, maxLines);
    const font = fontString(best.fontId, best.size, best.weight, false);
    let last = kept[maxLines - 1];
    while (last.length > 1 && measure(`${last}…`, font) > maxW) last = Array.from(last).slice(0, -1).join('').trimEnd();
    kept[maxLines - 1] = `${last}…`;
    best = { ...best, lines: kept };
  }
  return best;
};

const textOf = (role: CardText['role'], f: Fitted, x: number, top: number, anchor: CardText['anchor'], color: string, lang: string, stroke?: CardText['stroke']): CardText => ({
  role,
  lines: f.lines,
  fontId: f.fontId,
  weight: f.weight,
  size: f.size,
  lineHeight: f.lineHeight,
  x: r1(x),
  // First baseline: the line box's top plus ~0.8 of the size.
  y: r1(top + f.size * 0.82),
  anchor,
  color,
  ...(stroke ? { stroke } : {}),
  dir: f.dir,
  lang
});
const heightOf = (f: Fitted) => f.lineHeight * (f.lines.length - 1) + f.size;

/** The ground colour and the ink that reads on it, for a tone. Art reads as dark (it is darkened under the words). */
export const toneColors = (tone: CardTone, swatch?: string, theme?: string): { ground: string; ink: string; soft: string } => {
  if (tone === 'paper') return { ground: PAPER, ink: '#1b1b1b', soft: '#3d3a35' };
  if (tone === 'colour') {
    // The swatch comes from the art's palette (cardInputOf); a comic with no palette gets one quiet blue on both sides.
    const c = swatch && luminanceOfHex(swatch) !== null ? swatch : '#3b5b8c';
    const lum = luminanceOfHex(c) ?? 0.2;
    const ink = inkFor(lum);
    return { ground: c, ink, soft: ink };
  }
  if (tone === 'ink') return { ground: INK_BG, ink: '#ffffff', soft: '#d8d8d8' };
  return { ground: theme && luminanceOfHex(theme) !== null ? theme : '#1a1714', ink: '#ffffff', soft: '#e8e8e8' };
};

/** The card's foot row, inside the square: the rating chip, then the meta words ("Comic · 6 pages"), centred as one. */
const ROW_TOP = 566;
const ROW_H = 38;
/** The lowest a template's own words may reach, so they never meet the foot row. */
const ABOVE_ROW = ROW_TOP - 10;
const footRow = (input: CardInput, measure: Measure, dark: boolean, withMeta: boolean): { shapes: CardShape[]; texts: CardText[] } => {
  const chip = input.chip ? fitCardText(input.chip, SANS, 600, 'en', 300, 1, [20], measure) : null;
  const chipW = chip ? Math.ceil(measure(chip.lines[0], fontString(chip.fontId, chip.size, chip.weight, false))) + 28 : 0;
  const metaMax = sq.w - 40 - (chip ? chipW + 12 : 0);
  const meta = withMeta ? fitCardText(input.meta, SANS, 600, 'en', metaMax, 1, [20, 18, 16], measure) : null;
  const metaW = meta ? Math.ceil(measure(meta.lines[0], fontString(meta.fontId, meta.size, meta.weight, false))) : 0;
  const total = chipW + (chip && meta ? 12 : 0) + metaW;
  let x = CARD_W / 2 - total / 2;
  const shapes: CardShape[] = [];
  const texts: CardText[] = [];
  if (chip) {
    const rect = { x: r1(x), y: ROW_TOP, w: chipW, h: ROW_H };
    shapes.push({ rect, fill: dark ? '#000000' : '#ffffff', opacity: dark ? 0.55 : 0.85, radius: 19 });
    // The rating is product chrome: English in every edition (owner decision 24).
    texts.push(textOf('chip', chip, rect.x + 14, ROW_TOP + (ROW_H - chip.size) / 2, 'start', dark ? '#ffffff' : '#1b1b1b', 'en'));
    x += chipW + 12;
  }
  if (meta) texts.push(textOf('meta', meta, x, ROW_TOP + (ROW_H - meta.size) / 2, 'start', dark ? '#ffffffcc' : '#1b1b1bcc', 'en'));
  return { shapes, texts };
};

/** The 1200×630 layout of a card design (pure). */
export function cardLayout(input: CardInput, measure: Measure): CardLayoutPlan {
  const { template, lang } = input;
  const tone = template === 'poster' ? 'art' : input.tone;
  const colors = toneColors(tone, input.swatch, input.themeColor);
  const images: CardImage[] = [];
  const shapes: CardShape[] = [];
  const texts: CardText[] = [];
  const hero = input.hero ?? (input.hasCover ? ({ kind: 'cover' } as const) : undefined);
  const cover: CardSource | undefined = input.hasCover ? { kind: 'cover' } : hero;
  // Art tone: the picture, blurred and darkened, fills the card.
  if (tone === 'art' && template !== 'poster' && (cover || hero)) images.push({ slot: 'backdrop', src: (cover || hero)!, rect: { x: 0, y: 0, w: CARD_W, h: CARD_H }, radius: 0, blur: true });
  const onArt = tone === 'art';
  const outline = onArt ? { color: '#14110f', width: 3 } : undefined;
  const ink = colors.ink;
  const add = (t: CardText | null) => t && texts.push(t);

  switch (template) {
    case 'poster': {
      if (hero) images.push({ slot: 'hero', src: hero, rect: { x: 0, y: 0, w: CARD_W, h: CARD_H }, radius: 0 });
      shapes.push({ rect: { x: 0, y: 250, w: CARD_W, h: CARD_H - 250 }, fill: '#000000', opacity: 0.72, radius: 0, fade: true });
      const title = fitCardText(input.title, input.titleFont, 700, lang, sq.w - 60, 2, [84, 76, 68, 60, 52, 44, 38], measure, input.titleCase);
      const line = input.line ? fitCardText(input.line, SANS, 600, lang, sq.w - 80, 1, [28, 25, 22], measure) : null;
      const bottom = ABOVE_ROW;
      let y = bottom - (line ? heightOf(line) + 14 : 0);
      if (title) {
        const top = y - heightOf(title);
        add(textOf('title', title, CARD_W / 2, top, 'middle', '#ffffff', lang, { color: '#14110f', width: 4 }));
        y = top;
      }
      if (line) add(textOf('line', line, CARD_W / 2, bottom - heightOf(line), 'middle', '#f2f2f2', lang));
      break;
    }
    case 'panel': {
      const rect = { x: sq.x, y: 36, w: sq.w, h: Math.round(sq.w / CARD_CROP_ASPECT) };
      if (hero) images.push({ slot: 'hero', src: hero, rect, radius: 14 });
      const title = fitCardText(input.title, input.titleFont, 700, lang, sq.w - 40, 2, [56, 50, 44, 38, 32], measure, input.titleCase);
      const line = input.line ? fitCardText(input.line, SANS, 600, lang, sq.w - 40, 1, [26, 23, 20], measure) : null;
      let y = rect.y + rect.h + 26;
      if (title) {
        add(textOf('title', title, CARD_W / 2, y, 'middle', ink, lang, outline));
        y += heightOf(title) + 14;
      }
      if (line) add(textOf('line', line, CARD_W / 2, Math.min(y, ABOVE_ROW - heightOf(line)), 'middle', colors.soft, lang));
      break;
    }
    case 'quote': {
      if (cover) images.push({ slot: 'thumb', src: cover, rect: { x: 48, y: 135, w: 200, h: 300 }, radius: 12 });
      const q = input.quote?.text || input.line || input.title;
      const quote = fitCardText(`“${q}”`, input.titleFont, 700, lang, sq.w - 70, 5, [60, 54, 48, 42, 36, 30], measure, 'as_typed');
      const who = input.quote?.speaker ? fitCardText(`— ${input.quote.speaker}`, SANS, 600, lang, sq.w - 80, 1, [26, 23], measure) : null;
      const title = fitCardText(input.title, input.titleFont, 700, lang, sq.w - 80, 1, [30, 26, 22], measure, input.titleCase);
      const block = (quote ? heightOf(quote) : 0) + (who ? heightOf(who) + 18 : 0);
      let y = Math.max(60, (CARD_H - 90 - block) / 2);
      if (quote) {
        add(textOf('quote', quote, CARD_W / 2, y, 'middle', ink, lang, outline));
        y += heightOf(quote) + 18;
      }
      if (who) add(textOf('speaker', who, CARD_W / 2, y, 'middle', colors.soft, lang));
      if (title) add(textOf('title', title, CARD_W / 2, ABOVE_ROW - heightOf(title), 'middle', colors.soft, lang, outline));
      break;
    }
    case 'issue': {
      if (cover) images.push({ slot: 'thumb', src: cover, rect: { x: 935, y: 75, w: 240, h: 360 }, radius: 12 });
      const eyebrow = fitCardText('No.', SANS, 700, 'en', 160, 1, [30], measure);
      const numeral = fitCardText(input.numeral || '1', input.titleFont, 700, 'en', 260, 1, [300, 260, 220, 180], measure);
      const title = fitCardText(input.title, input.titleFont, 700, lang, sq.w - 60, 2, [54, 48, 42, 36, 30], measure, input.titleCase);
      const line = input.line ? fitCardText(input.line, SANS, 600, lang, sq.w - 60, 1, [24, 21], measure) : null;
      const left = sq.x + 30;
      if (eyebrow) add(textOf('eyebrow', eyebrow, left, 40, 'start', colors.soft, 'en'));
      if (numeral) add(textOf('numeral', numeral, left - 6, 70, 'start', ink, 'en', outline));
      let y = 70 + (numeral ? numeral.size : 0) + 6;
      if (title) {
        add(textOf('title', title, left, y, 'start', ink, lang, outline));
        y += heightOf(title) + 12;
      }
      if (line) add(textOf('line', line, left, Math.min(y, ABOVE_ROW - heightOf(line)), 'start', colors.soft, lang));
      break;
    }
    case 'peek': {
      const title = fitCardText(input.title, input.titleFont, 700, lang, sq.w - 40, 1, [52, 46, 40, 34, 28], measure, input.titleCase);
      if (title) add(textOf('title', title, CARD_W / 2, 26, 'middle', ink, lang, outline));
      const peeks = (input.peeks ?? []).slice(0, 3);
      const top = 26 + (title ? heightOf(title) : 40) + 24;
      const h = Math.min(410, ABOVE_ROW - 40 - top);
      const w = Math.round(h * PEEK_ASPECT);
      const gap = 24;
      const start = (CARD_W - (w * 3 + gap * 2)) / 2;
      peeks.forEach((src, i) => images.push({ slot: 'peek', src, rect: { x: Math.round(start + i * (w + gap)), y: Math.round(top), w, h: Math.round(h) }, radius: 12 }));
      const line = input.line ? fitCardText(input.line, SANS, 600, lang, sq.w - 40, 1, [22, 20], measure) : null;
      if (line) add(textOf('line', line, CARD_W / 2, Math.min(ABOVE_ROW - heightOf(line), top + h + 12), 'middle', colors.soft, lang));
      break;
    }
    case 'cover':
    default: {
      // The preview of today's card: the cover on the left, the title and the comic's description beside it (ogImage.ts;
      // cardInputOf passes the description as the line for this design, never the person's card line).
      if (cover) images.push({ slot: 'hero', src: cover, rect: { x: 88, y: 44, w: 353, h: 530 }, radius: 18 });
      const left = cover ? 489 : 120;
      const width = 1130 - left;
      const title = fitCardText(input.title, SANS, 700, lang, width, 3, [64, 58, 52, 46, 40], measure);
      const line = input.line ? fitCardText(input.line, SANS, 600, lang, width, 3, [26], measure) : null;
      let y = 92;
      if (title) {
        add(textOf('title', title, left, y, 'start', '#ffffff', lang, { color: '#14110f', width: 3 }));
        y += heightOf(title) + 22;
      }
      if (line) add(textOf('line', line, left, y, 'start', '#dddddd', lang));
      break;
    }
  }

  const dark = onArt || template === 'poster' || template === 'cover' || contrastRatio(luminanceOfHex(colors.ground) ?? 0, 1) >= 4.5;
  const foot = footRow(input, measure, dark, template !== 'cover');
  shapes.push(...foot.shapes);
  texts.push(...foot.texts);
  return { template, w: CARD_W, h: CARD_H, ground: colors.ground, images, shapes, texts };
}

/** What the teaser card shows (PUB-5): the comic's own title and face, when it comes out, and the foot row. */
export interface TeaserInput {
  title: string;
  titleFont: AnyFontId;
  titleCase: TextCase;
  /** "Out Fri 5 Dec · 6:00 pm GMT" (release/schedule.ts teaserLine, in the owner's zone). English chrome. */
  when: string;
  /** "Comic · 8 pages", "Magazine · 4 stories". */
  meta: string;
  chip?: string;
  lang: string;
  hasCover: boolean;
  themeColor?: string;
}

/**
 * The teaser card (PUB-5): the cover blurred behind, the cover itself on the left (decoration, outside the square), and
 * inside the centre square "COMING SOON", the title in the cover's own face, the release time, then the rating and meta.
 */
export function teaserCardLayout(input: TeaserInput, measure: Measure): CardLayoutPlan {
  const colors = toneColors('art', undefined, input.themeColor);
  const images: CardImage[] = [];
  const shapes: CardShape[] = [];
  const texts: CardText[] = [];
  const cover: CardSource = { kind: 'cover' };
  if (input.hasCover) {
    images.push({ slot: 'backdrop', src: cover, rect: { x: 0, y: 0, w: CARD_W, h: CARD_H }, radius: 0, blur: true });
    images.push({ slot: 'thumb', src: cover, rect: { x: 48, y: 135, w: 200, h: 300 }, radius: 12 });
  }
  const outline = { color: '#14110f', width: 3 };
  const eyebrow = fitCardText('COMING SOON', SANS, 700, 'en', sq.w - 80, 1, [26, 22], measure);
  const title = fitCardText(input.title, input.titleFont, 700, input.lang, sq.w - 60, 2, [64, 56, 48, 42, 36, 30], measure, input.titleCase);
  // One line when it fits (a wrap would start the second line on the "·"), two only for a long one.
  const when = fitCardText(input.when, SANS, 700, 'en', sq.w - 60, 1, [40, 36, 32, 28], measure) ?? fitCardText(input.when, SANS, 700, 'en', sq.w - 60, 2, [28, 24], measure);
  const block = (eyebrow ? heightOf(eyebrow) + 18 : 0) + (title ? heightOf(title) + 22 : 0) + (when ? heightOf(when) : 0);
  let y = Math.max(40, (ABOVE_ROW - block) / 2);
  if (eyebrow) {
    texts.push(textOf('eyebrow', eyebrow, CARD_W / 2, y, 'middle', '#ffffffd9', 'en'));
    y += heightOf(eyebrow) + 18;
  }
  if (title) {
    texts.push(textOf('title', title, CARD_W / 2, y, 'middle', '#ffffff', input.lang, { color: '#14110f', width: 4 }));
    y += heightOf(title) + 22;
  }
  if (when) {
    // A soft band behind the time, so it reads on any art.
    const w = Math.min(sq.w - 20, Math.max(...when.lines.map((l) => measure(l, fontString(when.fontId, when.size, when.weight, false)))) + 48);
    shapes.push({ rect: { x: r1(CARD_W / 2 - w / 2), y: r1(y - 10), w: r1(w), h: r1(heightOf(when) + 20) }, fill: '#000000', opacity: 0.5, radius: 14 });
    texts.push(textOf('line', when, CARD_W / 2, y, 'middle', '#ffffff', 'en', outline));
  }
  const foot = footRow({ template: 'cover', tone: 'art', title: input.title, titleFont: input.titleFont, titleCase: input.titleCase, meta: input.meta, ...(input.chip ? { chip: input.chip } : {}), lang: input.lang, hasCover: input.hasCover }, measure, true, true);
  shapes.push(...foot.shapes);
  texts.push(...foot.texts);
  return { template: 'teaser', w: CARD_W, h: CARD_H, ground: colors.ground, images, shapes, texts };
}

/** Every text's box (px), for the square-safe and overflow checks. */
export const textBoxes = (plan: CardLayoutPlan, measure: Measure): Array<{ role: CardText['role']; rect: CardRect }> =>
  plan.texts.map((t) => {
    const font = fontString(t.fontId, t.size, t.weight, false);
    const w = Math.max(0, ...t.lines.map((l) => measure(l, font)));
    const x = t.anchor === 'middle' ? t.x - w / 2 : t.anchor === 'start' ? t.x : t.x - w;
    const top = t.y - t.size * 0.82;
    return { role: t.role, rect: { x: r1(x), y: r1(top), w: r1(w), h: r1(t.lineHeight * (t.lines.length - 1) + t.size) } };
  });
