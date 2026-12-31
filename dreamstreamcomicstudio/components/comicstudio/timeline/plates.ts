// Deterministic book furniture (timeline.md §4.1 "PlateView, plates.ts"): the title page, Previously… (PUB-2: an
// issue's recap), Meet the cast (fn-premiere), "The End" with credits, and the auto back cover. Laid out by software,
// never billed.
//
// Pure layout in PLATE UNITS — the plate is 1000 wide × 1000/aspect tall — so the same numbers drive
// the React SVG (PlateView), the print view and canvas exports (scale by targetWidth / 1000). Text is
// pre-wrapped with the shared script-aware wrapper (shared/comic/textLayout.ts) and shrunk until it
// fits its box; when even the minimum size can't hold it, the last line ends in "…" — a plate never
// overflows. Colours are CONTENT colours (a printed page), not studio chrome: the comic's page design's paper and ink
// (shared/comic/release/plateTheme.ts), else the plates' own, identical in light/dark themes, on screen and in exports.

import { bookName, bookOf, type Box, type ComicDoc } from '../../../shared/comic/doc';
import { scriptOf, dirOf } from '../../../shared/comic/languages';
import { graphemes, wrapLines } from '../../../shared/comic/textLayout';
import { canServeToOwner } from '../../../shared/comic/safety';
import { aspectRatioOf } from '../../../shared/comic/models';
import { CAST_FIGURE_ASPECT, castPlateMembers } from '../../../shared/comic/finish';
import { plateThemeOf, type PlateColors } from '../../../shared/comic/release/plateTheme';
import { previouslyText, readPublicSeries, titlePlateSeriesLine } from '../../../shared/comic/release/set';
import { bookHasCover, closingWords, creditLinesOf, setFrontOf, type SetSlot } from '../../../shared/comic/book';
import { storiesWord, WRAPPERS } from '../../../shared/comic/release/collection';
import { EXTRAS_LIMITS, extrasOf } from '../../../shared/comic/release/extras';
import type { AssetRef } from '../../../shared/comic/doc';

/** The book's plates; PUB-4 adds the Extras section after The End (alternate covers, sketches, Behind the pages). */
export type PlateKind = 'title' | 'previously' | 'cast' | 'end' | 'extras_covers' | 'extras_sketches' | 'extras_note' | 'back_cover';
/**
 * A collection's own plates (PUB-3; shared/comic/book.ts setSequence): a treasury's "This book belongs to" page, the
 * contents with true page numbers, the editor's note, each story's opener, a magazine's "Next issue" and the colophon.
 */
export type SetPlateKind = 'masthead' | 'contents' | 'note' | 'opener' | 'next_issue' | 'colophon';

export const PLATE_WIDTH = 1000;
/**
 * Content colours of the printed plates (paper, ink, accent) for a comic without a page design; a designed comic prints
 * on its design's paper and ink with this rule colour (shared/comic/release/plateTheme.ts).
 */
export const PLATE_COLORS: Readonly<PlateColors> = Object.freeze({ paper: '#f6f1e7', ink: '#221e19', muted: '#6a6157', faint: '#9a9084', accent: '#D97757' });
export const PLATE_FONTS = {
  display: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
  body: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif'
} as const;
export const MADE_WITH = 'Made with DreamStream Comic Studio';

export interface PlateText {
  id: string;
  lines: string[];
  /** Anchor x (middle) and the FIRST baseline, plate units. */
  x: number;
  y: number;
  fontSize: number;
  /** Baseline-to-baseline distance. */
  lineGap: number;
  /** The box the text was fitted into (tests, debug overlays). */
  box: Box;
  font: keyof typeof PLATE_FONTS;
  weight: 400 | 600 | 700;
  italic?: boolean;
  tone: 'ink' | 'muted' | 'faint' | 'accent';
  /** Shrunk to the minimum and still cut ("…"). */
  truncated: boolean;
  /**
   * The language the words are in, which every renderer declares (lang / xml:lang): the comic's own words say the comic's
   * language, the plate's fixed words ("Meet the cast", "The End", "Made with…") the app's. A plate sits in English
   * chrome (owner decision 24), so a Japanese title would otherwise take another script's glyph forms.
   */
  lang: string;
  dir: 'ltr' | 'rtl';
}

export interface PlateArt {
  path: string;
  /** Where the art sits on the plate (plate units). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlateRule { x1: number; y1: number; x2: number; y2: number }

/**
 * One Meet the cast figure: a crop of a ready sheet in a rounded portrait frame. `image` is where the WHOLE sheet sits
 * (plate units) so that its crop covers the frame (centred across, top-aligned so heads stay in); every renderer
 * clips the image to `frame`. Precomputed here so the SVG, the print view and the canvas exports agree to the unit.
 */
export interface PlateFigure {
  id: string;
  path: string;
  frame: Box;
  image: Box;
}

export interface PlateLayout {
  kind: PlateKind | SetPlateKind;
  width: number;
  height: number;
  aspect: number;
  texts: PlateText[];
  rules: PlateRule[];
  art?: PlateArt;
  /** Meet the cast: the figures (empty or absent on every other plate). */
  figures?: PlateFigure[];
  /** The colours this plate prints in (plateThemeOf: the page design's paper and ink, else PLATE_COLORS). */
  colors: Readonly<PlateColors>;
  /** Short description for screen readers and alt text. */
  alt: string;
}

const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

/** Width estimate in em: script-aware grapheme advance (no DOM, same on server/print/canvas). */
const emWidth = (text: string, lang: string, weight: number): number => {
  const spec = scriptOf(lang);
  const per = (weight >= 600 ? 0.56 : 0.5) * spec.widthFactor;
  return graphemes(text, lang).reduce((n, g) => n + (g === ' ' ? 0.28 : /[　-鿿가-힯＀-￯]/.test(g) ? 1 : per), 0);
};

interface FitSpec {
  id: string;
  text: string;
  box: Box; // plate units
  maxSize: number;
  minSize: number;
  lineHeight: number;
  font: PlateText['font'];
  weight: PlateText['weight'];
  italic?: boolean;
  tone: PlateText['tone'];
  lang: string;
  /** Vertical placement inside the box. */
  valign?: 'top' | 'middle';
}

/** Wrap + shrink-to-fit; ellipsize at the minimum size. Never exceeds the box. */
export function fitPlateText(spec: FitSpec): PlateText | null {
  const text = clean(spec.text);
  if (!text) return null;
  const { box, lang } = spec;
  const lh = Math.max(spec.lineHeight, scriptOf(lang).lineHeight * 0.92);
  let size = spec.maxSize;
  let lines: string[] = [];
  let truncated = false;
  for (;;) {
    const s = size;
    lines = wrapLines(text, lang, box.w, (str) => emWidth(str, lang, spec.weight) * s);
    const height = lines.length * s * lh;
    if (height <= box.h + 0.001) break;
    if (size <= spec.minSize) {
      const fit = Math.max(1, Math.floor(box.h / (s * lh)));
      if (lines.length > fit) {
        lines = lines.slice(0, fit);
        let last = lines[fit - 1];
        const g = graphemes(last, lang);
        while (g.length && emWidth(`${g.join('')}…`, lang, spec.weight) * s > box.w) g.pop();
        last = g.join('').trimEnd();
        lines[fit - 1] = `${last}…`;
        truncated = true;
      }
      break;
    }
    size = Math.max(spec.minSize, size * 0.92);
  }
  const blockH = lines.length * size * lh;
  const top = spec.valign === 'top' ? box.y : box.y + Math.max(0, (box.h - blockH) / 2);
  return {
    id: spec.id,
    lines,
    x: box.x + box.w / 2,
    // First baseline: half the leading above the cap height (≈ 0.8 em below the line top).
    y: top + size * ((lh - 1) / 2 + 0.8),
    fontSize: Math.round(size * 10) / 10,
    lineGap: Math.round(size * lh * 10) / 10,
    box,
    font: spec.font,
    weight: spec.weight,
    ...(spec.italic ? { italic: true } : {}),
    tone: spec.tone,
    truncated,
    lang,
    dir: dirOf(lang)
  };
}

const titleOf = (doc: ComicDoc): string => clean(doc.cover.title) || clean(doc.brief.title) || 'Untitled comic';

/**
 * The plate for a book slot. Pure: same doc ⇒ same layout. `part` picks one plate of a section that spans several
 * ("Behind the pages" holds EXTRAS_LIMITS.notesPerPlate notes a plate).
 */
export function plateLayout(doc: ComicDoc, kind: PlateKind, part = 0): PlateLayout {
  const aspect = aspectRatioOf(doc.format.pageAspect) || 2 / 3;
  const W = PLATE_WIDTH;
  const H = Math.round(W / aspect);
  const lang = doc.format.language || 'en';
  const book = bookOf(doc);
  const box = (x: number, y: number, w: number, h: number): Box => ({ x: x * W, y: y * H, w: w * W, h: h * H });
  const texts: (PlateText | null)[] = [];
  const rules: PlateRule[] = [];
  let art: PlateArt | undefined;
  const title = titleOf(doc);
  const colors = plateThemeOf(doc, PLATE_COLORS);

  if (kind === 'title') {
    // PUB-2: an issue prints its series line over the title ("Issue 2 of Moon Pirates", English like "The End").
    const series = titlePlateSeriesLine(doc);
    if (series) texts.push(fitPlateText({ id: 'series', text: series, box: box(0.12, 0.2, 0.76, 0.07), maxSize: 30, minSize: 18, lineHeight: 1.2, font: 'body', weight: 600, tone: 'muted', lang: 'en' }));
    texts.push(fitPlateText({ id: 'title', text: title, box: box(0.1, 0.3, 0.8, 0.24), maxSize: 92, minSize: 40, lineHeight: 1.12, font: 'display', weight: 700, tone: 'ink', lang }));
    rules.push({ x1: W * 0.44, y1: H * 0.57, x2: W * 0.56, y2: H * 0.57 });
    const sub = clean(doc.cover.tagline) || clean(doc.brief.logline);
    texts.push(fitPlateText({ id: 'subtitle', text: sub, box: box(0.14, 0.6, 0.72, 0.18), maxSize: 34, minSize: 22, lineHeight: 1.35, font: 'display', weight: 400, italic: true, tone: 'muted', lang, valign: 'top' }));
    // Who made it, once they give a name.
    const maker = bookName(book.author);
    if (maker) texts.push(fitPlateText({ id: 'maker', text: maker, box: box(0.12, 0.84, 0.76, 0.06), maxSize: 32, minSize: 20, lineHeight: 1.2, font: 'body', weight: 600, tone: 'ink', lang }));
    return { kind, width: W, height: H, aspect, texts: texts.filter((t): t is PlateText => !!t), rules, colors, alt: `Title page: ${series ? `${series}. ` : ''}${title}${maker ? `, by ${maker}` : ''}` };
  }

  if (kind === 'previously') {
    // PUB-2: an issue's recap of the story so far (issue 1's blurb at first; the person's own words once edited).
    const recap = clean(previouslyText(doc));
    texts.push(fitPlateText({ id: 'heading', text: 'Previously…', box: box(0.1, 0.18, 0.8, 0.12), maxSize: 72, minSize: 36, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang: 'en' }));
    rules.push({ x1: W * 0.44, y1: H * 0.33, x2: W * 0.56, y2: H * 0.33 });
    texts.push(fitPlateText({ id: 'recap', text: recap, box: box(0.14, 0.38, 0.72, 0.46), maxSize: 38, minSize: 20, lineHeight: 1.45, font: 'display', weight: 400, italic: true, tone: 'muted', lang, valign: 'top' }));
    return { kind, width: W, height: H, aspect, texts: texts.filter((t): t is PlateText => !!t), rules, colors, alt: `Previously${recap ? `: ${recap}` : ''}` };
  }

  if (kind === 'cast') return { ...castLayout(doc, W, H, aspect, lang), colors };
  if (kind === 'extras_covers' || kind === 'extras_sketches') return { ...picturesLayout(doc, kind, W, H, aspect, lang), colors };
  if (kind === 'extras_note') return { ...notesLayout(doc, part, W, H, aspect, lang), colors };

  if (kind === 'end') {
    texts.push(fitPlateText({ id: 'end', text: closingWords(doc), box: box(0.1, 0.26, 0.8, 0.16), maxSize: 96, minSize: 48, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang: 'en' }));
    rules.push({ x1: W * 0.44, y1: H * 0.46, x2: W * 0.56, y2: H * 0.46 });
    const credits = creditLinesOf(doc);
    const per = credits.length ? Math.min(0.07, 0.34 / credits.length) : 0;
    credits.forEach((c, i) =>
      texts.push(fitPlateText({ id: `credit-${i}`, text: c.text, box: box(0.12, 0.5 + i * per, 0.76, per), maxSize: 30, minSize: 18, lineHeight: 1.3, font: 'body', weight: 400, tone: 'muted', lang: c.lang }))
    );
    texts.push(fitPlateText({ id: 'made-with', text: MADE_WITH, box: box(0.1, 0.9, 0.8, 0.05), maxSize: 20, minSize: 14, lineHeight: 1.2, font: 'body', weight: 400, tone: 'faint', lang: 'en' }));
    return { kind, width: W, height: H, aspect, texts: texts.filter((t): t is PlateText => !!t), rules, colors, alt: `${closingWords(doc)}${credits.length ? `. ${credits.map((c) => c.text).join('. ')}` : ''}` };
  }

  // Back cover: a framed vignette of the cover art (when drawn and allowed), the title, the blurb.
  const cover = doc.cover.render;
  let textTop = 0.14;
  if (bookHasCover(doc) && cover.status === 'ready' && cover.asset?.path && canServeToOwner(cover.asset)) {
    const ratio = cover.asset.w && cover.asset.h ? cover.asset.w / cover.asset.h : aspect;
    let w = W * 0.4;
    let h = w / ratio;
    if (h > H * 0.36) {
      h = H * 0.36;
      w = h * ratio;
    }
    art = { path: cover.asset.path, x: (W - w) / 2, y: H * 0.08, w, h };
    textTop = (H * 0.08 + h) / H + 0.04;
  }
  texts.push(fitPlateText({ id: 'title', text: title, box: box(0.12, textTop, 0.76, 0.09), maxSize: 52, minSize: 28, lineHeight: 1.12, font: 'display', weight: 700, tone: 'ink', lang }));
  const blurb = clean(book.blurb) || clean(doc.brief.logline);
  const blurbTop = textTop + 0.11;
  texts.push(fitPlateText({ id: 'blurb', text: blurb, box: box(0.12, blurbTop, 0.76, Math.max(0.12, 0.86 - blurbTop)), maxSize: 32, minSize: 20, lineHeight: 1.45, font: 'body', weight: 400, tone: 'muted', lang, valign: 'top' }));
  texts.push(fitPlateText({ id: 'made-with', text: MADE_WITH, box: box(0.1, 0.9, 0.8, 0.05), maxSize: 20, minSize: 14, lineHeight: 1.2, font: 'body', weight: 400, tone: 'faint', lang: 'en' }));
  return {
    kind,
    width: W,
    height: H,
    aspect,
    texts: texts.filter((t): t is PlateText => !!t),
    rules,
    ...(art ? { art } : {}),
    colors,
    alt: `Back cover: ${title}${blurb ? `. ${blurb}` : ''}`
  };
}

/** Columns for n figures: one row up to three (four on a landscape page), then 2×2, then 3×2. */
const castColumns = (n: number, landscape: boolean): number => (n <= 3 || (landscape && n === 4) ? n : n === 4 ? 2 : 3);

/**
 * Meet the cast (fn-premiere): "Meet the cast" over a grid of up to six figures, each a crop of its ready sheet with
 * the name and a role word under it. Who and which crop come from shared/comic/finish.ts (castPlateMembers), so the
 * studio, the exports and the public reader (whose sheets are the published crops) show the same page.
 */
function castLayout(doc: ComicDoc, W: number, H: number, aspect: number, lang: string): Omit<PlateLayout, 'colors'> {
  const members = castPlateMembers(doc);
  const box = (x: number, y: number, w: number, h: number): Box => ({ x: x * W, y: y * H, w: w * W, h: h * H });
  const texts: (PlateText | null)[] = [];
  texts.push(fitPlateText({ id: 'heading', text: 'Meet the cast', box: box(0.1, 0.06, 0.8, 0.1), maxSize: 72, minSize: 36, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang: 'en' }));
  const rules: PlateRule[] = [{ x1: W * 0.44, y1: H * 0.18, x2: W * 0.56, y2: H * 0.18 }];
  const figures: PlateFigure[] = [];
  const n = members.length;
  if (n) {
    const cols = castColumns(n, aspect > 1);
    const rows = Math.ceil(n / cols);
    const area = box(0.07, 0.22, 0.86, 0.7);
    const gap = W * 0.035;
    const cellW = (area.w - gap * (cols - 1)) / cols;
    const cellH = (area.h - gap * (rows - 1)) / rows;
    // The name and role take the bottom of each cell; the frame gets the rest, at most its portrait shape.
    const labelH = Math.min(cellH * 0.3, H * 0.09);
    let fw = cellW;
    let fh = fw / CAST_FIGURE_ASPECT;
    if (fh > cellH - labelH) {
      fh = cellH - labelH;
      fw = fh * CAST_FIGURE_ASPECT;
    }
    const blockH = rows * (fh + labelH) + (rows - 1) * gap;
    const top = area.y + Math.max(0, (area.h - blockH) / 2);
    members.forEach((m, i) => {
      const row = Math.floor(i / cols);
      // A short last row is centred under the full ones.
      const inRow = row === rows - 1 ? n - row * cols : cols;
      const rowW = inRow * cellW + (inRow - 1) * gap;
      const cx = area.x + (area.w - rowW) / 2 + (i - row * cols) * (cellW + gap) + cellW / 2;
      const y = top + row * (fh + labelH + gap);
      const frame: Box = { x: cx - fw / 2, y, w: fw, h: fh };
      const iw = m.asset.w || 1;
      const ih = m.asset.h || 1;
      const scale = Math.max(frame.w / (m.crop.w * iw), frame.h / (m.crop.h * ih));
      const shownW = m.crop.w * iw * scale;
      figures.push({
        id: m.id,
        path: m.asset.path,
        frame,
        image: { x: frame.x + (frame.w - shownW) / 2 - m.crop.x * iw * scale, y: frame.y - m.crop.y * ih * scale, w: iw * scale, h: ih * scale }
      });
      const textW = Math.min(cellW, fw * 1.3);
      texts.push(fitPlateText({ id: `name-${m.id}`, text: m.name, box: { x: cx - textW / 2, y: y + fh + labelH * 0.08, w: textW, h: labelH * 0.5 }, maxSize: 30, minSize: 16, lineHeight: 1.15, font: 'display', weight: 700, tone: 'ink', lang, valign: 'top' }));
      texts.push(fitPlateText({ id: `role-${m.id}`, text: m.role, box: { x: cx - textW / 2, y: y + fh + labelH * 0.58, w: textW, h: labelH * 0.36 }, maxSize: 22, minSize: 13, lineHeight: 1.2, font: 'body', weight: 400, tone: 'muted', lang: 'en', valign: 'top' }));
    });
  }
  const names = members.map((m) => `${m.name}, ${m.role}`);
  return {
    kind: 'cast',
    width: W,
    height: H,
    aspect,
    texts: texts.filter((t): t is PlateText => !!t),
    rules,
    figures,
    alt: `Meet the cast${names.length ? `: ${names.join('; ')}` : ''}`
  };
}

/** The grid that shows the most of `n` pictures of this shape in the area (1 to 4 columns). */
export function pictureGrid(n: number, itemAspect: number, area: Box, gap: number, labelH: number): { cols: number; rows: number; w: number; h: number } {
  let best = { cols: 1, rows: Math.max(1, n), w: 0, h: 0 };
  for (let cols = 1; cols <= Math.min(4, Math.max(1, n)); cols += 1) {
    const rows = Math.ceil(n / cols);
    const cellW = (area.w - gap * (cols - 1)) / cols;
    const cellH = (area.h - gap * (rows - 1)) / rows - labelH;
    if (cellW <= 0 || cellH <= 0) continue;
    const w = Math.min(cellW, cellH * itemAspect);
    const h = w / itemAspect;
    if (w * h > best.w * best.h) best = { cols, rows, w, h };
  }
  return best;
}

/**
 * The Extras' pictures (PUB-4): "Alternate covers" or "Sketches" over a grid of up to eight, each whole (never cropped)
 * in its own frame; sketches carry their name under them. The same figures mechanism as Meet the cast, so the SVG, the
 * print view and every canvas export draw them alike.
 */
function picturesLayout(doc: ComicDoc, kind: 'extras_covers' | 'extras_sketches', W: number, H: number, aspect: number, lang: string): Omit<PlateLayout, 'colors'> {
  const ex = extrasOf(doc);
  const items = (kind === 'extras_covers' ? ex?.covers : ex?.sketches) ?? [];
  const heading = kind === 'extras_covers' ? 'Alternate covers' : 'Sketches';
  const box = (x: number, y: number, w: number, h: number): Box => ({ x: x * W, y: y * H, w: w * W, h: h * H });
  const texts: (PlateText | null)[] = [fitPlateText({ id: 'heading', text: heading, box: box(0.1, 0.05, 0.8, 0.09), maxSize: 64, minSize: 32, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang: 'en' })];
  const rules: PlateRule[] = [{ x1: W * 0.44, y1: H * 0.16, x2: W * 0.56, y2: H * 0.16 }];
  const figures: PlateFigure[] = [];
  const n = items.length;
  if (n) {
    const shapeOf = (a: AssetRef) => (a.w && a.h && a.w > 0 && a.h > 0 ? a.w / a.h : aspect);
    const mean = items.reduce((s, it) => s + shapeOf(it.asset), 0) / n;
    const labelH = kind === 'extras_sketches' ? H * 0.045 : 0;
    const area = box(0.07, 0.2, 0.86, 0.74);
    const gap = W * 0.03;
    const grid = pictureGrid(n, mean, area, gap, labelH);
    const cellW = (area.w - gap * (grid.cols - 1)) / grid.cols;
    const cellH = (area.h - gap * (grid.rows - 1)) / grid.rows;
    const blockH = grid.rows * cellH + (grid.rows - 1) * gap;
    items.forEach((it, i) => {
      const row = Math.floor(i / grid.cols);
      const inRow = row === grid.rows - 1 ? n - row * grid.cols : grid.cols;
      const rowW = inRow * cellW + (inRow - 1) * gap;
      const cx = area.x + (area.w - rowW) / 2 + (i - row * grid.cols) * (cellW + gap) + cellW / 2;
      const top = area.y + Math.max(0, (area.h - blockH) / 2) + row * (cellH + gap);
      // The picture whole inside its cell (contain): the frame is the picture itself, so nothing is cut.
      const a = shapeOf(it.asset);
      let w = Math.min(cellW, (cellH - labelH) * a);
      let h = w / a;
      if (h > cellH - labelH) {
        h = cellH - labelH;
        w = h * a;
      }
      const frame: Box = { x: cx - w / 2, y: top + (cellH - labelH - h) / 2, w, h };
      figures.push({ id: `${kind}-${i}`, path: it.asset.path, frame, image: { ...frame } });
      if (labelH) texts.push(fitPlateText({ id: `label-${i}`, text: it.label, box: { x: cx - cellW / 2, y: frame.y + h + labelH * 0.12, w: cellW, h: labelH * 0.8 }, maxSize: 24, minSize: 13, lineHeight: 1.15, font: 'body', weight: 600, tone: 'muted', lang, valign: 'top' }));
    });
  }
  return {
    kind,
    width: W,
    height: H,
    aspect,
    texts: texts.filter((t): t is PlateText => !!t),
    rules,
    figures,
    alt: kind === 'extras_covers' ? `Alternate covers: ${n} earlier ${n === 1 ? 'cover' : 'covers'}` : `Sketches${n ? `: ${items.map((it) => it.label).join(', ')}` : ''}`
  };
}

/** "Behind the pages" (PUB-4): the creator's notes, a few to a plate, each under its page number. */
function notesLayout(doc: ComicDoc, part: number, W: number, H: number, aspect: number, lang: string): Omit<PlateLayout, 'colors'> {
  const per = EXTRAS_LIMITS.notesPerPlate;
  const all = extrasOf(doc)?.notes ?? [];
  const parts = Math.max(1, Math.ceil(all.length / per));
  const p = Math.min(Math.max(0, Math.floor(part) || 0), parts - 1);
  const notes = all.slice(p * per, p * per + per);
  const box = (x: number, y: number, w: number, h: number): Box => ({ x: x * W, y: y * H, w: w * W, h: h * H });
  const texts: (PlateText | null)[] = [fitPlateText({ id: 'heading', text: 'Behind the pages', box: box(0.1, 0.06, 0.8, 0.09), maxSize: 64, minSize: 32, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang: 'en' })];
  const rules: PlateRule[] = [{ x1: W * 0.44, y1: H * 0.17, x2: W * 0.56, y2: H * 0.17 }];
  const slot = 0.74 / per;
  notes.forEach((note, i) => {
    const y = 0.21 + i * slot;
    texts.push(fitPlateText({ id: `page-${note.n}`, text: `Page ${note.n}`, box: box(0.12, y, 0.76, slot * 0.18), maxSize: 26, minSize: 15, lineHeight: 1.2, font: 'body', weight: 600, tone: 'accent', lang: 'en', valign: 'top' }));
    texts.push(fitPlateText({ id: `note-${note.n}`, text: note.text, box: box(0.12, y + slot * 0.2, 0.76, slot * 0.74), maxSize: 28, minSize: 15, lineHeight: 1.4, font: 'display', weight: 400, italic: true, tone: 'ink', lang, valign: 'top' }));
  });
  const more = parts > 1 ? ` (${p + 1} of ${parts})` : '';
  return {
    kind: 'extras_note',
    width: W,
    height: H,
    aspect,
    texts: texts.filter((t): t is PlateText => !!t),
    rules,
    alt: `Behind the pages${more}${notes.length ? `: ${notes.map((n) => `page ${n.n}, ${n.text}`).join('; ')}` : ''}`
  };
}

export const PLATE_LABEL: Record<PlateKind, string> = {
  title: 'Title page',
  previously: 'Previously…',
  cast: 'Meet the cast',
  end: 'The End',
  extras_covers: 'Alternate covers',
  extras_sketches: 'Sketches',
  extras_note: 'Behind the pages',
  back_cover: 'Back cover'
};

export const SET_PLATE_LABEL: Record<SetPlateKind, string> = {
  masthead: 'This book belongs to',
  contents: 'Contents',
  note: 'Editor’s note',
  opener: 'Story opener',
  next_issue: 'Next issue',
  colophon: 'Colophon'
};

const isSetPlate = (kind: string): kind is SetPlateKind => kind in SET_PLATE_LABEL;

/**
 * A collection's plate for one slot of setSequence (`slots` is the whole sequence: the contents read the openers' pages).
 * Printed on the wrapper's paper and ink; chrome words are English (owner decision 24), the set's own words in its
 * language. Pure: the same set and slots give the same layout, in the studio and in every export.
 */
export function setPlateLayout(setDoc: ComicDoc, slot: SetSlot, slots: readonly SetSlot[]): PlateLayout {
  if (!isSetPlate(slot.kind)) throw new Error(`Not a collection plate: ${slot.kind}`);
  const kind = slot.kind;
  const aspect = aspectRatioOf(setDoc.format?.pageAspect) || 2 / 3;
  const W = PLATE_WIDTH;
  const H = Math.round(W / aspect);
  const lang = setDoc.format?.language || 'en';
  const box = (x: number, y: number, w: number, h: number): Box => ({ x: x * W, y: y * H, w: w * W, h: h * H });
  const { wrapper, note } = setFrontOf(setDoc);
  const theme = WRAPPERS[wrapper];
  const colors: PlateColors = { paper: theme.paper, ink: theme.ink, muted: theme.muted, faint: PLATE_COLORS.faint, accent: PLATE_COLORS.accent };
  const own = setDoc.set?.kind === 'collection' ? setDoc.set : undefined;
  const front = own ? undefined : readPublicSeries(setDoc.series)?.front;
  const title = clean(setDoc.brief?.title) || clean(setDoc.cover?.title) || 'Collection';
  const masthead = clean(own?.masthead ?? front?.masthead) || title;
  const issueLine = clean(own?.issueLine ?? front?.issueLine);
  const texts: (PlateText | null)[] = [];
  const rules: PlateRule[] = [];
  const done = (alt: string): PlateLayout => ({ kind, width: W, height: H, aspect, texts: texts.filter((t): t is PlateText => !!t), rules, colors, alt });
  const rule = (y: number, half = 0.06) => rules.push({ x1: W * (0.5 - half), y1: H * y, x2: W * (0.5 + half), y2: H * y });

  if (kind === 'masthead') {
    texts.push(fitPlateText({ id: 'masthead', text: masthead, box: box(0.1, 0.2, 0.8, 0.22), maxSize: 88, minSize: 40, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang }));
    texts.push(fitPlateText({ id: 'issue', text: issueLine, box: box(0.12, 0.44, 0.76, 0.06), maxSize: 28, minSize: 16, lineHeight: 1.2, font: 'body', weight: 600, tone: 'muted', lang }));
    rule(0.53);
    texts.push(fitPlateText({ id: 'belongs', text: 'This book belongs to', box: box(0.14, 0.6, 0.72, 0.07), maxSize: 36, minSize: 22, lineHeight: 1.2, font: 'display', weight: 400, italic: true, tone: 'muted', lang: 'en' }));
    rules.push({ x1: W * 0.22, y1: H * 0.76, x2: W * 0.78, y2: H * 0.76 });
    return done(`${masthead}. This book belongs to`);
  }

  if (kind === 'contents') {
    texts.push(fitPlateText({ id: 'heading', text: 'Contents', box: box(0.1, 0.07, 0.8, 0.1), maxSize: 72, minSize: 36, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang: 'en' }));
    rule(0.19);
    const openers = slots.filter((s) => s.kind === 'opener' && s.story);
    const per = openers.length ? Math.min(0.075, 0.66 / openers.length) : 0;
    openers.forEach((s, i) =>
      texts.push(fitPlateText({ id: `row-${s.story!.n}`, text: `${s.story!.n}. ${clean(s.story!.title) || `Story ${s.story!.n}`} · ${s.page}`, box: box(0.1, 0.24 + i * per, 0.8, per), maxSize: 34, minSize: 15, lineHeight: 1.25, font: 'body', weight: 400, tone: 'ink', lang }))
    );
    return done(`Contents${openers.length ? `: ${openers.map((s) => `${s.story!.n}. ${clean(s.story!.title)}, page ${s.page}`).join('; ')}` : ''}`);
  }

  if (kind === 'note') {
    const heading = wrapper === 'magazine' ? 'From the editor' : 'A note';
    texts.push(fitPlateText({ id: 'heading', text: heading, box: box(0.1, 0.1, 0.8, 0.1), maxSize: 64, minSize: 32, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang: 'en' }));
    rule(0.23);
    texts.push(fitPlateText({ id: 'note', text: note ?? '', box: box(0.14, 0.28, 0.72, 0.58), maxSize: 34, minSize: 17, lineHeight: 1.45, font: 'display', weight: 400, italic: true, tone: 'muted', lang, valign: 'top' }));
    return done(`${heading}${note ? `: ${note}` : ''}`);
  }

  if (kind === 'opener') {
    const story = slot.story;
    const place = story ? `Story ${story.n} of ${story.count}` : 'Story';
    const name = clean(story?.title) || place;
    texts.push(fitPlateText({ id: 'place', text: place, box: box(0.12, 0.3, 0.76, 0.06), maxSize: 28, minSize: 16, lineHeight: 1.2, font: 'body', weight: 600, tone: 'muted', lang: 'en' }));
    texts.push(fitPlateText({ id: 'title', text: name, box: box(0.1, 0.38, 0.8, 0.22), maxSize: 96, minSize: 40, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang }));
    rule(0.63);
    if (story) texts.push(fitPlateText({ id: 'pages', text: `${story.pageCount} ${story.pageCount === 1 ? 'page' : 'pages'}`, box: box(0.2, 0.66, 0.6, 0.05), maxSize: 24, minSize: 14, lineHeight: 1.2, font: 'body', weight: 400, tone: 'faint', lang: 'en' }));
    return done(`${place}: ${name}`);
  }

  if (kind === 'next_issue') {
    texts.push(fitPlateText({ id: 'heading', text: 'Next issue', box: box(0.1, 0.3, 0.8, 0.14), maxSize: 88, minSize: 40, lineHeight: 1.1, font: 'display', weight: 700, tone: 'ink', lang: 'en' }));
    rule(0.47);
    texts.push(fitPlateText({ id: 'soon', text: `More from ${masthead} soon.`, box: box(0.14, 0.52, 0.72, 0.12), maxSize: 36, minSize: 20, lineHeight: 1.35, font: 'display', weight: 400, italic: true, tone: 'muted', lang }));
    return done(`Next issue. More from ${masthead} soon.`);
  }

  // Colophon: the set's name, its issue line, what it holds, and who made the software.
  const openers = slots.filter((s) => s.kind === 'opener');
  const last = slots[slots.length - 1];
  const total = last ? last.page + last.pages - 1 : 1;
  texts.push(fitPlateText({ id: 'title', text: masthead, box: box(0.12, 0.3, 0.76, 0.1), maxSize: 56, minSize: 28, lineHeight: 1.12, font: 'display', weight: 700, tone: 'ink', lang }));
  texts.push(fitPlateText({ id: 'issue', text: issueLine, box: box(0.12, 0.42, 0.76, 0.05), maxSize: 26, minSize: 15, lineHeight: 1.2, font: 'body', weight: 400, tone: 'muted', lang }));
  const holds = `${storiesWord(openers.length)} · ${total} pages`;
  texts.push(fitPlateText({ id: 'holds', text: holds, box: box(0.12, 0.48, 0.76, 0.05), maxSize: 24, minSize: 14, lineHeight: 1.2, font: 'body', weight: 400, tone: 'muted', lang: 'en' }));
  texts.push(fitPlateText({ id: 'made-with', text: MADE_WITH, box: box(0.1, 0.9, 0.8, 0.05), maxSize: 20, minSize: 14, lineHeight: 1.2, font: 'body', weight: 400, tone: 'faint', lang: 'en' }));
  return done(`${masthead}${issueLine ? `, ${issueLine}` : ''}. ${holds}`);
}
