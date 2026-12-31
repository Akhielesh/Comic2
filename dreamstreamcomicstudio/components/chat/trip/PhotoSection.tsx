// What the place looks like: one strip of pictures to run a finger along, each with the name of who took it under it,
// always. A press opens the picture large, with the same credit and the page it is on.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { IconButton, LightboxDialog, prefersReducedMotion, RevealImage, Skeleton, useNearViewport, type LightboxItem } from '../../ds';
import { FOCUS_RING, RADIUS_CONTROL, WRAP_TEXT } from '../studioDesign';
import { otherPhotos, photosOf, type Photo } from './boardPhotos';
import type { TripSectionProps } from './contract';
import { QUIET, Section } from './listParts';
import { PhotoCredit } from './PlacePhoto';

export { coverOf, photosOf, type Photo } from './boardPhotos';
export { PhotoCredit } from './PlacePhoto';

const Picture: React.FC<{ photo: Photo; index: number; count: number; large: boolean; onOpen(index: number): void; onGone(src: string): void; tileRef(index: number, el: HTMLButtonElement | null): void }> = ({ photo, index, count, large, onOpen, onGone, tileRef }) => {
  const [near, isNear] = useNearViewport<HTMLElement>('300px');
  const [here, setHere] = useState(false);
  return (
    <figure ref={near} className={cn('m-0 shrink-0 snap-start', large ? 'w-[min(20rem,78vw)]' : 'w-[min(12.5rem,60vw)]')}>
      <button
        type="button"
        ref={(el) => tileRef(index, el)}
        onClick={() => onOpen(index)}
        onLoadCapture={() => setHere(true)}
        onErrorCapture={() => onGone(photo.src)}
        aria-label={`Open picture ${index + 1} of ${count}: ${photo.alt}`}
        className={`${cn('group/photo relative block aspect-[4/3] w-full cursor-zoom-in overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL)} ${FOCUS_RING}`}
      >
        {!here ? <Skeleton className="absolute inset-0 h-full w-full rounded-none" /> : null}
        {isNear ? (
          <RevealImage
            src={photo.small}
            alt=""
            revealKey={photo.small}
            referrerPolicy="no-referrer"
            fallback={null}
            className="transition-transform duration-[var(--ds-motion-slow)] ease-[var(--ds-ease-enter)] motion-safe:can-hover:group-hover/photo:scale-[1.03]"
          />
        ) : null}
      </button>
      <figcaption className={cn(QUIET, WRAP_TEXT, 'mt-1.5')}>
        <span className="block text-[13px] leading-5 text-[var(--ds-ink)]">{photo.alt}</span>
        <PhotoCredit photo={photo} />
      </figcaption>
    </figure>
  );
};

export const PhotoSection: React.FC<TripSectionProps> = ({ board, mode }) => {
  // The page leads its stops, days and places with their pictures: here are the ones it has not shown.
  // One that does not load leaves the row, and the rest close up.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const photos = useMemo(() => (mode === 'page' ? otherPhotos(board) : photosOf(board)).filter((p) => !gone.has(p.src)), [board, mode, gone]);
  const [open, setOpen] = useState<number | null>(null);
  const last = useRef(0);
  const strip = useRef<HTMLDivElement>(null);
  const tiles = useRef(new Map<number, HTMLButtonElement>());
  const [edges, setEdges] = useState({ back: false, on: false });
  const look = useCallback(() => {
    const el = strip.current;
    if (!el) return;
    const next = { back: el.scrollLeft > 4, on: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 };
    setEdges((was) => (was.back === next.back && was.on === next.on ? was : next));
  }, []);
  useEffect(() => {
    look();
    const el = strip.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [look, photos.length]);

  const items = useMemo<LightboxItem[]>(
    () => photos.map((p) => ({ key: p.src, src: p.src, thumb: p.small, alt: p.alt, caption: <><span className="block text-[var(--ds-ink)]">{p.alt}</span><PhotoCredit photo={p} /></> })),
    [photos]
  );
  if (!photos.length) return null;

  const show = (index: number) => {
    last.current = index;
    setOpen(index);
  };
  const go = (way: 1 | -1) => strip.current?.scrollBy({ left: way * strip.current.clientWidth * 0.8, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  const names = [...new Set(board.brief.stops.map((s) => s.name))].join(', ');

  return (
    <Section
      name="photos"
      title={mode === 'page' ? 'More pictures' : 'What it looks like'}
      tools={edges.back || edges.on ? (
        <span className="flex gap-1 coarse:hidden">
          <IconButton label="Earlier pictures" disabled={!edges.back} onClick={() => go(-1)}><ChevronLeft /></IconButton>
          <IconButton label="More pictures" disabled={!edges.on} onClick={() => go(1)}><ChevronRight /></IconButton>
        </span>
      ) : undefined}
    >
      <div
        ref={strip}
        onScroll={look}
        role="group"
        aria-label={`Pictures of ${names}`}
        // The focus ring of a picture needs a little room inside a box that scrolls.
        className="relative -mx-1 flex snap-x scroll-px-1 gap-3 overflow-x-auto overscroll-x-contain px-1 pb-1 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {photos.map((p, i) => (
          <Picture
            key={p.src}
            photo={p}
            index={i}
            count={photos.length}
            large={mode === 'page'}
            onOpen={show}
            onGone={(src) => setGone((was) => new Set(was).add(src))}
            tileRef={(index, el) => {
              if (el) tiles.current.set(index, el);
              else tiles.current.delete(index);
            }}
          />
        ))}
      </div>
      <LightboxDialog
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) setOpen(null);
        }}
        items={items}
        index={open ?? last.current}
        onIndexChange={show}
        label={`Pictures of ${names}`}
        referrerPolicy="no-referrer"
        returnFocus={() => tiles.current.get(last.current)}
      />
    </Section>
  );
};
