// Print & keep (PUB-4): the home booklet. A fold-and-staple book from a home printer: A4 or Letter turned landscape, two
// pages side by side, printed on both sides (flip on the short edge), the stack folded in half and stapled on the fold.
// The pages are put in saddle-stitch order (shared/comic/release/impose.ts: for 8 pages, sheet 1 [8,1]/[2,7], sheet 2
// [6,3]/[4,5]) after padding to a multiple of 4 with "My notes" pages, kept before a back cover so it stays last. Every
// page sits whole inside its half with a home printer's margin (they can't print to the edge), its words as a sharp PNG
// layer over the art. Made on the device, $0, one page at a time; the same print pages as the print-shop PDF. Like the
// print-shop file, the whole booklet is planned against this device's memory before anything is drawn (200 dpi, stepped
// down to no less than 150, which a home printer still prints well), else refused in words.

import { downloadBlob } from '../../../services/download';
import { bookletSides } from '../../../shared/comic/release/impose';
import { PAPER_SPECS, planPrintMemory, PT_PER_IN, type HomePaper } from '../../../shared/comic/release/print';
import { checkCancelled, type ExportProgress, type FailedSlot } from './batch';
import { ExportError, friendlyExportError } from './errors';
import { drawNotes, padPages, printTooBigMessage, type PrintSource } from './printEdition';
import { blobBytes } from './zipExport';
import { zipMemoryBudget } from './zipMemory';

/** Home printers leave about a quarter inch unprinted at the edge. */
export const HOME_MARGIN_IN = 0.25;
/** Space kept clear on each side of the fold. */
export const FOLD_GAP_IN = 0.15;
/** Home prints draw pages at this resolution (a home printer gains nothing past it). */
export const HOME_DPI = 200;
/** The lowest a booklet steps down to when the whole file must fit a small device. */
export const HOME_MIN_DPI = 150;

/** The PDF points of one half of a landscape sheet (left or right), inside the margins and clear of the fold. */
export function halfBox(paper: HomePaper, side: 'left' | 'right'): { x: number; y: number; width: number; height: number } {
  const p = PAPER_SPECS[paper];
  const W = p.h * PT_PER_IN; // landscape
  const H = p.w * PT_PER_IN;
  const m = HOME_MARGIN_IN * PT_PER_IN;
  const g = FOLD_GAP_IN * PT_PER_IN;
  const w = W / 2 - m - g;
  return { x: side === 'left' ? m : W / 2 + g, y: m, width: w, height: H - 2 * m };
}

/** A page of `aspect` placed whole, centred, inside a box. */
export const containIn = (aspect: number, box: { x: number; y: number; width: number; height: number }) => {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 2 / 3;
  const width = Math.min(box.width, box.height * a);
  const height = width / a;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
};

export interface BookletOptions {
  paper: HomePaper;
  /** Bytes the whole file may hold (default: this device's export budget, zipMemory.ts). */
  budget?: number;
  signal?: AbortSignal;
  onProgress?: (p: ExportProgress) => void;
  download?: (blob: Blob, fileName: string) => void;
}

export interface BookletResult {
  fileName: string;
  /** Printed sides (sheets × 2). */
  sides: number;
  sheets: number;
  /** "My notes" pages added. */
  padded: number;
  /** The dpi every page was drawn at (under HOME_DPI when the whole booklet had to fit this device). */
  dpi: number;
  failed: FailedSlot[];
  skipped: string[];
}

/** Square inches of one booklet page's half sheet. */
const halfAreaIn2 = (paper: HomePaper): number => {
  const b = halfBox(paper, 'left');
  return (b.width / PT_PER_IN) * (b.height / PT_PER_IN);
};

export async function exportBooklet(source: PrintSource, opts: BookletOptions): Promise<BookletResult> {
  const drawable = source.pages.filter((p) => p.kind !== 'notes').length;
  if (!drawable) throw new ExportError('Nothing to print yet — draw at least one page first.');
  checkCancelled(opts.signal);
  // The whole booklet against this device's memory, before anything is drawn (plates stay PNG here).
  const plan = planPrintMemory({ pages: source.pages, areaIn2: halfAreaIn2(opts.paper), budget: opts.budget ?? zipMemoryBudget(), target: HOME_DPI, min: HOME_MIN_DPI, plateAs: 'png' });
  if (!plan.fits) throw new ExportError(printTooBigMessage(plan, { pages: drawable, collection: source.collection }), 'too_big');
  const dpi = plan.dpi;
  const aspect = source.pages.find((p) => p.kind === 'page')?.aspect ?? 2 / 3;
  const pages = padPages(source.pages, 4, source.lastIsBack, aspect);
  const padded = pages.length - source.pages.length;
  const sides = bookletSides(pages.length);
  const lib = await import('@cantoo/pdf-lib');
  const pdf = await lib.PDFDocument.create();
  pdf.setTitle(source.title);
  pdf.setCreator('DreamStream Comic Studio');
  pdf.setProducer('DreamStream Comic Studio (@cantoo/pdf-lib)');
  const font = await pdf.embedFont(lib.StandardFonts.Helvetica);
  const p = PAPER_SPECS[opts.paper];
  const size: [number, number] = [p.h * PT_PER_IN, p.w * PT_PER_IN];
  const failed: FailedSlot[] = [];
  let done = 0;
  const total = pages.length;
  for (const [left, right] of sides) {
    checkCancelled(opts.signal);
    const sheet = pdf.addPage(size);
    for (const [n, side] of [[left, 'left'], [right, 'right']] as const) {
      const page = pages[n - 1];
      const box = halfBox(opts.paper, side);
      opts.onProgress?.({ done, total, label: `Page ${done + 1} of ${total}` });
      done += 1;
      if (!page || page.kind === 'notes' || !page.render) {
        drawNotes(sheet, lib, font, box, 0.3 * PT_PER_IN);
        continue;
      }
      const at = containIn(page.aspect, box);
      try {
        const drawn = await page.render({ longEdge: Math.round((Math.max(at.width, at.height) / PT_PER_IN) * dpi), signal: opts.signal });
        checkCancelled(opts.signal);
        const bytes = await blobBytes(drawn.art);
        const art = drawn.art.type === 'image/png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
        sheet.drawImage(art, at);
        if (drawn.letters) sheet.drawImage(await pdf.embedPng(await blobBytes(drawn.letters)), at);
      } catch (err) {
        checkCancelled(opts.signal);
        failed.push({ label: page.label, message: friendlyExportError(err) });
        sheet.drawRectangle({ ...at, borderColor: lib.rgb(0.78, 0.76, 0.72), borderWidth: 0.6 });
      }
    }
  }
  if (failed.length === drawable) throw new ExportError(`Couldn’t print any pages. ${failed[0]?.message || ''}`.trim());
  opts.onProgress?.({ done: total, total, label: 'Building PDF…' });
  const data = await pdf.save();
  checkCancelled(opts.signal);
  const fileName = `${source.fileStem}-booklet-${opts.paper}.pdf`;
  (opts.download || downloadBlob)(new Blob([data as BlobPart], { type: 'application/pdf' }), fileName);
  opts.onProgress?.({ done: total, total, label: 'Done' });
  return { fileName, sides: sides.length, sheets: sides.length / 2, padded, dpi, failed, skipped: source.skipped };
}
