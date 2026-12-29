// One look to choose. With a drawing, the whole sample page leads and its colours and what it is best for slide over its
// foot on hover or focus (on touch they are always under it). Without one, the look's colours and its line in words lead,
// so it reads as a swatch and never as a picture. Both start their picture at the top edge: a row of tiles always lines up.

import React from 'react';
import { Check, Lock } from 'lucide-react';
import { STYLE_MEDIUM_LABELS, type StyleColourTag, type StylePreset } from '../../../shared/comic/stylePresets';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, FONT_DISPLAY, INK, LIFT, MUTED, RADIUS_PANEL } from '../../chat/studioDesign';
import { ColourFields } from '../library/LookColours';
import { LookArt } from '../library/LookArt';
import { hasLookArt } from '../library/lookSources';

/** How much colour a look uses, mid-sentence. */
export const COLOUR_WORDS: Readonly<Record<StyleColourTag, string>> = { bw: 'black and white', spot: 'one accent colour', limited: 'a few colours', full: 'full colour' };

/** "adventure and kids". */
const listed = (words: readonly string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : (words[0] ?? ''));

export interface LookTileProps {
  preset: StylePreset;
  /** This comic's look now. */
  current: boolean;
  /** …and it is locked. */
  locked?: boolean;
  /** Why it fits this comic (shared/comic/stylePresets.ts fitReasons); nothing is said without a true reason. */
  reasons?: readonly string[];
  /** Waiting for the answer to "Switch to this look?". */
  asking?: boolean;
  /** A narrow place (the composer's panel): smaller words. */
  compact?: boolean;
  onPick(): void;
  /** Toggle buttons in a grid by default; `radio` inside a radiogroup. */
  role?: 'radio';
  /** How wide the picture is drawn. */
  sizes?: string;
}

export const LookTile: React.FC<LookTileProps> = ({ preset, current, locked, reasons = [], asking, compact, onPick, role, sizes }) => {
  const art = hasLookArt(preset.id);
  const fits = reasons.length ? `Fits this story: ${reasons.join(', ')}` : '';
  const best = `Best for ${listed(preset.bestFor)}`;
  const made = `${STYLE_MEDIUM_LABELS[preset.tags.medium]}, ${COLOUR_WORDS[preset.tags.colour]}`;
  const state = role === 'radio' ? { role, 'aria-checked': current } : { 'aria-pressed': current };
  return (
    <button
      type="button"
      {...state}
      onClick={onPick}
      data-look-tile={preset.id}
      data-has-art={art ? '' : undefined}
      className={cn(
        'group relative flex h-full w-full min-w-0 flex-col overflow-hidden border bg-[var(--ds-surface)] text-left',
        RADIUS_PANEL,
        LIFT,
        current || asking ? 'border-[var(--ds-ink)] ring-1 ring-[var(--ds-ink)]' : 'border-[var(--ds-hairline)]',
        FOCUS_RING
      )}
    >
      {art ? (
        <span className="relative block aspect-[6/5] w-full shrink-0 overflow-hidden bg-[var(--ds-well)]">
          <LookArt presetId={preset.id} size="card" alt="" sizes={sizes} className="absolute inset-0" />
          <span
            aria-hidden
            className={cn(asking && 'invisible', 'absolute inset-x-2 bottom-2 hidden translate-y-1 rounded-[var(--ds-radius-control)] bg-[var(--ds-surface-strong)] p-2 opacity-0 transition-[opacity,transform] duration-[var(--ds-motion-medium)] can-hover:block can-hover:group-hover:translate-y-0 can-hover:group-hover:opacity-100 can-hover:group-focus-visible:translate-y-0 can-hover:group-focus-visible:opacity-100 motion-reduce:transition-none')}
          >
            <ColourFields palette={preset.palette} className="h-5 rounded-[var(--ds-radius-chip)]" />
            <span className={cn('mt-1.5 block text-[11.5px] leading-4', INK)}>{best}</span>
          </span>
        </span>
      ) : (
        <ColourFields palette={preset.palette} className={cn('shrink-0 border-b border-[var(--ds-hairline)]', compact ? 'h-14' : 'h-20')} />
      )}
      {art && <ColourFields palette={preset.palette} className="h-2 shrink-0 can-hover:hidden" />}
      {(current || asking) && (
        <span aria-hidden className="absolute right-2 top-2 inline-flex h-6 items-center gap-1 rounded-[var(--ds-radius-chip)] bg-[var(--ds-ink)] px-2 text-[11px] font-semibold text-[var(--ds-canvas)]">
          {current && (locked ? <Lock className="h-3 w-3" aria-hidden /> : <Check className="h-3 w-3" aria-hidden />)}
          {current ? 'Your look' : 'Switch?'}
        </span>
      )}
      <span className={cn('flex min-w-0 flex-1 flex-col', compact ? 'px-2.5 py-2' : 'px-3 pb-3 pt-2.5')}>
        <span className={cn('block font-semibold [overflow-wrap:anywhere]', INK, art ? (compact ? 'text-[13px] leading-snug' : 'text-[15px] leading-snug') : cn(FONT_DISPLAY, compact ? 'text-[15px]' : 'text-[18px]', 'leading-tight tracking-tight'))}>
          {preset.name}
        </span>
        <span className={cn('mt-0.5 block leading-snug', MUTED, compact ? 'text-[11.5px]' : 'text-[12.5px]')}>{art ? preset.tagline : preset.linework}</span>
        {!art && <span className={cn('mt-1.5 block text-[11.5px] leading-4', MUTED)}>{made}</span>}
        {fits && !compact && <span className={cn('mt-auto block pt-2 text-[12px] font-medium leading-4', INK)}>{fits}</span>}
      </span>
    </button>
  );
};
