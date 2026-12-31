// Bringing the open Approve into view: the stage strip's "review the price", and the chat's "See your book" chip.

import { prefersReducedMotion } from '../../ds/useReducedMotion';

/** The newest element of `root` that a person can reach: a pane kept in the background (the phone's chat behind the board) holds the same card. */
const reachable = (root: ParentNode, what: string): HTMLElement | undefined => [...root.querySelectorAll<HTMLElement>(what)].filter((el) => !el.closest('[inert], [hidden]')).pop();

/** The button with the price on the newest open approval: the Book card's, or an approval's. */
const approveOf = (card: HTMLElement | undefined): HTMLElement | null => card?.querySelector<HTMLElement>('[data-book-approve], [id*="gate-approve-"]') ?? null;

/** Whether an open Approve is under the bottom edge of `view` (the chat's scrolling box), wholly or in part. */
export const approveBelow = (view: HTMLElement): boolean => {
  const at = approveOf(reachable(view, '[data-approval-open]'))?.getBoundingClientRect();
  return !!at && at.height > 0 && at.bottom > view.getBoundingClientRect().bottom + 1;
};

/** The box an element scrolls in, else the window's height. */
const viewHeight = (el: HTMLElement): number => {
  for (let up = el.parentElement; up; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowY)) return up.clientHeight;
  return window.innerHeight;
};

/**
 * Scrolls the newest open approval into view and focuses its card, never its Approve. A card taller than the view (a
 * phone) stops with the button in view; one that fits shows whole. False: none is here.
 */
export const revealApproval = (root: ParentNode): boolean => {
  // While the Book card waits (for a look, an answer, the pages), its one line says what for: that is what is shown.
  const card = reachable(root, '[data-approval-open]') ?? reachable(root, '[data-book-waiting]');
  if (!card) return false;
  const shown = (card.getBoundingClientRect().height > viewHeight(card) && approveOf(card)) || card;
  if (typeof shown.scrollIntoView === 'function') shown.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  card.focus({ preventScroll: true });
  return true;
};
