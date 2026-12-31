import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

// Only the rows near the screen are drawn, so a table of thousands scrolls like one of ten. It follows whichever box
// scrolls it (the chat, the expanded view, the page), because a scroll is heard on its way down to the box.

export interface RowWindow {
  from: number;
  to: number;
}

const OVER = 14;

export const windowOf = (top: number, screen: number, row: number, count: number): RowWindow => {
  const first = Math.floor(-top / row) - OVER;
  const last = Math.ceil((screen - top) / row) + OVER;
  const from = Math.min(Math.max(0, first), count);
  return { from: from - (from % 2), to: Math.max(from, Math.min(count, last)) };
};

export function useRowWindow(ref: React.RefObject<HTMLElement | null>, count: number, row: number, on: boolean): RowWindow {
  const [seen, setSeen] = useState<RowWindow>({ from: 0, to: Math.min(count, 60) });
  const frame = useRef(0);
  const read = useCallback(() => {
    frame.current = 0;
    const el = ref.current;
    if (!el) return;
    const next = windowOf(el.getBoundingClientRect().top, window.innerHeight, row, count);
    setSeen((cur) => (cur.from === next.from && cur.to === next.to ? cur : next));
  }, [ref, row, count]);
  useEffect(() => {
    if (!on) return;
    const soon = () => {
      if (!frame.current) frame.current = requestAnimationFrame(read);
    };
    read();
    window.addEventListener('scroll', soon, { capture: true, passive: true });
    window.addEventListener('resize', soon);
    return () => {
      window.removeEventListener('scroll', soon, { capture: true });
      window.removeEventListener('resize', soon);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [on, read]);
  return on ? { from: Math.min(seen.from, count), to: Math.min(seen.to, count) } : { from: 0, to: count };
}
