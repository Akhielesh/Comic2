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
  /**
   * How far the frame can grow and keep fitting (page units, clipped to the page): along each axis from its held side
   * (`hold`), else around its middle. Along an axis the frame stays inside it exactly while `fits` holds.
   */
  reach: Box;
}

/** The sides a gesture holds still on each axis: 'start' (left / top) or 'end' (right / bottom); none: both moved. */
export interface ReachHold {
  x?: 'start' | 'end';
  y?: 'start' | 'end';
}

/**
 * Which sides a frame kept between `from` (as stored) and `to` (as the gesture leaves it): a line dragged below a panel
 * holds its top, a corner holds the opposite corner. An axis where both sides moved (or neither) is left free.
 */
export function reachHoldOf(from: Box, to: Box): ReachHold {
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-4;
  const side = (s0: number, e0: number, s1: number, e1: number): 'start' | 'end' | undefined => {
    const keepS = same(s0, s1);
    const keepE = same(e0, e1);
    return keepS && !keepE ? 'start' : keepE && !keepS ? 'end' : undefined;
  };
  const x = side(from.x, from.x + from.w, to.x, to.x + to.w);
  const y = side(from.y, from.y + from.h, to.y, to.y + to.h);
  return { ...(x ? { x } : {}), ...(y ? { y } : {}) };
}

/** One axis of the reach: from the held side, or around the middle; clipped to the page. */
const reachSpan = (s: number, len: number, max: number, hold: 'start' | 'end' | undefined): [number, number] => {
  const [a, b] = hold === 'start' ? [s, s + max] : hold === 'end' ? [s + len - max, s + len] : [s + len / 2 - max / 2, s + len / 2 + max / 2];
  return [Math.max(0, a), Math.min(1, b)];
};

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
 * `hold`: the sides a gesture holds still (reachHoldOf), so the outline grows from the side that moves.
 */
export function cropReach(doc: ComicDoc, page: Pick<Page, 'panels' | 'render'>, panelId: string, box?: Box, hold: ReachHold = {}): CropReach | null {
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
  // The frame keeps at least K of its cut while its shape stays within K of the cut's: af ∈ [K·ac, ac / K]. Read at the
  // frame's own size (the width it may reach at its height, the height at its width), so the frame lies inside the
  // outline exactly while it fits: the outline and the fit word never disagree.
  const book = formatAspectOf(doc);
  const ac = (aff.cut.w * srcAspect) / aff.cut.h;
  const maxW = (ac * dst.h) / (RECROP_KEEP * book);
  const maxH = (dst.w * book) / (RECROP_KEEP * ac);
  const [x0, x1] = reachSpan(dst.x, dst.w, maxW, hold.x);
  const [y0, y1] = reachSpan(dst.y, dst.h, maxH, hold.y);
  const reach = roundBox({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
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
