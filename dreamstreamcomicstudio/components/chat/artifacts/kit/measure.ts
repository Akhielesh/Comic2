import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

/** True when the user asked the OS for reduced motion — every animation respects it. */
export const prefersReducedMotion = (): boolean => {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
};

/**
 * Measure an element with a ResizeObserver (SSR/jsdom-safe; returns 0×0 until real).
 * Implemented as a CALLBACK ref so late-mounting targets (tab panes, conditional
 * sections) still get observed. The third tuple member is a plain ref to the node
 * for consumers that need getBoundingClientRect (hover math).
 */
export const useMeasure = <T extends HTMLElement>(): [
  (el: T | null) => void,
  { width: number; height: number },
  React.MutableRefObject<T | null>
] => {
  const elRef = useRef<T | null>(null);
  const roRef = useRef<ResizeObserver | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const attach = useCallback((el: T | null) => {
    if (roRef.current) {
      roRef.current.disconnect();
      roRef.current = null;
    }
    elRef.current = el;
    if (!el) return;
    const update = () => {
      // The laid-out size, not the painted one: a card measured while a dialog scales in would stay 4 % too small.
      const r = el.getBoundingClientRect();
      const width = el.offsetWidth || r.width;
      const height = el.offsetHeight || r.height;
      setSize((s) => (Math.abs(s.width - width) < 0.5 && Math.abs(s.height - height) < 0.5 ? s : { width, height }));
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      roRef.current = new ResizeObserver(update);
      roRef.current.observe(el);
    }
  }, []);
  useEffect(() => () => roRef.current?.disconnect(), []);
  return [attach, size, elRef];
};
