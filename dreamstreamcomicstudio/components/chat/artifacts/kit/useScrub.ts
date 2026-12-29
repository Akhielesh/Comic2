import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

// One way to read a chart, for every chart: rest a mouse on it, drag a finger along it, or use the arrow keys.
//
// Touch: `touch-action: pan-y` leaves up and down to the page and gives sideways to the chart, so a drag along a chart
// neither scrolls a carousel nor swipes the browser back. The crosshair appears as soon as the finger moves sideways,
// or after a short rest, so scrolling the page past a chart does not flash it. It stays a moment after the finger lifts.
// Measuring: press and drag with a mouse, or put two fingers down, to read the change between two points.

export interface ScrubState {
  /** The point being read. */
  index: number | null;
  /** Two points being compared, lower index first. */
  range: [number, number] | null;
  active: boolean;
}

export interface UseScrubOptions {
  /** How many points there are to stop on. */
  count: number;
  /** The width the points are laid out in, and the empty space each side of them (px). */
  width: number;
  padL: number;
  padR: number;
  /** 'band' when each point owns a slot (bars, candles); 'point' when they sit on a line. */
  mode?: 'point' | 'band';
  /** Points that are not evenly spaced: the nearest one to a place in the plot (px from its top left). */
  indexAt?: (x: number, y: number) => number;
  disabled?: boolean;
  /** The chart's name for assistive tech. */
  label: string;
  /** What a point says, e.g. "Mar 4, $204.20". */
  valueText: (index: number) => string;
  onChange?: (state: ScrubState) => void;
}

/** How long the reading stays after a drag ends, and after a tap (there was no time to read it yet). */
export const SCRUB_HOLD_MS = 1200;
export const SCRUB_TAP_HOLD_MS = 2400;
/** A finger that moved this far sideways is reading the chart. */
const INTENT_PX = 4;
/** A finger that rests this long is, too. */
const REST_MS = 90;

const IDLE: ScrubState = { index: null, range: null, active: false };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function useScrub(options: UseScrubOptions): ScrubState & { bind: React.HTMLAttributes<HTMLElement>; clear: () => void; touching: boolean } {
  const { count, disabled = false, label, valueText } = options;
  const [state, setState] = useState<ScrubState>(IDLE);
  const [touching, setTouching] = useState(false);
  const opts = useRef(options);
  opts.current = options;
  const now = useRef(state);
  const pointers = useRef(new Map<number, [number, number]>());
  const gesture = useRef<{ x: number; y: number; claimed: boolean; anchor: number | null } | null>(null);
  const timer = useRef(0);

  const set = useCallback((next: ScrubState) => {
    const cur = now.current;
    if (cur.index === next.index && cur.range?.[0] === next.range?.[0] && cur.range?.[1] === next.range?.[1]) return;
    now.current = next;
    setState(next);
    opts.current.onChange?.(next);
  }, []);
  const clear = useCallback(() => {
    window.clearTimeout(timer.current);
    set(IDLE);
  }, [set]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Other data under the crosshair: whatever it said no longer holds.
  useEffect(() => {
    const at = now.current;
    if ((at.index ?? -1) >= count || (at.range?.[1] ?? -1) >= count) clear();
  }, [count, clear]);

  const indexFor = (el: Element, clientX: number, clientY: number): number => {
    const { count: n, width, padL, padR, mode = 'point', indexAt } = opts.current;
    const box = el.getBoundingClientRect();
    // The drawing can be scaled (an entrance, a zoomed page): read in the drawing's own pixels.
    const x = (clientX - box.left) * (box.width > 0 && width > 0 ? width / box.width : 1);
    if (indexAt) return clamp(indexAt(x, clientY - box.top), 0, n - 1);
    const frac = clamp((x - padL) / Math.max(1, width - padL - padR), 0, 1);
    return mode === 'band' ? Math.min(n - 1, Math.floor(frac * n)) : Math.round(frac * (n - 1));
  };
  const point = (index: number) => set({ index, range: null, active: true });
  const between = (a: number, b: number) => (a === b ? point(a) : set({ index: b, range: a < b ? [a, b] : [b, a], active: true }));

  const live = !disabled && count > 0;

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!live) return;
    const el = e.currentTarget;
    window.clearTimeout(timer.current);
    if (e.pointerType !== 'touch') {
      if (e.button !== 0) return;
      gesture.current = { x: e.clientX, y: e.clientY, claimed: true, anchor: indexFor(el, e.clientX, e.clientY) };
      el.setPointerCapture?.(e.pointerId);
      return;
    }
    setTouching(true);
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (gesture.current) gesture.current.claimed = true;
      between(indexFor(el, ...a), indexFor(el, ...b));
      return;
    }
    gesture.current = { x: e.clientX, y: e.clientY, claimed: false, anchor: null };
    const { clientX, clientY } = e;
    timer.current = window.setTimeout(() => {
      if (gesture.current && !gesture.current.claimed) point(indexFor(el, clientX, clientY));
    }, REST_MS);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!live) return;
    const el = e.currentTarget;
    const at = indexFor(el, e.clientX, e.clientY);
    if (e.pointerType !== 'touch') {
      const anchor = e.buttons & 1 ? gesture.current?.anchor ?? null : null;
      if (anchor !== null) between(anchor, at);
      else if (!(now.current.range && at === now.current.index)) point(at);
      return;
    }
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      between(indexFor(el, ...a), indexFor(el, ...b));
      return;
    }
    if (!g.claimed) {
      const dx = Math.abs(e.clientX - g.x);
      if (dx < INTENT_PX || dx < Math.abs(e.clientY - g.y)) return;
      g.claimed = true;
      window.clearTimeout(timer.current);
      el.setPointerCapture?.(e.pointerId);
    }
    point(at);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'touch') {
      gesture.current = null;
      return;
    }
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) return;
    gesture.current = null;
    setTouching(false);
    if (!live || !g) return;
    window.clearTimeout(timer.current);
    if (!g.claimed) point(indexFor(e.currentTarget, e.clientX, e.clientY));
    timer.current = window.setTimeout(clear, g.claimed ? SCRUB_HOLD_MS : SCRUB_TAP_HOLD_MS);
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLElement>) => {
    pointers.current.delete(e.pointerId);
    gesture.current = null;
    setTouching(false);
    clear();
  };

  const onPointerLeave = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'touch' && !gesture.current) clear();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!live || e.metaKey || e.ctrlKey || e.altKey) return;
    const at = now.current.index;
    const last = count - 1;
    const step = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    if (e.key === 'ArrowLeft') next = at === null ? last : at - step;
    else if (e.key === 'ArrowRight') next = at === null ? last : at + step;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = last;
    else if (e.key === 'Escape' && at !== null) {
      e.preventDefault();
      e.stopPropagation();
      clear();
      return;
    }
    if (next === null) return;
    // The card may sit in a carousel that turns its page on the same keys.
    e.preventDefault();
    e.stopPropagation();
    point(clamp(next, 0, last));
  };

  const spoken = state.index ?? count - 1;
  return {
    ...state,
    touching,
    clear,
    bind: {
      role: 'slider',
      tabIndex: live ? 0 : -1,
      'aria-label': label,
      'aria-valuemin': 0,
      'aria-valuemax': Math.max(0, count - 1),
      'aria-valuenow': Math.max(0, spoken),
      'aria-valuetext': count > 0 ? valueText(spoken) : undefined,
      style: { touchAction: 'pan-y', overscrollBehaviorX: 'contain', userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' },
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onPointerLeave,
      onKeyDown,
      onBlur: clear,
      // A long press on a chart reads it; it does not open the browser's menu.
      onContextMenu: (e) => {
        if (pointers.current.size > 0) e.preventDefault();
      }
    }
  };
}
