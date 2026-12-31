// The two things about paper that style rules cannot do (print.css does the others). The colours of the dark theme are
// made for a dark page and paper is white, so it is printed in the light one. And a drawing that was measured for the
// window is made smaller, with everything that was placed on it, instead of being cut off at the edge of the paper.
// Both are put back afterwards. Bars that grow when they are first seen are drawn full before the paper is.
import { useEffect } from 'react';

/** Smaller ones are marks and icons, which have a size of their own. */
const DRAWING_FROM = 120;
/** What fits beside a name on A4 and on Letter, whichever is in the printer. */
const PAPER = 560;

const toPaper = (root: HTMLElement): (() => void) => {
  const undo: (() => void)[] = [];
  const page = document.documentElement;
  // Off the screen a browser holds them at their first moment, and on the paper a price would have no bar.
  for (const motion of root.getAnimations?.({ subtree: true }) ?? []) {
    if (motion.effect?.getComputedTiming().endTime !== Infinity) motion.finish();
  }
  if (page.classList.contains('dark')) {
    page.classList.remove('dark');
    undo.push(() => page.classList.add('dark'));
  }
  // The box and not the drawing: the chosen dates and the words on a chart are placed on it in the same measure.
  const boxes = new Map([...root.querySelectorAll<HTMLElement>('[data-drawn]')].map((el) => [el, el.offsetWidth] as const));
  for (const svg of root.querySelectorAll('svg[width]')) {
    const width = Number(svg.getAttribute('width'));
    if (width >= DRAWING_FROM && svg.parentElement && !svg.closest('[data-drawn]')) boxes.set(svg.parentElement, Math.max(width, boxes.get(svg.parentElement) ?? 0));
  }
  for (const [box, width] of boxes) {
    const style = box.getAttribute('style');
    box.style.width = `${width}px`;
    box.style.zoom = String(Math.min(1, PAPER / width));
    undo.push(() => (style === null ? box.removeAttribute('style') : box.setAttribute('style', style)));
  }
  return () => undo.forEach((back) => back());
};

export const usePrint = (root: React.RefObject<HTMLElement | null>): void => {
  useEffect(() => {
    let back: (() => void) | null = null;
    const before = () => {
      if (!back && root.current) back = toPaper(root.current);
    };
    const after = () => {
      back?.();
      back = null;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, [root]);
};
