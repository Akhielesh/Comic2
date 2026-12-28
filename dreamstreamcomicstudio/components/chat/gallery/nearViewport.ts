import { createContext, useCallback, useContext, useEffect, useRef, useState, type RefObject } from 'react';

// Tiles mount only when they are about to be seen. One observer serves the whole wall, tiles nearest the screen go
// first, and at most one mounts per frame, so scrolling and typing stay smooth while the wall fills in. A tile far
// from the screen lets its widget go again: its frame keeps the space.

/** Start this far ahead of the screen. */
const NEAR = '400px';
/** Let go this far away. Well past NEAR, so a small scroll back never rebuilds a tile. */
const FAR = '2000px';

type SetNear = (near: boolean) => void;
export type Watch = (el: Element, set: SetNear) => () => void;

const canObserve = (): boolean => typeof IntersectionObserver !== 'undefined';

/** The nearest ancestor that scrolls up and down: rootMargin only counts for the observer's own root. */
const scrollParent = (el: Element | null): Element | null => {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
};

export const createNearQueue = (wall: () => Element | null): { watch: Watch; stop: () => void } => {
  const sets = new Map<Element, SetNear>();
  const mounted = new Set<Element>();
  /** Waiting tiles and how far each is from the screen, in px. On it, the top row comes first (a fraction of a px). */
  const waiting = new Map<Element, number>();
  let near: IntersectionObserver | null = null;
  let far: IntersectionObserver | null = null;
  let frame = 0;

  const pump = () => {
    frame = 0;
    let next: Element | undefined;
    let best = Infinity;
    for (const [el, away] of waiting) {
      if (away < best) {
        best = away;
        next = el;
      }
    }
    if (!next) return;
    waiting.delete(next);
    mounted.add(next);
    sets.get(next)?.(true);
    if (waiting.size) frame = requestAnimationFrame(pump);
  };

  const start = () => {
    const root = scrollParent(wall());
    const watcher = (margin: string, cb: IntersectionObserverCallback) =>
      // scrollMargin does for a sideways shelf what rootMargin does for the page; older browsers ignore it.
      new IntersectionObserver(cb, { root, rootMargin: `${margin} 0px`, scrollMargin: `0px ${margin}` } as IntersectionObserverInit);
    near = watcher(NEAR, (entries) => {
      const top = root?.getBoundingClientRect().top ?? 0;
      const bottom = root?.getBoundingClientRect().bottom ?? window.innerHeight;
      for (const e of entries) {
        if (!e.isIntersecting) waiting.delete(e.target);
        else if (!mounted.has(e.target)) {
          const box = e.boundingClientRect;
          waiting.set(e.target, Math.max(0, top - box.bottom, box.top - bottom) + Math.max(0, box.top - top) / 1e5);
        }
      }
      if (waiting.size && !frame) pump();
    });
    far = watcher(FAR, (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting && mounted.delete(e.target)) sets.get(e.target)?.(false);
      }
    });
  };

  return {
    watch: (el, set) => {
      if (!canObserve()) {
        set(true);
        return () => undefined;
      }
      if (!near) start();
      sets.set(el, set);
      near?.observe(el);
      far?.observe(el);
      return () => {
        near?.unobserve(el);
        far?.unobserve(el);
        sets.delete(el);
        waiting.delete(el);
        mounted.delete(el);
      };
    },
    stop: () => {
      near?.disconnect();
      far?.disconnect();
      near = far = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      waiting.clear();
    }
  };
};

/** The wall's queue, made on the first tile. */
export const useNearQueue = (wall: RefObject<Element | null>): Watch => {
  const queue = useRef<ReturnType<typeof createNearQueue> | null>(null);
  useEffect(
    () => () => {
      queue.current?.stop();
      queue.current = null;
    },
    []
  );
  return useCallback((el, set) => (queue.current ??= createNearQueue(() => wall.current)).watch(el, set), [wall]);
};

export const NearContext = createContext<Watch | null>(null);

/** Whether this tile should hold its widget now. Without a wall around it, always. */
export const useNear = (ref: RefObject<Element | null>): boolean => {
  const watch = useContext(NearContext);
  const [near, setNear] = useState(!watch || !canObserve());
  useEffect(() => (watch && ref.current ? watch(ref.current, setNear) : undefined), [watch, ref]);
  return near;
};
