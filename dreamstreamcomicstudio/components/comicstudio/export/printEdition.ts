// Print & keep (PUB-4; docs/features/publishing-releases.md § Print & keep): the print-shop PDF. Made on the device,
// $0, from a list of print pages (a book, or a whole collection: printSources.ts), one page at a time:
//   - each PDF page is the trim plus 0.125 in bleed (MediaBox, with room for crop marks when they are on), with its
//     TrimBox and BleedBox set, so a print shop cuts it where it should;
//   - the art is placed on the trim (shared/comic/release/print.ts fitArt: filled when its shape is within 6%, else whole
//     on the paper) and each edge strip is mirrored into the bleed, so a slightly wandering cut never shows a white hair;
//   - the words come as a PNG layer over the JPEG art (rasterize.ts `layer`), so lettering stays sharp;
//   - optional crop marks; the page count is padded to the printer's multiple (4) with "My notes" pages, before a back
//     cover so it stays last;
//   - pixels: 300 dpi, stepped down (never below 200) until the WHOLE file fits this device's memory budget (the PDF holds
//     every page until it is saved: print.ts planShopMemory); a file too big even at 200 dpi is refused in words before
//     anything is drawn ('too_big': a smaller size that fits, each story on its own for a magazine, or a computer).
// @cantoo/pdf-lib is loaded only on the click (as pdfExport.ts does). Progress is honest per page ("Page 7 of 24") and
// Cancel stops at once. Nothing calls /api.

import { downloadBlob } from '../../../services/download';
import { BLEED_IN, fitArt, MARK_ROOM_IN, padCount, planShopMemory, printBoxes, PT_PER_IN, SAFE_IN, SHOP_MULTIPLE, smallerTrimThatFits, TRIM_SPECS, type ArtFit, type PrintMemoryPlan, type PrintTrim } from '../../../shared/comic/release/print';
import { checkCancelled, forEachReported, type ExportProgress, type FailedSlot } from './batch';
import { CANCELLED, ExportError } from './errors';
import { blobBytes } from './zipExport';
import { zipMemoryBudget } from './zipMemory';

/** What one print page draws: the art (JPEG, or a PNG plate) and, for a lettered page, its words on transparent paper. */
export interface PrintRender {
  art: Blob;
  letters?: Blob;
}

/** One page of a print: a drawn page, a cover, a software plate, or a "My notes" page (drawn by the PDF itself). */
export interface PrintPage {
  key: string;
  /** "Cover", "Page 3", "Contents". */
  label: string;
  kind: 'page' | 'plate' | 'notes';
  /** width / height of what `render` draws (the page as it prints, on its page-design plate when it has one). */
  aspect: number;
  /** Draws the page. `longEdge` is the size the art fills on the trim at the chosen dpi (the art is never upscaled). */
  render?: (opts: { longEdge: number; signal?: AbortSignal }) => Promise<PrintRender>;
}

export interface PrintSource {
  /** The book's title (the PDF's title). */
  title: string;
  /** File name stem ("moon-pirates"). */
  fileStem: string;
  lang: string;
  pages: PrintPage[];
  /** What was left out and why (undrawn pages, withheld art). */
  skipped: string[];
  /** The last page is a back cover: padding goes before it, so it stays the last page. */
  lastIsBack?: boolean;
  /** A whole collection printed as one magazine (its refusal advises printing each story on its own). */
  collection?: boolean;
}

export const NOTES_LABEL = 'My notes';

/** A "My notes" page: the padding a printed book needs (drawn by the PDF, no pixels). */
export const notesPage = (i: number, aspect: number): PrintPage => ({ key: `notes-${i}`, label: NOTES_LABEL, kind: 'notes', aspect });

/** The pages padded to `multiple` with "My notes" pages, before a back cover so it stays last. */
export function padPages(pages: readonly PrintPage[], multiple: number, lastIsBack = false, aspect = 2 / 3): PrintPage[] {
  const want = padCount(pages.length, multiple);
  const extra = Array.from({ length: want - pages.length }, (_, i) => notesPage(i + 1, aspect));
  if (!extra.length) return [...pages];
  return lastIsBack && pages.length > 1 ? [...pages.slice(0, -1), ...extra, pages[pages.length - 1]] : [...pages, ...extra];
}

// ── The bleed ────────────────────────────────────────────────────────────────

/** A border index mirrored back into the trimmed area (the edge row is repeated as in a mirror). */
export const mirrorIndex = (i: number, bleed: number, size: number): number => {
  let j = i;
  if (i < bleed) j = 2 * bleed - 1 - i;
  else if (i >= size - bleed) j = 2 * (size - bleed) - 1 - i;
  return Math.min(size - bleed - 1, Math.max(bleed, j));
};

/**
 * Fill the `bleed`-px border of an RGBA image with each edge strip of the trimmed area, mirrored (corners mirror both
 * ways). In place. Pure: the bleed strip equals the mirrored edge, pixel for pixel.
 */
export function mirrorBleed(data: Uint8ClampedArray, width: number, height: number, bleed: number): void {
  const b = Math.max(0, Math.floor(bleed));
  if (!b || width <= 2 * b || height <= 2 * b) return;
  for (let y = 0; y < height; y += 1) {
    const sy = mirrorIndex(y, b, height);
    const edgeRow = y < b || y >= height - b;
    for (let x = 0; x < width; x += 1) {
      if (!edgeRow && x === b) x = width - b; // skip the trimmed area of an inner row
      const sx = mirrorIndex(x, b, width);
      const to = (y * width + x) * 4;
      const from = (sy * width + sx) * 4;
      data[to] = data[from];
      data[to + 1] = data[from + 1];
      data[to + 2] = data[from + 2];
      data[to + 3] = data[from + 3];
    }
  }
}

/** A page's pixel geometry at `dpi`: the canvas (trim + bleed), the bleed in px, and the art's box on it. */
export interface BleedGeometry {
  width: number;
  height: number;
  bleed: number;
  trim: { x: number; y: number; w: number; h: number };
  art: { x: number; y: number; w: number; h: number };
  fit: ArtFit;
}

export function bleedGeometry(aspect: number, trim: PrintTrim, dpi: number): BleedGeometry {
  const t = TRIM_SPECS[trim];
  const tw = Math.round(t.w * dpi);
  const th = Math.round(t.h * dpi);
  const b = Math.round(BLEED_IN * dpi);
  const fit = fitArt(aspect, trim);
  return {
    width: tw + 2 * b,
    height: th + 2 * b,
    bleed: b,
    trim: { x: b, y: b, w: tw, h: th },
    art: { x: b + fit.x * tw, y: b + fit.y * th, w: fit.w * tw, h: fit.h * th },
    fit
  };
}

/** The art on its bleed canvas, edges mirrored, as a JPEG (the browser's canvas; tests pass their own). */
export type ComposeBleed = (art: Blob, g: BleedGeometry, signal?: AbortSignal) => Promise<Blob>;

const decode = async (blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close(): void }> => {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
};

export const composeBleedCanvas: ComposeBleed = async (art, g, signal) => {
  if (typeof document === 'undefined') throw new ExportError('Exports run in the browser.');
  const img = await decode(art);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = g.width;
    canvas.height = g.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ExportError('This browser can’t draw pages for print.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, g.width, g.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img.source, g.art.x, g.art.y, g.art.w, g.art.h);
    if (signal?.aborted) throw new ExportError(CANCELLED);
    const pixels = ctx.getImageData(0, 0, g.width, g.height);
    mirrorBleed(pixels.data, g.width, g.height, g.bleed);
    ctx.putImageData(pixels, 0, 0);
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    canvas.width = canvas.height = 0;
    if (!out) throw new ExportError('The browser couldn’t encode this page for print (it may be too large).');
    return out;
  } finally {
    img.close();
  }
};

// ── The PDF ──────────────────────────────────────────────────────────────────

export interface PrintPdfOptions {
  trim: PrintTrim;
  marks?: boolean;
  signal?: AbortSignal;
  onProgress?: (p: ExportProgress) => void;
  download?: (blob: Blob, fileName: string) => void;
  /** Bytes the whole file may hold (default: this device's export budget, zipMemory.ts). */
  budget?: number;
  /** Tests: the bleed canvas. */
  composeBleed?: ComposeBleed;
}

export interface PrintPdfResult {
  fileName: string;
  /** Pages in the file (padding included). */
  pages: number;
  /** "My notes" pages added to reach the printer's multiple. */
  padded: number;
  /** The dpi every page was drawn at (under 300 when the whole file had to fit this device). */
  dpi: number;
  failed: FailedSlot[];
  skipped: string[];
}

const TRIM_STEM: Record<PrintTrim, string> = { comic: 'comic-book', digest: 'digest', a5: 'a5', square: 'square' };

/** Crop-mark segments (PDF points) for a page's boxes: two at each corner, outside the bleed. */
export function cropMarks(trim: PrintTrim): { x1: number; y1: number; x2: number; y2: number }[] {
  const boxes = printBoxes(trim, true);
  const { x, y, width, height } = boxes.trim;
  const gap = (BLEED_IN + 0.0625) * PT_PER_IN; // start just past the bleed
  const len = (MARK_ROOM_IN - 0.0625) * PT_PER_IN;
  const out: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const cx of [x, x + width]) {
    for (const cy of [y, y + height]) {
      const sx = cx === x ? -1 : 1;
      const sy = cy === y ? -1 : 1;
      out.push({ x1: cx + sx * gap, y1: cy, x2: cx + sx * (gap + len), y2: cy }); // horizontal
      out.push({ x1: cx, y1: cy + sy * gap, x2: cx, y2: cy + sy * (gap + len) }); // vertical
    }
  }
  return out;
}

type PdfLib = typeof import('@cantoo/pdf-lib');
type PdfDoc = Awaited<ReturnType<PdfLib['PDFDocument']['create']>>;
type PdfPage = ReturnType<PdfDoc['addPage']>;
type PdfFont = Awaited<ReturnType<PdfDoc['embedFont']>>;

/** A "My notes" page inside a box (PDF points): the heading and ruled lines, drawn by the PDF (sharp, no pixels). */
export function drawNotes(page: PdfPage, lib: PdfLib, font: PdfFont, box: { x: number; y: number; width: number; height: number }, inset: number): void {
  const ink = lib.rgb(0.13, 0.12, 0.1);
  const rule = lib.rgb(0.78, 0.76, 0.72);
  const size = Math.max(12, Math.min(24, box.width / 14));
  const top = box.y + box.height - inset;
  page.drawText(NOTES_LABEL, { x: box.x + inset, y: top - size, size, font, color: ink });
  const step = Math.max(18, size * 1.4);
  for (let ly = top - size - step; ly > box.y + inset; ly -= step) page.drawLine({ start: { x: box.x + inset, y: ly }, end: { x: box.x + box.width - inset, y: ly }, thickness: 0.6, color: rule });
}

const MB = 1024 * 1024;

/**
 * The refusal for a print too big for this device even at its lowest dpi, said before any work: a magazine can be printed
 * a story at a time (each story's own page offers its print), a print-shop file may fit at a smaller size, and a
 * computer has the memory.
 */
export function printTooBigMessage(plan: PrintMemoryPlan, opts: { pages: number; collection?: boolean; smaller?: PrintTrim }): string {
  const need = `${opts.pages} ${opts.pages === 1 ? 'page' : 'pages'} would need about ${Math.max(1, Math.round(plan.bytes / MB)).toLocaleString('en-US')} MB of memory`;
  const what = opts.collection ? 'This magazine is' : 'This book is';
  const ways = [opts.smaller ? `print it at ${TRIM_SPECS[opts.smaller].label} size` : '', opts.collection ? 'print each story from its own page' : '', 'use a computer'].filter(Boolean);
  const advice = ways.length > 1 ? `${ways.slice(0, -1).join(', ')} or ${ways[ways.length - 1]}` : ways[0];
  return `${what} too big to print on this device (${need}). ${advice.charAt(0).toUpperCase()}${advice.slice(1)}.`;
}

/** The print-shop PDF of a source at a trim. Pages that fail are reported; the rest still print. */
export async function exportPrintPdf(source: PrintSource, opts: PrintPdfOptions): Promise<PrintPdfResult> {
  const drawable = source.pages.filter((p) => p.kind !== 'notes');
  if (!drawable.length) throw new ExportError('Nothing to print yet — draw at least one page first.');
  checkCancelled(opts.signal);
  const trim = opts.trim;
  // The whole file against this device's memory, before anything is drawn (the PDF holds every page until it is saved).
  const budget = opts.budget ?? zipMemoryBudget();
  const plan = planShopMemory(trim, source.pages, budget);
  if (!plan.fits) {
    throw new ExportError(printTooBigMessage(plan, { pages: drawable.length, collection: source.collection, smaller: smallerTrimThatFits(trim, source.pages, budget) }), 'too_big');
  }
  const dpi = plan.dpi;
  const compose = opts.composeBleed ?? composeBleedCanvas;
  const lib = await import('@cantoo/pdf-lib');
  const pdf = await lib.PDFDocument.create();
  pdf.setTitle(source.title);
  pdf.setCreator('DreamStream Comic Studio');
  pdf.setProducer('DreamStream Comic Studio (@cantoo/pdf-lib)');
  const font = await pdf.embedFont(lib.StandardFonts.Helvetica);
  const boxes = printBoxes(trim, !!opts.marks);
  const t = TRIM_SPECS[trim];
  const trimPt = { w: t.w * PT_PER_IN, h: t.h * PT_PER_IN };

  const newPage = (at?: number): PdfPage => {
    const page = at === undefined ? pdf.addPage([boxes.media.width, boxes.media.height]) : pdf.insertPage(at, [boxes.media.width, boxes.media.height]);
    page.setBleedBox(boxes.bleed.x, boxes.bleed.y, boxes.bleed.width, boxes.bleed.height);
    page.setTrimBox(boxes.trim.x, boxes.trim.y, boxes.trim.width, boxes.trim.height);
    if (opts.marks) for (const m of cropMarks(trim)) page.drawLine({ start: { x: m.x1, y: m.y1 }, end: { x: m.x2, y: m.y2 }, thickness: 0.25, color: lib.rgb(0, 0, 0) });
    return page;
  };
  const notesAt = (at?: number) => {
    const page = newPage(at);
    page.drawRectangle({ ...boxes.bleed, color: lib.rgb(1, 1, 1) });
    drawNotes(page, lib, font, boxes.trim, SAFE_IN * PT_PER_IN);
  };

  let added = 0;
  const failed = await forEachReported(
    source.pages,
    (p) => p.label,
    async (p) => {
      if (p.kind === 'notes' || !p.render) {
        notesAt();
        added += 1;
        return;
      }
      const g = bleedGeometry(p.aspect, trim, dpi);
      const drawn = await p.render({ longEdge: Math.round(Math.max(g.art.w, g.art.h)), signal: opts.signal });
      checkCancelled(opts.signal);
      const composed = await compose(drawn.art, g, opts.signal);
      checkCancelled(opts.signal);
      const art = await pdf.embedJpg(await blobBytes(composed));
      const page = newPage();
      page.drawImage(art, boxes.bleed);
      if (drawn.letters) {
        const words = await pdf.embedPng(await blobBytes(drawn.letters));
        // The words over the art's own box (PDF origin is bottom-left).
        page.drawImage(words, {
          x: boxes.trim.x + g.fit.x * trimPt.w,
          y: boxes.trim.y + (1 - g.fit.y - g.fit.h) * trimPt.h,
          width: g.fit.w * trimPt.w,
          height: g.fit.h * trimPt.h
        });
      }
      added += 1;
    },
    { signal: opts.signal, onProgress: opts.onProgress ? (p) => opts.onProgress!({ ...p, label: `Page ${p.done + 1} of ${p.total}` }) : undefined }
  );
  if (!added) throw new ExportError(`Couldn’t print any pages. ${failed[0]?.message || ''}`.trim());

  // Pad to the printer's multiple with "My notes", before a back cover that printed (it stays the last page).
  const target = padCount(added, SHOP_MULTIPLE);
  const padded = target - added;
  const backPrinted = !!source.lastIsBack && !failed.some((f) => f.label === source.pages[source.pages.length - 1]?.label);
  for (let i = 0; i < padded; i += 1) notesAt(backPrinted && added > 1 ? pdf.getPageCount() - 1 : undefined);

  opts.onProgress?.({ done: source.pages.length, total: source.pages.length, label: 'Building PDF…' });
  const data = await pdf.save();
  checkCancelled(opts.signal);
  const fileName = `${source.fileStem}-print-${TRIM_STEM[trim]}.pdf`;
  (opts.download || downloadBlob)(new Blob([data as BlobPart], { type: 'application/pdf' }), fileName);
  opts.onProgress?.({ done: source.pages.length, total: source.pages.length, label: 'Done' });
  return { fileName, pages: target, padded, dpi, failed, skipped: source.skipped };
}
