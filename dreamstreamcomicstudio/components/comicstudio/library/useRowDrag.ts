// Moving a row of a list by its handle (the Arrange panel): the row follows the pointer, the others step aside, and the
// list scrolls when the pointer nears its edge. The new place is only reported when the row is let go; the same move is
// always possible with buttons, so the handle is for a pointer alone.
import { useCallback, useEffect, useRef, useState } from 'react';

interface Dragging {
  id: string;
  from: number;
  to: number;
  dy: number;
  height: number;
}
const EDGE_PX = 48;
const EDGE_STEP = 10;

/** Where a row whose middle is at `middle` belongs among rows with these tops and heights (its own is `from`). */
export function dropIndex(rows: readonly { top: number; height: number }[], from: number, middle: number): number {
  return rows.reduce((to, row, i) => (i !== from && row.top + row.height / 2 < middle ? to + 1 : to), 0);
}
/** How far row `i` steps aside while the row from `from` hovers over `to`. */
export const stepAside = (drag: Pick<Dragging, 'from' | 'to' | 'height'>, i: number): number =>
  i > drag.from && i <= drag.to ? -drag.height : i < drag.from && i >= drag.to ? drag.height : 0;

const scrollerOf = (el: HTMLElement | null): HTMLElement | null => {
  for (let at = el?.parentElement ?? null; at; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
};

export function useRowDrag(ids: readonly string[], onDrop: (id: string, to: number) => void) {
  const list = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<Dragging | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  useEffect(() => () => stop.current?.(), []);

  // A sheet that follows a downward finger must not take the handle's (it listens on the scroller, natively).
  useEffect(() => {
    const el = list.current;
    if (!el) return undefined;
    const keep = (event: TouchEvent) => {
      if ((event.target as Element).closest?.('[data-row-handle]')) event.stopPropagation();
    };
    el.addEventListener('touchstart', keep, { passive: true });
    return () => el.removeEventListener('touchstart', keep);
  }, []);

  const start = useCallback(
    (id: string) => (event: React.PointerEvent<HTMLElement>) => {
      const el = list.current;
      const from = ids.indexOf(id);
      if (!el || from < 0 || event.button !== 0 || stop.current) return;
      event.preventDefault();
      const handle = event.currentTarget;
      const pointer = event.pointerId;
      const scroller = scrollerOf(el);
      const rows = Array.from(el.children, (row) => ({ top: (row as HTMLElement).offsetTop, height: (row as HTMLElement).offsetHeight }));
      const startY = event.clientY;
      const startScroll = scroller?.scrollTop ?? 0;
      let y = startY;
      let frame = 0;
      let last: Dragging = { id, from, to: from, dy: 0, height: rows[from].height };
      const place = () => {
        const dy = y - startY + ((scroller?.scrollTop ?? 0) - startScroll);
        last = { ...last, dy, to: dropIndex(rows, from, rows[from].top + rows[from].height / 2 + dy) };
        setDrag(last);
      };
      const nearEdge = () => {
        const box = scroller?.getBoundingClientRect();
        // Only towards the edge the row is being taken to: one picked up beside an edge stays where it is.
        const by = !box ? 0 : y < startY && y < box.top + EDGE_PX ? -EDGE_STEP : y > startY && y > box.bottom - EDGE_PX ? EDGE_STEP : 0;
        if (scroller && by) {
          scroller.scrollTop += by;
          place();
        }
        frame = requestAnimationFrame(nearEdge);
      };
      const move = (e: PointerEvent) => {
        if (e.pointerId !== pointer) return;
        y = e.clientY;
        place();
      };
      const finish = (landed: boolean) => (e?: Event) => {
        if (e instanceof PointerEvent && e.pointerId !== pointer) return;
        cancelAnimationFrame(frame);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        stop.current = null;
        setDrag(null);
        if (landed && last.to !== from) drop.current(id, last.to);
      };
      const up = finish(true);
      const cancel = finish(false);
      try {
        handle.setPointerCapture(pointer);
      } catch {
        /* The pointer is already gone, or this browser has no capture: the window still hears it. */
      }
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      stop.current = cancel;
      frame = requestAnimationFrame(nearEdge);
      setDrag(last);
    },
    [ids]
  );

  /** The style a row wears while something is being dragged. */
  const styleOf = (id: string, i: number): React.CSSProperties | undefined =>
    !drag ? undefined : drag.id === id ? { transform: `translateY(${drag.dy}px)`, position: 'relative', zIndex: 1 } : { transform: `translateY(${stepAside(drag, i)}px)` };

  return { list, dragging: drag?.id ?? null, start, styleOf };
}
