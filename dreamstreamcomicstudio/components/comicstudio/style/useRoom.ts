// How much room a block has: its own width, and the height of the scroller it sits in below where it starts. Read from
// the page, so the Style page fills a large screen and stays short on a small one without a guess about the chrome.

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export interface Room {
  width: number;
  /** From the block's top edge (at the scroller's start) to the scroller's foot. */
  height: number;
}

const scrollerOf = (el: HTMLElement): HTMLElement | null => {
  for (let n = el.parentElement; n; n = n.parentElement) {
    const { overflowY } = getComputedStyle(n);
    if (overflowY === 'auto' || overflowY === 'scroll') return n;
  }
  return null;
};

/** `fallback` is used until the page is laid out (and in tests, where nothing is). */
export const useRoom = <T extends HTMLElement>(fallback: Room): [React.RefCallback<T>, Room] => {
  const [room, setRoom] = useState<Room>(fallback);
  const node = useRef<T | null>(null);
  const measure = useCallback(() => {
    const el = node.current;
    const box = el?.getBoundingClientRect();
    if (!el || !box || !(box.width > 0)) return;
    const scroller = scrollerOf(el);
    const top = scroller ? box.top - scroller.getBoundingClientRect().top + scroller.scrollTop : box.top + window.scrollY;
    const height = Math.max(0, (scroller?.clientHeight ?? window.innerHeight) - top);
    setRoom((was) => (Math.abs(was.width - box.width) < 1 && Math.abs(was.height - height) < 1 ? was : { width: box.width, height }));
  }, []);
  const ref = useCallback((el: T | null) => {
    node.current = el;
    if (el) measure();
  }, [measure]);
  useLayoutEffect(() => {
    const el = node.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const scroller = scrollerOf(el);
    if (scroller) observer.observe(scroller);
    return () => observer.disconnect();
  }, [measure]);
  return [ref, room];
};
