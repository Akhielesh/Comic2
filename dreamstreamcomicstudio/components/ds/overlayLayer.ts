/**
 * The overlay layer (DS-1c): what makes an open ds overlay (Dialog, AlertDialog, Menu, Popover, Tooltip) the top layer
 * of the app, above the studio's sheets (BottomSheet, SideSheet and PopSheet share `useSheetBehaviour`,
 * components/comicstudio/conversation/PopSheet.tsx) and other overlays. Radix portals each overlay to <body>, outside
 * the sheet that opened it, and the sheets listen on `document` in the capture phase while they are the top of their
 * stack; without this layer a press on a menu row or on a dialog's answer read as a press outside the sheet (closing
 * it, and the dialog with it), Esc closed the sheet instead of the overlay, and Tab inside a dialog was pulled back
 * into the sheet.
 *
 * - Esc belongs to the newest open overlay, and only to it. While any overlay is open one capture listener on
 *   `window` (it runs before every listener on `document`) hands the key to the top layer and stops it there, so
 *   neither the sheet beneath, an overlay beneath, nor the page acts on it too. The layer runs the caller's
 *   `onEscapeKeyDown` first (`event.preventDefault()` there keeps the overlay open, as with Radix) and otherwise
 *   closes the overlay. No listener exists while nothing is open.
 * - The sheets' stack. While an overlay that takes presses or focus is open (all but the Tooltip) it joins the sheets'
 *   stack as its top entry: `useSheetBehaviour` with every behaviour of its own off (no outside press, no focus trap,
 *   no autofocus; its Esc never fires, the window listener has the key first). A sheet acts only while it is the top
 *   of that stack, so the sheet beneath stands down until the overlay closes. The overlay joins one commit after it
 *   opens, so one that opens together with its sheet (a sheet mounted with an open confirm in it: children's effects
 *   run before their parent's) still lands above it; it leaves in the commit that closes it, while its content still
 *   holds focus, so the sheet hook's focus hand-back never runs (Radix gives focus back to the trigger).
 *
 * Each overlay root (Dialog, AlertDialog, Menu, Popover, Tooltip) owns its `open` state (`useOpenState`), so the
 * layer, the back gesture (Dialog, AlertDialog: useBackLayer) and a touch tap (Menu) can close or open it.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useSheetBehaviour } from '../comicstudio/conversation/PopSheet';
import { trackDismissable } from './dismissStack';
import { useViewActive } from './viewActive';

interface Layer {
  escape(event: KeyboardEvent): void;
}

/** The open overlay layers, oldest first. */
const layers: Layer[] = [];

const onWindowKeyDown = (event: KeyboardEvent) => {
  if (event.key !== 'Escape') return;
  const top = layers[layers.length - 1];
  if (!top) return;
  // The key is the top overlay's: nothing beneath it (a sheet, an overlay under it, the page) acts on it as well.
  event.stopPropagation();
  top.escape(event);
};

function addLayer(layer: Layer): () => void {
  layers.push(layer);
  if (layers.length === 1) window.addEventListener('keydown', onWindowKeyDown, true);
  return () => {
    const at = layers.lastIndexOf(layer);
    if (at >= 0) layers.splice(at, 1);
    if (!layers.length) window.removeEventListener('keydown', onWindowKeyDown, true);
  };
}

/** How many overlay layers are open (tests and diagnostics). */
export const openOverlayLayers = (): number => layers.length;

const NO_SHEET: RefObject<HTMLElement | null> = { current: null };
const NOOP = () => undefined;
const JOIN_ONLY = { closeOnOutside: false, trapFocus: false, autoFocus: false, dismissable: false };

export interface OverlayLayerOptions {
  /** The caller's `onEscapeKeyDown`: runs first; `event.preventDefault()` keeps the overlay open. */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  /** Join the sheets' stack while open (default true; the Tooltip, which takes no press or focus, does not). */
  joinSheets?: boolean;
}

/**
 * Makes an overlay a layer while `open`: Esc closes it (`close`) before anything beneath sees the key, and the sheet
 * beneath stands down. Call it from the overlay's content component with the root's `open`.
 */
export function useOverlayLayer(open: boolean, close: () => void, { onEscapeKeyDown, joinSheets = true }: OverlayLayerOptions = {}): void {
  const latest = useRef({ close, onEscapeKeyDown });
  latest.current = { close, onEscapeKeyDown };
  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const layer: Layer = {
      escape(event) {
        latest.current.onEscapeKeyDown?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        latest.current.close();
      }
    };
    const remove = addLayer(layer);
    // A Back (the iOS app's Studio Back) closes it the way Esc does, the caller's onEscapeKeyDown first. The Tooltip,
    // which takes no press or focus, is never what a Back closes.
    const untrack = joinSheets ? trackDismissable({ kind: 'overlay', top: true, close: () => layer.escape(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })) }) : null;
    return () => {
      untrack?.();
      remove();
    };
  }, [open, joinSheets]);
  const join = open && joinSheets;
  const [joined, setJoined] = useState(false);
  useEffect(() => setJoined(join), [join]);
  useSheetBehaviour(join && joined, NOOP, NO_SHEET, undefined, JOIN_ONLY);
}

/**
 * What a modal does with the keyboard when it closes. Radix gives it back to the DialogTrigger; one opened from code (a
 * key, a menu row, `open` alone) has none, and the keyboard fell to the top of the page. The opener is read while the
 * modal renders open, before anything in it takes the focus. Pass the result to the content's `onCloseAutoFocus`; a
 * caller's own runs first, and focus that has gone elsewhere meanwhile stays there.
 */
export function useHandBack(open: boolean, onCloseAutoFocus?: (event: Event) => void): (event: Event) => void {
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== 'undefined') opener.current = document.activeElement as HTMLElement | null;
  wasOpen.current = open;
  return (event) => {
    onCloseAutoFocus?.(event);
    const now = document.activeElement;
    if (!event.defaultPrevented && opener.current?.isConnected && (!now || now === document.body)) opener.current.focus({ preventScroll: true });
  };
}

/**
 * An overlay root's open state, controlled (`open` + `onOpenChange`) or its own (`defaultOpen`). The setter tells
 * `onOpenChange` only when the value changes, however many paths ask for the same change in one event. In a screen that
 * is kept while another one is shown (viewActive.tsx) an overlay is closed, and told so.
 */
export function useOpenState(open: boolean | undefined, defaultOpen: boolean | undefined, onOpenChange?: (open: boolean) => void): [boolean, (open: boolean) => void] {
  const [own, setOwn] = useState(defaultOpen ?? false);
  const controlled = open !== undefined;
  const active = useViewActive();
  const value = (controlled ? open : own) && active;
  const current = useRef(value);
  current.current = value;
  const onChange = useRef(onOpenChange);
  onChange.current = onOpenChange;
  const setOpen = useCallback(
    (next: boolean) => {
      if (next === current.current) return;
      current.current = next;
      if (!controlled) setOwn(next);
      onChange.current?.(next);
    },
    [controlled]
  );
  const left = !active && (controlled ? open : own);
  useEffect(() => {
    if (!left) return;
    if (!controlled) setOwn(false);
    onChange.current?.(false);
  }, [left, controlled]);
  return [value, setOpen];
}

/** What an overlay root hands its parts: whether it is open, and the setter. */
export interface OverlayState {
  open: boolean;
  setOpen(open: boolean): void;
}

/** The value a part reads outside its root: closed, and nothing to set. */
export const NO_OVERLAY: OverlayState = { open: false, setOpen: NOOP };
