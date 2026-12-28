// A look with no drawing yet, shown honestly: its own colours as large flat fields and, where there is room, what it is
// made with in words. It says what the look asks for and could never be taken for a picture of it. Phrasing content only,
// so it sits inside a button; it fills the caller's box.

import React from 'react';
import { STYLE_COLOUR_LABELS, STYLE_MEDIUM_LABELS, type StylePreset } from '../../../shared/comic/stylePresets';
import { cn } from '../../../lib/utils';

/** The first colours carry the look, so they get the room. */
const WEIGHTS = [5, 4, 3, 2, 2, 2, 2, 2];

export const ColourFields: React.FC<{ palette: readonly string[]; className?: string }> = ({ palette, className }) => (
  <span className={cn('flex h-full w-full overflow-hidden', className)} aria-hidden data-colour-fields="">
    {palette.map((colour, i) => (
      <span key={`${colour}-${i}`} className="block h-full min-w-0" style={{ background: colour, flexGrow: WEIGHTS[i] ?? 2, flexBasis: 0 }} />
    ))}
  </span>
);

export const LookColours: React.FC<{ preset: StylePreset; label: string; className?: string }> = ({ preset, label, className }) => {
  const named = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const };
  return (
    <span {...named} data-look-art="colours" data-look={preset.id} className={cn('relative block h-full w-full overflow-hidden [container-type:inline-size]', className)}>
      <ColourFields palette={preset.palette} />
      <span className="absolute bottom-1.5 left-1.5 hidden max-w-[calc(100%-0.75rem)] truncate rounded-[var(--ds-radius-chip)] bg-[var(--ds-surface-strong)] px-2 py-0.5 text-[11px] font-medium text-[var(--ds-ink)] [@container(min-width:8rem)]:block">
        {STYLE_MEDIUM_LABELS[preset.tags.medium]}, {STYLE_COLOUR_LABELS[preset.tags.colour]}
      </span>
    </span>
  );
};
