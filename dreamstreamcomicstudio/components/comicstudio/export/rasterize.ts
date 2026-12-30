// Raster export: one book slot — a page's art with its overlay lettering, the cover with its overlay
// title, or a software plate — flattened onto a canvas and encoded (PNG, or JPEG for PDFs).
//
// Lettering is drawn from the shared engine's LetterPlans (`planLettering`) through the canvas
// renderer in canvasDraw.ts, which draws the very node tree the board's SVG draws — same wrap, same
// outlines, same draw order — after the exact faces have loaded (fonts.ts). Images are fetched with
// CORS and no credentials (signed or public URLs allow it) so the canvas stays exportable; a
// cache-busted <img crossOrigin> load is the fallback.
//
// A page that composes (shown in its panel frames, or carrying overlays; shared/comic/panelize/compose.ts) is drawn from
// the page node tree (compose/pageNodes.ts → compose/composeCanvas.ts) — the tree the board and the print document draw
// — then lettered on top. Every other page takes exactly the old path (compose/legacyGolden.test.tsx). Its effect
// drawings are loaded first (ensureFxDrawings); its other pictures load a few at a time, overlays at the size they are
// drawn, and the all-languages ZIP keeps them for every language of the page (RasterOptions.pictures).
//
// A page design (LAY-4, page-compositions.md § Page designs) draws the page on its plate: the canvas takes the plate's
// shape, the paper goes first, the page (picture or frames, then its balloons) is drawn in the plate's live rect exactly
// as above, then the running head, page number and words band — the nodes the reader and the print document draw
// (shared/comic/composition/plate.ts). A comic without a design takes exactly the old path.

import type { ComicDoc, LineKind, Page } from '../../../shared/comic/doc';
import { letteringAspect, planLettering, type Measure } from '../../../shared/comic/lettering/layout';
import { fontString, resolveLetteringFont } from '../../../shared/comic/lettering/fonts';
import { coverLettered } from '../../../shared/comic/lettering/coverTitle';
import { dirOf } from '../../../shared/comic/languages';
import { composePage, pageComposes, type ComposePiece } from '../../../shared/comic/panelize/compose';
import { drawPlateNodes, platePage, PLATE_W, wearsPlate, withoutBandLines, type Plate, type PlateCanvas, type PlateNode } from '../../../shared/comic/composition/plate';
import { drawComposeScene, type ComposeImage } from '../compose/composeCanvas';
import { composeScene, ensureFxDrawings, fxDrawingsPending } from '../compose/pageNodes';
import { plateLayout, type PlateKind, type PlateLayout } from '../timeline/plates';
import { drawLetteringOnPage, drawSvgNodes, type LayerFactory, type PathFactory } from './canvasDraw';
import { coverTitleNodes } from './coverTitle';
import { CANCELLED, ExportError } from './errors';
import { prepareExportFonts, type ExportFonts } from './fonts';
import { drawPlate, type PlateArtImage } from './plateDraw';
import type { ExportSlot } from './sequence';

export { ExportError } from './errors';

/** Largest edge we will draw (canvas memory limits on mobile browsers). */
export const MAX_EXPORT_EDGE = 4096;
/** Default width of a software plate when no page sets the book's resolution. */
export const DEFAULT_PLATE_WIDTH = 1600;

export interface RasterOptions {
  /** Scale so the longest edge is this many px (default: the image's own size, capped). */
  longEdge?: number;
  signal?: AbortSignal;
  /** Output encoding (default PNG). JPEG keeps multi-page PDFs small. */
  mime?: 'image/png' | 'image/jpeg';
  /** JPEG quality 0–1 (default 0.9). */
  quality?: number;
  /** Measure prepared after the fonts loaded (batch exports prepare once; otherwise prepared here). */
  measure?: Measure;
  /** Width in px of a software plate (default: DEFAULT_PLATE_WIDTH). */
  plateWidth?: number;
  /**
   * Never draw an image or plate with a long edge above this (px), and never upscale to reach it.
   * The ZIP memory guard sets it when a big book would not fit in the device's memory (zipMemory.ts).
   */
  maxEdge?: number;
  /** Tests / special canvases. */
  makePath?: PathFactory;
  createLayer?: LayerFactory;
  /**
   * A storage path's URL, for the other pictures a composed page shows (another take or an image in a frame, an image
   * overlay). The PDF and the ZIP pass their `urlFor`. Without it such a page cannot be exported (a calm error). An
   * image overlay is asked with `widthPx`, the width in px the whole picture is drawn at on the canvas (a variant pick).
   */
  urlForPath?: (path: string, widthPx?: number) => string | undefined;
  /**
   * A composed page's other pictures, by URL, kept across calls: the all-languages ZIP draws a page once per language
   * and loads them once. Pictures loaded here are added to it and NOT released; the caller releases them.
   */
  pictures?: Map<string, LoadedImage>;
  /**
   * PUB-4 (print): draw only one layer of a page or cover. 'art': the picture (paper, frames, overlays), no words; 'letters':
   * only the words (balloons, captions, the cover title, a page design's furniture and words) on transparent paper, at
   * exactly the same size and place, so a print PDF can lay sharp PNG words over JPEG art. Absent: both, as always.
   */
  layer?: 'art' | 'letters';
}

/** Output canvas size for an image (keeps aspect; never above MAX_EXPORT_EDGE, nor above `maxEdge`). */
export const rasterSize = (naturalW: number, naturalH: number, longEdge?: number, maxEdge?: number): { width: number; height: number } => {
  const w = Math.max(1, naturalW || 1);
  const h = Math.max(1, naturalH || 1);
  const long = Math.max(w, h);
  const cap = maxEdge && maxEdge > 0 ? maxEdge : Infinity;
  const target = Math.min(MAX_EXPORT_EDGE, cap, longEdge && longEdge > 0 ? longEdge : long);
  const scale = target / long;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
};

/** Plate pixels use the book's trim ratio and honour the same long-edge cap as page images. */
export const plateRasterSize = (aspect: number, opts: Pick<RasterOptions, 'plateWidth' | 'longEdge' | 'maxEdge'> = {}) => {
  const width = Math.round(Math.min(MAX_EXPORT_EDGE, Math.max(200, opts.plateWidth ?? opts.longEdge ?? DEFAULT_PLATE_WIDTH)));
  const height = Math.round(width / aspect);
  const deviceCap = opts.maxEdge && opts.maxEdge > 0 ? Math.max(200, opts.maxEdge) : MAX_EXPORT_EDGE;
  const requestedCap = opts.longEdge && opts.longEdge > 0 ? opts.longEdge : MAX_EXPORT_EDGE;
  return rasterSize(width, height, undefined, Math.min(deviceCap, requestedCap));
};

/**
 * Canvas font shorthand for a line kind in a language — the face the lettering engine resolves for
 * the classic style (Comic Neue dialogue, Bangers SFX; the script's Noto face for Telugu, Hindi…).
 */
export const fontFor = (kind: LineKind, fontPx: number, lang = 'en'): string => {
  const r = resolveLetteringFont(kind === 'sfx' ? 'bangers' : 'comic-neue', kind, lang, { weight: kind === 'sfx' ? 400 : 700, italic: kind === 'whisper' });
  return fontString(r.fontId, fontPx, r.weight, r.italic);
};

/** Load the faces these docs letter with; resolves with a measure to plan with (never rejects). */
export const ensureLetteringFonts = (docs: ComicDoc | readonly ComicDoc[] = [], timeoutMs?: number): Promise<ExportFonts> =>
  prepareExportFonts(Array.isArray(docs) ? docs : [docs as ComicDoc], { timeoutMs });

export interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

const loadViaImg = (url: string, signal?: AbortSignal): Promise<LoadedImage> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const onAbort = () => reject(new ExportError(CANCELLED));
    signal?.addEventListener('abort', onAbort, { once: true });
    img.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => undefined });
    };
    img.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new ExportError('The image couldn’t be loaded for export — its link may have expired. Refresh the page and try again.'));
    };
    // A distinct URL so a cached non-CORS copy of the image can't taint the canvas.
    img.src = /^(data|blob):/i.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}cs_export=1`;
  });

/** Load an image for canvas drawing without tainting the canvas (no cookies, no credentials). */
export const loadExportImage = async (url: string, signal?: AbortSignal): Promise<LoadedImage> => {
  if (signal?.aborted) throw new ExportError(CANCELLED);
  if (typeof fetch === 'function' && !/^(data|blob):/i.test(url)) {
    let res: Response | null = null;
    try {
      res = await fetch(url, { mode: 'cors', credentials: 'omit', signal });
    } catch (err) {
      if (signal?.aborted) throw new ExportError(CANCELLED);
      // CORS/network failure: fall back to an <img crossOrigin> load below.
      void err;
    }
    if (res) {
      if (res.status === 400 || res.status === 403) throw new ExportError('The image link expired. Refresh the page and try again.');
      if (!res.ok) throw new ExportError(`The image couldn’t be downloaded (HTTP ${res.status}).`);
      const blob = await res.blob();
      // Library stickers are SVG files: createImageBitmap does not decode SVG everywhere, an <img> does.
      const svg = /svg/i.test(blob.type || '') || /\.svg(?:[?#]|$)/i.test(url);
      if (typeof createImageBitmap === 'function') {
        let bitmap: ImageBitmap | null = null;
        if (!svg) bitmap = await createImageBitmap(blob);
        else bitmap = await createImageBitmap(blob).catch(() => null);
        if (bitmap) {
          const b = bitmap;
          return { source: b, width: b.width, height: b.height, release: () => b.close?.() };
        }
      }
      const objectUrl = URL.createObjectURL(blob);
      try {
        const loaded = await loadViaImg(objectUrl, signal);
        return { ...loaded, release: () => URL.revokeObjectURL(objectUrl) };
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        throw err;
      }
    }
  }
  return loadViaImg(url, signal);
};

const encode = (canvas: HTMLCanvasElement, mime: 'image/png' | 'image/jpeg' = 'image/png', quality = 0.9): Promise<Blob> =>
  new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new ExportError('The browser couldn’t encode this page (it may be too large).'))),
        mime,
        mime === 'image/jpeg' ? quality : undefined
      );
    } catch (err) {
      reject(
        (err as Error)?.name === 'SecurityError'
          ? new ExportError('Your browser blocked reading this image for export. Use Print / PDF instead.')
          : new ExportError('The browser couldn’t encode this page as an image.')
      );
    }
  });

/** A white canvas of this size, tagged with the language (engines that read `lang` pick fallbacks by it). */
const makeCanvas = (width: number, height: number, lang?: string, transparent = false): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } => {
  if (typeof document === 'undefined') throw new ExportError('Exports run in the browser.');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  if (lang) {
    canvas.setAttribute('lang', lang);
    canvas.setAttribute('dir', dirOf(lang));
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ExportError('This browser can’t draw images for export.');
  if (lang && 'lang' in ctx) (ctx as CanvasRenderingContext2D & { lang: string }).lang = lang;
  if (!transparent) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
};

type Letter = (ctx: CanvasRenderingContext2D, width: number, height: number) => Promise<void> | void;

/** Draw an already-loaded image (plus optional lettering) and encode it. The image is not released. */
export async function rasterizeImage(image: Pick<LoadedImage, 'source' | 'width' | 'height'>, opts: RasterOptions = {}, letter?: Letter, lang?: string): Promise<Blob> {
  const { width, height } = rasterSize(image.width, image.height, opts.longEdge, opts.maxEdge);
  const { canvas, ctx } = makeCanvas(width, height, lang, opts.layer === 'letters');
  if (opts.layer !== 'letters') ctx.drawImage(image.source, 0, 0, width, height);
  if (letter && opts.layer !== 'art') await letter(ctx, width, height);
  if (opts.signal?.aborted) throw new ExportError(CANCELLED);
  return encode(canvas, opts.mime, opts.quality);
}

const withImage = async <T>(url: string, signal: AbortSignal | undefined, use: (image: LoadedImage) => Promise<T>): Promise<T> => {
  const image = await loadExportImage(url, signal);
  try {
    return await use(image);
  } finally {
    image.release();
  }
};

/** The aspect the lettering is planned at: the art's recorded size (as on the board) unless the file disagrees. */
export const pageAspectFor = (doc: ComicDoc, page: Page, width: number, height: number): number => {
  const recorded = letteringAspect(doc, page);
  const actual = width > 0 && height > 0 ? width / height : recorded;
  return Math.abs(Math.log(actual / recorded)) <= 0.01 ? recorded : actual;
};

const measureFor = async (doc: ComicDoc, opts: RasterOptions): Promise<Measure> => opts.measure ?? (await prepareExportFonts([doc])).measure;

/** Lettering for a page drawn over (0,0,width,height) — overlay comics only. */
export async function letterPage(ctx: CanvasRenderingContext2D, doc: ComicDoc, page: Page, width: number, height: number, opts: RasterOptions = {}): Promise<void> {
  if (doc.format.lettering !== 'overlay') return;
  const measure = await measureFor(doc, opts);
  const plans = planLettering(doc, page, pageAspectFor(doc, page, width, height), measure);
  drawLetteringOnPage(ctx, plans, { x: 0, y: 0, width, height }, { makePath: opts.makePath, createLayer: opts.createLayer });
}

// ── Page designs: the plate ─────────────────────────────────────────────────────────────────────────────────────────

/** Lettering for a page drawn over the box (on a plate: its live rect), without the lines the plate's band sets. */
const letterPageIn = async (ctx: CanvasRenderingContext2D, doc: ComicDoc, page: Page, box: { x: number; y: number; width: number; height: number }, opts: RasterOptions): Promise<void> => {
  if (doc.format.lettering !== 'overlay') return;
  const measure = await measureFor(doc, opts);
  const plans = planLettering(doc, page, pageAspectFor(doc, page, box.width, box.height), measure);
  drawLetteringOnPage(ctx, plans, box, { makePath: opts.makePath, createLayer: opts.createLayer });
};

/** The plate's nodes of these parts on a canvas `width` px wide. */
const drawPlateParts = (ctx: CanvasRenderingContext2D, plate: Plate, parts: readonly PlateNode['part'][], width: number, opts: RasterOptions) =>
  drawPlateNodes(ctx as unknown as PlateCanvas, plate, parts, width / PLATE_W, (d) => (opts.makePath ? opts.makePath(d) : new Path2D(d)));

/**
 * The canvas for a page on its plate, given the page as drawn at `artW` × `artH` px: the plate around it at the same
 * resolution (capped as every export is), the paper drawn, and where the page goes.
 */
const platedCanvas = (plate: Plate, artW: number, opts: RasterOptions, lang?: string) => {
  const full = artW / plate.live.w;
  const { width, height } = rasterSize(full, full / plate.aspect, opts.longEdge, opts.maxEdge);
  const { canvas, ctx } = makeCanvas(width, height, lang, opts.layer === 'letters');
  if (opts.layer !== 'letters') drawPlateParts(ctx, plate, ['paper'], width, opts);
  const live = { x: plate.live.x * width, y: plate.live.y * height, width: plate.live.w * width, height: plate.live.h * height };
  return { canvas, ctx, width, live };
};

/** A page that does not compose, on its plate: paper, the picture in the live rect, its balloons, furniture, words. */
async function rasterizePlatedImage(doc: ComicDoc, page: Page, image: Raster, opts: RasterOptions, lang?: string): Promise<Blob> {
  const measure = await measureFor(doc, opts);
  const plate = platePage(doc, page, pageAspectFor(doc, page, image.width, image.height), { measure });
  if (!plate) return rasterizeImage(image, opts, (ctx, w, h) => letterPage(ctx, doc, page, w, h, opts), lang);
  const { canvas, ctx, width, live } = platedCanvas(plate, image.width, opts, lang);
  if (opts.layer !== 'letters') ctx.drawImage(image.source, live.x, live.y, live.width, live.height);
  if (opts.layer !== 'art') {
    await letterPageIn(ctx, doc, withoutBandLines(page, plate.routed), live, { ...opts, measure });
    drawPlateParts(ctx, plate, ['furniture', 'words'], width, opts);
  }
  if (opts.signal?.aborted) throw new ExportError(CANCELLED);
  return encode(canvas, opts.mime, opts.quality);
}

/** The cover's software lettering over (0,0,width,height): a textless cover's title, any cover's kicker, badge and byline. */
export async function letterCover(ctx: CanvasRenderingContext2D, doc: ComicDoc, width: number, height: number, opts: RasterOptions = {}): Promise<void> {
  if (!coverLettered(doc.cover)) return;
  const measure = await measureFor(doc, opts);
  const nodes = coverTitleNodes(doc, width / height, measure);
  if (!nodes.length) return;
  ctx.save();
  ctx.scale(width / 1000, width / 1000);
  drawSvgNodes(ctx, nodes, { makePath: opts.makePath, createLayer: opts.createLayer });
  ctx.restore();
}

// ── Composed pages (frames, overlays) ───────────────────────────────────────────────────────────────────────────

/** Long edge of a composed page when no picture tells its resolution. */
const COMPOSED_FALLBACK_WIDTH = DEFAULT_PLATE_WIDTH;
const PICTURE_FAILED = 'A picture on this page couldn’t be loaded for export — its link may have expired. Refresh the page and try again.';
/** A picture's link is still being signed (no URL yet): nothing to reload, it arrives on its own. */
const pictureNotReady = (n: number) => `A picture on page ${n} isn’t ready to export yet. Try again in a moment.`;
/** At most this many of a page's pictures load at once. */
export const PICTURE_LOADS = 3;

type Raster = Pick<LoadedImage, 'source' | 'width' | 'height'>;

/**
 * Load these pictures into `into`, PICTURE_LOADS at a time. A picture already in `cache` is reused; one loaded here goes
 * into `cache` when there is one (its owner releases it), else into `owned` (released by the caller). The first failure
 * stops new loads, waits for those in flight, and throws a calm error.
 */
const loadPictures = async (urls: readonly string[], into: Map<string, ComposeImage>, owned: LoadedImage[], cache: Map<string, LoadedImage> | undefined, signal?: AbortSignal): Promise<void> => {
  const queue: string[] = [];
  for (const url of urls) {
    if (into.has(url) || queue.includes(url)) continue;
    const kept = cache?.get(url);
    if (kept) into.set(url, kept);
    else queue.push(url);
  }
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < queue.length) {
      const url = queue[next++];
      try {
        const image = await loadExportImage(url, signal);
        if (cache) cache.set(url, image);
        else owned.push(image);
        into.set(url, image);
      } catch {
        failed = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PICTURE_LOADS, queue.length) }, worker));
  if (failed) throw new ExportError(signal?.aborted ? CANCELLED : PICTURE_FAILED);
};

/**
 * A page that composes, flattened: page mode draws the drawing whole (as before) and the overlays over it; panels
 * mode draws the paper and the frames at the book's aspect (the drawing's width sets the resolution, else the widest
 * picture the frames show), then the overlays; then the lettering. `raster` is the page's drawing, by URL and (when
 * already loaded) as an image. The effect drawings load first: a page is never exported with its effects missing.
 */
async function rasterizeComposedPage(doc: ComicDoc, page: Page, raster: { url?: string; image?: Raster }, opts: RasterOptions, lang?: string): Promise<Blob> {
  await ensureFxDrawings(page);
  if (fxDrawingsPending(page)) throw new ExportError(`The effects on page ${page.n} couldn’t be drawn yet. Try again in a moment.`);
  const composition = composePage(doc, page);
  const aspect = composition.aspect > 0 ? composition.aspect : 2 / 3;
  const drawingPath = page.render?.asset?.path;
  const shown = composition.pieces.filter((p): p is ComposePiece & { path: string } => !p.empty && !!p.src && !!p.path);
  const showsDrawing = (p: ComposePiece) => p.raster || p.path === drawingPath;
  const needsDrawing = composition.mode === 'page' || shown.some(showsDrawing);
  const images = new Map<string, ComposeImage>();
  const owned: LoadedImage[] = [];
  try {
    let drawing: Raster | undefined = raster.image;
    if (needsDrawing && !drawing) {
      if (!raster.url) throw new ExportError(`Page ${page.n} has no image to export.`);
      const own = await loadExportImage(raster.url, opts.signal);
      owned.push(own);
      drawing = own;
    }
    if (needsDrawing && drawing && raster.url) images.set(raster.url, drawing);
    let width: number;
    let height: number;
    if (composition.mode === 'page') {
      ({ width, height } = rasterSize(drawing!.width, drawing!.height, opts.longEdge, opts.maxEdge));
    } else {
      // The frames are laid out on the book's aspect; the drawing's width sets the resolution, else the widest picture
      // the frames show (loaded first, at full size, as the frames ask for them).
      let base = needsDrawing ? drawing!.width : 0;
      if (!base) {
        const frameUrls = shown.filter((p) => !showsDrawing(p)).map((p) => opts.urlForPath?.(p.path));
        if (frameUrls.some((u) => !u)) throw new ExportError(pictureNotReady(page.n));
        await loadPictures(frameUrls as string[], images, owned, opts.pictures, opts.signal);
        base = Math.max(0, ...(frameUrls as string[]).map((u) => images.get(u)?.width ?? 0));
      }
      ({ width, height } = rasterSize(base || COMPOSED_FALLBACK_WIDTH, (base || COMPOSED_FALLBACK_WIDTH) / aspect, opts.longEdge, opts.maxEdge));
    }
    // A page design or page numbers: the page is drawn in its plate's live rect (sized to the same resolution, capped).
    const measure = wearsPlate(doc) ? await measureFor(doc, opts) : undefined;
    const plate = measure ? platePage(doc, page, width / height, { measure }) : null;
    const plated = plate ? platedCanvas(plate, width, opts, lang) : null;
    if (plated) ({ width, height } = plated.live);
    // Overlay pictures are asked for at the size they are drawn on this canvas.
    const scene = composeScene(doc, page, { composition, resolve: { rasterUrl: raster.url, urlForPath: opts.urlForPath, widthPx: Math.round(width) } });
    if (scene.missing.length) throw new ExportError(pictureNotReady(page.n));
    await loadPictures(scene.urls, images, owned, opts.pictures, opts.signal);
    if (plate && plated) {
      const { ctx, live } = plated;
      if (opts.layer !== 'letters') {
        ctx.save();
        ctx.translate(live.x, live.y);
        if (scene.mode === 'page') ctx.drawImage(drawing!.source, 0, 0, width, height);
        drawComposeScene(ctx, scene, width, height, { images, makePath: opts.makePath, createLayer: opts.createLayer });
        ctx.restore();
      }
      if (opts.layer !== 'art') {
        await letterPageIn(ctx, doc, withoutBandLines(page, plate.routed), live, { ...opts, measure });
        drawPlateParts(ctx, plate, ['furniture', 'words'], plated.width, opts);
      }
      if (opts.signal?.aborted) throw new ExportError(CANCELLED);
      return await encode(plated.canvas, opts.mime, opts.quality);
    }
    const { canvas, ctx } = makeCanvas(width, height, lang, opts.layer === 'letters');
    if (opts.layer !== 'letters') {
      if (scene.mode === 'page') ctx.drawImage(drawing!.source, 0, 0, width, height);
      drawComposeScene(ctx, scene, width, height, { images, makePath: opts.makePath, createLayer: opts.createLayer });
    }
    if (opts.layer !== 'art') await letterPage(ctx, doc, page, width, height, opts);
    if (opts.signal?.aborted) throw new ExportError(CANCELLED);
    return await encode(canvas, opts.mime, opts.quality);
  } catch (err) {
    if (opts.signal?.aborted) throw new ExportError(CANCELLED);
    throw err;
  } finally {
    owned.forEach((l) => l.release());
  }
}

/**
 * A composed page's picture URLs from an export's `urlFor` (RasterOptions.urlForPath): an overlay's width goes along as
 * `{ width }`, which the studio's urlFor turns into a variant pick (other urlFors ignore it).
 */
export const pathUrlFor =
  (urlFor: (asset: string) => string | undefined) =>
  (path: string, widthPx?: number): string | undefined =>
    widthPx && widthPx > 0 ? (urlFor as (asset: string, o?: { width?: number }) => string | undefined)(path, { width: widthPx }) : urlFor(path);

/** A page's art with its overlay lettering (composed when it has frames or overlays). */
export const renderPageToBlob = (doc: ComicDoc, page: Page, imageUrl: string, opts: RasterOptions = {}): Promise<Blob> =>
  pageComposes(page)
    ? rasterizeComposedPage(doc, page, { url: imageUrl }, opts, doc.format.language)
    : wearsPlate(doc)
      ? withImage(imageUrl, opts.signal, (image) => rasterizePlatedImage(doc, page, image, opts, doc.format.language))
      : withImage(imageUrl, opts.signal, (image) => rasterizeImage(image, opts, (ctx, w, h) => letterPage(ctx, doc, page, w, h, opts), doc.format.language));

/** The cover art; a textless cover gets its overlay title (localized doc ⇒ that language's title). */
export const renderCoverToBlob = (doc: ComicDoc, imageUrl: string, opts: RasterOptions = {}): Promise<Blob> =>
  withImage(imageUrl, opts.signal, (image) => rasterizeImage(image, opts, (ctx, w, h) => letterCover(ctx, doc, w, h, opts), doc.format.language));

/** A plain image as is. */
export const renderImageToBlob = (imageUrl: string, opts: RasterOptions = {}): Promise<Blob> => withImage(imageUrl, opts.signal, (image) => rasterizeImage(image, opts));

/**
 * A software plate (title page, Meet the cast, "The End", back cover) at `plateWidth` px. The back cover's art
 * vignette is the cover image: pass it loaded (`art`) or by URL (`artUrl`); if it can't be loaded the
 * frame keeps its calm placeholder — a plate never fails because of its vignette.
 */
export async function renderPlateToBlob(
  doc: ComicDoc,
  kind: PlateKind,
  opts: RasterOptions & { art?: PlateArtImage | null; artUrl?: string; figureUrls?: Record<string, string>; part?: number } = {}
): Promise<Blob> {
  return renderPlateLayoutToBlob(doc, plateLayout(doc, kind, opts.part ?? 0), opts);
}

/** A plate already laid out (a book plate, or a collection's own: plates.ts setPlateLayout) at `plateWidth` px. */
export async function renderPlateLayoutToBlob(
  doc: ComicDoc,
  layout: PlateLayout,
  opts: RasterOptions & { art?: PlateArtImage | null; artUrl?: string; figureUrls?: Record<string, string> } = {}
): Promise<Blob> {
  const { width, height } = plateRasterSize(layout.width / layout.height, opts);
  let art: PlateArtImage | null | undefined = opts.art;
  let loaded: LoadedImage | null = null;
  // Meet the cast: each figure's sheet, loaded once; one that can't be loaded keeps its calm frame.
  const figures = new Map<string, LoadedImage | null>();
  for (const f of layout.figures ?? []) {
    const url = opts.figureUrls?.[f.path];
    if (!url || figures.has(f.path)) continue;
    figures.set(
      f.path,
      await loadExportImage(url, opts.signal).catch(() => {
        if (opts.signal?.aborted) throw new ExportError(CANCELLED);
        return null;
      })
    );
  }
  if (art === undefined && layout.art && opts.artUrl) {
    try {
      loaded = await loadExportImage(opts.artUrl, opts.signal);
      art = loaded;
    } catch (err) {
      if (opts.signal?.aborted) throw new ExportError(CANCELLED);
      art = null;
    }
  }
  try {
    const { canvas, ctx } = makeCanvas(width, height, doc.format.language);
    ctx.save();
    ctx.scale(width / layout.width, width / layout.width);
    drawPlate(ctx, layout, art, figures);
    ctx.restore();
    if (opts.signal?.aborted) throw new ExportError(CANCELLED);
    return await encode(canvas, opts.mime, opts.quality);
  } finally {
    loaded?.release();
    for (const f of figures.values()) f?.release();
  }
}

/** Render one export slot of a (localized) doc. `image` reuses an art image already loaded. */
export async function renderSlotToBlob(
  doc: ComicDoc,
  slot: ExportSlot,
  opts: RasterOptions & { image?: Pick<LoadedImage, 'source' | 'width' | 'height'>; coverUrl?: string; coverArt?: PlateArtImage | null } = {}
): Promise<Blob> {
  if (slot.plate) return renderPlateToBlob(doc, slot.plate, { ...opts, art: opts.coverArt, artUrl: opts.coverUrl, figureUrls: slot.figureUrls, ...(slot.part ? { part: slot.part } : {}) });
  const lang = doc.format.language;
  // The slot may come from another language's copy of the book: letter THIS doc's page.
  const page = slot.page ? (doc.pages.find((p) => p.id === slot.page!.id) ?? slot.page) : undefined;
  if (slot.kind !== 'cover' && page && pageComposes(page)) return rasterizeComposedPage(doc, page, { url: slot.url, image: opts.image }, opts, lang);
  // A plain page on its plate (a page design, a page number), as renderPageToBlob draws it: ZIP and GIF come this way.
  if (slot.kind !== 'cover' && page && wearsPlate(doc)) {
    if (opts.image) return rasterizePlatedImage(doc, page, opts.image, opts, lang);
    if (!slot.url) throw new ExportError(`${slot.label} has no image to export.`);
    return withImage(slot.url, opts.signal, (image) => rasterizePlatedImage(doc, page, image, opts, lang));
  }
  const letter: Letter | undefined =
    slot.kind === 'cover'
      ? (ctx, w, h) => letterCover(ctx, doc, w, h, opts)
      : page
        ? (ctx, w, h) => letterPage(ctx, doc, page, w, h, opts)
        : undefined;
  if (opts.image) return rasterizeImage(opts.image, opts, letter, lang);
  if (!slot.url) throw new ExportError(`${slot.label} has no image to export.`);
  return withImage(slot.url, opts.signal, (image) => rasterizeImage(image, opts, letter, lang));
}
