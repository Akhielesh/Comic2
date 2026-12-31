// A photo of a real place, large enough to judge it by, with the name of who took it. A press opens the pictures of the
// whole list in the viewer, so one can be held against the next. A picture that does not come leaves without a trace.
import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { TripImage } from '../../../shared/trip/types';
import { cn } from '../../../lib/utils';
import { LightboxDialog, RevealImage, useNearViewport, type LightboxItem } from '../../ds';
import { COARSE_HIT_AREA } from '../../ds/layout';
import { safeHref } from '../artifacts/kit';
import { FOCUS_RING, RADIUS_CONTROL, WRAP_TEXT } from '../studioDesign';
import { readPhoto, type Photo } from './photo';

export const PhotoCredit: React.FC<{ photo: Pick<TripImage, 'credit' | 'pageUrl'>; className?: string }> = ({ photo, className }) => {
  const page = safeHref(photo.pageUrl);
  return page ? (
    <a href={page} target="_blank" rel="noopener noreferrer" className={`${cn('rounded-[var(--ds-radius-sm)] text-inherit no-underline underline-offset-2 hover:text-[var(--ds-ink)] hover:underline', COARSE_HIT_AREA, className)} ${FOCUS_RING}`}>{photo.credit}</a>
  ) : <span className={className}>{photo.credit}</span>;
};

/** A picture of a list, with the name of the thing it shows. */
export interface NamedPhoto { name: string; image?: TripImage }

const PhotoSetContext = createContext<((src: string, from: HTMLElement) => void) | null>(null);

/** The pictures of one list, in its order: pressing any of them opens the viewer on it, with the others one step away. */
export const PhotoSet: React.FC<{ label: string; photos: readonly NamedPhoto[]; children: React.ReactNode }> = ({ label, photos, children }) => {
  const [open, setOpen] = useState<number | null>(null);
  const last = useRef(0);
  const from = useRef<HTMLElement | null>(null);
  const items = useMemo<LightboxItem[]>(() => {
    const seen = new Set<string>();
    return photos.flatMap(({ name, image }) => {
      const p = readPhoto(image);
      if (!p || seen.has(p.src)) return [];
      seen.add(p.src);
      return [{ key: p.src, src: p.src, thumb: p.small, alt: p.alt || name, caption: <><span className="block text-[var(--ds-ink)]">{name}</span><PhotoCredit photo={p} /></> }];
    });
  }, [photos]);
  const show = useCallback((src: string, el: HTMLElement) => {
    const at = items.findIndex((i) => i.key === src);
    if (at < 0) return;
    from.current = el;
    last.current = at;
    setOpen(at);
  }, [items]);
  return (
    <PhotoSetContext.Provider value={show}>
      {children}
      {items.length ? (
        <LightboxDialog
          open={open !== null}
          onOpenChange={(next) => {
            if (!next) setOpen(null);
          }}
          items={items}
          index={open ?? last.current}
          onIndexChange={(i) => {
            last.current = i;
            setOpen(i);
          }}
          label={label}
          referrerPolicy="no-referrer"
          returnFocus={() => from.current}
        />
      ) : null}
    </PhotoSetContext.Provider>
  );
};

/** The picture itself. `onGone` is told when it cannot be shown, so the layout around it can close. */
export const PlacePhoto: React.FC<{
  photo: Photo;
  name: string;
  /** Shape and size: `aspect-[3/2]`. */
  className?: string;
  /** Large enough to load the full picture instead of the small copy. */
  large?: boolean;
  priority?: boolean;
  onGone?(): void;
  children?: React.ReactNode;
}> = ({ photo, name, className, large = false, priority = false, onGone, children }) => {
  const show = useContext(PhotoSetContext);
  const [ref, near] = useNearViewport<HTMLDivElement>('300px');
  // The small copy may be missing while the picture itself is there: it is tried before the space closes.
  const [src, setSrc] = useState(large ? photo.src : photo.small);
  const failed = () => (src !== photo.src ? setSrc(photo.src) : onGone?.());
  const picture = near || priority ? (
    <RevealImage
      src={src}
      alt={show ? '' : photo.alt || name}
      revealKey={src}
      priority={priority}
      referrerPolicy="no-referrer"
      fallback={null}
      className="transition-transform duration-[var(--ds-motion-slow)] ease-[var(--ds-ease-enter)] motion-safe:can-hover:group-hover/photo:scale-[1.02]"
    />
  ) : null;
  const box = cn('group/photo relative block w-full overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, className);
  return (
    <div ref={ref} onErrorCapture={failed} className="relative min-w-0">
      {show ? (
        <button type="button" aria-label={`Open the picture of ${name}`} onClick={(e) => show(photo.src, e.currentTarget)} className={`${cn(box, 'cursor-zoom-in')} ${FOCUS_RING}`}>{picture}</button>
      ) : <div className={box}>{picture}</div>}
      {children}
    </div>
  );
};

/** On a large picture the credit stands on it, on its own ground so it reads over any photo. */
export const CreditOnPhoto: React.FC<{ photo: Photo }> = ({ photo }) => (
  <figcaption className={cn('absolute bottom-2 end-2 max-w-[calc(100%-1rem)] rounded-[var(--ds-radius-chip)] bg-[var(--ds-raised)] px-1.5 py-0.5 text-[12px] leading-4 text-[var(--ds-muted)]', WRAP_TEXT)}>
    <PhotoCredit photo={photo} />
  </figcaption>
);
