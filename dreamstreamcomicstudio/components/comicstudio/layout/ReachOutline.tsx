// How far a drawn panel's frame can grow on its drawing (LAY-3; docs/features/page-compositions.md § Shape it by hand):
// a dotted outline of the largest box around the frame whose crop still keeps most of the picture (shared cropReach,
// RECROP_KEEP), shown while the frame is being changed, and "Beyond this needs a redraw" once the frame goes past it.
// Pure display: no request, no price (the price sits with "Redraw panel N to fit", FitWord).

import React from 'react';
import { cn } from '../../../lib/utils';
import type { Box } from '../../../shared/comic/doc';
import { MUTED } from '../../chat/studioDesign';
import { layoutWords, pastReach } from './layoutModeModel';

export interface ReachOutlineProps {
  /** The drawing's reach for this panel (page units). */
  reach: Box;
  /** The frame as it is now (or as the gesture leaves it). */
  box: Box;
  kids: boolean;
}

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

export const ReachOutline: React.FC<ReachOutlineProps> = ({ reach, box, kids }) => {
  const past = pastReach(box, reach);
  const words = layoutWords(kids);
  return (
    <div
      aria-hidden
      data-testid="layout-reach"
      data-past={past || undefined}
      className="pointer-events-none absolute border-2 border-dotted border-[var(--ds-ink)] outline outline-1 outline-[var(--ds-raised)]"
      style={{ left: pct(reach.x), top: pct(reach.y), width: pct(reach.w), height: pct(reach.h) }}
    >
      {past && (
        <span className={cn('absolute left-1 top-1 max-w-[calc(100%-8px)] truncate rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-2 py-0.5 text-[11.5px] font-medium', MUTED)}>
          {words.reach}
        </span>
      )}
    </div>
  );
};

export default ReachOutline;
