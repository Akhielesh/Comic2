/**
 * The gliding pill under a segmented control or tab list (Atlas PanelTabs): one absolutely positioned
 * element measured from the selected item (offsetLeft / offsetWidth inside the `relative` track), so
 * no animation library is needed. The first placement never animates (`ready` turns on a frame later);
 * moves between items glide on SEGMENTED_PILL's panel time and spring, and jump under reduced motion
 * (the recipe's `motion-reduce:transition-none`). A ResizeObserver keeps it on the item when labels
 * wrap, fonts load or the control appears from a hidden panel. A track that scrolls sideways (its items do not fit)
 * is scrolled just far enough to show the selected item whole, with a little of its neighbour as the hint of more.
 */
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export interface PillRect {
  left: number;
  width: number;
}

/** How much of the neighbouring item stays in view beside the selected one in a scrolling track. */
const NEIGHBOUR_PEEK = 20;
const showSelected = (track: HTMLElement, item: HTMLElement) => {
  if (track.scrollWidth <= track.clientWidth) return;
  const before = item.offsetLeft - NEIGHBOUR_PEEK;
  const after = item.offsetLeft + item.offsetWidth + NEIGHBOUR_PEEK;
  if (before < track.scrollLeft) track.scrollLeft = before;
  else if (after > track.scrollLeft + track.clientWidth) track.scrollLeft = after - track.clientWidth;
};

export function useGlidingPill(track: RefObject<HTMLElement | null>, selectedSelector: string, itemSelector: string, key: unknown): { rect: PillRect | null; ready: boolean } {
  const [rect, setRect] = useState<PillRect | null>(null);
  const [ready, setReady] = useState(false);

  useIsomorphicLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const selected = el.querySelector<HTMLElement>(selectedSelector);
      if (!selected || !selected.offsetWidth) {
        setRect(null);
        return;
      }
      showSelected(el, selected);
      setRect((cur) => (cur && cur.left === selected.offsetLeft && cur.width === selected.offsetWidth ? cur : { left: selected.offsetLeft, width: selected.offsetWidth }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.querySelectorAll(itemSelector).forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [track, selectedSelector, itemSelector, key]);

  useEffect(() => {
    if (!rect || ready) return;
    if (typeof window.requestAnimationFrame !== 'function') {
      setReady(true);
      return;
    }
    const frame = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, [rect, ready]);

  return { rect, ready };
}
