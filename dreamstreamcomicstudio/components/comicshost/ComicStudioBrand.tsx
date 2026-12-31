import React from 'react';
import { cn } from '../../lib/utils';
import { BrandLockup } from '../layout/BrandLockup';
import { StudioBrand, type OwnPlaces } from '../nav/StudioSwitcher';

/** The mark's name on every Comic Studio screen. */
export const COMIC_HOME_LABEL = 'DreamStream Comic Studio, home';

/**
 * The top left of every Comic Studio screen: its mark (home), then the studio menu. `plain` is the mark and the
 * name with no menu: inside a drawer whose own header already has one, and inside the iPhone and iPad app.
 */
export function ComicStudioBrand({ onHome, className, own, plain = false, onOpenChange }: {
  onHome(): void;
  className?: string;
  /** Places this screen opens its own way. */
  own?: OwnPlaces;
  plain?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const lockup = (
    <BrandLockup className={cn('comic-suite-lockup', className)} mark="comic" suffix="Comic Studio" suffixAlways label={COMIC_HOME_LABEL} onClick={onHome} />
  );
  return plain ? lockup : <StudioBrand mark="comic" onHome={onHome} homeLabel={COMIC_HOME_LABEL} own={own} className={className} onOpenChange={onOpenChange} inApp={lockup} />;
}
