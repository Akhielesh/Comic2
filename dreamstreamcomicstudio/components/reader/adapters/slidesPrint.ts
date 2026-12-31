// Slides on paper: each is drawn once more, one after the other, on a sheet that only the printer sees and that has the
// size of a slide. It is done in this page, not in a frame of its own, because the typefaces of the file live here. The
// sheets are in the page, out of sight, from the start: the renderer measures its words again two frames later, and takes
// what it finds outside the page for its own.
import type { SlideBook } from './slidesBook';
import { drawSlide, type DrawnSlide } from './slidesDraw';

export interface PrintHow {
  signal: AbortSignal;
  progress(slide: number, of: number): void;
}

let last: (() => void) | null = null;

export const printSlides = async (book: SlideBook, { signal, progress }: PrintHow): Promise<void> => {
  last?.();
  const { width, height } = book.deck;
  const drawn: DrawnSlide[] = [];
  const paper = document.createElement('div');
  paper.className = 'slides-paper';
  paper.dir = 'ltr';
  paper.setAttribute('aria-hidden', 'true');
  paper.inert = true;
  const page = document.createElement('style');
  page.textContent = `@page{size:${width}px ${height}px;margin:0}`;
  const { title } = document;
  let done = false;
  const clear = (): void => {
    if (done) return;
    done = true;
    if (last === clear) last = null;
    window.removeEventListener('afterprint', after);
    document.title = title;
    page.remove();
    paper.remove();
    for (const d of drawn) d.end();
  };
  const after = (): void => void setTimeout(clear, 500);
  last = clear;
  document.body.append(paper);
  try {
    for (let number = 1; number <= book.count; number += 1) {
      signal.throwIfAborted();
      progress(number, book.count);
      const sheet = document.createElement('section');
      sheet.style.cssText = `width:${width}px;height:${height}px`;
      paper.append(sheet);
      const one = await drawSlide(book, number, sheet, () => undefined, signal);
      drawn.push(one);
      await one.ready;
      // Taller than its sheet, it is made to fit: words cut off at the foot are lost on paper.
      const high = one.el.offsetHeight;
      if (one.plain && high > height) one.el.style.cssText += `;transform:scale(${height / high});transform-origin:0 0`;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    document.head.append(page);
    paper.dataset.whole = '';
    // What a printout, or the PDF made of it, is called.
    document.title = book.file.name.replace(/\.[a-z0-9]{2,5}$/i, '');
    window.addEventListener('afterprint', after);
    window.print();
    // Some browsers never say that they are done.
    setTimeout(clear, 10 * 60_000);
  } catch (error) {
    clear();
    throw error;
  }
};
