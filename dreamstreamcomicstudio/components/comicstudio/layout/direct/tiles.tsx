// Shared bits of the Panel sheet's tabs (VIS-1): the tab props, a picture-tile radiogroup (ds PresetGrid) with the
// "Now" word on the panel's current value, a radiogroup of word chips (the lens, where someone looks) with the same
// keyboard model, small headings and the quiet one-line notes.

import React, { useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { PresetGrid, type PresetOption } from '../../../ds/PresetGrid';
import { isRtl, nextRovingIndex } from '../../../ds/roving';
import { GhostButton } from '../../board/ui';
import { CHIP, CHIP_VARIANT, MUTED, OVERLINE } from '../../../chat/studioDesign';
import type { ComicDoc, Page, Panel } from '../../../../shared/comic/doc';
import type { DirectChange } from '../../../../shared/comic/direct/ops';
import type { ControlsProfile } from '../../../../shared/comic/direct/profile';

export interface TabProps {
  doc: ComicDoc;
  page: Page;
  panel: Panel;
  profile: ControlsProfile;
  /** The big-picture (kids) words. */
  kid: boolean;
  /** The page is drawing: every tile waits. */
  readOnly: boolean;
  apply: (change: DirectChange) => void;
}

/** The word on the panel's current value (never colour alone). */
export const NowBadge: React.FC = () => <span className={cn(CHIP, CHIP_VARIANT.filled)}>Now</span>;

/** A tile's picture, centred in its square. */
export const TileArt: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="grid h-full w-full place-items-center text-[var(--ds-ink)]">{children}</span>
);

export const SectionHeading: React.FC<{ id?: string; children: React.ReactNode }> = ({ id, children }) => (
  <h3 id={id} className={cn('m-0 mb-1.5 mt-3 first:mt-0', OVERLINE)}>
    {children}
  </h3>
);

export const QuietLine: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <p className={cn('m-0 mt-1.5 text-[12px] leading-snug [overflow-wrap:anywhere]', MUTED, className)}>{children}</p>
);

export interface TileGridProps<T extends string> {
  label: string;
  options: readonly PresetOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  profile: ControlsProfile;
  testId?: string;
}

/**
 * A radiogroup of picture tiles at the profile's row width (arrow keys move and choose; one Tab stop). Five small tiles
 * to a row leave no room for "Over the shoulder" on one line, so the words wrap instead of cutting.
 */
export function TileGrid<T extends string>({ label, options, value, onChange, profile, testId }: TileGridProps<T>) {
  return (
    <div data-testid={testId} className={profile.variant === 'big' ? '[&_[data-slot=preset-tile]]:min-h-[56px]' : undefined}>
      <PresetGrid label={label} options={options} value={value} onChange={onChange} columns={profile.perRow} aspect="1 / 1" wrapLabels />
    </div>
  );
}

export interface ChipOption<T extends string> {
  value: T;
  /** The chip's words (a long name truncates; `title` keeps it whole). */
  label: string;
  disabled?: boolean;
}

/** The checked chip's edge (a word chip's selection is never colour alone: aria-checked carries it, the ring shows it). */
const CHECKED = 'aria-checked:border-[var(--ds-ink)] aria-checked:ring-1 aria-checked:ring-[var(--ds-ink)]';

/**
 * A wrapping radiogroup of word chips: one Tab stop (the checked chip, else the first enabled one), the arrow keys move
 * AND choose (mirrored right-to-left; Up/Down are previous/next), Home and End jump. The keys it uses never reach the
 * page behind the sheet (preventDefault, as ds PresetGrid and Segmented do).
 */
export function ChipRadios<T extends string>({ label, options, value, onChange, testId }: { label: string; options: readonly ChipOption<T>[]; value: T | null; onChange: (value: T) => void; testId?: string }) {
  const group = useRef<HTMLDivElement>(null);
  const enabled = options.map((o) => !o.disabled);
  const checked = options.findIndex((o, i) => enabled[i] && o.value === value);
  const stop = checked >= 0 ? checked : enabled.indexOf(true);
  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const next = nextRovingIndex(e.key, i, enabled, isRtl(group.current));
    if (next === null) return;
    e.preventDefault();
    group.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
    if (options[next].value !== value) onChange(options[next].value);
  };
  return (
    <div ref={group} role="radiogroup" aria-label={label} className="flex min-w-0 flex-wrap gap-1.5" data-testid={testId}>
      {options.map((o, i) => {
        const on = i === checked;
        return (
          <GhostButton
            key={o.value}
            size="sm"
            role="radio"
            aria-checked={on}
            tabIndex={i === stop ? 0 : -1}
            disabled={o.disabled}
            title={o.label}
            className={cn('min-w-0 max-w-full', CHECKED)}
            onClick={() => !on && onChange(o.value)}
            onKeyDown={(e: React.KeyboardEvent) => onKeyDown(e, i)}
          >
            <span className="min-w-0 truncate">{o.label}</span>
          </GhostButton>
        );
      })}
    </div>
  );
}
