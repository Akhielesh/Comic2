// The Guided View camera (reader.md §5): how far the reader zooms in on one panel and where it frames it. Pure, so the
// reader (components/comicstudio/immersive/guidedModel.ts re-exports it, BookStage moves it) and the phone proof
// (shared/comic/deviceProof.ts: how big a balloon's letters read on a phone with Guided View on) use one camera.

/** A rectangle in viewport px. */
export interface CameraRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Camera {
  /** Scale of the book wrapper (transform-origin 0 0). */
  s: number;
  tx: number;
  ty: number;
  /** The framed rectangle in viewport coordinates at scale 1. */
  rect: CameraRect;
}

/** The camera's default zoom cap. */
export const GUIDED_MAX_ZOOM = 4;
/** Room left around a framed panel (a share of its size on each side). */
export const GUIDED_PAD = 0.05;
/** How close Guided View comes to the panel being read: enough to read it, never so close the page is lost. */
export const FOLLOW_MAX_ZOOM = 2.2;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Camera for a panel box (page fractions). `page` is where the page box sits in the viewport at scale 1 (its fit
 * position). The framed rect is the panel expanded by `pad` and grown to the viewport aspect; the zoom is clamped to
 * 1..maxZoom, and the frame stays on the page whenever it fits (no empty margins when avoidable).
 */
export const cameraFor = (
  stop: { box: { x: number; y: number; w: number; h: number } },
  page: { x: number; y: number; w: number; h: number },
  vw: number,
  vh: number,
  opts: { pad?: number; maxZoom?: number } = {}
): Camera => {
  const pad = opts.pad ?? GUIDED_PAD;
  const maxZoom = opts.maxZoom ?? GUIDED_MAX_ZOOM;
  const outAspect = vw / Math.max(1, vh);
  const box = stop.box;
  let w = box.w * page.w * (1 + 2 * pad);
  let h = box.h * page.h * (1 + 2 * pad);
  if (w / Math.max(1e-6, h) > outAspect) h = w / outAspect;
  else w = h * outAspect;
  const cx = page.x + (box.x + box.w / 2) * page.w;
  const cy = page.y + (box.y + box.h / 2) * page.h;
  const s = clamp(vw / Math.max(1e-6, w), 1, maxZoom);
  const rw = vw / s;
  const rh = vh / s;
  let rx = cx - rw / 2;
  let ry = cy - rh / 2;
  if (rw <= page.w) rx = clamp(rx, page.x, page.x + page.w - rw);
  else rx = page.x + (page.w - rw) / 2;
  if (rh <= page.h) ry = clamp(ry, page.y, page.y + page.h - rh);
  else ry = page.y + (page.h - rh) / 2;
  return { s, tx: -rx * s, ty: -ry * s, rect: { x: rx, y: ry, w: rw, h: rh } };
};

/** Where a page of `aspect` (width / height) sits fit-contained in a vw × vh viewport. */
export const fitPageRect = (aspect: number, vw: number, vh: number): CameraRect => {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 2 / 3;
  const w = Math.min(vw, vh * a);
  const h = w / a;
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
};
