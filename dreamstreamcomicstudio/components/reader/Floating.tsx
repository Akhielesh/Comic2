// A small panel beside marked words, inside the reader. It stands above them, or below them under a finger, so the phone's
// own menu keeps its place; it moves with the page and never leaves the reader.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { OVERLAY, SCALE_IN } from '../chat/studioDesign';
import { useReducedMotion } from '../ds/useReducedMotion';

const GAP = 8;
interface Spot {
  x: number;
  y: number;
  hidden: boolean;
}

export interface FloatingProps {
  /** Where the words are on the screen now. Null while they are out of sight. */
  box: () => DOMRect | null;
  prefer: 'above' | 'below';
  /** The reader's page area: the panel stays inside it. */
  within: React.RefObject<HTMLElement | null>;
  label: string;
  className?: string;
  /** Where it stands when there are no words to stand beside. */
  rest?: 'top-end' | 'bottom';
  /** Something may be half written in it: it waits at the edge when its words scroll away, instead of going with them. */
  stays?: boolean;
  /** Leaves the marked words marked when it is pressed. */
  keepSelection?: boolean;
  children: React.ReactNode;
}

export const Floating: React.FC<FloatingProps> = ({ box, prefer, within, label, className, rest = 'bottom', stays, keepSelection, children }) => {
  const panel = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  const [at, setAt] = useState<Spot | null>(null);
  const move = useCallback((next: Spot) => setAt((was) => (was && was.x === next.x && was.y === next.y && was.hidden === next.hidden ? was : next)), []);
  const latest = useRef(box);
  latest.current = box;

  const place = useCallback(() => {
    const el = panel.current;
    const area = within.current?.getBoundingClientRect();
    if (!el || !area) return;
    const words = latest.current();
    const { offsetWidth: w, offsetHeight: h } = el;
    if (!words) {
      const end = document.dir === 'rtl' ? GAP : area.width - w - GAP;
      return move(rest === 'top-end' ? { x: Math.max(GAP, Math.round(end)), y: GAP, hidden: false } : { x: Math.max(GAP, Math.round((area.width - w) / 2)), y: Math.max(GAP, area.height - h - 2 * GAP), hidden: false });
    }
    if (!stays && (words.bottom < area.top - 4 || words.top > area.bottom + 4)) return setAt((was) => (was?.hidden ? was : { x: was?.x ?? 0, y: was?.y ?? 0, hidden: true }));
    const above = words.top - area.top - h - GAP;
    // Room for the finger's own handles under the words.
    const below = words.bottom - area.top + (prefer === 'below' ? 20 : GAP);
    const fitsBelow = below + h + GAP <= area.height;
    const y = prefer === 'above' ? (above >= GAP ? above : below) : fitsBelow ? below : above;
    const middle = words.left - area.left + words.width / 2 - w / 2;
    move({
      x: Math.round(Math.min(Math.max(GAP, middle), Math.max(GAP, area.width - w - GAP))),
      y: Math.round(Math.min(Math.max(GAP, y), Math.max(GAP, area.height - h - GAP))),
      hidden: false
    });
  }, [prefer, within, move, rest, stays]);

  useLayoutEffect(place);
  useEffect(() => {
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const area = within.current;
    area?.addEventListener('scroll', later, { capture: true, passive: true });
    window.addEventListener('resize', later);
    // A row that opens in the panel, or a reader that got narrower, moves it as well.
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    if (panel.current) watch?.observe(panel.current);
    if (area) watch?.observe(area);
    return () => {
      watch?.disconnect();
      cancelAnimationFrame(frame);
      area?.removeEventListener('scroll', later, { capture: true });
      window.removeEventListener('resize', later);
    };
  }, [place, within]);

  return (
    <div
      ref={panel}
      role="group"
      aria-label={label}
      data-reader-floating=""
      onPointerDown={keepSelection ? (e) => e.preventDefault() : undefined}
      onMouseDown={keepSelection ? (e) => e.preventDefault() : undefined}
      style={{ left: at?.x ?? 0, top: at?.y ?? 0, ...(at ? {} : { opacity: 0 }), ...(at?.hidden ? { visibility: 'hidden' } : {}) }}
      className={cn('absolute max-w-[calc(100%-1rem)]', OVERLAY, still ? '' : SCALE_IN, className)}
    >
      {children}
    </div>
  );
};
