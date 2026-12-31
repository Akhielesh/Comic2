import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { Icon } from '../../icons';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { MUTED, WIDGET_CAPTION_SIZE } from '../studioDesign';

// The still picture of a video: 16 by 9, its length in the corner, a play mark. It loads nothing but pictures; the player
// is only made when a person presses play.

/** YouTube keeps three stills of every video besides its cover. A site that has none answers with a small grey one. */
const stillsOf = (id: string): string[] => [1, 2, 3].map((n) => `https://i.ytimg.com/vi/${id}/hq${n}.jpg`);

/**
 * Three stills to go through with the pointer, so a person sees what is in a video before opening it. Loaded once the
 * pointer has rested on the picture. Never for a finger, and not under reduced motion.
 */
const Stills: React.FC<{ id: string; at: number }> = ({ id, at }) => {
  const [ready, setReady] = useState<readonly string[]>([]);
  return (
    <>
      {stillsOf(id).map((src, i) => (
        <img
          key={src}
          src={src}
          alt=""
          onLoad={(e) => e.currentTarget.naturalWidth > 200 && setReady((was) => [...was, src])}
          className={cn('absolute inset-0 size-full object-cover transition-opacity duration-[var(--ds-motion-medium)]', ready.length === 3 && i === at ? 'opacity-100' : 'opacity-0')}
        />
      ))}
      {ready.length === 3 ? (
        <span className="absolute inset-x-2 bottom-1.5 flex gap-1">
          {[0, 1, 2].map((i) => <span key={i} className={cn('h-0.5 flex-1 rounded-full bg-white', i === at ? 'opacity-100' : 'opacity-40')} />)}
        </span>
      ) : null}
    </>
  );
};

export const VideoPicture: React.FC<{
  pictures: readonly string[];
  /** The video's own length, or "Live now". */
  length?: string;
  /** A YouTube id: its stills show under a resting pointer. */
  stills?: string;
  /** `big`: the one the card leads with. */
  size?: 'small' | 'big';
  /** It can be played by pressing it. */
  play?: boolean;
  /** Steps back: it does not play here. */
  faint?: boolean;
  eager?: boolean;
  className?: string;
}> = ({ pictures, length, stills, size = 'small', play = true, faint = false, eager = false, className }) => {
  const [failed, setFailed] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reduce = useReducedMotion();
  const key = pictures.join(' ');
  useEffect(() => setFailed(0), [key]);
  useEffect(() => () => clearTimeout(rest.current), []);
  const src = pictures[failed];
  const third = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.min(2, Math.max(0, Math.floor(((e.clientX - box.left) / (box.width || 1)) * 3)));
  };
  const lead = size === 'big';
  return (
    <span
      className={cn('group/picture relative block aspect-video w-full overflow-hidden bg-[var(--ds-well-strong)]', className)}
      onPointerEnter={(e) => {
        if (!stills || reduce || e.pointerType !== 'mouse') return;
        const i = third(e);
        rest.current = setTimeout(() => setAt(i), 350);
      }}
      onPointerMove={(e) => at !== null && setAt(third(e))}
      onPointerLeave={() => {
        clearTimeout(rest.current);
        setAt(null);
      }}
    >
      {src ? (
        <img
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailed((n) => n + 1)}
          className={cn('absolute inset-0 size-full object-cover', faint && 'opacity-50 grayscale')}
        />
      ) : (
        <span className={cn('absolute inset-0 grid place-items-center', MUTED)}><Icon name="video" size={lead ? 32 : 20} /></span>
      )}
      {at !== null && stills ? <Stills id={stills} at={at} /> : null}
      {play ? (
        <span
          className={cn(
            'absolute grid place-items-center rounded-full bg-black/70 text-white transition-[transform,background-color] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] can-hover:group-hover/play:bg-black motion-safe:can-hover:group-hover/play:scale-110',
            lead ? 'left-1/2 top-1/2 size-14 -translate-x-1/2 -translate-y-1/2' : 'bottom-1 left-1 size-6'
          )}
        >
          <Icon name="play" size={lead ? 24 : 12} strokeWidth={0} tone className="[--icon-tone-opacity:1]" />
        </span>
      ) : null}
      {length ? <span className={cn('absolute bottom-1 right-1 rounded-[var(--ds-radius-sm)] bg-black/75 px-1.5 py-0.5 text-white', WIDGET_CAPTION_SIZE, lead && 'bottom-2 right-2')}>{length}</span> : null}
    </span>
  );
};
