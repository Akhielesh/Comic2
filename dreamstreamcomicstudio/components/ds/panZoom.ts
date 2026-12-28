/**
 * The maths behind the Lightbox's zoom: pure, so it can be tested without a browser.
 *
 * Every point is measured from the CENTRE of the stage in CSS px, and the picture is drawn with
 * `translate(x, y) scale(scale)` about its own centre. A point `p` on the stage therefore shows the picture's
 * point `(p - offset) / scale`, and keeping that value constant is what holds a detail under the cursor.
 */

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
/** How the picture sits: 1 is "fits the stage". */
export interface ZoomView extends Point {
  scale: number;
}

export const FIT_VIEW: Readonly<ZoomView> = Object.freeze({ scale: 1, x: 0, y: 0 });
/** One press of + or -, and what a double tap goes to. */
export const ZOOM_STEP = 1.5;
export const DOUBLE_TAP_SCALE = 2;
/** Every picture can reach this; a large one goes further, until each of its own pixels covers two on screen. */
export const MIN_MAX_SCALE = 4;
export const HARD_MAX_SCALE = 12;
/** A small picture is never blown up past twice its own size just to fill the stage. */
export const MAX_UPSCALE = 2;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const usable = (s: Size | null | undefined): s is Size => !!s && s.width > 0 && s.height > 0;

/** The size a picture is drawn at when it fits the stage (letterboxed, and never blown up past MAX_UPSCALE). */
export function fitInside(stage: Size, picture: Size | null | undefined): Size {
  if (!usable(stage) || !usable(picture)) return { width: Math.max(0, stage.width), height: Math.max(0, stage.height) };
  const k = Math.min(stage.width / picture.width, stage.height / picture.height, MAX_UPSCALE);
  return { width: picture.width * k, height: picture.height * k };
}

/** How far this picture may be zoomed. */
export function maxScaleFor(stage: Size, picture: Size | null | undefined): number {
  if (!usable(stage) || !usable(picture)) return MIN_MAX_SCALE;
  return clamp((picture.width * 2) / fitInside(stage, picture).width, MIN_MAX_SCALE, HARD_MAX_SCALE);
}

/**
 * Keeps the picture on the stage: however far it is moved, it still covers the box it had when it fitted. A looser
 * limit would let it be lost; a tighter one (centred until it is wider than the stage) would pull the detail out from
 * under the cursor. At fit there is no room at all, so zooming out always ends centred.
 */
export function clampView(view: ZoomView, stage: Size, picture: Size | null | undefined): ZoomView {
  const fitted = fitInside(stage, picture);
  const roomX = Math.max(0, (fitted.width * (view.scale - 1)) / 2);
  const roomY = Math.max(0, (fitted.height * (view.scale - 1)) / 2);
  // `+ 0` turns a -0 into 0, so a view that fits compares equal to FIT_VIEW.
  return { scale: view.scale, x: clamp(view.x, -roomX, roomX) + 0, y: clamp(view.y, -roomY, roomY) + 0 };
}

/** Zooms to `scale` with the picture's detail under `from` ending under `to` (the same point for a wheel). */
export function zoomAbout(view: ZoomView, scale: number, from: Point, to: Point = from): ZoomView {
  const k = scale / view.scale;
  return { scale, x: to.x - (from.x - view.x) * k, y: to.y - (from.y - view.y) * k };
}

/** A zoom to `scale` at `point`, held to the picture's limits and edges. */
export function zoomAt(view: ZoomView, scale: number, point: Point, stage: Size, picture: Size | null | undefined): ZoomView {
  const next = clamp(scale, 1, maxScaleFor(stage, picture));
  return clampView(zoomAbout(view, next, point), stage, picture);
}

/** What one wheel event multiplies the zoom by. A trackpad pinch arrives as a wheel with ctrl held and small steps. */
export function wheelFactor(e: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
  return Math.exp(-clamp(px, -240, 240) * (e.ctrlKey ? 0.01 : 0.002));
}
