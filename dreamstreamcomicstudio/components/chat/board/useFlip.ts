// Tiles glide to their new places when the board changes. Only `transform` moves (layout is already final), a tile
// caught mid-glide carries on from where it is seen, and reduced motion simply lands.
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { motionEase, motionMs, prefersReducedMotion } from '../../ds';

interface Spot {
  x: number;
  y: number;
}

/** Offsets ignore transforms, so they always say where the tile belongs. */
const spotOf = (el: HTMLElement): Spot => ({ x: el.offsetLeft, y: el.offsetTop });

const drift = (el: HTMLElement): Spot => {
  const t = getComputedStyle(el).transform;
  if (!t || t === 'none' || typeof DOMMatrixReadOnly === 'undefined') return { x: 0, y: 0 };
  const m = new DOMMatrixReadOnly(t);
  return { x: m.m41, y: m.m42 };
};

/** Children carry `data-flip`. Glides whenever `layout` changes; `held` (a tile in someone's hand) is left alone. */
export const useFlip = (root: RefObject<HTMLElement | null>, layout: string, held: string | null): void => {
  const spots = useRef(new Map<string, Spot>());
  const running = useRef(new Map<string, Animation>());
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const before = spots.current;
    const after = new Map<string, Spot>();
    const still = prefersReducedMotion() || typeof el.animate !== 'function';
    const duration = motionMs(el, '--ds-motion-panel', 220);
    const easing = motionEase(el, '--ds-ease', 'cubic-bezier(0.22, 1, 0.36, 1)');
    for (const child of el.querySelectorAll<HTMLElement>('[data-flip]')) {
      const id = child.dataset.flip ?? '';
      const now = spotOf(child);
      after.set(id, now);
      const was = before.get(id);
      if (still || !was || id === held) continue;
      const seen = drift(child);
      const dx = was.x + seen.x - now.x;
      const dy = was.y + seen.y - now.y;
      if (was.x === now.x && was.y === now.y) continue;
      running.current.get(id)?.cancel();
      const glide = child.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration, easing });
      running.current.set(id, glide);
      glide.onfinish = () => running.current.delete(id);
    }
    spots.current = after;
    // `held` is read, not watched: picking a tile up moves nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);
};
