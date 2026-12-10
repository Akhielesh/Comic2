// How far a drawing reaches inside a frame shaped by hand (LAY-3; docs/features/page-compositions.md § Shape it by
// hand). Pure, at $0: the stored cut, frameAffine and upscaleOf (space.ts).
//
//   cropReach  — for a frame (as it is, or a candidate box while dragging): how much of the panel's picture it still
//                shows (keep), whether that "Fits the drawing" (keep ≥ RECROP_KEEP, the Layout sheet's own rule) or
//                "Needs a redraw to fit", whether the crop is enlarged past EDITOR_LIMITS.upscaleSoft ("May look soft"),
//                and the dotted outline the frame can grow to while it keeps fitting (page units).
//   extendBox  — "Redraw panel N to fit" (fix_panel 'extend'): the rectangle of the page's drawing the panel is drawn
//                again into, its cut grown around its middle to the frame's shape, inside the drawing and clear of every
//                other panel's cut. The fix pastes into exactly that rectangle and the panel's cut becomes it, so the
//                frame shows its whole picture again.

import { artModeOf, cutFor, type Box, type ComicDoc, type Page, type PanelFrame } from '../doc.js';
import { EDITOR_LIMITS } from '../limits.js';
import { RECROP_KEEP } from '../composition/cells.js';
import { assetSizeOf, formatAspectOf, frameAffine, rasterAspectOf, upscaleOf } from './space.js';

const r4 = (n: number) => Math.round(n * 10000) / 10000;
const roundBox = (b: Box): Box => ({ x: r4(b.x), y: r4(b.y), w: r4(b.w), h: r4(b.h) });
const usable = (b: Box | undefined): b is Box => !!b && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w > 0 && b.h > 0;

export interface CropReach {
  /** The share of the panel's picture the frame shows (1: all of it; the person's own zoom aside). */
  keep: number;
  /** keep ≥ RECROP_KEEP: "Fits the drawing"; else "Needs a redraw to fit". */
  fits: boolean;
  /** How much the picture is enlarged in the frame (undefined when a size is unknown). */
  upscale?: number;
  /** upscale > EDITOR_LIMITS.upscaleSoft: "May look soft". */
  soft: boolean;
  /** How far the frame can grow around its middle and keep fitting (page units, clipped to the page). */
  reach: Box;
}

/** Width / height of the picture a frame shows: its own source's, else the page drawing's. */
const sourceAspectOf = (doc: ComicDoc, page: Pick<Page, 'render'>, frame: PanelFrame): number | undefined => {
  if (frame.src?.path) {
    const size = assetSizeOf(doc, frame.src.path);
    return size ? size.w / size.h : undefined;
  }
  return rasterAspectOf(page.render);
};

/**
 * The drawing's reach for one panel's frame at `box` (default: its frame as it is). Null when the frame shows no
 * picture (an undrawn page, an empty frame) or the picture's shape is unknown: there is nothing honest to say.
 */
export function cropReach(doc: ComicDoc, page: Pick<Page, 'panels' | 'render'>, panelId: string, box?: Box): CropReach | null {
  const panel = page.panels.find((p) => p.id === panelId);
  if (!panel?.frame) return null;
  const dst = usable(box) ? box : panel.frame.box;
  if (!usable(dst)) return null;
  // The person's zoom is theirs: the fit is read at fit 1, as the Layout sheet's re-crop does (cells.ts recropKeep).
  const { fit: _fit, ...rest } = panel.frame;
  const frame: PanelFrame = { ...rest, box: dst };
  const aff = frameAffine(doc, page, { id: panel.id, frame });
  const srcAspect = sourceAspectOf(doc, page, frame);
  if (!aff || !srcAspect) return null;
  const keep = Math.round(((aff.src.w * aff.src.h) / Math.max(1e-9, aff.cut.w * aff.cut.h)) * 1000) / 1000;
  const shownPage = { ...page, panels: page.panels.map((p) => (p.id === panelId ? { ...p, frame: { ...p.frame!, box: dst } } : p)) };
  const upscale = upscaleOf(doc, shownPage, panelId);
  // The frame keeps at least K of its cut while its shape stays within K of the cut's: af ∈ [K·ac, ac / K].
  const book = formatAspectOf(doc);
  const ac = (aff.cut.w * srcAspect) / aff.cut.h;
  const maxW = (ac * dst.h) / (RECROP_KEEP * book);
  const maxH = (dst.w * book) / (RECROP_KEEP * ac);
  const cx = dst.x + dst.w / 2;
  const cy = dst.y + dst.h / 2;
  const x0 = Math.max(0, cx - maxW / 2);
  const y0 = Math.max(0, cy - maxH / 2);
  const reach = roundBox({ x: x0, y: y0, w: Math.min(1, cx + maxW / 2) - x0, h: Math.min(1, cy + maxH / 2) - y0 });
  return {
    keep,
    fits: keep >= RECROP_KEEP,
    ...(upscale !== undefined ? { upscale } : {}),
    soft: upscale !== undefined && upscale > EDITOR_LIMITS.upscaleSoft,
    reach
  };
}

export type ExtendBox = { ok: true; cut: Box; box: Box } | { ok: false; reason: string };

/** A frame showing this much of its picture already fits it: nothing to redraw. */
const FITS_ALREADY = 0.98;
/** Space kept between the grown rectangle and another panel's cut (image units). */
const CUT_GAP = 0.002;

/**
 * Where "Redraw panel N to fit" draws (fix_panel 'extend'): the panel's cut grown around its middle to its frame's
 * shape, inside the drawing and clear of the other panels' cuts (where there is too little room the other side gives
 * way, down to half the cut). Refused, in words, when the page is not in frames, the frame shows another picture, the
 * panel is locked, its picture already fits, or there is no room.
 */
export function extendBox(doc: ComicDoc, page: Page, panelId: string): ExtendBox {
  const no = (reason: string): ExtendBox => ({ ok: false, reason });
  const panel = page.panels.find((p) => p.id === panelId);
  if (!panel) return no('That panel is no longer on the page.');
  if (artModeOf(page) !== 'panels' || !panel.frame) return no(`Page ${page.n} is not shown in frames. Make its panels editable first (free).`);
  if (panel.frame.locked) return no(`Panel ${panel.n} is locked. Unlock it before redrawing it.`);
  if (panel.frame.src?.path) return no(`Panel ${panel.n} shows another picture. Use the page's own drawing in it first.`);
  const cut = cutFor(page, panel);
  const R = rasterAspectOf(page.render);
  if (!cut || !usable(cut.box) || !R) return no(`Panel ${panel.n} has no picture to redraw yet.`);
  const reach = cropReach(doc, page, panel.id);
  if (reach && reach.keep >= FITS_ALREADY) return no(`Panel ${panel.n} already fits its drawing. Nothing was drawn or charged.`);
  const c = cut.box;
  const f = panel.frame.box;
  const af = (f.w * formatAspectOf(doc)) / f.h;
  const ac = (c.w * R) / c.h;
  if (!(af > 0) || !Number.isFinite(af)) return no(`Panel ${panel.n} has no picture to redraw yet.`);
  const others = (page.render.cuts?.cuts ?? []).filter((o) => o !== cut && usable(o?.box)).map((o) => o.box);
  const overlapsSpan = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > 1e-6;
  const wide = af > ac;
  // Grow along one axis: the frame is wider than the cut (grow its width) or taller (grow its height).
  const [s0, s1, p0, p1] = wide ? [c.x, c.x + c.w, c.y, c.y + c.h] : [c.y, c.y + c.h, c.x, c.x + c.w];
  let lo = 0;
  let hi = 1;
  for (const o of others) {
    const [o0, o1, q0, q1] = wide ? [o.x, o.x + o.w, o.y, o.y + o.h] : [o.y, o.y + o.h, o.x, o.x + o.w];
    if (!overlapsSpan(p0, p1, q0, q1)) continue;
    if (overlapsSpan(s0, s1, o0, o1)) continue; // already overlapping this cut: not a wall the growth can respect
    if (o1 <= s0 + 1e-6) lo = Math.max(lo, o1 + CUT_GAP);
    else if (o0 >= s1 - 1e-6) hi = Math.min(hi, o0 - CUT_GAP);
  }
  const want = wide ? (af * c.h) / R : (c.w * R) / af;
  const room = hi - lo;
  const mid = (s0 + s1) / 2;
  let span = want;
  let cross = wide ? c.h : c.w;
  if (room < want) {
    span = room;
    cross = wide ? (span * R) / af : (span * af) / R;
    if (cross < (wide ? c.h : c.w) / 2) return no(`There is no room on the drawing to redraw panel ${panel.n} that ${wide ? 'wide' : 'tall'}. Make its frame a little ${wide ? 'narrower' : 'shorter'} first.`);
  }
  const start = Math.min(hi - span, Math.max(lo, mid - span / 2));
  const crossMid = (p0 + p1) / 2;
  const crossStart = crossMid - cross / 2;
  const box = wide ? { x: start, y: crossStart, w: span, h: cross } : { x: crossStart, y: start, w: cross, h: span };
  return { ok: true, cut: { ...c }, box: roundBox(box) };
}
