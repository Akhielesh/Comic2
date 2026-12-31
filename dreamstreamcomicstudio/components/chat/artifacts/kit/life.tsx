import React, { useId } from 'react';
import { cn } from '../../../../lib/utils';
import './glance.css';

// Small things that move. Each is optional, each is quiet, and each stands still under reduced motion. None of them
// belongs on a price or on a control that spends. The others live elsewhere: WIDGET_OPENS (studioDesign) for something
// that opens, LinkGroup and useLinked (link.tsx) for a chart and its rows, NumberRoll for a number that moves.

/**
 * The line of a scrubbed chart up to where the reader is, with the rest stepped back. Put it inside the chart's own
 * <svg>, in the chart's own units; `x` is null at rest. Nothing is animated: it follows the finger.
 */
export const ScrubTrail: React.FC<{
  d: string;
  x: number | null;
  /** The plot's box in the svg's units, for the cut. */
  box: { x: number; y: number; width: number; height: number };
  color?: string;
  strokeWidth?: number;
}> = ({ d, x, box, color = 'var(--ds-chart-1)', strokeWidth = 2 }) => {
  const clip = useId();
  const line = { d, fill: 'none', stroke: color, strokeWidth, strokeLinejoin: 'round', strokeLinecap: 'round', vectorEffect: 'non-scaling-stroke' } as const;
  return (
    <g data-scrub-trail="">
      <path {...line} opacity={x === null ? 1 : 0.28} />
      {x !== null && (
        <>
          <clipPath id={clip}>
            <rect x={box.x} y={box.y} width={Math.max(0, x - box.x)} height={box.height} />
          </clipPath>
          <path {...line} clipPath={`url(#${clip})`} />
        </>
      )}
    </g>
  );
};

/** A picture tile with a soft light under the pointer. For pictures only; the tile brings its own size and corners. */
export const PictureLight: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, onPointerMove, children, ...rest }) => (
  <div
    {...rest}
    className={cn('picture-light', className)}
    onPointerMove={(e) => {
      onPointerMove?.(e);
      if (e.pointerType === 'touch') return;
      const box = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty('--light-x', `${Math.round(e.clientX - box.left)}px`);
      e.currentTarget.style.setProperty('--light-y', `${Math.round(e.clientY - box.top)}px`);
    }}
  >
    {children}
  </div>
);
