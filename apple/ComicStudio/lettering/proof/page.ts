// The browser's half of prove.mjs: draws one page with the web's own renderer and once from the engine's commands.

import type { ComicDoc } from '../../../../dreamstreamcomicstudio/shared/comic/doc';
import { drawPlateNodes, platePage, withoutBandLines, type PlateCanvas, type PlateNode } from '../../../../dreamstreamcomicstudio/shared/comic/composition/plate';
import '../../../../dreamstreamcomicstudio/shared/comic/fx/generators';
import { localizeDoc } from '../../../../dreamstreamcomicstudio/shared/comic/i18n';
import { letteringAspect, planLettering, type LetterPlan } from '../../../../dreamstreamcomicstudio/shared/comic/lettering/layout';
import { FONT_REGISTRY, PRO_FONT_REGISTRY } from '../../../../dreamstreamcomicstudio/shared/comic/lettering/fonts';
import { composePage, pageComposes } from '../../../../dreamstreamcomicstudio/shared/comic/panelize/compose';
import { drawComposeScene } from '../../../../dreamstreamcomicstudio/components/comicstudio/compose/composeCanvas';
import { composeScene, composeSvgNodes } from '../../../../dreamstreamcomicstudio/components/comicstudio/compose/pageNodes';
import { drawLetterPlan, drawSvgNodes } from '../../../../dreamstreamcomicstudio/components/comicstudio/export/canvasDraw';
import { coverTitleNodes } from '../../../../dreamstreamcomicstudio/components/comicstudio/export/coverTitle';
import { drawPlate } from '../../../../dreamstreamcomicstudio/components/comicstudio/export/plateDraw';
import { nodesToMarkup } from '../../../../dreamstreamcomicstudio/components/comicstudio/lettering/svgMarkup';
import { plateLayout } from '../../../../dreamstreamcomicstudio/components/comicstudio/timeline/plates';
import type { LinePlace } from '../places';
import type { Command } from '../recorder';
import { cases } from './comics';
import { EDGES_DIFFER, PICTURES, wholePages, type WholePage } from './pages';
import { replay } from './replay';

declare const Letters: {
  open(answer: string, measure: (text: string, family: string, weight: number, italic: boolean, size: number) => number): void;
  letters(page: string, language: string, aspect: number, shown: number): string;
  page(page: string, language: string, aspect: number, roomWidth: number, roomHeight: number): string;
};

const all = cases();
const stacks = new Map([...Object.values(FONT_REGISTRY), ...Object.values(PRO_FONT_REGISTRY)].map((f) => [f.family, `"${f.family}", ${f.fallback}`]));
const stackOf = (family: string) => stacks.get(family) ?? `"${family}"`;
const ruler = document.createElement('canvas').getContext('2d')!;
const measured = (text: string, font: string) => {
  ruler.font = font;
  return ruler.measureText(text).width;
};

const sheet = (width: number, aspect: number, flat?: string) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round(width / aspect);
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  // Something under the letters, so that see-through paint shows.
  const sky = c.createLinearGradient(0, 0, canvas.width, canvas.height);
  sky.addColorStop(0, '#264653');
  sky.addColorStop(0.5, '#e9c46a');
  sky.addColorStop(1, '#e76f51');
  c.fillStyle = flat ?? sky;
  c.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, c };
};

export const names = all.map((one) => one.name);

const dataOf = (canvas: HTMLCanvasElement) => canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;

const wordsOf = (one: (typeof all)[number]) => localizeDoc(JSON.parse(JSON.stringify(one.doc)) as ComicDoc, one.language);
/** The web's plan of a page's letters. */
function plansOf(one: (typeof all)[number]): LetterPlan[] {
  const doc = wordsOf(one);
  const page = doc.pages[0];
  const recorded = letteringAspect(doc, page);
  const aspect = Math.abs(Math.log(one.aspect / recorded)) <= 0.01 ? recorded : one.aspect;
  // A ruler of its own: the planner remembers what a ruler said, and the first drawing's had no faces yet.
  return planLettering(doc, page, aspect, (text, font) => measured(text, font));
}

/** The web's own renderer, over a sheet. */
function paintWeb(web: ReturnType<typeof sheet>, one: (typeof all)[number], width: number) {
  web.c.save();
  web.c.scale(width / 1000, width / 1000);
  if (one.page === 'cover') drawSvgNodes(web.c, coverTitleNodes(wordsOf(one), one.aspect, (text, font) => measured(text, font)), {});
  else drawLetterPlan(web.c, plansOf(one), { aspect: one.aspect, widthPx: one.shown });
  web.c.restore();
}

// ── Where the lines stand ─────────────────────────────────────────────────────

interface Size {
  aspect: number;
  widthPx: number;
}

/** The painted part of one balloon, caption or drawn word without its tail: left, top, right and bottom in the plan's units. */
function inkOf(plan: LetterPlan, size: Size): [number, number, number, number] {
  const ROOM = 300;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1000 + 2 * ROOM, Math.round(1000 / size.aspect) + 2 * ROOM];
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.translate(ROOM, ROOM);
  drawLetterPlan(c, [{ ...plan, geometry: { ...plan.geometry, tail: undefined, bubbles: [] }, linkTo: undefined }], size);
  const data = dataOf(canvas);
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] <= 24) continue;
    const x = ((i - 3) / 4) % canvas.width;
    const y = Math.floor((i - 3) / 4 / canvas.width);
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
  }
  return [left - ROOM, top - ROOM, right - ROOM, bottom - ROOM];
}

/** The plan drawn on a page `h` units high, its corner at `x` and `y`. */
interface Lettered {
  plans: LetterPlan[];
  size: Size;
  x: number;
  y: number;
  scale: number;
  h: number;
}
/**
 * How far each line reaches beyond the place the engine gives for it, in the plan's units: `over` the most on any side,
 * `loose` the most a place is larger on any side. A line without a place reaches beyond everything.
 */
function placesCompared(on: Lettered, lines: LinePlace[]) {
  const given = new Map(lines.map(([line, ...box]) => [line, box]));
  return on.plans.map((plan) => {
    const [x, y, w, h] = given.get(plan.lineId) ?? [NaN, NaN, NaN, NaN];
    const [left, top] = [(x * 1000 - on.x) / on.scale, (y * on.h - on.y) / on.scale];
    const ink = inkOf(plan, on.size);
    const out = [left - ink[0], top - ink[1], ink[2] - left - (w * 1000) / on.scale, ink[3] - top - (h * on.h) / on.scale];
    const isPlaced = out.every(Number.isFinite);
    return { line: plan.lineId, isOutlined: !!plan.geometry.body, over: isPlaced ? Math.max(...out) : 1e6, loose: isPlaced ? -Math.min(...out) : 0 };
  });
}

const ring = (c: CanvasRenderingContext2D, colour: string, boxes: LinePlace[]) => {
  c.strokeStyle = colour;
  c.lineWidth = 4;
  for (const [, x, y, w, h] of boxes) c.strokeRect(x * c.canvas.width, y * c.canvas.height, w * c.canvas.width, h * c.canvas.height);
};

type Texts = Extract<Command, { t: string }>[];
const textsOf = (list: Command[]): Texts => list.flatMap((c) => ('t' in c ? [c] : c.k === 'layer' ? textsOf(c.list) : []));
const faceOf = (t: Texts[number], size: number) => `${t.italic ? 'italic ' : ''}${t.weight} ${size}px ${stackOf(t.font)}`;
const loadFaces = async (list: Command[]) => {
  for (const t of textsOf(list)) await document.fonts.load(faceOf(t, 20), t.t);
};
const openIn = (answer: string) =>
  Letters.open(answer, (text, family, weight, italic, size) => measured(text, `${italic ? 'italic ' : ''}${weight} ${size}px ${stackOf(family)}`));
/** Pixels that differ, how far, and (asked for) the pictures. */
export async function compare(name: string, width: number, pictures: boolean) {
  const one = all.find((c) => c.name === name)!;
  const answer = JSON.stringify({ doc: one.doc });
  const drawTwice = () => {
    openIn(answer);
    const drawing = JSON.parse(Letters.letters(one.page, one.language, one.aspect, one.shown)) as { w: number; h: number; list: Command[]; lines: LinePlace[] };
    const mine = sheet(width, one.aspect);
    replay(mine.canvas, drawing.list, width / drawing.w, stackOf);

    const web = sheet(width, one.aspect);
    paintWeb(web, one, width);
    return { drawing, mine, web };
  };
  // The first drawing says which faces the page needs; the pictures count once all are there.
  await loadFaces(drawTwice().drawing.list);
  const { drawing, mine, web } = drawTwice();

  const [a, b, bare] = [web.canvas, mine.canvas, sheet(width, one.aspect).canvas].map(dataOf);
  const count = { differ: 0, far: 0, inked: 0, most: 0 };
  for (let i = 0; i < a.length; i += 4) {
    const by = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    if (by > 0) count.differ += 1;
    if (by > 16) count.far += 1;
    if (a[i] !== bare[i] || a[i + 1] !== bare[i + 1] || a[i + 2] !== bare[i + 2]) count.inked += 1;
    count.most = Math.max(count.most, by);
  }
  const kinds: Record<string, number> = {};
  const tally = (list: Command[]) => list.forEach((c) => { kinds[c.k] = (kinds[c.k] ?? 0) + 1; if (c.k === 'layer') tally(c.list); });
  tally(drawing.list);
  // Where Read to me's ring stands.
  if (pictures) ring(mine.c, '#00ffff', drawing.lines);
  return {
    name, pixels: a.length / 4, ...count, kinds, bytes: JSON.stringify(drawing).length,
    ...(pictures ? { web: web.canvas.toDataURL(), mine: mine.canvas.toDataURL() } : {})
  };
}

/** The places of a page's lines. After `compare`, which loads the typefaces. */
export function places(name: string) {
  const one = all.find((c) => c.name === name)!;
  openIn(JSON.stringify({ doc: one.doc }));
  const { h, lines } = JSON.parse(Letters.letters(one.page, one.language, one.aspect, one.shown)) as { h: number; lines: LinePlace[] };
  const plans = one.page === 'cover' ? [] : plansOf(one);
  return placesCompared({ plans, size: { aspect: one.aspect, widthPx: one.shown }, x: 0, y: 0, scale: 1, h }, lines);
}

/** The published answer and what the engine draws of it, for the app's tests. After `compare`, which loads the typefaces. */
export function answerOf(name: string) {
  const { doc, ...one } = all.find((c) => c.name === name)!;
  const answer = JSON.stringify({ doc });
  openIn(answer);
  return { ...one, answer, drawing: JSON.parse(Letters.letters(one.page, one.language, one.aspect, one.shown)) };
}

/** The web's picture of a page over one plain colour, for the app's painter to be compared with on a Mac. */
export function pictureOf(name: string) {
  const one = all.find((c) => c.name === name)!;
  const web = sheet(480, one.aspect, '#2a9d8f');
  paintWeb(web, one, 480);
  return web.canvas.toDataURL();
}

// ── Whole pages ───────────────────────────────────────────────────────────────

const wholes = wholePages();
/** What prove.mjs asks of each: how many of a page's pixels may be more than 16 of 255 off. */
export const wholeNames = wholes.map((one) => ({ name: one.name, limit: EDGES_DIFFER.has(one.name) ? 1 / 800 : 1 / 5_000 }));

type Made = Map<string, { source: HTMLImageElement; width: number; height: number }>;

/** For a file in the app's tests. */
const smaller = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/webp', 0.92);

/** The invented pictures, `scale` of their size, with fine detail everywhere: one that is off by a hair shows. */
async function inventedPictures(scale: number): Promise<Made> {
  return new Map(await Promise.all(Object.entries(PICTURES).map(async ([name, [w, h]], n) => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [w * scale, h * scale];
    const c = canvas.getContext('2d')!;
    c.scale(scale, scale);
    const hue = n * 50;
    const sky = c.createLinearGradient(0, 0, w, h);
    sky.addColorStop(0, `hsl(${hue} 60% 30%)`);
    sky.addColorStop(1, `hsl(${hue + 90} 70% 75%)`);
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i += 1) {
      c.fillStyle = `hsl(${(hue + i * 37) % 360} 70% 55%)`;
      c.beginPath();
      c.arc((i * 197) % w, (i * 331) % h, 12 + ((i * 7) % 50), 0, 2 * Math.PI);
      c.fill();
    }
    c.strokeStyle = '#ffffff';
    c.lineWidth = 3;
    c.beginPath();
    for (let x = 0; x < w; x += 64) { c.moveTo(x, 0); c.lineTo(x, h); }
    for (let y = 0; y < h; y += 64) { c.moveTo(0, y); c.lineTo(w, y); }
    c.stroke();
    // A file, as the web and the app have it: a browser makes a canvas smaller in another way.
    const source = new Image();
    source.src = scale < 1 ? smaller(canvas) : canvas.toDataURL();
    await source.decode();
    return [name, { source, width: canvas.width, height: canvas.height }] as const;
  })));
}
const pictures = inventedPictures(1);

const blank = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.imageSmoothingQuality = 'high';
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, width, height);
  return { canvas, c };
};

/**
 * The web's own page, `width` wide: its functions in the order of components/comicstudio/export/rasterize.ts, which itself
 * takes its size from a picture. Overlays on a page that is one drawing are the reader's SVG, where they mix with it.
 */
async function paintWhole(one: WholePage, made: Made, width: number): Promise<{ canvas: HTMLCanvasElement; lettered?: Lettered }> {
  const doc = localizeDoc(JSON.parse(JSON.stringify(one.doc)) as ComicDoc, one.language);
  const measure = (text: string, font: string) => measured(text, font);
  const k = width / 1000;
  if (one.page === 'cast' || one.page === 'previously') {
    const layout = plateLayout(doc, one.page, 0);
    const { canvas, c } = blank(width, Math.round(layout.height * k));
    c.scale(k, k);
    drawPlate(c, layout, null, made);
    return { canvas };
  }
  const page = doc.pages.find((p) => p.id === one.page)!;
  const composition = pageComposes(page) ? composePage(doc, page) : undefined;
  const isFramed = composition?.mode === 'panels';
  const recorded = letteringAspect(doc, page);
  const aspect = isFramed ? composition.aspect : one.aspect && Math.abs(Math.log(one.aspect / recorded)) > 0.01 ? one.aspect : recorded;
  const plate = platePage(doc, page, aspect, { measure });
  const h = (plate ? plate.h : 1000 / aspect) * k;
  const { canvas, c } = blank(width, Math.round(h));
  const live = plate
    ? { x: plate.live.x * width, y: plate.live.y * h, width: plate.live.w * width, height: plate.live.h * h }
    : { x: 0, y: 0, width, height: h };
  const nodes = (parts: PlateNode['part'][]) => {
    if (!plate) return;
    // As the reader's SVG does: in the page's own units, enlarged.
    c.save();
    c.scale(k, k);
    drawPlateNodes(c as unknown as PlateCanvas, plate, parts, 1, (d) => new Path2D(d));
    c.restore();
  };

  nodes(['paper']);
  c.save();
  c.translate(live.x, live.y);
  const drawing = page.render.asset?.path ?? '';
  if (!isFramed) c.drawImage(made.get(drawing)!.source, 0, 0, live.width, live.height);
  if (composition) {
    const resolve = { rasterUrl: drawing, urlForPath: (path: string) => path, widthPx: Math.round(live.width) };
    if (isFramed || plate) drawComposeScene(c, composeScene(doc, page, { composition, resolve }), live.width, live.height, { images: made });
    else c.drawImage(await overlaid(doc, page, drawing, made, width), 0, 0, live.width, live.height);
  }
  c.restore();
  let lettered: Lettered | undefined;
  if (doc.format.lettering === 'overlay') {
    const plans = planLettering(doc, plate ? withoutBandLines(page, plate.routed) : page, aspect, measure);
    c.save();
    c.translate(live.x, live.y);
    c.scale(live.width / 1000, live.width / 1000);
    const size = { aspect: live.width / live.height, widthPx: live.width };
    drawLetterPlan(c, plans, size);
    c.restore();
    lettered = { plans, size, x: live.x / k, y: live.y / k, scale: live.width / width, h: h / k };
  }
  nodes(['furniture', 'words']);
  return { canvas, lettered };
}

/** A page's drawing with its overlays, as the web's reader has them. */
async function overlaid(doc: ComicDoc, page: ComicDoc['pages'][number], drawing: string, made: Made, width: number): Promise<HTMLImageElement> {
  const data = new Map([...made].map(([name, one]) => [name, one.source.src]));
  const scene = composeScene(doc, page, { composition: composePage(doc, page), resolve: { rasterUrl: data.get(drawing), urlForPath: (path) => data.get(path) } });
  const under = { tag: 'image', attrs: { href: data.get(drawing)!, x: 0, y: 0, width: 1000, height: scene.H, preserveAspectRatio: 'none' } };
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${(width * scene.H) / 1000}" viewBox="0 0 1000 ${scene.H}">` +
    `${nodesToMarkup([under, ...composeSvgNodes(scene)])}</svg>`;
  const picture = new Image();
  picture.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await picture.decode();
  return picture;
}

interface Drawing {
  w: number;
  h: number;
  cannot?: string;
  panels: [string, number, number, number, number][];
  lines: LinePlace[];
  list: Command[];
}
/** What the engine draws of a page in a room as wide as `width` and without a bottom. */
const drawWhole = (one: WholePage, width: number): Drawing => {
  openIn(JSON.stringify({ doc: one.doc }));
  const drawing = JSON.parse(Letters.page(one.page, one.language, one.aspect, width, 1e6)) as Drawing;
  if (drawing.cannot) throw new Error(`${one.name}: ${drawing.cannot}`);
  return drawing;
};
/** A face the page needs may be named only once another is there to measure with. */
const loadWholeFaces = async (one: WholePage, width: number) => {
  for (let i = 0; i < 2; i += 1) await loadFaces(drawWhole(one, width).list);
};

export async function compareWhole(name: string, width: number, wanted: boolean) {
  const one = wholes.find((c) => c.name === name)!;
  await loadWholeFaces(one, width);
  const { canvas: web, lettered } = await paintWhole(one, await pictures, width);
  const drawing = drawWhole(one, width);
  const { canvas: mine, c } = blank(web.width, web.height);
  replay(mine, drawing.list, width / drawing.w, stackOf, await pictures);
  const [a, b] = [web, mine].map(dataOf);
  const count = { differ: 0, far: 0, most: 0 };
  for (let i = 0; i < a.length; i += 4) {
    const by = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    if (by > 0) count.differ += 1;
    if (by > 16) count.far += 1;
    count.most = Math.max(count.most, by);
  }
  const lines = lettered ? placesCompared(lettered, drawing.lines) : [];
  const sizes = { lines, width: web.width, height: web.height, asked: Math.round((drawing.h * width) / drawing.w) };
  if (!wanted) return { ...count, ...sizes };
  // Where Panel by panel and Read to me look.
  ring(c, '#ff00ff', drawing.panels);
  ring(c, '#00ffff', drawing.lines);
  return { ...count, ...sizes, web: web.toDataURL(), mine: mine.toDataURL() };
}

/** A page for the app's tests: the published answer, what the engine draws of it, and the web's picture of it. */
export async function wholeFixture(name: string) {
  const { doc, ...one } = wholes.find((c) => c.name === name)!;
  await loadWholeFaces({ doc, ...one }, 390);
  return {
    json: { ...one, answer: JSON.stringify({ doc }), room: [390, 1_000_000], drawing: drawWhole({ doc, ...one }, 390) },
    picture: smaller((await paintWhole({ doc, ...one }, await inventedPictures(1 / 4), 480)).canvas)
  };
}
/** The pictures those pages show, a quarter of their size. */
export const wholeFixturePictures = async () =>
  Object.fromEntries([...(await inventedPictures(1 / 4))].map(([name, one]) => [name.replace(/^.*\/|\.webp$/g, ''), one.source.src]));

Object.assign(window, { Proof: { names, compare, places, answerOf, pictureOf, wholeNames, compareWhole, wholeFixture, wholeFixturePictures } });
