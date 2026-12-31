// Reading page by page, as in a printed book: one page on a narrow screen, two side by side on a wide one. Only one part
// of the book is on the page, laid out by the browser in columns; a turn moves them along. Keys, a tap at either side, a
// swipe, a wheel and the buttons all turn.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING_FLUSH } from '../../chat/studioDesign';
import { IconButton } from '../../ds/IconButton';
import { motionEase, motionMs } from '../../ds/useImageReveal';
import { Icon } from '../../icons';
import { ChunkBox } from './Blocks';
import type { FlowDoc, Spot } from './flowDoc';
import { anchorsIn, boxOf, elementOf, sizesOf, spotFrom, type FlowPane, type PaneProps } from './pane';

/** Letters laid out at once. A chapter that is longer is parted, at a heading where there is one. */
const PART_LETTERS = 60_000;
/** The outer parts of the page that turn it when they are tapped. */
const EDGE = 0.22;
const SWIPE = 44;
const WHEEL = 60;
const BUTTONS_FROM = 720;

interface Part {
  /** Stretches, the last one not included. */
  from: number;
  to: number;
}
export const partsOf = (doc: FlowDoc): Part[] => {
  const parts: Part[] = [];
  let from = 0;
  let letters = 0;
  doc.chunks.forEach((chunk, i) => {
    const first = doc.units[chunk.from];
    const heading = first.as === 'block' && first.block.as === 'heading';
    if (i > from && (doc.chunks[i - 1].chapter !== chunk.chapter || letters + chunk.letters > PART_LETTERS || (heading && letters > PART_LETTERS * 0.6))) {
      parts.push({ from, to: i });
      from = i;
      letters = 0;
    }
    letters += chunk.letters;
  });
  if (doc.chunks.length > from) parts.push({ from, to: doc.chunks.length });
  return parts;
};

interface Size {
  /** Of one page, and how many stand side by side. */
  wide: number;
  tall: number;
  across: number;
  gap: number;
}
type Go = { spot: Spot } | { page: 'first' | 'last' };

export const TurnedPages: React.FC<PaneProps> = ({ doc, type, label, start, onPane, onMoved, onRoom, still }) => {
  const parts = useMemo(() => partsOf(doc), [doc]);
  const partOf = useCallback((spot: Spot) => {
    const chunk = doc.chunkOfUnit(spot.unit);
    return Math.max(0, parts.findIndex((p) => chunk < p.to));
  }, [doc, parts]);
  const area = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const [part, setPart] = useState(() => (start ? partOf(start) : 0));
  const [size, setSize] = useState<Size | null>(null);
  const [at, setAt] = useState({ page: 0, of: 1 });
  const now = useRef({ part, page: 0, of: 1, size, aside: 0 });
  now.current.part = part;
  now.current.size = size;
  const going = useRef<Go | null>(start ? { spot: start } : null);
  const reading = useRef<Spot | null>(start);
  const leftward = doc.direction === 'rtl';
  const moved = useRef(onMoved);
  moved.current = onMoved;

  /** Which column a box stands in, from the first of this part. */
  const columnOf = useCallback((box: DOMRect): number => {
    const { size: s } = now.current;
    const base = flow.current?.getBoundingClientRect();
    if (!s || !base) return 0;
    const from = leftward ? base.right - box.right : box.left - base.left;
    return Math.max(0, Math.floor((from + 2) / (s.wide + s.gap)));
  }, [leftward]);

  const put = useCallback((page: number, how: 'still' | 'turn' = 'still') => {
    const el = flow.current;
    const { size: s, of } = now.current;
    if (!el || !s) return;
    const to = Math.min(Math.max(0, page), of - 1);
    now.current.page = to;
    el.style.transition = how === 'turn' && !still ? 'transform var(--ds-motion-slow, 280ms) var(--ds-ease, ease)' : 'none';
    el.style.transform = `translate3d(${(leftward ? 1 : -1) * (to * s.across * (s.wide + s.gap) - now.current.aside)}px, 0, 0)`;
    setAt((was) => (was.page === to && was.of === of ? was : { page: to, of }));
  }, [leftward, still]);

  const here = useCallback((): Spot | null => {
    const el = flow.current;
    const { size: s, page } = now.current;
    if (!el || !s) return null;
    const first = page * s.across;
    for (const anchor of anchorsIn(el)) {
      const boxes = anchor.getClientRects();
      const last = boxes[boxes.length - 1];
      if (last && columnOf(last) >= first) return spotFrom(doc, anchor, (box) => columnOf(box) >= first);
    }
    return null;
  }, [columnOf, doc]);

  const tell = useCallback(() => {
    reading.current = here() ?? reading.current;
    moved.current();
  }, [here]);

  const arrive = useCallback((by: 1 | -1) => {
    const el = flow.current?.parentElement;
    if (still || !el || typeof el.animate !== 'function') return;
    const side = by * (leftward ? -1 : 1) * 36;
    el.animate([{ opacity: 0, transform: `translateX(${side}px)` }, { opacity: 1, transform: 'none' }], { duration: motionMs(el, '--ds-motion-medium', 200), easing: motionEase(el, '--ds-ease', 'ease-out') });
  }, [leftward, still]);
  const entering = useRef<1 | -1 | null>(null);

  // After every layout: how many pages there are, and the one that is wanted.
  const look = `${type.size} ${type.face} ${type.width} ${type.spacing}`;
  useLayoutEffect(() => {
    const el = flow.current;
    if (!el || !size || !end.current) return;
    const to = going.current ?? (reading.current ? { spot: reading.current } : { page: 'first' as const });
    going.current = null;
    const alone = el.hasAttribute('data-alone');
    const columns = alone ? 1 : columnOf(end.current.getBoundingClientRect()) + 1;
    now.current.of = Math.ceil(columns / size.across);
    // A cover or a title page has nothing beside it: it stands in the middle.
    now.current.aside = columns < size.across && !alone ? (size.wide + size.gap) / 2 : 0;
    let page = 0;
    if ('page' in to) page = to.page === 'last' ? now.current.of - 1 : 0;
    else {
      const target = elementOf(el, to.spot.block);
      if (target) page = Math.floor(columnOf(to.spot.offset ? boxOf(target, to.spot.offset) : (target.getClientRects()[0] ?? target.getBoundingClientRect())) / size.across);
    }
    put(page);
    if (entering.current) arrive(entering.current);
    entering.current = null;
    tell();
  }, [part, size, look, columnOf, put, arrive, tell]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const measure = (): void => {
      const style = getComputedStyle(el);
      const { size: letter, measure: most } = sizesOf(el);
      const [w, h] = [el.clientWidth, el.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0)];
      const side = w >= BUTTONS_FROM ? 64 : 20;
      const gap = Math.round(Math.max(40, letter * 3));
      const across = w - 2 * side >= 2 * letter * 23 + gap ? 2 : 1;
      const wide = Math.floor(Math.min(most, (w - 2 * side - (across - 1) * gap) / across));
      // Whole lines only, so that the last one is never cut and both pages end alike.
      const { leading } = sizesOf(el);
      const tall = Math.max(leading * 3, Math.floor((h - (w >= BUTTONS_FROM && h > 560 ? 72 : 24)) / leading) * leading);
      const next = { wide: Math.max(120, wide), tall, across, gap };
      onRoom(next.across * next.wide + (next.across - 1) * gap);
      setSize((was) => (was && was.wide === next.wide && was.tall === next.tall && was.across === next.across && was.gap === next.gap ? was : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [look, onRoom]);

  const turn = useCallback((by: 1 | -1): boolean => {
    const { page, of, part: p } = now.current;
    if (page + by >= 0 && page + by < of) {
      put(page + by, 'turn');
      tell();
      return true;
    }
    if (p + by < 0 || p + by >= parts.length) return false;
    going.current = { page: by > 0 ? 'first' : 'last' };
    entering.current = by;
    setPart(p + by);
    return true;
  }, [parts.length, put, tell]);

  const pane = useMemo<FlowPane>(
    () => ({
      go(spot) {
        const to = partOf(spot);
        going.current = { spot };
        if (to !== now.current.part) return setPart(to);
        const el = flow.current;
        const target = el && elementOf(el, spot.block);
        const s = now.current.size;
        if (!target || !s) return;
        going.current = null;
        put(Math.floor(columnOf(spot.offset ? boxOf(target, spot.offset) : (target.getClientRects()[0] ?? target.getBoundingClientRect())) / s.across));
        tell();
      },
      here,
      atEnd: () => now.current.part === parts.length - 1 && now.current.page >= now.current.of - 1,
      sees(stretch) {
        const el = flow.current;
        const target = el && elementOf(el, stretch.leaf.id);
        const { size: s, page } = now.current;
        return Boolean(target && s && Math.floor(columnOf(boxOf(target, stretch.from)) / s.across) === page);
      },
      key(key, shift) {
        switch (key) {
          case 'ArrowRight':
            return turn(leftward ? -1 : 1) || true;
          case 'ArrowLeft':
            return turn(leftward ? 1 : -1) || true;
          case 'ArrowDown':
          case 'PageDown':
            return turn(1) || true;
          case 'ArrowUp':
          case 'PageUp':
            return turn(-1) || true;
          case ' ':
            return turn(shift ? -1 : 1) || true;
          default:
            return false;
        }
      }
    }),
    [columnOf, here, leftward, partOf, parts.length, put, tell, turn]
  );
  useEffect(() => {
    onPane(pane);
    return () => onPane(null);
  }, [pane, onPane]);

  // ── Hands ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const drag = useRef<{ x: number; y: number; by: number; on: boolean; from: number } | null>(null);
  const swiped = useRef(false);
  const byMouse = useRef(false);
  const onDown = (e: React.PointerEvent) => {
    swiped.current = false;
    byMouse.current = e.pointerType === 'mouse';
    drag.current = e.pointerType === 'mouse' || !e.isPrimary ? null : { x: e.clientX, y: e.clientY, by: 0, on: false, from: performance.now() };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = flow.current;
    const { size: s, page, of, part: p } = now.current;
    if (!d || !el || !s) return;
    const marked = window.getSelection();
    if (marked && !marked.isCollapsed) return void (drag.current = null);
    d.by = e.clientX - d.x;
    if (!d.on) {
      if (Math.abs(e.clientY - d.y) > 12 && Math.abs(e.clientY - d.y) > Math.abs(d.by)) return void (drag.current = null);
      if (Math.abs(d.by) < 10) return;
      d.on = true;
    }
    // At either end it gives a little and comes back.
    const forward = (d.by < 0) !== leftward;
    const free = forward ? page < of - 1 || p < parts.length - 1 : page > 0 || p > 0;
    el.style.transition = 'none';
    el.style.transform = `translate3d(${(leftward ? 1 : -1) * (page * s.across * (s.wide + s.gap) - now.current.aside) + d.by * (free ? 1 : 0.25)}px, 0, 0)`;
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.on) return;
    swiped.current = true;
    const fast = Math.abs(d.by) / Math.max(1, performance.now() - d.from) > 0.4;
    if ((Math.abs(d.by) > SWIPE || (fast && Math.abs(d.by) > 16)) && turn((d.by < 0) !== leftward ? 1 : -1)) return;
    put(now.current.page, 'turn');
  };
  const onClick = (e: React.MouseEvent) => {
    if (swiped.current) {
      swiped.current = false;
      return e.preventDefault();
    }
    const el = e.target as HTMLElement;
    const box = area.current?.getBoundingClientRect();
    const words = flow.current?.parentElement?.getBoundingClientRect();
    if (!box || !words || el.closest('a,button:not([data-picture]),[data-mark],[data-more]') || (window.getSelection()?.toString() ?? '')) return;
    // A finger has the outer fifth of the page; a mouse, which also marks words and has the buttons, only what is beside them.
    const edge = byMouse.current ? words.left - box.left : box.width * EDGE;
    const by = e.clientX < box.left + edge ? -1 : e.clientX > box.right - edge ? 1 : 0;
    if (!by) return;
    // Used up here: the bar neither comes nor goes with it.
    e.preventDefault();
    turn((by > 0) !== leftward ? 1 : -1);
  };
  const wheel = useRef({ sum: 0, until: 0 });
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      if (e.ctrlKey || (e.target as HTMLElement).closest?.('[data-more]')) return;
      e.preventDefault();
      const w = wheel.current;
      if (e.timeStamp < w.until) return;
      w.sum = e.timeStamp - w.until > 600 ? 0 : w.sum;
      w.sum += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : leftward ? -e.deltaX : e.deltaX;
      if (Math.abs(w.sum) < WHEEL) return void (w.until = e.timeStamp);
      turn(w.sum > 0 ? 1 : -1);
      w.sum = 0;
      w.until = e.timeStamp + 260;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [leftward, turn]);
  /** A link reached with the keyboard may stand pages on. */
  const onFocus = (e: React.FocusEvent) => {
    const s = now.current.size;
    if (e.target === area.current || !flow.current?.contains(e.target) || !s) return;
    if (area.current) area.current.scrollLeft = 0;
    const page = Math.floor(columnOf(e.target.getBoundingClientRect()) / s.across);
    if (page !== now.current.page) {
      put(page);
      tell();
    }
  };

  /** A cover, a page of a comic: nothing but one picture stands in the middle of both pages. */
  const alone = useMemo(() => {
    const { from, to } = parts[part] ?? { from: 0, to: 0 };
    const [a, b] = [doc.chunks[from]?.from ?? 0, doc.chunks[to - 1]?.to ?? 0];
    const unit = doc.units[a];
    return b - a === 1 && unit?.as === 'block' && unit.block.as === 'picture';
  }, [doc, parts, part]);
  const list = useMemo(() => doc.chunks.slice(parts[part]?.from ?? 0, parts[part]?.to ?? 0), [doc, parts, part]);
  const wideEnough = (area.current?.clientWidth ?? 0) >= BUTTONS_FROM;
  const [first, last] = [part === 0 && at.page === 0, part === parts.length - 1 && at.page >= at.of - 1];
  return (
    <div
      ref={area}
      data-reader-scroll=""
      tabIndex={0}
      role="document"
      aria-label={label}
      className={cn('absolute inset-0 grid touch-pan-y place-items-center overflow-hidden bg-[var(--ds-canvas)] outline-none [overflow:clip]', FOCUS_RING_FLUSH)}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onClick={onClick}
      onFocus={onFocus}
    >
      {size ? (
        <div className="overflow-hidden [overflow:clip]" style={{ width: size.across * size.wide + (size.across - 1) * size.gap, height: size.tall }}>
          <div
            ref={flow}
            className="flow"
            data-turned=""
            data-alone={alone ? '' : undefined}
            data-face={type.face}
            data-wide={size.wide >= 480 ? '' : undefined}
            lang={doc.pages.language}
            dir={doc.direction}
            style={{ height: size.tall, columnWidth: size.wide, columnCount: size.across, columnGap: size.gap, columnFill: 'auto', '--flow-box': 'block', '--flow-tall': `${Math.max(80, size.tall - 72)}px`, willChange: 'transform' } as React.CSSProperties}
          >
            {list.map((chunk) => <ChunkBox key={chunk.index} chunk={chunk} />)}
            <span ref={end} aria-hidden="true" />
          </div>
        </div>
      ) : null}
      <div dir={doc.direction} className="contents">
        <Turner side="start" show={wideEnough} off={first} onTurn={() => turn(-1)} />
        <Turner side="end" show={wideEnough} off={last} onTurn={() => turn(1)} />
      </div>
    </div>
  );
};

/** Beside the page on a wide screen; on a phone only for the keyboard and the screen reader. */
const Turner: React.FC<{ side: 'start' | 'end'; show: boolean; off: boolean; onTurn: () => void }> = ({ side, show, off, onTurn }) => (
  <div className={cn('absolute top-1/2 -translate-y-1/2', side === 'start' ? 'start-3' : 'end-3', !show && 'sr-only focus-within:not-sr-only')}>
    <IconButton label={side === 'start' ? 'Page before' : 'Next page'} disabled={off} onClick={onTurn}>
      <Icon name={side === 'start' ? 'chevron-left' : 'chevron-right'} className="size-5 rtl:-scale-x-100" />
    </IconButton>
  </div>
);
