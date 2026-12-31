// Printing a PDF: every page is drawn once more for paper, one after the other with a pause between, and put as a picture
// into a page of its own that only the printer sees.
import { empty } from './pdfPage';
import { breath, type PdfBook } from './pdfBook';

/** Dots to the inch: fewer for a long file, so that it still fits into memory. */
const dotsFor = (pages: number, small: boolean): number => (small ? (pages > 60 ? 100 : 144) : pages <= 60 ? 200 : pages <= 250 ? 150 : 110);

export interface PrintHow {
  signal: AbortSignal;
  progress(page: number, of: number): void;
}

let last: (() => void) | null = null;

export const printPdf = async (book: PdfBook, { signal, progress }: PrintHow): Promise<void> => {
  last?.();
  const urls: string[] = [];
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.title = '';
  // It has to be there to be printed, but not to be seen.
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
  const clear = (): void => {
    if (last === clear) last = null;
    for (const url of urls) URL.revokeObjectURL(url);
    frame.remove();
  };
  last = clear;
  document.body.append(frame);
  const paper = frame.contentDocument;
  const canvas = document.createElement('canvas');
  try {
    if (!paper || !frame.contentWindow) throw new Error('no page to print from');
    const { count } = book;
    const { AnnotationMode } = book.open.pdfjs;
    const dots = dotsFor(count, book.small);
    const sheets = new Map<string, string>();
    const shown: HTMLImageElement[] = [];
    for (let number = 1; number <= count; number += 1) {
      signal.throwIfAborted();
      progress(number, count);
      const page = await book.page(number).catch(() => null);
      if (!page) continue;
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(dots / 72, 6000 / Math.max(size.width, size.height)) });
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const task = page.render({ canvas, viewport, intent: 'print', annotationMode: AnnotationMode.ENABLE });
      task.onContinue = (go: () => void) => {
        if (signal.aborted) task.cancel();
        else void breath().then(go);
      };
      const stop = (): void => task.cancel();
      signal.addEventListener('abort', stop, { once: true });
      try {
        await task.promise;
      } catch {
        signal.throwIfAborted();
        // A page that cannot be drawn is left out; the others are still worth printing.
        continue;
      } finally {
        signal.removeEventListener('abort', stop);
        page.cleanup();
      }
      const picture = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
      if (!picture) throw new Error('out of memory');
      const key = `${size.width.toFixed(1)}pt ${size.height.toFixed(1)}pt`;
      const name = sheets.get(key) ?? `s${sheets.size}`;
      sheets.set(key, name);
      const img = paper.createElement('img');
      img.className = name;
      img.alt = '';
      const url = URL.createObjectURL(picture);
      urls.push(url);
      img.src = url;
      shown.push(img);
      await breath();
    }
    signal.throwIfAborted();
    if (!shown.length) throw new Error('nothing to print');
    const [first] = sheets.keys();
    const style = paper.createElement('style');
    style.textContent = [
      `@page{size:${first};margin:0}html,body{margin:0;padding:0}img{display:block;break-after:page;break-inside:avoid}img:last-child{break-after:auto}`,
      ...[...sheets].map(([size, name]) => `@page ${name}{size:${size};margin:0}.${name}{page:${name};width:${size.split(' ')[0]};height:${size.split(' ')[1]}}`)
    ].join('');
    paper.head.append(style);
    paper.body.append(...shown);
    await Promise.all(shown.map((img) => (img.complete ? null : new Promise((r) => ((img.onload = r), (img.onerror = r))))));
    signal.throwIfAborted();
    const { contentWindow } = frame;
    contentWindow.addEventListener('afterprint', () => setTimeout(clear, 500), { once: true });
    contentWindow.focus();
    contentWindow.print();
    // Some browsers never say that they are done.
    setTimeout(clear, 10 * 60_000);
  } catch (error) {
    clear();
    throw error;
  } finally {
    empty(canvas);
  }
};
