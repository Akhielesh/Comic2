// Reading by scrolling. Only the stretches near the view are on the page; the rest is room of about the right height. While
// somebody scrolls nothing under their eyes is ever moved: when a stretch above turns out taller or shorter than thought,
// the room above it gives, and the scroll bar is put right in the next quiet moment.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { cn } from '../../../lib/utils';
import { FOCUS_RING_FLUSH } from '../../chat/studioDesign';
import { ChunkBox } from './Blocks';
import type { FlowDoc, Spot, Stretch } from './flowDoc';
import { Heights } from './heights';
import { anchorsIn, boxOf, elementOf, sizesOf, spotFrom, TOP, type FlowPane, type PaneProps } from './pane';

/** Drawn above and below the view, in views; more is fetched when less than `LOW` of it is left. */
const ABOVE = 1.3;
const BELOW = 1.8;
const LOW = 0.6;
/** Marked words stay on the page while one scrolls on, up to this many stretches away. */
const HELD = 40;
const QUIET_MS = 180;
const TOLD_MS = 160;
/** From here on a Word file lies on a sheet of its own. */
export const SHEET_FROM = 720;

interface Window {
  from: number;
  to: number;
}
type Go = { spot: Spot; how: 'start' | 'show' | 'line'; line?: number; smooth?: boolean };

const around = (doc: FlowDoc, spot: Spot | null): Window => {
  const chunk = spot ? doc.chunkOfUnit(spot.unit) : 0;
  return { from: Math.max(0, chunk - 1), to: Math.min(doc.chunks.length, chunk + 3) };
};

export const ScrollPages: React.FC<PaneProps & { foot?: React.ReactNode }> = ({ doc, type, label, start, onPane, onMoved, onRoom, still, foot }) => {
  const scroller = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState<Window>(() => around(doc, start));
  const shown = useRef(near);
  shown.current = near;
  const [width, setWidth] = useState(0);
  const widthNow = useRef(width);
  widthNow.current = width;
  const sheet = doc.kind === 'doc' && width >= SHEET_FROM;
  const heights = useRef<Heights | null>(null);
  /** How tall the room above is made now. It may differ from what it should be until things are quiet. */
  const above = useRef(0);
  const going = useRef<Go | null>(start ? { spot: start, how: 'start' } : null);
  /** The stretch at the top of the view, and how far from the first line it stood: it stays there whatever happens above it. */
  const held = useRef<{ chunk: number; y: number } | null>(null);
  /** What is being read and how far from the first line, to come back to when the text is set another way. */
  const reading = useRef<{ spot: Spot; line: number } | null>(null);
  const touched = useRef(false);
  const moved = useRef(onMoved);
  moved.current = onMoved;

  const boxes = (): HTMLElement[] => Array.from(page.current?.querySelectorAll<HTMLElement>(':scope > [data-chunk]') ?? []);
  const top = (): number => scroller.current?.getBoundingClientRect().top ?? 0;
  /** Where the first line stands: under the bar of a phone, which lies over the page. */
  const line = (): number => top() + (parseFloat(scroller.current?.style.paddingTop ?? '') || 0) + TOP;

  const hold = useCallback(() => {
    const y = top();
    const el = boxes().find((b) => b.getBoundingClientRect().bottom > y) ?? null;
    held.current = el ? { chunk: Number(el.dataset.chunk), y: el.getBoundingClientRect().top - line() } : null;
  }, []);

  const here = useCallback((): Spot | null => {
    const at = line();
    for (const box of boxes()) {
      if (box.getBoundingClientRect().bottom <= at) continue;
      for (const el of anchorsIn(box)) if (el.getBoundingClientRect().bottom > at + 2) return spotFrom(doc, el, (b) => b.bottom > at + 2);
    }
    return null;
  }, [doc]);

  const room = useCallback(() => {
    const h = heights.current;
    if (!h || !over.current || !under.current) return;
    over.current.style.height = `${Math.max(0, above.current)}px`;
    under.current.style.height = `${Math.max(0, h.above(doc.chunks.length) - h.above(shown.current.to))}px`;
  }, [doc]);

  /** The stretches the view needs, or null when it has them. */
  const wanted = useCallback((): Window | null => {
    const el = scroller.current;
    const h = heights.current;
    const all = boxes();
    if (!el || !h || !all.length) return null;
    const { from, to } = shown.current;
    const view = el.clientHeight;
    const y = top();
    const [first, last] = [all[0].getBoundingClientRect().top - y, all[all.length - 1].getBoundingClientRect().bottom - y];
    if ((from === 0 || first <= -LOW * view) && (to === doc.chunks.length || last >= (1 + LOW) * view)) return null;
    // Where a stretch would stand, from the first one drawn.
    const at = (i: number): number => first + h.above(i) - h.above(from);
    let a = from;
    while (a > 0 && at(a) > -ABOVE * view) a -= 1;
    while (a < doc.chunks.length - 1 && at(a + 1) <= -ABOVE * view) a += 1;
    let b = Math.max(a + 1, Math.min(to, doc.chunks.length));
    while (b > a + 1 && at(b - 1) >= (1 + BELOW) * view) b -= 1;
    while (b < doc.chunks.length && at(b) < (1 + BELOW) * view) b += 1;
    const marked = window.getSelection();
    if (marked && !marked.isCollapsed)
      for (const node of [marked.anchorNode, marked.focusNode]) {
        const chunk = Number((node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-chunk]')?.dataset.chunk ?? NaN);
        if (!page.current?.contains(node) || Number.isNaN(chunk)) continue;
        if (chunk < a && a - chunk < HELD) a = chunk;
        if (chunk >= b && chunk - b < HELD) b = chunk + 1;
      }
    return a === from && b === to ? null : { from: a, to: b };
  }, [doc]);

  /** After every drawing: measure, keep the words where they were, or go where somebody wants to be. */
  const settle = useCallback(() => {
    const el = scroller.current;
    const h = heights.current;
    if (!el || !h) return;
    for (const box of boxes()) h.set(Number(box.dataset.chunk), box.getBoundingClientRect().height);
    const { from } = shown.current;
    const go = going.current;
    if (go) {
      const target = page.current && elementOf(page.current, go.spot.block);
      above.current = Math.round(h.above(from));
      room();
      const box = target ? boxOf(target, go.spot.offset) : boxes().find((b) => Number(b.dataset.chunk) === doc.chunkOfUnit(go.spot.unit))?.getBoundingClientRect();
      if (box) {
        const y = top();
        const first = line();
        const to = go.how === 'show' ? y + Math.max(first - y, el.clientHeight * 0.24) : go.how === 'line' ? first + (go.line ?? 0) : first;
        if (go.how !== 'show' || box.top < first - 4 || box.bottom > y + el.clientHeight - 56) {
          if (go.smooth && Math.abs(box.top - to) < el.clientHeight * 3) el.scrollTo({ top: el.scrollTop + box.top - to, behavior: 'smooth' });
          else el.scrollTop += box.top - to;
        }
      }
      going.current = null;
      if (target) reading.current = { spot: go.spot, line: boxOf(target, go.spot.offset).top - line() };
      hold();
    } else {
      const keep = held.current;
      const box = keep && boxes().find((b) => Number(b.dataset.chunk) === keep.chunk);
      if (keep && box) above.current -= box.getBoundingClientRect().top - line() - keep.y;
      const should = Math.round(h.above(from));
      if (from === 0 ? Math.abs(above.current) > 0.1 : above.current < 0) {
        const by = should - above.current;
        above.current = should;
        room();
        el.scrollTop += by;
      } else room();
    }
    const next = wanted();
    if (next) {
      hold();
      setNear(next);
    }
  }, [doc, hold, room, wanted]);

  const go = useCallback(
    (next: Go) => {
      const chunk = doc.chunkOfUnit(next.spot.unit);
      const { from, to } = shown.current;
      going.current = next;
      if (chunk >= from && chunk < to) return settle();
      const drawn = around(doc, next.spot);
      going.current = { ...next, smooth: false };
      above.current = Math.round(heights.current?.above(drawn.from) ?? 0);
      setNear(drawn);
    },
    [doc, settle]
  );

  const tune = useCallback((): boolean => {
    const el = scroller.current;
    const box = page.current;
    if (!el || !box) return false;
    const { size, leading } = sizesOf(box);
    const style = getComputedStyle(box);
    const now = { width: Math.max(120, box.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)), size, leading };
    if (heights.current) return heights.current.tune(now);
    heights.current = new Heights(doc, now);
    above.current = heights.current.above(shown.current.from);
    return true;
  }, [doc]);

  // The way the text is set, or the room it has, is another one: the same words stay in view.
  const look = `${type.size} ${type.face} ${type.width} ${type.spacing} ${width}`;
  useLayoutEffect(() => {
    if (!tune()) return;
    if ((scroller.current?.scrollTop ?? 0) < 1 && !going.current) held.current = null;
    else if (!going.current && reading.current) going.current = { spot: reading.current.spot, how: 'line', line: reading.current.line };
    settle();
    // Drawn again by the next effect when other stretches are needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look]);
  useLayoutEffect(settle, [near, settle]);

  // ── Moving ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const told = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quiet = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tell = useCallback(() => {
    // The lines have run anew into another width, and the words that were read are not back at their place yet.
    if (widthNow.current && scroller.current && scroller.current.clientWidth !== widthNow.current) return;
    const spot = here();
    if (spot && page.current) {
      const el = elementOf(page.current, spot.block);
      if (el) reading.current = { spot, line: boxOf(el, spot.offset).top - line() };
    }
    moved.current();
  }, [here]);
  /** Nobody is moving anything: the room above becomes what it should be, and the scroll bar with it. */
  const putRight = useCallback(() => {
    const el = scroller.current;
    const h = heights.current;
    if (!el || !h) return;
    if (touched.current) return void (quiet.current = setTimeout(putRight, QUIET_MS));
    const should = Math.round(h.above(shown.current.from));
    const by = should - above.current;
    if (Math.abs(by) < 0.5) return;
    above.current = should;
    if (by < 0) el.scrollTop += by;
    room();
    if (by > 0) el.scrollTop += by;
    hold();
  }, [hold, room]);
  const onScroll = useCallback(() => {
    const next = wanted();
    if (next) {
      hold();
      // A jump with the scroll bar leaves nothing to hold on to.
      if (!held.current || held.current.chunk < next.from || held.current.chunk >= next.to) {
        above.current += (heights.current?.above(next.from) ?? 0) - (heights.current?.above(shown.current.from) ?? 0);
        held.current = null;
      }
      const el = scroller.current;
      const bottom = Boolean(el && el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2);
      flushSync(() => setNear(next));
      // Pulled all the way down, it is at the end, however tall that turned out.
      if (el && bottom && next.to === doc.chunks.length) el.scrollTop = el.scrollHeight;
    }
    hold();
    told.current ??= setTimeout(() => {
      told.current = null;
      tell();
    }, TOLD_MS);
    if (quiet.current) clearTimeout(quiet.current);
    quiet.current = setTimeout(putRight, QUIET_MS);
  }, [doc, hold, putRight, tell, wanted]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const down = () => (touched.current = true);
    const up = () => (touched.current = false);
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchend', up, { passive: true });
    el.addEventListener('touchcancel', up, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
      if (told.current) clearTimeout(told.current);
      if (quiet.current) clearTimeout(quiet.current);
      told.current = quiet.current = null;
    };
  }, [onScroll]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    // At once, before anything of it is seen: else what moved up by itself would be taken for what is being read.
    const watch = new ResizeObserver(() => el.clientWidth !== widthNow.current && flushSync(() => setWidth(el.clientWidth)));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // A stretch that turns out another height later on: letters that arrive, a picture that does not.
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver((entries) => {
      const h = heights.current;
      if (h && entries.some((e) => (e.target as HTMLElement).isConnected && h.set(Number((e.target as HTMLElement).dataset.chunk), e.target.getBoundingClientRect().height))) settle();
    });
    for (const box of boxes()) watch.observe(box);
    return () => watch.disconnect();
  }, [near, settle]);

  // ── What the reader asks for ───────────────────────────────────────────────────────────────────────────────────────
  const pane = useMemo<FlowPane>(
    () => ({
      go: (spot, how) => go({ spot, how: how?.start ? 'start' : 'show', smooth: how?.smooth && !still }),
      here,
      atEnd: () => {
        const el = scroller.current;
        return Boolean(el && shown.current.to === doc.chunks.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 4);
      },
      sees: (stretch: Stretch) => {
        const el = scroller.current;
        const target = page.current && elementOf(page.current, stretch.leaf.id);
        if (!el || !target) return false;
        const box = boxOf(target, stretch.from);
        return box.top >= top() && box.bottom <= top() + el.clientHeight;
      },
      key: () => false
    }),
    [doc, go, here, still]
  );
  useEffect(() => {
    onPane(pane);
    tell();
    return () => onPane(null);
  }, [pane, onPane, tell]);

  const last = doc.chunks.length - 1;
  const pad = sheet ? 72 : width >= 560 ? 40 : 20;
  useLayoutEffect(() => {
    if (width && page.current) onRoom(Math.min(width - 2 * pad, sizesOf(page.current).measure));
  }, [width, pad, onRoom, type.size, type.width]);
  const list = useMemo(() => doc.chunks.slice(near.from, near.to), [doc, near]);
  return (
    <div
      ref={scroller}
      data-reader-scroll=""
      tabIndex={0}
      role="document"
      aria-label={label}
      style={{ '--flow-desk': 'color-mix(in srgb, var(--ds-ink) 6%, var(--ds-canvas))' } as React.CSSProperties}
      className={cn('absolute inset-0 touch-pan-y overflow-y-auto overflow-x-hidden overscroll-contain outline-none [overflow-anchor:none]', sheet ? 'bg-[var(--flow-desk)]' : 'bg-[var(--ds-canvas)]', FOCUS_RING_FLUSH)}
    >
      <div
        ref={page}
        className={cn('flow mx-auto', sheet && 'my-7 border border-[var(--ds-hairline)] bg-[var(--ds-surface)]')}
        data-face={type.face}
        data-wide={width >= 560 ? '' : undefined}
        data-sheet={sheet ? '' : undefined}
        lang={doc.pages.language}
        dir={doc.direction}
        style={{ '--flow-pad': `${pad}px`, paddingInline: `${pad}px`, maxWidth: `calc(var(--read-measure, 36em) + ${2 * pad}px)` } as React.CSSProperties}
      >
        <div ref={over} aria-hidden="true" />
        {list.map((chunk) => {
          const opens = chunk.index > 0 && doc.kind === 'book' && doc.chunks[chunk.index - 1].chapter !== chunk.chapter;
          return (
            <ChunkBox key={chunk.index} chunk={chunk} className={cn(chunk.index === 0 && (sheet ? 'pt-12' : 'pt-8'), opens && 'pt-20', chunk.index === last && (sheet ? 'pb-16' : 'pb-24'))}>
              {chunk.index === last ? foot : null}
            </ChunkBox>
          );
        })}
        <div ref={under} aria-hidden="true" />
      </div>
    </div>
  );
};

