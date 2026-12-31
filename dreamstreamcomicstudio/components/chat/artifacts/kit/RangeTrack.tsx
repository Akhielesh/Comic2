import React from 'react';
import { cn } from '../../../../lib/utils';

// Low to high on one shared scale, as bars lying on a line: several rows of it compare places, dates or amounts by eye.
// Every number it shows is written beside it by the caller; this is the picture of them, hidden from assistive tech.

export interface TrackBand {
  low: number;
  high: number;
  /** A tick inside the band: the middle value. */
  mid?: number;
  /** The bar's paint (a background class). */
  className: string;
}

export interface RangeTrackProps {
  bands: readonly TrackBand[];
  /** Bands that may cover each other lie one under the other; without it they follow on one line. */
  stacked?: boolean;
  min: number;
  max: number;
  /** Values with a faint line behind the bars (the axis of a stack of tracks). */
  ticks?: readonly number[];
  /** A line across the track that stands for one amount (a limit). */
  limit?: number;
  className?: string;
}

const MOVE = 'transition-[left,width] duration-[var(--ds-motion-panel)] ease-[var(--ds-ease)] motion-reduce:transition-none';

export const RangeTrack: React.FC<RangeTrackProps> = ({ bands, stacked = false, min, max, ticks = [], limit, className }) => {
  const at = (v: number) => Math.min(100, Math.max(0, ((v - min) / (max - min || 1)) * 100));
  return (
    <div aria-hidden="true" data-range-track="" className={cn('relative h-6 w-full', className)}>
      {ticks.map((t) => (
        <span key={t} className="absolute inset-y-0 w-px bg-[var(--ds-hairline-soft)]" style={{ left: `${at(t)}%` }} />
      ))}
      {bands.map((b, i) => {
        const top = stacked ? `${((i + 0.5) / bands.length) * 100}%` : '50%';
        return (
          <React.Fragment key={i}>
            <span className={cn('absolute h-2 -translate-y-1/2 rounded-[var(--ds-radius-sm)]', MOVE, b.className)} style={{ top, left: `${at(b.low)}%`, width: `${Math.max(0.8, at(b.high) - at(b.low))}%` }} />
            {b.mid !== undefined && <span className={cn('absolute h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-[var(--ds-ink)]', MOVE)} style={{ top, left: `${at(b.mid)}%` }} />}
          </React.Fragment>
        );
      })}
      {limit !== undefined && <span data-range-limit="" className="absolute inset-y-0 w-0 -translate-x-1/2 border-l-2 border-dashed border-[var(--ds-muted)]" style={{ left: `${at(limit)}%` }} />}
    </div>
  );
};
