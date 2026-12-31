/**
 * The panel a header button opens, shared by the account menu and the studio menu so the two always behave alike:
 * anchored under its button from 600 px (kept inside the viewport), the studio's bottom sheet below 600 px, on a short
 * landscape phone, and when the host asks for the sheet. Esc and a press outside close it, Tab stays inside, the first
 * row takes focus on open and the button gets it back.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../lib/utils';
import { DENSITY, FOCUS_RING, OVERLAY, RADIUS_CONTROL, Z } from '../chat/studioDesign';
import { placeSheet, useSheetBehaviour } from '../comicstudio/conversation/PopSheet';
import { LEAVE_SETTLE_MS } from '../comicstudio/mobile/backStack';
import { AdaptiveSheet } from '../comicstudio/mobile/sheets/AdaptiveSheet';
import { useFormFactor } from '../comicstudio/mobile/useFormFactor';

/** A row: ink words, the overlay-row tint, 44 px under a coarse pointer, the focus ring. */
export const PANEL_ROW = cn(
  'flex w-full min-h-10 items-center gap-3 px-3 py-2 text-left text-[length:var(--ds-text-base)] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-overlay-hover)]',
  RADIUS_CONTROL,
  DENSITY.coarse,
  FOCUS_RING
);
export const PANEL_ROW_ICON = 'size-4 shrink-0 text-[var(--ds-muted)]';

const PANEL_WIDTH = 288;

export interface HeaderPanelProps {
  id?: string;
  /** The button: the panel sits under it and focus returns to it. */
  anchorRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  /** The panel's accessible name (also the sheet's, which keys its history layer). */
  label: string;
  /** The sheet's heading. */
  title: string;
  /** The panel's data-slot. */
  slot: string;
  /** Which edge of the button the panel lines up with. */
  align?: 'start' | 'end';
  /** 'sheet' asks for the bottom sheet at every width. */
  presentation?: 'anchored' | 'sheet';
  /** `leave`: close the panel, then act (a sheet first lets its history entry go). `firstRowRef`: takes focus on open. */
  children: (panel: { leave: (action: () => void) => void; firstRowRef: React.RefObject<HTMLElement> }) => React.ReactNode;
}

/** Focus the first row once the panel is in place (after the sheet or the anchored panel took its opener). */
const useFocusFirstRow = (ref: React.RefObject<HTMLElement>): void => {
  useEffect(() => {
    const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb: () => void) => setTimeout(cb, 0) as unknown as number;
    const cancel = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : (h: number) => clearTimeout(h);
    const handle = frame(() => ref.current?.focus({ preventScroll: true }));
    return () => cancel(handle);
  }, [ref]);
};

/**
 * Give focus back to the trigger when the panel goes and focus went with it (Esc, Close, a row). The sheet primitives
 * hand it back to whatever had it on open, which is nothing where a press does not focus the button it lands on
 * (Safari), so the trigger is named here.
 */
const useReturnFocus = (anchorRef: React.RefObject<HTMLElement | null>): void => {
  useEffect(
    () => () => {
      const active = document.activeElement;
      if (!active || active === document.body) anchorRef.current?.focus({ preventScroll: true });
    },
    [anchorRef]
  );
};

/**
 * Act once the entry of a sheet that has just closed is out of the history (mobile/backStack.ts), so the view that opens
 * writes its own address on its own entry. A browser that never reports back still gets there after the back stack's own
 * settle time.
 */
export const afterSheetHistory = (action: () => void): void => {
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    window.removeEventListener('popstate', go);
    clearTimeout(timer);
    action();
  };
  const timer = setTimeout(go, LEAVE_SETTLE_MS);
  window.addEventListener('popstate', go);
};

function AnchoredPanel({ id, anchorRef, onClose, label, slot, align, children }: Pick<HeaderPanelProps, 'id' | 'anchorRef' | 'onClose' | 'label' | 'slot'> & { align: 'start' | 'end'; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  // Esc (topmost first), a press outside the panel and its trigger, Tab kept inside, focus back to the trigger.
  useSheetBehaviour(true, onClose, ref, anchorRef, { autoFocus: false });
  useLayoutEffect(() => {
    const measure = () => {
      const anchor = anchorRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const height = ref.current?.scrollHeight || 480;
      setPlace(placeSheet(anchor, { width: PANEL_WIDTH, height }, { width: window.innerWidth, height: window.innerHeight }, 'below', align));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [anchorRef, align]);
  // Something else took the focus (a shortcut opened the search over it): the panel steps aside. Tab never leaves it.
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const at = e.target as Node;
      if (!ref.current?.contains(at) && !anchorRef.current?.contains(at)) onClose();
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [anchorRef, onClose]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={ref}
      id={id}
      role="dialog"
      aria-label={label}
      data-slot={slot}
      tabIndex={-1}
      style={place ? { left: place.left, top: place.top, maxHeight: place.maxHeight, width: PANEL_WIDTH } : { width: PANEL_WIDTH, visibility: 'hidden' }}
      className={cn(OVERLAY, Z.popover, 'ds-scale-in fixed overflow-y-auto overscroll-contain p-1 outline-none', align === 'end' ? 'origin-top-right' : 'origin-top-left')}
    >
      {children}
    </div>,
    document.body
  );
}

export function HeaderPanel({ id, anchorRef, onClose, label, title, slot, align = 'end', presentation = 'anchored', children }: HeaderPanelProps): React.ReactElement | null {
  const ff = useFormFactor();
  const sheet = presentation === 'sheet' || ff.widthClass === 'compact' || ff.heightClass === 'compact';
  const firstRowRef = useRef<HTMLElement>(null);
  useFocusFirstRow(firstRowRef);
  useReturnFocus(anchorRef);
  // Part of the page is on the full screen (a comic being read) and the panel is drawn outside it: it would open unseen.
  useEffect(() => {
    const full = document.fullscreenElement;
    if (full && !full.contains(document.body)) void document.exitFullscreen().catch(() => undefined);
  }, []);

  const leave = useCallback(
    (action: () => void) => {
      onClose();
      if (!sheet || typeof window === 'undefined') action();
      else afterSheetHistory(action);
    },
    [onClose, sheet]
  );

  const body = children({ leave, firstRowRef });
  if (sheet) {
    return (
      <AdaptiveSheet open presentation="bottom" onClose={onClose} label={label} title={title} anchorRef={anchorRef}>
        <div id={id} className="px-2 pb-3">
          {body}
        </div>
      </AdaptiveSheet>
    );
  }
  return (
    <AnchoredPanel id={id} anchorRef={anchorRef} onClose={onClose} label={label} slot={slot} align={align}>
      {body}
    </AnchoredPanel>
  );
}
