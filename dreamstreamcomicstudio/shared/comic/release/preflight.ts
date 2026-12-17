// Print & keep (PUB-4): the preflight. Before a print-shop PDF is made, each page says how it will print, in words:
//   - resolution: dpi = the page's pixels / the trim's inches; ≥ 300 "Sharp", 200-299 "Good", < 200 "May look soft",
//     with the largest smaller trim that reaches Good ("May look soft · try Digest");
//   - lettering: a balloon or caption that leaves the 0.25 in safe area says "Move this caption in from the edge".
// One truth line sums it up above Download ("Print: Good at Digest size · RGB colour, ask your printer to convert").
// Pure: the page facts (pixels, shape, where the words sit) come from `pagePrintFacts`, which plans the lettering with the
// estimate measure, so the same answer comes out on the server, in tests and on any device.

import type { Box, ComicDoc, Page } from '../doc.js';
import { estimateMeasure, letteringAspect, planLettering } from '../lettering/layout.js';
import { platePage } from '../composition/plate.js';
import { artDpi, fitArt, PRINT_TRIMS, SAFE_IN, TRIM_SPECS, type PrintTrim } from './print.js';

export type PrintQuality = 'sharp' | 'good' | 'soft';

export const SHARP_DPI = 300;
export const GOOD_DPI = 200;

export const qualityOf = (dpi: number): PrintQuality => (dpi >= SHARP_DPI ? 'sharp' : dpi >= GOOD_DPI ? 'good' : 'soft');

export const QUALITY_WORD: Readonly<Record<PrintQuality, string>> = Object.freeze({ sharp: 'Sharp', good: 'Good', soft: 'May look soft' });

export const EDGE_WORD = 'Move this caption in from the edge';

/** What the preflight needs to know about one printed page. */
export interface PagePrintFacts {
  /** The page's number in the book (its label: "Page 3"). */
  n: number;
  /** The printed page's width in pixels (the art, or the art on its page-design plate). */
  pxW: number;
  /** The printed page's shape (width / height). */
  aspect: number;
  /** The lettering's boxes, 0..1 of the printed page. */
  boxes: Box[];
  /** Where the art sits on the printed page (0..1), when it prints on a page-design plate (paper and margins round it). */
  live?: Box;
}

/** The page as it prints: its pixels, its shape and where its words sit (overlay lettering only; in-art words are art). */
export function pagePrintFacts(doc: ComicDoc, page: Page): PagePrintFacts | null {
  const asset = page.render?.asset;
  if (!asset?.path) return null;
  const artAspect = asset.w && asset.h ? asset.w / asset.h : letteringAspect(doc, page);
  const pxArt = asset.w && asset.w > 0 ? asset.w : 0;
  const plate = platePage(doc, page, artAspect, { measure: estimateMeasure });
  const live: Box = plate ? plate.live : { x: 0, y: 0, w: 1, h: 1 };
  const aspect = plate ? plate.aspect : artAspect;
  const pxW = plate && live.w > 0 ? Math.round(pxArt / live.w) : pxArt;
  const boxes: Box[] = [];
  if (doc.format?.lettering === 'overlay') {
    const routed = new Set(plate?.routed ?? []);
    const H = 1000 / artAspect;
    for (const p of planLettering(doc, page, artAspect, estimateMeasure)) {
      if (routed.has(p.lineId)) continue;
      const bx = { x: (p.x - p.pad.x) / 1000, y: (p.y - p.pad.y) / H, w: (p.w + 2 * p.pad.x) / 1000, h: (p.h + 2 * p.pad.y) / H };
      boxes.push({ x: live.x + bx.x * live.w, y: live.y + bx.y * live.h, w: bx.w * live.w, h: bx.h * live.h });
    }
  }
  return { n: page.n, pxW, aspect, boxes, ...(plate ? { live: { ...live } } : {}) };
}

export interface PreflightRow {
  n: number;
  dpi: number;
  quality: PrintQuality;
  /** "Sharp", "Good", "May look soft · try Digest". */
  label: string;
  /** A smaller trim at which this page prints Good or better (only on a soft page). */
  suggest?: PrintTrim;
  /** Lettering boxes outside the safe area. */
  edge: number;
}

/** Trims from the smallest to the largest page (by width). */
const BY_WIDTH = [...PRINT_TRIMS].sort((a, b) => TRIM_SPECS[a].w - TRIM_SPECS[b].w);

const dpiAt = (f: Pick<PagePrintFacts, 'pxW' | 'aspect'>, trim: PrintTrim) => artDpi(f.pxW, fitArt(f.aspect, trim), trim);

/** The largest trim narrower than `trim` where this page reaches Good. */
const smallerTrimFor = (f: Pick<PagePrintFacts, 'pxW' | 'aspect'>, trim: PrintTrim): PrintTrim | undefined =>
  [...BY_WIDTH].reverse().find((t) => TRIM_SPECS[t].w < TRIM_SPECS[trim].w && dpiAt(f, t) >= GOOD_DPI);

/** Lettering boxes past the safe area on this trim (the art placed as fitArt puts it). */
export function edgeCount(f: Pick<PagePrintFacts, 'aspect' | 'boxes'>, trim: PrintTrim): number {
  const t = TRIM_SPECS[trim];
  const fit = fitArt(f.aspect, trim);
  const sx = SAFE_IN / t.w;
  const sy = SAFE_IN / t.h;
  let out = 0;
  for (const b of f.boxes) {
    const x0 = fit.x + b.x * fit.w;
    const y0 = fit.y + b.y * fit.h;
    const x1 = x0 + b.w * fit.w;
    const y1 = y0 + b.h * fit.h;
    if (x0 < sx - 1e-6 || y0 < sy - 1e-6 || x1 > 1 - sx + 1e-6 || y1 > 1 - sy + 1e-6) out += 1;
  }
  return out;
}

export function preflightPage(f: PagePrintFacts, trim: PrintTrim): PreflightRow {
  const dpi = dpiAt(f, trim);
  const quality = qualityOf(dpi);
  const suggest = quality === 'soft' ? smallerTrimFor(f, trim) : undefined;
  const label = quality === 'soft' && suggest ? `${QUALITY_WORD.soft} · try ${TRIM_SPECS[suggest].label}` : QUALITY_WORD[quality];
  return { n: f.n, dpi, quality, label, ...(suggest ? { suggest } : {}), edge: edgeCount(f, trim) };
}

const RANK: Record<PrintQuality, number> = { soft: 0, good: 1, sharp: 2 };

export interface PreflightSummary {
  rows: PreflightRow[];
  /** The weakest page decides the book. */
  quality: PrintQuality;
  /** Pages with lettering past the safe area. */
  edgePages: number[];
  /** The one line above Download. */
  truth: string;
}

export const RGB_NOTE = 'RGB colour, ask your printer to convert';

/** Every page at this trim, and the one truth line above Download. */
export function preflightBook(facts: readonly PagePrintFacts[], trim: PrintTrim): PreflightSummary {
  const rows = facts.map((f) => preflightPage(f, trim));
  const quality = rows.reduce<PrintQuality>((q, r) => (RANK[r.quality] < RANK[q] ? r.quality : q), 'sharp');
  const edgePages = rows.filter((r) => r.edge > 0).map((r) => r.n);
  const size = TRIM_SPECS[trim].label;
  let truth: string;
  if (!rows.length) truth = 'Nothing to print yet: draw a page first.';
  else if (quality === 'soft') {
    const better = [...BY_WIDTH].reverse().find((t) => TRIM_SPECS[t].w < TRIM_SPECS[trim].w && facts.every((f) => dpiAt(f, t) >= GOOD_DPI));
    truth = `Print: May look soft at ${size} size${better ? ` · try ${TRIM_SPECS[better].label}` : ''} · ${RGB_NOTE}`;
  } else truth = `Print: ${QUALITY_WORD[quality]} at ${size} size · ${RGB_NOTE}`;
  return { rows, quality, edgePages, truth };
}
