// The picture tile's own look, the page-count picture and the direction its arrows follow, on their own so a small picker (New comic, the Book card) does not
// load the whole options card. OptionsCard re-exports them.

import React from 'react';
import { FOCUS_RING } from '../../../chat/studioDesign';

/** A small stack of pages with the count on top ("pages" visual). */
export const PagesGlyph: React.FC<{ count: number; size?: number }> = ({ count, size = 44 }) => {
  const n = Math.max(1, Math.min(99, Math.floor(count) || 1));
  const layers = Math.min(3, n);
  const w = 26;
  const h = 32;
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" aria-hidden focusable="false" className="text-[var(--ds-muted)]">
      {Array.from({ length: layers }, (_, i) => {
        const off = (layers - 1 - i) * 3.5;
        return (
          <rect
            key={i}
            x={9 + off}
            y={4 + (layers - 1) * 3.5 - off}
            width={w}
            height={h}
            rx={2.5}
            style={{ fill: 'var(--ds-surface)' }}
            stroke="currentColor"
            strokeWidth={1.4}
            opacity={i === layers - 1 ? 1 : 0.55}
          />
        );
      })}
      <text x={22} y={4 + (layers - 1) * 3.5 + h / 2 + 4} textAnchor="middle" fontSize={12} fontWeight={700} style={{ fill: 'var(--ds-ink)' }} fontFamily="system-ui, sans-serif">
        {n}
      </text>
    </svg>
  );
};

export const TILE_BASE = `group relative flex min-w-0 max-w-full flex-col overflow-hidden rounded-[var(--ds-radius-control)] border text-start transition-colors duration-[var(--ds-motion-medium)] motion-reduce:transition-none ${FOCUS_RING} disabled:cursor-not-allowed aria-disabled:cursor-not-allowed`;
/** Chosen or picked: an ink edge on the pressed tint (no hue). */
export const TILE_ON = 'border-[var(--ds-ink)] bg-[var(--ds-active)]';
export const TILE_OFF = 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] enabled:hover:border-[var(--ds-control-border-hover)] enabled:hover:bg-[var(--ds-hover)]';

/** The page runs right to left here (arrow keys mirror). */
export const isRtl = (el: HTMLElement | null): boolean => {
  if (!el) return false;
  try {
    if (getComputedStyle(el).direction === 'rtl') return true;
  } catch {
    /* no layout (tests) */
  }
  return (el.closest('[dir]')?.getAttribute('dir') || '').toLowerCase() === 'rtl';
};
