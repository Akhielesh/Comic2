// The software cover title (contract §13.3; decisions-final #2; PUB-1 mastheads). ONE pure plan for the board, the
// readers, the exports and the Publish sheet's previews: the title and tagline of a textless cover (`cover.lettering ===
// 'overlay'`), set over the art in the masthead preset's look (lettering/masthead.ts; none = Classic, exactly the title
// every cover had before), plus the cover's kicker line, badge and byline, which a painted cover gets too (an overlay on
// its art).
//
// Units are plan units: the page is 1000 wide and 1000/aspect tall. Text is fitted with the injected Measure (the
// canvas on screen, the registry estimate in exports and on the server), so every surface draws the same blocks.
// Moved here from components/comicstudio/lettering/CoverTitleLayer.tsx, which re-exports it.

import { DEFAULT_COVER_TITLE_BOX, type Box, type ComicDoc } from '../doc.js';
import { scriptOf } from '../languages.js';
import { normalizeLetteringText, wrapBalancedLines } from '../textLayout.js';
import { fontString, resolveLetteringFont } from './fonts.js';
import { applyTextCase, type Measure } from './layout.js';
import { mastheadPreset, type CoverTextStyle } from './masthead.js';
import { mergeStylePatch, sanitizeLetterStylePatch, type LetterStylePatch } from './style.js';
import { ensureContrast, luminanceOfHex } from '../release/designChecks.js';

export interface CoverTextBlock {
  text: string;
  lines: string[];
  font: string;
  fontSize: number;
  lineHeight: number;
  /** Baselines (plan units, page width 1000). */
  x: number;
  ys: number[];
  anchor: 'start' | 'middle' | 'end';
  style: CoverTextStyle;
  lang: string;
  dir: 'ltr' | 'rtl';
}

/** A shape drawn under the words: the Minimal band, the kicker's ink strip, the badge's disc. Plan units. */
export interface CoverShape {
  kind: 'rect' | 'disc';
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  opacity: number;
}

export interface CoverTitlePlan {
  title: CoverTextBlock | null;
  tagline: CoverTextBlock | null;
  kicker: CoverTextBlock | null;
  badge: CoverTextBlock | null;
  /** Who made it and when ("Maya · March 2027"), along the bottom edge. */
  byline: CoverTextBlock | null;
  /** Drawn first, in order. */
  shapes: CoverShape[];
}

const resolveStyle = (base: CoverTextStyle, patch: LetterStylePatch | undefined): CoverTextStyle => {
  const clean = sanitizeLetterStylePatch(patch);
  const merged = mergeStylePatch(base as unknown as LetterStylePatch, clean) as Partial<CoverTextStyle> | undefined;
  return { ...base, ...(merged || {}) };
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The art's mean luminance when nothing has measured it: a cover is read as dark art (most comic covers are, and the
 * presets' white fills are drawn for it). Words that would not reach 4.5:1 on it get the automatic outline
 * (designChecks.ensureContrast): a dark title colour picked from the art gets a light outline, so it reads anyway.
 */
export const COVER_BACKDROP_LUMINANCE = 0.1;
/** The kicker's ink strip (Kicker + title, and a bare kicker over a painted cover). */
const STRIP_FILL = '#111111';
const legible = (style: CoverTextStyle, backdrop: number): CoverTextStyle => ensureContrast(style, backdrop).style;

/** Fit `text` into a box (plan units): the largest size (≤ maxSize) whose balanced wrap fits. */
const fitBlock = (text: string, style: CoverTextStyle, lang: string, box: { x: number; y: number; w: number; h: number }, maxSize: number, measure: Measure, minSize = 12): CoverTextBlock | null => {
  const spec = scriptOf(lang);
  const t = applyTextCase(normalizeLetteringText(text), style.textCase, lang);
  if (!t) return null;
  const rf = resolveLetteringFont(style.font, 'caption', lang, { weight: style.weight, italic: style.italic && spec.allowItalic });
  const lh = style.lineHeight * (spec.lineHeight / 1.3);
  let size = Math.max(minSize, maxSize * style.sizeScale);
  let lines: string[] = [t];
  for (let i = 0; i < 40; i += 1) {
    const font = fontString(rf.fontId, size, rf.weight, rf.italic);
    const m = (s: string) => measure(s, font);
    lines = wrapBalancedLines(t, lang, box.w, m);
    const widest = Math.max(0, ...lines.map(m));
    if (widest <= box.w && lines.length * size * lh <= box.h) break;
    if (size <= minSize) break;
    size = Math.max(minSize, size * 0.92);
  }
  size = Math.round(size * 100) / 100;
  const total = lines.length * size * lh;
  const top = box.y + Math.max(0, (box.h - total) / 2);
  const anchor = style.align === 'center' ? 'middle' : style.align === 'left' ? (spec.dir === 'rtl' ? 'end' : 'start') : spec.dir === 'rtl' ? 'start' : 'end';
  const x = style.align === 'center' ? box.x + box.w / 2 : style.align === 'left' ? box.x : box.x + box.w;
  return {
    text: t,
    lines,
    font: fontString(rf.fontId, size, rf.weight, rf.italic),
    fontSize: size,
    lineHeight: lh,
    x,
    ys: lines.map((_l, i) => Math.round((top + i * size * lh + size * lh / 2 + 0.35 * size) * 100) / 100),
    anchor,
    style: { ...style, font: rf.fontId },
    lang,
    dir: spec.dir
  };
};

/** The block's drawn extent (plan units): baselines ± the line box, across its widest line. */
export const blockRect = (blk: CoverTextBlock, measure: Measure): { x: number; y: number; w: number; h: number } => {
  const w = Math.max(0, ...blk.lines.map((l) => measure(l, blk.font)));
  const half = (blk.fontSize * blk.lineHeight) / 2;
  const top = blk.ys[0] - 0.35 * blk.fontSize - half;
  const bottom = blk.ys[blk.ys.length - 1] - 0.35 * blk.fontSize + half;
  const left = blk.anchor === 'middle' ? blk.x - w / 2 : blk.anchor === 'start' ? blk.x : blk.x - w;
  return { x: r2(left), y: r2(top), w: r2(w), h: r2(bottom - top) };
};

const overlapArea = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

/** Faces on the cover art (its last check's face boxes), page-normalized. */
export const coverFaces = (doc: Pick<ComicDoc, 'cover'>): Box[] =>
  (doc.cover?.render?.qc?.keepOut ?? []).filter((k) => k?.kind === 'face' && k.box).map((k) => k.box);

/** Whether software letters anything on this cover: a textless cover's title, or (any cover) a kicker, badge or byline. */
export const coverLettered = (cover: ComicDoc['cover'] | undefined): boolean =>
  cover?.lettering === 'overlay' || !!cover?.kicker || !!cover?.badge || !!cover?.byline;

/** Title, tagline, kicker, badge and byline for a cover (pure; plan units, page width 1000). */
export function planCoverTitle(doc: ComicDoc, aspect: number, measure: Measure): CoverTitlePlan {
  const cover = doc.cover;
  const empty: CoverTitlePlan = { title: null, tagline: null, kicker: null, badge: null, byline: null, shapes: [] };
  if (!cover) return empty;
  const overlay = cover.lettering === 'overlay';
  const kickerText = typeof cover.kicker === 'string' ? cover.kicker : '';
  const badgeText = cover.badge?.kind === 'text' ? cover.badge.text : '';
  const bylineText = typeof cover.byline === 'string' ? cover.byline : '';
  if (!overlay && !kickerText && !badgeText && !bylineText) return empty;
  const preset = mastheadPreset(cover.titleStyle?.preset);
  const H = 1000 / (aspect > 0 ? aspect : 2 / 3);
  const lang = doc.format?.language || 'en';
  const raw: Box = cover.titleStyle?.box ?? DEFAULT_COVER_TITLE_BOX;
  const block = { x: raw.x * 1000, y: raw.y * H, w: raw.w * 1000, h: raw.h * H };
  const shapes: CoverShape[] = [];

  // The kicker takes the top of the title block on an overlay cover (so it moves with the title); on a painted cover,
  // whose title is part of the art, it sits along the bottom edge, over the byline when there is one.
  const kickerBox = kickerText
    ? overlay
      ? { x: block.x, y: block.y, w: block.w, h: Math.max(0.035 * H, block.h * 0.24) }
      : { x: 60, y: H - (bylineText ? 0.145 : 0.085) * H, w: 880, h: 0.05 * H }
    : null;
  const titleBox = kickerBox && overlay ? { ...block, y: block.y + kickerBox.h, h: Math.max(0.05 * H, block.h - kickerBox.h) } : block;
  // Every word block reads on what is under it: the art (or Minimal's band over it), or the kicker's ink strip.
  const backdrop = COVER_BACKDROP_LUMINANCE;
  const kickerStrip = !!preset.kickerStrip || (!overlay && !preset.kicker.textStroke);

  let title: CoverTextBlock | null = null;
  let tagline: CoverTextBlock | null = null;
  if (overlay) {
    title = fitBlock(cover.title || doc.brief?.title || '', legible(resolveStyle(preset.title, cover.titleStyle?.title), backdrop), lang, titleBox, Math.min(titleBox.h * 0.8, 150), measure);
    const tagY = typeof cover.titleStyle?.taglineY === 'number' ? cover.titleStyle.taglineY * H : block.y + block.h + 0.01 * H;
    tagline = cover.tagline
      ? fitBlock(cover.tagline, legible(resolveStyle(preset.tagline, cover.titleStyle?.tagline), backdrop), lang, { x: block.x, y: tagY, w: block.w, h: 0.08 * H }, Math.min(46, (title?.fontSize ?? 60) * 0.42), measure)
      : null;
  }
  const kicker = kickerBox && kickerText ? fitBlock(kickerText, legible(preset.kicker, kickerStrip ? luminanceOfHex(STRIP_FILL) ?? 0 : backdrop), lang, kickerBox, Math.min(kickerBox.h * 0.78, 40), measure, 10) : null;

  // The byline: the last line on the cover, in the kicker's look, wherever the title is.
  const byline = bylineText
    ? fitBlock(bylineText, legible(preset.kicker, kickerStrip ? luminanceOfHex(STRIP_FILL) ?? 0 : backdrop), lang, { x: 60, y: H - 0.085 * H, w: 880, h: 0.05 * H }, Math.min(0.05 * H * 0.78, 34), measure, 10)
    : null;

  // Minimal: one soft band behind the words, edge to edge, so they read on any art.
  if (preset.band && overlay && (title || tagline)) {
    const parts = [title, tagline, kicker].filter((b): b is CoverTextBlock => !!b).map((b) => blockRect(b, measure));
    const top = Math.min(...parts.map((p) => p.y)) - 0.025 * H;
    const bottom = Math.max(...parts.map((p) => p.y + p.h)) + 0.025 * H;
    shapes.push({ kind: 'rect', x: 0, y: r2(Math.max(0, top)), w: 1000, h: r2(Math.min(H, bottom) - Math.max(0, top)), fill: '#000000', opacity: 0.48 });
  }
  // Kicker + title: the kicker on an ink strip, as wide as its words. The byline gets the same.
  for (const line of kickerStrip ? [kicker, byline] : []) {
    if (!line) continue;
    const r = blockRect(line, measure);
    const pad = line.fontSize * 0.45;
    shapes.push({ kind: 'rect', x: r2(r.x - pad), y: r2(r.y - pad * 0.25), w: r2(r.w + pad * 2), h: r2(r.h + pad * 0.5), fill: STRIP_FILL, opacity: 1 });
  }

  // The badge: a disc in the corner that covers the least of the words and the faces.
  let badge: CoverTextBlock | null = null;
  if (badgeText) {
    const d = 150;
    const m = 36;
    const corners = [
      { x: 1000 - m - d, y: m },
      { x: m, y: m },
      { x: 1000 - m - d, y: H - m - d },
      { x: m, y: H - m - d }
    ].map((c) => ({ ...c, w: d, h: d }));
    const taken = [title, tagline, kicker, byline].filter((b): b is CoverTextBlock => !!b).map((b) => blockRect(b, measure));
    const faces = coverFaces(doc).map((f) => ({ x: f.x * 1000, y: f.y * H, w: f.w * 1000, h: f.h * H }));
    const cost = (c: (typeof corners)[number]) => [...taken, ...faces].reduce((sum, b) => sum + overlapArea(c, b), 0);
    const spot = corners.reduce((best, c) => (cost(c) < cost(best) - 1e-6 ? c : best), corners[0]);
    shapes.push({ kind: 'disc', x: spot.x, y: spot.y, w: d, h: d, fill: preset.badge.fill, opacity: 1 });
    const inset = d * 0.18;
    const badgeStyle: CoverTextStyle = { ...preset.kicker, font: preset.badge.font, weight: 400, textCase: 'as_typed', textColor: preset.badge.ink, textStroke: null, shadow: null, align: 'center', lineHeight: 1, sizeScale: 1 };
    badge = fitBlock(badgeText, badgeStyle, lang, { x: spot.x + inset, y: spot.y + inset, w: d - inset * 2, h: d - inset * 2 }, 56, measure, 10);
  }
  return { title, tagline, kicker, badge, byline, shapes };
}

/** Every block a plan draws, in drawing order (title, tagline, kicker, badge, byline). */
export const coverBlocks = (plan: CoverTitlePlan): CoverTextBlock[] => [plan.title, plan.tagline, plan.kicker, plan.badge, plan.byline].filter((b): b is CoverTextBlock => !!b);
