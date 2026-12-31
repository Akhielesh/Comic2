/**
 * The studio menu: the same button in the same place in every studio, right beside the mark at the top left. It says
 * where you are ("DreamStream" over "Chat Studio") and opens the one list of places (places.ts).
 *
 * This module draws the button only. The panel is its own chunk, fetched on the first open, pointer-enter or focus, so
 * a first load carries just the button. Inside the iPhone and iPad app there is no menu: the app has its own places.
 */
import React, { useCallback, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';
import { inAppWebView } from '../../services/appHost';
import { tellMenuDidNotOpen } from '../../services/newVersion';
import { DENSITY, FOCUS_RING, INK, MUTED, RADIUS_CONTROL } from '../chat/studioDesign';
import { MARK_NAME, type MarkId } from '../../shared/brand/marks';
import { BrandLockup, HeaderMark } from '../layout/BrandLockup';
import { placeMark, placeName, type PlaceId } from './places';
import { useStudioNav } from './StudioNav';
import { useMenuCode } from './useMenuCode';

const loadPanel = () => import('./StudioPanel');

/** What a screen does itself for a place (close its form, end its drawer) in place of App's plain navigation. */
export type OwnPlaces = Partial<Record<PlaceId, () => void>>;

export interface StudioSwitcherProps {
  own?: OwnPlaces;
  /** The place this screen always is; App's current place by default. */
  place?: PlaceId;
  /** Where there is no room for the name (a slim rail): this icon alone. */
  icon?: React.ReactNode;
  /** Classes on the button. */
  className?: string;
  /** Told when the panel opens or closes, so the host keeps one overlay open at a time. */
  onOpenChange?: (open: boolean) => void;
}

const TRIGGER = cn('flex min-w-0 items-center gap-1 px-2 py-1 text-left hover:bg-[var(--ds-hover)] aria-expanded:bg-[var(--ds-hover)]', INK, RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING);

export function StudioSwitcher({ own, place, icon, className, onOpenChange }: StudioSwitcherProps): React.ReactElement | null {
  const nav = useStudioNav();
  const current = place ?? nav.current;
  const [open, setOpenState] = useState(false);
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    onOpenChangeRef.current?.(next);
  }, []);
  const close = useCallback(() => setOpen(false), [setOpen]);
  const { code, preload } = useMenuCode(loadPanel, open, () => {
    close();
    void tellMenuDidNotOpen();
  });
  if (inAppWebView()) return null;

  const name = placeName(current);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`DreamStream ${name}, switch studio`}
        title="Switch studio"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-slot="studio-switcher"
        className={cn(!icon && TRIGGER, className)}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={() => setOpen(!open)}
      >
        {icon ?? (
          <>
            {/* Text at twice its size on a phone: a cut letter says nothing, so the arrow stands alone (em follows the text size). */}
            <span className="flex min-w-0 flex-col leading-tight [@media(max-width:14em)]:hidden">
              <span className={cn('truncate text-[length:var(--ds-text-xs)] font-medium', MUTED)}>DreamStream</span>{' ' /* read, and matched by voice control, as two words */}
              <span className={cn('truncate text-[length:var(--ds-text-base)] font-semibold', INK)}>{name}</span>
            </span>
            <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0', MUTED)} />
          </>
        )}
      </button>
      {open && code && <code.StudioPanel id={panelId} anchorRef={triggerRef} onClose={close} current={current} own={own} />}
    </>
  );
}

/** Where a row has no room for the name (Chat on a phone): the mark with the arrow beside it is the button. */
export function StudioMarkSwitcher({ className, ...rest }: Omit<StudioSwitcherProps, 'icon'>): React.ReactElement {
  const nav = useStudioNav();
  return (
    <StudioSwitcher
      {...rest}
      className={cn(TRIGGER, 'shrink-0 justify-center gap-0.5 px-1 coarse:min-w-11', className)}
      icon={
        <>
          <HeaderMark mark={placeMark(rest.place ?? nav.current)} />
          {/* The narrowest phones need the room for the chat's title. */}
          <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 [@media(max-width:359px)]:hidden', MUTED)} />
        </>
      }
    />
  );
}

export interface StudioBrandProps {
  /** The mark's press: the home of what the mark names. DreamStream's own by default; a studio passes its own. */
  onHome?: () => void;
  /** The mark's accessible name; what the mark names, by default. */
  homeLabel?: string;
  /** Whose mark; the open place's by default. */
  mark?: MarkId;
  own?: OwnPlaces;
  place?: PlaceId;
  className?: string;
  onOpenChange?: (open: boolean) => void;
  /** Inside the app, where there is no menu: what stands here instead. */
  inApp?: React.ReactNode;
}

/** The top left of every studio: the mark (home), then the studio menu. */
export function StudioBrand({ onHome, homeLabel, mark, own, place, className, onOpenChange, inApp }: StudioBrandProps): React.ReactElement {
  const { goHome, current } = useStudioNav();
  const wears = mark ?? placeMark(place ?? current);
  const studio = wears === 'main' ? null : MARK_NAME[wears];
  const label = homeLabel ?? `DreamStream ${studio ?? 'Studio'}, home`;
  // A studio's mark never stands beside the suite's name.
  const named = studio ? { suffix: studio, suffixAlways: true } : {};
  if (inAppWebView()) return <>{inApp ?? <BrandLockup mark={wears} {...named} onClick={onHome ?? goHome} label={label} className={className} />}</>;
  return (
    <div data-slot="studio-brand" className={cn('flex min-w-0 items-center', className)}>
      <BrandLockup markOnly mark={wears} onClick={onHome ?? goHome} label={label} />
      <StudioSwitcher own={own} place={place} onOpenChange={onOpenChange} />
    </div>
  );
}
