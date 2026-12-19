/**
 * The open surfaces a Back can close, in the order they opened (docs/features/ios-app-bridge.md § Studio Back). The
 * shared overlay primitives report here: the ds overlays through `useOverlayLayer` (Dialog, AlertDialog, Menu, Popover;
 * not the Tooltip), the studio's sheets through `useSheetBehaviour` (BottomSheet, SideSheet, PopSheet) and every back
 * stack layer through `useBackLayer` (sheets, dialogs and the studio's inner screens: the page editor, the reader).
 * One surface may report through two of them (a modal sheet is a sheet and a back layer): both entries close it.
 *
 * A pop-up built on none of them (the reader's settings sheet, its shortcuts, its language list, its ⋯ menu, "Their
 * page", a mic's settings menu) reports itself with `useDismissable`.
 *
 * The iOS app's Studio Back (`window.dsStudio.back()`, services/studioBack.ts) closes the newest entry through its own
 * close (the one its Close button or Escape uses) and reads `nav.state` from it. Nothing here touches the DOM or adds a
 * listener; it is a list and a change signal.
 */
import { useEffect, useRef } from 'react';

/** `route`: an inner screen of the studio (the page editor, a reader); `overlay`: a dialog, sheet or menu. */
export type DismissKind = 'overlay' | 'route';

export interface Dismissable {
  kind: DismissKind;
  /** Closes the surface the way its own Close does. */
  close(): void;
  /** Its element, when the reporter has one (a sheet's panel): a Back waits while it is still animating in. */
  el?: () => Element | null;
  /**
   * A ds overlay (Dialog, AlertDialog, Menu, Popover): the top layer of the app, above every sheet and screen whatever
   * order they reported in (one mounted with its sheet reports first: a child's layout effect runs before its parent's).
   */
  top?: boolean;
}

const entries: Dismissable[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());

/** Report an open surface; the function returned reports it closed. */
export const trackDismissable = (entry: Dismissable): (() => void) => {
  entries.push(entry);
  changed();
  return () => {
    const at = entries.lastIndexOf(entry);
    if (at < 0) return;
    entries.splice(at, 1);
    changed();
  };
};

/** The topmost open surface: the newest ds overlay when one is open, else the newest surface; null when none is. */
export const topDismissable = (): Dismissable | null => {
  for (let i = entries.length - 1; i >= 0; i -= 1) if (entries[i].top) return entries[i];
  return entries[entries.length - 1] ?? null;
};

/** Every open surface, oldest first (a copy). */
export const openDismissables = (): readonly Dismissable[] => entries.slice();

/** True while `entry` is still open. */
export const isOpenDismissable = (entry: Dismissable): boolean => entries.includes(entry);

/** Called whenever a surface opens or closes. */
export const onDismissablesChange = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/**
 * While `open`, report a pop-up built on none of the shared primitives (an `overlay`), closed by `close` (the same
 * close its own Close button or Escape runs). It adds no history entry: the phone's own Back keeps doing what it did.
 */
export const useDismissable = (open: boolean, close: () => void): void => {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    return trackDismissable({ kind: 'overlay', close: () => latest.current() });
  }, [open]);
};

/** Tests only. */
export const resetDismissablesForTests = (): void => {
  entries.splice(0);
  listeners.clear();
};
