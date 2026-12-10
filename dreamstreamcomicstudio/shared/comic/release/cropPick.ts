// Crop suggestions (PUB-1): the strongest pictures in THIS book for a cover cut from a page or a link card. Pure,
// deterministic, $0. Candidates are the drawn panels (the page check's measured boxes, else its estimate, else the
// page), each cut to the target shape around its faces. A crop scores higher when it holds a face (the check's head
// and face boxes), is big (at least 600 px on its short side, else it is never offered), carries little lettering, and
// (when the caller can measure pixels) has detail. Near-duplicates are dropped (same page and mostly the same area, or
// a dHash within 12 bits when the caller hashes). Never from the last 20% of the pages: a release never spoils the end.

import type { Box, ComicDoc, Page } from '../doc.js';

export interface CropPick {
  pageId: string;
  /** Page number (1-based). */
  n: number;
  /** Panel number on the page (reading order), when the crop is a panel's. */
  panel?: number;
  /** The part of the page's drawing, 0..1 of the image. */
  box: Box;
  /** "Page 3, panel 2: Mira at the window". */
  label: string;
  /** Faces the crop holds. */
  faces: number;
  /** Short side in pixels of the drawn page. */
  shortPx: number;
  score: number;
}

export interface CropPickOptions {
  /** Width ÷ height of the crop (a 2:3 cover is 0.6667, the link card's picture 1.905). */
  aspect: number;
  /** How many to return (6 in the designer, 3 in the kids form). */
  count?: number;
  /** The smallest short side offered, in pixels of the drawn page (600). */
  minShortPx?: number;
  /** Optional detail measure (0..1: edge density and contrast) the client computes from pixels. */
  detail?: (pageId: string, box: Box) => number | undefined;
  /** Optional 16-hex dHash of a crop, for the near-duplicate check. */
  hash?: (pageId: string, box: Box) => string | undefined;
}

export const CROP_MIN_SHORT_PX = 600;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const area = (b: Box) => Math.max(0, b.w) * Math.max(0, b.h);
const inter = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};
const iou = (a: Box, b: Box) => {
  const i = inter(a, b);
  const u = area(a) + area(b) - i;
  return u > 0 ? i / u : 0;
};
const valid = (b: unknown): b is Box =>
  !!b && typeof b === 'object' && ['x', 'y', 'w', 'h'].every((k) => typeof (b as Record<string, unknown>)[k] === 'number' && Number.isFinite((b as Record<string, number>)[k])) && (b as Box).w > 0.02 && (b as Box).h > 0.02;

/** The pages a release may picture: those wholly before the last 20% (at least page 1), drawn. */
export const pictureablePages = (doc: Pick<ComicDoc, 'pages'>): Page[] => {
  const pages = [...doc.pages].sort((a, b) => a.n - b.n);
  const keep = Math.max(1, Math.floor(pages.length * 0.8 + 1e-9));
  return pages.slice(0, keep).filter((p) => !!p.render?.asset?.path && (p.render.status === 'ready' || p.render.status === 'stale'));
};

/** The drawn page's pixel size (its stored size, else the format's shape at 1536 wide). */
const pixelsOf = (page: Page, fallbackAspect: number): { w: number; h: number } => {
  const a = page.render.asset!;
  const w = typeof a.w === 'number' && a.w > 0 ? a.w : 1536;
  const h = typeof a.h === 'number' && a.h > 0 ? a.h : Math.round(w / (fallbackAspect > 0 ? fallbackAspect : 2 / 3));
  return { w, h };
};

/**
 * The largest box of `aspect` (pixel width ÷ height) inside `around` grown by 15%, centred on `focus` (the faces' centre)
 * when there is one, clamped inside the page. All in page-normalized units; `px` is the page's pixel size.
 */
export const fitCrop = (around: Box, aspect: number, px: { w: number; h: number }, focus?: { x: number; y: number }): Box => {
  const grow = 0.15;
  const g = { x: around.x - (around.w * grow) / 2, y: around.y - (around.h * grow) / 2, w: around.w * (1 + grow), h: around.h * (1 + grow) };
  const gx = clamp(g.x, 0, 1);
  const gy = clamp(g.y, 0, 1);
  const gw = Math.min(1 - gx, g.w - (gx - g.x));
  const gh = Math.min(1 - gy, g.h - (gy - g.y));
  // Normalized aspect: a box w × h (normalized) is (w·px.w) ÷ (h·px.h) in pixels.
  const want = aspect * (px.h / px.w);
  let w = gw;
  let h = w / want;
  if (h > gh) {
    h = gh;
    w = h * want;
  }
  const cx = focus ? clamp(focus.x, gx + w / 2, gx + gw - w / 2) : gx + gw / 2;
  const cy = focus ? clamp(focus.y, gy + h / 2, gy + gh - h / 2) : gy + gh / 2;
  return { x: r4(clamp(cx - w / 2, 0, 1 - w)), y: r4(clamp(cy - h / 2, 0, 1 - h)), w: r4(w), h: r4(h) };
};

const words = (s: string, max: number) => {
  const all = String(s || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  return all.length > max ? `${all.slice(0, max).join(' ')}…` : all.join(' ');
};

/** Where on a page its lettering sits (balloons, page-normalized; a balloon is about half as tall as wide). */
const letteringBoxes = (page: Page): Box[] =>
  (page.balloons || []).filter((b) => typeof b?.x === 'number' && typeof b?.y === 'number' && typeof b?.w === 'number').map((b) => ({ x: b.x, y: b.y, w: b.w, h: Math.max(0.04, b.w * 0.5) }));

/** Up to `count` crop suggestions, strongest first. */
export function cropPick(doc: Pick<ComicDoc, 'pages' | 'format'>, opts: CropPickOptions): CropPick[] {
  const count = opts.count ?? 6;
  const minShort = opts.minShortPx ?? CROP_MIN_SHORT_PX;
  const fmt = String(doc.format?.pageAspect || '2:3').split(':').map(Number);
  const pageAspect = fmt[0] > 0 && fmt[1] > 0 ? fmt[0] / fmt[1] : 2 / 3;
  const all: CropPick[] = [];
  for (const page of pictureablePages(doc)) {
    const px = pixelsOf(page, pageAspect);
    const qc = page.render.qc;
    const boxes = (qc?.drawnBoxes?.length ? qc.drawnBoxes : qc?.panelBoxes?.length ? qc.panelBoxes : [{ x: 0, y: 0, w: 1, h: 1 }]).filter(valid);
    const faces = [...(qc?.keepOut ?? []).filter((k) => k?.kind === 'face' && valid(k.box)).map((k) => k.box)];
    const heads = (qc?.heads ?? []).filter((h) => h?.head && Number.isFinite(h.head.x) && Number.isFinite(h.head.y));
    const lettering = letteringBoxes(page);
    boxes.forEach((panelBox, i) => {
      const inPanel = faces.filter((f) => inter(f, panelBox) > area(f) * 0.5);
      const headPts = heads.filter((h) => h.panel === i + 1).map((h) => h.head);
      const pts = [...inPanel.map((f) => ({ x: f.x + f.w / 2, y: f.y + f.h / 2 })), ...headPts];
      const focus = pts.length ? { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length } : undefined;
      const box = fitCrop(panelBox, opts.aspect, px, focus);
      const shortPx = Math.round(Math.min(box.w * px.w, box.h * px.h));
      if (shortPx < minShort) return;
      const held = inPanel.filter((f) => inter(f, box) >= area(f) * 0.8).length + headPts.filter((p) => p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h).length;
      const letteringShare = lettering.reduce((s, l) => s + inter(l, box), 0) / Math.max(1e-6, area(box));
      const detail = opts.detail?.(page.id, box);
      let score = 0;
      if (held > 0) score += 3 + Math.min(1, (held - 1) * 0.25);
      score += Math.min(1, shortPx / 1400);
      score -= Math.min(2, letteringShare * 4);
      if (typeof detail === 'number' && Number.isFinite(detail)) score += clamp(detail, 0, 1);
      const panel = page.panels[i];
      const action = panel?.action ? words(panel.action, 6) : '';
      all.push({
        pageId: page.id,
        n: page.n,
        ...(boxes.length > 1 || panel ? { panel: i + 1 } : {}),
        box,
        label: `Page ${page.n}${boxes.length > 1 ? `, panel ${i + 1}` : ''}${action ? `: ${action}` : ''}`,
        faces: held,
        shortPx,
        score: Math.round(score * 1000) / 1000
      });
    });
  }
  all.sort((a, b) => b.score - a.score || a.n - b.n || (a.panel ?? 0) - (b.panel ?? 0));
  const out: CropPick[] = [];
  const hashes: string[] = [];
  for (const c of all) {
    if (out.some((o) => o.pageId === c.pageId && iou(o.box, c.box) > 0.45)) continue;
    const h = opts.hash?.(c.pageId, c.box);
    if (h && hashes.some((x) => hammingBits(x, h) < 12)) continue;
    if (h) hashes.push(h);
    out.push(c);
    if (out.length >= count) break;
  }
  return out;
}

const hammingBits = (a: string, b: string): number => {
  if (a.length !== b.length) return 64;
  let bits = 0;
  for (let i = 0; i < a.length; i += 1) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      bits += x & 1;
      x >>= 1;
    }
  }
  return bits;
};

/** The picture a card shows when the person has not picked one: their pick, else the strongest crop, else none. */
export const cardCropOf = (doc: Pick<ComicDoc, 'pages' | 'format'>, picked: { pageId: string; box: Box } | undefined, aspect: number): { pageId: string; box: Box } | undefined => {
  if (picked && doc.pages.some((p) => p.id === picked.pageId && !!p.render?.asset?.path)) return picked;
  const best = cropPick(doc, { aspect, count: 1 })[0];
  return best ? { pageId: best.pageId, box: best.box } : undefined;
};

/** The largest box of `aspect` (pixel width ÷ height) inside `box`, centred (page-normalized; `px` is the page's size). */
export const innerAspectBox = (box: Box, aspect: number, px: { w: number; h: number }): Box => {
  const want = aspect * (px.h / px.w);
  let w = box.w;
  let h = w / want;
  if (h > box.h) {
    h = box.h;
    w = h * want;
  }
  return { x: r4(box.x + (box.w - w) / 2), y: r4(box.y + (box.h - h) / 2), w: r4(w), h: r4(h) };
};
