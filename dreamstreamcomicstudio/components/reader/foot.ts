// The line under a page, for the kinds of file that keep their few switches there (text, code, pictures, zip folders).
import { useEffect, useState, type RefObject } from 'react';
import { cn } from '../../lib/utils';
import { WIDGET_CAPTION } from '../chat/studioDesign';

export const FOOT_LINE = cn('flex shrink-0 items-center gap-1 border-t border-[var(--ds-hairline)] pb-[calc(0.125rem+var(--sa-bottom,0px))] pe-1.5 ps-4 pt-0.5', WIDGET_CAPTION);

/** The size of a box, for as long as it is on the page. Zero until it is known. */
export const useBox = (ref: RefObject<HTMLElement | null>): { width: number; height: number } => {
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void => setBox((was) => (was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return box;
};
