import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { IconButton } from '../../ds/IconButton';
import { FOCUS_RING, RADIUS_PANEL, WIDGET_CAPTION } from '../studioDesign';
import { CARD_GAP, evenCards, layoutCards, type CardSize } from './kit/cardSet';
import { CardLimitContext, CardSlotContext, ScaleGroup } from './kit/flow';
import { prefersReducedMotion, useMeasure } from './kit/measure';
import './kit/glance.css';

// Several cards of one answer. They are laid out by what they are (kit/cardSet.ts): small ones stand beside each other
// when each has the width it needs, big ones follow each other down the page, and only a set too long for either is a
// row to swipe, with the next card showing at its edge. This owns the layout, never the cards.

export interface GalleryItem {
  /** Stable React key for the card. */
  key: string | number;
  /** The fully-wrapped card node (WidgetFrame + boundary already applied upstream). */
  node: React.ReactNode;
  /** Wide or interactive cards (maps, itineraries, code) take the whole row when they are open. */
  wide?: boolean;
}

/** The width a card takes in a row to swipe: as wide as it needs, and always narrow enough to show the next one. */
const SWIPE_WIDTH: Record<CardSize, string> = { glance: 'w-[min(80%,17rem)]', card: 'w-[min(88%,20.5rem)]', wide: 'w-[min(92%,38rem)]' };
/** The most a full card takes in a row to swipe (px). Past it the card ends on a whole line, with a way to the rest. */
const SWIPE_HEIGHT = 420;
/** Twelve columns divide evenly into rows of one, two, three and four cards. */
const COLUMNS = 12;

/**
 * One card's place. The card says how big it came up, and that is all the set needs to know about it. No `label`: it is
 * the only card, so it stands in the answer as if there were no set.
 */
const Place: React.FC<{ id: GalleryItem['key']; onSize: (id: GalleryItem['key'], compact: boolean) => void; children: React.ReactNode; className?: string; style?: React.CSSProperties; label?: string }> = ({ id, onSize, children, label, ...rest }) => {
  const report = useCallback((compact: boolean) => onSize(id, compact), [id, onSize]);
  return (
    <div {...rest} role={label ? 'group' : undefined} aria-label={label}>
      <CardSlotContext.Provider value={label ? report : null}>{children}</CardSlotContext.Provider>
    </div>
  );
};

/** One card is drawn here too, on its own terms, so that it is the same card when a second one joins it mid-answer. */
export const WidgetGallery: React.FC<{ items: GalleryItem[] }> = ({ items }) => {
  const alone = items.length === 1;
  const [attach, { width }, track] = useMeasure<HTMLDivElement>();
  const [compact, setCompact] = useState<Record<string, boolean>>({});
  const onSize = useCallback((id: GalleryItem['key'], is: boolean) => setCompact((was) => (was[id] === is ? was : { ...was, [id]: is })), []);

  const sizes = items.map<CardSize>((item) => (compact[item.key] ? 'glance' : item.wide ? 'wide' : 'card'));
  const signature = sizes.join();
  const layout = useMemo(() => layoutCards(signature ? (signature.split(',') as CardSize[]) : [], width), [signature, width]);
  const swipe = !alone && layout.kind === 'swipe';
  const span = new Map<number, number>();
  if (layout.kind === 'rows') layout.rows.forEach((row) => row.forEach((i) => span.set(i, COLUMNS / row.length)));

  // Cards of a row that are nearly the same height end on one line; the others end where they end.
  const [even, setEven] = useState<readonly number[]>([]);
  useLayoutEffect(() => {
    const el = track.current;
    if (!el || alone) return;
    const rows = layout.kind === 'rows' ? layout.rows : [signature.split(',').map((_, i) => i)];
    const measure = () => {
      // Their own heights: read with the stretching off, before anything is painted.
      const cards = [...el.children] as HTMLElement[];
      const held = cards.map((card) => card.style.alignSelf);
      cards.forEach((card) => (card.style.alignSelf = 'start'));
      const next = evenCards(rows, cards.map((card) => card.offsetHeight));
      cards.forEach((card, i) => (card.style.alignSelf = held[i]));
      setEven((was) => (was.join() === next.join() ? was : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    [...el.children].forEach((card) => watch.observe(card));
    return () => watch.disconnect();
  }, [alone, layout, signature, track]);

  // Which cards of a swipe row are in view, for the count and the arrows.
  const [seen, setSeen] = useState({ first: 0, last: 0, start: true, end: false });
  const look = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const left = el.scrollLeft;
    const right = left + el.clientWidth;
    let first = -1;
    let last = 0;
    ([...el.children] as HTMLElement[]).forEach((card, i) => {
      const x = card.offsetLeft - el.offsetLeft;
      const inView = Math.min(right, x + card.offsetWidth) - Math.max(left, x) > card.offsetWidth * 0.6;
      if (!inView) return;
      if (first < 0) first = i;
      last = i;
    });
    const next = { first: Math.max(0, first), last: Math.max(first, last, 0), start: left <= 2, end: right >= el.scrollWidth - 2 };
    setSeen((was) => (was.first === next.first && was.last === next.last && was.start === next.start && was.end === next.end ? was : next));
  }, [track]);
  useEffect(() => {
    const el = track.current;
    if (!swipe || !el) return;
    look();
    el.addEventListener('scroll', look, { passive: true });
    return () => el.removeEventListener('scroll', look);
  }, [swipe, look, track, items.length, width]);

  const page = (dir: -1 | 1) => {
    const el = track.current;
    const card = el?.children[dir > 0 ? Math.min(items.length - 1, seen.last + 1) : Math.max(0, seen.first - 1)] as HTMLElement | undefined;
    if (!el || !card) return;
    const x = card.offsetLeft - el.offsetLeft;
    // Forward brings the next card to the start; back brings the one before to the end, so nothing is skipped.
    el.scrollTo({ left: dir > 0 ? x : x + card.offsetWidth - el.clientWidth, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    // A chart inside a card has its own use for the arrows.
    if (e.target !== e.currentTarget || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    page(e.key === 'ArrowRight' ? 1 : -1);
  };

  return (
    <ScaleGroup>
      <CardLimitContext.Provider value={swipe ? SWIPE_HEIGHT : null}>
        <div className="min-w-0">
          <div
            ref={attach}
            role={alone ? undefined : 'group'}
            aria-roledescription={swipe ? 'carousel' : undefined}
            aria-label={alone ? undefined : `${items.length} cards`}
            data-card-set={alone ? undefined : layout.kind}
            tabIndex={swipe ? 0 : undefined}
            onKeyDown={swipe ? onKeyDown : undefined}
            className={swipe ? cn('ds-fade-edge-x flex snap-x snap-proximity overflow-x-auto overscroll-x-contain', RADIUS_PANEL, FOCUS_RING) : alone ? undefined : 'grid'}
            style={alone ? undefined : swipe ? { columnGap: CARD_GAP } : { columnGap: CARD_GAP, gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}
          >
            {items.map((item, i) => (
              <Place
                key={item.key}
                id={item.key}
                onSize={onSize}
                label={alone ? undefined : `Card ${i + 1} of ${items.length}`}
                className={cn('min-w-0', swipe && cn('shrink-0 snap-start', SWIPE_WIDTH[sizes[i]]))}
                style={alone ? undefined : { alignSelf: even.includes(i) ? 'stretch' : 'start', ...(swipe ? undefined : { gridColumn: `span ${span.get(i) ?? COLUMNS}` }) }}
              >
                {item.node}
              </Place>
            ))}
          </div>
          {swipe && (
            <div className="flex h-8 items-center justify-between gap-2">
              <p className={cn('m-0', WIDGET_CAPTION)}>
                {seen.last > seen.first ? `${seen.first + 1} to ${seen.last + 1} of ${items.length}` : `${seen.first + 1} of ${items.length}`}
              </p>
              <div className="-mr-1 flex coarse:hidden">
                <IconButton label="Previous cards" size="sm" disabled={seen.start} onClick={() => page(-1)}>
                  <ChevronLeft className="size-4" />
                </IconButton>
                <IconButton label="More cards" size="sm" disabled={seen.end} onClick={() => page(1)}>
                  <ChevronRight className="size-4" />
                </IconButton>
              </div>
            </div>
          )}
        </div>
      </CardLimitContext.Provider>
    </ScaleGroup>
  );
};
