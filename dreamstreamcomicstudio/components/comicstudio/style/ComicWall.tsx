// The comic's own art as one wall (mosaic.ts): the cover standing tall, drawn pages beside it, every picture whole and in
// its own shape. The room is given in pixels by the page around it; the sizes are known before a picture arrives, so
// nothing moves as they load. Pressing a picture opens it.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, HAIRLINE, MUTED, RADIUS_CONTROL } from '../../chat/studioDesign';
import { mosaicLayout, type MosaicRoom } from './mosaic';

export interface WallPicture {
  key: string;
  label: string;
  aspect: number;
  src?: string;
  srcSet?: string;
  /** What pressing it does; without it the picture is only a picture. */
  onOpen?(): void;
  openLabel?: string;
}

const Picture: React.FC<{ picture: WallPicture; width: number; eager?: boolean }> = ({ picture, width, eager }) => {
  const [failed, setFailed] = useState<string | null>(null);
  const [ready, setReady] = useState<string | null>(null);
  const { src, srcSet, label } = picture;
  if (!src) return <span className="studio-shimmer block h-full w-full" role="img" aria-label={`Loading ${label.toLowerCase()}`} />;
  // The studio asks for a fresh link when a picture fails; until one comes, the place says which picture it is.
  if (failed === src) return <span className={cn('grid h-full w-full place-items-center bg-[var(--ds-well)] p-2 text-center text-[12px] leading-snug', MUTED)}>{label} did not load</span>;
  return (
    <img
      src={src}
      srcSet={srcSet}
      sizes={srcSet ? `${Math.round(width)}px` : undefined}
      alt={label}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onLoad={() => setReady(src)}
      onError={() => setFailed(src)}
      className={cn('block h-full w-full object-contain transition-opacity duration-[var(--ds-motion-panel)] motion-reduce:transition-none', ready !== src && 'motion-safe:opacity-0')}
    />
  );
};

export interface ComicWallProps {
  pictures: readonly WallPicture[];
  room: MosaicRoom;
  label: string;
  className?: string;
}

export const ComicWall: React.FC<ComicWallProps> = ({ pictures, room, label, className }) => {
  const { width, height, gap, minTile } = room;
  const wall = useMemo(() => mosaicLayout(pictures.map((p) => p.aspect), { width, height, gap, minTile }), [pictures, width, height, gap, minTile]);
  if (!wall) return null;
  return (
    <ul aria-label={label} data-testid="comic-wall" className={cn('relative m-0 list-none p-0', className)} style={{ width: wall.width, height: wall.height }}>
      {wall.tiles.map((t) => {
        const picture = pictures[t.index];
        const frame = cn('block h-full w-full overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, HAIRLINE);
        return (
          <li key={picture.key} className="absolute" style={{ left: t.x, top: t.y, width: t.w, height: t.h }}>
            {picture.onOpen ? (
              <button type="button" onClick={picture.onOpen} aria-label={picture.openLabel ?? `Open ${picture.label}`} className={cn(frame, 'group relative cursor-pointer text-left', FOCUS_RING)}>
                <Picture picture={picture} width={t.w} eager={t.index < 5} />
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-[var(--ds-radius-chip)] bg-[var(--ds-surface-strong)] px-2 py-0.5 text-[11px] font-medium text-[var(--ds-ink)] opacity-0 transition-opacity duration-[var(--ds-motion-medium)] group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
                >
                  {picture.label}
                </span>
              </button>
            ) : (
              <span className={frame}>
                <Picture picture={picture} width={t.w} eager={t.index < 5} />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
};
