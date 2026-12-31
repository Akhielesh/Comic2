// Pages of a PDF as pictures: a scan for a model that sees, and the small first page on a chip. Drawn on this device.
import { openPdf } from '../reader/pdfEngine';
import type { FileKey } from '../reader/types';

export interface DrawnPage {
  page: number;
  dataUrl: string;
}

const MAX_KEPT = 12;
/** Drawn a moment ago: a second question about the same scan does not draw it again. */
const kept = new Map<string, string>();

const JPEG_QUALITY = 0.82;

/** The pages that could be drawn, in the order asked for. */
export const drawPages = async (file: Blob, pages: readonly number[], { key, width, signal }: { key?: FileKey; width: number; signal?: AbortSignal }): Promise<DrawnPage[]> => {
  const nameOf = (page: number): string => `${key}|${page}|${width}`;
  const out = new Map<number, string>();
  if (key) for (const page of pages) if (kept.has(nameOf(page))) out.set(page, kept.get(nameOf(page))!);
  const missing = pages.filter((p) => !out.has(p));
  if (missing.length) {
    const open = await openPdf(file, { ...(signal ? { signal } : {}) });
    try {
      for (const n of missing) {
        if (n < 1 || n > open.pdf.numPages) continue;
        const page = await open.pdf.getPage(n);
        const size = page.getViewport({ scale: 1 });
        // A long strip is held to a picture a model takes; a small page is not blown up more than twice.
        const scale = Math.min(width / size.width, (width * 1.6) / size.height, width > 400 ? 4 : 2);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) break;
        context.fillStyle = 'white';
        context.fillRect(0, 0, canvas.width, canvas.height);
        const task = page.render({ canvas, canvasContext: context, viewport });
        signal?.addEventListener('abort', () => task.cancel(), { once: true });
        await task.promise;
        out.set(n, canvas.toDataURL('image/jpeg', JPEG_QUALITY));
        // Let the canvas's memory go at once: phones count it.
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
    } finally {
      await open.close();
    }
    if (key) {
      for (const n of missing) if (out.has(n)) kept.set(nameOf(n), out.get(n)!);
      while (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value as string);
    }
  }
  return pages.flatMap((page) => (out.has(page) ? [{ page, dataUrl: out.get(page)! }] : []));
};
