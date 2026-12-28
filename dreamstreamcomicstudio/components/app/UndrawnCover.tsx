// What a comic shows in its cover box until there is art to show: its own title on a quiet page of empty panels, so a
// shelf of new comics reads as different comics and a cover on its way has something to fade in over. Ink, hairlines and
// paper only. Decorative: the card's heading names the comic.

import React from 'react';
import type { Project } from '../../types';
import { CANVAS_BG, HEADING, MUTED } from '../chat/studioDesign';
import { cn } from '../../lib/utils';

/** Panel edges on a 100 by 100 page: a plain page plan, not the comic's own (the list does not carry that). */
const PAGE_LINES: readonly string[] = [
  'M0 46H100M54 46V100',
  'M0 38H100M40 0V38M0 70H100',
  'M62 0V56M0 56H100M34 56V100',
  'M0 30H100M0 64H100M50 30V64'
];

const lineIndex = (id: string): number => {
  let sum = 0;
  for (let i = 0; i < id.length; i += 1) sum = (sum * 31 + id.charCodeAt(i)) >>> 0;
  return sum % PAGE_LINES.length;
};

/** Whether the comic has a picture of any kind (its link may still be on the way). */
export const hasArtOnFile = ({ state }: Project): boolean =>
  !!(state.coverImageId || state.coverImageUrl) ||
  !!state.panels?.some((panel) => panel.imageId || panel.imageUrl) ||
  !!state.pageStudio?.pages?.some((page) => page.imageId || page.imageUrl) ||
  !!state.styleVariants?.some((variant) => variant.imageId || variant.imageUrl);

export function UndrawnCover({ id, title, undrawn, className }: { id: string; title: string; undrawn: boolean; className?: string }) {
  return (
    <span aria-hidden="true" data-slot="cover-empty" className={cn('absolute inset-0 flex items-end p-[6%] [container-type:inline-size]', className)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-[6%] h-[88%] w-[88%] overflow-visible">
        <path d={`M0 0H100V100H0Z${PAGE_LINES[lineIndex(id)]}`} fill="none" stroke="var(--ds-hairline)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className={cn('relative flex max-w-[88%] flex-col border border-[var(--ds-hairline)] px-[6%] py-[4%]', CANVAS_BG)}>
        <span className={cn('line-clamp-3 text-[length:clamp(0.75rem,8.5cqi,1.375rem)] leading-tight [overflow-wrap:anywhere]', HEADING)}>{title}</span>
        {undrawn ? <span className={cn('mt-1 text-[length:var(--ds-text-xs)] leading-4', MUTED)}>Not drawn yet</span> : null}
      </span>
    </span>
  );
}
