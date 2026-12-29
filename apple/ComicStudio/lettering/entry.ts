// The lettering engine of the Apple app: the web's own planner and renderer, drawing on a canvas that writes down
// commands (recorder.ts). ComicStudio/Lettering/LetterEngine.swift runs it in JavaScriptCore, which has the language and
// nothing else: no document, no network, no files. scripts/build-lettering.mjs bundles it.

import type { ComicDoc, Page } from '../../../dreamstreamcomicstudio/shared/comic/doc';
import { localizeDoc } from '../../../dreamstreamcomicstudio/shared/comic/i18n';
import { letteringAspect, planLettering, type Measure } from '../../../dreamstreamcomicstudio/shared/comic/lettering/layout';
import { drawLetterPlan, drawSvgNodes } from '../../../dreamstreamcomicstudio/components/comicstudio/export/canvasDraw';
import { coverTitleNodes } from '../../../dreamstreamcomicstudio/components/comicstudio/export/coverTitle';
import { parseFont } from '../../../dreamstreamcomicstudio/components/comicstudio/lettering/svgMarkup';
import { RecordingCanvas, type Trouble } from './recorder';

/** A text's width in the same unit as `size`, from the app's typefaces. */
type NativeMeasure = (text: string, family: string, weight: number, italic: boolean, size: number) => number;

/** Pages are planned and drawn on a sheet this wide (layout.ts PLAN_W). */
const WIDTH = 1000;

let doc: ComicDoc | null = null;
let measure: Measure | null = null;

/** The planner's search grows much faster than the page. Past this it takes longer than anybody waits for a page. */
const MOST_LINES = 24;
const MOST_LETTERS = 20_000;

/** Widths already known. The planner asks for the same words again at every step of its search. */
function remembering(native: NativeMeasure): Measure {
  const known = new Map<string, Map<string, number>>();
  let count = 0;
  return (text, font) => {
    if (!text) return 0;
    let widths = known.get(font);
    if (!widths) known.set(font, (widths = new Map()));
    const seen = widths.get(text);
    if (seen !== undefined) return seen;
    const face = parseFont(font);
    const width = face ? native(text.replace(/[\t\n\f\r]/g, ' '), face.family, face.weight, face.italic, face.px) : NaN;
    if (!Number.isFinite(width) || width < 0) throw new Error('measure');
    if (count >= 20_000) {
      known.clear();
      known.set(font, (widths = new Map()));
      count = 0;
    }
    widths.set(text, width);
    count += 1;
    return width;
  };
}

/** The published answer as it came. Its document stays parsed until another is opened. */
export function open(answer: string, native: NativeMeasure): void {
  close();
  const parsed = JSON.parse(answer) as { doc?: ComicDoc };
  if (!parsed?.doc || !Array.isArray(parsed.doc.pages)) throw new Error('document');
  doc = parsed.doc;
  measure = remembering(native);
}

export function close(): void {
  doc = null;
  measure = null;
}

/** The document with one page only, in `language`. Nothing about a page's letters depends on the others. */
function localizedPage(whole: ComicDoc, pageId: string, language: string): { localized: ComicDoc; page?: Page } {
  const found = whole.pages.find((p) => p.id === pageId);
  if (!found && pageId !== 'cover') throw new Error('page');
  // A withheld page has no words, and may come without the lists.
  const pages = found
    ? [{ ...found, balloons: found.balloons ?? [], panels: (found.panels ?? []).map((panel) => ({ ...panel, lines: panel.lines ?? [] })) }]
    : [];
  const localized = localizeDoc({ ...whole, pages }, language);
  const texts = localized.pages.flatMap((p) => p.panels.flatMap((panel) => panel.lines.map((line) => String(line.text ?? ''))));
  if (texts.length > MOST_LINES || texts.reduce((n, text) => n + text.length, 0) > MOST_LETTERS) throw new Error('too much');
  return { localized, page: localized.pages[0] };
}

/** The plan's shape: the art's recorded size unless the file disagrees (rasterize.ts pageAspectFor). */
const pageAspect = (localized: ComicDoc, page: Page, actual: number): number => {
  const recorded = letteringAspect(localized, page);
  return Math.abs(Math.log(actual / recorded)) <= 0.01 ? recorded : actual;
};

/**
 * One page's letters as JSON: `{ v, w, h, list }`. `aspect` is the picture's width over its height, and `shownWidth` how
 * wide the page is on screen in points, which keeps thin outlines visible exactly as the web's reader does.
 */
export function letters(pageId: string, language: string, aspect: number, shownWidth: number): string {
  if (!doc || !measure) throw new Error('closed');
  if (!(aspect > 0.05 && aspect < 20 && shownWidth > 0)) throw new Error('size');
  const { localized, page } = localizedPage(doc, pageId, language);
  const trouble: Trouble = {};
  const height = WIDTH / aspect;
  const canvas = new RecordingCanvas(WIDTH, height, trouble);
  const { makePath, createLayer, context } = canvas;
  if (!page) {
    drawSvgNodes(context, coverTitleNodes(localized, aspect, measure), { makePath, createLayer });
  } else if (localized.format.lettering === 'overlay') {
    const plans = planLettering(localized, page, pageAspect(localized, page, aspect), measure);
    drawLetterPlan(context, plans, { aspect, widthPx: shownWidth, makePath, createLayer });
  }
  if (trouble.reason) throw new Error(trouble.reason);
  return JSON.stringify({ v: 1, w: WIDTH, h: Math.round(height * 1000) / 1000, list: canvas.list });
}
