// How a long board keeps up with a finger. The parts in sight follow the slider. The ones far away keep the dates they
// have while it moves and take the new ones the moment it rests, so eight towns and sixty places are not all laid out
// again for every step of a drag. Nothing stays behind: who listens to the page or prints it gets all of it.
import { startTransition, useEffect, useState } from 'react';
import type { TripView } from '../../../shared/trip/when';
import { scrollerOf } from './scroller';

const REST_MS = 180;

/** The dates once they have rested. Only a move of the dates is held back: what they are read from (new finds, a pick) never is. */
export const useRested = (view: TripView, board: unknown, edits?: unknown): TripView => {
  const [rested, setRested] = useState({ view, board, edits });
  useEffect(() => {
    if (rested.view === view && rested.board === board && rested.edits === edits) return;
    const timer = window.setTimeout(() => startTransition(() => setRested({ view, board, edits })), REST_MS);
    return () => window.clearTimeout(timer);
  }, [view, board, edits, rested]);
  return rested.board === board && rested.edits === edits ? rested.view : view;
};

/** Which of the elements marked with this attribute are on screen now. Where that cannot be told, all of them. */
export const useOnScreen = (root: React.RefObject<HTMLElement | null>, mark: string, keys: readonly string[]): readonly string[] => {
  const [seen, setSeen] = useState<readonly string[]>([]);
  const all = keys.join('\n');
  useEffect(() => {
    const el = root.current;
    if (!el || !all) return;
    if (typeof IntersectionObserver === 'undefined') return setSeen(all.split('\n'));
    const watch = new IntersectionObserver((list) => {
      setSeen((was) => {
        const now = new Set(was);
        for (const e of list) {
          const key = e.target.getAttribute(mark)!;
          if (e.isIntersecting) now.add(key);
          else now.delete(key);
        }
        return now.size === was.length && was.every((k) => now.has(k)) ? was : [...now];
      });
    }, { root: scrollerOf(el) });
    el.querySelectorAll(`[${mark}]`).forEach((x) => watch.observe(x));
    return () => watch.disconnect();
  }, [root, mark, all]);
  return seen;
};

/** Whether this is in sight or within a screen of it. Where that cannot be told, it is. */
export const useNear = (at: React.RefObject<HTMLElement | null>): boolean => {
  const [near, setNear] = useState(true);
  useEffect(() => {
    const el = at.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver((seen) => setNear(seen[seen.length - 1].isIntersecting), { root: scrollerOf(el), rootMargin: '100% 0px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, [at]);
  return near;
};
