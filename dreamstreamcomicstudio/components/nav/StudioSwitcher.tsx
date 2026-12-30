/**
 * The studio menu: the same button in the same place in every studio, right beside the mark at the top left. It says
 * where you are ("DreamStream" over "Chat Studio") and opens the one list of places (places.ts).
 *
 * This module draws the button only. The panel is its own chunk, fetched on the first open, pointer-enter or focus, so
 * a first load carries just the button. Inside the iPhone and iPad app there is no menu: the app has its own places.
 */
import React, { Suspense, useCallback, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';
import { inAppWebView } from '../../services/appHost';
import { DENSITY, FOCUS_RING, INK, MUTED, RADIUS_CONTROL } from '../chat/studioDesign';
import { BrandLockup } from '../layout/BrandLockup';
import { placeName, type PlaceId } from './places';
import { useStudioNav } from './StudioNav';

const loadPanel = () => import('./StudioPanel');
const StudioPanel = React.lazy(() => loadPanel().then((m) => ({ default: m.StudioPanel })));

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

const TRIGGER = cn('flex min-w-0 items-center gap-1 px-2 py-1 text-left hover:bg-[var(--ds-hover)] aria-expanded:bg-[var(--ds-hover)]', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING);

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
  if (inAppWebView()) return null;

  const name = placeName(current);
  const preload = () => {
    void loadPanel().catch(() => undefined);
  };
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
            <span className="flex min-w-0 flex-col leading-tight">
              <span className={cn('truncate text-[length:var(--ds-text-xs)] font-medium', MUTED)}>DreamStream</span>
              <span className={cn('truncate text-[length:var(--ds-text-base)] font-semibold', INK)}>{name}</span>
            </span>
            <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0', MUTED)} />
          </>
        )}
      </button>
      {open && (
        <Suspense fallback={null}>
          <StudioPanel id={panelId} anchorRef={triggerRef} onClose={close} current={current} own={own} />
        </Suspense>
      )}
    </>
  );
}

export interface StudioBrandProps {
  /** The mark's press; App's home by default. */
  onHome?: () => void;
  /** The mark's accessible name. */
  homeLabel?: string;
  own?: OwnPlaces;
  place?: PlaceId;
  className?: string;
  onOpenChange?: (open: boolean) => void;
  /** Inside the app, where there is no menu: what stands here instead. */
  inApp?: React.ReactNode;
}

/** The top left of every studio: the mark (home), then the studio menu. */
export function StudioBrand({ onHome, homeLabel = 'DreamStream Studio, home', own, place, className, onOpenChange, inApp }: StudioBrandProps): React.ReactElement {
  const { goHome } = useStudioNav();
  if (inAppWebView()) return <>{inApp ?? <BrandLockup onClick={onHome ?? goHome} label={homeLabel} className={className} />}</>;
  return (
    <div data-slot="studio-brand" className={cn('flex min-w-0 items-center', className)}>
      <BrandLockup markOnly onClick={onHome ?? goHome} label={homeLabel} />
      <StudioSwitcher own={own} place={place} onOpenChange={onOpenChange} />
    </div>
  );
}
