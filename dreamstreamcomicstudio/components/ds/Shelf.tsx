/**
 * Shelf — a titled row of cards that scrolls sideways (redesign plan §4; Discover's home, the studio Home): an `<h2>`,
 * "See all", a snap scroller and, on fine pointers only, ← → buttons that move it by a page. On touch the row is
 * swiped (no arrows to miss with a thumb). The scroller fades its content at an edge only while there is more to
 * scroll that way (`ds-fade-edge-x`, styles/ds-motion.css).
 *
 *   empty    renders NOTHING: Discover hides empty rails, never shows one with a "no results" line;
 *   loading  one row of skeleton cards at the shelf's card width;
 *   error    an inline row "Couldn't load {title} · Retry" (the rest of the page keeps working). It is a polite
 *            status, never an alert: a page with several failed shelves must not fire several assertive
 *            interruptions at load (§9, one polite announcer; calm copy).
 *
 * The arrows say where they go ("Scroll Trending left"), are disabled at the ends (or, with `fit`, hidden there), and
 * jump instead of gliding under reduced motion. Below the fold a shelf can skip rendering work until it is near (`deferRender`:
 * content-visibility:auto with its intrinsic height). Cards are list items; the shelf's heading is h2 so a
 * card's h3 follows it (§9 headings: h1 page → h2 shelf → h3 card).
 *
 * `fit` (the public Library): the cards take the width at which whole cards fill the row and the next one still peeks
 * in at its end (`fitCards`), an arrow moves by exactly that many cards, and it is hidden at the end it cannot pass; the
 * scroller may run into the page's gutter (its own side padding), and a focus ring is never cut by its edge. "See all"
 * stands after the arrows there, so the room a hidden arrow keeps is never a hole between two controls.
 */
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { DENSITY, FOCUS_RING } from './recipes';
import { Skeleton } from './Skeleton';
import { useReducedMotion } from './useReducedMotion';

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Whether the primary pointer is fine (a mouse or trackpad): the shelf arrows only show there. Live. */
export function useFinePointer(): boolean {
  const query = '(pointer: fine)';
  const read = () => {
    try {
      return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    } catch {
      return false;
    }
  };
  const [fine, setFine] = useState(read);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const sync = () => setFine(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);
  return fine;
}

/** With `fit`: the least of the next card that shows past the last whole one. */
export const SHELF_PEEK_PX = 40;
/** With `fit`: a card grows at most this much to fill the row. */
const FIT_MAX = 1.2;

/**
 * How many whole cards a row holds and how wide each is, so that they fill `width` (the row's own width) and at least
 * SHELF_PEEK_PX of the next one shows, in the gutter after the row (`after`) or, where that is narrower, inside it.
 */
export function fitCards(width: number, cardPx: number, gap: number, after = 0): { count: number; cardPx: number } {
  if (!(width > 0) || !(cardPx > 0)) return { count: 1, cardPx };
  const room = after - gap >= SHELF_PEEK_PX ? width + gap : width + after - SHELF_PEEK_PX;
  const count = Math.max(1, Math.round(room / (cardPx + gap)));
  const fitted = room / count - gap;
  // One large card on a phone would have to grow a great deal: it keeps its size, and more of the next one shows.
  return { count, cardPx: Math.floor((fitted > cardPx * FIT_MAX ? cardPx : fitted) * 100) / 100 };
}

export interface ShelfProps<T> {
  title: string;
  items: readonly T[];
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  /** The card width in px (layout.ts `discover.shelfCardPx`), or one for the row's width. */
  cardPx: number | ((rowPx: number) => number);
  /** Whole cards fill the row and the next one peeks in; the arrows are hidden at the ends. */
  fit?: boolean;
  /** The space between cards in px. */
  gapPx?: number;
  /** "See all" (a link with href, or a button); `name` is what it is read out as ("See all Trending"). */
  seeAll?: { href?: string; onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void; label?: string; name?: string };
  /** A quiet control of the shelf's own, before See all (a small menu). */
  actions?: React.ReactNode;
  loading?: boolean;
  /** The shelf failed to load: an inline row with Retry instead of the cards. */
  error?: boolean;
  onRetry?: () => void;
  /** Below the fold: skip layout and paint until it is near (content-visibility:auto). */
  deferRender?: boolean;
  /** How many skeleton cards to show while loading. */
  skeletonCount?: number;
  /** What a skeleton card is, for a shelf whose cards are not a cover over a line. */
  skeleton?: React.ReactNode;
  className?: string;
}

export function Shelf<T>({ title, items, getKey, renderItem, cardPx: wanted, fit = false, gapPx = 12, seeAll, actions, loading = false, error = false, onRetry, deferRender = false, skeletonCount = 4, skeleton, className }: ShelfProps<T>) {
  const headingId = useId();
  const fine = useFinePointer();
  const reduced = useReducedMotion();
  const scroller = useRef<HTMLUListElement>(null);
  // null until measured: the arrows mount with their final state, so a disabled arrow never fades in after load.
  const [edges, setEdges] = useState<{ start: boolean; end: boolean } | null>(null);
  const baseCard = (row: number) => (typeof wanted === 'function' ? wanted(row) : wanted);
  const [cards, setCards] = useState(() => ({ count: 0, cardPx: baseCard(0) }));
  const cardPx = fit || typeof wanted === 'function' ? cards.cardPx : wanted;
  const arrows = useRef<Partial<Record<'prev' | 'next', HTMLButtonElement | null>>>({});

  const measureEdges = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const at = Math.abs(el.scrollLeft);
    setEdges((prev) => {
      const next = { start: at <= 1, end: at >= max - 1 };
      return prev && prev.start === next.start && prev.end === next.end ? prev : next;
    });
  }, []);
  const measure = useCallback(() => {
    const el = scroller.current;
    if (el && (fit || typeof wanted === 'function')) {
      const style = window.getComputedStyle(el);
      const [before, after] = [parseFloat(style.paddingInlineStart) || 0, parseFloat(style.paddingInlineEnd) || 0];
      const row = Math.max(0, el.clientWidth - before - after);
      const base = typeof wanted === 'function' ? wanted(row) : wanted;
      const next = fit ? fitCards(row, base, gapPx, after) : { count: 0, cardPx: base };
      setCards((prev) => (prev.count === next.count && prev.cardPx === next.cardPx ? prev : next));
    }
    measureEdges();
  }, [fit, gapPx, wanted, measureEdges]);

  // Measured before the first paint, so the arrows never flip (and transition) right after load.
  useIsoLayoutEffect(() => measure(), [measure, items.length, loading, error, cardPx]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, items.length]);

  // An arrow that hides under the focus hands it to the other one.
  useIsoLayoutEffect(() => {
    if (!fit || !edges) return;
    const { prev, next } = arrows.current;
    if (edges.end && !edges.start && document.activeElement === next) prev?.focus({ preventScroll: true });
    else if (edges.start && !edges.end && document.activeElement === prev) next?.focus({ preventScroll: true });
  }, [fit, edges]);

  if (!loading && !error && items.length === 0) return null;

  const page = (dir: -1 | 1) => {
    const el = scroller.current;
    if (!el) return;
    const rtl = typeof window !== 'undefined' && window.getComputedStyle(el).direction === 'rtl';
    const step = fit && cards.count ? cards.count * (cardPx + gapPx) : Math.max(cardPx, el.clientWidth - cardPx);
    const by = step * dir * (rtl ? -1 : 1);
    if (typeof el.scrollBy === 'function') el.scrollBy({ left: by, behavior: reduced ? 'auto' : 'smooth' });
    else el.scrollLeft += by;
  };

  const seeAllControl = seeAll && (seeAll.href || seeAll.onClick) && !error && items.length > 0 ? (
    seeAll.href ? (
      <a href={seeAll.href} aria-label={seeAll.name} className={`inline-flex items-center rounded-[var(--ds-radius-sm)] text-[13px] font-medium text-[var(--ds-ink)] underline-offset-4 hover:underline coarse:px-2 ${DENSITY.coarseSquare} ${FOCUS_RING}`}>
        {seeAll.label ?? 'See all'}
      </a>
    ) : (
      <Button variant="link" size="sm" aria-label={seeAll.name} onClick={seeAll.onClick}>
        {seeAll.label ?? 'See all'}
      </Button>
    )
  ) : null;

  return (
    <section
      aria-labelledby={headingId}
      data-slot="shelf"
      className={cn('flex min-w-0 flex-col gap-2', className)}
      style={deferRender ? { contentVisibility: 'auto', containIntrinsicSize: `auto ${Math.round(cardPx * 1.5 + 96)}px` } : undefined}
    >
      <div className={cn('flex min-w-0 items-center justify-between gap-3', fit && 'flex-wrap gap-y-0')}>
        <h2 id={headingId} className={cn('m-0 min-w-0 text-[length:var(--ds-text-lg)] font-semibold leading-6 text-[var(--ds-ink)]', fit ? '[overflow-wrap:anywhere]' : 'truncate')}>
          {title}
        </h2>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          {!fit && seeAllControl}
          {fine && !error && items.length > 0 && edges && !(fit && edges.start && edges.end) ? (
            <>
              <IconButton
                ref={(el) => {
                  arrows.current.prev = el;
                }}
                label={`Scroll ${title} left`}
                size="sm"
                disabled={edges.start}
                className={fit && edges.start ? 'invisible' : undefined}
                onClick={() => page(-1)}
                data-shelf-arrow="prev"
              >
                <ChevronLeft />
              </IconButton>
              <IconButton
                ref={(el) => {
                  arrows.current.next = el;
                }}
                label={`Scroll ${title} right`}
                size="sm"
                disabled={edges.end}
                className={fit && edges.end ? 'invisible' : undefined}
                onClick={() => page(1)}
                data-shelf-arrow="next"
              >
                <ChevronRight />
              </IconButton>
            </>
          ) : null}
          {fit && seeAllControl}
        </div>
      </div>
      {error ? (
        <div role="status" data-slot="shelf-error" className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5 text-[var(--ds-muted)]">
          <span>Couldn't load {title}</span>
          {onRetry ? (
            <>
              <span aria-hidden="true">·</span>
              <Button variant="link" size="sm" onClick={onRetry} className={cn('h-auto p-0', DENSITY.coarseSquare)}>
                Retry
              </Button>
            </>
          ) : null}
        </div>
      ) : (
        <ul
          ref={scroller}
          role="list"
          aria-labelledby={headingId}
          aria-busy={loading || undefined}
          onScroll={measureEdges}
          // `relative`: a card's screen-reader words are clipped with their card, never left to widen the page.
          // The edge fade is a scroll-driven animation: only where motion is allowed.
          className={cn('relative m-0 flex min-w-0 list-none snap-x snap-mandatory overflow-x-auto scroll-smooth motion-reduce:scroll-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', fit ? '-my-1 px-0 py-1' : 'p-0 pb-1', !reduced && 'ds-fade-edge-x')}
          style={{ gap: gapPx }}
        >
          {loading
            ? Array.from({ length: Math.max(1, skeletonCount) }, (_, i) => (
                <li key={`skeleton-${i}`} className="shrink-0 snap-start" style={{ width: cardPx }} aria-hidden="true">
                  {skeleton ?? (
                    <>
                      <Skeleton className="w-full" style={{ aspectRatio: '2 / 3' }} />
                      <Skeleton className="mt-2 h-4 w-3/4" />
                    </>
                  )}
                </li>
              ))
            : items.map((item, i) => (
                <li key={getKey(item, i)} className="shrink-0 snap-start" style={{ width: cardPx }}>
                  {renderItem(item, i)}
                </li>
              ))}
        </ul>
      )}
    </section>
  );
}
