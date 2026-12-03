// The cleaned page beside its typed lines in the Check step, with the line being looked at outlined; the crops of
// handwriting the lines sit under; and the phone's sticky strip of the line being looked at. A box is per-mille of the
// flat (the 3:4 straightened page), so a crop is the flat as a background, sized and placed so the box fills the strip:
// no new image is made, nothing is fetched twice. The outline is ink, never a hue; the strip moves on
// --ds-motion-medium (still under reduced motion).

import React from 'react';
import type { Box1000 } from '../../../shared/comic/handmade/types';
import { RADIUS_CONTROL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';

/** A box grown by `pad` of its height above and below (and a little at the sides), kept on the page. */
export const padBox = ([x, y, w, h]: Box1000, pad = 0.3): Box1000 => {
  const dy = Math.round(h * pad);
  const dx = 8;
  const nx = Math.max(0, x - dx);
  const ny = Math.max(0, y - dy);
  return [nx, ny, Math.min(1000 - nx, w + 2 * dx), Math.min(1000 - ny, h + 2 * dy)];
};

/** CSS that shows only `box` of an image of `w`×`h` px as a strip's background. */
export const cropStyle = (url: string | undefined, box: Box1000, w = 1536, h = 2048): React.CSSProperties => {
  const [bx, by, bw, bh] = box;
  const pos = (o: number, size: number) => (size >= 1000 ? 0 : (o / (1000 - size)) * 100);
  return {
    ...(url ? { backgroundImage: `url("${url}")` } : {}),
    backgroundRepeat: 'no-repeat',
    backgroundSize: `${(1000 / Math.max(1, bw)) * 100}% ${(1000 / Math.max(1, bh)) * 100}%`,
    backgroundPosition: `${pos(bx, bw)}% ${pos(by, bh)}%`,
    aspectRatio: `${Math.max(1, bw * w)} / ${Math.max(1, bh * h)}`
  };
};

/** A strip of handwriting: the line's box of the page, at the strip's width. */
export function Handwriting({ url, box, w, h, label, className }: { url: string | undefined; box: Box1000; w?: number; h?: number; label: string; className?: string }) {
  return <div role="img" aria-label={label} className={cn('w-full border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL, className)} style={cropStyle(url, padBox(box), w, h)} />;
}

export interface PhotoPaneProps {
  url: string | undefined;
  w?: number;
  h?: number;
  alt: string;
  /** The line being looked at (outlined). */
  focus?: Box1000 | null;
  /** Other line boxes, faint (where the words were found). */
  boxes?: Box1000[];
  className?: string;
}

/** The whole page with the focused line outlined. */
export function PhotoPane({ url, w = 1536, h = 2048, alt, focus, boxes = [], className }: PhotoPaneProps) {
  return (
    <div className={cn('relative w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL, className)} style={{ aspectRatio: `${w} / ${h}` }}>
      {url && <img src={url} alt={alt} draggable={false} className="absolute inset-0 size-full object-fill" />}
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
        {boxes.map(([x, y, bw, bh], i) => (
          <rect key={i} x={x} y={y} width={bw} height={bh} fill="none" stroke="var(--ds-ink)" strokeOpacity={0.18} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ))}
        {focus && <rect x={focus[0]} y={focus[1]} width={focus[2]} height={focus[3]} rx={6} fill="none" stroke="var(--ds-ink)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}

/** The strip's widest shape (its height over its width, in pixels): a phone's sticky strip stays a strip. */
const ZOOM_MAX_TALL = 0.42;

/**
 * The part of the page around one line, for the phone's sticky strip: the line with a little to each side and about a
 * line above and below, never taller than ZOOM_MAX_TALL of its width (in pixels of a `w`×`h` page), so the line is always
 * in the middle of what shows, at the strip's own width.
 */
export const zoomRegion = ([x, y, bw, bh]: Box1000, w = 1536, h = 2048): Box1000 => {
  const rx = Math.max(0, x - 40);
  const rw = Math.min(1000 - rx, bw + 80);
  const maxH = Math.max(bh, Math.floor((ZOOM_MAX_TALL * rw * w) / Math.max(1, h)));
  const rh = Math.min(1000, Math.min(maxH, bh * 3));
  const cy = y + bh / 2;
  const ry = Math.round(Math.max(0, Math.min(1000 - rh, cy - rh / 2)));
  return [rx, ry, rw, rh];
};

/** The phone's sticky strip: the line being looked at, at the strip's width, outlined in ink, with its neighbours. */
export function ZoomStrip({ url, box, w = 1536, h = 2048, label }: { url: string | undefined; box: Box1000; w?: number; h?: number; label: string }) {
  const region = zoomRegion(box, w, h);
  const [rx, ry, rw, rh] = region;
  const pct = (v: number, of: number) => `${Math.max(0, Math.min(100, (v / Math.max(1, of)) * 100))}%`;
  return (
    <div
      role="img"
      aria-label={label}
      data-slot="handmade-zoom"
      className={cn('relative w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)] transition-[background-position] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none', RADIUS_CONTROL)}
      style={cropStyle(url, region, w, h)}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute rounded-[var(--ds-radius-sm)] border-2 border-[var(--ds-ink)]"
        style={{ left: pct(box[0] - rx, rw), top: pct(box[1] - ry, rh), width: pct(box[2], rw), height: pct(box[3], rh) }}
      />
    </div>
  );
}
