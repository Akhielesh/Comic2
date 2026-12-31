import React from 'react';
import { cn } from '../../lib/utils';
import type { MarkId } from '../../shared/brand/marks';
import { BrandMark } from '../brand/BrandMark';
import { DENSITY, FOCUS_RING, INK, MUTED, RADIUS_CONTROL } from '../chat/studioDesign';

interface BrandLockupProps {
  onClick?: () => void;
  clickable?: boolean;
  className?: string;
  /** Whose mark is before the name (default: DreamStream's own). */
  mark?: MarkId;
  /** The name, semibold ink (default "DreamStream"). */
  name?: string;
  /** The muted word after it (default "Studio"). */
  suffix?: string;
  /** The home button's accessible name (default "DreamStream Studio, home"). */
  label?: string;
  /** Show the suffix at every width (a product lockup such as "Comic Studio", one line). Default: DS-2's rule. */
  suffixAlways?: boolean;
  /** The mark alone (the studio menu beside it says the name: components/nav/StudioSwitcher.tsx). */
  markOnly?: boolean;
}

/** A header's mark: 28 px, in the ink of the button or row around it (docs/design/brand.md). */
export const HeaderMark = ({ mark }: { mark: MarkId }) => <BrandMark mark={mark} className="size-7 shrink-0" />;

/**
 * The brand lockup in the Atlas header (Atlas AtlasLogo): the mark, then the name in the body face, semibold, and
 * "Studio" in the muted ink. As a button it is the home link: 44 px tall under a coarse pointer, the ink focus ring.
 */
export const BrandLockup: React.FC<BrandLockupProps> = ({
  onClick,
  clickable = true,
  className = '',
  mark = 'main',
  name = 'DreamStream',
  suffix = 'Studio',
  label = 'DreamStream Studio, home',
  suffixAlways = false,
  markOnly = false
}) => {
  const content = (
    <>
      <HeaderMark mark={mark} />
      {!markOnly && <span className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap leading-none">
        <span className={cn('text-[length:var(--ds-text-md)] font-semibold tracking-[-0.01em]', INK)}>{name}</span>
        {/* A real space between the two words: the flex gap draws it, but the text a screen reader and axe compare
            with the button's aria-label ("Comic Studio, home") must read "Comic Studio", not "ComicStudio". */}
        {' '}
        {/* DS-2's rule read `min-[380px]:inline`, which this config's raw screens compile to nothing (the suffix never
            showed); `medium` (600 px) is the first named screen with room for it beside the main site's header. */}
        <span className={cn(suffixAlways ? 'inline text-[length:var(--ds-text-md)] font-medium' : 'hidden text-[length:var(--ds-text-md)] font-medium medium:inline', MUTED)}>{suffix}</span>
      </span>}
    </>
  );

  if (clickable) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        data-slot="brand-lockup"
        className={`${cn(
          '-ml-1 flex min-w-0 items-center gap-2 px-1 py-1 transition-opacity duration-[var(--ds-motion-fast)] hover:opacity-80',
          INK,
          RADIUS_CONTROL,
          markOnly ? cn('shrink-0 justify-center', DENSITY.coarseSquare) : DENSITY.coarse,
          className
        )} ${FOCUS_RING}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div data-slot="brand-lockup" className={cn('flex min-w-0 items-center gap-2', INK, className)}>
      {content}
    </div>
  );
};
