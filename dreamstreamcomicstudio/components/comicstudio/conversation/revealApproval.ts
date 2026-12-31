// Bringing the open Approve into view: the stage strip's "review the price", and the chat's "See your book" chip.

import { prefersReducedMotion } from '../../ds/useReducedMotion';

/** Scrolls the newest open approval card into view and focuses it (the card, never its Approve). False: none is here. */
export const revealApproval = (root: ParentNode): boolean => {
  // A pane kept in the background (the phone's chat behind the board) holds the same card: only one a person can reach.
  const reachable = (what: string) => [...root.querySelectorAll<HTMLElement>(what)].filter((el) => !el.closest('[inert], [hidden]')).pop();
  // While the Book card waits (for a look, an answer, the pages), its one line says what for: that is what is shown.
  const card = reachable('[data-approval-open]') ?? reachable('[data-book-waiting]');
  if (!card) return false;
  if (typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  card.focus({ preventScroll: true });
  return true;
};
