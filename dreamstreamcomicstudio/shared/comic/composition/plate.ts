// The page plate (LAY-4, page-compositions.md § Page designs): what a page design draws around a page. Paper (a tone
// and a seeded grain), margins, a running head, a page number, and, for the word designs, a band under the art where
// the page's captions (and, name-tagged, its dialogue) are set as text instead of balloons.
//
// Pure and deterministic: the same nodes reach the SVG (reader, studio, public reader, print) and the canvas
// (downloads), so every surface draws the same plate. The page itself — its drawing or frames and its balloons — is
// drawn as today inside the live rect; the plate never moves a stored frame or balloon.
//
// Units: the plate is PLATE_W wide; its height follows the page's own aspect, the margins and the words band.

import type { Box, ComicDoc, Line, LineKind, Page } from '../doc.js';
import { pageSideOf } from '../book.js';
import { scriptOf } from '../languages.js';
import { estimateMeasure, planLettering, type Measure } from '../lettering/layout.js';
import { fontString, resolveLetteringFont } from '../lettering/fonts.js';
import type { AnyFontId } from '../lettering/proFonts.js';
import { speakerName, speakerTone } from '../lettering/speakers.js';
import { wrapLines } from '../textLayout.js';
import { designEntry, designOf, numberable, paperTone, routesToBand, PLATE_INK, PLATE_INK_SOFT, TYPE_FACES, wearsPlate, type ResolvedDesign } from './designs.js';

export { pageNumbersShown, wearsPlate } from './designs.js';

export const PLATE_W = 1000;
/** Type shrinks to this share of its size before the band is called crowded (and then grows to fit: no word is lost). */
export const PLATE_SHRINK_FLOOR = 0.85;
const SHRINK_STEPS: readonly number[] = [1, 0.95, 0.9, PLATE_SHRINK_FLOOR];
/** Story text size per design words (plate px at PLATE_W). */
const BODY_PX: Readonly<Record<'tagged_strips' | 'prose_under' | 'captions_under', number>> = { tagged_strips: 21, prose_under: 25, captions_under: 20 };
const HEAD_PX = 17;
const FOLIO_PX = 17;
/** A page number the person switched on (BookSettings.pageNumbers): about 11 px on a phone page, so it can be read there. */
const NUMBER_PX = 30;
/** How far a number drawn on the art keeps from the page's edges: outside what a print shop may cut off. */
const NUMBER_EDGE = 40;
const NUMBER_PATCH = { h: 42, pad: 13, min: 46, radius: 10 } as const;
/** At most this share of the band's width for a speaker's name column. */
const TAG_COL_MAX = 0.28;
const GRAIN_SPECKS = 260;

type Align = 'left' | 'center' | 'right';

/** One thing the plate draws, in plate px. `part` says whether it is furniture (hidden from readers' assistive tech
 *  and from Guided View) or the page's own words (read aloud). */
export type PlateNode =
  | { kind: 'rect'; part: 'paper'; x: number; y: number; w: number; h: number; fill: string }
  | { kind: 'path'; part: 'paper' | 'furniture'; d: string; fill?: string; stroke?: string; sw?: number; opacity?: number }
  | {
      kind: 'text';
      part: 'furniture' | 'words';
      x: number;
      /** Baseline. */
      y: number;
      text: string;
      /** CSS / canvas font shorthand (fontString). */
      font: string;
      fontId: AnyFontId;
      px: number;
      weight: number;
      italic: boolean;
      fill: string;
      align: Align;
      dir: 'ltr' | 'rtl';
      lang: string;
      /** Letter spacing in plate px (small caps heads). */
      spacing?: number;
      /** The line this text sets (words only). */
      lineId?: string;
    };

/** A line set in the band. */
export interface BandLine {
  lineId: string;
  kind: LineKind;
  text: string;
  speakerId?: string;
  /** The line's own language when it differs from the book's (a fallback or a deliberately foreign line). */
  lang?: string;
}

export interface Plate {
  design: ResolvedDesign;
  w: number;
  h: number;
  /** Outer width / height: the page's shape with its plate. */
  aspect: number;
  /** Where the page as drawn sits, as fractions of the plate's width and height. */
  live: Box;
  /** The lines the band sets (not drawn as balloons). */
  routed: string[];
  /** The band under the art in plate px, when the design sets words there. */
  band?: { x: number; y: number; w: number; h: number; scale: number; crowded: boolean };
  nodes: PlateNode[];
  /** Faces the plate letters with (for a download to load before drawing). */
  faces: { fontId: AnyFontId; weight: number; italic: boolean }[];
}

/** The page's lines a design sets in its band, in reading order (panel order, then line order). SFX never leave the art. */
export function bandLines(design: Pick<ResolvedDesign, 'words'>, page: Pick<Page, 'panels'>): BandLine[] {
  if (design.words === 'balloons') return [];
  const out: BandLine[] = [];
  for (const panel of page.panels ?? []) {
    for (const line of panel.lines ?? []) {
      const text = typeof line.text === 'string' ? line.text.trim() : '';
      if (!text) continue;
      if (routesToBand(design.words, line.kind))
        out.push({ lineId: line.id, kind: line.kind, text, ...(line.speakerId ? { speakerId: line.speakerId } : {}), ...(line.lang ? { lang: line.lang } : {}) });
    }
  }
  return out;
}

/** The page without the lines its band sets: what the balloon layer letters (same ids for everything else). */
export function withoutBandLines<P extends Pick<Page, 'panels' | 'balloons'>>(page: P, routed: readonly string[]): P {
  if (!routed.length) return page;
  const gone = new Set(routed);
  return {
    ...page,
    panels: page.panels.map((p) => (p.lines.some((l) => gone.has(l.id)) ? { ...p, lines: p.lines.filter((l: Line) => !gone.has(l.id)) } : p)),
    balloons: (page.balloons ?? []).filter((b) => !gone.has(b.lineId))
  };
}

// ── Grain: a seeded scatter of specks (deterministic: same page, same grain everywhere) ────────────────────────────

const mulberry32 = (seed: number) => {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const seedText = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
};
const r1 = (n: number): number => Math.round(n * 10) / 10;

/** The grain as one path of tiny squares over the whole plate (the art is drawn over it). */
export const grainPath = (w: number, h: number, seed: number): string => {
  const rnd = mulberry32(seed);
  const n = Math.round(GRAIN_SPECKS * (h / w));
  let d = '';
  for (let i = 0; i < n; i += 1) {
    const x = r1(rnd() * w);
    const y = r1(rnd() * h);
    const s = r1(0.8 + rnd() * 1.6);
    d += `M${x} ${y}h${s}v${s}h${-s}z`;
  }
  return d;
};

// ── Words band ─────────────────────────────────────────────────────────────────────────────────────────────────────

interface BandSetting {
  nodes: PlateNode[];
  height: number;
  faces: Plate['faces'];
}

const textCaseFor = (design: Pick<ResolvedDesign, 'type'>, s: string, lang: string): string =>
  design.type === 'editorial' && !scriptOf(lang).caseless ? s.toLocaleUpperCase(lang) : s;

/** The longest start of `s` (ellipsized) that measures at most `max`; the whole of it when it fits. */
const fitText = (s: string, max: number, width: (t: string) => number): string => {
  if (width(s) <= max) return s;
  const chars = Array.from(s);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (width(`${chars.slice(0, mid).join('').trimEnd()}…`) <= max) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${chars.slice(0, lo).join('').trimEnd()}…` : '…';
};

/** Sets the band's lines at `scale` inside a column `w` wide starting at (x, y). Returns nodes and the height used.
 *  The column, the name side and the alignment follow the book's direction; each line is wrapped, cased, lettered
 *  and marked in its own language (a fallback or a deliberately foreign line keeps its script and direction). */
function setBand(doc: ComicDoc, design: ResolvedDesign, lines: readonly BandLine[], x: number, y: number, w: number, scale: number, measure: Measure): BandSetting {
  const lang = doc.format?.language || 'en';
  const spec = scriptOf(lang);
  const rtl = spec.dir === 'rtl';
  const faces = TYPE_FACES[design.type];
  const words = design.words === 'balloons' ? 'prose_under' : design.words;
  const px = Math.round(BODY_PX[words] * scale * 10) / 10;
  const lh = px * Math.max(1.3, spec.lineHeight) * 1.04;
  const gap = px * 0.55;
  const nodes: PlateNode[] = [];
  const used: Plate['faces'] = [];
  const face = (kind: LineKind, weight: number, italic: boolean, inLang: string = lang) => {
    const f = resolveLetteringFont(faces.body as AnyFontId, kind, inLang, { weight, italic });
    if (!used.some((u) => u.fontId === f.fontId && u.weight === f.weight && u.italic === f.italic)) used.push({ fontId: f.fontId, weight: f.weight, italic: f.italic });
    return f;
  };
  // A name column for name-tagged lines: as wide as the longest name, at most TAG_COL_MAX of the band (a longer
  // name is shortened with an ellipsis, so it never runs into the line it tags).
  const tagged = words === 'tagged_strips';
  const tagFace = face('speech', 700, false);
  const tagPx = px * 0.82;
  const tagFont = fontString(tagFace.fontId, tagPx, tagFace.weight, false);
  let tagW = 0;
  if (tagged) {
    for (const l of lines) {
      const name = l.speakerId ? textCaseFor({ type: 'editorial' }, speakerName(doc, l.speakerId), lang) : '';
      if (name) tagW = Math.max(tagW, measure(name, tagFont) + tagPx * 0.9);
    }
    tagW = Math.min(tagW, w * TAG_COL_MAX);
  }
  let cy = y;
  const nameRoom = Math.max(0, tagW - tagPx * 0.9);
  lines.forEach((l, i) => {
    const caption = l.kind === 'caption';
    const italic = caption && words === 'captions_under' && faces.captionItalic;
    const lineLang = l.lang || lang;
    const lineSpec = scriptOf(lineLang);
    const lineDir = lineSpec.dir;
    const lineLh = lineSpec === spec ? lh : px * Math.max(1.3, spec.lineHeight, lineSpec.lineHeight) * 1.04;
    const f = face(caption ? 'caption' : 'speech', faces.bodyWeight, italic, lineLang);
    const font = fontString(f.fontId, px, f.weight, f.italic);
    const textX = tagged && tagW > 0 ? (rtl ? x : x + tagW) : x;
    const colW = tagged && tagW > 0 ? w - tagW : w;
    const align: Align = words === 'captions_under' ? 'center' : rtl ? 'right' : 'left';
    const wrapped = wrapLines(l.text, lineLang, colW, (s) => measure(s, font));
    if (i > 0) cy += gap;
    const first = cy + px;
    if (tagged && l.speakerId) {
      const name = fitText(textCaseFor({ type: 'editorial' }, speakerName(doc, l.speakerId), lang), nameRoom, (t) => measure(t, tagFont));
      if (name) {
        nodes.push({
          kind: 'text',
          part: 'words',
          x: rtl ? x + w : x,
          y: first,
          text: name,
          font: tagFont,
          fontId: tagFace.fontId,
          px: tagPx,
          weight: tagFace.weight,
          italic: false,
          fill: speakerTone(doc, l.speakerId),
          align: rtl ? 'right' : 'left',
          dir: spec.dir,
          lang,
          lineId: l.lineId
        });
      }
    }
    wrapped.forEach((row, k) => {
      const ax = align === 'center' ? textX + colW / 2 : align === 'right' ? textX + colW : textX;
      nodes.push({
        kind: 'text',
        part: 'words',
        x: r1(ax),
        y: r1(first + k * lineLh),
        text: row,
        font,
        fontId: f.fontId,
        px,
        weight: f.weight,
        italic: f.italic,
        fill: PLATE_INK,
        align,
        dir: lineDir,
        lang: lineLang,
        lineId: l.lineId
      });
    });
    cy = first + (wrapped.length - 1) * lineLh + px * 0.32;
  });
  return { nodes, height: cy - y, faces: used };
}

// ── The plate ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** The chapter a page sits in: its own chapter title, else the last one before it. */
const chapterOf = (doc: Pick<ComicDoc, 'pages'>, page: Pick<Page, 'id'>): string => {
  let title = '';
  for (const p of doc.pages ?? []) {
    if (p.chapterTitle && p.chapterTitle.trim()) title = p.chapterTitle.trim();
    if (p.id === page.id) break;
  }
  return title;
};

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export interface PlateOptions {
  measure?: Measure;
}

/** A rounded rectangle in the plate's path grammar: every number in it is a length, so scaledPath can scale it. */
const roundRect = (x: number, y: number, w: number, h: number, r: number): string =>
  `M${r1(x + r)} ${r1(y)}h${r1(w - 2 * r)}q${r} 0 ${r} ${r}v${r1(h - 2 * r)}q0 ${r} ${-r} ${r}h${r1(2 * r - w)}q${-r} 0 ${-r} ${-r}v${r1(2 * r - h)}q0 ${-r} ${r} ${-r}z`;

/** The page's balloons as boxes in fractions of the page as drawn, for as long as the page and its lettering last. */
const letteredBoxes = new WeakMap<Page, { key: readonly unknown[]; boxes: Box[] }>();
const balloonBoxes = (doc: ComicDoc, page: Page, aspect: number): Box[] => {
  if (doc.format?.lettering !== 'overlay' || !page.panels?.some((p) => p.lines?.length)) return [];
  const key = [doc.format, doc.letterStyle, doc.cast, doc.brief, aspect];
  const hit = letteredBoxes.get(page);
  if (hit && hit.key.every((k, i) => k === key[i])) return hit.boxes;
  const H = PLATE_W / aspect;
  // Always the estimate, never the screen's own metrics: the number stands in the same corner on every surface.
  const boxes = planLettering(doc, page, aspect, estimateMeasure).map((p) => ({
    x: (p.x - p.pad.x) / PLATE_W,
    y: (p.y - p.pad.y) / H,
    w: (p.w + 2 * p.pad.x) / PLATE_W,
    h: (p.h + 2 * p.pad.y) / H
  }));
  letteredBoxes.set(page, { key, boxes });
  return boxes;
};
const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * The page's number on the art itself: dark ink on a small patch of the paper's colour, so it reads on any picture. It
 * stands in the page's outer bottom corner, or the inner one when a balloon covers the outer.
 */
function numberOnArt(doc: ComicDoc, page: Page, live: Box, textW: number): Box & { cx: number } {
  const w = Math.max(NUMBER_PATCH.min, Math.ceil(textW) + 2 * NUMBER_PATCH.pad);
  const y = live.y + live.h - NUMBER_EDGE - NUMBER_PATCH.h;
  const at = (right: boolean): Box => ({ x: right ? live.x + live.w - NUMBER_EDGE - w : live.x + NUMBER_EDGE, y, w, h: NUMBER_PATCH.h });
  const outer = at(pageSideOf(doc, page) === 'right');
  const inner = at(pageSideOf(doc, page) !== 'right');
  const balloons = balloonBoxes(doc, page, live.w / live.h).map((b) => ({ x: live.x + b.x * live.w, y: live.y + b.y * live.h, w: b.w * live.w, h: b.h * live.h }));
  const covered = (spot: Box) => balloons.reduce((sum, b) => sum + overlap(spot, b), 0);
  const spot = covered(inner) < covered(outer) ? inner : outer;
  return { ...spot, cx: spot.x + spot.w / 2 };
}

/**
 * The plate a page is drawn on, or null when the comic has no design (Classic, a handmade book, a webtoon) and no page
 * numbers switched on: then the page is drawn exactly as today. `innerAspect` is the page as drawn (its picture's or
 * its frames' width / height).
 *
 * Page numbers (BookSettings.pageNumbers) without a design: the art fills the whole plate, which keeps the page's own
 * shape, and only the number is drawn over it. With a design that prints no number, the same number stands on its art.
 */
export function platePage(doc: ComicDoc, page: Page, innerAspect: number, opts: PlateOptions = {}): Plate | null {
  if (!wearsPlate(doc) || !(innerAspect > 0) || !Number.isFinite(innerAspect)) return null;
  const own = designOf(doc);
  const design: ResolvedDesign = own ?? { ...designEntry('classic'), stored: { id: 'classic' } };
  const measure = opts.measure ?? estimateMeasure;
  const W = PLATE_W;
  const lang = doc.format?.language || 'en';
  const spec = scriptOf(lang);
  const side = design.margin.side * W;
  const top = design.margin.top * W;
  const bottom = design.margin.bottom * W;
  const liveW = W - 2 * side;
  const liveH = liveW / innerAspect;
  const faces: Plate['faces'] = [];

  // The band: the design's minimum on every page (pages stay one size); grown to fit; type shrinks to the floor; then
  // the band grows past its maximum rather than lose a word (and says crowded).
  const lines = bandLines(design, page);
  const routed = lines.map((l) => l.lineId);
  const usesBand = design.words !== 'balloons' && design.band.max > 0;
  let band: Plate['band'];
  let bandNodes: PlateNode[] = [];
  if (usesBand) {
    const pad = 0.022 * W;
    const by = top + liveH + pad;
    const minH = design.band.min * W;
    const maxH = design.band.max * W;
    let chosen: BandSetting | undefined;
    let scale = 1;
    for (const s of SHRINK_STEPS) {
      const set = setBand(doc, design, lines, side, by, liveW, s, measure);
      chosen = set;
      scale = s;
      if (set.height <= maxH) break;
    }
    const crowded = !!chosen && chosen.height > maxH;
    const h = Math.max(minH, chosen?.height ?? 0);
    band = { x: side, y: by, w: liveW, h, scale, crowded };
    bandNodes = chosen?.nodes ?? [];
    for (const f of chosen?.faces ?? []) faces.push(f);
  }
  // Without a design the plate is the page itself, to the unit: nothing around it, no paper.
  const H = own ? Math.round((band ? band.y + band.h : top + liveH) + bottom) : liveH;

  const nodes: PlateNode[] = [];
  const paper = paperTone(design);
  if (own) nodes.push({ kind: 'rect', part: 'paper', x: 0, y: 0, w: W, h: H, fill: paper });
  if (design.grain) nodes.push({ kind: 'path', part: 'paper', d: grainPath(W, H, seedText(`${doc.id}:${page.id}`)), fill: PLATE_INK, opacity: 0.07 });

  // Furniture: running head (top, centred), page number (outer corner or centred; top or bottom). Hidden from
  // assistive tech and from Guided View; the reader's own page count is what is announced.
  const tf = TYPE_FACES[design.type];
  const furnitureFace = (fontId: string, weight: number) => {
    const f = resolveLetteringFont(fontId as AnyFontId, 'caption', lang, { weight, italic: false });
    if (!faces.some((u) => u.fontId === f.fontId && u.weight === f.weight && !u.italic)) faces.push({ fontId: f.fontId, weight: f.weight, italic: false });
    return f;
  };
  const headY = top * 0.56;
  if (design.head !== 'none') {
    const title = (doc.cover?.title || doc.brief?.title || '').trim();
    const chapter = design.head === 'title_chapter' ? chapterOf(doc, page) : '';
    const text = clip([title, chapter].filter(Boolean).join('  ·  '), 80);
    if (text) {
      const f = furnitureFace(tf.head, tf.headWeight);
      const upper = !spec.caseless ? text.toLocaleUpperCase(lang) : text;
      nodes.push({
        kind: 'text',
        part: 'furniture',
        x: W / 2,
        y: r1(headY),
        text: upper,
        font: fontString(f.fontId, HEAD_PX, f.weight, false),
        fontId: f.fontId,
        px: HEAD_PX,
        weight: f.weight,
        italic: false,
        fill: PLATE_INK_SOFT,
        align: 'center',
        dir: spec.dir,
        lang,
        spacing: spec.allowLetterSpacing ? 2 : 0
      });
    }
    if (design.rule) {
      const y = r1(top * 0.78);
      nodes.push({ kind: 'path', part: 'furniture', d: `M${r1(side)} ${y}H${r1(W - side)}`, stroke: PLATE_INK_SOFT, sw: 1, opacity: 0.55 });
    }
  }
  const switched = numberable(doc) ? doc.book?.pageNumbers : doc.book?.pageNumbers === false ? false : undefined;
  if (design.folio !== 'none' && switched !== false && Number.isFinite(page.n)) {
    const f = furnitureFace(tf.body, 400);
    // The outer corner of the side the page falls on in the readers' spreads (cover, Meet the cast and "Page 1 on the
    // right" all count: book.ts pageSideOf; a right-to-left book mirrors it).
    const outerRight = pageSideOf(doc, page) === 'right';
    const x = design.folio === 'center' ? W / 2 : outerRight ? W - side : side;
    const align: Align = design.folio === 'center' ? 'center' : outerRight ? 'right' : 'left';
    const y = design.folioAt === 'top' ? headY : H - bottom * 0.42;
    // Switched on by the person: large enough for a phone, never larger than its margin holds.
    const px = switched ? Math.max(FOLIO_PX, Math.min(NUMBER_PX, Math.floor(design.folioAt === 'top' ? top * 0.72 : bottom * 0.75))) : FOLIO_PX;
    nodes.push({
      kind: 'text',
      part: 'furniture',
      x: r1(x),
      y: r1(y),
      text: String(page.n),
      font: fontString(f.fontId, px, f.weight, false),
      fontId: f.fontId,
      px,
      weight: f.weight,
      italic: false,
      fill: PLATE_INK_SOFT,
      align,
      dir: 'ltr',
      lang
    });
  } else if (design.folio === 'none' && switched === true && Number.isFinite(page.n)) {
    const f = furnitureFace(tf.body, 700);
    const text = String(page.n);
    const font = fontString(f.fontId, NUMBER_PX, f.weight, false);
    const spot = numberOnArt(doc, routed.length ? withoutBandLines(page, routed) : page, { x: side, y: top, w: liveW, h: liveH }, estimateMeasure(text, font));
    nodes.push({ kind: 'path', part: 'furniture', d: roundRect(spot.x, spot.y, spot.w, spot.h, NUMBER_PATCH.radius), fill: paper });
    nodes.push({
      kind: 'text',
      part: 'furniture',
      x: r1(spot.cx),
      y: r1(spot.y + spot.h / 2 + NUMBER_PX * 0.36),
      text,
      font,
      fontId: f.fontId,
      px: NUMBER_PX,
      weight: f.weight,
      italic: false,
      fill: PLATE_INK,
      align: 'center',
      dir: 'ltr',
      lang
    });
  }
  nodes.push(...bandNodes);

  return {
    design,
    w: W,
    h: H,
    aspect: own ? W / H : innerAspect,
    live: { x: side / W, y: top / H, w: liveW / W, h: liveH / H },
    routed,
    ...(band ? { band } : {}),
    nodes,
    faces
  };
}

/**
 * What a reader frames for one panel of a page on its plate (Read to me's camera and spotlight), as fractions of the
 * whole plate: the panel's box (given in fractions of the page as drawn) and, when some of `lineIds` are set in the
 * band, the band rows that set them, so the words being read are on screen and out of the spotlight's shade. A panel
 * with no band lines is framed on its own box, placed in the live rect.
 */
export function plateFocusBox(plate: Pick<Plate, 'w' | 'h' | 'live' | 'nodes' | 'band'>, box: Box, lineIds: readonly string[]): Box {
  const x = plate.live.x + box.x * plate.live.w;
  const y = plate.live.y + box.y * plate.live.h;
  const w = box.w * plate.live.w;
  const h = box.h * plate.live.h;
  if (!plate.band || !lineIds.length) return { x, y, w, h };
  const ids = new Set(lineIds);
  let top = Infinity;
  let bottom = -Infinity;
  for (const n of plate.nodes) {
    if (n.kind !== 'text' || n.part !== 'words' || !n.lineId || !ids.has(n.lineId)) continue;
    top = Math.min(top, n.y - n.px);
    bottom = Math.max(bottom, n.y + n.px * 0.32);
  }
  if (!(bottom > top)) return { x, y, w, h };
  const x0 = Math.min(x, plate.band.x / plate.w);
  const x1 = Math.max(x + w, (plate.band.x + plate.band.w) / plate.w);
  const y0 = Math.min(y, top / plate.h);
  const y1 = Math.min(1, Math.max(y + h, bottom / plate.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ── SVG ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** SVG text-anchor for a visual alignment (an RTL run starts at its right end). */
export const svgAnchor = (align: Align, dir: 'ltr' | 'rtl'): 'start' | 'middle' | 'end' =>
  align === 'center' ? 'middle' : (align === 'left') === (dir === 'ltr') ? 'start' : 'end';

/** The family stack of a CSS font shorthand (what an SVG font-family takes). */
export const fontFamilyOf = (font: string): string => font.replace(/^.*?\d+(?:\.\d+)?px\s+/, '');

/** One node as SVG markup (print and the studio draw the same). */
export const plateNodeMarkup = (n: PlateNode): string => {
  if (n.kind === 'rect') return `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="${n.fill}"/>`;
  if (n.kind === 'path') {
    const attrs = [`d="${n.d}"`, `fill="${n.fill ?? 'none'}"`];
    if (n.stroke) attrs.push(`stroke="${n.stroke}"`, `stroke-width="${n.sw ?? 1}"`);
    if (n.opacity !== undefined) attrs.push(`opacity="${n.opacity}"`);
    return `<path ${attrs.join(' ')}/>`;
  }
  const attrs = [
    `x="${n.x}"`,
    `y="${n.y}"`,
    `font-family="${esc(fontFamilyOf(n.font))}"`,
    `font-size="${n.px}"`,
    `font-weight="${n.weight}"`,
    ...(n.italic ? ['font-style="italic"'] : []),
    `fill="${n.fill}"`,
    `text-anchor="${svgAnchor(n.align, n.dir)}"`,
    ...(n.dir === 'rtl' ? ['direction="rtl"'] : []),
    ...(n.spacing ? [`letter-spacing="${n.spacing}"`] : []),
    `xml:lang="${esc(n.lang)}"`
  ];
  return `<text ${attrs.join(' ')}>${esc(n.text)}</text>`;
};

/**
 * The plate as one SVG group of markup in plate px: paper and furniture hidden from assistive tech, the band's words
 * kept readable. `inner` (the page as drawn, already in plate px at the live rect) goes between paper and furniture.
 */
export const plateSvgMarkup = (plate: Plate, inner = ''): string => `${plateLayerMarkup(plate, 'under')}${inner}${plateLayerMarkup(plate, 'over')}`;

/** What the plate draws under the page (its paper) or over it (furniture, hidden from assistive tech, then the words). */
export const plateLayerMarkup = (plate: Plate, layer: 'under' | 'over'): string => {
  const of = (part: PlateNode['part']) => plate.nodes.filter((n) => n.part === part).map(plateNodeMarkup).join('');
  if (layer === 'under') return `<g aria-hidden="true">${of('paper')}</g>`;
  const words = of('words');
  return `<g aria-hidden="true">${of('furniture')}</g>${words ? `<g>${words}</g>` : ''}`;
};

// ── Canvas ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The canvas calls the plate needs (a structural subset of CanvasRenderingContext2D, so tests can record them). */
export interface PlateCanvas {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  globalAlpha: number;
  font: string;
  textAlign: string;
  direction?: string;
  letterSpacing?: string;
  save(): void;
  restore(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  fill(path: unknown): void;
  stroke(path: unknown): void;
}

/** Draws plate nodes of the given parts at `scale` (canvas px per plate px). `makePath` builds a Path2D from `d`. */
export function drawPlateNodes(ctx: PlateCanvas, plate: Plate, parts: readonly PlateNode['part'][], scale: number, makePath: (d: string) => unknown): void {
  for (const n of plate.nodes) {
    if (!parts.includes(n.part)) continue;
    ctx.save();
    if (n.kind === 'rect') {
      ctx.fillStyle = n.fill;
      ctx.fillRect(n.x * scale, n.y * scale, n.w * scale, n.h * scale);
    } else if (n.kind === 'path') {
      ctx.globalAlpha = n.opacity ?? 1;
      const p = makePath(scaledPath(n.d, scale));
      if (n.fill) {
        ctx.fillStyle = n.fill;
        ctx.fill(p);
      }
      if (n.stroke) {
        ctx.strokeStyle = n.stroke;
        ctx.lineWidth = (n.sw ?? 1) * scale;
        ctx.stroke(p);
      }
    } else {
      ctx.fillStyle = n.fill;
      ctx.font = n.font.replace(/(\d+(?:\.\d+)?)px/, (_, v) => `${Math.round(Number(v) * scale * 100) / 100}px`);
      ctx.textAlign = n.align;
      ctx.direction = n.dir;
      if (n.spacing) ctx.letterSpacing = `${n.spacing * scale}px`;
      ctx.fillText(n.text, n.x * scale, n.y * scale);
    }
    ctx.restore();
  }
}

/** A path's numbers scaled (the plate's paths are M/H/V/h/v/q/z commands: every number in them is a length). */
export const scaledPath = (d: string, scale: number): string =>
  scale === 1 ? d : d.replace(/-?\d+(?:\.\d+)?/g, (v) => String(Math.round(Number(v) * scale * 100) / 100));
