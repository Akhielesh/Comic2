import React, { useLayoutEffect, useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { OVERLAY } from '../../studioDesign';

// The reading that follows the pointer along a chart, kept inside the plot. For a mouse it sits above the point; for a
// finger, which covers the point, at the top of the plot and next to the crosshair, so a peak is never under it. Never
// the only place a value is: the chart says the same to assistive tech.

export interface TooltipRow {
  label?: string;
  value: string;
  /** The series mark. */
  color?: string;
  /** The value's own ink (a gain or a loss, always with its sign). */
  tone?: string;
}

interface ChartTooltipProps {
  /** The crosshair, and the point's height when there is one, in px inside `bounds`. */
  x: number;
  y?: number;
  bounds: { width: number; height: number };
  heading?: string;
  rows: TooltipRow[];
  /** 'top' pins it to the top of the plot, next to the crosshair. */
  placement?: 'point' | 'top';
  /** Sit next to the crosshair instead of over it: for several rows, which would hide the lines they are about. */
  beside?: boolean;
  /** A larger type size on a page whose words are larger (Tailwind classes). */
  className?: string;
}

const EDGE = 4;
const GAP = 12;

export const ChartTooltip: React.FC<ChartTooltipProps> = ({ x, y, bounds, heading, rows, placement = 'point', beside = false, className }) => {
  const ref = useRef<HTMLDivElement>(null);
  // No dependency list on purpose: its own size changes with every reading.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = Math.min(bounds.width - w - EDGE, Math.max(EDGE, x - w / 2));
    let top = EDGE;
    // Too narrow for either side: over the crosshair, inside the plot.
    if (beside || placement === 'top') left = x + GAP + w + EDGE <= bounds.width ? x + GAP : x - GAP - w >= EDGE ? x - GAP - w : left;
    else if (typeof y === 'number') {
      const above = y - h - GAP;
      if (above >= EDGE) top = above;
      // No room above: beside the crosshair, on whichever side has it.
      else left = x + GAP + w + EDGE <= bounds.width ? x + GAP : Math.max(EDGE, x - GAP - w);
    }
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  });
  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-chart-tooltip=""
      className={cn(OVERLAY, 'pointer-events-none absolute left-0 top-0 w-max max-w-[16rem] rounded-[var(--ds-radius-control)] px-2 py-1 text-xs leading-4', className)}
    >
      {heading && <div className="truncate font-medium tabular-nums text-[var(--ds-muted)]">{heading}</div>}
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          {r.color && <span className="size-2 shrink-0 rounded-[2px]" style={{ backgroundColor: r.color }} />}
          {r.label && <span className="min-w-0 truncate text-[var(--ds-muted)]">{r.label}</span>}
          <span className={cn('font-semibold tabular-nums', r.label && 'ml-auto pl-2')} style={{ color: r.tone }}>
            {r.value}
          </span>
        </div>
      ))}
    </div>
  );
};
