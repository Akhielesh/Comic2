import { useEffect } from 'react';
import type React from 'react';

/**
 * Can Tab reach `el` inside `root`? Not when it, or a parent up to `root`, is `hidden`, `inert` or aria-hidden (a
 * collapsed panel that stays mounted, like the editor's tools under their handle), nor, where the browser lays the page
 * out, when it draws no box (display: none from a class). jsdom lays nothing out, so there only the attributes count.
 */
export const tabReachable = (el: HTMLElement, root: HTMLElement, laidOut = root.getClientRects().length > 0): boolean => {
  for (let n: HTMLElement | null = el; n && n !== root; n = n.parentElement) {
    if (n.hidden || n.hasAttribute('inert') || n.getAttribute('aria-hidden') === 'true') return false;
  }
  return !laidOut || el.getClientRects().length > 0;
};

/**
 * Keep keyboard focus inside a dialog (Tab / Shift+Tab wrap). Pair with useDialogA11y for
 * Escape + focus restore.
 */
export const useFocusTrap = (ref: React.RefObject<HTMLElement | null>, active: boolean) => {
  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      // Only what Tab can really reach: the first and last of these are where focus wraps (a control inside a hidden
      // subtree as `last` let Tab leave the dialog and Shift+Tab stall on an invisible control).
      const laidOut = root.getClientRects().length > 0;
      const items = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => tabReachable(el, root, laidOut));
      if (!items.length) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const activeEl = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (activeEl === first || !root.contains(activeEl))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (activeEl === last || !root.contains(activeEl))) {
        e.preventDefault();
        first.focus();
      }
    };
    root.addEventListener('keydown', onKey);
    if (!root.contains(document.activeElement)) root.focus();
    return () => root.removeEventListener('keydown', onKey);
  }, [ref, active]);
};
