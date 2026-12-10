// A page layout as a small drawing (LAY-1): the frames of a composition at the book's page shape, in currentColor, so
// it takes the ink of whatever holds it (never a hue: a layout card can sit beside a Redraw and its price). The star
// picture is shaded; a numbered thumb shows the reading order. Decorative unless it is given a label.

import React from 'react';
import type { Box } from '../../../shared/comic/doc';
import { cn } from '../../../lib/utils';

export interface CompositionThumbProps {
  boxes: readonly Box[];
  /** Page width / height (2:3 by default). */
  aspect?: number;
  /** 1-based panel shaded as the star picture. */
  star?: number;
  /** Number the panels in reading order (the bigger preview). */
  numbered?: boolean;
  /** An accessible name (otherwise the drawing is decorative). */
  label?: string;
  className?: string;
}

const W = 100;

export const CompositionThumb: React.FC<CompositionThumbProps> = ({ boxes, aspect = 2 / 3, star, numbered = false, label, className }) => {
  const h = Math.round((W / Math.max(0.2, aspect)) * 100) / 100;
  const gap = 1.2;
  return (
    <svg
      viewBox={`0 0 ${W} ${h}`}
      className={cn('block h-auto w-full text-[var(--ds-ink)]', className)}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: 'false' })}
      data-testid="composition-thumb"
    >
      <rect x={0.5} y={0.5} width={W - 1} height={h - 1} rx={2} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={1} />
      {boxes.map((b, i) => {
        const x = b.x * W + gap / 2;
        const y = b.y * h + gap / 2;
        const w = Math.max(0.5, b.w * W - gap);
        const hh = Math.max(0.5, b.h * h - gap);
        return (
          <g key={i}>
            <rect x={x} y={y} width={w} height={hh} rx={1} fill="currentColor" fillOpacity={star === i + 1 ? 0.22 : 0.07} stroke="currentColor" strokeOpacity={0.7} strokeWidth={1.2} />
            {numbered && (
              <text x={x + w / 2} y={y + hh / 2} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(12, Math.max(6, Math.min(w, hh) / 3))} fill="currentColor" fillOpacity={0.6}>
                {i + 1}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};

export default CompositionThumb;
