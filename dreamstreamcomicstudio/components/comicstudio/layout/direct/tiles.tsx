// Shared bits of the Panel sheet's tabs (VIS-1): the tab props, a picture-tile radiogroup (ds PresetGrid) with the
// "Now" word on the panel's current value, small headings and the quiet one-line notes.

import React from 'react';
import { cn } from '../../../../lib/utils';
import { PresetGrid, type PresetOption } from '../../../ds/PresetGrid';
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

/** A radiogroup of picture tiles at the profile's row width (arrow keys move and choose; one Tab stop). */
export function TileGrid<T extends string>({ label, options, value, onChange, profile, testId }: TileGridProps<T>) {
  return (
    <div data-testid={testId} className={profile.variant === 'big' ? '[&_[data-slot=preset-tile]]:min-h-[56px]' : undefined}>
      <PresetGrid label={label} options={options} value={value} onChange={onChange} columns={profile.perRow} aspect="1 / 1" />
    </div>
  );
}
