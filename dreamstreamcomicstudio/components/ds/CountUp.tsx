/**
 * CountUp — Atlas components/public/CountUp.tsx: a number that counts up from zero the first time it scrolls
 * into view (40 % visible), easing out over 1.1 s. The first render and reduced-motion users get the final
 * value straight away, with no JavaScript animation at all, so the figure is never wrong or missing, only
 * animated. Where IntersectionObserver is missing, or the value is not above zero, it is simply the value.
 * Columnar digits (`tabular-nums`) so the width does not wobble while it counts.
 *
 * `mode="change"` (fn-feel; a live count such as the Board badge's pages drawn): shows the value at once, then counts up
 * from the number on screen whenever the value rises (a step per page, at most COUNT_UP_MS), and jumps straight to a
 * value that falls. Reduced motion jumps too.
 */
import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { prefersReducedMotion } from './useReducedMotion';

export const COUNT_UP_MS = 1100;
/** `mode="change"`: each step of a rise takes this long (capped at COUNT_UP_MS), so one new page ticks over quickly. */
export const COUNT_STEP_MS = 180;

export interface CountUpProps {
  value: number;
  /** How the number is written (default: the locale's grouping, `toLocaleString()`). */
  format?: (n: number) => string;
  className?: string;
  /** 'enter' (default): counts from zero the first time it is seen. 'change': shows the value, counts up when it rises. */
  mode?: 'enter' | 'change';
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

export function CountUp({ value, format, className, mode = 'enter' }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState(value);
  /** 'change': the number on screen, where the next rise counts from. */
  const shown = useRef(value);

  useEffect(() => {
    if (mode !== 'change') return;
    const from = shown.current;
    if (!(value > from) || prefersReducedMotion() || typeof window.requestAnimationFrame !== 'function') {
      shown.current = value;
      setDisplay(value);
      return;
    }
    const duration = Math.min(COUNT_UP_MS, COUNT_STEP_MS * Math.max(1, Math.ceil(value - from)));
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const n = Math.round(from + (value - from) * easeOutCubic(progress));
      shown.current = n;
      setDisplay(n);
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [mode, value]);

  useEffect(() => {
    if (mode !== 'enter') return;
    const node = ref.current;
    if (!node || prefersReducedMotion() || !(value > 0) || typeof IntersectionObserver === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      setDisplay(value);
      return;
    }
    let frame = 0;
    let started = false;
    setDisplay(0);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || started) return;
        started = true;
        observer.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const progress = Math.min(1, (now - start) / COUNT_UP_MS);
          setDisplay(Math.round(value * easeOutCubic(progress)));
          if (progress < 1) frame = window.requestAnimationFrame(tick);
        };
        frame = window.requestAnimationFrame(tick);
      },
      { threshold: 0.4 }
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [mode, value]);

  return (
    <span ref={ref} data-slot="count-up" className={cn('tabular-nums', className)}>
      {format ? format(display) : display.toLocaleString()}
    </span>
  );
}
