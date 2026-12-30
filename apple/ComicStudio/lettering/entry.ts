// The lettering engine of the Apple app: the web's own planner and renderers, drawing on a canvas that writes down
// commands (recorder.ts). ComicStudio/Lettering/LetterEngine.swift runs it in JavaScriptCore, which has the language and
// nothing else: no document, no network, no files. scripts/build-lettering.mjs bundles it.

import { knownLayersOf, type ComicDoc, type Page } from '../../../dreamstreamcomicstudio/shared/comic/doc';
import { drawPlateNodes, platePage, plateFocusBox, withoutBandLines, type PlateCanvas } from '../../../dreamstreamcomicstudio/shared/comic/composition/plate';
// Without its drawings the registry draws no effect.
import '../../../dreamstreamcomicstudio/shared/comic/fx/generators';
import { fxCanDraw } from '../../../dreamstreamcomicstudio/shared/comic/fx/registry';
import { localizeDoc } from '../../../dreamstreamcomicstudio/shared/comic/i18n';
import { letteringAspect, planLettering, type Measure } from '../../../dreamstreamcomicstudio/shared/comic/lettering/layout';
import { panelBoxesFor } from '../../../dreamstreamcomicstudio/shared/comic/pageGeometry';
import { composePage, pageComposes } from '../../../dreamstreamcomicstudio/shared/comic/panelize/compose';
import { drawComposeScene, type ComposeImage } from '../../../dreamstreamcomicstudio/components/comicstudio/compose/composeCanvas';
import { composeScene } from '../../../dreamstreamcomicstudio/components/comicstudio/compose/pageNodes';
import { drawLetterPlan, drawSvgNodes } from '../../../dreamstreamcomicstudio/components/comicstudio/export/canvasDraw';
import { coverTitleNodes } from '../../../dreamstreamcomicstudio/components/comicstudio/export/coverTitle';
import { drawPlate } from '../../../dreamstreamcomicstudio/components/comicstudio/export/plateDraw';
import { parseFont } from '../../../dreamstreamcomicstudio/components/comicstudio/lettering/svgMarkup';
import { plateLayout } from '../../../dreamstreamcomicstudio/components/comicstudio/timeline/plates';
import { linePlaces, type LinePlace } from './places';
import { NamedPicture, r6, RecordingCanvas, type Command, type Trouble } from './recorder';

/** A text's width in the same unit as `size`, from the app's typefaces. */
type NativeMeasure = (text: string, family: string, weight: number, italic: boolean, size: number) => number;

/** Pages are planned and drawn on a sheet this wide (layout.ts PLAN_W). */
const WIDTH = 1000;

let doc: ComicDoc | null = null;
let measure: Measure | null = null;

/** The planner's search grows much faster than the page. Past this it takes longer than anybody waits for a page. */
const MOST_LINES = 24;
const MOST_LETTERS = 3_000;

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

/** A page as the planner reads it: a withheld one has no words, and may come without the lists. */
const whole = (page: Page): Page => ({
  ...page, balloons: page.balloons ?? [], panels: (page.panels ?? []).map((panel) => ({ ...panel, lines: panel.lines ?? [] }))
});

const hasTooManyWords = (page: Page): boolean => {
  const texts = page.panels.flatMap((panel) => panel.lines.map((line) => String(line.text ?? '')));
  return texts.length > MOST_LINES || texts.reduce((n, text) => n + text.length, 0) > MOST_LETTERS;
};

/** The plan's shape: the art's recorded size unless the file disagrees (rasterize.ts pageAspectFor). */
const pageAspect = (localized: ComicDoc, page: Page, actual: number): number => {
  const recorded = letteringAspect(localized, page);
  return Math.abs(Math.log(actual / recorded)) <= 0.01 ? recorded : actual;
};

/** The lines' places as fractions of a sheet `h` high, the page they are planned on drawn at `x`, `y` and `scale`. */
const placesOn = (places: LinePlace[], h: number, x = 0, y = 0, scale = 1): LinePlace[] =>
  places.map(([line, left, top, w, tall]) => [line, r6((x + left * scale) / WIDTH), r6((y + top * scale) / h), r6((w * scale) / WIDTH), r6((tall * scale) / h)]);

/**
 * One page's letters as JSON: `{ v, w, h, list, lines }`. `lines` has where the balloon, the caption or the drawn words
 * of each line stand, tails left out, as fractions of the page. `aspect` is the picture's width over its height, and `shownWidth` how
 * wide the page is on screen in points, which keeps thin outlines visible exactly as the web's reader does.
 */
export function letters(pageId: string, language: string, aspect: number, shownWidth: number): string {
  if (!doc || !measure) throw new Error('closed');
  if (!(aspect > 0.05 && aspect < 20 && shownWidth > 0)) throw new Error('size');
  const found = doc.pages.find((p) => p.id === pageId);
  if (!found && pageId !== 'cover') throw new Error('page');
  // Nothing about a page's letters depends on the other pages.
  const localized = localizeDoc({ ...doc, pages: found ? [whole(found)] : [] }, language);
  const [page] = localized.pages;
  if (page && hasTooManyWords(page)) throw new Error('too much');
  const trouble: Trouble = {};
  const height = WIDTH / aspect;
  const canvas = new RecordingCanvas(WIDTH, height, trouble);
  const { makePath, createLayer, context } = canvas;
  let lines: LinePlace[] = [];
  if (!page) {
    drawSvgNodes(context, coverTitleNodes(localized, aspect, measure), { makePath, createLayer });
  } else if (localized.format.lettering === 'overlay') {
    const plans = planLettering(localized, page, pageAspect(localized, page, aspect), measure);
    drawLetterPlan(context, plans, { aspect, widthPx: shownWidth, makePath, createLayer });
    lines = placesOn(linePlaces(plans, { aspect, widthPx: shownWidth }, measure), height);
  }
  if (trouble.reason) throw new Error(trouble.reason);
  return JSON.stringify({ v: 1, w: WIDTH, h: Math.round(height * 1000) / 1000, list: canvas.list, lines });
}

// ── Whole pages ───────────────────────────────────────────────────────────────

/** Why a page is not drawn by the app. Swift knows these words (Kit/Lettering/LetterDrawing.swift). */
type Cannot = 'sticker' | 'effect' | 'words' | 'picture' | 'drawing';
class Refusal extends Error {
  constructor(readonly cannot: Cannot) {
    super(cannot);
  }
}

/** Where a page's parts stand, before anything is drawn. */
interface Sheet {
  canvas: RecordingCanvas;
  w: number;
  h: number;
  /** The page's own drawing and the shape it was given, when the whole of it lies on the page. */
  drawn?: [string, number];
  panels: [string, number, number, number, number][];
  lines: LinePlace[];
}

/**
 * A whole page as JSON: `{ v, w, h, pictures, panels, lines, drawn?, list }`, or `{ v, cannot }`. `pageId` may be "cast" (Meet
 * the cast) or "previously" (an issue's story so far). `aspect` is the shape of the page's drawing once its file is here,
 * and 0 before: then the document's own record of it counts. The page is shown as large as it fits in a room of
 * `roomWidth` by `roomHeight` points.
 *
 * `pictures` has each picture once, with the widest and tallest the whole of it is drawn at. `panels` has where each
 * panel of the script stands on the sheet, words set under the drawing included, as fractions. `lines` has the places of
 * the lines lettered on the drawing, as `letters` does; words set under it have none.
 */
export function page(pageId: string, language: string, aspect: number, roomWidth: number, roomHeight: number): string {
  if (!doc || !measure) throw new Error('closed');
  if (!((aspect === 0 || (aspect > 0.05 && aspect < 20)) && roomWidth > 0 && roomHeight > 0)) throw new Error('size');
  const trouble: Trouble = {};
  try {
    const sheet = pageId === 'cast' || pageId === 'previously'
      ? plateSheet(doc, pageId, language, trouble)
      : pageSheet(doc, measure, pageId, language, aspect, roomWidth, roomHeight, trouble);
    // The web's renderers skip what throws, so it is looked for here.
    if (trouble.reason) throw new Refusal('drawing');
    return JSON.stringify({
      v: 1, w: sheet.w, h: Math.round(sheet.h * 1000) / 1000, pictures: picturesOf(sheet.canvas.list),
      ...(sheet.drawn ? { drawn: [sheet.drawn[0], r6(sheet.drawn[1])] } : {}), panels: sheet.panels, list: sheet.canvas.list, lines: sheet.lines
    });
  } catch (error) {
    return JSON.stringify({ v: 1, cannot: error instanceof Refusal ? error.cannot : 'drawing' });
  }
}

const named = (path: string): ComposeImage => ({ source: new NamedPicture(path) as unknown as CanvasImageSource, width: 1, height: 1 });

function plateSheet(whole: ComicDoc, kind: 'cast' | 'previously', language: string, trouble: Trouble): Sheet {
  const layout = plateLayout(localizeDoc({ ...whole, pages: [] }, language), kind, 0);
  const figures = layout.figures ?? [];
  // A heading alone is no page.
  if (kind === 'cast' && !figures.length) throw new Refusal('picture');
  if (kind === 'previously' && !layout.texts.some((text) => text.id === 'recap')) throw new Refusal('drawing');
  const canvas = new RecordingCanvas(layout.width, layout.height, trouble);
  drawPlate(canvas.context, layout, null, new Map(figures.map((f) => [f.path, named(f.path)])));
  return { canvas, w: layout.width, h: layout.height, panels: [], lines: [] };
}

/** The order of components/comicstudio/export/rasterize.ts, drawn on a sheet WIDTH wide. */
function pageSheet(
  book: ComicDoc, measure: Measure, pageId: string, language: string, aspect: number, roomWidth: number, roomHeight: number, trouble: Trouble
): Sheet {
  // The other pages say which chapter this is and which side it falls on. Their words and overlays do not matter here.
  const pages = book.pages.map((p) => (p.id === pageId ? whole(p) : { ...p, panels: [], balloons: [], layers: [] }));
  const localized = localizeDoc({ ...book, pages }, language);
  const one = localized.pages.find((p) => p.id === pageId);
  if (!one) throw new Refusal('drawing');
  const isLettered = localized.format.lettering === 'overlay';
  if (isLettered && hasTooManyWords(one)) throw new Refusal('words');
  for (const layer of knownLayersOf(one)) {
    if (layer.print === false) continue;
    if (layer.src?.lib) throw new Refusal('sticker');
    if (layer.kind === 'effect' && layer.fx && !fxCanDraw(layer.fx)) throw new Refusal('effect');
  }

  const drawing = one.render?.asset?.path;
  const composition = pageComposes(one) ? composePage(localized, one) : undefined;
  const isFramed = composition?.mode === 'panels';
  if (!isFramed && !drawing) throw new Refusal('picture');
  const shape = isFramed ? composition.aspect : aspect || letteringAspect(localized, one);
  const planned = isFramed ? shape : pageAspect(localized, one, shape);
  const plate = platePage(localized, one, planned, { measure });
  const h = plate ? plate.h : WIDTH / shape;
  /** Where the page as drawn sits on the sheet. */
  const live = plate
    ? { x: plate.live.x * WIDTH, y: plate.live.y * h, w: plate.live.w * WIDTH, h: plate.live.h * h }
    : { x: 0, y: 0, w: WIDTH, h };
  const shownWidth = Math.max(1, Math.round(Math.min(roomWidth, (roomHeight * WIDTH) / h)));

  const canvas = new RecordingCanvas(WIDTH, h, trouble);
  const { makePath, createLayer, context } = canvas;
  const inside = (draw: () => void) => {
    context.save();
    context.translate(live.x, live.y);
    draw();
    context.restore();
  };
  if (plate) drawPlateNodes(context as unknown as PlateCanvas, plate, ['paper'], 1, makePath);
  else if (!composition?.paper) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, WIDTH, h);
  }
  inside(() => {
    if (!isFramed && drawing) context.drawImage(named(drawing).source, 0, 0, live.w, live.h);
    if (!composition) return;
    const scene = composeScene(localized, one, { composition, resolve: { rasterUrl: drawing, urlForPath: (path) => path } });
    if (scene.missing.length) throw new Refusal('picture');
    const images = new Map(scene.urls.map((url) => [url, named(url)]));
    drawComposeScene(context, scene, live.w, live.h, { images, makePath, createLayer });
  });
  let lines: LinePlace[] = [];
  if (isLettered) {
    const plans = planLettering(localized, plate ? withoutBandLines(one, plate.routed) : one, planned, measure);
    const scale = live.w / WIDTH;
    const size = { aspect: live.w / live.h, widthPx: shownWidth * scale };
    inside(() => {
      context.scale(scale, scale);
      drawLetterPlan(context, plans, { ...size, makePath, createLayer });
    });
    lines = placesOn(linePlaces(plans, size, measure), h, live.x, live.y, scale);
  }
  if (plate) drawPlateNodes(context as unknown as PlateCanvas, plate, ['furniture', 'words'], 1, makePath);

  const boxes = panelBoxesFor(localized, one);
  const panels = one.panels.flatMap((panel, i): Sheet['panels'] => {
    const box = boxes[i] && plate ? plateFocusBox(plate, boxes[i], panel.lines.map((line) => line.id)) : boxes[i];
    return box ? [[panel.id, r6(box.x), r6(box.y), r6(box.w), r6(box.h)]] : [];
  });
  return { canvas, w: WIDTH, h, ...(!isFramed && drawing ? { drawn: [drawing, shape] as [string, number] } : {}), panels, lines };
}

/** Each picture once, with the widest and tallest the whole of it is drawn at, in units of the page. */
function picturesOf(list: Command[]): [string, number, number][] {
  const most = new Map<string, [number, number]>();
  const look = (commands: Command[]) => {
    for (const one of commands) {
      if (one.k === 'layer') look(one.list);
      if (one.k !== 'picture') continue;
      const m = one.m ?? [1, 0, 0, 1, 0, 0];
      const across = (one.w / one.s[2]) * Math.hypot(m[0], m[1]);
      const down = (one.h / one.s[3]) * Math.hypot(m[2], m[3]);
      const seen = most.get(one.n) ?? [0, 0];
      most.set(one.n, [Math.max(seen[0], across), Math.max(seen[1], down)]);
    }
  };
  look(list);
  return [...most].map(([name, [across, down]]) => [name, Math.max(1, Math.ceil(across)), Math.max(1, Math.ceil(down))]);
}
